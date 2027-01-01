import test from "node:test";
import assert from "node:assert/strict";
import { applyLinkedSalaryBudget, listQuickStatementCandidates, suggestQuickStatementMatches } from "../src/models/quick-statement-matching.js";
import { buildMonthlyCashflow, calculateNetWorth, holdingValues, summarizeTransactions } from "../src/models/finance.js";
import { renderTransactions, setQuickMatchFilter, setTransactionsAccount, setTransactionsMonth } from "../src/modules/transactions.js";
import { lockIncome, unlockIncome } from "../src/lib/income-privacy.js";
import { calculateFinancialHealth } from "../src/models/financial-health.js";
import { asQuickTransaction, eligibleBrokerHoldings } from "../src/models/quick-transaction.js";
import { renderInvestments } from "../src/modules/investments.js";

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
  assert.equal(suggestQuickStatementMatches([quick, statement, { id: "split", split_parent_id: "s1" }]).length, 0);
  assert.deepEqual(suggestQuickStatementMatches(rows, { statementId: "s2" }).map((match) => match.transaction.id), ["s2"]);
  assert.equal(suggestQuickStatementMatches(rows, { quickId: "unknown" }).length, 0);
});

test("statement rows show all unmatched Quick Add entries from any month", () => {
  setTransactionsMonth("all");
  setTransactionsAccount(null);
  const statement = { id: "s", user_id: "u", amount: 115, transaction_date: "2026-12-08",
    direction: "debit", transaction_classification: "expense", description: "Merchant", category: "ignore", account_label: "Bank" };
  const quick = { id: "q", user_id: "u", source: "quick", amount: 115, transaction_date: "2026-12-08",
    direction: "debit", transaction_type: "expense", description: "Eating Out", category: "eating_out" };
  const other = { ...quick, id: "q2", transaction_date: "2026-11-07", amount: 150, transaction_type: "investment" };
  const data = { transactions: [statement, quick, other], accounts: [], holdings: [], retirementAccounts: [], liabilities: [], goals: [], transactionsAvailable: true };
  try {
    let html = renderTransactions({ demo: false, data });
    assert.doesNotMatch(html, /data-find-quick-match="quick"/);
    assert.match(html, /data-find-quick-match="statement" data-match-id="s"/);
    assert.match(html, /data-action="save-transaction-classification">Save/);
    assert.doesNotMatch(html, /Select a Quick Add transaction/);
    setQuickMatchFilter("statement", "s");
    html = renderTransactions({ demo: false, data });
    assert.match(html, /data-quick-match="q" data-statement-id="s"/);
    assert.match(html, /data-quick-match="q2" data-statement-id="s" data-match-differences="date, amount, type"/);
    assert.match(html, /data-show-all-quick-matches>Close/);
    assert.match(html, /2026-11-07/);
    assert.deepEqual(listQuickStatementCandidates([statement, quick, { ...other, statement_transaction_id: "s2" },
      { ...quick, id: "foreign", user_id: "v" }], "s").map(({ quick: item }) => item.id), ["q"]);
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
  const entries = Array.from({ length: 102 }, (_, index) => ({ ...quick, id: `q${index}` }));
  assert.equal(listQuickStatementCandidates([statements[0], ...entries], "s0").length, 101);
  assert.deepEqual(listQuickStatementCandidates([statements[0], ...entries], "s0", { offset: 100 })
    .map(({ quick: item }) => item.id), ["q100", "q101"]);
  assert.equal(listQuickStatementCandidates([statements[0], ...entries, { id: "split", split_parent_id: "s0" }], "s0").length, 0);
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
  assert.equal(result.parts.find((part) => part.label === "Emergency fund").score, 15);
});

test("pending broker estimates increase invested and market values without changing units or profit", () => {
  const holding = { id: "fund", name: "Synthetic Liquid Fund", symbol: "SAMPLE", source: "zerodha_coin",
    holding_type: "mutual_fund", quantity: 1, average_price: 158996, current_price: 161092, pending_estimate: 10000 };
  assert.deepEqual(holdingValues(holding), { units: 1, cost: 168996, value: 171092, pnl: 2096, pending: 10000 });
  assert.equal(calculateNetWorth({ holdings: [holding] }).totalAssets, 171092);
  const html = renderInvestments({ demo: false, data: { accounts: [], holdings: [holding], retirementAccounts: [],
    goals: [], goalAssetValues: [], transactions: [] } });
  assert.match(html, /₹1,68,996/);
  assert.match(html, /₹1,71,092/);
  assert.match(html, /Estimate ₹10,000; sync required/);
  assert.match(html, /Sync does not reconcile them/);
  assert.match(html, /\+₹2,096/);
});

test("broker estimate choices require the selected active goal and matching holding type", () => {
  const goals = [{ id: "goal", status: "active", linked_assets: [
    { investment_holding_id: "fund" }, { investment_holding_id: "stock" }, { investment_holding_id: "manual" }
  ] }];
  const holdings = [
    { id: "fund", source: "zerodha_coin", holding_type: "mutual_fund" },
    { id: "stock", source: "zerodha", holding_type: "equity" },
    { id: "manual", source: "manual", holding_type: "mutual_fund" },
    { id: "other", source: "zerodha_coin", holding_type: "mutual_fund" }
  ];
  assert.deepEqual(eligibleBrokerHoldings("goal", "mutual_fund", goals, holdings).map((item) => item.id), ["fund"]);
  assert.deepEqual(eligibleBrokerHoldings("goal", "stock", goals, holdings).map((item) => item.id), ["stock"]);
  assert.deepEqual(eligibleBrokerHoldings("missing", "mutual_fund", goals, holdings), []);
  assert.deepEqual(eligibleBrokerHoldings("goal", "rd", goals, holdings), []);
  goals[0].status = "archived";
  assert.deepEqual(eligibleBrokerHoldings("goal", "mutual_fund", goals, holdings), []);
});

test("existing and statement-matched investment entries expose estimate actions", () => {
  setTransactionsMonth("all");
  setTransactionsAccount(null);
  const quick = asQuickTransaction({ id: "q", transaction_type: "investment", category: "mutual_fund",
    amount: 10000, transaction_date: "2026-12-01", goal_id: "goal", statement_transaction_id: "s" });
  const statement = { id: "s", amount: 10000, transaction_date: "2026-12-01", direction: "debit",
    description: "Purchase", category: "other", account_label: "Bank" };
  const data = { transactions: [statement, quick], accounts: [], holdings: [], retirementAccounts: [], liabilities: [], goals: [] };
  try {
    let html = renderTransactions({ demo: false, data });
    assert.match(html, /data-assign-investment-estimate="q"/);
    quick.estimate_holding_id = "fund";
    quick.estimate_active = true;
    html = renderTransactions({ demo: false, data });
    assert.match(html, /data-resolve-investment-estimate="q"/);
    assert.doesNotMatch(html, /data-assign-investment-estimate="q"/);
    quick.estimate_active = false;
    html = renderTransactions({ demo: false, data });
    assert.doesNotMatch(html, /data-(?:assign|resolve)-investment-estimate="q"/);
  } finally {
    setTransactionsMonth("current");
  }
});

test("transaction rows show saved bank names for Quick Add and matched statements", () => {
  setTransactionsMonth("all");
  setTransactionsAccount(null);
  const quick = (id, fields = {}) => asQuickTransaction({
    id, transaction_date: "2026-12-01", amount: 100, transaction_type: "expense", category: "rent",
    note: id, balance_account_id: null, ...fields
  });
  const data = {
    accounts: [{ id: "bank", name: "House & <Bank>", account_type: "savings_account", balance_type: "asset" }],
    transactions: [
      quick("paid", { balance_account_id: "bank" }),
      quick("salary", { transaction_type: "income", category: "salary", salary_account_id: "bank" }),
      quick("unassigned"),
      quick("missing", { balance_account_id: "missing" }),
      quick("matched", { balance_account_id: "bank", statement_transaction_id: "statement" }),
      { id: "statement", transaction_date: "2026-12-01", direction: "debit", amount: 100,
        description: "Statement debit", category: "fuel", account_label: "HDFC - 1234" }
    ]
  };
  try {
    const html = renderTransactions({ demo: false, data });
    assert.match(html, /Rent · paid<\/strong><\/td><td>Quick Add<span class="table-secondary">House &amp; &lt;Bank&gt;<\/span>/);
    assert.match(html, /data-income-transaction[^>]*>[\s\S]*?<td>Quick Add<span class="table-secondary">House &amp; &lt;Bank&gt;<\/span>/);
    assert.match(html, /Rent · unassigned<\/strong><\/td><td>Quick Add<span class="table-secondary">No bank assigned<\/span>/);
    assert.match(html, /Rent · missing<\/strong><\/td><td>Quick Add<span class="table-secondary">Bank account unavailable<\/span>/);
    assert.match(html, /Statement debit<\/strong><\/td><td>HDFC - 1234<span class="table-secondary">House &amp; &lt;Bank&gt;<\/span>/);
    data.accounts[0].name = "Renamed bank";
    assert.match(renderTransactions({ demo: false, data }), /Quick Add<span class="table-secondary">Renamed bank<\/span>/);
  } finally {
    setTransactionsMonth("current");
    setTransactionsAccount(null);
  }
});

test("Quick Add categories and amounts share type colors without exposing locked income", async () => {
  setTransactionsMonth("all");
  setTransactionsAccount(null);
  lockIncome();
  const categories = [
    ["expense", "fuel", "Fuel"], ["investment", "sip", "SIP"],
    ["liability", "home_loan", "Home Loan"], ["protection", "health_insurance", "Health Insurance"],
    ["income", "salary", "Salary"]
  ];
  const transactions = categories.map(([type, category]) => asQuickTransaction({
    id: `q-${type}`, transaction_type: type, category, amount: 125,
    transaction_date: "2026-12-01", budget_month: type === "income" ? "2027-01-01" : null
  }));
  const data = { transactions, accounts: [], holdings: [], retirementAccounts: [], liabilities: [], goals: [] };
  const row = (html, type) => [...html.matchAll(/<tr[^>]*data-quick-transaction[^>]*>[\s\S]*?<\/tr>/g)]
    .map(([value]) => value).find((value) => value.includes(`data-quick-delete="q-${type}"`));
  const locked = renderTransactions({ demo: false, data });
  for (const [type, , label] of categories) {
    const rendered = row(locked, type);
    assert.ok(rendered, type);
    assert.equal((rendered.match(new RegExp(`class="quick-type-${type}"`, "g")) || []).length, 2, type);
    if (type !== "income") {
      assert.match(rendered, new RegExp(`${type.charAt(0).toUpperCase()}${type.slice(1)} · ${label}`));
      assert.match(rendered, /−₹125/);
    } else {
      assert.doesNotMatch(rendered, /Salary|2027-01|125/);
    }
  }
  try {
    await unlockIncome(async () => {}, "test");
    const income = row(renderTransactions({ demo: false, data }), "income");
    assert.match(income, /Income · Salary · Budget 2027-01/);
    assert.match(income, /\+₹125/);
  } finally {
    lockIncome();
  }
});

test("review panel masks income and escapes notes without automatically confirming", () => {
  lockIncome();
  setTransactionsMonth("all");
  const quick = { id: "q", user_id: "u", source: "quick", amount: 500, transaction_date: "2026-12-13",
    direction: "credit", transaction_type: "income", quick_category: "salary",
    description: "Salary", note: "<private note>", category: null, income_category: "salary" };
  const statement = { id: "s", user_id: "u", amount: 500, transaction_date: "2026-12-13", direction: "credit",
    transaction_classification: "income", income_category: "salary", description: "Private salary", account_label: "Bank" };
  setQuickMatchFilter("statement", "s");
  const html = renderTransactions({ demo: false, data: { transactions: [quick, statement], accounts: [], holdings: [],
    retirementAccounts: [], liabilities: [], goals: [], transactionsAvailable: true } });
  setQuickMatchFilter(null, null);
  assert.match(html, /Select a Quick Add transaction/);
  assert.match(html, /data-quick-match="q"/);
  assert.doesNotMatch(html, /Private salary|<private note>|&lt;private note&gt;/);
});

test("confirmed matches display one statement row with Quick Add details and unlink action", () => {
  setTransactionsMonth("all");
  setTransactionsAccount(null);
  const statement = { id: "s", user_id: "u", amount: 115, transaction_date: "2026-12-08",
    direction: "debit", transaction_classification: "expense", description: "Synthetic merchant", category: "eating_out", account_label: "HDFC Bank - 1234" };
  const quick = { id: "q", user_id: "u", source: "quick", statement_transaction_id: "s", amount: 115,
    transaction_date: "2026-12-08", direction: "debit", transaction_type: "expense",
    quick_category: "fuel", subcategory: "petrol", description: "Fuel", category: "fuel", account_label: "Quick Add", note: "<lunch>" };
  const data = { transactions: [statement, quick], accounts: [], holdings: [], retirementAccounts: [], liabilities: [], goals: [], transactionsAvailable: true };
  const html = renderTransactions({ demo: false, data });
  assert.equal((html.match(/data-transaction-account-row=/g) || []).length, 1);
  assert.match(html, /<th[^>]*>QUICK ADD DESCRIPTION<\/th><th[^>]*>QUICK ADD TYPE<\/th>/);
  assert.match(html, /<strong>Synthetic merchant<\/strong>/);
  assert.match(html, /<td>Fuel · &lt;lunch&gt;<\/td><td class="quick-type-expense">Expense · Fuel · Petrol<\/td>/);
  assert.match(html, /transaction-classification-display quick-type-label quick-type-expense/);
  assert.match(html, /<td class="quick-type-expense">−₹115<\/td>/);
  assert.match(html, /To review <span class="badge">0<\/span>/);
  assert.doesNotMatch(html, />Matched:|>Not matched/);
  assert.match(html, /data-quick-unlink="q"/);
  assert.doesNotMatch(html, /data-quick-delete="q"/);
  assert.match(html, /All accounts<span>1<\/span>/);
  assert.match(html, /HDFC Bank - 1234<span>1<\/span>/);
  assert.doesNotMatch(html, /data-transaction-account="Quick Add"/);
  assert.equal(summarizeTransactions(data.transactions).expenses, 115);

  const unlinked = renderTransactions({ demo: false, data: { ...data, transactions: [statement, { ...quick, statement_transaction_id: null }] } });
  assert.equal((unlinked.match(/data-transaction-account-row=/g) || []).length, 2);
  assert.match(unlinked, /data-find-quick-match="statement" data-match-id="s"/);
  assert.match(unlinked, /To review <span class="badge">1<\/span>/);
  assert.doesNotMatch(unlinked, />Matched:|>Not matched/);
  assert.equal(summarizeTransactions([statement, { ...quick, statement_transaction_id: null }]).expenses, 230);

  setTransactionsMonth("2026-12");
  const differentMonth = renderTransactions({ demo: false, data: { ...data, transactions: [statement, { ...quick, transaction_date: "2026-11-08" }] } });
  assert.match(differentMonth, /To review <span class="badge">0<\/span>/);
  assert.match(differentMonth, /Fuel · &lt;lunch&gt;/);
  setTransactionsMonth("2026-11");
  assert.match(renderTransactions({ demo: false, data: { ...data, transactions: [statement, { ...quick, transaction_date: "2026-11-08" }] } }), /To review <span class="badge">0<\/span>/);
  setTransactionsMonth("all");
});

test("matched category and amount follow the statement when Quick Add has a different type", () => {
  setTransactionsMonth("all");
  setTransactionsAccount(null);
  const statement = { id: "s", amount: 115, transaction_date: "2026-12-08", direction: "debit",
    transaction_classification: "expense", description: "Merchant", category: "fuel", account_label: "Bank" };
  const quick = { id: "q", source: "quick", statement_transaction_id: "s", amount: 115,
    transaction_date: "2026-12-08", direction: "debit", transaction_type: "investment", description: "SIP" };
  const html = renderTransactions({ demo: false, data: { transactions: [statement, quick], accounts: [],
    holdings: [], retirementAccounts: [], liabilities: [], goals: [] } });
  assert.match(html, /transaction-classification-display quick-type-label quick-type-expense/);
  assert.match(html, /<td class="quick-type-investment">Investment · SIP<\/td>/);
  assert.match(html, /<td class="quick-type-expense">−₹115<\/td>/);
});

test("confirming a match removes the entry from selection for another statement", () => {
  setTransactionsMonth("all");
  setTransactionsAccount(null);
  const statement = { id: "s1", user_id: "u", amount: 115, transaction_date: "2026-12-08",
    direction: "debit", transaction_classification: "expense", description: "Synthetic merchant", category: "eating_out", account_label: "Bank" };
  const quick = { id: "q1", user_id: "u", source: "quick", amount: 115, transaction_date: "2026-12-08",
    direction: "debit", transaction_type: "expense", quick_category: "eating_out", description: "Eating Out", category: "eating_out" };
  const rows = [statement, { ...statement, id: "s2" }, quick, { ...quick, id: "q2" }];
  const data = { transactions: rows, accounts: [], holdings: [], retirementAccounts: [], liabilities: [], goals: [], transactionsAvailable: true };
  setQuickMatchFilter("statement", "s2");
  assert.equal((renderTransactions({ demo: false, data }).match(/data-quick-match=/g) || []).length, 2);
  const confirmed = rows.map((row) => row.id === "q1" ? { ...row, statement_transaction_id: "s1" } : row);
  const html = renderTransactions({ demo: false, data: { ...data, transactions: confirmed } });
  assert.equal((html.match(/data-quick-match=/g) || []).length, 1);
  assert.match(html, /data-quick-match="q2" data-statement-id="s2"/);
  assert.doesNotMatch(html, /data-quick-match="q1"|data-statement-id="s1"/);
  assert.match(renderTransactions({ demo: false, data: { ...data, transactions: [statement, confirmed[2]] } }),
    /No unmatched Quick Add transactions are available/);
  setQuickMatchFilter(null, null);
});

test("matched income keeps Quick Add details private while locked", async () => {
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
  try {
    await unlockIncome(async () => {}, "test");
    const revealed = renderTransactions({ demo: false, data: { transactions: [statement, quick], accounts: [], holdings: [],
      retirementAccounts: [], liabilities: [], goals: [], transactionsAvailable: true } });
    assert.match(revealed, /Private employer/);
    assert.match(revealed, /Private note/);
  } finally {
    lockIncome();
  }
});

test("income Quick Add details stay private when the selected bank row is a debit", () => {
  lockIncome();
  setTransactionsMonth("all");
  const statement = { id: "s", user_id: "u", amount: 100, transaction_date: "2026-12-01",
    direction: "debit", transaction_classification: "expense", description: "Merchant", account_label: "Bank" };
  const quick = { id: "q", user_id: "u", source: "quick", amount: 120, transaction_date: "2026-11-01",
    direction: "credit", transaction_type: "income", description: "Salary", note: "Private income note" };
  const data = { transactions: [statement, quick], accounts: [], holdings: [], retirementAccounts: [], liabilities: [], goals: [], transactionsAvailable: true };
  setQuickMatchFilter("statement", "s");
  assert.doesNotMatch(renderTransactions({ demo: false, data }), /Private income note/);
  setQuickMatchFilter(null, null);
  const linked = { ...quick, statement_transaction_id: "s" };
  assert.doesNotMatch(renderTransactions({ demo: false, data: { ...data, transactions: [statement, linked] } }), /Private income note/);
});
