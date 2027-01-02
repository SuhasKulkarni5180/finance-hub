import test from "node:test";
import assert from "node:assert/strict";
import { calculateFinancialHealth, emergencySalaryBasis, netWorthChange } from "../src/models/financial-health.js";
import { renderDashboard } from "../src/modules/dashboard.js";
import { renderFinancialHealth, renderFinancialHealthPage, renderCompactHealthCard, getHealthStatus } from "../src/modules/financial-health.js";
import { lockIncome, unlockIncome } from "../src/lib/income-privacy.js";
import { renderGoals, setGoalFilter, setGoalWealthFilter } from "../src/modules/goals.js";
import { localDate } from "../src/models/quick-transaction.js";
import { applyLinkedSalaryBudget } from "../src/models/quick-statement-matching.js";
import { calculateInvestmentDiscipline, fundingInstallments, validateFundingSchedule } from "../src/models/funding-schedule.js";
import { renderFundingScheduleDialog, renderInvestments } from "../src/modules/investments.js";

const now = new Date(2026, 11, 12);

test("funding discipline measures six installments, excludes flexible funding and caps overpayments", () => {
  const goals = ["rd-a", "rd-b", "buffer"].map((id) => ({
    id, name: id, status: "active", target_amount: 100000, current_amount: 0,
    linked_assets: [{ id, financial_account_id: id }]
  }));
  const data = { goals, fundingSchedules: [
    ...["rd-a", "rd-b"].map((id) => ({ goal_asset_id: id, frequency: "monthly", amount: 100, first_due_date: "2026-10-05" })),
    { goal_asset_id: "buffer", frequency: "flexible", amount: null, first_due_date: null }
  ], transactions: ["10", "11", "12"].flatMap((month) => ["rd-a", "rd-b"].map((id) => ({
    transaction_date: `2026-${month}-05`, direction: "debit", transaction_classification: "investment",
    investment_account_id: id, amount: month === "12" && id === "rd-b" ? 50 : 100
  }))) };
  assert.equal(calculateInvestmentDiscipline(data, now).score, 22.9);
  data.transactions[0].amount = 500;
  assert.equal(calculateInvestmentDiscipline(data, now).score, 22.9);
  assert.doesNotMatch(calculateInvestmentDiscipline(data, now).hint, /buffer/);
  data.transactions.at(-1).amount = 100;
  assert.equal(calculateInvestmentDiscipline(data, now).score, 25);
  goals.push({ ...goals[0], id: "shared-goal", name: "Shared" });
  assert.equal(calculateInvestmentDiscipline(data, now).score, 25);
});

test("funding periods respect first due date, quarter/year frequency and month-end clamping", () => {
  const schedule = { frequency: "monthly", first_due_date: "2026-12-31" };
  assert.deepEqual(fundingInstallments(schedule, new Date(2027, 2, 30)).map((row) => row.due), ["2027-01-31", "2027-02-28"]);
  assert.deepEqual(fundingInstallments({ ...schedule, first_due_date: "2027-02-28" }, new Date(2027, 2, 30)).map((row) => row.due), ["2027-02-28", "2027-03-28"]);
  assert.deepEqual(fundingInstallments({ frequency: "quarterly", first_due_date: "2026-11-10" }, new Date(2027, 0, 2)).map((row) => row.due), ["2026-11-10"]);
  assert.deepEqual(fundingInstallments({ frequency: "yearly", first_due_date: "2024-02-29" }, new Date(2025, 1, 28)).map((row) => row.due), ["2025-02-28"]);
});

test("no due installments and missing schedules are unavailable, not missed payments", () => {
  const data = { goals: [{ id: "goal", name: "Buffer", status: "active", target_amount: 1000, current_amount: 0,
    linked_assets: [{ id: "asset", investment_holding_id: "fund" }] }] };
  assert.match(calculateInvestmentDiscipline(data, now).hint, /Set up a funding schedule/);
  data.fundingSchedules = [{ goal_asset_id: "asset", frequency: "flexible" }];
  assert.deepEqual(calculateInvestmentDiscipline(data, now), { score: null, hint: "No scheduled contributions due. Flexible and completed goals are excluded." });
  data.fundingSchedules[0] = { goal_asset_id: "asset", frequency: "monthly", amount: 100, first_due_date: "2026-12-15" };
  assert.match(calculateInvestmentDiscipline(data, now).hint, /No scheduled contributions due/);
  data.fundingSchedules[0].first_due_date = "2026-12-01";
  data.transactionsAvailable = false;
  assert.equal(calculateInvestmentDiscipline(data, now).score, null);
  assert.match(calculateInvestmentDiscipline(data, now).hint, /transaction links are unavailable/);
});

test("scheduled payments use explicit holdings, do not double-count matches or ambiguous goal entries", () => {
  const data = { goals: [{ id: "g", name: "Goal", status: "active", target_amount: 10000, current_amount: 0,
    linked_assets: [{ id: "a", investment_holding_id: "fund-a" }, { id: "b", investment_holding_id: "fund-b" }] }],
    fundingSchedules: ["a", "b"].map((id) => ({ goal_asset_id: id, frequency: "monthly", amount: 100, first_due_date: "2026-12-05" })),
    transactions: [{ id: "q", source: "quick", transaction_type: "investment", quick_category: "mutual_fund",
      goal_id: "g", direction: "debit", amount: 50, transaction_date: "2026-12-01" }] };
  assert.equal(calculateInvestmentDiscipline(data, now).score, 0);
  data.transactions[0].estimate_holding_id = "fund-a";
  assert.equal(calculateInvestmentDiscipline(data, now).score, 6.2);
  data.transactions[0].statement_transaction_id = "s";
  data.transactions.push({ id: "s", direction: "debit", transaction_classification: "investment", amount: 50, transaction_date: "2026-12-01" });
  assert.equal(calculateInvestmentDiscipline(data, now).score, 6.2);
  data.transactions[1].investment_holding_id = "fund-b";
  assert.equal(calculateInvestmentDiscipline(data, now).score, 6.2);
  assert.match(calculateInvestmentDiscipline(data, now).hint, /Goal: installment.*0% funded/);
  data.transactions[1].transaction_classification = "expense";
  assert.equal(calculateInvestmentDiscipline(data, now).score, 0);
});

test("funding setup validates input and renders saved schedule without defaulting amounts or dates", () => {
  assert.throws(() => validateFundingSchedule({ frequency: "monthly", amount: 100, first_due_date: "2027-02-30" }), /valid first/);
  assert.throws(() => validateFundingSchedule({ frequency: "monthly", amount: 0.001, first_due_date: "2027-02-01" }), /two decimal/);
  assert.deepEqual(validateFundingSchedule({ frequency: "flexible", amount: 500 }), { frequency: "flexible", amount: null, first_due_date: null });
  const empty = renderFundingScheduleDialog({ name: "Fund <A>" });
  assert.match(empty, /Fund &lt;A&gt;/);
  assert.match(empty, /name="amount"[^>]*value=""/);
  assert.match(empty, /name="first_due_date"[^>]*value=""/);
  const data = { accounts: [{ id: "bank", name: "Buffer", account_type: "savings_account", balance_type: "asset", balance: 100 }],
    holdings: [], retirementAccounts: [], transactions: [], goalAssetValues: [{ id: "asset", financial_account_id: "bank" }],
    goals: [{ status: "active", target_amount: 1000, current_amount: 100, linked_assets: [{ id: "asset", financial_account_id: "bank" }] }] };
  assert.match(renderInvestments({ demo: false, data }), /data-funding-asset="asset">Set up schedule/);
  data.fundingSchedules = [{ goal_asset_id: "asset", frequency: "flexible" }];
  assert.match(renderInvestments({ demo: false, data }), /Flexible \/ when extra funds are available/);
});

test("overall score uses the requested color band at each boundary", () => {
  const cases = [
    [0, "dark-red"], [9, "dark-red"], [10, "red"], [29, "red"],
    [30, "yellow"], [49, "yellow"], [50, "light-green"], [69, "light-green"],
    [70, "dark-green"], [100, "dark-green"]
  ];
  for (const [score, color] of cases) {
    const html = renderFinancialHealth({ score, parts: [], incomplete: false });
    assert.match(html, new RegExp(`health-score--${color}"`), `score ${score}`);
  }
});

test("health score ring displays the score without inventing a value for unavailable data", () => {
  const score = renderFinancialHealth({ score: 72, parts: [] });
  const unavailable = renderFinancialHealth({ score: null, parts: [] });
  assert.match(score, /--health-percent:72%"><span>72 \/ 100<\/span>/);
  assert.match(unavailable, /--health-percent:0%"><span>N\/A<\/span>/);
});

test("financial health page shows the current calculated score and the existing guide", () => {
  const data = workspace();
  const health = calculateFinancialHealth(data);
  const html = renderFinancialHealthPage({ demo: false, data });
  assert.match(html, new RegExp(`${health.score} / 100`));
  assert.match(html, /Overall score: 100 points/);
});

test("component colours use the percentage of each component's maximum", () => {
  const cases = [
    [0, 30, "dark-red"], [2, 20, "red"], [10, 30, "yellow"],
    [10, 20, "light-green"], [18, 25, "dark-green"]
  ];
  for (const [score, max, color] of cases) {
    const html = renderFinancialHealth({
      score: 0, incomplete: false, parts: [{ label: "Component", score, max, detail: "" }]
    });
    assert.match(html, new RegExp(`<strong class="health-score--${color}">${score} / ${max}</strong>`));
  }
});

function workspace() {
  return {
    accounts: [{ id: "investment-1", name: "Savings", account_type: "savings_account", balance_type: "asset", balance: 100000 }],
    cashflow: ["09", "10", "11", "12"].map((month) => ({
      period_start: `2026-${month}-01`, income: 100000, expenses: 10000, investment_contributions: 1000, source: "transactions"
    })),
    liabilities: [{ id: "loan-1", emi_amount: 10000 }],
    protectionPolicies: [
      { category: "term_insurance", coverage_amount: 13000000 },
      { category: "health_insurance" },
      { category: "life_insurance" },
      { category: "car_insurance" }
    ],
    goals: [
      { status: "active", category: "emergency_fund", linked_assets: [{ asset_type: "savings_account", contribution_value: 1000000 }] },
      { status: "active", target_amount: 200000, current_amount: 100000, linked_assets: [{ id: "schedule-1", financial_account_id: "investment-1" }] }
    ],
    fundingSchedules: [{ goal_asset_id: "schedule-1", frequency: "monthly", amount: 1000, first_due_date: "2026-10-05" }],
    transactions: [
      ...["09", "10", "11", "12"].map((month) => ({
        transaction_date: `2026-${month}-05`, direction: "debit", amount: 1000,
        transaction_classification: "investment", investment_account_id: "investment-1"
      })),
      ...["09", "10", "11", "12"].flatMap((month) => [
        { transaction_date: `2026-${month}-05`, direction: "credit", amount: 100000, transaction_classification: "income", income_category: "salary" },
        { transaction_date: `2026-${month}-05`, direction: "debit", amount: 10000, transaction_classification: "emi", liability_id: "loan-1" }
      ])
    ]
  };
}

test("investment discipline requires schedules rather than assuming monthly contributions", () => {
  const data = {
    accounts: [
      { id: "rd-1", account_type: "rd", balance_type: "asset" },
      { id: "rd-2", account_type: "rd", balance_type: "asset" },
      { id: "bank", account_type: "savings_account", balance_type: "asset" }
    ],
    retirementAccounts: [{ id: "epf", account_type: "epf", balance: 200 }],
    retirementBalanceComparisons: [{ retirement_account_id: "epf", previous_balance: 200, current_balance: 200 }],
    goals: [
      { id: "education", name: "Education", status: "active", wealth_type: "planned", target_amount: 1000, current_amount: 0,
        linked_assets: [{ financial_account_id: "rd-1" }, { financial_account_id: "rd-2" }] },
      { id: "emergency", name: "Emergency Fund", category: "emergency_fund", status: "active", wealth_type: "uncommitted",
        target_amount: 1000, current_amount: 0, linked_assets: [{ financial_account_id: "bank" }] },
      { id: "retirement", name: "Retirement", status: "active", target_amount: 1000, current_amount: 0,
        linked_assets: [{ retirement_account_id: "epf" }] }
    ],
    transactions: [
      { id: "quick", source: "quick", transaction_type: "investment", transaction_classification: "investment",
        goal_id: "education", transaction_date: "2026-12-01", direction: "debit", amount: 100 },
      { id: "future", source: "quick", transaction_type: "investment", goal_id: "retirement",
        transaction_date: "2026-12-13", direction: "debit", amount: 100 }
    ]
  };
  let part = calculateFinancialHealth(data, now).parts[3];
  assert.equal(part.score, null);
  assert.match(part.hint, /Set up a funding schedule.*Education/);
  data.transactions.push({ transaction_date: "2026-12-01", direction: "debit", amount: 100,
    transaction_classification: "investment", investment_account_id: "bank" });
  part = calculateFinancialHealth(data, now).parts[3];
  assert.equal(part.score, null);
  assert.match(part.hint, /Retirement/);
  data.transactions.push({ transaction_date: "2026-12-01", direction: "debit", amount: 100,
    transaction_classification: "investment", investment_retirement_account_id: "epf" });
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, null);
  data.retirementBalanceComparisons[0].previous_balance = 100;
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, null);
});

test("retirement discipline uses the latest EPF or NPS balance change rather than contribution entries", () => {
  const retirement = { id: "epf", account_type: "epf", balance: 150 };
  const goal = { id: "retirement", name: "Retirement", status: "active", target_amount: 1000, current_amount: 150,
    linked_assets: [{ retirement_account_id: "epf" }] };
  const data = { retirementAccounts: [retirement], goals: [goal],
    transactions: [{ source: "quick", transaction_type: "investment", quick_category: "epf", goal_id: goal.id,
      transaction_date: "2026-12-01", direction: "debit", amount: 20 }] };
  let health = calculateFinancialHealth(data, now);
  assert.equal(health.parts[3].score, null);
  assert.match(health.parts[3].hint, /Retirement balance comparison is unavailable/);
  assert.match(renderFinancialHealth(health), /N\/A \/ 25/);

  data.retirementBalanceComparisons = [{ retirement_account_id: "epf", previous_balance: 150, current_balance: 150,
    recorded_at: "2026-09-01T00:00:00Z" }];
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, 0);
  data.retirementBalanceComparisons[0].previous_balance = 200;
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, 0);
  data.retirementBalanceComparisons[0].previous_balance = 100;
  assert.equal(calculateFinancialHealth({ ...data, transactionsAvailable: false }, now).parts[3].score, 25);
  assert.equal(calculateFinancialHealth({ ...data, retirementBalanceComparisonsAvailable: false }, now).parts[3].score, null);
  data.retirementBalanceComparisons[0].current_balance = 140;
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, null);

  data.retirementAccounts.push({ id: "nps", account_type: "nps", balance: 300 });
  goal.linked_assets.push({ retirement_account_id: "nps" });
  data.retirementBalanceComparisons.push({ retirement_account_id: "nps", previous_balance: 250, current_balance: 300 });
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, null);
  data.retirementBalanceComparisons[1].previous_balance = 300;
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, null);
});

test("a mixed goal still requires setup for its non-retirement investment", () => {
  const data = {
    accounts: [{ id: "fd", account_type: "fd", balance_type: "asset" }],
    retirementAccounts: [{ id: "epf", account_type: "epf", balance: 150 }],
    goals: [{ id: "goal", name: "Mixed goal", status: "active", target_amount: 1000, current_amount: 150,
      linked_assets: [{ financial_account_id: "fd" }, { retirement_account_id: "epf" }] }],
    transactions: [{ transaction_date: "2026-12-01", direction: "debit", amount: 10,
      transaction_classification: "investment", investment_account_id: "fd" }]
  };
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, null);
  data.transactions = [];
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, null);
  data.retirementBalanceComparisons = [{ retirement_account_id: "epf", previous_balance: 150, current_balance: 150 }];
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, null);
  data.retirementBalanceComparisons[0].previous_balance = 100;
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, null);
});

test("unknown retirement growth preserves missing contribution explanations for other goals", () => {
  const data = {
    accounts: [{ id: "rd", account_type: "rd", balance_type: "asset" }],
    retirementAccounts: [{ id: "epf", account_type: "epf", balance: 100 }],
    goals: [
      { name: "Education", status: "active", target_amount: 1000, current_amount: 0,
        linked_assets: [{ financial_account_id: "rd" }] },
      { name: "Retirement", status: "active", target_amount: 1000, current_amount: 100,
        linked_assets: [{ retirement_account_id: "epf" }] }
    ],
    transactions: []
  };
  const part = calculateFinancialHealth(data, now).parts[3];
  assert.equal(part.score, null);
  assert.match(part.hint, /Set up a funding schedule.*Education/);
  assert.match(part.hint, /Retirement balance comparison is unavailable for Retirement/);
});

test("Quick Add investment without an asset requires linking and schedule setup", () => {
  const goal = { id: "education", name: "Education", status: "active", target_amount: 1000, current_amount: 0, linked_assets: [] };
  const quick = { source: "quick", transaction_type: "investment", goal_id: goal.id,
    transaction_date: "2026-12-01", direction: "debit", amount: 100 };
  const data = { goals: [goal], transactions: [quick] };
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, null);
  assert.equal(calculateFinancialHealth({ ...data, quickTransactionsAvailable: false }, now).parts[3].score, null);
  quick.transaction_date = "2026-11-01";
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, null);
  quick.transaction_date = "2026-12-13";
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, null);
});

test("matched Quick Add uses the statement investment and does not credit the wrong goal", () => {
  const data = {
    accounts: ["a", "b"].map((id) => ({ id, account_type: "rd", balance_type: "asset" })),
    goals: ["a", "b"].map((id) => ({ id, name: `Goal ${id}`, status: "active", target_amount: 1000,
      current_amount: 0, linked_assets: [{ id, financial_account_id: id }] })),
    fundingSchedules: ["a", "b"].map((id) => ({ goal_asset_id: id, frequency: "monthly", amount: 100, first_due_date: "2026-12-01" })),
    transactions: [
      { source: "quick", transaction_type: "investment", goal_id: "a", statement_transaction_id: "statement",
        transaction_date: "2026-12-01", direction: "debit", amount: 100 },
      { id: "statement", transaction_date: "2026-12-01", direction: "debit", amount: 100,
        transaction_classification: "expense", category: "fuel" }
    ]
  };
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, 0);
  Object.assign(data.transactions[1], { transaction_classification: "investment", category: null, investment_account_id: "b" });
  const part = calculateFinancialHealth(data, now).parts[3];
  assert.equal(part.score, 12.5);
  assert.match(part.hint, /Goal a/);
  assert.doesNotMatch(part.hint, /Goal b/);
});

test("shared asset contributions satisfy each linked goal and missing names are escaped", () => {
  const data = {
    accounts: [{ id: "shared", account_type: "rd", balance_type: "asset" }],
    goals: ["Education", "<Emergency>"].map((name) => ({
      name, status: "active", target_amount: 1000, current_amount: 0,
      linked_assets: [{ id: "shared", financial_account_id: "shared" }]
    })),
    fundingSchedules: [{ goal_asset_id: "shared", frequency: "monthly", amount: 100, first_due_date: "2026-12-01" }],
    transactions: [{
      transaction_date: "2026-12-01", direction: "debit", amount: 100,
      transaction_classification: "investment", investment_account_id: "shared"
    }]
  };
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, 25);
  data.transactions = [];
  const html = renderFinancialHealth(calculateFinancialHealth(data, now));
  assert.match(html, /&lt;Emergency&gt;/);
  assert.doesNotMatch(html, /<Emergency>/);
});

test("scores a complete portfolio and checks three months of scheduled contributions", () => {
  const data = workspace();
  const result = calculateFinancialHealth(data, now);
  assert.equal(result.score, 100);
  assert.deepEqual(result.parts.map((part) => part.score), [30, 20, 25, 25]);
  data.transactions.find((transaction) => transaction.transaction_date === "2026-12-05"
    && transaction.transaction_classification === "investment").investment_account_id = "unrelated";
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, 16.6);
});

test("scores pending goals by missing contributions in the current month", () => {
  const data = workspace();
  data.goals[1].name = "Savings goal";
  data.holdings = [
    { id: "fund-1", name: "Fund", holding_type: "mutual_fund" },
    { id: "stock-1", name: "Stock", holding_type: "equity" }
  ];
  data.goals.push({ name: "Funds goal", status: "active", target_amount: 1000, current_amount: 0,
    linked_assets: [{ id: "fund-1", investment_holding_id: "fund-1" }, { id: "stock-1", investment_holding_id: "stock-1" }] });
  data.fundingSchedules.push(
    { goal_asset_id: "fund-1", frequency: "monthly", amount: 100, first_due_date: "2026-12-01" },
    { goal_asset_id: "stock-1", frequency: "monthly", amount: 100, first_due_date: "2026-12-12" }
  );
  data.transactions.push(
    { transaction_date: "2026-12-01", direction: "debit", amount: 100, transaction_classification: "investment", investment_holding_id: "fund-1" },
    { transaction_date: "2026-12-12", direction: "debit", amount: 100, transaction_classification: "investment", investment_holding_id: "stock-1" }
  );
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, 25);
  data.transactions.at(-1).transaction_date = "2026-11-15";
  let investment = calculateFinancialHealth(data, now).parts[3];
  assert.equal(investment.score, 25);
  data.transactions.at(-2).category = "ignore";
  investment = calculateFinancialHealth(data, now).parts[3];
  assert.equal(investment.score, 20);
  assert.match(investment.hint, /Funds goal/);
  const savings = data.transactions.find((transaction) => transaction.investment_account_id === "investment-1"
    && transaction.transaction_date === "2026-12-05");
  savings.category = "ignore";
  investment = calculateFinancialHealth(data, now).parts[3];
  assert.equal(investment.score, 15);
  assert.match(investment.hint, /Savings goal.*Funds goal/);
  savings.category = null;
  data.transactions.at(-1).transaction_date = "2026-12-13";
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, 15);
  data.transactions.at(-1).transaction_date = "2026-12-12";
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, 20);
  data.transactions.at(-1).direction = "credit";
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, 15);
  data.transactions.at(-1).direction = "debit";
  data.transactions.at(-1).transaction_classification = "expense";
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, 15);
});

test("recognizes each current-month recurring deposit transaction", () => {
  const data = workspace();
  data.accounts = ["rd-1", "rd-2", "rd-3"].map((id) => ({
    id, name: id, account_type: "rd", balance_type: "asset"
  }));
  data.goals[1].linked_assets = data.accounts.map(({ id }) => ({ id, financial_account_id: id }));
  data.fundingSchedules = data.accounts.map(({ id }) => ({ goal_asset_id: id, frequency: "monthly", amount: 1000, first_due_date: "2026-12-05" }));
  data.transactions = data.accounts.map(({ id }, index) => ({
    transaction_date: index === 0 ? "2026-12-03" : "2026-12-01",
    direction: "debit", amount: 1000, transaction_classification: "investment", investment_account_id: id
  }));
  const investment = calculateFinancialHealth(data, now).parts[3];
  assert.equal(investment.score, 25);
  assert.equal(investment.hint, "");
});

test("includes emergency and retirement goals while excluding unassigned, achieved and archived goals", () => {
  const data = {
    accounts: ["emergency", "achieved", "unassigned", "archived"].map((id) => ({
      id, account_type: "rd", balance_type: "asset"
    })),
    retirementAccounts: [{ id: "retirement", account_type: "epf", balance: 100 }],
    retirementBalanceComparisons: [{ retirement_account_id: "retirement", previous_balance: 50, current_balance: 100 }],
    goals: [
      { name: "Emergency fund", category: "emergency_fund", status: "active", target_amount: 100, current_amount: 0,
        linked_assets: [{ id: "emergency", financial_account_id: "emergency" }] },
      { name: "Achieved", status: "active", target_amount: 100, current_amount: 100,
        linked_assets: [{ financial_account_id: "achieved" }] },
      { name: "Archived", status: "archived", target_amount: 100, current_amount: 0,
        linked_assets: [{ financial_account_id: "archived" }] },
      { name: "Retirement", status: "active", target_amount: 100, current_amount: 0,
        linked_assets: [{ retirement_account_id: "retirement" }] }
    ],
    fundingSchedules: [{ goal_asset_id: "emergency", frequency: "monthly", amount: 100, first_due_date: "2026-12-01" }],
    transactions: [
      { transaction_date: "2026-12-01", direction: "debit", amount: 100,
        transaction_classification: "investment", investment_account_id: "emergency" },
      { transaction_date: "2026-12-01", direction: "debit", amount: 100,
        transaction_classification: "investment", investment_retirement_account_id: "retirement" }
    ]
  };
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, 25);
  data.transactions = [];
  data.retirementBalanceComparisons[0].previous_balance = 100;
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, 0);
  data.goals[3].current_amount = 100;
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, 0);
  data.goals[0].current_amount = 100;
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, null);
  data.goals = [];
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, null);
});

test("does not assume unavailable investment links or invalid goal progress", () => {
  const data = workspace();
  data.transactionsAvailable = false;
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, null);
  data.transactionsAvailable = true;
  data.investmentContributionsAvailable = false;
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, null);
  data.investmentContributionsAvailable = true;
  data.goals[1].current_amount = null;
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, null);
});

test("emergency recommendation uses the latest three salary months and matches the full-score threshold", () => {
  const salary = (date, amount, extra = {}) => ({
    transaction_date: date, amount, direction: "credit", transaction_classification: "income",
    income_category: "salary", ...extra
  });
  const quick = salary("2026-10-31", 400.02, {
    id: "quick", source: "quick", transaction_type: "income", quick_category: "salary", budget_month: "2026-11-01",
    statement_transaction_id: "bank"
  });
  const [bank] = applyLinkedSalaryBudget([salary("2026-10-31", 400.02, { id: "bank" })], [quick]);
  const data = {
    transactions: [
      salary("2026-09-10", 900), salary("2026-10-10", 300.01), quick, bank,
      salary("2026-12-01", 600.03), salary("2026-12-02", 9000, { income_category: "bonus" }),
      salary("2026-12-13", 9000), salary("2026-12-01", 9000, { budget_month: "2027-01-01" }),
      salary("2026-12-01", 9000, { category: "ignore" })
    ],
    goals: [{ status: "active", category: "emergency_fund",
      linked_assets: [{ asset_type: "savings_account", contribution_value: 2600.12 }] }]
  };
  const basis = emergencySalaryBasis(data, now);
  assert.deepEqual(basis.months, ["2026-12", "2026-11", "2026-10"]);
  assert.equal(basis.target, 2600.12);
  assert.equal(calculateFinancialHealth(data, now).parts[0].score, 30);
  data.goals[0].linked_assets[0].contribution_value = 2600.11;
  assert.equal(calculateFinancialHealth(data, now).parts[0].score, 29.9);
  assert.equal(emergencySalaryBasis({ ...data, transactionsAvailable: false }, now).target, null);
  const bonusOnly = { ...data, transactions: [salary("2026-12-01", 1000, { income_category: "bonus" })] };
  assert.equal(emergencySalaryBasis(bonusOnly, now).target, null);
  assert.equal(calculateFinancialHealth(bonusOnly, now).parts[0].score, null);
  const twoMonths = { transactions: [
    salary("2026-11-01", 100), salary("2026-11-02", 50), salary("2026-12-01", 250)
  ] };
  assert.equal(emergencySalaryBasis(twoMonths, now).target, 1200);
});

test("Goals shows the salary-based emergency suggestion with income privacy", async () => {
  const today = localDate();
  const goal = { id: "emergency", name: "Emergency Fund", category: "emergency_fund", status: "active",
    target_amount: 1000000, current_amount: 0, linked_assets: [] };
  const data = { goals: [goal], transactions: [{
    id: "salary", transaction_date: today, amount: 12345, direction: "credit",
    transaction_classification: "income", income_category: "salary"
  }] };
  setGoalFilter("active");
  setGoalWealthFilter("all");
  lockIncome();
  try {
    let html = renderGoals({ demo: false, data });
    assert.match(html, /Suggested for full emergency fund score/);
    assert.match(html, /₹ ••••••/);
    assert.doesNotMatch(html, /₹74,070/);
    await unlockIncome(async () => {}, "password");
    html = renderGoals({ demo: false, data });
    assert.match(html, /₹74,070/);
    assert.match(html, /Total across active emergency goals; excludes EPF and NPS/);
    assert.equal(goal.target_amount, 1000000);
    assert.match(renderGoals({ demo: false, data: { ...data, transactions: [] } }), /Record a salary transaction/);
    assert.match(renderGoals({ demo: false, data: { ...data, transactionsAvailable: false } }), /Salary transaction data is unavailable/);
  } finally {
    lockIncome();
  }
});

test("scores emergency funds and EMI payments proportionally up to their caps", () => {
  const data = workspace();
  for (const [balance, score] of [[0, 0], [50000, 2.5], [100000, 5], [200000, 10],
    [300000, 15], [599999.99, 29.9], [600000, 30], [900000, 30]]) {
    data.goals[0].linked_assets[0].contribution_value = balance;
    assert.equal(calculateFinancialHealth(data, now).parts[0].score, score);
  }
  for (const [emi, score] of [[0, 0], [2500, 6.2], [5000, 12.5], [9999.99, 24.9], [10000, 25], [10000.01, 25]]) {
    data.transactions.find((transaction) => transaction.transaction_date === "2026-12-05"
      && transaction.transaction_classification === "emi").amount = emi;
    assert.equal(calculateFinancialHealth(data, now).parts[2].score, score);
  }
});

test("does not mark an EMI missing before its recorded due date", () => {
  const data = workspace();
  data.transactions = data.transactions.filter((transaction) => transaction.liability_id !== "loan-1");
  data.liabilities[0].next_due_date = "2026-12-13";
  assert.equal(calculateFinancialHealth(data, now).parts[2].score, 25);
  data.liabilities[0].next_due_date = "2026-12-12";
  let debt = calculateFinancialHealth(data, now).parts[2];
  assert.equal(debt.score, 0);
  assert.match(debt.hint, /missing or below/i);
  data.liabilities[0].next_due_date = null;
  debt = calculateFinancialHealth(data, now).parts[2];
  assert.equal(debt.score, 0);
  assert.match(debt.hint, /missing or below/i);
});

test("matched quick entries do not double-count a partial EMI", () => {
  const data = workspace();
  const statement = { id: "statement", transaction_date: "2026-12-10", direction: "debit", amount: 5000,
    transaction_classification: "emi", liability_id: "loan-1" };
  const quick = { ...statement, id: "quick", source: "quick", transaction_type: "liability",
    statement_transaction_id: "statement" };
  data.transactions = [statement, quick, { transaction_date: "2026-12-01", direction: "credit", amount: 100000,
    transaction_classification: "income", income_category: "salary" }];
  assert.equal(calculateFinancialHealth(data, now).parts[2].score, 12.5);
  data.transactions.push({ ...statement, id: "another" });
  assert.equal(calculateFinancialHealth(data, now).parts[2].score, 25);
});

test("scores recorded insurance types without considering coverage amounts", () => {
  const data = workspace();
  data.protectionPolicies = [
    { category: "corporate_health_insurance" },
    { category: "term_insurance", coverage_amount: 0 },
    { category: "car_insurance" },
    { category: "bike_insurance" }
  ];
  const result = calculateFinancialHealth(data, now);
  assert.equal(result.parts[1].score, 18);
  assert.match(result.parts[1].hint, /Life insurance/);
  assert.doesNotMatch(result.parts[1].hint, /Vehicle insurance/);
  data.protectionPolicies.push({ category: "life_insurance" });
  assert.equal(calculateFinancialHealth(data, now).parts[1].score, 20);
  data.protectionPolicies = [];
  assert.equal(calculateFinancialHealth(data, now).parts[1].score, 0);
  assert.match(calculateFinancialHealth(data, now).parts[1].hint, /Health insurance.*Term insurance.*Life insurance.*Vehicle insurance/);
});

test("uses selected insurance types while retaining legacy category fallback", () => {
  const data = workspace();
  data.protectionPolicies = [
    { category: "health_insurance", insurance_type: "corporate_term_insurance" },
    { category: "term_insurance", insurance_type: "corporate_life_insurance" },
    { category: "corporate_health_insurance" },
    { category: "health_insurance", insurance_type: "other_motor_insurance" }
  ];
  assert.equal(calculateFinancialHealth(data, now).parts[1].score, 20);
  data.protectionPolicies[0].insurance_type = "travel_insurance";
  assert.equal(calculateFinancialHealth(data, now).parts[1].score, 12);
});

test("either car or bike insurance earns two vehicle points, without double counting", () => {
  const data = workspace();
  for (const insurance_type of ["car_insurance", "bike_insurance"]) {
    data.protectionPolicies = [{ category: "health_insurance", insurance_type }];
    assert.equal(calculateFinancialHealth(data, now).parts[1].score, 2);
  }
  data.protectionPolicies = [
    { insurance_type: "car_insurance" },
    { insurance_type: "bike_insurance" }
  ];
  assert.equal(calculateFinancialHealth(data, now).parts[1].score, 2);
});

test("uses only active emergency-goal allocations for emergency coverage", () => {
  const data = workspace();
  data.accounts[0].balance = 9000000;
  data.goals[0].linked_assets = [
    { asset_type: "savings_account", contribution_value: 100000 },
    { asset_type: "epf", contribution_value: 1000000 },
    { asset_type: "nps", contribution_value: 1000000 }
  ];
  data.goals.push({ name: "Emergency reserve", status: "completed", linked_assets: [
    { asset_type: "savings_account", contribution_value: 1000000 }
  ] });
  assert.equal(calculateFinancialHealth(data, now).parts[0].score, 5);
  data.goals[0].category = "other";
  assert.equal(calculateFinancialHealth(data, now).parts[0].score, 0);
  data.goals[0].name = "Emergency reserve";
  assert.equal(calculateFinancialHealth(data, now).parts[0].score, 5);
  data.goals[0].linked_assets[0].contribution_value = null;
  assert.equal(calculateFinancialHealth(data, now).parts[0].score, null);
});

test("emergency scoring uses salary rather than expenses and handles zero or missing salary", () => {
  const data = workspace();
  data.goals[0].linked_assets[0].contribution_value = 343035;
  assert.equal(calculateFinancialHealth(data, now).parts[0].score, 17.1);
  data.cashflow.forEach((period) => { period.expenses = 999999; });
  assert.equal(calculateFinancialHealth(data, now).parts[0].score, 17.1);
  data.cashflow.forEach((period) => { period.income = 0; });
  data.transactions.filter((transaction) => transaction.direction === "credit").forEach((transaction) => { transaction.amount = 0; });
  const zeroIncome = calculateFinancialHealth(data, now);
  assert.equal(zeroIncome.parts[0].score, null);
  assert.equal(zeroIncome.score, 45);
  assert.equal(zeroIncome.incomplete, true);
  assert.match(renderFinancialHealth(zeroIncome), /class="health-score--dark-red">0 \/ 30/);
  data.cashflow.splice(0, 1);
  const missingIncome = calculateFinancialHealth(data, now);
  assert.equal(missingIncome.parts[0].score, null);
  assert.match(renderFinancialHealth(missingIncome), /class="health-score--dark-red">0 \/ 30/);
  assert.match(renderFinancialHealth(missingIncome), /At least 1 month of salary in transactions is required/);
});

test("scores an emergency fund from one recorded month of salary", () => {
  const data = workspace();
  data.transactions = data.transactions.filter((transaction) => transaction.direction !== "credit" || transaction.transaction_date === "2026-11-05");
  data.cashflow = data.cashflow.filter((period) => period.period_start === "2026-11-01");
  const result = calculateFinancialHealth(data, now);
  assert.equal(result.parts[0].score, 30);
  assert.match(result.parts[0].hint, /Based on 1 recorded month of salary/);
  assert.equal(result.score, 75);
  assert.equal(result.incomplete, false);
});

test("debt scoring counts partial linked payments through today without transferring overpayments", () => {
  const data = workspace();
  data.liabilities = [{ id: "loan-1", name: "Home", emi_amount: 10000 },
    { id: "loan-2", name: "Car", emi_amount: 20000 },
    { id: "loan-3", name: "Phone", emi_amount: 10000 }];
  data.transactions = [
    { transaction_date: "2026-12-01", direction: "credit", amount: 100000, transaction_classification: "income", income_category: "salary" },
    { transaction_date: "2026-12-05", direction: "debit", amount: 10000, transaction_classification: "emi", liability_id: "loan-1" }
  ];
  assert.equal(calculateFinancialHealth(data, now).parts[2].score, 6.2);
  data.transactions.push(
    { transaction_date: "2026-11-05", direction: "debit", amount: 20000, transaction_classification: "emi", liability_id: "loan-2" },
    { transaction_date: "2026-12-13", direction: "debit", amount: 20000, transaction_classification: "emi", liability_id: "loan-2" },
    { transaction_date: "2026-12-10", direction: "debit", amount: 20000, transaction_classification: "emi", liability_id: "other" },
    { transaction_date: "2026-12-10", direction: "debit", amount: 20000, transaction_classification: "emi", liability_id: "loan-2", category: "ignore" },
    { transaction_date: "2026-12-10", direction: "debit", amount: 12000, transaction_classification: "emi", liability_id: "loan-2" }
  );
  assert.equal(calculateFinancialHealth(data, now).parts[2].score, 13.7);
  data.transactions.push({ transaction_date: "2026-12-10", direction: "debit", amount: 8000, transaction_classification: "emi", liability_id: "loan-2" });
  assert.equal(calculateFinancialHealth(data, now).parts[2].score, 18.7);
  data.transactions.push({ transaction_date: "2026-12-10", direction: "debit", amount: 10000, transaction_classification: "emi", liability_id: "loan-1" });
  assert.equal(calculateFinancialHealth(data, now).parts[2].score, 18.7);
  data.transactions.push({ transaction_date: "2026-12-10", direction: "debit", amount: 10000, transaction_classification: "emi", liability_id: "loan-3" });
  assert.equal(calculateFinancialHealth(data, now).parts[2].score, 25);
});

test("debt score requires salary for the current budget month", () => {
  const data = { liabilities: [], transactions: [] };
  let debt = calculateFinancialHealth(data, now).parts[2];
  assert.equal(debt.score, 0);
  assert.match(debt.hint, /Record salary for this month/);
  data.transactions = [
    { transaction_date: "2026-12-01", direction: "credit", transaction_classification: "income", income_category: "bonus", amount: 100 },
    { transaction_date: "2026-11-30", direction: "credit", transaction_classification: "income", income_category: "salary", amount: 100 },
    { transaction_date: "2026-12-13", direction: "credit", transaction_classification: "income", income_category: "salary", amount: 100 },
    { transaction_date: "2026-12-01", direction: "credit", transaction_classification: "income", income_category: "salary", amount: 0 }
  ];
  assert.equal(calculateFinancialHealth(data, now).parts[2].score, 0);
  const salary = { transaction_date: "2026-12-05", direction: "credit", transaction_classification: "income", income_category: "salary", amount: 100 };
  data.transactions.push(salary);
  debt = calculateFinancialHealth(data, now).parts[2];
  assert.equal(debt.score, 25);
  assert.equal(debt.hint, "");
  salary.category = "ignore";
  assert.equal(calculateFinancialHealth(data, now).parts[2].score, 0);
});

test("debt score reports unavailable salary data instead of assuming no salary", () => {
  for (const flag of ["transactionsAvailable", "incomeCategoriesAvailable", "quickTransactionsAvailable"]) {
    const data = { liabilities: [], transactions: [], [flag]: false };
    const debt = calculateFinancialHealth(data, now).parts[2];
    assert.equal(debt.score, null);
    assert.match(debt.hint, /unavailable/);
  }
  const data = { liabilities: [], quickTransactionsAvailable: false, transactions: [
    { transaction_date: "2026-12-05", direction: "credit", transaction_classification: "income", income_category: "salary", amount: 100 }
  ] };
  assert.equal(calculateFinancialHealth(data, now).parts[2].score, 25);
});

test("health scores use the salary budget month without counting a linked entry twice", () => {
  const salary = { id: "q", source: "quick", transaction_date: "2026-11-30", budget_month: "2026-12-01",
    direction: "credit", transaction_type: "income", transaction_classification: "income", quick_category: "salary", amount: 100000 };
  const statement = { id: "s", transaction_date: "2026-11-30", direction: "credit", amount: 100000,
    transaction_classification: "income", income_category: "salary" };
  const emi = { transaction_date: "2026-12-05", direction: "debit", amount: 40000,
    transaction_classification: "emi", liability_id: "loan-1" };
  const data = workspace();
  data.goals[0].linked_assets[0].contribution_value = 300000;
  data.transactions = [salary, emi];
  let health = calculateFinancialHealth(data, now);
  assert.equal(health.parts[0].score, 15);
  assert.equal(health.parts[2].score, 25);
  assert.doesNotMatch(health.parts[2].hint, /income is missing/);

  const linked = { ...salary, statement_transaction_id: "s" };
  const [linkedStatement] = applyLinkedSalaryBudget([statement], [linked]);
  data.transactions = [linked, linkedStatement, emi];
  health = calculateFinancialHealth(data, now);
  assert.equal(health.parts[0].score, 15);
  assert.equal(health.parts[2].score, 25);

  data.transactions = [{ ...salary, budget_month: "2027-01-01" }, emi];
  health = calculateFinancialHealth(data, now);
  assert.equal(health.parts[0].score, null);
  assert.equal(health.parts[2].score, 0);
  assert.match(health.parts[2].hint, /Record salary for this month/);
});

test("future-dated salaries are excluded even when assigned to this month", () => {
  const data = workspace();
  data.transactions = [{ source: "quick", transaction_date: "2026-12-13", budget_month: "2026-12-01",
    direction: "credit", transaction_classification: "income", quick_category: "salary", amount: 100000 }];
  const health = calculateFinancialHealth(data, now);
  assert.equal(health.parts[0].score, null);
  assert.equal(health.parts[2].score, 0);
  assert.match(health.parts[2].hint, /Record salary for this month/);
});

test("reports missing EMI transactions and handles no recorded loans", () => {
  const data = workspace();
  data.transactions = data.transactions.filter((transaction) => transaction.transaction_classification !== "emi");
  let debt = calculateFinancialHealth(data, now).parts[2];
  assert.equal(debt.score, 0);
  assert.match(debt.hint, /This month's EMI payments are missing/);
  data.liabilities = [];
  assert.equal(calculateFinancialHealth(data, now).parts[2].score, 25);
  data.transactionsAvailable = false;
  assert.equal(calculateFinancialHealth(data, now).parts[2].score, null);
  data.liabilities = [{ id: "loan-1", emi_amount: 10000 }];
  debt = calculateFinancialHealth(data, now).parts[2];
  assert.equal(debt.score, null);
  assert.match(debt.hint, /Transactions are unavailable/);
});

test("marks a debt score based on only some liabilities as incomplete", () => {
  const data = workspace();
  data.liabilities[0].name = "Home Loan";
  data.liabilities.push({ id: "loan-2", name: "Car & <Bike> Loan", emi_amount: 20000 },
    { id: "loan-3", name: "Education Loan", emi_amount: 10000 },
    { id: "loan-4", name: "No EMI Loan", emi_amount: 0 });
  const result = calculateFinancialHealth(data, now);
  assert.equal(result.parts[2].score, 6.2);
  assert.match(result.parts[2].hint, /EMI payments are missing or below the recorded amount for: Car & <Bike> Loan, Education Loan/);
  assert.doesNotMatch(result.parts[2].hint, /Home Loan|No EMI Loan/);
  assert.match(renderFinancialHealth(result), /Car &amp; &lt;Bike&gt; Loan, Education Loan/);
  assert.equal(result.incomplete, true);
  data.liabilities.splice(2, 1);
  assert.equal(calculateFinancialHealth(data, now).parts[2].score, 8.3);
});

test("investment and debt scoring do not depend on three months of cashflow", () => {
  const data = workspace();
  data.cashflow.splice(2, 1);
  const result = calculateFinancialHealth(data, now);
  assert.equal(result.parts[0].score, 30);
  assert.equal(result.parts[2].score, 25);
  assert.equal(result.parts[3].score, 25);
  data.cashflow = workspace().cashflow;
  delete data.cashflow[0].source;
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, 25);
  data.cashflow = workspace().cashflow;
  data.cashflow.forEach((period) => { period.income = 0; period.expenses = 0; });
  assert.equal(calculateFinancialHealth(data, now).incomplete, false);
});

test("manual cashflow does not replace transaction data", () => {
  const data = workspace();
  data.cashflow.push(
    { period_start: "2026-08-01", income: 1, expenses: 1, investment_contributions: 0 },
    { period_start: "2026-12-01", income: 1, expenses: 1, investment_contributions: 0 }
  );
  assert.equal(calculateFinancialHealth(data, now).score, 100);
  data.cashflow = data.cashflow.filter((period) => period.period_start !== "2026-10-01");
  assert.equal(calculateFinancialHealth(data, now).incomplete, false);
  data.cashflow = workspace().cashflow;
  data.transactions.find((transaction) => transaction.transaction_date === "2026-12-05"
    && transaction.transaction_classification === "investment").category = "ignore";
  assert.equal(calculateFinancialHealth(data, now).parts[3].score, 16.6);
});

test("compares only the previous calendar month and handles nonpositive net worth", () => {
  const snapshots = [{ period_start: "2026-11-01", net_worth: 100 }];
  assert.equal(netWorthChange(104.8, snapshots, now).toFixed(1), "4.8");
  assert.equal(netWorthChange(97.7, snapshots, now).toFixed(1), "-2.3");
  assert.equal(netWorthChange(100, snapshots, now), 0);
  assert.equal(netWorthChange(100, [{ period_start: "2026-10-01", net_worth: 80 }], now), null);
  assert.equal(netWorthChange(100, [{ period_start: "2026-11-01", net_worth: 0 }], now), null);
  assert.equal(netWorthChange(100, [{ period_start: "2026-11-01", net_worth: -80 }], now), null);
});

test("shows simple category scores and missing-data explanations", () => {
  const data = workspace();
  data.cashflow = [data.cashflow[3]];
  data.transactions = [];
  data.accounts = [];
  data.protectionPolicies = data.protectionPolicies.filter((policy) => policy.category !== "life_insurance");
  const health = calculateFinancialHealth(data, now);
  const card = renderFinancialHealth(health);
  assert.equal(health.score, 18);
  assert.match(card, /0 \/ 30/);
  assert.match(card, /At least 1 month of salary in transactions is required/);
  assert.match(card, /18 \/ 20/);
  assert.match(card, /Missing: Life insurance/);
  assert.match(card, /Record salary for this month/);
  assert.match(card, /installment due 2026-12-05 is 0% funded/);
  assert.match(card, /18 \/ 100/);
  assert.match(card, /Based on available data/);
  assert.doesNotMatch(card, /Need a positive 3-month average|health-note-error/);
  assert.doesNotMatch(card, /72 \/ 100/);
});

test("shows all calculated scores without unlocking income", () => {
  lockIncome();
  const health = calculateFinancialHealth(workspace(), now);
  const card = renderFinancialHealth(health);
  assert.match(card, /100 \/ 100/);
  assert.match(card, /30 \/ 30/);
  assert.match(card, /20 \/ 20/);
  assert.match(card, /Debt management<\/span><div class="health-score-result"><strong class="health-score--dark-green">25 \/ 25/);
  assert.match(card, /Emergency fund/);
  assert.match(card, /Insurance protection/);
  assert.match(card, /Debt management/);
  assert.match(card, /Investment discipline/);
  assert.doesNotMatch(card, /Locked|data-action="income-privacy"|data-action="health-score-privacy"|Sample data/);
  const low = workspace();
  low.goals[0].linked_assets[0].contribution_value = 50000;
  assert.match(renderFinancialHealth(calculateFinancialHealth(low, now)), /class="health-score--dark-red">2.5 \/ 30/);
  const html = renderDashboard({ demo: false, data: workspace() });
  assert.match(html, /Financial Health Score/);
  assert.ok(html.indexOf("Financial Health Score") < html.indexOf("Planned vs Uncommitted Wealth"));
  assert.doesNotMatch(html, /financial-health-form|Financial health settings/);
});

test("compact health card renders correct status and description for score boundaries", () => {
  const cases = [
    [null, "No data", "Complete your financial profile"],
    [29, "Needs attention", "Let&#39;s work on improving"],
    [49, "On track", "You&#39;re making progress"],
    [69, "Good progress", "You&#39;re on the right track"],
    [100, "Excellent", "Great job"]
  ];
  for (const [score, expectedStatus, expectedDescription] of cases) {
    const html = renderCompactHealthCard({ score, parts: [] });
    assert.match(html, new RegExp(`<div class="health-status-title[^"]*">${expectedStatus}</div>`), `score ${score} status`);
    assert.match(html, new RegExp(expectedDescription), `score ${score} description`);
  }
});

test("compact health card applies correct color class to progress ring and status", () => {
  const cases = [
    [0, "dark-red"], [29, "red"], [49, "yellow"], [69, "light-green"], [100, "dark-green"]
  ];
  for (const [score, expectedColor] of cases) {
    const html = renderCompactHealthCard({ score, parts: [] });
    assert.match(html, new RegExp(`health-score-compact[^>]*health-score--${expectedColor}`), `progress ring color for score ${score}`);
    assert.match(html, new RegExp(`health-status-title[^>]*health-score--${expectedColor}`), `status text color for score ${score}`);
  }
});

test("compact health card displays dynamic percentage in circular progress", () => {
  const html = renderCompactHealthCard({ score: 72, parts: [] });
  assert.match(html, /--health-percent:72%/);
  const noScore = renderCompactHealthCard({ score: null, parts: [] });
  assert.match(noScore, /--health-percent:0%/);
});

test("compact health card uses health-guide page link in demo mode and health-guide in production", () => {
  const demoHtml = renderCompactHealthCard({ score: 72, parts: [] }, { demo: true });
  assert.match(demoHtml, /class="illustrative-label"/);
  const prodHtml = renderCompactHealthCard({ score: 72, parts: [] }, { demo: false });
  assert.doesNotMatch(prodHtml, /class="illustrative-label"/);
  assert.match(prodHtml, /data-page="health-guide"/);
});

test("compact health card includes View breakdown link to navigate to health guide", () => {
  const html = renderCompactHealthCard({ score: 72, parts: [] });
  assert.match(html, /data-page="health-guide">View breakdown →/);
});

test("getHealthStatus returns consistent status and description pairs", () => {
  const noData = getHealthStatus(null);
  assert.equal(noData.status, "No data");
  assert.match(noData.description, /Complete your financial profile/);
  
  const needsAttention = getHealthStatus(25);
  assert.equal(needsAttention.status, "Needs attention");
  assert.match(needsAttention.description, /improving your financial health/);
  
  const onTrack = getHealthStatus(45);
  assert.equal(onTrack.status, "On track");
  assert.match(onTrack.description, /making progress/);
  
  const goodProgress = getHealthStatus(65);
  assert.equal(goodProgress.status, "Good progress");
  assert.match(goodProgress.description, /right track towards your financial goals/);
  
  const excellent = getHealthStatus(85);
  assert.equal(excellent.status, "Excellent");
  assert.match(excellent.description, /maintaining strong financial health/);
});

