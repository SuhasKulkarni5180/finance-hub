import { holdingValues } from "./finance.js";

const monthIndex = (month) => {
  const [year, number] = month.split("-").map(Number);
  return year * 12 + number - 1;
};

function formatDate(date) {
  return new Intl.DateTimeFormat("en-IN", {
    year: "numeric",
    month: "short",
    timeZone: "UTC"
  }).format(date);
}

export function validateGoalDates(startDate, endDate) {
  for (const date of [startDate, endDate]) {
    if (!date) continue;
    const parsed = new Date(`${date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000-")
      || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
      throw new Error("Enter valid goal dates.");
    }
  }
  if (startDate && endDate && startDate > endDate) {
    throw new Error("End date must be on or after the start date.");
  }
}

export function isEmergencyGoal(goal) {
  return String(goal.category || "").toLowerCase().replace(/[\s-]+/g, "_") === "emergency_fund"
    || /emergency\s+(fund|reserve)/i.test(String(goal.name || ""));
}

export function pendingGoalEstimate(goal) {
  return (goal.linked_assets || []).reduce((sum, asset) => sum
    + (Number(asset.pending_estimate) || 0) * (Number(asset.allocation_percent) || 0) / 100, 0);
}

export function isGoalAchieved(goal) {
  const target = Number(goal.target_amount);
  const current = Number(goal.current_amount);
  if (goal.status !== "archived" && goal.current_amount !== null && goal.current_amount !== undefined
    && goal.current_amount !== "" && Number.isFinite(target) && target > 0 && Number.isFinite(current)) {
    return current - pendingGoalEstimate(goal) >= target;
  }
  return Boolean(goal.achieved_at || goal.achievement_date_unknown || goal.status === "completed"
    || (Number.isFinite(target) && target > 0 && Number.isFinite(current) && current >= target));
}

export function isActivePlanningGoal(goal) {
  return (goal.status === "active" || goal.status === "completed") && !isGoalAchieved(goal);
}

export function goalWealthType(goal) {
  return goal.wealth_type === "uncommitted" ? "uncommitted" : "planned";
}

export function calculateOverviewWealthAllocation({ accounts = [], holdings = [], retirementAccounts = [], goals = [] }, totalAssets) {
  const plannedPercentages = new Map();
  for (const goal of goals) {
    if (goalWealthType(goal) !== "planned") continue;
    for (const asset of goal.linked_assets || []) {
      const key = asset.financial_account_id ? `account:${asset.financial_account_id}`
        : asset.investment_holding_id ? `holding:${asset.investment_holding_id}`
          : asset.retirement_account_id ? `retirement:${asset.retirement_account_id}` : null;
      if (!key) continue;
      plannedPercentages.set(key, (plannedPercentages.get(key) || 0) + (Number(asset.allocation_percent) || 0));
    }
  }
  const share = (key, value) => value * Math.min(100, Math.max(0, plannedPercentages.get(key) || 0)) / 100;
  const plannedValue = accounts.filter((account) => account.balance_type === "asset"
    && account.account_type !== "brokerage" && !["epf", "nps"].includes(account.account_type))
    .reduce((sum, account) => sum + share(`account:${account.id}`, Number(account.balance) || 0), 0)
    + holdings.reduce((sum, holding) => sum + share(`holding:${holding.id}`, holdingValues(holding).value), 0)
    + retirementAccounts.reduce((sum, account) => sum + share(`retirement:${account.id}`, Number(account.balance) || 0), 0);
  const planned = Math.round(Math.max(0, Math.min(totalAssets, plannedValue)) * 100) / 100;
  return { planned, uncommitted: Math.round((totalAssets - planned) * 100) / 100 };
}

export function calculateOverviewAllocationDetails({ goalAssetValues = [], goals = [] }) {
  const amounts = goals.map(() => 0);
  let total = 0;
  let unallocated = 0;
  let emergency = 0;
  const seen = new Set();

  for (const asset of goalAssetValues) {
    if (!asset.id || seen.has(asset.id)) continue;
    seen.add(asset.id);
    const value = Math.round(Math.max(0, Number(asset.current_value) || 0) * 100);
    total += value;
    const links = [];
    goals.forEach((goal, index) => {
      for (const link of goal.linked_assets || []) {
        if (link.id !== asset.id) continue;
        const percent = Number(link.allocation_percent);
        if (Number.isFinite(percent) && percent > 0) links.push({ index, percent });
      }
    });
    const allocatedPercent = links.reduce((sum, link) => sum + link.percent, 0);
    const denominator = Math.max(100, allocatedPercent);
    const shares = links.map((link) => ({ ...link, exact: value * link.percent / denominator }));
    shares.push({ index: -1, exact: value * Math.max(0, 100 - allocatedPercent) / denominator });
    let remaining = value;
    for (const share of shares) {
      share.cents = Math.floor(share.exact);
      remaining -= share.cents;
    }
    shares.sort((a, b) => (b.exact - b.cents) - (a.exact - a.cents));
    for (let i = 0; i < remaining; i += 1) shares[i].cents += 1;
    for (const share of shares) {
      if (share.index === -1) {
        unallocated += share.cents;
      } else {
        amounts[share.index] += share.cents;
        const goal = goals[share.index];
        if (goal.status === "active" && isEmergencyGoal(goal)
          && !["epf", "nps"].includes(asset.asset_type)) emergency += share.cents;
      }
    }
  }

  const goalAmounts = goals.map((goal, index) => ({ goal, amount: amounts[index] / 100 }));
  const plannedCents = goals.reduce((sum, goal, index) => (
    sum + (goalWealthType(goal) === "planned" ? amounts[index] : 0)
  ), 0);
  return {
    total: total / 100,
    planned: plannedCents / 100,
    uncommitted: (total - plannedCents) / 100,
    unallocated: unallocated / 100,
    emergency: emergency / 100,
    goalAmounts
  };
}

export function isInvestmentLinkedToArchivedGoal(choice, goals = []) {
  const [kind, id] = String(choice || "").split(":");
  if (!id) return false;
  const field = kind === "holding" ? "investment_holding_id"
    : kind === "retirement" ? "retirement_account_id" : "financial_account_id";
  return goals.some((goal) => goal.status === "archived"
    && (goal.linked_assets || []).some((asset) => asset[field] === id));
}

export function getEmergencyFund(goals = []) {
  const emergencyGoals = goals.filter((goal) => goal.status === "active" && isEmergencyGoal(goal));
  const complete = emergencyGoals.every((goal) => Array.isArray(goal.linked_assets) && goal.linked_assets
    .filter((asset) => !["epf", "nps"].includes(asset.asset_type))
    .every((asset) => asset.contribution_value !== null && asset.contribution_value !== undefined
      && asset.contribution_value !== "" && Number.isFinite(Number(asset.contribution_value))
      && Number(asset.contribution_value) >= 0));
  const amount = emergencyGoals.reduce((sum, goal) => (
    sum + (goal.linked_assets || [])
      .filter((asset) => !["epf", "nps"].includes(asset.asset_type))
      .reduce((assetSum, asset) => assetSum + (Number(asset.contribution_value) || 0), 0)
  ), 0);
  return { goals: emergencyGoals, amount, complete };
}

export function getGoalFundingMetrics(goal, contributions = [], now = new Date()) {
  const target = Number(goal.target_amount);
  const current = Math.max(0, Number(goal.current_amount) || 0);
  const remaining = Math.max(0, target - current);
  const history = contributions
    .filter((entry) => Number(entry.amount) > 0 && entry.contributed_on)
    .filter((entry) => new Date(`${entry.contributed_on}T00:00:00`) <= now)
    .sort((left, right) => left.contributed_on.localeCompare(right.contributed_on));
  const months = [...new Set(history.map((entry) => entry.contributed_on.slice(0, 7)))];
  const firstMonth = months[0];
  const monthsObserved = firstMonth
    ? Math.max(1, now.getFullYear() * 12 + now.getMonth() - monthIndex(firstMonth) + 1)
    : 0;
  const totalContributions = history.reduce((sum, entry) => sum + Number(entry.amount), 0);
  const monthlyAverage = months.length >= 2 ? totalContributions / monthsObserved : null;
  const projectedMonths = monthlyAverage && remaining > 0 ? Math.ceil(remaining / monthlyAverage) : null;
  const projectedDate = projectedMonths === null
    ? null
    : new Date(Date.UTC(now.getFullYear(), now.getMonth() + projectedMonths, 1));

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const deadline = goal.target_date ? new Date(`${goal.target_date}T00:00:00`) : null;
  const created = goal.created_at ? new Date(goal.created_at) : null;
  let schedule = "Target date not set";
  if (current >= target) {
    schedule = "Complete";
  } else if (deadline && deadline < today) {
    schedule = "Past target date";
  } else if (deadline && created && deadline > created) {
    const elapsed = Math.max(0, Math.min(1, (today - created) / (deadline - created)));
    schedule = current >= target * elapsed ? "Ahead of schedule" : "Behind schedule";
  }

  const monthsToTarget = deadline && deadline > today
    ? Math.max(1, Math.ceil((deadline - today) / (30.4375 * 24 * 60 * 60 * 1000)))
    : null;
  const requiredMonthly = monthsToTarget && remaining > 0 ? remaining / monthsToTarget : null;
  const suggestedIncrease = requiredMonthly !== null && monthlyAverage !== null
    ? Math.max(0, requiredMonthly - monthlyAverage)
    : null;

  const linkedAssets = goal.linked_assets || [];
  const largestContribution = linkedAssets.reduce(
    (largest, asset) => Math.max(largest, Number(asset.contribution_value) || 0),
    0
  );
  const concentrationPercent = current > 0 ? Math.round(largestContribution / current * 100) : null;

  return {
    current,
    target,
    remaining,
    progressPercent: target > 0 ? Math.min(100, Math.round(current / target * 100)) : 0,
    linkedAssets,
    schedule,
    monthlyAverage,
    monthsObserved,
    projectedCompletion: projectedDate ? formatDate(projectedDate) : null,
    suggestedIncrease,
    concentrationPercent,
    concentrationRisk: concentrationPercent !== null && concentrationPercent >= 70
  };
}

export function getGoalNetWorthBreakdown(goals = [], goalAssetValues = []) {
  const assetKey = (asset) => asset.id || `${asset.asset_type}:${asset.asset_name}`;
  const assetsByKey = new Map();

  for (const asset of goalAssetValues) {
    assetsByKey.set(assetKey(asset), {
      currentValue: Math.max(0, Number(asset.current_value) || 0),
      allocatedPercent: 0
    });
  }

  for (const goal of goals) {
    for (const asset of goal.linked_assets || []) {
      const key = assetKey(asset);
      const existing = assetsByKey.get(key) || {
        currentValue: Math.max(0, Number(asset.current_value) || 0),
        allocatedPercent: 0
      };
      existing.allocatedPercent += Number(asset.allocation_percent) || 0;
      assetsByKey.set(key, existing);
    }
  }

  const assets = [...assetsByKey.values()];
  const totalAssets = assets.reduce((sum, asset) => sum + asset.currentValue, 0);
  const unassignedValue = assets.reduce((sum, asset) => (
    sum + asset.currentValue * (1 - Math.min(100, asset.allocatedPercent) / 100)
  ), 0);

  return {
    buckets: goals.map((goal) => ({
      id: goal.id,
      name: goal.name,
      amount: Math.max(0, Number(goal.current_amount) || 0)
    })),
    unassignedValue,
    totalAssets
  };
}
