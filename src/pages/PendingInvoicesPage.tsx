import { useState, type MouseEvent } from "react"
import { Loader2Icon, RefreshCwIcon } from "lucide-react"
import { Link, useNavigate } from "react-router-dom"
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
import { formatCurrency, formatDate, formatDayAndTime, formatTaxId } from "@/lib/format"
import { reprocessInvoices, showReprocessResult } from "@/lib/reprocess"
import { STATUS_FILTERS, usePendingInvoices } from "@/lib/usePendingInvoices"
import { useFolderScan } from "@/lib/useFolderScan"
import { cn } from "@/lib/utils"

export default function PendingInvoicesPage() {
  const list = usePendingInvoices()
  const { rows, loading } = list
  const scan = useFolderScan(list.reload)
  const isAdmin = useAuth().profile?.role === "admin"
  const navigate = useNavigate()
  const detailLink = (id: string) => ({ to: `/notas-pendentes/${id}`, state: { listSearch: list.params.toString() } })
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [reprocessing, setReprocessing] = useState(false)
  // Só conta o que está visível: trocar de página ou de filtro não deixa seleção escondida.
  const selectedIds = (rows ?? []).filter((n) => selected.has(n.id)).map((n) => n.id)

  function toggle(id: string) {
    const next = new Set(selectedIds)
    if (!next.delete(id)) next.add(id)
    setSelected(next)
  }

  // A linha toda abre a nota. Não usa um link esticado sobre a linha: no Safari do iPad ele cobria a tabela inteira.
  function openRow(e: MouseEvent, id: string) {
    if ((e.target as Element).closest("a, label") || window.getSelection()?.toString()) return
    const { to, state } = detailLink(id)
    if (e.ctrlKey || e.metaKey) window.open(to, "_blank")
    else void navigate(to, { state })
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
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="grid gap-0.5 sm:justify-items-end">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {scan.status && (scan.status.last_scan_at ? `Última atualização: ${formatDayAndTime(scan.status.last_scan_at)}` : "A pasta dos XMLs ainda não foi lida")}
            </p>
            {scan.status && !scan.status.agent_online ? (
              <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
                <span className="size-2 rounded-full bg-red-600" />
                Agente offline
              </p>
            ) : (
              <RealtimeIndicator status={list.realtime} />
            )}
          </div>
          <Button variant="outline" disabled={scan.busy} onClick={() => void scan.scanNow()}>
            <RefreshCwIcon className={cn(scan.busy && "animate-spin")} />
            {scan.busy ? "Atualizando..." : "Atualizar agora"}
          </Button>
        </div>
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

      {list.failed && <LoadError message="Não foi possível carregar as notas." onRetry={list.reload} />}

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
                      className="block size-4 accent-primary pointer-coarse:size-5"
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
                <TableHead className="hidden xl:table-cell">Emissão</TableHead>
                <TableHead className="hidden text-right xl:table-cell">Valor total</TableHead>
                <TableHead className="hidden xl:table-cell">Nº do pedido</TableHead>
                <TableHead>Fornecedor</TableHead>
                <TableHead>Pedido</TableHead>
                <TableHead>Impostos</TableHead>
                <TableHead className="pr-4">Chegou</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((n) => (
                <TableRow key={n.id} className="cursor-pointer" onClick={(e) => openRow(e, n.id)}>
                  {isAdmin && (
                    <TableCell className="p-0">
                      <label className="block cursor-pointer py-3 pr-2 pl-4">
                        <input
                          type="checkbox"
                          className="block size-4 accent-primary pointer-coarse:size-5"
                          aria-label={`Selecionar nota ${n.invoice_number}`}
                          disabled={reprocessing}
                          checked={selected.has(n.id)}
                          onChange={() => toggle(n.id)}
                        />
                      </label>
                    </TableCell>
                  )}
                  <TableCell className="pl-4">
                    <Link {...detailLink(n.id)} className="rounded-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                      {n.invoice_number}
                      <span className="font-normal text-muted-foreground">/{n.series}</span>
                    </Link>
                    <div className="text-xs text-muted-foreground tabular-nums xl:hidden">{formatDate(n.issue_date)}</div>
                  </TableCell>
                  <TableCell>
                    <div className="max-w-40 truncate 2xl:max-w-64" title={n.supplier_name}>
                      {n.supplier_name}
                    </div>
                    <div className="hidden text-xs text-muted-foreground xl:block">{formatTaxId(n.supplier_cnpj)}</div>
                    <div className="text-xs text-muted-foreground tabular-nums xl:hidden">{formatCurrency(n.total_amount)}</div>
                  </TableCell>
                  <TableCell className="hidden tabular-nums xl:table-cell">{formatDate(n.issue_date)}</TableCell>
                  <TableCell className="hidden text-right tabular-nums xl:table-cell">{formatCurrency(n.total_amount)}</TableCell>
                  <TableCell className="hidden tabular-nums xl:table-cell">{n.purchase_order_number ?? "—"}</TableCell>
                  <TableCell><StatusBadge status={n.supplier_status} /></TableCell>
                  <TableCell>
                    <StatusBadge status={n.purchase_order_status} />
                    {n.purchase_order_number && <div className="text-xs text-muted-foreground tabular-nums xl:hidden">{n.purchase_order_number}</div>}
                  </TableCell>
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
