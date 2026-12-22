// agent-ingest-xml — recebe um XML da pasta, valida, grava a nota ou o evento e registra o log (docs/FUNCTIONS.md).
import { serveAgent, sha256Hex, type AgentContext } from "../_shared/agent.ts"
import { errorResponse, json } from "../_shared/http.ts"
import { decodeXml, type DocumentKind, findPurchaseOrder, InvalidXmlError, type ParsedXml, parseXml } from "../_shared/nfe.ts"

const MAX_BYTES = 5 * 1024 * 1024
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const HASH_RE = /^[0-9a-f]{64}$/
const AUTHORIZED_NFE = ["100", "150"]
const REGISTERED_EVENT = ["135", "136", "155"]

interface Result {
  status: "imported" | "duplicate" | "rejected" | "error"
  document_kind: DocumentKind | null
  access_key?: string | null
  invoice_id?: string | null
  purchase_order_number?: string | null
  reason?: string | null
  storage_path?: string | null
}

interface Settings {
  company_cnpj: string
  purchase_order_regex: string
}

type Db = AgentContext["db"]

function decodeBase64(content: string): Uint8Array<ArrayBuffer> | null {
  try {
    const binary = atob(content)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}

async function upload(db: Db, path: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  const { error } = await db.storage.from("nfe-xml").upload(path, bytes, { contentType: "application/xml", upsert: true })
  if (error) throw error
}

/** Dado do XML que o banco não aceita (classes 22 e 23): problema do arquivo, não do servidor. */
const isDataError = (error: { code?: string }) => /^2[23]/.test(error.code ?? "")

async function importNfe(
  db: Db,
  agentId: string,
  settings: Settings,
  parsed: Extract<ParsedXml, { kind: "nfe" }>,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<Result> {
  const { nfe, protocolStatus, text } = parsed
  const base = { document_kind: "nfe" as const, access_key: nfe.access_key }

  if (nfe.recipient_cnpj !== settings.company_cnpj) {
    return { ...base, status: "rejected", reason: "Destinatário diferente do CNPJ da empresa" }
  }
  if (protocolStatus && !AUTHORIZED_NFE.includes(protocolStatus)) {
    return { ...base, status: "rejected", reason: `NF-e não autorizada pela SEFAZ (cStat ${protocolStatus})` }
  }

  const { data: existing, error: existingError } = await db.from("invoices").select("id").eq("access_key", nfe.access_key).maybeSingle()
  if (existingError) throw existingError
  if (existing) return { ...base, status: "duplicate", invoice_id: existing.id, reason: "Nota já importada" }

  const order = findPurchaseOrder(text, settings.purchase_order_regex)
  const [year, month] = nfe.issue_date.split("-")
  if (!/^\d{4}$/.test(year) || !/^\d{2}$/.test(month ?? "")) {
    return { ...base, status: "error", reason: "Dados da nota inválidos" }
  }
  const storagePath = `nfe/${year}/${month}/${nfe.access_key}.xml`
  await upload(db, storagePath, bytes)

  const { data, error } = await db
    .rpc("ingest_invoice_payload", {
      p_agent_id: agentId,
      p_payload: {
        ...nfe,
        xml_storage_path: storagePath,
        purchase_order_number: order?.number ?? null,
        purchase_order_raw_match: order?.rawMatch ?? null,
        purchase_order_regex: settings.purchase_order_regex,
      },
    })
    .single<{ status: "imported" | "duplicate"; invoice_id: string }>()
  if (error) {
    if (!isDataError(error)) throw error
    console.error("invoice data refused", nfe.access_key, error)
    return { ...base, status: "error", reason: "Dados da nota inválidos", storage_path: storagePath }
  }
  return {
    ...base,
    status: data.status,
    invoice_id: data.invoice_id,
    purchase_order_number: order?.number ?? null,
    reason: data.status === "duplicate" ? "Nota já importada" : null,
    storage_path: storagePath,
  }
}

async function importEvent(
  db: Db,
  parsed: Extract<ParsedXml, { kind: "cancellation_event" | "correction_event" }>,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<Result> {
  const { event, kind, protocolStatus } = parsed
  const base = { document_kind: kind, access_key: event.access_key }
  if (!protocolStatus || !REGISTERED_EVENT.includes(protocolStatus)) {
    return { ...base, status: "rejected", reason: "Evento não registrado pela SEFAZ" }
  }

  const storagePath = `events/${event.access_key}_${event.event_type}_${event.event_sequence}.xml`
  await upload(db, storagePath, bytes)
  const { data, error } = await db
    .from("invoice_events")
    .upsert({ ...event, xml_storage_path: storagePath }, { onConflict: "access_key,event_type,event_sequence", ignoreDuplicates: true })
    .select("id")
  if (error) {
    if (!isDataError(error)) throw error
    console.error("event data refused", event.access_key, error)
    return { ...base, status: "error", reason: "Dados do evento inválidos", storage_path: storagePath }
  }

  const { data: invoice, error: invoiceError } = await db.from("invoices").select("id").eq("access_key", event.access_key).maybeSingle()
  if (invoiceError) throw invoiceError
  const isNew = data.length > 0
  return {
    ...base,
    status: isNew ? "imported" : "duplicate",
    invoice_id: invoice?.id ?? null,
    reason: isNew ? null : "Evento já importado",
    storage_path: storagePath,
  }
}

async function processFile(db: Db, agentId: string, settings: Settings, fileHash: string, bytes: Uint8Array<ArrayBuffer> | null): Promise<Result> {
  if (!bytes || (await sha256Hex(bytes)) !== fileHash) {
    return { status: "error", document_kind: null, reason: "Hash divergente" }
  }

  const { data: known, error: knownError } = await db
    .from("xml_import_logs")
    .select("document_kind, access_key, invoice_id")
    .eq("file_hash", fileHash)
    .eq("status", "imported")
    .limit(1)
    .maybeSingle()
  if (knownError) throw knownError
  if (known) return { ...known, status: "duplicate", reason: "Arquivo já importado" }

  let parsed: ParsedXml
  try {
    parsed = parseXml(decodeXml(bytes))
  } catch (error) {
    if (!(error instanceof InvalidXmlError)) throw error
    console.warn("invalid xml", fileHash, error.message)
    const storagePath = `rejected/${fileHash}.xml`
    await upload(db, storagePath, bytes)
    return { status: "error", document_kind: null, reason: "XML inválido", storage_path: storagePath }
  }

  if (parsed.kind === "other") return { status: "rejected", document_kind: "other", reason: "Não é NF-e" }
  return parsed.kind === "nfe" ? importNfe(db, agentId, settings, parsed, bytes) : importEvent(db, parsed, bytes)
}

serveAgent(async ({ agentId, db, body }) => {
  const { batch_id: batchId, file_name: fileName, file_hash: fileHash, content_base64: content } = body
  if (typeof batchId !== "string" || !UUID_RE.test(batchId)) return errorResponse(400, "invalid_batch_id")
  if (typeof fileName !== "string" || !fileName.trim()) return errorResponse(400, "invalid_file_name")
  if (typeof fileHash !== "string" || !HASH_RE.test(fileHash)) return errorResponse(400, "invalid_file_hash")
  if (typeof content !== "string" || !content) return errorResponse(400, "invalid_content")
  if (content.length > Math.ceil(MAX_BYTES / 3) * 4) return errorResponse(413, "file_too_large", "Limite de 5 MB por arquivo")

  const { data: batch, error: batchError } = await db
    .from("xml_import_batches")
    .select("id")
    .eq("id", batchId)
    .eq("agent_id", agentId)
    .maybeSingle()
  if (batchError) throw batchError
  if (!batch) return errorResponse(403, "batch_not_allowed")

  const { data: settings, error: settingsError } = await db
    .from("company_settings")
    .select("company_cnpj, purchase_order_regex")
    .maybeSingle<Settings>()
  if (settingsError) throw settingsError
  if (!settings) return errorResponse(503, "settings_missing", "Cadastre os dados da empresa no painel")

  const result = await processFile(db, agentId, settings, fileHash, decodeBase64(content))

  const { error: logError } = await db.rpc("log_xml_import", {
    p_batch_id: batchId,
    p_file_name: fileName.trim().slice(0, 255),
    p_file_hash: fileHash,
    p_status: result.status,
    p_document_kind: result.document_kind,
    p_access_key: result.access_key ?? null,
    p_reason: result.reason ?? null,
    p_invoice_id: result.invoice_id ?? null,
    p_storage_path: result.storage_path ?? null,
  })
  if (logError) throw logError

  return json({
    status: result.status,
    document_kind: result.document_kind,
    access_key: result.access_key ?? null,
    invoice_id: result.invoice_id ?? null,
    purchase_order_number: result.purchase_order_number ?? null,
    reason: result.reason ?? null,
  })
})
