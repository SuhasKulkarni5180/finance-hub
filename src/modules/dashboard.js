import { escapeHtml, icons, metricCard, metricGrid, money, pageHeading, preciseMoney, progressBar, sectionTitle } from "../components/finance-ui.js";
import { calculateNetWorth, summarizeProtectionPolicies } from "../models/finance.js";
import { sensitiveIncome } from "../lib/income-privacy.js";
import { calculateFinancialHealth, netWorthChange } from "../models/financial-health.js";
import { calculateOverviewWealthAllocation, getEmergencyFund, isActivePlanningGoal } from "../models/goals.js";
import { renderFinancialHealth } from "./financial-health.js";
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
  return `
    ${pageHeading({ eyebrow: "Sample workspace", title: "Your financial overview", description: "A quick view of your finances using illustrative sample data." })}
    <button class="secondary-button" type="button" data-quick-add>+ Quick Add Transaction</button>
    <div class="overview-summary">
    ${renderFinancialHealth(sampleHealth, { demo: true })}
    ${metricGrid([
      metricCard("Net worth", "₹1,84,72,540", "Illustrative sample"),
      metricCard("Emergency fund", "₹3,60,000", "Illustrative sample"),
      metricCard("Retirement fund", "₹48,15,340", "EPF & NPS sample"),
      metricCard("Monthly savings", "₹1,25,350", "Illustrative sample")
    ])}</div>
    <div class="middle-grid">
      <section class="card">${sectionTitle("Goal in focus", `<button class="link-button" data-page="goals">All goals ${icons.arrow}</button>`)}${demoGoal(demoGoals[0])}</section>
      <section class="card">${sectionTitle("Monthly snapshot")}<div class="activity-list">
        <div class="activity-row"><div class="activity-icon">${icons.cash}</div><div class="activity-copy"><strong>Income</strong></div><span class="activity-amount positive">+₹2,10,000</span></div>
        <div class="activity-row"><div class="activity-icon">${icons.card}</div><div class="activity-copy"><strong>Expenses</strong></div><span class="activity-amount">−₹84,650</span></div>
        <div class="activity-row"><div class="activity-icon">${icons.trend}</div><div class="activity-copy"><strong>Net cash flow</strong></div><span class="activity-amount positive">₹1,25,350</span></div>
      </div></section>
    </div>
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
  const change = netWorthChange(netWorth.netWorth, netWorthSnapshots);
  const displayedChange = change === null ? null : Number(change.toFixed(1));
  const changeText = change === null ? '<span class="net-change net-change-neutral">Previous month unavailable</span>'
    : `<span class="net-change net-change-${displayedChange > 0 ? "up" : displayedChange < 0 ? "down" : "neutral"}">${displayedChange > 0 ? "▲ +" : displayedChange < 0 ? "▼ " : ""}${Math.abs(displayedChange) === 0 ? "0.0" : displayedChange.toFixed(1)}% vs last month</span>`;
  const protection = summarizeProtectionPolicies(protectionPolicies);
  const activeGoals = goals.filter(isActivePlanningGoal);
  const retirementFund = retirementAccounts.reduce((sum, account) => sum + (Number(account.balance) || 0), 0);
  const { goals: emergencyGoals, amount: emergencyFund } = getEmergencyFund(goals);
  const otherAssets = Math.max(0, netWorth.totalAssets - retirementFund - emergencyFund);
  const wealthAllocation = calculateOverviewWealthAllocation({ accounts, holdings, retirementAccounts, goals }, netWorth.totalAssets);
  const now = new Date();
  const currentCashflow = cashflow.find((period) => {
    const periodDate = new Date(`${period.period_start}T00:00:00`);
    return periodDate.getFullYear() === now.getFullYear() && periodDate.getMonth() === now.getMonth();
  });
  const goalRows = activeGoals.slice(0, 3).map((goal) => {
    const target = Math.max(0, Number(goal.target_amount) || 0);
    const current = Math.max(0, Number(goal.current_amount) || 0);
    const percent = target ? Math.min(100, Math.round(current / target * 100)) : 0;
    return `<div class="overview-goal-row">
      <div class="overview-goal-copy"><strong>${escapeHtml(formatGoalName(goal.name))}</strong><small>${escapeHtml(goal.category || "Uncategorized")}</small></div>
      <div class="overview-goal-value"><strong>${money(current)}</strong><small>of ${money(target)}</small></div>
      <div class="overview-goal-progress">${progressBar(percent)}<small>${percent}%</small></div>
    </div>`;
  }).join("");
  const monthlyRows = [
    { label: "Income", value: currentCashflow?.income, icon: icons.cash, style: "", sensitive: true },
    { label: "Expenses", value: currentCashflow?.expenses, icon: icons.card, style: "" },
    {
      label: "Net cash flow",
      value: currentCashflow?.net_cashflow,
      icon: icons.trend,
      style: "",
      sensitive: true
    }
  ].map((row) => `<div class="activity-row"><div class="activity-icon">${row.icon}</div><div class="activity-copy"><strong>${row.label}</strong></div><span class="activity-amount ${row.style}">${row.sensitive ? sensitiveIncome(currentCashflow ? money(row.value) : "—", "₹ ••••••") : currentCashflow ? money(row.value) : "—"}</span></div>`).join("");

  return `${pageHeading({ eyebrow: "Private workspace", title: "Your financial overview", description: "Key balances, goals, and this month's cash flow." })}
    <button class="secondary-button" type="button" data-quick-add>+ Quick Add Transaction</button>
    <div class="overview-summary">${renderFinancialHealth(calculateFinancialHealth(data))}
    ${metricGrid([
      metricCard("Assets", money(otherAssets), "Excludes emergency and retirement funds", renderWealthAllocation(wealthAllocation)),
      metricCard("Liabilities", money(netWorth.totalLiabilities), "Outstanding loan principal"),
      metricCard("Net worth", money(netWorth.netWorth), `${changeText}<br>Includes emergency and retirement funds`),
      metricCard("Health cover", preciseMoney(protection.totalHealthCoverage), "Health and corporate health policies"),
      metricCard("Life cover", preciseMoney(protection.totalLifeCoverage), "Term and life insurance policies"),
      metricCard("Emergency fund", money(emergencyFund), `${emergencyGoals.length} emergency ${emergencyGoals.length === 1 ? "goal" : "goals"} · excluding EPF / NPS`),
      metricCard("Retirement fund", money(retirementFund), `${retirementAccounts.length} EPF / NPS ${retirementAccounts.length === 1 ? "account" : "accounts"}`)
    ])}</div>
    <div class="middle-grid overview-details">
      <section class="card">${sectionTitle("Goal progress", `<button class="link-button" data-page="goals">All goals ${icons.arrow}</button>`)}${goalRows || '<p class="overview-empty">Add a goal to see it here.</p>'}</section>
      <section class="card">${sectionTitle("This month", `<button class="link-button" data-page="expenses">Expenses ${icons.arrow}</button>`)}<div class="activity-list">${monthlyRows}</div></section>
    </div>`;
}

export function renderDashboard({ demo, data }) {
  return demo ? renderDemoDashboard() : renderPrivateDashboard(data);
}
