import { cacheInvestmentAssets, formatInvestmentGoalAllocations } from "./investments.js";
import { dataTable, escapeHtml, metricCard, metricGrid, money, pageHeading, sectionTitle } from "../components/finance-ui.js";
import { formatInvestmentName } from "../lib/name-formatting.js";
import { getDemoInvestmentData } from "./demo-investments.js";

function renderDemoRetirement() {
  const data = getDemoInvestmentData();
  const assets = cacheInvestmentAssets(data);
  const balanceFor = (type) => data.retirementAccounts
    .filter((account) => account.account_type === type)
    .reduce((sum, account) => sum + Number(account.balance), 0);
  const monthly = 10000 + data.retirementAccounts.reduce((sum, account) => sum + Number(account.monthly_contribution), 0);
  const epf = 1240000 + balanceFor("epf");
  const nps = balanceFor("nps");
  const accountRows = data.retirementAccounts.map((account) => {
    const asset = assets.find((item) => item.recordId === account.id);
    const archived = asset?.goalAllocations.some((allocation) => allocation.status === "archived");
    const action = archived ? '<span class="table-secondary">Restore goal to manage</span>'
      : `<button class="link-button" type="button" data-action="edit-investment-asset" data-asset-type="${escapeHtml(account.account_type)}" data-record-id="${escapeHtml(account.id)}">Edit</button>`;
    return `<tr${archived ? ' class="archived-goal-investment"' : ""}><td>${escapeHtml(formatInvestmentName(account.name))}</td><td>${escapeHtml(account.account_type.toUpperCase())}</td><td>${money(account.balance)}</td><td>${money(account.monthly_contribution)}</td><td>${formatInvestmentGoalAllocations(asset)}</td><td>${action}</td></tr>`;
  });
  return `${pageHeading({
    eyebrow: "Plan for the future",
    title: "Retirement",
    description: "Explore sample EPF and NPS accounts. Changes stay in this demo session.",
    action: '<button class="primary-button" data-action="add-retirement-account">＋ Add sample EPF / NPS account</button>'
  })}
    <p class="subheading">Illustrative sample only. No EPFO account is connected and no personal records are shown. Sign in to add and manage your own EPF or NPS accounts.</p>
    ${metricGrid([
      metricCard("Sample retirement assets", money(epf + nps), `${data.retirementAccounts.length + 1} sample accounts`),
      metricCard("Sample EPF", money(epf), "Employee and employer shares"),
      metricCard("Sample NPS", money(nps), "Pension account balance"),
      metricCard("Sample monthly contributions", money(monthly), "EPF and NPS combined")
    ])}
    <section class="card">${sectionTitle("Sample retirement account")}${dataTable(
      ["ACCOUNT", "TYPE", "CURRENT BALANCE", "MONTHLY CONTRIBUTION", "GOAL"],
      [`<tr><td><strong>Sample EPF account</strong></td><td>EPF</td><td>${money(1240000)}</td><td>${money(10000)}</td><td>No goal assigned</td></tr>`],
      ""
    )}<p class="statement-upload-note">In your private workspace, add an EPF account and review a supported EPFO passbook PDF to update its balance. The file is processed on your device and is not stored.</p></section>
    ${accountRows.length ? `<section class="card">${sectionTitle("Sample accounts you added")}${dataTable(["ACCOUNT", "TYPE", "CURRENT BALANCE", "MONTHLY CONTRIBUTION", "GOAL", "MANAGE"], accountRows, "")}</section>` : ""}
    <dialog class="finance-dialog" id="investment-asset-dialog"></dialog>`;
}

export function renderEpfPassbookPreview({ account, fileName, suggestedBalance, readableText, balanceAsOf, verificationNotice = "" }) {
  const balanceValue = Number.isFinite(suggestedBalance) ? suggestedBalance : "";
  const balanceMessage = Number.isFinite(suggestedBalance)
    ? `A closing balance${balanceAsOf ? ` dated ${escapeHtml(balanceAsOf)}` : ""} was detected. Review it against your passbook before saving.`
    : readableText
      ? "No unambiguous closing balance was detected. Enter the EPF balance shown in your passbook."
      : "This PDF has no readable text (it may be scanned). Enter the EPF balance shown in your passbook.";
  return `<form class="finance-dialog-form" id="epf-passbook-preview-form" data-account-id="${escapeHtml(account.id)}">
    <div class="finance-dialog-header"><div><p class="eyebrow">Local passbook review</p><h2>Confirm EPF balance</h2></div><button class="goal-wizard-close" type="button" aria-label="Close" data-retirement-passbook-close>×</button></div>
    <p class="statement-upload-note">File: <strong>${escapeHtml(fileName)}</strong><br>Account: <strong>${escapeHtml(formatInvestmentName(account.name))}</strong></p>
    ${verificationNotice ? `<p class="statement-upload-note" role="status">${escapeHtml(verificationNotice)}</p>` : ""}
    <p class="statement-upload-note">${balanceMessage} The balance is the EPF employee and employer shares; pension contributions are excluded.</p>
    <label class="form-field"><span>Closing EPF balance (₹)</span><input name="balance" type="number" min="0" step="0.01" value="${balanceValue}" required inputmode="decimal"></label>
    <p class="statement-upload-note">Your monthly contribution and goal assignment will remain unchanged. The uploaded file is not saved.</p>
    <p class="finance-dialog-error" role="alert" hidden></p>
    <div class="finance-dialog-footer"><button class="secondary-button" type="button" data-retirement-passbook-close>Cancel</button><button class="primary-button" type="submit">Update EPF balance</button></div>
  </form>`;
}

export function renderRetirement({ data, demo }) {
  if (demo) {
    return renderDemoRetirement();
  }

  const accounts = data.retirementAccounts || [];
  const retirementAssets = cacheInvestmentAssets(data).filter((asset) => ["epf", "nps"].includes(asset.type));
  const balanceFor = (type) => accounts
    .filter((account) => account.account_type === type)
    .reduce((sum, account) => sum + (Number(account.balance) || 0), 0);
  const monthlyContributions = accounts.reduce(
    (sum, account) => sum + (Number(account.monthly_contribution) || 0),
    0
  );
  const accountRows = accounts.map((account) => {
    const asset = retirementAssets.find((item) => item.recordId === account.id);
    const archived = asset?.goalAllocations.some((allocation) => allocation.status === "archived");
    const action = archived ? '<span class="table-secondary">Restore goal to manage</span>'
      : `<button class="link-button" type="button" data-action="edit-investment-asset" data-asset-type="${escapeHtml(account.account_type)}" data-record-id="${escapeHtml(account.id)}">Edit</button>`;
    return `<tr${archived ? ' class="archived-goal-investment"' : ""}><td><strong>${escapeHtml(formatInvestmentName(account.name))}</strong></td><td>${escapeHtml(account.account_type.toUpperCase())}</td><td>${money(account.balance)}</td><td>${money(account.monthly_contribution || 0)}</td><td>${formatInvestmentGoalAllocations(asset)}</td><td>${action}</td></tr>`;
  });
  return `${pageHeading({
    eyebrow: "Plan for the future",
    title: "Retirement",
    description: "Manage EPF and NPS accounts, contributions, and goal assignments.",
    action: `<div class="retirement-heading-actions">
      <button class="primary-button" type="button" data-page="epf-passbook">Upload your EPF</button>
      <button class="primary-button" data-action="add-retirement-account">＋ Add EPF / NPS account</button>
    </div>`
  })}
    ${metricGrid([
      metricCard("Retirement assets", money(balanceFor("epf") + balanceFor("nps")), `${accounts.length} tracked accounts`),
      metricCard("EPF", money(balanceFor("epf")), "Provident fund balance"),
      metricCard("NPS", money(balanceFor("nps")), "Pension account balance"),
      metricCard("Monthly contributions", money(monthlyContributions), "EPF and NPS combined")
    ])}
    <section class="card">${sectionTitle("Retirement accounts")}${dataTable(
      ["ACCOUNT", "TYPE", "CURRENT BALANCE", "MONTHLY CONTRIBUTION", "GOAL", "MANAGE"],
      accountRows,
      "Add your EPF or NPS account to see its balance here."
    )}<p class="statement-upload-note">These EPF and NPS records are included in net worth and goal progress. Updates here are reflected across your workspace.</p></section>
    <dialog class="finance-dialog" id="investment-asset-dialog"></dialog>`;
}

export function renderEpfPassbook({ demo, data = {} }) {
  const heading = pageHeading({
    eyebrow: "Retirement",
    title: "Upload your EPF",
    description: "Review an EPF passbook PDF and update your account balance.",
    action: '<button class="secondary-button" type="button" data-page="retirement">Back to Retirement</button>'
  });
  if (demo) {
    return `${heading}<section class="card"><p>EPF passbook uploads are available in your private workspace.</p></section>`;
  }

  cacheInvestmentAssets(data);
  const epfAccounts = (data.retirementAccounts || []).filter((account) => account.account_type === "epf");
  const epfAccountOptions = epfAccounts.map((account) => (
    `<option value="${escapeHtml(account.id)}">${escapeHtml(formatInvestmentName(account.name))}</option>`
  )).join("");
  return `${heading}
    <section class="card statement-upload-card epf-passbook-card">
      <div><h2>Update from EPF passbook</h2><p>Review and update an existing EPF account using a downloaded passbook PDF. The file is read in this browser only.</p></div>
      <form id="epf-passbook-form" class="statement-upload-form">
        <label class="form-field"><span>EPF account</span><select name="accountId" required ${epfAccounts.length ? "" : "disabled"}><option value="">Choose an EPF account</option>${epfAccountOptions}</select></label>
        <label class="form-field"><span>EPF member ID: last 4 characters <small>(required on first import <b class="required-mark" aria-hidden="true">*</b>)</small></span><input name="accountSuffix" maxlength="4" pattern="[A-Za-z0-9]{4}" autocomplete="off" placeholder="Required the first time" ${epfAccounts.length ? "" : "disabled"}></label>
        <div class="document-file-control"><label class="form-field"><span>Passbook file</span><input name="passbook" type="file" accept=".pdf,application/pdf" data-document-file required ${epfAccounts.length ? "" : "disabled"}></label><button class="link-button" type="button" data-remove-document hidden>Remove file</button></div>
        <label class="form-field"><span>PDF password <small>(if required)</small></span><input name="pdfPassword" type="password" autocomplete="off" placeholder="Used only in this browser" ${epfAccounts.length ? "" : "disabled"}></label>
        <p class="statement-upload-error" role="alert" hidden></p>
        <p class="statement-upload-note">${epfAccounts.length ? "PDFs up to 12 MB are supported. Scanned PDFs can still be reviewed with manual balance entry." : "Add an EPF account first. NPS records cannot be updated from an EPF passbook."} The file and PDF password are not uploaded or stored.</p>
        <button class="primary-button" type="submit" ${epfAccounts.length ? "" : "disabled"}>Review passbook</button>
        <button class="secondary-button" type="button" data-forget-epf-binding ${epfAccounts.length ? "" : "disabled"}>Forget saved account verification</button>
      </form>
    </section>
    <dialog class="finance-dialog" id="epf-passbook-dialog"></dialog>`;
}
