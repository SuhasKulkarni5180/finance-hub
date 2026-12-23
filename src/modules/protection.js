import { dataTable, escapeHtml, metricCard, metricGrid, money, pageHeading, preciseMoney, sectionTitle } from "../components/finance-ui.js";
import {
  annualPremiumCommitment,
  getPolicyInsuranceType,
  insuranceTypes,
  isTermInsuranceType,
  isIgnoredTransaction,
  isVehicleProtection,
  premiumFrequencies,
  protectionCategories,
  summarizeProtectionPolicies,
  vehicleCoverageTypes
} from "../models/finance.js";

const initialDemoPolicies = [
  { id: "demo-health", category: "health_insurance", provider: "Sample Health Cover", premium_amount: 24000, premium_frequency: "yearly", coverage_amount: 1500000, policy_number: "•••• 2841", renewal_date: "2027-05-01", nominee: "Family" },
  { id: "demo-term", category: "term_insurance", provider: "Sample Term Cover", premium_amount: 1500, premium_frequency: "monthly", coverage_amount: 10000000, policy_number: "•••• 9037", renewal_date: "2027-08-15", nominee: "Family" }
];

let demoPolicies = structuredClone(initialDemoPolicies);
let nextDemoPolicyId = 1;
let policyCache = new Map();

export function resetDemoPolicies() {
  demoPolicies = structuredClone(initialDemoPolicies);
  nextDemoPolicyId = 1;
  policyCache = new Map();
}

export function saveDemoPolicy(id, record) {
  if (id) {
    const index = demoPolicies.findIndex((item) => item.id === id);
    if (index < 0) throw new Error("Sample policy not found.");
    demoPolicies[index] = { ...demoPolicies[index], ...record };
  } else {
    demoPolicies.push({ ...record, id: `demo-created-policy-${nextDemoPolicyId++}` });
  }
}

export function deleteDemoPolicy(id) {
  const index = demoPolicies.findIndex((item) => item.id === id);
  if (index < 0) throw new Error("Sample policy not found.");
  demoPolicies.splice(index, 1);
}

export function getProtectionPolicy(id) {
  return policyCache.get(id) || null;
}

function categoryName(value) {
  return protectionCategories.find((category) => category.value === value)?.label || value;
}

function insuranceTypeOptions(policy = null) {
  const original = policy ? `Use original type (${categoryName(policy.category)})` : "Use policy category";
  return `<option value="" ${policy?.insurance_type ? "" : "selected"}>${escapeHtml(original)}</option>${insuranceTypes.map(({ value, label }) => (
    `<option value="${escapeHtml(value)}" ${policy?.insurance_type === value ? "selected" : ""}>${escapeHtml(label)}</option>`
  )).join("")}`;
}

function policyTypeName(policy) {
  const type = getPolicyInsuranceType(policy);
  return insuranceTypes.find((item) => item.value === type)?.label || categoryName(type);
}

function policyCoverage(policy) {
  if (!isVehicleProtection(policy.category)) {
    const label = isTermInsuranceType(getPolicyInsuranceType(policy)) ? "Sum Assured" : "Coverage Amount";
    return `<span class="table-secondary">${label}</span>${policy.coverage_amount == null ? "Review required" : preciseMoney(policy.coverage_amount)}`;
  }
  if (policy.vehicle_coverage_type === "third_party") {
    return '<span class="table-secondary">Coverage Type: Third Party Liability</span>Coverage Amount: Statutory Liability Coverage';
  }
  if (["own_damage", "comprehensive"].includes(policy.vehicle_coverage_type)) {
    const label = vehicleCoverageTypes.find(({ value }) => value === policy.vehicle_coverage_type).label;
    return `<span class="table-secondary">Coverage Type: ${label}</span>Insured Declared Value (IDV): ${policy.insured_declared_value == null ? "Review required" : preciseMoney(policy.insured_declared_value)}`;
  }
  return `<span class="table-secondary">Coverage Type: Not specified</span>${policy.coverage_amount == null ? "No previous coverage amount" : `Previously recorded coverage (unverified): ${preciseMoney(policy.coverage_amount)}`}`;
}

function renderPolicyRows(policies, demo) {
  const rows = policies.map((policy) => {
    const frequency = premiumFrequencies.find(({ value }) => value === policy.premium_frequency);
    const annual = annualPremiumCommitment(policy.premium_amount, policy.premium_frequency);
    return `<tr>
    <td><strong>${escapeHtml(policy.provider)}</strong><span class="table-secondary">Insurance type: ${escapeHtml(policyTypeName(policy))}</span></td>
    <td>${preciseMoney(policy.premium_amount)}<span class="table-secondary">${frequency ? frequency.label : "Frequency: review required"}</span></td>
    <td>${annual === null ? "Review frequency" : preciseMoney(annual)}</td>
    <td>${policyCoverage(policy)}</td>
    <td>${escapeHtml(policy.policy_number || "—")}</td>
    <td>${escapeHtml(policy.renewal_date || "—")}</td>
    <td>${escapeHtml(policy.nominee || "—")}</td>
    <td><div class="table-actions"><button class="link-button" type="button" data-action="edit-protection-policy" data-policy-id="${escapeHtml(policy.id)}">Edit</button><button class="link-button danger-link" type="button" data-action="delete-protection-policy" data-policy-id="${escapeHtml(policy.id)}">Delete</button></div></td>
  </tr>`;
  });
  return dataTable(["POLICY / TYPE", "PREMIUM AMOUNT / FREQUENCY", "ANNUAL PREMIUM COMMITMENT", "COVERAGE", "POLICY NO.", "RENEWAL", "NOMINEE", "MANAGE"], rows, "Add your first insurance policy to see protection coverage here.");
}

function renderRenewals(summary) {
  const rows = (policies) => policies.map((policy) => (
    `<tr><td>${escapeHtml(policy.provider)}</td><td>${escapeHtml(policyTypeName(policy))}</td><td>${escapeHtml(policy.renewal_date)}</td></tr>`
  ));
  return `<section class="card">${sectionTitle("Upcoming renewals", '<span class="sample-label">Today through the next 30 days</span>')}
    ${dataTable(["POLICY", "TYPE", "RENEWAL DATE"], rows(summary.upcomingRenewals), "No renewals in the next 30 days.")}
    ${summary.overdueRenewals.length ? `<h3>Overdue renewals</h3>${dataTable(["POLICY", "TYPE", "RENEWAL DATE"], rows(summary.overdueRenewals), "")}` : ""}
  </section>`;
}

function renderPremiumTransactions(transactions = []) {
  const payments = transactions.filter((transaction) => transaction.protection_category && !isIgnoredTransaction(transaction));
  const rows = payments.map((transaction) => {
    const category = categoryName(transaction.protection_category);
    return `<tr><td>${escapeHtml(transaction.transaction_date)}</td><td><strong>${escapeHtml(transaction.description)}</strong><span class="table-secondary">${escapeHtml(transaction.account_label)}</span></td><td>${escapeHtml(category)}</td><td>${money(transaction.amount)}</td></tr>`;
  });
  return `<section class="card">${sectionTitle("Statement premium payments")}${dataTable(["DATE", "DESCRIPTION / ACCOUNT", "PROTECTION TYPE", "AMOUNT"], rows, "Classify a statement debit as a protection premium to see it here.")}</section>`;
}

export function renderProtection({ demo, data }) {
  const policies = demo ? demoPolicies : data.protectionPolicies || [];
  policyCache = new Map(policies.map((policy) => [policy.id, policy]));
  const summary = summarizeProtectionPolicies(policies);
  return `${pageHeading({
    eyebrow: "Protection",
    title: "Protection",
    description: "Keep insurance policies separate from expenses and investments.",
    action: '<button class="primary-button" data-action="add-protection-policy">＋ Add policy</button>'
  })}<div class="view-page">
    ${metricGrid([
      metricCard("Total Policies", summary.policyCount, "All recorded policy types"),
      metricCard("Total Annual Premium Commitment",
        summary.unknownPremiumCount && !summary.knownPremiumCount ? "—" : preciseMoney(summary.totalAnnualPremium),
        summary.unknownPremiumCount ? `Known premiums only · ${summary.unknownPremiumCount} ${summary.unknownPremiumCount === 1 ? "policy needs" : "policies need"} review` : "Annualized premiums; one-time amounts counted once"),
      metricCard("Total Health Coverage", preciseMoney(summary.totalHealthCoverage), "Health and corporate health"),
      metricCard("Total Life Coverage", preciseMoney(summary.totalLifeCoverage), "Term and life insurance sum assured"),
      metricCard("Upcoming Renewals", summary.upcomingRenewals.length, `Next 30 days · ${summary.overdueRenewals.length} overdue`)
    ])}
    ${summary.unknownVehicleCoverageCount ? `<section class="card"><p class="subheading">${summary.unknownVehicleCoverageCount} ${summary.unknownVehicleCoverageCount === 1 ? "vehicle policy has" : "vehicle policies have"} an unspecified coverage type. Previously recorded coverage amounts are retained but are not treated as verified IDV.</p></section>` : ""}
    <section class="card">${sectionTitle("Your protection policies")}<p class="subheading">Insurance type affects scoring and leaves existing coverage details unchanged.</p>${renderPolicyRows(policies, demo)}</section>
    ${renderRenewals(summary)}
    ${demo ? "" : renderPremiumTransactions(data.transactions || [])}
    <dialog class="finance-dialog" id="protection-policy-dialog"></dialog></div>`;
}

export function renderProtectionPolicyDialog(policy = null) {
  const category = policy?.category || protectionCategories[0].value;
  const vehicle = isVehicleProtection(category);
  const vehicleType = policy?.vehicle_coverage_type || "";
  const showIdv = vehicle && ["own_damage", "comprehensive"].includes(vehicleType);
  const legacyFrequency = Boolean(policy && !policy.premium_frequency);
  const legacyVehicle = Boolean(policy && vehicle && !vehicleType);
  const idv = policy?.insured_declared_value ?? (legacyVehicle ? policy?.coverage_amount : "");
  const categories = protectionCategories.map(({ value, label }) => (
    `<option value="${value}" ${category === value ? "selected" : ""}>${label}</option>`
  )).join("");
  const frequencies = premiumFrequencies.map(({ value, label }) => (
    `<option value="${value}" ${policy?.premium_frequency === value ? "selected" : ""}>${label}</option>`
  )).join("");
  const coverageTypes = vehicleCoverageTypes.map(({ value, label }) => (
    `<option value="${value}" ${vehicleType === value ? "selected" : ""}>${label}</option>`
  )).join("");
  const field = (value = "") => escapeHtml(value ?? "");
  const annual = annualPremiumCommitment(policy?.premium_amount, policy?.premium_frequency);
  return `<form class="finance-dialog-form" id="protection-policy-form">
    <div class="finance-dialog-header"><div><p class="eyebrow">Risk protection</p><h2>${policy ? "Edit policy" : "Add policy"}</h2></div><button class="goal-wizard-close" type="button" aria-label="Close" data-finance-dialog-action="close">×</button></div>
    <p class="finance-dialog-error" role="alert" hidden></p>
    <label class="form-field"><span>Insurance type</span><select name="insurance_type">${insuranceTypeOptions(policy)}</select></label>
    <label class="form-field"><span>Coverage details format</span><select name="category" required>${categories}</select></label>
    <p class="subheading">Insurance type controls the health score. Changing it does not change saved coverage details.</p>
    <div class="finance-form-grid">
      <label class="form-field"><span>Provider / insurer</span><input name="provider" maxlength="120" value="${field(policy?.provider)}" required></label>
      <label class="form-field"><span>Premium amount (INR)</span><input name="premium_amount" type="number" min="0" step="0.01" value="${field(policy?.premium_amount)}" required></label>
      <label class="form-field"><span>Premium frequency</span><select name="premium_frequency" ${legacyFrequency ? "" : "required"}><option value="" ${legacyFrequency ? "" : "disabled"} ${policy?.premium_frequency ? "" : "selected"}>${legacyFrequency ? "Not specified (saved premium retained)" : "Choose a frequency"}</option>${frequencies}</select></label>
      <div class="form-field"><span>Annual Premium Commitment</span><output data-annual-premium aria-live="polite">${annual === null ? "Choose an amount and frequency" : preciseMoney(annual)}</output></div>
      <label class="form-field" data-vehicle-coverage-field ${vehicle ? "" : "hidden"}><span>Coverage type</span><select name="vehicle_coverage_type" ${vehicle ? legacyVehicle ? "" : "required" : "disabled"}><option value="" ${legacyVehicle ? "" : "disabled"} ${vehicleType ? "" : "selected"}>${legacyVehicle ? "Not specified (saved coverage retained)" : "Choose a coverage type"}</option>${coverageTypes}</select></label>
      <label class="form-field" data-coverage-amount-field ${vehicle ? "hidden" : ""}><span data-coverage-amount-label>${isTermInsuranceType(policy?.insurance_type || category) ? "Sum assured" : "Coverage amount"} (INR)</span><input name="coverage_amount" type="number" min="0" step="0.01" value="${field(policy?.coverage_amount)}" ${vehicle ? "disabled" : "required"}></label>
      <label class="form-field" data-idv-field ${showIdv ? "" : "hidden"}><span>Insured Declared Value (IDV) (INR)</span><input name="insured_declared_value" type="number" min="0" step="0.01" value="${field(idv)}" ${showIdv ? "required" : "disabled"}></label>
      <p class="subheading" data-third-party-note ${vehicle && vehicleType === "third_party" ? "" : "hidden"}>Coverage Amount: Statutory Liability Coverage</p>
      ${legacyVehicle && policy?.coverage_amount != null ? `<p class="subheading">Previously recorded coverage: ${preciseMoney(policy.coverage_amount)}. If you choose own damage or comprehensive, this amount is prefilled as IDV for you to verify.</p>` : ""}
      <label class="form-field"><span>Policy number <small>Optional</small></span><input name="policy_number" maxlength="120" value="${field(policy?.policy_number)}"></label>
      <label class="form-field"><span>Renewal date <small>Optional</small></span><input name="renewal_date" type="date" value="${field(policy?.renewal_date)}"></label>
      <label class="form-field"><span>Nominee <small>Optional</small></span><input name="nominee" maxlength="120" value="${field(policy?.nominee)}"></label>
    </div>
    <div class="finance-dialog-footer"><button class="secondary-button" type="button" data-finance-dialog-action="close">Cancel</button><button class="primary-button" type="submit">${policy ? "Save changes" : "Add policy"}</button></div>
  </form>`;
}
