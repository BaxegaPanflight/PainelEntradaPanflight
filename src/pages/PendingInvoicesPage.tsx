import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { ChevronLeftIcon, ChevronRightIcon, SearchIcon } from "lucide-react"
import { Link, useSearchParams } from "react-router-dom"
import { toast } from "sonner"
import { StatusBadge } from "@/components/StatusBadge"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatCurrency, formatDate, formatTaxId } from "@/lib/format"
import { supabase } from "@/lib/supabase"
import { STATUS_LABELS, type PendingInvoice } from "@/lib/types"
import { useInvoiceChanges } from "@/lib/useInvoiceChanges"
import { cn } from "@/lib/utils"

const PAGE_SIZE = 50
const SEARCH_DELAY_MS = 350
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

// Nome na URL → rótulo na tela. "pedido=not_ok" é usado pelo card da tela Resumo.
const STATUS_FILTERS = [
  { param: "validacao_fornecedor", label: "Fornecedor validado", rpc: "p_supplier_status" },
  { param: "pedido", label: "Pedido", rpc: "p_purchase_order_status" },
  { param: "impostos", label: "Impostos", rpc: "p_taxes_status" },
  { param: "chegou", label: "Chegou", rpc: "p_arrival_status" },
] as const

const FILTER_PARAMS = ["q", "fornecedor", "de", "ate", ...STATUS_FILTERS.map((f) => f.param)]

/** Filtros da URL no formato da RPC; valores malformados são ignorados. */
function toRpcArgs(params: URLSearchParams) {
  const read = (name: string, valid: (value: string) => boolean) => {
    const value = params.get(name)
    return value && valid(value) ? value : null
  }
  const isDate = (v: string) => DATE_RE.test(v) && !Number.isNaN(Date.parse(v))
  const page = Math.max(1, Math.floor(Number(params.get("pagina"))) || 1)
  return {
    p_search: params.get("q")?.trim() || null,
    p_supplier_id: read("fornecedor", (v) => UUID_RE.test(v)),
    p_date_from: read("de", isDate),
    p_date_to: read("ate", isDate),
    ...Object.fromEntries(STATUS_FILTERS.map((f) => [f.rpc, read(f.param, (v) => v in STATUS_LABELS)])),
    p_limit: PAGE_SIZE,
    p_offset: (page - 1) * PAGE_SIZE,
  }
}

interface Result {
  /** Filtros a que a resposta pertence. */
  key: string
  rows: PendingInvoice[] | null
}

function FilterField({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  )
}

export default function PendingInvoicesPage() {
  const [params, setParams] = useSearchParams()
  const [result, setResult] = useState<Result | null>(null)
  const [suppliers, setSuppliers] = useState<{ id: string; legal_name: string }[]>([])
  const latestRequest = useRef(0)

  const key = JSON.stringify(toRpcArgs(params))
  const page = toRpcArgs(params).p_offset / PAGE_SIZE + 1
  const hasFilters = FILTER_PARAMS.some((name) => params.has(name))

  const load = useCallback(async () => {
    const request = ++latestRequest.current
    const { data, error } = await supabase.rpc("get_pending_invoices", JSON.parse(key))
    if (request === latestRequest.current) setResult({ key, rows: error ? null : (data as PendingInvoice[]) })
  }, [key])

  const loadSuppliers = useCallback(async () => {
    const { data } = await supabase.from("suppliers").select("id, legal_name").order("legal_name")
    if (data) setSuppliers(data)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    void loadSuppliers()
  }, [loadSuppliers])

  const realtime = useInvoiceChanges((inserted) => {
    void load()
    if (inserted === 0) return
    void loadSuppliers()
    toast(inserted === 1 ? "Nova nota importada" : `${inserted} novas notas importadas`)
  })

  /** Muda filtros na URL. Trocar um filtro sempre volta para a primeira página. */
  const setFilters = useCallback(
    (changes: Record<string, string>, replace = false) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current)
          next.delete("pagina")
          for (const [name, value] of Object.entries(changes)) {
            if (value.trim()) next.set(name, value)
            else next.delete(name)
          }
          return next
        },
        { replace },
      ),
    [setParams],
  )

  // O campo de busca responde na hora; a URL (e a consulta) só muda quando a digitação para.
  const urlSearch = params.get("q") ?? ""
  const [search, setSearch] = useState(urlSearch)
  const [syncedSearch, setSyncedSearch] = useState(urlSearch)
  if (urlSearch !== syncedSearch) {
    setSyncedSearch(urlSearch)
    setSearch(urlSearch)
  }
  useEffect(() => {
    if (search === urlSearch || (!search.trim() && !urlSearch)) return
    const timer = setTimeout(() => setFilters({ q: search }, true), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [search, urlSearch, setFilters])

  const goToPage = (target: number) =>
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (target > 1) next.set("pagina", String(target))
      else next.delete("pagina")
      return next
    })

  const loading = result?.key !== key
  const failed = !loading && !result?.rows
  const rows = failed ? null : (result?.rows ?? null)
  const total = rows?.[0]?.total_count ?? 0
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE))
  // Página que deixou de existir (notas lançadas ou canceladas): o total não vem numa página vazia.
  const beyondEnd = !loading && rows?.length === 0 && page > 1

  function clearFilters() {
    setSearch("")
    setParams({})
  }

  return (
    <div className="mx-auto grid max-w-7xl grid-cols-1 gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Notas pendentes</h1>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {rows && !beyondEnd
              ? `${total.toLocaleString("pt-BR")} ${total === 1 ? "nota" : "notas"} ${hasFilters ? (total === 1 ? "encontrada" : "encontradas") : total === 1 ? "pendente" : "pendentes"}`
              : "Notas que ainda não tiveram entrada no ERP."}
          </p>
        </div>
        {realtime !== "connecting" && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
            <span className={cn("size-2 rounded-full", realtime === "live" ? "bg-green-600" : "bg-amber-500")} />
            {realtime === "live" ? "Atualização automática" : "Atualização automática pausada"}
          </p>
        )}
      </div>

      <div className="grid gap-3 rounded-xl border bg-background p-4">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Buscar notas"
            className="pl-8"
            placeholder="Número da nota, chave de acesso, fornecedor ou pedido"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          <FilterField id="f-supplier" label="Fornecedor">
            <NativeSelect id="f-supplier" value={params.get("fornecedor") ?? ""} onChange={(e) => setFilters({ fornecedor: e.target.value })}>
              <option value="">Todos</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.legal_name}
                </option>
              ))}
            </NativeSelect>
          </FilterField>
          <FilterField id="f-from" label="Emitida de">
            <Input id="f-from" type="date" value={params.get("de") ?? ""} max={params.get("ate") ?? undefined} onChange={(e) => setFilters({ de: e.target.value })} />
          </FilterField>
          <FilterField id="f-to" label="até">
            <Input id="f-to" type="date" value={params.get("ate") ?? ""} min={params.get("de") ?? undefined} onChange={(e) => setFilters({ ate: e.target.value })} />
          </FilterField>
          {STATUS_FILTERS.map(({ param, label }) => (
            <FilterField key={param} id={`f-${param}`} label={label}>
              <NativeSelect id={`f-${param}`} value={params.get(param) ?? ""} onChange={(e) => setFilters({ [param]: e.target.value })}>
                <option value="">Todos</option>
                {Object.entries(STATUS_LABELS).map(([value, text]) => (
                  <option key={value} value={value}>
                    {text}
                  </option>
                ))}
              </NativeSelect>
            </FilterField>
          ))}
        </div>
        {hasFilters && (
          <Button variant="outline" size="sm" className="justify-self-start" onClick={clearFilters}>
            Limpar filtros
          </Button>
        )}
      </div>

      {failed && (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            Não foi possível carregar as notas.
            <Button size="sm" variant="outline" onClick={() => void load()}>
              Tentar novamente
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {!rows && loading && (
        <div className="grid gap-2" aria-label="Carregando notas">
          {Array.from({ length: 10 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      )}

      {rows?.length === 0 && (
        <div className={cn("grid justify-items-center gap-3 rounded-xl border bg-background p-8 text-center text-sm text-muted-foreground", loading && "opacity-60")}>
          {beyondEnd ? (
            <>
              <p>Esta página não tem mais notas.</p>
              <Button variant="outline" size="sm" onClick={() => goToPage(1)}>
                Ir para a primeira página
              </Button>
            </>
          ) : hasFilters ? (
            <p>Nenhuma nota encontrada para esses filtros.</p>
          ) : (
            <p>Nenhuma nota pendente. Assim que novos XMLs chegarem na pasta compartilhada, eles aparecerão aqui.</p>
          )}
        </div>
      )}

      {rows && rows.length > 0 && (
        <div className={cn("rounded-xl border bg-background transition-opacity", loading && "opacity-60")} aria-busy={loading}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Nota</TableHead>
                <TableHead>Fornecedor</TableHead>
                <TableHead>Emissão</TableHead>
                <TableHead className="text-right">Valor total</TableHead>
                <TableHead>Pedido de compra</TableHead>
                <TableHead>Fornecedor</TableHead>
                <TableHead>Pedido</TableHead>
                <TableHead>Impostos</TableHead>
                <TableHead className="pr-4">Chegou</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((n) => (
                <TableRow key={n.id} className="relative">
                  <TableCell className="pl-4">
                    {/* O link cobre a linha inteira, então também abre em nova aba. */}
                    <Link
                      to={`/notas-pendentes/${n.id}`}
                      state={{ listSearch: params.toString() }}
                      className="font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
                    >
                      {n.invoice_number}
                      <span className="font-normal text-muted-foreground">/{n.series}</span>
                    </Link>
                  </TableCell>
                  <TableCell>
                    <div className="max-w-64 truncate" title={n.supplier_name}>
                      {n.supplier_name}
                    </div>
                    <div className="text-xs text-muted-foreground">{formatTaxId(n.supplier_cnpj)}</div>
                  </TableCell>
                  <TableCell className="tabular-nums">{formatDate(n.issue_date)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCurrency(n.total_amount)}</TableCell>
                  <TableCell className="tabular-nums">{n.purchase_order_number ?? "—"}</TableCell>
                  <TableCell><StatusBadge status={n.supplier_status} /></TableCell>
                  <TableCell><StatusBadge status={n.purchase_order_status} /></TableCell>
                  <TableCell><StatusBadge status={n.taxes_status} /></TableCell>
                  <TableCell className="pr-4"><StatusBadge status={n.arrival_status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {lastPage > 1 && (
            <div className="flex items-center justify-between gap-3 border-t px-4 py-3 text-sm text-muted-foreground">
              <span>
                Página {page} de {lastPage}
              </span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => goToPage(page - 1)}>
                  <ChevronLeftIcon />
                  Anterior
                </Button>
                <Button variant="outline" size="sm" disabled={page >= lastPage || loading} onClick={() => goToPage(page + 1)}>
                  Próxima
                  <ChevronRightIcon />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
