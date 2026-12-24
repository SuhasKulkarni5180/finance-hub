import { isBankAssetAccount } from "../models/finance.js";

export const banks = [
  { name: "HDFC Bank", pattern: /\bhdfc(?:\s+bank)?\b/i },
  { name: "ICICI Bank", pattern: /\bicici(?:\s+bank)?\b/i },
  { name: "State Bank of India", pattern: /\b(?:state\s+bank\s+of\s+india|sbi)\b/i },
  { name: "Axis Bank", pattern: /\baxis\s+bank\b/i },
  { name: "Kotak Mahindra Bank", pattern: /\bkotak(?:\s+mahindra)?\s+bank\b/i },
  { name: "IndusInd Bank", pattern: /\bindusind\s+bank\b/i },
  { name: "IDFC FIRST Bank", pattern: /\bidfc\s+first\s+bank\b/i },
  { name: "Yes Bank", pattern: /\byes\s+bank\b/i },
  { name: "Union Bank of India", pattern: /\bunion\s+bank(?:\s+of\s+india)?\b/i },
  { name: "Canara Bank", pattern: /\bcanara\s+bank\b/i },
  { name: "Bank of Baroda", pattern: /\bbank\s+of\s+baroda\b/i },
  { name: "Punjab National Bank", pattern: /\bpunjab\s+national\s+bank\b/i },
  { name: "Federal Bank", pattern: /\bfederal\s+bank\b/i },
  { name: "South Indian Bank", pattern: /\bsouth\s+indian\s+bank\b/i },
  { name: "AU Small Finance Bank", pattern: /\bau\s+small\s+finance\s+bank\b/i }
];

const additionalBanks = [
  "Bank of India", "Bank of Maharashtra", "Central Bank of India", "Indian Bank",
  "Indian Overseas Bank", "Punjab & Sind Bank", "UCO Bank",
  "Bandhan Bank", "CSB Bank", "City Union Bank", "DCB Bank", "Dhanlaxmi Bank",
  "Jammu & Kashmir Bank", "Karnataka Bank", "Karur Vysya Bank", "Nainital Bank",
  "RBL Bank", "Tamilnad Mercantile Bank", "IDBI Bank",
  "Capital Small Finance Bank", "Equitas Small Finance Bank", "ESAF Small Finance Bank",
  "Suryoday Small Finance Bank", "Ujjivan Small Finance Bank", "Utkarsh Small Finance Bank",
  "slice Small Finance Bank", "Jana Small Finance Bank", "Shivalik Small Finance Bank", "Unity Small Finance Bank",
  "India Post Payments Bank", "Fino Payments Bank", "Airtel Payments Bank", "NSDL Payments Bank",
  "Andhra Pradesh Grameena Bank", "Assam Gramin Bank", "Arunachal Pradesh Rural Bank",
  "Bihar Gramin Bank", "Chhattisgarh Gramin Bank", "Gujarat Gramin Bank", "Haryana Gramin Bank",
  "Himachal Pradesh Gramin Bank", "Jharkhand Gramin Bank", "Jammu and Kashmir Grameen Bank",
  "Karnataka Grameena Bank", "Kerala Grameena Bank", "Maharashtra Gramin Bank", "Madhya Pradesh Gramin Bank",
  "Manipur Rural Bank", "Meghalaya Rural Bank", "Mizoram Rural Bank", "Nagaland Rural Bank",
  "Odisha Grameen Bank", "Punjab Gramin Bank", "Puducherry Grama Bank", "Rajasthan Gramin Bank",
  "Tamil Nadu Grama Bank", "Telangana Grameena Bank", "Tripura Gramin Bank",
  "Uttar Pradesh Gramin Bank", "Uttarakhand Gramin Bank", "West Bengal Gramin Bank",
  "AB Bank", "American Express Banking Corporation", "Australia and New Zealand Banking Group",
  "Barclays Bank", "Bank of America", "Bank of Bahrain and Kuwait", "Bank of Ceylon",
  "Bank of China", "Bank of Nova Scotia", "BNP Paribas", "Citibank", "Cooperatieve Rabobank",
  "Credit Agricole Corporate and Investment Bank", "CTBC Bank", "DBS Bank India", "Deutsche Bank",
  "Doha Bank", "Emirates NBD Bank", "First Abu Dhabi Bank", "FirstRand Bank",
  "Industrial and Commercial Bank of China", "Industrial Bank of Korea", "J.P. Morgan Chase Bank",
  "JSC VTB Bank", "KEB Hana Bank", "Kookmin Bank", "Mashreqbank", "Mizuho Bank", "MUFG Bank",
  "NatWest Markets", "NongHyup Bank", "PT Bank Maybank Indonesia", "Qatar National Bank",
  "Sberbank", "SBM Bank", "Shinhan Bank", "Societe Generale", "Sonali Bank",
  "Standard Chartered Bank", "Sumitomo Mitsui Banking Corporation", "United Overseas Bank",
  "UBS", "Woori Bank"
];
for (const name of additionalBanks) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  banks.push({ name, pattern: new RegExp(`\\b${escaped}\\b`, "i") });
}
banks.push({ name: "HSBC", pattern: /\b(?:hsbc|hong kong and shanghai banking corporation)\b/i });

const epfoPattern = /\b(?:epfo|employees'? provident fund(?: organisation| organization)?|employees provident fund)\b/i;

export function normalizeAccountSuffix(value) {
  const suffix = String(value || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{4}$/.test(suffix)) {
    throw new Error("Enter the last 4 letters or digits of the selected account or EPF member ID.");
  }
  return suffix;
}

export function statementAccountKey(accountId, accountLabel) {
  if (accountId) return `bank-id:${accountId}`;
  const label = String(accountLabel || "").trim().toLocaleLowerCase();
  if (!label || label.length > 120) throw new Error("Enter a bank or account name.");
  return `bank-label:${label}`;
}

export function resolveDetectedStatementAccount({ institution, suffix, bindings, accounts, transactions }, confirm) {
  const matching = bindings.filter((binding) => binding.institution.toLocaleLowerCase() === institution.toLocaleLowerCase()
    && binding.account_suffix === suffix);
  if (matching.length > 1) {
    throw new Error("Multiple saved accounts match this bank and account suffix. Cannot choose one safely.");
  }
  const fromKey = (key) => {
    if (key.startsWith("bank-id:")) {
      const accountId = key.slice("bank-id:".length);
      const account = accounts.find((item) => item.id === accountId);
      if (!account) throw new Error("The saved bank account is no longer available. Restore it before importing.");
      const prior = transactions.find((item) => item.financial_account_id === accountId && item.account_label);
      return { accountId, accountLabel: prior?.account_label || account.name, accountKey: key };
    }
    if (!key.startsWith("bank-label:")) throw new Error("The saved bank account verification is invalid.");
    const prior = transactions.find((item) => !item.financial_account_id
      && item.account_label && statementAccountKey(null, item.account_label) === key);
    const label = key.slice("bank-label:".length);
    return { accountId: null, accountLabel: prior?.account_label || (label === institution.toLocaleLowerCase() ? institution : label), accountKey: key };
  };
  if (matching.length) return fromKey(matching[0].account_key);

  const generatedLabel = `${institution} - ${suffix}`;
  if (generatedLabel.length > 120) throw new Error("The bank name is too long to save with its account suffix.");
  const possibleLabels = new Set([institution.toLocaleLowerCase(), generatedLabel.toLocaleLowerCase()]);
  const candidates = new Map();
  for (const account of accounts) {
    if (["bank", "savings_account", "current_account"].includes(account.account_type)
      && possibleLabels.has(account.name.trim().toLocaleLowerCase())) {
      const key = statementAccountKey(account.id, account.name);
      candidates.set(key, { accountId: account.id, accountLabel: account.name, accountKey: key });
    }
  }
  for (const transaction of transactions) {
    if (!transaction.account_label || !possibleLabels.has(transaction.account_label.trim().toLocaleLowerCase())) continue;
    const key = statementAccountKey(transaction.financial_account_id, transaction.account_label);
    if (!candidates.has(key)) candidates.set(key, {
      accountId: transaction.financial_account_id || null, accountLabel: transaction.account_label, accountKey: key
    });
  }
  for (const binding of bindings) candidates.delete(binding.account_key);
  if (candidates.size > 1) throw new Error("Multiple unverified accounts match this bank. Cannot choose one safely.");
  if (candidates.size === 1) {
    const account = [...candidates.values()][0];
    if (!confirm(`An existing account named ${account.accountLabel} has no saved verification. Does this statement belong to that account, ending ${suffix}?`)) {
      throw new Error("Account matching was not confirmed. No data was imported.");
    }
    return account;
  }
  const accountKey = statementAccountKey(null, generatedLabel);
  if (bindings.some((binding) => binding.account_key === accountKey)) {
    throw new Error("This bank account label is already linked to a different account. Cannot import safely.");
  }
  return { accountId: null, accountLabel: generatedLabel, accountKey };
}

export function resolveSelectedStatementAccount({ selectedAccountId, suffix, bindings, accounts, transactions }, confirm) {
  const selected = accounts.find((account) => account.id === selectedAccountId && isBankAssetAccount(account));
  if (!selected) throw new Error("Choose an available bank account from Settings.");
  const match = /^(.*?) - ([0-9]{4})$/.exec(selected.name || "");
  const institution = String(selected.provider || match?.[1] || "").trim();
  if (!match || !institution || institution.toLocaleLowerCase() !== match[1].trim().toLocaleLowerCase()) {
    throw new Error("Add this bank account in Settings with its bank name and last four digits before importing.");
  }
  if (normalizeAccountSuffix(suffix) !== match[2]) {
    throw new Error("The statement account number does not match the selected bank account.");
  }
  const selectedKey = statementAccountKey(selected.id, selected.name);
  const selectedBinding = bindings.find((binding) => binding.account_key === selectedKey);
  if (selectedBinding && (selectedBinding.institution.toLocaleLowerCase() !== institution.toLocaleLowerCase()
      || selectedBinding.account_suffix !== suffix)) {
    throw new Error("The selected bank account is already verified for a different statement account.");
  }
  const resolved = resolveDetectedStatementAccount({
    institution, suffix, bindings, accounts: accounts.filter(isBankAssetAccount), transactions
  }, confirm);
  if (resolved.accountId && resolved.accountId !== selected.id) {
    throw new Error("This statement is already linked to a different saved bank account.");
  }
  if (!resolved.accountId && !bindings.some((binding) => binding.account_key === resolved.accountKey)) {
    throw new Error("Could not safely match this statement to the selected bank account.");
  }
  return { ...resolved, institution };
}

export function retirementAccountKey(accountId) {
  if (!accountId) throw new Error("Choose an existing EPF account.");
  return `epf:${accountId}`;
}

function documentHeader(text) {
  const source = String(text || "").slice(0, 10000);
  const table = source.search(/\b(?:transaction\s+date|txn\s+date|date\s+narration|date\s+particulars)\b/i);
  return table >= 0 ? source.slice(0, table) : source.slice(0, 4000);
}

function detectedIdentifiers(header, kind) {
  const label = kind === "epf"
    ? /\bmember[ \t]*(?:id|number|no\.?)[ \t]*[:#-]?[ \t]*([a-z0-9*\/-]{4,40})/gi
    : /\b(?:account|a\/c|acct)[ \t]*(?:number|no\.?|#)[ \t]*[:#-]?[ \t]*([0-9x*][0-9x*\/ \t-]{2,48}[0-9x*])/gi;
  const identifiers = [];
  for (const match of header.matchAll(label)) {
    const identifier = match[1].replace(/[^a-z0-9*]/gi, "").toUpperCase();
    identifiers.push(identifier);
  }
  return identifiers;
}

function detectedSuffixes(header, kind) {
  const suffixes = new Set();
  for (const identifier of detectedIdentifiers(header, kind)) {
    const suffix = identifier.slice(-4);
    if (/^[A-Z0-9]{4}$/.test(suffix) && /\d/.test(suffix) && !/X/.test(suffix)) suffixes.add(suffix);
  }
  return [...suffixes];
}

export function detectBankAccountSuffix(text) {
  const header = documentHeader(text);
  const suffixes = detectedSuffixes(header, "bank");
  const unmasked = new Set(detectedIdentifiers(header, "bank").filter((identifier) => /^\d{5,}$/.test(identifier)));
  if (suffixes.length !== 1 || unmasked.size > 1) {
    throw new Error("Could not automatically identify one account number in this PDF. Check the statement and try again.");
  }
  return suffixes[0];
}

function detectedBankInstitutions(header) {
  const matches = banks.flatMap(({ name, pattern }) => {
    const match = pattern.exec(header);
    return match ? [{ name, start: match.index, end: match.index + match[0].length }] : [];
  }).sort((left, right) => (right.end - right.start) - (left.end - left.start));
  const selected = [];
  for (const match of matches) {
    if (!selected.some((other) => match.start < other.end && other.start < match.end)) selected.push(match);
  }
  return selected.map(({ name }) => name);
}

export function inspectDocumentIdentity({ text, kind, institution, suffix }) {
  if (!["bank", "epf"].includes(kind)) throw new Error("Choose a supported document type.");
  if (kind === "bank" && (typeof institution !== "string" || !institution.trim() || institution.length > 80)) {
    throw new Error("Choose the institution that issued this bank statement.");
  }
  const expectedSuffix = normalizeAccountSuffix(suffix);
  const header = documentHeader(text);
  const detectedInstitutions = detectedBankInstitutions(header);
  if (kind === "bank" && !banks.some((bank) => bank.name === institution)
    && header.toLocaleLowerCase().includes(institution.toLocaleLowerCase())) detectedInstitutions.push(institution);
  if (epfoPattern.test(header)) detectedInstitutions.push("EPFO");
  const selectedInstitution = kind === "epf" ? "EPFO" : institution;
  const uncertainties = [];
  const isPassbook = /\b(?:epf(?:o)?\s+)?pass\s*book\b/i.test(header);
  const isStatement = /\b(?:account\s+statement|statement\s+of\s+account|bank\s+statement|transaction\s+(?:statement|history))\b/i.test(header);
  if (detectedInstitutions.length === 1 && detectedInstitutions[0] !== selectedInstitution) {
    const detected = detectedInstitutions[0];
    const selected = kind === "epf" ? "EPF Passbook" : selectedInstitution;
    const document = detected === "EPFO" && isPassbook ? "EPF Passbook"
      : detected !== "EPFO" && isStatement ? `${detected} Statement` : `${detected} document`;
    const article = /^[aeiouh]/i.test(document) ? "an" : "a";
    throw new Error(`You selected ${selected} but uploaded ${article} ${document}.`);
  }
  if (detectedInstitutions.length !== 1) uncertainties.push("institution");

  if ((kind === "bank" && isPassbook && !isStatement) || (kind === "epf" && isStatement && !isPassbook)) {
    throw new Error(kind === "bank"
      ? "You selected a bank statement but uploaded a passbook."
      : "You selected EPF Passbook but uploaded a bank statement.");
  }
  if (isPassbook === isStatement) uncertainties.push("document type");

  const suffixes = detectedSuffixes(header, kind);
  if (suffixes.length === 1 && suffixes[0] !== expectedSuffix) {
    throw new Error("The account or member ID in this PDF does not match the selected account.");
  }
  if (suffixes.length !== 1) uncertainties.push("account or member ID");
  return { uncertainties };
}

export function confirmUncertainDocument(uncertainties, confirm, accountConfirmation = "") {
  if (!uncertainties.length && !accountConfirmation) return;
  const documentConfirmation = uncertainties.length
    ? `Could not verify automatically from the PDF's readable text: ${uncertainties.join(", ")}.\n\nCheck the PDF yourself. Confirm it belongs to the selected institution, document type, and account before continuing.`
    : "";
  const message = [documentConfirmation, accountConfirmation].filter(Boolean).join("\n\n");
  if (!confirm(message)) {
    throw new Error("Document verification was not confirmed. No data was imported.");
  }
}
