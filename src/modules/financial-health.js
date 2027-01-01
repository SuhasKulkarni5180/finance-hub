import { escapeHtml, sectionTitle } from "../components/finance-ui.js";
import { calculateFinancialHealth } from "../models/financial-health.js";
import { renderFinancialHealthGuide } from "./application-info.js";

function scoreColor(score) {
  if (score === null) return "";
  if (score < 10) return "dark-red";
  if (score < 30) return "red";
  if (score < 50) return "yellow";
  if (score < 70) return "light-green";
  return "dark-green";
}

export function renderFinancialHealth(health, { demo = false, showGuideLink = true } = {}) {
  const rows = health.parts.map((part) => {
    const unavailable = part.score === null && part.displayUnavailable;
    const points = part.score ?? 0;
    const score = unavailable ? `N/A / ${part.max}` : `${points} / ${part.max}`;
    const color = unavailable ? "" : scoreColor(points / part.max * 100);
    return `<div class="health-score-row" title="${escapeHtml(part.detail)}">
      <span>${escapeHtml(part.label)}</span><div class="health-score-result"><strong${color ? ` class="health-score--${color}"` : ""}>${escapeHtml(score)}</strong>${part.hint ? `<small>${escapeHtml(part.hint)}</small>` : ""}</div>
    </div>`;
  }).join("");
  const percentage = health.score === null ? 0 : Math.max(0, Math.min(100, health.score));
  const score = health.score === null ? "N/A" : `${escapeHtml(health.score)} / 100`;
  const color = scoreColor(health.score);
  const content = `<div class="health-score${color ? ` health-score--${color}` : ""}"><span class="health-score-ring" style="--health-percent:${percentage}%"><span>${score}</span></span></div>
    ${health.incomplete ? '<p class="health-note">Based on available data.</p>' : ""}
    <div class="health-score-breakdown">${rows}</div>`;
  const action = demo ? '<span class="sample-label">Sample data</span>'
    : showGuideLink ? '<button class="link-button" type="button" data-page="health-guide">How it works →</button>' : "";
  return `<section class="card health-card">${sectionTitle("Financial Health Score", action)}
    ${content}
  </section>`;
}

export function renderFinancialHealthPage({ demo, data }) {
  const score = demo ? "" : renderFinancialHealth(calculateFinancialHealth(data), { showGuideLink: false });
  return renderFinancialHealthGuide(score);
}

export function getHealthStatus(score) {
  if (score === null) return { status: "No data", description: "Complete your financial profile to calculate your health score." };
  if (score < 30) return { status: "Needs attention", description: "Let's work on improving your financial health. Start by reviewing your emergency fund and insurance coverage." };
  if (score < 50) return { status: "On track", description: "You're making progress. Continue building your emergency fund and managing debt." };
  if (score < 70) return { status: "Good progress", description: "You're on the right track towards your financial goals. Keep going!" };
  return { status: "Excellent", description: "Great job! You're maintaining strong financial health. Keep up the good work!" };
}

export function renderCompactHealthCard(health, { demo = false } = {}) {
  const percentage = health.score === null ? 0 : Math.max(0, Math.min(100, health.score));
  const score = health.score === null ? "N/A" : health.score;
  const color = scoreColor(health.score);
  const { status, description } = getHealthStatus(health.score);
  
  const action = demo ? '<span class="illustrative-label">Illustrative data</span>'
    : '<button class="link-button" type="button" data-page="health-guide">How it works →</button>';
  
  return `<section class="card health-card-compact">
    <div class="card-header">
      <h3>Financial Health Score</h3>
      ${action}
    </div>
    <div class="health-score-compact-container">
      <div class="health-score-compact${color ? ` health-score--${color}` : ""}">
        <span class="health-score-ring-compact" style="--health-percent:${percentage}%">
          <span class="health-score-text"><strong>${score}</strong><span> / 100</span></span>
        </span>
      </div>
      <div class="health-status-section">
        <div class="health-status-title${color ? ` health-score--${color}` : ""}">${escapeHtml(status)}</div>
        <div class="health-status-description">${escapeHtml(description)}</div>
        <button class="link-button" type="button" data-page="health-guide">View breakdown →</button>
      </div>
    </div>
  </section>`;
}
