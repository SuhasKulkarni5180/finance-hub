import test from "node:test";
import assert from "node:assert/strict";
import { initializeInstall, installAction, promptForInstall } from "../src/lib/install.js";

test("offers iOS guidance or a native install prompt and hides after installation", async () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const listeners = {};
  const device = { userAgent: "iPhone Safari", platform: "iPhone", maxTouchPoints: 1, standalone: false };
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: device });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { matchMedia: () => ({ matches: false }), addEventListener: (name, handler) => { listeners[name] = handler; } }
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true, value: { dispatchEvent: () => true }
  });
  try {
    initializeInstall();
    assert.equal(installAction(), "guide");
    device.standalone = true;
    assert.equal(installAction(), null);
    device.standalone = false;
    device.userAgent = "Android Chrome";
    assert.equal(installAction(), null);
    let prompted = 0;
    let prevented = false;
    listeners.beforeinstallprompt({
      preventDefault() { prevented = true; },
      async prompt() { prompted += 1; },
      userChoice: Promise.resolve({ outcome: "dismissed" })
    });
    assert.equal(prevented, true);
    assert.equal(installAction(), "prompt");
    await promptForInstall();
    assert.equal(prompted, 1);
    assert.equal(installAction(), null);
    listeners.appinstalled();
    device.userAgent = "iPhone Safari";
    assert.equal(installAction(), null);
  } finally {
    for (const [name, descriptor] of [
      ["window", originalWindow], ["document", originalDocument], ["navigator", originalNavigator]
    ]) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
});
