import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { transformWithEsbuild } from "vite";
import { kiteConnectionNeedsLogin } from "../supabase/functions/_shared/kite-connection.js";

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
