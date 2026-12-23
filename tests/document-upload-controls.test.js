import test from "node:test";
import assert from "node:assert/strict";
import { initializeDocumentUploadControls, setDocumentUploadBusy } from "../src/lib/document-upload-controls.js";

test("a rejected document can be removed and replaced without clearing account details", () => {
  const handlers = {};
  const originalDocument = globalThis.document;
  globalThis.document = { addEventListener: (type, handler) => { handlers[type] = handler; } };
  const error = { textContent: "Wrong institution", hidden: false };
  const input = {
    files: [{ name: "wrong.pdf" }],
    disabled: false,
    matches: (selector) => selector === "[data-document-file]",
    focus() { this.focused = true; },
    set value(value) { if (!value) this.files = []; }
  };
  const button = { hidden: true, disabled: false };
  const form = {
    account: "HDFC Bank",
    suffix: "1234",
    querySelector(selector) {
      return {
        "[data-document-file]": input,
        "[data-remove-document]": button,
        ".statement-upload-error": error
      }[selector];
    }
  };
  input.form = form;
  button.form = form;

  try {
    initializeDocumentUploadControls();
    handlers.change({ target: input });
    assert.equal(button.hidden, false);
    error.textContent = "Wrong institution";
    error.hidden = false;
    setDocumentUploadBusy(form, true);
    handlers.click({ target: { closest: () => button } });
    assert.equal(input.files.length, 1);
    setDocumentUploadBusy(form, false);
    handlers.click({ target: { closest: () => button } });
    assert.equal(input.files.length, 0);
    assert.equal(button.hidden, true);
    assert.equal(error.hidden, true);
    assert.equal(input.focused, true);
    assert.equal(form.account, "HDFC Bank");
    assert.equal(form.suffix, "1234");

    input.files = [{ name: "correct.pdf" }];
    handlers.change({ target: input });
    assert.equal(button.hidden, false);
    assert.equal(input.files[0].name, "correct.pdf");
  } finally {
    globalThis.document = originalDocument;
  }
});
