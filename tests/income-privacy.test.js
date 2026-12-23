import test from "node:test";
import assert from "node:assert/strict";
import {
  isIncomeVisible,
  lockIncome,
  sensitiveIncome,
  unlockIncome
} from "../src/lib/income-privacy.js";
import { renderDashboard } from "../src/modules/dashboard.js";
import { renderAIInsights } from "../src/modules/ai-insights.js";
import { renderStatementPreview, renderTransactions, setTransactionsMonth } from "../src/modules/transactions.js";
import { applyLinkedSalaryBudget } from "../src/models/quick-statement-matching.js";

test("income stays locked on verification failure and remains visible until hidden", async (t) => {
  lockIncome();
  let now = 100000;
  t.mock.method(Date, "now", () => now);
  try {
    assert.equal(isIncomeVisible(), false);
    await assert.rejects(unlockIncome(async () => { throw new Error("Invalid password"); }, "wrong"));
    assert.equal(isIncomeVisible(), false);
    await unlockIncome(async (password) => assert.equal(password, "correct"), "correct");
    assert.equal(isIncomeVisible(), true);
    now += 365 * 24 * 60 * 60 * 1000;
    assert.equal(isIncomeVisible(), true);
    lockIncome();
    assert.equal(isIncomeVisible(), false);
  } finally {
    lockIncome();
  }
});

test("income visibility follows the authenticated user across browser tabs and refreshes", async () => {
  const savedWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const savedStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const storage = () => {
    const values = new Map();
    return {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: (key) => values.delete(key)
    };
  };
  const firstStorage = storage();
  const secondStorage = storage();
  const otherStorage = storage();
  const channels = [];
  let currentStorage = firstStorage;
  const switchStorage = (store, callback) => {
    const previous = currentStorage;
    currentStorage = store;
    try { return callback(); } finally { currentStorage = previous; }
  };
  class Channel {
    constructor() { this.storage = currentStorage; channels.push(this); }
    addEventListener(_type, listener) { this.listener = listener; }
    postMessage(data) {
      for (const channel of channels) {
        if (channel !== this && channel.listener) switchStorage(channel.storage, () => channel.listener({ data }));
      }
    }
  }
  Object.defineProperty(globalThis, "window", { configurable: true, value: { BroadcastChannel: Channel } });
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, get: () => currentStorage });
  try {
    const first = await import("../src/lib/income-privacy.js?privacy-tab-first");
    const second = await import("../src/lib/income-privacy.js?privacy-tab-second");
    const other = await import("../src/lib/income-privacy.js?privacy-tab-other");
    first.setIncomePrivacyUser("user-a");
    await first.unlockIncome(async () => {}, "password");
    switchStorage(secondStorage, () => second.setIncomePrivacyUser("user-a"));
    assert.equal(second.isIncomeVisible(), true);
    switchStorage(otherStorage, () => other.setIncomePrivacyUser("user-b"));
    assert.equal(other.isIncomeVisible(), false);
    switchStorage(secondStorage, () => second.lockIncome());
    assert.equal(first.isIncomeVisible(), false);
    assert.equal(second.isIncomeVisible(), false);
    await first.unlockIncome(async () => {}, "password");
    assert.equal(second.isIncomeVisible(), true);
    const reloaded = await import("../src/lib/income-privacy.js?privacy-tab-reloaded");
    reloaded.setIncomePrivacyUser("user-a");
    assert.equal(reloaded.isIncomeVisible(), true);
    first.lockIncome();
    assert.equal(second.isIncomeVisible(), false);
    assert.equal(reloaded.isIncomeVisible(), false);
    await first.unlockIncome(async () => {}, "password");
    first.setIncomePrivacyUser(null);
    assert.equal(first.isIncomeVisible(), false);
    assert.equal(firstStorage.getItem("finance-hub-income-visible-user"), null);
    switchStorage(secondStorage, () => second.setIncomePrivacyUser("user-b"));
    assert.equal(second.isIncomeVisible(), false);
  } finally {
    if (savedWindow) Object.defineProperty(globalThis, "window", savedWindow);
    else delete globalThis.window;
    if (savedStorage) Object.defineProperty(globalThis, "sessionStorage", savedStorage);
    else delete globalThis.sessionStorage;
  }
});

test("locking while verification is pending prevents a late unlock", async () => {
  lockIncome();
  let finish;
  const pending = unlockIncome(() => new Promise((resolve) => { finish = resolve; }), "password");
  lockIncome();
  finish();
  await assert.rejects(pending, /session changed/i);
  assert.equal(isIncomeVisible(), false);
});

test("income views mask credits and derived values until verified", async () => {
  lockIncome();
  setTransactionsMonth("all");
  const date = new Date();
  const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`;
  const transaction = {
    id: "income-1",
    transaction_date: month,
    description: "PRIVATE PAYROLL MARKER",
    reference: "PRIVATE REFERENCE MARKER",
    account_label: "Bank",
    direction: "credit",
    amount: 87654321,
    transaction_classification: "income",
    income_category: "salary"
  };
  const data = {
    accounts: [], holdings: [], liabilities: [], goals: [], retirementAccounts: [],
    transactionsAvailable: true,
    transactions: [transaction],
    cashflow: [{ period_start: month, income: 87654321, expenses: 0, net_cashflow: 87654321 }]
  };
  const render = () => [
    renderDashboard({ demo: false, data }),
    renderAIInsights({ demo: false, data }),
    renderTransactions({ demo: false, data }),
    renderStatementPreview({ rows: [transaction], fileName: "PRIVATE-PAYROLL-FILE.csv", accountLabel: "Bank" })
  ];
  try {
    for (const html of render()) {
      assert.doesNotMatch(html, /PRIVATE PAYROLL MARKER|PRIVATE REFERENCE MARKER|PRIVATE-PAYROLL-FILE|8,76,54,321|100% saved/);
    }
    assert.match(sensitiveIncome("a secret"), /---/);
    await unlockIncome(async () => {}, "password");
    const [dashboard, insights, history, preview] = render();
    assert.match(dashboard, /8,76,54,321/);
    assert.match(insights, /100% saved/);
    assert.match(history, /PRIVATE PAYROLL MARKER/);
    assert.match(history, /8,76,54,321/);
    assert.match(preview, /PRIVATE REFERENCE MARKER/);
    assert.match(preview, /PRIVATE-PAYROLL-FILE/);
    assert.match(preview, /8,76,54,321/);
  } finally {
    lockIncome();
  }
});

test("pending amount uses income minus all recorded outflows for the selected period", async () => {
  lockIncome();
  setTransactionsMonth("2026-12");
  const transaction = (id, amount, fields) => ({
    id, amount, transaction_date: "2026-12-01", description: id, direction: "debit", ...fields
  });
  const data = { transactions: [
    transaction("salary", 1000, { direction: "credit", transaction_classification: "income" }),
    transaction("expense", 100, { category: "fuel" }),
    transaction("loan", 200, { liability_id: "loan" }),
    transaction("investment", 150, { investment_account_id: "deposit" }),
    transaction("insurance", 50, { protection_category: "health_insurance" }),
    transaction("ignored", 999, { category: "ignore" }),
    transaction("previous", 300, { transaction_date: "2026-11-01", category: "fuel" })
  ] };
  const card = (html) => html.match(/<article class="card metric-card"><span>Pending amount[^]*?<\/article>/)[0];
  try {
    let html = card(renderTransactions({ data }));
    assert.match(html, /Pending amount for the month/);
    assert.doesNotMatch(html, /₹500/);
    await unlockIncome(async () => {}, "password");
    html = card(renderTransactions({ data }));
    assert.match(html, /₹500/);
    setTransactionsMonth("all");
    html = card(renderTransactions({ data }));
    assert.match(html, /Pending amount · all months/);
    assert.match(html, /₹200/);
    lockIncome();
    assert.doesNotMatch(card(renderTransactions({ data })), /₹200/);
  } finally {
    lockIncome();
  }
});

test("monthly income and pending amounts follow salary allocation while history keeps the credit date", async () => {
  const quickSalary = (id, amount, date, budget, statementId = null) => ({
    id, amount, transaction_date: date, budget_month: `${budget}-01`, statement_transaction_id: statementId,
    source: "quick", direction: "credit", transaction_type: "income", quick_category: "salary",
    category: null, description: id
  });
  const linked = quickSalary("matched salary", 400, "2026-11-30", "2026-12", "bank");
  const [bank] = applyLinkedSalaryBudget([{
    id: "bank", amount: 400, transaction_date: "2026-11-30", direction: "credit",
    transaction_classification: "income", income_category: "salary", description: "bank salary"
  }], [linked]);
  const data = { transactions: [
    quickSalary("standalone salary", 1000, "2026-11-30", "2026-12"),
    linked, bank,
    quickSalary("next salary", 300, "2026-12-31", "2027-01"),
    { id: "bonus", amount: 50, transaction_date: "2026-12-05", direction: "credit", description: "bonus" },
    { id: "previous income", amount: 200, transaction_date: "2026-11-10", direction: "credit", description: "previous income" },
    { id: "expense", amount: 100, transaction_date: "2026-12-10", direction: "debit", category: "fuel", description: "expense" }
  ] };
  const card = (html, name) => html.match(new RegExp(`<article class="card metric-card"><span>${name}[^]*?</article>`))[0];
  try {
    await unlockIncome(async () => {}, "password");
    setTransactionsMonth("latest");
    let html = renderTransactions({ data });
    assert.match(html, /value="2026-12" selected/);
    assert.match(card(html, "Income"), /₹1,450/);

    setTransactionsMonth("2026-12");
    html = renderTransactions({ data });
    assert.match(card(html, "Income"), /₹1,450/);
    assert.match(card(html, "Pending amount"), /₹1,350/);
    assert.match(html, /next salary/);
    assert.doesNotMatch(html, /standalone salary|bank salary/);
    assert.match(html, /value="2027-01"/);

    setTransactionsMonth("2026-11");
    html = renderTransactions({ data });
    assert.match(card(html, "Income"), /₹200/);
    assert.match(html, /standalone salary/);
    assert.match(html, /bank salary/);

    setTransactionsMonth("2027-01");
    html = renderTransactions({ data });
    assert.match(card(html, "Income"), /₹300/);
    assert.match(card(html, "Pending amount"), /₹300/);

    setTransactionsMonth("all");
    html = renderTransactions({ data });
    assert.match(card(html, "Income"), /₹1,950/);
    assert.match(card(html, "Pending amount"), /₹1,850/);
  } finally {
    lockIncome();
  }
});

test("salary reserve details stay hidden while the expense warning remains visible", async () => {
  lockIncome();
  setTransactionsMonth("all");
  const date = new Date();
  const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`;
  const data = { transactions: [
    { id: "salary", transaction_date: month, direction: "credit", transaction_classification: "income", income_category: "salary", amount: 1000 },
    { id: "expense", transaction_date: month, direction: "debit", category: "fuel", amount: 900 }
  ] };
  const previousDocument = globalThis.document;
  try {
    let html = renderTransactions({ data });
    assert.match(html, /data-income-revealed hidden class="salary-reserve-status salary-reserve--danger"/);
    assert.match(html, /<p data-income-revealed hidden class="subheading">Keep 10% of credited salary/);
    assert.match(html, /class="expense-amount expense-amount--danger" aria-label="₹900\. Salary buffer reached for [^"]+">₹900/);
    assert.match(html, /data-income-locked><strong>Salary buffer reached\.<\/strong>/);
    assert.doesNotMatch(html, /Salary reserve reached|Buffer target:|remaining before your 10% safety buffer/);
    const block = html.split('data-income-revealed hidden class="salary-reserve-status')[1].split("</div>")[0];
    const values = [...block.matchAll(/data-income-value="(\d+)"/g)]
      .map((match) => ({ dataset: { incomeValue: match[1] }, textContent: "---" }));
    const revealed = { hidden: true };
    const explanation = { hidden: true };
    const locked = { hidden: false };
    globalThis.document = { querySelectorAll(selector) {
      if (selector === "[data-income-value]") return values;
      if (selector === "[data-income-revealed]") return [revealed, explanation];
      if (selector === "[data-income-locked]") return [locked];
      return [];
    } };
    await unlockIncome(async () => {}, "password");
    assert.equal(revealed.hidden, false);
    assert.equal(explanation.hidden, false);
    assert.equal(locked.hidden, true);
    assert.match(values[0].textContent, /Salary reserve reached/);
    lockIncome();
    assert.equal(revealed.hidden, true);
    assert.equal(explanation.hidden, true);
    assert.equal(locked.hidden, false);
    assert.equal(values[0].textContent, "---");
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    await unlockIncome(async () => {}, "password");
    html = renderTransactions({ data });
    assert.match(html, /data-income-revealed class="salary-reserve-status salary-reserve--danger"/);
    assert.match(html, /<p data-income-revealed class="subheading">Keep 10% of credited salary/);
    assert.match(html, /Salary reserve reached/);
    assert.match(html, /Buffer target: ₹100/);
    lockIncome();
    html = renderTransactions({ data });
    assert.doesNotMatch(html, /Salary reserve reached|Buffer target:/);
  } finally {
    lockIncome();
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test("salary reserve shows a yellow warning and the amount left before the buffer", async () => {
  lockIncome();
  const date = new Date();
  const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  const day = `${month}-01`;
  setTransactionsMonth(month);
  const data = { transactions: [
    { id: "salary", transaction_date: day, direction: "credit", transaction_classification: "income", income_category: "salary", amount: 100000 },
    { id: "expense", transaction_date: day, direction: "debit", category: "fuel", amount: 40000 },
    { id: "loan", transaction_date: day, direction: "debit", liability_id: "loan", amount: 25000 },
    { id: "investment", transaction_date: day, direction: "debit", investment_account_id: "investment", amount: 12000 },
    { id: "protection", transaction_date: day, direction: "debit", protection_category: "health_insurance", amount: 11000 }
  ] };
  try {
    let html = renderTransactions({ data });
    assert.match(html, /class="expense-amount expense-amount--warning" aria-label="₹40,000\. Approaching salary buffer for [^"]+">₹40,000/);
    assert.match(html, /data-income-locked><strong>Approaching salary buffer\.<\/strong>/);
    assert.doesNotMatch(html, /₹2,000 remaining before your 10% safety buffer/);
    await unlockIncome(async () => {}, "password");
    html = renderTransactions({ data });
    assert.match(html, /salary-reserve--warning/);
    assert.match(html, /class="expense-amount expense-amount--warning"/);
    assert.match(html, /₹2,000 remaining before your 10% safety buffer/);
    assert.match(html, /Recorded outflows: ₹88,000/);
    assert.match(html, /Excludes Irrelevant and loan EMIs/);
    lockIncome();
    data.transactions[1].amount = 42000;
    html = renderTransactions({ data });
    assert.match(html, /class="expense-amount expense-amount--danger"/);
    data.transactions[1].amount = 30000;
    html = renderTransactions({ data });
    assert.match(html, /class="expense-amount expense-amount--safe"/);
    data.transactions.shift();
    html = renderTransactions({ data });
    assert.match(html, /class="expense-amount expense-amount--unknown"/);
  } finally {
    lockIncome();
  }
});

test("the eye closes income globally and leaving the page does not hide an unlocked view", async () => {
  const savedDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const savedWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const events = {};
  const windowEvents = {};
  const password = { value: "", focus() {} };
  const error = { hidden: true };
  const submit = { disabled: false };
  const form = {
    addEventListener() {},
    querySelector(selector) {
      return selector === 'input[name="password"]' ? password
        : selector === ".finance-dialog-error" ? error : submit;
    }
  };
  const dialog = {
    open: false, setAttribute() {}, addEventListener() {},
    querySelector(selector) { return selector === "form" ? form : { addEventListener() {} }; },
    showModal() { this.open = true; },
    close() { this.open = false; }
  };
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    createElement() { return dialog; },
    body: { append() {} },
    addEventListener(name, callback) { events[name] = callback; },
    querySelectorAll() { return []; }
  } });
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    addEventListener(name, callback) { windowEvents[name] = callback; }
  } });
  try {
    lockIncome();
    const { initializeIncomePrivacy } = await import("../src/routes/income-privacy.js");
    initializeIncomePrivacy();
    const clickEye = () => events.click({ target: { closest() { return {}; } } });
    clickEye();
    assert.equal(dialog.open, true);
    await unlockIncome(async () => {}, "password");
    assert.equal(dialog.open, false);
    assert.equal(isIncomeVisible(), true);
    windowEvents.pagehide();
    assert.equal(isIncomeVisible(), true);
    clickEye();
    assert.equal(isIncomeVisible(), false);
  } finally {
    lockIncome();
    if (savedDocument) Object.defineProperty(globalThis, "document", savedDocument);
    else delete globalThis.document;
    if (savedWindow) Object.defineProperty(globalThis, "window", savedWindow);
    else delete globalThis.window;
  }
});
