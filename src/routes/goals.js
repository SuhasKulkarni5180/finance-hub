import { escapeHtml } from "../components/finance-ui.js";
import {
  archiveFinancialGoal,
  createFinancialGoal,
  deleteFinancialGoal,
  restoreFinancialGoal,
  updateFinancialGoal
} from "../services/finance.js";
import {
  archiveDemoGoal,
  deleteDemoGoal,
  getFinancialGoal,
  restoreDemoGoal,
  saveDemoGoal
} from "../modules/goals.js";
import { showToast } from "../app.js";
import { isGoalAchieved, validateGoalDates } from "../models/goals.js";

const categories = [
  ["house_purchase", "House purchase"],
  ["car_purchase", "Car purchase"],
  ["child_education", "Child education"],
  ["emergency_fund", "Emergency fund"],
  ["other", "Other"]
];

let editorState = null;
let editorBusy = false;

function dialogById(id) {
  return document.querySelector(`#main-content #${id}`);
}

function renderGoalEditor(dialog) {
  const state = editorState;
  const existingCategory = state.category && !categories.some(([value]) => value === state.category)
    ? `<option value="${escapeHtml(state.category)}" selected>${escapeHtml(state.category)}</option>`
    : "";
  dialog.innerHTML = `<form class="goal-wizard-form" id="goal-wizard-form">
    <div class="goal-wizard-header"><div><p class="eyebrow">Financial goals</p><h2 id="goal-wizard-title">${state.goalId ? "Edit goal" : "Create goal"}</h2></div><button class="goal-wizard-close" type="button" aria-label="Close" data-wizard-action="close">×</button></div>
    <p class="goal-wizard-error" role="alert" hidden></p>
    <div class="goal-wizard-fields">
      <label class="form-field"><span>Goal name</span><input class="goal-name-input" name="name" maxlength="100" required value="${escapeHtml(state.name)}" placeholder="e.g. Child education"></label>
      <label class="form-field"><span>Goal category</span><select name="category"><option value="">Choose category</option>${existingCategory}${categories.map(([value, label]) => `<option value="${value}" ${state.category === value ? "selected" : ""}>${label}</option>`).join("")}</select></label>
      <label class="form-field"><span>Wealth type</span><select name="wealth_type" required><option value="planned"${state.wealth_type === "planned" ? " selected" : ""}>Planned Wealth</option><option value="uncommitted"${state.wealth_type === "uncommitted" ? " selected" : ""}>Uncommitted Wealth</option></select></label>
      <label class="form-field"><span>Target amount (INR)</span><input name="target_amount" type="number" min="1" step="0.01" required value="${escapeHtml(state.target_amount)}" placeholder="2500000"></label>
      <label class="form-field"><span>Start date <small>Optional</small></span><input name="start_date" type="date" value="${escapeHtml(state.start_date)}"></label>
      <label class="form-field"><span>End date <small>Optional</small></span><input name="target_date" type="date" value="${escapeHtml(state.target_date)}"></label>
    </div>
    <p class="goal-wizard-note">Add a goal on its own, or create one together with an investment from the Investments section. Link or change an asset's goal assignment while creating or editing that asset.</p>
    <div class="goal-wizard-footer"><span></span><button class="primary-button" type="submit" ${editorBusy ? "disabled" : ""}>${editorBusy ? "Saving…" : "Save goal"}</button></div>
  </form>`;
}

function openGoalEditor(goalId, demo) {
  const dialog = dialogById("goal-wizard");
  if (!dialog) return;
  const goal = goalId ? getFinancialGoal(goalId) : null;
  if (goalId && !goal) {
    showToast("That goal is no longer available. Refresh and try again.");
    return;
  }
  if (goal?.status === "archived") {
    showToast("Restore the archived goal before editing it.");
    return;
  }
  editorState = {
    goalId: goal?.id || null,
    demo,
    name: goal?.name || "",
    category: goal?.category || "",
    wealth_type: goal?.wealth_type || "planned",
    originalWealthType: goal?.wealth_type ?? null,
    target_amount: goal?.target_amount || "",
    startDateAvailable: Boolean(goal && Object.hasOwn(goal, "start_date")),
    start_date: goal?.start_date || "",
    target_date: goal?.target_date || ""
  };
  renderGoalEditor(dialog);
  if (!dialog.open) dialog.showModal();
}

function setDialogError(dialog, message) {
  const error = dialog.querySelector(".goal-wizard-error");
  error.textContent = message;
  error.hidden = false;
}

async function saveGoal(event) {
  event.preventDefault();
  if (editorBusy || !editorState) return;
  const dialog = dialogById("goal-wizard");
  const form = event.target;
  const values = new FormData(form);
  const startDate = String(values.get("start_date") || "") || null;
  const record = {
    name: String(values.get("name") || "").trim(),
    category: String(values.get("category") || "") || null,
    target_amount: Number(values.get("target_amount")),
    target_date: String(values.get("target_date") || "") || null
  };
  if (startDate || editorState.startDateAvailable) record.start_date = startDate;
  const wealthType = String(values.get("wealth_type") || "");
  if (!["planned", "uncommitted"].includes(wealthType)) {
    setDialogError(dialog, "Choose a valid wealth type.");
    return;
  }
  if (!editorState.goalId || wealthType !== (editorState.originalWealthType || "planned")) {
    record.wealth_type = wealthType;
  }
  if (!record.name) {
    setDialogError(dialog, "Enter a name for this goal.");
    return;
  }
  if (!Number.isFinite(record.target_amount) || record.target_amount <= 0) {
    setDialogError(dialog, "The target amount must be greater than zero.");
    return;
  }
  try {
    validateGoalDates(startDate, record.target_date);
  } catch (error) {
    setDialogError(dialog, error.message);
    return;
  }

  Object.assign(editorState, record, { start_date: startDate, wealth_type: wealthType });
  editorBusy = true;
  renderGoalEditor(dialog);
  const isDemo = editorState.demo;
  try {
    const goalId = editorState.demo
      ? saveDemoGoal(editorState.goalId, record)
      : editorState.goalId
        ? (await updateFinancialGoal(editorState.goalId, record)).id
        : (await createFinancialGoal(record)).id;
    dialog.close();
    editorState = null;
    document.dispatchEvent(new CustomEvent(isDemo ? "financehub:demo-refresh" : "financehub:refresh"));
    showToast(isDemo ? "Demo goal saved for this session." : "Goal details saved.");
    return goalId;
  } catch (error) {
    console.error("Could not save goal:", error);
    setDialogError(dialog, error.message || "Could not save this goal.");
  } finally {
    editorBusy = false;
    const submit = dialog.querySelector('button[type="submit"]');
    if (submit) {
      submit.disabled = false;
      submit.textContent = "Save goal";
    }
  }
}

async function manageGoal(event) {
  const { action, goalId, goalName, demo = false } = event.detail || {};
  if (!goalId) return;
  const goal = getFinancialGoal(goalId);
  if (action === "delete" && goal && (goal.status === "archived" || isGoalAchieved(goal))) {
    showToast("Achieved and archived goal deletion is unavailable until investment ownership can be verified.");
    return;
  }
  if (action === "delete" && !window.confirm(
    `Permanently delete "${goalName || "this goal"}"? Its linked allocations and contribution history will also be deleted. This cannot be undone.`
  )) return;

  try {
    if (action === "archive") {
      await (demo ? archiveDemoGoal : archiveFinancialGoal)(goalId);
      showToast("Goal archived. Its allocations and history were kept.");
    } else if (action === "restore") {
      await (demo ? restoreDemoGoal : restoreFinancialGoal)(goalId);
      showToast("Goal restored.");
    } else if (action === "delete") {
      await (demo ? deleteDemoGoal : deleteFinancialGoal)(goalId);
      showToast("Goal and its linked history deleted.");
    } else return;
    document.dispatchEvent(new CustomEvent(demo ? "financehub:demo-refresh" : "financehub:refresh"));
  } catch (error) {
    console.error(`Could not ${action} goal:`, error);
    showToast(error.message || `Could not ${action} this goal.`);
  }
}

export function initializeGoalRoutes() {
  document.addEventListener("financehub:goal-wizard", (event) => {
    openGoalEditor(event.detail?.goalId || null, Boolean(event.detail?.demo));
  });

  document.addEventListener("financehub:goal-manage", (event) => {
    void manageGoal(event);
  });

  document.addEventListener("submit", (event) => {
    if (event.target.id === "goal-wizard-form") void saveGoal(event);
  });

  document.addEventListener("click", (event) => {
    if (!event.target.closest("[data-wizard-action='close']")) return;
    dialogById("goal-wizard")?.close();
    editorState = null;
  });
}
