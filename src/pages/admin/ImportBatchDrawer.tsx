import { useEffect, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { LoadError, SearchInput } from "@/components/InvoiceListParts"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { NativeSelect } from "@/components/ui/native-select"
import { Skeleton } from "@/components/ui/skeleton"
import { formatDateTime } from "@/lib/format"
import { supabase } from "@/lib/supabase"
import { IMPORT_STATUS_LABELS, type ImportStatus } from "@/lib/types"
import { cn } from "@/lib/utils"

export interface ImportBatch {
  id: string
  started_at: string
  finished_at: string | null
  files_found: number
  files_imported: number
  files_duplicated: number
  files_rejected: number
  files_error: number
  agent: { name: string } | null
}

interface ImportLog {
  id: string
  file_name: string
  access_key: string | null
  document_kind: "nfe" | "cancellation_event" | "correction_event" | "other" | null
  status: ImportStatus
  reason: string | null
  invoice_id: string | null
}

const PAGE_SIZE = 50
const SEARCH_DELAY_MS = 350

const KIND_LABELS: Record<NonNullable<ImportLog["document_kind"]>, string> = {
  nfe: "NF-e",
  cancellation_event: "Evento de cancelamento",
  correction_event: "Carta de correção",
  other: "Outro documento",
}
const STATUS_BADGES: Record<ImportStatus, { label: string; className: string }> = {
  imported: { label: "Importado", className: "bg-green-100 text-green-800" },
  duplicate: { label: "Duplicado", className: "bg-muted text-muted-foreground" },
  rejected: { label: "Rejeitado", className: "bg-amber-100 text-amber-900" },
  error: { label: "Com erro", className: "bg-red-100 text-red-800" },
}

/** Texto digitado como valor de "contém" dentro de um or() do PostgREST. */
function containsPattern(text: string): string {
  const like = text.replace(/[\\%_]/g, "\\$&")
  return `"%${like.replace(/[\\"]/g, "\\$&")}%"`
}

function BatchLogs({ batch }: { batch: ImportBatch }) {
  const [status, setStatus] = useState("")
  const [searchInput, setSearchInput] = useState("")
  const [search, setSearch] = useState("")
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ key: string; rows: ImportLog[] | null; total: number } | null>(null)
  const latestRequest = useRef(0)

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim())
      setLimit(PAGE_SIZE)
    }, SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [searchInput])

  // Recarrega também quando os contadores mudam, porque o lote pode estar em andamento.
  const progress = batch.files_imported + batch.files_duplicated + batch.files_rejected + batch.files_error
  const key = JSON.stringify([batch.id, status, search, limit, attempt])
  useEffect(() => {
    const request = ++latestRequest.current
    let query = supabase
      .from("xml_import_logs")
      .select("id, file_name, access_key, document_kind, status, reason, invoice_id", { count: "exact" })
      .eq("batch_id", batch.id)
      .order("created_at", { ascending: false })
      .order("id")
      .range(0, limit - 1)
    if (status) query = query.eq("status", status)
    if (search) {
      const pattern = containsPattern(search)
      query = query.or(`file_name.ilike.${pattern},access_key.ilike.${pattern}`)
    }
    void query.then(({ data, error, count }) => {
      if (request === latestRequest.current) setResult({ key, rows: error ? null : (data as ImportLog[]), total: count ?? 0 })
    })
  }, [batch.id, status, search, limit, attempt, key, progress])

  const loading = result?.key !== key
  const rows = result?.rows

  return (
    <div className="grid min-h-0 grid-cols-1 content-start gap-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
        <SearchInput label="Buscar arquivos" placeholder="Nome do arquivo ou chave de acesso" value={searchInput} onChange={setSearchInput} />
        <NativeSelect
          aria-label="Resultado"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value)
            setLimit(PAGE_SIZE)
          }}
        >
          <option value="">Todos os resultados</option>
          {Object.entries(IMPORT_STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </NativeSelect>
      </div>

      {!loading && !rows && <LoadError message="Não foi possível carregar os arquivos." onRetry={() => setAttempt((n) => n + 1)} />}

      {loading && !rows && (
        <div className="grid gap-2" aria-label="Carregando arquivos">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      )}

      {rows?.length === 0 && (
        <p className="p-6 text-center text-sm text-muted-foreground">
          {status || search ? "Nenhum arquivo encontrado para esses filtros." : "Nenhum arquivo registrado nesta varredura."}
        </p>
      )}

      {rows && rows.length > 0 && (
        <div className={cn("grid gap-3 transition-opacity", loading && "opacity-60")} aria-busy={loading}>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {result.total === 1 ? "1 arquivo" : `${result.total.toLocaleString("pt-BR")} arquivos`}
          </p>
          <ul className="divide-y rounded-xl border text-sm">
            {rows.map((log) => (
              <li key={log.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-medium break-all">{log.file_name}</p>
                  {log.access_key && <p className="font-mono text-xs break-all text-muted-foreground">{log.access_key}</p>}
                  <p className="text-muted-foreground">
                    {[log.document_kind && KIND_LABELS[log.document_kind], log.reason].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <div className="grid justify-items-end gap-1.5">
                  <Badge className={STATUS_BADGES[log.status].className}>{STATUS_BADGES[log.status].label}</Badge>
                  {log.invoice_id && (
                    <Link to={`/notas-pendentes/${log.invoice_id}`} className="font-medium underline underline-offset-4 pointer-coarse:py-2">
                      Ver nota
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {result.total > rows.length && (
            <Button variant="outline" className="justify-self-center" disabled={loading} onClick={() => setLimit(rows.length + PAGE_SIZE)}>
              Mostrar mais
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

/** Painel lateral com o resultado arquivo a arquivo de uma varredura. */
export function ImportBatchDrawer({ batch, onClose }: { batch: ImportBatch | null; onClose: () => void }) {
  return (
    <Dialog open={!!batch} onOpenChange={(open) => !open && onClose()}>
      {batch && (
        <DialogContent
          title="Arquivos da varredura"
          description={`${batch.agent?.name ?? "Agente removido"}, ${formatDateTime(batch.started_at)}`}
          className="top-0 right-0 left-auto h-svh max-h-svh w-full max-w-2xl translate-x-0 translate-y-0 content-start rounded-none border-y-0 border-r-0"
        >
          <BatchLogs key={batch.id} batch={batch} />
        </DialogContent>
      )}
    </Dialog>
  )
}
