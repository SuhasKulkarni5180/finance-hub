import { dataTable, escapeHtml, metricCard, metricGrid, money, pageHeading, sectionTitle } from "../components/finance-ui.js";

export const liabilityCategories = [
  // 🏠 Secured Loans
  { value: "home_loan", label: "🏠 Home Loan", category: "Secured Loans", examples: "Home purchase, construction" },
  { value: "vehicle_loan", label: "🏠 Vehicle Loan", category: "Secured Loans", examples: "Car loan, two-wheeler loan" },
  { value: "gold_loan", label: "🏠 Gold Loan", category: "Secured Loans", examples: "Loan against gold" },
  { value: "loan_against_property", label: "🏠 Loan Against Property", category: "Secured Loans", examples: "Mortgage-backed borrowing" },
  { value: "loan_against_investments", label: "🏠 Loan Against Investments", category: "Secured Loans", examples: "Loan against FD, mutual funds, securities" },
  
  // 💳 Unsecured Loans
  { value: "personal_loan", label: "💳 Personal Loan", category: "Unsecured Loans", examples: "Bank personal loan" },
  { value: "education_loan", label: "💳 Education Loan", category: "Unsecured Loans", examples: "Student loan" },
  { value: "consumer_durable_loan", label: "💳 Consumer Durable Loan", category: "Unsecured Loans", examples: "Electronics, appliances" },
  { value: "bnpl", label: "💳 Buy Now Pay Later", category: "Unsecured Loans", examples: "BNPL purchases" },
  
  // 💰 Revolving Credit
  { value: "credit_card_outstanding", label: "💰 Credit Card Outstanding", category: "Revolving Credit", examples: "Unpaid credit card bills" },
  { value: "credit_card_emi", label: "💰 Credit Card EMI", category: "Revolving Credit", examples: "Purchases converted into EMIs" },
  { value: "overdraft", label: "💰 Overdraft", category: "Revolving Credit", examples: "Negative bank balance or overdraft usage" },
  { value: "line_of_credit", label: "💰 Line of Credit", category: "Revolving Credit", examples: "Borrowed amount from an approved credit limit" },
  
  // 👥 Personal Borrowings
  { value: "family_friends_loan", label: "👥 Family & Friends", category: "Personal Borrowings", examples: "Money borrowed from individuals" },
  { value: "employer_advance", label: "👥 Employer Advance", category: "Personal Borrowings", examples: "Salary advance requiring repayment" },
  
  // 📋 Other Payables
  { value: "unpaid_bills", label: "📋 Unpaid Bills", category: "Other Payables", examples: "Outstanding utility or service bills" },
  { value: "taxes_payable", label: "📋 Taxes Payable", category: "Other Payables", examples: "Outstanding tax obligations" },
  { value: "other_dues", label: "📋 Other Dues", category: "Other Payables", examples: "Any other amount legally owed" }
];

export function getLiabilityCategoryGroup(value) {
  return liabilityCategories.find(cat => cat.value === value)?.category || "Other";
}

export function getLiabilityCategoryLabel(value) {
  return liabilityCategories.find(cat => cat.value === value)?.label || value;
}

export function getLiabilityCategoryExamples(value) {
  return liabilityCategories.find(cat => cat.value === value)?.examples || "";
}

export function getLiabilityCategoriesByGroup() {
  const grouped = {};
  liabilityCategories.forEach(cat => {
    if (!grouped[cat.category]) grouped[cat.category] = [];
    grouped[cat.category].push(cat);
  });
  return grouped;
}

const initialDemoLiabilities = [
  { id: "demo-home-loan", category: "home_loan", name: "Home loan", original_loan_amount: 4500000, outstanding_principal: 3125000, emi_amount: 42500, interest_rate: 8.5, remaining_tenure_months: 128, next_due_date: "2027-01-05" },
  { id: "demo-phone-emi", category: "credit_card_emi", name: "Credit Card EMI", original_loan_amount: 96000, outstanding_principal: 32000, emi_amount: 8000, interest_rate: 0, remaining_tenure_months: 4, next_due_date: "2027-01-12" }
];

let demoLiabilities = structuredClone(initialDemoLiabilities);
let nextDemoLiabilityId = 1;
let liabilityCache = new Map();

export function resetDemoLiabilities() {
  demoLiabilities = structuredClone(initialDemoLiabilities);
  nextDemoLiabilityId = 1;
  liabilityCache = new Map();
}

export function saveDemoLiability(id, record) {
  if (id) {
    const index = demoLiabilities.findIndex((item) => item.id === id);
    if (index < 0) throw new Error("Sample liability not found.");
    demoLiabilities[index] = { ...demoLiabilities[index], ...record };
  } else {
    demoLiabilities.push({ ...record, id: `demo-created-liability-${nextDemoLiabilityId++}` });
  }
}

export function deleteDemoLiability(id) {
  const index = demoLiabilities.findIndex((item) => item.id === id);
  if (index < 0) throw new Error("Sample liability not found.");
  demoLiabilities.splice(index, 1);
}

export function getLiability(id) {
  return liabilityCache.get(id) || null;
}

function categoryName(value) {
  return liabilityCategories.find((category) => category.value === value)?.label || value;
}

function renderLiabilityRows(liabilities) {
  const rows = liabilities.map((liability) => `<tr>
    <td><strong>${escapeHtml(liability.name)}</strong><span class="table-secondary">${escapeHtml(categoryName(liability.category))}</span></td>
    <td>${money(liability.original_loan_amount)}</td>
    <td class="negative-text">${money(liability.outstanding_principal)}</td>
    <td>${money(liability.emi_amount)}<span class="table-secondary">${Number(liability.interest_rate)}% p.a.</span></td>
    <td>${Number(liability.remaining_tenure_months)} months</td>
    <td>${escapeHtml(liability.next_due_date || "—")}</td>
    <td><div class="table-actions"><button class="link-button" type="button" data-action="edit-liability" data-liability-id="${escapeHtml(liability.id)}">Edit</button><button class="link-button danger-link" type="button" data-action="delete-liability" data-liability-id="${escapeHtml(liability.id)}">Delete</button></div></td>
  </tr>`);
  return dataTable(["LOAN", "ORIGINAL AMOUNT", "OUTSTANDING", "EMI / RATE", "TENURE LEFT", "NEXT DUE", "MANAGE"], rows, "Add your loans to see outstanding principal and upcoming EMIs.");
}

export function renderLiabilities({ demo, data }) {
  const liabilities = demo ? demoLiabilities : data.liabilities || [];
  liabilityCache = new Map(liabilities.map((liability) => [liability.id, liability]));
  const outstanding = liabilities.reduce((sum, item) => sum + Number(item.outstanding_principal), 0);
  const monthlyEmi = liabilities.reduce((sum, item) => sum + Number(item.emi_amount), 0);
  return `${pageHeading({
    eyebrow: "What you owe",
    title: "Liabilities",
    description: "Track principal, monthly EMIs, interest, tenure, and next due dates.",
    action: '<button class="primary-button" data-action="add-liability">＋ Add liability</button>'
  })}
    ${metricGrid([
      metricCard("Outstanding principal", money(outstanding), `${liabilities.length} active loan records`),
      metricCard("Monthly EMIs", money(monthlyEmi), "Scheduled payments"),
      metricCard("Net worth impact", `−${money(outstanding)}`, "Subtracted from assets")
    ])}
    <section class="card">${sectionTitle("Your liabilities")}${renderLiabilityRows(liabilities)}</section>
    <section class="card liability-note"><h2>How EMI tracking works</h2><p>In Expenses, link a debit transaction to a loan. The payment stays in cash-flow totals, is excluded from expense totals, and reduces principal by the payment minus one month of estimated interest. This estimate uses the recorded annual rate; correct the outstanding balance if your lender's amortization differs.</p></section>
    <dialog class="finance-dialog" id="liability-dialog"></dialog>`;
}

export function renderLiabilityDialog(liability = null) {
  const grouped = getLiabilityCategoriesByGroup();
  const categoryGroups = Object.keys(grouped)
    .map(groupName => {
      const options = grouped[groupName]
        .map(cat => `<option value="${cat.value}" ${liability?.category === cat.value ? "selected" : ""}>${cat.label}</option>`)
        .join("");
      return `<optgroup label="${groupName}">${options}</optgroup>`;
    })
    .join("");
  
  const selectedCategory = liability?.category ? liabilityCategories.find(c => c.value === liability.category) : null;
  const categoryHint = selectedCategory ? `<small style="color: var(--text-secondary); display: block; margin-top: 4px;">${escapeHtml(selectedCategory.examples)}</small>` : "";
  
  const value = (field) => escapeHtml(liability?.[field] ?? "");
  return `<form class="finance-dialog-form" id="liability-form">
    <div class="finance-dialog-header"><div><p class="eyebrow">Debt tracking</p><h2>${liability ? "Edit liability" : "Add liability"}</h2></div><button class="goal-wizard-close" type="button" aria-label="Close" data-finance-dialog-action="close">×</button></div>
    <p class="finance-dialog-error" role="alert" hidden></p>
    <label class="form-field"><span>Liability type</span><select name="category" required>${categoryGroups}</select>${categoryHint}<small style="display: block; margin-top: 8px; color: var(--text-secondary);">Select a category to see relevant examples</small></label>
    <div class="finance-form-grid">
      <label class="form-field"><span>Name</span><input name="name" maxlength="120" value="${value("name")}" required></label>
      <label class="form-field"><span>Original loan amount (INR)</span><input name="original_loan_amount" type="number" min="0" step="0.01" value="${value("original_loan_amount")}" required></label>
      <label class="form-field"><span>Outstanding principal (INR)</span><input name="outstanding_principal" type="number" min="0" step="0.01" value="${value("outstanding_principal")}" required></label>
      <label class="form-field"><span>EMI amount (INR)</span><input name="emi_amount" type="number" min="0" step="0.01" value="${value("emi_amount")}" required></label>
      <label class="form-field"><span>Interest rate (% per year)</span><input name="interest_rate" type="number" min="0" max="100" step="0.0001" value="${value("interest_rate")}" required></label>
      <label class="form-field"><span>Remaining tenure (months)</span><input name="remaining_tenure_months" type="number" min="0" step="1" value="${value("remaining_tenure_months")}" required></label>
      <label class="form-field"><span>Next due date <small>Optional</small></span><input name="next_due_date" type="date" value="${value("next_due_date")}"></label>
    </div>
    <div class="finance-dialog-footer"><button class="secondary-button" type="button" data-finance-dialog-action="close">Cancel</button><button class="primary-button" type="submit">${liability ? "Save changes" : "Add liability"}</button></div>
  </form>`;
}
