import { useCallback, useEffect, useRef, useState } from "react"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { Link } from "react-router-dom"
import { LoadError, RealtimeIndicator } from "@/components/InvoiceListParts"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatDateTime, todayIso } from "@/lib/format"
import { supabase } from "@/lib/supabase"
import { useTableChanges } from "@/lib/useTableChanges"
import { cn } from "@/lib/utils"
import { ImportBatchDrawer, type ImportBatch } from "@/pages/admin/ImportBatchDrawer"
import { ImportsChart, type ImportStat } from "@/pages/admin/ImportsChart"

const PAGE_SIZE = 20
const PERIODS = [7, 30, 90]

/** Os últimos dias em Brasília, do mais antigo até hoje, como AAAA-MM-DD. */
function lastDays(count: number): string[] {
  const today = Date.parse(todayIso())
  return Array.from({ length: count }, (_, i) => new Date(today - (count - 1 - i) * 86_400_000).toISOString().slice(0, 10))
}

interface Loaded {
  key: string
  days: string[]
  stats: ImportStat[]
  batches: ImportBatch[]
  total: number
}

export default function ImportsPage() {
  const [period, setPeriod] = useState(30)
  const [page, setPage] = useState(1)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [failedKey, setFailedKey] = useState<string | null>(null)
  const [openBatch, setOpenBatch] = useState<ImportBatch | null>(null)
  const latestRequest = useRef(0)
  const key = `${period}/${page}`

  const load = useCallback(async () => {
    const request = ++latestRequest.current
    const days = lastDays(period)
    const [stats, batches] = await Promise.all([
      supabase.rpc("get_import_stats", { p_days: period }),
      supabase
        .from("xml_import_batches")
        .select(
          "id, started_at, finished_at, files_found, files_imported, files_duplicated, files_rejected, files_error, agent:local_agents(name)",
          { count: "exact" },
        )
        .gte("started_at", `${days[0]}T00:00:00-03:00`)
        .order("started_at", { ascending: false })
        .order("id")
        .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    ])
    if (request !== latestRequest.current) return
    if (stats.error || batches.error) {
      setFailedKey(key)
      return
    }
    const rows = batches.data as unknown as ImportBatch[]
    setFailedKey(null)
    setLoaded({ key, days, stats: stats.data as ImportStat[], batches: rows, total: batches.count ?? 0 })
    setOpenBatch((open) => rows.find((b) => b.id === open?.id) ?? open)
  }, [period, page, key])

  useEffect(() => {
    void load()
  }, [load])

  const realtime = useTableChanges("xml_import_batches", () => void load())

  const failed = failedKey === key
  const loading = !failed && loaded?.key !== key
  const lastPage = Math.max(1, Math.ceil((loaded?.total ?? 0) / PAGE_SIZE))
  const isEmpty = loaded?.total === 0 && loaded.stats.length === 0

  return (
    <div className="mx-auto grid max-w-6xl grid-cols-1 gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Importações</h1>
          <p className="text-sm text-muted-foreground">Leituras da pasta dos XMLs e o resultado de cada arquivo.</p>
        </div>
        <RealtimeIndicator status={realtime} />
      </div>

      <div className="flex items-center gap-2">
        <Label htmlFor="period">Período</Label>
        <NativeSelect
          id="period"
          className="w-auto"
          value={period}
          onChange={(e) => {
            setPeriod(Number(e.target.value))
            setPage(1)
          }}
        >
          {PERIODS.map((d) => (
            <option key={d} value={d}>Últimos {d} dias</option>
          ))}
        </NativeSelect>
      </div>

      {failed && <LoadError message="Não foi possível carregar as importações." onRetry={load} />}

      {!loaded && !failed && (
        <div className="grid gap-5" aria-label="Carregando importações">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      )}

      {loaded && !failed && isEmpty && (
        <p className="rounded-xl border bg-background p-8 text-center text-sm text-muted-foreground">
          Nenhuma varredura registrada neste período. Verifique se o agente local está instalado e online em{" "}
          <Link to="/admin/agentes" className="font-medium text-foreground underline underline-offset-4">Agentes</Link>.
        </p>
      )}

      {loaded && !failed && !isEmpty && (
        <div className={cn("grid grid-cols-1 gap-5 transition-opacity", loading && "opacity-60")} aria-busy={loading}>
          <Card>
            <CardHeader>
              <CardTitle>Arquivos por dia</CardTitle>
            </CardHeader>
            <CardContent>
              {loaded.stats.length > 0 ? (
                <ImportsChart days={loaded.days} stats={loaded.stats} />
              ) : (
                <p className="text-sm text-muted-foreground">Nenhum arquivo lido neste período.</p>
              )}
            </CardContent>
          </Card>

          <div className="rounded-xl border bg-background">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Início</TableHead>
                  <TableHead className="hidden xl:table-cell">Fim</TableHead>
                  <TableHead className="hidden xl:table-cell">Agente</TableHead>
                  <TableHead className="text-right">Encontrados</TableHead>
                  <TableHead className="text-right">Importados</TableHead>
                  <TableHead className="text-right">Duplicados</TableHead>
                  <TableHead className="text-right">Rejeitados</TableHead>
                  <TableHead className="text-right">Com erro</TableHead>
                  <TableHead className="pr-4"><span className="sr-only">Ações</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loaded.batches.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell className="pl-4 tabular-nums">{formatDateTime(b.started_at)}
                      <div className="text-xs text-muted-foreground xl:hidden">{b.finished_at ? `Fim: ${formatDateTime(b.finished_at)}` : "Em andamento"}</div>
                      <div className="text-xs text-muted-foreground xl:hidden">{b.agent?.name}</div>
                    </TableCell>
                    <TableCell className="hidden tabular-nums xl:table-cell">
                      {b.finished_at ? formatDateTime(b.finished_at) : <Badge variant="secondary">Em andamento</Badge>}
                    </TableCell>
                    <TableCell className="hidden xl:table-cell">{b.agent?.name ?? "—"}</TableCell>
                    {[b.files_found, b.files_imported, b.files_duplicated, b.files_rejected, b.files_error].map((n, i) => (
                      <TableCell key={i} className={cn("text-right tabular-nums", i > 2 && n > 0 && "font-semibold")}>
                        {n.toLocaleString("pt-BR")}
                      </TableCell>
                    ))}
                    <TableCell className="pr-4 text-right">
                      <Button size="sm" variant="outline" aria-label={`Ver arquivos da varredura de ${formatDateTime(b.started_at)}`} onClick={() => setOpenBatch(b)}>
                        Ver arquivos
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {lastPage > 1 && (
              <div className="flex items-center justify-between gap-2 border-t px-4 py-3 text-sm">
                <span className="text-muted-foreground">Página {page} de {lastPage}</span>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>
                    <ChevronLeftIcon />
                    Anterior
                  </Button>
                  <Button size="sm" variant="outline" disabled={page >= lastPage || loading} onClick={() => setPage(page + 1)}>
                    Próxima
                    <ChevronRightIcon />
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <ImportBatchDrawer batch={openBatch} onClose={() => setOpenBatch(null)} />
    </div>
  )
}
