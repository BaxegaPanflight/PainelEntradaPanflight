import { useCallback, useEffect, useState, type ReactNode } from "react"
import { ArrowLeftIcon, CheckIcon, CopyIcon, DownloadIcon, Loader2Icon, RefreshCwIcon } from "lucide-react"
import { Link, useLocation, useParams } from "react-router-dom"
import { toast } from "sonner"
import { useAuth } from "@/auth/AuthProvider"
import { LoadError } from "@/components/InvoiceListParts"
import { StatusBadge } from "@/components/StatusBadge"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs"
import { formatCurrency, formatDateTime, formatNumber, formatTaxId, formatUnitPrice } from "@/lib/format"
import { reprocessInvoices } from "@/lib/reprocess"
import { supabase } from "@/lib/supabase"
import type { InvoiceDetail, InvoiceTax } from "@/lib/types"

const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const SIGNED_URL_SECONDS = 60

const VALIDATION_LABELS: Record<InvoiceDetail["validations"][number]["validation_type"], string> = {
  supplier: "Fornecedor",
  purchase_order: "Pedido",
  taxes: "Impostos",
  arrival: "Chegou",
}
const SOURCE_LABELS: Record<InvoiceDetail["validations"][number]["source"], string> = {
  xml_regex: "Leitura do XML",
  erp_odbc: "ERP",
  manual: "Manual",
}
const EVENT_LABELS: Record<InvoiceDetail["events"][number]["event_type"], string> = {
  "110111": "Cancelamento",
  "110110": "Carta de correção",
}

const taxLabel = (type: InvoiceTax["tax_type"]) => type.replace("_", " ")

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words">{children || "—"}</dd>
    </div>
  )
}

/** Trecho do XML com o número do pedido destacado. */
function HighlightedMatch({ text, order }: { text: string; order: string }) {
  const match = new RegExp(order.split("").join("\\s*")).exec(text)
  if (!match) return <>{text}</>
  return (
    <>
      {text.slice(0, match.index)}
      <mark className="rounded bg-yellow-200 px-0.5 text-black">{match[0]}</mark>
      {text.slice(match.index + match[0].length)}
    </>
  )
}

function EmptyTab({ children }: { children: ReactNode }) {
  return <p className="p-6 text-center text-sm text-muted-foreground">{children}</p>
}

function ItemsTab({ items }: { items: InvoiceDetail["items"] }) {
  if (items.length === 0) return <EmptyTab>Nenhum item no XML.</EmptyTab>
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-4">Nº</TableHead>
          <TableHead className="hidden xl:table-cell">Código</TableHead>
          <TableHead>Descrição</TableHead>
          <TableHead className="hidden xl:table-cell">NCM</TableHead>
          <TableHead className="hidden xl:table-cell">CFOP</TableHead>
          <TableHead className="text-right">Quantidade</TableHead>
          <TableHead>Un.</TableHead>
          <TableHead className="text-right">Valor unitário</TableHead>
          <TableHead className="text-right">Total</TableHead>
          <TableHead className="pr-4">Pedido do item</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((it) => (
          <TableRow key={it.id}>
            <TableCell className="pl-4">{it.item_number}</TableCell>
            <TableCell className="hidden xl:table-cell">{it.product_code ?? "—"}</TableCell>
            <TableCell className="min-w-48 whitespace-normal">
              {it.description}
              <div className="text-xs text-muted-foreground xl:hidden">
                {[it.product_code && `Código ${it.product_code}`, it.ncm && `NCM ${it.ncm}`, it.cfop && `CFOP ${it.cfop}`].filter(Boolean).join(" · ")}
              </div>
              {it.item_additional_info && <div className="text-xs text-muted-foreground">{it.item_additional_info}</div>}
            </TableCell>
            <TableCell className="hidden xl:table-cell">{it.ncm ?? "—"}</TableCell>
            <TableCell className="hidden xl:table-cell">{it.cfop ?? "—"}</TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(it.quantity)}</TableCell>
            <TableCell>{it.unit ?? "—"}</TableCell>
            <TableCell className="text-right tabular-nums">{formatUnitPrice(it.unit_price)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatCurrency(it.total_price)}</TableCell>
            <TableCell className="pr-4">{it.item_purchase_order_ref ?? "—"}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function TaxesTab({ taxes }: { taxes: InvoiceDetail["taxes"] }) {
  if (taxes.totals.length + taxes.by_item.length === 0) return <EmptyTab>Nenhum imposto no XML.</EmptyTab>
  return (
    <div className="grid grid-cols-1 gap-4">
      <dl className="grid grid-cols-2 gap-4 px-4 pt-4 sm:grid-cols-3 lg:grid-cols-6">
        {taxes.totals.map((t) => (
          <Field key={t.id} label={`Total ${taxLabel(t.tax_type)}`}>
            <span className="font-medium tabular-nums">{formatCurrency(t.tax_amount)}</span>
          </Field>
        ))}
      </dl>
      {taxes.by_item.length > 0 && (
        <Table className="border-t">
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Item</TableHead>
              <TableHead>Imposto</TableHead>
              <TableHead>CST/CSOSN</TableHead>
              <TableHead className="text-right">Base</TableHead>
              <TableHead className="text-right">Alíquota</TableHead>
              <TableHead className="pr-4 text-right">Valor</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {taxes.by_item.map((t) => (
              <TableRow key={t.id}>
                <TableCell className="pl-4">{t.item_number}</TableCell>
                <TableCell>{taxLabel(t.tax_type)}</TableCell>
                <TableCell>{t.cst ?? "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{t.tax_base === null ? "—" : formatCurrency(t.tax_base)}</TableCell>
                <TableCell className="text-right tabular-nums">{t.tax_rate === null ? "—" : `${formatNumber(t.tax_rate)}%`}</TableCell>
                <TableCell className="pr-4 text-right tabular-nums">{formatCurrency(t.tax_amount)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}

function HistoryTab({ validations, events }: Pick<InvoiceDetail, "validations" | "events">) {
  if (validations.length + events.length === 0) return <EmptyTab>Nenhum registro no histórico.</EmptyTab>
  return (
    <div className="grid grid-cols-1">
      {validations.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Data</TableHead>
              <TableHead>Validação</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead>Origem</TableHead>
              <TableHead className="pr-4">Responsável</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {validations.map((v) => (
              <TableRow key={v.id}>
                <TableCell className="pl-4 tabular-nums">{formatDateTime(v.created_at)}</TableCell>
                <TableCell>{VALIDATION_LABELS[v.validation_type]}</TableCell>
                <TableCell><StatusBadge status={v.status} /></TableCell>
                <TableCell>{SOURCE_LABELS[v.source]}</TableCell>
                <TableCell className="pr-4">{v.validated_by_name ?? "Automático"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {events.length > 0 && (
        <div className="grid gap-3 border-t p-4">
          <h3 className="font-medium">Eventos da SEFAZ</h3>
          <ul className="grid gap-3">
            {events.map((e) => (
              <li key={e.id}>
                <span className="font-medium">{EVENT_LABELS[e.event_type]}</span>
                {e.event_date && <span className="text-muted-foreground"> em {formatDateTime(e.event_date)}</span>}
                {e.description && <p className="break-words text-muted-foreground">{e.description}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function AccessKey({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error("Não foi possível copiar. Selecione a chave e copie manualmente")
    }
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="font-mono text-xs break-all sm:text-sm">{value}</span>
      <Button variant="outline" size="sm" onClick={() => void copy()}>
        {copied ? <CheckIcon /> : <CopyIcon />}
        {copied ? "Copiada" : "Copiar"}
      </Button>
    </span>
  )
}

function DownloadButton({ invoice }: { invoice: InvoiceDetail["invoice"] }) {
  const [busy, setBusy] = useState(false)
  async function download() {
    setBusy(true)
    // A política do bucket só libera a leitura para usuários ativos.
    const { data, error } = await supabase.storage
      .from("nfe-xml")
      .createSignedUrl(invoice.xml_storage_path, SIGNED_URL_SECONDS, { download: `${invoice.access_key}.xml` })
    setBusy(false)
    if (error) {
      toast.error("Não foi possível gerar o link do XML")
      return
    }
    // O link responde como anexo, então o navegador baixa sem sair da página.
    window.location.assign(data.signedUrl)
  }
  return (
    <Button variant="outline" disabled={busy} onClick={() => void download()}>
      {busy ? <Loader2Icon className="animate-spin" /> : <DownloadIcon />}
      Baixar XML
    </Button>
  )
}

function ReprocessButton({ invoiceId, onDone }: { invoiceId: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true)
    const result = await reprocessInvoices({ ids: [invoiceId] })
    setBusy(false)
    if (result.failure || result.errors.length > 0) {
      toast.error("A nota não foi reprocessada", { description: result.failure ?? result.errors[0].reason })
      return
    }
    toast.success(result.changed ? "Nota reprocessada. O pedido de compra mudou" : "Nota reprocessada. O pedido de compra continua o mesmo")
    onDone()
  }
  return (
    <Button variant="outline" disabled={busy} onClick={() => void run()}>
      {busy ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
      Reprocessar
    </Button>
  )
}

function Detail({ detail, onChanged }: { detail: InvoiceDetail; onChanged: () => void }) {
  const { profile } = useAuth()
  const { invoice, supplier, items, taxes, validations, events } = detail
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">
            Nota {invoice.invoice_number}
            <span className="font-normal text-muted-foreground">/{invoice.series}</span>
          </h1>
          <p className="text-sm text-muted-foreground">{supplier.legal_name}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {profile?.role === "admin" && <ReprocessButton invoiceId={invoice.id} onDone={onChanged} />}
          <DownloadButton invoice={invoice} />
        </div>
      </div>

      {invoice.is_cancelled && (
        <Alert variant="destructive">
          <AlertDescription>Esta nota foi cancelada pelo fornecedor e não deve ter entrada no ERP.</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Validações</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Field label="Fornecedor"><StatusBadge status={invoice.supplier_status} /></Field>
            <Field label="Pedido"><StatusBadge status={invoice.purchase_order_status} /></Field>
            <Field label="Impostos"><StatusBadge status={invoice.taxes_status} /></Field>
            <Field label="Chegou"><StatusBadge status={invoice.arrival_status} /></Field>
          </dl>
          <p className="text-xs text-muted-foreground">
            {invoice.last_erp_check_at
              ? `Última checagem do ERP: ${formatDateTime(invoice.last_erp_check_at)}`
              : "Fornecedor, Impostos e Chegou ficam aguardando até a integração com o ERP."}
          </p>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Dados da nota</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Field label="Valor total"><span className="text-base font-semibold tabular-nums">{formatCurrency(invoice.total_amount)}</span></Field>
              <Field label="Produtos">{invoice.total_products !== null && formatCurrency(invoice.total_products)}</Field>
              <Field label="Frete">{invoice.total_freight !== null && formatCurrency(invoice.total_freight)}</Field>
              <Field label="Desconto">{invoice.total_discount !== null && formatCurrency(invoice.total_discount)}</Field>
              <Field label="Emissão">{formatDateTime(invoice.issue_date)}</Field>
              <Field label="Modelo">{invoice.model}</Field>
              <div className="col-span-2"><Field label="Natureza da operação">{invoice.operation_nature}</Field></div>
              <div className="col-span-2 sm:col-span-4"><Field label="Chave de acesso"><AccessKey value={invoice.access_key} /></Field></div>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Fornecedor</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4">
              <div className="col-span-2"><Field label="Razão social">{supplier.legal_name}</Field></div>
              <Field label="Nome fantasia">{supplier.trade_name}</Field>
              <Field label={supplier.cnpj.length === 11 ? "CPF" : "CNPJ"}>{formatTaxId(supplier.cnpj)}</Field>
              <Field label="Inscrição estadual">{supplier.state_registration}</Field>
              <Field label="Cidade/UF">{[supplier.city, supplier.state].filter(Boolean).join("/")}</Field>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Pedido de compra</CardTitle>
          </CardHeader>
          <CardContent className="grid content-start gap-3">
            {invoice.purchase_order_number ? (
              <>
                <p className="flex items-center gap-2">
                  <span className="text-base font-semibold tabular-nums">{invoice.purchase_order_number}</span>
                  <StatusBadge status={invoice.purchase_order_status} />
                </p>
                {invoice.purchase_order_raw_match && (
                  <div className="grid gap-1">
                    <p className="text-xs text-muted-foreground">Trecho encontrado no XML</p>
                    <p className="rounded-md bg-muted px-2.5 py-2 break-words">
                      <HighlightedMatch text={invoice.purchase_order_raw_match} order={invoice.purchase_order_number} />
                    </p>
                  </div>
                )}
              </>
            ) : (
              <>
                <StatusBadge status={invoice.purchase_order_status} />
                <p className="text-muted-foreground">Padrão “Pedido de compra: XX/XXXXXX” não localizado no XML.</p>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="rounded-xl border bg-background text-sm">
        <Tabs defaultValue="items">
          <TabsList>
            <TabsTab value="items">Itens ({items.length})</TabsTab>
            <TabsTab value="taxes">Impostos</TabsTab>
            <TabsTab value="history">Histórico de validações</TabsTab>
          </TabsList>
          <TabsPanel value="items"><ItemsTab items={items} /></TabsPanel>
          <TabsPanel value="taxes"><TaxesTab taxes={taxes} /></TabsPanel>
          <TabsPanel value="history"><HistoryTab validations={validations} events={events} /></TabsPanel>
        </Tabs>
      </div>

      {invoice.additional_info && (
        <details className="rounded-xl border bg-background p-4 text-sm">
          <summary className="cursor-pointer pointer-coarse:py-2 font-medium">Informações complementares</summary>
          <p className="mt-3 break-words whitespace-pre-wrap text-muted-foreground">{invoice.additional_info}</p>
        </details>
      )}
    </>
  )
}

interface Result {
  id: string
  detail: InvoiceDetail | null
  failed: boolean
}

export default function InvoiceDetailPage() {
  const { id = "" } = useParams()
  const { state } = useLocation()
  const [result, setResult] = useState<Result | null>(null)

  const load = useCallback(async () => {
    if (!UUID_RE.test(id)) {
      setResult({ id, detail: null, failed: false })
      return
    }
    const { data, error } = await supabase.rpc("get_invoice_detail", { p_invoice_id: id })
    setResult({ id, detail: data as InvoiceDetail | null, failed: !!error })
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  // Volta para a lista com os filtros que a pessoa estava usando.
  const listSearch = (state as { listSearch?: string } | null)?.listSearch
  const listUrl = `/notas-pendentes${listSearch ? `?${listSearch}` : ""}`
  const current = result?.id === id ? result : null
  const detail = current?.detail?.invoice.entry_status === "pending_entry" ? current.detail : null

  return (
    <div className="mx-auto grid max-w-6xl grid-cols-1 gap-5">
      <Link to={listUrl} className="flex items-center gap-1.5 justify-self-start text-sm text-muted-foreground hover:text-foreground pointer-coarse:py-2.5">
        <ArrowLeftIcon className="size-4" />
        Notas pendentes
      </Link>

      {!current && (
        <div className="grid gap-5" aria-label="Carregando nota">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      )}

      {current?.failed && <LoadError message="Não foi possível carregar a nota." onRetry={load} />}

      {current && !current.failed && !detail && (
        <div className="grid justify-items-center gap-3 rounded-xl border bg-background p-8 text-center text-sm">
          <p className="text-muted-foreground">Nota não encontrada ou já lançada no ERP.</p>
          <Link to={listUrl} className="font-medium underline underline-offset-4">
            Ver notas pendentes
          </Link>
        </div>
      )}

      {detail && <Detail detail={detail} onChanged={() => void load()} />}
    </div>
  )
}
