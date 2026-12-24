import { getAuthenticatedUserId, isDemoMode, showToast } from "../app.js";
import { resetFinancialData } from "../services/finance.js";

let busy = false;
let expectedUserId = null;

export function initializeSettingsRoutes() {
  document.addEventListener("click", (event) => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    const dialog = document.querySelector("#financial-reset-dialog");
    if (action === "open-financial-reset" && dialog && !isDemoMode() && !busy) {
      expectedUserId = getAuthenticatedUserId();
      if (!expectedUserId) {
        showToast("Sign in before clearing financial data.");
        return;
      }
      dialog.querySelector("form").reset();
      dialog.querySelector(".finance-dialog-error").hidden = true;
      dialog.showModal();
    } else if (action === "cancel-financial-reset" && dialog && !busy) {
      dialog.close();
    }
  });

  document.addEventListener("cancel", (event) => {
    if (event.target.id === "financial-reset-dialog" && busy) event.preventDefault();
  }, true);

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    if (form.id !== "financial-reset-form") return;
    event.preventDefault();
    if (busy) return;
    const dialog = form.closest("dialog");
    const errorElement = form.querySelector(".finance-dialog-error");
    if (form.elements.confirmation.value !== "DELETE") {
      errorElement.textContent = "Type DELETE exactly to confirm.";
      errorElement.hidden = false;
      return;
    }
    if (isDemoMode() || getAuthenticatedUserId() !== expectedUserId) {
      errorElement.textContent = "Your session changed. Sign in and try again.";
      errorElement.hidden = false;
      return;
    }
    busy = true;
    errorElement.hidden = true;
    const buttons = form.querySelectorAll("button");
    buttons.forEach((button) => { button.disabled = true; });
    try {
      await resetFinancialData(expectedUserId);
      dialog.close();
      document.dispatchEvent(new CustomEvent("financehub:refresh"));
      showToast("Your financial data has been cleared.");
    } catch (error) {
      console.error("Could not clear financial data:", error);
      errorElement.textContent = error.message || "Could not clear financial data.";
      errorElement.hidden = false;
    } finally {
      busy = false;
      buttons.forEach((button) => { button.disabled = false; });
    }
  });
}
