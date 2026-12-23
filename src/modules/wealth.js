import { metricCard, metricGrid, money, pageHeading, sectionTitle } from "../components/finance-ui.js";
import { calculateNetWorth } from "../models/finance.js";
import { calculateOverviewWealthAllocation } from "../models/goals.js";
import { renderWealthAllocation } from "./dashboard.js";

export function renderWealth({ demo, data = {} }) {
  const heading = pageHeading({ eyebrow: "Your financial picture", title: "Wealth", description: "Review your assets, retirement and liabilities in one place." });
  const navigation = `<div class="wealth-navigation">
    <button class="card wealth-nav-card" type="button" data-page="investments"><strong>Accounts and investments</strong><span>Deposits, savings, holdings and goal allocations</span><b>View investments →</b></button>
    <button class="card wealth-nav-card" type="button" data-page="retirement"><strong>Retirement</strong><span>EPF, NPS and passbook updates</span><b>View retirement →</b></button>
    <button class="card wealth-nav-card" type="button" data-page="liabilities"><strong>Liabilities</strong><span>Loans, outstanding principal and EMI tracking</span><b>View liabilities →</b></button>
  </div>`;
  if (demo) return `${heading}<p class="subheading">Explore the sample investment, retirement and liability pages below.</p>${navigation}`;

  const { accounts = [], holdings = [], retirementAccounts = [], liabilities = [], goals = [] } = data;
  const totals = calculateNetWorth({ accounts, holdings, retirementAccounts, liabilities });
  const allocation = calculateOverviewWealthAllocation({ accounts, holdings, retirementAccounts, goals }, totals.totalAssets);
  return `${heading}
    ${metricGrid([
      metricCard("Total assets", money(totals.totalAssets), "Includes emergency and retirement funds"),
      metricCard("Liabilities", money(totals.totalLiabilities), "Outstanding loan principal"),
      metricCard("Net worth", money(totals.netWorth), "Total assets minus liabilities")
    ])}
    <section class="card metric-card wealth-overview-allocation">${sectionTitle("Wealth allocation")}
      <p class="subheading">Based on goal wealth types and existing asset allocations. Shared allocations are capped to avoid double counting.</p>
      ${renderWealthAllocation(allocation)}
    </section>
    ${navigation}`;
}
