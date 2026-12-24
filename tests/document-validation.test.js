import test from "node:test";
import assert from "node:assert/strict";
import {
  banks, confirmUncertainDocument, detectBankAccountSuffix, inspectDocumentIdentity,
  resolveDetectedStatementAccount, resolveSelectedStatementAccount, retirementAccountKey, statementAccountKey
} from "../src/lib/document-validation.js";
import { checkDocumentImport, resolveDocumentBinding } from "../src/services/documents.js";

test("recognizes all listed bank names and rejects a different institution", () => {
  for (const bank of banks) {
    const result = inspectDocumentIdentity({
      text: `${bank.name}\nAccount Statement\nAccount No: XXXX1234`,
      kind: "bank", institution: bank.name, suffix: "1234"
    });
    assert.deepEqual(result.uncertainties, [], bank.name);
  }
  assert.throws(() => inspectDocumentIdentity({
    text: "ICICI Bank\nAccount Statement\nAccount No: XXXX1234",
    kind: "bank", institution: "HDFC Bank", suffix: "1234"
  }), /You selected HDFC Bank but uploaded an ICICI Bank Statement\./);
});

test("detects one bank account suffix and rejects unavailable or ambiguous numbers", () => {
  assert.equal(detectBankAccountSuffix("HDFC Bank\nAccount No: XXXX1234\nTransaction Date"), "1234");
  assert.equal(detectBankAccountSuffix("HDFC Bank\nAccount Number: 1234 5678 9012\nTransaction Date"), "9012");
  assert.throws(() => detectBankAccountSuffix("HDFC Bank\nAccount statement"), /Could not automatically identify/);
  assert.throws(() => detectBankAccountSuffix("Account No: 12345678\nAccount No: 55559999"), /Could not automatically identify/);
  assert.throws(() => detectBankAccountSuffix("Account No: 11111234\nAccount No: 22221234"), /Could not automatically identify/);
});

test("matches detected bank accounts to saved bindings without changing legacy labels", () => {
  const accounts = [{ id: "bank-1", name: "Old account", account_type: "bank" }];
  const transactions = [{ financial_account_id: "bank-1", account_label: "Original bank tab" }];
  const bindings = [{ institution: "HDFC Bank", account_suffix: "1234", account_key: "bank-id:bank-1" }];
  const resolved = resolveDetectedStatementAccount({
    institution: "HDFC Bank", suffix: "1234", accounts, transactions, bindings
  }, () => { throw new Error("Existing bindings should not need confirmation."); });
  assert.deepEqual(resolved, { accountId: "bank-1", accountLabel: "Original bank tab", accountKey: "bank-id:bank-1" });
  assert.deepEqual(resolveDetectedStatementAccount({
    institution: "hdfc bank", suffix: "1234", accounts, transactions, bindings
  }, () => { throw new Error("Existing bindings should not need confirmation."); }), resolved);
  assert.deepEqual(resolveDetectedStatementAccount({
    institution: "HDFC Bank", suffix: "5678", accounts, transactions, bindings
  }, () => true), { accountId: null, accountLabel: "HDFC Bank - 5678", accountKey: "bank-label:hdfc bank - 5678" });
  assert.throws(() => resolveDetectedStatementAccount({
    institution: "HDFC Bank", suffix: "1234", accounts, transactions,
    bindings: [...bindings, { institution: "HDFC Bank", account_suffix: "1234", account_key: "bank-label:other" }]
  }, () => true), /Multiple saved accounts/);
});

test("requires confirmation before attaching a statement to an unverified legacy account", () => {
  const input = {
    institution: "HDFC Bank", suffix: "1234", bindings: [],
    accounts: [{ id: "legacy", name: "HDFC Bank", account_type: "bank" }],
    transactions: [{ financial_account_id: "legacy", account_label: "HDFC Bank" }]
  };
  assert.throws(() => resolveDetectedStatementAccount(input, () => false), /not confirmed/);
  assert.deepEqual(resolveDetectedStatementAccount(input, () => true), {
    accountId: "legacy", accountLabel: "HDFC Bank", accountKey: "bank-id:legacy"
  });
  input.transactions.push({ financial_account_id: null, account_label: "HDFC Bank" });
  assert.throws(() => resolveDetectedStatementAccount(input, () => true), /Multiple unverified accounts/);
});

test("selected bank account must match the statement and existing verification", () => {
  const account = { id: "bank-1", name: "HDFC Bank - 1234", provider: "HDFC Bank", account_type: "savings_account", balance_type: "asset" };
  const input = { selectedAccountId: "bank-1", suffix: "1234", accounts: [account], transactions: [], bindings: [] };
  let confirmed = false;
  assert.deepEqual(resolveSelectedStatementAccount(input, () => { confirmed = true; return true; }), {
    accountId: "bank-1", accountLabel: "HDFC Bank - 1234", accountKey: "bank-id:bank-1", institution: "HDFC Bank"
  });
  assert.equal(confirmed, true);
  assert.throws(() => resolveSelectedStatementAccount({ ...input, suffix: "5678" }, () => true), /does not match/);
  assert.throws(() => resolveSelectedStatementAccount({ ...input, selectedAccountId: "unknown" }, () => true), /available bank account/);
  assert.throws(() => resolveSelectedStatementAccount({ ...input, accounts: [{ ...account, name: "Old account" }] }, () => true), /Settings/);
  assert.throws(() => resolveSelectedStatementAccount({ ...input, bindings: [
    { account_key: "bank-id:bank-1", institution: "HDFC Bank", account_suffix: "5678" }
  ] }, () => true), /different statement account/);
  assert.throws(() => resolveSelectedStatementAccount({ ...input, accounts: [account, { ...account, id: "bank-2" }], bindings: [
    { account_key: "bank-id:bank-2", institution: "HDFC Bank", account_suffix: "1234" }
  ] }, () => true), /different saved bank account/);
});

test("selected saved bank account preserves an existing unlinked statement identity", () => {
  const input = {
    selectedAccountId: "bank-1", suffix: "1234",
    accounts: [{ id: "bank-1", name: "HDFC Bank - 1234", provider: "HDFC Bank", account_type: "bank", balance_type: "asset" }],
    bindings: [{ account_key: "bank-label:hdfc bank - 1234", institution: "HDFC Bank", account_suffix: "1234" }],
    transactions: [{ financial_account_id: null, account_label: "HDFC Bank - 1234" }]
  };
  assert.deepEqual(resolveSelectedStatementAccount(input, () => { throw new Error("Already verified"); }), {
    accountId: null, accountLabel: "HDFC Bank - 1234", accountKey: "bank-label:hdfc bank - 1234", institution: "HDFC Bank"
  });
});

test("accepts other banks and detects overlapping bank names accurately", () => {
  assert.deepEqual(inspectDocumentIdentity({
    text: "State Bank of India\nAccount Statement\nAccount No: 1234",
    kind: "bank", institution: "State Bank of India", suffix: "1234"
  }).uncertainties, []);
  assert.deepEqual(inspectDocumentIdentity({
    text: "Example Cooperative Bank\nAccount Statement\nAccount No: 1234",
    kind: "bank", institution: "Example Cooperative Bank", suffix: "1234"
  }).uncertainties, []);
  assert.throws(() => inspectDocumentIdentity({
    text: "", kind: "bank", institution: "B".repeat(81), suffix: "1234"
  }), /Choose the institution/);
});

test("rejects a bank statement in the EPF workflow and mismatched account suffixes", () => {
  assert.throws(() => inspectDocumentIdentity({
    text: "HDFC Bank\nAccount Statement\nAccount No: 12345678",
    kind: "epf", institution: "EPFO", suffix: "5678"
  }), /You selected EPF Passbook but uploaded an HDFC Bank Statement\./);
  assert.throws(() => inspectDocumentIdentity({
    text: "EPFO\nEPF Passbook\nMember ID: MH\/AB\/12345678",
    kind: "epf", institution: "EPFO", suffix: "9999"
  }), /does not match the selected account/);
  assert.deepEqual(inspectDocumentIdentity({
    text: "EPFO\nEPF Passbook\nMember ID: MH\/AB\/12345678",
    kind: "epf", institution: "EPFO", suffix: "5678"
  }).uncertainties, []);
});

test("ambiguous or unavailable identity needs explicit confirmation", () => {
  const result = inspectDocumentIdentity({
    text: "Scanned or unfamiliar document",
    kind: "bank", institution: "HDFC Bank", suffix: "1234"
  });
  assert.deepEqual(result.uncertainties, ["institution", "document type", "account or member ID"]);
  assert.throws(() => confirmUncertainDocument(result.uncertainties, () => false), /not confirmed/);
  assert.doesNotThrow(() => confirmUncertainDocument(result.uncertainties, () => true));
  assert.throws(() => inspectDocumentIdentity({
    text: "HDFC Bank\nEPF Passbook\nAccount No: 1234",
    kind: "bank", institution: "HDFC Bank", suffix: "1234"
  }), /uploaded a passbook/);
  assert.deepEqual(inspectDocumentIdentity({
    text: "EPFO\nEPF Passbook\nMember ID:\nClosing Balance: 5000",
    kind: "epf", institution: "EPFO", suffix: "1234"
  }).uncertainties, ["account or member ID"]);
});

test("confirms document uncertainty and unverified account together", () => {
  const input = {
    institution: "HDFC Bank", suffix: "1234", bindings: [],
    accounts: [{ id: "legacy", name: "HDFC Bank", account_type: "bank" }], transactions: []
  };
  let accountConfirmation = "";
  const account = resolveDetectedStatementAccount(input, (message) => {
    accountConfirmation = message;
    return true;
  });
  let prompts = 0;
  confirmUncertainDocument(["institution"], (message) => {
    prompts += 1;
    assert.match(message, /institution/);
    assert.match(message, /existing account named HDFC Bank/);
    return true;
  }, accountConfirmation);
  assert.equal(prompts, 1);
  assert.equal(account.accountId, "legacy");
  assert.throws(() => confirmUncertainDocument(["institution"], () => false, accountConfirmation), /not confirmed/);
  assert.throws(() => confirmUncertainDocument([], () => false, accountConfirmation), /not confirmed/);
  confirmUncertainDocument([], () => { throw new Error("Confirmation should not be needed."); });
});

test("saved account bindings prevent accidental changes and preserve legacy labels", () => {
  assert.equal(statementAccountKey(null, " Savings "), "bank-label:savings");
  assert.equal(statementAccountKey("123", "Old Name"), "bank-id:123");
  assert.equal(retirementAccountKey("abc"), "epf:abc");
  const binding = { institution: "HDFC Bank", account_suffix: "1234" };
  assert.equal(resolveDocumentBinding(binding, "HDFC Bank", ""), "1234");
  assert.throws(() => resolveDocumentBinding(binding, "ICICI Bank", ""), /different institution/);
  assert.throws(() => resolveDocumentBinding(binding, "HDFC Bank", "5678"), /does not match/);
  assert.equal(resolveDocumentBinding(null, "EPFO", "ab12"), "AB12");
});

test("completed and active imports are blocked, and failed imports require confirmation", () => {
  assert.throws(() => checkDocumentImport({ status: "completed" }, () => true), /already been imported/);
  assert.throws(() => checkDocumentImport({
    status: "processing", updated_at: new Date().toISOString()
  }, () => true), /already being imported/);
  assert.throws(() => checkDocumentImport({ status: "failed" }, () => false), /cancelled/);
  assert.equal(checkDocumentImport({ status: "failed" }, () => true), true);
  assert.equal(checkDocumentImport(null, () => true), false);
  const bank = { status: "completed", document_kind: "bank" };
  assert.throws(() => checkDocumentImport(bank, () => true), /no transactions remain for this bank account/);
  assert.throws(() => checkDocumentImport(bank, () => false, { allowCompletedBankRetry: true }), /cancelled/);
  assert.equal(checkDocumentImport(bank, () => true, { allowCompletedBankRetry: true }), true);
  assert.throws(() => checkDocumentImport({ status: "completed", document_kind: "epf" }, () => true, { allowCompletedBankRetry: true }), /already been imported/);
});
