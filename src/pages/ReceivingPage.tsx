import { useCallback, useEffect, useState } from "react"
import { ChevronDownIcon, Loader2Icon } from "lucide-react"
import { Link } from "react-router-dom"
import {
  ClearFiltersButton,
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
import { formatDate, formatNumber } from "@/lib/format"
import { supabase } from "@/lib/supabase"
import type { InvoiceDetail, PendingInvoice } from "@/lib/types"
import { usePendingInvoices } from "@/lib/usePendingInvoices"
import { cn } from "@/lib/utils"

type Item = Pick<InvoiceDetail["items"][number], "id" | "product_code" | "description" | "unit" | "quantity">

function InvoiceItems({ invoiceId }: { invoiceId: string }) {
  const [items, setItems] = useState<Item[] | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    setFailed(false)
    const { data, error } = await supabase
      .from("invoice_items")
      .select("id, product_code, description, unit, quantity")
      .eq("invoice_id", invoiceId)
      .order("item_number")
    if (error) setFailed(true)
    else setItems(data)
  }, [invoiceId])

  useEffect(() => {
    void load()
  }, [load])

  if (failed) return <LoadError message="Não foi possível carregar os itens." onRetry={load} />
  if (!items) {
    return (
      <p className="flex items-center gap-2 py-2 text-sm text-muted-foreground" role="status">
        <Loader2Icon className="size-4 animate-spin" />
        Carregando itens
      </p>
    )
  }
  if (items.length === 0) return <p className="py-2 text-sm text-muted-foreground">Nenhum item no XML.</p>
  return (
    <div className="rounded-lg border bg-background">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Descrição</TableHead>
            <TableHead>Código</TableHead>
            <TableHead className="text-right">Quantidade</TableHead>
            <TableHead className="pr-4">Un.</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((it) => (
            <TableRow key={it.id}>
              <TableCell className="min-w-44 pl-4 whitespace-normal">{it.description}</TableCell>
              <TableCell>{it.product_code ?? "—"}</TableCell>
              <TableCell className="text-right text-base font-semibold tabular-nums">{formatNumber(it.quantity)}</TableCell>
              <TableCell className="pr-4">{it.unit ?? "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function InvoiceRow({ invoice }: { invoice: PendingInvoice }) {
  const [open, setOpen] = useState(false)
  const panelId = `itens-${invoice.id}`
  return (
    <li className="border-b last:border-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
        className="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-left text-sm outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset md:grid-cols-[5.5rem_1fr_5.5rem_5.5rem_7.5rem_1rem] lg:grid-cols-[7rem_1fr_6rem_7rem_9rem_1rem]"
      >
        <span className="font-medium">
          {invoice.invoice_number}
          <span className="font-normal text-muted-foreground">/{invoice.series}</span>
        </span>
        <span className="order-3 col-span-2 break-words md:order-none md:col-span-1">{invoice.supplier_name}</span>
        <span className="order-4 text-muted-foreground tabular-nums md:order-none">{formatDate(invoice.issue_date)}</span>
        <span className="order-5 text-right tabular-nums md:order-none md:text-left">
          <span className="text-muted-foreground md:sr-only">Pedido </span>
          {invoice.purchase_order_number ?? "—"}
        </span>
        <span className="justify-self-end md:justify-self-start">
          <span className="sr-only">Chegou: </span>
          <StatusBadge status={invoice.arrival_status} large />
        </span>
        <ChevronDownIcon className={cn("hidden size-4 text-muted-foreground transition-transform md:block", open && "rotate-180")} />
      </button>
      {open && (
        <div id={panelId} className="grid grid-cols-1 gap-3 bg-muted/30 px-4 py-3">
          <InvoiceItems invoiceId={invoice.id} />
          <Link to={`/notas-pendentes/${invoice.id}`} className="justify-self-start text-sm font-medium underline underline-offset-4 pointer-coarse:py-2.5">
            Ver detalhe completo
          </Link>
        </div>
      )}
    </li>
  )
}

export default function ReceivingPage() {
  const list = usePendingInvoices()
  const { rows, loading } = list

  return (
    <div className="mx-auto grid max-w-6xl grid-cols-1 gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Recebimento</h1>
          <InvoiceCount list={list} fallback="Confira a mercadoria que chega com os itens da nota." />
        </div>
        <RealtimeIndicator status={list.realtime} />
      </div>

      <p className="rounded-xl border bg-background px-4 py-3 text-sm text-muted-foreground">
        Nesta fase, a coluna Chegou fica como Aguardando até a integração com o ERP. Toque em uma nota para ver os itens.
      </p>

      <div className="grid gap-3 rounded-xl border bg-background p-4">
        <SearchInput label="Buscar notas" placeholder="Número da nota ou pedido" value={list.search} onChange={list.setSearch} />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <SupplierFilter list={list} />
          <PeriodFilters list={list} />
          <StatusFilter list={list} param="chegou" label="Chegou" />
        </div>
        <ClearFiltersButton list={list} />
      </div>

      {list.failed && <LoadError message="Não foi possível carregar as notas." onRetry={list.reload} />}

      {!rows && loading && (
        <div className="grid gap-2" aria-label="Carregando notas">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      )}

      {rows?.length === 0 && <EmptyInvoices list={list} message="Nenhuma nota aguardando recebimento." />}

      {rows && rows.length > 0 && (
        <div className={cn("overflow-hidden rounded-xl border bg-background transition-opacity", loading && "opacity-60")} aria-busy={loading}>
          <div className="hidden grid-cols-[5.5rem_1fr_5.5rem_5.5rem_7.5rem_1rem] gap-x-4 border-b px-4 py-2.5 text-sm font-medium md:grid lg:grid-cols-[7rem_1fr_6rem_7rem_9rem_1rem]" aria-hidden>
            <span>Nota</span>
            <span>Fornecedor</span>
            <span>Emissão</span>
            <span>Pedido</span>
            <span>Chegou</span>
          </div>
          <ul>
            {rows.map((n) => (
              <InvoiceRow key={n.id} invoice={n} />
            ))}
          </ul>
          <Pagination list={list} />
        </div>
      )}
    </div>
  )
}
