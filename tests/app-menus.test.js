import test from "node:test";
import assert from "node:assert/strict";

test("opening either top-bar menu closes the other", async () => {
  const handlers = {};
  const privacy = { open: true, matches: () => true };
  const menu = { open: true, matches: () => true };
  const originalDocument = globalThis.document;
  globalThis.document = {
    addEventListener(type, handler) { handlers[type] = handler; },
    querySelectorAll() { return [privacy, menu].filter((item) => item.open); }
  };
  try {
    await import("../src/app.js");
    handlers.toggle({ target: menu });
    assert.equal(menu.open, true);
    assert.equal(privacy.open, false);
    privacy.open = true;
    handlers.toggle({ target: privacy });
    assert.equal(privacy.open, true);
    assert.equal(menu.open, false);
  } finally {
    globalThis.document = originalDocument;
  }
});
