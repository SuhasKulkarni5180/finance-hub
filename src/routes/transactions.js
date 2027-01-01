import { getAuthenticatedUserId, showToast } from "../app.js";
import { readPdfDocument } from "../lib/pdf-file.js";
import { isTransactionCategory } from "../lib/statement-parser.js";
import { setDocumentUploadBusy } from "../lib/document-upload-controls.js";
import {
  confirmUncertainDocument, detectBankAccountSuffix, inspectDocumentIdentity, resolveSelectedStatementAccount
} from "../lib/document-validation.js";
import {
  applyRememberedStatementCategories,
  clearRememberedStatementCategories,
  rememberStatementClassification
} from "../lib/statement-category-memory.js";
import {
  getTransactionWorkspaceData,
  renderStatementImportResult,
  renderStatementPreview,
  renderTransactions,
  getTransactionClassification,
  validateStatementExpenseCategories,
  setTransactionsAccount,
  setTransactionsMonth,
  setTransactionTab,
  setQuickMatchPage,
  setQuickMatchFilter
} from "../modules/transactions.js";
import {
  addSkippedBankTransactions,
  assignTransactionBank,
  importBankTransactions,
  deleteAllBankTransactions,
  deleteBankTransaction,
  updateBankTransactionCategory,
  updateBankTransactionInvestment,
  updateBankTransactionHoldingInvestment,
  updateBankTransactionRetirementInvestment,
  updateBankTransactionLiability,
  updateBankTransactionProtection,
  updateBankTransactionIncome
} from "../services/transactions.js";
import { saveFinancialAssetWithGoal } from "../services/finance.js";
import { isIncomeCategory } from "../models/finance.js";
import { isInvestmentLinkedToArchivedGoal, validateGoalDates } from "../models/goals.js";
import { isIncomeVisible } from "../lib/income-privacy.js";
import { isCreditBill, markCreditBillForImport } from "../models/credit-bill-split.js";
import { formatGoalName, normalizeName } from "../lib/name-formatting.js";
import {
  checkDocumentImport, claimDocumentImport, documentOwnerId, finishDocumentImport,
  getDocumentImport, listBankDocumentBindings, reportFailedDocumentImport,
  saveDocumentBinding
} from "../services/documents.js";

let pendingImport = null;
let pendingSkippedImport = null;
let uploadBusy = false;
let saveBusy = false;
let bankAssignment = null;
let bankAssignmentBusy = false;

function showUploadError(form, message) {
  const error = form.querySelector(".statement-upload-error");
  error.textContent = message;
  error.hidden = false;
}

function showPreviewError(dialog, message) {
  const error = dialog.querySelector(".statement-preview-error");
  error.textContent = message;
  error.hidden = false;
}

function rerenderExpensesFromCache() {
  const data = getTransactionWorkspaceData();
  const mainContent = document.querySelector("#main-content");
  if (!data || !mainContent) return;
  mainContent.innerHTML = renderTransactions({ data, demo: false });
  document.querySelector("#transactions-month")?.focus();
}

function rememberClassification(row, type, value) {
  return rememberStatementClassification(row.description, { type, value })
    .catch((error) => {
      console.error("Could not remember the selected statement classification:", error);
      showToast(error.message || "The selection is saved for this statement but could not be remembered.");
    });
}

function suggestEmiClassification(rows, available) {
  if (!available) return;
  for (const row of rows) {
    if (
      row.direction === "debit"
      && row.transaction_classification === "expense"
      && !isCreditBill(row)
      && row.category === "ignore"
      && !row.liability_id
      && !row.investment_account_id
      && !row.investment_holding_id
      && !row.investment_retirement_account_id
      && !row.protection_category
      && /\bemi\b/i.test(row.description)
    ) {
      row.category = null;
      row.liabilityPaymentSuggested = true;
      row.transaction_classification = "emi";
    }
  }
}

function setAlternativeClassificationToggles(index, activeKind) {
  for (const kind of ["investment", "protection", "liability"]) {
    if (kind === activeKind) continue;
    const toggle = document.querySelector(`[data-preview-${kind}-toggle="${index}"]`);
    if (toggle) toggle.disabled = Boolean(activeKind);
  }
}

function updatePreviewClassification(select) {
  const index = Number(select.dataset.previewClassification);
  const row = pendingImport?.rows[index];
  if (!row) return;
  const previousClassification = row.transaction_classification || getTransactionClassification(row);
  const classification = select.value;
  if (row.category && previousClassification === "expense") row.expenseCategoryBackup = row.category;
  if (classification !== "emi") row.liabilityPaymentSuggested = false;
  row.transaction_classification = classification;
  if (classification !== "income") row.income_category = null;
  const activeKind = classification === "investment"
    ? "investment"
    : classification === "emi" ? "liability" : classification === "protection" ? "protection" : null;

  setAlternativeClassificationToggles(index, null);
  for (const kind of ["investment", "protection", "liability"]) {
    const toggle = document.querySelector(`[data-preview-${kind}-toggle="${index}"]`);
    if (!toggle) continue;
    const shouldBeActive = kind === activeKind;
    if (toggle.checked !== shouldBeActive) {
      toggle.disabled = false;
      toggle.checked = shouldBeActive;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  const categorySelect = document.querySelector(`[data-preview-category="${index}"]`);
  if (classification === "expense") {
    row.category = row.expenseCategoryBackup || null;
  } else if (classification === "income") {
    row.category = null;
  } else if (classification === "irrelevant") {
    row.category = "ignore";
    row.income_category = null;
    row.protection_category = null;
    rememberClassification(row, "irrelevant", "irrelevant");
  } else {
    row.category = null;
  }
  row.transaction_classification = classification;
  if (categorySelect) categorySelect.value = row.category || "";

  document.querySelectorAll(`[data-classification-index="${index}"]`).forEach((fields) => {
    fields.hidden = fields.dataset.classificationFields !== classification;
  });
  if (classification !== "investment") {
    row.investmentCreatingNew = false;
    updateNewInvestmentAssetFields(index, false);
  }
}

function updateNewInvestmentAssetFields(index, creating, assetType, goalChoice) {
  const fields = document.querySelector(`[data-preview-new-investment-fields="${index}"]`);
  const existingAsset = document.querySelector(`[data-preview-investment-asset="${index}"]`);
  const typeSelect = document.querySelector(`[data-preview-new-asset-type="${index}"]`);
  const holdingFields = document.querySelector(`[data-preview-new-holding-fields="${index}"]`);
  const openingValueField = document.querySelector(`[data-preview-new-asset-opening-value="${index}"]`);
  const openingValue = document.querySelector(`[data-preview-new-asset-value="${index}"]`);
  const goalFields = document.querySelector(`[data-preview-new-goal-fields="${index}"]`);
  if (fields) fields.hidden = !creating;
  if (existingAsset) {
    existingAsset.disabled = creating;
    existingAsset.required = !creating && Boolean(document.querySelector(`[data-preview-investment-toggle="${index}"]`)?.checked);
  }
  const selectedType = assetType || typeSelect?.value;
  const isMarketHolding = creating && ["mutual_fund", "stocks"].includes(selectedType);
  if (holdingFields) holdingFields.hidden = !isMarketHolding;
  if (openingValueField) openingValueField.hidden = isMarketHolding;
  if (openingValue) openingValue.disabled = !creating || isMarketHolding;
  fields?.querySelectorAll("[data-preview-new-asset-type], [data-preview-new-asset-name], [data-preview-new-asset-value], [data-preview-new-asset-symbol], [data-preview-new-asset-quantity], [data-preview-new-asset-average], [data-preview-new-asset-current], [data-preview-new-asset-goal]").forEach((input) => {
    const isHoldingInput = ["symbol", "quantity", "average", "current"].some((part) => input.matches(`[data-preview-new-asset-${part}]`));
    const isOpeningValue = input.matches("[data-preview-new-asset-value]");
    input.disabled = !creating || (isHoldingInput && !isMarketHolding) || (isOpeningValue && isMarketHolding);
  });
  const selectedGoal = goalChoice || document.querySelector(`[data-preview-new-asset-goal="${index}"]`)?.value;
  const creatingGoal = creating && selectedGoal === "create_new";
  if (goalFields) goalFields.hidden = !creatingGoal;
  goalFields?.querySelectorAll("input, select").forEach((input) => {
    input.disabled = !creatingGoal;
  });
}

function updateNewInvestmentGoalSummary(index) {
  const row = pendingImport?.rows[index];
  if (!row?.investmentCreatingNew) return;
  const details = row.newInvestmentAsset || {};
  const goal = details.goalId === "create_new"
    ? { name: details.goalName, target_amount: details.goalTarget }
    : (pendingImport.goals || []).find((item) => item.id === details.goalId);
  const summary = document.querySelector(`[data-preview-investment-summary="${index}"]`);
  if (!summary) return;
  if (!goal?.name) {
    summary.textContent = "Choose or create a goal to see its contribution impact.";
    return;
  }
  const targetAmount = Number(goal.target_amount);
  const impact = Number.isFinite(targetAmount) && targetAmount > 0
    ? ` · ${((Number(row.amount) || 0) / targetAmount * 100).toFixed(2)}% of target`
    : "";
  const amount = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0
  }).format(Number(row.amount) || 0);
  summary.textContent = `Linked goal: ${formatGoalName(goal.name)} · contribution ${amount}${impact}`;
}

function investmentChoice(row) {
  if (row.investmentAssetChoice) return row.investmentAssetChoice;
  if (row.investment_retirement_account_id) return `retirement:${row.investment_retirement_account_id}`;
  if (row.investment_holding_id) return `holding:${row.investment_holding_id}`;
  if (row.investment_account_id) return `account:${row.investment_account_id}`;
  if (row.investmentAccountChoice) {
    return row.investmentAccountChoice.includes(":")
      ? row.investmentAccountChoice
      : `account:${row.investmentAccountChoice}`;
  }
  return "";
}

function linkedGoalId(choice, goals) {
  if (isInvestmentLinkedToArchivedGoal(choice, goals)) return null;
  const [kind, assetId] = String(choice || "").split(":");
  const linkedField = kind === "holding"
    ? "investment_holding_id"
    : kind === "retirement" ? "retirement_account_id" : "financial_account_id";
  const linked = goals.filter((goal) => (
    goal.status === "active"
    && (goal.linked_assets || []).some((asset) => asset[linkedField] === assetId)
  ));
  return linked.length === 1 ? linked[0].id : null;
}

async function prepareInvestmentContributions(rows, data, expectedUserId) {
  if (!data) throw new Error("Reload your financial data before assigning a transaction to an investment.");
  if (data.transactionClassificationsAvailable === false) {
    throw new Error("Apply the latest Supabase migrations to enable the transaction classification workflow.");
  }
  if (!data.investmentContributionsAvailable && !data.investmentHoldingsAvailable && !data.investmentRetirementAvailable) {
    throw new Error("Investment linking requires the latest Supabase migration. Run npm run supabase:push, then reload.");
  }

  const goals = data.goals || [];
  const createdAssets = new Map();
  for (const row of rows) {
    const details = row.newInvestmentAsset;
    if (row.investmentContribution && row.investmentCreatingNew && details?.goalId === "create_new") {
      validateGoalDates(details.goalStartDate, details.goalDate);
    }
  }
  for (const row of rows) {
    if (!row.investmentContribution) continue;
    if (row.direction !== "debit") {
      throw new Error("Only debit transactions can be assigned as investment contributions.");
    }

    let choice = investmentChoice(row);
    let createdWithGoal = false;
    if (row.investmentCreatingNew) {
      const details = row.newInvestmentAsset || {};
      const assetType = details.type;
      const asset = {
        name: String(details.name || "").trim(),
        current_value: ["mutual_fund", "stocks"].includes(assetType)
          ? Number(details.quantity) * Number(details.currentPrice)
          : Number(details.currentValue)
      };
      if (["mutual_fund", "stocks"].includes(assetType)) {
        asset.symbol = String(details.symbol || "").trim();
        asset.quantity = Number(details.quantity);
        asset.average_price = Number(details.averagePrice);
        asset.current_price = Number(details.currentPrice);
      }
      const goalId = details.goalId !== "create_new" ? details.goalId : null;
      const newGoal = details.goalId === "create_new"
        ? {
          name: details.goalName,
          category: details.goalCategory,
          wealth_type: details.goalWealthType || "planned",
          target_amount: details.goalTarget,
          start_date: details.goalStartDate || null,
          target_date: details.goalDate || null
        }
        : null;
      if (!goalId && !newGoal) {
        throw new Error("Choose an existing goal or complete the new goal details for this asset.");
      }
      const goalKey = goalId || `new:${normalizeName(newGoal?.name)}:${newGoal?.category}:${newGoal?.target_amount}:${newGoal?.wealth_type}:${newGoal?.start_date}:${newGoal?.target_date}`;
      const assetKey = `${assetType}:${normalizeName(asset.name)}:${goalKey}`;
      choice = createdAssets.get(assetKey) || "";
      if (!choice) {
        const matchingAssetName = normalizeName(asset.name);
        const existingAccount = ["savings_account", "rd", "fd"].includes(assetType)
          ? (data.accounts || []).find((item) => normalizeName(item.name) === matchingAssetName
            && item.account_type === assetType && item.balance_type === "asset")
          : null;
        const existingHolding = ["mutual_fund", "stocks"].includes(assetType)
          ? (data.holdings || []).find((item) => normalizeName(item.name) === matchingAssetName
            && item.holding_type === (assetType === "mutual_fund" ? "mutual_fund" : "equity"))
          : null;
        const existingRetirementAccount = ["epf", "nps"].includes(assetType)
          ? (data.retirementAccounts || []).find((item) => normalizeName(item.name) === matchingAssetName
            && item.account_type === assetType)
          : null;
        if (existingAccount || existingHolding || existingRetirementAccount) {
          const existingKind = existingHolding ? "holding" : existingRetirementAccount ? "retirement" : "account";
          const existingId = (existingAccount || existingHolding || existingRetirementAccount).id;
          choice = `${existingKind}:${existingId}`;
          if (!goalId || linkedGoalId(choice, goals) !== goalId) {
            throw new Error("An asset with this name already exists. Select it from the investment list and use its linked goal.");
          }
        } else {
          const saved = await saveFinancialAssetWithGoal({ assetType, asset, goalId, newGoal, expectedUserId });
          const kind = ["mutual_fund", "stocks"].includes(assetType)
            ? "holding"
            : ["epf", "nps"].includes(assetType) ? "retirement" : "account";
          choice = `${kind}:${saved.asset_id}`;
          createdAssets.set(assetKey, choice);
          createdWithGoal = true;
        }
      } else {
        createdWithGoal = true;
      }
      row.investmentAssetChoice = choice;
      row.investmentCreatingNew = false;
    }
    const [kind, assetId] = choice.split(":");
    const account = kind === "account" && data.investmentContributionsAvailable
      ? data.accounts.find((item) => item.id === assetId)
      : null;
    const holding = kind === "holding" && data.investmentHoldingsAvailable
      ? (data.holdings || []).find((item) => item.id === assetId)
      : null;
    const retirementAccount = kind === "retirement" && data.investmentRetirementAvailable
      ? (data.retirementAccounts || []).find((item) => item.id === assetId)
      : null;
    if (!account && !holding && !retirementAccount && !createdWithGoal) {
      throw new Error("Choose an existing investment asset. EPF/NPS statement links require the latest Supabase migration.");
    }
    if (holding && !["mutual_fund", "equity"].includes(holding.holding_type)) {
      throw new Error("Choose a mutual fund or stock holding for this investment contribution.");
    }
    if (account && (!["savings_account", "rd", "fd"].includes(account.account_type) || account.balance_type !== "asset")) {
      throw new Error("Choose an existing savings account, RD, or FD for this investment contribution.");
    }
    if (!createdWithGoal && !linkedGoalId(choice, goals)) {
      throw new Error("This asset has no linked active goal. Assign it a goal in Investments before importing the contribution.");
    }

    row.investment_account_id = kind === "account" ? assetId : null;
    row.investment_holding_id = kind === "holding" ? assetId : null;
    row.investment_retirement_account_id = kind === "retirement" ? assetId : null;
    row.investmentAssetChoice = choice;
    row.category = null;
    await rememberClassification(row, "investment", choice);
  }
}

async function clearSavedTransactionClassification(transaction) {
  if (transaction.liability_id) {
    await updateBankTransactionLiability(transaction.id, null);
  } else if (transaction.investment_retirement_account_id) {
    await updateBankTransactionRetirementInvestment(transaction.id, null);
  } else if (transaction.investment_holding_id) {
    await updateBankTransactionHoldingInvestment(transaction.id, null);
  } else if (transaction.investment_account_id) {
    await updateBankTransactionInvestment(transaction.id, null);
  } else if (transaction.protection_category) {
    await updateBankTransactionCategory(transaction.id, "ignore");
  } else {
    return false;
  }
  return true;
}

async function saveSavedTransactionClassification(transactionId, classification, value) {
  const transaction = (getTransactionWorkspaceData()?.transactions || [])
    .find((item) => item.id === transactionId);
  if (!transaction) throw new Error("Transaction is no longer available. Reload and try again.");

  let unlinked = false;
  try {
    if (classification === "expense") {
      unlinked = await clearSavedTransactionClassification(transaction);
      await updateBankTransactionCategory(transactionId, value);
    } else if (classification === "irrelevant") {
      unlinked = await clearSavedTransactionClassification(transaction);
      await updateBankTransactionCategory(transactionId, "ignore", "irrelevant");
    } else if (classification === "income") {
      await updateBankTransactionIncome(transactionId, value);
    } else if (classification === "protection") {
      await updateBankTransactionProtection(transactionId, value);
    } else if (classification === "emi") {
      if (transaction.investment_retirement_account_id || transaction.investment_holding_id
        || transaction.investment_account_id || transaction.protection_category) {
        unlinked = await clearSavedTransactionClassification(transaction);
      }
      await updateBankTransactionLiability(transactionId, value);
    } else if (classification === "investment") {
      const [kind, assetId] = String(value || "").split(":");
      if (!assetId) throw new Error("Choose an investment asset.");
      if (kind === "account") await updateBankTransactionInvestment(transactionId, assetId);
      else if (kind === "holding") await updateBankTransactionHoldingInvestment(transactionId, assetId);
      else if (kind === "retirement") await updateBankTransactionRetirementInvestment(transactionId, assetId);
      else throw new Error("Choose a valid investment asset.");
    }
  } catch (error) {
    if (!unlinked) throw error;
    document.dispatchEvent(new CustomEvent("financehub:refresh"));
    throw new Error(`The previous link was removed, but the new classification was not saved. Review the refreshed transaction. ${error.message || ""}`);
  }
  document.dispatchEvent(new CustomEvent("financehub:refresh"));
}

function handleSavedClassificationChange(select) {
  const classification = select.value;
  const editor = select.closest(".transaction-classification-editor");
  editor?.querySelectorAll("[data-saved-classification-fields]").forEach((fields) => {
    fields.hidden = fields.dataset.savedClassificationFields !== classification;
  });
}

function findInvestmentChoice(input) {
  const list = document.getElementById(input.getAttribute("list"));
  const matches = Array.from(list?.options || []).filter((option) => normalizeName(option.value) === normalizeName(input.value));
  if (matches.length > 1) throw new Error("More than one investment has this name and type. Rename one before selecting it.");
  return matches[0]?.dataset.investmentChoice || "";
}

function positionTransactionEditor(button, editor) {
  const rect = button.getBoundingClientRect();
  const width = Math.min(320, window.innerWidth - 24);
  const below = Math.max(0, window.innerHeight - rect.bottom - 18);
  const above = Math.max(0, rect.top - 18);
  const placeBelow = below >= 160 || below >= above;
  editor.style.maxHeight = `${placeBelow ? below : above}px`;
  editor.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))}px`;
  editor.style.top = `${placeBelow ? rect.bottom + 6 : Math.max(12, rect.top - editor.offsetHeight - 6)}px`;
}

function closeTransactionEditor(container) {
  const editor = container.querySelector(".transaction-classification-editor");
  const row = container.closest("tr");
  const button = row?.querySelector(".transaction-edit-button");
  editor.hidden = true;
  if (button) {
    button.textContent = "Edit";
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-label", "Edit transaction category");
  }
}

async function saveTransactionEditor(button, container, editor) {
  const select = editor.querySelector(".transaction-classification-select");
  const classification = select.value;
  const selectors = {
    expense: ".transaction-category-select",
    income: ".transaction-income-select",
    protection: ".transaction-protection-select",
    investment: "[data-transaction-investment]",
    emi: ".transaction-liability-select"
  };
  try {
    const field = selectors[classification] ? editor.querySelector(selectors[classification]) : null;
    if (classification !== "irrelevant" && (!field || field.disabled || !field.value)) {
      throw new Error("Choose a value for the selected transaction classification.");
    }
    const value = classification === "investment" ? findInvestmentChoice(field) : field?.value || null;
    if (classification === "investment" && !value) throw new Error("Choose an investment from the list.");
    button.disabled = true;
    editor.inert = true;
    await saveSavedTransactionClassification(select.dataset.transactionClassification, classification, value);
    if (button.isConnected) closeTransactionEditor(container);
  } catch (error) {
    console.error("Could not save transaction classification:", error);
    showToast(error.message || "Couldn't update the transaction classification.");
  } finally {
    button.disabled = false;
    editor.inert = false;
  }
}

async function scanStatement(form) {
  if (uploadBusy) return;
  const expectedOwner = getAuthenticatedUserId();
  const submitButton = form.querySelector('button[type="submit"]');
  const error = form.querySelector(".statement-upload-error");
  error.textContent = "";
  error.hidden = true;

  const formData = new FormData(form);
  const passwordInput = form.querySelector('input[name="pdfPassword"]');
  const pdfPassword = passwordInput.value;
  formData.delete("pdfPassword");
  const file = form.querySelector('input[name="statement"]').files?.[0];
  if (!file) {
    showUploadError(form, "Choose a PDF statement first.");
    return;
  }

  passwordInput.value = "";
  uploadBusy = true;
  submitButton.disabled = true;
  setDocumentUploadBusy(form, true);
  submitButton.textContent = "Reading statement…";
  try {
    if (!expectedOwner) throw new Error("Sign in before importing a document.");
    const owner = await documentOwnerId(expectedOwner);
    const pdf = await readPdfDocument(file, pdfPassword);
    const workspace = getTransactionWorkspaceData();
    if (workspace?.transactionClassificationsAvailable === false) {
      throw new Error("Apply the latest Supabase migrations to enable the transaction classification workflow.");
    }
    const suffix = detectBankAccountSuffix(pdf.text);
    const bindings = await listBankDocumentBindings(owner);
    let accountConfirmation = "";
    const { accountId, accountLabel, accountKey, institution } = resolveSelectedStatementAccount({
      selectedAccountId: String(formData.get("accountId") || ""), suffix, bindings,
      accounts: workspace?.accounts || [], transactions: workspace?.transactions || []
    }, (message) => {
      accountConfirmation = message;
      return true;
    });
    const identity = inspectDocumentIdentity({ text: pdf.text, kind: "bank", institution, suffix });
    confirmUncertainDocument(identity.uncertainties, (message) => window.confirm(message), accountConfirmation);
    const savedInstitution = bindings.find((binding) => binding.account_key === accountKey)?.institution || institution;
    const previousImport = await getDocumentImport(pdf.hash, owner);
    const retry = checkDocumentImport(previousImport, (message) => window.confirm(message));

    const { parsePdfStatement } = await import("../lib/pdf-statement.js");
    const parsed = await parsePdfStatement(pdf.data, pdfPassword);
    parsed.transactions.forEach((row) => {
      if (markCreditBillForImport(row)) return;
      row.transaction_classification = row.direction === "credit"
        ? row.category === "ignore" ? "irrelevant" : "income"
        : "expense";
    });
    try {
      await applyRememberedStatementCategories(parsed.transactions, {
        liabilities: workspace?.liabilities || [],
        accounts: workspace?.accounts || [],
        holdings: workspace?.holdings || [],
        retirementAccounts: workspace?.retirementAccounts || [],
        investmentAvailable: workspace?.investmentContributionsAvailable !== false,
        investmentHoldingsAvailable: workspace?.investmentHoldingsAvailable !== false,
        investmentRetirementAvailable: workspace?.investmentRetirementAvailable === true,
        protectionAvailable: workspace?.protectionPaymentsAvailable !== false,
        incomeAvailable: workspace?.incomeCategoriesAvailable !== false,
        liabilityAvailable: workspace?.liabilityPaymentsAvailable !== false
      });
    } catch (memoryError) {
      console.error("Could not apply remembered statement classifications:", memoryError);
      showToast(memoryError.message || "Could not read remembered categories; this statement is still available to review.");
    }
    suggestEmiClassification(parsed.transactions, workspace?.liabilityPaymentsAvailable !== false);
    parsed.transactions.forEach((row) => {
      if (row.transaction_classification !== "expense") return;
      if (isTransactionCategory(row.category)) row.expenseCategoryBackup = row.category;
      else row.category = null;
    });
    if (parsed.transactions.length > 2000) {
      throw new Error("This statement contains more than 2,000 transactions. Export a single month and upload it separately.");
    }

    pendingImport = {
      rows: parsed.transactions,
      accountId,
      accountLabel,
      documentImport: { hash: pdf.hash, kind: "bank", accountKey, institution: savedInstitution, suffix, retry, owner },
      verificationNotice: `Detected account ending ${suffix}.${identity.uncertainties.length
        ? ` Manually confirmed: ${identity.uncertainties.join(", ")} could not be verified automatically.` : ""}`,
      fileName: file.name,
      scanned: parsed.transactions.length,
      skippedRows: parsed.skippedRows,
      accounts: workspace?.accounts || [],
      holdings: workspace?.holdings || [],
      retirementAccounts: workspace?.retirementAccounts || [],
      goals: workspace?.goals || [],
      liabilities: workspace?.liabilities || [],
      investmentContributionsAvailable: workspace?.investmentContributionsAvailable !== false,
      investmentHoldingsAvailable: workspace?.investmentHoldingsAvailable === true,
      investmentRetirementAvailable: workspace?.investmentRetirementAvailable === true,
      protectionPaymentsAvailable: workspace?.protectionPaymentsAvailable !== false,
      incomeCategoriesAvailable: workspace?.incomeCategoriesAvailable !== false,
      liabilityPaymentsAvailable: workspace?.liabilityPaymentsAvailable !== false
    };
    const dialog = document.querySelector("#statement-preview");
    dialog.innerHTML = renderStatementPreview(pendingImport);
    if (!dialog.open) dialog.showModal();
  } catch (scanError) {
    console.error("Could not read the bank statement:", scanError);
    showUploadError(form, scanError.message || "The statement couldn't be read. Export it as a PDF and try again.");
  } finally {
    uploadBusy = false;
    setDocumentUploadBusy(form, false);
    submitButton.disabled = false;
    submitButton.textContent = "Scan statement";
  }
}

async function saveStatement(dialog) {
  if (!pendingImport || saveBusy) return;
  const submitButton = dialog.querySelector('button[type="submit"]');
  saveBusy = true;
  submitButton.disabled = true;
  submitButton.textContent = "Saving transactions…";
  let claim = null;
  try {
    const missingIncomeCategory = pendingImport.rows.some((row) => (
      getTransactionClassification(row) === "income" && !isIncomeCategory(row.income_category)
    ));
    if (missingIncomeCategory) {
      throw new Error(pendingImport.incomeCategoriesAvailable === false
        ? "Apply the latest Supabase migration to enable Income subcategories, then reload."
        : "Choose an income source for every transaction classified as Income.");
    }
    validateStatementExpenseCategories(pendingImport.rows);
    claim = await claimDocumentImport(pendingImport.documentImport);
    await saveDocumentBinding(pendingImport.documentImport.accountKey,
      pendingImport.documentImport.institution, pendingImport.documentImport.suffix, claim.owner);
    await prepareInvestmentContributions(pendingImport.rows, getTransactionWorkspaceData(), claim.owner);
    const result = await importBankTransactions({
      accountId: pendingImport.accountId,
      accountLabel: pendingImport.accountLabel,
      transactions: pendingImport.rows,
      expectedUserId: claim.owner
    });
    const importOwner = claim.owner;
    await finishDocumentImport(claim, "completed");
    claim = null;
    const scanned = pendingImport.scanned || pendingImport.rows.length;
    const hasQuickEntries = (getTransactionWorkspaceData()?.transactions || []).some((transaction) => transaction.source === "quick");
    const message = `Scanned ${scanned}; added ${result.inserted}; skipped ${result.duplicates} duplicates.${hasQuickEntries ? " Check Expenses for possible Quick Add matches." : ""}`;
    setTransactionsAccount(pendingImport.accountLabel);
    setTransactionsMonth(pendingImport.rows.map((row) => row.transaction_date.slice(0, 7)).sort().at(-1) || "all");
    setTransactionTab("all");
    pendingImport = null;
    if (result.duplicates) {
      pendingSkippedImport = { records: result.freshRecords, owner: importOwner };
      dialog.dataset.importComplete = "true";
      dialog.innerHTML = renderStatementImportResult({ scanned, ...result, reviewQuickMatches: hasQuickEntries });
    } else {
      dialog.close();
      document.dispatchEvent(new CustomEvent("financehub:refresh"));
      showToast(message);
    }
  } catch (error) {
    console.error("Could not save statement transactions:", error);
    const reported = await reportFailedDocumentImport(claim, error);
    if (claim) {
      pendingImport = null;
      dialog.close();
      document.dispatchEvent(new CustomEvent("financehub:refresh"));
      showToast(`${reported.message || "Import failed."} Check existing data before retrying.`);
    } else {
      showPreviewError(dialog, reported.message || "The transactions couldn't be saved. Please try again.");
    }
  } finally {
    saveBusy = false;
    if (submitButton.isConnected) {
      submitButton.disabled = false;
      submitButton.textContent = `Save ${pendingImport?.rows.length || 0} transactions`;
    }
  }
}

async function addSelectedSkippedTransactions(dialog) {
  if (!pendingSkippedImport || saveBusy) return;
  const indices = [...dialog.querySelectorAll("[data-add-skipped]:checked")]
    .map((input) => Number(input.dataset.addSkipped));
  if (!indices.length) {
    showPreviewError(dialog, "Select at least one entry to add separately.");
    return;
  }
  const records = indices.map((index) => pendingSkippedImport.records[index]);
  if (records.some((record) => !record)) {
    showPreviewError(dialog, "Could not identify the selected entries. Scan the statement again.");
    return;
  }
  if (!window.confirm("Add the selected entries as separate transactions? They will be counted in addition to the existing bank entries.")) return;
  const button = dialog.querySelector('[data-statement-action="add-skipped"]');
  saveBusy = true;
  button.disabled = true;
  try {
    await addSkippedBankTransactions(records, pendingSkippedImport.owner);
    setTransactionsAccount(records[0].account_label);
    setTransactionsMonth(records.map((record) => record.transaction_date.slice(0, 7)).sort().at(-1) || "all");
    setTransactionTab("all");
    pendingSkippedImport = null;
    dialog.close();
    document.dispatchEvent(new CustomEvent("financehub:refresh"));
    showToast("Selected statement entries saved separately.");
  } catch (error) {
    console.error("Could not save selected statement entries:", error);
    showPreviewError(dialog, `${error.message || "Could not save the selected entries."} Retry this selection or check existing data before scanning again.`);
  } finally {
    saveBusy = false;
    button.disabled = false;
  }
}

export function initializeTransactionRoutes() {
  document.addEventListener("cancel", (event) => {
    if (event.target.id === "transaction-bank-dialog" && bankAssignmentBusy) event.preventDefault();
  }, true);
  const repositionEditor = () => {
    const editor = document.querySelector(".transaction-classification-editor:not([hidden])");
    const button = editor?.closest(".transaction-classification")?.querySelector(".transaction-edit-button");
    if (button) positionTransactionEditor(button, editor);
  };
  window.addEventListener("resize", repositionEditor);
  document.addEventListener("scroll", repositionEditor, true);
  document.addEventListener("submit", (event) => {
    if (event.target.id === "transaction-bank-form") {
      event.preventDefault();
      if (bankAssignmentBusy || !bankAssignment) return;
      const form = event.target;
      const errorElement = form.querySelector(".finance-dialog-error");
      const accountId = form.elements.account_id.value || null;
      if (getAuthenticatedUserId() !== bankAssignment.owner) {
        errorElement.textContent = "Your session changed. Sign in and try again.";
        errorElement.hidden = false;
        return;
      }
      if (accountId !== bankAssignment.current
          && !window.confirm("Change this bank assignment? The affected account balances will be adjusted. Only assign transactions not already included in the opening balance.")) return;
      bankAssignmentBusy = true;
      errorElement.hidden = true;
      const buttons = form.querySelectorAll("button");
      buttons.forEach((button) => { button.disabled = true; });
      const assignment = bankAssignment;
      assignTransactionBank(assignment.kind, assignment.id, accountId, assignment.owner).then(() => {
        form.closest("dialog").close();
        if (getAuthenticatedUserId() === assignment.owner) {
          document.dispatchEvent(new CustomEvent("financehub:refresh"));
          showToast("Bank assignment saved.");
        }
      }).catch((error) => {
        console.error("Could not assign transaction bank:", error);
        errorElement.textContent = error.message || "Could not assign bank account.";
        errorElement.hidden = false;
      }).finally(() => {
        bankAssignmentBusy = false;
        buttons.forEach((button) => { button.disabled = false; });
      });
    } else if (event.target.id === "statement-upload-form") {
      event.preventDefault();
      void scanStatement(event.target);
    } else if (event.target.id === "statement-preview-form") {
      event.preventDefault();
      void saveStatement(event.target.closest("dialog"));
    }
  });

  document.addEventListener("change", (event) => {
    if (event.target.id === "transactions-month") {
      setTransactionsMonth(event.target.value);
      rerenderExpensesFromCache();
    } else if (event.target.matches(".transaction-classification-select")) {
      handleSavedClassificationChange(event.target);
      repositionEditor();
    } else if (event.target.matches("[data-preview-classification]") && pendingImport) {
      updatePreviewClassification(event.target);
    } else if (event.target.matches("[data-preview-income-category]") && pendingImport) {
      const row = pendingImport.rows[Number(event.target.dataset.previewIncomeCategory)];
      const incomeCategory = event.target.value || null;
      if (!row || !isIncomeCategory(incomeCategory)) return;
      row.income_category = incomeCategory;
      row.category = null;
      row.transaction_classification = "income";
      rememberClassification(row, "income", incomeCategory);
    } else if (event.target.matches("[data-preview-category]") && pendingImport) {
      const index = Number(event.target.dataset.previewCategory);
      const row = pendingImport.rows[index];
      if (!row.investmentContribution && !row.protection_category && !row.liability_id) {
        row.category = event.target.value || null;
        row.transaction_classification = row.direction === "credit"
          ? row.category === "ignore" ? "irrelevant" : "income"
          : "expense";
        if (row.category) row.expenseCategoryBackup = row.category;
        const classification = document.querySelector(`[data-preview-classification="${index}"]`);
        if (classification) {
          classification.value = row.transaction_classification;
          updatePreviewClassification(classification);
        }
        if (row.direction === "debit") {
          rememberClassification(row, "expense", row.category);
        }
      }
    } else if (event.target.matches("[data-preview-investment-toggle]") && pendingImport) {
      const index = Number(event.target.dataset.previewInvestmentToggle);
      const row = pendingImport.rows[index];
      row.investmentContribution = event.target.checked;
      row.transaction_classification = event.target.checked ? "investment" : "expense";
      if (!event.target.checked) {
        row.investmentCreatingNew = false;
        const createButton = document.querySelector(`[data-preview-add-investment-asset="${index}"]`);
        if (createButton) createButton.textContent = "Create a new asset";
      }
      updateNewInvestmentAssetFields(index, event.target.checked && row.investmentCreatingNew);
      row.investment_account_id = null;
      row.investment_holding_id = null;
      row.investment_retirement_account_id = null;
      row.liability_id = null;
      setAlternativeClassificationToggles(index, event.target.checked ? "investment" : null);
      const categorySelect = document.querySelector(`[data-preview-category="${index}"]`);
      categorySelect.disabled = event.target.checked;
      const investmentAccount = document.querySelector(`[data-preview-investment-asset="${index}"]`);
      const option = investmentAccount
        ? Array.from(document.querySelector(`#${investmentAccount.getAttribute("list")}`)?.options || [])
          .find((candidate) => candidate.value === investmentAccount.value)
        : null;
      row.investmentAssetChoice = option?.dataset.investmentChoice || row.investmentAssetChoice || null;
      if (investmentAccount) investmentAccount.required = event.target.checked;
      if (event.target.checked) {
        row.category = null;
      } else {
        row.category = row.expenseCategoryBackup || null;
        if (categorySelect) categorySelect.value = row.category || "";
        if (row.category) rememberClassification(row, "expense", row.category);
      }
      const fields = document.querySelector(`[data-preview-investment-fields="${index}"]`);
      fields.hidden = !event.target.checked;
      const liabilitySelect = document.querySelector(`[data-preview-liability="${index}"]`);
      if (liabilitySelect) {
        liabilitySelect.disabled = true;
        liabilitySelect.required = false;
        liabilitySelect.value = "";
      }
      const liabilityFields = document.querySelector(`[data-preview-liability-fields="${index}"]`);
      if (liabilityFields) liabilityFields.hidden = true;
    } else if (event.target.matches("[data-preview-protection-toggle]") && pendingImport) {
      const index = Number(event.target.dataset.previewProtectionToggle);
      const row = pendingImport.rows[index];
      row.protection_category = null;
      row.transaction_classification = event.target.checked ? "protection" : "expense";
      row.liability_id = null;
      setAlternativeClassificationToggles(index, event.target.checked ? "protection" : null);
      const protectionType = document.querySelector(`[data-preview-protection-type="${index}"]`);
      const fields = document.querySelector(`[data-preview-protection-fields="${index}"]`);
      const categorySelect = document.querySelector(`[data-preview-category="${index}"]`);
      protectionType.disabled = !event.target.checked;
      protectionType.required = event.target.checked;
      protectionType.value = "";
      fields.hidden = !event.target.checked;
      categorySelect.disabled = event.target.checked;
      if (event.target.checked) {
        row.category = null;
      } else {
        row.category = row.expenseCategoryBackup || null;
        categorySelect.value = row.category || "";
        if (row.category) rememberClassification(row, "expense", row.category);
      }
      const liabilitySelect = document.querySelector(`[data-preview-liability="${index}"]`);
      if (liabilitySelect) {
        liabilitySelect.disabled = true;
        liabilitySelect.required = false;
        liabilitySelect.value = "";
      }
      const liabilityFields = document.querySelector(`[data-preview-liability-fields="${index}"]`);
      if (liabilityFields) liabilityFields.hidden = true;
    } else if (event.target.matches("[data-preview-liability-toggle]") && pendingImport) {
      const index = Number(event.target.dataset.previewLiabilityToggle);
      const row = pendingImport.rows[index];
      row.liability_id = null;
      row.transaction_classification = event.target.checked ? "emi" : "expense";
      row.investment_account_id = null;
      row.investment_holding_id = null;
      row.protection_category = null;
      setAlternativeClassificationToggles(index, event.target.checked ? "liability" : null);
      const liabilitySelect = document.querySelector(`[data-preview-liability="${index}"]`);
      liabilitySelect.disabled = !event.target.checked;
      liabilitySelect.required = event.target.checked;
      liabilitySelect.value = "";
      document.querySelector(`[data-preview-liability-fields="${index}"]`).hidden = !event.target.checked;
      const categorySelect = document.querySelector(`[data-preview-category="${index}"]`);
      categorySelect.disabled = event.target.checked;
      row.category = event.target.checked ? null : row.expenseCategoryBackup || null;
      if (!event.target.checked) {
        categorySelect.value = row.category || "";
        if (row.category) rememberClassification(row, "expense", row.category);
      }
      const investmentFields = document.querySelector(`[data-preview-investment-fields="${index}"]`);
      if (investmentFields) investmentFields.hidden = true;
      const protectionFields = document.querySelector(`[data-preview-protection-fields="${index}"]`);
      if (protectionFields) protectionFields.hidden = true;
      const investmentAccount = document.querySelector(`[data-preview-investment-asset="${index}"]`);
      if (investmentAccount) investmentAccount.value = "";
      const protectionType = document.querySelector(`[data-preview-protection-type="${index}"]`);
      if (protectionType) {
        protectionType.disabled = true;
        protectionType.required = false;
        protectionType.value = "";
      }
    } else if (event.target.matches("[data-preview-investment-asset]") && pendingImport) {
      const index = Number(event.target.dataset.previewInvestmentAsset);
      const row = pendingImport.rows[index];
      let choice = "";
      try {
        choice = findInvestmentChoice(event.target);
      } catch (error) {
        showToast(error.message);
      }
      const [kind, assetId] = choice.split(":");
      row.investmentAssetChoice = choice || null;
      row.investment_account_id = kind === "account" ? assetId : null;
      row.investment_holding_id = kind === "holding" ? assetId : null;
      row.investment_retirement_account_id = kind === "retirement" ? assetId : null;
      const goalId = linkedGoalId(choice, pendingImport.goals || []);
      const goal = (pendingImport.goals || []).find((item) => item.id === goalId);
      const summary = document.querySelector(`[data-preview-investment-summary="${index}"]`);
      if (summary) {
        summary.textContent = goal
          ? `Linked goal: ${formatGoalName(goal.name)} · adds ${new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(row.amount)} (${Number(goal.target_amount) > 0 ? (Number(row.amount) / Number(goal.target_amount) * 100).toFixed(2) : "0.00"}% of target)`
          : choice ? "This asset has no linked active goal." : "Select an asset to see its linked goal and progress impact.";
      }
    } else if (event.target.matches("[data-preview-new-asset-type]") && pendingImport) {
      const index = Number(event.target.dataset.previewNewAssetType);
      const row = pendingImport.rows[index];
      row.newInvestmentAsset = { ...row.newInvestmentAsset, type: event.target.value };
      updateNewInvestmentAssetFields(index, row.investmentCreatingNew, event.target.value);
    } else if (event.target.matches("[data-preview-new-asset-goal]") && pendingImport) {
      const index = Number(event.target.dataset.previewNewAssetGoal);
      const row = pendingImport.rows[index];
      row.newInvestmentAsset = { ...row.newInvestmentAsset, goalId: event.target.value };
      updateNewInvestmentAssetFields(index, row.investmentCreatingNew, undefined, event.target.value);
      updateNewInvestmentGoalSummary(index);
    } else if (event.target.matches("[data-preview-new-asset-name]") && pendingImport) {
      pendingImport.rows[Number(event.target.dataset.previewNewAssetName)].newInvestmentAsset = {
        ...pendingImport.rows[Number(event.target.dataset.previewNewAssetName)].newInvestmentAsset,
        name: event.target.value
      };
    } else if (event.target.matches("[data-preview-new-asset-value]") && pendingImport) {
      pendingImport.rows[Number(event.target.dataset.previewNewAssetValue)].newInvestmentAsset = {
        ...pendingImport.rows[Number(event.target.dataset.previewNewAssetValue)].newInvestmentAsset,
        currentValue: event.target.value
      };
    } else if (event.target.matches("[data-preview-new-asset-symbol]") && pendingImport) {
      pendingImport.rows[Number(event.target.dataset.previewNewAssetSymbol)].newInvestmentAsset = {
        ...pendingImport.rows[Number(event.target.dataset.previewNewAssetSymbol)].newInvestmentAsset,
        symbol: event.target.value
      };
    } else if (event.target.matches("[data-preview-new-asset-quantity]") && pendingImport) {
      pendingImport.rows[Number(event.target.dataset.previewNewAssetQuantity)].newInvestmentAsset = {
        ...pendingImport.rows[Number(event.target.dataset.previewNewAssetQuantity)].newInvestmentAsset,
        quantity: event.target.value
      };
    } else if (event.target.matches("[data-preview-new-asset-average]") && pendingImport) {
      pendingImport.rows[Number(event.target.dataset.previewNewAssetAverage)].newInvestmentAsset = {
        ...pendingImport.rows[Number(event.target.dataset.previewNewAssetAverage)].newInvestmentAsset,
        averagePrice: event.target.value
      };
    } else if (event.target.matches("[data-preview-new-asset-current]") && pendingImport) {
      pendingImport.rows[Number(event.target.dataset.previewNewAssetCurrent)].newInvestmentAsset = {
        ...pendingImport.rows[Number(event.target.dataset.previewNewAssetCurrent)].newInvestmentAsset,
        currentPrice: event.target.value
      };
    } else if (event.target.matches("[data-preview-new-goal-name]") && pendingImport) {
      const index = Number(event.target.dataset.previewNewGoalName);
      pendingImport.rows[index].newInvestmentAsset = {
        ...pendingImport.rows[index].newInvestmentAsset,
        goalName: event.target.value
      };
      updateNewInvestmentGoalSummary(index);
    } else if (event.target.matches("[data-preview-new-goal-category]") && pendingImport) {
      pendingImport.rows[Number(event.target.dataset.previewNewGoalCategory)].newInvestmentAsset = {
        ...pendingImport.rows[Number(event.target.dataset.previewNewGoalCategory)].newInvestmentAsset,
        goalCategory: event.target.value
      };
    } else if (event.target.matches("[data-preview-new-goal-wealth]") && pendingImport) {
      const index = Number(event.target.dataset.previewNewGoalWealth);
      pendingImport.rows[index].newInvestmentAsset = {
        ...pendingImport.rows[index].newInvestmentAsset,
        goalWealthType: event.target.value
      };
    } else if (event.target.matches("[data-preview-new-goal-target]") && pendingImport) {
      const index = Number(event.target.dataset.previewNewGoalTarget);
      pendingImport.rows[index].newInvestmentAsset = {
        ...pendingImport.rows[index].newInvestmentAsset,
        goalTarget: event.target.value
      };
      updateNewInvestmentGoalSummary(index);
    } else if (event.target.matches("[data-preview-new-goal-start-date]") && pendingImport) {
      pendingImport.rows[Number(event.target.dataset.previewNewGoalStartDate)].newInvestmentAsset = {
        ...pendingImport.rows[Number(event.target.dataset.previewNewGoalStartDate)].newInvestmentAsset,
        goalStartDate: event.target.value
      };
    } else if (event.target.matches("[data-preview-new-goal-date]") && pendingImport) {
      pendingImport.rows[Number(event.target.dataset.previewNewGoalDate)].newInvestmentAsset = {
        ...pendingImport.rows[Number(event.target.dataset.previewNewGoalDate)].newInvestmentAsset,
        goalDate: event.target.value
      };
    } else if (event.target.matches("[data-preview-goal-name]") && pendingImport) {
      pendingImport.rows[Number(event.target.dataset.previewGoalName)].newGoalName = event.target.value;
    } else if (event.target.matches("[data-preview-goal-category]") && pendingImport) {
      pendingImport.rows[Number(event.target.dataset.previewGoalCategory)].newGoalCategory = event.target.value;
    } else if (event.target.matches("[data-preview-goal-target]") && pendingImport) {
      pendingImport.rows[Number(event.target.dataset.previewGoalTarget)].newGoalTarget = event.target.value;
    } else if (event.target.matches("[data-preview-goal-date]") && pendingImport) {
      pendingImport.rows[Number(event.target.dataset.previewGoalDate)].newGoalDate = event.target.value;
    } else if (event.target.matches("[data-preview-protection-type]") && pendingImport) {
      const row = pendingImport.rows[Number(event.target.dataset.previewProtectionType)];
      row.protection_category = event.target.value || null;
      row.transaction_classification = "protection";
      if (row.protection_category) rememberClassification(row, "protection", row.protection_category);
    } else if (event.target.matches("[data-preview-liability]") && pendingImport) {
      const row = pendingImport.rows[Number(event.target.dataset.previewLiability)];
      row.liability_id = event.target.value || null;
      if (row.liability_id) rememberClassification(row, "liability", row.liability_id);
    } else if (event.target.matches("[data-transaction-investment]")) {
      const summary = event.target.closest(".transaction-classification-editor")?.querySelector(".investment-goal-summary");
      if (summary) {
        try {
          const choice = findInvestmentChoice(event.target);
          const goals = getTransactionWorkspaceData()?.goals || [];
          const goal = goals.find((item) => item.id === linkedGoalId(choice, goals));
          summary.textContent = goal ? `Linked goal: ${formatGoalName(goal.name)}`
            : choice ? "This asset has no linked active goal." : "Select an asset to see its linked goal.";
        } catch (error) {
          summary.textContent = error.message;
        }
      }
    }
  });

  document.addEventListener("click", (event) => {
    // Close any open transaction action menus if clicking outside them
    const clickedMenu = event.target.closest(".transaction-actions-menu");
    if (!clickedMenu) {
      document.querySelectorAll(".transaction-actions-menu[open]").forEach((menu) => {
        menu.open = false;
      });
    }

    const bankButton = event.target.closest("[data-balance-transaction]");
    if (bankButton && !bankAssignmentBusy) {
      if (bankButton.closest("[data-income-transaction]") && !isIncomeVisible()) {
        document.querySelector('[data-action="income-privacy"]')?.click();
        return;
      }
      const kind = bankButton.dataset.balanceKind;
      const id = bankButton.dataset.balanceTransaction;
      const transaction = (getTransactionWorkspaceData()?.transactions || []).find((item) =>
        item.id === id && (item.source === "quick" ? "quick" : "statement") === kind);
      const owner = getAuthenticatedUserId();
      const dialog = document.querySelector("#transaction-bank-dialog");
      if (!owner || !transaction || !dialog) return showToast("The transaction is no longer available.");
      bankAssignment = { id, kind, owner, current: transaction.balance_account_id || null };
      const form = dialog.querySelector("form");
      form.reset();
      form.elements.account_id.value = bankAssignment.current || "";
      form.querySelector(".finance-dialog-error").hidden = true;
      dialog.showModal();
      return;
    }
    if (event.target.closest('[data-action="cancel-transaction-bank"]') && !bankAssignmentBusy) {
      document.querySelector("#transaction-bank-dialog")?.close();
      return;
    }
    const matchPageButton = event.target.closest("[data-quick-match-page]");
    if (matchPageButton) {
      setQuickMatchPage(Number(matchPageButton.dataset.quickMatchPage));
      rerenderExpensesFromCache();
      return;
    }
    const clearCategoryMemoryButton = event.target.closest('[data-action="clear-category-memory"]');
    if (clearCategoryMemoryButton) {
      if (!window.confirm("Clear all remembered statement categories stored in this browser?")) return;
      clearCategoryMemoryButton.disabled = true;
      clearCategoryMemoryButton.textContent = "Clearing…";
      try {
        clearRememberedStatementCategories();
        showToast("Remembered statement categories cleared from this browser.");
      } catch (error) {
        console.error("Could not clear remembered statement categories:", error);
        showToast(error.message || "Could not clear saved categories.");
      } finally {
        clearCategoryMemoryButton.disabled = false;
        clearCategoryMemoryButton.textContent = "Clear saved categories";
      }
      return;
    }
    const newInvestmentAssetButton = event.target.closest("[data-preview-add-investment-asset]");
    if (newInvestmentAssetButton && pendingImport) {
      const index = Number(newInvestmentAssetButton.dataset.previewAddInvestmentAsset);
      const row = pendingImport.rows[index];
      row.investmentCreatingNew = !row.investmentCreatingNew;
      if (row.investmentCreatingNew) {
        row.investmentAssetChoice = null;
        row.investment_account_id = null;
        row.investment_holding_id = null;
        row.investment_retirement_account_id = null;
        const type = pendingImport.investmentContributionsAvailable
          ? "savings_account"
          : pendingImport.investmentHoldingsAvailable ? "mutual_fund" : "epf";
        row.newInvestmentAsset = { type };
        newInvestmentAssetButton.textContent = "Use an existing asset";
        const search = document.querySelector(`[data-preview-investment-asset="${index}"]`);
        if (search) search.value = "";
      } else {
        row.newInvestmentAsset = null;
        newInvestmentAssetButton.textContent = "Create a new asset";
      }
      updateNewInvestmentAssetFields(index, row.investmentCreatingNew, row.newInvestmentAsset?.type);
      if (row.investmentCreatingNew) updateNewInvestmentGoalSummary(index);
      else {
        const summary = document.querySelector(`[data-preview-investment-summary="${index}"]`);
        if (summary) summary.textContent = "Select an asset to see its linked goal and progress impact.";
      }
      return;
    }
    const deleteAllButton = event.target.closest('[data-action="delete-all-transactions"]');
    if (deleteAllButton) {
      const affected = Number(deleteAllButton.dataset.recordCount) || 0;
      if (uploadBusy || saveBusy || pendingImport) {
        showToast("Finish or close the statement import before deleting transactions.");
        return;
      }
      if (!window.confirm(
        `Delete all ${affected} transactions? This also clears bank import history, saved cash-flow and financial history snapshots, and remembered categories on this browser. Linked investment contributions and EMI principal payments will be reversed. Accounts, goals, policies, and EPF import history are kept. This cannot be undone.`
      )) return;
      deleteAllButton.disabled = true;
      deleteAllButton.textContent = "Deleting…";
      deleteAllBankTransactions()
        .then((deleted) => {
          setTransactionsAccount(null);
          setTransactionsMonth("current");
          setQuickMatchPage(0);
          document.dispatchEvent(new CustomEvent("financehub:refresh"));
          try {
            clearRememberedStatementCategories();
            showToast(`Deleted ${deleted} transactions and reset transaction history.`);
          } catch (error) {
            console.error("Could not clear remembered statement categories after reset:", error);
            showToast(`Transactions were deleted, but saved categories on this browser could not be cleared: ${error.message}`);
          }
        })
        .catch((error) => {
          console.error("Could not delete bank transactions:", error);
          showToast(error.message || "Couldn't delete the transactions.");
          document.dispatchEvent(new CustomEvent("financehub:refresh"));
        });
      return;
    }
    const cancelClassification = event.target.closest('[data-action="cancel-transaction-classification"]');
    if (cancelClassification) {
      const editor = cancelClassification.closest(".transaction-classification-editor");
      const classification = editor?.closest(".transaction-classification");
      if (classification) closeTransactionEditor(classification);
      return;
    }
    const saveClassification = event.target.closest('[data-action="save-transaction-classification"]');
    if (saveClassification) {
      const editor = saveClassification.closest(".transaction-classification-editor");
      const classification = editor?.closest(".transaction-classification");
      const editButton = classification?.closest("tr")?.querySelector(".transaction-edit-button");
      if (editor && editButton && !editor.hidden) void saveTransactionEditor(editButton, classification, editor);
      return;
    }
    const findMatch = event.target.closest("[data-find-quick-match]");
    if (findMatch) {
      if (findMatch.closest("[data-income-transaction]") && !isIncomeVisible()) {
        document.querySelector('[data-action="income-privacy"]')?.click();
        return;
      }
      if (document.querySelector(".transaction-classification-editor:not([hidden])")) {
        showToast("Save or cancel the current transaction edit first.");
        return;
      }
      setQuickMatchFilter(findMatch.dataset.findQuickMatch, findMatch.dataset.matchId);
      rerenderExpensesFromCache();
      const suggestions = document.querySelector("#quick-match-suggestions");
      suggestions?.scrollIntoView({ behavior: "smooth", block: "start" });
      suggestions?.focus({ preventScroll: true });
      return;
    }
    if (event.target.closest("[data-show-all-quick-matches]")) {
      if (document.querySelector(".transaction-classification-editor:not([hidden])")) {
        showToast("Save or cancel the current transaction edit first.");
        return;
      }
      setQuickMatchFilter(null, null);
      rerenderExpensesFromCache();
      document.querySelector("#quick-match-suggestions")?.focus({ preventScroll: true });
      return;
    }
    const editClassification = event.target.closest('[data-action="toggle-transaction-classification"]');
    if (editClassification) {
      if (editClassification.closest("[data-income-transaction]") && !isIncomeVisible()) {
        editClassification.closest("[data-income-transaction]").querySelector('[data-action="income-privacy"]')?.click();
        return;
      }
      const row = editClassification.closest("tr");
      const classification = row?.querySelector(".transaction-classification");
      const editor = classification?.querySelector(".transaction-classification-editor");
      if (!editor) return;
      if (!editor.hidden) {
        void saveTransactionEditor(editClassification, classification, editor);
        return;
      }
      if (document.querySelector(".transaction-classification-editor:not([hidden])")) {
        showToast("Save or cancel the current transaction edit first.");
        return;
      }
      editor.hidden = false;
      editClassification.textContent = "Save";
      editClassification.setAttribute("aria-expanded", "true");
      editClassification.setAttribute("aria-label", "Save transaction category");
      positionTransactionEditor(editClassification, editor);
      return;
    }
    const deleteTransactionButton = event.target.closest('[data-transaction-delete]');
    if (deleteTransactionButton) {
      const transactionId = deleteTransactionButton.dataset.transactionDelete;
      if (!window.confirm("Delete this statement transaction? Its bank assignment will be reversed. Any remaining unmatched Quick Add entry will not automatically affect the balance. This cannot be undone.")) return;
      deleteTransactionButton.disabled = true;
      deleteBankTransaction(transactionId, getAuthenticatedUserId())
        .then(() => {
          document.dispatchEvent(new CustomEvent("financehub:refresh"));
          showToast("Transaction deleted.");
        })
        .catch((error) => {
          console.error("Could not delete transaction:", error);
          showToast(error.message || "Couldn't delete the transaction.");
        })
        .finally(() => { deleteTransactionButton.disabled = false; });
      return;
    }
    const accountTab = event.target.closest("[data-transaction-account]");
    if (accountTab) {
      const selectedAccount = accountTab.dataset.transactionAccount;
      setTransactionsAccount(selectedAccount);
      const accountPanel = accountTab.closest('[data-transaction-tab-content="all"]');
      accountPanel.querySelectorAll("[data-transaction-account]").forEach((tab) => {
        tab.setAttribute("aria-pressed", String(tab.dataset.transactionAccount === selectedAccount));
      });
      accountPanel.querySelectorAll("[data-transaction-account-row]").forEach((row) => {
        row.hidden = Boolean(selectedAccount && row.dataset.transactionAccountRow !== selectedAccount);
      });
      return;
    }
    const unlinkButton = event.target.closest('[data-action="unlink-investment"]');
    if (unlinkButton) {
      unlinkButton.disabled = true;
      updateBankTransactionInvestment(unlinkButton.dataset.transactionId, null)
        .then(() => {
          document.dispatchEvent(new CustomEvent("financehub:refresh"));
          showToast("Investment contribution unlinked; the transaction is marked Ignore.");
        })
        .catch((error) => {
          console.error("Could not unlink investment contribution:", error);
          showToast(error.message || "Couldn't unlink the investment contribution.");
          document.dispatchEvent(new CustomEvent("financehub:refresh"));
        });
      return;
    }
    const addSkippedButton = event.target.closest('[data-statement-action="add-skipped"]');
    if (addSkippedButton) {
      void addSelectedSkippedTransactions(addSkippedButton.closest("dialog"));
      return;
    }
    if (event.target.closest('[data-statement-action="close"]')) {
      if (saveBusy) return;
      pendingImport = null;
      pendingSkippedImport = null;
      const dialog = event.target.closest("dialog");
      const refresh = dialog?.dataset.importComplete === "true";
      dialog?.close();
      if (refresh) document.dispatchEvent(new CustomEvent("financehub:refresh"));
    }
  });

  document.addEventListener("cancel", (event) => {
    if (event.target.id === "statement-preview") {
      if (saveBusy) {
        event.preventDefault();
        return;
      }
      pendingImport = null;
      pendingSkippedImport = null;
      if (event.target.dataset.importComplete === "true") document.dispatchEvent(new CustomEvent("financehub:refresh"));
    }
  }, true);

  document.addEventListener("toggle", (event) => {
    if (event.target.classList.contains("transaction-actions-menu") && event.target.open) {
      document.querySelectorAll(".transaction-actions-menu[open]").forEach((menu) => {
        if (menu !== event.target) menu.open = false;
      });
    }
  }, true);

  document.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-transaction-tab]");
    if (!tab) return;

    const tabName = tab.dataset.transactionTab;
    const container = tab.closest(".activity-main");
    if (!container) return;
    setTransactionTab(tabName);
    container.querySelectorAll("[data-transaction-tab]").forEach((t) => {
      t.classList.toggle("active", t === tab);
      t.setAttribute("aria-pressed", String(t === tab));
    });
    container.querySelectorAll("[data-transaction-tab-content]").forEach((content) => {
      content.hidden = content.dataset.transactionTabContent !== tabName;
    });
  });

  document.addEventListener("financehub:transactions-refresh", async () => {
    try {
      const { loadBankTransactions } = await import("../services/transactions.js");
      const { getWorkspaceData, getActivePage } = await import("../app.js");
      if (getActivePage() !== "expenses") {
        document.dispatchEvent(new CustomEvent("financehub:refresh"));
        return;
      }
      const data = getWorkspaceData();
      if (!data) {
        document.dispatchEvent(new CustomEvent("financehub:refresh"));
        return;
      }
      const transactionState = await loadBankTransactions();
      data.transactions = transactionState.transactions;
      data.transactionsAvailable = transactionState.available;
      data.quickTransactionsAvailable = transactionState.quickTransactionsAvailable;
      data.investmentContributionsAvailable = transactionState.investmentContributionsAvailable;
      data.investmentHoldingsAvailable = transactionState.investmentHoldingsAvailable;
      data.investmentRetirementAvailable = transactionState.investmentRetirementAvailable;
      data.protectionPaymentsAvailable = transactionState.protectionPaymentsAvailable;
      data.liabilityPaymentsAvailable = transactionState.liabilityPaymentsAvailable;
      data.transactionClassificationsAvailable = transactionState.transactionClassificationsAvailable;
      data.incomeCategoriesAvailable = transactionState.incomeCategoriesAvailable;
      const mainContent = document.querySelector("#main-content");
      if (mainContent) {
        mainContent.innerHTML = renderTransactions({ data, demo: false });
      }
    } catch (error) {
      console.error("Could not refresh transactions:", error);
      document.dispatchEvent(new CustomEvent("financehub:refresh"));
    }
  });
}
