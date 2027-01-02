import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

test("demo pages omit the sample action lab while retaining Quick Add", async () => {
  const globals = ["document", "window", "sessionStorage"];
  const originals = new Map(globals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  const listeners = {};
  const app = { innerHTML: "" };
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    readyState: "loading",
    addEventListener(name, callback) { listeners[name] = callback; },
    querySelector(selector) { return selector === "#app" ? app : null; }
  } });
  Object.defineProperty(globalThis, "window", { configurable: true, value: { scrollTo() {} } });
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: { setItem() {}, removeItem() {} } });
  try {
    const { showDemoShell, showAuthenticatedShell } = await server.ssrLoadModule("/src/app.js");
    showDemoShell();
    for (const page of ["overview", "expenses", "investments", "goals", "retirement", "liabilities", "protection"]) {
      listeners.click({ target: { closest(selector) { return selector === "[data-page]" ? { dataset: { page } } : null; } } });
      assert.doesNotMatch(app.innerHTML, /demo-action-lab|Try sample actions/);
      assert.match(app.innerHTML, /data-quick-add/);
    }
    showAuthenticatedShell({ id: "owner", email: "sample@example.invalid" }, null, { loading: true });
    assert.match(app.innerHTML, /data-quick-add/);
  } finally {
    await server.close();
    for (const name of globals) {
      const original = originals.get(name);
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    }
  }
});

test("investments navigation and Zerodha controls use the private workspace", async () => {
  const globals = ["document", "window", "sessionStorage"];
  const originals = new Map(globals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalKey = process.env.VITE_SUPABASE_ANON_KEY;
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "synthetic-public-key";
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  const listeners = {};
  const pending = [];
  const actions = [];
  const redirects = [];
  const app = { innerHTML: "" };
  const toast = { textContent: "", classList: { add() {}, remove() {} } };
  let client;
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    readyState: "loading",
    addEventListener(name, callback) { (listeners[name] ||= []).push(callback); },
    dispatchEvent(event) {
      for (const callback of listeners[event.type] || []) {
        const result = callback(event);
        if (result instanceof Promise) pending.push(result);
      }
    },
    querySelector(selector) { return selector === "#app" ? app : selector === "#toast" ? toast : null; },
    querySelectorAll() { return []; }
  } });
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    scrollTo() {},
    confirm() { return true; },
    location: { href: "https://example.invalid/", assign(url) { redirects.push(url); } }
  } });
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: { setItem() {}, removeItem() {} } });
  try {
    const { showAuthenticatedShell } = await server.ssrLoadModule("/src/app.js");
    const { getSupabaseClient } = await server.ssrLoadModule("/src/lib/supabase.js");
    const { initializeZerodhaRoutes } = await server.ssrLoadModule("/src/routes/zerodha.js");
    const { initializeCoinRoutes } = await server.ssrLoadModule("/src/routes/coin.js");
    client = getSupabaseClient();
    client.auth.stopAutoRefresh();
    const invoke = async (name, { body }) => {
      assert.equal(name, "kite");
      actions.push(body.action);
      if (body.action === "connect" && actions.length === 1) {
        return { data: { loginUrl: "https://kite.zerodha.com/connect/login" }, error: null };
      }
      return { data: { connected: true, equityHoldingCount: 1, holdingsCount: 1, sipCount: 0 }, error: null };
    };
    Object.defineProperty(client, "functions", { value: { invoke } });
    initializeZerodhaRoutes();
    initializeCoinRoutes();
    let refreshes = 0;
    document.addEventListener("financehub:refresh", () => { refreshes += 1; });
    const data = {
      profile: { onboarding_completed_at: "2026-01-01" },
      accounts: [], retirementAccounts: [], goals: [], goalAssetValues: [],
      holdings: [{ id: "manual", name: "Synthetic manual fund", symbol: "MANUAL", holding_type: "mutual_fund",
        quantity: 1, average_price: 10, current_price: 20, source: "manual" }]
    };
    const user = { id: "owner", email: "sample@example.invalid" };
    const click = (kind, value) => {
      const element = { dataset: { [kind]: value } };
      for (const callback of listeners.click) callback({ target: { closest(selector) {
        return selector === `[data-${kind}]` ? element : null;
      } } });
    };
    showAuthenticatedShell(user, data);
    const sidebar = app.innerHTML.split('<nav class="nav-list"')[1].split("</nav>")[0];
    const mobile = app.innerHTML.split('<nav class="mobile-nav"')[1].split("</nav>")[0];
    assert.match(sidebar, /data-page="investments"[^>]*>[\s\S]*?<span>Investments<\/span>/);
    assert.match(mobile, /class="mobile-more-panel"[\s\S]*data-page="investments"/);
    click("page", "investments");
    assert.match(app.innerHTML, /breadcrumb[^>]*>Finance Hub[\s\S]*?<strong>Investments<\/strong>/);
    assert.match(app.innerHTML, /Synthetic Manual Fund/i);
    assert.match(app.innerHTML, /data-action="connect">Connect account/);
    assert.doesNotMatch(app.innerHTML, /data-action="sync-coin"/);
    click("action", "connect");
    await Promise.all(pending.splice(0));
    assert.deepEqual(redirects, ["https://kite.zerodha.com/connect/login"]);

    data.accounts.push({ id: "broker", name: "Zerodha", account_type: "brokerage", provider: "zerodha", balance: 0 });
    showAuthenticatedShell(user, data);
    assert.match(app.innerHTML, /data-action="connect">Sync holdings/);
    assert.match(app.innerHTML, /data-action="sync-coin">Sync Coin data/);
    click("action", "connect");
    await Promise.all(pending.splice(0));
    click("action", "sync-coin");
    await Promise.all(pending.splice(0));
    click("action", "disconnect-zerodha");
    await Promise.all(pending.splice(0));
    assert.deepEqual(actions, ["connect", "connect", "sync-coin", "disconnect"]);
    assert.equal(refreshes, 3);
  } finally {
    if (client) await client.auth.dispose();
    await server.close();
    for (const name of globals) {
      const original = originals.get(name);
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    }
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = originalKey;
  }
});

test("Zerodha service reports safe function errors without exposing unexpected responses", async () => {
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalKey = process.env.VITE_SUPABASE_ANON_KEY;
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "synthetic-public-key";
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  let client;
  try {
    const { getSupabaseClient } = await server.ssrLoadModule("/src/lib/supabase.js");
    const { runZerodhaAction } = await server.ssrLoadModule("/src/services/zerodha.js");
    client = getSupabaseClient();
    let response;
    Object.defineProperty(client, "functions", { value: { async invoke() {
      return { data: null, error: { name: "FunctionsHttpError", context: response } };
    } } });
    response = Response.json({ error: "Missing server environment variable: KITE_API_KEY" }, { status: 400 });
    await assert.rejects(runZerodhaAction("connect"), /Missing server environment variable: KITE_API_KEY/);
    response = Response.json({ message: "Invalid JWT" }, { status: 401 });
    await assert.rejects(runZerodhaAction("connect"), /not authorized.*Sign in again/);
    response = Response.json({ error: "unexpected private details" }, { status: 500 });
    await assert.rejects(runZerodhaAction("connect"), (error) => (
      /HTTP 500/.test(error.message) && !error.message.includes("private details")
    ));
    response = new Response("not JSON", { status: 502 });
    await assert.rejects(runZerodhaAction("connect"), /HTTP 502/);
    response = Response.json({ error: "Your Kite session has expired. Use Sync holdings to sign in to Zerodha again, then retry Coin sync." }, { status: 400 });
    await assert.rejects(runZerodhaAction("sync-coin"), /Your Kite session has expired.*Sync holdings/);
    response = Response.json({ error: "Kite denied access to Coin data. Check your Kite API app permissions and subscription." }, { status: 400 });
    await assert.rejects(runZerodhaAction("sync-coin"), /Kite denied access.*permissions/);
    response = Response.json({ error: "Kite Coin mutual-fund holdings request failed (HTTP 503)." }, { status: 400 });
    await assert.rejects(runZerodhaAction("sync-coin"), /holdings request failed \(HTTP 503\)/);
  } finally {
    if (client) await client.auth.dispose();
    await server.close();
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = originalKey;
  }
});

test("retirement navigation opens the separate EPF passbook page", async () => {
  const globals = ["document", "window", "sessionStorage"];
  const originals = new Map(globals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  const listeners = {};
  const app = { innerHTML: "" };
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    readyState: "loading",
    addEventListener(name, callback) { listeners[name] = callback; },
    querySelector(selector) { return selector === "#app" ? app : null; },
    querySelectorAll() { return []; }
  } });
  Object.defineProperty(globalThis, "window", { configurable: true, value: { scrollTo() {} } });
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: { setItem() {}, removeItem() {} } });
  try {
    const { showAuthenticatedShell } = await server.ssrLoadModule("/src/app.js");
    const { getInvestmentWorkspaceData } = await server.ssrLoadModule("/src/modules/investments.js");
    showAuthenticatedShell({ id: "owner", email: "sample@example.invalid" }, {
      profile: { onboarding_completed_at: "2026-01-01" },
      retirementAccounts: [{ id: "epf-1", account_type: "epf", name: "EPF", balance: 0 }]
    });
    const sidebar = app.innerHTML.split('<nav class="nav-list"')[1].split("</nav>")[0];
    const mobile = app.innerHTML.split('<nav class="mobile-nav"')[1].split("</nav>")[0];
    assert.match(sidebar, /data-page="retirement"[^>]*>[\s\S]*?<span>Retirement<\/span>/);
    assert.match(mobile, /data-page="retirement"[^>]*>[\s\S]*?<span>Retirement<\/span>/);
    assert.doesNotMatch(mobile, /data-page="epf-passbook"/);
    const navigate = (page) => listeners.click({ target: { closest(selector) {
      return selector === "[data-page]" ? { dataset: { page } } : null;
    } } });
    navigate("epf-passbook");
    assert.equal(getInvestmentWorkspaceData().retirementAccounts[0].id, "epf-1");
    navigate("retirement");
    assert.match(app.innerHTML, /data-page="epf-passbook">Upload your EPF/);
    assert.doesNotMatch(app.innerHTML, /id="epf-passbook-form"/);
    navigate("epf-passbook");
    assert.match(app.innerHTML, /id="epf-passbook-form"/);
    assert.match(app.innerHTML, /name="passbook" type="file" accept="\.pdf,application\/pdf"/);
    assert.match(app.innerHTML, /value="epf-1">EPF/);
    assert.match(app.innerHTML, /data-page="retirement">Back to Retirement/);
    navigate("retirement");
    assert.doesNotMatch(app.innerHTML, /id="epf-passbook-form"/);
  } finally {
    await server.close();
    for (const name of globals) {
      const original = originals.get(name);
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    }
  }
});

test("view split navigates to the matching original payment without opening the editor", async () => {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  const listeners = {};
  const calls = [];
  const toast = { textContent: "", classList: { add() {}, remove() {} } };
  const row = (id) => ({
    dataset: { billSplitOriginal: id },
    hidden: false,
    scrollIntoView(options) { calls.push(["scroll", id, options]); },
    querySelector(selector) {
      assert.equal(selector, "[data-bill-split]");
      return { focus(options) { calls.push(["focus", id, options]); } };
    }
  });
  const rows = [row("first"), row("second")];
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    addEventListener(name, callback) { listeners[name] = callback; },
    querySelectorAll(selector) { return selector === "[data-bill-split-original]" ? rows : []; },
    querySelector(selector) { return selector === "#toast" ? toast : null; }
  } });
  try {
    const { initializeCreditBillSplitRoutes } = await server.ssrLoadModule("/src/routes/credit-bill-split.js");
    initializeCreditBillSplitRoutes();
    const clickView = (id) => listeners.click({ target: { closest(selector) {
      return selector === "[data-view-bill-split]" ? { dataset: { viewBillSplit: id } } : null;
    } } });
    clickView("second");
    assert.deepEqual(calls, [
      ["scroll", "second", { behavior: "smooth", block: "center" }],
      ["focus", "second", { preventScroll: true }]
    ]);
    rows[1].hidden = true;
    clickView("second");
    assert.match(toast.textContent, /Original split not found/);
    clickView("missing");
    assert.match(toast.textContent, /Original split not found/);
    assert.equal(calls.length, 2);
  } finally {
    await server.close();
    if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
    else delete globalThis.document;
  }
});

test("irrelevant bill allocations require the new RPC while existing splits keep working", async () => {
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalKey = process.env.VITE_SUPABASE_ANON_KEY;
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "synthetic-public-key";
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { getSupabaseClient } = await server.ssrLoadModule("/src/lib/supabase.js");
    const { saveCreditBillSplit } = await server.ssrLoadModule("/src/services/transactions.js");
    const client = getSupabaseClient();
    client.auth.getUser = async () => ({ data: { user: { id: "owner" } }, error: null });
    const calls = [];
    let error = null;
    client.rpc = async (name, args) => { calls.push({ name, args }); return { error }; };
    const normal = [{ kind: "expense", target: "fuel", amount: "100" }];
    const mixed = [{ kind: "expense", target: "fuel", amount: "70" }, { kind: "irrelevant", target: "ignore", amount: "30" }];
    await saveCreditBillSplit("bill", 100, normal, "owner");
    await saveCreditBillSplit("bill", 100, mixed, "owner");
    assert.deepEqual(calls.map(({ name }) => name), ["save_credit_bill_split_whole", "save_credit_bill_split_irrelevant"]);
    assert.deepEqual(calls[1].args.p_allocations, mixed);
    error = { code: "PGRST202" };
    await assert.rejects(saveCreditBillSplit("bill", 100, mixed, "owner"), /Irrelevant.*latest database migration/);
    await assert.rejects(saveCreditBillSplit("bill", 100, mixed, "other"), /session changed/i);
  } finally {
    await server.close();
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = originalKey;
  }
});

test("transaction reset requires the new atomic RPC and preserves the authenticated owner", async () => {
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalKey = process.env.VITE_SUPABASE_ANON_KEY;
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "synthetic-public-key";
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { getSupabaseClient } = await server.ssrLoadModule("/src/lib/supabase.js");
    const { deleteAllBankTransactions } = await server.ssrLoadModule("/src/services/transactions.js");
    const client = getSupabaseClient();
    client.auth.getUser = async () => ({ data: { user: { id: "owner" } }, error: null });
    let response = { data: 4, error: null };
    client.rpc = async (name, args) => {
      assert.equal(name, "reset_user_transactions");
      assert.deepEqual(args, { p_expected_user_id: "owner" });
      return response;
    };
    assert.equal(await deleteAllBankTransactions(), 4);
    response = { data: null, error: { code: "PGRST202" } };
    await assert.rejects(deleteAllBankTransactions(), /latest transaction reset migration/);
    response = { data: null, error: new Error("Reset failed") };
    await assert.rejects(deleteAllBankTransactions(), /Reset failed/);
  } finally {
    await server.close();
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = originalKey;
  }
});

test("completed statement retries check the matching account at scan and save", async () => {
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalKey = process.env.VITE_SUPABASE_ANON_KEY;
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "synthetic-public-key";
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { getSupabaseClient } = await server.ssrLoadModule("/src/lib/supabase.js");
    const { canRetryCompletedBankImport, claimDocumentImport } = await server.ssrLoadModule("/src/services/documents.js");
    const client = getSupabaseClient();
    client.auth.getUser = async () => ({ data: { user: { id: "owner" } }, error: null });
    let rows = [];
    let queryError = null;
    let existing = { status: "completed", document_kind: "bank", account_key: "bank-label:icici - 1234", updated_at: new Date().toISOString(), claim_token: "old-token" };
    const filtersSeen = [];
    client.from = (table) => {
      const filters = {};
      let update = null;
      return {
        select() { return this; },
        eq(field, value) { filters[field] = value; return this; },
        update(values) { update = values; return this; },
        order() { return this; },
        range(start, end) {
          assert.equal(table, "bank_transactions");
          filtersSeen.push({ ...filters });
          return Promise.resolve({ data: rows.slice(start, end + 1), error: queryError });
        },
        maybeSingle() {
          assert.equal(table, "document_imports");
          assert.equal(filters.user_id, "owner");
          if (!update) return Promise.resolve({ data: { ...existing }, error: null });
          if (filters.status !== existing.status || filters.claim_token !== existing.claim_token) {
            return Promise.resolve({ data: null, error: null });
          }
          existing = { ...existing, ...update };
          return Promise.resolve({ data: { file_hash: "hash" }, error: null });
        }
      };
    };
    const accountKey = "bank-label:icici - 1234";
    const request = { hash: "hash", kind: "bank", accountKey, retry: true, owner: "owner" };
    rows = [{ financial_account_id: null, account_label: "HDFC - 5678" }];
    assert.equal(await canRetryCompletedBankImport(existing, accountKey, "owner"), true);
    rows.push({ financial_account_id: null, account_label: "ICICI - 1234" });
    await assert.rejects(claimDocumentImport(request), /existing transactions changed/);
    assert.equal(existing.status, "completed");
    assert.equal(await canRetryCompletedBankImport(existing, accountKey, "owner"), false);
    await assert.rejects(canRetryCompletedBankImport(existing, "bank-label:other", "owner"), /different account/);
    rows = Array.from({ length: 1000 }, () => ({ financial_account_id: null, account_label: "HDFC - 5678" }));
    rows.push({ financial_account_id: null, account_label: "ICICI - 1234" });
    assert.equal(await canRetryCompletedBankImport(existing, accountKey, "owner"), false);
    assert.equal(await canRetryCompletedBankImport({ ...existing, account_key: "bank-id:account-1" }, "bank-id:account-1", "owner"), true);
    rows.push({ financial_account_id: "account-1", account_label: "Another label" });
    assert.equal(await canRetryCompletedBankImport({ ...existing, account_key: "bank-id:account-1" }, "bank-id:account-1", "owner"), false);
    rows = [];
    queryError = new Error("Cannot verify transactions");
    await assert.rejects(canRetryCompletedBankImport(existing, accountKey, "owner"), /Cannot verify/);
    queryError = null;
    assert.equal(await canRetryCompletedBankImport({ ...existing, document_kind: "epf" }, accountKey, "owner"), false);
    const claim = await claimDocumentImport(request);
    assert.equal(existing.status, "processing");
    assert.equal(existing.claim_token, claim.token);
    await assert.rejects(claimDocumentImport(request), /already being imported/);
    assert.ok(filtersSeen.every((filter) => filter.user_id === "owner"));
  } finally {
    await server.close();
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = originalKey;
  }
});

test("transaction edits wait for Save, match investment names case-insensitively and stay open on failure", async () => {
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalKey = process.env.VITE_SUPABASE_ANON_KEY;
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "synthetic-public-key";
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const listeners = {};
    const toast = { textContent: "", classList: { add() {}, remove() {} } };
    const fields = ["expense", "investment"].map((kind) => ({ dataset: { savedClassificationFields: kind }, hidden: kind !== "expense" }));
    const input = {
      value: "ppf account · recurring deposit (rd)",
      getAttribute() { return "asset-options"; }
    };
    const categoryInput = { value: "fuel", disabled: false };
    const select = {
      value: "expense", dataset: { transactionClassification: "t1" }, id: "",
      matches(selector) { return selector === ".transaction-classification-select"; },
      closest() { return { querySelectorAll: () => fields }; }
    };
    const editor = {
      hidden: true, style: {}, offsetHeight: 100,
      closest() { return container; },
      querySelector(selector) {
        return selector === ".transaction-classification-select" ? select
          : selector === "[data-transaction-investment]" ? input
            : selector === ".transaction-category-select" ? categoryInput : null;
      }
    };
    const container = {
      querySelector(selector) {
        return selector === ".transaction-classification-editor" ? editor
          : selector === ".transaction-edit-button" ? button : null;
      }
    };
    const button = {
      textContent: "Edit", isConnected: true, disabled: false,
      setAttribute() {},
      getBoundingClientRect() { return { left: 100, top: 100, bottom: 128 }; },
      closest(selector) {
        return selector === '[data-action="toggle-transaction-classification"]' ? button
          : selector === ".transaction-classification" ? container : null;
      }
    };
    const saveButton = {
      closest(selector) {
        return selector === '[data-action="save-transaction-classification"]' ? saveButton
          : selector === ".transaction-classification" ? container : null;
      }
    };
    let refreshed;
    const refresh = new Promise((resolve) => { refreshed = resolve; });
    globalThis.document = {
      addEventListener(name, callback) { (listeners[name] ||= []).push(callback); },
      dispatchEvent(event) { if (event.type === "financehub:refresh") refreshed(); },
      querySelector(selector) {
        return selector === "#toast" ? toast
          : selector === ".transaction-classification-editor:not([hidden])" && !editor.hidden ? editor : null;
      },
      querySelectorAll() { return []; },
      getElementById() {
        return { options: [{ value: "PPF ACCOUNT · Recurring Deposit (RD)", dataset: { investmentChoice: "account:a1" } }] };
      }
    };
    const { getSupabaseClient } = await server.ssrLoadModule("/src/lib/supabase.js");
    const { renderTransactions } = await server.ssrLoadModule("/src/modules/transactions.js");
    const { initializeTransactionRoutes } = await server.ssrLoadModule("/src/routes/transactions.js");
    const client = getSupabaseClient();
    globalThis.window = { innerWidth: 1000, innerHeight: 800, addEventListener() {} };
    client.auth.getUser = async () => ({ data: { user: { id: "synthetic-user" } }, error: null });
    const writes = [];
    let fail = false;
    client.from = () => {
      let columns = "";
      let saved = null;
      return {
        select(value) { columns = value; return this; },
        limit() { return Promise.resolve({ error: null }); },
        update(values) { saved = values; writes.push(values); return this; },
        eq() { return this; },
        maybeSingle() {
          if (fail) return Promise.resolve({ data: null, error: new Error("Synthetic save failure") });
          if (saved) return Promise.resolve({ data: { id: "t1", ...saved }, error: null });
          return Promise.resolve({ data: columns === "investment_holding_id" ? { investment_holding_id: null }
            : { direction: "debit", liability_id: null, investment_account_id: null, protection_category: null }, error: null });
        }
      };
    };
    renderTransactions({ demo: false, data: {
      accounts: [{ id: "a1", name: "Ppf Account", account_type: "rd", balance_type: "asset" }],
      liabilities: [], transactions: [{ id: "t1", transaction_date: "2026-12-01", description: "Synthetic",
        account_label: "Bank", direction: "debit", amount: 100, category: "ignore", transaction_classification: "expense" }]
    } });
    initializeTransactionRoutes();
    const click = () => listeners.click.at(-1)({ target: button });
    click();
    select.value = "investment";
    listeners.change.at(-1)({ target: select });
    assert.equal(writes.length, 0);
    assert.equal(button.textContent, "Save");
    assert.equal(fields[1].hidden, false);
    listeners.click.at(-1)({ target: saveButton });
    await Promise.race([refresh, new Promise((_, reject) => setTimeout(() => reject(new Error(`Save did not refresh: ${toast.textContent}`)), 3000))]);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(writes.length, 1);
    assert.equal(writes[0].investment_account_id, "a1");
    assert.equal(button.textContent, "Edit");
    assert.equal(editor.hidden, true);
    click();
    select.value = "expense";
    listeners.click.at(-1)({ target: saveButton });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(writes.length, 2);
    assert.deepEqual(writes[1], { category: "fuel", transaction_classification: "expense" });
    assert.equal(editor.hidden, true);
    fail = true;
    click();
    select.value = "investment";
    click();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(editor.hidden, false);
    assert.equal(button.textContent, "Save");
    assert.match(toast.textContent, /Synthetic save failure/);
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
    await server.close();
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = originalKey;
  }
});

test("category updates verify the persisted owner-scoped transaction", async () => {
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalKey = process.env.VITE_SUPABASE_ANON_KEY;
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "synthetic-public-key";
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { getSupabaseClient } = await server.ssrLoadModule("/src/lib/supabase.js");
    const { updateBankTransactionCategory } = await server.ssrLoadModule("/src/services/transactions.js");
    const client = getSupabaseClient();
    client.auth.getUser = async () => ({ data: { user: { id: "synthetic-user" } }, error: null });
    let updated = null;
    let missing = false;
    client.from = () => {
      let columns = "";
      let writing = false;
      return {
        select(value) { columns = value; return this; },
        limit() { return Promise.resolve({ error: null }); },
        eq() { return this; },
        update(value) { updated = value; writing = true; return this; },
        maybeSingle() {
          if (writing) return Promise.resolve({ data: missing ? null : { id: "t1", ...updated }, error: null });
          return Promise.resolve({ data: columns === "investment_holding_id" ? { investment_holding_id: null }
            : { direction: "debit", liability_id: null, investment_account_id: null, protection_category: null }, error: null });
        }
      };
    };
    await updateBankTransactionCategory("t1", "fuel");
    assert.deepEqual(updated, { category: "fuel", transaction_classification: "expense" });
    missing = true;
    await assert.rejects(updateBankTransactionCategory("t1", "groceries"), /Could not verify/);
  } finally {
    await server.close();
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = originalKey;
  }
});

test("investment saving permits unassigned savings but requires goals for deposits", async () => {
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalKey = process.env.VITE_SUPABASE_ANON_KEY;
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "synthetic-public-key";
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { getSupabaseClient } = await server.ssrLoadModule("/src/lib/supabase.js");
    const { createFinancialGoal, saveFinancialAssetWithGoal } = await server.ssrLoadModule("/src/services/finance.js");
    const client = getSupabaseClient();
    client.auth.getUser = async () => ({ data: { user: { id: "owner" } }, error: null });
    let captured;
    client.rpc = async (name, args) => {
      captured = { name, args };
      return { data: { asset_id: "asset-1", goal_id: args.p_goal_id || (args.p_new_goal ? "goal-1" : null) }, error: null };
    };
    const asset = { name: "House", current_value: 1000 };
    await saveFinancialAssetWithGoal({ assetType: "savings_account", asset });
    assert.equal(captured.args.p_asset_type, "savings_account");
    assert.equal(captured.args.p_goal_id, null);
    assert.equal(captured.args.p_new_goal, null);
    await assert.rejects(saveFinancialAssetWithGoal({ assetType: "rd", asset }), /Choose an existing goal/);
    await assert.rejects(saveFinancialAssetWithGoal({ assetType: "rd", asset, keepGoalAllocations: true }), /Choose an existing goal/);
    const result = await saveFinancialAssetWithGoal({
      assetType: "rd", asset, newGoal: { name: "House", target_amount: 5000 }
    });
    assert.equal(result.goal_id, "goal-1");
    assert.equal(captured.args.p_asset.name, "House");
    assert.equal(captured.args.p_new_goal.name, "House");
    const datedGoal = { name: "House", target_amount: 5000, wealth_type: "planned",
      start_date: "2026-01-01", target_date: "2030-01-01" };
    await saveFinancialAssetWithGoal({ assetType: "rd", asset, newGoal: datedGoal, expectedUserId: "owner" });
    assert.equal(captured.name, "save_asset_with_goal_dates");
    assert.equal(captured.args.p_new_goal.start_date, datedGoal.start_date);
    assert.equal(captured.args.p_expected_user_id, "owner");
    await assert.rejects(saveFinancialAssetWithGoal({
      assetType: "rd", asset, newGoal: { ...datedGoal, target_date: "2025-01-01" }
    }), /End date must be on or after/);
    client.rpc = async () => ({ data: null, error: { code: "PGRST202" } });
    await assert.rejects(saveFinancialAssetWithGoal({ assetType: "rd", asset, newGoal: datedGoal }), /Goal start dates are not installed/);
    let insertError = { code: "PGRST204", message: "Could not find the 'start_date' column" };
    client.from = () => ({ insert: () => ({ select: () => ({ single: async () => ({ error: insertError }) }) }) });
    await assert.rejects(createFinancialGoal(datedGoal), /Goal start dates are not installed/);
    insertError = { code: "PGRST204", message: "Could not find another column" };
    await assert.rejects(createFinancialGoal(datedGoal), (error) => error === insertError);
  } finally {
    await server.close();
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = originalKey;
  }
});

test("changing from savings to a deposit restores mandatory goal selection", async () => {
  const globals = ["document", "window"];
  const originals = new Map(globals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const listeners = {};
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    readyState: "loading",
    addEventListener(name, callback) { (listeners[name] ||= []).push(callback); }
  } });
  Object.defineProperty(globalThis, "window", { configurable: true, value: {} });
  try {
    const { initializeInvestmentRoutes } = await server.ssrLoadModule("/src/routes/investments.js");
    initializeInvestmentRoutes();
    const type = { value: "savings_account" };
    const noGoal = { disabled: false, hidden: false };
    const goalMode = { value: "no_goal", querySelector() { return noGoal; } };
    const goalId = { options: [{}, {}], required: false };
    const existing = { hidden: true, querySelector() { return goalId; } };
    const goalName = { name: "goalName", required: false };
    const newFields = { hidden: true, querySelectorAll() { return [goalName]; } };
    const help = { textContent: "" };
    const groups = ["deposits", "holdings", "retirement"].map((name) => ({
      dataset: { assetFields: name }, hidden: false, querySelectorAll() { return []; }
    }));
    const form = {
      elements: { goalMode, goalId },
      querySelector(selector) {
        return {
          "#investment-asset-type": type,
          ".asset-existing-goal-field": existing,
          '[data-goal-fields="create_new"]': newFields,
          "[data-goal-help]": help
        }[selector];
      },
      querySelectorAll() { return groups; }
    };
    const change = () => {
      for (const listener of listeners.change) listener({ target: { form, matches() { return true; } } });
    };
    change();
    assert.equal(goalMode.value, "no_goal");
    assert.equal(goalId.required, false);
    type.value = "rd";
    change();
    assert.equal(goalMode.value, "existing");
    assert.equal(noGoal.disabled, true);
    assert.equal(goalId.required, true);
    assert.equal(existing.hidden, false);
    type.value = "savings_account";
    goalMode.value = "no_goal";
    change();
    assert.equal(noGoal.disabled, false);
    assert.equal(goalId.required, false);
    assert.equal(existing.hidden, true);
    goalId.options = [{}];
    type.value = "fd";
    change();
    assert.equal(goalMode.value, "create_new");
    assert.equal(newFields.hidden, false);
    assert.equal(goalName.required, true);
  } finally {
    await server.close();
    for (const name of globals) {
      const original = originals.get(name);
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    }
  }
});

test("funding schedule saves enforce the current session and surface RPC failures", async () => {
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalKey = process.env.VITE_SUPABASE_ANON_KEY;
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "synthetic-public-key";
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { getSupabaseClient } = await server.ssrLoadModule("/src/lib/supabase.js");
    const { saveInvestmentFundingSchedule } = await server.ssrLoadModule("/src/services/finance.js");
    const client = getSupabaseClient();
    client.auth.getUser = async () => ({ data: { user: { id: "owner" } }, error: null });
    let rpcError = null;
    const calls = [];
    client.rpc = async (name, args) => { calls.push({ name, args }); return { error: rpcError }; };
    const schedule = { frequency: "monthly", amount: 100, first_due_date: "2027-01-05" };
    await assert.rejects(saveInvestmentFundingSchedule("asset", schedule, "other"), /session changed/);
    assert.equal(calls.length, 0);
    await saveInvestmentFundingSchedule("asset", schedule, "owner");
    assert.deepEqual(calls[0], { name: "save_investment_funding_schedule", args: {
      p_asset_id: "asset", p_frequency: "monthly", p_amount: 100, p_first_due_date: "2027-01-05"
    } });
    rpcError = { code: "PGRST202" };
    await assert.rejects(saveInvestmentFundingSchedule("asset", schedule, "owner"), /latest database migration/);
    rpcError = new Error("Write failed");
    await assert.rejects(saveInvestmentFundingSchedule("asset", schedule, "owner"), /Write failed/);
  } finally {
    await server.close();
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = originalKey;
  }
});

test("loads linked goals without depending on the removed health settings", async () => {
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalKey = process.env.VITE_SUPABASE_ANON_KEY;
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "synthetic-public-key";
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { getSupabaseClient } = await server.ssrLoadModule("/src/lib/supabase.js");
    const { loadFinanceWorkspace } = await server.ssrLoadModule("/src/services/finance.js");
    const { renderDashboard } = await server.ssrLoadModule("/src/modules/dashboard.js");
    const { renderGoals } = await server.ssrLoadModule("/src/modules/goals.js");
    const client = getSupabaseClient();
    client.auth.getUser = async () => ({ data: { user: { id: "synthetic-user" } }, error: null });
    const transactions = [];
    for (const offset of [-3, -2, -1]) {
      const month = new Date();
      month.setDate(1);
      month.setMonth(month.getMonth() + offset);
      const date = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}-05`;
      transactions.push(
        { transaction_date: date, direction: "credit", amount: 100000 },
        { transaction_date: date, direction: "debit", amount: 10000, category: "groceries" },
        { transaction_date: date, direction: "debit", amount: 1000, investment_account_id: "account-1" }
      );
    }
    const records = {
      profiles: { id: "synthetic-user", onboarding_completed_at: "2026-01-01" },
      financial_accounts: [{ id: "account-1", account_type: "savings_account", balance_type: "asset", balance: 100000 }],
      financial_goals: [{ id: "goal-1", name: "Synthetic goal", status: "active", target_amount: 200000 }],
      goal_asset_values: [{ id: "asset-1", financial_account_id: "account-1", asset_type: "savings_account", current_value: 100000 }],
      asset_allocations: [{ goal_id: "goal-1", goal_asset_id: "asset-1", allocation_percent: 100 }],
      bank_transactions: transactions,
      retirement_balance_comparisons: [{ retirement_account_id: "epf", previous_balance: 100, current_balance: 150 }],
      protection_policies: [{ category: "term_insurance", coverage_amount: 13000000 }]
    };
    records.investment_funding_schedules = [{ goal_asset_id: "asset-1", frequency: "flexible", amount: null, first_due_date: null }];
    const writes = [];
    const accessedTables = [];
    let comparisonError = null;
    let estimateError = null;
    let fundingError = null;
    client.from = (table) => {
      accessedTables.push(table);
      let columns;
      const result = () => ({ data: table === "profiles" || columns === "*" ? records[table] ?? [] : [],
        error: table === "investment_funding_schedules" ? fundingError : table === "retirement_balance_comparisons" ? comparisonError
          : table === "quick_transactions" && columns === "estimate_holding_id,estimate_active" ? estimateError : null });
      const query = {
        select(value) { columns = value; return this; },
        eq() { return this; },
        order() { return this; },
        range() { return this; },
        limit() { return this; },
        maybeSingle() { return Promise.resolve(result()); },
        upsert(value) { writes.push({ table, value }); return Promise.resolve({ error: null }); },
        then(resolve, reject) { return Promise.resolve(result()).then(resolve, reject); }
      };
      return query;
    };

    const workspace = await loadFinanceWorkspace();
    assert.equal(workspace.profile.id, "synthetic-user");
    assert.equal(workspace.goals[0].name, "Synthetic goal");
    assert.equal(workspace.goals[0].current_amount, 100000);
    assert.equal(workspace.goals[0].linked_assets[0].id, "asset-1");
    assert.equal(workspace.retirementBalanceComparisonsAvailable, true);
    assert.equal(workspace.retirementBalanceComparisons[0].current_balance, 150);
    assert.equal(workspace.fundingSchedulesAvailable, true);
    assert.equal(workspace.fundingSchedules[0].frequency, "flexible");
    assert.match(renderDashboard({ demo: false, data: workspace }), /Synthetic Goal/);
    assert.equal(writes.some((item) => item.table === "financial_health_snapshots"), false);
    assert.equal(accessedTables.some((table) => table.startsWith("financial_health_")), false);
    records.investment_holdings = [{ id: "fund", name: "Fund", source: "zerodha_coin", holding_type: "mutual_fund",
      quantity: 1, average_price: 158996, current_price: 161092 }];
    records.goal_asset_values.push({ id: "asset-2", investment_holding_id: "fund", asset_type: "mutual_fund", current_value: 161092 });
    records.asset_allocations.push({ goal_id: "goal-1", goal_asset_id: "asset-2", allocation_percent: 100 });
    records.financial_goals[0].target_amount = 265000;
    records.quick_transactions = [{ id: "quick", transaction_type: "investment", category: "mutual_fund",
      transaction_date: "2026-12-01", amount: 10000, goal_id: "goal-1", estimate_holding_id: "fund", estimate_active: true }];
    const estimated = await loadFinanceWorkspace();
    assert.equal(estimated.holdings[0].pending_estimate, 10000);
    assert.equal(estimated.goalAssetValues.find((asset) => asset.id === "asset-2").current_value, 171092);
    assert.equal(estimated.goals[0].current_amount, 271092);
    assert.equal(estimated.quickInvestmentEstimatesAvailable, true);
    assert.match(renderGoals({ demo: false, data: estimated }), /Estimated target reached/);
    assert.match(renderGoals({ demo: false, data: estimated }), /Includes a broker estimate/);
    records.quick_transactions.push({ id: "quick-2", transaction_type: "investment", category: "sip",
      transaction_date: "2026-12-01", amount: 2500, goal_id: "goal-1", estimate_holding_id: "fund", estimate_active: true });
    const multiple = await loadFinanceWorkspace();
    assert.equal(multiple.holdings[0].pending_estimate, 12500);
    assert.equal(multiple.goals[0].current_amount, 273592);
    records.quick_transactions[0].estimate_active = false;
    const removed = await loadFinanceWorkspace();
    assert.equal(removed.holdings[0].pending_estimate, 2500);
    assert.equal(removed.goals[0].current_amount, 263592);
    records.quick_transactions = [];
    estimateError = { code: "PGRST204", message: "Could not find the estimate_active column" };
    const withoutEstimates = await loadFinanceWorkspace();
    assert.equal(withoutEstimates.quickInvestmentEstimatesAvailable, false);
    estimateError = Object.assign(new Error("Estimate probe failed"), { code: "OTHER" });
    await assert.rejects(loadFinanceWorkspace(), /Estimate probe failed/);
    estimateError = null;
    fundingError = { code: "PGRST205", message: "investment_funding_schedules not found" };
    const withoutFunding = await loadFinanceWorkspace();
    assert.equal(withoutFunding.fundingSchedulesAvailable, false);
    assert.deepEqual(withoutFunding.fundingSchedules, []);
    fundingError = Object.assign(new Error("Funding schedule load failed"), { code: "OTHER" });
    await assert.rejects(loadFinanceWorkspace(), /Funding schedule load failed/);
    fundingError = null;
    comparisonError = { code: "PGRST205", message: "Table not found" };
    const withoutMigration = await loadFinanceWorkspace();
    assert.equal(withoutMigration.retirementBalanceComparisonsAvailable, false);
    assert.deepEqual(withoutMigration.retirementBalanceComparisons, []);
    comparisonError = Object.assign(new Error("Unexpected database failure"), { code: "OTHER" });
    await assert.rejects(loadFinanceWorkspace(), /Unexpected database failure/);
  } finally {
    await server.close();
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = originalKey;
  }
});

test("statement imports report the individual rows skipped by the database", async () => {
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalKey = process.env.VITE_SUPABASE_ANON_KEY;
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "synthetic-public-key";
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { getSupabaseClient } = await server.ssrLoadModule("/src/lib/supabase.js");
    const { importBankTransactions, addSkippedBankTransactions } = await server.ssrLoadModule("/src/services/transactions.js");
    const client = getSupabaseClient();
    client.auth.getUser = async () => ({ data: { user: { id: "synthetic-user" } }, error: null });
    let captured;
    let skipAll = false;
    let insertAll = false;
    let manualMode = false;
    const savedKeys = new Set();
    client.from = (table) => {
      assert.equal(table, "bank_transactions");
      return {
        upsert(records, options) {
          captured = records;
          assert.deepEqual(options, { onConflict: "user_id,dedupe_key", ignoreDuplicates: true });
          return {
            select(columns) {
              assert.equal(columns, "dedupe_key");
              if (manualMode) {
                const added = records.filter((record) => !savedKeys.has(record.dedupe_key));
                for (const record of added) savedKeys.add(record.dedupe_key);
                return Promise.resolve({ data: added.map(({ dedupe_key }) => ({ dedupe_key })), error: null });
              }
              if (insertAll) return Promise.resolve({ data: records.map(({ dedupe_key }) => ({ dedupe_key })), error: null });
              return Promise.resolve({ data: skipAll ? [] : [{ dedupe_key: records[1].dedupe_key }], error: null });
            }
          };
        },
        select() {
          return {
            eq() {
              return {
                in(_column, keys) {
                  return Promise.resolve({ data: captured.filter((record) => keys.includes(record.dedupe_key)), error: null });
                }
              };
            }
          };
        }
      };
    };
    const transaction = {
      transaction_date: "2026-12-01", description: "Synthetic debit", direction: "debit",
      amount: 100, category: "groceries", transaction_classification: "expense"
    };
    insertAll = true;
    const newImport = await importBankTransactions({
      accountId: "synthetic-account", accountLabel: "Synthetic bank", transactions: [transaction]
    });
    assert.equal(newImport.inserted, 1);
    assert.equal(newImport.duplicates, 0);
    assert.deepEqual(newImport.duplicateTransactions, []);
    insertAll = false;
    const result = await importBankTransactions({
      accountId: "synthetic-account", accountLabel: "Synthetic bank",
      transactions: [transaction, { ...transaction }]
    });
    assert.notEqual(captured[0].dedupe_key, captured[1].dedupe_key);
    assert.equal(result.inserted, 1);
    assert.equal(result.duplicates, 1);
    assert.equal(result.duplicateTransactions[0].description, transaction.description);
    assert.equal(result.duplicateTransactions[0].existing.description, transaction.description);
    assert.notEqual(result.freshRecords[0].dedupe_key, captured[0].dedupe_key);
    assert.equal(result.freshRecords[0].user_id, "synthetic-user");
    manualMode = true;
    await assert.rejects(addSkippedBankTransactions(result.freshRecords, "another-user"), /session changed/i);
    await addSkippedBankTransactions(result.freshRecords, "synthetic-user");
    await addSkippedBankTransactions(result.freshRecords, "synthetic-user");
    assert.equal(savedKeys.size, 1);
    manualMode = false;
    skipAll = true;
    const investment = {
      ...transaction, category: null, transaction_classification: "investment", investment_account_id: "synthetic-investment"
    };
    const duplicateInvestment = await importBankTransactions({
      accountId: "synthetic-account", accountLabel: "Synthetic bank", transactions: [investment]
    });
    assert.equal(duplicateInvestment.inserted, 0);
    assert.equal(duplicateInvestment.duplicates, 1);
    assert.equal(duplicateInvestment.duplicateTransactions[0].description, investment.description);
  } finally {
    await server.close();
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = originalKey;
  }
});

test("automatic bank account lookup is scoped to the signed-in user", async () => {
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalKey = process.env.VITE_SUPABASE_ANON_KEY;
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "synthetic-public-key";
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { getSupabaseClient } = await server.ssrLoadModule("/src/lib/supabase.js");
    const { listBankDocumentBindings } = await server.ssrLoadModule("/src/services/documents.js");
    const client = getSupabaseClient();
    client.auth.getUser = async () => ({ data: { user: { id: "synthetic-user" } }, error: null });
    const filters = [];
    const bindings = [
      { account_key: "bank-id:1", institution: "HDFC Bank", account_suffix: "1234" },
      { account_key: "bank-id:2", institution: "HDFC Bank", account_suffix: "5678" }
    ];
    client.from = (table) => {
      assert.equal(table, "document_account_bindings");
      return {
        select() { return this; },
        eq(field, value) { filters.push([field, value]); return this; },
        like(field, value) { filters.push([field, value]); return this; },
        order(field) { filters.push(["order", field]); return this; },
        range(start, end) {
          filters.push(["range", start, end]);
          return Promise.resolve({ data: bindings.slice(start, start + 1), error: null });
        }
      };
    };
    assert.deepEqual(await listBankDocumentBindings("synthetic-user"), bindings);
    assert.deepEqual(filters, [0, 1, 2].flatMap((offset) => [
      ["user_id", "synthetic-user"], ["account_key", "bank-%"],
      ["order", "account_key"], ["range", offset, offset + 999]
    ]));
    await assert.rejects(listBankDocumentBindings("different-user"), /session changed/);
  } finally {
    await server.close();
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = originalKey;
  }
});

test("policy edit saves the selected type and reports failures without closing", async () => {
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalKey = process.env.VITE_SUPABASE_ANON_KEY;
  const originalDocument = globalThis.document;
  const originalFormData = globalThis.FormData;
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "synthetic-public-key";
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const listeners = {};
    let refreshed;
    const refresh = new Promise((resolve) => { refreshed = resolve; });
    let failed;
    const failure = new Promise((resolve) => { failed = resolve; });
    async function waitFor(promise) {
      let timer;
      try {
        return await Promise.race([promise, new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("Policy update did not complete.")), 3000);
        })]);
      } finally {
        clearTimeout(timer);
      }
    }
    const toast = { classList: { add() {}, remove() {} } };
    const errorElement = {
      hidden: true,
      set textContent(value) { if (value.includes("Apply the latest Supabase migration")) failed(value); }
    };
    globalThis.document = {
      addEventListener(name, callback) { (listeners[name] ||= []).push(callback); },
      dispatchEvent(event) { if (event.type === "financehub:refresh") refreshed(); },
      querySelector() { return toast; }
    };
    const { getSupabaseClient } = await server.ssrLoadModule("/src/lib/supabase.js");
    const { renderProtection } = await server.ssrLoadModule("/src/modules/protection.js");
    const { initializeProtectionRoutes } = await server.ssrLoadModule("/src/routes/protection.js");
    const { calculateFinancialHealth } = await server.ssrLoadModule("/src/models/financial-health.js");
    const client = getSupabaseClient();
    client.auth.getUser = async () => ({ data: { user: { id: "synthetic-user" } }, error: null });
    const policy = { id: "policy-1", category: "health_insurance", provider: "Synthetic insurer",
      coverage_amount: 500000, premium_amount: 1000, premium_frequency: "yearly", nominee: "Retained" };
    const updates = [];
    let updateError = null;
    const query = {
      update(values) { updates.push({ values, filters: [] }); return this; },
      eq(key, value) { updates.at(-1).filters.push([key, value]); return this; },
      select() { return this; },
      single() {
        return Promise.resolve({ data: updateError ? null : { ...policy, ...updates.at(-1).values }, error: updateError });
      }
    };
    client.from = (table) => {
      assert.equal(table, "protection_policies");
      return query;
    };
    const html = renderProtection({ demo: false, data: { protectionPolicies: [policy] } });
    assert.doesNotMatch(html, /data-policy-insurance-type/);
    initializeProtectionRoutes();
    const button = { disabled: false, isConnected: true };
    const dialog = {
      dataset: { policyId: policy.id }, closed: false,
      close() { this.closed = true; },
      querySelector() { return errorElement; }
    };
    const form = {
      id: "protection-policy-form",
      closest() { return dialog; },
      querySelector() { return button; }
    };
    const values = new originalFormData();
    for (const [key, value] of Object.entries(policy)) values.set(key, String(value));
    values.set("insurance_type", "corporate_term_insurance");
    globalThis.FormData = class { constructor() { return values; } };
    listeners.submit.forEach((listener) => listener({ target: form, preventDefault() {} }));
    await waitFor(refresh);
    assert.equal(updates[0].values.insurance_type, "corporate_term_insurance");
    assert.deepEqual(updates[0].filters, [["id", "policy-1"], ["user_id", "synthetic-user"]]);
    assert.equal(dialog.closed, true);
    assert.equal(policy.category, "health_insurance");
    assert.equal(policy.coverage_amount, 500000);
    assert.equal(policy.nominee, "Retained");
    const refreshedPolicies = [{ ...policy, ...updates[0].values }, { category: "health_insurance" }];
    const health = calculateFinancialHealth({ protectionPolicies: refreshedPolicies });
    assert.equal(health.parts.find((part) => part.label === "Insurance protection").score, 16);
    renderProtection({ demo: false, data: { protectionPolicies: [{ ...policy, insurance_type: "corporate_term_insurance" }] } });
    updateError = { code: "42703", message: "column does not exist" };
    dialog.closed = false;
    values.set("insurance_type", "health_insurance");
    listeners.submit.forEach((listener) => listener({ target: form, preventDefault() {} }));
    assert.match(await waitFor(failure), /migration/);
    assert.equal(dialog.closed, false);
    assert.equal(button.disabled, false);
  } finally {
    globalThis.FormData = originalFormData;
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
    await server.close();
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = originalKey;
  }
});

test("Quick Add confirmation verifies the persisted owner-scoped link before succeeding", async () => {
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalKey = process.env.VITE_SUPABASE_ANON_KEY;
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "synthetic-public-key";
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { getSupabaseClient } = await server.ssrLoadModule("/src/lib/supabase.js");
    const { changeQuickStatementLink } = await server.ssrLoadModule("/src/services/transactions.js");
    const client = getSupabaseClient();
    client.auth.getUser = async () => ({ data: { user: { id: "synthetic-user" } }, error: null });
    let storedId = null;
    let readError = null;
    let rpcError = null;
    const filters = [];
    client.rpc = async () => ({ error: rpcError });
    client.from = (table) => {
      assert.equal(table, "quick_transactions");
      return {
        select(column) { assert.equal(column, "statement_transaction_id"); return this; },
        eq(field, value) { filters.push([field, value]); return this; },
        async maybeSingle() { return { data: { statement_transaction_id: storedId }, error: readError }; }
      };
    };
    await assert.rejects(changeQuickStatementLink("link", "q1", "s1", "synthetic-user"), /Could not verify/);
    assert.deepEqual(filters, [["user_id", "synthetic-user"], ["id", "q1"]]);
    storedId = "s1";
    await changeQuickStatementLink("link", "q1", "s1", "synthetic-user");
    storedId = null;
    await changeQuickStatementLink("unlink", "q1", null, "synthetic-user");
    readError = new Error("Synthetic read failure");
    await assert.rejects(changeQuickStatementLink("link", "q1", "s1", "synthetic-user"),
      (error) => /Could not verify/.test(error.message) && error.cause === readError);
    rpcError = { code: "PGRST202" };
    await assert.rejects(changeQuickStatementLink("link", "q1", "s1", "synthetic-user"), /matching migration/);
  } finally {
    await server.close();
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = originalKey;
  }
});
