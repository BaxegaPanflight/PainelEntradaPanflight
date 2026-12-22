export const cnpjDigits = (value: string) => value.replace(/\D/g, "").slice(0, 14)

/** Aplica a máscara 00.000.000/0000-00, também em valores parciais. */
export function formatCnpj(value: string): string {
  return cnpjDigits(value)
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2}\.\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{2}\.\d{3}\.\d{3})(\d)/, "$1/$2")
    .replace(/(\/\d{4})(\d)/, "$1-$2")
}

export function isValidCnpj(value: string): boolean {
  const cnpj = value.replace(/\D/g, "")
  if (cnpj.length !== 14 || /^(\d)\1+$/.test(cnpj)) return false
  return [12, 13].every((len) => {
    let sum = 0
    for (let i = 0; i < len; i++) sum += Number(cnpj[i]) * (((len - 1 - i) % 8) + 2)
    const rest = sum % 11
    return Number(cnpj[len]) === (rest < 2 ? 0 : 11 - rest)
  })
}
