const TIME_ZONE = "America/Sao_Paulo"

const dateFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE })
const dateTimeFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, dateStyle: "short", timeStyle: "short" })
const timeFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, timeStyle: "short" })
const currencyFormat = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
const unitPriceFormat = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 6 })
const numberFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 })

const isoDateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE })

/** Dia de hoje em Brasília, como AAAA-MM-DD. */
export const todayIso = () => isoDateFormat.format(new Date())
export const formatDate = (iso: string) => dateFormat.format(new Date(iso))
export const formatDateTime = (iso: string) => dateTimeFormat.format(new Date(iso))
/** "hoje às 19:05" ou "26/12/2026 às 19:05". */
export function formatDayAndTime(iso: string): string {
  const date = new Date(iso)
  const day = isoDateFormat.format(date) === todayIso() ? "hoje" : dateFormat.format(date)
  return `${day} às ${timeFormat.format(date)}`
}
export const formatCurrency = (value: number) => currencyFormat.format(value)
export const formatUnitPrice = (value: number) => unitPriceFormat.format(value)
export const formatNumber = (value: number) => numberFormat.format(value)

/** CNPJ (inclusive com letras) ou CPF de produtor rural, com a pontuação usual. */
export function formatTaxId(id: string): string {
  if (id.length === 14) return id.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, "$1.$2.$3/$4-$5")
  if (id.length === 11) return id.replace(/^(.{3})(.{3})(.{3})(.{2})$/, "$1.$2.$3-$4")
  return id
}
