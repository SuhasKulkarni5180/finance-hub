import { escapeHtml } from "../components/finance-ui.js";

const demoFeatures = [
  { page: "expenses", title: "Expenses and salary", description: "Statement imports, Quick Add, salary reserve, and credit-card bill splits." },
  { page: "liabilities", title: "Liabilities and EMIs", description: "Track loans and link recorded EMI payments." },
  { page: "investments", title: "Investments", description: "Review holdings, deposits, goal allocations, and broker connections." },
  { page: "goals", title: "Financial goals", description: "Plan targets and link assets including RDs and FDs to goals." },
  { page: "protection", title: "Protection", description: "Organize insurance policies, coverage, and premiums." },
  { page: "retirement", title: "Retirement", description: "Track EPF and NPS accounts and passbook imports." },
  { page: "insights", title: "Insights", description: "See illustrative insights and privacy information." },
  { page: "health-guide", title: "Financial health", description: "Understand the score and its four components." }
];

export function renderDemoGuide() {
  const cards = demoFeatures.map((feature) => `<article class="demo-feature">
    <h3>${escapeHtml(feature.title)}</h3><p>${escapeHtml(feature.description)}</p>
    <button class="link-button" type="button" data-page="${escapeHtml(feature.page)}">Explore ${escapeHtml(feature.title)}</button>
  </article>`).join("");
  return `<section class="card demo-guide" aria-labelledby="demo-guide-title">
    <div><p class="eyebrow">Start here</p><h2 id="demo-guide-title">Explore Finance Hub</h2>
      <p class="subheading">Watch the narrated walkthrough with captions and explore the sample pages below. Figures are illustrative; no real accounts are connected.</p></div>
    <video class="demo-video" controls preload="metadata" playsinline aria-label="Finance Hub sample feature walkthrough">
      <source src="demo/finance-hub-tour.webm?v=2" type="video/webm">
      <track kind="captions" label="English" srclang="en" src="demo/finance-hub-captions.vtt?v=2" default>
      Your browser cannot play this video. <a href="demo/finance-hub-tour.webm?v=2">Download the walkthrough</a>.
    </video>
    <details class="demo-transcript"><summary>Read the video transcript</summary><ol>
      <li>Overview brings together sample net worth, goals, cash flow, and the financial health score.</li>
      <li>Expenses organizes statement transactions, Quick Add, salary reserve warnings, and bill splits.</li>
      <li>When a bank debit contains CC BillPay, select Split. Allocate the bill to expenses, protection, investments, or an EMI linked to a liability. Save when the total reaches the displayed amount. The original becomes irrelevant; only the allocations count.</li>
      <li>Liabilities tracks balances, scheduled installments, and estimated loan principal.</li>
      <li>Investments show sample recurring and fixed deposits linked to education and home purchase goals.</li>
      <li>Goals show how recurring and fixed deposits contribute toward education and a home purchase.</li>
      <li>Protection summarizes insurance policies, premiums, and coverage.</li>
      <li>Retirement shows a sample EPF account and contribution. In your private workspace, a supported EPFO passbook can be processed locally.</li>
      <li>Insights are examples in this demo. Privacy controls and private data access require signing in.</li>
    </ol></details>
    <div class="demo-feature-grid">${cards}</div>
  </section>`;
}
