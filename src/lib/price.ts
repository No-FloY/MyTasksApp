/** Fractional places in the stored decimal value, including scientific notation. */
function fractionDigits(value: number) {
  const [coefficient, exponent] = value.toString().split('e')
  const decimals = coefficient!.split('.')[1]?.length ?? 0
  return Math.max(0, decimals - Number(exponent ?? 0))
}

/** Preserve the currency's usual presentation and any additional entered precision. */
export function displayPrice(value: number, currency: string) {
  const formatter = new Intl.NumberFormat('ru-RU', { style: 'currency', currency })
  if (fractionDigits(value) <= (formatter.resolvedOptions().maximumFractionDigits ?? 2)) return formatter.format(value)
  return new Intl.NumberFormat('ru-RU', { style: 'currency', currency, maximumSignificantDigits: 17 }).format(value)
}

export function addPrices(total: number, price: number) {
  const places = Math.max(fractionDigits(total), fractionDigits(price))
  const sum = total + price
  // The result of decimal addition cannot contain more fractional places than its inputs.
  return places <= 100 ? Number(sum.toFixed(places)) : sum
}
