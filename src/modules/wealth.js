import { metricCard, metricGrid, money, pageHeading, sectionTitle } from "../components/finance-ui.js";
import { calculateNetWorth } from "../models/finance.js";
import { calculateOverviewWealthAllocation } from "../models/goals.js";
import { renderWealthAllocation } from "./dashboard.js";

export function renderWealth({ demo, data = {} }) {
  const heading = pageHeading({ eyebrow: "Concept · Illustrative data", title: "Your Wealth", description: "Grow, protect and plan your money for a secure tomorrow." });

  const { accounts = [], holdings = [], retirementAccounts = [], liabilities = [], goals = [] } = data;
  const totals = calculateNetWorth({ accounts, holdings, retirementAccounts, liabilities });
  const allocation = calculateOverviewWealthAllocation({ accounts, holdings, retirementAccounts, goals }, totals.totalAssets);
  
  // Calculate totals for each category
  const accountsTotal = accounts.reduce((sum, acc) => sum + (acc.balance || 0), 0);
  const investmentsTotal = holdings.reduce((sum, h) => sum + (h.value || 0), 0);
  const retirementTotal = retirementAccounts.reduce((sum, ra) => sum + (ra.balance || 0), 0);
  const liabilitiesTotal = liabilities.reduce((sum, l) => sum + (l.outstandingPrincipal || 0), 0);

  return `${heading}
    <div class="wealth-container">
      <div class="wealth-net-worth-section">
        <div class="card metric-card wealth-net-worth-card">
          <h3 class="metric-card-title">Net Worth <span class="info-icon">ℹ</span></h3>
          <div class="wealth-net-worth-visual">
            <div class="wealth-circular-chart">
              <div class="wealth-circle-content">
                <div class="wealth-circle-amount">${money(totals.netWorth)}</div>
                <div class="wealth-circle-label">/ 100%</div>
              </div>
            </div>
            <div class="wealth-net-worth-breakdown">
              <div class="wealth-breakdown-item">
                <span class="wealth-breakdown-label">Total Assets</span>
                <span class="wealth-breakdown-value">${money(totals.totalAssets)}</span>
              </div>
              <div class="wealth-breakdown-item">
                <span class="wealth-breakdown-label">Total Liabilities</span>
                <span class="wealth-breakdown-value">${money(totals.totalLiabilities)}</span>
              </div>
              <div class="wealth-breakdown-item">
                <span class="wealth-breakdown-label">Net Worth</span>
                <span class="wealth-breakdown-value wealth-net-worth">${money(totals.netWorth)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="wealth-cards-grid">
        <div class="card metric-card wealth-summary-card">
          <div class="wealth-card-header">
            <h4 class="wealth-card-title">🏦 Bank Accounts</h4>
            <span class="wealth-card-label">Illustrative data</span>
          </div>
          <div class="wealth-card-amount">${money(accountsTotal)}</div>
          <div class="wealth-card-subtitle">Savings & Current</div>
          <button class="wealth-card-link">→</button>
        </div>

        <div class="card metric-card wealth-summary-card">
          <div class="wealth-card-header">
            <h4 class="wealth-card-title">📈 Investments</h4>
            <span class="wealth-card-label">Illustrative data</span>
          </div>
          <div class="wealth-card-amount">${money(investmentsTotal)}</div>
          <div class="wealth-card-subtitle">Mutual Funds & Others</div>
          <button class="wealth-card-link">→</button>
        </div>

        <div class="card metric-card wealth-summary-card">
          <div class="wealth-card-header">
            <h4 class="wealth-card-title">🏦 Retirement</h4>
            <span class="wealth-card-label">Illustrative data</span>
          </div>
          <div class="wealth-card-amount">${money(retirementTotal)}</div>
          <div class="wealth-card-subtitle">EPF & Retirement Funds</div>
          <button class="wealth-card-link">→</button>
        </div>

        <div class="card metric-card wealth-summary-card">
          <div class="wealth-card-header">
            <h4 class="wealth-card-title">📋 Liabilities</h4>
            <span class="wealth-card-label">Illustrative data</span>
          </div>
          <div class="wealth-card-amount">${money(liabilitiesTotal)}</div>
          <div class="wealth-card-subtitle">Home Loan</div>
          <button class="wealth-card-link">→</button>
        </div>
      </div>
    </div>

    <section class="card metric-card wealth-allocation-section">
      <div class="wealth-allocation-header">
        <h3 class="metric-card-title">Wealth Allocation</h3>
        <span class="wealth-card-label">Illustrative data</span>
      </div>
      <div class="wealth-allocation-tabs">
        <button class="wealth-tab active" data-tab="accounts">Accounts</button>
        <button class="wealth-tab" data-tab="investments">Investments</button>
        <button class="wealth-tab" data-tab="retirement">Retirement</button>
        <button class="wealth-tab" data-tab="liabilities">Liabilities</button>
      </div>
      <div class="wealth-allocation-content">
        ${renderWealthAllocation(allocation)}
        <div class="wealth-allocation-summary">
          <div class="wealth-allocation-info">
            <strong>Shared goal</strong>
            <span class="wealth-allocation-badge">Home Down Payment</span>
            <span class="wealth-allocation-text">₹4,00,000 of ₹8,00,000 allocated</span>
          </div>
          <div class="wealth-allocation-info">
            <strong>Archived goal</strong>
            <span class="wealth-allocation-badge">Europe Trip</span>
            <span class="wealth-allocation-text">₹75,000 of ₹2,00,000</span>
          </div>
          <p class="wealth-allocation-note">Your wealth is transparently allocated across your goals.</p>
          <a href="#" class="wealth-allocation-link">View goals →</a>
        </div>
      </div>
    </section>

    <section class="card metric-card wealth-details-section">
      <div class="wealth-details-header">
        <h3 class="metric-card-title">Your Wealth Details</h3>
        <span class="wealth-card-label">Illustrative data</span>
      </div>
      <div class="wealth-details-list">
        <div class="wealth-detail-item">
          <div class="wealth-detail-icon">🏦</div>
          <div class="wealth-detail-info">
            <h4 class="wealth-detail-title">State Bank of India Savings Account</h4>
            <p class="wealth-detail-meta">Savings • •••• 4587</p>
          </div>
          <div class="wealth-detail-amount">${money(accountsTotal)}</div>
          <span class="wealth-detail-percent">21% of total wealth</span>
          <a href="#" class="wealth-detail-link">View details →</a>
        </div>
        
        <div class="wealth-detail-item">
          <div class="wealth-detail-icon">📈</div>
          <div class="wealth-detail-info">
            <h4 class="wealth-detail-title">Axis Mutual Fund</h4>
            <p class="wealth-detail-meta">Equity Fund • Folio •••• 7321</p>
          </div>
          <div class="wealth-detail-amount">${money(investmentsTotal * 0.5)}</div>
          <span class="wealth-detail-percent">23% of total wealth</span>
          <a href="#" class="wealth-detail-link">View details →</a>
        </div>
        
        <div class="wealth-detail-item">
          <div class="wealth-detail-icon">🏦</div>
          <div class="wealth-detail-info">
            <h4 class="wealth-detail-title">EPF (Employee Provident Fund)</h4>
            <p class="wealth-detail-meta">Provident Fund • UAN •••• 3947</p>
          </div>
          <div class="wealth-detail-amount">${money(retirementTotal)}</div>
          <span class="wealth-detail-percent">25% of total wealth</span>
          <a href="#" class="wealth-detail-link">Upload EPF passbook →</a>
        </div>
        
        <div class="wealth-detail-item">
          <div class="wealth-detail-icon">📋</div>
          <div class="wealth-detail-info">
            <h4 class="wealth-detail-title">Home Loan</h4>
            <p class="wealth-detail-meta">HDFC Bank • Loan No. •••• 6123</p>
          </div>
          <div class="wealth-detail-amount">${money(liabilitiesTotal)}</div>
          <span class="wealth-detail-percent">13% of total wealth</span>
          <a href="#" class="wealth-detail-link">View details →</a>
        </div>
      </div>
    </section>`;
}
