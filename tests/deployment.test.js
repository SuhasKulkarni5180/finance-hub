import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("production builds version the PWA shell and do not bundle server secrets", () => {
  const output = mkdtempSync(join(tmpdir(), "finance-hub-build-"));
  const secret = "synthetic-server-secret-not-for-the-browser";
  const containsSecret = (directory) => readdirSync(directory, { withFileTypes: true }).some((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? containsSecret(path) : readFileSync(path).includes(secret);
  });

  const build = (publicKey) => {
    execFileSync(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--outDir", output, "--emptyOutDir"], {
      env: {
        ...process.env,
        VITE_SUPABASE_URL: "https://example.invalid",
        VITE_SUPABASE_ANON_KEY: publicKey,
        KITE_API_SECRET: secret,
        KITE_TOKEN_ENCRYPTION_KEY: secret,
        SUPABASE_SERVICE_ROLE_KEY: secret
      },
      stdio: "pipe"
    });
    const worker = readFileSync(join(output, "service-worker.js"), "utf8");
    const app = readFileSync(join(output, "assets", "app.js"), "utf8");
    assert.doesNotMatch(worker, /__BUILD_ID__/);
    assert.ok(app.includes(publicKey));
    assert.equal(containsSecret(output), false);
    return worker.match(/finance-hub-shell-[a-f0-9]{16}/)?.[0];
  };

  try {
    const first = build("synthetic-public-key-one");
    const second = build("synthetic-public-key-two");
    assert.ok(first);
    assert.ok(second);
    assert.notEqual(first, second);
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
});

test("Vercel builds fail clearly when browser configuration is missing", () => {
  assert.throws(() => execFileSync(process.execPath, ["node_modules/vite/bin/vite.js", "build"], {
    env: { ...process.env, VERCEL: "1", VITE_SUPABASE_URL: "", VITE_SUPABASE_ANON_KEY: "" },
    stdio: "pipe"
  }), /Missing Vercel environment variable: VITE_SUPABASE_URL/);
});
