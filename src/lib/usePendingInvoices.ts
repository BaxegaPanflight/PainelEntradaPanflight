import { useCallback, useEffect, useRef, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { toast } from "sonner"
import { supabase } from "@/lib/supabase"
import { STATUS_LABELS, type PendingInvoice } from "@/lib/types"
import { useTableChanges } from "@/lib/useTableChanges"

const PAGE_SIZE = 50
const SEARCH_DELAY_MS = 350
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

// Nome na URL → rótulo na tela. "pedido" e "importada_desde" são usados pelos cards da tela Resumo.
export const STATUS_FILTERS = [
  { param: "validacao_fornecedor", label: "Fornecedor validado", rpc: "p_supplier_status" },
  { param: "pedido", label: "Pedido", rpc: "p_purchase_order_status" },
  { param: "impostos", label: "Impostos", rpc: "p_taxes_status" },
  { param: "chegou", label: "Chegou", rpc: "p_arrival_status" },
] as const

const FILTER_PARAMS = ["q", "fornecedor", "de", "ate", "importada_desde", ...STATUS_FILTERS.map((f) => f.param)]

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
    p_imported_from: read("importada_desde", isDate),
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

/** Lista de notas pendentes com busca, filtros e página na URL, atualizada em tempo real. */
export function usePendingInvoices() {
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

  const realtime = useTableChanges("invoices", (inserted) => {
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
  // A URL chega com atraso: enquanto uma mudança enviada por este campo (sentSearch) não chega,
  // ela não pode sobrescrever o que a pessoa continuou digitando.
  const urlSearch = params.get("q") ?? ""
  const [search, setSearch] = useState(urlSearch)
  const [sentSearch, setSentSearch] = useState<string | null>(null)
  const [seenUrlSearch, setSeenUrlSearch] = useState(urlSearch)
  if (urlSearch !== seenUrlSearch) {
    setSeenUrlSearch(urlSearch)
    if (sentSearch === null) setSearch(urlSearch)
    else if (sentSearch === urlSearch) setSentSearch(null)
  }
  useEffect(() => {
    const value = search.trim() ? search : ""
    if (value === urlSearch) return
    const timer = setTimeout(() => {
      setSentSearch(value)
      setFilters({ q: value }, true)
    }, SEARCH_DELAY_MS)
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

  const reload = () => Promise.all([load(), loadSuppliers()])

  function clearFilters() {
    setSearch("")
    setSentSearch(null)
    setParams({})
  }

  return {
    params, setFilters, clearFilters, hasFilters, search, setSearch, suppliers,
    rows, total, page, lastPage, beyondEnd, loading, failed, reload, goToPage, realtime,
  }
}

export type PendingInvoicesList = ReturnType<typeof usePendingInvoices>
