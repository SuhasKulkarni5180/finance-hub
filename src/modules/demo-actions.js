import { dataTable, escapeHtml, money } from "../components/finance-ui.js";
import { parseCsvStatement } from "../lib/statement-parser.js";
import { parseEpfPassbookText } from "../lib/epf-passbook.js";
import { isCreditBill, markCreditBillForImport, validateBillSplit } from "../models/credit-bill-split.js";
import { calculateSalaryReserve, expenseCategories, incomeCategories, protectionCategories, summarizeTransactions } from "../models/finance.js";
import { asQuickTransaction, buildQuickTransaction, localDate } from "../models/quick-transaction.js";
import { applyLinkedSalaryBudget, suggestQuickStatementMatches } from "../models/quick-statement-matching.js";

const sampleStatement = [
  "Date,Description,Withdrawal,Deposit",
  "01/12/2026,Sample groceries,500,",
  "02/12/2026,Sample CC BillPay,9030,",
  "03/12/2026,Sample salary,,60000"
].join("\n");

function initialState() {
  return { transactions: [], allocations: [], loan: null, goal: null, deposits: null, policy: null, epf: null, broker: false, nextQuickId: 1 };
}

const sampleRecords = {
  loan: { name: "Sample phone loan", outstanding: 32000, emi: 2030, interest: 0 },
  goal: { name: "Sample home goal", target: 1000000 },
  deposits: { rd: 100000, fd: 200000 },
  policy: { name: "Sample health policy", coverage: 500000, premium: 12000 },
  epf: { name: "Sample EPF", balance: 500000, monthly: 10000 }
};

const recordFields = {
  loan: [["name", "Loan name", "text"], ["outstanding", "Opening outstanding principal (₹)", "number"], ["emi", "Monthly EMI (₹)", "number"], ["interest", "Annual interest (%)", "number"]],
  goal: [["name", "Goal name", "text"], ["target", "Target amount (₹)", "number"]],
  deposits: [["rd", "Recurring deposit opening balance (₹)", "number"], ["fd", "Fixed deposit opening balance (₹)", "number"]],
  policy: [["name", "Policy name", "text"], ["coverage", "Coverage (₹)", "number"], ["premium", "Annual premium (₹)", "number"]],
  epf: [["name", "Account name", "text"], ["balance", "Balance (₹)", "number"], ["monthly", "Monthly contribution (₹)", "number"]]
};

let state = initialState();

export function resetDemoActions() {
  state = initialState();
}

export function getDemoActionsState() {
  return structuredClone(state);
}

export function applyDemoAction(action) {
  if (action === "reset") {
    resetDemoActions();
    return "Sample actions reset.";
  }
  if (action === "statement") {
    if (state.transactions.some((item) => item.source !== "quick")) throw new Error("The sample statement is already loaded. Remove it to try again.");
    state.transactions.push(...parseCsvStatement(sampleStatement).transactions.map((row, index) => {
      markCreditBillForImport(row);
      return { ...row, id: `sample-${index}`, account_label: "Sample bank" };
    }));
    return "Sample statement loaded for this demo session.";
  }
  if (action === "clear-split") {
    if (!state.allocations.length) throw new Error("There is no sample split to remove.");
    state.allocations = [];
    return "Sample split removed.";
  }
  if (action === "clear-statement") {
    if (!state.transactions.some((item) => item.source !== "quick")) throw new Error("There is no sample statement to remove.");
    state.transactions = state.transactions.filter((item) => item.source === "quick");
    for (const transaction of state.transactions) transaction.statement_transaction_id = null;
    state.allocations = [];
    return "Sample statement and its split removed.";
  }
  if (action === "broker-sync") {
    if (state.broker) throw new Error("Sample broker holdings are already shown.");
    state.broker = true;
    return "Sample holdings shown. No broker was contacted.";
  }
  if (action === "broker-remove") {
    if (!state.broker) throw new Error("There are no sample broker holdings to remove.");
    state.broker = false;
    return "Sample broker holdings removed.";
  }
  if (action.startsWith("remove-")) {
    const kind = action.slice("remove-".length);
    if (!Object.hasOwn(sampleRecords, kind) || !state[kind]) throw new Error("Sample record not found.");
    if (kind === "goal" && state.deposits) throw new Error("Remove the linked sample deposits first.");
    if (kind === "goal" && state.transactions.some((item) => item.source === "quick" && item.goal_id === "sample-goal")) throw new Error("Remove the linked sample quick entries first.");
    if (kind === "loan" && (state.allocations.some((item) => item.kind === "emi") || state.transactions.some((item) => item.liability_id === "sample-phone"))) throw new Error("Remove the sample loan classifications and bill split first.");
    if (kind === "deposits" && (state.allocations.some((item) => item.kind === "investment_account") || state.transactions.some((item) => ["sample-rd", "sample-fd"].includes(item.investment_account_id)))) throw new Error("Remove the sample investment classifications and bill split first.");
    state[kind] = null;
    return "Sample record removed.";
  }
  const actions = {
    loan: ["loan", "Sample phone loan added."],
    goal: ["goal", "Sample home goal added."],
    deposits: ["deposits", "Sample RD and FD linked to the sample home goal."],
    policy: ["policy", "Sample insurance policy added."],
    epf: ["epf", "Sample EPF account added."]
  };
  const entry = actions[action];
  if (!entry) throw new Error("Unknown sample action.");
  if (state[entry[0]]) throw new Error("That sample is already added. Reset to try again.");
  if (action === "deposits" && !state.goal) throw new Error("Add the sample home goal first.");
  state[entry[0]] = { ...sampleRecords[entry[0]] };
  return entry[1];
}

export function saveDemoQuickTransaction(input) {
  const record = buildQuickTransaction(input);
  if (record.goal_id && (!state.goal || record.goal_id !== "sample-goal")) throw new Error("Choose an available sample goal.");
  state.transactions.push(asQuickTransaction({ ...record, id: `sample-quick-${state.nextQuickId++}` }));
}

export function deleteDemoQuickTransaction(id) {
  const index = state.transactions.findIndex((item) => item.source === "quick" && item.id === id);
  if (index < 0) throw new Error("Sample transaction not found.");
  state.transactions.splice(index, 1);
}

export function updateDemoQuickMatch(quickId, statementId, unlink = false) {
  const quick = state.transactions.find((item) => item.source === "quick" && item.id === quickId);
  if (!quick) throw new Error("Sample quick entry not found.");
  if (unlink) {
    if (!quick.statement_transaction_id || quick.statement_transaction_id !== statementId) throw new Error("Sample match not found.");
    quick.statement_transaction_id = null;
    return;
  }
  const match = suggestQuickStatementMatches(state.transactions)
    .find((item) => item.quick.id === quickId && item.transaction.id === statementId && !isCreditBill(item.transaction));
  if (!match) throw new Error("These sample transactions are no longer available to match.");
  quick.statement_transaction_id = statementId;
}

export function updateDemoClassification(id, choice) {
  const transaction = state.transactions.find((item) => item.id === id && item.source !== "quick");
  if (!transaction || isCreditBill(transaction)) throw new Error("Sample transaction cannot be classified here.");
  if (state.transactions.some((item) => item.source === "quick" && item.statement_transaction_id === id)) {
    throw new Error("Unlink the sample Quick Add match before changing its classification.");
  }
  const [kind, target] = String(choice).split(":");
  const allowed = new Set(transaction.direction === "credit" ? [
    ...incomeCategories.map((item) => `income:${item.value}`),
    "income:irrelevant"
  ] : [
    ...expenseCategories.map((item) => `expense:${item.value}`),
    ...protectionCategories.map((item) => `protection:${item.value}`),
    ...(state.loan ? ["emi:sample-phone"] : []),
    ...(state.deposits ? ["investment_account:sample-rd", "investment_account:sample-fd"] : [])
  ]);
  if (!allowed.has(choice)) throw new Error("Choose an available category or sample account.");
  transaction.category = kind === "expense" ? target : kind === "income" && target === "irrelevant" ? "ignore" : null;
  transaction.transaction_classification = kind === "expense" ? (target === "ignore" ? "irrelevant" : "expense")
    : kind === "income" ? (target === "irrelevant" ? "irrelevant" : "income") : null;
  transaction.income_category = kind === "income" && target !== "irrelevant" ? target : null;
  transaction.protection_category = kind === "protection" ? target : null;
  transaction.liability_id = kind === "emi" ? target : null;
  transaction.investment_account_id = kind === "investment_account" ? target : null;
}

export function updateDemoRecord(kind, values) {
  if (!Object.hasOwn(recordFields, kind) || !state[kind]) throw new Error("Sample record not found.");
  const updated = {};
  for (const [name, label, type] of recordFields[kind]) {
    const text = String(values[name] ?? "").trim();
    if (type === "text") {
      if (!text || text.length > 100) throw new Error(`${label} must contain 1 to 100 characters.`);
      updated[name] = text;
    } else {
      const value = Number(text);
      if (!text || !Number.isFinite(value) || value < 0 || (name === "target" && value === 0) || (name === "interest" && value > 100)) {
        throw new Error(`Enter a valid ${label.toLowerCase()}.`);
      }
      updated[name] = value;
    }
  }
  state[kind] = updated;
}

export function renderDemoRecordForm(kind) {
  if (!Object.hasOwn(recordFields, kind) || !state[kind]) throw new Error("Sample record not found.");
  const fields = recordFields[kind].map(([name, label, type]) =>
    `<label class="form-field"><span>${escapeHtml(label)}</span><input name="${name}" type="${type}" ${type === "number" ? 'min="0" step="0.01"' : 'maxlength="100"'} required value="${escapeHtml(state[kind][name])}"></label>`).join("");
  return `<form id="demo-record-form" class="finance-dialog-form" data-kind="${escapeHtml(kind)}">
    <div class="finance-dialog-header"><h2>Edit sample record</h2></div>
    <p class="subheading">Sample data only. Do not enter personal financial information.</p>
    <div class="finance-form-grid">${fields}</div>
    <p class="finance-dialog-error" role="alert" hidden></p>
    <div class="finance-dialog-footer"><button class="secondary-button" type="button" data-demo-record-close>Cancel</button><button class="primary-button" type="submit">Save sample changes</button></div>
  </form>`;
}

export function renderDemoPassbookForm() {
  if (!state.epf) throw new Error("Add the sample EPF account first.");
  const result = parseEpfPassbookText("Closing Balance: 31/03/2026 5,50,000");
  if (!result) throw new Error("The sample passbook could not be read.");
  return `<form id="demo-passbook-form" class="finance-dialog-form">
    <div class="finance-dialog-header"><h2>Review sample EPF passbook</h2></div>
    <p class="subheading">This is built-in sample text, not an uploaded file. Check the suggested balance before saving.</p>
    <label class="form-field"><span>Closing EPF balance (₹)</span><input name="balance" type="number" min="0" step="0.01" value="${escapeHtml(result.balance)}" required></label>
    <p class="finance-dialog-error" role="alert" hidden></p>
    <div class="finance-dialog-footer"><button class="secondary-button" type="button" data-demo-record-close>Cancel</button><button class="primary-button" type="submit">Update sample EPF</button></div>
  </form>`;
}

export function updateDemoPassbook(balance) {
  if (!state.epf) throw new Error("Add the sample EPF account first.");
  updateDemoRecord("epf", { ...state.epf, balance });
}

export function saveDemoSplit(allocations) {
  const bill = state.transactions.find(isCreditBill);
  if (!bill) throw new Error("Load the sample statement first.");
  const allowed = new Set([
    ...expenseCategories.filter((item) => item.value !== "ignore").map((item) => `expense:${item.value}`),
    "irrelevant:ignore",
    ...protectionCategories.map((item) => `protection:${item.value}`),
    ...(state.loan ? ["emi:sample-phone"] : []),
    ...(state.deposits ? ["investment_account:sample-rd", "investment_account:sample-fd"] : [])
  ]);
  for (const allocation of allocations) {
    if (!allowed.has(`${allocation.kind}:${allocation.target}`)) throw new Error("Choose an available category or sample account.");
  }
  validateBillSplit(bill.amount, allocations);
  state.allocations = allocations.map((allocation) => ({ ...allocation, amount: Number(allocation.amount) }));
}

function actionButton(action, label) {
  return `<button class="secondary-button" type="button" data-demo-action="${action}">${label}</button>`;
}

function splitChoices(selected = "", includeIrrelevant = false) {
  const groups = [
    ["Expense", expenseCategories.filter((item) => includeIrrelevant || item.value !== "ignore").map((item) => [`expense:${item.value}`, item.value === "ignore" ? "Irrelevant" : item.label])],
    ["Protection", protectionCategories.map((item) => [`protection:${item.value}`, item.label])],
    ["EMI", state.loan ? [["emi:sample-phone", state.loan.name]] : []],
    ["Investment", state.deposits ? [["investment_account:sample-rd", "Sample RD"], ["investment_account:sample-fd", "Sample FD"]] : []],
    ...(!includeIrrelevant ? [["Other", [["irrelevant:ignore", "Irrelevant"]]]] : [])
  ];
  return `<option value="">Choose category</option>${groups.filter(([, items]) => items.length).map(([label, items]) =>
    `<optgroup label="${escapeHtml(label)}">${items.map(([value, name]) =>
      `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(name)}</option>`).join("")}</optgroup>`).join("")}`;
}

export function renderDemoSplitRow(allocation = {}) {
  const selected = allocation.kind ? `${allocation.kind}:${allocation.target}` : "";
  return `<div class="bill-split-row" data-demo-split-row>
    <label class="form-field"><span>Amount</span><input name="amount" type="number" min="0.01" step="0.01" required value="${escapeHtml(allocation.amount ?? "")}"></label>
    <label class="form-field"><span>Category / sample account</span><select name="choice" required>${splitChoices(selected)}</select></label>
    <button class="link-button" type="button" data-demo-split-remove>Remove</button>
  </div>`;
}

function allocationLabel(allocation) {
  if (allocation.kind === "irrelevant") return "Irrelevant";
  const lists = {
    expense: expenseCategories, protection: protectionCategories,
    emi: [{ value: "sample-phone", label: `${state.loan?.name || "Sample phone loan"} EMI` }],
    investment_account: [{ value: "sample-rd", label: "Sample RD" }, { value: "sample-fd", label: "Sample FD" }]
  };
  return lists[allocation.kind]?.find((item) => item.value === allocation.target)?.label || allocation.target;
}

function expensesActions() {
  const rows = state.transactions.map((transaction) => {
    const bill = isCreditBill(transaction);
    const choice = transaction.direction === "credit" ? `income:${transaction.category === "ignore" ? "irrelevant" : transaction.income_category || ""}`
      : transaction.protection_category ? `protection:${transaction.protection_category}`
      : transaction.liability_id ? `emi:${transaction.liability_id}`
        : transaction.investment_account_id ? `investment_account:${transaction.investment_account_id}`
          : `expense:${transaction.category || ""}`;
    const incomeChoices = `<option value="">Choose income source</option>${incomeCategories.map((item) => `<option value="income:${escapeHtml(item.value)}" ${choice === `income:${item.value}` ? "selected" : ""}>${escapeHtml(item.label)}</option>`).join("")}<option value="income:irrelevant" ${choice === "income:irrelevant" ? "selected" : ""}>Irrelevant</option>`;
    const classification = transaction.source === "quick" ? escapeHtml(`Quick Add · ${transaction.transaction_type}${transaction.statement_transaction_id ? " · matched" : ""}`)
      : bill && state.allocations.length ? "Irrelevant (split)" : bill ? "Irrelevant · split later" : `<select aria-label="Sample transaction classification" data-demo-category="${escapeHtml(transaction.id)}">${transaction.direction === "credit" ? incomeChoices : splitChoices(choice, true)}</select>`;
    const action = bill ? '<button class="link-button" type="button" data-demo-split-open>Split</button>'
      : transaction.source === "quick" ? `${transaction.statement_transaction_id ? `<button class="link-button" type="button" data-demo-unlink="${escapeHtml(transaction.id)}" data-statement-id="${escapeHtml(transaction.statement_transaction_id)}">Unlink</button> ` : ""}<button class="link-button" type="button" data-demo-quick-delete="${escapeHtml(transaction.id)}">Delete sample</button>` : "";
    return `<tr><td>${escapeHtml(transaction.transaction_date)}</td><td>${escapeHtml(transaction.description)}</td><td>${classification}</td><td>${money(transaction.amount)}</td><td>${action}</td></tr>`;
  });
  const breakdown = state.allocations.length
    ? `<h3>Sample split breakdown</h3><ul>${state.allocations.map((item) => `<li>${escapeHtml(allocationLabel(item))}: ${money(item.amount)}</li>`).join("")}</ul>` : "";
  const matches = suggestQuickStatementMatches(state.transactions).filter(({ transaction }) => !isCreditBill(transaction));
  const suggestions = matches.length ? `<h3>Possible sample Quick Add matches</h3><p>Confirm only if these are the same transaction. A matched pair counts once.</p><ul>${matches.map(({ quick, transaction }) => `<li>${escapeHtml(quick.description)} · ${money(quick.amount)} · ${escapeHtml(quick.transaction_date)} / ${escapeHtml(transaction.description)} <button class="link-button" type="button" data-demo-match="${escapeHtml(quick.id)}" data-statement-id="${escapeHtml(transaction.id)}">Match</button></li>`).join("")}</ul>` : "";
  return `${state.transactions.some((item) => item.source !== "quick") ? actionButton("clear-statement", "Remove sample statement") : actionButton("statement", "Load sample statement")}
    ${dataTable(["DATE", "DESCRIPTION", "CLASSIFICATION", "AMOUNT", "ACTION"], rows, "Load the built-in sample statement to try a split.")}
    ${suggestions}${breakdown}${state.allocations.length ? actionButton("clear-split", "Remove sample split") : ""}<p class="statement-upload-note">Add a sample loan in Liabilities to choose an EMI, or sample deposits in Investments to allocate to an RD or FD.</p>`;
}

function allocationTotal(kind, target) {
  const field = kind === "emi" ? "liability_id" : kind === "investment_account" ? "investment_account_id" : null;
  const classifiedTotal = field ? state.transactions
    .filter((item) => item.source !== "quick" && item[field] && (!target || item[field] === target))
    .reduce((sum, item) => sum + Number(item.amount), 0) : 0;
  return classifiedTotal + state.allocations
    .filter((item) => item.kind === kind && (!target || item.target === target))
    .reduce((sum, item) => sum + item.amount, 0);
}

function sampleCashflow() {
  const bill = state.transactions.find(isCreditBill);
  const allocations = state.allocations.map((item) => ({
    transaction_date: bill.transaction_date,
    direction: "debit",
    amount: item.amount,
    category: item.kind === "expense" ? item.target : item.kind === "irrelevant" ? "ignore" : null,
    liability_id: item.kind === "emi" ? item.target : null,
    investment_account_id: item.kind === "investment_account" ? item.target : null,
    protection_category: item.kind === "protection" ? item.target : null
  }));
  const transactions = applyLinkedSalaryBudget(state.transactions, state.transactions.filter((item) => item.source === "quick"));
  return [...transactions.map((item) => item.id === bill?.id && state.allocations.length
    ? { ...item, category: "ignore" } : item), ...allocations];
}

export function renderDemoActions(page) {
  const phonePaid = allocationTotal("emi", "sample-phone");
  const interest = state.loan ? Math.round(state.loan.outstanding * state.loan.interest / 12) / 100 : 0;
  const principalRepaid = state.loan ? Math.min(state.loan.outstanding, Math.max(0,
    (state.loan.emi > 0 ? Math.min(phonePaid, state.loan.emi) : phonePaid) - interest)) : 0;
  const rdValue = (state.deposits?.rd || 0) + allocationTotal("investment_account", "sample-rd");
  const fdValue = (state.deposits?.fd || 0) + allocationTotal("investment_account", "sample-fd");
  const cashflow = sampleCashflow();
  const totals = summarizeTransactions(cashflow);
  const today = localDate();
  const reserve = calculateSalaryReserve(cashflow, today.slice(0, 7), today);
  const assets = (state.deposits ? rdValue + fdValue : 0) + (state.epf?.balance || 0) + (state.broker ? 50000 : 0);
  const debt = state.loan ? state.loan.outstanding - principalRepaid : 0;
  const financialSummary = `<p>Sample assets: ${money(assets)} · Sample debt: ${money(debt)} · Sample net worth: ${money(assets - debt)}</p>
    <p>Sample income: ${money(totals.income)}</p>
    <p>Sample expenses: ${money(totals.expenses)} · EMI: ${money(totals.loanPayments)} · Investments: ${money(totals.investmentContributions)} · Protection: ${money(totals.protectionPremiums)}</p>
    ${reserve ? `<p>Sample salary reserve: ${escapeHtml(reserve.status)}; ${money(reserve.remaining)} before reaching the reserve.</p>` : ""}`;
  const recordActions = (kind, addLabel) => state[kind]
    ? `<button class="link-button" type="button" data-demo-record-edit="${kind}">Edit sample</button> ${actionButton(`remove-${kind}`, "Remove sample")}`
    : actionButton(kind, addLabel);
  const summaries = {
    overview: `<p>Try actions on Expenses, Liabilities, Goals, Investments, Protection and Retirement. Results stay in this action lab.</p>${financialSummary}${actionButton("reset", "Reset sample actions")}`,
    expenses: `${expensesActions()}${financialSummary}`,
    liabilities: `${recordActions("loan", "Add sample phone loan")}<p>${state.loan ? `${escapeHtml(state.loan.name)}: ${money(debt)} estimated outstanding, ${escapeHtml(state.loan.interest)}% interest, ${money(state.loan.emi)} monthly EMI.` : "No loan added in the action lab."}</p>`,
    goals: `${recordActions("goal", "Add sample home goal")}<p>${state.goal ? `${escapeHtml(state.goal.name)}: ${money(state.goal.target)} target${state.deposits ? `; sample RD and FD linked for ${money(rdValue + fdValue)}.` : "."}` : "No goal added in the action lab."}</p>`,
    investments: `${recordActions("deposits", "Add sample RD and FD")}<p>${state.deposits ? `Sample RD ${money(rdValue)} and sample FD ${money(fdValue)} are linked to ${escapeHtml(state.goal.name)}.` : "Add the sample home goal in Financial Goals, then link the deposits here."}</p>
      ${state.broker ? `${actionButton("broker-remove", "Remove sample broker holdings")}<p>Simulated broker holding: ${money(50000)}. No broker is connected.</p>` : `${actionButton("broker-sync", "Simulate broker sync")}<p>This uses built-in figures and never connects to a broker.</p>`}`,
    protection: `${recordActions("policy", "Add sample health policy")}<p>${state.policy ? `${escapeHtml(state.policy.name)}: ${money(state.policy.coverage)} coverage, ${money(state.policy.premium)} annual premium.` : "No policy added in the action lab."}</p>`,
    retirement: `${recordActions("epf", "Add sample EPF account")} ${state.epf ? '<button class="secondary-button" type="button" data-demo-passbook-open>Review sample passbook</button>' : ""}<p>${state.epf ? `${escapeHtml(state.epf.name)}: ${money(state.epf.balance)} balance and ${money(state.epf.monthly)} monthly contribution.` : "No EPF account added in the action lab."}</p>`,
    insights: `<p>Action lab: ${state.transactions.filter((item) => item.source !== "quick").length} imported sample transactions, ${state.transactions.filter((item) => item.source === "quick").length} quick entries, ${state.allocations.length} bill allocations, ${Number(Boolean(state.goal))} goal, and ${state.deposits ? 2 : 0} deposits.</p>${financialSummary}`
  };
  if (!summaries[page]) return "";
  return `<section class="card demo-action-lab" aria-label="Sample action lab">
    <h2>Try sample actions</h2>
    <p class="subheading">Practice with sample values only; do not enter personal information. Results stay in this action lab, are separate from the sample figures below, and disappear when you exit or reload. Real uploads, payments and broker connections are unavailable.</p>
    ${summaries[page]}
  </section>`;
}
