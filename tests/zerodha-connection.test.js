import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { transformWithEsbuild } from "vite";
import { kiteConnectionNeedsLogin } from "../supabase/functions/_shared/kite-connection.js";
import { parseZerodhaActionResult } from "../src/models/zerodha.js";

test("Coin sync rejects expired sessions and failed holdings without updating saved sync status", async () => {
  const originalDeno = Object.getOwnPropertyDescriptor(globalThis, "Deno");
  const originalFetch = globalThis.fetch;
  Object.defineProperty(globalThis, "Deno", { configurable: true, value: { env: { get(name) {
    if (name === "KITE_TOKEN_ENCRYPTION_KEY") return btoa(String.fromCharCode(...new Uint8Array(32)));
    if (name === "KITE_API_KEY") return "synthetic-key";
    return undefined;
  } } } });
  try {
    const source = await readFile(new URL("../supabase/functions/_shared/kite.ts", import.meta.url), "utf8");
    const { code } = await transformWithEsbuild(source, "kite.ts");
    const clientUrl = `data:text/javascript,${encodeURIComponent("export function createClient() { throw new Error('Unexpected client creation'); }")}`;
    const helperUrl = new URL("../supabase/functions/_shared/kite-connection.js", import.meta.url).href;
    const module = await import(`data:text/javascript,${encodeURIComponent(code.replace("npm:@supabase/supabase-js@2", clientUrl).replace("./kite-connection.js", helperUrl))}`);
    const connection = { mode: "live", token_expires_at: "2020-01-01T00:00:00Z",
      encrypted_access_token: await module.encryptAccessToken("synthetic-token") };
    let writes = 0;
    const requests = [];
    const admin = { from(table) {
      assert.equal(table, "zerodha_connections");
      return { select() { return this; }, eq() { return this; },
        async maybeSingle() { return { data: connection, error: null }; },
        update() { writes += 1; return this; },
        then(resolve) { return Promise.resolve({ error: null }).then(resolve); } };
    } };
    let failureType = "TokenException";
    let failedPath = "/mf/holdings";
    globalThis.fetch = async (url) => {
      requests.push(new URL(url).pathname);
      if (new URL(url).pathname === failedPath) return Response.json({ status: "error", error_type: failureType, message: "Untrusted provider details" }, { status: failureType === "ServerError" ? 500 : 403 });
      return Response.json({ status: "success", data: [] });
    };
    await assert.rejects(module.syncCoinHoldings(admin, "owner"), /Your Kite session has expired.*Sync holdings/);
    assert.equal(requests.length, 0);
    connection.token_expires_at = "2099-01-01T00:00:00Z";
    await assert.rejects(module.syncCoinHoldings(admin, "owner"), /Your Kite session has expired/);
    assert.deepEqual(requests, ["/mf/holdings"]);
    assert.equal(writes, 0);
    failureType = "PermissionException";
    await assert.rejects(module.syncCoinHoldings(admin, "owner"), /Kite denied access.*permissions/);
    failureType = "ServerError";
    await assert.rejects(module.syncCoinHoldings(admin, "owner"), /holdings request failed \(HTTP 500\)/);
    assert.equal(writes, 0);
    failedPath = "";
    const empty = await module.syncCoinHoldings(admin, "owner");
    assert.equal(empty.holdingsCount, 0);
    assert.equal(empty.warnings, undefined);
    assert.equal(writes, 1);
    failedPath = "/mf/sips";
    const partial = await module.syncCoinHoldings(admin, "owner");
    assert.match(partial.warnings[0], /SIP sync failed.*HTTP 500/);
    assert.equal(writes, 2);
    failureType = "TokenException";
    await assert.rejects(module.syncCoinHoldings(admin, "owner"), /Your Kite session has expired/);
    assert.equal(writes, 2);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalDeno) Object.defineProperty(globalThis, "Deno", originalDeno);
    else delete globalThis.Deno;
  }
});

test("Coin UI does not report legacy failed holdings as synced and labels partial results", async () => {
  const originalConsoleError = console.error;
  const errors = [];
  console.error = (...args) => errors.push(args);
  const originals = new Map(["document", "__coinMocks"].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const handlers = new Map();
  const messages = [];
  let refreshes = 0;
  let result = { connected: true, holdingsCount: 0, sipCount: 0, warnings: ["Holdings sync failed: Kite request failed."] };
  const button = { disabled: false, textContent: "Sync Coin data", dataset: {} };
  const mocks = { getWorkspaceData: () => ({ holdings: [] }), showToast: (text) => messages.push(text),
    runZerodhaAction: async () => result };
  Object.defineProperty(globalThis, "__coinMocks", { configurable: true, value: mocks });
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    addEventListener: (name, handler) => handlers.set(name, handler),
    querySelectorAll: () => [button], dispatchEvent: () => { refreshes += 1; }
  } });
  try {
    const mockUrl = `data:text/javascript,${encodeURIComponent(Object.keys(mocks).map((name) => `export const ${name}=globalThis.__coinMocks.${name};`).join("\n"))}`;
    const source = await readFile(new URL("../src/routes/coin.js", import.meta.url), "utf8");
    const module = await import(`data:text/javascript,${encodeURIComponent(source.replace("../app.js", mockUrl).replace("../services/zerodha.js", mockUrl))}`);
    module.initializeCoinRoutes();
    await handlers.get("financehub:coin-sync")();
    assert.equal(refreshes, 0);
    assert.match(messages.at(-1), /could not be synced.*renew your Kite login/);
    assert.equal(button.disabled, false);
    assert.equal(button.textContent, "Sync Coin data");
    assert.equal(errors[0][0], "Coin sync failed:");
    result = { connected: true, holdingsCount: 2, warnings: ["SIP sync failed: HTTP 500"] };
    await handlers.get("financehub:coin-sync")();
    assert.equal(refreshes, 1);
    assert.match(messages.at(-1), /Coin holdings synced: 2.*Some Coin data could not be synced/);
    assert.doesNotMatch(messages.at(-1), /0 SIPs/);
    result = { connected: true, holdingsCount: 0, sipCount: 0 };
    await handlers.get("financehub:coin-sync")();
    assert.match(messages.at(-1), /Coin synced: 0 mutual fund holdings, 0 SIPs/);
    assert.throws(() => parseZerodhaActionResult({ connected: true, warnings: [null] }), /invalid warnings/);
  } finally {
    console.error = originalConsoleError;
    for (const [name, original] of originals) {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    }
  }
});

test("expired or unknown live Kite sessions require a fresh login", () => {
  const now = Date.parse("2026-12-24T06:30:00Z");
  assert.equal(kiteConnectionNeedsLogin({ mode: "live", token_expires_at: "2026-12-24T06:29:59Z" }, now), true);
  assert.equal(kiteConnectionNeedsLogin({ mode: "live", token_expires_at: "2026-12-24T06:30:00Z" }, now), true);
  assert.equal(kiteConnectionNeedsLogin({ mode: "live", token_expires_at: null }, now), true);
  assert.equal(kiteConnectionNeedsLogin({ mode: "live", token_expires_at: "invalid" }, now), true);
  assert.equal(kiteConnectionNeedsLogin({ mode: "live", token_expires_at: "2026-12-24T06:30:01Z" }, now), false);
  assert.equal(kiteConnectionNeedsLogin({ mode: "mock", token_expires_at: null }, now), false);
  assert.equal(kiteConnectionNeedsLogin(null, now), false);
});

test("connect starts a new login for an expired session and syncs an active session", async () => {
  const originalDeno = Object.getOwnPropertyDescriptor(globalThis, "Deno");
  const originalMocks = Object.getOwnPropertyDescriptor(globalThis, "__kiteTestMocks");
  let handler;
  let connection;
  let syncs = 0;
  let states = 0;
  const admin = { from(table) {
    if (table === "zerodha_connections") return { select() { return this; }, eq() { return this; },
      async maybeSingle() { return { data: connection, error: null }; } };
    assert.equal(table, "zerodha_oauth_states");
    return {
      async insert() { states += 1; return { error: null }; },
      delete() { return { async lt() { return { error: null }; } }; }
    };
  } };
  const mocks = {
    corsHeaders: {},
    createOAuthState: async () => ({ state: "synthetic-state", stateHash: "synthetic-hash" }),
    currentMode: () => "live",
    decryptAccessToken: async () => "",
    getAdminClient: () => admin,
    getAuthenticatedUser: async () => ({ id: "synthetic-user" }),
    isMockMode: () => false,
    jsonResponse: (body, status = 200) => Response.json(body, { status }),
    requiredEnv: (name) => name === "KITE_CALLBACK_URL"
      ? "https://example.invalid/functions/v1/kite-callback" : "synthetic-key",
    syncHoldings: async () => { syncs += 1; return { connected: true }; },
    syncCoinHoldings: async () => ({ connected: true })
  };
  Object.defineProperty(globalThis, "__kiteTestMocks", { configurable: true, value: mocks });
  Object.defineProperty(globalThis, "Deno", { configurable: true, value: { serve(fn) { handler = fn; } } });
  try {
    const source = await readFile(new URL("../supabase/functions/kite/index.ts", import.meta.url), "utf8");
    const { code } = await transformWithEsbuild(source, "kite/index.ts");
    const exports = Object.keys(mocks).map((name) => `export const ${name} = globalThis.__kiteTestMocks.${name};`).join("\n");
    const mockUrl = `data:text/javascript,${encodeURIComponent(exports)}`;
    const helperUrl = new URL("../supabase/functions/_shared/kite-connection.js", import.meta.url).href;
    const bundled = code.replace("../_shared/kite.ts", mockUrl).replace("../_shared/kite-connection.js", helperUrl);
    await import(`data:text/javascript,${encodeURIComponent(bundled)}`);
    const request = () => new Request("https://example.invalid/kite", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "connect" })
    });

    connection = { mode: "live", token_expires_at: "2020-01-01T00:00:00Z" };
    const expired = await (await handler(request())).json();
    assert.equal(new URL(expired.loginUrl).hostname, "kite.zerodha.com");
    assert.equal(syncs, 0);
    assert.equal(states, 1);

    connection = { mode: "live", token_expires_at: "2099-01-01T00:00:00Z" };
    assert.equal((await (await handler(request())).json()).connected, true);
    assert.equal(syncs, 1);
    assert.equal(states, 1);
  } finally {
    if (originalDeno) Object.defineProperty(globalThis, "Deno", originalDeno);
    else delete globalThis.Deno;
    if (originalMocks) Object.defineProperty(globalThis, "__kiteTestMocks", originalMocks);
    else delete globalThis.__kiteTestMocks;
  }
});
