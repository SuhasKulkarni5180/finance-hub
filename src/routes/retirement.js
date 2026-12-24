import { getAuthenticatedUserId, showToast } from "../app.js";
import { parseEpfPassbookText } from "../lib/epf-passbook.js";
import { readPdfDocument } from "../lib/pdf-file.js";
import { resetDocumentUploadControl, setDocumentUploadBusy } from "../lib/document-upload-controls.js";
import {
  confirmUncertainDocument, inspectDocumentIdentity, retirementAccountKey
} from "../lib/document-validation.js";
import { renderEpfPassbookPreview } from "../modules/retirement.js";
import { getInvestmentWorkspaceData } from "../modules/investments.js";
import { saveFinancialAssetWithGoal } from "../services/finance.js";
import {
  checkDocumentImport, claimDocumentImport, documentOwnerId, finishDocumentImport, forgetDocumentBinding,
  getDocumentBinding, getDocumentImport, reportFailedDocumentImport, resolveDocumentBinding,
  saveDocumentBinding
} from "../services/documents.js";

let scanBusy = false;
let saveBusy = false;
let pendingPassbook = null;

function passbookDialog() {
  return document.querySelector("#main-content #epf-passbook-dialog");
}

function showUploadError(form, message) {
  const error = form.querySelector(".statement-upload-error");
  error.textContent = message;
  error.hidden = false;
}

function showPreviewError(form, message) {
  const error = form.querySelector(".finance-dialog-error");
  error.textContent = message;
  error.hidden = false;
}

async function reviewPassbook(event) {
  event.preventDefault();
  const form = event.target;
  if (scanBusy) return;
  const expectedOwner = getAuthenticatedUserId();
  const values = new FormData(form);
  const passwordInput = form.querySelector('input[name="pdfPassword"]');
  const pdfPassword = passwordInput.value;
  values.delete("pdfPassword");
  const file = values.get("passbook");
  const accountId = String(values.get("accountId") || "");
  const account = getInvestmentWorkspaceData()?.retirementAccounts?.find((item) => (
    item.id === accountId && item.account_type === "epf"
  ));
  if (!file || typeof file.name !== "string") {
    showUploadError(form, "Choose an EPF passbook PDF file.");
    return;
  }
  if (!account) {
    showUploadError(form, "Choose an existing EPF account to update.");
    return;
  }

  passwordInput.value = "";
  const submitButton = form.querySelector('button[type="submit"]');
  const error = form.querySelector(".statement-upload-error");
  error.hidden = true;
  scanBusy = true;
  submitButton.disabled = true;
  setDocumentUploadBusy(form, true);
  submitButton.textContent = "Reading passbook…";
  try {
    if (!expectedOwner) throw new Error("Sign in before importing a document.");
    const owner = await documentOwnerId(expectedOwner);
    const pdf = await readPdfDocument(file, pdfPassword);
    const accountKey = retirementAccountKey(accountId);
    const binding = await getDocumentBinding(accountKey, owner);
    if (!form.isConnected) return;
    const suffix = resolveDocumentBinding(binding, "EPFO", String(values.get("accountSuffix") || "").trim());
    const identity = inspectDocumentIdentity({ text: pdf.text, kind: "epf", institution: "EPFO", suffix });
    confirmUncertainDocument(identity.uncertainties, (message) => window.confirm(message));
    const existingImport = await getDocumentImport(pdf.hash, owner);
    if (!form.isConnected) return;
    const retry = checkDocumentImport(existingImport, (message) => window.confirm(message));
    const closingBalance = parseEpfPassbookText(pdf.text);
    pendingPassbook = {
      accountId,
      documentImport: { hash: pdf.hash, kind: "epf", accountKey, institution: "EPFO", suffix, retry, owner }
    };
    const dialog = passbookDialog();
    dialog.innerHTML = renderEpfPassbookPreview({
      account,
      fileName: file.name,
      suggestedBalance: closingBalance?.balance ?? null,
      readableText: Boolean(pdf.text.trim()),
      balanceAsOf: closingBalance?.asOf || null,
      verificationNotice: identity.uncertainties.length
        ? `Manually confirmed: ${identity.uncertainties.join(", ")} could not be verified automatically.`
        : ""
    });
    dialog.showModal();
    form.reset();
    resetDocumentUploadControl(form);
  } catch (inspectionError) {
    const message = inspectionError.message || "Could not read this passbook.";
    if (form.isConnected) showUploadError(form, message);
    else showToast(message);
  } finally {
    scanBusy = false;
    setDocumentUploadBusy(form, false);
    if (submitButton.isConnected) {
      submitButton.disabled = false;
      submitButton.textContent = "Review passbook";
    }
  }
}

async function savePassbookBalance(event) {
  event.preventDefault();
  if (saveBusy || !pendingPassbook) return;
  const form = event.target;
  const dialog = form.closest("dialog");
  const values = new FormData(form);
  const balanceText = String(values.get("balance") || "").trim();
  const balance = Number(balanceText);
  if (!balanceText || !Number.isFinite(balance) || balance < 0) {
    showPreviewError(form, "Enter a valid EPF balance of zero or more.");
    return;
  }
  const account = getInvestmentWorkspaceData()?.retirementAccounts?.find((item) => (
    item.id === pendingPassbook.accountId && item.account_type === "epf"
  ));
  if (!account) {
    showPreviewError(form, "This EPF account is no longer available. Refresh and try again.");
    return;
  }

  const submitButton = form.querySelector('button[type="submit"]');
  saveBusy = true;
  submitButton.disabled = true;
  submitButton.textContent = "Updating…";
  let claim = null;
  try {
    claim = await claimDocumentImport(pendingPassbook.documentImport);
    await saveDocumentBinding(pendingPassbook.documentImport.accountKey,
      pendingPassbook.documentImport.institution, pendingPassbook.documentImport.suffix, claim.owner);
    await saveFinancialAssetWithGoal({
      assetType: "epf",
      assetId: account.id,
      asset: {
        name: account.name,
        current_value: balance,
        monthly_contribution: Number(account.monthly_contribution) || 0
      },
      keepGoalAllocations: true,
      expectedUserId: claim.owner
    });
    await finishDocumentImport(claim, "completed");
    claim = null;
    if (dialog?.open) dialog.close();
    pendingPassbook = null;
    document.dispatchEvent(new CustomEvent("financehub:refresh"));
    showToast("EPF balance updated from your passbook.");
  } catch (error) {
    console.error("Could not update EPF balance from passbook:", error);
    const reported = await reportFailedDocumentImport(claim, error);
    if (claim) {
      pendingPassbook = null;
      if (dialog?.open) dialog.close();
      document.dispatchEvent(new CustomEvent("financehub:refresh"));
      showToast(`${reported.message || "Import failed."} Check existing data before retrying.`);
    } else {
      const message = reported.message || "Could not update this EPF account.";
      if (form.isConnected) showPreviewError(form, message);
      else showToast(message);
    }
  } finally {
    saveBusy = false;
    if (submitButton.isConnected) {
      submitButton.disabled = false;
      submitButton.textContent = "Update EPF balance";
    }
  }
}

export function initializeRetirementRoutes() {
  document.addEventListener("submit", (event) => {
    if (event.target.id === "epf-passbook-form") void reviewPassbook(event);
    if (event.target.id === "epf-passbook-preview-form") void savePassbookBalance(event);
  });

  document.addEventListener("click", (event) => {
    const forgetButton = event.target.closest("[data-forget-epf-binding]");
    if (forgetButton) {
      const form = forgetButton.closest("form");
      try {
        const key = retirementAccountKey(form.elements.accountId.value);
        if (!window.confirm("Forget the saved EPF member ID suffix? Financial records and import history will not be deleted.")) return;
        forgetButton.disabled = true;
        forgetDocumentBinding(key)
          .then(() => showToast("Saved EPF account verification removed."))
          .catch((error) => {
            console.error("Could not remove EPF account verification:", error);
            showUploadError(form, error.message || "Could not remove account verification.");
          })
          .finally(() => { if (forgetButton.isConnected) forgetButton.disabled = false; });
      } catch (error) {
        showUploadError(form, error.message);
      }
      return;
    }
    if (!event.target.closest("[data-retirement-passbook-close]")) return;
    passbookDialog()?.close();
    pendingPassbook = null;
  });

  document.addEventListener("cancel", (event) => {
    if (event.target.id === "epf-passbook-dialog") pendingPassbook = null;
  }, true);
}
