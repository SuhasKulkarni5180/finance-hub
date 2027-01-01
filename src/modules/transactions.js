import { dataTable, escapeHtml, metricCard, money, pageHeading, preciseMoney, sectionTitle } from "../components/finance-ui.js";
import { calculateSalaryReserve, incomeCategories, irrelevantCategories, isBankAssetAccount, isIgnoredTransaction, isInvestmentContribution, isLiabilityPayment, protectionCategories, summarizeTransactions, transactionCashflowMonth } from "../models/finance.js";
import { isTransactionCategory, transactionCategories } from "../lib/statement-parser.js";
import { incomePrivacyButton, incomeVisibilityAttributes, sensitiveIncome } from "../lib/income-privacy.js";
import { banks } from "../lib/document-validation.js";
import { formatGoalName, formatInvestmentName, normalizeName } from "../lib/name-formatting.js";
import { localDate, quickCategories, quickSubcategories } from "../models/quick-transaction.js";
import { listQuickStatementCandidates, quickStatementMatchDifferences } from "../models/quick-statement-matching.js";
import { isCreditBill } from "../models/credit-bill-split.js";
import { formatTransactionDescription } from "../lib/transaction-description.js";
import { isGoalAchieved, isInvestmentLinkedToArchivedGoal } from "../models/goals.js";
import { getDemoQuickTransactions } from "./demo-quick-transactions.js";

let selectedMonth = "current";
let selectedTransactionAccount = null;
let selectedTransactionTab = "classified";
let transactionWorkspaceData = null;
let quickMatchPage = 0;
let quickMatchFilter = null;

export function setQuickMatchPage(page) {
  quickMatchPage = Math.max(0, page);
}

export function setQuickMatchFilter(kind, id) {
  quickMatchFilter = kind === "statement" && id ? { kind, id } : null;
  quickMatchPage = 0;
}

export function setTransactionsMonth(month) {
  selectedMonth = month;
}

export function getTransactionClassification(transaction) {
  if (transaction.protection_category) return "protection";
  if (transaction.investment_account_id || transaction.investment_holding_id || transaction.investment_retirement_account_id || transaction.investmentContribution) {
    return "investment";
  }
  if (transaction.liability_id || transaction.liabilityPaymentSuggested) return "emi";
  if (transaction.transaction_classification) return transaction.transaction_classification;
  if (transaction.category === "ignore") return "irrelevant";
  return transaction.direction === "credit" ? "income" : "expense";
}

export function validateStatementExpenseCategories(rows) {
  if (rows.some((row) => getTransactionClassification(row) === "expense" && !isTransactionCategory(row.category))) {
    throw new Error("Choose an expense category or another classification for every uncategorized debit.");
  }
}

export function setTransactionsAccount(accountLabel) {
  selectedTransactionAccount = accountLabel || null;
}

export function setTransactionTab(tab) {
  if (["classified", "all", "irrelevant"].includes(tab)) selectedTransactionTab = tab;
}

function monthLabel(month) {
  const [year, value] = month.split("-");
  return new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(Number(year), Number(value) - 1, 1)));
}

function transactionMonth(transaction) {
  return String(transaction.transaction_date).slice(0, 7);
}

export function getTransactionsPeriodSummary(transactions, now = new Date()) {
  const currentMonth = localDate(now).slice(0, 7);
  const months = [...new Set([currentMonth, ...transactions.map(transactionMonth),
    ...transactions.map(transactionCashflowMonth)].filter(Boolean))].sort().reverse();
  let month = selectedMonth === "current" ? currentMonth : selectedMonth;
  if (month !== "all" && !months.includes(month)) {
    selectedMonth = "all";
    month = "all";
  }
  const periodTransactions = month === "all" ? transactions
    : transactions.filter((transaction) => transactionCashflowMonth(transaction) === month);
  return {
    month, months, label: month === "all" ? "All months" : monthLabel(month),
    summary: summarizeTransactions(periodTransactions)
  };
}

function categoryName(value) {
  return transactionCategories.find((category) => category.value === value)?.label
    || quickCategories.expense.find(([category]) => category === value)?.[1] || "Income";
}

function protectionCategoryName(value) {
  return protectionCategories.find((category) => category.value === value)?.label || value;
}

function quickTransactionColor(type) {
  const colors = {
    expense: "quick-type-expense",
    investment: "quick-type-investment",
    income: "quick-type-income",
    liability: "quick-type-liability",
    emi: "quick-type-liability",
    protection: "quick-type-protection"
  };
  return Object.hasOwn(colors, type) ? colors[type] : "";
}

function selectedExpenseCategory(transaction) {
  return transaction.category || (transaction.liabilityPaymentSuggested ? "ignore" : null);
}

function renderUploadForm(accounts) {
  const bankAccounts = accounts.filter(isBankAssetAccount).sort((left, right) => left.name.localeCompare(right.name));
  const options = bankAccounts.map((account) => `<option value="${escapeHtml(account.id)}">${escapeHtml(account.name)}</option>`).join("");
  return `<dialog class="statement-upload-dialog" id="upload-form-section">
    <div class="statement-upload-modal">
      <div class="statement-upload-header">
        <h2>Upload a monthly statement</h2>
        <button type="button" class="statement-upload-close" aria-label="Close upload form" data-action="close-upload">×</button>
      </div>
      <p>Scan a bank PDF to review transactions. Files are processed on this device and are never saved.</p>
      <form id="statement-upload-form" class="statement-upload-form">
        <label class="form-field"><span>Bank account</span><select name="accountId" id="statement-bank" required><option value="">Choose a bank account</option>${options}</select>${bankAccounts.length ? "" : "<small>Add a bank account in Settings first.</small>"}</label>
        <div class="document-file-control"><label class="form-field"><span>Statement file</span><input name="statement" type="file" accept=".pdf,application/pdf" data-document-file required></label><button class="link-button" type="button" data-remove-document hidden>Remove file</button></div>
        <label class="form-field"><span>PDF password <small>(if required)</small></span><input name="pdfPassword" type="password" autocomplete="off" placeholder="Used only in this browser"></label>
        <p class="statement-upload-error" role="alert" hidden></p>
        <p class="statement-upload-note">The statement's account is checked against the selected bank account. Only its last four characters are used for identification. Supports text-based PDFs up to 12 MB; scanned/image-only PDFs are not supported. The password is not uploaded or saved.</p>
        <button class="primary-button" type="submit">Scan statement</button>
      </form>
    </div>
  </dialog>
  <dialog class="statement-preview" id="statement-preview"></dialog>`;
}

function categorySelect(transaction) {
  const categories = transaction.direction === "credit"
    ? [{ value: "", label: "Income" }, ...irrelevantCategories]
    : [
      { value: "", label: "Choose a category" },
      ...transactionCategories.filter(({ value }) => value !== "ignore"),
      ...irrelevantCategories
    ];
  const options = categories.map(({ value, label }) => {
    const selected = transaction.category === (value || null) ? " selected" : "";
    const disabled = transaction.direction === "debit" && !value ? " disabled" : "";
    return `<option value="${value}"${selected}${disabled}>${label}</option>`;
  }).join("");
  const categoryClass = transaction.category === "ignore" && transaction.transaction_classification !== "expense"
    ? "transaction-category-ignored"
    : transaction.direction === "debit" ? "transaction-category-expense" : "";
  return `<select class="transaction-category-select ${categoryClass}" aria-label="${transaction.direction === "credit" ? "Category for income transaction" : `Category for ${escapeHtml(transaction.description)}`}" data-transaction-id="${escapeHtml(transaction.id)}">${options}</select>`;
}

function incomeCategoryLabel(value) {
  return incomeCategories.find((category) => category.value === value)?.label || "Income";
}

function incomeCategorySelect(transaction, { previewIndex = null, available = true } = {}) {
  const options = incomeCategories.map(({ value, label }) => (
    `<option value="${value}" ${transaction.income_category === value ? "selected" : ""}>${label}</option>`
  )).join("");
  const previewAttribute = previewIndex === null ? "" : ` data-preview-income-category="${previewIndex}"`;
  const transactionAttribute = previewIndex === null
    ? ` data-transaction-id="${escapeHtml(transaction.id)}"`
    : "";
  const disabled = available ? "" : " disabled";
  const notice = available
    ? ""
    : '<p class="statement-upload-note">Income subcategories require the latest Supabase migration. Apply the migrations, then reload.</p>';
  return `<label class="form-field"><span>Income category</span><select class="transaction-income-select" aria-label="Income category for transaction" aria-required="true"${previewAttribute}${transactionAttribute}${disabled}>
    <option value="" disabled ${transaction.income_category ? "" : "selected"}>Choose an income source</option>${options}
  </select></label>${notice}`;
}

function protectionCategorySelect(transaction) {
  const options = protectionCategories.map(({ value, label }) => (
    `<option value="${value}" ${transaction.protection_category === value ? "selected" : ""}>${label}</option>`
  )).join("");
  return `<label class="form-field"><span>Protection type</span><select class="transaction-protection-select" aria-label="${transaction.direction === "credit" ? "Protection type for transaction" : `Protection type for ${escapeHtml(transaction.description)}`}" data-transaction-id="${escapeHtml(transaction.id)}">
    <option value="" disabled ${transaction.protection_category ? "" : "selected"}>Choose a protection type</option>${options}
  </select></label>`;
}

function liabilitySelect(transaction, liabilities) {
  if (transaction.direction !== "debit") return "";
  const options = liabilities.map((liability) => (
    `<option value="${escapeHtml(liability.id)}" ${transaction.liability_id === liability.id ? "selected" : ""}>${escapeHtml(liability.name)}</option>`
  )).join("");
  return `<select class="transaction-liability-select" aria-label="Loan payment for ${escapeHtml(transaction.description)}" data-transaction-id="${escapeHtml(transaction.id)}">
    <option value="" disabled ${transaction.liability_id ? "" : "selected"}>${liabilities.length ? "Choose a liability" : "Add a liability first"}</option>${options}
  </select>`;
}

function investmentChoice(transaction) {
  if (transaction.investment_retirement_account_id) return `retirement:${transaction.investment_retirement_account_id}`;
  if (transaction.investment_holding_id) return `holding:${transaction.investment_holding_id}`;
  if (transaction.investment_account_id) return `account:${transaction.investment_account_id}`;
  const choice = transaction.investmentAssetChoice || transaction.investmentAccountChoice || "";
  return choice && !choice.includes(":") ? `account:${choice}` : choice;
}

function investmentAssets(accounts, holdings, retirementAccounts, retirementAvailable) {
  const accountLabels = { savings_account: "Savings Account", rd: "Recurring Deposit (RD)", fd: "Fixed Deposit (FD)" };
  const depositAccounts = accounts.filter((account) => (
    account.balance_type === "asset"
    && ["savings_account", "rd", "fd"].includes(account.account_type)
  ));
  const choices = [
    ...depositAccounts.map((account) => ({ ...account, choice: `account:${account.id}`, label: accountLabels[account.account_type] })),
    ...holdings.filter((holding) => ["mutual_fund", "equity"].includes(holding.holding_type))
      .map((holding) => ({
        ...holding,
        choice: `holding:${holding.id}`,
        label: holding.holding_type === "mutual_fund" ? "Mutual Fund" : "Stocks"
      })),
    ...(retirementAvailable
      ? retirementAccounts.map((account) => ({ ...account, choice: `retirement:${account.id}`, label: account.account_type.toUpperCase() }))
      : [])
  ];
  const counts = new Map();
  for (const asset of choices) {
    const key = normalizeName(investmentAssetLabel(asset));
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return choices.map((asset) => {
    const label = investmentAssetLabel(asset);
    return { ...asset, displayLabel: counts.get(normalizeName(label)) > 1 ? `${label} · ${asset.choice}` : label };
  });
}

function investmentAssetLabel(asset) {
  return asset.displayLabel || `${formatInvestmentName(asset.name)} · ${asset.label}`;
}

function investmentGoal(choice, goals) {
  const [kind, assetId] = String(choice || "").split(":");
  const linkedField = kind === "holding"
    ? "investment_holding_id"
    : kind === "retirement" ? "retirement_account_id" : "financial_account_id";
  return goals.find((goal) => (
    goal.status === "active"
    && (goal.linked_assets || []).some((asset) => asset[linkedField] === assetId)
  ));
}

function investmentContributionControls(transaction, index, accounts, holdings, retirementAccounts, goals, accountAvailable, holdingsAvailable, retirementAvailable) {
  const available = accountAvailable || holdingsAvailable || retirementAvailable;
  if (transaction.direction !== "debit") return "";
  if (!available) {
    return '<p class="statement-upload-note">Investment classification requires the latest Supabase migration. Apply the migrations, then reload.</p>';
  }
  const isActive = Boolean(transaction.investmentContribution || transaction.investment_account_id || transaction.investment_holding_id || transaction.investment_retirement_account_id);
  const isDisabled = Boolean(transaction.protection_category || transaction.liability_id || transaction.investment_retirement_account_id);
  const choices = investmentAssets(
    accountAvailable ? accounts : [],
    holdingsAvailable ? holdings : [],
    retirementAccounts,
    retirementAvailable
  ).filter((asset) => !isInvestmentLinkedToArchivedGoal(asset.choice, goals));
  const selectedAssetChoice = investmentChoice(transaction);
  const selectedAsset = choices.find((asset) => asset.choice === selectedAssetChoice);
  const selectedGoal = investmentGoal(selectedAssetChoice, goals);
  const selectedAssetLabel = selectedAsset ? investmentAssetLabel(selectedAsset) : "";
  const assetOptions = choices.filter((asset) => !isInvestmentLinkedToArchivedGoal(asset.choice, goals)).map((asset) => (
    `<option value="${escapeHtml(investmentAssetLabel(asset))}" data-investment-choice="${escapeHtml(asset.choice)}"></option>`
  )).join("");
  const impact = selectedGoal && Number(selectedGoal.target_amount) > 0
    ? `${(Number(transaction.amount) / Number(selectedGoal.target_amount) * 100).toFixed(2)}% of target`
    : "";
  const goalSummary = selectedGoal
    ? `Linked goal: ${escapeHtml(formatGoalName(selectedGoal.name))} · adds ${money(transaction.amount)} (${impact})`
    : selectedAsset ? "This asset has no linked active goal." : "Select an asset to see its linked goal and progress impact.";
  const activeGoals = goals.filter((goal) => goal.status === "active");
  const goalOptions = activeGoals.map((goal) => (
    `<option value="${escapeHtml(goal.id)}"${isGoalAchieved(goal) ? ' class="goal-muted-label"' : ""}>${escapeHtml(formatGoalName(goal.name))} · ${money(goal.target_amount)}${isGoalAchieved(goal) ? " · Achieved" : ""}</option>`
  )).join("");
  const goalCategories = [
    ["house_purchase", "House purchase"], ["car_purchase", "Car purchase"],
    ["child_education", "Child education"], ["emergency_fund", "Emergency fund"], ["other", "Other"]
  ].map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
  const assetTypes = [
    ...(accountAvailable ? [["savings_account", "Savings account"], ["rd", "Recurring deposit"], ["fd", "Fixed deposit"]] : []),
    ...(holdingsAvailable ? [["mutual_fund", "Mutual fund"], ["stocks", "Stocks"]] : []),
    ...(retirementAvailable ? [["epf", "EPF"], ["nps", "NPS"]] : [])
  ];
  const selectedNewAssetType = transaction.newInvestmentAsset?.type || assetTypes[0]?.[0];
  const createFields = `<div class="investment-import-new-fields" data-preview-new-investment-fields="${index}" ${transaction.investmentCreatingNew ? "" : "hidden"}>
      <label class="form-field"><span>Asset type</span><select data-preview-new-asset-type="${index}" ${transaction.investmentCreatingNew ? "" : "disabled"} required>${assetTypes.map(([value, label]) => `<option value="${value}" ${selectedNewAssetType === value ? "selected" : ""}>${label}</option>`).join("")}</select></label>
      <label class="form-field"><span>Asset name</span><input class="investment-name-input" data-preview-new-asset-name="${index}" maxlength="120" ${transaction.investmentCreatingNew ? "" : "disabled"} required></label>
      <label class="form-field" data-preview-new-asset-opening-value="${index}"><span>Opening value before this statement (INR)</span><input data-preview-new-asset-value="${index}" type="number" min="0" step="0.01" ${transaction.investmentCreatingNew ? "" : "disabled"} required></label>
      <div class="finance-form-grid investment-new-holding-fields" data-preview-new-holding-fields="${index}" hidden>
        <label class="form-field"><span>Symbol / fund code</span><input data-preview-new-asset-symbol="${index}" maxlength="32" disabled required></label>
        <label class="form-field"><span>Units</span><input data-preview-new-asset-quantity="${index}" type="number" min="0" step="0.00000001" disabled required></label>
        <label class="form-field"><span>Average purchase price</span><input data-preview-new-asset-average="${index}" type="number" min="0" step="0.0001" disabled required></label>
        <label class="form-field"><span>Current price / NAV</span><input data-preview-new-asset-current="${index}" type="number" min="0" step="0.0001" disabled required></label>
      </div>
      <label class="form-field"><span>Goal for this new asset</span><select data-preview-new-asset-goal="${index}" ${transaction.investmentCreatingNew ? "" : "disabled"} required>
        <option value="" selected disabled>Choose an existing goal or create one</option>${goalOptions}<option value="create_new">Create a new goal</option>
      </select></label>
      <div class="investment-import-new-fields" data-preview-new-goal-fields="${index}" hidden>
        <label class="form-field"><span>Goal name</span><input class="goal-name-input" data-preview-new-goal-name="${index}" maxlength="100" disabled required></label>
        <label class="form-field"><span>Goal category</span><select data-preview-new-goal-category="${index}" disabled required><option value="">Choose category</option>${goalCategories}</select></label>
        <label class="form-field"><span>Wealth type</span><select data-preview-new-goal-wealth="${index}" disabled required><option value="planned">Planned Wealth</option><option value="uncommitted">Uncommitted Wealth</option></select></label>
        <label class="form-field"><span>Target amount (INR)</span><input data-preview-new-goal-target="${index}" type="number" min="1" step="0.01" disabled required></label>
        <label class="form-field"><span>Start date <small>Optional</small></span><input data-preview-new-goal-start-date="${index}" type="date" disabled></label>
        <label class="form-field"><span>End date <small>Optional</small></span><input data-preview-new-goal-date="${index}" type="date" disabled></label>
      </div>
    </div>`;
  return `<input type="checkbox" hidden data-preview-investment-toggle="${index}" ${isActive ? "checked" : ""} ${isDisabled ? "disabled" : ""}>
    <div class="investment-import-fields" data-preview-investment-fields="${index}" ${isActive ? "" : "hidden"}>
      <label class="form-field"><span>Investment asset</span><input type="search" list="investment-assets-${index}" value="${escapeHtml(selectedAssetLabel)}" placeholder="Search investments" data-preview-investment-asset="${index}" ${isActive && !transaction.investmentCreatingNew ? "required" : ""}><datalist id="investment-assets-${index}">${assetOptions}</datalist></label>
      <p class="investment-goal-summary" data-preview-investment-summary="${index}">${goalSummary}</p>
      <button class="link-button" type="button" data-preview-add-investment-asset="${index}">${transaction.investmentCreatingNew ? "Use an existing asset" : "Create a new asset"}</button>
      ${createFields}
    </div>`;
}

function protectionPaymentControls(transaction, index, available) {
  if (transaction.direction !== "debit") return "";
  if (!available) {
    return '<p class="statement-upload-note">Protection classification requires the latest Supabase migration. Apply the migrations, then reload.</p>';
  }
  const isActive = Boolean(transaction.protection_category);
  const isDisabled = Boolean(transaction.investmentContribution || transaction.investment_account_id || transaction.investment_holding_id || transaction.investment_retirement_account_id || transaction.liability_id);
  const options = protectionCategories.map(({ value, label }) => (
    `<option value="${value}" ${transaction.protection_category === value ? "selected" : ""}>${label}</option>`
  )).join("");
  return `<input type="checkbox" hidden data-preview-protection-toggle="${index}" ${isActive ? "checked" : ""} ${isDisabled ? "disabled" : ""}>
    <div class="investment-import-fields" data-preview-protection-fields="${index}" ${isActive ? "" : "hidden"}>
      <label class="form-field"><span>Protection type</span><select data-preview-protection-type="${index}" ${isActive ? "" : "disabled"} ${isActive ? "required" : ""}>
        <option value="" ${isActive ? "" : "selected"}>Choose a protection type</option>${options}
      </select></label>
    </div>`;
}

function liabilityPaymentControls(transaction, index, liabilities, available) {
  if (transaction.direction !== "debit" || !available) return "";
  const isActive = Boolean(transaction.liability_id || transaction.liabilityPaymentSuggested);
  const isDisabled = Boolean(transaction.investmentContribution || transaction.investment_account_id || transaction.investment_holding_id || transaction.investment_retirement_account_id || transaction.protection_category);
  const options = liabilities.map((liability) => (
    `<option value="${escapeHtml(liability.id)}" ${transaction.liability_id === liability.id ? "selected" : ""}>${escapeHtml(liability.name)}</option>`
  )).join("");
  return `<input type="checkbox" hidden data-preview-liability-toggle="${index}" ${isActive ? "checked" : ""} ${isDisabled ? "disabled" : ""}>
    <div class="investment-import-fields" data-preview-liability-fields="${index}" ${isActive ? "" : "hidden"}>
      <label class="form-field"><span>Liability</span><select data-preview-liability="${index}" ${isActive ? "" : "disabled"} ${isActive ? "required" : ""}>
        <option value="" ${isActive ? "" : "selected"}>${liabilities.length ? "Choose a liability" : "Add a liability first"}</option>${options}
      </select></label>
    </div>`;
}

function renderCategorySummary(transactions) {
  const expenses = new Map();
  for (const transaction of transactions) {
    if (transaction.direction !== "debit" || isIgnoredTransaction(transaction) || transaction.liability_id || transaction.investment_account_id || transaction.investment_holding_id || transaction.investment_retirement_account_id || !transaction.category) continue;
    expenses.set(transaction.category, (expenses.get(transaction.category) || 0) + Number(transaction.amount));
  }
  const total = [...expenses.values()].reduce((sum, amount) => sum + amount, 0);
  if (!total) return '<div class="empty-state"><p>No expense outflow in this period.</p></div>';
  const maximum = Math.max(...expenses.values());
  const rows = [...expenses.entries()]
    .sort((left, right) => right[1] - left[1])
    .map(([category, amount]) => {
      const share = amount / total * 100;
      const barWidth = amount / maximum * 100;
      const tooltip = `${categoryName(category)} · ${money(amount)} · ${share.toFixed(1)}% of monthly spend`;
      return `<div class="outflow-chart-row" tabindex="0" role="img" aria-label="${escapeHtml(tooltip)}" data-tooltip="${escapeHtml(tooltip)}">
        <div class="outflow-chart-label"><span>${escapeHtml(categoryName(category))}</span><strong>${money(amount)}</strong></div>
        <div class="outflow-chart-track"><span style="width:${barWidth}%"></span></div>
        <span class="outflow-chart-share">${share.toFixed(1)}%</span>
        <span class="outflow-chart-tooltip" role="tooltip">${escapeHtml(tooltip)}</span>
      </div>`;
    }).join("");
  return `<div class="outflow-chart" role="list">${rows}</div>`;
}

function transactionBreakdowns(transactions, data) {
  const loans = new Map((data.liabilities || []).map((loan) => [loan.id, { label: loan.name || "Loan unavailable", amount: 0 }]));
  const investments = new Map();
  const protections = new Map();
  const assets = investmentAssets(data.accounts || [], data.holdings || [],
    (data.retirementAccounts || []).filter((account) => account.account_type), true);
  const assetsByChoice = new Map(assets.map((asset) => [asset.choice, asset]));
  const quickLabel = (type, category) => quickCategories[type]?.find(([value]) => value === category)?.[1];
  const add = (groups, key, label, amount) => {
    const entry = groups.get(key) || { label, amount: 0 };
    entry.amount += amount;
    groups.set(key, entry);
  };
  for (const transaction of transactions) {
    if (transaction.direction !== "debit" || isIgnoredTransaction(transaction)) continue;
    const amount = Number(transaction.amount) || 0;
    if (isLiabilityPayment(transaction)) {
      if (transaction.liability_id) {
        const label = loans.get(transaction.liability_id)?.label || "Loan unavailable";
        add(loans, transaction.liability_id, label, amount);
      } else {
        const label = quickLabel("liability", transaction.quick_category) || "Unlinked loan payment";
        add(loans, `quick:${transaction.quick_category}`, `${label} · Quick Add`, amount);
      }
    } else if (isInvestmentContribution(transaction)) {
      const choice = investmentChoice(transaction);
      const asset = assetsByChoice.get(choice);
      const label = choice ? (asset ? investmentAssetLabel(asset) : "Investment unavailable")
        : `${quickLabel("investment", transaction.quick_category) || "Unlinked investment"} · Quick Add`;
      add(investments, choice || `quick:${transaction.quick_category}`, label, amount);
    } else if (transaction.protection_category) {
      const category = transaction.protection_category;
      const label = protectionCategories.find(({ value }) => value === category)?.label
        || quickLabel("protection", category) || category;
      add(protections, category, label, amount);
    }
  }
  return { loans, investments, protections };
}

function renderMetricBreakdown(groups, emptyMessage, label) {
  const entries = [...groups.values()].sort((left, right) => right.amount - left.amount || left.label.localeCompare(right.label));
  if (!entries.length) return `<p class="metric-breakdown-empty">${escapeHtml(emptyMessage)}</p>`;
  return `<ul class="metric-breakdown" tabindex="0" aria-label="${escapeHtml(label)}">${entries.map(({ label: name, amount }) => (
    `<li><span>${escapeHtml(name)}</span><b>${escapeHtml(preciseMoney(amount))}</b></li>`
  )).join("")}</ul>`;
}

function classificationOptions(transaction, current) {
  const options = transaction.direction === "credit"
    ? [["income", "Income"], ["irrelevant", "Irrelevant"]]
    : [["expense", "Expense"], ["protection", "Protection"], ["investment", "Investment"], ["emi", "EMI Transaction"], ["irrelevant", "Irrelevant"]];
  return options.map(([value, label]) => (
    `<option value="${value}" ${current === value ? "selected" : ""}>${label}</option>`
  )).join("");
}

function renderBillSplitBreakdown(allocations, liabilities, choices) {
  if (!allocations?.length) return "";
  const items = allocations.map((allocation) => {
    let label;
    if (getTransactionClassification(allocation) === "irrelevant") {
      label = "Irrelevant";
    } else if (allocation.liability_id) {
      label = `EMI · ${liabilities.find((liability) => liability.id === allocation.liability_id)?.name || "Loan"}`;
    } else if (allocation.protection_category) {
      label = `Protection · ${protectionCategoryName(allocation.protection_category)}`;
    } else if (getTransactionClassification(allocation) === "investment") {
      const asset = choices.find((choice) => choice.choice === investmentChoice(allocation));
      label = `Investment · ${asset ? investmentAssetLabel(asset) : "Asset unavailable"}`;
    } else {
      label = `Expense · ${categoryName(allocation.category)}`;
    }
    return `<li><span>${escapeHtml(label)}</span><strong>${escapeHtml(preciseMoney(allocation.amount))}</strong></li>`;
  }).join("");
  return `<div class="bill-split-breakdown"><span>Split breakdown</span><ul aria-label="Bill split breakdown">${items}</ul></div>`;
}

function findPossibleDuplicateStatements(transactions, splitAllocations) {
  const groups = new Map();
  for (const transaction of transactions) {
    if (transaction.source === "quick" || transaction.split_parent_id || splitAllocations.has(transaction.id)) continue;
    const amount = Number(transaction.amount);
    const name = formatTransactionDescription(transaction.description).trim().toLowerCase();
    const account = transaction.financial_account_id || String(transaction.account_label || "").trim().toLowerCase();
    if (!transaction.id || !account || !transaction.transaction_date || !name || !Number.isFinite(amount) || amount <= 0) continue;
    const key = JSON.stringify([account, transaction.transaction_date, transaction.direction, amount.toFixed(2), name]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(transaction.id);
  }
  return new Set([...groups.values()].filter((ids) => ids.length > 1).flat());
}

function renderTransactionsTable(transactions, liabilities, accounts, holdings, retirementAccounts, goals, retirementAvailable, selectedAccountLabel, incomeCategoriesAvailable = true, linkedQuickEntries = new Map(), splitAllocations = new Map(), possibleDuplicates = new Set(), isIrrelevant = false, showQuickDetails = false) {
  const choices = investmentAssets(accounts, holdings, retirementAccounts, retirementAvailable);
  const accountsById = new Map(accounts.map((account) => [account.id, account]));
  const privateIncome = (value, placeholder) => sensitiveIncome(value, placeholder, { respectVisibility: true });
  const bankAction = (transaction) => transaction.salary_account_id ? "" : `<button type="button" class="transaction-menu-item" data-balance-transaction="${escapeHtml(transaction.id)}" data-balance-kind="${transaction.source === "quick" ? "quick" : "statement"}">${transaction.balance_account_id ? "Change bank assignment" : "Assign bank account"}</button>`;
  const estimateAction = (quick) => {
    if (!quick || quick.transaction_type !== "investment" || !["mutual_fund", "sip", "stock"].includes(quick.quick_category)) return "";
    if (quick.estimate_active) return `<button type="button" class="transaction-menu-item" data-resolve-investment-estimate="${escapeHtml(quick.id)}">Remove broker estimate</button>`;
    if (quick.estimate_holding_id) return "";
    return `<button type="button" class="transaction-menu-item" data-assign-investment-estimate="${escapeHtml(quick.id)}">Add broker estimate</button>`;
  };
  const rows = transactions.map((transaction) => {
    const amount = Number(transaction.amount);
    const accountLabel = transactionAccountLabel(transaction);
    const linkedQuick = linkedQuickEntries.get(transaction.id);
    const accountId = transaction.source === "quick" ? transaction.salary_account_id || transaction.balance_account_id
      : transaction.financial_account_id || transaction.balance_account_id || linkedQuick?.salary_account_id || linkedQuick?.balance_account_id;
    const accountName = accountId ? String(accountsById.get(accountId)?.name || "").trim() || "Bank account unavailable"
      : transaction.source === "quick" && Object.hasOwn(transaction, "balance_account_id") ? "No bank assigned" : "";
    const accountDetail = accountName && accountName.toLocaleLowerCase() !== accountLabel.toLocaleLowerCase()
      ? `<span class="table-secondary">${escapeHtml(accountName)}</span>` : "";
    const hidden = selectedAccountLabel && accountLabel !== selectedAccountLabel ? " hidden" : "";
    if (transaction.source === "quick") {
      const isCredit = transaction.direction === "credit";
      const color = quickTransactionColor(transaction.transaction_type);
      const goal = goals.find((item) => item.id === transaction.goal_id);
      const subcategory = quickSubcategories[`${transaction.transaction_type}:${transaction.quick_category}`]
        ?.find(([value]) => value === transaction.subcategory)?.[1];
      const type = String(transaction.transaction_type || "");
      const detail = `${type.charAt(0).toUpperCase()}${type.slice(1)} · ${transaction.description}${subcategory ? ` · ${subcategory}` : ""}${goal ? ` · ${formatGoalName(goal.name)}` : ""}${transaction.budget_month ? ` · Budget ${transaction.budget_month.slice(0, 7)}` : ""}`;
      const description = transaction.note ? `${transaction.description} · ${transaction.note}` : transaction.description;
      const actionsMenu = `<details class="transaction-actions-menu"><summary title="More actions">⋯</summary><div class="transaction-menu-dropdown">${bankAction(transaction)}${estimateAction(transaction)}<button type="button" class="transaction-menu-item" data-quick-delete="${escapeHtml(transaction.id)}">Delete</button></div></details>`;
      return `<tr data-transaction-account-row="${escapeHtml(accountLabel)}" data-quick-transaction${isCredit ? " data-income-transaction" : ""}${hidden}><td>${isCredit ? privateIncome(transaction.transaction_date) : escapeHtml(transaction.transaction_date)}</td><td><strong>${isCredit ? privateIncome(description) : escapeHtml(description)}</strong></td><td>${escapeHtml(accountLabel)}${accountDetail}</td><td class="${color}">${isCredit ? privateIncome(detail) : escapeHtml(detail)}</td>${showQuickDetails ? "<td>—</td><td>—</td>" : ""}<td>${actionsMenu}</td><td class="${color || (isCredit ? "positive-text" : "negative-text")}">${isCredit ? privateIncome(`+${money(amount)}`, "₹ ••••••") : `−${money(amount)}`}</td></tr>`;
    }
    const investmentAsset = choices.find((asset) => asset.choice === investmentChoice(transaction));
    const investmentName = investmentAsset ? investmentAssetLabel(investmentAsset) : null;
    const liabilityName = transaction.liability_id
      ? liabilities.find((liability) => liability.id === transaction.liability_id)?.name || "Loan"
      : null;
    const currentClassification = getTransactionClassification(transaction);
    const linkedColor = linkedQuick ? quickTransactionColor(currentClassification) : "";
    const categoryLabel = transaction.category === "ignore"
      ? currentClassification === "irrelevant" ? "Irrelevant" : "Ignore"
      : transaction.direction === "credit"
        ? transaction.income_category ? `Income · ${incomeCategoryLabel(transaction.income_category)}` : "Income"
      : transactionCategories.find(({ value }) => value === transaction.category)?.label || "Uncategorized";
    const classification = transaction.direction === "credit"
      ? privateIncome(categoryLabel)
      : transaction.protection_category
      ? `<span class="transaction-payment-type">Protection · ${escapeHtml(protectionCategoryName(transaction.protection_category))}</span>`
      : liabilityName
        ? `<span class="transaction-payment-type transaction-payment-emi">EMI · ${escapeHtml(liabilityName)}</span>`
        : investmentName
          ? `<span class="transaction-payment-type transaction-payment-investment">Investment · ${escapeHtml(investmentName)}</span>`
          : `<span class="${currentClassification === "irrelevant" ? "transaction-category-ignored" : transaction.direction === "debit" && transaction.category ? "transaction-category-expense" : "transaction-category-label"}">${escapeHtml(categoryLabel)}</span>`;
    const assetOptions = choices.map((asset) => (
      `<option value="${escapeHtml(investmentAssetLabel(asset))}" data-investment-choice="${escapeHtml(asset.choice)}"></option>`
    )).join("");
    const selectedAssetChoice = investmentChoice(transaction);
    const selectedGoal = investmentGoal(selectedAssetChoice, goals);
    const investmentEditor = `<label class="form-field"><span>Investment asset</span><input type="search" list="history-investment-assets-${escapeHtml(transaction.id)}" value="${escapeHtml(investmentName || "")}" data-transaction-investment="${escapeHtml(transaction.id)}" placeholder="Search investments"><datalist id="history-investment-assets-${escapeHtml(transaction.id)}">${assetOptions}</datalist></label>
      <p class="investment-goal-summary">${selectedGoal ? `Linked goal: ${escapeHtml(formatGoalName(selectedGoal.name))}` : "This asset has no linked active goal."}</p>`;
    const editor = `<div class="transaction-classification-editor" hidden>
      <select class="transaction-classification-select" aria-label="${transaction.direction === "credit" ? "Classification for income transaction" : `Classification for ${escapeHtml(transaction.description)}`}" data-transaction-classification="${escapeHtml(transaction.id)}">${classificationOptions(transaction, currentClassification)}</select>
      <div class="transaction-classification-fields" data-saved-classification-fields="expense" ${currentClassification === "expense" ? "" : "hidden"}>${categorySelect(transaction)}</div>
      <div class="transaction-classification-fields" data-saved-classification-fields="income" ${currentClassification === "income" ? "" : "hidden"}>${incomeCategorySelect(transaction, { available: incomeCategoriesAvailable })}</div>
      <div class="transaction-classification-fields" data-saved-classification-fields="protection" ${currentClassification === "protection" ? "" : "hidden"}>${protectionCategorySelect(transaction)}</div>
      <div class="transaction-classification-fields" data-saved-classification-fields="investment" ${currentClassification === "investment" ? "" : "hidden"}>${investmentEditor}</div>
      <div class="transaction-classification-fields" data-saved-classification-fields="emi" ${currentClassification === "emi" ? "" : "hidden"}>${liabilitySelect(transaction, liabilities)}</div>
      <div class="transaction-editor-actions"><button class="primary-button" type="button" data-action="save-transaction-classification">Save</button><button class="secondary-button" type="button" data-action="cancel-transaction-classification">Cancel</button></div>
    </div>`;
    const rowClass = (currentClassification === "irrelevant" || isIrrelevant) ? " class=\"transaction-row-irrelevant\"" : "";
    const allocations = splitAllocations.get(transaction.id);
    const hasSplit = Boolean(allocations?.length);
    const splitButton = transaction.split_parent_id
      ? `<button class="link-button" type="button" data-view-bill-split="${escapeHtml(transaction.split_parent_id)}">View split</button>`
      : isCreditBill(transaction)
        ? `<button class="link-button" type="button" data-bill-split="${escapeHtml(transaction.id)}">${hasSplit ? "Edit split" : "Split"}</button>` : "";
    const splitOriginal = hasSplit && isCreditBill(transaction) ? ` data-bill-split-original="${escapeHtml(transaction.id)}"` : "";
    const splitNotice = isCreditBill(transaction) && !hasSplit && currentClassification === "irrelevant"
      ? '<span class="table-secondary">Excluded from totals. Use Split to allocate this bill later.</span>' : "";
    const canEdit = !transaction.split_parent_id && !hasSplit;
    const isCredit = transaction.direction === "credit";
    const originalDescription = String(transaction.description ?? "");
    const displayDescription = formatTransactionDescription(originalDescription);
    const duplicateDetail = possibleDuplicates.has(transaction.id)
      ? `Possible duplicate · ${transaction.reference ? `Reference: ${transaction.reference}` : "Reference unavailable"}`
      : "";
    const duplicateNotice = duplicateDetail
      ? `<span class="transaction-duplicate-notice">${isCredit ? privateIncome(duplicateDetail, "") : escapeHtml(duplicateDetail)}</span>` : "";
    const fullDescription = displayDescription !== originalDescription
      ? `<details><summary>Full description</summary>${isCredit ? privateIncome(originalDescription) : escapeHtml(originalDescription)}</details>`
      : "";
    const linkedSubcategory = linkedQuick && quickSubcategories[`${linkedQuick.transaction_type}:${linkedQuick.quick_category}`]
      ?.find(([value]) => value === linkedQuick.subcategory)?.[1];
    const linkedGoal = linkedQuick && goals.find((goal) => goal.id === linkedQuick.goal_id);
    const linkedDescription = linkedQuick && [linkedQuick.description, linkedQuick.note].filter(Boolean).join(" · ");
    const linkedType = linkedQuick && [
      linkedQuick.transaction_type[0].toUpperCase() + linkedQuick.transaction_type.slice(1),
      linkedQuick.description,
      linkedSubcategory,
      linkedGoal && formatGoalName(linkedGoal.name),
      linkedQuick.budget_month && `Budget ${linkedQuick.budget_month.slice(0, 7)}`
    ].filter(Boolean).join(" · ");
    const privateQuick = isCredit || linkedQuick?.transaction_type === "income";
    const quickDetailColor = linkedQuick ? quickTransactionColor(linkedQuick.transaction_type) : "";
    const quickDetails = showQuickDetails ? `<td>${linkedQuick ? (privateQuick ? privateIncome(linkedDescription) : escapeHtml(linkedDescription)) : "—"}</td><td${quickDetailColor ? ` class="${quickDetailColor}"` : ""}>${linkedQuick ? (privateQuick ? privateIncome(linkedType) : escapeHtml(linkedType)) : "—"}</td>` : "";
    const unlinkButton = linkedQuick ? `<button class="link-button" type="button" data-quick-unlink="${escapeHtml(linkedQuick.id)}">Unlink</button>` : "";
    const matchButton = showQuickDetails && !linkedQuick && !transaction.split_parent_id && !hasSplit
      ? `<button class="link-button" type="button" data-find-quick-match="statement" data-match-id="${escapeHtml(transaction.id)}">Find match</button>` 
      : "";
    const balanceEntry = linkedQuick?.balance_account_id || linkedQuick?.salary_account_id ? linkedQuick : transaction;
    const actionsMenu = `<details class="transaction-actions-menu"><summary title="More actions">⋯</summary><div class="transaction-menu-dropdown">${canEdit ? `<button type="button" class="transaction-menu-item transaction-edit-button" data-action="toggle-transaction-classification" data-transaction-id="${escapeHtml(transaction.id)}">Edit</button>` : ""}${!transaction.split_parent_id ? bankAction(balanceEntry) : ""}${estimateAction(linkedQuick)}<button type="button" class="transaction-menu-item" data-transaction-delete="${escapeHtml(transaction.id)}">Delete</button></div></details>`;
    const linkedInfo = linkedQuick
      ? `${unlinkButton} ${actionsMenu}`
      : hasSplit ? `<details class="transaction-actions-menu"><summary title="More actions">⋯</summary><div class="transaction-menu-dropdown">${bankAction(transaction)}</div></details>`
        : transaction.split_parent_id ? `—`
        : `${matchButton} ${actionsMenu}`;
    return `<tr data-transaction-account-row="${escapeHtml(accountLabel)}"${splitOriginal}${isCredit ? " data-income-transaction" : ""}${rowClass}${hidden}><td>${isCredit ? privateIncome(transaction.transaction_date) : escapeHtml(transaction.transaction_date)}</td><td><strong>${isCredit ? privateIncome(displayDescription) : escapeHtml(displayDescription)}</strong>${fullDescription}</td><td>${escapeHtml(accountLabel)}${accountDetail}</td><td><div class="transaction-classification"><div class="transaction-classification-display${linkedColor ? ` quick-type-label ${linkedColor}` : ""}">${classification}</div>${canEdit ? editor : ""}</div></td>${quickDetails}<td>${duplicateNotice}<div class="transaction-actions">${splitButton}${splitNotice}${renderBillSplitBreakdown(allocations, liabilities, choices)}${linkedInfo}</div></td><td class="${linkedColor || (isCredit ? "positive-text" : "negative-text")}">${isCredit ? privateIncome(`+${money(amount)}`, "₹ ••••••") : `−${money(amount)}`}</td></tr>`;
  });
  return dataTable(["DATE", "DESCRIPTION", "ACCOUNT", "CATEGORY", ...(showQuickDetails ? ["QUICK ADD DESCRIPTION", "QUICK ADD TYPE"] : []), "ACTIONS", "AMOUNT"], rows, "Upload a statement to see transactions here.");
}

function renderQuickMatchSuggestions(transactions) {
  if (!quickMatchFilter) return "";
  const privateIncome = (value, placeholder) => sensitiveIncome(value, placeholder, { respectVisibility: true });
  let suggestions = listQuickStatementCandidates(transactions, quickMatchFilter.id, { offset: quickMatchPage * 100 });
  if (!suggestions.length && quickMatchPage) {
    quickMatchPage = 0;
    suggestions = listQuickStatementCandidates(transactions, quickMatchFilter.id);
  }
  const rows = suggestions.slice(0, 100).map(({ quick, transaction }) => {
    const isCredit = transaction.direction === "credit" || quick.transaction_type === "income";
    const quickDescription = `${quick.description}${quick.note ? ` · ${quick.note}` : ""}`;
    const differences = quickStatementMatchDifferences(quick, transaction);
    return `<tr${isCredit ? " data-income-transaction" : ""}>
      <td>${isCredit ? privateIncome(quick.transaction_date) : escapeHtml(quick.transaction_date)}</td>
      <td>${isCredit ? privateIncome(quickDescription) : escapeHtml(quickDescription)}</td>
      <td>${isCredit ? privateIncome(quick.transaction_type) : escapeHtml(quick.transaction_type)}</td>
      <td>${isCredit ? privateIncome(preciseMoney(quick.amount), "₹ ••••••") : preciseMoney(quick.amount)}</td>
      <td>${differences.length ? `Different ${differences.join(", ")}` : "Same date, amount and type"}</td>
      <td><button class="secondary-button" type="button" data-quick-match="${escapeHtml(quick.id)}" data-statement-id="${escapeHtml(transaction.id)}" data-match-differences="${escapeHtml(differences.join(", "))}">Confirm match</button></td>
    </tr>`;
  });
  const statement = transactions.find((item) => item.source !== "quick" && item.id === quickMatchFilter.id);
  const statementPrivate = statement?.direction === "credit";
  const statementLabel = statement && `${statement.transaction_date} · ${statement.description} · ${preciseMoney(statement.amount)}`;
  return `<section class="card" id="quick-match-suggestions" tabindex="-1">${sectionTitle("Select a Quick Add transaction")}
    <p class="subheading">Statement: ${statementLabel ? (statementPrivate ? privateIncome(statementLabel) : escapeHtml(statementLabel)) : "Unavailable"}</p>
    <p class="subheading">Showing unmatched Quick Add entries from all months. Check the date, amount and type before linking; the statement determines the counted amount and classification.</p>
    <button class="link-button" type="button" data-show-all-quick-matches>Close</button>
    <p class="statement-upload-error" role="alert" data-quick-match-error hidden></p>
    ${dataTable(["DATE", "QUICK ADD", "TYPE", "AMOUNT", "COMPARISON", "REVIEW"], rows, "No unmatched Quick Add transactions are available.")}
    <div>${quickMatchPage ? `<button class="secondary-button" type="button" data-quick-match-page="${quickMatchPage - 1}">Previous suggestions</button>` : ""}
    ${suggestions.length > 100 ? `<button class="secondary-button" type="button" data-quick-match-page="${quickMatchPage + 1}">Next suggestions</button>` : ""}</div></section>`;
}

function transactionAccountLabel(transaction) {
  return String(transaction.account_label || "").trim() || "Unassigned";
}

function displayAccountLabel(label) {
  const match = /^(.*?)\s*-\s*([a-z0-9]{4})$/i.exec(label);
  const bank = match && banks.find((item) => item.name.toLocaleLowerCase() === match[1].toLocaleLowerCase());
  return bank ? `${bank.name} - ${match[2]}` : label;
}

function renderTransactionAccountTabs(transactions, accountLabels) {
  const counts = new Map();
  for (const transaction of transactions) {
    const label = transactionAccountLabel(transaction);
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  const tabs = [
    { label: "All accounts", value: "", count: transactions.length },
    ...accountLabels.map((label) => ({ label: displayAccountLabel(label), value: label, count: counts.get(label) || 0 }))
  ];
  return `<div class="transaction-account-tabs" role="group" aria-label="Filter transaction history by account">
    ${tabs.map(({ label, value, count }) => `<button class="transaction-account-tab" type="button" data-transaction-account="${escapeHtml(value)}" aria-pressed="${String((selectedTransactionAccount || "") === value)}">${escapeHtml(label)}<span>${count}</span></button>`).join("")}
  </div>`;
}

export function renderTransactions({ data, demo }) {
  if (demo) {
    transactionWorkspaceData = null;
    const quickTransactions = getDemoQuickTransactions();
    const quickList = quickTransactions.length ? `<section class="card demo-quick-transactions">
      <h2>Sample Quick Add transactions</h2>
      <p class="subheading">These entries are separate from the illustrated totals and disappear when you leave or reload the demo.</p>
      <ul>${quickTransactions.map((transaction) => `<li>
        <div><strong>${escapeHtml(transaction.description)}</strong><span>${escapeHtml(transaction.transaction_date)} · ${escapeHtml(transaction.transaction_type)}</span><span>${escapeHtml(transaction.note)}</span></div>
        <div class="demo-quick-amount"><strong>${preciseMoney(transaction.amount)}</strong><button type="button" class="link-button" data-demo-quick-delete="${escapeHtml(transaction.id)}" aria-label="Delete sample ${escapeHtml(transaction.description)} transaction">Delete</button></div>
      </li>`).join("")}</ul>
    </section>` : "";
    return `${pageHeading({ eyebrow: "Monthly spending", title: "Expenses", description: "Upload statements in your private workspace to review and categorize transactions." })}
      ${quickList}
      <section class="card"><h2>Sample transaction features</h2><p class="subheading">This feature overview is read-only. Sign in to upload a supported bank statement or add real transactions. Statement files are processed on this device and aren't stored.</p>
        <div class="demo-feature-grid">
          <article class="demo-feature"><h3>Quick Add</h3><p>Record an expense, income, investment, protection payment, or liability payment.</p></article>
          <article class="demo-feature"><h3>Salary safety reserve</h3><p>See warnings as recorded outflows approach the 10% salary buffer.</p></article>
          <article class="demo-feature"><h3>Credit-card bill split</h3><p>Divide a recognized bill payment between expenses, investments, protection, and linked EMIs.</p></article>
          <article class="demo-feature"><h3>EMI tracking</h3><p>Link an EMI allocation to an existing liability to update estimated principal. This records a payment; it does not send money.</p></article>
        </div></section>
      <section class="card demo-bill-guide"><h2>Credit-card bill split example</h2>
        <p class="subheading">Illustration only: a ₹9,030 bank debit containing <strong>CC BillPay</strong> is a credit-card bill payment.</p>
        <ol>
          <li>Import the bank statement in your private workspace. A matching debit in transaction history offers <strong>Split</strong>.</li>
          <li>Add allocations: for example, ₹7,000 as an Expense for Groceries and ₹2,030 as an EMI linked to an existing Phone loan. Investment and Protection allocations are also available.</li>
          <li>Enter the amounts and relevant categories or linked assets and liabilities. The total must reach the displayed whole-rupee payment amount, or match the exact debit.</li>
          <li>Save the split. The original payment becomes Irrelevant and the allocations are counted in their respective sections, avoiding double-counting the bill.</li>
        </ol>
        <p class="statement-upload-note">The split records how an already-paid bill was used; it does not send a payment. Sign in to use it.</p>
      </section>`;
  }

  transactionWorkspaceData = data;
  if (data.transactionsAvailable === false) {
    return `${pageHeading({ eyebrow: "Monthly spending", title: "Expenses", description: "Statement imports require the Finance Hub database migrations." })}
      <section class="card"><h2>Finish database setup</h2><p class="subheading">Your other financial data is available, but statement imports are disabled until Supabase creates the bank transactions table. In the repository terminal, run <code>npm run supabase:push</code>, then reload this page.</p></section>`;
  }
  if (data.transactionClassificationsAvailable === false) {
    return `${pageHeading({ eyebrow: "Monthly spending", title: "Expenses", description: "Transaction classification is being upgraded." })}
      <section class="card"><h2>Finish database setup</h2><p class="subheading">Apply the latest Supabase migrations to enable Expense, Protection, Investment, EMI Transaction, and Irrelevant classifications. In the repository terminal, run <code>npm run supabase:push</code>, then reload this page.</p></section>`;
  }

  const allTransactions = data.transactions || [];
  const splitAllocations = new Map();
  for (const transaction of allTransactions) {
    if (!transaction.split_parent_id) continue;
    if (!splitAllocations.has(transaction.split_parent_id)) splitAllocations.set(transaction.split_parent_id, []);
    splitAllocations.get(transaction.split_parent_id).push(transaction);
  }
  const today = localDate();
  const currentMonth = today.slice(0, 7);
  const { month, months, summary } = getTransactionsPeriodSummary(allTransactions);
  const filtered = month === "all"
    ? allTransactions
    : allTransactions.filter((transaction) => transactionMonth(transaction) === month);
  const linkedQuickEntries = new Map(allTransactions.filter((transaction) => transaction.source === "quick"
    && transaction.statement_transaction_id).map((transaction) => [transaction.statement_transaction_id, transaction]));
  
  // Separate Quick Add transactions that don't have a matched statement
  const unmatchedQuickTransactions = filtered.filter((transaction) => transaction.source === "quick"
    && !transaction.statement_transaction_id);
  
  // Bank statement transactions (excluding linked quick entries)
  const bankTransactions = filtered.filter((transaction) => transaction.source !== "quick");
  
  // All displayable transactions (bank + unmatched quick)
  const displayTransactions = [...bankTransactions, ...unmatchedQuickTransactions];
  
  const possibleDuplicates = findPossibleDuplicateStatements(bankTransactions, splitAllocations);
  const irrelevantTransactions = displayTransactions.filter((transaction) => getTransactionClassification(transaction) === "irrelevant");
  const toReviewTransactions = unmatchedQuickTransactions.filter((transaction) => getTransactionClassification(transaction) !== "irrelevant");
  const allAccountsTransactions = bankTransactions.filter((transaction) => getTransactionClassification(transaction) !== "irrelevant");
  const accountLabels = [...new Set(allTransactions.filter((transaction) => transaction.source !== "quick").map(transactionAccountLabel))]
    .sort((left, right) => left.localeCompare(right, "en-IN", { sensitivity: "base" }));
  if (selectedTransactionAccount && !accountLabels.includes(selectedTransactionAccount)) {
    selectedTransactionAccount = null;
  }
  const breakdowns = transactionBreakdowns(filtered, data);
  const { income, expenses, loanPayments, investmentContributions, protectionPremiums, cashOutflow } = summary;
  const net = income - cashOutflow;
  const options = [
    `<option value="all" ${month === "all" ? "selected" : ""}>All months</option>`,
    ...months.map((optionMonth) => `<option value="${optionMonth}" ${month === optionMonth ? "selected" : ""}>${escapeHtml(monthLabel(optionMonth))}</option>`)
  ].join("");
  const monthPicker = `<select class="range-select" id="transactions-month" aria-label="Filter transactions by month">${options}</select>`;
  const reserveMonth = month === "all" ? currentMonth : month;
  const reserve = calculateSalaryReserve(allTransactions, reserveMonth, today);
  const visibility = incomeVisibilityAttributes();
  const reserveMessage = !reserve ? "No salary recorded for this budget month."
    : reserve.status === "danger" ? "Salary reserve reached. Slow down spending."
      : reserve.status === "warning" ? "Approaching your salary reserve. Slow down spending."
        : "Spending is below the salary reserve warning level.";
  const expenseWarning = reserve?.status === "danger" ? "Salary buffer reached"
    : reserve?.status === "warning" ? "Approaching salary buffer" : "";
  const expenseLabel = expenseWarning ? ` aria-label="${money(expenses)}. ${expenseWarning} for ${monthLabel(reserveMonth)}."` : "";
  const expensesValue = `<span class="expense-amount expense-amount--${reserve?.status || "unknown"}"${expenseLabel}>${money(expenses)}</span>`;
  const pendingAmount = selectedMonth === "all" ? net : net;

  return `<div class="activity-page">
    ${renderUploadForm(data.accounts || [])}
    <div class="activity-header">
      <div>
        <p class="eyebrow">Monthly transactions</p>
        <h1>Expenses</h1>
      </div>
      <div class="month-selector-wrapper">
        ${monthPicker}
      </div>
    </div>

    <div class="activity-container">
      <div class="activity-main">
        <div class="summary-cards">
          ${metricCard("Income", sensitiveIncome(money(income), "₹ ••••••"), "", "", "💰")}
          ${metricCard("Expenses", money(expenses), "", "", "💳")}
          ${metricCard("Loan payments", money(loanPayments), "", "", "🏦")}
          ${metricCard("Pending amount", sensitiveIncome(money(pendingAmount), "₹ ••••••"), "", "", "⏳")}
        </div>

        <div class="activity-tabs-wrapper transaction-tabs-container">
          <button class="activity-tab${selectedTransactionTab === "classified" ? " active" : ""}" type="button" data-transaction-tab="classified" aria-pressed="${selectedTransactionTab === "classified"}">To review <span class="badge">${toReviewTransactions.length}</span></button>
          <button class="activity-tab${selectedTransactionTab === "all" ? " active" : ""}" type="button" data-transaction-tab="all" aria-pressed="${selectedTransactionTab === "all"}">All accounts</button>
          <button class="activity-tab${selectedTransactionTab === "irrelevant" ? " active" : ""}" type="button" data-transaction-tab="irrelevant" aria-pressed="${selectedTransactionTab === "irrelevant"}">Excluded</button>
        </div>

        <div class="search-filter-row">
          <div class="search-wrapper">
            <input type="text" class="search-input" placeholder="Search transactions, merchants, categories…" aria-label="Search transactions">
          </div>
          <div class="filter-actions">
            <button class="filter-button" type="button" data-action="filter-transactions">
              Filter
              <span class="chevron">›</span>
            </button>
            <button class="danger-button" type="button" data-action="delete-all-transactions" data-record-count="${displayTransactions.length}" aria-label="Delete all transactions">Delete all transactions</button>
          </div>
        </div>

        <div class="transactions-table-wrapper">
          <div class="tab-content" data-transaction-tab-content="classified"${selectedTransactionTab === "classified" ? "" : " hidden"}>
            ${renderTransactionsTable(
              toReviewTransactions,
              data.liabilities || [],
              data.accounts || [],
              data.holdings || [],
              data.retirementAccounts || [],
              data.goals || [],
              data.investmentRetirementAvailable === true,
              null,
              data.incomeCategoriesAvailable !== false,
              linkedQuickEntries,
              splitAllocations,
              possibleDuplicates
            )}
          </div>
          <div class="tab-content" data-transaction-tab-content="all"${selectedTransactionTab === "all" ? "" : " hidden"}>
            ${renderTransactionAccountTabs(allAccountsTransactions, accountLabels)}
            ${renderTransactionsTable(
              allAccountsTransactions,
              data.liabilities || [],
              data.accounts || [],
              data.holdings || [],
              data.retirementAccounts || [],
              data.goals || [],
              data.investmentRetirementAvailable === true,
              selectedTransactionAccount,
              data.incomeCategoriesAvailable !== false,
              linkedQuickEntries,
              splitAllocations,
              possibleDuplicates,
              false,
              true
            )}
            ${renderQuickMatchSuggestions(allTransactions)}
          </div>
          <div class="tab-content" data-transaction-tab-content="irrelevant"${selectedTransactionTab === "irrelevant" ? "" : " hidden"}>
            ${irrelevantTransactions.length > 0 ? renderTransactionsTable(
              irrelevantTransactions,
              data.liabilities || [],
              data.accounts || [],
              data.holdings || [],
              data.retirementAccounts || [],
              data.goals || [],
              data.investmentRetirementAvailable === true,
              null,
              data.incomeCategoriesAvailable !== false,
              linkedQuickEntries,
              splitAllocations,
              possibleDuplicates,
              true
            ) : '<p class="subheading">No excluded transactions.</p>'}
          </div>
        </div>
      </div>

      <div class="activity-sidebar">
        <div class="sidebar-card upload-card">
          <div class="upload-icon">📤</div>
          <h3>Upload bank statement</h3>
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
                  <span>₹${money(liability.amount || 0)}</span>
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
                  <span>₹${money(holding.current_value || 0)}</span>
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
                  <span>₹${money(policy.amount || 0)}/month</span>
                </div>
                <button class="item-action">›</button>
              </div>
            `).join('') : '<p class="sidebar-empty">No protection recorded</p>'}
          </div>
        </div>
      </div>
    </div>
    <dialog class="finance-dialog" id="transaction-bank-dialog" aria-labelledby="transaction-bank-title">
      <form class="finance-dialog-form" id="transaction-bank-form">
        <div class="finance-dialog-header"><h2 id="transaction-bank-title">Assign bank account</h2></div>
        <p>Only assign this transaction if it is not already included in the opening balance. Matched entries count once. Unassigned transactions do not change bank balances.</p>
        <label class="form-field"><span>Bank account</span><select name="account_id"><option value="">Not assigned</option>${(data.accounts || []).filter((account) => isBankAssetAccount(account) && account.balance_tracking_start_date).map((account) => `<option value="${escapeHtml(account.id)}">${escapeHtml(account.name)} · from ${escapeHtml(account.balance_tracking_start_date)}</option>`).join("")}</select></label>
        <p class="finance-dialog-error" role="alert" hidden></p>
        <div class="finance-dialog-footer"><button class="secondary-button" type="button" data-action="cancel-transaction-bank">Cancel</button><button class="primary-button" type="submit">Save assignment</button></div>
      </form>
    </dialog>
    <dialog class="finance-dialog" id="quick-investment-estimate-dialog" aria-labelledby="quick-investment-estimate-title">
      <form class="finance-dialog-form" id="quick-investment-estimate-form">
        <div class="finance-dialog-header"><h2 id="quick-investment-estimate-title">Add broker estimate</h2></div>
        <p>Only add this estimate if the transaction is not already included in the broker's saved values. After syncing, remove it when the broker includes the purchase.</p>
        <label class="form-field"><span>Broker holding</span><select name="holding_id" required></select></label>
        <p class="finance-dialog-error" role="alert" hidden></p>
        <div class="finance-dialog-footer"><button class="secondary-button" type="button" data-cancel-investment-estimate>Cancel</button><button class="primary-button" type="submit">Add estimate</button></div>
      </form>
    </dialog>
  </div>`;
}

export function getTransactionWorkspaceData() {
  return transactionWorkspaceData;
}

export function renderStatementImportResult({ scanned, inserted, duplicates, duplicateTransactions = [], reviewQuickMatches = false }) {
  const maskedIncome = (value, placeholder) => sensitiveIncome(value, placeholder, { respectVisibility: true });
  const rows = duplicateTransactions.map((transaction, index) => {
    const isCredit = transaction.direction === "credit";
    const existing = transaction.existing;
    return `<tr>
      <td><label class="statement-duplicate-check"><input type="checkbox" data-add-skipped="${index}" aria-label="Add statement entry ${index + 1} as a separate transaction"></label></td>
      <td>${isCredit ? maskedIncome(transaction.transaction_date) : escapeHtml(transaction.transaction_date)}</td>
      <td>${isCredit ? maskedIncome(transaction.description) : escapeHtml(transaction.description)}</td>
      <td>${isCredit ? "Credit" : "Debit"}</td>
      <td>${isCredit ? maskedIncome(money(transaction.amount), "₹ ••••••") : money(transaction.amount)}</td>
      <td>${existing ? `${existing.direction === "credit" ? maskedIncome(existing.transaction_date) : escapeHtml(existing.transaction_date)} · ${existing.direction === "credit" ? maskedIncome(existing.description) : escapeHtml(existing.description)} · ${existing.direction === "credit" ? maskedIncome(money(existing.amount), "₹ ••••••") : money(existing.amount)} · ${escapeHtml(existing.account_label)}` : ""}</td>
    </tr>`;
  });
  return `<div class="statement-preview-form">
    <div class="statement-preview-header"><div><p class="eyebrow">Import complete</p><h2>${duplicates ? "Review duplicates" : "Statement imported"}</h2></div><button class="goal-wizard-close" type="button" aria-label="Close import report" data-statement-action="close">×</button></div>
    <p class="statement-preview-meta" role="status">Scanned ${scanned}; added ${inserted}; skipped ${duplicates} duplicate${duplicates !== 1 ? 's' : ''}.</p>
    ${reviewQuickMatches ? '<p class="statement-upload-note">Check Expenses for Quick Add matches that need to be reviewed.</p>' : ""}
    ${duplicates ? `<p class="statement-upload-note">These entries matched previously imported bank transactions, not Quick Add entries. Select an entry only if it represents a separate transaction; adding it will affect your balances and totals.</p>
    <div class="statement-preview-table statement-duplicates"><table class="data-table"><thead><tr><th>Add</th><th>DATE</th><th>DESCRIPTION</th><th>TYPE</th><th>AMOUNT</th><th>EXISTING BANK ENTRY</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>
    <p class="statement-preview-error" role="alert" hidden></p>` : ""}
    <div class="statement-preview-footer">${duplicates ? '<button class="primary-button" type="button" data-statement-action="add-skipped">Add selected separately</button>' : ""}<button class="secondary-button" type="button" data-statement-action="close">Done</button></div>
  </div>`;
}

export function renderStatementPreview({
  rows,
  fileName,
  skippedRows,
  accountLabel,
  accounts = [],
  holdings = [],
  retirementAccounts = [],
  goals = [],
  liabilities = [],
  investmentContributionsAvailable = true,
  investmentHoldingsAvailable = false,
  investmentRetirementAvailable = false,
  protectionPaymentsAvailable = true,
  incomeCategoriesAvailable = true,
  liabilityPaymentsAvailable = true,
  verificationNotice = ""
}) {
  const tableRows = rows.map((row, index) => {
    const classification = getTransactionClassification(row);
    const categoryOptions = (row.direction === "credit"
      ? [{ value: "", label: "Income" }, ...irrelevantCategories]
      : [{ value: "", label: "Choose a category" }, ...transactionCategories]).map(({ value, label }) => (
      `<option value="${value}" ${selectedExpenseCategory(row) === (value || null) ? "selected" : ""}${row.direction === "debit" && !value ? " disabled" : ""}>${label}</option>`
    )).join("");
    const classificationOptions = row.direction === "credit"
      ? [["income", "Income"], ["irrelevant", "Irrelevant"]]
      : [["expense", "Expense"], ["protection", "Protection"], ["investment", "Investment"], ["emi", "EMI Transaction"], ["irrelevant", "Irrelevant"]];
    const options = classificationOptions.map(([value, label]) => (
      `<option value="${value}" ${classification === value ? "selected" : ""}>${label}</option>`
    )).join("");
    const isCredit = row.direction === "credit";
    const visibility = incomeVisibilityAttributes();
    const classificationControls = `<select class="statement-classification-select" aria-label="Classification for transaction ${index + 1}" data-preview-classification="${index}">${options}</select>
        <div class="statement-classification-fields" data-classification-fields="expense" data-classification-index="${index}" ${classification === "expense" ? "" : "hidden"}>
          <label class="form-field"><span>Expense category</span><select aria-label="Expense category for transaction ${index + 1}" data-preview-category="${index}" ${row.investmentContribution || row.liability_id || row.protection_category ? "disabled" : ""}>${categoryOptions}</select></label>
        </div>
        <div class="statement-classification-fields" data-classification-fields="income" data-classification-index="${index}" ${classification === "income" ? "" : "hidden"}>${isCredit ? incomeCategorySelect(row, { previewIndex: index, available: incomeCategoriesAvailable }) : ""}</div>
        <div class="statement-classification-fields" data-classification-fields="protection" data-classification-index="${index}" ${classification === "protection" ? "" : "hidden"}>${protectionPaymentControls(row, index, protectionPaymentsAvailable)}</div>
        <div class="statement-classification-fields" data-classification-fields="investment" data-classification-index="${index}" ${classification === "investment" ? "" : "hidden"}>${investmentContributionControls(
          row,
          index,
          accounts,
          holdings,
          retirementAccounts,
          goals,
          investmentContributionsAvailable,
          investmentHoldingsAvailable,
          investmentRetirementAvailable
        )}</div>
        <div class="statement-classification-fields" data-classification-fields="emi" data-classification-index="${index}" ${classification === "emi" ? "" : "hidden"}>${liabilityPaymentControls(row, index, liabilities, liabilityPaymentsAvailable)}</div>`;
    return `<tr>
      <td>${isCredit ? sensitiveIncome(row.transaction_date) : escapeHtml(row.transaction_date)}</td>
      <td>${isCredit ? sensitiveIncome(row.description) : escapeHtml(row.description)}${row.reference ? `<span class="table-secondary">${isCredit ? sensitiveIncome(row.reference) : escapeHtml(row.reference)}</span>` : ""}</td>
      <td>${row.direction === "debit" ? "Debit" : "Credit"}</td>
      <td>${isCredit ? sensitiveIncome(money(row.amount), "₹ ••••••") : money(row.amount)}</td>
      <td>${isCredit ? `<div data-income-revealed${visibility.revealed}>${classificationControls}</div>` : classificationControls}${isCreditBill(row) ? '<span class="table-secondary">Credit-card bill detected. Default: Irrelevant, excluded from totals. After saving, use Split under Irrelevant transactions to allocate it later.</span>' : ""}</td>
    </tr>`;
  });
  return `<form class="statement-preview-form" id="statement-preview-form">
    <div class="statement-preview-header"><div><p class="eyebrow">Review before saving</p><h2>Statement scan</h2></div><button class="goal-wizard-close" type="button" aria-label="Close preview" data-statement-action="close">×</button></div>
    <p class="statement-preview-meta">${rows.some((row) => row.direction === "credit") ? sensitiveIncome(fileName) : escapeHtml(fileName)} · ${escapeHtml(accountLabel)} · ${rows.length} transactions scanned${skippedRows ? ` · ${skippedRows} non-transaction rows skipped` : ""}</p>
    ${verificationNotice ? `<p class="statement-upload-note" role="status">${escapeHtml(verificationNotice)}</p>` : ""}
    <p class="statement-upload-note">Classify debits as Expense, Protection, Investment, EMI Transaction, or Irrelevant. Authenticate to review credits and choose a source for each Income credit. Choose a policy type for Protection; premiums stay separate from expenses.</p>
    <div class="statement-preview-table">${dataTable(["DATE", "DESCRIPTION", "TYPE", "AMOUNT", "CLASSIFICATION"], tableRows, "No transactions found.")}</div>
    <p class="statement-preview-error" role="alert" hidden></p>
    <div class="statement-preview-footer"><span>Duplicate transactions are skipped on re-upload.</span><button class="primary-button" type="submit">Save ${rows.length} transactions</button></div>
  </form>`;
}
