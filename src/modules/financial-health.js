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
    const points = part.score === null ? 0 : part.score;
    const score = `${points} / ${part.max}`;
    const color = scoreColor(points / part.max * 100);
    return `<div class="health-score-row" title="${escapeHtml(part.detail)}">
      <span>${escapeHtml(part.label)}</span><div class="health-score-result"><strong class="health-score--${color}">${escapeHtml(score)}</strong>${part.hint ? `<small>${escapeHtml(part.hint)}</small>` : ""}</div>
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
