import { dataTable, escapeHtml, icons, money, pageHeading, preciseMoney, sectionTitle } from "../components/finance-ui.js";
import {
  annualPremiumCommitment,
  getPolicyInsuranceType,
  insuranceTypes,
  isHealthInsuranceType,
  isLifeInsuranceType,
  isMotorInsuranceType,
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

function policyIcon(policy) {
  const type = getPolicyInsuranceType(policy);
  if (isMotorInsuranceType(type)) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m5 11 1.5-4h11L19 11M4 11h16v6H4zM6 17v2m12-2v2M7 14h2m6 0h2"/></svg>';
  }
  return isHealthInsuranceType(type) ? icons.protection : icons.retirement;
}

function renewalInfo(policy, now = new Date()) {
  const value = policy.renewal_date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((date.getTime() - today) / 86400000);
  const status = days < 0 ? "overdue" : days <= 30 ? "soon" : "scheduled";
  const label = status === "overdue" ? "Overdue" : status === "soon" ? "Due soon" : "Scheduled";
  return { status, label, date: new Intl.DateTimeFormat("en-IN", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC"
  }).format(date) };
}

function renderPolicyCards(policies, now) {
  if (!policies.length) return '<div class="card empty-state"><p>Add your first insurance policy to see protection coverage here.</p></div>';
  return `<div class="protection-policy-grid">${policies.map((policy) => {
    const frequency = premiumFrequencies.find(({ value }) => value === policy.premium_frequency);
    const annual = annualPremiumCommitment(policy.premium_amount, policy.premium_frequency);
    const renewal = renewalInfo(policy, now);
    return `<article class="card protection-policy-card">
      <div class="protection-policy-header"><span class="protection-policy-icon" aria-hidden="true">${policyIcon(policy)}</span>
        <div class="protection-policy-title"><h3>${escapeHtml(policy.provider)}</h3><span>${escapeHtml(policyTypeName(policy))}</span></div>
        ${renewal ? `<span class="protection-renewal-badge protection-renewal-badge--${renewal.status}">${renewal.label}</span>` : ""}
      </div>
      <div class="protection-policy-coverage">${policyCoverage(policy)}</div>
      <dl class="protection-policy-facts">
        <div><dt>Premium</dt><dd>${preciseMoney(policy.premium_amount)} · ${frequency ? frequency.label : "Review frequency"}</dd></div>
        <div><dt>Renewal date</dt><dd>${renewal ? renewal.date : "—"}</dd></div>
      </dl>
      <details class="protection-policy-details"><summary>View details <span aria-hidden="true">→</span></summary>
        <dl class="protection-policy-facts">
          <div><dt>Insurance type</dt><dd>${escapeHtml(policyTypeName(policy))}</dd></div>
          <div><dt>Annual premium</dt><dd>${annual === null ? "Review frequency" : preciseMoney(annual)}</dd></div>
          <div><dt>Policy no.</dt><dd>${escapeHtml(policy.policy_number || "—")}</dd></div>
          <div><dt>Nominee</dt><dd>${escapeHtml(policy.nominee || "—")}</dd></div>
        </dl>
        <div class="protection-policy-actions"><button class="secondary-button" type="button" data-action="edit-protection-policy" data-policy-id="${escapeHtml(policy.id)}">Edit</button><button class="danger-button" type="button" data-action="delete-protection-policy" data-policy-id="${escapeHtml(policy.id)}">Delete</button></div>
      </details>
    </article>`;
  }).join("")}</div>`;
}

function renderRenewals(policies, now) {
  const dated = policies.map((policy) => ({ policy, renewal: renewalInfo(policy, now) }))
    .filter(({ renewal }) => renewal).sort((a, b) => a.policy.renewal_date.localeCompare(b.policy.renewal_date));
  const rows = dated.map(({ policy, renewal }) => {
    const frequency = premiumFrequencies.find(({ value }) => value === policy.premium_frequency);
    const search = `${policy.provider} ${policyTypeName(policy)} ${policy.policy_number || ""}`.toLowerCase();
    return `<li class="protection-renewal-row" data-renewal-row data-renewal-status="${renewal.status}" data-renewal-search-text="${escapeHtml(search)}">
      <span class="protection-policy-icon" aria-hidden="true">${policyIcon(policy)}</span>
      <div><strong>${escapeHtml(policy.provider)}</strong><small>${escapeHtml(policyTypeName(policy))}${policy.policy_number ? ` · ${escapeHtml(policy.policy_number)}` : ""}</small></div>
      <div><strong>${renewal.date}</strong><small>${preciseMoney(policy.premium_amount)}${frequency ? ` · ${frequency.label}` : " · Review frequency"}</small></div>
      <span class="protection-renewal-badge protection-renewal-badge--${renewal.status}">${renewal.label}</span>
    </li>`;
  }).join("");
  return `<section class="card protection-renewals">${sectionTitle("Upcoming renewals")}
    <p class="subheading">Scheduled dates and overdue renewals, based on your records.</p>
    <div class="protection-renewal-filters"><label><span class="sr-only">Search renewals</span><input type="search" data-renewal-search placeholder="Search by policy name or type"></label>
      <label><span class="sr-only">Filter renewals</span><select data-renewal-filter><option value="all">All renewals</option><option value="soon">Due in 30 days</option><option value="overdue">Overdue</option><option value="scheduled">Later</option></select></label></div>
    ${rows ? `<ul class="protection-renewal-list">${rows}</ul><p class="protection-renewal-empty" data-renewal-empty hidden>No matching renewals.</p>` : '<p class="protection-renewal-empty">No renewal dates recorded.</p>'}
  </section>`;
}

function renderCoverageOverview(policies, summary) {
  const health = policies.filter((policy) => isHealthInsuranceType(getPolicyInsuranceType(policy)));
  const life = policies.filter((policy) => isTermInsuranceType(getPolicyInsuranceType(policy)) || isLifeInsuranceType(getPolicyInsuranceType(policy)));
  const vehicle = policies.filter((policy) => isVehicleProtection(policy.category));
  const coverageRow = (label, items, total) => {
    if (!items.length) return "";
    const missing = items.filter((policy) => policy.coverage_amount == null).length;
    const value = missing === items.length ? "Review required" : preciseMoney(total);
    return `<div class="protection-overview-row"><span>${label}<small>${missing ? "Known coverage only" : "Recorded coverage"}</small></span><strong>${value}</strong></div>`;
  };
  const premium = summary.unknownPremiumCount && !summary.knownPremiumCount ? "—" : preciseMoney(summary.totalAnnualPremium);
  const premiumNote = summary.unknownPremiumCount
    ? `Known premiums only · ${summary.unknownPremiumCount} ${summary.unknownPremiumCount === 1 ? "policy needs" : "policies need"} review`
    : "Annualized premiums; one-time amounts counted once";
  return `<section class="card protection-coverage-overview">${sectionTitle("Coverage overview")}
    ${coverageRow("Health", health, summary.totalHealthCoverage)}
    ${coverageRow("Life", life, summary.totalLifeCoverage)}
    ${vehicle.length ? `<div class="protection-overview-row"><span>Vehicle<small>Coverage varies by policy</small></span><strong>${vehicle.length} ${vehicle.length === 1 ? "policy" : "policies"}</strong></div>` : ""}
    ${!policies.length ? '<p class="subheading">Add a policy to see your coverage.</p>' : ""}
    <div class="protection-overview-summary">
      <div><span>Total Policies</span><strong>${summary.policyCount}</strong></div>
      <div><span>Total Annual Premium Commitment</span><strong>${premium}</strong></div>
      <small>${premiumNote}</small>
      <div><span>Due in 30 days</span><strong>${summary.upcomingRenewals.length}</strong></div>
      <div><span>Overdue renewals</span><strong>${summary.overdueRenewals.length}</strong></div>
    </div>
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
  const now = new Date();
  const summary = summarizeProtectionPolicies(policies, now);
  return `${pageHeading({
    eyebrow: "Protection",
    title: "Protection",
    description: "Keep track of your policies and renewal dates.",
    action: '<button class="primary-button" data-action="add-protection-policy">＋ Add policy</button>'
  })}<div class="view-page protection-page">
    ${summary.unknownVehicleCoverageCount ? `<section class="card"><p class="subheading">${summary.unknownVehicleCoverageCount} ${summary.unknownVehicleCoverageCount === 1 ? "vehicle policy has" : "vehicle policies have"} an unspecified coverage type. Previously recorded coverage amounts are retained but are not treated as verified IDV.</p></section>` : ""}
    <section class="protection-policies">${sectionTitle("Your protection policies")}<p class="subheading">Insurance type affects scoring and leaves existing coverage details unchanged.</p>${renderPolicyCards(policies, now)}</section>
    <div class="protection-lower-grid">${renderRenewals(policies, now)}${renderCoverageOverview(policies, summary)}</div>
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
