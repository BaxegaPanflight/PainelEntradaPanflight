const TIME_ZONE = "America/Sao_Paulo"

const dateFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE })
const currencyFormat = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })

export const formatDate = (iso: string) => dateFormat.format(new Date(iso))
export const formatCurrency = (value: number) => currencyFormat.format(value)

/** CNPJ (inclusive com letras) ou CPF de produtor rural, com a pontuação usual. */
export function formatTaxId(id: string): string {
  if (id.length === 14) return id.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, "$1.$2.$3/$4-$5")
  if (id.length === 11) return id.replace(/^(.{3})(.{3})(.{3})(.{2})$/, "$1.$2.$3-$4")
  return id
}
