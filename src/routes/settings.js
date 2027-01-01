import { getAuthenticatedUserId, getWorkspaceData, isDemoMode, showToast } from "../app.js";
import { clearFinancialSection, deleteManualBankAccount, resetFinancialData, saveManualBankAccount, startBankBalanceTracking } from "../services/finance.js";
import { isBankAssetAccount } from "../models/finance.js";
import { localDate } from "../models/quick-transaction.js";
import { clearableSections } from "../modules/application-info.js";

let busy = false;
let expectedUserId = null;
let bankBusy = false;
let bankEdit = null;
let bankUserId = null;
let trackingAccount = null;
let selectedSection = null;

export function initializeSettingsRoutes() {
  document.addEventListener("click", (event) => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    const bankDialog = document.querySelector("#bank-account-dialog");
    const trackingDialog = document.querySelector("#bank-tracking-dialog");
    if (action === "start-bank-tracking" && trackingDialog && !bankBusy && !isDemoMode()) {
      bankUserId = getAuthenticatedUserId();
      if (!bankUserId) return showToast("Sign in to manage bank accounts.");
      const id = event.target.closest("[data-action]").dataset.accountId;
      trackingAccount = (getWorkspaceData()?.accounts || []).find((account) => account.id === id && isBankAssetAccount(account));
      if (!trackingAccount) return showToast("The bank account is no longer available.");
      const form = trackingDialog.querySelector("form");
      form.reset();
      form.elements.start_date.max = localDate();
      form.querySelector(".finance-dialog-error").hidden = true;
      trackingDialog.showModal();
      return;
    }
    if (action === "cancel-bank-tracking" && trackingDialog && !bankBusy) {
      trackingDialog.close();
      return;
    }
    if (["add-bank-account", "edit-bank-account"].includes(action) && bankDialog && !bankBusy && !isDemoMode()) {
      bankUserId = getAuthenticatedUserId();
      if (!bankUserId) return showToast("Sign in to manage bank accounts.");
      const id = event.target.closest("[data-action]").dataset.accountId;
      bankEdit = id ? (getWorkspaceData()?.accounts || []).find((account) => account.id === id && isBankAssetAccount(account)) : null;
      if (id && !bankEdit) return showToast("The bank account is no longer available.");
      const form = bankDialog.querySelector("form");
      form.reset();
      form.querySelector(".finance-dialog-error").hidden = true;
      if (bankEdit) {
        const match = /^(.*?) - ([0-9]{4})$/.exec(bankEdit.name);
        form.elements.institution.value = match?.[1] || bankEdit.provider || "";
        form.elements.suffix.value = match?.[2] || "";
        form.elements.balance.value = bankEdit.balance;
      }
      bankDialog.showModal();
      return;
    }
    if (action === "delete-bank-account" && !bankBusy && !isDemoMode()) {
      const owner = getAuthenticatedUserId();
      if (!owner) return showToast("Sign in to manage bank accounts.");
      const button = event.target.closest("[data-action]");
      const account = (getWorkspaceData()?.accounts || []).find((item) => item.id === button.dataset.accountId && isBankAssetAccount(item));
      if (!account) return showToast("The bank account is no longer available.");
      if (!window.confirm(`Delete ${account.name}? Its balance will be removed from Wealth. Accounts linked to transactions, goals or document history cannot be deleted.`)) return;
      bankBusy = true;
      button.disabled = true;
      deleteManualBankAccount(account, owner).then(() => {
        if (getAuthenticatedUserId() === owner) {
          document.dispatchEvent(new CustomEvent("financehub:refresh"));
          showToast("Bank account deleted.");
        }
      }).catch((error) => {
        console.error("Could not delete bank account:", error);
        showToast(error.message || "Could not delete bank account.");
      }).finally(() => {
        bankBusy = false;
        button.disabled = false;
      });
      return;
    }
    if (action === "cancel-bank-account" && bankDialog && !bankBusy) {
      bankDialog.close();
      return;
    }
    const sectionDialog = document.querySelector("#section-reset-dialog");
    if (action === "open-section-reset" && sectionDialog && !isDemoMode() && !busy) {
      const section = event.target.closest("[data-action]").dataset.section;
      if (!Object.hasOwn(clearableSections, section)) return;
      expectedUserId = getAuthenticatedUserId();
      if (!expectedUserId) return showToast("Sign in before clearing financial data.");
      selectedSection = section;
      const form = sectionDialog.querySelector("form");
      form.reset();
      form.querySelector(".finance-dialog-error").hidden = true;
      form.querySelector("#section-reset-title").textContent = `Clear ${clearableSections[section].label}?`;
      form.querySelector("[data-section-reset-description]").textContent = clearableSections[section].description;
      const snapshots = section === "transactions" || ["investments", "retirement", "liabilities", "bank_accounts"].includes(section)
        ? "Financial health and net worth snapshots are also deleted."
        : "Financial health snapshots are also deleted.";
      form.querySelector("[data-section-reset-snapshots]").textContent = snapshots;
      sectionDialog.showModal();
      return;
    }
    if (action === "cancel-section-reset" && sectionDialog && !busy) {
      sectionDialog.close();
      return;
    }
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
    if (event.target.id === "section-reset-dialog" && busy) event.preventDefault();
    if (event.target.id === "bank-account-dialog" && bankBusy) event.preventDefault();
    if (event.target.id === "bank-tracking-dialog" && bankBusy) event.preventDefault();
  }, true);

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    if (form.id === "bank-tracking-form") {
      event.preventDefault();
      if (bankBusy) return;
      const errorElement = form.querySelector(".finance-dialog-error");
      if (isDemoMode() || getAuthenticatedUserId() !== bankUserId || !trackingAccount) {
        errorElement.textContent = "Your session changed. Sign in and try again.";
        errorElement.hidden = false;
        return;
      }
      if (!window.confirm("Use the saved balance as the opening balance? Assign only transactions not already included in it.")) return;
      bankBusy = true;
      errorElement.hidden = true;
      const buttons = form.querySelectorAll("button");
      buttons.forEach((button) => { button.disabled = true; });
      try {
        await startBankBalanceTracking(trackingAccount, form.elements.start_date.value, bankUserId);
        form.closest("dialog").close();
        if (getAuthenticatedUserId() === bankUserId) {
          document.dispatchEvent(new CustomEvent("financehub:refresh"));
          showToast("Bank balance tracking started.");
        }
      } catch (error) {
        console.error("Could not start bank balance tracking:", error);
        errorElement.textContent = error.message || "Could not start bank balance tracking.";
        errorElement.hidden = false;
      } finally {
        bankBusy = false;
        buttons.forEach((button) => { button.disabled = false; });
      }
      return;
    }
    if (form.id === "bank-account-form") {
      event.preventDefault();
      if (bankBusy) return;
      const errorElement = form.querySelector(".finance-dialog-error");
      if (isDemoMode() || getAuthenticatedUserId() !== bankUserId) {
        errorElement.textContent = "Your session changed. Sign in and try again.";
        errorElement.hidden = false;
        return;
      }
      bankBusy = true;
      errorElement.hidden = true;
      const buttons = form.querySelectorAll("button");
      buttons.forEach((button) => { button.disabled = true; });
      try {
        await saveManualBankAccount({ id: bankEdit?.id, institution: form.elements.institution.value,
          suffix: form.elements.suffix.value, balance: form.elements.balance.value,
          expectedBalance: bankEdit?.balance, expectedName: bankEdit?.name }, bankUserId);
        form.closest("dialog").close();
        if (getAuthenticatedUserId() === bankUserId) {
          document.dispatchEvent(new CustomEvent("financehub:refresh"));
          showToast("Bank account saved.");
        }
      } catch (error) {
        console.error("Could not save bank account:", error);
        errorElement.textContent = error.message || "Could not save bank account.";
        errorElement.hidden = false;
      } finally {
        bankBusy = false;
        buttons.forEach((button) => { button.disabled = false; });
      }
      return;
    }
    if (!["financial-reset-form", "section-reset-form"].includes(form.id)) return;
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
      if (form.id === "section-reset-form") {
        if (!Object.hasOwn(clearableSections, selectedSection)) throw new Error("Choose a valid section to clear.");
        await clearFinancialSection(selectedSection, expectedUserId);
      } else {
        await resetFinancialData(expectedUserId);
      }
      dialog.close();
      if (getAuthenticatedUserId() === expectedUserId) {
        document.dispatchEvent(new CustomEvent("financehub:refresh"));
        showToast(form.id === "section-reset-form" ? "The selected section has been cleared." : "Your financial data has been cleared.");
      }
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
