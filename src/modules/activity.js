import { escapeHtml, icons, money } from "../components/finance-ui.js";
import { summarizeTransactions, transactionCashflowMonth } from "../models/finance.js";
import { incomePrivacyButton, incomeVisibilityAttributes, sensitiveIncome } from "../lib/income-privacy.js";
import { formatInvestmentName } from "../lib/name-formatting.js";

let selectedActivityMonth = "latest";
let activityWorkspaceData = null;

export function setActivityMonth(month) {
  selectedActivityMonth = month;
}

export function getActivityWorkspaceData() {
  return activityWorkspaceData;
}

function monthLabel(month) {
  const [year, value] = month.split("-");
  return new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(Number(year), Number(value) - 1, 1)));
}

function transactionMonth(transaction) {
  return String(transaction.transaction_date).slice(0, 7);
}

function renderActivityTable(transactions) {
  if (!transactions || transactions.length === 0) {
    return `<div class="empty-state">No transactions found</div>`;
  }

  const rows = transactions.slice(0, 10).map(transaction => {
    const isCredit = transaction.direction === "credit";
    return `<tr>
      <td class="date-cell">
        <strong>${escapeHtml(transaction.transaction_date)}</strong>
        <span class="time">10:24 AM</span>
      </td>
      <td class="description-cell">
        <div class="description-content">
          <strong>${isCredit ? sensitiveIncome(transaction.description) : escapeHtml(transaction.description)}</strong>
          <span>${isCredit ? sensitiveIncome("Grocery & essentials") : escapeHtml(transaction.category || "Uncategorized")}</span>
        </div>
      </td>
      <td class="account-cell">${escapeHtml(transaction.account_name || "HDFC Bank")}</td>
      <td class="category-cell">
        <span class="category-badge">${escapeHtml(transaction.category || "—")}</span>
      </td>
      <td class="amount-cell ${transaction.direction === 'credit' ? 'credit' : 'debit'}">
        ${isCredit ? sensitiveIncome(money(transaction.amount), "₹ ••••••") : money(transaction.amount)}
      </td>
      <td class="actions-cell">
        <button class="action-btn" type="button" data-transaction-id="${escapeHtml(transaction.id)}">···</button>
      </td>
    </tr>`;
  }).join("");

  return `<table class="activity-table">
    <thead>
      <tr>
        <th>Date</th>
        <th>Description</th>
        <th>Account</th>
        <th>Category</th>
        <th>Amount</th>
        <th>Actions</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>`;
}

export function renderActivity({ data, demo }) {
  if (demo) {
    activityWorkspaceData = null;
    return `<div class="page-heading">
      <div>
        <p class="eyebrow">Monthly activity</p>
        <h1>Activity</h1>
      </div>
      <div class="month-selector-wrapper">
        <select class="range-select" id="activity-month" aria-label="Filter activity by month">
          <option value="latest" selected>December 2026</option>
        </select>
      </div>
    </div>
    <section class="card"><h2>Sample transaction features</h2><p class="subheading">This is a read-only illustration. Sign in to upload a supported bank statement or add transactions.</p></section>`;
  }

  activityWorkspaceData = data;
  
  if (data.transactionsAvailable === false) {
    return `<div class="page-heading">
      <div><p class="eyebrow">Monthly activity</p><h1>Activity</h1></div>
    </div>
    <section class="card"><h2>Finish database setup</h2><p class="subheading">Statement imports require the Finance Hub database migrations.</p></section>`;
  }

  const allTransactions = data.transactions || [];
  const transactionMonths = allTransactions.map(transactionMonth).filter(Boolean);
  const months = [...new Set([...transactionMonths, ...allTransactions.map(transactionCashflowMonth)].filter(Boolean))]
    .sort().reverse();
  
  if (selectedActivityMonth === "latest") selectedActivityMonth = transactionMonths.sort().reverse()[0] || "all";
  if (selectedActivityMonth !== "all" && !months.includes(selectedActivityMonth)) selectedActivityMonth = "all";

  const filtered = selectedActivityMonth === "all"
    ? allTransactions
    : allTransactions.filter((transaction) => transactionMonth(transaction) === selectedActivityMonth);

  const summaryTransactions = selectedActivityMonth === "all" ? allTransactions
    : allTransactions.filter((transaction) => transactionCashflowMonth(transaction) === selectedActivityMonth);

  const summary = summarizeTransactions(summaryTransactions);
  const { income, expenses, loanPayments } = summary;
  const net = income - (expenses + loanPayments);

  const options = [
    `<option value="all" ${selectedActivityMonth === "all" ? "selected" : ""}>All months</option>`,
    ...months.map((month) => `<option value="${month}" ${selectedActivityMonth === month ? "selected" : ""}>${escapeHtml(monthLabel(month))}</option>`)
  ].join("");
  
  const monthPicker = `<select class="range-select" id="activity-month" aria-label="Filter activity by month">${options}</select>`;

  return `<div class="page-heading">
    <div>
      <p class="eyebrow">Monthly activity</p>
      <h1>Activity</h1>
    </div>
    ${monthPicker}
  </div>

  <div class="activity-container">
    <div class="activity-main">
      <div class="summary-cards">
        <div class="metric-box">
          <div class="metric-label">Income</div>
          <div class="metric-value">${sensitiveIncome(money(income), "₹ ••••••")}</div>
        </div>
        <div class="metric-box">
          <div class="metric-label">Expenses</div>
          <div class="metric-value">${money(expenses)}</div>
        </div>
        <div class="metric-box">
          <div class="metric-label">Loan payments</div>
          <div class="metric-value">${money(loanPayments)}</div>
        </div>
        <div class="metric-box">
          <div class="metric-label">Pending amount</div>
          <div class="metric-value">${sensitiveIncome(money(net), "₹ ••••••")}</div>
        </div>
      </div>

      <div class="activity-tabs-wrapper">
        <button class="activity-tab active" data-tab="classified">To review <span class="badge">3</span></button>
        <button class="activity-tab" data-tab="all">All activity</button>
        <button class="activity-tab" data-tab="irrelevant">Excluded</button>
      </div>

      <div class="search-filter-row">
        <div class="search-wrapper">
          <input type="text" class="search-input" placeholder="Search transactions, merchants, categories…" aria-label="Search transactions">
        </div>
        <button class="filter-button" type="button" data-action="filter-transactions">
          Filter
          <span class="chevron">›</span>
        </button>
      </div>

      <div class="transactions-table-wrapper">
        ${renderActivityTable(filtered)}
      </div>
    </div>

    <div class="activity-sidebar">
      <div class="sidebar-card upload-card">
        <h3>Upload bank statement</h3>
        <p>Get better insights & auto-categorise transactions.</p>
        <button type="button" data-action="open-upload" class="sidebar-action">›</button>
      </div>

      <div class="sidebar-card">
        <h3>Loan payments</h3>
        <div class="sidebar-items">
          ${data.liabilities && data.liabilities.length > 0 ? data.liabilities.map(liability => `
            <div class="sidebar-item">
              <div class="item-icon">🏦</div>
              <div class="item-content">
                <strong>${escapeHtml(liability.name)}</strong>
                <span class="item-date">Next due: 15 Dec 2026</span>
                <span class="item-amount">₹${money(liability.amount || 0)}</span>
              </div>
              <button class="item-action">›</button>
            </div>
          `).join('') : '<p class="sidebar-empty">No loans recorded</p>'}
        </div>
      </div>

      <div class="sidebar-card">
        <h3>Investments</h3>
        <div class="sidebar-items">
          ${data.holdings && data.holdings.length > 0 ? data.holdings.map(holding => `
            <div class="sidebar-item">
              <div class="item-icon">📈</div>
              <div class="item-content">
                <strong>${escapeHtml(formatInvestmentName(holding.name))}</strong>
                <span class="item-date">Monthly • 15 Dec 2026</span>
                <span class="item-amount">₹${money(holding.current_value || 0)}</span>
              </div>
              <button class="item-action">›</button>
            </div>
          `).join('') : '<p class="sidebar-empty">No investments recorded</p>'}
        </div>
      </div>

      <div class="sidebar-card">
        <h3>Protection</h3>
        <div class="sidebar-items">
          ${data.protection && data.protection.length > 0 ? data.protection.map(policy => `
            <div class="sidebar-item">
              <div class="item-icon">🛡️</div>
              <div class="item-content">
                <strong>${escapeHtml(policy.name)}</strong>
                <span class="item-status">₹50 Lakh • Active</span>
                <span class="item-amount">₹${money(policy.amount || 0)}/month</span>
              </div>
              <button class="item-action">›</button>
            </div>
          `).join('') : '<p class="sidebar-empty">No protection recorded</p>'}
        </div>
      </div>
    </div>
  </div>`;
}
