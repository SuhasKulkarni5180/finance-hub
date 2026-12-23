import { escapeHtml, money, preciseMoney } from "../components/finance-ui.js";
import { expenseCategories, protectionCategories } from "../models/finance.js";
import { billSplitChoice } from "../models/credit-bill-split.js";
import { isInvestmentLinkedToArchivedGoal } from "../models/goals.js";

function liabilityOptions(data) {
  if (data.liabilityPaymentsAvailable === false) {
    return { items: [], notice: "EMI allocations require the latest database migration." };
  }
  if (!Array.isArray(data.liabilities)) {
    return { items: [], notice: "Liabilities could not be loaded. Reload the workspace before splitting an EMI." };
  }
  if (!data.liabilities.length) {
    return { items: [], notice: "To include an EMI, first add its liability in Liabilities, then reopen Split." };
  }
  return {
    items: data.liabilities.map((item) => [`emi:${item.id}`, item.name]),
    notice: "For an EMI, choose its existing liability under EMI in the category list. Saving updates its estimated outstanding principal."
  };
}

function splitOptions(data, selected) {
  const liabilities = liabilityOptions(data);
  const investmentItems = (items, prefix, kind) => items.map((item) => {
    const value = `${prefix}:${item.id}`;
    const archived = isInvestmentLinkedToArchivedGoal(`${kind}:${item.id}`, data.goals || []);
    return [value, item.name, archived];
  }).filter(([value, , archived]) => !archived || value === selected);
  const groups = [
    ["Expense", expenseCategories.filter(({ value }) => value !== "ignore").map(({ value, label }) => [`expense:${value}`, label])],
    ["EMI · existing liability", liabilities.items, "No liability available"],
    ["Investment · bank deposits", investmentItems((data.accounts || [])
      .filter((item) => item.balance_type === "asset" && ["savings_account", "rd", "fd"].includes(item.account_type)),
    "investment_account", "account")],
    ["Investment · holdings", investmentItems((data.holdings || [])
      .filter((item) => ["mutual_fund", "equity"].includes(item.holding_type)),
    "investment_holding", "holding")],
    ["Investment · retirement", data.investmentRetirementAvailable === true
      ? investmentItems(data.retirementAccounts || [], "investment_retirement", "retirement") : []],
    ["Protection", protectionCategories.map(({ value, label }) => [`protection:${value}`, label])],
    ["Other", [["irrelevant:ignore", "Irrelevant"]]]
  ];
  return `<option value="">Choose a category or linked account</option>${groups.filter(([, items, empty]) => items.length || empty).map(([label, items, empty]) => (
    `<optgroup label="${escapeHtml(label)}">${items.length ? items.map(([value, name, archived]) => (
      `<option value="${escapeHtml(value)}"${value === selected ? " selected" : ""}${archived ? " disabled" : ""}>${escapeHtml(name)}${archived ? " · Archived Goal" : ""}</option>`
    )).join("") : `<option disabled>${escapeHtml(empty)}</option>`}</optgroup>`
  )).join("")}`;
}

export function renderBillSplitRow(data, allocation = {}) {
  return `<div class="bill-split-row" data-bill-split-row>
    <label class="form-field"><span>Amount</span><input name="amount" type="number" min="0.01" step="0.01" required value="${escapeHtml(allocation.amount ?? "")}"></label>
    <label class="form-field"><span>Category / linked account</span><select name="choice" required>${splitOptions(data, billSplitChoice(allocation))}</select></label>
    <button class="link-button" type="button" data-bill-split-remove-row>Remove</button>
  </div>`;
}

export function renderBillSplitDialog(payment, allocations, data) {
  const rows = allocations.length ? allocations : [{}];
  return `<dialog class="finance-dialog" id="bill-split-dialog">
    <form class="finance-dialog-form" id="bill-split-form">
      <header class="finance-dialog-header"><div><p class="eyebrow">Credit-card bill payment</p><h2>Split ${escapeHtml(money(Number(payment.amount)))}</h2></div></header>
      <p class="subheading">Allocate at least ${escapeHtml(money(payment.amount))} in whole rupees, or the exact bank debit of ${escapeHtml(preciseMoney(payment.amount))}. Irrelevant allocations count toward the split but are excluded from financial totals. Other allocations above the debit increase recorded outflow. Saving marks the original Irrelevant and reverses any previous linked balance effect; allocations use the payment date. Don't also record the same card purchases separately.</p>
      <p class="statement-upload-note">${escapeHtml(liabilityOptions(data).notice)}</p>
      <div data-bill-split-rows>${rows.map((row) => renderBillSplitRow(data, row)).join("")}</div>
      <button class="secondary-button" type="button" data-bill-split-add>Add allocation</button>
      <p class="finance-dialog-error" role="alert" hidden></p>
      <footer class="finance-dialog-footer">
        ${allocations.length ? '<button class="danger-button" type="button" data-bill-split-clear>Remove split</button>' : ""}
        <button class="secondary-button" type="button" data-bill-split-cancel>Cancel</button>
        <button class="primary-button" type="submit">Save split</button>
      </footer>
    </form>
  </dialog>`;
}
