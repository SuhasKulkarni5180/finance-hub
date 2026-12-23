import { isDemoMode, showToast } from "../app.js";
import { deleteDemoLiability, getLiability, renderLiabilityDialog, saveDemoLiability } from "../modules/liabilities.js";
import {
  createLiability,
  deleteLiability,
  updateLiability
} from "../services/finance.js";

let busy = false;

function liabilityDialog() {
  return document.querySelector("#main-content #liability-dialog");
}

function openLiabilityDialog(liability = null) {
  const dialog = liabilityDialog();
  if (!dialog) {
    showToast("Editing liabilities is not available in the sample action lab.");
    return;
  }
  dialog.innerHTML = renderLiabilityDialog(liability);
  dialog.dataset.liabilityId = liability?.id || "";
  if (!dialog.open) dialog.showModal();
}

function setDialogError(dialog, message) {
  const error = dialog.querySelector(".finance-dialog-error");
  error.textContent = message;
  error.hidden = false;
}

async function saveLiability(event) {
  event.preventDefault();
  if (busy) return;
  const form = event.target;
  const dialog = form.closest("dialog");
  const values = new FormData(form);
  const record = {
    category: String(values.get("category") || ""),
    name: String(values.get("name") || "").trim(),
    original_loan_amount: Number(values.get("original_loan_amount")),
    outstanding_principal: Number(values.get("outstanding_principal")),
    emi_amount: Number(values.get("emi_amount")),
    interest_rate: Number(values.get("interest_rate")),
    remaining_tenure_months: Number(values.get("remaining_tenure_months")),
    next_due_date: String(values.get("next_due_date") || "") || null
  };
  if (record.original_loan_amount <= 0) {
    setDialogError(dialog, "Original loan amount must be greater than zero.");
    return;
  }
  if (record.outstanding_principal > record.original_loan_amount) {
    setDialogError(dialog, "Outstanding principal cannot exceed the original loan amount.");
    return;
  }
  const button = form.querySelector('button[type="submit"]');
  const demo = isDemoMode();
  busy = true;
  button.disabled = true;
  try {
    if (demo) saveDemoLiability(dialog.dataset.liabilityId, record);
    else if (dialog.dataset.liabilityId) await updateLiability(dialog.dataset.liabilityId, record);
    else await createLiability(record);
    dialog.close();
    document.dispatchEvent(new CustomEvent(demo ? "financehub:demo-refresh" : "financehub:refresh"));
    showToast(demo ? "Sample liability saved for this demo session." : dialog.dataset.liabilityId ? "Liability updated." : "Liability saved.");
  } catch (error) {
    console.error("Could not save liability:", error);
    setDialogError(dialog, error.message || "Could not save this liability.");
  } finally {
    busy = false;
    if (button.isConnected) button.disabled = false;
  }
}

export function initializeLiabilityRoutes() {
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (button?.dataset.action === "add-liability") {
      openLiabilityDialog();
    } else if (button?.dataset.action === "edit-liability") {
      const liability = getLiability(button.dataset.liabilityId);
      if (liability) openLiabilityDialog(liability);
    } else if (button?.dataset.action === "delete-liability") {
      const liability = getLiability(button.dataset.liabilityId);
      if (!liability || !window.confirm(`Delete "${liability.name}"? Linked EMI transactions will remain in history and be marked Ignore.`)) return;
      if (isDemoMode()) {
        try {
          deleteDemoLiability(liability.id);
          document.dispatchEvent(new CustomEvent("financehub:demo-refresh"));
          showToast("Sample liability deleted.");
        } catch (error) {
          showToast(error.message || "Could not delete the sample liability.");
        }
        return;
      }
      deleteLiability(liability.id)
        .then(() => {
          document.dispatchEvent(new CustomEvent("financehub:refresh"));
          showToast("Liability deleted.");
        })
        .catch((error) => {
          console.error("Could not delete liability:", error);
          showToast(error.message || "Could not delete this liability.");
        });
    } else if (event.target.closest("[data-finance-dialog-action='close']")) {
      liabilityDialog()?.close();
    }
  });

  document.addEventListener("submit", (event) => {
    if (event.target.id === "liability-form") void saveLiability(event);
  });
}
