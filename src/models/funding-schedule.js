import { isIgnoredTransaction } from "./finance.js";
import { isGoalAchieved } from "./goals.js";

export const fundingFrequencies = [["monthly", "Monthly"], ["quarterly", "Quarterly"], ["yearly", "Yearly"], ["flexible", "Flexible / when extra funds are available"]];
const intervals = { monthly: 1, quarterly: 3, yearly: 12 };
const dateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export function validateFundingSchedule({ frequency, amount, first_due_date }) {
  if (!fundingFrequencies.some(([value]) => value === frequency)) throw new Error("Choose a funding frequency.");
  if (frequency === "flexible") return { frequency, amount: null, first_due_date: null };
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0 || Math.abs(Math.round(value * 100) - value * 100) > 1e-6) {
    throw new Error("Enter an installment amount greater than zero with at most two decimal places.");
  }
  const date = new Date(`${first_due_date}T12:00:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(first_due_date || "") || !Number.isFinite(date.getTime()) || dateKey(date) !== first_due_date) {
    throw new Error("Choose a valid first installment due date.");
  }
  return { frequency, amount: value, first_due_date };
}

function dueDate(anchor, offset) {
  const month = new Date(anchor);
  month.setDate(1);
  month.setMonth(anchor.getMonth() + offset);
  const end = new Date(month);
  end.setMonth(month.getMonth() + 1, 0);
  const lastDay = end.getDate();
  month.setDate(Math.min(anchor.getDate(), lastDay));
  return month;
}

export function fundingInstallments(schedule, now = new Date()) {
  const step = intervals[schedule.frequency];
  if (!step) return [];
  const anchor = new Date(`${schedule.first_due_date}T12:00:00`);
  if (!Number.isFinite(anchor.getTime())) throw new Error("Choose a valid first installment due date.");
  const start = new Date(now.getFullYear(), now.getMonth() - 2, 1, 12);
  const months = (start.getFullYear() - anchor.getFullYear()) * 12 + start.getMonth() - anchor.getMonth();
  let index = Math.max(0, Math.floor(months / step));
  const installments = [];
  for (;; index += 1) {
    const due = dueDate(anchor, index * step);
    if (dateKey(due) > dateKey(now)) break;
    if (dateKey(due) >= dateKey(start)) {
      installments.push({ due: dateKey(due), after: dateKey(dueDate(anchor, (index - 1) * step)) });
    }
  }
  return installments;
}

export function calculateInvestmentDiscipline(data, now = new Date()) {
  const goals = (data.goals || []).filter((goal) => goal.status === "active" && !isGoalAchieved(goal)
    && ((goal.linked_assets || []).some((asset) => asset.financial_account_id || asset.investment_holding_id || asset.retirement_account_id)
      || (data.transactions || []).some((row) => goal.id && row.goal_id === goal.id && row.source === "quick" && row.transaction_type === "investment")));
  const assets = new Map();
  for (const goal of goals) {
    if (!(Number(goal.target_amount) > 0) || goal.current_amount == null || goal.current_amount === ""
        || !Number.isFinite(Number(goal.current_amount)) || Number(goal.current_amount) < 0) {
      return { score: null, hint: "Check the target and current value of your investment goals." };
    }
    for (const asset of goal.linked_assets || []) {
      const field = ["financial_account_id", "investment_holding_id", "retirement_account_id"].find((key) => asset[key]);
      if (!field) continue;
      const key = `${field}:${asset[field]}`;
      if (!assets.has(key)) assets.set(key, { ...asset, field, recordId: asset[field], goals: [] });
      assets.get(key).goals.push(goal);
    }
  }
  const hints = [];
  const progress = [];
  let unavailable = false;
  const comparisons = new Map((data.retirementBalanceComparisons || []).map((row) => [row.retirement_account_id, row]));
  const schedules = new Map((data.fundingSchedules || []).map((row) => [row.goal_asset_id, row]));
  const transactions = (data.transactions || []).filter((row) => row.direction === "debit"
    && !isIgnoredTransaction(row) && (!row.transaction_classification || row.transaction_classification === "investment")
    && Number.isFinite(Number(row.amount)) && Number(row.amount) > 0
    && /^\d{4}-\d{2}-\d{2}$/.test(String(row.transaction_date || "")));
  const linkedQuick = new Map((data.transactions || []).filter((row) => row.source === "quick" && row.statement_transaction_id)
    .map((row) => [row.statement_transaction_id, row]));
  const unlinked = goals.filter((goal) => !(goal.linked_assets || []).some((asset) =>
    asset.financial_account_id || asset.investment_holding_id || asset.retirement_account_id));
  if (unlinked.length) {
    unavailable = true;
    hints.push(`Link an investment and set up its funding schedule for ${unlinked.map((goal) => goal.name || "Unnamed goal").join(", ")}.`);
  }
  for (const asset of assets.values()) {
    const name = asset.asset_name || asset.goals.map((goal) => goal.name || "Unnamed goal").join(", ");
    if (asset.field === "retirement_account_id") {
      const comparison = comparisons.get(asset.recordId);
      const account = (data.retirementAccounts || []).find((row) => row.id === asset.recordId);
      if (data.retirementBalanceComparisonsAvailable === false || !comparison || comparison.previous_balance == null
          || comparison.current_balance == null || !account || !Number.isFinite(Number(account.balance))
          || !Number.isFinite(Number(comparison.previous_balance)) || !Number.isFinite(Number(comparison.current_balance))
          || Number(comparison.previous_balance) < 0 || Number(comparison.current_balance) < 0
          || Number(account.balance) !== Number(comparison.current_balance)) {
        unavailable = true;
        hints.push(`Retirement balance comparison is unavailable for ${name}. Update the EPF or NPS balance.`);
      } else {
        const increased = Number(comparison.current_balance) > Number(comparison.previous_balance);
        progress.push(increased ? 1 : 0);
        if (!increased) hints.push(`No increase in the latest retirement balance for ${name}.`);
      }
      continue;
    }
    const saved = schedules.get(asset.id);
    if (data.fundingSchedulesAvailable === false || !saved) {
      unavailable = true;
      hints.push(`Set up a funding schedule in Investments for ${name}.`);
      continue;
    }
    let schedule;
    try {
      schedule = validateFundingSchedule(saved);
    } catch (error) {
      unavailable = true;
      hints.push(`${name}: ${error.message}`);
      continue;
    }
    if (schedule.frequency === "flexible") continue;
    const due = fundingInstallments(schedule, now);
    if (!due.length) continue;
    if (data.transactionsAvailable === false || data.quickTransactionsAvailable === false
        || (asset.field === "financial_account_id" && data.investmentContributionsAvailable === false)
        || (asset.field === "investment_holding_id" && data.investmentHoldingsAvailable === false)) {
      unavailable = true;
      hints.push(`Investment transaction links are unavailable for ${name}.`);
      continue;
    }
    const payments = transactions.filter((row) => {
      const targetField = asset.field === "financial_account_id" ? "investment_account_id" : "investment_holding_id";
      if (row.source !== "quick" && (row.investment_account_id || row.investment_holding_id || row.investment_retirement_account_id)) {
        return row[targetField] === asset.recordId;
      }
      if (row.source === "quick" && row.statement_transaction_id) return false;
      const quick = row.source === "quick" ? row : linkedQuick.get(row.id);
      if (!quick || quick.transaction_type !== "investment" || ["epf", "nps"].includes(quick.quick_category)) return false;
      if (quick.estimate_holding_id) return asset.field === "investment_holding_id" && quick.estimate_holding_id === asset.recordId;
      return asset.goals.some((goal) => goal.id && goal.id === quick.goal_id
        && (goal.linked_assets || []).filter((linked) => linked.financial_account_id || linked.investment_holding_id).length === 1);
    });
    for (const installment of due) {
      const paid = payments.filter((row) => row.transaction_date > installment.after && row.transaction_date <= installment.due)
        .reduce((sum, row) => sum + Math.round(Number(row.amount) * 100), 0);
      const completion = Math.min(1, paid / Math.round(schedule.amount * 100));
      progress.push(completion);
      if (completion < 1) hints.push(`${name}: installment due ${installment.due} is ${Math.floor(completion * 100)}% funded.`);
    }
  }
  if (unavailable) return { score: null, hint: hints.join(" ") };
  if (!progress.length) return { score: null, hint: "No scheduled contributions due. Flexible and completed goals are excluded." };
  const earned = progress.reduce((sum, value) => sum + value, 0);
  return { score: earned >= progress.length ? 25 : Math.floor(earned / progress.length * 250 + 1e-9) / 10, hint: hints.join(" ") };
}
