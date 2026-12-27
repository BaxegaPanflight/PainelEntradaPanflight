// reprocess-invoice-xml — relê o XML guardado e reaplica a leitura e o padrão do pedido (docs/FUNCTIONS.md).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2"
import { getCaller, serviceClient } from "../_shared/auth.ts"
import { corsHeaders, errorResponse, json } from "../_shared/http.ts"
import { decodeXml, findPurchaseOrder, InvalidXmlError, parseXml } from "../_shared/nfe.ts"

// Poucas notas por chamada para caber no limite de processamento da função; o painel chama em sequência.
const MAX_INVOICES = 50
const PARALLEL = 5
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const ORDER_STATUSES = ["pending", "ok", "not_ok"]

interface Invoice {
  id: string
  xml_storage_path: string
}
interface Selection {
  invoices: Invoice[]
  missing: string[]
  /** Cursor da próxima chamada, quando o filtro ainda tem notas. */
  next: string | null
}

const REASONS: Record<string, string> = {
  not_found: "Nota não encontrada",
  not_pending: "Nota já lançada no ERP",
  wrong_xml: "O arquivo guardado é de outra nota",
}

/** Lê e valida o corpo; devolve uma mensagem quando ele é inválido. */
function readBody(body: unknown): { ids: string[] } | { orderStatus: string | null; after: string | null } | string {
  const { invoice_ids: ids, filter, after } = (body ?? {}) as Record<string, unknown>
  if (Array.isArray(ids)) {
    if (ids.length === 0 || ids.length > MAX_INVOICES) return `Envie de 1 a ${MAX_INVOICES} notas por vez`
    if (!ids.every((id) => typeof id === "string" && UUID_RE.test(id))) return "Identificação de nota inválida"
    return { ids: [...new Set(ids.map((id: string) => id.toLowerCase()))] }
  }
  if (!filter || typeof filter !== "object") return "Informe as notas ou um filtro"
  const orderStatus = (filter as Record<string, unknown>).purchase_order_status ?? null
  if (orderStatus !== null && !ORDER_STATUSES.includes(orderStatus as string)) return "Filtro inválido"
  if (after != null && (typeof after !== "string" || !UUID_RE.test(after))) return "Continuação inválida"
  return { orderStatus: orderStatus as string | null, after: (after as string | undefined) ?? null }
}

async function selectInvoices(db: SupabaseClient, input: Exclude<ReturnType<typeof readBody>, string>): Promise<Selection> {
  if ("ids" in input) {
    const { data, error } = await db.from("invoices").select("id, xml_storage_path").in("id", input.ids)
    if (error) throw error
    const found = new Set(data.map((i) => i.id))
    return { invoices: data, missing: input.ids.filter((id) => !found.has(id)), next: null }
  }
  let query = db
    .from("invoices")
    .select("id, xml_storage_path")
    .eq("entry_status", "pending_entry")
    .eq("is_cancelled", false)
    .order("id")
    .limit(MAX_INVOICES + 1)
  if (input.orderStatus) query = query.eq("purchase_order_status", input.orderStatus)
  if (input.after) query = query.gt("id", input.after)
  const { data, error } = await query
  if (error) throw error
  const invoices = data.slice(0, MAX_INVOICES)
  return { invoices, missing: [], next: data.length > MAX_INVOICES ? invoices[invoices.length - 1].id : null }
}

/** Reprocessa uma nota. Devolve se o pedido mudou, ou o motivo da falha. */
async function reprocess(db: SupabaseClient, invoice: Invoice, regex: string, actorId: string): Promise<{ changed: boolean } | { reason: string }> {
  const { data: file, error: fileError } = await db.storage.from("nfe-xml").download(invoice.xml_storage_path)
  if (fileError) {
    console.error("xml download failed", invoice.id, fileError)
    return { reason: "Arquivo XML não encontrado" }
  }
  try {
    const parsed = parseXml(decodeXml(new Uint8Array(await file.arrayBuffer())))
    if (parsed.kind !== "nfe") return { reason: "XML inválido" }
    const order = findPurchaseOrder(parsed.text, regex)
    const { data, error } = await db
      .rpc("reprocess_invoice_payload", {
        p_invoice_id: invoice.id,
        p_actor_id: actorId,
        p_payload: {
          ...parsed.nfe,
          purchase_order_number: order?.number ?? null,
          purchase_order_raw_match: order?.rawMatch ?? null,
          purchase_order_regex: regex,
        },
      })
      .single<{ status: string; changed: boolean }>()
    if (error) throw error
    return data.status === "processed" ? { changed: data.changed } : { reason: REASONS[data.status] ?? "Não foi possível reprocessar" }
  } catch (error) {
    if (error instanceof InvalidXmlError) return { reason: "XML inválido" }
    console.error("reprocess failed", invoice.id, error)
    return { reason: "Não foi possível reprocessar" }
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })
  if (req.method !== "POST") return errorResponse(405, "method_not_allowed")

  try {
    const db = serviceClient()
    const caller = await getCaller(req, db)
    if (!caller) return errorResponse(401, "unauthorized")
    if (caller.role !== "admin") return errorResponse(403, "forbidden", "Somente administradores podem reprocessar notas")

    const input = readBody(await req.json().catch(() => null))
    if (typeof input === "string") return errorResponse(400, "invalid_request", input)

    const { data: settings, error: settingsError } = await db.from("company_settings").select("purchase_order_regex").maybeSingle()
    if (settingsError) throw settingsError
    if (!settings) return errorResponse(409, "settings_missing", "Cadastre os dados da empresa em Configurações")

    const { invoices, missing, next } = await selectInvoices(db, input)
    const errors = missing.map((id) => ({ invoice_id: id, reason: REASONS.not_found }))
    let processed = 0
    let changed = 0
    const queue = [...invoices]
    await Promise.all(
      Array.from({ length: PARALLEL }, async () => {
        for (let invoice = queue.shift(); invoice; invoice = queue.shift()) {
          const result = await reprocess(db, invoice, settings.purchase_order_regex, caller.id)
          if ("reason" in result) {
            errors.push({ invoice_id: invoice.id, reason: result.reason })
            continue
          }
          processed++
          if (result.changed) changed++
        }
      }),
    )
    return json({ processed, changed, errors, next })
  } catch (error) {
    console.error("reprocess-invoice-xml failed", error)
    return errorResponse(500, "internal_error", "Não foi possível reprocessar. Tente novamente")
  }
})
