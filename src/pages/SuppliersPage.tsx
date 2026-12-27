import { useCallback, useEffect, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { LoadError, SearchInput } from "@/components/InvoiceListParts"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatCurrency, formatTaxId } from "@/lib/format"
import { supabase } from "@/lib/supabase"
import { cn } from "@/lib/utils"

interface SupplierSummary {
  supplier_id: string
  cnpj: string
  legal_name: string
  trade_name: string | null
  city: string | null
  state: string | null
  erp_supplier_code: string | null
  pending_count: number
  pending_amount: number
}

const SEARCH_DELAY_MS = 350
/** Limite de linhas da RPC get_suppliers_summary. */
const MAX_ROWS = 500

export default function SuppliersPage() {
  const [search, setSearch] = useState("")
  const [query, setQuery] = useState("")
  const [result, setResult] = useState<{ query: string; rows: SupplierSummary[] | null } | null>(null)
  const latestRequest = useRef(0)

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [search])

  const load = useCallback(async () => {
    const request = ++latestRequest.current
    const { data, error } = await supabase.rpc("get_suppliers_summary", { p_search: query || null })
    if (request === latestRequest.current) setResult({ query, rows: error ? null : (data as SupplierSummary[]) })
  }, [query])

  useEffect(() => {
    void load()
  }, [load])

  const loading = result?.query !== query
  const failed = !loading && !result?.rows
  const rows = failed ? null : (result?.rows ?? null)

  return (
    <div className="mx-auto grid max-w-6xl grid-cols-1 gap-5">
      <div>
        <h1 className="text-xl font-semibold">Fornecedores</h1>
        <p className="text-sm text-muted-foreground">Identificados nos XMLs, com as notas que ainda não tiveram entrada.</p>
      </div>

      <SearchInput label="Buscar fornecedores" placeholder="Razão social, nome fantasia ou CNPJ" value={search} onChange={setSearch} />

      {failed && <LoadError message="Não foi possível carregar os fornecedores." onRetry={load} />}

      {!rows && loading && (
        <div className="grid gap-2" aria-label="Carregando fornecedores">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      )}

      {rows?.length === 0 && (
        <p className="rounded-xl border bg-background p-8 text-center text-sm text-muted-foreground">
          {result?.query
            ? "Nenhum fornecedor encontrado para essa busca."
            : "Nenhum fornecedor identificado ainda. Eles são criados automaticamente na importação dos XMLs."}
        </p>
      )}

      {rows && rows.length > 0 && (
        <div className={cn("rounded-xl border bg-background transition-opacity", loading && "opacity-60")} aria-busy={loading}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Fornecedor</TableHead>
                <TableHead className="hidden xl:table-cell">CNPJ</TableHead>
                <TableHead>Cidade/UF</TableHead>
                <TableHead className="text-right">Notas pendentes</TableHead>
                <TableHead className="text-right">Valor pendente</TableHead>
                <TableHead className="hidden xl:table-cell">Código ERP</TableHead>
                <TableHead className="pr-4">
                  <span className="sr-only">Ações</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((s) => (
                <TableRow key={s.supplier_id}>
                  <TableCell className="pl-4">
                    <div className="max-w-60 truncate font-medium" title={s.legal_name}>
                      {s.legal_name}
                    </div>
                    {s.trade_name && <div className="max-w-60 truncate text-xs text-muted-foreground">{s.trade_name}</div>}
                    <div className="text-xs text-muted-foreground tabular-nums xl:hidden">
                      {formatTaxId(s.cnpj)}
                      {s.erp_supplier_code && ` · Código ERP ${s.erp_supplier_code}`}
                    </div>
                  </TableCell>
                  <TableCell className="hidden tabular-nums xl:table-cell">{formatTaxId(s.cnpj)}</TableCell>
                  <TableCell>{[s.city, s.state].filter(Boolean).join("/") || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.pending_count.toLocaleString("pt-BR")}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCurrency(s.pending_amount)}</TableCell>
                  <TableCell className="hidden xl:table-cell">{s.erp_supplier_code ?? "—"}</TableCell>
                  <TableCell className="pr-4 text-right">
                    {s.pending_count > 0 && (
                      <Link
                        to={`/notas-pendentes?fornecedor=${s.supplier_id}`}
                        aria-label={`Ver notas de ${s.legal_name}`}
                        className="inline-block font-medium underline underline-offset-4 pointer-coarse:py-2.5"
                      >
                        Ver notas
                      </Link>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {rows.length === MAX_ROWS && (
            <p className="border-t px-4 py-3 text-sm text-muted-foreground">Mostrando os {MAX_ROWS} primeiros. Use a busca para encontrar os demais.</p>
          )}
        </div>
      )}
    </div>
  )
}
