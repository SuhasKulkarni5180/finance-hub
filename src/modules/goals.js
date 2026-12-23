import { dataTable, escapeHtml, metricCard, metricGrid, money, pageHeading, progressBar, sectionTitle } from "../components/finance-ui.js";
import { getGoalFundingMetrics, getGoalNetWorthBreakdown, goalWealthType, isActivePlanningGoal, isGoalAchieved } from "../models/goals.js";
import { formatGoalName, formatInvestmentName } from "../lib/name-formatting.js";

const demoGoals = [
  {
    id: "education",
    name: "Child education",
    category: "education",
    status: "active",
    target_amount: 2500000,
    target_date: "2040-06-01",
    created_at: "2025-01-01T00:00:00.000Z",
    linked_assets: [
      { id: "demo-sbi-rd", asset_name: "SBI Recurring Deposit", asset_type: "rd", current_value: 200000, allocation_percent: 100, contribution_value: 200000 },
      { id: "demo-ppfas", asset_name: "PPFAS Flexi Cap Fund", asset_type: "mutual_fund", current_value: 500000, allocation_percent: 60, contribution_value: 300000 },
      { id: "demo-nifty-etf", asset_name: "Nifty ETF", asset_type: "zerodha_holding", current_value: 400000, allocation_percent: 50, contribution_value: 200000 }
    ]
  },
  {
    id: "home",
    name: "Home purchase",
    category: "house",
    status: "active",
    target_amount: 5000000,
    target_date: "2030-01-01",
    created_at: "2025-01-01T00:00:00.000Z",
    linked_assets: [
      { id: "demo-hdfc-fd", asset_name: "HDFC Fixed Deposit", asset_type: "fd", current_value: 800000, allocation_percent: 100, contribution_value: 800000 },
      { id: "demo-zerodha-holdings", asset_name: "Zerodha Holdings", asset_type: "zerodha_holding", current_value: 500000, allocation_percent: 40, contribution_value: 200000 }
    ]
  },
  {
    id: "car",
    name: "Family car",
    category: "car",
    status: "active",
    target_amount: 800000,
    target_date: "2028-01-01",
    created_at: "2025-01-01T00:00:00.000Z",
    linked_assets: [
      { id: "demo-savings", asset_name: "Savings account", asset_type: "savings_account", current_value: 425000, allocation_percent: 100, contribution_value: 425000 }
    ]
  },
  {
    id: "emergency",
    name: "Emergency fund",
    category: "emergency_fund",
    status: "active",
    target_amount: 500000,
    target_date: "2027-01-01",
    created_at: "2025-01-01T00:00:00.000Z",
    linked_assets: [
      { id: "demo-current", asset_name: "Current account", asset_type: "current_account", current_value: 360000, allocation_percent: 100, contribution_value: 360000 }
    ]
  }
];

const demoContributions = [
  { goal_id: "education", amount: 15000, contributed_on: "2026-10-10" },
  { goal_id: "education", amount: 15000, contributed_on: "2026-11-10" },
  { goal_id: "home", amount: 25000, contributed_on: "2026-10-10" },
  { goal_id: "home", amount: 25000, contributed_on: "2026-11-10" },
  { goal_id: "car", amount: 12000, contributed_on: "2026-10-10" },
  { goal_id: "car", amount: 12000, contributed_on: "2026-11-10" },
  { goal_id: "emergency", amount: 18000, contributed_on: "2026-10-10" },
  { goal_id: "emergency", amount: 18000, contributed_on: "2026-11-10" }
];

const initialDemoGoals = structuredClone(demoGoals);
const initialDemoContributions = structuredClone(demoContributions);

const demoAssetCatalog = [...new Map(
  demoGoals.flatMap((goal) => goal.linked_assets.map((asset) => [
    asset.id,
    {
      id: asset.id,
      asset_name: asset.asset_name,
      asset_type: asset.asset_type,
      current_value: asset.current_value
    }
  ]))
).values()];
const initialDemoAssetCatalog = structuredClone(demoAssetCatalog);
let nextDemoGoalId = 1;
let goalFilter = "active";
let wealthFilter = "all";

export function setGoalFilter(value) {
  goalFilter = ["active", "achieved", "archived", "all"].includes(value) ? value : "active";
}

export function setGoalWealthFilter(value) {
  wealthFilter = ["all", "planned", "uncommitted"].includes(value) ? value : "all";
}

export function resetDemoGoals() {
  demoGoals.splice(0, demoGoals.length, ...structuredClone(initialDemoGoals));
  demoContributions.splice(0, demoContributions.length, ...structuredClone(initialDemoContributions));
  demoAssetCatalog.splice(0, demoAssetCatalog.length, ...structuredClone(initialDemoAssetCatalog));
  nextDemoGoalId = 1;
  goalFilter = "active";
  wealthFilter = "all";
  goalCache = new Map();
}

const assetTypeLabels = {
  savings_account: "Savings Account",
  current_account: "Current Account",
  rd: "Recurring Deposit",
  fd: "Fixed Deposit",
  mutual_fund: "Mutual Fund",
  stocks: "Stocks",
  zerodha_holding: "Stocks",
  epf: "EPF",
  nps: "NPS"
};

const goalCategoryLabels = {
  house: "House purchase",
  house_purchase: "House purchase",
  vehicle: "Car purchase",
  car: "Car purchase",
  car_purchase: "Car purchase",
  education: "Child education",
  child_education: "Child education",
  emergency: "Emergency fund",
  emergency_fund: "Emergency fund",
  other: "Other"
};
let goalCache = new Map();

export function getFinancialGoal(id) {
  return goalCache.get(id) || demoGoals.find((goal) => goal.id === id) || null;
}

export function listDemoGoals() {
  return structuredClone(demoGoals);
}

export function saveDemoGoalAsset(asset, goalId, keepAssignments = false) {
  if (goalId && !demoGoals.some((goal) => goal.id === goalId && goal.status !== "archived")) {
    throw new Error("Choose an available sample goal.");
  }
  const prior = demoGoals.flatMap((goal) => goal.linked_assets
    .filter((entry) => entry.id === asset.id)
    .map((entry) => ({ goalId: goal.id, percent: entry.allocation_percent })));
  const assignments = keepAssignments ? prior : goalId ? [{ goalId, percent: 100 }] : [];
  for (const goal of demoGoals) {
    goal.linked_assets = goal.linked_assets.filter((entry) => entry.id !== asset.id);
  }
  for (const assignment of assignments) {
    const goal = demoGoals.find((entry) => entry.id === assignment.goalId);
    goal.linked_assets.push({ ...asset, allocation_percent: assignment.percent, contribution_value: asset.current_value * assignment.percent / 100 });
  }
  const index = demoAssetCatalog.findIndex((entry) => entry.id === asset.id);
  if (index >= 0) demoAssetCatalog[index] = asset;
  else demoAssetCatalog.push(asset);
  recordDemoAchievements();
}

function contributionsFor(goalId, contributions) {
  return contributions.filter((entry) => entry.goal_id === goalId);
}

function demoGoalCurrent(goal) {
  return goal.linked_assets.reduce((sum, asset) => sum + asset.contribution_value, 0);
}

function recordDemoAchievements() {
  for (const goal of demoGoals) {
    if (goal.status !== "archived" && !goal.achieved_at
      && goal.target_amount > 0 && demoGoalCurrent(goal) >= goal.target_amount) {
      goal.achieved_at = new Date().toISOString();
    }
  }
}

export function archiveDemoGoal(goalId) {
  const goal = demoGoals.find((entry) => entry.id === goalId);
  if (!goal) throw new Error("Goal was not found in this demo session.");
  goal.status = "archived";
  goal.archived_at = new Date().toISOString();
}

export function restoreDemoGoal(goalId) {
  const goal = demoGoals.find((entry) => entry.id === goalId);
  if (!goal) throw new Error("Goal was not found in this demo session.");
  goal.status = "active";
  goal.archived_at = null;
  recordDemoAchievements();
}

export function deleteDemoGoal(goalId) {
  const index = demoGoals.findIndex((entry) => entry.id === goalId);
  if (index < 0) throw new Error("Goal was not found in this demo session.");
  demoGoals.splice(index, 1);
  for (let contributionIndex = demoContributions.length - 1; contributionIndex >= 0; contributionIndex -= 1) {
    if (demoContributions[contributionIndex].goal_id === goalId) demoContributions.splice(contributionIndex, 1);
  }
}

function goalFundingView(goals, contributions, title = "Goal funding view", action = "") {
  const rows = goals.flatMap((goal) => {
    const metrics = getGoalFundingMetrics(goal, contributionsFor(goal.id, contributions));
    const forecast = metrics.schedule === "Complete"
      ? "Target reached"
      : metrics.projectedCompletion || "Insufficient history";
    const goalId = escapeHtml(goal.id);
    const linkedAssets = metrics.linkedAssets.length
      ? `<ul class="goal-asset-list">${metrics.linkedAssets.map((asset) => `<li><span><strong>${escapeHtml(formatInvestmentName(asset.asset_name))}</strong><small>${escapeHtml(assetTypeLabels[asset.asset_type] || asset.asset_type)} · ${Number(asset.allocation_percent)}% allocated</small></span><strong>${money(asset.contribution_value)}</strong></li>`).join("")}</ul>`
      : '<p class="goal-no-assets">No assets linked yet.</p>';
    const canSyncZerodha = metrics.linkedAssets.some((asset) => (
      asset.asset_type === "zerodha_holding" || asset.asset_type === "stocks" || asset.asset_type === "mutual_fund"
    ));
    const category = goalCategoryLabels[goal.category] || goal.category || "Uncategorized";
    const progress = metrics.target > 0 ? Math.min(100, Math.round(metrics.current / metrics.target * 100)) : 0;
    const actions = `<div class="goal-management-actions"><button class="secondary-button" data-action="edit-goal" data-goal-id="${goalId}">Edit goal</button><button class="secondary-button" data-action="archive-goal" data-goal-id="${goalId}" data-goal-name="${escapeHtml(formatGoalName(goal.name))}">Archive goal</button>${!canSyncZerodha ? "" : '<button class="secondary-button" data-action="connect">Sync Zerodha</button>'}${isGoalAchieved(goal) ? "" : `<button class="danger-button" data-action="delete-goal" data-goal-id="${goalId}" data-goal-name="${escapeHtml(formatGoalName(goal.name))}">Delete goal</button>`}</div>`;
    return [
      `<tr${isGoalAchieved(goal) ? ' class="goal-achieved-row"' : ""}><td><button class="goal-name-toggle" type="button" data-action="toggle-goal-details" data-goal-id="${goalId}" aria-expanded="false"><span class="goal-row-chevron" aria-hidden="true">›</span><span>${escapeHtml(formatGoalName(goal.name))}</span></button><span class="table-secondary">${escapeHtml(category)}</span></td><td>${isGoalAchieved(goal) ? '<span class="goal-status-badge goal-status-achieved">Achieved</span>' : escapeHtml(goal.status || "active")}</td><td>${goalWealthType(goal) === "planned" ? "Planned Wealth" : "Uncommitted Wealth"}</td><td>${money(metrics.target)}</td><td>${money(metrics.current)}</td><td class="${isGoalAchieved(goal) ? "goal-achieved-progress" : ""}">${progress}%${progressBar(progress)}</td><td>${money(metrics.remaining)}</td><td>${escapeHtml(forecast)}</td></tr>`,
      `<tr class="goal-funding-details" data-goal-details="${goalId}" hidden><td colspan="8"><div class="goal-row-detail-content"><div class="goal-assets-heading"><h3>Linked assets and contribution breakdown</h3><span>${metrics.linkedAssets.length} assets</span></div>${linkedAssets}${actions}</div></td></tr>`
    ];
  });
  return `<section class="card goal-report-card goal-status-report">
    ${sectionTitle(title, action)}
    <p class="goal-report-note">Funding comes from linked asset values. Assign goals as you create or edit an investment in Investments; sync Zerodha to refresh broker holdings.</p>
    ${dataTable(["GOAL / CATEGORY", "STATUS", "WEALTH TYPE", "TARGET", "CURRENT VALUE", "PROGRESS", "GAP", "FORECAST COMPLETION"], rows, "No goals match this view.")}
  </section>`;
}

function goalDate(value, unknown) {
  if (!value) return unknown ? "Before date tracking" : "Not recorded";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(value));
}

function archivedGoalsView(goals, action = "") {
  const rows = goals.map((goal) => `<tr class="goal-archived-row"><td>${escapeHtml(formatGoalName(goal.name))}</td>
    <td><span class="goal-status-badge goal-status-archived">Archived</span></td><td>${goalWealthType(goal) === "planned" ? "Planned Wealth" : "Uncommitted Wealth"}</td>
    <td>${money(goal.target_amount)}</td><td>${money(goal.current_amount)}</td>
    <td>${escapeHtml(goalDate(goal.achieved_at, goal.achievement_date_unknown))}</td>
    <td>${escapeHtml(goalDate(goal.archived_at, goal.archive_date_unknown))}</td>
    <td><button class="secondary-button" data-action="restore-goal" data-goal-id="${escapeHtml(goal.id)}">Restore goal</button></td></tr>`);
  return `<section class="card goal-report-card goal-status-report">${sectionTitle("Archived Goals", action)}
    <p class="goal-report-note">Archived goals are read-only. Their linked assets and history are retained. Historical dates are shown only when known. Deletion is unavailable until investment ownership can be verified.</p>
    ${dataTable(["GOAL", "STATUS", "WEALTH TYPE", "TARGET", "CURRENT VALUE", "ACHIEVED", "ARCHIVED", "MANAGE"], rows, "No archived goals.")}
  </section>`;
}

function goalViews(goals, contributions) {
  const visibleGoals = goals.filter((goal) => wealthFilter === "all" || goalWealthType(goal) === wealthFilter);
  const active = visibleGoals.filter(isActivePlanningGoal);
  const achieved = visibleGoals.filter((goal) => goal.status !== "archived" && isGoalAchieved(goal));
  const archived = visibleGoals.filter((goal) => goal.status === "archived");
  const filter = `<select class="range-select goal-filter-select" id="goals-filter" aria-label="Show goals">${[
    ["active", "Active Goals"], ["achieved", "Achieved Goals"], ["archived", "Archived Goals"], ["all", "All Goals"]
  ].map(([value, label]) => `<option value="${value}"${goalFilter === value ? " selected" : ""}>${label}</option>`).join("")}</select><select class="range-select goal-filter-select" id="goal-wealth-filter" aria-label="Filter by wealth type">${[
    ["all", "All Wealth Types"], ["planned", "Planned Wealth"], ["uncommitted", "Uncommitted Wealth"]
  ].map(([value, label]) => `<option value="${value}"${wealthFilter === value ? " selected" : ""}>${label}</option>`).join("")}</select>`;
  return `${goalFilter === "active" || goalFilter === "all" ? goalFundingView(active, contributions, "Active Goals", filter) : ""}
    ${goalFilter === "achieved" || goalFilter === "all" ? goalFundingView(achieved, contributions, "Achieved Goals", goalFilter === "achieved" ? filter : "") : ""}
    ${goalFilter === "archived" || goalFilter === "all" ? archivedGoalsView(archived, goalFilter === "archived" ? filter : "") : ""}`;
}

function goalNetWorthView(goals, goalAssetValues) {
  const breakdown = getGoalNetWorthBreakdown(goals, goalAssetValues);
  const share = (amount) => breakdown.totalAssets > 0
    ? `${Math.round(amount / breakdown.totalAssets * 100)}%`
    : "0%";
  const archivedIds = new Set(goals.filter((goal) => goal.status === "archived").map((goal) => goal.id));
  const archivedValue = breakdown.buckets.filter((bucket) => archivedIds.has(bucket.id))
    .reduce((sum, bucket) => sum + bucket.amount, 0);
  const achievedIds = new Set(goals.filter((goal) => goal.status !== "archived" && isGoalAchieved(goal)).map((goal) => goal.id));
  const showAchieved = goalFilter === "achieved" || goalFilter === "all";
  const achievedValue = breakdown.buckets.filter((bucket) => achievedIds.has(bucket.id))
    .reduce((sum, bucket) => sum + bucket.amount, 0);
  const rows = breakdown.buckets.filter((bucket) => !archivedIds.has(bucket.id)
    && (showAchieved || !achievedIds.has(bucket.id))).map((bucket) => (
    `<tr${achievedIds.has(bucket.id) ? ' class="goal-achieved-row"' : ""}><td>${escapeHtml(formatGoalName(bucket.name))}</td><td>${money(bucket.amount)}</td><td>${share(bucket.amount)}</td></tr>`
  ));
  if (achievedIds.size && !showAchieved) rows.push(`<tr class="goal-achieved-row"><td>Achieved goal allocations</td><td>${money(achievedValue)}</td><td>${share(achievedValue)}</td></tr>`);
  if (archivedIds.size) rows.push(`<tr class="goal-archived-row"><td>Archived goal allocations</td><td>${money(archivedValue)}</td><td>${share(archivedValue)}</td></tr>`);
  rows.push(`<tr class="goal-unassigned-row"><td>Unassigned</td><td>${money(breakdown.unassignedValue)}</td><td>${share(breakdown.unassignedValue)}</td></tr>`);

  return `<section class="card goal-report-card">
    ${sectionTitle("Net worth by goal")}
    <p class="goal-report-note">Shows goal-eligible asset value by allocated share. Unallocated value is shown separately so shared assets are not double-counted.</p>
    ${dataTable(["GOAL BUCKET", "ALLOCATED VALUE", "SHARE"], rows, "Link eligible assets to see a goal-based breakdown.")}
    <div class="goal-net-worth-total"><span>Tracked goal-eligible assets</span><strong>${money(breakdown.totalAssets)}</strong></div>
  </section>`;
}

function renderDemoGoals() {
  const goals = demoGoals.map((goal) => ({ ...goal, current_amount: demoGoalCurrent(goal) }));
  const activeGoals = goals.filter(isActivePlanningGoal);
  const total = activeGoals.reduce((sum, goal) => sum + demoGoalCurrent(goal), 0);
  const target = activeGoals.reduce((sum, goal) => sum + goal.target_amount, 0);
  return `${pageHeading({ eyebrow: "Asset-linked planning", title: "Financial goals", description: "Progress is calculated from linked assets. Create or assign an asset from Investments.", action: '<button class="primary-button" data-action="add-goal">＋ Add goal</button>' })}
    ${metricGrid([
      metricCard("Active goals", activeGoals.length, "Illustrative"),
      metricCard("Allocated assets", money(total), "Shared assets count by allocation"),
      metricCard("Overall progress", `${target > 0 ? Math.min(100, Math.round(total / target * 100)) : 0}%`, "Weighted by target amount")
    ])}
    ${goalViews(goals, demoContributions)}
    ${goalNetWorthView(goals, demoAssetCatalog)}
    <dialog class="goal-wizard" id="goal-wizard" aria-labelledby="goal-wizard-title"></dialog>
  `;
}

function renderPrivateGoals(data) {
  const activeGoals = data.goals.filter(isActivePlanningGoal);
  const savedTotal = activeGoals.reduce((sum, goal) => sum + Number(goal.current_amount), 0);
  const targetTotal = activeGoals.reduce((sum, goal) => sum + Number(goal.target_amount), 0);
  const overallProgress = targetTotal > 0 ? Math.min(100, Math.round(savedTotal / targetTotal * 100)) : 0;
  return `${pageHeading({
    eyebrow: "Asset-linked planning",
    title: "Financial goals",
    description: "Current amounts follow linked assets and their allocation percentages. Assign assets when adding or editing them in Investments.",
    action: '<button class="primary-button" data-action="add-goal">＋ Add goal</button>'
  })}
    ${metricGrid([
      metricCard("Active goals", activeGoals.length, "Saved to your account"),
      metricCard("Allocated value", money(savedTotal), "Based on linked assets"),
      metricCard("Overall progress", `${overallProgress}%`, "Weighted by target amount")
    ])}
    ${goalViews(data.goals, data.goalContributions || [])}
    ${goalNetWorthView(data.goals, data.goalAssetValues || [])}
    <dialog class="goal-wizard" id="goal-wizard" aria-labelledby="goal-wizard-title"></dialog>`;
}

export function renderGoals({ demo, data }) {
  const goals = demo ? demoGoals.map((goal) => ({ ...goal, current_amount: demoGoalCurrent(goal) })) : data.goals;
  goalCache = new Map(goals.map((goal) => [goal.id, goal]));
  return demo ? renderDemoGoals() : renderPrivateGoals(data);
}

export function saveDemoGoal(goalId, values) {
  const existing = goalId ? demoGoals.find((entry) => entry.id === goalId) : null;
  if (goalId && !existing) throw new Error("Goal was not found in this demo session.");
  const goal = existing || {
    id: `demo-goal-${nextDemoGoalId++}`,
    status: "active",
    created_at: new Date().toISOString(),
    linked_assets: []
  };
  goal.name = values.name.trim();
  goal.category = values.category || null;
  goal.target_amount = Number(values.target_amount);
  goal.target_date = values.target_date || null;
  if (values.wealth_type !== undefined) goal.wealth_type = values.wealth_type;
  else if (!existing) goal.wealth_type = "planned";
  if (!existing) demoGoals.push(goal);
  recordDemoAchievements();
  return goal.id;
}
