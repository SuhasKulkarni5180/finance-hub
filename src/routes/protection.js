import { isDemoMode, showToast } from "../app.js";
import { preciseMoney } from "../components/finance-ui.js";
import { deleteDemoPolicy, getProtectionPolicy, renderProtectionPolicyDialog, saveDemoPolicy } from "../modules/protection.js";
import { annualPremiumCommitment, buildProtectionPolicyRecord, insuranceTypeCoverageCategory, isTermInsuranceType, isVehicleProtection } from "../models/finance.js";
import {
  createProtectionPolicy,
  deleteProtectionPolicy,
  updateProtectionPolicy
} from "../services/finance.js";

let busy = false;

function policyDialog() {
  return document.querySelector("#main-content #protection-policy-dialog");
}

function openPolicyDialog(policy = null) {
  const dialog = policyDialog();
  if (!dialog) {
    showToast("The policy editor is unavailable on this page.");
    return;
  }
  dialog.innerHTML = renderProtectionPolicyDialog(policy);
  dialog.dataset.policyId = policy?.id || "";
  updatePolicyFields(dialog.querySelector("form"));
  if (!dialog.open) dialog.showModal();
}

function updatePolicyFields(form) {
  const category = form.elements.category.value;
  const vehicle = isVehicleProtection(category);
  const type = form.elements.vehicle_coverage_type.value;
  const existing = getProtectionPolicy(form.closest("dialog").dataset.policyId);
  const legacyVehicle = existing && existing.category === category && !existing.vehicle_coverage_type;
  const showIdv = vehicle && ["own_damage", "comprehensive"].includes(type);
  const fields = [
    ["[data-vehicle-coverage-field]", form.elements.vehicle_coverage_type, vehicle],
    ["[data-coverage-amount-field]", form.elements.coverage_amount, !vehicle],
    ["[data-idv-field]", form.elements.insured_declared_value, showIdv]
  ];
  for (const [selector, input, visible] of fields) {
    form.querySelector(selector).hidden = !visible;
    input.disabled = !visible;
    input.required = visible && !(selector === "[data-vehicle-coverage-field]" && legacyVehicle);
  }
  form.querySelector("[data-coverage-amount-label]").textContent = isTermInsuranceType(form.elements.insurance_type.value || category)
    ? "Sum assured (INR)"
    : "Coverage amount (INR)";
  form.querySelector("[data-third-party-note]").hidden = !vehicle || type !== "third_party";
  const annual = annualPremiumCommitment(form.elements.premium_amount.value, form.elements.premium_frequency.value);
  form.querySelector("[data-annual-premium]").textContent = annual === null
    ? "Choose an amount and frequency"
    : preciseMoney(annual);
}

function setDialogError(dialog, message) {
  const error = dialog.querySelector(".finance-dialog-error");
  error.textContent = message;
  error.hidden = false;
}

function filterRenewals(panel) {
  const query = panel.querySelector("[data-renewal-search]").value.trim().toLowerCase();
  const status = panel.querySelector("[data-renewal-filter]").value;
  let visible = 0;
  for (const row of panel.querySelectorAll("[data-renewal-row]")) {
    row.hidden = !row.dataset.renewalSearchText.includes(query)
      || (status !== "all" && row.dataset.renewalStatus !== status);
    if (!row.hidden) visible += 1;
  }
  const empty = panel.querySelector("[data-renewal-empty]");
  if (empty) empty.hidden = visible > 0;
}

async function savePolicy(event) {
  event.preventDefault();
  if (busy) return;
  const form = event.target;
  const dialog = form.closest("dialog");
  const button = form.querySelector('button[type="submit"]');
  const demo = isDemoMode();
  busy = true;
  button.disabled = true;
  try {
    const values = new FormData(form);
    const existing = dialog.dataset.policyId ? getProtectionPolicy(dialog.dataset.policyId) : null;
    if (dialog.dataset.policyId && !existing) throw new Error("The existing policy could not be found. Reload and try again.");
    const record = buildProtectionPolicyRecord(values, existing);
    if (existing && isVehicleProtection(existing.category) && !isVehicleProtection(record.category)
      && (existing.vehicle_coverage_type || existing.insured_declared_value != null)
      && !window.confirm("Changing this policy to a non-vehicle category will remove its saved vehicle coverage type and IDV. Continue?")) return;
    if (demo) saveDemoPolicy(dialog.dataset.policyId, record);
    else if (dialog.dataset.policyId) await updateProtectionPolicy(dialog.dataset.policyId, record);
    else await createProtectionPolicy(record);
    dialog.close();
    document.dispatchEvent(new CustomEvent(demo ? "financehub:demo-refresh" : "financehub:refresh"));
    showToast(demo ? "Sample policy saved for this demo session." : dialog.dataset.policyId ? "Protection policy updated." : "Protection policy saved.");
  } catch (error) {
    console.error("Could not save protection policy:", error);
    setDialogError(dialog, error.code === "42703" || error.code === "PGRST204"
      ? "Policy was not saved. Apply the latest Supabase migration first."
      : error.message || "Could not save this policy.");
  } finally {
    busy = false;
    if (button.isConnected) button.disabled = false;
  }
}

export function initializeProtectionRoutes() {
  for (const eventName of ["change", "input"]) {
    document.addEventListener(eventName, (event) => {
      if (event.target.matches("[data-renewal-search], [data-renewal-filter]")) {
        filterRenewals(event.target.closest(".protection-renewals"));
      }
      const form = event.target.closest("#protection-policy-form");
      if (form) {
        if (eventName === "change" && event.target.name === "insurance_type"
          && !form.closest("dialog").dataset.policyId && event.target.value) {
          form.elements.category.value = insuranceTypeCoverageCategory(event.target.value);
        }
        updatePolicyFields(form);
      }
    });
  }
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (button?.dataset.action === "add-protection-policy") {
      openPolicyDialog();
    } else if (button?.dataset.action === "edit-protection-policy") {
      const policy = getProtectionPolicy(button.dataset.policyId);
      if (policy) openPolicyDialog(policy);
    } else if (button?.dataset.action === "delete-protection-policy") {
      const policy = getProtectionPolicy(button.dataset.policyId);
      if (!policy || !window.confirm(`Delete the ${policy.provider} policy record?`)) return;
      if (isDemoMode()) {
        try {
          deleteDemoPolicy(policy.id);
          document.dispatchEvent(new CustomEvent("financehub:demo-refresh"));
          showToast("Sample policy deleted.");
        } catch (error) {
          showToast(error.message || "Could not delete the sample policy.");
        }
        return;
      }
      deleteProtectionPolicy(policy.id)
        .then(() => {
          document.dispatchEvent(new CustomEvent("financehub:refresh"));
          showToast("Protection policy deleted.");
        })
        .catch((error) => {
          console.error("Could not delete protection policy:", error);
          showToast(error.message || "Could not delete this policy.");
        });
    } else if (event.target.closest("[data-finance-dialog-action='close']")) {
      policyDialog()?.close();
    }
  });

  document.addEventListener("submit", (event) => {
    if (event.target.id === "protection-policy-form") void savePolicy(event);
  });
}
