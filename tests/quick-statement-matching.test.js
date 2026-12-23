import test from "node:test";
import assert from "node:assert/strict";
import { applyLinkedSalaryBudget, suggestQuickStatementMatches } from "../src/models/quick-statement-matching.js";
import { buildMonthlyCashflow, summarizeTransactions } from "../src/models/finance.js";
import { renderTransactions, setQuickMatchFilter, setTransactionsAccount, setTransactionsMonth } from "../src/modules/transactions.js";
import { lockIncome } from "../src/lib/income-privacy.js";
import { calculateFinancialHealth } from "../src/models/financial-health.js";

test("suggestions require matching amount, date, type and owner, and retain ambiguity", () => {
  const quick = { id: "q", user_id: "u", source: "quick", amount: 500, transaction_date: "2026-12-13",
    direction: "debit", transaction_type: "expense", description: "Fuel", category: "fuel" };
  const statement = { id: "s1", user_id: "u", amount: 500, transaction_date: "2026-12-13",
    direction: "debit", transaction_classification: "expense", description: "Synthetic fuel" };
  const rows = [quick, statement, { ...statement, id: "s2" }, { ...statement, id: "other", user_id: "v" },
    { ...statement, id: "wrong-date", transaction_date: "2026-12-14" },
    { ...statement, id: "wrong-amount", amount: 501 }, { ...statement, id: "wrong-type", transaction_classification: "protection" },
    { ...statement, id: "wrong-direction", direction: "credit" }];
  assert.deepEqual(suggestQuickStatementMatches(rows).map((match) => match.transaction.id), ["s1", "s2"]);
  assert.equal(suggestQuickStatementMatches([{ ...quick, statement_transaction_id: "s1" }, statement]).length, 0);
  assert.deepEqual(suggestQuickStatementMatches(rows, { statementId: "s2" }).map((match) => match.transaction.id), ["s2"]);
  assert.equal(suggestQuickStatementMatches(rows, { quickId: "unknown" }).length, 0);
});

test("unlinked rows can find and review their matching counterpart from either side", () => {
  setTransactionsMonth("all");
  setTransactionsAccount(null);
  const statement = { id: "s", user_id: "u", amount: 115, transaction_date: "2026-12-08",
    direction: "debit", transaction_classification: "expense", description: "Merchant", category: "ignore", account_label: "Bank" };
  const quick = { id: "q", user_id: "u", source: "quick", amount: 115, transaction_date: "2026-12-08",
    direction: "debit", transaction_type: "expense", description: "Eating Out", category: "eating_out" };
  const data = { transactions: [statement, quick], accounts: [], holdings: [], retirementAccounts: [], liabilities: [], goals: [], transactionsAvailable: true };
  try {
    let html = renderTransactions({ demo: false, data });
    assert.match(html, /data-find-quick-match="quick" data-match-id="q"/);
    assert.match(html, /data-find-quick-match="statement" data-match-id="s"/);
    assert.match(html, /data-action="save-transaction-classification">Save/);
    for (const [kind, id] of [["quick", "q"], ["statement", "s"]]) {
      setQuickMatchFilter(kind, id);
      html = renderTransactions({ demo: false, data });
      assert.match(html, /data-quick-match="q" data-statement-id="s"/);
      assert.match(html, /data-show-all-quick-matches/);
    }
    setQuickMatchFilter("quick", "missing");
    html = renderTransactions({ demo: false, data });
    assert.match(html, /No available match\. Check that the date, exact amount and transaction type/);
  } finally {
    setQuickMatchFilter(null, null);
  }
});

test("all ambiguous candidates remain accessible across suggestion pages", () => {
  const quick = { id: "q", user_id: "u", source: "quick", amount: 500, transaction_date: "2026-12-13",
    direction: "debit", transaction_type: "expense" };
  const statements = Array.from({ length: 102 }, (_, index) => ({
    id: `s${index}`, user_id: "u", amount: 500, transaction_date: "2026-12-13",
    direction: "debit", transaction_classification: "expense"
  }));
  const first = suggestQuickStatementMatches([quick, ...statements]);
  const second = suggestQuickStatementMatches([quick, ...statements], { offset: 100 });
  assert.equal(first.length, 101);
  assert.deepEqual(second.map(({ transaction }) => transaction.id), ["s100", "s101"]);
});

test("linked entries count once and retain the salary budget month", () => {
  const quick = { id: "q", source: "quick", statement_transaction_id: "s", amount: 500,
    transaction_date: "2026-12-31", budget_month: "2027-01-01", transaction_type: "income",
    quick_category: "salary", direction: "credit", category: null };
  const statement = { id: "s", amount: 500, transaction_date: "2026-12-31",
    direction: "credit", transaction_classification: "income", income_category: "salary" };
  const [bank] = applyLinkedSalaryBudget([statement], [quick]);
  assert.equal(summarizeTransactions([quick, bank]).income, 500);
  const cashflow = buildMonthlyCashflow([quick, bank]);
  assert.equal(cashflow.length, 1);
  assert.equal(cashflow[0].period_start, "2027-01-01");
  assert.equal(cashflow[0].income, 500);
  assert.equal(summarizeTransactions([{ ...quick, statement_transaction_id: null }, statement]).income, 1000);
});

test("linked income does not inflate the financial health emergency income", () => {
  const salary = { id: "s", user_id: "u", amount: 1000, transaction_date: "2026-12-01",
    direction: "credit", transaction_classification: "income", income_category: "salary" };
  const quick = { id: "q", user_id: "u", source: "quick", statement_transaction_id: "s", amount: 1000,
    transaction_date: "2026-12-01", direction: "credit", transaction_type: "income", category: null };
  const emi = { amount: 400, transaction_date: "2026-12-02", direction: "debit", liability_id: "loan", transaction_classification: "emi" };
  const result = calculateFinancialHealth({ transactions: [salary, quick, emi], liabilities: [{ id: "loan", emi_amount: 400 }],
    goals: [{ status: "active", category: "emergency_fund", linked_assets: [{ asset_type: "savings_account", contribution_value: 3000 }] }],
    protectionPolicies: [] }, new Date(2026, 11, 13));
  assert.equal(result.parts.find((part) => part.label === "Emergency fund").score, 20);
});

test("review panel masks income and escapes notes without automatically confirming", () => {
  lockIncome();
  setTransactionsMonth("all");
  const quick = { id: "q", user_id: "u", source: "quick", amount: 500, transaction_date: "2026-12-13",
    direction: "credit", transaction_type: "income", quick_category: "salary",
    description: "Salary", note: "<private note>", category: null, income_category: "salary" };
  const statement = { id: "s", user_id: "u", amount: 500, transaction_date: "2026-12-13", direction: "credit",
    transaction_classification: "income", income_category: "salary", description: "Private salary", account_label: "Bank" };
  const html = renderTransactions({ demo: false, data: { transactions: [quick, statement], accounts: [], holdings: [],
    retirementAccounts: [], liabilities: [], goals: [], transactionsAvailable: true } });
  assert.match(html, /Possible Quick Add matches/);
  assert.match(html, /data-quick-match="q"/);
  assert.match(html, /data-quick-delete="q" data-quick-suggestion-delete/);
  assert.doesNotMatch(html, /Private salary|<private note>|&lt;private note&gt;/);
});

test("confirmed matches display one statement row with Quick Add details and unlink action", () => {
  setTransactionsMonth("all");
  setTransactionsAccount(null);
  const statement = { id: "s", user_id: "u", amount: 115, transaction_date: "2026-12-08",
    direction: "debit", transaction_classification: "expense", description: "Synthetic merchant", category: "eating_out", account_label: "Bank" };
  const quick = { id: "q", user_id: "u", source: "quick", statement_transaction_id: "s", amount: 115,
    transaction_date: "2026-12-08", direction: "debit", transaction_type: "expense",
    quick_category: "fuel", subcategory: "petrol", description: "Fuel", category: "fuel", account_label: "Quick Add", note: "<lunch>" };
  const data = { transactions: [statement, quick], accounts: [], holdings: [], retirementAccounts: [], liabilities: [], goals: [], transactionsAvailable: true };
  const html = renderTransactions({ demo: false, data });
  assert.equal((html.match(/data-transaction-account-row=/g) || []).length, 1);
  assert.match(html, /<th[^>]*>QUICK ADD<\/th>/);
  assert.match(html, /<strong>Synthetic merchant<\/strong><span class="table-secondary">Bank<\/span>/);
  assert.match(html, /<td>&lt;lunch&gt; - Petrol/);
  assert.doesNotMatch(html, />Matched:|>Not matched/);
  assert.match(html, /data-quick-unlink="q"/);
  assert.doesNotMatch(html, /data-quick-delete="q"/);
  assert.match(html, /All accounts<span>1<\/span>/);
  assert.doesNotMatch(html, /data-transaction-account="Quick Add"/);
  assert.equal(summarizeTransactions(data.transactions).expenses, 115);

  const unlinked = renderTransactions({ demo: false, data: { ...data, transactions: [statement, { ...quick, statement_transaction_id: null }] } });
  assert.equal((unlinked.match(/data-transaction-account-row=/g) || []).length, 2);
  assert.match(unlinked, /data-quick-match="q" data-statement-id="s"/);
  assert.match(unlinked, /data-quick-delete="q" data-quick-suggestion-delete/);
  assert.doesNotMatch(unlinked, />Matched:|>Not matched/);
  assert.equal(summarizeTransactions([statement, { ...quick, statement_transaction_id: null }]).expenses, 230);

  const missingStatement = renderTransactions({ demo: false, data: { ...data, transactions: [quick] } });
  assert.equal((missingStatement.match(/data-transaction-account-row=/g) || []).length, 1);
  assert.match(missingStatement, /data-quick-unlink="q"/);
});

test("confirming a match removes all suggestions involving either entry, leaving other matches", () => {
  setTransactionsMonth("all");
  setTransactionsAccount(null);
  const statement = { id: "s1", user_id: "u", amount: 115, transaction_date: "2026-12-08",
    direction: "debit", transaction_classification: "expense", description: "Synthetic merchant", category: "eating_out", account_label: "Bank" };
  const quick = { id: "q1", user_id: "u", source: "quick", amount: 115, transaction_date: "2026-12-08",
    direction: "debit", transaction_type: "expense", quick_category: "eating_out", description: "Eating Out", category: "eating_out" };
  const rows = [statement, { ...statement, id: "s2" }, quick, { ...quick, id: "q2" }];
  const data = { transactions: rows, accounts: [], holdings: [], retirementAccounts: [], liabilities: [], goals: [], transactionsAvailable: true };
  assert.equal((renderTransactions({ demo: false, data }).match(/data-quick-match=/g) || []).length, 4);
  const confirmed = rows.map((row) => row.id === "q1" ? { ...row, statement_transaction_id: "s1" } : row);
  const html = renderTransactions({ demo: false, data: { ...data, transactions: confirmed } });
  assert.equal((html.match(/data-quick-match=/g) || []).length, 1);
  assert.match(html, /data-quick-match="q2" data-statement-id="s2"/);
  assert.doesNotMatch(html, /data-quick-match="q1"|data-statement-id="s1"/);
  assert.doesNotMatch(renderTransactions({ demo: false, data: { ...data, transactions: [statement, confirmed[2]] } }),
    /Possible Quick Add matches/);
});

test("matched income keeps Quick Add details private while locked", () => {
  lockIncome();
  setTransactionsMonth("all");
  setTransactionsAccount(null);
  const statement = { id: "s", amount: 500, transaction_date: "2026-12-08", direction: "credit",
    transaction_classification: "income", income_category: "salary", description: "Private employer", account_label: "Bank" };
  const quick = { id: "q", source: "quick", statement_transaction_id: "s", amount: 500, transaction_date: "2026-12-08",
    direction: "credit", transaction_type: "income", description: "Salary", quick_category: "salary", note: "Private note" };
  const html = renderTransactions({ demo: false, data: { transactions: [statement, quick], accounts: [], holdings: [],
    retirementAccounts: [], liabilities: [], goals: [], transactionsAvailable: true } });
  assert.equal((html.match(/data-transaction-account-row=/g) || []).length, 1);
  assert.doesNotMatch(html, /Private employer|Private note/);
  assert.match(html, /data-income-transaction/);
});
