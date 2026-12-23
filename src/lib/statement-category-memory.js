import { expenseCategories, incomeCategories, protectionCategories } from "../models/finance.js";
import { isCreditBill } from "../models/credit-bill-split.js";

const storageKey = "finance-hub:statement-category-memory:v1";
const categoryValues = new Set(expenseCategories.map(({ value }) => value));
const incomeValues = new Set(incomeCategories.map(({ value }) => value));
const protectionValues = new Set(protectionCategories.map(({ value }) => value));
const genericTokens = new Set([
  "upi", "imps", "neft", "rtgs", "txn", "transaction", "payment", "from",
  "to", "via", "ref", "reference", "chq", "cheque", "number", "no", "emi", "loan"
]);

function normalizedMerchant(description) {
  return String(description || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[*•x]{3,}/g, " ")
    .replace(/\b\d{4,}\b/g, " ")
    .replace(/\b(?:upi|imps|neft|rtgs|txn|transaction|payment|from|via|ref|reference|chq|cheque|number|emi|loan)\b/g, " ")
    .replace(/[^a-z]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !genericTokens.has(token))
    .slice(0, 10)
    .join(" ");
}

async function merchantKey(description) {
  const merchant = normalizedMerchant(description);
  if (!merchant) return null;
  if (!globalThis.crypto?.subtle) {
    throw new Error("Saved category memory requires a secure browser connection.");
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(merchant));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function readCategoryMemory() {
  let storage;
  try {
    storage = globalThis.localStorage;
  } catch (error) {
    console.error("Could not access browser storage for remembered statement categories:", error);
    throw new Error("Could not access browser storage for saved categories.");
  }
  if (!storage) throw new Error("This browser does not allow saving remembered categories.");
  let stored;
  try {
    stored = storage.getItem(storageKey);
  } catch (error) {
    console.error("Could not read remembered statement categories:", error);
    throw new Error("Could not read saved categories from browser storage.");
  }
  if (!stored) return {};
  let parsed;
  try {
    parsed = JSON.parse(stored);
  } catch (error) {
    console.error("Could not parse remembered statement categories:", error);
    throw new Error("Saved statement category memory has an invalid format.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Saved statement category memory has an invalid format.");
  }
  return Object.fromEntries(Object.entries(parsed)
    .map(([key, classification]) => [
      key,
      typeof classification === "string" && categoryValues.has(classification)
        ? { type: "expense", value: classification }
        : classification
    ])
    .filter(([, classification]) => (
      classification
      && typeof classification === "object"
      && (
        (classification.type === "expense" && categoryValues.has(classification.value))
        || (classification.type === "income" && incomeValues.has(classification.value))
        || (classification.type === "protection" && protectionValues.has(classification.value))
        || (classification.type === "irrelevant" && classification.value === "irrelevant")
        || (["liability", "investment"].includes(classification.type)
          && typeof classification.value === "string"
          && classification.value.length > 0)
      )
    )));
}

export function clearRememberedStatementCategories() {
  let storage;
  try {
    storage = globalThis.localStorage;
  } catch (error) {
    console.error("Could not access browser storage for remembered statement categories:", error);
    throw new Error("Could not access browser storage for saved categories.");
  }
  if (!storage) throw new Error("This browser does not allow saving remembered categories.");
  try {
    storage.removeItem(storageKey);
  } catch (error) {
    console.error("Could not clear remembered statement categories:", error);
    throw new Error("Could not clear saved categories from browser storage.");
  }
}

export async function applyRememberedStatementCategories(rows, {
  liabilities = [],
  accounts = [],
  holdings = [],
  retirementAccounts = [],
  investmentAvailable = true,
  investmentHoldingsAvailable = true,
  investmentRetirementAvailable = false,
  protectionAvailable = true,
  incomeAvailable = true,
  liabilityAvailable = true
} = {}) {
  const memory = readCategoryMemory();
  await Promise.all(rows.map(async (row) => {
    if (isCreditBill(row)) return;
    const key = await merchantKey(row.description);
    const classification = key ? memory[key] : null;
    if (row.direction === "credit") {
      if (classification?.type === "income" && incomeAvailable && incomeValues.has(classification.value)) {
        row.category = null;
        row.income_category = classification.value;
        row.transaction_classification = "income";
      } else if (classification?.type === "irrelevant") {
        row.category = "ignore";
        row.transaction_classification = "irrelevant";
      }
      return;
    }
    if (row.direction !== "debit") return;
    if (classification?.type === "expense") {
      row.category = classification.value;
      row.transaction_classification = "expense";
    } else if (classification?.type === "irrelevant") {
      row.category = "ignore";
      row.transaction_classification = "irrelevant";
    } else if (classification?.type === "protection" && protectionAvailable) {
      row.category = null;
      row.protection_category = classification.value;
      row.transaction_classification = "protection";
    } else if (classification?.type === "liability" && liabilityAvailable && liabilities.some(({ id }) => id === classification.value)) {
      row.category = null;
      row.liability_id = classification.value;
      row.transaction_classification = "emi";
    } else if (classification?.type === "investment") {
      const value = classification.value;
      const holdingId = value.startsWith("holding:") ? value.slice("holding:".length) : null;
      const retirementId = value.startsWith("retirement:") ? value.slice("retirement:".length) : null;
      const accountId = value.startsWith("account:") ? value.slice("account:".length) : !holdingId && !retirementId ? value : null;
      const account = investmentAvailable && !holdingId && accounts.find(({ id, account_type, balance_type }) => (
        id === accountId
        && balance_type === "asset"
        && ["savings_account", "rd", "fd"].includes(account_type)
      ));
      const holding = investmentHoldingsAvailable && holdingId
        ? holdings.find(({ id, holding_type }) => id === holdingId && ["mutual_fund", "equity"].includes(holding_type))
        : null;
      const retirement = investmentRetirementAvailable && retirementId
        ? retirementAccounts.find(({ id }) => id === retirementId)
        : null;
      if (account || holding || retirement) {
        row.category = null;
        row.investmentContribution = true;
        row.transaction_classification = "investment";
        if (account) {
          row.investment_account_id = account.id;
        } else if (holding) {
          row.investment_holding_id = holding.id;
        } else {
          row.investment_retirement_account_id = retirement.id;
        }
      }
    }
  }));
  return rows;
}

export async function rememberStatementClassification(description, classification) {
  const valid = classification?.type === "expense"
    ? categoryValues.has(classification.value)
    : classification?.type === "income"
      ? incomeValues.has(classification.value)
    : classification?.type === "protection"
      ? protectionValues.has(classification.value)
      : classification?.type === "irrelevant"
        ? classification.value === "irrelevant"
      : classification?.type === "liability"
        && typeof classification.value === "string"
        && classification.value.length > 0;
  const validInvestment = classification?.type === "investment"
    && typeof classification.value === "string"
    && classification.value.length > 0;
  if (!valid && !validInvestment) throw new Error("Choose a valid transaction classification.");
  const key = await merchantKey(description);
  if (!key) return;
  let storage;
  try {
    storage = globalThis.localStorage;
  } catch (error) {
    console.error("Could not access browser storage for remembered statement categories:", error);
    throw new Error("Could not access browser storage for saved categories.");
  }
  if (!storage) {
    throw new Error("This browser does not allow saving remembered categories.");
  }

  const memory = readCategoryMemory();
  memory[key] = classification;
  const entries = Object.entries(memory).slice(-500);
  try {
    storage.setItem(storageKey, JSON.stringify(Object.fromEntries(entries)));
  } catch (error) {
    console.error("Could not save remembered statement categories:", error);
    throw new Error("Could not save this category in browser storage. It is still selected for this statement.");
  }
}
