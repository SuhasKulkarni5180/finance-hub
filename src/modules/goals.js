import { dataTable, escapeHtml, icons, metricCard, metricGrid, money, pageHeading, preciseMoney, progressBar, sectionTitle } from "../components/finance-ui.js";
import { getGoalFundingMetrics, getGoalNetWorthBreakdown, goalWealthType, isActivePlanningGoal, isEmergencyGoal, isGoalAchieved, pendingGoalEstimate, validateGoalDates } from "../models/goals.js";
import { emergencySalaryBasis } from "../models/financial-health.js";
import { localDate } from "../models/quick-transaction.js";
import { incomePrivacyButton, sensitiveIncome } from "../lib/income-privacy.js";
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
  recordDemoAchievements();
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
const goalCategoryIcons = {
  education: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m2 9 10-5 10 5-10 5L2 9Zm4 2.2V16c3.5 2.7 8.5 2.7 12 0v-4.8M22 9v6"/></svg>',
  vehicle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m5 11 1.5-4.5h11L19 11M4 11h16v6H4zM6 17v2m12-2v2M7 14h2m6 0h2"/></svg>'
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
    if (goal.status !== "archived") {
      const current = demoGoalCurrent(goal);
      const target = Number(goal.target_amount) || 0;
      if (target > 0 && current >= target && !goal.achieved_at) {
        goal.achieved_at = new Date().toISOString();
      } else if (target > 0 && current < target) {
        goal.achieved_at = null;
        goal.achievement_date_unknown = false;
        if (goal.status === "completed") {
          goal.status = "active";
        }
      }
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

function goalDate(value, unknown) {
  if (!value) return unknown ? "Before date tracking" : "Not recorded";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value));
}

function goalSummaryCard(goal, contributions, salaryBasis) {
  const metrics = getGoalFundingMetrics(goal, contributionsFor(goal.id, contributions));
  const goalId = escapeHtml(goal.id);
  const name = escapeHtml(formatGoalName(goal.name));
  const archived = goal.status === "archived";
  const achieved = isGoalAchieved(goal);
  const pendingEstimate = pendingGoalEstimate(goal);
  const estimatedAchieved = !achieved && pendingEstimate > 0 && metrics.current >= metrics.target;
  const category = goalCategoryLabels[goal.category] || goal.category || "Uncategorized";
  const icon = ["house", "house_purchase"].includes(goal.category) ? icons.home
    : ["education", "child_education"].includes(goal.category) ? goalCategoryIcons.education
      : ["vehicle", "car", "car_purchase"].includes(goal.category) ? goalCategoryIcons.vehicle
        : ["emergency", "emergency_fund"].includes(goal.category) ? icons.cash : icons.target;
  const forecast = metrics.schedule === "Complete" ? (estimatedAchieved ? "Estimated target reached" : "Target reached") : metrics.projectedCompletion || "Insufficient history";
  const nonBankAssets = metrics.linkedAssets.filter((asset) => !["bank", "savings_account", "current_account"].includes(asset.asset_type));
  const linkedAssets = nonBankAssets.length
    ? `<ul class="goal-asset-list">${nonBankAssets.map((asset) => `<li><span><strong>${escapeHtml(formatInvestmentName(asset.asset_name))}</strong><small>${escapeHtml(assetTypeLabels[asset.asset_type] || asset.asset_type)} · ${Number(asset.allocation_percent)}% allocated</small></span><strong>${preciseMoney(asset.contribution_value)}</strong></li>`).join("")}</ul>`
    : '<p class="goal-no-assets">No assets linked yet.</p>';
  const canSyncZerodha = nonBankAssets.some((asset) => (
    asset.asset_type === "zerodha_holding" || asset.asset_type === "stocks" || asset.asset_type === "mutual_fund"
  ));
  const actions = archived ? "" : `<div class="goal-management-actions"><button class="secondary-button" data-action="edit-goal" data-goal-id="${goalId}">Edit goal</button><button class="secondary-button" data-action="archive-goal" data-goal-id="${goalId}" data-goal-name="${name}">Archive goal</button>${canSyncZerodha ? '<button class="secondary-button" data-action="connect">Sync Zerodha</button>' : ""}${achieved ? "" : `<button class="danger-button" data-action="delete-goal" data-goal-id="${goalId}" data-goal-name="${name}">Delete goal</button>`}</div>`;
  const dates = archived ? `<div class="goal-card-dates"><span>Achieved: ${escapeHtml(goalDate(goal.achieved_at, goal.achievement_date_unknown))}</span><span>Archived: ${escapeHtml(goalDate(goal.archived_at, goal.archive_date_unknown))}</span></div>` : "";
  const recommendation = salaryBasis && goal.status === "active" && isEmergencyGoal(goal)
    ? `<div class="goal-emergency-recommendation">${salaryBasis.target !== null
      ? `<div><span>Suggested for full emergency fund score:</span> <strong>${sensitiveIncome(preciseMoney(salaryBasis.target), "₹ ••••••")}</strong> ${incomePrivacyButton()}</div>
        <small>6 × average salary from ${salaryBasis.months.length} recorded month${salaryBasis.months.length === 1 ? "" : "s"}${salaryBasis.months.includes(localDate().slice(0, 7)) ? "; current month may be incomplete" : ""}. Total across active emergency goals; excludes EPF and NPS.</small>`
      : `<span>${salaryBasis.available ? "Record a salary transaction to see the suggested emergency fund." : "Salary transaction data is unavailable; the suggested emergency fund cannot be calculated."}</span>`}</div>`
    : "";
  return `<article class="goal-summary-card${archived ? " goal-summary-archived" : achieved ? " goal-summary-achieved" : ""}">
    <div class="goal-summary-icon" aria-hidden="true">${icon}</div>
    <div class="goal-summary-content">
      <div class="goal-summary-heading">
        <h3>${name}</h3>
        <div class="goal-summary-controls">
          <span class="goal-category-badge">${escapeHtml(category)}</span>
          ${achieved ? '<span class="goal-status-badge goal-status-achieved">Achieved</span>' : ""}
          ${archived ? `<span class="goal-status-badge goal-status-archived">Archived</span><button class="secondary-button" data-action="restore-goal" data-goal-id="${goalId}">Restore goal</button>` : ""}
          <button class="goal-details-toggle" type="button" data-action="toggle-goal-details" data-goal-id="${goalId}" aria-label="Details for ${name}" aria-controls="goal-details-${goalId}" aria-expanded="false"><span class="goal-details-show">View details</span><span class="goal-details-hide">Hide details</span><span aria-hidden="true"> ›</span></button>
        </div>
      </div>
      <div class="goal-card-metrics">
        <div><strong>${preciseMoney(metrics.target)}</strong><span>Target amount</span></div>
        <div><strong>${preciseMoney(metrics.current)}</strong><span>Allocated</span></div>
        <div><strong>${metrics.progressPercent}%</strong><span>Progress</span></div>
      </div>
      <div class="goal-card-progress">${progressBar(metrics.progressPercent)}<strong>${metrics.progressPercent}%</strong></div>
      ${pendingEstimate > 0 ? `<p class="statement-upload-note">${estimatedAchieved ? "Estimated target reached. " : ""}Includes a broker estimate; check the actual value after syncing.</p>` : ""}
      ${recommendation}
      <div class="goal-card-footer"><span aria-hidden="true">${icons.wealth}</span>${goalWealthType(goal) === "planned" ? "Planned Wealth" : "Uncommitted Wealth"}</div>
      ${dates}
      <div class="goal-funding-details" id="goal-details-${goalId}" data-goal-details="${goalId}" hidden>
        ${goal.start_date || goal.target_date ? `<div class="goal-card-forecast">${goal.start_date ? `<span>Start date: <strong>${escapeHtml(goalDate(goal.start_date))}</strong></span>` : ""}${goal.target_date ? `<span>End date: <strong>${escapeHtml(goalDate(goal.target_date))}</strong></span>` : ""}</div>` : ""}
        ${archived ? "" : `<div class="goal-card-forecast"><span>Gap: <strong>${preciseMoney(metrics.remaining)}</strong></span><span>Forecast completion: <strong>${escapeHtml(forecast)}</strong></span></div>`}
        <div class="goal-assets-heading"><h3>Linked assets and contribution breakdown</h3><span>${nonBankAssets.length} assets</span></div>
        ${linkedAssets}${actions}
      </div>
    </div>
  </article>`;
}

function goalFundingView(goals, contributions, title, archived = false, salaryBasis = null) {
  const note = archived
    ? "Archived goals are read-only. Their linked assets and history are retained. Historical dates are shown only when known. Deletion is unavailable until investment ownership can be verified."
    : "Funding comes from linked asset values. Assign goals as you create or edit an investment in Investments; sync Zerodha to refresh broker holdings.";
  return `<section class="goal-status-report">
    <div class="goal-list-heading"><h2>${title}</h2><span aria-label="${goals.length} goals">${goals.length}</span></div>
    <p class="goal-report-note">${note}</p>
    <div class="goal-summary-list">${goals.length ? goals.map((goal) => goalSummaryCard(goal, contributions, salaryBasis)).join("") : `<p class="goal-list-empty">${archived ? "No archived goals." : "No goals match this view."}</p>`}</div>
  </section>`;
}

function goalFilters() {
  const tabs = [
    ["active", "Active Goals"], ["achieved", "Achieved Goals"], ["archived", "Archived Goals"], ["all", "All Goals"]
  ].map(([value, label]) => `<button type="button" role="tab" id="goal-tab-${value}" data-action="filter-goals" data-goal-filter="${value}" aria-controls="goal-status-results" aria-selected="${goalFilter === value}" tabindex="${goalFilter === value ? "0" : "-1"}">${label}</button>`).join("");
  return `<div class="goal-filters"><div class="goal-status-tabs" role="tablist" aria-label="Goal status">${tabs}</div><select class="range-select goal-filter-select" id="goal-wealth-filter" aria-label="Filter by wealth type">${[
    ["all", "All Wealth Types"], ["planned", "Planned Wealth"], ["uncommitted", "Uncommitted Wealth"]
  ].map(([value, label]) => `<option value="${value}"${wealthFilter === value ? " selected" : ""}>${label}</option>`).join("")}</select></div>`;
}

function goalViews(goals, contributions, salaryBasis = null) {
  const visibleGoals = goals.filter((goal) => wealthFilter === "all" || goalWealthType(goal) === wealthFilter);
  const active = visibleGoals.filter(isActivePlanningGoal);
  const achieved = visibleGoals.filter((goal) => goal.status !== "archived" && isGoalAchieved(goal));
  const archived = visibleGoals.filter((goal) => goal.status === "archived");
  return `<div id="goal-status-results" role="tabpanel" aria-labelledby="goal-tab-${goalFilter}" tabindex="0">
    ${goalFilter === "active" || goalFilter === "all" ? goalFundingView(active, contributions, "Active Goals", false, salaryBasis) : ""}
    ${goalFilter === "achieved" || goalFilter === "all" ? goalFundingView(achieved, contributions, "Achieved Goals", false, salaryBasis) : ""}
    ${goalFilter === "archived" || goalFilter === "all" ? goalFundingView(archived, contributions, "Archived Goals", true, salaryBasis) : ""}
  </div>`;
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
  return `${pageHeading({ eyebrow: "Asset-linked planning", title: "Financial Goals", description: "Progress is calculated from linked assets. Create or assign an asset from Investments.", action: '<button class="primary-button" data-action="add-goal">＋ Add goal</button>' })}
    ${goalFilters()}
    <div class="goal-metrics">${metricGrid([
      metricCard("Active goals", activeGoals.length, "Illustrative"),
      metricCard("Overall progress", `${target > 0 ? Math.min(100, Math.round(total / target * 100)) : 0}%`, "Weighted by target amount")
    ])}</div>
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
    title: "Financial Goals",
    description: "Current amounts follow linked assets and their allocation percentages. Assign assets when adding or editing them in Investments.",
    action: '<button class="primary-button" data-action="add-goal">＋ Add goal</button>'
  })}
    ${goalFilters()}
    <div class="goal-metrics">${metricGrid([
      metricCard("Active goals", activeGoals.length, "Saved to your account"),
      metricCard("Overall progress", `${overallProgress}%`, "Weighted by target amount")
    ])}</div>
    ${goalViews(data.goals, data.goalContributions || [], emergencySalaryBasis(data))}
    ${goalNetWorthView(data.goals, data.goalAssetValues || [])}
    <dialog class="goal-wizard" id="goal-wizard" aria-labelledby="goal-wizard-title"></dialog>`;
}

export function renderGoals({ demo, data }) {
  if (demo) {
    recordDemoAchievements();
  }
  const goals = demo ? demoGoals.map((goal) => ({ ...goal, current_amount: demoGoalCurrent(goal) })) : data.goals;
  goalCache = new Map(goals.map((goal) => [goal.id, goal]));
  return demo ? renderDemoGoals() : renderPrivateGoals(data);
}

export function saveDemoGoal(goalId, values) {
  const existing = goalId ? demoGoals.find((entry) => entry.id === goalId) : null;
  if (goalId && !existing) throw new Error("Goal was not found in this demo session.");
  validateGoalDates(Object.hasOwn(values, "start_date") ? values.start_date : existing?.start_date, values.target_date);
  const goal = existing || {
    id: `demo-goal-${nextDemoGoalId++}`,
    status: "active",
    created_at: new Date().toISOString(),
    linked_assets: []
  };
  goal.name = values.name.trim();
  goal.category = values.category || null;
  goal.target_amount = Number(values.target_amount);
  if (Object.hasOwn(values, "start_date")) goal.start_date = values.start_date || null;
  goal.target_date = values.target_date || null;
  if (values.wealth_type !== undefined) goal.wealth_type = values.wealth_type;
  else if (!existing) goal.wealth_type = "planned";
  if (!existing) demoGoals.push(goal);
  recordDemoAchievements();
  return goal.id;
}
