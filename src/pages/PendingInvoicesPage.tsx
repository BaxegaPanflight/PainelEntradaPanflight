import { Link } from "react-router-dom"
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
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatCurrency, formatDate, formatTaxId } from "@/lib/format"
import { STATUS_FILTERS, usePendingInvoices } from "@/lib/usePendingInvoices"
import { cn } from "@/lib/utils"

export default function PendingInvoicesPage() {
  const list = usePendingInvoices()
  const { rows, loading } = list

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
                      state={{ listSearch: list.params.toString() }}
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
          <Pagination list={list} />
        </div>
      )}
    </div>
  )
}
