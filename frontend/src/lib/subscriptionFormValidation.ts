const MAX_AMOUNT = 9_999_999_999.99

/** Accept a decimal comma or decimal point, but not hex/exponents/grouped numbers. */
export function parsePrice(raw: string): number {
  const value = raw.trim()
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(value)) return NaN
  const number = Number(value.replace(',', '.'))
  return Number.isFinite(number) && number <= MAX_AMOUNT ? number : NaN
}

export function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}
