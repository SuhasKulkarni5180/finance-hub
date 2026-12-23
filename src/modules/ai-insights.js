import { escapeHtml, money, pageHeading, sectionTitle } from "../components/finance-ui.js";
import { getGoalFundingMetrics, isActivePlanningGoal } from "../models/goals.js";
import { calculateFinancialHealth } from "../models/financial-health.js";
import { sensitiveIncome } from "../lib/income-privacy.js";
import { formatGoalName } from "../lib/name-formatting.js";

const demoInsights = [
  { symbol: "↗", title: "Your savings rhythm", text: "Your sample savings rate is 59.7% this month. Keep an emergency buffer before increasing long-term investments." },
  { symbol: "⌂", title: "Home goal outlook", text: "Your sample home fund is about 53% of the way to its target. Adjust contributions or timeline to explore different scenarios." },
  { symbol: "◌", title: "Portfolio balance", text: "The illustrative portfolio includes equity, retirement savings, and cash. Consider your time horizon and risk comfort before making changes." },
  { symbol: "✦", title: "Financial health", text: "The preview score is 78/100. This illustrative score is not financial advice or a credit assessment." }
];

function demoInsightCards() {
  return demoInsights.map((insight) => `<article class="card insight-card"><div class="insight-symbol">${insight.symbol}</div><h3>${insight.title}</h3><p>${insight.text}</p></article>`).join("");
}

function privateInsightCards(data) {
  const latestCashflow = data.cashflow[0];
  const income = Number(latestCashflow?.income) || 0;
  const expenses = Number(latestCashflow?.expenses) || 0;
  const loanPayments = Number(latestCashflow?.loan_payments) || 0;
  const protectionPremiums = Number(latestCashflow?.protection_premiums) || 0;
  const savingsRate = income > 0 ? Math.round((income - expenses - loanPayments - protectionPremiums) / income * 100) : null;
  const activeGoals = data.goals.filter(isActivePlanningGoal);
  const goalTotal = activeGoals.reduce((total, goal) => total + Number(goal.target_amount), 0);
  const goalSaved = activeGoals.reduce((total, goal) => total + Number(goal.current_amount), 0);
  const goalProgress = goalTotal > 0 ? Math.min(100, Math.round(goalSaved / goalTotal * 100)) : null;
  const health = calculateFinancialHealth(data);
  const insights = [
    { title: "Savings analysis", value: savingsRate === null ? "Not enough data yet" : `${savingsRate}% saved`, sensitive: true, text: "Calculated from the latest month of non-ignored transactions or saved cash-flow data; linked loan payments and protection premiums are separate from expenses, and investment contributions count toward savings." },
    { title: "Goal progress", value: goalProgress === null ? "No active goals" : `${goalProgress}% funded`, text: "Progress is calculated from current linked-asset values and their allocation percentages." },
    { title: "Portfolio review", value: `${data.holdings.length} holdings`, text: "Prices come from the broker sync or manually saved records. Portfolio recommendations are not connected." },
    { title: "Financial health score", value: health.score === null ? "Not available" : `${health.score} / 100`, text: health.incomplete
      ? "Based on available data. Open Financial Health for the breakdown and missing-data explanations."
      : "Open Financial Health to see the score breakdown and calculation rules." }
  ];
  const goalInsights = activeGoals.flatMap((goal) => {
    const contributions = (data.goalContributions || []).filter((entry) => entry.goal_id === goal.id);
    const metrics = getGoalFundingMetrics(goal, contributions);
    const concentration = metrics.concentrationPercent === null
      ? "No assets linked"
      : metrics.concentrationRisk
        ? `High · ${metrics.concentrationPercent}% in one asset`
        : `Balanced · largest asset ${metrics.concentrationPercent}%`;
    const forecastText = metrics.schedule === "Complete"
      ? "The linked asset value has reached the goal target."
      : metrics.projectedCompletion
        ? `At the recent contribution pace, forecast completion is ${metrics.projectedCompletion}. No investment growth is assumed.`
        : "A completion estimate needs recorded contributions across at least two months; statement transactions are not automatically treated as goal contributions.";
    const increaseText = metrics.schedule === "Complete"
      ? "No monthly increase is needed for this target."
      : metrics.suggestedIncrease === null
        ? "A monthly increase estimate needs a target date and contribution history across at least two months."
        : `Consider adding about ${money(metrics.suggestedIncrease)} per month above your recent average to meet the target date.`;
    return [
      { title: `${formatGoalName(goal.name)} · Schedule`, value: metrics.schedule, text: "Compared with a straight-line path from the goal's creation date to its target date." },
      { title: `${formatGoalName(goal.name)} · Funding concentration`, value: concentration, text: "High concentration is flagged when one linked asset provides at least 70% of the current goal balance." },
      { title: `${formatGoalName(goal.name)} · Forecast`, value: metrics.schedule === "Complete" ? "Goal funded" : metrics.projectedCompletion || "Not enough contribution history", text: `${forecastText} ${increaseText}` }
    ];
  });
  return [...insights, ...goalInsights]
    .map((insight) => `<article class="card insight-card"><div class="insight-symbol">✦</div><h3>${escapeHtml(insight.title)}</h3><strong class="insight-value">${insight.sensitive ? sensitiveIncome(insight.value) : escapeHtml(insight.value)}</strong><p>${escapeHtml(insight.text)}</p></article>`)
    .join("");
}

export function renderAIInsights({ demo, data }) {
  return `${pageHeading({
    eyebrow: demo ? "Preview only" : "Private and consent-based",
    title: "AI insights",
    description: demo
      ? "Illustrative observations based on sample data. This is not financial advice."
      : "Basic calculations use your saved records only. No AI provider or financial data is sent to an AI service.",
    action: demo ? '<span class="sample-label">Sample data</span>' : ""
  })}
    <div class="insight-grid">${demo ? demoInsightCards() : privateInsightCards(data)}</div>
    <section class="card insight-disclosure">${sectionTitle("Your data stays private", '<span class="insight-mark">✦</span>')}<p>${demo
      ? "The demo insights are prewritten examples and are not calculated from a real account."
      : "AI recommendations are not enabled. Any future AI feature should run through a trusted server-side integration and require your explicit consent."}</p></section>`;
}
