function amountKey(value) {
  const text = String(value ?? "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const paise = Math.round(Number(text) * 100);
  return Number.isSafeInteger(paise) && paise > 0 ? paise : null;
}

function statementType(transaction) {
  if (transaction.protection_category) return "protection";
  if (transaction.investment_account_id || transaction.investment_holding_id || transaction.investment_retirement_account_id) return "investment";
  if (transaction.liability_id) return "liability";
  if (transaction.transaction_classification === "emi") return "liability";
  if (transaction.transaction_classification) return transaction.transaction_classification;
  if (transaction.category === "ignore") return "irrelevant";
  return transaction.direction === "credit" ? "income" : "expense";
}

export function quickStatementMatchDifferences(quick, transaction) {
  return [
    quick.transaction_date !== transaction.transaction_date && "date",
    amountKey(quick.amount) !== amountKey(transaction.amount) && "amount",
    (quick.transaction_type !== statementType(transaction)
      || transaction.direction !== (quick.transaction_type === "income" ? "credit" : "debit")) && "type"
  ].filter(Boolean);
}

export function listQuickStatementCandidates(transactions, statementId, { offset = 0, limit = 100 } = {}) {
  const statement = transactions.find((item) => item.source !== "quick" && item.id === statementId);
  if (!statement || statement.split_parent_id
    || transactions.some((item) => item.split_parent_id === statement.id)
    || transactions.some((item) => item.source === "quick" && item.statement_transaction_id === statement.id)) return [];
  return transactions.filter((item) => item.source === "quick" && item.id && !item.statement_transaction_id
    && (!(item.user_id || statement.user_id) || item.user_id === statement.user_id))
    .slice(offset, offset + limit + 1).map((quick) => ({ quick, transaction: statement }));
}

export function suggestQuickStatementMatches(transactions, { offset = 0, limit = 100, quickId = null, statementId = null } = {}) {
  const quickEntries = transactions.filter((item) => item.source === "quick");
  const linked = new Set(quickEntries.map((item) => item.statement_transaction_id).filter(Boolean));
  const splitParents = new Set(transactions.map((item) => item.split_parent_id).filter(Boolean));
  const statements = new Map();
  for (const transaction of transactions) {
    if (transaction.source === "quick" || transaction.split_parent_id || splitParents.has(transaction.id) || linked.has(transaction.id)
      || (statementId && transaction.id !== statementId)) continue;
    const type = statementType(transaction);
    const amount = amountKey(transaction.amount);
    const date = transaction.transaction_date;
    if (!transaction.id || !amount || !/^\d{4}-\d{2}-\d{2}$/.test(date || "")
      || (type === "income" ? transaction.direction !== "credit" : transaction.direction !== "debit")
      || !["expense", "investment", "protection", "liability", "income"].includes(type)) continue;
    const key = `${date}:${amount}:${type}`;
    if (!statements.has(key)) statements.set(key, []);
    statements.get(key).push(transaction);
  }
  const matches = [];
  let seen = 0;
  for (const quick of quickEntries) {
    const amount = amountKey(quick.amount);
    if (!quick.id || quick.statement_transaction_id || !amount || (quickId && quick.id !== quickId)) continue;
    const key = `${quick.transaction_date}:${amount}:${quick.transaction_type}`;
    for (const transaction of statements.get(key) || []) {
      if ((quick.user_id || transaction.user_id) && quick.user_id !== transaction.user_id) continue;
      if (seen++ < offset) continue;
      matches.push({ quick, transaction });
      if (matches.length > limit) return matches;
    }
  }
  return matches;
}

export function applyLinkedSalaryBudget(transactions, quickEntries) {
  const linked = new Map(quickEntries.filter((row) => row.statement_transaction_id)
    .map((row) => [row.statement_transaction_id, row]));
  return transactions.map((transaction) => {
    const quick = linked.get(transaction.id);
    return quick?.transaction_type === "income" && quick.quick_category === "salary"
      && transaction.transaction_classification === "income"
      ? { ...transaction, budget_month: quick.budget_month } : transaction;
  });
}
