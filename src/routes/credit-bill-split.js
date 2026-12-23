import { getAuthenticatedUserId, showToast } from "../app.js";
import { getTransactionWorkspaceData } from "../modules/transactions.js";
import { renderBillSplitDialog, renderBillSplitRow } from "../modules/credit-bill-split.js";
import { isCreditBill, validateBillSplit } from "../models/credit-bill-split.js";
import { saveCreditBillSplit } from "../services/transactions.js";

let active = null;
let busy = false;

function viewBillSplit(id) {
  const row = [...document.querySelectorAll("[data-bill-split-original]")]
    .find((item) => item.dataset.billSplitOriginal === id);
  const edit = row && !row.hidden ? row.querySelector("[data-bill-split]") : null;
  if (!edit) return showToast("Original split not found. Check the selected account and month.");
  row.scrollIntoView({ behavior: "smooth", block: "center" });
  edit.focus({ preventScroll: true });
}

function openBillSplit(id) {
  const data = getTransactionWorkspaceData();
  const payment = data?.transactions?.find((transaction) => transaction.id === id);
  if (!payment || !isCreditBill(payment)) return showToast("Credit-card payment not found.");
  const ownerId = getAuthenticatedUserId();
  if (!ownerId) return showToast("Sign in to split a payment.");
  const allocations = data.transactions.filter((transaction) => transaction.split_parent_id === id);
  document.querySelector("#bill-split-dialog")?.remove();
  document.body.insertAdjacentHTML("beforeend", renderBillSplitDialog(payment, allocations, data));
  const dialog = document.querySelector("#bill-split-dialog");
  active = { data, payment, ownerId, dialog };
  dialog.addEventListener("cancel", (event) => {
    if (busy) event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    dialog.remove();
    active = null;
  }, { once: true });
  dialog.showModal();
}

async function saveSplit(clear = false) {
  if (!active || busy) return;
  const { payment, ownerId, dialog } = active;
  const errorElement = dialog.querySelector(".finance-dialog-error");
  errorElement.hidden = true;
  try {
    const allocations = clear ? [] : [...dialog.querySelectorAll("[data-bill-split-row]")].map((row) => {
      const [kind, target] = row.querySelector('[name="choice"]').value.split(":");
      return { amount: row.querySelector('[name="amount"]').value, kind, target };
    });
    if (!clear) validateBillSplit(payment.amount, allocations);
    busy = true;
    for (const button of dialog.querySelectorAll("button")) button.disabled = true;
    await saveCreditBillSplit(payment.id, payment.amount, allocations, ownerId);
    dialog.close();
    if (getAuthenticatedUserId() === ownerId) {
      document.dispatchEvent(new CustomEvent("financehub:refresh"));
      showToast(clear ? "Bill split removed." : "Bill split saved.");
    }
  } catch (error) {
    errorElement.textContent = error.message || "Could not save the bill split.";
    errorElement.hidden = false;
  } finally {
    busy = false;
    if (dialog.isConnected) for (const button of dialog.querySelectorAll("button")) button.disabled = false;
  }
}

export function initializeCreditBillSplitRoutes() {
  document.addEventListener("click", (event) => {
    const view = event.target.closest("[data-view-bill-split]");
    if (view) return viewBillSplit(view.dataset.viewBillSplit);
    const open = event.target.closest("[data-bill-split]");
    if (open) return openBillSplit(open.dataset.billSplit);
    if (!active || !event.target.closest("#bill-split-dialog")) return;
    if (event.target.closest("[data-bill-split-add]")) {
      const rows = active.dialog.querySelector("[data-bill-split-rows]");
      if (rows.children.length >= 50) return showToast("A bill can have at most 50 allocations.");
      rows.insertAdjacentHTML("beforeend", renderBillSplitRow(active.data));
    } else if (event.target.closest("[data-bill-split-remove-row]")) {
      const row = event.target.closest("[data-bill-split-row]");
      if (active.dialog.querySelectorAll("[data-bill-split-row]").length > 1) row.remove();
      else showToast("Keep at least one allocation, or remove the split.");
    } else if (event.target.closest("[data-bill-split-cancel]")) {
      active.dialog.close();
    } else if (event.target.closest("[data-bill-split-clear]")
      && window.confirm("Remove this split? Its allocations and linked balance effects will be reversed.")) {
      void saveSplit(true);
    }
  });
  document.addEventListener("submit", (event) => {
    if (event.target.id !== "bill-split-form") return;
    event.preventDefault();
    void saveSplit();
  });
}
