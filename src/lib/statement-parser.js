import { expenseCategories } from "../models/finance.js";

export const transactionCategories = expenseCategories;

const categoryValues = new Set(transactionCategories.map(({ value }) => value));
const categoryRules = [
  ["ignore", /\b(refund|reversal|cashback|chargeback|own account|self transfer|fund transfer|neft|imps|rtgs|upi transfer|transfer to|mutual fund|sip|zerodha|groww|nps contribution|epf contribution|investment)\b/i],
  ["rent", /\b(rent|landlord|housing|society dues)\b/i],
  ["groceries", /\b(grocery|groceries|supermarket|bigbasket|blinkit|zepto|dmart|d mart|reliance fresh|more supermarket)\b/i],
  ["eating_out", /\b(swiggy|zomato|restaurant|cafe|coffee|food court|dining|domino|pizza hut|mcdonald|starbucks)\b/i],
  ["fuel", /\b(petrol|diesel|fuel|fuel station|gas station|indian oil|bharat petroleum|hindustan petroleum)\b/i],
  ["car_maintenance", /\bcar\s+(?:maintenance|servic(?:e|ing)|repair|workshop)\b/i],
  ["entertainment", /\b(netflix|spotify|youtube premium|hotstar|prime video|movie|cinema|bookmyshow|gaming)\b/i],
  ["trips", /\b(airline|flight|hotel|makemytrip|goibibo|booking\.com|airbnb|resort|irctc|bus ticket|holiday)\b/i],
  ["personal_expenses", /\b(electricity|bescom|water bill|gas bill|broadband|internet bill|mobile recharge|jio|airtel|vodafone|vi recharge|pharmacy|chemist|medical|medicine|hospital|clinic|apollo|diagnostic|healthcare|school|college|university|tuition|education|course fee|amazon|flipkart|myntra|ajio|meesho|retail|shopping|e-commerce|bank charge|service charge|annual fee|processing fee|gst on|charges|penalty|atm|cash withdrawal|maintenance|property|uber|ola cab|rapido|metro|fastag|parking|toll|bus)\b/i]
];

export function categorizeTransaction(description, direction) {
  const text = String(description || "");
  if (direction === "credit") {
    return /\b(refund|reversal|cashback|chargeback|own account|self transfer|fund transfer|neft|imps|rtgs|upi transfer|transfer to)\b/i.test(text)
      ? "ignore"
      : null;
  }
  for (const [category, pattern] of categoryRules) {
    if (pattern.test(text)) return category;
  }
  return "ignore";
}

function isValidDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseStatementDate(value) {
  const text = String(value || "").trim();
  if (!text) return null;

  let match = text.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
  if (match) return isValidDate(Number(match[1]), Number(match[2]), Number(match[3]));

  match = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (match) {
    const year = Number(match[3]) < 100 ? 2000 + Number(match[3]) : Number(match[3]);
    return isValidDate(year, Number(match[2]), Number(match[1]));
  }

  match = text.match(/^(\d{1,2})[-\s]([A-Za-z]{3,})[,\s-]+(\d{2,4})$/);
  if (match) {
    const month = new Date(`${match[2].slice(0, 3)} 1, 2000`).getMonth() + 1;
    const year = Number(match[3]) < 100 ? 2000 + Number(match[3]) : Number(match[3]);
    if (month >= 1 && month <= 12) return isValidDate(year, month, Number(match[1]));
  }

  return null;
}

function parseMoneyCell(value) {
  const original = String(value ?? "").trim();
  if (!original || /^[-–—]+$/.test(original)) return null;

  const lower = original.toLowerCase();
  const explicitDirection = /\b(dr|debit|withdrawal)\b/.test(lower)
    ? "debit"
    : /\b(cr|credit|deposit)\b/.test(lower)
      ? "credit"
      : null;
  const negative = /^\s*\(.*\)\s*$/.test(original)
    || /-\s*$/.test(original)
    || /(^|[^\d])-\s*(?:₹|rs\.?|inr)?\s*\d/.test(original);
  const cleaned = original
    .replace(/[₹,]/g, "")
    .replace(/\b(?:INR|Rs\.?|DR|CR|DEBIT|CREDIT|WITHDRAWAL|DEPOSIT)\b/gi, "")
    .replace(/[()]/g, "")
    .replace(/[+\-]/g, "")
    .trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const amount = Number(cleaned);
  if (!Number.isFinite(amount)) return null;
  return { amount, negative, direction: explicitDirection };
}

function normalizeHeader(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function findColumn(headers, patterns) {
  return headers.findIndex((header) => patterns.some((pattern) => pattern.test(normalizeHeader(header))));
}

function chooseDateColumn(headers) {
  const preferred = findColumn(headers, [/^(transaction|txn|tran) date$/, /^date$/]);
  return preferred >= 0 ? preferred : findColumn(headers, [/^value date$/]);
}

export function parseStatementRows(headers, rows) {
  const dateIndex = chooseDateColumn(headers);
  const descriptionIndex = findColumn(headers, [/narration/, /particulars/, /description/, /transaction remarks/, /^remarks$/, /^details$/]);
  const debitIndex = findColumn(headers, [/withdrawal/, /\bdebit\b/]);
  const creditIndex = findColumn(headers, [/deposit/, /\bcredit\b/]);
  const amountIndex = findColumn(headers, [/^amount$/, /transaction amount/, /^txn amount$/]);
  const typeIndex = findColumn(headers, [/transaction type/, /^txn type$/, /^dr cr$/, /^type$/]);
  const referenceIndex = findColumn(headers, [/reference/, /cheque/, /^chq/, /ref no/]);

  if (dateIndex < 0 || descriptionIndex < 0 || ((debitIndex < 0 || creditIndex < 0) && amountIndex < 0)) {
    throw new Error("I couldn't identify the statement columns. Export a CSV with Date, Narration/Description, and Debit/Withdrawal plus Credit/Deposit columns.");
  }

  const transactions = [];
  let skippedRows = 0;
  for (const row of rows) {
    const date = parseStatementDate(row[dateIndex]);
    const description = String(row[descriptionIndex] || "").trim().replace(/\s+/g, " ");
    const reference = referenceIndex < 0 ? null : String(row[referenceIndex] || "").trim().slice(0, 100) || null;
    if (!date || !description) {
      skippedRows += 1;
      continue;
    }

    const add = (amountValue, direction) => {
      const parsed = parseMoneyCell(amountValue);
      if (!parsed || parsed.amount <= 0) return false;
      const transaction = {
        transaction_date: date,
        description: description.slice(0, 500),
        reference,
        direction,
        amount: Number(parsed.amount.toFixed(2)),
        category: categorizeTransaction(description, direction)
      };
      transactions.push(transaction);
      return true;
    };

    if (debitIndex >= 0 && creditIndex >= 0) {
      const debit = String(row[debitIndex] || "").trim();
      const credit = String(row[creditIndex] || "").trim();
      const hasDebit = add(debit, "debit");
      const hasCredit = add(credit, "credit");
      if (!hasDebit && !hasCredit) skippedRows += 1;
      continue;
    }

    const parsedAmount = parseMoneyCell(row[amountIndex]);
    const type = String(row[typeIndex] || "").toLowerCase();
    const direction = parsedAmount?.direction
      || (/\b(dr|debit|withdrawal)\b/.test(type) ? "debit" : null)
      || (/\b(cr|credit|deposit)\b/.test(type) ? "credit" : null)
      || (parsedAmount?.negative ? "debit" : null);
    if (!direction || !add(row[amountIndex], direction)) skippedRows += 1;
  }

  if (!transactions.length) {
    throw new Error("No transactions could be read from this statement. Check the file format and its column headings.");
  }
  return { transactions, skippedRows };
}

export function parseCsvRecords(text) {
  const input = String(text || "").replace(/^\uFEFF/, "");
  const records = [];
  let record = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (quoted) {
      if (character === '"' && input[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ",") {
      record.push(field.trim());
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && input[index + 1] === "\n") index += 1;
      record.push(field.trim());
      if (record.some((value) => value !== "")) records.push(record);
      record = [];
      field = "";
    } else {
      field += character;
    }
  }
  if (field || record.length) {
    record.push(field.trim());
    if (record.some((value) => value !== "")) records.push(record);
  }
  return records;
}

export function parseCsvStatement(text) {
  const records = parseCsvRecords(text);
  const headerIndex = records.findIndex((row) => {
    const headers = row.map(normalizeHeader);
    return chooseDateColumn(headers) >= 0
      && findColumn(headers, [/narration/, /particulars/, /description/, /remarks/, /^details$/]) >= 0
      && ((findColumn(headers, [/withdrawal/, /\bdebit\b/]) >= 0 && findColumn(headers, [/deposit/, /\bcredit\b/]) >= 0)
        || findColumn(headers, [/^amount$/, /transaction amount/, /^txn amount$/]) >= 0);
  });
  if (headerIndex < 0) {
    throw new Error("I couldn't find a transaction header row. Use a CSV statement with Date, Narration/Description, and amount columns.");
  }
  const width = records[headerIndex].length;
  const rows = records.slice(headerIndex + 1).map((row) => (
    Array.from({ length: width }, (_, index) => row[index] || "")
  ));
  return parseStatementRows(records[headerIndex], rows);
}

export function isTransactionCategory(value) {
  return categoryValues.has(value);
}
