import { verifyCurrentUserPassword } from "../lib/auth.js";
import {
  getIncomePrivacySettings, isIncomeVisible, lockIncome, onIncomeVisibilityChange,
  revealIncome, setIncomePrivacySetting, unlockIncome
} from "../lib/income-privacy.js";

export function initializeIncomePrivacy() {
  const dialog = document.createElement("dialog");
  dialog.className = "finance-dialog";
  dialog.setAttribute("aria-labelledby", "income-privacy-title");
  dialog.innerHTML = `<form class="finance-dialog-form" id="income-privacy-form">
    <div class="finance-dialog-header"><h2 id="income-privacy-title">Authenticate to view sensitive income data</h2></div>
    <label class="form-field"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>
    <p class="finance-dialog-error" role="alert" hidden></p>
    <div class="finance-dialog-footer"><button class="secondary-button" type="button" data-income-cancel>Cancel</button><button class="primary-button" type="submit">Verify</button></div>
  </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector("form");
  const passwordInput = form.querySelector('input[name="password"]');
  const errorElement = form.querySelector(".finance-dialog-error");
  const submitButton = form.querySelector('button[type="submit"]');
  const title = dialog.querySelector("#income-privacy-title");
  let request = 0;
  let pendingSetting = null;

  function closeDialog() {
    request += 1;
    passwordInput.value = "";
    errorElement.hidden = true;
    submitButton.disabled = false;
    pendingSetting = null;
    if (dialog.open) dialog.close();
  }

  function openDialog(setting = null) {
    pendingSetting = setting;
    title.textContent = setting ? "Authenticate to change income privacy" : "Authenticate to view sensitive income data";
    if (!dialog.open) dialog.showModal();
    passwordInput.focus();
  }

  onIncomeVisibilityChange((visible) => {
    if (visible && dialog.open) closeDialog();
  });

  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeDialog();
  });
  dialog.querySelector("[data-income-cancel]").addEventListener("click", closeDialog);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitButton.disabled) return;
    const currentRequest = ++request;
    const password = passwordInput.value;
    passwordInput.value = "";
    errorElement.hidden = true;
    submitButton.disabled = true;
    try {
      const verify = async (value) => {
        await verifyCurrentUserPassword(value);
        if (request !== currentRequest) throw new Error("Verification was cancelled.");
      };
      if (pendingSetting) await setIncomePrivacySetting(pendingSetting, false, verify, password);
      else await unlockIncome(verify, password);
      if (request === currentRequest) closeDialog();
    } catch (error) {
      if (request !== currentRequest) return;
      console.error("Income authentication failed:", error);
      errorElement.textContent = "Could not verify your password or save the setting. Please try again.";
      errorElement.hidden = false;
      submitButton.disabled = false;
      passwordInput.focus();
    }
  });

  document.addEventListener("click", (event) => {
    const button = event.target.closest('[data-action="income-privacy"]');
    if (!button) return;
    if (isIncomeVisible()) {
      lockIncome();
      return;
    }
    if (!getIncomePrivacySettings().requireAuthentication) revealIncome();
    else if (!dialog.open) openDialog();
  });
  document.addEventListener("change", (event) => {
    const input = event.target.closest("[data-income-setting]");
    if (!input) return;
    const name = input.dataset.incomeSetting;
    const enabled = input.checked;
    const errorElement = input.closest(".privacy-settings-panel").querySelector("[data-income-setting-error]");
    errorElement.hidden = true;
    input.checked = getIncomePrivacySettings()[name];
    if (!enabled) {
      if (!dialog.open) openDialog(name);
      return;
    }
    setIncomePrivacySetting(name, true).catch((error) => {
      console.error("Could not save income privacy settings:", error);
      errorElement.textContent = "Could not save privacy settings. Check browser storage and try again.";
      errorElement.hidden = false;
    });
  });
  window.addEventListener("pagehide", () => {
    closeDialog();
  });
}
