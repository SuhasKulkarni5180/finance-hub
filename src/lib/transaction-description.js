function limitDescription(text) {
  const characters = Array.from(text);
  return characters.length > 72 ? `${characters.slice(0, 71).join("")}…` : text;
}

export function formatTransactionDescription(value) {
  const original = String(value ?? "").trim();
  const text = original.replace(/\s+/g, " ");
  const emi = text.match(/^EMI\s+\d+\s+CHQ\b/i);
  if (emi) return emi[0];

  const upi = text.match(/^(?:(?:FROM|TO|PH)\s+)?UPI[-/]\s*(.+)$/i);
  const narrative = upi ? upi[1] : text;
  const hyphenated = upi
    ? narrative.match(/^(.+?)-(?=(?:[*•Xx]{3,}|\d{4,}|[A-Za-z0-9._]+@))/)
    : narrative.match(/^(.+?)-(?=[*•Xx]{3,})/);
  if (hyphenated && /\p{L}/u.test(hyphenated[1])) return limitDescription(hyphenated[1].trim());

  if (upi && text.includes("/")) {
    const parts = narrative.split("/").map((part) => part.trim());
    if (parts.length > 1) {
      const name = parts.find((part) => /\p{L}/u.test(part)
        && !/^(?:DR|CR|P2M|P2P|UPI)$/i.test(part)
        && !/\d{4}/.test(part)
        && !part.includes("@"));
      if (name) return limitDescription(name);
    }
  }

  return limitDescription(text);
}
