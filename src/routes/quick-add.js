import { getAuthenticatedUserId, getQuickAddContext, getWorkspaceData, showToast, getActivePage } from "../app.js";
import { escapeHtml } from "../components/finance-ui.js";
import { eligibleBrokerHoldings, localDate, nextBudgetMonth, quickCategories, quickSubcategories } from "../models/quick-transaction.js";
import { isIncomeVisible } from "../lib/income-privacy.js";
import { changeQuickStatementLink, deleteQuickTransaction, resolveQuickInvestmentEstimate, saveQuickTransaction, setQuickInvestmentEstimate } from "../services/transactions.js";
import { deleteDemoQuickTransaction, saveDemoQuickTransaction } from "../modules/demo-quick-transactions.js";
import { isGoalAchieved } from "../models/goals.js";
import { isBankAssetAccount } from "../models/finance.js";
import { getTransactionWorkspaceData, setQuickMatchFilter, setTransactionTab, setTransactionsAccount } from "../modules/transactions.js";

let estimateAssignment = null;
let estimateBusy = false;

function options(items) {
  return items.map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join("");
}

export function renderQuickAddForm({ demo, goals, accounts, mobile }) {
  const goalOptions = goals.filter((goal) => goal.status === "active")
    .map((goal) => `<option value="${escapeHtml(goal.id)}"${isGoalAchieved(goal) ? ' class="goal-muted-label"' : ""}>${escapeHtml(goal.name)}${isGoalAchieved(goal) ? " · Achieved" : ""}</option>`).join("");
  const accountOptions = accounts.filter(isBankAssetAccount)
    .map((account) => `<option value="${escapeHtml(account.id)}">${escapeHtml(account.name)}</option>`).join("");
  const trackingOptions = accounts.filter((account) => isBankAssetAccount(account) && account.balance_tracking_start_date)
    .map((account) => `<option value="${escapeHtml(account.id)}">${escapeHtml(account.name)}</option>`).join("");
  return `<form id="quick-add-form" class="finance-dialog-form">
    <div class="finance-dialog-header"><h2${mobile ? ' tabindex="-1" autofocus' : ""}>Quick Add Transaction</h2></div>
    <p class="statement-upload-note">${demo ? "Sample data only. View entries in Expenses; they disappear when you leave or reload the demo. Do not enter personal information." : "Quick entries are independent of statement imports. Review imports to avoid counting the same transaction twice."}</p>
    <div class="finance-form-grid">
      <label class="form-field"><span>Amount (₹)</span><input name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" required${mobile ? "" : " autofocus"}></label>
      <label class="form-field"><span>Transaction date</span><input name="transaction_date" type="date" value="${localDate()}" required></label>
    </div>
    <button class="secondary-button" type="button" data-quick-next>Next</button>
    <div data-quick-details hidden>
      <div class="finance-form-grid">
        <label class="form-field"><span>Transaction type</span><select name="transaction_type" required><option value="">Choose type</option>${options([["expense","Expense"],["investment","Investment"],["protection","Protection"],["liability","Liability"],["income","Income"]])}</select></label>
        <label class="form-field"><span>Category</span><select name="category" required><option value="">Choose category</option></select></label>
        <label class="form-field" data-quick-subcategory hidden><span>Subcategory (optional)</span><select name="subcategory"><option value="">None</option></select></label>
        <label class="form-field" data-quick-goal hidden><span>Goal</span><select name="goal_id"><option value="">Choose a goal</option>${goalOptions}</select>${goalOptions ? "" : "<small>Add an active goal in Goals first.</small>"}</label>
        ${demo ? "" : `<label class="form-field" data-quick-estimate hidden><span>Broker holding (optional)</span><select name="estimate_holding_id"><option value="">Record without a broker estimate</option></select><small data-quick-estimate-note>Choose a holding linked to the goal. The amount is an estimate until checked against the broker; sync does not reconcile it automatically.</small></label>`}
        <label class="form-field" data-quick-salary hidden><span>Allocate salary to</span><select name="salary_allocation"><option value="next">Next Month</option><option value="current">Current Month</option><option value="custom">Custom Month</option></select></label>
        ${demo ? "" : `<label class="form-field" data-quick-salary-account hidden><span>Salary bank account</span><select name="salary_account_id"><option value="">Choose a bank account</option>${accountOptions}</select><small>${accountOptions ? "This salary will increase the selected balance." : "Add a bank account in Settings first."}</small></label>`}
        ${demo ? "" : `<label class="form-field" data-quick-balance-account hidden><span data-quick-balance-label>Paid from</span><select name="balance_account_id"><option value="">Choose an account</option>${trackingOptions}<option value="untracked">Not a tracked bank account</option></select><small>Set an opening date in Settings before selecting a bank. Untracked payments do not change bank balances.</small></label>`}
        <label class="form-field" data-quick-custom-month hidden><span>Budget month</span><input type="month" name="custom_month"></label>
        <label class="form-field"><span>Notes</span><input name="note" maxlength="500" required></label>
      </div>
    </div>
    <p class="statement-upload-error" role="alert" hidden></p>
    <div class="finance-dialog-actions"><button class="primary-button" type="submit" disabled>Save Transaction</button><button class="secondary-button" type="button" data-quick-cancel>Cancel Entry</button></div>
  </form>`;
}

function openQuickAdd() {
  const { demo, goals, accounts, available } = getQuickAddContext();
  if (!demo && !getAuthenticatedUserId()) return showToast("Sign in to save a quick transaction.");
  if (!demo && !available) return showToast("Quick Add requires the latest database migration.");
  const dialog = document.querySelector("#quick-add-dialog");
  if (!dialog) return;
  const mobile = window.matchMedia("(max-width: 760px)").matches;
  dialog.innerHTML = renderQuickAddForm({ demo, goals, accounts, mobile });
  dialog.showModal();
  if (!mobile) dialog.querySelector('[name="amount"]').focus();
}

function updateFields(form, resetCategory = false) {
  const type = form.elements.transaction_type.value;
  const category = form.elements.category;
  if (resetCategory) category.innerHTML = `<option value="">Choose category</option>${options(quickCategories[type] || [])}`;
  const subs = quickSubcategories[`${type}:${category.value}`] || [];
  const sub = form.elements.subcategory;
  sub.innerHTML = `<option value="">None</option>${options(subs)}`;
  form.querySelector("[data-quick-subcategory]").hidden = !subs.length;
  form.querySelector("[data-quick-goal]").hidden = type !== "investment";
  form.elements.goal_id.required = type === "investment";
  if (type !== "investment") form.elements.goal_id.value = "";
  const estimate = form.querySelector("[data-quick-estimate]");
  if (estimate) {
    const { goals, holdings, estimatesAvailable } = getQuickAddContext();
    const show = type === "investment" && ["mutual_fund", "sip", "stock"].includes(category.value);
    estimate.hidden = !show;
    const select = form.elements.estimate_holding_id;
    const previous = select.value;
    const choices = eligibleBrokerHoldings(form.elements.goal_id.value, category.value, goals, holdings);
    select.innerHTML = `<option value="">Record without a broker estimate</option>${choices.map((holding) =>
      `<option value="${escapeHtml(holding.id)}">${escapeHtml(holding.name)}${holding.symbol ? ` · ${escapeHtml(holding.symbol)}` : ""}</option>`).join("")}`;
    if (choices.some((holding) => holding.id === previous)) select.value = previous;
    select.disabled = !show || !estimatesAvailable;
    estimate.querySelector("[data-quick-estimate-note]").textContent = !estimatesAvailable
      ? "Apply the latest database migration to add broker estimates."
      : choices.length ? "Only select a holding if this purchase is not already in its saved value. The estimate must be checked and removed manually after sync."
        : "Choose a goal with a matching linked broker holding, or record without an estimate.";
  }
  const salary = type === "income" && category.value === "salary";
  form.querySelector("[data-quick-salary]").hidden = !salary;
  const salaryAccount = form.querySelector("[data-quick-salary-account]");
  if (salaryAccount) {
    salaryAccount.hidden = !salary;
    form.elements.salary_account_id.required = salary;
    if (!salary) form.elements.salary_account_id.value = "";
  }
  const balanceAccount = form.querySelector("[data-quick-balance-account]");
  if (balanceAccount) {
    balanceAccount.hidden = !type || salary;
    form.elements.balance_account_id.required = Boolean(type) && !salary;
    balanceAccount.querySelector("[data-quick-balance-label]").textContent = type === "income" ? "Received in" : "Paid from";
    if (!type || salary) form.elements.balance_account_id.value = "";
  }
  form.querySelector("[data-quick-custom-month]").hidden = !salary || form.elements.salary_allocation.value !== "custom";
}

export function initializeQuickAddRoutes() {
  document.addEventListener("click", (event) => {
    if (event.target.closest("[data-quick-add]")) return openQuickAdd();
    const assignEstimate = event.target.closest("[data-assign-investment-estimate]");
    if (assignEstimate && !estimateBusy) {
      const data = getTransactionWorkspaceData();
      const transaction = data?.transactions?.find((item) => item.source === "quick" && item.id === assignEstimate.dataset.assignInvestmentEstimate);
      const dialog = document.querySelector("#quick-investment-estimate-dialog");
      const owner = getAuthenticatedUserId();
      if (!data?.quickInvestmentEstimatesAvailable) return showToast("Investment estimates require the latest database migration.");
      if (!transaction || !dialog || !owner) return showToast("The transaction is no longer available.");
      const choices = eligibleBrokerHoldings(transaction.goal_id, transaction.quick_category, data.goals || [], data.holdings || []);
      if (!choices.length) return showToast("No matching broker holding is linked to this goal.");
      const form = dialog.querySelector("form");
      form.elements.holding_id.innerHTML = `<option value="">Choose a holding</option>${choices.map((holding) =>
        `<option value="${escapeHtml(holding.id)}">${escapeHtml(holding.name)}${holding.symbol ? ` · ${escapeHtml(holding.symbol)}` : ""}</option>`).join("")}`;
      form.querySelector('[role="alert"]').hidden = true;
      estimateAssignment = { id: transaction.id, owner };
      dialog.showModal();
      return;
    }
    if (event.target.closest("[data-cancel-investment-estimate]") && !estimateBusy) {
      document.querySelector("#quick-investment-estimate-dialog")?.close();
      return;
    }
    const resolveEstimate = event.target.closest("[data-resolve-investment-estimate]");
    if (resolveEstimate && !estimateBusy) {
      if (!window.confirm("Remove this estimate? The displayed investment and goal values will decrease. Do this after confirming the purchase is included in the broker's saved values, or if the estimate was incorrect.")) return;
      const owner = getAuthenticatedUserId();
      if (!owner) return showToast("Sign in to update this estimate.");
      estimateBusy = true;
      resolveEstimate.disabled = true;
      resolveQuickInvestmentEstimate(resolveEstimate.dataset.resolveInvestmentEstimate, owner).then(() => {
        if (getAuthenticatedUserId() === owner) {
          document.dispatchEvent(new CustomEvent("financehub:refresh"));
          showToast("Investment estimate removed.");
        }
      }).catch((error) => {
        console.error("Could not remove investment estimate:", error);
        showToast(error.message || "Could not remove the estimate.");
      }).finally(() => { estimateBusy = false; resolveEstimate.disabled = false; });
      return;
    }
    const demoDelete = event.target.closest("[data-demo-quick-delete]");
    if (demoDelete && getQuickAddContext().demo) {
      if (!window.confirm("Delete this sample transaction?")) return;
      try {
        deleteDemoQuickTransaction(demoDelete.dataset.demoQuickDelete);
        document.dispatchEvent(new CustomEvent("financehub:demo-refresh"));
        showToast("Sample transaction deleted.");
      } catch (error) {
        showToast(error.message);
      }
      return;
    }
    const matchButton = event.target.closest("[data-quick-match], [data-quick-unlink]");
    if (matchButton) {
      if (matchButton.closest("[data-income-transaction]") && !isIncomeVisible()) {
        document.querySelector('[data-action="income-privacy"]')?.click();
        return;
      }
      const unlink = matchButton.hasAttribute("data-quick-unlink");
      const message = unlink
        ? "Unlink these entries? Both will count separately until matched again."
        : `${matchButton.dataset.matchDifferences ? `Warning: ${matchButton.dataset.matchDifferences} differ. ` : ""}Are these the same payment? The statement amount and classification will count; the Quick Add entry will no longer count separately.`;
      if (!window.confirm(message)) return;
      const owner = getAuthenticatedUserId();
      const errorElement = matchButton.closest("#quick-match-suggestions")?.querySelector("[data-quick-match-error]");
      if (errorElement) {
        errorElement.textContent = "";
        errorElement.hidden = true;
      }
      matchButton.disabled = true;
      changeQuickStatementLink(unlink ? "unlink" : "link",
        unlink ? matchButton.dataset.quickUnlink : matchButton.dataset.quickMatch,
        matchButton.dataset.statementId, owner).then(() => {
        if (getAuthenticatedUserId() === owner) {
          setQuickMatchFilter(null, null);
          if (!unlink) {
            const statement = getWorkspaceData()?.transactions?.find((row) => row.source !== "quick" && row.id === matchButton.dataset.statementId);
            setTransactionsAccount(statement ? String(statement.account_label || "").trim() || "Unassigned" : null);
            setTransactionTab("all");
          }
          document.dispatchEvent(new CustomEvent("financehub:refresh"));
          showToast(unlink ? "Transactions unlinked." : "Match confirmed.");
        }
      }).catch((error) => {
        console.error("Could not update Quick Add match:", error);
        if (errorElement) {
          errorElement.textContent = error.message || "Could not update the match.";
          errorElement.hidden = false;
        }
        showToast(error.message || "Could not update the match.");
      }).finally(() => { matchButton.disabled = false; });
      return;
    }
    const deleteButton = event.target.closest("[data-quick-delete]");
    if (deleteButton) {
      if (deleteButton.closest("[data-income-transaction]") && !isIncomeVisible()) {
        deleteButton.closest("[data-income-transaction]").querySelector('[data-action="income-privacy"]')?.click();
        return;
      }
      const message = deleteButton.dataset.quickLinked === "true"
        ? "Delete this linked Quick Add entry? Its note, goal and salary budget month will be lost; the statement transaction will remain."
        : deleteButton.hasAttribute("data-quick-suggestion-delete")
          ? "Delete this Quick Add transaction and all its match suggestions? The statement transaction will remain. This cannot be undone."
          : "Delete this quick transaction? This cannot be undone.";
      if (!window.confirm(`${message} Its bank balance adjustment and any pending investment estimate will be reversed. A remaining unmatched statement will not automatically affect the balance. Deletion is blocked if a balance is too low.`)) return;
      const owner = getAuthenticatedUserId();
      const errorElement = deleteButton.closest("#quick-match-suggestions")?.querySelector("[data-quick-match-error]");
      if (errorElement) {
        errorElement.textContent = "";
        errorElement.hidden = true;
      }
      deleteButton.disabled = true;
      deleteQuickTransaction(deleteButton.dataset.quickDelete, owner).then(() => {
        if (getAuthenticatedUserId() === owner) {
          document.dispatchEvent(new CustomEvent("financehub:refresh"));
          showToast("Quick transaction deleted.");
        }
      }).catch((error) => {
        console.error("Could not delete quick transaction:", error);
        if (errorElement) {
          errorElement.textContent = error.message || "Could not delete the quick transaction.";
          errorElement.hidden = false;
        }
        showToast(error.message || "Could not delete the quick transaction.");
      }).finally(() => { deleteButton.disabled = false; });
      return;
    }
    const form = event.target.closest("#quick-add-form");
    if (!form) return;
    if (event.target.closest("[data-quick-cancel]")) {
      form.closest("dialog").close();
    } else if (event.target.closest("[data-quick-next]")) {
      if (!form.elements.amount.reportValidity() || !form.elements.transaction_date.reportValidity()) return;
      form.querySelector("[data-quick-details]").hidden = false;
      form.querySelector('[type="submit"]').disabled = false;
      form.querySelector("[data-quick-next]").hidden = true;
      form.elements.transaction_type.focus();
    }
  });
  document.addEventListener("change", (event) => {
    const form = event.target.closest("#quick-add-form");
    if (!form) return;
    if (event.target.name === "transaction_type") updateFields(form, true);
    if (["category", "salary_allocation", "goal_id"].includes(event.target.name)) updateFields(form);
  });
  document.addEventListener("submit", async (event) => {
    const estimateForm = event.target.closest("#quick-investment-estimate-form");
    if (estimateForm) {
      event.preventDefault();
      if (estimateBusy || !estimateAssignment || !estimateForm.reportValidity()) return;
      if (!window.confirm("Add this amount as an estimate? Only continue if the purchase is not already included in the broker's saved values.")) return;
      const assignment = estimateAssignment;
      const errorElement = estimateForm.querySelector('[role="alert"]');
      const buttons = estimateForm.querySelectorAll("button");
      estimateBusy = true;
      buttons.forEach((button) => { button.disabled = true; });
      errorElement.hidden = true;
      try {
        await setQuickInvestmentEstimate(assignment.id, estimateForm.elements.holding_id.value, assignment.owner);
        estimateForm.closest("dialog").close();
        if (getAuthenticatedUserId() === assignment.owner) {
          document.dispatchEvent(new CustomEvent("financehub:refresh"));
          showToast("Investment estimate added.");
        }
      } catch (error) {
        errorElement.textContent = error.message || "Could not add the estimate.";
        errorElement.hidden = false;
      } finally {
        estimateBusy = false;
        buttons.forEach((button) => { button.disabled = false; });
      }
      return;
    }
    const form = event.target.closest("#quick-add-form");
    if (!form) return;
    event.preventDefault();
    const owner = getAuthenticatedUserId();
    const demo = getQuickAddContext().demo;
    const errorElement = form.querySelector('[role="alert"]');
    const save = form.querySelector('[type="submit"]');
    const cancel = form.querySelector("[data-quick-cancel]");
    const fields = form.elements;
    save.disabled = true;
    cancel.disabled = true;
    form.dataset.saving = "true";
    errorElement.hidden = true;
    try {
      const salary = fields.transaction_type.value === "income" && fields.category.value === "salary";
      const budgetMonth = !salary ? "" : fields.salary_allocation.value === "current" ? fields.transaction_date.value.slice(0, 7)
        : fields.salary_allocation.value === "custom" ? fields.custom_month.value : nextBudgetMonth(fields.transaction_date.value);
      const input = {
        amount: fields.amount.value, transaction_date: fields.transaction_date.value,
        transaction_type: fields.transaction_type.value, category: fields.category.value,
        subcategory: fields.subcategory.value, goal_id: fields.goal_id.value,
        note: fields.note.value, budget_month: budgetMonth,
        salary_account_id: salary && !demo ? fields.salary_account_id.value : null,
        balance_account_id: !demo && !salary && fields.balance_account_id.value !== "untracked"
          ? fields.balance_account_id.value : null,
        estimate_holding_id: !demo && fields.transaction_type.value === "investment"
          ? fields.estimate_holding_id.value || null : null
      };
      if (demo) saveDemoQuickTransaction(input);
      else {
        if (!owner) throw new Error("Sign in to save a quick transaction.");
        await saveQuickTransaction(input, owner);
      }
      form.closest("dialog").close();
      if (demo && getQuickAddContext().demo) {
        document.dispatchEvent(new CustomEvent("financehub:demo-refresh"));
        showToast("Sample transaction saved. View it in Expenses.");
      } else if (!demo && getAuthenticatedUserId() === owner) {
        const activePage = getActivePage();
        if (activePage === "expenses" && !salary && !input.balance_account_id && !input.estimate_holding_id) {
          document.dispatchEvent(new CustomEvent("financehub:transactions-refresh"));
        } else {
          document.dispatchEvent(new CustomEvent("financehub:refresh"));
        }
        showToast("Transaction saved.");
      }
    } catch (error) {
      errorElement.textContent = error.message || "Could not save the transaction.";
      errorElement.hidden = false;
    } finally {
      save.disabled = false;
      cancel.disabled = false;
      delete form.dataset.saving;
    }
  });
  document.addEventListener("cancel", (event) => {
    if (event.target.id === "quick-investment-estimate-dialog" && estimateBusy) event.preventDefault();
    if (event.target.id === "quick-add-dialog" && event.target.querySelector("#quick-add-form")?.dataset.saving === "true") {
      event.preventDefault();
    }
  }, true);
}
