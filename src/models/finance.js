export const expenseCategories = [
  { value: "rent", label: "Rent" },
  { value: "groceries", label: "Groceries" },
  { value: "personal_expenses", label: "Personal Expenses" },
  { value: "fuel", label: "Fuel" },
  { value: "car_maintenance", label: "Car Maintenance and Services" },
  { value: "entertainment", label: "Entertainment" },
  { value: "eating_out", label: "Eating Out" },
  { value: "trips", label: "Trips" }
];

export const irrelevantCategories = [
  { value: "ignore", label: "Irrelevant" }
];

export const protectionCategories = [
  { value: "health_insurance", label: "Health Insurance" },
  { value: "term_insurance", label: "Term Insurance" },
  { value: "life_insurance", label: "Life Insurance" },
  { value: "corporate_health_insurance", label: "Corporate Health Insurance" },
  { value: "car_insurance", label: "Car Insurance" },
  { value: "bike_insurance", label: "Bike Insurance" }
];

export const insuranceTypes = [
  { value: "health_insurance", label: "Personal Health Insurance" },
  { value: "corporate_health_insurance", label: "Corporate Health Insurance" },
  { value: "family_floater_health_insurance", label: "Family Floater Health Insurance" },
  { value: "senior_citizen_health_insurance", label: "Senior Citizen Health Insurance" },
  { value: "critical_illness_insurance", label: "Critical Illness Insurance" },
  { value: "personal_accident_insurance", label: "Personal Accident Insurance" },
  { value: "disability_insurance", label: "Disability Insurance" },
  { value: "term_insurance", label: "Personal Term Insurance" },
  { value: "corporate_term_insurance", label: "Corporate Term Insurance" },
  { value: "life_insurance", label: "Personal Life Insurance" },
  { value: "corporate_life_insurance", label: "Corporate Life Insurance" },
  { value: "endowment_insurance", label: "Endowment Insurance" },
  { value: "money_back_insurance", label: "Money-Back Insurance" },
  { value: "whole_life_insurance", label: "Whole Life Insurance" },
  { value: "ulip_insurance", label: "Unit-Linked Insurance (ULIP)" },
  { value: "annuity_insurance", label: "Annuity / Pension Insurance" },
  { value: "car_insurance", label: "Car Insurance" },
  { value: "bike_insurance", label: "Two-Wheeler Insurance" },
  { value: "other_motor_insurance", label: "Other Motor Insurance" },
  { value: "travel_insurance", label: "Travel Insurance" },
  { value: "home_insurance", label: "Home Insurance" },
  { value: "property_insurance", label: "Property Insurance" },
  { value: "crop_insurance", label: "Crop Insurance" },
  { value: "livestock_insurance", label: "Livestock Insurance" },
  { value: "pet_insurance", label: "Pet Insurance" },
  { value: "cyber_insurance", label: "Cyber Insurance" },
  { value: "other_insurance", label: "Other Insurance" }
];

const insuranceTypeValues = new Set(insuranceTypes.map(({ value }) => value));

export function isInsuranceType(value) {
  return insuranceTypeValues.has(value);
}

export function getPolicyInsuranceType(policy) {
  return policy.insurance_type || policy.category;
}

export function isHealthInsuranceType(type) {
  return ["health_insurance", "corporate_health_insurance", "family_floater_health_insurance", "senior_citizen_health_insurance"].includes(type);
}

export function isTermInsuranceType(type) {
  return ["term_insurance", "corporate_term_insurance"].includes(type);
}

export function isLifeInsuranceType(type) {
  return ["life_insurance", "corporate_life_insurance", "endowment_insurance", "money_back_insurance", "whole_life_insurance", "ulip_insurance", "annuity_insurance"].includes(type);
}

export function isMotorInsuranceType(type) {
  return ["car_insurance", "bike_insurance", "other_motor_insurance"].includes(type);
}

export function insuranceTypeCoverageCategory(type) {
  if (type === "bike_insurance") return "bike_insurance";
  if (isMotorInsuranceType(type)) return "car_insurance";
  if (isTermInsuranceType(type)) return "term_insurance";
  if (isLifeInsuranceType(type)) return "life_insurance";
  return type === "corporate_health_insurance" ? type : "health_insurance";
}

export const incomeCategories = [
  { value: "salary", label: "Salary" },
  { value: "bonus", label: "Bonus" },
  { value: "savings_account_interest", label: "Interest (Savings Account)" },
  { value: "fd_interest", label: "FD Interest" },
  { value: "rd_interest", label: "RD Interest" },
  { value: "dividends", label: "Dividends" },
  { value: "mutual_fund_payouts", label: "Mutual Fund Payouts" },
  { value: "business_income", label: "Business Income" },
  { value: "rental_income", label: "Rental Income" },
  { value: "gift_received", label: "Gift Received" },
  { value: "family_transfer", label: "Family Transfer" },
  { value: "refund_received", label: "Refund Received" },
  { value: "epf_withdrawal", label: "EPF Withdrawal" },
  { value: "tax_refund", label: "Tax Refund" }
];

const protectionCategoryValues = new Set(protectionCategories.map(({ value }) => value));
const incomeCategoryValues = new Set(incomeCategories.map(({ value }) => value));

export function isProtectionCategory(value) {
  return protectionCategoryValues.has(value);
}

export function isIncomeCategory(value) {
  return incomeCategoryValues.has(value);
}

export function isIgnoredTransaction(transaction) {
  return transaction.category === "ignore" || (transaction.source === "quick" && Boolean(transaction.statement_transaction_id));
}

export function isLiabilityPayment(transaction) {
  return Boolean(transaction.liability_id || (transaction.source === "quick" && transaction.transaction_type === "liability"));
}

export function isInvestmentContribution(transaction) {
  return Boolean(
    (transaction.source === "quick" && transaction.transaction_type === "investment")
    || transaction.investment_account_id
    || transaction.investment_holding_id
    || transaction.investment_retirement_account_id
  );
}

export function getInvestmentAssetRecords({ accounts = [], holdings = [] }) {
  return [
    ...accounts.filter((account) => account.balance_type === "asset"
      && ["rd", "fd"].includes(account.account_type))
      .map((record) => ({ type: record.account_type, record, recordKind: "account" })),
    ...holdings.map((record) => ({
      type: record.holding_type === "mutual_fund" ? "mutual_fund" : "stocks",
      record,
      recordKind: "holding"
    }))
  ];
}

export function getLiquidAssetRecords({ accounts = [] }) {
  return accounts.filter((account) => account.balance_type === "asset"
    && ["bank", "savings_account", "current_account"].includes(account.account_type))
    .map((record) => ({ type: record.account_type, record, recordKind: "account" }));
}

export function summarizeTransactions(transactions = []) {
  return transactions.reduce((summary, transaction) => {
    const amount = Number(transaction.amount) || 0;
    if (isIgnoredTransaction(transaction)) return summary;

    if (transaction.direction === "credit") {
      summary.income += amount;
    } else if (transaction.direction === "debit") {
      summary.cashOutflow += amount;
      if (isLiabilityPayment(transaction)) summary.loanPayments += amount;
      else if (isInvestmentContribution(transaction)) summary.investmentContributions += amount;
      else if (transaction.protection_category) summary.protectionPremiums += amount;
      else if (transaction.category) summary.expenses += amount;
    }
    return summary;
  }, { income: 0, expenses: 0, loanPayments: 0, investmentContributions: 0, protectionPremiums: 0, cashOutflow: 0 });
}

export function transactionCashflowMonth(transaction) {
  const month = String(transaction.budget_month || transaction.transaction_date || "").slice(0, 7);
  return /^\d{4}-\d{2}$/.test(month) ? month : null;
}

export function salaryForMonth(transactions, month, throughDate = null) {
  const linkedSalaries = new Set(transactions.filter((transaction) => transaction.source === "quick"
    && transaction.quick_category === "salary" && transaction.statement_transaction_id)
    .map((transaction) => transaction.statement_transaction_id));
  const salaryEntries = transactions.filter((transaction) => {
    const date = String(transaction.transaction_date || "");
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && (!throughDate || date <= throughDate)
      && transactionCashflowMonth(transaction) === month && !isIgnoredTransaction(transaction);
  });
  return salaryEntries.reduce((total, transaction) => {
    const amount = Number(transaction.amount);
    if (transaction.direction !== "credit" || (transaction.transaction_classification
      && transaction.transaction_classification !== "income") || !Number.isFinite(amount) || amount <= 0) return total;
    return transaction.income_category === "salary" || transaction.quick_category === "salary" || linkedSalaries.has(transaction.id)
      ? total + amount : total;
  }, 0);
}

export function calculateMonthlySalaryBalance(transactions, month) {
  const salary = salaryForMonth(transactions, month);
  const monthlyTransactions = transactions.filter((transaction) => transactionCashflowMonth(transaction) === month);
  const outflows = summarizeTransactions(monthlyTransactions).cashOutflow;
  return { salary, outflows, pending: salary ? salary - outflows : null };
}

export function calculateSalaryReserve(transactions, month, today) {
  if (!today) return null;
  const salary = salaryForMonth(transactions, month, today);
  if (!salary) return null;
  const outflows = transactions.filter((transaction) => String(transaction.transaction_date || "").slice(0, 7) === month);
  const spent = summarizeTransactions(outflows).cashOutflow;
  const salaryPaise = Math.round(salary * 100);
  const spentPaise = Math.round(spent * 100);
  return {
    reserve: salary * 0.1,
    remaining: Math.max(0, salary * 0.9 - spent),
    spent,
    status: spentPaise * 10 >= salaryPaise * 9 ? "danger" : spentPaise * 10 >= salaryPaise * 8 ? "warning" : "safe"
  };
}

export function buildMonthlyCashflow(transactions = [], savedCashflow = []) {
  const savedByMonth = new Map(savedCashflow.map((period) => {
    const income = Number(period.income) || 0;
    const expenses = Number(period.expenses) || 0;
    const loanPayments = Number(period.loan_payments) || 0;
    const investmentContributions = Number(period.investment_contributions) || 0;
    const protectionPremiums = Number(period.protection_premiums) || 0;
    return [String(period.period_start).slice(0, 7), {
      ...period,
      income,
      expenses,
      loan_payments: loanPayments,
      investment_contributions: investmentContributions,
      protection_premiums: protectionPremiums,
      net_cashflow: income - expenses - loanPayments - investmentContributions - protectionPremiums
    }];
  }));
  const transactionsByMonth = new Map();

  for (const transaction of transactions) {
    if (transaction.source === "quick" && transaction.statement_transaction_id) continue;
    const month = transactionCashflowMonth(transaction);
    if (!month) continue;
    const list = transactionsByMonth.get(month) || [];
    list.push(transaction);
    transactionsByMonth.set(month, list);
  }

  for (const [month, monthTransactions] of transactionsByMonth) {
    const summary = summarizeTransactions(monthTransactions);
    savedByMonth.set(month, {
      period_start: `${month}-01`,
      income: summary.income,
      expenses: summary.expenses,
      loan_payments: summary.loanPayments,
      investment_contributions: summary.investmentContributions,
      protection_premiums: summary.protectionPremiums,
      net_cashflow: summary.income - summary.cashOutflow,
      source: "transactions"
    });
  }

  return [...savedByMonth.values()].sort((left, right) => (
    String(right.period_start).localeCompare(String(left.period_start))
  ));
}

export function isBankAssetAccount(account) {
  return account.balance_type === "asset"
    && ["bank", "savings_account", "current_account"].includes(account.account_type);
}

export function isNetWorthAssetAccount(account) {
  return account.balance_type === "asset"
    && account.account_type !== "brokerage"
    && !["epf", "nps"].includes(account.account_type);
}

export function holdingValues(holding) {
  const units = Number(holding.quantity) || 0;
  const pending = Number(holding.pending_estimate) || 0;
  const cost = units * (Number(holding.average_price) || 0) + pending;
  const value = units * (Number(holding.current_price ?? holding.average_price) || 0) + pending;
  return { units, cost, value, pnl: value - cost, pending };
}

export function calculateNetWorth({ accounts = [], holdings = [], retirementAccounts = [], liabilities = [] }) {
  const assetAccounts = accounts.filter(isNetWorthAssetAccount);
  const accountAssets = assetAccounts.reduce((sum, account) => sum + (Number(account.balance) || 0), 0);
  const holdingAssets = holdings.reduce((sum, holding) => sum + holdingValues(holding).value, 0);
  const retirementAssets = retirementAccounts.reduce((sum, account) => sum + (Number(account.balance) || 0), 0);
  const totalAssets = Number((accountAssets + holdingAssets + retirementAssets).toFixed(2));
  const totalLiabilities = Number(liabilities.reduce(
    (sum, liability) => sum + (Number(liability.outstanding_principal) || 0),
    0
  ).toFixed(2));
  return {
    totalAssets,
    totalLiabilities,
    netWorth: Number((totalAssets - totalLiabilities).toFixed(2))
  };
}

export function getNetWorthTrend(snapshots = []) {
  const sorted = [...snapshots].sort((left, right) => (
    String(left.period_start).localeCompare(String(right.period_start))
  ));
  return sorted.map((snapshot, index) => {
    const previous = sorted[index - 1];
    const currentMonth = String(snapshot.period_start).slice(0, 7);
    const previousMonth = previous ? String(previous.period_start).slice(0, 7) : "";
    const currentIndex = monthIndex(currentMonth);
    const previousIndex = monthIndex(previousMonth);
    const consecutive = Boolean(previous) && currentIndex - previousIndex === 1;
    return {
      ...snapshot,
      change_from_previous_month: consecutive
        ? Number(snapshot.net_worth) - Number(previous.net_worth)
        : null
    };
  });
}

function monthIndex(month) {
  const [year, value] = String(month || "").split("-").map(Number);
  return year * 12 + value - 1;
}

export const premiumFrequencies = [
  { value: "monthly", label: "Monthly", multiplier: 12 },
  { value: "quarterly", label: "Quarterly", multiplier: 4 },
  { value: "half_yearly", label: "Half-Yearly", multiplier: 2 },
  { value: "yearly", label: "Yearly", multiplier: 1 },
  { value: "one_time", label: "One Time", multiplier: 1 }
];

export const vehicleCoverageTypes = [
  { value: "third_party", label: "Third Party" },
  { value: "own_damage", label: "Own Damage" },
  { value: "comprehensive", label: "Comprehensive" }
];

export function isVehicleProtection(category) {
  return category === "car_insurance" || category === "bike_insurance";
}

export function annualPremiumCommitment(amount, frequency) {
  const frequencyOption = premiumFrequencies.find((option) => option.value === frequency);
  if (!frequencyOption || amount === null || amount === undefined || amount === "") return null;
  const premium = Number(amount);
  if (!Number.isFinite(premium) || premium < 0) return null;
  return Math.round(premium * 100) * frequencyOption.multiplier / 100;
}

export function buildProtectionPolicyRecord(values, existing = null) {
  const category = String(values.get("category") || "");
  const insuranceType = String(values.has("insurance_type") ? values.get("insurance_type") || "" : existing?.insurance_type || "");
  const frequency = String(values.get("premium_frequency") || "");
  const vehicle = isVehicleProtection(category);
  const vehicleType = vehicle ? String(values.get("vehicle_coverage_type") || "") : "";
  const premiumAmount = String(values.get("premium_amount") || "");
  const coverageAmount = String(values.get("coverage_amount") || "");
  const idv = String(values.get("insured_declared_value") || "");
  const provider = String(values.get("provider") || "").trim();
  if (!protectionCategories.some(({ value }) => value === category) || !provider) throw new Error("Choose a policy category and enter a provider.");
  if (insuranceType && !isInsuranceType(insuranceType)) throw new Error("Choose a valid insurance type.");
  const legacyFrequency = existing && !existing.premium_frequency && !frequency;
  if ((!legacyFrequency && !premiumFrequencies.some(({ value }) => value === frequency))
    || (frequency && annualPremiumCommitment(premiumAmount, frequency) === null)
    || premiumAmount === "" || !Number.isFinite(Number(premiumAmount)) || Number(premiumAmount) < 0) {
    throw new Error("Enter a valid premium amount and choose its frequency.");
  }
  const legacyVehicle = existing && existing.category === category && !existing.vehicle_coverage_type && !vehicleType;
  if (vehicle && !legacyVehicle && !vehicleCoverageTypes.some(({ value }) => value === vehicleType)) throw new Error("Choose the vehicle coverage type.");
  const validAmount = (value) => value !== "" && Number.isFinite(Number(value)) && Number(value) >= 0;
  if (!vehicle && !validAmount(coverageAmount)) throw new Error("Enter a valid coverage amount.");
  const requiresIdv = vehicle && ["own_damage", "comprehensive"].includes(vehicleType);
  if (requiresIdv && !validAmount(idv)) throw new Error("Enter a valid insured declared value (IDV).");
  return {
    category,
    ...(insuranceType || existing?.insurance_type ? { insurance_type: insuranceType || null } : {}),
    provider,
    premium_amount: Number(premiumAmount),
    premium_frequency: frequency || null,
    coverage_amount: vehicle ? existing?.coverage_amount ?? null : Number(coverageAmount),
    vehicle_coverage_type: vehicleType || null,
    insured_declared_value: vehicle ? requiresIdv ? Number(idv) : existing?.insured_declared_value ?? null : null,
    policy_number: String(values.get("policy_number") || "").trim() || null,
    renewal_date: String(values.get("renewal_date") || "") || null,
    nominee: String(values.get("nominee") || "").trim() || null
  };
}

export function summarizeProtectionPolicies(policies = [], now = new Date()) {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const lastUpcomingDay = today + 30 * 24 * 60 * 60 * 1000;
  const summary = {
    policyCount: 0,
    totalAnnualPremium: 0,
    knownPremiumCount: 0,
    unknownPremiumCount: 0,
    totalHealthCoverage: 0,
    totalLifeCoverage: 0,
    unknownVehicleCoverageCount: 0,
    upcomingRenewals: [],
    overdueRenewals: []
  };
  for (const policy of policies) {
    summary.policyCount += 1;
    const annualPremium = annualPremiumCommitment(policy.premium_amount, policy.premium_frequency);
    if (annualPremium === null) summary.unknownPremiumCount += 1;
    else {
      summary.knownPremiumCount += 1;
      summary.totalAnnualPremium = Math.round((summary.totalAnnualPremium + annualPremium) * 100) / 100;
    }
    const type = getPolicyInsuranceType(policy);
    if (isHealthInsuranceType(type)) {
      summary.totalHealthCoverage += Number(policy.coverage_amount) || 0;
    } else if (isTermInsuranceType(type) || isLifeInsuranceType(type)) {
      summary.totalLifeCoverage += Number(policy.coverage_amount) || 0;
    } else if (isVehicleProtection(policy.category) && !vehicleCoverageTypes.some(({ value }) => value === policy.vehicle_coverage_type)) {
      summary.unknownVehicleCoverageCount += 1;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(policy.renewal_date || "")) {
      const date = Date.parse(`${policy.renewal_date}T00:00:00Z`);
      if (Number.isFinite(date) && date < today) summary.overdueRenewals.push(policy);
      else if (Number.isFinite(date) && date <= lastUpcomingDay) summary.upcomingRenewals.push(policy);
    }
  }
  const byRenewalDate = (left, right) => left.renewal_date.localeCompare(right.renewal_date);
  summary.upcomingRenewals.sort(byRenewalDate);
  summary.overdueRenewals.sort(byRenewalDate);
  return summary;
}
