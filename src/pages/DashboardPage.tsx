import { useCallback, useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { LoadError, RealtimeIndicator } from "@/components/InvoiceListParts"
import { Skeleton } from "@/components/ui/skeleton"
import { formatCurrency, formatDateTime, todayIso } from "@/lib/format"
import { supabase } from "@/lib/supabase"
import { useTableChanges } from "@/lib/useTableChanges"

interface Summary {
  pending_count: number
  without_po_count: number
  pending_total_amount: number
  imported_today: number
  has_invoices: boolean
}

export default function DashboardPage() {
  const [summary, setSummary] = useState<{ data: Summary; at: string } | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("get_dashboard_summary")
    setFailed(!!error)
    if (!error) setSummary({ data: data as Summary, at: new Date().toISOString() })
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const realtime = useTableChanges("invoices", () => void load())

  const data = summary?.data
  const count = (n: number) => n.toLocaleString("pt-BR")
  const cards = data && [
    { label: "Notas pendentes", value: count(data.pending_count), hint: "Ainda sem entrada no ERP", to: "/notas-pendentes" },
    { label: "Sem pedido de compra", value: count(data.without_po_count), hint: "Pedido não encontrado no XML", to: "/notas-pendentes?pedido=not_ok" },
    { label: "Valor total pendente", value: formatCurrency(data.pending_total_amount), hint: "Soma das notas pendentes", to: "/notas-pendentes" },
    { label: "Importadas hoje", value: count(data.imported_today), hint: "Pendentes que chegaram hoje", to: `/notas-pendentes?importada_desde=${todayIso()}` },
  ]

  return (
    <div className="mx-auto grid max-w-6xl grid-cols-1 gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Resumo</h1>
          <p className="text-sm text-muted-foreground">
            {summary ? `Atualizado em ${formatDateTime(summary.at)}` : "Números das notas pendentes de entrada."}
          </p>
        </div>
        <RealtimeIndicator status={realtime} />
      </div>

      {failed && <LoadError message="Não foi possível carregar o resumo." onRetry={() => void load()} />}

      {!cards && !failed && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Carregando resumo">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      )}

      {cards && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map((c) => (
            <Link
              key={c.label}
              to={c.to}
              className="grid content-start gap-1 rounded-xl border bg-background p-4 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span className="text-sm text-muted-foreground">{c.label}</span>
              <span className="text-2xl font-semibold tabular-nums">{c.value}</span>
              <span className="text-xs text-muted-foreground">{c.hint}</span>
            </Link>
          ))}
        </div>
      )}

      {data && !data.has_invoices && (
        <p className="rounded-xl border bg-background p-6 text-center text-sm text-muted-foreground">Ainda não há notas importadas.</p>
      )}
    </div>
  )
}
