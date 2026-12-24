import { listDemoGoals, saveDemoGoal, saveDemoGoalAsset } from "./goals.js";

let records = [];
let nextId = 1;
const types = new Set(["savings_account", "rd", "fd", "mutual_fund", "stocks", "epf", "nps"]);

export function resetDemoInvestments() {
  records = [];
  nextId = 1;
}

export function getDemoInvestmentData() {
  const accounts = records.filter((record) => ["savings_account", "rd", "fd"].includes(record.type))
    .map((record) => ({ id: record.id, name: record.name, account_type: record.type, balance_type: "asset", balance: record.current_value }));
  const holdings = records.filter((record) => ["mutual_fund", "stocks"].includes(record.type))
    .map((record) => ({ id: record.id, name: record.name, symbol: record.symbol, quantity: record.quantity,
      average_price: record.average_price, current_price: record.current_price, holding_type: record.type === "stocks" ? "equity" : "mutual_fund", source: "manual" }));
  const retirementAccounts = records.filter((record) => ["epf", "nps"].includes(record.type))
    .map((record) => ({ id: record.id, name: record.name, account_type: record.type, balance: record.current_value, monthly_contribution: record.monthly_contribution }));
  const goalAssetValues = records.map((record) => ({
    id: `goal-asset-${record.id}`, asset_name: record.name, asset_type: record.type, current_value: record.current_value,
    ...(["epf", "nps"].includes(record.type) ? { retirement_account_id: record.id }
      : ["mutual_fund", "stocks"].includes(record.type) ? { investment_holding_id: record.id } : { financial_account_id: record.id })
  }));
  return { accounts, holdings, retirementAccounts, goalAssetValues, goals: listDemoGoals() };
}

export function saveDemoInvestment({ assetType, assetId = null, asset, goalId = null, newGoal = null, keepGoalAllocations = false }) {
  if (!types.has(assetType)) throw new Error("Choose a supported sample asset type.");
  const name = String(asset?.name || "").trim();
  if (!name || name.length > 120) throw new Error("Enter a sample asset name of up to 120 characters.");
  const currentValue = Number(asset.current_value);
  if (!Number.isFinite(currentValue) || currentValue < 0) throw new Error("Enter a valid sample value.");
  const existing = assetId ? records.find((item) => item.id === assetId && item.type === assetType) : null;
  if (assetId && !existing) throw new Error("Sample asset not found.");
  if (goalId && newGoal) throw new Error("Choose one sample goal assignment.");
  if (goalId && !listDemoGoals().some((goal) => goal.id === goalId)) throw new Error("Sample goal not found.");
  if (!["savings_account", "epf", "nps"].includes(assetType) && !goalId && !newGoal && !(existing && keepGoalAllocations)) {
    throw new Error("Choose or create a sample goal for this investment.");
  }
  if (["mutual_fund", "stocks"].includes(assetType)) {
    if (!String(asset.symbol || "").trim() || ![asset.quantity, asset.average_price, asset.current_price].every((value) => Number.isFinite(Number(value)) && Number(value) >= 0)) {
      throw new Error("Enter valid sample holding details.");
    }
  } else if (["epf", "nps"].includes(assetType) && (!Number.isFinite(Number(asset.monthly_contribution)) || Number(asset.monthly_contribution) < 0)) {
    throw new Error("Enter a valid sample monthly contribution.");
  }
  if (keepGoalAllocations && existing && !listDemoGoals().some((goal) => goal.linked_assets.some((entry) => entry.id === `goal-asset-${existing.id}`))) {
    throw new Error("The sample asset has no goal assignment to keep.");
  }
  if (newGoal) {
    if (!String(newGoal.name || "").trim() || !Number.isFinite(Number(newGoal.target_amount)) || Number(newGoal.target_amount) <= 0) {
      throw new Error("Enter a valid sample goal name and target.");
    }
    goalId = saveDemoGoal(null, newGoal);
  }
  const record = { ...asset, type: assetType, id: existing?.id || `demo-created-asset-${nextId++}`, name, current_value: currentValue };
  const field = ["epf", "nps"].includes(assetType) ? "retirement_account_id"
    : ["mutual_fund", "stocks"].includes(assetType) ? "investment_holding_id" : "financial_account_id";
  saveDemoGoalAsset({ id: `goal-asset-${record.id}`, asset_name: name, asset_type: assetType,
    current_value: currentValue, [field]: record.id }, goalId, keepGoalAllocations);
  if (existing) records[records.indexOf(existing)] = record;
  else records.push(record);
}
