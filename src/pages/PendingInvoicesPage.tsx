import { useState } from "react"
import { Loader2Icon, RefreshCwIcon } from "lucide-react"
import { Link } from "react-router-dom"
import { useAuth } from "@/auth/AuthProvider"
import {
  ClearFiltersButton,
  DateFilter,
  EmptyInvoices,
  InvoiceCount,
  LoadError,
  Pagination,
  PeriodFilters,
  RealtimeIndicator,
  SearchInput,
  StatusFilter,
  SupplierFilter,
} from "@/components/InvoiceListParts"
import { StatusBadge } from "@/components/StatusBadge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatCurrency, formatDate, formatTaxId } from "@/lib/format"
import { reprocessInvoices, showReprocessResult } from "@/lib/reprocess"
import { STATUS_FILTERS, usePendingInvoices } from "@/lib/usePendingInvoices"
import { cn } from "@/lib/utils"

export default function PendingInvoicesPage() {
  const list = usePendingInvoices()
  const { rows, loading } = list
  const isAdmin = useAuth().profile?.role === "admin"
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [reprocessing, setReprocessing] = useState(false)
  // Só conta o que está visível: trocar de página ou de filtro não deixa seleção escondida.
  const selectedIds = (rows ?? []).filter((n) => selected.has(n.id)).map((n) => n.id)

  function toggle(id: string) {
    const next = new Set(selectedIds)
    if (!next.delete(id)) next.add(id)
    setSelected(next)
  }

  async function reprocess() {
    setReprocessing(true)
    const result = await reprocessInvoices({ ids: selectedIds })
    setReprocessing(false)
    showReprocessResult(result)
    if (result.failure) return
    setSelected(new Set())
    void list.reload()
  }

  return (
    <div className="mx-auto grid max-w-7xl grid-cols-1 gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Notas pendentes</h1>
          <InvoiceCount list={list} fallback="Notas que ainda não tiveram entrada no ERP." />
        </div>
        <RealtimeIndicator status={list.realtime} />
      </div>

      <div className="grid gap-3 rounded-xl border bg-background p-4">
        <SearchInput label="Buscar notas" placeholder="Número da nota, chave de acesso, fornecedor ou pedido" value={list.search} onChange={list.setSearch} />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <SupplierFilter list={list} />
          <PeriodFilters list={list} />
          <DateFilter list={list} param="importada_desde" label="Importada desde" />
          {STATUS_FILTERS.map(({ param, label }) => (
            <StatusFilter key={param} list={list} param={param} label={label} />
          ))}
        </div>
        <ClearFiltersButton list={list} />
      </div>

      {list.failed && <LoadError message="Não foi possível carregar as notas." onRetry={() => void list.reload()} />}

      {!rows && loading && (
        <div className="grid gap-2" aria-label="Carregando notas">
          {Array.from({ length: 10 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      )}

      {rows?.length === 0 && (
        <EmptyInvoices list={list} message="Nenhuma nota pendente. Assim que novos XMLs chegarem na pasta compartilhada, eles aparecerão aqui." />
      )}

      {rows && rows.length > 0 && (
        <div className={cn("rounded-xl border bg-background transition-opacity", loading && "opacity-60")} aria-busy={loading}>
          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-sm">
              <span aria-live="polite">{selectedIds.length === 1 ? "1 nota selecionada" : `${selectedIds.length} notas selecionadas`}</span>
              <Button size="sm" variant="outline" disabled={reprocessing} onClick={() => void reprocess()}>
                {reprocessing ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
                Reprocessar selecionadas
              </Button>
            </div>
          )}
          <Table>
            <TableHeader>
              <TableRow>
                {isAdmin && (
                  <TableHead className="w-0 pr-0 pl-4">
                    <input
                      type="checkbox"
                      className="block size-4 accent-primary"
                      aria-label="Selecionar todas as notas da página"
                      disabled={reprocessing}
                      checked={selectedIds.length === rows.length}
                      ref={(el) => {
                        if (el) el.indeterminate = selectedIds.length > 0 && selectedIds.length < rows.length
                      }}
                      onChange={(e) => setSelected(new Set(e.target.checked ? rows.map((n) => n.id) : []))}
                    />
                  </TableHead>
                )}
                <TableHead className="pl-4">Nota</TableHead>
                <TableHead>Fornecedor</TableHead>
                <TableHead>Emissão</TableHead>
                <TableHead className="text-right">Valor total</TableHead>
                <TableHead>Nº do pedido</TableHead>
                <TableHead>Fornecedor</TableHead>
                <TableHead>Pedido</TableHead>
                <TableHead>Impostos</TableHead>
                <TableHead className="pr-4">Chegou</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((n) => (
                <TableRow key={n.id} className="relative">
                  {isAdmin && (
                    // Fica acima do link da linha; a célula toda serve de alvo.
                    <TableCell className="relative z-10 p-0">
                      <label className="block cursor-pointer py-3 pr-1 pl-4">
                        <input
                          type="checkbox"
                          className="block size-4 accent-primary"
                          aria-label={`Selecionar nota ${n.invoice_number}`}
                          disabled={reprocessing}
                          checked={selected.has(n.id)}
                          onChange={() => toggle(n.id)}
                        />
                      </label>
                    </TableCell>
                  )}
                  <TableCell className="pl-4">
                    {/* O link cobre a linha inteira, então também abre em nova aba. */}
                    <Link
                      to={`/notas-pendentes/${n.id}`}
                      state={{ listSearch: list.params.toString() }}
                      className="font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
                    >
                      {n.invoice_number}
                      <span className="font-normal text-muted-foreground">/{n.series}</span>
                    </Link>
                  </TableCell>
                  <TableCell>
                    <div className="max-w-40 truncate 2xl:max-w-64" title={n.supplier_name}>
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
          <Pagination list={list} />
        </div>
      )}
    </div>
  )
}
