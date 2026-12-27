import { toast } from "sonner"
import { functionErrorMessage } from "@/lib/functions"
import { supabase } from "@/lib/supabase"

interface ReprocessResponse {
  processed: number
  changed: number
  errors: { invoice_id: string; reason: string }[]
  next: string | null
}

export interface ReprocessResult extends Omit<ReprocessResponse, "next"> {
  /** Motivo de a sequência ter parado antes do fim. */
  failure: string | null
}

const MAX_PER_CALL = 50

/** Relê o XML guardado das notas. A função aceita poucas por vez, então as chamadas seguem em sequência. */
export async function reprocessInvoices(
  target: { ids: string[] } | { allPending: true },
  onProgress?: (done: number) => void,
): Promise<ReprocessResult> {
  const total: ReprocessResult = { processed: 0, changed: 0, errors: [], failure: null }
  let position = 0
  let after: string | null = null
  for (;;) {
    const body: Record<string, unknown> =
      "ids" in target ? { invoice_ids: target.ids.slice(position, position + MAX_PER_CALL) } : { filter: {}, after }
    const { data, error } = await supabase.functions.invoke<ReprocessResponse>("reprocess-invoice-xml", { body })
    if (error || !data) {
      total.failure = await functionErrorMessage(error, "Não foi possível reprocessar. Tente novamente")
      return total
    }
    total.processed += data.processed
    total.changed += data.changed
    total.errors.push(...data.errors)
    onProgress?.(total.processed + total.errors.length)

    position += MAX_PER_CALL
    after = data.next
    if ("ids" in target ? position >= target.ids.length : !after) return total
  }
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`

/** Aviso com o resultado de um reprocessamento em lote. */
export function showReprocessResult({ processed, changed, errors, failure }: ReprocessResult) {
  const summary = `${plural(processed, "nota reprocessada", "notas reprocessadas")}, ${plural(changed, "pedido mudou", "pedidos mudaram")}`
  if (failure) {
    toast.error(failure, { description: processed > 0 ? `Antes da falha: ${summary}.` : undefined })
  } else if (errors.length > 0) {
    const reasons = [...new Set(errors.map((e) => e.reason))].join("; ")
    toast.warning(summary, { description: `${plural(errors.length, "nota falhou", "notas falharam")}: ${reasons}.` })
  } else {
    toast.success(summary)
  }
}
