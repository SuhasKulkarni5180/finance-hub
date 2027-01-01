export const quickCategories = {
  expense: [["rent", "Rent"], ["groceries", "Groceries"], ["personal_expenses", "Personal Expense"], ["fuel", "Fuel"],
    ["car_maintenance", "Car Maintenance and Services"], ["eating_out", "Eating Out"],
    ["entertainment", "Entertainment"], ["insurance", "Insurance"], ["medical", "Medical"],
    ["education", "Education"], ["utilities", "Utilities"], ["travel", "Travel"]],
  investment: [["sip", "SIP"], ["mutual_fund", "Mutual Fund"], ["stock", "Stock"], ["ppf", "PPF"], ["epf", "EPF"],
    ["nps", "NPS"], ["fd", "FD"], ["rd", "RD"], ["gold", "Gold"]],
  protection: [["health_insurance", "Health Insurance"], ["term_insurance", "Term Insurance"],
    ["vehicle_insurance", "Vehicle Insurance"], ["home_insurance", "Home Insurance"],
    ["personal_accident_insurance", "Personal Accident Insurance"]],
  liability: [["home_loan", "Home Loan"], ["vehicle_loan", "Vehicle Loan"], ["personal_loan", "Personal Loan"],
    ["education_loan", "Education Loan"], ["credit_card_emi", "Credit Card EMI"], ["mobile_emi", "Mobile EMI"]],
  income: [["salary", "Salary"], ["bonus", "Bonus"], ["incentive", "Incentive"],
    ["interest_income", "Interest Income"], ["rental_income", "Rental Income"], ["other_income", "Other Income"]]
};

export const quickSubcategories = {
  "expense:fuel": [["petrol", "Petrol"], ["diesel", "Diesel"], ["electric", "Electric"]],
  "protection:vehicle_insurance": [["car", "Car"], ["bike", "Bike"]]
};

export function eligibleBrokerHoldings(goalId, category, goals = [], holdings = []) {
  const goal = goals.find((item) => item.id === goalId && item.status === "active");
  if (!goal) return [];
  const type = category === "stock" ? "equity" : ["mutual_fund", "sip"].includes(category) ? "mutual_fund" : null;
  if (!type) return [];
  const ids = new Set((goal.linked_assets || []).map((asset) => asset.investment_holding_id).filter(Boolean));
  return holdings.filter((holding) => ids.has(holding.id) && holding.holding_type === type
    && ["zerodha", "zerodha_coin"].includes(holding.source));
}

export function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function nextBudgetMonth(date) {
  if (!validDate(date)) throw new Error("Choose a valid transaction date.");
  const [year, month] = date.split("-").map(Number);
  const next = new Date(Date.UTC(year, month, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`;
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
  if (value.startsWith("0000-")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function buildQuickTransaction(input) {
  const amountText = String(input.amount || "").trim();
  const amount = Number(amountText);
  if (!/^\d+(?:\.\d{1,2})?$/.test(amountText) || !(amount > 0) || !Number.isSafeInteger(Math.round(amount * 100))) {
    throw new Error("Enter a valid positive amount with at most two decimal places.");
  }
  if (!validDate(input.transaction_date)) throw new Error("Choose a valid transaction date.");
  if (!quickCategories[input.transaction_type]?.some(([value]) => value === input.category)) {
    throw new Error("Choose a valid transaction type and category.");
  }
  const subcategory = input.subcategory || null;
  if (subcategory && !quickSubcategories[`${input.transaction_type}:${input.category}`]?.some(([value]) => value === subcategory)) {
    throw new Error("Choose a valid subcategory.");
  }
  const note = String(input.note || "").trim();
  if (!note) throw new Error("Enter a note for the transaction.");
  if (note.length > 500) throw new Error("Notes must be at most 500 characters.");
  const salary = input.transaction_type === "income" && input.category === "salary";
  const budgetMonth = salary ? `${input.budget_month || ""}-01` : null;
  if (salary && !validDate(budgetMonth)) throw new Error("Choose a valid salary budget month.");
  if (input.transaction_type === "investment" && !String(input.goal_id || "").trim()) {
    throw new Error("Choose a goal for the investment.");
  }
  if (input.goal_id && input.transaction_type !== "investment") throw new Error("Goals can only be linked to investments.");
  return {
    amount, transaction_date: input.transaction_date, transaction_type: input.transaction_type,
    category: input.category, subcategory, note,
    goal_id: input.goal_id || null, budget_month: budgetMonth
  };
}

export function asQuickTransaction(record) {
  const label = quickCategories[record.transaction_type]?.find(([value]) => value === record.category)?.[1];
  if (!label) throw new Error("A saved quick transaction has an invalid category.");
  return {
    ...record, source: "quick", quick_category: record.category, account_label: "Quick Add", description: label,
    direction: record.transaction_type === "income" ? "credit" : "debit",
    transaction_classification: record.transaction_type === "liability" ? "emi" : record.transaction_type,
    protection_category: record.transaction_type === "protection" ? record.category : null,
    income_category: record.transaction_type === "income" ? record.category : null,
    category: record.transaction_type === "expense" ? record.category : null
  };
}
