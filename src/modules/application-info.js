import { pageHeading, escapeHtml, preciseMoney } from "../components/finance-ui.js";
import { incomePrivacyButton } from "../lib/income-privacy.js";
import { banks } from "../lib/document-validation.js";
import { isBankAssetAccount } from "../models/finance.js";
import packageInfo from "../../package.json" with { type: "json" };

export const clearableSections = {
  transactions: {
    label: "Expenses and transaction history",
    description: "Deletes all statement and Quick Add transactions, including income, investments, premiums and EMIs, plus saved monthly cashflow, bank import and reconciliation history. Linked salary, investment and loan balances are reversed. Bank verification remains."
  },
  investments: {
    label: "Investments",
    description: "Deletes holdings, RDs, FDs and brokerage accounts and their goal assignments. Savings accounts are cleared separately under Bank accounts. Linked transactions or liabilities must be unlinked first. Broker connections remain and a later sync may restore holdings."
  },
  retirement: {
    label: "Retirement",
    description: "Deletes retirement accounts, their goal assignments, and EPF passbook import and verification history. Linked transactions must be removed or reclassified first."
  },
  protection: {
    label: "Protection",
    description: "Deletes insurance policies. Statement premium payments shown in Protection must be removed or reclassified in Expenses first. Quick Add payment history remains in Expenses."
  },
  goals: {
    label: "Goals",
    description: "Deletes all goals, goal contributions and asset assignments, including archived goals. Assets remain. Transactions linked to goals must be reassigned or deleted first."
  },
  liabilities: {
    label: "Liabilities",
    description: "Deletes recorded loans and liabilities. Linked EMI transactions must be removed or reclassified in Expenses first. Other transaction history remains."
  },
  bank_accounts: {
    label: "Bank accounts",
    description: "Deletes bank, savings and current accounts and their associated bank import and verification history. Accounts linked to transactions, goals or investments must be unlinked first."
  }
};

export function renderGlobalDisclaimer() {
  return `<footer class="app-disclaimer">
    <strong>Finance Hub</strong><span>Developed by Suhas Kulkarni.</span>
    <span>This application is intended for personal and invite-only use by a restricted group of trusted users.</span>
    <span>Unauthorized access, sharing, or distribution is prohibited.</span>
    <span>All financial data remains private to the authenticated user.</span>
    <span>Version: ${escapeHtml(packageInfo.version)}</span>
  </footer>`;
}

export function renderPrivacyNotice() {
  return `<section class="card info-card" aria-labelledby="privacy-title">
    <h2 id="privacy-title">Privacy and security guidelines</h2>
    <p>Your bank statements, investments, goals, insurance policies and portfolio information are accessible only to your authenticated account and are protected using application security controls and user-level access restrictions.</p>
    <p>Keep your password private, sign out on shared devices, and check documents before importing. Income masking is a screen-privacy feature, not a separate security boundary.</p>
    <p>Your privacy matters. Account-level protections are in place, and authorized administrators and hosting providers may have access when managing the service.</p>
  </section>`;
}

export function renderAbout() {
  return `${pageHeading({ eyebrow: "About", title: "About Finance Hub", description: "A personal wealth management platform." })}
    <section class="card info-card">
      <h2>Finance Hub</h2>
      <dl class="about-details">
        <div><dt>Developer</dt><dd>Suhas Kulkarni</dd></div>
        <div><dt>Purpose</dt><dd>Personal Wealth Management Platform</dd></div>
        <div><dt>Access Model</dt><dd>Invite Only</dd></div>
        <div><dt>Privacy</dt><dd>Each user can access only their own data.</dd></div>
        <div><dt>Version</dt><dd>${escapeHtml(packageInfo.version)}</dd></div>
      </dl>
      <h3>Features</h3>
      <ul><li>Expense Tracking</li><li>Investments</li><li>Goals</li><li>Protection</li><li>Liabilities</li><li>Portfolio Tracking</li></ul>
    </section>
    ${renderPrivacyNotice()}`;
}

export function renderInstallGuide() {
  return `${pageHeading({ eyebrow: "Add to Home Screen", title: "Install App", description: "Add Finance Hub to your device for quick access." })}
    <div class="install-guides">
      <section class="card info-card"><h2>Install on iPhone</h2><ol>
        <li>Open Finance Hub in Safari.</li>
        <li>Tap the Share button.</li>
        <li>Scroll down.</li>
        <li>Select Add to Home Screen.</li>
        <li>Tap Add.</li>
        <li>Finance Hub will appear as an app icon on your Home Screen.</li>
      </ol></section>
      <section class="card info-card"><h2>Install on Android</h2><ol>
        <li>Open Finance Hub in Chrome.</li>
        <li>Tap the browser menu (three dots).</li>
        <li>Select Install App or Add to Home Screen.</li>
        <li>Confirm installation.</li>
        <li>Finance Hub will appear as an app icon on your Home Screen.</li>
      </ol></section>
    </div>`;
}

export function renderFinancialHealthGuide(score = "") {
  return `${pageHeading({ eyebrow: "How it works", title: "Financial Health Score", description: "Understand how your score is calculated from your recorded financial data." })}
    ${score}
    <section class="card info-card">
      <h2>Overall score: 100 points</h2>
      <p>The total is the sum of emergency fund (30), insurance protection (20), debt management (25), and investment discipline (25). Proportional component scores are rounded down to one decimal place. When a component cannot be calculated, it contributes 0 and its message explains what is missing. The score is based on available data, not financial advice.</p>
      <p>Each component uses the same colours as the overall score, based on the percentage of its maximum points: below 10% dark red, 10% to below 30% red, 30% to below 50% yellow, 50% to below 70% light green, and 70% or more dark green.</p>
    </section>
    <section class="card info-card">
      <h2>Emergency fund: 30 points</h2>
      <p>Months covered = funds allocated to active emergency goals ÷ average monthly recorded salary. Funds linked to EPF and NPS are excluded. The average uses up to the latest three months with recorded salary, including the current month through today. Quick Add salary is counted in its selected budget month. At least one month of salary is needed when funds are present. Goals shows a suggested total of six times this average; it does not change your saved goal target.</p>
      <p>Points = 30 × emergency funds ÷ six months of average salary, capped at 30. For example, three months earns 15 points.</p>
      <p>No emergency funds earns 0 points. Missing or invalid linked asset values prevent calculation.</p>
    </section>
    <section class="card info-card">
      <h2>Insurance protection: 20 points</h2>
      <p>Points depend on policy types recorded in Protection, not coverage amounts. Multiple policies in one group do not earn extra points.</p>
      <ul><li>Health: 8 points for personal, corporate, family floater, or senior citizen health insurance.</li><li>Term: 8 points for personal or corporate term insurance.</li><li>Life: 2 points for personal or corporate life, endowment, money-back, whole life, ULIP, or annuity insurance.</li><li>Vehicle: 2 points for car, bike, or other motor insurance combined.</li></ul>
    </section>
    <section class="card info-card">
      <h2>Debt management: 25 points</h2>
      <p>Without a salary recorded for this month, this component scores 0. Salary is counted through today in its budget month, including Quick Add or salary-classified statement transactions.</p>
      <p>For each liability with a positive EMI amount that is due through today, the app adds this month's linked EMI transactions through today and compares them with its recorded EMI amount. Missing or partial payments are listed by liability. Liabilities with no due date are included; a recorded next due date after today is not treated as missing.</p>
      <p>With salary recorded, points = 25 × total recorded EMI payments ÷ total due EMI amounts. Each liability's payment is capped at its due amount, so overpaying one loan cannot make up for another. No expected EMIs earns 25 points.</p>
      <p>If salary data, transactions, or required EMI classifications are unavailable, the score cannot be calculated.</p>
    </section>
    <section class="card info-card">
      <h2>Investment discipline: 25 points</h2>
      <p>Configure a funding schedule per investment in Investments: monthly, quarterly, yearly, or flexible. Existing investments require setup; amounts and dates are never assumed. Only assets linked to active, under-target goals are checked, and shared assets count once. Flexible funding does not affect discipline.</p>
      <p>For the current and previous two calendar months, check only installments whose due date has arrived. Each completion is paid amount ÷ expected amount, capped at 100%. Payments after the previous due date through this due date count; late payments and overpayments do not make up other installments. Due days beyond a month's end use its last day. Changing a schedule recalculates this window.</p>
      <p>Points = 25 × average installment completion. For EPF/NPS, each latest balance-growth check contributes one completion (100% for an increase, 0% otherwise), not a monthly contribution requirement. Missing comparison data prevents calculation.</p>
      <p>Statement investment links identify the asset. Quick Add entries use their selected broker holding; goal-only entries count only when the goal has exactly one non-retirement asset. Matched entries count once using the statement amount and classification. Missing schedules or required data show N/A. If nothing is due, show No scheduled contributions due, not automatic full points.</p>
    </section>`;
}

export function renderSettings({ demo, data = {} }) {
  const accounts = (data.accounts || []).filter(isBankAssetAccount);
  const bankOptions = [...banks].sort((a, b) => a.name.localeCompare(b.name))
    .map((bank) => `<option value="${escapeHtml(bank.name)}">${escapeHtml(bank.name)}</option>`).join("");
  return `${pageHeading({ eyebrow: "Your workspace", title: "Settings", description: "Manage privacy, documents and access to your workspace." })}
    <div class="settings-grid">
      <section class="card info-card"><h2>Bank accounts</h2>
        <p>Set an opening date to track assigned transactions against the saved balance. Quick Add salary is already added to its selected account. Unassigned transactions and statement imports do not change balances.</p>
        ${demo ? "<p>Bank account management is available in your private workspace.</p>" : `
          ${accounts.length ? `<ul class="settings-bank-list">${accounts.map((account) => `<li><span>${escapeHtml(account.name)}: ${preciseMoney(account.balance)}</span>
            <span class="settings-actions"><button class="link-button" type="button" data-action="edit-bank-account" data-account-id="${escapeHtml(account.id)}" aria-label="Edit ${escapeHtml(account.name)}">Edit</button>
            <button class="link-button" type="button" data-action="delete-bank-account" data-account-id="${escapeHtml(account.id)}" aria-label="Delete ${escapeHtml(account.name)}">Delete</button>
            ${account.balance_tracking_start_date ? `<span>Tracking from ${escapeHtml(account.balance_tracking_start_date)}</span>` : `<button class="link-button" type="button" data-action="start-bank-tracking" data-account-id="${escapeHtml(account.id)}">Set opening date</button>`}</span></li>`).join("")}</ul>` : "<p>No bank accounts added yet.</p>"}
          <p>Accounts linked to transactions, goals or document history cannot be deleted. Bank and account digits cannot be changed after statement verification or import.</p>
          <button class="secondary-button" type="button" data-action="add-bank-account">Add bank account</button>`}
      </section>
      <section class="card info-card"><h2>Privacy</h2>
        <p>Statement category memory is stored in this browser as merchant fingerprints. Hashing is not encryption.</p>
        <button class="secondary-button" type="button" data-action="clear-category-memory">Clear saved categories</button>
      </section>
      <section class="card info-card"><h2>Statements and accounts</h2>
        <p>Bank statements and EPF passbooks are processed in your browser and aren't stored as files.</p>
        <div class="settings-actions"><button class="secondary-button" type="button" data-page="expenses">Bank statements</button>
          <button class="secondary-button" type="button" data-page="epf-passbook">EPF passbooks</button>
          <button class="secondary-button" type="button" data-page="investments">Investment accounts</button></div>
      </section>
      <section class="card info-card"><h2>Account and application</h2>
        <p>Manage your session from the workspace menu. Password recovery is available on the sign-in screen.</p>
        <div class="settings-actions"><button class="secondary-button" type="button" data-page="about">About and privacy</button>
          <button class="secondary-button" type="button" data-page="install">Install App</button></div>
      </section>
      <section class="card info-card"><h2>Clear financial data</h2>
        <p>Permanently delete your financial records and import history. Your sign-in, settings and connections stay. Connected services may restore data when synced again.</p>
        ${demo ? "<p>Available in your private workspace only.</p>" : '<button class="danger-button" type="button" data-action="open-financial-reset">Clear financial data</button>'}
      </section>
      <section class="card info-card"><h2>Clear a section</h2>
        <p>Clear selected records without clearing the entire workspace. Linked records may need attention first. Health snapshots are removed; transaction, asset and liability clears also remove net worth snapshots.</p>
        ${demo ? "<p>Available in your private workspace only.</p>" : `<div class="settings-actions">${Object.entries(clearableSections).map(([key, section]) =>
          `<button class="secondary-button" type="button" data-action="open-section-reset" data-section="${key}">Clear ${escapeHtml(section.label)}</button>`).join("")}</div>`}
      </section>
    </div>
    ${demo ? "" : `<dialog class="finance-dialog" id="bank-account-dialog" aria-labelledby="bank-account-title">
      <form class="finance-dialog-form" id="bank-account-form">
        <div class="finance-dialog-header"><h2 id="bank-account-title" tabindex="-1" autofocus>Bank account</h2></div>
        <label class="form-field"><span>Bank</span><select name="institution" required><option value="">Choose a bank</option>${bankOptions}</select></label>
        <label class="form-field"><span>Last four account digits</span><input name="suffix" type="text" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required></label>
        <label class="form-field"><span>Current balance (₹)</span><input name="balance" type="number" min="0" step="0.01" inputmode="decimal" required></label>
        <p class="statement-upload-note">Enter the bank balance, including any salary already received. When editing, enter the current available balance. Bank and account digits cannot be changed after statement verification or import.</p>
        <p class="finance-dialog-error" role="alert" hidden></p>
        <div class="finance-dialog-footer"><button class="secondary-button" type="button" data-action="cancel-bank-account">Cancel</button><button class="primary-button" type="submit">Save account</button></div>
      </form>
    </dialog><dialog class="finance-dialog" id="bank-tracking-dialog" aria-labelledby="bank-tracking-title">
      <form class="finance-dialog-form" id="bank-tracking-form">
        <div class="finance-dialog-header"><h2 id="bank-tracking-title">Set opening date</h2></div>
        <p>The saved balance is the opening balance. Choose the date from which you will assign transactions not already included in that balance. Salary already added to the balance must not be assigned again. The opening date cannot be changed after setup.</p>
        <label class="form-field"><span>Opening date</span><input name="start_date" type="date" required></label>
        <p class="finance-dialog-error" role="alert" hidden></p>
        <div class="finance-dialog-footer"><button class="secondary-button" type="button" data-action="cancel-bank-tracking">Cancel</button><button class="primary-button" type="submit">Start tracking</button></div>
      </form>
    </dialog><dialog class="finance-dialog" id="section-reset-dialog" aria-labelledby="section-reset-title">
      <form class="finance-dialog-form" id="section-reset-form">
        <div class="finance-dialog-header"><h2 id="section-reset-title"></h2></div>
        <p data-section-reset-description></p>
        <p data-section-reset-snapshots></p>
        <p>This cannot be undone. Your sign-in, settings and connections remain.</p>
        <label class="form-field"><span>Type DELETE to confirm</span><input name="confirmation" autocomplete="off" required></label>
        <p class="finance-dialog-error" role="alert" hidden></p>
        <div class="finance-dialog-footer"><button class="secondary-button" type="button" data-action="cancel-section-reset">Cancel</button><button class="danger-button" type="submit">Clear section</button></div>
      </form>
    </dialog><dialog class="finance-dialog" id="financial-reset-dialog" aria-labelledby="financial-reset-title">
      <form class="finance-dialog-form" id="financial-reset-form">
        <div class="finance-dialog-header"><h2 id="financial-reset-title">Clear all financial data?</h2></div>
        <p>This permanently deletes your transactions, financial accounts, investments, retirement funds, goals, liabilities, policies, snapshots and import history. This cannot be undone.</p>
        <p>Your sign-in, settings and connections remain. Linked services may import data again when synced.</p>
        <label class="form-field"><span>Type DELETE to confirm</span><input name="confirmation" autocomplete="off" required></label>
        <p class="finance-dialog-error" role="alert" hidden></p>
        <div class="finance-dialog-footer financial-reset-actions"><button class="secondary-button" type="button" data-action="cancel-financial-reset">Cancel</button><button class="danger-button" type="submit">Delete all financial data</button></div>
      </form>
    </dialog>`}`;
}

export function renderOnboarding(showPrivacy = false) {
  return `<section class="card onboarding-card" aria-labelledby="onboarding-title">
    <p class="eyebrow">Private workspace</p>
    <h1 id="onboarding-title">Welcome to Finance Hub</h1>
    <p>Developed by Suhas Kulkarni</p>
    <p>This is a private invite-only financial management platform.</p>
    <p>Your financial information is visible only to you.</p>
    <p>Please review the privacy and security guidelines before proceeding.</p>
    ${showPrivacy ? renderPrivacyNotice() : ""}
    <p class="finance-dialog-error" role="alert" id="onboarding-error" hidden></p>
    <div class="onboarding-actions">
      <button class="primary-button" type="button" data-action="complete-onboarding">Continue</button>
      <button class="secondary-button" type="button" data-action="onboarding-privacy">${showPrivacy ? "Hide Privacy Policy" : "View Privacy Policy"}</button>
    </div>
  </section>`;
}
