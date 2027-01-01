import { escapeHtml, icons, metricCard, metricGrid, money, pageHeading, preciseMoney, progressBar, sectionTitle } from "../components/finance-ui.js";
import { calculateMonthlySalaryBalance, calculateNetWorth, getPolicyInsuranceType, isTermInsuranceType, summarizeProtectionPolicies, summarizeTransactions, transactionCashflowMonth } from "../models/finance.js";
import { sensitiveIncome } from "../lib/income-privacy.js";
import { calculateFinancialHealth } from "../models/financial-health.js";
import { calculateOverviewAllocationDetails, goalWealthType, isActivePlanningGoal, isEmergencyGoal } from "../models/goals.js";
import { renderFinancialHealth, renderCompactHealthCard } from "./financial-health.js";
import { formatGoalName } from "../lib/name-formatting.js";

const demoGoals = [
  { name: "Dream home", saved: 1840000, target: 3500000, date: "2030", icon: "🏡" },
  { name: "Family car", saved: 425000, target: 800000, date: "2028", icon: "🚗" },
  { name: "Child's education", saved: 680000, target: 2500000, date: "2040", icon: "🎓" },
  { name: "Emergency fund", saved: 360000, target: 500000, date: "2027", icon: "🛟" }
];

function demoGoal(goal) {
  const percent = Math.round(goal.saved / goal.target * 100);
  return `<div class="goal-highlight"><div class="goal-emoji">${goal.icon}</div><div class="goal-main"><strong>${escapeHtml(formatGoalName(goal.name))}</strong><span>${money(goal.saved)} of ${money(goal.target)}</span></div><span class="goal-progress-text">${percent}%</span></div>${progressBar(percent)}<div class="goal-summary"><span>Target ${goal.date}</span><strong>${money(goal.target - goal.saved)} to go</strong></div>`;
}

function renderDemoDashboard() {
  const sampleHealth = {
    score: 72,
    parts: [
      { label: "Emergency fund", score: 30, max: 30, detail: "Illustrative emergency fund coverage." },
      { label: "Insurance protection", score: 14, max: 20, detail: "Illustrative insurance protection." },
      { label: "Debt management", score: 10, max: 25, detail: "Illustrative EMI payment completeness." },
      { label: "Investment discipline", score: 18, max: 25, detail: "Illustrative monthly contributions." }
    ]
  };
  
  const totalWealth = 1250000;
  const plannedWealth = 800000;
  const uncommittedWealth = 450000;
  const plannedPercent = Math.round(plannedWealth / totalWealth * 100);
  const uncommittedPercent = 100 - plannedPercent;
  
  return `<div class="dashboard-overview">${pageHeading({
    eyebrow: "Sample workspace",
    title: "Your financial overview",
    description: "A quick view of your finances using illustrative sample data.",
    action: `<button class="month-selector">${icons.calendar}<span>December 2026</span></button>`
  })}
    
      <h2 class="overview-section-label">Financial position</h2>
      <div class="metrics-grid">
        <div class="metric-box">
          <div class="metric-box-icon-wrapper">${icons.card}</div>
          <div class="metric-box-label">Net Worth</div>
          <div class="metric-box-value positive-text">₹12,50,000</div>
          <details class="overview-breakdown">
            <summary>View breakdown</summary>
            ${overviewRow("Assets (including Emergency Fund)", 1000000, "positive-text")}
            ${overviewRow("Retirement Fund", 350000, "positive-text")}
            ${overviewRow("Outstanding Liabilities", -100000, "negative-text")}
          </details>
        </div>

        <div class="metric-box">
          <div class="metric-box-icon-wrapper">${icons.investments}</div>
          <div class="metric-box-label">Assets</div>
          <div class="metric-box-value positive-text">₹10,00,000</div>
          <div class="metric-caption">Includes Emergency Fund; excludes retirement</div>
          <details class="overview-breakdown">
            <summary>View breakdown</summary>
            ${overviewRow("Savings & Bank Balances", 500000)}
            ${overviewRow("Investments", 400000)}
            ${overviewRow("Emergency Fund (included in other categories)", 150000)}
            ${overviewRow("Other Assets", 100000)}
            <p class="overview-breakdown-note">Emergency Fund is part of the asset categories above. Retirement is excluded.</p>
          </details>
        </div>
        ${overviewMetricWithBreakdown("Liabilities", 100000, icons.liabilities, "Outstanding loan principal",
    overviewRow("Sample loan", 100000, "negative-text"), "negative-text")}
        ${overviewMetric("Emergency Fund", 150000, icons.cash, "Included in Assets; excludes EPF / NPS")}
        ${overviewMetric("Retirement Fund", 350000, icons.retirement, "EPF / NPS accounts")}
      </div>

      <h2 class="overview-section-label">Protection &amp; cash flow</h2>
      <div class="metrics-grid">
        ${overviewMetric("Health Cover", 500000, icons.protection, "Health insurance policies")}
        ${overviewMetric("Life Cover", 1000000, icons.protection, "Term insurance policies")}
        <div class="metric-box">
          <div class="metric-box-top-row">
            <div class="metric-box-icon-wrapper">${icons.cash}</div>
            <button class="metric-toggle-btn" type="button" data-action="income-privacy" aria-label="Toggle income visibility">${icons.eye}</button>
          </div>
          <div class="metric-box-label">Yearly Income</div>
          <div class="metric-box-value">₹25,20,000</div>
          <div class="metric-caption">Sample calendar-year income</div>
        </div>
        
        <div class="metric-box">
          <div class="metric-box-icon-wrapper">${icons.trend}</div>
          <div class="metric-box-label">Monthly Outflows</div>
          <div class="metric-box-value">₹68,000</div>
        </div>
        
        <div class="metric-box">
          <div class="metric-box-icon-wrapper">${icons.target}</div>
          <div class="metric-box-label">Spending</div>
          <div class="metric-box-value">₹8,16,000</div>
          <div class="metric-caption">Sample calendar-year expenses + EMIs</div>
        </div>
      </div>
    
    <div class="overview-sections">
      <div class="health-card-section">
        ${renderCompactHealthCard(sampleHealth, { demo: true })}
      </div>
      <section class="card wealth-card">
        <div class="card-header">
          <h3>Planned vs Uncommitted Wealth</h3>
        </div>
        <div class="wealth-bar-container">
          <div class="wealth-bar">
            <div class="wealth-segment" style="width: ${plannedPercent}%; background: var(--warning);"></div>
            <div class="wealth-segment" style="width: ${uncommittedPercent}%; background: var(--accent);"></div>
          </div>
        </div>
        <div class="wealth-info">
          <div class="wealth-info-row">
            <span class="wealth-dot" style="background: var(--warning);"></span>
            <span>Planned wealth</span>
            <strong>₹8,00,000 (${plannedPercent}%)</strong>
          </div>
          <div class="wealth-info-row">
            <span class="wealth-dot" style="background: var(--accent);"></span>
            <span>Uncommitted wealth</span>
            <strong>₹4,50,000 (${uncommittedPercent}%)</strong>
          </div>
          <div class="wealth-total-row">
            <span>Total goal-eligible wealth</span>
            <strong>₹12,50,000</strong>
          </div>
        </div>
        <details class="overview-breakdown wealth-breakdown">
          <summary>View wealth allocation</summary>
          <h4>Planned Wealth</h4>
          ${overviewRow("Home", 650000)}
          ${overviewRow("Emergency Fund", 150000)}
          <h4>Uncommitted Wealth</h4>
          ${overviewRow("Not allocated to any goal", 450000, "positive-text")}
          ${overviewRow("Available for future goal allocation", 450000, "positive-text")}
          <p class="overview-breakdown-note">Unallocated value is not necessarily available cash.</p>
        </details>
      </section>
      
      <section class="card goals-card">
        <div class="card-header">
          <h3>Goal Progress</h3>
        </div>
        <div class="goals-container">
          <div class="goal-item">
            <div class="goal-item-left">
              <span class="goal-item-icon">🏠</span>
              <div class="goal-item-text">
                <strong>Home</strong>
                <span class="goal-item-amount">₹6,50,000 of ₹80,00,000</span>
              </div>
            </div>
            <div class="goal-item-right">
              ${progressBar(8)}
              <span class="goal-item-percent">8%</span>
              <button class="goal-item-nav" data-page="goals">${icons.arrow}</button>
            </div>
          </div>
          
          <div class="goal-item">
            <div class="goal-item-left">
              <span class="goal-item-icon">🛟</span>
              <div class="goal-item-text">
                <strong>Emergency Fund</strong>
                <span class="goal-item-amount">₹1,50,000 of ₹1,50,000</span>
              </div>
            </div>
            <div class="goal-item-right">
              ${progressBar(100)}
              <span class="goal-item-percent">100%</span>
              <button class="goal-item-nav" data-page="goals">${icons.arrow}</button>
            </div>
          </div>
        </div>
      </section>
    
    <section class="card review-card">
      <div class="card-header">
        <h3>Review Queue</h3>
      </div>
      <div class="review-queue">
        <div class="review-item">
          <div class="review-item-icon">📄</div>
          <div class="review-item-content">
            <strong>Possible duplicate entry</strong>
            <span class="review-item-meta">₹2,500 · 15 Dec 2026 · HDFC Bank</span>
          </div>
          <span class="review-status">Needs review</span>
          <button class="review-nav">${icons.arrow}</button>
        </div>
        <div class="review-item">
          <div class="review-item-icon">📄</div>
          <div class="review-item-content">
            <strong>Uncategorized entry</strong>
            <span class="review-item-meta">₹1,200 · 12 Dec 2026 · ICICI Bank</span>
          </div>
          <span class="review-status">Needs review</span>
          <button class="review-nav">${icons.arrow}</button>
        </div>
      </div>
    </section>
    </div>
    </div>`;
}

export function renderWealthAllocation(allocation) {
  const total = allocation.planned + allocation.uncommitted;
  const plannedPercent = total > 0 ? Math.round(allocation.planned / total * 100) : 0;
  const uncommittedPercent = total > 0 ? 100 - plannedPercent : 0;
  const entries = [
    { type: "planned", label: "Planned Wealth", amount: allocation.planned, percent: plannedPercent },
    { type: "uncommitted", label: "Uncommitted Wealth", amount: allocation.uncommitted, percent: uncommittedPercent }
  ];
  return `<div class="wealth-allocation">
    <div class="wealth-allocation-heading">All assets, including emergency and retirement: ${preciseMoney(total)}</div>
    <div class="wealth-allocation-bar">${entries.filter((entry) => entry.percent > 0).map((entry) => `<details class="wealth-segment wealth-${entry.type}" style="width:${entry.percent}%">
      <summary aria-label="${entry.label}: ${preciseMoney(entry.amount)} (${entry.percent}%)"></summary>
      <span class="wealth-allocation-tooltip">${entry.label}: ${preciseMoney(entry.amount)} (${entry.percent}%)</span>
    </details>`).join("")}</div>
    <div class="wealth-allocation-legend">${entries.map((entry) => `<div class="wealth-allocation-item">
      <span class="wealth-dot wealth-${entry.type}"></span>${entry.label}: <strong>${preciseMoney(entry.amount)} (${entry.percent}%)</strong>
    </div>`).join("")}</div>
  </div>`;
}

function overviewRow(label, amount, tone = "") {
  const formatted = amount < 0 ? `−${preciseMoney(-amount)}` : preciseMoney(amount);
  return `<div class="overview-breakdown-row"><span>${escapeHtml(label)}</span><strong class="${tone}">${formatted}</strong></div>`;
}

function overviewMetric(label, amount, icon, caption, tone = "positive-text") {
  return `<div class="metric-box">
    <div class="metric-box-icon-wrapper">${icon}</div>
    <div class="metric-box-label">${escapeHtml(label)}</div>
    <div class="metric-box-value ${tone}">${preciseMoney(amount)}</div>
    <div class="metric-caption">${escapeHtml(caption)}</div>
  </div>`;
}

function overviewMetricWithBreakdown(label, amount, icon, caption, breakdownContent, tone = "positive-text") {
  return `<div class="metric-box">
    <div class="metric-box-icon-wrapper">${icon}</div>
    <div class="metric-box-label">${escapeHtml(label)}</div>
    <div class="metric-box-value ${tone}">${preciseMoney(amount)}</div>
    <div class="metric-caption">${escapeHtml(caption)}</div>
    <details class="overview-breakdown">
      <summary>View breakdown</summary>
      ${breakdownContent}
    </details>
  </div>`;
}

function renderPrivateDashboard(data) {
  const {
    accounts = [],
    goals = [],
    holdings = [],
    retirementAccounts = [],
    transactions = [],
    liabilities = [],
    protectionPolicies = [],
    goalAssetValues = []
  } = data;
  const netWorth = calculateNetWorth({ accounts, holdings, retirementAccounts, liabilities });
  const now = new Date();
  const protection = summarizeProtectionPolicies(protectionPolicies);
  const termCover = summarizeProtectionPolicies(protectionPolicies.filter((policy) => (
    isTermInsuranceType(getPolicyInsuranceType(policy))
  ))).totalLifeCoverage;
  const activeGoals = goals.filter(isActivePlanningGoal);
  const retirementFund = Math.round(retirementAccounts.reduce((sum, account) => sum + (Number(account.balance) || 0), 0) * 100) / 100;
  const assets = Math.round((netWorth.totalAssets - retirementFund) * 100) / 100;
  const assetAccounts = accounts.filter((account) => account.balance_type === "asset"
    && !["brokerage", "epf", "nps"].includes(account.account_type));
  const savingsAccounts = assetAccounts.filter((account) => ["bank", "savings_account", "current_account"].includes(account.account_type));
  const investmentAccounts = assetAccounts.filter((account) => ["rd", "fd"].includes(account.account_type));
  const otherAccounts = assetAccounts.filter((account) => !["bank", "savings_account", "current_account", "rd", "fd"].includes(account.account_type));
  const accountTotal = (items) => items.reduce((sum, account) => sum + (Number(account.balance) || 0), 0);
  const savings = accountTotal(savingsAccounts);
  const investments = accountTotal(investmentAccounts) + holdings.reduce((sum, holding) => (
    sum + (Number(holding.quantity) || 0) * (Number(holding.current_price ?? holding.average_price) || 0)
  ), 0);
  const otherAssets = accountTotal(otherAccounts);
  const liabilityBreakdown = liabilities.length
    ? liabilities.map((liability) => overviewRow(String(liability.name || "").trim() || "Unnamed liability",
      Number(liability.outstanding_principal) || 0, "negative-text")).join("")
    : '<p class="overview-breakdown-note">No liabilities recorded.</p>';
  const accountIds = new Set(assetAccounts.map((account) => account.id));
  const holdingIds = new Set(holdings.map((holding) => holding.id));
  const nonRetirementGoalAssets = goalAssetValues.filter((asset) => (
    (asset.financial_account_id && accountIds.has(asset.financial_account_id))
    || (asset.investment_holding_id && holdingIds.has(asset.investment_holding_id))
  ));
  const emergencyFund = calculateOverviewAllocationDetails({ goalAssetValues: nonRetirementGoalAssets, goals }).emergency;
  const wealthAllocation = calculateOverviewAllocationDetails({ goalAssetValues, goals });
  
  // Build Emergency Fund breakdown (linked assets)
  const emergencyGoal = goals.find((g) => g.status === "active" && isEmergencyGoal(g));
  const emergencyFundBreakdown = emergencyGoal && emergencyGoal.linked_assets && emergencyGoal.linked_assets.length > 0
    ? emergencyGoal.linked_assets.map((link) => {
        const assetName = link.asset_name || "Asset";
        const assetTypeLabel = link.asset_type || "";
        const label = assetTypeLabel ? `${assetName} (${assetTypeLabel})` : assetName;
        const value = Math.round((Number(link.current_value) || 0) * (Number(link.allocation_percent) || 0) / 100 * 100) / 100;
        return overviewRow(label, value);
      }).join("")
    : "<p class='overview-breakdown-note'>No assets linked to Emergency Fund</p>";
  
  // Build Retirement Fund breakdown (EPF/NPS accounts)
  const retirementFundBreakdown = retirementAccounts.length > 0
    ? retirementAccounts.map((account) => overviewRow(account.name, Number(account.balance) || 0)).join("")
    : "<p class='overview-breakdown-note'>No retirement accounts</p>";
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const monthlySalary = calculateMonthlySalaryBalance(transactions, currentMonth);
  const monthlyDataAvailable = data.transactionsAvailable !== false && data.quickTransactionsAvailable !== false;
  const year = now.getFullYear();

  const annual = summarizeTransactions(transactions.filter((transaction) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(transaction.transaction_date || "")) return false;
    return transactionCashflowMonth(transaction)?.startsWith(`${year}-`);
  }));
  
  const annualSpending = summarizeTransactions(transactions.filter((transaction) => (
    /^\d{4}-\d{2}-\d{2}$/.test(transaction.transaction_date || "")
    && transaction.transaction_date.startsWith(`${year}-`)
  )));
  
  const incomeAllocationLabel = `Allocated for ${year}`;
  
  const totalWealth = wealthAllocation.total;
  const plannedPercent = totalWealth > 0 ? Math.round(wealthAllocation.planned / totalWealth * 100) : 0;
  const uncommittedPercent = totalWealth > 0 ? 100 - plannedPercent : 0;
  const plannedGoals = wealthAllocation.goalAmounts.filter(({ goal }) => goalWealthType(goal) === "planned");
  const uncommittedGoals = wealthAllocation.goalAmounts.filter(({ goal }) => goalWealthType(goal) === "uncommitted");
  
  const goalRows = activeGoals.slice(0, 2).map((goal) => {
    const target = Math.max(0, Number(goal.target_amount) || 0);
    const current = Math.max(0, Number(goal.current_amount) || 0);
    const percent = target ? Math.min(100, Math.round(current / target * 100)) : 0;
    const categoryIcon = goal.category === "Real Estate" ? "🏠" : goal.category === "Financial Security" ? "🛟" : "🎯";
    return `<div class="goal-item">
      <div class="goal-item-left">
        <span class="goal-item-icon">${categoryIcon}</span>
        <div class="goal-item-text">
          <strong>${escapeHtml(formatGoalName(goal.name))}</strong>
          <span class="goal-item-amount">${preciseMoney(current)} of ${preciseMoney(target)}</span>
        </div>
      </div>
      <div class="goal-item-right">
        ${progressBar(percent)}
        <span class="goal-item-percent">${percent}%</span>
        <button class="goal-item-nav" data-page="goals">${icons.arrow}</button>
      </div>
    </div>`;
  }).join("");

  return `<div class="dashboard-overview">${pageHeading({
    eyebrow: "Private workspace",
    title: "Your financial overview",
    description: "Key balances, goals, and your recorded cash flow.",
    action: `<button class="month-selector">${icons.calendar}<span>${new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(now)}</span></button>`
  })}
    
      <h2 class="overview-section-label">Financial position</h2>
      <div class="metrics-grid">
        <div class="metric-box">
          <div class="metric-box-icon-wrapper">${icons.card}</div>
          <div class="metric-box-label">Net Worth</div>
          <div class="metric-box-value ${netWorth.netWorth < 0 ? "negative-text" : "positive-text"}">${netWorth.netWorth < 0 ? `−${preciseMoney(-netWorth.netWorth)}` : preciseMoney(netWorth.netWorth)}</div>
          <div class="metric-caption">Saved balances; some transactions may not be reflected</div>
          <details class="overview-breakdown">
            <summary>View breakdown</summary>
            ${overviewRow("Assets (excluding retirement)", assets, assets < 0 ? "negative-text" : "positive-text")}
            ${overviewRow("Retirement Fund", retirementFund, "positive-text")}
            ${overviewRow("Outstanding Liabilities", -netWorth.totalLiabilities, "negative-text")}
          </details>
        </div>

        <div class="metric-box">
          <div class="metric-box-icon-wrapper">${icons.investments}</div>
          <div class="metric-box-label">Assets</div>
          <div class="metric-box-value ${assets < 0 ? "negative-text" : "positive-text"}">${assets < 0 ? `−${preciseMoney(-assets)}` : preciseMoney(assets)}</div>
          <div class="metric-caption">Saved balances; excludes retirement; transactions may not be reflected</div>
          <details class="overview-breakdown">
            <summary>View breakdown</summary>
            ${overviewRow("Savings & Bank Balances", savings)}
            ${investmentAccounts.length || holdings.length ? overviewRow("Investments", investments) : ""}
            ${goals.some((goal) => goal.status === "active" && isEmergencyGoal(goal)) ? overviewRow("Emergency Fund (saved allocation)", emergencyFund) : ""}
            ${otherAccounts.length ? overviewRow("Other Assets", otherAssets) : ""}
            <p class="overview-breakdown-note">Based on saved asset balances. Recorded expenses and other transactions may not yet be reflected in bank balances; check and update your balances as needed.</p>
          </details>
        </div>
        ${overviewMetricWithBreakdown("Liabilities", netWorth.totalLiabilities, icons.liabilities, "Outstanding loan principal",
    liabilityBreakdown, netWorth.totalLiabilities > 0 ? "negative-text" : "")}
        ${overviewMetricWithBreakdown("Emergency Fund", emergencyFund, icons.cash, "Saved allocation; excludes EPF / NPS", emergencyFundBreakdown)}
        ${overviewMetricWithBreakdown("Retirement Fund", retirementFund, icons.retirement, "EPF / NPS accounts", retirementFundBreakdown)}
      </div>

      <h2 class="overview-section-label">Protection &amp; cash flow</h2>
      <div class="metrics-grid">
        ${overviewMetric("Health Cover", protection.totalHealthCoverage, icons.protection, "Health insurance policies")}
        ${overviewMetric("Life Cover", termCover, icons.protection, "Term insurance policies")}
        <div class="metric-box">
          <div class="metric-box-top-row">
            <div class="metric-box-icon-wrapper">${icons.cash}</div>
            <button class="metric-toggle-btn" type="button" data-action="income-privacy" aria-label="Toggle income visibility">${icons.eye}</button>
          </div>
          <div class="metric-box-label">Yearly Income</div>
          <div class="metric-box-value">${monthlyDataAvailable ? sensitiveIncome(preciseMoney(annual.income), "₹ ••••••") : "—"}</div>
          <div class="metric-caption">${monthlyDataAvailable ? incomeAllocationLabel : "Transaction data unavailable"}</div>
        </div>
        
        <div class="metric-box">
          <div class="metric-box-icon-wrapper">${icons.trend}</div>
          <div class="metric-box-label">Monthly Outflows</div>
          <div class="metric-box-value">${monthlyDataAvailable ? preciseMoney(monthlySalary.outflows) : "—"}</div>
        </div>
        
        <div class="metric-box">
          <div class="metric-box-icon-wrapper">${icons.target}</div>
          <div class="metric-box-label">Spending</div>
          <div class="metric-box-value">${monthlyDataAvailable ? preciseMoney(annualSpending.expenses + annualSpending.loanPayments) : "—"}</div>
          <div class="metric-caption">${monthlyDataAvailable ? `Expenses + EMIs · ${year}` : "Transaction data unavailable"}</div>
        </div>
      </div>
    
    <div class="overview-sections">
      <div class="health-card-section">
        ${renderCompactHealthCard(calculateFinancialHealth(data))}
      </div>
      <section class="card wealth-card">
        <div class="card-header">
          <h3>Planned vs Uncommitted Wealth</h3>
        </div>
        <div class="wealth-bar-container">
          <div class="wealth-bar">
            <div class="wealth-segment" style="width: ${plannedPercent}%; background: var(--warning);"></div>
            <div class="wealth-segment" style="width: ${uncommittedPercent}%; background: var(--accent);"></div>
          </div>
        </div>
        <div class="wealth-info">
          <div class="wealth-info-row">
            <span class="wealth-dot" style="background: var(--warning);"></span>
            <span>Planned wealth</span>
            <strong>${preciseMoney(wealthAllocation.planned)} (${plannedPercent}%)</strong>
          </div>
          <div class="wealth-info-row">
            <span class="wealth-dot" style="background: var(--accent);"></span>
            <span>Uncommitted wealth</span>
            <strong>${preciseMoney(wealthAllocation.uncommitted)} (${uncommittedPercent}%)</strong>
          </div>
          <div class="wealth-total-row">
            <span>Total goal-eligible wealth</span>
            <strong>${preciseMoney(totalWealth)}</strong>
          </div>
          <p class="overview-breakdown-note">Based on saved asset values; expenses are not deducted.</p>
        </div>
        <details class="overview-breakdown wealth-breakdown">
          <summary>View wealth allocation</summary>
          <h4>Planned Wealth</h4>
          ${plannedGoals.length ? plannedGoals.map(({ goal, amount }) => overviewRow(formatGoalName(goal.name), amount)).join("") : '<p class="overview-breakdown-note">No planned goals.</p>'}
          <h4>Uncommitted Wealth</h4>
          ${uncommittedGoals.map(({ goal, amount }) => overviewRow(formatGoalName(goal.name), amount)).join("")}
          ${overviewRow("Not allocated to any goal", wealthAllocation.unallocated, "positive-text")}
          ${overviewRow("Available for future goal allocation", wealthAllocation.unallocated, "positive-text")}
          <p class="overview-breakdown-note">Goal classifications are preserved, including archived goals. Unallocated value is not necessarily available cash.</p>
        </details>
      </section>
      
      <section class="card goals-card">
        <div class="card-header">
          <h3>Goal Progress</h3>
        </div>
        <div class="goals-container">
          ${goalRows || '<p class="overview-empty">Add a goal to see it here.</p>'}
        </div>
      </section>
    
    <section class="card review-card">
      <div class="card-header">
        <h3>Review Queue</h3>
      </div>
      <div class="review-queue">
        <p class="overview-empty">Review imported and Quick Add transactions in Expenses.</p>
        <button class="link-button" type="button" data-page="expenses">Open Expenses</button>
      </div>
    </section>
    </div></div>`;
}

export function renderDashboard({ demo, data }) {
  return demo ? renderDemoDashboard() : renderPrivateDashboard(data);
}
