// Leitura do XML de NF-e e de eventos (sem rede nem banco, para poder ser testada isolada).
import { DOMParser, type Document, type Element, type Node } from "npm:@xmldom/xmldom@0.9.8"

export type DocumentKind = "nfe" | "cancellation_event" | "correction_event" | "other"

export interface TaxRow {
  item_number: number | null
  tax_type: "ICMS" | "ICMS_ST" | "IPI" | "PIS" | "COFINS" | "FCP"
  tax_base: string | null
  tax_rate: string | null
  tax_amount: string
  cst: string | null
}

export interface NfePayload {
  access_key: string
  invoice_number: string
  series: string
  model: string | null
  issue_date: string
  recipient_cnpj: string | null
  operation_nature: string | null
  total_products: string | null
  total_freight: string | null
  total_discount: string | null
  total_amount: string
  additional_info: string | null
  supplier: {
    cnpj: string
    legal_name: string
    trade_name: string | null
    state_registration: string | null
    city: string | null
    state: string | null
  }
  items: Record<string, string | number | null>[]
  taxes: TaxRow[]
}

export interface EventPayload {
  access_key: string
  event_type: "110111" | "110110"
  event_sequence: number
  event_date: string | null
  description: string | null
}

export type ParsedXml =
  | { kind: "nfe"; protocolStatus: string | null; nfe: NfePayload; text: string }
  | { kind: "cancellation_event" | "correction_event"; protocolStatus: string | null; event: EventPayload }
  | { kind: "other" }

/** XML malformado ou sem os campos obrigatórios. */
export class InvalidXmlError extends Error {}

// Desde julho/2026 a raiz do CNPJ (e, com ela, 12 posições da chave) pode ter letras.
const ACCESS_KEY_RE = /^[0-9]{6}[0-9A-Z]{12}[0-9]{26}$/

/** Decodifica os bytes conforme a declaração do XML (UTF-8 por padrão). */
export function decodeXml(bytes: Uint8Array): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 200))
  const label = /^[^<]*<\?xml[^>]*encoding=["']([\w-]+)["']/i.exec(head)?.[1] ?? "utf-8"
  try {
    return new TextDecoder(label, { fatal: true }).decode(bytes)
  } catch {
    throw new InvalidXmlError("encoding")
  }
}

function children(node: Element | null, name?: string): Element[] {
  const out: Element[] = []
  for (let n: Node | null = node?.firstChild ?? null; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (!name || (n as Element).localName === name)) out.push(n as Element)
  }
  return out
}

/** Desce pelo caminho de filhos diretos: path(el, "ide", "nNF"). */
function path(node: Element | null, ...names: string[]): Element | null {
  return names.reduce<Element | null>((el, name) => children(el, name)[0] ?? null, node)
}

function value(node: Element | null, ...names: string[]): string | null {
  return path(node, ...names)?.textContent?.trim() || null
}

function required(node: Element | null, ...names: string[]): string {
  const v = value(node, ...names)
  if (!v) throw new InvalidXmlError(names.join("/"))
  return v
}

function findFirst(node: Element, name: string): Element | null {
  if (node.localName === name) return node
  for (const child of children(node)) {
    const found = findFirst(child, name)
    if (found) return found
  }
  return null
}

/** Texto de todos os nós, separado por espaço e com espaços normalizados. */
function allText(root: Node): string {
  const parts: string[] = []
  const walk = (node: Node) => {
    if (node.nodeType === 3 || node.nodeType === 4) parts.push(node.nodeValue ?? "")
    for (let n = node.firstChild; n; n = n.nextSibling) walk(n)
  }
  walk(root)
  return parts.join(" ").replace(/\s+/g, " ").trim()
}

function accessKey(raw: string | null): string {
  const key = (raw ?? "").replace(/^NFe/, "")
  if (!ACCESS_KEY_RE.test(key)) throw new InvalidXmlError("chave de acesso")
  return key
}

function itemTaxes(det: Element, itemNumber: number): TaxRow[] {
  const rows: TaxRow[] = []
  const add = (tax_type: TaxRow["tax_type"], group: Element, cst: string | null, base: string, rate: string, amount: string) =>
    rows.push({
      item_number: itemNumber,
      tax_type,
      tax_base: value(group, base),
      tax_rate: value(group, rate),
      tax_amount: value(group, amount) ?? "0",
      cst,
    })

  const imposto = path(det, "imposto")
  const icms = children(path(imposto, "ICMS"))[0]
  if (icms) {
    const cst = value(icms, "CST") ?? value(icms, "CSOSN")
    add("ICMS", icms, cst, "vBC", "pICMS", "vICMS")
    if (value(icms, "vICMSST")) add("ICMS_ST", icms, cst, "vBCST", "pICMSST", "vICMSST")
    if (value(icms, "vFCP")) add("FCP", icms, cst, "vBCFCP", "pFCP", "vFCP")
  }
  const ipi = path(imposto, "IPI", "IPITrib") ?? path(imposto, "IPI", "IPINT")
  if (ipi) add("IPI", ipi, value(ipi, "CST"), "vBC", "pIPI", "vIPI")
  const pis = children(path(imposto, "PIS"))[0]
  if (pis) add("PIS", pis, value(pis, "CST"), "vBC", "pPIS", "vPIS")
  const cofins = children(path(imposto, "COFINS"))[0]
  if (cofins) add("COFINS", cofins, value(cofins, "CST"), "vBC", "pCOFINS", "vCOFINS")
  return rows
}

function parseNfe(infNFe: Element): NfePayload {
  const ide = path(infNFe, "ide")
  const emit = path(infNFe, "emit")
  const dest = path(infNFe, "dest")
  const total = path(infNFe, "total", "ICMSTot")
  const infAdic = path(infNFe, "infAdic")

  const totalTax = (tax_type: TaxRow["tax_type"], amount: string, base?: string): TaxRow => ({
    item_number: null,
    tax_type,
    tax_base: base ? value(total, base) : null,
    tax_rate: null,
    tax_amount: value(total, amount) ?? "0",
    cst: null,
  })
  const taxes: TaxRow[] = [
    totalTax("ICMS", "vICMS", "vBC"),
    totalTax("ICMS_ST", "vST", "vBCST"),
    totalTax("IPI", "vIPI"),
    totalTax("PIS", "vPIS"),
    totalTax("COFINS", "vCOFINS"),
    totalTax("FCP", "vFCP"),
  ]

  const dets = children(infNFe, "det")
  if (dets.length === 0) throw new InvalidXmlError("det")
  const items = dets.map((det, index) => {
    const itemNumber = Number(det.getAttribute("nItem")) || index + 1
    const prod = path(det, "prod")
    taxes.push(...itemTaxes(det, itemNumber))
    return {
      item_number: itemNumber,
      product_code: value(prod, "cProd"),
      description: required(prod, "xProd"),
      ncm: value(prod, "NCM"),
      cfop: value(prod, "CFOP"),
      unit: value(prod, "uCom"),
      quantity: required(prod, "qCom"),
      unit_price: required(prod, "vUnCom"),
      total_price: required(prod, "vProd"),
      item_additional_info: value(det, "infAdProd"),
      item_purchase_order_ref: value(prod, "xPed"),
    }
  })

  // Produtor rural pode emitir com CPF; ele ocupa o mesmo campo do CNPJ.
  const supplierDoc = value(emit, "CNPJ") ?? required(emit, "CPF")
  const oldIssueDate = value(ide, "dEmi")
  return {
    access_key: accessKey(infNFe.getAttribute("Id")),
    invoice_number: required(ide, "nNF"),
    series: required(ide, "serie"),
    model: value(ide, "mod"),
    issue_date: value(ide, "dhEmi") ?? (oldIssueDate ? `${oldIssueDate}T00:00:00-03:00` : required(ide, "dhEmi")),
    recipient_cnpj: value(dest, "CNPJ"),
    operation_nature: value(ide, "natOp"),
    total_products: value(total, "vProd"),
    total_freight: value(total, "vFrete"),
    total_discount: value(total, "vDesc"),
    total_amount: required(total, "vNF"),
    additional_info: [value(infAdic, "infCpl"), value(infAdic, "infAdFisco")].filter(Boolean).join("\n") || null,
    supplier: {
      cnpj: supplierDoc,
      legal_name: required(emit, "xNome"),
      trade_name: value(emit, "xFant"),
      state_registration: value(emit, "IE"),
      city: value(emit, "enderEmit", "xMun"),
      state: value(emit, "enderEmit", "UF"),
    },
    items,
    taxes,
  }
}

export function parseXml(xml: string): ParsedXml {
  // NF-e não usa DTD; recusar evita abuso de entidades.
  if (/<!DOCTYPE/i.test(xml)) throw new InvalidXmlError("DOCTYPE")
  let doc: Document
  try {
    doc = new DOMParser({
      onError: (level, message) => {
        if (level !== "warning") throw new Error(message)
      },
    }).parseFromString(xml.replace(/^\uFEFF/, "").trim(), "text/xml")
  } catch {
    throw new InvalidXmlError("malformado")
  }
  const root = doc.documentElement
  if (!root) throw new InvalidXmlError("vazio")

  if (root.localName === "nfeProc" || root.localName === "NFe") {
    const infNFe = findFirst(root, "infNFe")
    if (!infNFe) throw new InvalidXmlError("infNFe")
    return {
      kind: "nfe",
      protocolStatus: value(root, "protNFe", "infProt", "cStat"),
      nfe: parseNfe(infNFe),
      text: allText(root),
    }
  }

  if (root.localName === "procEventoNFe") {
    const inf = path(root, "evento", "infEvento")
    const type = value(inf, "tpEvento")
    if (type === "110111" || type === "110110") {
      const detail = path(inf, "detEvento")
      return {
        kind: type === "110111" ? "cancellation_event" : "correction_event",
        protocolStatus: value(root, "retEvento", "infEvento", "cStat"),
        event: {
          access_key: accessKey(value(inf, "chNFe")),
          event_type: type,
          event_sequence: Number(value(inf, "nSeqEvento")) || 1,
          event_date: value(inf, "dhEvento"),
          description: value(detail, "xJust") ?? value(detail, "xCorrecao") ?? value(detail, "descEvento"),
        },
      }
    }
  }
  return { kind: "other" }
}

/** Procura o pedido de compra no texto. O grupo 1 da regex precisa resultar em XX/XXXXXX. */
export function findPurchaseOrder(text: string, regex: string): { number: string; rawMatch: string } | null {
  const match = new RegExp(regex, "i").exec(text)
  const number = match?.[1]?.replace(/\s/g, "")
  if (!match || !number || !/^\d{2}\/\d{6}$/.test(number)) return null
  return { number, rawMatch: text.slice(Math.max(0, match.index - 40), match.index + match[0].length + 40) }
}
