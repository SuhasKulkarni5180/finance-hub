import { getCurrentUser } from "../lib/auth.js";
import { getSupabaseClient } from "../lib/supabase.js";
import { buildMonthlyCashflow, calculateNetWorth, holdingValues } from "../models/finance.js";
import { loadBankTransactions } from "./transactions.js";
import { validateGoalDates } from "../models/goals.js";

async function getOwnerId() {
  const user = await getCurrentUser();
  if (!user) throw new Error("You must be signed in to access financial data.");
  return user.id;
}

async function listOwned(table, orderColumn = "created_at") {
  const ownerId = await getOwnerId();
  const { data, error } = await getSupabaseClient()
    .from(table)
    .select("*")
    .eq("user_id", ownerId)
    .order(orderColumn, { ascending: false });

  if (error) throw error;
  return data;
}

async function createOwned(table, values) {
  const ownerId = await getOwnerId();
  const record = { ...values };
  delete record.id;
  delete record.user_id;
  delete record.created_at;
  delete record.updated_at;
  record.user_id = ownerId;
  const { data, error } = await getSupabaseClient()
    .from(table)
    .insert(record)
    .select()
    .single();

  if (error) throw error;
  return data;
}

async function updateOwned(table, id, values) {
  const ownerId = await getOwnerId();
  const record = { ...values };
  delete record.id;
  delete record.user_id;
  delete record.created_at;
  delete record.updated_at;

  const { data, error } = await getSupabaseClient()
    .from(table)
    .update(record)
    .eq("id", id)
    .eq("user_id", ownerId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

async function deleteOwned(table, id) {
  const ownerId = await getOwnerId();
  const { data, error } = await getSupabaseClient()
    .from(table)
    .delete()
    .eq("id", id)
    .eq("user_id", ownerId)
    .select("id");

  if (error) throw error;
  if (!data.length) throw new Error("No matching record was found for this account.");
}

export const listFinancialAccounts = () => listOwned("financial_accounts");
export const createFinancialAccount = (values) => createOwned("financial_accounts", values);
export const updateFinancialAccount = (id, values) => updateOwned("financial_accounts", id, values);
export const deleteFinancialAccount = (id) => deleteOwned("financial_accounts", id);

export async function saveManualBankAccount({ id, institution, suffix, balance, expectedBalance, expectedName }, expectedUserId) {
  const ownerId = await getOwnerId();
  if (ownerId !== expectedUserId) throw new Error("Your session changed. Sign in and try again.");
  const args = { p_id: id || null, p_institution: institution, p_suffix: suffix,
    p_balance: balance, p_expected_balance: expectedBalance ?? null };
  if (id) args.p_expected_name = expectedName;
  const { error } = await getSupabaseClient().rpc(id ? "update_manual_bank_account" : "save_manual_bank_account", args);
  if (error?.code === "PGRST202" || error?.code === "42883") {
    throw new Error("Bank accounts require the latest database migration.");
  }
  if (error) throw error;
}

export async function deleteManualBankAccount(account, expectedUserId) {
  const ownerId = await getOwnerId();
  if (ownerId !== expectedUserId) throw new Error("Your session changed. Sign in and try again.");
  const { error } = await getSupabaseClient().rpc("delete_manual_bank_account", {
    p_id: account.id, p_expected_name: account.name, p_expected_balance: account.balance
  });
  if (error?.code === "PGRST202" || error?.code === "42883") {
    throw new Error("Bank account deletion requires the latest database migration.");
  }
  if (error) throw error;
}

export async function startBankBalanceTracking(account, startDate, expectedUserId) {
  const ownerId = await getOwnerId();
  if (ownerId !== expectedUserId) throw new Error("Your session changed. Sign in and try again.");
  const { error } = await getSupabaseClient().rpc("start_bank_balance_tracking", {
    p_account_id: account.id, p_start_date: startDate, p_expected_balance: account.balance
  });
  if (error?.code === "PGRST202" || error?.code === "42883") {
    throw new Error("Bank balance tracking requires the latest database migration.");
  }
  if (error) throw error;
}

export const listProtectionPolicies = () => listOwned("protection_policies");
export const createProtectionPolicy = (values) => createOwned("protection_policies", values);
export const updateProtectionPolicy = (id, values) => updateOwned("protection_policies", id, values);
export const deleteProtectionPolicy = (id) => deleteOwned("protection_policies", id);

export const listLiabilities = () => listOwned("liabilities");
export const createLiability = (values) => createOwned("liabilities", values);
export const updateLiability = (id, values) => updateOwned("liabilities", id, values);
export const deleteLiability = (id) => deleteOwned("liabilities", id);

async function saveCurrentMonthNetWorthSnapshot(financialData) {
  const ownerId = await getOwnerId();
  const hasFinancialData = financialData.accounts.length
    || financialData.holdings.length
    || financialData.retirementAccounts.length
    || financialData.liabilities.length;
  if (!hasFinancialData) return;

  const today = new Date();
  const periodStart = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
  const totals = calculateNetWorth(financialData);
  const { error } = await getSupabaseClient()
    .from("monthly_net_worth_snapshots")
    .upsert({
      user_id: ownerId,
      period_start: periodStart,
      assets_total: totals.totalAssets,
      liabilities_total: totals.totalLiabilities,
      net_worth: totals.netWorth
    }, { onConflict: "user_id,period_start" });
  if (error) throw error;
}

export const listFinancialGoals = () => listOwned("financial_goals");
function rejectManualGoalProgress(values) {
  if (Object.prototype.hasOwnProperty.call(values, "current_amount")) {
    throw new Error("Goal progress is calculated from linked assets and cannot be entered manually.");
  }
  validateGoalDates(values.start_date, values.target_date);
  return values;
}

async function saveFinancialGoal(id, values) {
  const record = rejectManualGoalProgress(values);
  try {
    return await (id ? updateOwned("financial_goals", id, record) : createOwned("financial_goals", record));
  } catch (error) {
    if (Object.hasOwn(record, "start_date") && ["PGRST204", "42703"].includes(error.code)
      && String(error.message || "").includes("start_date")) {
      throw new Error("Goal start dates are not installed in Supabase. Apply the latest migration, then retry.");
    }
    throw error;
  }
}

export const createFinancialGoal = (values) => saveFinancialGoal(null, values);
export const updateFinancialGoal = (id, values) => saveFinancialGoal(id, values);

export async function resetFinancialData(expectedUserId) {
  const ownerId = await getOwnerId();
  if (!expectedUserId || ownerId !== expectedUserId) throw new Error("Your session changed. Sign in and try again.");
  const { error } = await getSupabaseClient().rpc("reset_financial_data", { p_expected_user_id: ownerId });
  if (error?.code === "PGRST202" || error?.code === "42883") {
    throw new Error("Clearing financial data requires the latest database migration.");
  }
  if (error) throw error;
}

export async function clearFinancialSection(section, expectedUserId) {
  const ownerId = await getOwnerId();
  if (!expectedUserId || ownerId !== expectedUserId) throw new Error("Your session changed. Sign in and try again.");
  const { error } = await getSupabaseClient().rpc("clear_financial_section", {
    p_expected_user_id: ownerId, p_section: section
  });
  if (error?.code === "PGRST202" || error?.code === "42883") {
    throw new Error("Clearing a section requires the latest database migration.");
  }
  if (error) throw error;
}
export const deleteFinancialGoal = (id) => deleteOwned("financial_goals", id);
export const archiveFinancialGoal = (id) => updateFinancialGoal(id, { status: "archived" });
export const restoreFinancialGoal = (id) => updateFinancialGoal(id, { status: "active" });

export const listInvestmentHoldings = () => listOwned("investment_holdings");
export const createInvestmentHolding = (values) => createOwned("investment_holdings", values);
export const updateInvestmentHolding = (id, values) => updateOwned("investment_holdings", id, values);
export const deleteInvestmentHolding = (id) => deleteOwned("investment_holdings", id);

const supportedInvestmentTypes = new Set([
  "savings_account", "rd", "fd", "mutual_fund", "stocks", "epf", "nps"
]);

export async function saveFinancialAssetWithGoal({
  assetType,
  assetId = null,
  asset,
  goalId = null,
  newGoal = null,
  keepGoalAllocations = false,
  expectedUserId = null
}) {
  if (!supportedInvestmentTypes.has(assetType)) {
    throw new Error("Choose a supported investment type.");
  }
  if (!asset || typeof asset !== "object" || Array.isArray(asset)) {
    throw new Error("Enter valid investment details.");
  }
  const name = typeof asset.name === "string" ? asset.name.trim() : "";
  if (!name || name.length > 120) {
    throw new Error("Asset name must contain between 1 and 120 characters.");
  }
  if (goalId && newGoal) {
    throw new Error("Choose an existing goal or create a new one, not both.");
  }
  if (!["savings_account", "epf", "nps"].includes(assetType) && !goalId && !newGoal && !(assetId && keepGoalAllocations)) {
    throw new Error("Choose an existing goal or create a new goal for this investment.");
  }

  const currentValue = Number(asset.current_value);
  if (!Number.isFinite(currentValue) || currentValue < 0) {
    throw new Error("Enter a valid current value.");
  }
  if (["mutual_fund", "stocks"].includes(assetType)) {
    const symbol = typeof asset.symbol === "string" ? asset.symbol.trim() : "";
    const quantity = Number(asset.quantity);
    const averagePrice = Number(asset.average_price);
    const currentPrice = Number(asset.current_price);
    if (!symbol || symbol.length > 32) throw new Error("Enter a symbol or fund code of up to 32 characters.");
    if (![quantity, averagePrice, currentPrice].every(Number.isFinite) || quantity < 0 || averagePrice < 0 || currentPrice < 0) {
      throw new Error("Enter a valid quantity, average price, and current price.");
    }
    asset = { ...asset, symbol, quantity, average_price: averagePrice, current_price: currentPrice };
  } else {
    asset = { ...asset, current_value: currentValue };
  }

  if (newGoal) {
    const goalName = typeof newGoal.name === "string" ? newGoal.name.trim() : "";
    const targetAmount = Number(newGoal.target_amount);
    if (!goalName || goalName.length > 100) throw new Error("Goal name must contain between 1 and 100 characters.");
    if (!Number.isFinite(targetAmount) || targetAmount <= 0) throw new Error("Enter a goal target greater than zero.");
    if (newGoal.wealth_type != null && !["planned", "uncommitted"].includes(newGoal.wealth_type)) {
      throw new Error("Choose a valid wealth type.");
    }
    validateGoalDates(newGoal.start_date, newGoal.target_date);
    newGoal = {
      ...newGoal,
      name: goalName,
      target_amount: targetAmount,
      start_date: newGoal.start_date || null,
      target_date: newGoal.target_date || null
    };
  }

  const useGoalDates = Boolean(newGoal?.start_date);
  const useWealthGoal = Boolean(newGoal && newGoal.wealth_type);
  const functionName = useGoalDates ? "save_asset_with_goal_dates" : useWealthGoal ? "save_asset_with_wealth_goal" : expectedUserId
    ? "save_document_asset_with_goal" : "save_financial_asset_with_goal";
  const { data, error } = await getSupabaseClient().rpc(functionName, {
    ...(expectedUserId || useWealthGoal || useGoalDates ? { p_expected_user_id: expectedUserId } : {}),
    p_asset_type: assetType,
    p_asset_id: assetId,
    p_asset: { ...asset, name },
    p_goal_id: goalId,
    p_new_goal: newGoal,
    p_keep_goal_allocations: Boolean(keepGoalAllocations)
  });
  if (error?.code === "PGRST202") {
    throw new Error(
      useGoalDates
        ? "Goal start dates are not installed in Supabase. Apply the latest migration, then retry."
        : useWealthGoal
        ? "Goal wealth classification is not installed in Supabase. Apply the latest migration, then retry."
        : expectedUserId
        ? "Document-aware investment saving is not installed in Supabase. Apply the latest migration, then retry."
        : "Goal-aware investment saving is not installed in Supabase. Apply migration 20261211000600_finance_structure_and_emi.sql, then retry."
    );
  }
  if (error) throw error;
  if (!data || (goalId && data.goal_id !== goalId) || (newGoal && !data.goal_id)) {
    throw new Error("Supabase did not confirm the selected goal assignment. Refresh and try again.");
  }
  return data;
}

export const listRetirementAccounts = () => listOwned("retirement_accounts");
export const createRetirementAccount = (values) => createOwned("retirement_accounts", values);
export const updateRetirementAccount = (id, values) => updateOwned("retirement_accounts", id, values);
export const deleteRetirementAccount = (id) => deleteOwned("retirement_accounts", id);

async function loadRetirementBalanceComparisons() {
  try {
    return { available: true, rows: await listOwned("retirement_balance_comparisons", "recorded_at") };
  } catch (error) {
    if (error?.code === "42P01" || error?.code === "PGRST205") return { available: false, rows: [] };
    throw error;
  }
}

export async function saveInvestmentFundingSchedule(assetId, schedule, expectedUserId) {
  const owner = await getOwnerId();
  if (owner !== expectedUserId) throw new Error("Your session changed. Sign in and try again.");
  const { error } = await getSupabaseClient().rpc("save_investment_funding_schedule", {
    p_asset_id: assetId, p_frequency: schedule.frequency, p_amount: schedule.amount,
    p_first_due_date: schedule.first_due_date
  });
  if (error?.code === "PGRST202" || error?.code === "42883") throw new Error("Funding schedules require the latest database migration.");
  if (error) throw error;
}

async function loadFundingSchedules() {
  try {
    return { available: true, rows: await listOwned("investment_funding_schedules") };
  } catch (error) {
    if (error?.code === "42P01" || error?.code === "PGRST205") return { available: false, rows: [] };
    throw error;
  }
}

export const listMonthlyCashflow = () => listOwned("monthly_cashflow", "period_start");
export const createMonthlyCashflow = (values) => createOwned("monthly_cashflow", values);
export const updateMonthlyCashflow = (id, values) => updateOwned("monthly_cashflow", id, values);
export const deleteMonthlyCashflow = (id) => deleteOwned("monthly_cashflow", id);

export async function getProfile() {
  const ownerId = await getOwnerId();
  const { data, error } = await getSupabaseClient()
    .from("profiles")
    .select("id, display_name, onboarding_completed_at, created_at, updated_at")
    .eq("id", ownerId)
    .maybeSingle();

  if (error?.code === "42703") {
    throw new Error("Apply the latest Supabase migration to enable onboarding.", { cause: error });
  }
  if (error) throw error;
  if (!data) throw new Error("Your profile is missing. Apply the latest Supabase migration and reload.");
  return data;
}

export async function completeOnboarding(expectedUserId) {
  const ownerId = await getOwnerId();
  if (!expectedUserId || ownerId !== expectedUserId) {
    throw new Error("Your session changed. Sign in again before continuing.");
  }
  const { data, error } = await getSupabaseClient()
    .from("profiles")
    .update({ onboarding_completed_at: new Date().toISOString() })
    .eq("id", ownerId)
    .select("id, display_name, onboarding_completed_at, created_at, updated_at")
    .single();
  if (error) throw error;
  if (!data?.onboarding_completed_at) throw new Error("Could not save your onboarding status.");
  return data;
}

export async function updateProfile(displayName) {
  if (typeof displayName !== "string" || !displayName.trim() || displayName.trim().length > 100) {
    throw new Error("Display name must contain between 1 and 100 characters.");
  }

  const ownerId = await getOwnerId();
  const { data, error } = await getSupabaseClient()
    .from("profiles")
    .update({ display_name: displayName.trim() })
    .eq("id", ownerId)
    .select("id, display_name, created_at, updated_at")
    .single();

  if (error) throw error;
  return data;
}

export async function loadFinanceWorkspace() {
  const [
    profile,
    accounts,
    goals,
    savedHoldings,
    retirementAccounts,
    retirementBalanceState,
    savedCashflow,
    protectionPolicies,
    liabilities,
    transactionState,
    goalAssetValues,
    allocations,
    contributions,
    fundingScheduleState
  ] = await Promise.all([
    getProfile(),
    listFinancialAccounts(),
    listFinancialGoals(),
    listInvestmentHoldings(),
    listRetirementAccounts(),
    loadRetirementBalanceComparisons(),
    listMonthlyCashflow(),
    listProtectionPolicies(),
    listLiabilities(),
    loadBankTransactions(),
    listGoalAssetValues(),
    listOwned("asset_allocations"),
    listOwned("goal_contributions", "contributed_on"),
    loadFundingSchedules()
  ]);

  const estimates = new Map();
  for (const transaction of transactionState.transactions) {
    if (transaction.source !== "quick" || !transaction.estimate_active || !transaction.estimate_holding_id) continue;
    estimates.set(transaction.estimate_holding_id,
      (estimates.get(transaction.estimate_holding_id) || 0) + Number(transaction.amount));
  }
  const holdings = savedHoldings.map((holding) => ({ ...holding, pending_estimate: estimates.get(holding.id) || 0 }));
  const holdingsById = new Map(holdings.map((holding) => [holding.id, holding]));
  const adjustedGoalAssets = goalAssetValues.map((asset) => {
    const holding = holdingsById.get(asset.investment_holding_id);
    return holding ? { ...asset, current_value: holdingValues(holding).value, pending_estimate: holding.pending_estimate } : asset;
  });
  const assetsById = new Map(adjustedGoalAssets.map((asset) => [asset.id, asset]));
  const assetsByGoal = new Map();
  for (const allocation of allocations) {
    const asset = assetsById.get(allocation.goal_asset_id);
    if (!asset) continue;
    const contributionValue = Number(asset.current_value) * Number(allocation.allocation_percent) / 100;
    const linkedAsset = {
      ...asset,
      allocation_percent: Number(allocation.allocation_percent),
      contribution_value: contributionValue
    };
    const list = assetsByGoal.get(allocation.goal_id) || [];
    list.push(linkedAsset);
    assetsByGoal.set(allocation.goal_id, list);
  }

  const enrichedGoals = goals.map((goal) => {
    const linkedAssets = assetsByGoal.get(goal.id) || [];
    return {
      ...goal,
      current_amount: linkedAssets.reduce((sum, asset) => sum + asset.contribution_value, 0),
      linked_assets: linkedAssets
    };
  });

  const financialData = { accounts, holdings, retirementAccounts, liabilities };
  await saveCurrentMonthNetWorthSnapshot(financialData);
  const netWorthSnapshots = await listOwned("monthly_net_worth_snapshots", "period_start");

  return {
    profile,
    accounts,
    goals: enrichedGoals,
    holdings,
    retirementAccounts,
    retirementBalanceComparisons: retirementBalanceState.rows,
    retirementBalanceComparisonsAvailable: retirementBalanceState.available,
    cashflow: buildMonthlyCashflow(transactionState.transactions, savedCashflow),
    protectionPolicies,
    liabilities,
    netWorthSnapshots,
    transactions: transactionState.transactions,
    transactionsAvailable: transactionState.available,
    quickTransactionsAvailable: transactionState.quickTransactionsAvailable,
    quickInvestmentEstimatesAvailable: transactionState.quickInvestmentEstimatesAvailable,
    transactionClassificationsAvailable: transactionState.transactionClassificationsAvailable,
    investmentContributionsAvailable: transactionState.investmentContributionsAvailable,
    investmentHoldingsAvailable: transactionState.investmentHoldingsAvailable,
    investmentRetirementAvailable: transactionState.investmentRetirementAvailable,
    protectionPaymentsAvailable: transactionState.protectionPaymentsAvailable,
    incomeCategoriesAvailable: transactionState.incomeCategoriesAvailable,
    liabilityPaymentsAvailable: transactionState.liabilityPaymentsAvailable,
    goalContributions: contributions,
    fundingSchedules: fundingScheduleState.rows,
    fundingSchedulesAvailable: fundingScheduleState.available,
    goalAssetValues: adjustedGoalAssets
  };
}

async function listGoalAssetValues() {
  const ownerId = await getOwnerId();
  const { data, error } = await getSupabaseClient()
    .from("goal_asset_values")
    .select("*")
    .eq("user_id", ownerId)
    .order("asset_name");
  if (error) throw error;
  return data;
}
