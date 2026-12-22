// Rodar: npx deno test --no-lock --node-modules-dir=none supabase/tests   (notas fictícias, sem rede)
import { assertEquals, assertThrows } from "jsr:@std/assert@1"
import { decodeXml, findPurchaseOrder, InvalidXmlError, parseXml } from "../functions/_shared/nfe.ts"
import { EVENT_XML, KEY, NFE_XML } from "./fixtures.ts"

const REGEX = String.raw`pedido\s*de\s*compra\s*:?\s*(\d{2}\s*/\s*\d{6})`

function nfe(xml: string) {
  const parsed = parseXml(xml)
  if (parsed.kind !== "nfe") throw new Error(`esperava nfe, veio ${parsed.kind}`)
  return parsed
}

Deno.test("lê cabeçalho, fornecedor e itens", () => {
  const { nfe: n, protocolStatus } = nfe(NFE_XML)
  assertEquals(protocolStatus, "100")
  assertEquals(n.access_key, KEY)
  assertEquals([n.invoice_number, n.series, n.model, n.issue_date], ["1234", "1", "55", "2026-12-10T09:30:00-03:00"])
  assertEquals(n.recipient_cnpj, "11222333000181")
  assertEquals(n.total_amount, "1150.00")
  assertEquals(n.supplier.legal_name, "FORNECEDOR FICTÍCIO & CIA LTDA")
  assertEquals(n.supplier.city, "São Paulo")
  assertEquals(n.items.map((i) => [i.item_number, i.description, i.quantity]), [[1, "PARAFUSO TESTE", "10.0000"], [2, "PORCA TESTE", "5.0000"]])
})

Deno.test("lê impostos do total e dos itens", () => {
  const { taxes } = nfe(NFE_XML).nfe
  assertEquals(taxes.filter((t) => t.item_number === null).map((t) => [t.tax_type, t.tax_amount]), [
    ["ICMS", "180.00"], ["ICMS_ST", "20.00"], ["IPI", "50.00"], ["PIS", "16.50"], ["COFINS", "76.00"], ["FCP", "0.00"],
  ])
  assertEquals(taxes.filter((t) => t.item_number === 1).map((t) => [t.tax_type, t.cst, t.tax_rate, t.tax_amount]), [
    ["ICMS", "10", "18.00", "90.00"], ["ICMS_ST", "10", "18.00", "20.00"], ["IPI", "50", "5.00", "50.00"],
    ["PIS", "01", "1.65", "16.50"], ["COFINS", "01", "7.60", "76.00"],
  ])
  // Simples Nacional: CSOSN no lugar do CST, sem valor de ICMS.
  assertEquals(taxes.filter((t) => t.item_number === 2).map((t) => [t.tax_type, t.cst, t.tax_amount]), [
    ["ICMS", "102", "0"], ["IPI", "53", "0"], ["PIS", "07", "0"], ["COFINS", "07", "0"],
  ])
})

Deno.test("acha o pedido de compra em qualquer nó, com espaços e quebras", () => {
  assertEquals(findPurchaseOrder(nfe(NFE_XML).text, REGEX)?.number, "12/004581")
  const noItem = NFE_XML.replace("Pedido de compra: 12/004581", "sem dados").replace("<infAdProd>obs</infAdProd>", "<infAdProd>PEDIDO  DE\n COMPRA 34 / 000009</infAdProd>")
  assertEquals(findPurchaseOrder(nfe(noItem).text, REGEX)?.number, "34/000009")
  assertEquals(findPurchaseOrder(nfe(NFE_XML.replace("12/004581", "004581")).text, REGEX), null)
  // Não pode juntar números de campos vizinhos nem aceitar outro formato.
  assertEquals(findPurchaseOrder("Pedido de compra: 123", String.raw`compra: (\d+)`), null)
})

Deno.test("aceita NFe sem protocolo, prefixo de namespace, CDATA e CNPJ com letras", () => {
  const semProtocolo = NFE_XML.replace(/<\/?nfeProc[^>]*>/g, "").replace(/<protNFe[\s\S]*<\/protNFe>/, "")
  assertEquals(nfe(semProtocolo).protocolStatus, null)
  const prefixo = NFE_XML.replace(/<(\/?)([A-Za-z])/g, "<$1n:$2").replace(/xmlns=/g, "xmlns:n=")
  assertEquals(nfe(prefixo).nfe.access_key, KEY)
  const cdata = NFE_XML.replace("Pedido de compra: 12/004581", "<![CDATA[Pedido de compra: 12/004581]]>")
  assertEquals(findPurchaseOrder(nfe(cdata).text, REGEX)?.number, "12/004581")
  const letras = KEY.slice(0, 6) + "12ABC34501DE" + KEY.slice(18)
  assertEquals(nfe(NFE_XML.replaceAll(KEY, letras)).nfe.access_key, letras)
})

Deno.test("lê cancelamento e carta de correção", () => {
  const cancel = parseXml(EVENT_XML)
  if (cancel.kind !== "cancellation_event") throw new Error(cancel.kind)
  assertEquals(cancel.protocolStatus, "135")
  assertEquals(cancel.event, {
    access_key: KEY, event_type: "110111", event_sequence: 1,
    event_date: "2026-12-11T10:00:00-03:00", description: "Erro no pedido, nota de teste",
  })
  const cce = parseXml(EVENT_XML.replaceAll("110111", "110110").replaceAll("xJust", "xCorrecao"))
  assertEquals(cce.kind, "correction_event")
})

Deno.test("classifica outros documentos", () => {
  assertEquals(parseXml("<cteProc/>").kind, "other")
  assertEquals(parseXml(EVENT_XML.replaceAll("110111", "210200")).kind, "other")
})

Deno.test("recusa XML inválido", () => {
  for (const xml of [
    "", "nao e xml", NFE_XML.slice(0, 900), NFE_XML.replace("</emit>", ""), NFE_XML.replace("<nNF>1234</nNF>", ""),
    NFE_XML.replaceAll(KEY, "123"), `<!DOCTYPE x [<!ENTITY a "b">]>${NFE_XML.replace(/^<\?xml.*\?>/, "")}`,
  ]) assertThrows(() => parseXml(xml), InvalidXmlError)
})

Deno.test("decodifica ISO-8859-1, UTF-8 e BOM", () => {
  const latin = NFE_XML.replace("UTF-8", "ISO-8859-1")
  assertEquals(nfe(decodeXml(Uint8Array.from(latin, (c) => c.charCodeAt(0)))).nfe.supplier.city, "São Paulo")
  assertEquals(nfe(decodeXml(new TextEncoder().encode("\uFEFF" + NFE_XML))).nfe.supplier.city, "São Paulo")
  assertThrows(() => decodeXml(Uint8Array.from(NFE_XML, (c) => c.charCodeAt(0))), InvalidXmlError)
})
