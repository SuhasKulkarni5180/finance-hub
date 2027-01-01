import { getInvestmentAssetRecords, getPolicyInsuranceType, isBankAssetAccount, isHealthInsuranceType, isIgnoredTransaction, isLiabilityPayment, isLifeInsuranceType, isMotorInsuranceType, isTermInsuranceType, salaryForMonth, transactionCashflowMonth } from "./finance.js";
import { getEmergencyFund, isGoalAchieved } from "./goals.js";

function monthKey(date, offset = 0) {
  const month = new Date(date.getFullYear(), date.getMonth() + offset, 1);
  return `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}`;
}

function dateKey(date) {
  return `${monthKey(date)}-${String(date.getDate()).padStart(2, "0")}`;
}

function validAmount(value) {
  if (value === null || value === undefined || value === "") return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

export function emergencySalaryBasis(data, now = new Date()) {
  const available = data.transactionsAvailable !== false
    && data.incomeCategoriesAvailable !== false && data.quickTransactionsAvailable !== false;
  if (!available) return { available, months: [], average: null, target: null };
  const transactions = data.transactions || [];
  const today = dateKey(now);
  const currentMonth = monthKey(now);
  const months = [...new Set(transactions.map(transactionCashflowMonth)
    .filter((month) => month && month <= currentMonth))].sort().reverse();
  const recorded = [];
  for (const month of months) {
    const salary = salaryForMonth(transactions, month, today);
    if (salary > 0) recorded.push({ month, paise: Math.round(salary * 100) });
    if (recorded.length === 3) break;
  }
  if (!recorded.length) return { available, months: [], average: null, target: null };
  const totalPaise = recorded.reduce((sum, entry) => sum + entry.paise, 0);
  return {
    available,
    months: recorded.map((entry) => entry.month),
    average: totalPaise / recorded.length / 100,
    target: totalPaise * (6 / recorded.length) / 100
  };
}

export function netWorthChange(current, snapshots = [], now = new Date()) {
  const previous = snapshots.find((item) => String(item.period_start).slice(0, 7) === monthKey(now, -1));
  const previousValue = previous && Number(previous.net_worth);
  if (!previous || !Number.isFinite(previousValue) || previousValue <= 0 || !Number.isFinite(current)) return null;
  return (current - previousValue) / previousValue * 100;
}

function investmentDiscipline(data, now) {
  const investments = [
    ...getInvestmentAssetRecords(data),
    ...(data.accounts || []).filter(isBankAssetAccount).map((record) => ({ record, recordKind: "account" })),
    ...(data.retirementAccounts || []).map((record) => ({ record, recordKind: "retirement" }))
  ];
  const transactions = data.transactions || [];
  const today = dateKey(now);
  const month = monthKey(now);
  const investmentDebit = (transaction) => {
    const date = String(transaction.transaction_date || "");
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today
      && transaction.direction === "debit" && !isIgnoredTransaction(transaction)
      && (!transaction.transaction_classification || transaction.transaction_classification === "investment")
      && validAmount(transaction.amount) > 0;
  };
  const quickGoalIds = new Set(transactions.filter((transaction) => transaction.source === "quick"
    && transaction.transaction_type === "investment" && transaction.goal_id && investmentDebit(transaction))
    .map((transaction) => transaction.goal_id));
  const assigned = (data.goals || []).filter((goal) => goal.status === "active").map((goal) => ({
    goal,
    investments: investments.filter(({ record, recordKind }) => {
      const field = recordKind === "account" ? "financial_account_id"
        : recordKind === "holding" ? "investment_holding_id" : "retirement_account_id";
      return record.id && (goal.linked_assets || []).some((asset) => asset[field] === record.id);
    })
  })).filter(({ goal, investments: linked }) => linked.length || (goal.id && quickGoalIds.has(goal.id)));
  if (!assigned.length) {
    if (data.transactionsAvailable === false || data.quickTransactionsAvailable === false) {
      return { score: null, hint: "Investment transaction data is unavailable." };
    }
    return { score: 0, hint: investments.length ? "Assign an investment to an active goal." : "No goal-linked investments found." };
  }
  if (assigned.some(({ goal }) => (
    !(validAmount(goal.target_amount) > 0) || validAmount(goal.current_amount) === null
  ))) return { score: null, hint: "Check the target and current value of your investment goals." };

  const pending = assigned.filter(({ goal }) => !isGoalAchieved(goal));
  if (!pending.length) return { score: 25, hint: "" };
  const requires = (kind) => pending.some(({ investments: linked }) => linked.some(({ recordKind }) => recordKind === kind));
  if (data.transactionsAvailable === false || data.quickTransactionsAvailable === false
    || (requires("account") && data.investmentContributionsAvailable === false)
    || (requires("holding") && data.investmentHoldingsAvailable === false)
    || (requires("retirement") && data.investmentRetirementAvailable === false)) {
    return { score: null, hint: "Investment transaction links are unavailable." };
  }

  const missing = pending.filter(({ goal, investments: linked }) => !transactions.some((transaction) => {
    if (!investmentDebit(transaction) || String(transaction.transaction_date).slice(0, 7) !== month) return false;
    if (transaction.source === "quick") return transaction.transaction_type === "investment"
      && Boolean(goal.id) && transaction.goal_id === goal.id;
    return linked.some(({ record, recordKind }) => {
      const field = recordKind === "account" ? "investment_account_id"
        : recordKind === "holding" ? "investment_holding_id" : "investment_retirement_account_id";
      return transaction[field] === record.id;
    });
  }));
  const score = missing.length === 0 ? 25 : missing.length === 1 ? 18 : 0;
  const hint = missing.length
    ? `Missing this month's contribution for goals: ${missing.map(({ goal }) => String(goal.name || "").trim() || "Unnamed goal").join(", ")}.`
    : "";
  return { score, hint };
}

export function calculateFinancialHealth(data, now = new Date()) {
  const { liabilities = [], protectionPolicies = [],
    transactions = [], goals = [] } = data;
  const { amount: emergencyFund, complete: emergencyFundComplete } = getEmergencyFund(goals);
  const today = dateKey(now);
  const month = monthKey(now);
  const salaryBasis = emergencySalaryBasis(data, now);
  const coverage = salaryBasis.average > 0 ? emergencyFund / salaryBasis.average : null;
  const emergency = !emergencyFundComplete ? null : emergencyFund === 0 ? 0
    : coverage === null ? null : emergencyFund >= salaryBasis.target ? 30 : coverage < 1 ? 0 : coverage < 3 ? 10 : 20;
  let emergencyHint = !emergencyFundComplete ? "Check the emergency goal's linked asset values."
    : !salaryBasis.available ? "Salary transaction data is unavailable."
    : salaryBasis.average === null ? "At least 1 month of salary in transactions is required for calculation."
    : emergencyFund === 0 ? "No funds allocated to an emergency goal."
    : emergency < 30 ? "Increase the emergency fund to cover 6 months of average salary." : "";
  if (salaryBasis.average !== null && (salaryBasis.months.length < 3 || salaryBasis.months.includes(month))) {
    const basis = `Based on ${salaryBasis.months.length} recorded month${salaryBasis.months.length === 1 ? "" : "s"} of salary${salaryBasis.months.includes(month) ? "; current month may be incomplete" : ""}.`;
    emergencyHint = emergencyHint ? `${emergencyHint} ${basis}` : basis;
  }

  const monthlyPayments = transactions.filter((transaction) => {
    const date = String(transaction.transaction_date || "");
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && date.slice(0, 7) === month && date <= today
      && transaction.direction === "debit" && !isIgnoredTransaction(transaction)
      && (!transaction.transaction_classification || transaction.transaction_classification === "emi")
      && isLiabilityPayment(transaction) && validAmount(transaction.amount) > 0
      && liabilities.some((liability) => liability.id === transaction.liability_id);
  });
  const expectedPayments = liabilities.filter((liability) => validAmount(liability.emi_amount) > 0
    && (!/^\d{4}-\d{2}-\d{2}$/.test(liability.next_due_date || "") || liability.next_due_date <= today));
  const missingPayments = expectedPayments.filter((liability) => {
    const paidPaise = monthlyPayments.filter((payment) => payment.liability_id === liability.id)
      .reduce((sum, payment) => sum + Math.round(validAmount(payment.amount) * 100), 0);
    return paidPaise < Math.round(validAmount(liability.emi_amount) * 100);
  });
  const salaryRecorded = data.transactionsAvailable !== false && salaryForMonth(transactions, month, today) > 0;
  const salaryDataAvailable = data.transactionsAvailable !== false
    && data.incomeCategoriesAvailable !== false && data.quickTransactionsAvailable !== false;
  const paymentDataAvailable = data.liabilityPaymentsAvailable !== false;
  const debt = data.transactionsAvailable === false ? null : !salaryRecorded ? salaryDataAvailable ? 0 : null
    : !expectedPayments.length ? 25 : !paymentDataAvailable ? null : !missingPayments.length ? 25
    : missingPayments.length === 1 && missingPayments.length < expectedPayments.length ? 10 : 0;
  const debtHint = data.transactionsAvailable === false ? "Transactions are unavailable."
    : !salaryRecorded && !salaryDataAvailable ? "Salary transaction data is unavailable."
    : !salaryRecorded ? "Record salary for this month to calculate the debt management score."
    : !expectedPayments.length ? ""
    : data.liabilityPaymentsAvailable === false ? "EMI transaction classifications are unavailable."
    : missingPayments.length ? `This month's EMI payments are missing or below the recorded amount for: ${missingPayments.map((liability) => String(liability.name || "").trim() || "Unnamed liability").join(", ")}.`
    : "";

  const health = protectionPolicies.some((policy) => isHealthInsuranceType(getPolicyInsuranceType(policy))) ? 8 : 0;
  const term = protectionPolicies.some((policy) => isTermInsuranceType(getPolicyInsuranceType(policy))) ? 8 : 0;
  const life = protectionPolicies.some((policy) => isLifeInsuranceType(getPolicyInsuranceType(policy))) ? 2 : 0;
  const vehicle = protectionPolicies.some((policy) => isMotorInsuranceType(getPolicyInsuranceType(policy))) ? 2 : 0;
  const insuranceItems = [
    { label: "Health insurance", score: health, max: 8 },
    { label: "Term insurance", score: term, max: 8 },
    { label: "Life insurance", score: life, max: 2 },
    { label: "Vehicle insurance", score: vehicle, max: 2 }
  ];
  const insurance = insuranceItems.reduce((sum, item) => sum + item.score, 0);
  const missingInsurance = insuranceItems.filter((item) => item.score === 0).map((item) => item.label);
  const insuranceHint = missingInsurance.length ? `Missing: ${missingInsurance.join(", ")}.` : "";

  const investment = investmentDiscipline(data, now);
  const parts = [
    { label: "Emergency fund", score: emergency, max: 30, hint: emergencyHint, detail: "Emergency goal funds divided by average monthly salary from up to 3 recorded salary months." },
    { label: "Insurance protection", score: insurance, max: 20, hint: insuranceHint, detail: "Points for recorded health, term, life and vehicle insurance policies." },
    { label: "Debt management", score: debt, max: 25, hint: debtHint, detail: "Requires this month's salary; compares recorded EMI payments through today with each due liability's EMI amount." },
    { label: "Investment discipline", score: investment.score, max: 25, hint: investment.hint, detail: "Current month's investment contributions through today for active, under-target goals." }
  ];
  const score = parts.reduce((sum, part) => sum + (part.score ?? 0), 0);
  return { score, parts, insuranceItems, incomplete: parts.some((part) => part.score === null) || missingPayments.length > 0 };
}
