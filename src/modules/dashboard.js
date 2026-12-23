import { escapeHtml, icons, metricCard, metricGrid, money, pageHeading, preciseMoney, progressBar, sectionTitle } from "../components/finance-ui.js";
import { calculateNetWorth, summarizeProtectionPolicies } from "../models/finance.js";
import { sensitiveIncome } from "../lib/income-privacy.js";
import { calculateFinancialHealth, netWorthChange } from "../models/financial-health.js";
import { calculateOverviewWealthAllocation, getEmergencyFund, isActivePlanningGoal } from "../models/goals.js";
import { renderFinancialHealth, renderCompactHealthCard } from "./financial-health.js";
import { formatGoalName } from "../lib/name-formatting.js";
import { renderDemoGuide } from "./demo-guide.js";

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
  
  const totalWealth = 12500000;
  const plannedWealth = 8000000;
  const uncommittedWealth = 4500000;
  const plannedPercent = Math.round(plannedWealth / totalWealth * 100);
  const uncommittedPercent = 100 - plannedPercent;
  
  return `${pageHeading({ eyebrow: "Sample workspace", title: "Your financial overview", description: "A quick view of your finances using illustrative sample data." })}
    
    <div class="overview-toolbar">
      <button class="month-selector">${icons.calendar} December 2026</button>
    </div>
    
    <div class="dashboard-first-row">
      <div class="health-card-section">
        ${renderCompactHealthCard(sampleHealth, { demo: true })}
      </div>
      <div class="metrics-grid">
        <div class="metric-box">
          <div class="metric-box-header">
          </div>
          <div class="metric-box-icon-wrapper">${icons.card}</div>
          <div class="metric-box-label">Net Worth</div>
          <div class="metric-box-value">₹12,50,000</div>
        </div>
        
        <div class="metric-box">
          <div class="metric-box-header">
          </div>
          <div class="metric-box-top-row">
            <div class="metric-box-icon-wrapper">${icons.cash}</div>
            <button class="metric-toggle-btn" type="button" data-action="income-privacy" aria-label="Toggle income visibility">${icons.eye}</button>
          </div>
          <div class="metric-box-label">Income</div>
          <div class="metric-box-value">₹2,10,000</div>
        </div>
        
        <div class="metric-box">
          <div class="metric-box-header">
          </div>
          <div class="metric-box-icon-wrapper">${icons.trend}</div>
          <div class="metric-box-label">Monthly Outflows</div>
          <div class="metric-box-value">₹68,000</div>
        </div>
        
        <div class="metric-box">
          <div class="metric-box-header">
          </div>
          <div class="metric-box-top-row">
            <div class="metric-box-icon-wrapper">${icons.target}</div>
            <button class="metric-toggle-btn" type="button" data-action="health-score-privacy" aria-label="Toggle pending amount visibility">${icons.eye}</button>
          </div>
          <div class="metric-box-label">Pending Amount</div>
          <div class="metric-box-value">₹ ••••••</div>
        </div>
      </div>
    </div>
    
    <div class="overview-sections">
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
            <span>Total wealth</span>
            <strong>₹12,50,000</strong>
          </div>
        </div>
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
                <span class="goal-item-amount">₹40,00,000 of ₹80,00,000</span>
              </div>
            </div>
            <div class="goal-item-right">
              ${progressBar(50)}
              <span class="goal-item-percent">50%</span>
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
    </div>
    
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
    ${renderDemoGuide()}`;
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

function renderPrivateDashboard(data) {
  const {
    accounts = [],
    goals = [],
    holdings = [],
    retirementAccounts = [],
    cashflow = [],
    liabilities = [],
    protectionPolicies = [],
    netWorthSnapshots = []
  } = data;
  const netWorth = calculateNetWorth({ accounts, holdings, retirementAccounts, liabilities });
  const protection = summarizeProtectionPolicies(protectionPolicies);
  const activeGoals = goals.filter(isActivePlanningGoal);
  const retirementFund = retirementAccounts.reduce((sum, account) => sum + (Number(account.balance) || 0), 0);
  const { goals: emergencyGoals, amount: emergencyFund } = getEmergencyFund(goals);
  const wealthAllocation = calculateOverviewWealthAllocation({ accounts, holdings, retirementAccounts, goals }, netWorth.totalAssets);
  const now = new Date();
  const currentCashflow = cashflow.find((period) => {
    const periodDate = new Date(`${period.period_start}T00:00:00`);
    return periodDate.getFullYear() === now.getFullYear() && periodDate.getMonth() === now.getMonth();
  });
  
  const totalWealth = wealthAllocation.planned + wealthAllocation.uncommitted;
  const plannedPercent = totalWealth > 0 ? Math.round(wealthAllocation.planned / totalWealth * 100) : 0;
  const uncommittedPercent = 100 - plannedPercent;
  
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
          <span class="goal-item-amount">₹${money(current)} of ₹${money(target)}</span>
        </div>
      </div>
      <div class="goal-item-right">
        ${progressBar(percent)}
        <span class="goal-item-percent">${percent}%</span>
        <button class="goal-item-nav" data-page="goals">${icons.arrow}</button>
      </div>
    </div>`;
  }).join("");

  return `${pageHeading({ eyebrow: "Private workspace", title: "Your financial overview", description: "Key balances, goals, and this month's cash flow." })}
    
    <div class="overview-toolbar">
      <button class="month-selector">${icons.calendar} December 2026</button>
    </div>
    
    <div class="dashboard-first-row">
      <div class="health-card-section">
        ${renderCompactHealthCard(calculateFinancialHealth(data))}
      </div>
      <div class="metrics-grid">
        <div class="metric-box">
          <div class="metric-box-header">
          </div>
          <div class="metric-box-icon-wrapper">${icons.card}</div>
          <div class="metric-box-label">Net Worth</div>
          <div class="metric-box-value">${money(netWorth.netWorth)}</div>
        </div>
        
        <div class="metric-box">
          <div class="metric-box-header">
          </div>
          <div class="metric-box-top-row">
            <div class="metric-box-icon-wrapper">${icons.cash}</div>
            <button class="metric-toggle-btn" type="button" data-action="income-privacy" aria-label="Toggle income visibility">${icons.eye}</button>
          </div>
          <div class="metric-box-label">Income</div>
          <div class="metric-box-value">${sensitiveIncome(currentCashflow ? money(currentCashflow.income) : "—", "₹ ••••••")}</div>
        </div>
        
        <div class="metric-box">
          <div class="metric-box-header">
          </div>
          <div class="metric-box-icon-wrapper">${icons.trend}</div>
          <div class="metric-box-label">Monthly Outflows</div>
          <div class="metric-box-value">${currentCashflow ? money(currentCashflow.expenses) : "—"}</div>
        </div>
        
        <div class="metric-box">
          <div class="metric-box-header">
          </div>
          <div class="metric-box-top-row">
            <div class="metric-box-icon-wrapper">${icons.target}</div>
            <button class="metric-toggle-btn" type="button" data-action="health-score-privacy" aria-label="Toggle pending amount visibility">${icons.eye}</button>
          </div>
          <div class="metric-box-label">Pending Amount</div>
          <div class="metric-box-value">₹ ••••••</div>
        </div>
      </div>
    </div>
    
    <div class="overview-sections">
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
            <strong>₹${money(wealthAllocation.planned)} (${plannedPercent}%)</strong>
          </div>
          <div class="wealth-info-row">
            <span class="wealth-dot" style="background: var(--accent);"></span>
            <span>Uncommitted wealth</span>
            <strong>₹${money(wealthAllocation.uncommitted)} (${uncommittedPercent}%)</strong>
          </div>
          <div class="wealth-total-row">
            <span>Total wealth</span>
            <strong>₹${money(totalWealth)}</strong>
          </div>
        </div>
      </section>
      
      <section class="card goals-card">
        <div class="card-header">
          <h3>Goal Progress</h3>
        </div>
        <div class="goals-container">
          ${goalRows || '<p class="overview-empty">Add a goal to see it here.</p>'}
        </div>
      </section>
    </div>
    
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
    </section>`;
}

export function renderDashboard({ demo, data }) {
  return demo ? renderDemoDashboard() : renderPrivateDashboard(data);
}
