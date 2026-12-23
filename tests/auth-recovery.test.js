import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

test("invited users can request and complete recovery without losing the form on refresh", async (t) => {
  t.mock.method(console, "error", () => {});
  const saved = new Map(["document", "window", "localStorage", "sessionStorage", "FormData"].map((key) => (
    [key, Object.getOwnPropertyDescriptor(globalThis, key)]
  )));
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalKey = process.env.VITE_SUPABASE_ANON_KEY;
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "synthetic-public-key";
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  const storage = () => {
    const values = new Map();
    return {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: (key) => values.delete(key)
    };
  };
  const app = { innerHTML: "" };
  const toast = { textContent: "", classList: { add() {}, remove() {} } };
  const error = { textContent: "", classList: { add() {}, remove() {} } };
  const status = { hidden: true };
  const button = { disabled: false };
  const form = (id, fields) => ({
    id, fields, reset() { this.wasReset = true; },
    querySelector(selector) {
      return selector === "#auth-error" ? error : selector === "#reset-status" ? status : button;
    }
  });
  const resetForm = form("password-reset-form", { email: " invited@example.test " });
  const recoveryForm = form("password-recovery-form", { password: "new-password", "confirm-password": "new-password" });
  const listeners = {};
  const location = { origin: "https://app.example.test", href: "https://app.example.test/" };
  const browserGlobals = {
    localStorage: { configurable: true, value: storage() },
    sessionStorage: { configurable: true, value: storage() },
    FormData: { configurable: true, value: class { constructor(element) { this.fields = element.fields; } get(key) { return this.fields[key]; } } },
    window: { configurable: true, value: { location, history: { state: null, replaceState(_state, _title, url) { location.href = url; } } } },
    document: { configurable: true, value: {
      body: { classList: { toggle() {} } },
      addEventListener(name, callback) { listeners[name] = callback; },
      querySelector(selector) {
        if (selector === "#app") return app;
        if (selector === "#toast") return toast;
        if (selector === "#password-recovery-form") return app.innerHTML.includes('id="password-recovery-form"') ? recoveryForm : null;
        if (selector === "#password-reset-form") return resetForm;
        return null;
      },
      querySelectorAll() { return []; }
    } }
  };
  let subscription;
  let session = null;
  let authCallback;
  let request;
  let passwordUpdates = 0;
  try {
    const { getSupabaseClient } = await server.ssrLoadModule("/src/lib/supabase.js");
    const client = getSupabaseClient();
    await client.auth.initialize();
    Object.defineProperties(globalThis, browserGlobals);
    const { initializeAuth, disposeAuth } = await server.ssrLoadModule("/src/routes/auth.js");
    client.auth.getSession = async () => ({ data: { session }, error: null });
    client.auth.onAuthStateChange = (callback) => {
      authCallback = callback;
      subscription = { unsubscribe() {} };
      return { data: { subscription } };
    };
    client.auth.resetPasswordForEmail = async (email, options) => {
      request = { email, options };
      return { error: null };
    };
    client.auth.updateUser = async ({ password }) => {
      passwordUpdates += 1;
      assert.equal(password, "new-password");
      authCallback("USER_UPDATED", session);
      await Promise.resolve();
      assert.match(app.innerHTML, /id="password-recovery-form"/);
      session = null;
      return { data: { user: { id: "invited-user" } }, error: null };
    };

    await initializeAuth();
    assert.match(app.innerHTML, /Forgot password\?/);
    listeners.click({ target: { closest: () => ({ dataset: { action: "forgot-password" } }) } });
    assert.match(app.innerHTML, /same browser/);
    listeners.submit({ target: resetForm, preventDefault() {} });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(request, { email: "invited@example.test", options: { redirectTo: "https://app.example.test/" } });
    assert.equal(status.hidden, false);
    client.auth.resetPasswordForEmail = async () => ({ error: new Error("Email service unavailable") });
    listeners.submit({ target: resetForm, preventDefault() {} });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(status.hidden, true);
    assert.match(error.textContent, /Email service unavailable/);

    session = { user: { id: "invited-user" } };
    authCallback("PASSWORD_RECOVERY", session);
    assert.match(app.innerHTML, /id="password-recovery-form"/);
    authCallback("TOKEN_REFRESHED", session);
    await Promise.resolve();
    assert.match(app.innerHTML, /id="password-recovery-form"/);
    disposeAuth();
    app.innerHTML = "";
    await initializeAuth();
    assert.match(app.innerHTML, /id="password-recovery-form"/);
    recoveryForm.fields.password = "short";
    listeners.submit({ target: recoveryForm, preventDefault() {} });
    await Promise.resolve();
    assert.equal(passwordUpdates, 0);
    assert.match(error.textContent, /at least 8 characters/);
    recoveryForm.fields.password = "new-password";
    recoveryForm.fields["confirm-password"] = "different";
    listeners.submit({ target: recoveryForm, preventDefault() {} });
    await Promise.resolve();
    assert.equal(passwordUpdates, 0);
    assert.match(error.textContent, /don't match/);
    recoveryForm.fields["confirm-password"] = "new-password";
    listeners.submit({ target: recoveryForm, preventDefault() {} });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(passwordUpdates, 1);
    assert.equal(sessionStorage.getItem("finance-hub-password-recovery-user"), null);
    assert.match(app.innerHTML, /Welcome back/);
    disposeAuth();

    location.href = "https://app.example.test/?code=unusable&sb_flow_id=synthetic";
    await initializeAuth();
    assert.match(app.innerHTML, /Reset your password/);
    assert.match(error.textContent, /invalid, expired, or was opened in a different browser/);
    assert.equal(location.href, "https://app.example.test/");
    disposeAuth();
    location.href = "https://app.example.test/#error=access_denied&error_code=otp_expired";
    await initializeAuth();
    assert.match(error.textContent, /invalid, expired, or was opened in a different browser/);
    assert.equal(location.href, "https://app.example.test/");
    disposeAuth();
  } finally {
    await server.close();
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = originalKey;
  }
});
