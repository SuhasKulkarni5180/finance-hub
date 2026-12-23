import test from "node:test";
import assert from "node:assert/strict";
import {
  parseEpfPassbookCsv,
  parseEpfPassbookText
} from "../src/lib/epf-passbook.js";
import { renderEpfPassbookPreview, renderRetirement } from "../src/modules/retirement.js";

test("EPF CSV closing balance sums employee and employer shares but excludes pension", () => {
  const csv = [
    "Particulars,Employee Share,Employer Share,Pension Contribution",
    "Opening Balance,100000,50000,25000",
    "Closing Balance,115000,55000,26000"
  ].join("\n");

  assert.equal(parseEpfPassbookCsv(csv), 170000);
});

test("EPF passbook parsers leave ambiguous or unreadable balances for manual entry", () => {
  assert.equal(parseEpfPassbookCsv("Name,Member ID\nExample,123"), null);
  assert.deepEqual(parseEpfPassbookText("Closing Balance: 31/03/2026 1,70,000"), {
    balance: 170000,
    asOf: "31/03/2026"
  });
  assert.deepEqual(parseEpfPassbookText("Closing Balance: ₹ 1,70,000.00"), {
    balance: 170000,
    asOf: null
  });
  assert.deepEqual(parseEpfPassbookText([
    "Employee Employer Pension",
    "Balance Balance Balance",
    "Closing Balance as on 31/03/2026 1,23,456 45,678 0"
  ].join("\n")), {
    balance: 169134,
    asOf: "31/03/2026"
  });
  assert.equal(parseEpfPassbookText("Closing Balance: 1,70,000 55,000 26,000"), null);
});

test("passbook preview requires the user to confirm the balance", () => {
  const html = renderEpfPassbookPreview({
    account: { id: "epf-1", name: "My EPF" },
    fileName: "epf-passbook.pdf",
    suggestedBalance: 170000,
    readableText: true,
    balanceAsOf: "31/03/2026"
  });

  assert.match(html, /name="balance" type="number"[^>]*required/);
  assert.match(html, /dated 31\/03\/2026/);
  assert.match(html, /monthly contribution and goal assignment will remain unchanged/);
});

test("EPF uploads allow a selected document to be removed", () => {
  const html = renderRetirement({
    demo: false,
    data: { retirementAccounts: [{ id: "epf-1", account_type: "epf", name: "EPF", balance: 0 }] }
  });
  assert.match(html, /data-document-file required/);
  assert.match(html, /data-remove-document hidden>Remove file/);
  assert.match(html, /name="pdfPassword" type="password"/);
});
