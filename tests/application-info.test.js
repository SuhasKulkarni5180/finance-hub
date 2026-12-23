import test from "node:test";
import assert from "node:assert/strict";
import packageInfo from "../package.json" with { type: "json" };
import {
  renderAbout, renderGlobalDisclaimer, renderInstallGuide, renderOnboarding
} from "../src/modules/application-info.js";

test("the global disclaimer shows the application version and invite-only notice", () => {
  const footer = renderGlobalDisclaimer();
  assert.match(footer, /Developed by Suhas Kulkarni/);
  assert.match(footer, /invite-only use/);
  assert.ok(footer.includes(`Version: ${packageInfo.version}`));
});

test("about and installation guides provide the requested information", () => {
  const about = renderAbout();
  for (const feature of ["Expense Tracking", "Investments", "Goals", "Protection", "Liabilities", "Portfolio Tracking"]) {
    assert.ok(about.includes(feature));
  }
  assert.match(about, /Invite Only/);
  const guide = renderInstallGuide();
  assert.match(guide, /Install on iPhone/);
  assert.match(guide, /Open Finance Hub in Safari/);
  assert.match(guide, /Install on Android/);
  assert.match(guide, /browser menu \(three dots\)/);
});

test("onboarding lets the user open the privacy notice without completing it", () => {
  assert.doesNotMatch(renderOnboarding(), /Privacy and security guidelines<\/h2>/);
  const expanded = renderOnboarding(true);
  assert.match(expanded, /Privacy and security guidelines/);
  assert.match(expanded, /data-action="complete-onboarding"/);
  assert.match(expanded, /data-action="onboarding-privacy"/);
  assert.match(expanded, /administrators and hosting providers may have access/);
});
