import { dataTable, escapeHtml, metricCard, metricGrid, money, pageHeading, sectionTitle } from "../components/finance-ui.js";
import { getInvestmentAssetRecords, getLiquidAssetRecords, holdingValues } from "../models/finance.js";
import { fundingFrequencies } from "../models/funding-schedule.js";
import { formatGoalName, formatInvestmentName } from "../lib/name-formatting.js";
import { getDemoInvestmentData } from "./demo-investments.js";
import { isGoalAchieved, isInvestmentLinkedToArchivedGoal } from "../models/goals.js";
import { incomePrivacyButton, sensitiveIncome } from "../lib/income-privacy.js";
import { getTransactionsPeriodSummary } from "./transactions.js";

const demoHoldings = [
  { name: "HDFC Bank", symbol: "HDFCBANK", quantity: 42, average_price: 1533.81, current_price: 1734.29, holding_type: "equity", source: "zerodha" },
  { name: "Nifty 50 ETF", symbol: "NIFTYBEES", quantity: 186, average_price: 245.54, current_price: 275.71, holding_type: "equity", source: "zerodha" },
  { name: "Tata Consultancy", symbol: "TCS", quantity: 18, average_price: 3415.56, current_price: 3590, holding_type: "equity", source: "zerodha" },
  { name: "Parag Parikh Flexi Cap", symbol: "PPFAS", quantity: 412.5, average_price: 402.42, current_price: 447.59, holding_type: "mutual_fund", source: "zerodha_coin" }
];

const demoDeposits = [
  { name: "SBI Recurring Deposit", type: "Recurring Deposit (RD)", value: 200000, goal: "Child education" },
  { name: "HDFC Fixed Deposit", type: "Fixed Deposit (FD)", value: 800000, goal: "Home purchase" }
];

const assetTypes = {
  bank: "Bank Account",
  savings_account: "Savings Account",
  current_account: "Current Account",
  rd: "Recurring Deposit (RD)",
  fd: "Fixed Deposit (FD)",
  mutual_fund: "Mutual Fund",
  stocks: "Stocks",
  epf: "EPF",
  nps: "NPS"
};

let investmentAssetCache = new Map();
let investmentWorkspaceData = null;

function allocationRows(holdings, goals) {
  const values = holdings.map((holding) => ({ holding, value: holdingValues(holding).value }));
  const total = values.reduce((sum, entry) => sum + entry.value, 0);
  return values.map(({ holding, value }) => {
    const percent = total > 0 ? Math.round(value / total * 100) : 0;
    const archived = isInvestmentLinkedToArchivedGoal(`holding:${holding.id}`, goals);
    return `<div class="holding-allocation-row${archived ? " goal-muted-label" : ""}"><div class="holding-allocation-label"><span>${escapeHtml(holding.symbol)}${archived ? " · Archived Goal" : ""}</span><strong>${percent}%</strong></div><div class="portfolio-track"><div class="portfolio-track-fill" style="width:${percent}%"></div></div></div>`;
  }).join("");
}

function holdingTypeLabel(holding) {
  if (holding.holding_type !== "mutual_fund") return "Stocks";
  return holding.source === "zerodha_coin" ? "Coin mutual fund" : "Mutual fund";
}

function makeAsset(type, record, recordKind, goalAsset, data) {
  const goalAllocations = (data.goals || []).flatMap((goal) => (
    (goal.linked_assets || [])
      .filter((asset) => asset.id === goalAsset?.id)
      .map((asset) => ({ goalId: goal.id, goalName: goal.name, status: goal.status,
        achieved: isGoalAchieved(goal), percent: Number(asset.allocation_percent) }))
  ));
  const asset = {
    type,
    recordId: record.id,
    recordKind,
    name: record.name,
    value: recordKind === "holding"
      ? holdingValues(record).value
      : Number(record.balance),
    editable: true,
    sourceSynced: recordKind === "holding" && record.source !== "manual",
    pending: recordKind === "holding" ? holdingValues(record).pending : 0,
    goalAllocations,
    goalAssetId: goalAsset?.id || null,
    currency: record.currency || "INR"
  };
  if (recordKind === "holding") {
    asset.symbol = record.symbol;
    asset.quantity = record.quantity;
    asset.average_price = record.average_price;
    asset.current_price = record.current_price ?? record.average_price;
    asset.holding_type = record.holding_type;
  } else if (recordKind === "retirement") {
    asset.monthly_contribution = record.monthly_contribution;
  }
  return asset;
}

function allInvestmentAssets(data) {
  const assets = [];
  for (const { type, record, recordKind } of getInvestmentAssetRecords(data)) {
    const field = recordKind === "account" ? "financial_account_id" : "investment_holding_id";
    const goalAsset = (data.goalAssetValues || []).find((asset) => asset[field] === record.id);
    assets.push(makeAsset(type, record, recordKind, goalAsset, data));
  }
  for (const { type, record, recordKind } of getLiquidAssetRecords(data)) {
    const field = "financial_account_id";
    const goalAsset = (data.goalAssetValues || []).find((asset) => asset[field] === record.id);
    assets.push(makeAsset(type, record, recordKind, goalAsset, data));
  }
  for (const account of data.retirementAccounts || []) {
    const goalAsset = (data.goalAssetValues || []).find((asset) => asset.retirement_account_id === account.id);
    assets.push(makeAsset(account.account_type, account, "retirement", goalAsset, data));
  }
  return assets.sort((left, right) => left.name.localeCompare(right.name));
}

export function cacheInvestmentAssets(data) {
  const assets = allInvestmentAssets(data);
  investmentAssetCache = new Map(assets.map((asset) => [`${asset.type}:${asset.recordId}`, asset]));
  investmentWorkspaceData = data;
  return assets;
}

export function getInvestmentAsset(type, recordId) {
  return investmentAssetCache.get(`${type}:${recordId}`) || null;
}

export function renderFundingScheduleDialog(asset, schedule) {
  return `<form id="investment-funding-form" class="finance-dialog-form">
    <div class="finance-dialog-header"><h2 id="investment-funding-title">Funding schedule</h2></div>
    <p>${escapeHtml(asset.name)}. One schedule applies to this investment across its linked goals.</p>
    <label class="form-field"><span>Frequency</span><select name="frequency" required>
      <option value="">Choose frequency</option>${fundingFrequencies.map(([value, label]) =>
        `<option value="${value}"${schedule?.frequency === value ? " selected" : ""}>${label}</option>`).join("")}</select></label>
    <div data-funding-installment>
      <label class="form-field"><span>Amount per installment (₹)</span><input name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" value="${escapeHtml(schedule?.amount ?? "")}"></label>
      <label class="form-field"><span>First installment due date</span><input name="first_due_date" type="date" value="${escapeHtml(schedule?.first_due_date ?? "")}"></label>
    </div>
    <p class="statement-upload-note">Flexible investments are excluded from discipline scoring. Scheduled installments are checked only once due, over the current and previous two months. Payments after the previous due date through this due date count; extra payments do not cover other installments. Changing a schedule recalculates this window.</p>
    <p class="finance-dialog-error" role="alert" hidden></p>
    <div class="finance-dialog-footer"><button type="button" class="secondary-button" data-cancel-funding>Cancel</button><button type="submit" class="primary-button">Save schedule</button></div>
  </form>`;
}

function renderAssetRows(assets) {
  const rows = assets.map((asset) => {
    const archived = asset.goalAllocations.some((allocation) => allocation.status === "archived");
    const goalText = asset.goalAllocations.length ? formatInvestmentGoalAllocations(asset)
      : asset.type === "savings_account" ? "No goal assigned" : "Assign a goal";
    const editBtn = asset.editable
      ? `<button class="link-button" type="button" data-action="edit-investment-asset" data-asset-type="${asset.type}" data-record-id="${escapeHtml(asset.recordId)}">Edit</button>`
      : '<span class="table-secondary">Broker synced</span>';
    const deleteBtn = asset.editable
      ? `<button class="link-button danger-link" type="button" data-action="delete-investment-asset" data-asset-type="${asset.type}" data-record-id="${escapeHtml(asset.recordId)}" data-asset-name="${escapeHtml(asset.name)}">Delete</button>`
      : "";
    const action = archived
      ? '<span class="table-secondary">Restore goal to manage</span>'
      : `${editBtn}${deleteBtn ? " " + deleteBtn : ""}`;
    return `<tr${archived ? ' class="archived-goal-investment"' : ""}><td><strong>${escapeHtml(formatInvestmentName(asset.name))}</strong><span class="table-secondary">${escapeHtml(assetTypes[asset.type] || asset.type)}${asset.symbol ? ` · ${escapeHtml(asset.symbol)}` : ""}${asset.sourceSynced ? " · Broker synced" : ""}</span></td><td>${money(asset.value)}</td><td>${goalText}</td><td>${action}</td></tr>`;
  });
  return dataTable(["ASSET", "CURRENT VALUE", "GOAL ASSIGNMENT", "MANAGE"], rows, "Add deposits, funds, or stocks to track your investments.");
}

export function formatInvestmentGoalAllocations(asset) {
  return asset?.goalAllocations.length
    ? asset.goalAllocations.map((allocation) => `<span${allocation.achieved || allocation.status === "archived" ? ' class="goal-muted-label"' : ""}>${escapeHtml(formatGoalName(allocation.goalName))} · ${allocation.percent}%${allocation.status === "archived" ? ' <span class="archived-goal-badge">Archived Goal</span>' : allocation.achieved ? " · Achieved" : ""}</span>`).join("<br>")
    : "No goal assigned";
}

function renderAssetsByClass(assets) {
  const groups = [
    { label: "Deposits", types: ["rd", "fd"] },
    { label: "Market investments", types: ["mutual_fund", "stocks"] }
  ];
  const sections = groups.map((group) => {
    const classAssets = assets.filter((asset) => group.types.includes(asset.type));
    if (!classAssets.length) return "";
    const total = classAssets.reduce((sum, asset) => sum + asset.value, 0);
    return `<section class="investment-asset-class"><div class="investment-asset-class-heading"><h3>${group.label}</h3><strong>${money(total)}</strong></div>${renderAssetRows(classAssets)}</section>`;
  }).join("");
  return sections || renderAssetRows([]);
}

function assetDetailsFields(data, asset = null, initialType = "savings_account", availableTypes = Object.keys(assetTypes)) {
  const details = asset || {};
  const text = (value) => escapeHtml(value ?? "");
  const readonly = asset?.sourceSynced ? "readonly" : "";
  const commonValue = `<label class="form-field asset-value-field"><span>Current value (INR)</span><input name="current_value" type="number" min="0" step="0.01" value="${text(details.value)}" required></label>`;
  const holdingFields = `<label class="form-field"><span>Fund / stock name</span><input class="investment-name-input" name="name" maxlength="120" value="${text(details.name)}" required ${readonly}></label>
    <label class="form-field"><span>Symbol / fund code</span><input name="symbol" maxlength="32" value="${text(details.symbol)}" required ${readonly}></label>
    <label class="form-field"><span>Units</span><input name="quantity" type="number" min="0" step="0.00000001" value="${text(details.quantity)}" required ${readonly}></label>
    <label class="form-field"><span>Average purchase price</span><input name="average_price" type="number" min="0" step="0.0001" value="${text(details.average_price)}" required ${readonly}></label>
    <label class="form-field"><span>Current price / NAV</span><input name="current_price" type="number" min="0" step="0.0001" value="${text(details.current_price)}" required ${readonly}></label>`;
  const retirementFields = `<label class="form-field"><span>Account name</span><input class="investment-name-input" name="name" maxlength="120" value="${text(details.name)}" required></label>
    ${commonValue}
    <label class="form-field"><span>Monthly contribution (INR)</span><input name="monthly_contribution" type="number" min="0" step="0.01" value="${text(details.monthly_contribution)}"></label>`;
  const depositFields = `<label class="form-field"><span>Account / deposit name</span><input class="investment-name-input" name="name" maxlength="120" value="${text(details.name)}" required></label>${commonValue}`;
  const type = asset?.type || initialType;
  const disabledType = asset ? "disabled" : "";
  const typeHidden = asset ? `<input type="hidden" name="assetType" value="${asset.type}">` : "";
  const isRetirementType = ["epf", "nps"].includes(type);
  const heading = asset
    ? isRetirementType ? "Edit retirement account" : "Edit investment asset"
    : isRetirementType ? "Add retirement account" : "Add investment asset";
  const eyebrow = isRetirementType ? "Retirement planning" : "Your portfolio";
  const actionLabel = isRetirementType ? "Add retirement account" : "Add asset";
  const goals = (data.goals || []).filter((goal) => goal.status !== "archived");
  const goalOptions = goals.map((goal) => (
    `<option value="${escapeHtml(goal.id)}"${isGoalAchieved(goal) ? ' class="goal-muted-label"' : ""} ${asset?.goalAllocations.length === 1 && asset.goalAllocations[0].goalId === goal.id ? "selected" : ""}>${escapeHtml(formatGoalName(goal.name))} · ${money(goal.target_amount)}${isGoalAchieved(goal) ? " · Achieved" : ""}</option>`
  )).join("");
  const optionalGoal = type === "savings_account" || isRetirementType;
  const goalMode = asset?.goalAllocations.length ? "keep" : optionalGoal ? "no_goal" : goals.length ? "existing" : "create_new";
  const canSelectOptionalGoal = availableTypes.some((value) => ["savings_account", "epf", "nps"].includes(value));
  const newGoalFields = `<div class="finance-form-grid asset-new-goal-fields" data-goal-fields="create_new" hidden>
      <label class="form-field"><span>New goal name</span><input class="goal-name-input" name="goalName" maxlength="100" placeholder="e.g. Child education"></label>
      <label class="form-field"><span>Goal category</span><select name="goalCategory"><option value="">Choose category</option><option value="house_purchase">House purchase</option><option value="car_purchase">Car purchase</option><option value="child_education">Child education</option><option value="emergency_fund">Emergency fund</option><option value="other">Other</option></select></label>
      <label class="form-field"><span>Wealth type</span><select name="goalWealthType"><option value="planned">Planned Wealth</option><option value="uncommitted">Uncommitted Wealth</option></select></label>
      <label class="form-field"><span>Target amount (INR)</span><input name="goalTarget" type="number" min="1" step="0.01"></label>
      <label class="form-field"><span>Start date <small>Optional</small></span><input name="goalStartDate" type="date"></label>
      <label class="form-field"><span>End date <small>Optional</small></span><input name="goalDate" type="date"></label>
    </div>`;
  return `<form class="finance-dialog-form" id="investment-asset-form">
    <div class="finance-dialog-header"><div><p class="eyebrow">${eyebrow}</p><h2>${heading}</h2></div><button class="goal-wizard-close" type="button" aria-label="Close" data-finance-dialog-action="close">×</button></div>
    <p class="finance-dialog-error" role="alert" hidden></p>
    <div class="form-field"><label for="investment-asset-type">${isRetirementType ? "Account type" : "Asset type"}</label><select id="investment-asset-type" name="assetType" ${disabledType}>${Object.entries(assetTypes).filter(([value]) => availableTypes.includes(value)).map(([value, label]) => `<option value="${value}" ${type === value ? "selected" : ""}>${label}</option>`).join("")}</select>${typeHidden}</div>
    <div class="finance-form-grid asset-details-group" data-asset-fields="deposits" ${["savings_account", "rd", "fd"].includes(type) ? "" : "hidden"}>${depositFields}</div>
    <div class="finance-form-grid asset-details-group" data-asset-fields="holdings" ${["mutual_fund", "stocks"].includes(type) ? "" : "hidden"}>${holdingFields}</div>
    <div class="finance-form-grid asset-details-group" data-asset-fields="retirement" ${["epf", "nps"].includes(type) ? "" : "hidden"}>${retirementFields}</div>
    <section class="asset-goal-assignment"><div><h3>Assign this asset to a goal</h3><p data-goal-help>${optionalGoal ? "Goal assignment is optional for this account." : "Goal assignment is required for this investment."}</p></div>
      <label class="form-field"><span>Goal assignment</span><select name="goalMode">
        ${canSelectOptionalGoal ? `<option value="no_goal" ${goalMode === "no_goal" ? "selected" : ""} ${optionalGoal ? "" : "disabled hidden"}>No Goal</option>` : ""}
        <option value="existing" ${goalMode === "existing" ? "selected" : ""}>Select Existing Goal</option>
        <option value="create_new" ${goalMode === "create_new" ? "selected" : ""}>Create New Goal</option>
        ${asset?.goalAllocations.length ? `<option value="keep" selected>Keep current assignment${asset.goalAllocations.length > 1 ? "s" : ""}</option>` : ""}
      </select></label>
      <label class="form-field asset-existing-goal-field" data-goal-fields="existing" hidden><span>Existing goal</span><select name="goalId"><option value="">Choose a goal</option>${goalOptions}</select></label>
      ${newGoalFields}
      ${asset?.goalAllocations.length ? `<p class="asset-current-goals">Current: ${asset.goalAllocations.map((allocation) => `${escapeHtml(formatGoalName(allocation.goalName))} (${allocation.percent}%)`).join(", ")}. Selecting another goal replaces these allocations.</p>` : ""}
    </section>
    <div class="finance-dialog-footer"><button class="secondary-button" type="button" data-finance-dialog-action="close">Cancel</button><button class="primary-button" type="submit">${asset ? "Save changes" : actionLabel}</button></div>
  </form>`;
}

function renderInvestmentPage(data, demo) {
  const brokerHoldings = data.holdings.filter((holding) => ["zerodha", "zerodha_coin"].includes(holding.source));
  const holdings = demo ? [...demoHoldings, ...brokerHoldings] : brokerHoldings;
  const calculations = holdings.map((holding) => ({ holding, ...holdingValues(holding) }));
  const holdingsValue = calculations.reduce((sum, entry) => sum + entry.value, 0);
  const invested = calculations.reduce((sum, entry) => sum + entry.cost, 0);
  const totalPnl = holdingsValue - invested;
  const returnPercent = invested > 0 ? (totalPnl / invested * 100).toFixed(1) : "0.0";
  const holdingRows = calculations.map(({ holding, units, cost, value, pnl, pending }) => {
    const archived = isInvestmentLinkedToArchivedGoal(`holding:${holding.id}`, data.goals || []);
    return `<tr${archived ? ' class="archived-goal-investment"' : ""}><td>${escapeHtml(formatInvestmentName(holding.name))}<br><span class="table-secondary">${escapeHtml(holding.symbol)}${archived ? " · Archived Goal" : ""}${pending ? ` · Estimate ${money(pending)}; sync required` : ""}</span></td><td>${escapeHtml(holdingTypeLabel(holding))}</td><td>${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 4 }).format(units)}</td><td>${money(cost)}</td><td>${money(value)}</td><td class="${pnl >= 0 ? "positive-text" : "negative-text"}">${pnl >= 0 ? "+" : "−"}${money(Math.abs(pnl))}</td></tr>`;
  });
  const brokerageAccounts = demo ? [] : data.accounts.filter((account) => account.account_type === "brokerage");
  const zerodhaLinked = brokerageAccounts.some((account) => account.provider === "zerodha");
  const mockConnection = brokerageAccounts.some((account) => account.name.endsWith("(Mock)"));
  const accountRows = brokerageAccounts.map((account) => `<tr><td>${escapeHtml(formatInvestmentName(account.name))}</td><td>${escapeHtml(account.provider || "Manual")}</td><td>${money(account.balance)}</td></tr>`);
  const assets = cacheInvestmentAssets(data).filter((asset) => !["epf", "nps"].includes(asset.type));
  const liquidAssets = assets.filter((asset) => ["bank", "savings_account", "current_account"].includes(asset.type));
  const investmentAssets = assets.filter((asset) => !["bank", "savings_account", "current_account"].includes(asset.type));
  const unallocatedAssets = assets.filter((asset) => asset.goalAllocations.length === 0);
  const includedAssets = assets.filter((asset) => !asset.goalAllocations.some((allocation) => allocation.status === "archived"));
  
  // Build all assets table (excluding liquid assets/bank accounts)
  const allAssetsRows = investmentAssets.map((asset) => {
    const goalDisplay = formatInvestmentGoalAllocations(asset);
    const editBtn = `<button class="link-button" type="button" data-action="edit-investment-asset" data-asset-type="${asset.type}" data-record-id="${escapeHtml(asset.recordId)}">Edit</button>`;
    const deleteBtn = `<button class="link-button danger-link" type="button" data-action="delete-investment-asset" data-asset-type="${asset.type}" data-record-id="${escapeHtml(asset.recordId)}" data-asset-name="${escapeHtml(asset.name)}">Delete</button>`;
    return `<tr><td>${escapeHtml(asset.name)}${asset.pending ? '<span class="table-secondary">Includes estimate; sync required</span>' : ""}</td><td>${money(asset.value)}</td><td>${goalDisplay}</td><td>${editBtn} ${deleteBtn}</td></tr>`;
  });
  const scheduleRows = assets.filter((asset) => asset.goalAllocations.some((goal) => goal.status === "active" && !goal.achieved)).map((asset) => {
    const schedule = (data.fundingSchedules || []).find((row) => row.goal_asset_id === asset.goalAssetId);
    const label = asset.recordKind === "retirement" ? "Latest balance growth"
      : schedule ? fundingFrequencies.find(([value]) => value === schedule.frequency)?.[1] || "Invalid schedule" : "Set up schedule";
    const detail = schedule && schedule.frequency !== "flexible" ? ` · ${money(schedule.amount)} · first due ${escapeHtml(schedule.first_due_date)}` : "";
    const manage = asset.recordKind === "retirement" ? "Automatic" : `<button type="button" class="link-button" data-funding-asset="${escapeHtml(asset.goalAssetId)}"${data.fundingSchedulesAvailable === false ? " disabled" : ""}>${schedule ? "Edit schedule" : "Set up schedule"}</button>`;
    return `<tr><td>${escapeHtml(asset.name)}</td><td>${escapeHtml(label)}${detail}</td><td>${manage}</td></tr>`;
  });
  
  const demoAssetsValue = demo
    ? demoHoldings.reduce((sum, holding) => sum + holdingValues(holding).value, 0) + demoDeposits.reduce((sum, deposit) => sum + deposit.value, 0)
    : 0;
  const totalAssetValue = assets.reduce((sum, asset) => sum + asset.value, demoAssetsValue);
  const assetCount = assets.length + (demo ? demoHoldings.length + demoDeposits.length : 0);
  const assetCaption = assetCount === 0 ? "No assets" : `${assetCount} tracked ${assetCount === 1 ? "asset" : "assets"}`;
  const pendingAvailable = data.transactionsAvailable !== false && data.quickTransactionsAvailable !== false
    && data.transactionClassificationsAvailable !== false;
  const period = !demo && pendingAvailable ? getTransactionsPeriodSummary(data.transactions || []) : null;
  const pending = period ? period.summary.income - period.summary.cashOutflow : null;
  const pendingDisplay = demo ? "" : period
    ? `<p class="subheading" data-liquid-pending>Combined Expenses pending amount · ${escapeHtml(period.label)}: <strong>${sensitiveIncome(money(pending), "₹ ••••••")}</strong> ${incomePrivacyButton()}<br><small>Recorded income minus outflows across accounts; not an individual bank balance.</small></p>`
    : '<p class="subheading" data-liquid-pending>Combined Expenses pending amount is unavailable because transaction data is unavailable.</p>';
  const descriptor = demo
    ? "Illustrative holdings and returns. Connect Zerodha or add investments in your private workspace."
    : "Track savings, deposits, mutual funds, and stocks. Savings accounts can be kept without a goal. Retirement accounts are shown separately in Retirement.";
  const label = demo ? '<span class="sample-label">Sample portfolio</span>' : "";

  return `${pageHeading({
    eyebrow: "Your portfolio",
    title: "Investments",
    description: descriptor,
    action: demo
      ? '<button class="primary-button" data-action="add-investment-asset">＋ Add sample asset</button>'
      : '<button class="primary-button" data-action="add-investment-asset">＋ Add asset</button>'
  })}
    ${label ? `<div class="page-meta">${label}</div>` : ""}
    ${metricGrid([
      metricCard("Total Investments", money(totalAssetValue), assetCaption),
      metricCard("Broker holdings", money(holdingsValue), `${holdings.length} funds and stocks`),
      metricCard("Broker returns", `${totalPnl >= 0 ? "+" : "−"}${money(Math.abs(totalPnl))}`, `${totalPnl >= 0 ? "↗" : "↘"} ${returnPercent}% on synced holdings`)
    ])}
    ${!demo && investmentAssets.length ? `<section class="card">${sectionTitle("All assets & goals")}${dataTable(["ASSET", "CURRENT VALUE", "GOAL ASSIGNMENT", "MANAGE"], allAssetsRows, "No assets added yet.")}</section>` : ""}
    ${!demo ? `<section class="card">${sectionTitle("Funding schedules")}<p class="subheading">Set the frequency for each active goal-linked investment. Flexible funding is not penalized.${data.fundingSchedulesAvailable === false ? " Apply the latest database migration to configure schedules." : ""}</p>${dataTable(["INVESTMENT", "SCHEDULE", "MANAGE"], scheduleRows, "No active, under-target goal-linked investments.")}</section>` : ""}
    <section class="card">${sectionTitle(demo ? "Sample liquid assets" : "Liquid assets")}${pendingDisplay}${liquidAssets.length || demo ? renderAssetRows(liquidAssets) : '<div class="empty-state"><p>No liquid assets. Bank accounts appear here. Goal-linked investments appear in their respective goal sections.</p></div>'}</section>
    <section class="card">${sectionTitle("Broker holdings", demo ? '<span class="sample-label">Sample data</span>' : mockConnection ? '<span class="sample-label">Mock Kite data</span>' : "")}${calculations.some((item) => item.pending > 0) ? '<p class="statement-upload-note">Estimates are added to invested and market values but not units. Sync does not reconcile them: after syncing, check the broker values and use Remove broker estimate in Expenses for purchases already included to avoid double-counting.</p>' : ""}${dataTable(["ASSET", "TYPE", "UNITS", "INVESTED VALUE", "MARKET VALUE", "UNREALIZED P/L"], holdingRows, "No broker holdings synced yet.")}</section>
    ${demo ? "" : `<section class="card">${sectionTitle("Brokerage accounts")}${dataTable(["ACCOUNT", "SOURCE", "BALANCE"], accountRows, "No linked brokerage accounts saved yet.")}</section>`}
    ${demo ? `<section class="card demo-deposits">${sectionTitle("Sample deposits funding goals", '<span class="sample-label">Sample data</span>')}
      <p class="subheading">These illustrative deposits are linked to sample goals. In your private workspace, goal-linked investments appear in the Goals section. Sign in to manage your own assets and goal allocations.</p>
      ${dataTable(["ASSET", "TYPE", "CURRENT VALUE", "LINKED GOAL"], demoDeposits.map((deposit) => `<tr><td>${escapeHtml(deposit.name)}</td><td>${escapeHtml(deposit.type)}</td><td>${money(deposit.value)}</td><td>${escapeHtml(deposit.goal)}</td></tr>`), "")}
      <button class="link-button" type="button" data-page="goals">Explore sample goals</button></section>` : ""}
    ${demo && unallocatedAssets.length ? `<section class="card">${sectionTitle("Sample assets you added")}${renderAssetsByClass(unallocatedAssets)}</section>` : ""}
    ${demo ? "" : `<section class="card connect-card"><div><h3>Zerodha Kite</h3><p>${mockConnection ? "Mock mode is active. These imported values are illustrative, not live portfolio data." : "Connect securely through Kite OAuth. Your API secret and access token stay on the server."}</p></div>${zerodhaLinked ? '<button class="secondary-button" data-action="disconnect-zerodha">Disconnect</button>' : ""}<button class="secondary-button" data-action="connect">${zerodhaLinked ? "Sync holdings" : "Connect account"}</button></section>
    ${zerodhaLinked ? `<section class="card connect-card"><div><h3>Zerodha Coin</h3><p>Sync your Coin mutual-fund holdings, SIPs, and recent orders into Finance Hub. These are linked to your existing Kite connection.</p></div><button class="secondary-button" data-action="sync-coin">Sync Coin data</button></section>` : ""}`}
    <dialog class="finance-dialog" id="investment-funding-dialog" aria-labelledby="investment-funding-title"></dialog>
    <dialog class="finance-dialog" id="investment-asset-dialog"></dialog>`;
}

export function renderInvestments({ demo, data }) {
  if (demo) data = getDemoInvestmentData();
  investmentWorkspaceData = data;
  return renderInvestmentPage(data, demo);
}

export function getInvestmentWorkspaceData() {
  return investmentWorkspaceData;
}

export function renderInvestmentAssetDialog(
  data,
  asset = null,
  initialType = "savings_account",
  availableTypes = Object.keys(assetTypes)
) {
  return assetDetailsFields(data, asset, initialType, availableTypes);
}
