export type BudgetValidationResult =
  | { valid: true; value: number | null }
  | { valid: false; error: string }

export function validateBudget(
  input: string,
  ro: boolean,
): BudgetValidationResult {
  const normalized = input.trim().replace(',', '.')

  if (normalized === '') {
    return {
      valid: true,
      value: null,
    }
  }

  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return {
      valid: false,
      error: ro
        ? 'Introdu o sumă validă, cu maximum două zecimale.'
        : 'Enter a valid amount with up to two decimal places.',
    }
  }

  const value = Number(normalized)

  if (
    !Number.isFinite(value) ||
    value < 0 ||
    value > 9999999999.99
  ) {
    return {
      valid: false,
      error: ro
        ? 'Valoarea bugetului este invalidă.'
        : 'The budget amount is invalid.',
    }
  }

  return {
    valid: true,
    value,
  }
}