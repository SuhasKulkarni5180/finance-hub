export const creditBillKeywords = ["CC BillPay"];

export function isCreditBill(transaction) {
  const description = String(transaction.description || "").toLowerCase();
  return transaction.source !== "quick" && !transaction.split_parent_id && transaction.direction === "debit"
    && creditBillKeywords.some((keyword) => description.includes(keyword.toLowerCase()));
}

export function markCreditBillForImport(transaction) {
  if (!isCreditBill(transaction)) return false;
  transaction.category = "ignore";
  transaction.transaction_classification = "irrelevant";
  return true;
}

function paise(value) {
  const text = String(value ?? "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const amount = Math.round(Number(text) * 100);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

export function validateBillSplit(paymentAmount, allocations) {
  const payment = paise(paymentAmount);
  if (!payment || !allocations.length || allocations.length > 50) {
    throw new Error("Enter between 1 and 50 allocations for a valid payment.");
  }
  const liabilities = new Set();
  let total = 0;
  for (const allocation of allocations) {
    const amount = paise(allocation.amount);
    if (!amount || !allocation.kind || !allocation.target) {
      throw new Error("Enter a valid amount and category for every allocation.");
    }
    if (allocation.kind === "emi") {
      if (liabilities.has(allocation.target)) throw new Error("Combine allocations for the same liability into one EMI.");
      liabilities.add(allocation.target);
    }
    total += amount;
    if (!Number.isSafeInteger(total)) throw new Error("The allocation total is too large.");
  }
  if (total < payment && Math.floor(total / 100) < Math.round(payment / 100)) {
    throw new Error("Allocations must reach the displayed payment amount in whole rupees.");
  }
  return allocations;
}

export function billSplitChoice(transaction) {
  if (transaction.transaction_classification === "irrelevant") return "irrelevant:ignore";
  if (transaction.liability_id) return `emi:${transaction.liability_id}`;
  if (transaction.investment_account_id) return `investment_account:${transaction.investment_account_id}`;
  if (transaction.investment_holding_id) return `investment_holding:${transaction.investment_holding_id}`;
  if (transaction.investment_retirement_account_id) return `investment_retirement:${transaction.investment_retirement_account_id}`;
  if (transaction.protection_category) return `protection:${transaction.protection_category}`;
  return transaction.category ? `expense:${transaction.category}` : "";
}
