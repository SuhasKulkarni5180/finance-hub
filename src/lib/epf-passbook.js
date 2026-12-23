import { parseCsvRecords } from "./statement-parser.js";

const amountPattern = /\(?-?\d[\d,]*(?:\.\d{1,2})?\)?-?/g;

function parseAmount(value) {
  const text = String(value || "").trim();
  if (!text || /[A-Za-z]/.test(text.replace(/\b(?:INR|Rs)\b/gi, ""))) return null;
  const negative = /^\s*\(/.test(text) || /-\s*$/.test(text);
  const amount = Number(text.replace(/[₹,\s()\-]/g, ""));
  return Number.isFinite(amount) ? (negative ? -amount : amount) : null;
}

function amountValues(value) {
  return (String(value || "").match(amountPattern) || [])
    .map(parseAmount)
    .filter((amount) => amount != null);
}

export function parseEpfPassbookCsv(text) {
  const records = parseCsvRecords(text);
  const headerIndex = records.findIndex((row) => {
    const headers = row.map((cell) => cell.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim());
    const hasEmployeeShare = headers.some((header) => /employee.*share/.test(header));
    const hasEmployerShare = headers.some((header) => /employer.*share/.test(header));
    const hasBalance = headers.some((header) => /(?:closing|total).*balance|^balance$/.test(header));
    return (hasEmployeeShare && hasEmployerShare) || hasBalance;
  });
  if (headerIndex < 0) return null;

  const headers = records[headerIndex].map((cell) => cell.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim());
  const employeeIndex = headers.findIndex((header) => /employee.*share/.test(header));
  const employerIndex = headers.findIndex((header) => /employer.*share/.test(header));
  const balanceIndex = headers.findIndex((header) => /(?:closing|total).*balance|^balance$/.test(header));
  const rows = records.slice(headerIndex + 1);
  const closingRowIndex = rows.reduce((found, row, index) => (
    /\bclosing\s+balance\b|\bclosing\s+total\b/i.test(row.join(" ")) ? index : found
  ), -1);

  if (closingRowIndex >= 0) {
    const row = rows[closingRowIndex];
    if (balanceIndex >= 0) {
      const balance = parseAmount(row[balanceIndex]);
      if (balance != null && balance >= 0) return balance;
    }
    if (employeeIndex >= 0 && employerIndex >= 0) {
      const employeeShare = parseAmount(row[employeeIndex]);
      const employerShare = parseAmount(row[employerIndex]);
      if (employeeShare != null && employerShare != null) {
        const balance = employeeShare + employerShare;
        if (balance >= 0) return balance;
      }
    }
  }

  if (balanceIndex >= 0) {
    for (let index = rows.length - 1; index >= 0; index -= 1) {
      const balance = parseAmount(rows[index][balanceIndex]);
      if (balance != null && balance >= 0) return balance;
    }
  }
  return null;
}

export function parseEpfPassbookText(text) {
  const source = String(text || "");
  const lines = source.split(/\r?\n/);
  const hasShareColumns = /\bemployee\b/i.test(source)
    && /\bemployer\b/i.test(source)
    && /\bpension\b/i.test(source)
    && lines.some((line) => (line.match(/\bbalance\b/gi) || []).length >= 3);
  const parseClosingBalance = (value, fallbackDate = null) => {
    const dateMatch = value.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
    const asOf = dateMatch ? dateMatch[0] : fallbackDate;
    const amountText = dateMatch ? value.replace(dateMatch[0], " ") : value;
    const amounts = amountValues(amountText);
    let balance = null;
    if (amounts.length === 1 && amounts[0] >= 0) {
      balance = amounts[0];
    } else if (hasShareColumns && [2, 3].includes(amounts.length)) {
      const shareBalance = amounts[0] + amounts[1];
      if (shareBalance >= 0) balance = shareBalance;
    }
    return { result: balance == null ? null : { balance, asOf }, amountCount: amounts.length, asOf };
  };

  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const closingMatch = lines[index].match(/closing\s+(?:balance|total)|total\s+balance/i);
    if (!closingMatch) continue;
    const trailingText = lines[index].slice(closingMatch.index + closingMatch[0].length);
    const sameLine = parseClosingBalance(trailingText);
    if (sameLine.result) return sameLine.result;
    if (sameLine.amountCount === 0 && index + 1 < lines.length) {
      const nextLine = parseClosingBalance(lines[index + 1], sameLine.asOf);
      if (nextLine.result) return nextLine.result;
    }
  }
  return null;
}
