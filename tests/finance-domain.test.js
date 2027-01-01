import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  annualPremiumCommitment,
  buildProtectionPolicyRecord,
  buildMonthlyCashflow,
  calculateMonthlySalaryBalance,
  calculateSalaryReserve,
  calculateNetWorth,
  expenseCategories,
  incomeCategories,
  insuranceTypes,
  insuranceTypeCoverageCategory,
  isProtectionCategory,
  getNetWorthTrend,
  summarizeProtectionPolicies,
  summarizeTransactions
} from "../src/models/finance.js";
import { cacheInvestmentAssets, renderInvestmentAssetDialog, renderInvestments } from "../src/modules/investments.js";
import { getDemoInvestmentData, resetDemoInvestments, saveDemoInvestment } from "../src/modules/demo-investments.js";
import { renderDashboard } from "../src/modules/dashboard.js";
import { renderWealth } from "../src/modules/wealth.js";
import { getFinancialGoal, renderGoals, resetDemoGoals, saveDemoGoal } from "../src/modules/goals.js";
import { renderLiabilities, renderLiabilityDialog } from "../src/modules/liabilities.js";
import { renderProtection, renderProtectionPolicyDialog } from "../src/modules/protection.js";
import { renderRetirement } from "../src/modules/retirement.js";
import { renderSettings } from "../src/modules/application-info.js";
import {
  getTransactionClassification,
  getTransactionsPeriodSummary,
  renderStatementImportResult,
  renderStatementPreview,
  renderTransactions,
  setTransactionsAccount,
  setTransactionsMonth,
  setTransactionTab
} from "../src/modules/transactions.js";
import {
  applyRememberedStatementCategories,
  clearRememberedStatementCategories,
  rememberStatementClassification
} from "../src/lib/statement-category-memory.js";
import { lockIncome, unlockIncome } from "../src/lib/income-privacy.js";
import { formatGoalName, normalizeName } from "../src/lib/name-formatting.js";
import { applyLinkedSalaryBudget } from "../src/models/quick-statement-matching.js";
import { calculateOverviewAllocationDetails, validateGoalDates } from "../src/models/goals.js";
import { localDate } from "../src/models/quick-transaction.js";

test("settings exposes bank account controls without exposing them in demo mode", () => {
  const account = { id: "bank-1", name: "Legacy <bank>", account_type: "bank", balance_type: "asset", balance: 100 };
  const html = renderSettings({ demo: false, data: { accounts: [account] } });
  assert.match(html, /data-action="edit-bank-account" data-account-id="bank-1"/);
  assert.match(html, /data-action="delete-bank-account" data-account-id="bank-1"/);
  assert.match(html, /Legacy &lt;bank&gt;/);
  const demo = renderSettings({ demo: true, data: { accounts: [account] } });
  assert.doesNotMatch(demo, /data-action="(?:edit|delete)-bank-account"/);
});

test("bank tracking exposes opening setup and transaction assignments without assigning salary twice", () => {
  const accounts = [
    { id: "bank", name: "Tracked Bank", account_type: "savings_account", balance_type: "asset", balance: 800, balance_tracking_start_date: "2020-01-01" },
    { id: "new", name: "New Bank", account_type: "bank", balance_type: "asset", balance: 100, balance_tracking_start_date: null }
  ];
  const transactions = [
    { id: "expense", source: "quick", transaction_type: "expense", quick_category: "fuel", description: "Fuel",
      transaction_date: "2020-01-10", direction: "debit", amount: 200, category: "fuel", balance_account_id: "bank" },
    { id: "salary", source: "quick", transaction_type: "income", quick_category: "salary", description: "Salary",
      transaction_date: "2020-01-10", direction: "credit", amount: 100, salary_account_id: "bank" },
    { id: "statement", transaction_date: "2020-01-10", direction: "debit", amount: 20,
      account_label: "Tracked Bank", description: "Shop", category: "fuel" }
  ];
  const data = { accounts, transactions, holdings: [], retirementAccounts: [], goalAssetValues: [], goals: [], liabilities: [] };
  const settings = renderSettings({ demo: false, data });
  assert.match(settings, /Tracked Bank: ₹800/);
  assert.match(settings, /Tracking from 2020-01-01/);
  assert.match(settings, /data-action="start-bank-tracking" data-account-id="new"/);
  assert.match(renderInvestments({ demo: false, data }), /TRACKED BANK[\s\S]*?<td>₹800<\/td>/);
  setTransactionsMonth("all");
  try {
    const expenses = renderTransactions({ demo: false, data });
    assert.match(expenses, /data-balance-transaction="expense" data-balance-kind="quick">Change bank assignment/);
    assert.match(expenses, /data-balance-transaction="statement" data-balance-kind="statement">Assign bank account/);
    assert.doesNotMatch(expenses, /data-balance-transaction="salary"/);
    assert.match(expenses, /<option value="bank">Tracked Bank · from 2020-01-01<\/option>/);
    assert.doesNotMatch(expenses, /<option value="new">New Bank · from/);
  } finally {
    setTransactionsMonth("current");
  }
});

test("goal dates are optional, editable and shown without inventing legacy start dates", () => {
  resetDemoGoals();
  try {
    validateGoalDates(null, "2030-01-01");
    validateGoalDates("2026-01-01", "2026-01-01");
    assert.throws(() => validateGoalDates("2026-02-30", null), /valid goal dates/);
    assert.throws(() => validateGoalDates("2030-01-02", "2030-01-01"), /End date must be on or after/);
    const values = { name: "Dated example", target_amount: 100, category: "other",
      start_date: "2026-01-02", target_date: "2030-12-31" };
    const id = saveDemoGoal(null, values);
    let html = renderGoals({ demo: true });
    assert.match(html, /Start date: <strong>2 Jan 2026<\/strong>/);
    assert.match(html, /End date: <strong>31 Dec 2030<\/strong>/);
    assert.equal(getFinancialGoal(id).start_date, "2026-01-02");
    saveDemoGoal(id, { ...values, start_date: null, target_date: "2031-01-01" });
    html = renderGoals({ demo: true });
    assert.doesNotMatch(html, /Start date: <strong>2 Jan 2026<\/strong>/);
    assert.match(html, /End date: <strong>1 Jan 2031<\/strong>/);
    assert.equal(getFinancialGoal(id).start_date, null);
    assert.throws(() => saveDemoGoal(id, { ...values, start_date: "2031-01-01" }), /End date must be on or after/);
  } finally {
    resetDemoGoals();
  }
});

test("overview orders summary cards before health, wealth, goals, and review", () => {
  for (const demo of [false, true]) {
    const html = renderDashboard({ demo, data: {} });
    const labels = [
      "Net Worth", "Assets", "Liabilities", "Emergency Fund", "Retirement Fund",
      "Health Cover", "Life Cover", "Yearly Income", "Monthly Outflows", "Spending"
    ];
    const positions = [
      ...labels.map((label) => html.indexOf(`class="metric-box-label">${label}<`)),
      ...["Financial Health Score", "Planned vs Uncommitted Wealth", "Goal Progress", "Review Queue"]
        .map((label) => html.indexOf(`>${label}<`))
    ];
    assert.ok(positions.every((position) => position >= 0));
    assert.ok(positions.every((position, index) => index === 0 || position > positions[index - 1]));
  }
});

test("private overview does not display sample review transactions", () => {
  const html = renderDashboard({ demo: false, data: {} });
  assert.doesNotMatch(html, /₹2,500 · 15 Dec 2026|₹1,200 · 12 Dec 2026/);
  assert.match(html, /data-page="expenses">Open Expenses/);
});

test("overview liability breakdown shows each outstanding principal", () => {
  const html = renderDashboard({ demo: false, data: { liabilities: [
    { name: "Home <loan>", outstanding_principal: 125.25 },
    { name: "Car loan", outstanding_principal: 50 },
    { name: "Paid loan", outstanding_principal: 0 }
  ] } });
  const card = html.match(/<div class="metric-box-label">Liabilities<\/div>[^]*?<\/details>/)[0];
  assert.match(card, /₹175\.25/);
  assert.match(card, /<summary>View breakdown<\/summary>/);
  assert.match(card, /Home &lt;loan&gt;<\/span><strong class="negative-text">₹125\.25/);
  assert.match(card, /Car loan<\/span><strong class="negative-text">₹50/);
  assert.match(card, /Paid loan<\/span><strong class="negative-text">₹0/);

  const empty = renderDashboard({ demo: false, data: { liabilities: [] } });
  assert.match(empty, /No liabilities recorded\./);
  const demo = renderDashboard({ demo: true });
  assert.match(demo, /Sample loan<\/span><strong class="negative-text">₹1,00,000/);
});

test("expenses heading is consistent in private, demo, and setup views", () => {
  for (const context of [
    { demo: true },
    { demo: false, data: {} },
    { demo: false, data: { transactionsAvailable: false } },
    { demo: false, data: { transactionClassificationsAvailable: false } }
  ]) {
    assert.match(renderTransactions(context), /<h1>Expenses<\/h1>/);
  }
});

test("overview monthly outflows continue to include all recorded outflows once", () => {
  lockIncome();
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const previous = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const previousMonth = `${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, "0")}`;
  const quickSalary = { id: "quick-salary", source: "quick", direction: "credit", transaction_type: "income",
    quick_category: "salary", amount: 1000.75, transaction_date: `${previousMonth}-25`, budget_month: `${month}-01`,
    statement_transaction_id: "bank-salary" };
  const [bankSalary] = applyLinkedSalaryBudget([{
    id: "bank-salary", direction: "credit", transaction_classification: "income", income_category: "salary",
    amount: 1000.75, transaction_date: `${previousMonth}-25`
  }], [quickSalary]);
  const row = (id, amount, fields = {}) => ({ id, amount, direction: "debit", transaction_date: `${month}-01`, ...fields });
  const transactions = [
    quickSalary, bankSalary,
    row("extra-salary", 200, { source: "quick", direction: "credit", quick_category: "salary", transaction_type: "income" }),
    row("bonus", 999, { direction: "credit", income_category: "bonus" }),
    row("expense", 100.25, { category: "groceries" }),
    row("matched-expense", 100.25, { source: "quick", statement_transaction_id: "expense", category: "groceries" }),
    row("investment", 200, { investment_account_id: "deposit" }),
    row("loan", 50, { liability_id: "loan" }),
    row("insurance", 20, { protection_category: "health_insurance" }),
    row("bill", 90, { category: "ignore" }),
    row("bill-part", 25, { category: "fuel", split_parent_id: "bill" }),
    row("ignored", 999, { category: "ignore" }),
    row("previous", 999, { category: "fuel", transaction_date: `${previousMonth}-01` })
  ];
  assert.deepEqual(calculateMonthlySalaryBalance(transactions, month), { salary: 1200.75, outflows: 395.25, pending: 805.5 });
  const html = renderDashboard({ demo: false, data: { transactions } });
  assert.match(html, /metric-box-label">Monthly Outflows<\/div>\s*<div class="metric-box-value">₹395\.25<\/div>/);
});

test("overview uses saved balances without deducting historical transactions again", () => {
  const now = new Date();
  const today = localDate(now);
  const future = localDate(new Date(now.getFullYear() + 1, now.getMonth(), 1));
  const expense = (id, amount, fields = {}) => ({
    id, amount, direction: "debit", transaction_date: today, category: "groceries", ...fields
  });
  const data = {
    accounts: [
      { id: "bank", account_type: "bank", balance_type: "asset", balance: 1000.25 },
      { id: "savings", account_type: "savings_account", balance_type: "asset", balance: 250 },
      { id: "deposit", account_type: "fd", balance_type: "asset", balance: 400 },
      { id: "other", account_type: "other", balance_type: "asset", balance: 200 }
    ],
    retirementAccounts: [{ balance: 300 }],
    liabilities: [{ outstanding_principal: 100 }],
    transactions: [
      expense("statement", 100.25),
      expense("matched", 100.25, { source: "quick", statement_transaction_id: "statement" }),
      expense("quick", 20, { source: "quick", transaction_type: "expense" }),
      expense("parent", 500, { category: "ignore" }),
      expense("split", 30, { split_parent_id: "parent" }),
      expense("previous", 40, { transaction_date: "2020-01-01" }),
      expense("future", 1000, { transaction_date: future }),
      expense("ignored", 1000, { category: "ignore" }),
      expense("emi", 1000, { category: null, liability_id: "loan" }),
      expense("investment", 1000, { category: null, investment_account_id: "deposit" }),
      expense("insurance", 1000, { category: null, protection_category: "health_insurance" }),
      expense("income", 1000, { category: null, direction: "credit" })
    ]
  };
  const html = renderDashboard({ demo: false, data });
  assert.match(html, /Savings &amp; Bank Balances<\/span><strong class="">₹1,250\.25/);
  assert.doesNotMatch(html, /Recorded expenses through today/);
  assert.match(html, /metric-box-label">Assets<\/div>\s*<div class="metric-box-value positive-text">₹1,850\.25/);
  assert.match(html, /metric-box-label">Net Worth<\/div>\s*<div class="metric-box-value positive-text">₹2,050\.25/);
  assert.match(html, /transactions may not yet be reflected in bank balances/);
  assert.equal(data.accounts[0].balance, 1000.25);
});

test("overview displays saved balances when transaction data is unavailable", () => {
  for (const flags of [
    { transactionsAvailable: false },
    { quickTransactionsAvailable: false },
    { transactionClassificationsAvailable: false }
  ]) {
    const html = renderDashboard({ demo: false, data: { accounts: [
      { account_type: "bank", balance_type: "asset", balance: 100 }
    ], ...flags } });
    assert.match(html, /metric-box-label">Assets<\/div>\s*<div class="metric-box-value positive-text">₹100/);
    assert.match(html, /metric-box-label">Net Worth<\/div>\s*<div class="metric-box-value positive-text">₹100/);
  }
  const html = renderDashboard({ demo: false, data: {
    accounts: [{ account_type: "bank", balance_type: "asset", balance: 100 }],
    transactions: [{ transaction_date: localDate(), direction: "debit", category: "fuel", amount: 140 }]
  } });
  assert.match(html, /Savings &amp; Bank Balances<\/span><strong class="">₹100/);
  assert.match(html, /metric-box-label">Assets<\/div>\s*<div class="metric-box-value positive-text">₹100/);
});

test("overview yearly income uses allocated months while spending uses transaction dates", async () => {
  const year = new Date().getFullYear();
  const row = (id, amount, fields = {}) => ({ id, amount, direction: "debit",
    transaction_date: `${year}-01-01`, ...fields });
  const transactions = [
    row("salary", 1000.10, { direction: "credit", income_category: "salary", budget_month: `${year + 1}-01-01` }),
    row("matched-salary", 1000.10, { source: "quick", direction: "credit", transaction_type: "income", statement_transaction_id: "salary" }),
    row("bonus", 200.20, { source: "quick", direction: "credit", transaction_type: "income", transaction_date: `${year}-12-31` }),
    row("interest", 5, { direction: "credit", income_category: "fd_interest" }),
    row("expense", 100.25, { category: "groceries" }),
    row("matched-expense", 100.25, { source: "quick", category: "groceries", statement_transaction_id: "expense" }),
    row("quick-expense", 30.40, { source: "quick", transaction_type: "expense", category: "fuel" }),
    row("loan", 50.15, { liability_id: "loan" }),
    row("bill", 90, { category: "ignore" }),
    row("bill-expense", 25.05, { category: "fuel", split_parent_id: "bill" }),
    row("bill-emi", 15.10, { liability_id: "loan", split_parent_id: "bill" }),
    row("investment", 300, { investment_account_id: "deposit" }),
    row("insurance", 400, { protection_category: "health_insurance" }),
    row("ignored-income", 500, { direction: "credit", category: "ignore" }),
    row("last-year", 600, { direction: "credit", transaction_date: `${year - 1}-12-31`, budget_month: `${year}-01-01` }),
    row("next-year", 700, { category: "fuel", transaction_date: `${year + 1}-01-01` })
  ];
  lockIncome();
  try {
    let html = renderDashboard({ demo: false, data: { transactions } });
    assert.match(html, /metric-box-label">Yearly Income<\/div>\s*<div class="metric-box-value"><span class="sensitive-income"><span data-income-value="\d+">₹ ••••••/);
    assert.doesNotMatch(html, /₹805\.20/);
    assert.match(html, /metric-box-label">Spending<\/div>\s*<div class="metric-box-value">₹220\.95<\/div>/);
    assert.match(html, new RegExp(`Expenses \\+ EMIs · ${year}`));
    await unlockIncome(async () => {}, "password");
    html = renderDashboard({ demo: false, data: { transactions } });
    assert.match(html, /metric-box-label">Yearly Income<\/div>\s*<div class="metric-box-value"><span class="sensitive-income"><span data-income-value="\d+">₹805\.20/);
    assert.match(html, /metric-box-label">Spending<\/div>\s*<div class="metric-box-value">₹220\.95<\/div>/);
  } finally {
    lockIncome();
  }
});

test("yearly income honors salary allocation across December and matched bank entries", async () => {
  const year = new Date().getFullYear();
  const salary = (id, date, budget, statementId = null) => ({
    id, source: "quick", direction: "credit", transaction_type: "income", quick_category: "salary",
    amount: 100000, transaction_date: date, budget_month: `${budget}-01`, statement_transaction_id: statementId
  });
  const previous = salary("previous", `${year - 1}-12-31`, `${year}-01`);
  const november = salary("november", `${year}-11-30`, `${year}-12`, "matched-bank");
  const december = salary("december", `${year}-12-31`, `${year + 1}-01`, "next-bank");
  const matchedBank = applyLinkedSalaryBudget([{
    id: "matched-bank", direction: "credit", transaction_classification: "income", income_category: "salary",
    amount: 100000, transaction_date: `${year}-11-30`
  }], [november])[0];
  const nextBank = applyLinkedSalaryBudget([{
    id: "next-bank", direction: "credit", transaction_classification: "income", income_category: "salary",
    amount: 100000, transaction_date: `${year}-12-31`
  }], [december])[0];
  const bonus = { direction: "credit", income_category: "bonus", amount: 500,
    transaction_date: `${year}-12-31` };
  const lastYearBonus = { ...bonus, amount: 999, transaction_date: `${year - 1}-12-31` };
  const transactions = [previous, november, december, matchedBank, nextBank, bonus, lastYearBonus];
  lockIncome();
  try {
    await unlockIncome(async () => {}, "password");
    const screenshot = renderDashboard({ demo: false, data: { transactions: [november, december, matchedBank, nextBank] } });
    assert.match(screenshot, /metric-box-label">Yearly Income<\/div>\s*<div class="metric-box-value"><span class="sensitive-income"><span data-income-value="\d+">₹1,00,000/);
    const html = renderDashboard({ demo: false, data: { transactions } });
    assert.match(html, /metric-box-label">Yearly Income<\/div>\s*<div class="metric-box-value"><span class="sensitive-income"><span data-income-value="\d+">₹2,00,500/);
    assert.match(html, new RegExp(`Allocated for ${year}`));
  } finally {
    lockIncome();
  }
});

test("overview yearly totals show zero for no entries and unavailable when a source is missing", async () => {
  lockIncome();
  try {
    await unlockIncome(async () => {}, "password");
    const empty = renderDashboard({ demo: false, data: { transactions: [] } });
    assert.match(empty, /metric-box-label">Yearly Income<\/div>\s*<div class="metric-box-value"><span class="sensitive-income"><span data-income-value="\d+">₹0/);
    assert.match(empty, /metric-box-label">Spending<\/div>\s*<div class="metric-box-value">₹0<\/div>/);
    for (const flags of [{ transactionsAvailable: false }, { quickTransactionsAvailable: false }]) {
      const html = renderDashboard({ demo: false, data: { transactions: [], ...flags } });
      assert.match(html, /metric-box-label">Yearly Income<\/div>\s*<div class="metric-box-value">—<\/div>/);
      assert.match(html, /metric-box-label">Spending<\/div>\s*<div class="metric-box-value">—<\/div>/);
      assert.match(html, /Transaction data unavailable/);
    }
  } finally {
    lockIncome();
  }
});

test("overview breakdown reconciles shared goal allocations and includes emergency assets once", () => {
  const bank = { id: "bank-asset", financial_account_id: "bank", asset_type: "savings_account", current_value: 1000.01 };
  const fund = { id: "fund-asset", investment_holding_id: "fund", asset_type: "mutual_fund", current_value: 200.01 };
  const deposit = { id: "deposit-asset", financial_account_id: "deposit", asset_type: "fd", current_value: 200 };
  const retirement = { id: "retirement-asset", retirement_account_id: "retirement", asset_type: "epf", current_value: 300 };
  const goals = [
    { id: "emergency", name: "Emergency Fund", category: "emergency_fund", status: "active", target_amount: 2000,
      current_amount: 250, linked_assets: [{ ...bank, allocation_percent: 25 }] },
    { id: "later", name: "<Future>", wealth_type: "uncommitted", status: "archived",
      linked_assets: [{ ...bank, allocation_percent: 50 }] },
    { id: "home", name: "Home", wealth_type: "planned", status: "active", target_amount: 1000,
      current_amount: 250, linked_assets: [{ ...fund, allocation_percent: 50 }, { ...retirement, allocation_percent: 50 }] }
  ];
  const data = {
    accounts: [
      { id: "bank", account_type: "savings_account", balance_type: "asset", balance: 1000.01 },
      { id: "deposit", account_type: "fd", balance_type: "asset", balance: 200 },
      { id: "other", account_type: "other", balance_type: "asset", balance: 100 },
      { id: "broker", account_type: "brokerage", balance_type: "asset", balance: 9999 }
    ],
    holdings: [{ id: "fund", quantity: 1, current_price: 200.01 }],
    retirementAccounts: [{ id: "retirement", balance: 300 }],
    liabilities: [{ outstanding_principal: 100 }],
    protectionPolicies: [
      { category: "health_insurance", coverage_amount: 10000 },
      { category: "health_insurance", insurance_type: "corporate_health_insurance", coverage_amount: 23000.25 },
      { category: "term_insurance", coverage_amount: 9000.5 },
      { category: "life_insurance", insurance_type: "corporate_term_insurance", coverage_amount: 3000 },
      { category: "life_insurance", coverage_amount: 999999 },
      { category: "car_insurance", coverage_amount: 999999 }
    ],
    goalAssetValues: [bank, fund, deposit, retirement],
    goals
  };
  const allocation = calculateOverviewAllocationDetails(data);
  assert.equal(allocation.total, 1700.02);
  assert.equal(allocation.planned, 500.01);
  assert.equal(allocation.uncommitted, 1200.01);
  assert.equal(allocation.unallocated, 700);
  assert.equal(allocation.emergency, 250);
  assert.equal(Math.round((allocation.planned + allocation.uncommitted) * 100), Math.round(allocation.total * 100));
  const html = renderDashboard({ demo: false, data });
  assert.match(html, /Net Worth<\/div>\s*<div class="metric-box-value positive-text">₹1,700\.02/);
  assert.match(html, /Assets \(excluding retirement\)<\/span><strong class="positive-text">₹1,500\.02/);
  assert.match(html, /Retirement Fund<\/span><strong class="positive-text">₹300/);
  assert.match(html, /Outstanding Liabilities<\/span><strong class="negative-text">−₹100/);
  assert.match(html, /Emergency Fund \(saved allocation\)<\/span><strong class="">₹250/);
  assert.match(html, /metric-box-label">Liabilities<\/div>\s*<div class="metric-box-value negative-text">₹100/);
  assert.match(html, /metric-box-label">Emergency Fund<\/div>\s*<div class="metric-box-value positive-text">₹250/);
  assert.match(html, /metric-box-label">Retirement Fund<\/div>\s*<div class="metric-box-value positive-text">₹300/);
  assert.match(html, /metric-box-label">Health Cover<\/div>\s*<div class="metric-box-value positive-text">₹33,000\.25/);
  assert.match(html, /metric-box-label">Life Cover<\/div>\s*<div class="metric-box-value positive-text">₹12,000\.50/);
  assert.match(html, /Total goal-eligible wealth<\/span>\s*<strong>₹1,700\.02/);
  assert.match(html, /&lt;Future&gt;<\/span><strong class="">₹500\.01/);
  assert.match(html, /Not allocated to any goal<\/span><strong class="positive-text">₹700/);
  assert.match(html, /not necessarily available cash/);
  assert.doesNotMatch(html, /₹\s*₹/);
});

test("overview allocation handles empty, overallocated, and sub-paise shares", () => {
  assert.deepEqual(calculateOverviewAllocationDetails({}), {
    total: 0, planned: 0, uncommitted: 0, unallocated: 0, emergency: 0, goalAmounts: []
  });
  const asset = { id: "a", asset_type: "savings_account", current_value: 0.01 };
  const goals = [
    { name: "One", linked_assets: [{ id: "a", allocation_percent: 80 }] },
    { name: "Two", wealth_type: "uncommitted", linked_assets: [{ id: "a", allocation_percent: 80 }] }
  ];
  const result = calculateOverviewAllocationDetails({ goalAssetValues: [asset, asset], goals });
  assert.equal(result.total, 0.01);
  assert.equal(result.planned + result.uncommitted, 0.01);
  assert.equal(result.unallocated, 0);
  assert.equal(result.goalAmounts.reduce((sum, item) => sum + item.amount, 0), 0.01);
  const html = renderDashboard({ demo: false, data: { liabilities: [{ outstanding_principal: 10 }] } });
  assert.match(html, /metric-box-value negative-text">−₹10/);
  assert.doesNotMatch(html, /₹\s*₹/);
});

test("wealth overview uses existing net worth and shared allocation calculations", () => {
  const data = {
    accounts: [
      { id: "bank", name: "<Savings>", balance_type: "asset", account_type: "savings_account", balance: "1000" },
      { name: "Brokerage balance", balance_type: "asset", account_type: "brokerage", balance: "900" },
      { name: "Legacy EPF", balance_type: "asset", account_type: "epf", balance: "800" }
    ],
    holdings: [{ id: "fund", name: "Real fund", quantity: "2", current_price: null, average_price: "100" }],
    retirementAccounts: [{ id: "epf", name: "Real pension", balance: "300" }],
    liabilities: [{ name: "Real loan", outstanding_principal: "100" }],
    goals: [{ wealth_type: "planned", linked_assets: [{ financial_account_id: "bank", allocation_percent: 50 }] }]
  };
  const html = renderWealth({ demo: false, data });
  assert.match(html, /Total Assets<\/span><span class="wealth-breakdown-value">₹1,500<\/span>/);
  assert.match(html, /Net Worth<\/span><span class="wealth-breakdown-value wealth-net-worth">₹1,400<\/span>/);
  for (const [label, amount] of [["Bank Accounts", "1,000"], ["Investments", "200"], ["Retirement", "300"], ["Liabilities", "100"]]) {
    assert.match(html, new RegExp(`${label}<\\/h4>[\\s\\S]*?wealth-card-amount">₹${amount}<\\/div>`));
  }
  for (const name of ["&lt;Savings&gt;", "Real fund", "Real pension", "Real loan"]) assert.ok(html.includes(name));
  assert.doesNotMatch(html, /<Savings>|Brokerage balance|Legacy EPF|Illustrative data|Axis Mutual Fund|Shared goal|Archived goal|% of total wealth/);
  assert.match(html, /Planned Wealth: <strong>₹500/);
  assert.match(html, /Uncommitted Wealth: <strong>₹1,000/);
  for (const page of ["investments", "retirement", "liabilities"]) assert.match(html, new RegExp(`data-page="${page}"`));
});

test("wealth overview shows an empty state without example records", () => {
  const html = renderWealth({ demo: false, data: {} });
  assert.match(html, /No assets or liabilities recorded yet/);
  assert.doesNotMatch(html, /Illustrative data|State Bank of India|Axis Mutual Fund|Home Loan|Shared goal|Archived goal|% of total wealth/);
});

test("wealth ring represents net worth as a share of assets only when meaningful", () => {
  const account = { balance_type: "asset", account_type: "savings_account", balance: 1000 };
  const positive = renderWealth({ demo: false, data: { accounts: [account], liabilities: [{ outstanding_principal: 250 }] } });
  assert.match(positive, /stroke-dasharray="75 100"/);
  assert.match(positive, /75% of assets/);
  const zero = renderWealth({ demo: false, data: { accounts: [account], liabilities: [{ outstanding_principal: 1000 }] } });
  assert.match(zero, /0% of assets/);
  assert.doesNotMatch(zero, /wealth-circle-progress/);
  for (const data of [{}, { accounts: [account], liabilities: [{ outstanding_principal: 1500 }] }]) {
    const html = renderWealth({ demo: false, data });
    assert.doesNotMatch(html, /wealth-circle-progress|% of assets/);
    assert.match(html, /wealth-circle-label">Net worth/);
  }
});

test("wealth bank card splits real bank balances without counting deposits", () => {
  const accounts = [
    { name: "HDFC Bank - 1234", account_type: "savings_account", balance_type: "asset", balance: "1000.25" },
    { name: "ICICI Bank - 5678", account_type: "current_account", balance_type: "asset", balance: "200.50" },
    { name: "Fixed deposit", account_type: "fd", balance_type: "asset", balance: "500" }
  ];
  const html = renderWealth({ demo: false, data: { accounts } });
  const bankCard = html.split('<h4 class="wealth-card-title">Bank Accounts</h4>')[1].split('</div>\n      </div>')[0];
  assert.match(bankCard, /wealth-card-amount">₹1,200\.75/);
  assert.match(bankCard, /HDFC Bank - 1234<\/span><strong>₹1,000\.25/);
  assert.match(bankCard, /ICICI Bank - 5678<\/span><strong>₹200\.50/);
  assert.doesNotMatch(bankCard, /Fixed deposit/);
  assert.match(html, /Investments<\/h4>[\s\S]*?wealth-card-amount">₹500/);
});

test("monthly expense cards break down recorded loan, investment and protection payments without double counting", () => {
  setTransactionsMonth("2026-12");
  setTransactionsAccount(null);
  const debit = (id, amount, fields = {}) => ({
    id, amount, transaction_date: "2026-12-10", direction: "debit", description: id, account_label: "Bank", ...fields
  });
  const data = {
    liabilities: [{ id: "loan", name: "<Home loan>" }, { id: "unpaid", name: "Car loan" }],
    accounts: [{ id: "rd", name: "Home RD", balance_type: "asset", account_type: "rd" }],
    holdings: [{ id: "mf", name: "Fund", holding_type: "mutual_fund" }],
    retirementAccounts: [{ id: "epf", name: "Work EPF", account_type: "epf" }],
    transactions: [
      debit("bill", 999, { category: "ignore", transaction_classification: "irrelevant" }),
      debit("emi", 100.25, { liability_id: "loan", split_parent_id: "bill" }),
      debit("emi2", 50, { liability_id: "loan" }),
      debit("quick-matched", 100.25, { source: "quick", transaction_type: "liability", quick_category: "home_loan", statement_transaction_id: "emi" }),
      debit("quick-loan", 45, { source: "quick", transaction_type: "liability", quick_category: "mobile_emi" }),
      debit("missing-loan", 10, { liability_id: "removed" }),
      debit("deposit", 300, { investment_account_id: "rd" }),
      debit("fund", 200, { investment_holding_id: "mf" }),
      debit("retirement", 100, { investment_retirement_account_id: "epf" }),
      debit("quick-investment", 50, { source: "quick", transaction_type: "investment", quick_category: "sip" }),
      debit("missing-investment", 25, { investment_account_id: "missing" }),
      debit("health", 80, { protection_category: "health_insurance" }),
      debit("quick-health", 20, { source: "quick", transaction_type: "protection", quick_category: "health_insurance", protection_category: "health_insurance" }),
      debit("quick-vehicle", 30, { source: "quick", transaction_type: "protection", quick_category: "vehicle_insurance", protection_category: "vehicle_insurance" }),
      debit("ignored", 700, { liability_id: "loan", category: "ignore" }),
      debit("old", 900, { liability_id: "loan", transaction_date: "2026-11-10" })
    ]
  };
  const card = (html, name) => html.match(new RegExp(`<article class="card metric-card"><span>${name}<\\/span>[\\s\\S]*?<\\/article>`))[0];
  const html = renderTransactions({ data });
  const loans = card(html, "Loan payments");
  assert.match(loans, /Loan payments<\/span><strong>₹205<\/strong>/);
  assert.match(loans, /&lt;Home loan&gt;<\/span><b>₹150\.25<\/b>/);
  assert.match(loans, /Car loan<\/span><b>₹0<\/b>/);
  assert.match(loans, /Mobile EMI · Quick Add<\/span><b>₹45<\/b>/);
  assert.match(loans, /Loan unavailable<\/span><b>₹10<\/b>/);
  const investments = card(html, "Investment contributions");
  assert.match(investments, /Investment contributions<\/span><strong>₹675<\/strong>/);
  assert.match(investments, /HOME RD · Recurring Deposit \(RD\)<\/span><b>₹300<\/b>/);
  assert.match(investments, /FUND · Mutual Fund<\/span><b>₹200<\/b>/);
  assert.match(investments, /WORK EPF · EPF<\/span><b>₹100<\/b>/);
  assert.match(investments, /SIP · Quick Add<\/span><b>₹50<\/b>/);
  assert.match(investments, /Investment unavailable<\/span><b>₹25<\/b>/);
  const protections = card(html, "Protection premiums");
  assert.match(protections, /Protection premiums<\/span><strong>₹130<\/strong>/);
  assert.match(protections, /By protection type, not individual policy/);
  assert.match(protections, /Health Insurance<\/span><b>₹100<\/b>/);
  assert.match(protections, /Vehicle Insurance<\/span><b>₹30<\/b>/);
  setTransactionsMonth("2026-11");
  const previous = renderTransactions({ data });
  assert.match(card(previous, "Loan payments"), /&lt;Home loan&gt;<\/span><b>₹900<\/b>/);
  assert.doesNotMatch(card(previous, "Investment contributions"), /HOME RD/);
  assert.match(card(previous, "Protection premiums"), /No premiums recorded/);
  setTransactionsMonth("all");
  assert.match(card(renderTransactions({ data }), "Loan payments"), /&lt;Home loan&gt;<\/span><b>₹1,050\.25<\/b>/);
});

test("overview omits the removed demo guide", () => {
  const demo = renderDashboard({ demo: true });
  const privatePage = renderDashboard({ demo: false, data: {} });
  for (const page of [demo, privatePage]) {
    assert.match(page, /Financial position/);
    assert.doesNotMatch(page, /demo-guide-title|finance-hub-tour\.webm|Read the video transcript/);
  }
});

test("demo retirement shows an illustrative EPF account without upload or edit controls", () => {
  const demo = renderRetirement({ demo: true });
  assert.match(demo, /Sample EPF account/);
  assert.match(demo, /₹12,40,000/);
  assert.match(demo, /No EPFO account is connected/);
  assert.doesNotMatch(demo, /<form\b|type="file"|data-action="edit-investment-asset"/);
});

test("demo investments illustrate RD and FD allocations to sample goals", () => {
  const demo = renderInvestments({ demo: true });
  const goals = renderGoals({ demo: true });
  assert.match(demo, /SBI Recurring Deposit[\s\S]*Child education/);
  assert.match(demo, /HDFC Fixed Deposit[\s\S]*Home purchase/);
  assert.match(goals, /SBI RECURRING DEPOSIT/);
  assert.match(goals, /HDFC FIXED DEPOSIT/);
  assert.match(demo, /data-page="goals"/);
  assert.doesNotMatch(demo, /data-action="edit-investment-asset"/);
});

test("salary reserve warns at 80% and turns red at 90% of credited salary", () => {
  const salary = { id: "q", source: "quick", transaction_date: "2026-11-30", budget_month: "2026-12-01",
    direction: "credit", transaction_type: "income", transaction_classification: "income", quick_category: "salary", amount: 1000 };
  const payment = { transaction_date: "2026-12-10", direction: "debit", amount: 0, category: "fuel" };
  for (const [amount, status, remaining] of [[799.99, "safe", 100.01], [800, "warning", 100],
    [899.99, "warning", 0.01], [900, "danger", 0], [1000, "danger", 0]]) {
    const result = calculateSalaryReserve([salary, { ...payment, amount }], "2026-12", "2026-12-13");
    assert.equal(result.status, status);
    assert.equal(result.reserve, 100);
    assert.ok(Math.abs(result.remaining - remaining) < 0.00001);
  }
  assert.equal(calculateSalaryReserve([salary], "2026-11", "2026-12-13"), null);
  assert.equal(calculateSalaryReserve([{ ...salary, amount: 0.10 }, { ...payment, amount: 0.09 }],
    "2026-12", "2026-12-13").status, "danger");
});

test("salary reserve includes recorded outflow once and excludes bonus, ignored entries and future salary", () => {
  const quick = { id: "q", source: "quick", statement_transaction_id: "s", transaction_date: "2026-11-30",
    budget_month: "2026-12-01", direction: "credit", transaction_type: "income",
    transaction_classification: "income", quick_category: "salary", amount: 1000 };
  const bank = { id: "s", transaction_date: "2026-11-30", direction: "credit", amount: 1000,
    transaction_classification: "income", income_category: "other_income" };
  const [statement] = applyLinkedSalaryBudget([bank], [quick]);
  const rows = [quick, statement,
    { transaction_date: "2026-12-01", direction: "credit", income_category: "bonus", amount: 10000 },
    { transaction_date: "2026-12-01", direction: "debit", amount: 300, category: "fuel" },
    { transaction_date: "2026-12-02", direction: "debit", amount: 200, liability_id: "loan" },
    { transaction_date: "2026-12-03", direction: "debit", amount: 200, investment_account_id: "asset" },
    { transaction_date: "2026-12-04", direction: "debit", amount: 100, protection_category: "health_insurance" },
    { transaction_date: "2026-12-05", direction: "debit", amount: 999, category: "ignore" }];
  assert.deepEqual(calculateSalaryReserve(rows, "2026-12", "2026-12-13"),
    { reserve: 100, remaining: 100, spent: 800, status: "warning" });
  assert.equal(calculateSalaryReserve([...rows, { transaction_date: "2026-12-14", direction: "debit", amount: 100, category: "fuel" }],
    "2026-12", "2026-12-13").status, "danger");
  assert.equal(calculateSalaryReserve(rows.slice(2), "2026-12", "2026-12-13"), null);
  assert.equal(calculateSalaryReserve([{ ...quick, statement_transaction_id: null, transaction_date: "2026-12-14" }],
    "2026-12", "2026-12-13"), null);
});

test("investment and goal displays preserve original names in records and edit fields", () => {
  const data = {
    accounts: [{ id: "a1", name: "Ppf Account", account_type: "rd", balance_type: "asset", balance: 100 }],
    holdings: [], retirementAccounts: [], liabilities: [], cashflow: [], protectionPolicies: [],
    goalAssetValues: [{ id: "ga1", financial_account_id: "a1" }],
    goals: [{ id: "g1", name: "child's EDUCATION", status: "active", target_amount: 1000, current_amount: 100,
      linked_assets: [{ id: "ga1", asset_name: "Ppf Account", asset_type: "rd", allocation_percent: 100, contribution_value: 100 }] }]
  };
  const assets = cacheInvestmentAssets(data);
  const investmentPage = renderInvestments({ demo: false, data });
  assert.match(investmentPage, /PPF ACCOUNT/);
  assert.match(investmentPage, /Child&#39;s Education/);
  const goalsPage = renderGoals({ demo: false, data });
  assert.match(goalsPage, /Child&#39;s Education/);
  assert.match(goalsPage, /PPF ACCOUNT/);
  assert.match(renderDashboard({ demo: false, data }), /Child&#39;s Education/);
  const edit = renderInvestmentAssetDialog(data, assets[0], "rd");
  assert.match(edit, /value="Ppf Account"/);
  assert.match(edit, /Child&#39;s Education/);
  assert.equal(data.accounts[0].name, "Ppf Account");
  assert.equal(data.goals[0].name, "child's EDUCATION");
  assert.equal(formatGoalName("child's EDUCATION"), "Child's Education");
  assert.equal(normalizeName("  DREAM house "), normalizeName("dream HOUSE"));
});

test("duplicate import report identifies skipped rows while protecting income", () => {
  lockIncome();
  const html = renderStatementImportResult({
    scanned: 3, inserted: 1, duplicates: 2,
    duplicateTransactions: [
      { transaction_date: "2026-12-03", description: "<Synthetic debit>", direction: "debit", amount: 42,
        existing: { transaction_date: "2026-12-03", description: "<Existing debit>", direction: "debit", amount: 42, account_label: "Bank" } },
      { transaction_date: "2026-12-04", description: "Synthetic confidential credit", direction: "credit", amount: 654321,
        existing: { transaction_date: "2026-12-04", description: "Existing confidential credit", direction: "credit", amount: 654321, account_label: "Bank" } }
    ]
  });
  assert.match(html, /Scanned 3; added 1; skipped 2 duplicates/);
  assert.match(html, /2026-12-03/);
  assert.match(html, /&lt;Synthetic debit&gt;/);
  assert.match(html, /&lt;Existing debit&gt;/);
  assert.match(html, /matched previously imported bank transactions, not Quick Add entries/);
  assert.match(html, /data-add-skipped="0"/);
  assert.match(html, /data-statement-action="add-skipped"/);
  assert.doesNotMatch(html, /checked|Quick Add Match|Synthetic confidential credit|Existing confidential credit|2026-12-04|6,54,321/);
  assert.match(html, /data-income-value/);
});

test("expense taxonomy contains only the requested categories, including Ignore", () => {
  assert.deepEqual(expenseCategories.map(({ label }) => label), [
    "Rent",
    "Groceries",
    "Personal Expenses",
    "Fuel",
    "Car Maintenance and Services",
    "Entertainment",
    "Eating Out",
    "Trips",
    "Ignore"
  ]);
});

test("income taxonomy includes the requested bank-statement sources", () => {
  assert.deepEqual(incomeCategories.map(({ label }) => label), [
    "Salary",
    "Bonus",
    "Interest (Savings Account)",
    "FD Interest",
    "RD Interest",
    "Dividends",
    "Mutual Fund Payouts",
    "Business Income",
    "Rental Income",
    "Gift Received",
    "Family Transfer",
    "Refund Received",
    "EPF Withdrawal",
    "Tax Refund"
  ]);
});

test("linked mutual-fund contributions appear by holding name and stay out of expenses", () => {
  const html = renderTransactions({
    demo: false,
    data: {
      accounts: [],
      holdings: [{ id: "mf-1", name: "Parag Parikh Flexi Cap", holding_type: "mutual_fund" }],
      liabilities: [],
      transactionsAvailable: true,
      transactions: [{
        id: "txn-mf",
        transaction_date: "2026-12-01",
        description: "Monthly SIP",
        account_label: "HDFC",
        direction: "debit",
        amount: 5000,
        category: null,
        investment_holding_id: "mf-1"
      }]
    }
  });
  assert.match(html, /Investment contributions<\/span><strong>₹5,000/);
  assert.match(html, /Investment · PARAG PARIKH FLEXI CAP/);
  assert.match(html, /Expenses<\/span><strong><span class="expense-amount expense-amount--[^"]+"(?: aria-label="[^"]*")?>₹0/);
});

test("ignored transactions are excluded, while linked EMIs remain cash outflow but not expenses", () => {
  const transactions = [
    { direction: "credit", amount: 100000, category: null, transaction_classification: "income", income_category: "salary" },
    { direction: "debit", amount: 10000, category: "rent" },
    { direction: "debit", amount: 25000, category: null, liability_id: "loan-1" },
    { direction: "debit", amount: 30000, category: null, investment_account_id: "rd-1" },
    { direction: "debit", amount: 10000, category: null, investment_holding_id: "mf-1" },
    { direction: "debit", amount: 9000, category: null, investment_retirement_account_id: "epf-1" },
    { direction: "debit", amount: 8000, category: "ignore" },
    { direction: "credit", amount: 5000, category: "ignore" }
  ];

  assert.deepEqual(summarizeTransactions(transactions), {
    income: 100000,
    expenses: 10000,
    loanPayments: 25000,
    investmentContributions: 49000,
    protectionPremiums: 0,
    cashOutflow: 84000
  });
  assert.deepEqual(buildMonthlyCashflow([
    ...transactions.map((transaction) => ({ ...transaction, transaction_date: "2026-12-12" }))
  ])[0], {
    period_start: "2026-12-01",
    income: 100000,
    expenses: 10000,
    loan_payments: 25000,
    investment_contributions: 49000,
    protection_premiums: 0,
    net_cashflow: 16000,
    source: "transactions"
  });
});

test("protection premiums are tracked separately from expenses and remain cash outflow", () => {
  const transactions = [{
    direction: "debit",
    amount: 6061,
    category: null,
    protection_category: "term_insurance",
    transaction_date: "2026-12-04"
  }];
  assert.deepEqual(summarizeTransactions(transactions), {
    income: 0,
    expenses: 0,
    loanPayments: 0,
    investmentContributions: 0,
    protectionPremiums: 6061,
    cashOutflow: 6061
  });
  assert.equal(buildMonthlyCashflow(transactions)[0].protection_premiums, 6061);
  assert.equal(buildMonthlyCashflow(transactions)[0].net_cashflow, -6061);
});

test("Protection is a primary classification in statement review and saved transactions", () => {
  const protectionTransaction = {
    id: "txn-protection",
    transaction_date: "2026-12-04",
    description: "HDFC Life premium",
    account_label: "HDFC",
    direction: "debit",
    amount: 6061,
    category: null,
    transaction_classification: "protection",
    protection_category: "term_insurance"
  };
  assert.equal(getTransactionClassification(protectionTransaction), "protection");

  const preview = renderStatementPreview({
    rows: [{ ...protectionTransaction }],
    fileName: "december.csv",
    accountLabel: "HDFC",
    protectionPaymentsAvailable: true
  });
  assert.match(preview, /value="protection" selected>Protection/);
  assert.match(preview, /data-classification-fields="protection"/);
  assert.match(preview, /data-preview-protection-type="0"/);
  assert.match(preview, /Term Insurance/);

  const history = renderTransactions({
    demo: false,
    data: {
      accounts: [],
      holdings: [],
      liabilities: [],
      transactionsAvailable: true,
      transactions: [protectionTransaction]
    }
  });
  assert.match(history, /Protection · Term Insurance/);
  assert.match(history, /data-saved-classification-fields="protection"/);
  assert.match(history, /value="protection" selected>Protection/);
  assert.match(history, /Protection type/);
  assert.match(history, /Protection premiums<\/span><strong>₹6,061/);
});

test("Income credits show a selectable source in import review and saved history", () => {
  const incomeTransaction = {
    id: "txn-salary",
    transaction_date: "2026-12-01",
    description: "Monthly salary",
    account_label: "HDFC",
    direction: "credit",
    amount: 80000,
    category: null,
    transaction_classification: "income",
    income_category: "salary"
  };
  const preview = renderStatementPreview({
    rows: [{ ...incomeTransaction }],
    fileName: "december.csv",
    accountLabel: "HDFC",
    incomeCategoriesAvailable: true
  });
  assert.match(preview, /value="income" selected>Income/);
  assert.match(preview, /data-classification-fields="income"/);
  assert.match(preview, /data-preview-income-category="0"/);
  assert.match(preview, /value="salary" selected>Salary/);

  const history = renderTransactions({
    demo: false,
    data: {
      accounts: [],
      holdings: [],
      liabilities: [],
      transactionsAvailable: true,
      transactions: [incomeTransaction]
    }
  });
  assert.doesNotMatch(history, /Income · Salary/);
  assert.match(history, /data-saved-classification-fields="income"/);
  assert.match(history, /value="salary" selected>Salary/);
});

test("statement classifications are remembered locally without storing merchant text", async () => {
  const previousStorage = globalThis.localStorage;
  const values = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => values.get(key) || null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key)
    }
  });
  try {
    await rememberStatementClassification("UPI-BLINKIT-******1234 payment 123456789", {
      type: "expense",
      value: "groceries"
    });
    const [stored] = values.values();
    assert.doesNotMatch(stored, /blinkit/i);
    const rows = [{
      direction: "debit",
      description: "UPI-BLINKIT-*****9876 payment 987654321",
      category: "ignore"
    }];
    await applyRememberedStatementCategories(rows);
    assert.equal(rows[0].category, "groceries");
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else Object.defineProperty(globalThis, "localStorage", { configurable: true, value: previousStorage });
  }
});

test("saved statement category memory can be cleared from browser storage", async () => {
  const previousStorage = globalThis.localStorage;
  const values = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => values.get(key) || null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key)
    }
  });
  try {
    await rememberStatementClassification("UPI-BLINKIT-******1234 payment 123456789", {
      type: "expense",
      value: "groceries"
    });
    clearRememberedStatementCategories();
    const rows = [{
      direction: "debit",
      description: "UPI-BLINKIT-*****9876 payment 987654321",
      category: "ignore"
    }];
    await applyRememberedStatementCategories(rows);
    assert.equal(rows[0].category, "ignore");
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else Object.defineProperty(globalThis, "localStorage", { configurable: true, value: previousStorage });
  }
});

test("remembered income, protection, EMI, investment, and retirement choices restore correctly", async () => {
  const previousStorage = globalThis.localStorage;
  const values = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => values.get(key) || null,
      setItem: (key, value) => values.set(key, value)
    }
  });
  try {
    await rememberStatementClassification("NACH-HDFC-LIFE-POLICY-123456", {
      type: "protection",
      value: "term_insurance"
    });
    await rememberStatementClassification("EMI-HDFC-HOME-LOAN-987654", {
      type: "liability",
      value: "loan-1"
    });
    await rememberStatementClassification("EMI-ICICI-CAR-LOAN-123789", {
      type: "liability",
      value: "loan-2"
    });
    await rememberStatementClassification("NACH-SBI-RD-456789", {
      type: "investment",
      value: "account:rd-1"
    });
    await rememberStatementClassification("SIP-HDFC-MUTUAL-FUND-456789", {
      type: "investment",
      value: "holding:mf-1"
    });
    await rememberStatementClassification("NACH-EPF-CONTRIBUTION-456789", {
      type: "investment",
      value: "retirement:epf-1"
    });
    await rememberStatementClassification("SALARY-TRANSFER-456789", {
      type: "income",
      value: "salary"
    });

    const rows = [
      { direction: "credit", description: "SALARY TRANSFER 777777", category: null },
      { direction: "debit", description: "NACH HDFC LIFE POLICY 888888", category: "ignore" },
      { direction: "debit", description: "EMI HDFC HOME LOAN 111111", category: "ignore" },
      { direction: "debit", description: "NACH SBI RD 222222", category: "ignore" },
      { direction: "debit", description: "SIP HDFC MUTUAL FUND 222222", category: "ignore" },
      { direction: "debit", description: "EMI ICICI CAR LOAN 333333", category: "ignore" },
      { direction: "debit", description: "NACH EPF CONTRIBUTION 333333", category: "ignore" }
    ];
    await applyRememberedStatementCategories(rows, {
      liabilities: [{ id: "loan-1" }],
      accounts: [{ id: "rd-1", account_type: "rd", balance_type: "asset" }],
      holdings: [{ id: "mf-1", holding_type: "mutual_fund" }],
      retirementAccounts: [{ id: "epf-1" }],
      investmentRetirementAvailable: true,
      incomeAvailable: true
    });

    assert.equal(rows[0].income_category, "salary");
    assert.equal(rows[0].transaction_classification, "income");
    assert.equal(rows[1].protection_category, "term_insurance");
    assert.equal(rows[1].transaction_classification, "protection");
    assert.equal(rows[2].liability_id, "loan-1");
    assert.equal(rows[3].investment_account_id, "rd-1");
    assert.equal(rows[3].investmentContribution, true);
    assert.equal(rows[4].investment_holding_id, "mf-1");
    assert.equal(rows[4].investmentContribution, true);
    assert.equal(rows[5].liability_id, undefined);
    assert.equal(rows[5].category, "ignore");
    assert.equal(rows[6].investment_retirement_account_id, "epf-1");
    assert.equal(rows[6].investmentContribution, true);
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else Object.defineProperty(globalThis, "localStorage", { configurable: true, value: previousStorage });
  }
});

test("saved cash-flow periods subtract EMI payments from available cash", () => {
  const [period] = buildMonthlyCashflow([], [{
    period_start: "2026-11-01",
    income: 100000,
    expenses: 20000,
    loan_payments: 10000,
    investment_contributions: 5000
  }]);
  assert.equal(period.net_cashflow, 65000);
});

test("net worth includes supported assets and subtracts outstanding principal", () => {
  assert.deepEqual(calculateNetWorth({
    accounts: [
      { balance_type: "asset", account_type: "savings_account", balance: 50000 },
      { balance_type: "asset", account_type: "brokerage", balance: 200000 },
      { balance_type: "liability", account_type: "other", balance: 30000 }
    ],
    holdings: [{ quantity: 10, current_price: 150, average_price: 100 }],
    retirementAccounts: [{ balance: 40000 }],
    liabilities: [{ outstanding_principal: 75000 }]
  }), {
    totalAssets: 91500,
    totalLiabilities: 75000,
    netWorth: 16500
  });
});

test("net worth trend reports consecutive month changes without inventing gaps", () => {
  const trend = getNetWorthTrend([
    { period_start: "2026-10-01", net_worth: 100 },
    { period_start: "2026-12-01", net_worth: 140 },
    { period_start: "2027-01-01", net_worth: 160 }
  ]);
  assert.deepEqual(trend.map(({ period_start, change_from_previous_month }) => [period_start, change_from_previous_month]), [
    ["2026-10-01", null],
    ["2026-12-01", null],
    ["2027-01-01", 20]
  ]);
});

test("traditional life insurance can be recorded and classified as protection", () => {
  const values = new FormData();
  for (const [key, value] of Object.entries({
    category: "life_insurance", provider: "Synthetic insurer",
    premium_amount: "1000", premium_frequency: "yearly", coverage_amount: "500000"
  })) values.set(key, value);
  assert.equal(buildProtectionPolicyRecord(values).category, "life_insurance");
  assert.equal(isProtectionCategory("life_insurance"), true);
  assert.match(renderProtectionPolicyDialog(), /Life Insurance/);
  assert.equal(summarizeProtectionPolicies([{ category: "life_insurance", coverage_amount: 500000 }]).totalLifeCoverage, 500000);
});

test("insurance type choices preserve existing policy data and use the selected type in coverage summaries", () => {
  const policy = {
    id: "policy-1", category: "health_insurance", provider: "Synthetic insurer",
    premium_amount: 1000, premium_frequency: "yearly", coverage_amount: 500000,
    policy_number: "saved-number", nominee: "saved-nominee", insurance_type: "corporate_term_insurance"
  };
  const values = new FormData();
  for (const [key, value] of Object.entries(policy)) values.set(key, String(value));
  const record = buildProtectionPolicyRecord(values, policy);
  assert.equal(record.category, policy.category);
  assert.equal(record.insurance_type, "corporate_term_insurance");
  assert.equal(record.coverage_amount, 500000);
  assert.equal(record.policy_number, "saved-number");
  assert.equal(record.nominee, "saved-nominee");
  values.delete("insurance_type");
  assert.equal(buildProtectionPolicyRecord(values, policy).insurance_type, "corporate_term_insurance");
  values.set("insurance_type", "");
  assert.equal(buildProtectionPolicyRecord(values, policy).insurance_type, null);
  const summary = summarizeProtectionPolicies([policy, { category: "corporate_health_insurance", coverage_amount: 250000 }]);
  assert.equal(summary.totalLifeCoverage, 500000);
  assert.equal(summary.totalHealthCoverage, 250000);
  const html = renderProtection({ demo: false, data: { protectionPolicies: [policy] } });
  assert.doesNotMatch(html, /data-policy-insurance-type/);
  assert.match(html, /<dt>Insurance type<\/dt><dd>Corporate Term Insurance<\/dd>/);
  const dialog = renderProtectionPolicyDialog(policy);
  assert.match(dialog, /name="insurance_type"/);
  assert.match(dialog, /value="corporate_term_insurance" selected/);
  assert.match(dialog, /Personal Health Insurance|Corporate Life Insurance|Other Insurance/);
});

test("insurance type choices match the database constraint and new policy coverage formats", async () => {
  const migration = await readFile(new URL("../supabase/migrations/20261212001000_insurance_types.sql", import.meta.url), "utf8");
  const allowedTypes = [...migration.matchAll(/'([^']+)'/g)].map((match) => match[1]).sort();
  assert.deepEqual(allowedTypes, insuranceTypes.map(({ value }) => value).sort());
  assert.match(migration, /add column insurance_type text/i);
  assert.doesNotMatch(migration, /\b(update|delete|drop)\b/i);
  assert.equal(insuranceTypeCoverageCategory("corporate_term_insurance"), "term_insurance");
  assert.equal(insuranceTypeCoverageCategory("corporate_health_insurance"), "corporate_health_insurance");
  assert.equal(insuranceTypeCoverageCategory("bike_insurance"), "bike_insurance");
  assert.equal(insuranceTypeCoverageCategory("other_motor_insurance"), "car_insurance");
  assert.equal(insuranceTypeCoverageCategory("ulip_insurance"), "life_insurance");
});

test("annual premium commitments use the selected frequency and preserve paise", () => {
  assert.deepEqual(
    ["monthly", "quarterly", "half_yearly", "yearly", "one_time"].map((frequency) => annualPremiumCommitment(100.25, frequency)),
    [1203, 401, 200.5, 100.25, 100.25]
  );
  assert.equal(annualPremiumCommitment(100, null), null);
  assert.equal(annualPremiumCommitment("", "monthly"), null);
  assert.equal(annualPremiumCommitment(-1, "yearly"), null);
});

test("protection summary separates health and life coverage and marks legacy premiums for review", () => {
  const summary = summarizeProtectionPolicies([
    { category: "health_insurance", coverage_amount: 1000000, premium_amount: 1000, premium_frequency: "monthly" },
    { category: "corporate_health_insurance", coverage_amount: 500000, premium_amount: 500, premium_frequency: "yearly" },
    { category: "term_insurance", coverage_amount: 5000000, premium_amount: 18000, premium_frequency: "yearly" },
    { category: "car_insurance", vehicle_coverage_type: "third_party", premium_amount: 3000, premium_frequency: "one_time" },
    { category: "bike_insurance", vehicle_coverage_type: "own_damage", insured_declared_value: 250000, premium_amount: 1000, premium_frequency: "half_yearly" },
    { category: "car_insurance", coverage_amount: 700000, premium_amount: 9999 }
  ]);
  assert.equal(summary.policyCount, 6);
  assert.equal(summary.totalAnnualPremium, 35500);
  assert.equal(summary.knownPremiumCount, 5);
  assert.equal(summary.unknownPremiumCount, 1);
  assert.equal(summary.totalHealthCoverage, 1500000);
  assert.equal(summary.totalLifeCoverage, 5000000);
  assert.equal(summary.unknownVehicleCoverageCount, 1);
});

test("renewals include today through day 30 and show overdue separately", () => {
  const policies = [
    { renewal_date: "2026-12-11" },
    { renewal_date: "2026-12-12" },
    { renewal_date: "2027-01-11" },
    { renewal_date: "2027-01-12" },
    { renewal_date: null }
  ];
  const summary = summarizeProtectionPolicies(policies, new Date(2026, 11, 12, 12));
  assert.deepEqual(summary.upcomingRenewals.map(({ renewal_date }) => renewal_date), ["2026-12-12", "2027-01-11"]);
  assert.deepEqual(summary.overdueRenewals.map(({ renewal_date }) => renewal_date), ["2026-12-11"]);
});

test("protection cards and renewal list use saved policies and distinguish renewal dates", () => {
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const date = (days) => new Date(today + days * 86400000).toISOString().slice(0, 10);
  const data = { protectionPolicies: [
    { id: "health", provider: "Health <sample>", category: "health_insurance", coverage_amount: 100000,
      premium_amount: 500, premium_frequency: "monthly", renewal_date: date(15), policy_number: "TEST-123" },
    { id: "old", provider: "Old vehicle", category: "car_insurance", coverage_amount: 200000,
      premium_amount: 1000, renewal_date: date(-1) },
    { id: "life", provider: "Life policy", category: "life_insurance", coverage_amount: 300000,
      premium_amount: 900, premium_frequency: "yearly", renewal_date: date(60) },
    { id: "undated", provider: "Undated", category: "health_insurance", coverage_amount: null, premium_amount: 0 }
  ] };
  const html = renderProtection({ demo: false, data });
  assert.equal((html.match(/class="card protection-policy-card"/g) || []).length, 4);
  assert.equal((html.match(/data-renewal-row /g) || []).length, 3);
  assert.match(html, /Health &lt;sample&gt;/);
  assert.doesNotMatch(html, /Health <sample>/);
  assert.match(html, /data-renewal-status="soon"/);
  assert.match(html, /data-renewal-status="overdue"/);
  assert.match(html, /data-renewal-status="scheduled"/);
  assert.match(html, /Known coverage only/);
  assert.match(html, /Previously recorded coverage \(unverified\): ₹2,00,000/);
  assert.match(html, /data-action="edit-protection-policy" data-policy-id="health"/);
  assert.match(html, /data-action="delete-protection-policy" data-policy-id="health"/);
  assert.doesNotMatch(html, /protection-renewal-badge[^>]*>Active/);
  const empty = renderProtection({ demo: false, data: { protectionPolicies: [] } });
  assert.match(empty, /Add your first insurance policy/);
  assert.match(empty, /No renewal dates recorded/);
});

test("vehicle protection shows statutory liability or IDV and legacy policies need review", () => {
  const data = { protectionPolicies: [
    { id: "tp", provider: "Third party policy", category: "car_insurance", premium_amount: 1500, premium_frequency: "yearly", vehicle_coverage_type: "third_party" },
    { id: "idv", provider: "Own damage policy", category: "bike_insurance", premium_amount: 100.25, premium_frequency: "quarterly", vehicle_coverage_type: "own_damage", insured_declared_value: 250000 },
    { id: "comp", provider: "Comprehensive policy", category: "car_insurance", premium_amount: 600, premium_frequency: "yearly", vehicle_coverage_type: "comprehensive", insured_declared_value: 550000 },
    { id: "old", provider: "Legacy policy", category: "car_insurance", premium_amount: 5000, coverage_amount: 600000 }
  ] };
  const html = renderProtection({ demo: false, data });
  assert.match(html, /Third Party Liability<\/span>Coverage Amount: Statutory Liability Coverage/);
  assert.match(html, /Insured Declared Value \(IDV\): ₹2,50,000/);
  assert.match(html, /Coverage Type: Comprehensive<\/span>Insured Declared Value \(IDV\): ₹5,50,000/);
  assert.match(html, /₹401/);
  assert.match(html, /Known premiums only · 1 policy needs review/);
  assert.match(html, /1 vehicle policy has an unspecified coverage type/);
  assert.match(html, /Previously recorded coverage \(unverified\): ₹6,00,000/);
  const form = renderProtectionPolicyDialog(data.protectionPolicies[3]);
  assert.match(form, /Previously recorded coverage: ₹6,00,000/);
  assert.match(form, /Not specified \(saved premium retained\)/);
  assert.match(form, /Not specified \(saved coverage retained\)/);
  assert.match(form, /name="insured_declared_value"[^>]*value="600000"/);
  assert.doesNotMatch(form, /name="premium_frequency" required/);
  assert.doesNotMatch(form, /name="vehicle_coverage_type" required/);
});

test("editing legacy policies preserves saved details without requiring new fields", () => {
  const existing = {
    category: "car_insurance",
    provider: "Example policy",
    premium_amount: 800,
    coverage_amount: 600000,
    policy_number: "example-number",
    renewal_date: "2027-01-01",
    nominee: "Example nominee"
  };
  const values = new FormData();
  for (const [key, value] of Object.entries(existing)) values.set(key, String(value));

  const unchanged = buildProtectionPolicyRecord(values, existing);
  assert.deepEqual(unchanged, {
    ...existing,
    premium_frequency: null,
    vehicle_coverage_type: null,
    insured_declared_value: null
  });

  values.set("vehicle_coverage_type", "own_damage");
  values.set("insured_declared_value", String(existing.coverage_amount));
  const ownDamage = buildProtectionPolicyRecord(values, existing);
  assert.equal(ownDamage.coverage_amount, 600000);
  assert.equal(ownDamage.insured_declared_value, 600000);
  assert.equal(ownDamage.premium_frequency, null);

  values.set("vehicle_coverage_type", "third_party");
  const thirdParty = buildProtectionPolicyRecord(values, {
    ...existing,
    vehicle_coverage_type: "own_damage",
    insured_declared_value: 550000
  });
  assert.equal(thirdParty.coverage_amount, 600000);
  assert.equal(thirdParty.insured_declared_value, 550000);
  assert.throws(() => buildProtectionPolicyRecord(values), /frequency/i);
});

test("dashboard includes emergency funding in assets and separates retirement", () => {
  const html = renderDashboard({
    demo: false,
    data: {
      accounts: [{ id: "savings", name: "Savings", balance_type: "asset", account_type: "savings_account", balance: 100000 }],
      holdings: [{ name: "Index fund", quantity: 100, current_price: 500, average_price: 400 }],
      retirementAccounts: [
        { id: "epf", name: "EPF", account_type: "epf", balance: 20000 },
        { name: "NPS", account_type: "nps", balance: 5000 }
      ],
      goalAssetValues: [
        { id: "savings-asset", financial_account_id: "savings", asset_type: "savings_account", current_value: 100000 },
        { id: "epf-asset", retirement_account_id: "epf", asset_type: "epf", current_value: 20000 }
      ],
      liabilities: [{ outstanding_principal: 10000 }],
      protectionPolicies: [],
      goals: [{
        name: "Emergency fund",
        category: "emergency_fund",
        status: "active",
        target_amount: 50000,
        current_amount: 27000,
        linked_assets: [
          { id: "savings-asset", asset_type: "savings_account", allocation_percent: 20, contribution_value: 20000 },
          { id: "epf-asset", asset_type: "epf", allocation_percent: 35, contribution_value: 7000 }
        ]
      }, {
        name: "Emergency reserve",
        category: "other",
        status: "active",
        target_amount: 40000,
        current_amount: 15000,
        linked_assets: [{ id: "savings-asset", asset_type: "savings_account", allocation_percent: 15, contribution_value: 15000 }]
      }],
      cashflow: [],
      netWorthSnapshots: [],
      goalContributions: []
    }
  });

  assert.match(html, /metric-box-label">Assets<\/div>\s*<div class="metric-box-value positive-text">₹1,50,000/);
  assert.match(html, /Emergency Fund \(saved allocation\)<\/span><strong class="">₹35,000/);
  assert.match(html, /Retirement Fund<\/span><strong class="positive-text">₹25,000/);
  assert.match(html, /metric-box-label">Net Worth<\/div>\s*<div class="metric-box-value positive-text">₹1,65,000/);
  assert.doesNotMatch(html, /Protection summary|Tracked assets|Month-over-month/);
  assert.doesNotMatch(html, /Goal progress<\/span><strong>/);
  assert.doesNotMatch(html, /Monthly expenses<\/span><strong>/);

  const demo = renderDashboard({ demo: true });
  assert.match(demo, /metric-box-label">Assets/);
  assert.doesNotMatch(demo, /chart-wrap|date-range|Asset allocation|A small insight/);
});

test("investments place savings in liquid assets below other investments", () => {
  const html = renderInvestments({
    demo: false,
    data: {
      accounts: [
        { id: "savings-1", name: "Bank savings", account_type: "savings_account", balance_type: "asset", balance: 25000 },
        { id: "rd-1", name: "Recurring deposit", account_type: "rd", balance_type: "asset", balance: 40000 }
      ],
      holdings: [
        { id: "mf-1", name: "Index fund", symbol: "INDEX", holding_type: "mutual_fund", quantity: 1, average_price: 1000, current_price: 1100, source: "manual" },
        { id: "stock-1", name: "Example stock", symbol: "EXM", holding_type: "equity", quantity: 10, average_price: 10, current_price: 12, source: "manual" }
      ],
      retirementAccounts: [
        { id: "epf-1", name: "EPF", account_type: "epf", balance: 100000 },
        { id: "nps-1", name: "NPS", account_type: "nps", balance: 5000 }
      ],
      goalAssetValues: [],
      goals: []
    }
  });

  const cashPosition = html.indexOf("Deposits");
  const marketPosition = html.indexOf("Market investments");
  const liquidPosition = html.indexOf("<h2>Liquid assets</h2>");
  assert.ok(cashPosition >= 0);
  assert.ok(cashPosition < marketPosition);
  assert.ok(liquidPosition > html.indexOf("<h3>Zerodha Kite</h3>"));
  assert.match(html.slice(liquidPosition), /BANK SAVINGS[\s\S]*No goal assigned/);
  assert.doesNotMatch(html.slice(0, liquidPosition), /BANK SAVINGS/);
  assert.doesNotMatch(html, />Retirement<\/h3>|EPF|NPS/);
  assert.equal((html.match(/class="investment-asset-class"/g) || []).length, 2);
  assert.match(html, /Investment assets<\/span><strong>₹66,220<\/strong><small>4 tracked assets/);
});

test("total investments sum assets and bank accounts without duplicating broker holdings", () => {
  const html = renderInvestments({ demo: false, data: {
    accounts: [
      { id: "rd", name: "RD", account_type: "rd", balance_type: "asset", balance: 11243 },
      { id: "bank", name: "Bank", account_type: "savings_account", balance_type: "asset", balance: 150 },
      { id: "broker", name: "Brokerage", account_type: "brokerage", balance_type: "asset", balance: 5000 }
    ],
    holdings: [
      { id: "fund1", name: "Fund 1", symbol: "F1", holding_type: "mutual_fund", quantity: 1, average_price: 1, current_price: 160881, source: "zerodha" },
      { id: "fund2", name: "Fund 2", symbol: "F2", holding_type: "mutual_fund", quantity: 1, average_price: 1, current_price: 181203, source: "zerodha_coin" }
    ],
    retirementAccounts: [{ id: "epf", name: "EPF", account_type: "epf", balance: 10000 }],
    goalAssetValues: [{ id: "rd-asset", financial_account_id: "rd" }],
    goals: [
      { id: "a", status: "active", linked_assets: [{ id: "rd-asset", allocation_percent: 50 }] },
      { id: "b", status: "active", linked_assets: [{ id: "rd-asset", allocation_percent: 50 }] }
    ]
  } });
  assert.match(html, /Total Investments<\/span><strong>₹3,53,477<\/strong><small>4 tracked assets/);
  assert.match(html, /Broker holdings<\/span><strong>₹3,42,084<\/strong>/);
  const empty = renderInvestments({ demo: false, data: {
    accounts: [], holdings: [], retirementAccounts: [], goalAssetValues: [], goals: []
  } });
  assert.match(empty, /Total Investments<\/span><strong>₹0<\/strong><small>No assets/);
});

test("demo total investments include newly added sample assets", () => {
  resetDemoInvestments();
  resetDemoGoals();
  try {
    const total = () => {
      const html = renderInvestments({ demo: true });
      return Number(html.match(/Total Investments<\/span><strong>₹([\d,]+)<\/strong>/)[1].replaceAll(",", ""));
    };
    const initial = total();
    saveDemoInvestment({ assetType: "savings_account", asset: { name: "Sample bank", current_value: 25000 } });
    saveDemoInvestment({ assetType: "rd", asset: { name: "Sample RD", current_value: 40000 }, goalId: "education" });
    assert.equal(total(), initial + 65000);
  } finally {
    resetDemoInvestments();
    resetDemoGoals();
  }
});

test("broker totals include synced holdings but not manually entered investments", () => {
  const html = renderInvestments({ demo: false, data: {
    accounts: [], retirementAccounts: [], goalAssetValues: [], goals: [],
    holdings: [
      { id: "manual", name: "Manual fund", symbol: "MANUAL", holding_type: "mutual_fund",
        quantity: 2, average_price: 10, current_price: 20, source: "manual" },
      { id: "synced", name: "Synced stock", symbol: "SYNC", holding_type: "equity",
        quantity: 3, average_price: 10, current_price: 20, source: "zerodha" },
      { id: "coin", name: "Coin fund", symbol: "COIN", holding_type: "mutual_fund",
        quantity: 1, average_price: 10, current_price: 30, source: "zerodha_coin" }
    ]
  } });
  assert.match(html, /Total Investments<\/span><strong>₹130<\/strong>/);
  assert.match(html, /Broker holdings<\/span><strong>₹90<\/strong><small>2 funds and stocks/);
  assert.match(html, /Manual Fund/i);
  assert.match(html, /SYNC/);
  assert.match(html, /COIN/);
});

test("broker holdings show invested and market values for each synced holding", () => {
  const html = renderInvestments({ demo: false, data: {
    accounts: [], retirementAccounts: [], goalAssetValues: [], goals: [],
    holdings: [
      { id: "coin", name: "Coin fund", symbol: "COIN", holding_type: "mutual_fund",
        quantity: 2.5, average_price: 11.2, current_price: 16, source: "zerodha_coin" },
      { id: "stock", name: "Stock", symbol: "STOCK", holding_type: "equity",
        quantity: 3, average_price: 20, current_price: 15, source: "zerodha" }
    ]
  } });
  assert.match(html, /<th>UNITS<\/th><th>INVESTED VALUE<\/th><th>MARKET VALUE<\/th><th>UNREALIZED P\/L<\/th>/);
  assert.match(html, /COIN<\/span><\/td><td>Coin mutual fund<\/td><td>2\.5<\/td><td>₹28<\/td><td>₹40<\/td><td class="positive-text">\+₹12<\/td>/);
  assert.match(html, /STOCK<\/span><\/td><td>Stocks<\/td><td>3<\/td><td>₹60<\/td><td>₹45<\/td><td class="negative-text">−₹15<\/td>/);
});

test("liquid assets show the selected Expenses pending amount separately and respect income privacy", async () => {
  const salary = { id: "salary", transaction_date: "2026-11-25", budget_month: "2026-12-01",
    direction: "credit", transaction_classification: "income", income_category: "salary", amount: 1000 };
  const data = {
    accounts: [
      { id: "bank", name: "Bank", account_type: "savings_account", balance_type: "asset", balance: 1234 },
      { id: "other", name: "Other", account_type: "savings_account", balance_type: "asset", balance: 30 }
    ],
    holdings: [], retirementAccounts: [], goalAssetValues: [], goals: [],
    transactions: [
      salary,
      { source: "quick", statement_transaction_id: "salary", transaction_date: "2026-11-25",
        budget_month: "2026-12-01", direction: "credit", amount: 1000 },
      { transaction_date: "2026-12-01", direction: "debit", category: "fuel", amount: 200 },
      { transaction_date: "2026-12-02", direction: "debit", investment_account_id: "deposit", amount: 150 },
      { transaction_date: "2026-12-03", direction: "debit", liability_id: "loan", amount: 100 },
      { transaction_date: "2026-12-04", direction: "debit", protection_category: "health_insurance", amount: 50 },
      { transaction_date: "2027-01-01", direction: "credit", amount: 75 }
    ]
  };
  const pendingSection = (html) => html.match(/<p class="subheading" data-liquid-pending>[\s\S]*?<\/p>/)[0];
  setTransactionsMonth("2026-12");
  lockIncome();
  try {
    let html = renderInvestments({ demo: false, data });
    const masked = pendingSection(html);
    assert.match(masked, /Combined Expenses pending amount · December 2026/);
    assert.match(masked, /₹ ••••••/);
    assert.doesNotMatch(masked, /₹500/);
    assert.match(html, /BANK[\s\S]*?<td>₹1,234<\/td>/);
    assert.match(html, /OTHER[\s\S]*?<td>₹30<\/td>/);
    await unlockIncome(async () => {}, "test");
    html = renderInvestments({ demo: false, data });
    assert.match(pendingSection(html), /₹500/);
    assert.match(pendingSection(html), /not an individual bank balance/);
    assert.match(renderTransactions({ demo: false, data }), /Pending amount<\/span><strong>[\s\S]*?₹500/);
    setTransactionsMonth("all");
    assert.match(pendingSection(renderInvestments({ demo: false, data })), /All months[\s\S]*₹575/);
    for (const flag of ["transactionsAvailable", "quickTransactionsAvailable", "transactionClassificationsAvailable"]) {
      assert.match(pendingSection(renderInvestments({ demo: false, data: { ...data, [flag]: false } })),
        /unavailable because transaction data is unavailable/);
    }
    assert.doesNotMatch(renderInvestments({ demo: true, data }), /data-liquid-pending/);
  } finally {
    setTransactionsMonth("current");
    lockIncome();
  }
});

test("Expenses period summary follows the current month as time changes", () => {
  setTransactionsMonth("current");
  const transactions = [
    { transaction_date: "2026-12-01", direction: "credit", amount: 100 },
    { transaction_date: "2027-01-01", direction: "credit", amount: 200 }
  ];
  assert.equal(getTransactionsPeriodSummary(transactions, new Date(2026, 11, 31)).summary.income, 100);
  assert.equal(getTransactionsPeriodSummary(transactions, new Date(2027, 0, 1)).summary.income, 200);
});

test("finance sections expose create forms and goal-aware investment entry", () => {
  const investmentPage = renderInvestments({
    demo: false,
    data: {
      accounts: [],
      holdings: [],
      retirementAccounts: [],
      goalAssetValues: [],
      goals: []
    }
  });
  const protectionPage = renderProtection({ demo: false, data: { protectionPolicies: [] } });
  const liabilityPage = renderLiabilities({ demo: false, data: { liabilities: [] } });

  assert.match(investmentPage, /data-action="add-investment-asset"/);
  assert.match(investmentPage, /id="investment-asset-dialog"/);
  const assetForm = renderInvestmentAssetDialog(
    { goals: [{ id: "goal-1", name: "Child education", target_amount: 2500000 }] },
    null,
    "savings_account",
    ["savings_account", "rd", "fd", "mutual_fund", "stocks"]
  );
  assert.match(assetForm, /Assign this asset to a goal/);
  assert.match(assetForm, /Select Existing Goal/);
  assert.match(assetForm, /Create New Goal/);
  assert.match(assetForm, /value="no_goal" selected/);
  const noGoals = renderInvestmentAssetDialog({ goals: [] }, null, "savings_account", ["savings_account"]);
  assert.match(noGoals, /value="no_goal" selected/);
  const unassigned = renderInvestmentAssetDialog({ goals: [] }, {
    type: "savings_account", recordId: "legacy", name: "Existing", value: 100, goalAllocations: []
  });
  assert.match(unassigned, /value="no_goal" selected/);
  assert.doesNotMatch(unassigned, /value="keep"/);
  const assigned = renderInvestmentAssetDialog({ goals: [] }, {
    type: "savings_account", recordId: "existing", name: "Existing", value: 100,
    goalAllocations: [{ goalId: "goal-1", goalName: "Existing", percent: 100 }]
  });
  assert.match(assigned, /value="keep" selected/);
  const retirement = renderInvestmentAssetDialog({ goals: [] }, null, "epf", ["epf"]);
  assert.match(retirement, /value="no_goal" selected/);
  const deposit = renderInvestmentAssetDialog({ goals: [] }, null, "rd", ["savings_account", "rd"]);
  assert.match(deposit, /value="no_goal"\s+disabled hidden/);
  assert.match(deposit, /value="create_new" selected/);
  assert.doesNotMatch(assetForm, /<option value="epf"|<option value="nps"/);
  assert.match(protectionPage, /id="protection-policy-dialog"/);
  assert.match(renderProtectionPolicyDialog(), /Health Insurance/);
  assert.match(liabilityPage, /id="liability-dialog"/);
  assert.match(renderLiabilityDialog(), /Original loan amount/);
});

test("demo savings can be saved without a goal while deposits still require one", () => {
  resetDemoInvestments();
  resetDemoGoals();
  try {
    const asset = { name: "Sample savings", current_value: 250 };
    saveDemoInvestment({ assetType: "savings_account", asset });
    const saved = getDemoInvestmentData();
    assert.equal(saved.accounts[0].balance, 250);
    assert.ok(saved.goals.every((goal) => goal.linked_assets.every((entry) => entry.financial_account_id !== saved.accounts[0].id)));
    assert.throws(() => saveDemoInvestment({ assetType: "rd", asset }), /goal/i);
  } finally {
    resetDemoInvestments();
    resetDemoGoals();
  }
});

test("retirement page uses the saved EPF and NPS accounts", () => {
  const html = renderRetirement({
    demo: false,
    data: {
      retirementAccounts: [
        { id: "epf-1", account_type: "epf", name: "My EPF", balance: 1200000, monthly_contribution: 15000 },
        { id: "nps-1", account_type: "nps", name: "My NPS", balance: 300000, monthly_contribution: 5000 }
      ],
      accounts: [],
      holdings: [],
      goalAssetValues: [],
      goals: []
    }
  });
  assert.match(html, /data-action="add-retirement-account"/);
  assert.match(html, /data-page="epf-passbook">Upload your EPF/);
  assert.doesNotMatch(html, /id="epf-passbook-form"/);
  assert.match(html, /MY EPF/);
  assert.match(html, /MY NPS/);
  assert.match(html, /₹12,00,000/);
  assert.match(html, /₹15,00,000/);
  assert.match(html, /These EPF and NPS records are included in net worth and goal progress/);
  assert.match(html, /data-asset-type="epf"/);

  const retirementDialog = renderInvestmentAssetDialog({}, null, "epf", ["epf", "nps"]);
  assert.match(retirementDialog, /Add retirement account/);
  assert.match(retirementDialog, /value="epf" selected>EPF/);
  assert.match(retirementDialog, /value="nps"\s*>NPS/);
  assert.doesNotMatch(retirementDialog, /value="rd"/);
});

test("ignored transactions remain visible and selectable in history", () => {
  const html = renderTransactions({
    demo: false,
    data: {
      accounts: [],
      liabilities: [{ id: "loan-1", name: "Home loan" }],
      transactionsAvailable: true,
      transactions: [{
        id: "txn-1",
        transaction_date: "2026-12-10",
        description: "Unknown merchant",
        account_label: "HDFC",
        direction: "debit",
        amount: 300,
        category: "ignore"
      }]
    }
  });
  assert.match(html, /Unknown merchant/);
  assert.match(html, /<span class="transaction-category-ignored">Irrelevant<\/span>/);
  assert.match(html, /aria-label="Edit category for Unknown merchant" aria-expanded="false"/);
  assert.match(html, /class="transaction-classification-editor" hidden/);
  assert.match(html, /value="ignore" selected>Ignore/);
  assert.match(html, /class="transaction-category-select transaction-category-ignored"/);
  assert.match(html, /value="expense" >Expense/);
  assert.match(html, /value="investment" >Investment/);
  assert.match(html, /value="emi" >EMI Transaction/);
  assert.match(html, /value="irrelevant" selected>Irrelevant/);
  assert.match(html, /Irrelevant transactions/);
  assert.match(html, /Expenses<\/span><strong><span class="expense-amount expense-amount--[^"]+"(?: aria-label="[^"]*")?>₹0/);
});

test("Expense Ignore stays in transaction history while Irrelevant is separated", () => {
  const html = renderTransactions({
    demo: false,
    data: {
      accounts: [],
      liabilities: [],
      transactionsAvailable: true,
      transactions: [
        {
          id: "txn-expense-ignore",
          transaction_date: "2026-12-10",
          description: "Expense ignored by category",
          account_label: "HDFC",
          direction: "debit",
          amount: 300,
          category: "ignore",
          transaction_classification: "expense"
        },
        {
          id: "txn-irrelevant",
          transaction_date: "2026-12-11",
          description: "Irrelevant bank alert",
          account_label: "HDFC",
          direction: "debit",
          amount: 500,
          category: "ignore",
          transaction_classification: "irrelevant"
        }
      ]
    }
  });
  assert.match(html, /Expense ignored by category/);
  assert.match(html, /transaction-category-expense">Ignore<\/span>/);
  assert.match(html, /Irrelevant bank alert/);
  assert.equal((html.match(/transaction-row-irrelevant/g) || []).length, 1);
  assert.match(html, /Expenses<\/span><strong><span class="expense-amount expense-amount--[^"]+"(?: aria-label="[^"]*")?>₹0/);
});

test("monthly outflow chart exposes category totals and percentage tooltips", () => {
  setTransactionsMonth("all");
  const html = renderTransactions({
    demo: false,
    data: {
      accounts: [],
      liabilities: [],
      transactionsAvailable: true,
      transactions: [
        {
          id: "txn-fuel",
          transaction_date: "2026-12-10",
          description: "Fuel",
          account_label: "HDFC",
          direction: "debit",
          amount: 4850,
          category: "fuel",
          transaction_classification: "expense"
        },
        {
          id: "txn-groceries",
          transaction_date: "2026-12-11",
          description: "Groceries",
          account_label: "HDFC",
          direction: "debit",
          amount: 1000,
          category: "groceries",
          transaction_classification: "expense"
        }
      ]
    }
  });
  assert.match(html, /Fuel · ₹4,850 · 82\.9% of monthly spend/);
  assert.match(html, /role="tooltip"/);
  assert.match(html, /id="transactions-month"/);
});

test("expense transaction history colors expense, investment, and EMI classifications", () => {
  const html = renderTransactions({
    demo: false,
    data: {
      accounts: [{ id: "rd-1", name: "House RD", account_type: "rd", balance_type: "asset" }],
      liabilities: [{ id: "loan-1", name: "Home loan" }],
      transactionsAvailable: true,
      transactions: [
        {
          id: "txn-rent",
          transaction_date: "2026-12-01",
          description: "Rent",
          account_label: "HDFC",
          direction: "debit",
          amount: 30000,
          category: "rent"
        },
        {
          id: "txn-rd",
          transaction_date: "2026-12-02",
          description: "RD installment",
          account_label: "HDFC",
          direction: "debit",
          amount: 5000,
          category: null,
          investment_account_id: "rd-1"
        },
        {
          id: "txn-emi",
          transaction_date: "2026-12-03",
          description: "Loan payment",
          account_label: "HDFC",
          direction: "debit",
          amount: 10000,
          category: null,
          liability_id: "loan-1"
        }
      ]
    }
  });
  assert.match(html, /class="transaction-category-select transaction-category-expense"/);
  assert.match(html, /class="transaction-payment-type transaction-payment-investment">Investment · HOUSE RD/);
  assert.match(html, /class="transaction-payment-type transaction-payment-emi">EMI · Home loan/);
  const categoryOptions = html.match(/<select class="transaction-category-select[^"]*"[\s\S]*?<\/select>/)[0];
  assert.ok(categoryOptions.indexOf("Trips") < categoryOptions.indexOf("Ignore"));
});

test("linked deposit contributions are excluded from expenses but tracked as investment cash outflow", () => {
  const html = renderTransactions({
    demo: false,
    data: {
      accounts: [{ id: "rd-1", name: "House RD", account_type: "rd", balance_type: "asset" }],
      liabilities: [],
      transactionsAvailable: true,
      transactions: [{
        id: "txn-rd",
        transaction_date: "2026-12-01",
        description: "RD installment",
        account_label: "HDFC",
        direction: "debit",
        amount: 30000,
        category: null,
        investment_account_id: "rd-1"
      }]
    }
  });
  assert.match(html, /Investment contributions<\/span><strong>₹30,000/);
  assert.match(html, /Investment · HOUSE RD/);
  assert.match(html, /Expenses<\/span><strong><span class="expense-amount expense-amount--[^"]+"(?: aria-label="[^"]*")?>₹0/);
});

test("expense transaction history can be filtered by statement account tabs", () => {
  const data = {
    accounts: [],
    liabilities: [],
    transactionsAvailable: true,
    transactions: [
      {
        id: "txn-hdfc",
        transaction_date: "2026-12-01",
        description: "HDFC grocery",
        account_label: "HDFC",
        direction: "debit",
        amount: 500,
        category: "groceries"
      },
      {
        id: "txn-icici",
        transaction_date: "2026-12-02",
        description: "ICICI fuel",
        account_label: "ICICI",
        direction: "debit",
        amount: 700,
        category: "fuel"
      }
    ]
  };
  setTransactionsMonth("all");
  setTransactionsAccount(null);
  const allAccounts = renderTransactions({ data, demo: false });
  assert.match(allAccounts, /All accounts<span>2<\/span>/);
  assert.match(allAccounts, /HDFC<span>1<\/span>/);
  assert.match(allAccounts, /ICICI<span>1<\/span>/);
  assert.match(allAccounts, /HDFC grocery/);
  assert.match(allAccounts, /ICICI fuel/);

  setTransactionsAccount("HDFC");
  const hdfcOnly = renderTransactions({ data, demo: false });
  assert.match(hdfcOnly, /HDFC grocery/);
  assert.match(hdfcOnly, /data-transaction-account-row="ICICI" hidden><td>/);
  setTransactionsAccount(null);
});

test("bank account tabs remain available across months and show only bank transactions", () => {
  const data = {
    transactionsAvailable: true,
    transactions: [
      { id: "bank", transaction_date: "2026-12-10", description: "Synthetic debit", account_label: "hdfc bank - 1234", direction: "debit", amount: 100, category: "groceries" },
      { id: "other", transaction_date: "2027-01-01", description: "Other bank", account_label: "Other - 5678", direction: "debit", amount: 200, category: "fuel" },
      { id: "quick", source: "quick", transaction_date: "2026-12-10", description: "Quick record", account_label: "Quick Add", direction: "debit", amount: 300, transaction_type: "expense", category: "fuel" },
      { id: "linked", source: "quick", statement_transaction_id: "bank", transaction_date: "2026-12-10", description: "Linked quick", account_label: "Quick Add", direction: "debit", amount: 100, transaction_type: "expense", category: "groceries" }
    ]
  };
  setTransactionsMonth("2026-12");
  setTransactionsAccount("hdfc bank - 1234");
  setTransactionTab("all");
  try {
    const html = renderTransactions({ data, demo: false });
    assert.match(html, /data-transaction-tab="all" aria-pressed="true"/);
    assert.match(html, /data-transaction-tab-content="all">/);
    assert.match(html, /data-transaction-account="hdfc bank - 1234" aria-pressed="true">HDFC Bank - 1234<span>1<\/span>/);
    assert.match(html, /Other - 5678<span>0<\/span>/);
    assert.doesNotMatch(html, /data-transaction-account="Quick Add"/);
    assert.equal((html.match(/data-quick-transaction/g) || []).length, 1);
    assert.match(html, /To review <span class="badge">1<\/span>/);
  } finally {
    setTransactionsAccount(null);
    setTransactionsMonth("current");
    setTransactionTab("classified");
  }
});

test("statement review classifies transactions and supports investment asset creation", () => {
  const html = renderStatementPreview({
    rows: [{
      transaction_date: "2026-12-01",
      description: "RD installment",
      direction: "debit",
      amount: 30000,
      category: null,
      investmentContribution: true,
      investmentAccountChoice: "rd-1"
    }],
    fileName: "statement.pdf",
    skippedRows: 0,
    accountLabel: "HDFC",
    accounts: [{ id: "rd-1", name: "House RD", account_type: "rd", balance_type: "asset" }],
    liabilities: [{ id: "car-loan", name: "Car loan" }],
    goals: [{
      id: "house-goal",
      name: "House",
      status: "active",
      target_amount: 100000,
      linked_assets: [{ financial_account_id: "rd-1" }]
    }]
  });
  assert.match(html, /data-preview-classification="0"/);
  assert.match(html, /value="investment" selected>Investment/);
  assert.match(html, /HOUSE RD · Recurring Deposit \(RD\)/);
  assert.match(html, /Linked goal: House/);
  assert.match(html, /adds ₹30,000 \(30.00% of target\)/);
  assert.match(html, /data-preview-add-investment-asset="0">Create a new asset/);
  assert.match(html, /data-preview-new-asset-name="0"/);
  assert.match(html, /data-preview-new-asset-goal="0"/);
  assert.match(html, /data-preview-new-goal-name="0"/);
  assert.match(html, /Create a new goal/);
  assert.doesNotMatch(html, /data-preview-investment-type/);
  assert.match(html, /Protection type/);
  assert.match(html, /Term Insurance/);
  assert.match(html, /EMI Transaction/);
  assert.match(html, /Car loan/);
  assert.match(html, /data-preview-investment-asset="0"/);

  const unavailableInvestment = renderStatementPreview({
    rows: [{
      transaction_date: "2026-12-01",
      description: "Recurring deposit",
      direction: "debit",
      amount: 30000,
      category: null,
      investmentContribution: true
    }],
    fileName: "statement.pdf",
    skippedRows: 0,
    accountLabel: "HDFC",
    investmentContributionsAvailable: false,
    investmentHoldingsAvailable: false,
    investmentRetirementAvailable: false
  });
  assert.match(unavailableInvestment, /latest Supabase migration/);

  const suggestedEmi = renderStatementPreview({
    rows: [{
      transaction_date: "2026-12-07",
      description: "EMI 170192136 CHQ 517019213616",
      direction: "debit",
      amount: 24956,
      category: null,
      liabilityPaymentSuggested: true
    }],
    fileName: "statement.pdf",
    skippedRows: 0,
    accountLabel: "HDFC",
    liabilities: [{ id: "home-loan", name: "Home loan" }]
  });
  assert.match(suggestedEmi, /data-preview-liability-toggle="0" checked/);
  assert.match(suggestedEmi, /data-preview-liability="0"/);
  assert.match(suggestedEmi, /value="emi" selected>EMI Transaction/);

  const rememberedEmi = renderStatementPreview({
    rows: [{
      transaction_date: "2026-12-01",
      description: "Home loan EMI",
      direction: "debit",
      amount: 24956,
      category: null,
      liability_id: "car-loan"
    }],
    fileName: "statement.pdf",
    skippedRows: 0,
    accountLabel: "HDFC",
    liabilities: [{ id: "car-loan", name: "Home loan" }]
  });
  assert.match(rememberedEmi, /data-preview-liability-toggle="0" checked/);
  assert.match(rememberedEmi, /data-preview-liability="0"/);
  assert.match(rememberedEmi, /value="car-loan" selected/);

  const withoutMigration = renderStatementPreview({
    rows: [{ transaction_date: "2026-12-01", description: "RD installment", direction: "debit", amount: 30000, category: "ignore" }],
    fileName: "statement.pdf",
    skippedRows: 0,
    accountLabel: "HDFC",
    investmentContributionsAvailable: false,
    protectionPaymentsAvailable: false,
    liabilityPaymentsAvailable: false
  });
  assert.doesNotMatch(withoutMigration, /data-preview-investment-toggle/);
  assert.doesNotMatch(withoutMigration, /data-preview-protection-toggle/);
  assert.doesNotMatch(withoutMigration, /data-preview-liability-toggle/);
  assert.match(withoutMigration, /latest Supabase migration/);
});

test("protection payment transactions appear under Protection and not Expenses", () => {
  const transaction = {
    id: "txn-term",
    transaction_date: "2026-12-04",
    description: "HDFC Life premium",
    account_label: "HDFC",
    direction: "debit",
    amount: 6061,
    category: null,
    protection_category: "term_insurance"
  };
  const expensesHtml = renderTransactions({
    demo: false,
    data: {
      accounts: [],
      liabilities: [],
      transactionsAvailable: true,
      transactions: [transaction]
    }
  });
  assert.match(expensesHtml, /Protection · Term Insurance/);
  assert.match(expensesHtml, /Protection premiums<\/span><strong>₹6,061/);
  assert.match(expensesHtml, /Expenses<\/span><strong><span class="expense-amount expense-amount--[^"]+"(?: aria-label="[^"]*")?>₹0/);

  const protectionHtml = renderProtection({
    demo: false,
    data: { protectionPolicies: [], transactions: [transaction] }
  });
  assert.match(protectionHtml, /Statement premium payments/);
  assert.match(protectionHtml, /Term Insurance/);
  assert.match(protectionHtml, /₹6,061/);
});
