import { escapeHtml, pageHeading, preciseMoney } from "../components/finance-ui.js";
import { calculateNetWorth, isBankAssetAccount, isNetWorthAssetAccount } from "../models/finance.js";
import { calculateOverviewWealthAllocation } from "../models/goals.js";
import { renderWealthAllocation } from "./dashboard.js";

function summaryCard(title, value, description, page, demo, detail = "") {
  return `<div class="card metric-card wealth-summary-card">
    <div class="wealth-card-header"><h4 class="wealth-card-title">${title}</h4>${demo ? '<span class="wealth-card-label">Sample data</span>' : ""}</div>
    <div class="wealth-card-amount">${preciseMoney(value)}</div>
    <div class="wealth-card-subtitle">${description}</div>
    ${detail}
    ${page ? `<button class="wealth-card-link" type="button" data-page="${page}" aria-label="View ${title}">→</button>` : ""}
  </div>`;
}

function detailRow(name, type, value, page) {
  const destination = { expenses: "Activity", investments: "Investments", retirement: "Retirement", liabilities: "Liabilities" }[page];
  return `<div class="wealth-detail-item">
    <div class="wealth-detail-info"><h4 class="wealth-detail-title">${escapeHtml(name)}</h4><p class="wealth-detail-meta">${type}</p></div>
    <div class="wealth-detail-amount">${preciseMoney(value)}</div>
    <button class="wealth-detail-link" type="button" data-page="${page}">Open ${destination} →</button>
  </div>`;
}

export function renderWealth({ demo, data = {} }) {
  const heading = pageHeading({
    eyebrow: demo ? "Sample workspace" : "Your financial position",
    title: "Your Wealth",
    description: "Grow, protect and plan your money for a secure tomorrow."
  });
  const { accounts = [], holdings = [], retirementAccounts = [], liabilities = [], goals = [] } = data;
  const totals = calculateNetWorth({ accounts, holdings, retirementAccounts, liabilities });
  const netWorthPercent = totals.totalAssets > 0 && totals.netWorth >= 0
    ? Math.min(100, Math.round(totals.netWorth / totals.totalAssets * 100))
    : null;
  const accountAssets = accounts.filter(isNetWorthAssetAccount);
  const bankAccounts = accountAssets.filter(isBankAssetAccount);
  const accountsTotal = calculateNetWorth({ accounts: bankAccounts }).totalAssets;
  const investmentsTotal = calculateNetWorth({ accounts: accountAssets.filter((account) => !isBankAssetAccount(account)), holdings }).totalAssets;
  const retirementTotal = calculateNetWorth({ retirementAccounts }).totalAssets;
  const allocation = calculateOverviewWealthAllocation({ accounts, holdings, retirementAccounts, goals }, totals.totalAssets);
  const bankSplit = `<div class="wealth-bank-split">${bankAccounts.length
    ? bankAccounts.map((account) => `<div><span>${escapeHtml(account.name)}</span><strong>${preciseMoney(account.balance)}</strong></div>`).join("")
    : "<p>No bank accounts added yet.</p>"}
    <button class="link-button" type="button" data-page="settings">Manage accounts →</button></div>`;
  const details = [
    ...accountAssets.map((account) => detailRow(account.name, "account", calculateNetWorth({ accounts: [account] }).totalAssets,
      ["savings_account", "rd", "fd"].includes(account.account_type) ? "investments" : "expenses")),
    ...holdings.map((holding) => detailRow(holding.name, "investment", calculateNetWorth({ holdings: [holding] }).totalAssets, "investments")),
    ...retirementAccounts.map((account) => detailRow(account.name, "retirement", calculateNetWorth({ retirementAccounts: [account] }).totalAssets, "retirement")),
    ...liabilities.map((liability) => detailRow(liability.name, "liability", calculateNetWorth({ liabilities: [liability] }).totalLiabilities, "liabilities"))
  ];

  return `${heading}
    <div class="wealth-container">
      <div class="wealth-net-worth-section">
        <div class="card metric-card wealth-net-worth-card">
          <h3 class="metric-card-title">Net Worth</h3>
          <div class="wealth-net-worth-visual">
            <div class="wealth-circular-chart">
              <svg class="wealth-circle-ring" viewBox="0 0 100 100" aria-hidden="true">
                <circle class="wealth-circle-track" cx="50" cy="50" r="44"></circle>
                ${netWorthPercent ? `<circle class="wealth-circle-progress" cx="50" cy="50" r="44" pathLength="100" stroke-dasharray="${netWorthPercent} 100"></circle>` : ""}
              </svg>
              <div class="wealth-circle-content">
                <div class="wealth-circle-amount">${preciseMoney(totals.netWorth)}</div>
                <div class="wealth-circle-label">${netWorthPercent === null ? "Net worth" : `${netWorthPercent}% of assets`}</div>
              </div>
            </div>
            <div class="wealth-net-worth-breakdown">
              <div class="wealth-breakdown-item"><span class="wealth-breakdown-label">Total Assets</span><span class="wealth-breakdown-value">${preciseMoney(totals.totalAssets)}</span></div>
              <div class="wealth-breakdown-item"><span class="wealth-breakdown-label">Total Liabilities</span><span class="wealth-breakdown-value">${preciseMoney(totals.totalLiabilities)}</span></div>
              <div class="wealth-breakdown-item"><span class="wealth-breakdown-label">Net Worth</span><span class="wealth-breakdown-value wealth-net-worth">${preciseMoney(totals.netWorth)}</span></div>
            </div>
          </div>
        </div>
      </div>
      <div class="wealth-cards-grid">
        ${summaryCard("Bank Accounts", accountsTotal, "Savings and current accounts", null, demo, bankSplit)}
        ${summaryCard("Investments", investmentsTotal, "Deposits and recorded holdings", "investments", demo)}
        ${summaryCard("Retirement", retirementTotal, "EPF and retirement accounts", "retirement", demo)}
        ${summaryCard("Liabilities", totals.totalLiabilities, "Outstanding principal", "liabilities", demo)}
      </div>
    </div>
    <section class="card metric-card wealth-allocation-section">
      <div class="wealth-allocation-header"><h3 class="metric-card-title">Wealth Allocation</h3></div>
      ${renderWealthAllocation(allocation)}
      <button class="link-button" type="button" data-page="goals">View goals →</button>
    </section>
    <section class="card metric-card wealth-details-section">
      <div class="wealth-details-header"><h3 class="metric-card-title">Your Wealth Details</h3></div>
      <div class="wealth-details-list">${details.length ? details.join("") : '<p class="subheading">No assets or liabilities recorded yet.</p>'}</div>
    </section>`;
}
