import { getAuthenticatedUserId, isDemoMode, showToast } from "../app.js";
import {
  getInvestmentAsset,
  getInvestmentWorkspaceData,
  renderInvestmentAssetDialog,
  renderFundingScheduleDialog,
  cacheInvestmentAssets
} from "../modules/investments.js";
import { saveFinancialAssetWithGoal, deleteFinancialAccount, deleteInvestmentHolding, saveInvestmentFundingSchedule } from "../services/finance.js";
import { validateFundingSchedule } from "../models/funding-schedule.js";
import { saveDemoInvestment } from "../modules/demo-investments.js";

let saveBusy = false;
let fundingAssignment = null;
let fundingBusy = false;

function updateFundingFields(form) {
  const scheduled = form.elements.frequency.value !== "flexible";
  form.querySelector("[data-funding-installment]").hidden = !scheduled;
  for (const name of ["amount", "first_due_date"]) {
    form.elements[name].required = scheduled;
    form.elements[name].disabled = !scheduled;
  }
}

async function saveFundingSchedule(event) {
  event.preventDefault();
  if (fundingBusy || !fundingAssignment) return;
  const form = event.target;
  const assignment = fundingAssignment;
  const errorElement = form.querySelector('[role="alert"]');
  const buttons = form.querySelectorAll("button");
  fundingBusy = true;
  buttons.forEach((button) => { button.disabled = true; });
  errorElement.hidden = true;
  try {
    const schedule = validateFundingSchedule({
      frequency: form.elements.frequency.value, amount: form.elements.amount.value,
      first_due_date: form.elements.first_due_date.value
    });
    await saveInvestmentFundingSchedule(assignment.id, schedule, assignment.owner);
    form.closest("dialog").close();
    if (getAuthenticatedUserId() === assignment.owner) {
      document.dispatchEvent(new CustomEvent("financehub:refresh"));
      showToast("Funding schedule saved.");
    }
  } catch (error) {
    console.error("Could not save funding schedule:", error);
    errorElement.textContent = error.message || "Could not save this funding schedule.";
    errorElement.hidden = false;
  } finally {
    fundingBusy = false;
    buttons.forEach((button) => { button.disabled = false; });
  }
}

function investmentDialog() {
  return document.querySelector("#main-content #investment-asset-dialog");
}

function setDialogError(dialog, message) {
  const error = dialog.querySelector(".finance-dialog-error");
  if (!error) return;
  error.textContent = message;
  error.hidden = false;
}

function updateAssetFormVisibility(form) {
  const type = form.querySelector("#investment-asset-type").value;
  const visibleGroup = ["savings_account", "rd", "fd"].includes(type)
    ? "deposits"
    : ["mutual_fund", "stocks"].includes(type)
      ? "holdings"
      : "retirement";
  for (const group of form.querySelectorAll("[data-asset-fields]")) {
    const visible = group.dataset.assetFields === visibleGroup;
    group.hidden = !visible;
    for (const input of group.querySelectorAll("input")) {
      input.required = visible && input.name !== "monthly_contribution";
      input.disabled = !visible;
    }
  }

  const optionalGoal = ["savings_account", "epf", "nps"].includes(type);
  const noGoal = form.elements.goalMode.querySelector('option[value="no_goal"]');
  if (noGoal) {
    const wasNoGoal = form.elements.goalMode.value === "no_goal";
    noGoal.hidden = !optionalGoal;
    noGoal.disabled = !optionalGoal;
    if (!optionalGoal && wasNoGoal) {
      form.elements.goalMode.value = form.elements.goalId.options.length > 1 ? "existing" : "create_new";
    }
  }
  form.querySelector("[data-goal-help]").textContent = optionalGoal
    ? "Goal assignment is optional for this account."
    : "Goal assignment is required for this investment.";
  const goalMode = form.elements.goalMode.value;
  const existingGoalField = form.querySelector(".asset-existing-goal-field");
  const newGoalFields = form.querySelector('[data-goal-fields="create_new"]');
  existingGoalField.hidden = goalMode !== "existing";
  newGoalFields.hidden = goalMode !== "create_new";
  const goalSelect = existingGoalField.querySelector("select");
  goalSelect.required = goalMode === "existing";
  for (const input of newGoalFields.querySelectorAll("input, select")) {
    input.required = goalMode === "create_new" && !["goalStartDate", "goalDate", "goalCategory"].includes(input.name);
  }
}

function openAssetDialog(asset = null, initialType = "savings_account", availableTypes) {
  if (asset?.goalAllocations.some((allocation) => allocation.status === "archived")) {
    showToast("Restore the archived goal before managing this asset.");
    return;
  }
  const dialog = investmentDialog();
  const data = getInvestmentWorkspaceData();
  if (!dialog || !data) return;
  dialog.innerHTML = renderInvestmentAssetDialog(data, asset, initialType, availableTypes);
  dialog.dataset.assetId = asset?.recordId || "";
  const form = dialog.querySelector("#investment-asset-form");
  updateAssetFormVisibility(form);
  if (!dialog.open) dialog.showModal();
}

function assetDetailsFromForm(form, type) {
  const groupName = ["savings_account", "rd", "fd"].includes(type)
    ? "deposits"
    : ["mutual_fund", "stocks"].includes(type)
      ? "holdings"
      : "retirement";
  const group = form.querySelector(`[data-asset-fields="${groupName}"]`);
  const field = (name) => group.querySelector(`[name="${name}"]`)?.value;
  const name = String(field("name") || "").trim();
  if (["mutual_fund", "stocks"].includes(type)) {
    const quantity = Number(field("quantity"));
    const currentPrice = Number(field("current_price"));
    return {
      name,
      symbol: String(field("symbol") || "").trim(),
      quantity,
      average_price: Number(field("average_price")),
      current_price: currentPrice,
      current_value: quantity * currentPrice
    };
  }
  return {
    name,
    current_value: Number(field("current_value")),
    monthly_contribution: Number(field("monthly_contribution") || 0)
  };
}

async function saveAsset(event) {
  event.preventDefault();
  if (saveBusy) return;
  const form = event.target;
  const dialog = form.closest("dialog");
  const values = new FormData(form);
  const type = String(values.get("assetType") || "");
  const goalMode = String(values.get("goalMode") || "no_goal");
  const goalId = goalMode === "existing" ? String(values.get("goalId") || "") || null : null;
  const newGoal = goalMode === "create_new"
    ? {
      name: String(values.get("goalName") || ""),
      category: String(values.get("goalCategory") || ""),
      wealth_type: String(values.get("goalWealthType") || ""),
      target_amount: Number(values.get("goalTarget")),
      start_date: String(values.get("goalStartDate") || "") || null,
      target_date: String(values.get("goalDate") || "") || null
    }
    : null;
  const submitButton = form.querySelector('button[type="submit"]');
  const demo = isDemoMode();
  saveBusy = true;
  submitButton.disabled = true;
  submitButton.textContent = "Saving…";
  try {
    if (!["savings_account", "epf", "nps"].includes(type)) {
      const currentAsset = dialog.dataset.assetId ? getInvestmentAsset(type, dialog.dataset.assetId) : null;
      if (!["existing", "create_new", "keep"].includes(goalMode)
        || (goalMode === "existing" && !goalId)
        || (goalMode === "keep" && !currentAsset?.goalAllocations.length)) {
        throw new Error("Choose an existing goal or create a new goal for this investment.");
      }
    }
    const request = {
      assetType: type,
      assetId: dialog.dataset.assetId || null,
      asset: assetDetailsFromForm(form, type),
      goalId,
      newGoal,
      keepGoalAllocations: goalMode === "keep"
    };
    if (demo) saveDemoInvestment(request);
    else await saveFinancialAssetWithGoal(request);
    dialog.close();
    document.dispatchEvent(new CustomEvent(demo ? "financehub:demo-refresh" : "financehub:refresh"));
    const retirementAccount = ["epf", "nps"].includes(type);
    showToast(demo ? "Sample asset saved for this demo session." : retirementAccount
      ? dialog.dataset.assetId ? "Retirement account updated." : "Retirement account saved."
      : dialog.dataset.assetId ? "Investment asset updated." : "Investment asset saved.");
  } catch (error) {
    console.error("Could not save investment asset:", error);
    setDialogError(dialog, error.message || "Could not save this investment asset.");
  } finally {
    saveBusy = false;
    if (submitButton.isConnected) {
      submitButton.disabled = false;
      submitButton.textContent = dialog.dataset.assetId ? "Save changes" : "Add asset";
    }
  }
}

async function deleteInvestmentAsset(recordId, assetType) {
  if (isDemoMode()) {
    showToast("Cannot delete assets in demo mode.");
    return;
  }
  try {
    if (["rd", "fd", "savings_account", "current_account", "bank"].includes(assetType)) {
      await deleteFinancialAccount(recordId);
    } else if (["mutual_fund", "stocks"].includes(assetType)) {
      await deleteInvestmentHolding(recordId);
    } else {
      throw new Error("Unknown asset type.");
    }
    document.dispatchEvent(new CustomEvent("financehub:refresh"));
    showToast("Asset deleted successfully.");
  } catch (error) {
    console.error("Could not delete investment asset:", error);
    showToast("Could not delete this asset. " + (error.message || ""));
  }
}

export function initializeInvestmentRoutes() {
  document.addEventListener("click", (event) => {
    const funding = event.target.closest("[data-funding-asset]");
    if (funding && !fundingBusy) {
      const data = getInvestmentWorkspaceData();
      const owner = getAuthenticatedUserId();
      const dialog = document.querySelector("#investment-funding-dialog");
      if (!owner || !data || !dialog) return showToast("Sign in and reload Investments to set a schedule.");
      if (data.fundingSchedulesAvailable === false) return showToast("Funding schedules require the latest database migration.");
      const asset = cacheInvestmentAssets(data).find((item) => item.goalAssetId === funding.dataset.fundingAsset);
      if (!asset) return showToast("This investment is no longer available.");
      if (asset.goalAllocations.some((goal) => goal.status === "archived")) return showToast("Restore the archived goal before changing this schedule.");
      fundingAssignment = { id: asset.goalAssetId, owner };
      dialog.innerHTML = renderFundingScheduleDialog(asset, (data.fundingSchedules || []).find((row) => row.goal_asset_id === asset.goalAssetId));
      updateFundingFields(dialog.querySelector("form"));
      dialog.showModal();
      return;
    }
    if (event.target.closest("[data-cancel-funding]") && !fundingBusy) {
      document.querySelector("#investment-funding-dialog")?.close();
      return;
    }
    const button = event.target.closest("[data-action]");
    if (button?.dataset.action === "add-investment-asset") {
      openAssetDialog(null, "savings_account", ["savings_account", "rd", "fd", "mutual_fund", "stocks"]);
    } else if (button?.dataset.action === "add-retirement-account") {
      openAssetDialog(null, "epf", ["epf", "nps"]);
    } else if (button?.dataset.action === "edit-investment-asset") {
      const asset = getInvestmentAsset(button.dataset.assetType, button.dataset.recordId);
      if (!asset) {
        showToast("That asset is no longer available. Refresh and try again.");
        return;
      }
      openAssetDialog(asset);
    } else if (button?.dataset.action === "delete-investment-asset") {
      const recordId = button.dataset.recordId;
      const assetType = button.dataset.assetType;
      const assetName = button.dataset.assetName;
      if (confirm(`Delete ${assetName}? This cannot be undone.`)) {
        void deleteInvestmentAsset(recordId, assetType);
      }
    } else if (event.target.closest("[data-finance-dialog-action='close']")) {
      investmentDialog()?.close();
    }
  });

  document.addEventListener("change", (event) => {
    if (event.target.matches("#investment-funding-form [name='frequency']")) updateFundingFields(event.target.form);
    if (event.target.matches("#investment-asset-form [name='assetType'], #investment-asset-form [name='goalMode']")) {
      updateAssetFormVisibility(event.target.form);
    }
  });

  document.addEventListener("submit", (event) => {
    if (event.target.id === "investment-funding-form") void saveFundingSchedule(event);
    if (event.target.id === "investment-asset-form") void saveAsset(event);
  });
  document.addEventListener("cancel", (event) => {
    if (event.target.id === "investment-funding-dialog" && fundingBusy) event.preventDefault();
  }, true);
}
