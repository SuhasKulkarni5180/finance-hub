export function normalizeName(value) {
  return String(value ?? "").normalize("NFKC").trim().toLocaleLowerCase();
}

export function formatInvestmentName(value) {
  return String(value ?? "").toLocaleUpperCase();
}

export function formatGoalName(value) {
  return String(value ?? "").toLocaleLowerCase()
    .replace(/(^|[^\p{L}\p{M}\p{N}'’])(\p{L})/gu, (_, separator, letter) => separator + letter.toLocaleUpperCase());
}
