import { escapeHtml, icons } from "./components/finance-ui.js";
import { renderAIInsights } from "./modules/ai-insights.js";
import { renderDashboard } from "./modules/dashboard.js";
import { renderGoals, resetDemoGoals, setGoalFilter, setGoalWealthFilter } from "./modules/goals.js";
import { renderInvestments } from "./modules/investments.js";
import { renderLiabilities, resetDemoLiabilities } from "./modules/liabilities.js";
import { renderProtection, resetDemoPolicies } from "./modules/protection.js";
import { renderRetirement } from "./modules/retirement.js";
import { renderTransactions } from "./modules/transactions.js";
import { renderWealth } from "./modules/wealth.js";
import { renderFinancialHealthPage } from "./modules/financial-health.js";
import { applyDemoAction, deleteDemoQuickTransaction, getDemoActionsState, renderDemoActions, renderDemoPassbookForm, renderDemoRecordForm, renderDemoSplitRow, resetDemoActions, saveDemoSplit, updateDemoClassification, updateDemoPassbook, updateDemoQuickMatch, updateDemoRecord } from "./modules/demo-actions.js";
import { resetDemoInvestments } from "./modules/demo-investments.js";
import { renderAbout, renderGlobalDisclaimer, renderInstallGuide, renderOnboarding, renderSettings } from "./modules/application-info.js";
import { installAction, promptForInstall } from "./lib/install.js";
import { completeOnboarding } from "./services/finance.js";

const pages = [
  { id: "overview", label: "Overview" },
  { id: "expenses", label: "Activity · Expenses" },
  { id: "wealth", label: "Wealth" },
  { id: "goals", label: "Financial Goals" },
  { id: "health-guide", label: "Financial Health" },
  { id: "protection", label: "Protection" },
  { id: "insights", label: "AI Insights" },
  { id: "investments", label: "Investments" },
  { id: "retirement", label: "Retirement" },
  { id: "liabilities", label: "Liabilities" },
  { id: "settings", label: "Settings" },
  { id: "about", label: "About", menuOnly: true },
  { id: "install", label: "Install App", menuOnly: true }
];

let activePage = "overview";
let toastTimer;
let demoMode = false;
let currentUser = null;
let workspaceData = null;
let workspaceStatus = {};
let onboardingPrivacyOpen = false;
let onboardingBusy = false;
let onboardingAttempt = 0;

export function getAuthenticatedUserId() {
  return currentUser?.id || null;
}

export function isDemoMode() {
  return demoMode;
}

export function getQuickAddContext() {
  const demoGoal = demoMode ? getDemoActionsState().goal : null;
  return { demo: demoMode, goals: demoMode ? (demoGoal ? [{ id: "sample-goal", name: demoGoal.name, status: "active" }] : []) : workspaceData?.goals || [], available: Boolean(workspaceData?.quickTransactionsAvailable) };
}

function navigation() {
  return pages.filter((page) => !page.menuOnly).map((page) => `<button class="nav-item ${activePage === page.id ? "active" : ""}" data-page="${page.id}" ${activePage === page.id ? 'aria-current="page"' : ""}>${icons[page.id]}<span>${page.label}</span></button>`).join("");
}

function mobileNavigation() {
  const primary = [
    { id: "overview", label: "Home" },
    { id: "expenses", label: "Activity" },
    { id: "goals", label: "Goals" },
    { id: "wealth", label: "Wealth" }
  ];
  const button = ({ id, label }) => `<button class="nav-item ${activePage === id ? "active" : ""}" type="button" data-page="${id}" ${activePage === id ? 'aria-current="page"' : ""}>${icons[id] || icons.overview}<span>${label}</span></button>`;
  const morePages = pages.filter((page) => !primary.some(({ id }) => id === page.id));
  return `${button(primary[0])}${button(primary[1])}<button class="nav-item quick-add-nav" type="button" data-quick-add><strong>+</strong><span>Add</span></button>${button(primary[2])}${button(primary[3])}
    <details class="mobile-more"><summary class="nav-item"><strong aria-hidden="true">···</strong><span>More</span></summary><div class="mobile-more-panel">${morePages.map(button).join("")}</div></details>`;
}

function onboardingRequired() {
  return !demoMode && Boolean(currentUser && workspaceData && !workspaceData.profile?.onboarding_completed_at);
}

function updateInstallBanner() {
  const banner = document.querySelector("#install-banner");
  if (banner) banner.hidden = Boolean(document.querySelector("#public-install-guide")) || !installAction();
}

function renderInstallBanner() {
  return `<aside class="install-banner" id="install-banner" hidden><span>Install Finance Hub for quick access.</span><button class="secondary-button" type="button" data-action="install-app">Install App</button></aside>`;
}

function renderShell() {
  document.body.classList.toggle("dark", localStorage.getItem("finance-hub-theme") === "dark");
  const userName = demoMode
    ? "Demo user"
    : workspaceData?.profile?.display_name || currentUser?.user_metadata?.display_name || currentUser?.email || "Personal workspace";
  const initials = userName.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("") || "FH";
  document.querySelector("#app").innerHTML = `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="brand"><img src="icon.svg" alt=""><span>finance hub</span></div>
        <p class="demo-tag">Your money, in focus</p>
        <nav class="nav-list" aria-label="Main navigation">${navigation()}</nav>
        <div class="sidebar-spacer"></div>
        <div class="privacy-note"><strong>🔒 Your data stays yours</strong>${demoMode ? "This preview uses sample data. No financial accounts are connected." : "Your private workspace is protected by Supabase Auth and row-level security."}</div>
        <div class="profile-row"><div class="avatar" aria-hidden="true">${escapeHtml(initials)}</div><div class="profile-copy"><strong>${escapeHtml(userName)}</strong><span>${demoMode ? "Sample workspace" : "Private workspace"}</span></div><button class="signout" data-action="signout" data-demo="${demoMode}" title="${demoMode ? "Exit demo" : "Sign out"}" aria-label="${demoMode ? "Exit demo" : "Sign out"}">${icons.out}</button></div>
      </aside>
      <section class="main-area">
        <header class="topbar"><div class="breadcrumb">Finance Hub <span aria-hidden="true"> / </span> <strong>${pages.find((page) => page.id === activePage).label}</strong></div><div class="top-actions"><span class="sample-label">${demoMode ? "Sample data" : "Private workspace"}</span>${demoMode ? "" : `<details class="privacy-settings"><summary>Privacy settings</summary><div class="privacy-settings-panel"><strong>Income privacy</strong><label><input type="checkbox" checked disabled> Hide income by default</label><label><input type="checkbox" checked disabled> Require re-authentication to view income</label><small>Income stays visible until you hide it or sign out.</small></div></details>`}<details class="app-menu"><summary>Menu</summary><div class="app-menu-panel"><button type="button" data-page="about">About</button><button type="button" data-page="install">Install App</button><button type="button" data-page="health-guide">Financial Health Guide</button></div></details><details class="app-menu add-menu"><summary>+ Add</summary><div class="app-menu-panel"><button type="button" data-quick-add>Quick Add transaction</button><button type="button" data-page="expenses">Bank statement</button><button type="button" data-page="retirement">EPF passbook</button></div></details><button class="icon-button theme-toggle" data-action="theme" title="Toggle dark mode" aria-label="Toggle dark mode"></button></div></header>
        ${renderInstallBanner()}
        <main class="content" id="main-content">${demoMode ? renderPage() : renderPrivatePage()}</main>
        ${renderGlobalDisclaimer()}
      </section>
      <button class="quick-add-fab" type="button" data-quick-add aria-label="Quick Add Transaction">+</button>
      <nav class="mobile-nav" aria-label="Main navigation">${mobileNavigation()}</nav>
      <dialog class="finance-dialog" id="quick-add-dialog"></dialog>
      ${demoMode ? '<dialog class="finance-dialog" id="demo-split-dialog"></dialog>' : ""}
    </div>`;
  updateThemeButton();
  updateInstallBanner();
}

function privateLoadingPage() {
  if (workspaceStatus.loading) {
    return `<section class="card"><h1>Loading your private workspace…</h1><p class="subheading">Fetching your data using your authenticated session.</p></section>`;
  }
  if (workspaceStatus.error) {
    return `<section class="card"><h1>We couldn't load your financial data</h1><p class="subheading">Your data wasn't replaced with sample values. Check your Supabase configuration and database migration, then try again.</p><button class="primary-button" data-action="refresh-data">Try again</button></section>`;
  }
  return null;
}

function renderPrivatePage() {
  const statusPage = privateLoadingPage();
  if (statusPage) return statusPage;
  if (!workspaceData) {
    return `<section class="card"><h1>Private workspace unavailable</h1><p class="subheading">Sign in again to securely load your data.</p></section>`;
  }
  if (onboardingRequired()) return renderOnboarding(onboardingPrivacyOpen);

  const modules = {
    overview: renderDashboard,
    expenses: renderTransactions,
    wealth: renderWealth,
    protection: renderProtection,
    investments: renderInvestments,
    retirement: renderRetirement,
    liabilities: renderLiabilities,
    goals: renderGoals,
    insights: renderAIInsights,
    settings: renderSettings,
    about: renderAbout,
    install: renderInstallGuide,
    "health-guide": renderFinancialHealthPage
  };
  return modules[activePage]({ demo: false, data: workspaceData });
}

function updateThemeButton() {
  const isDark = document.body.classList.contains("dark");
  document.querySelectorAll(".theme-toggle").forEach((button) => {
    button.innerHTML = isDark ? icons.sun : icons.moon;
    button.title = isDark ? "Switch to light mode" : "Switch to dark mode";
    button.setAttribute("aria-label", button.title);
  });
  document.querySelector('meta[name="theme-color"]').content = isDark ? "#13141c" : "#f5f7fb";
}

function renderPage() {
  const content = {
    overview: () => renderDashboard({ demo: true }),
    expenses: () => renderTransactions({ demo: true }),
    wealth: () => renderWealth({ demo: true }),
    protection: () => renderProtection({ demo: true }),
    investments: () => renderInvestments({ demo: true }),
    retirement: () => renderRetirement({ demo: true }),
    liabilities: () => renderLiabilities({ demo: true }),
    goals: () => renderGoals({ demo: true }),
    insights: () => renderAIInsights({ demo: true }),
    settings: () => renderSettings({ demo: true }),
    about: renderAbout,
    install: renderInstallGuide,
    "health-guide": () => renderFinancialHealthPage({ demo: true })
  };
  return content[activePage]() + renderDemoActions(activePage);
}

export function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 4200);
}

export function showWelcome() {
  resetDemoActions();
  resetDemoGoals();
  resetDemoLiabilities();
  resetDemoPolicies();
  resetDemoInvestments();
  onboardingAttempt += 1;
  onboardingBusy = false;
  onboardingPrivacyOpen = false;
  demoMode = false;
  currentUser = null;
  workspaceData = null;
  workspaceStatus = {};
  document.body.classList.toggle("dark", localStorage.getItem("finance-hub-theme") === "dark");
  document.querySelector("#app").innerHTML = `
    ${renderInstallBanner()}
    <main class="auth-screen">
      <section class="auth-art"><div class="brand"><img src="icon.svg" alt=""><span>finance hub</span></div><div class="auth-art-content"><p class="eyebrow">Your whole financial picture</p><h1>Make money feel a little simpler.</h1><p>One calm place to understand your today, plan for your tomorrow, and keep your goals in sight.</p><div class="preview-card"><div class="preview-top"><span>Private workspace</span><span>Securely connected</span></div><strong class="preview-balance">Your finances</strong><span class="preview-change">Your balances appear after sign-in</span></div></div><div class="auth-footer">A more mindful relationship with money starts here.</div></section>
      <section class="auth-panel"><div class="auth-box"><div class="brand"><img src="icon.svg" alt=""><span>finance hub</span></div><h2>Welcome back</h2><p>Sign in with your private account. New-user registration is disabled.</p>
        <form class="auth-form" id="login-form" novalidate><div class="form-field"><label for="email">Email address</label><input id="email" name="email" type="email" autocomplete="username" placeholder="you@example.com" required></div><div class="form-field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" placeholder="Enter your password" required></div><p class="auth-error" id="auth-error" role="alert"></p><button class="primary-button auth-submit" type="submit">Sign in</button><button class="link-button" type="button" data-action="forgot-password">Forgot password?</button></form>
        <p class="security-copy"><strong>Private preview.</strong> Use an invited account for your private workspace.</p></div></section>
    </main>${renderGlobalDisclaimer()}`;
  updateInstallBanner();
}

export function showPasswordReset() {
  document.querySelector("#app").innerHTML = `
    ${renderInstallBanner()}
    <main class="auth-screen"><section class="auth-panel"><div class="auth-box">
      <div class="brand"><img src="icon.svg" alt=""><span>finance hub</span></div>
      <h2>Reset your password</h2><p>Enter the email address of your invited account. Open the recovery link on this device in the same browser.</p>
      <form class="auth-form" id="password-reset-form">
        <div class="form-field"><label for="reset-email">Email address</label><input id="reset-email" name="email" type="email" autocomplete="email" required></div>
        <p class="auth-error" id="auth-error" role="alert"></p>
        <p id="reset-status" role="status" hidden>If that account is eligible, a recovery link has been sent. Check your email and open the link in this browser.</p>
        <button class="primary-button auth-submit" type="submit">Send recovery link</button>
      </form>
      <button class="link-button" type="button" data-action="back-to-signin">Back to sign in</button>
    </div></section></main>${renderGlobalDisclaimer()}`;
  updateInstallBanner();
}

export function showPasswordRecovery() {
  document.querySelector("#app").innerHTML = `
    ${renderInstallBanner()}
    <main class="auth-screen"><section class="auth-panel"><div class="auth-box">
      <div class="brand"><img src="icon.svg" alt=""><span>finance hub</span></div>
      <h2>Choose a new password</h2><p>Use at least 8 characters for your new password.</p>
      <form class="auth-form" id="password-recovery-form" novalidate>
        <div class="form-field"><label for="new-password">New password</label><input id="new-password" name="password" type="password" autocomplete="new-password" minlength="8" required></div>
        <div class="form-field"><label for="confirm-password">Confirm password</label><input id="confirm-password" name="confirm-password" type="password" autocomplete="new-password" minlength="8" required></div>
        <p class="auth-error" id="auth-error" role="alert"></p>
        <button class="primary-button auth-submit" type="submit">Update password</button>
      </form>
    </div></section></main>${renderGlobalDisclaimer()}`;
  updateInstallBanner();
}

function showPublicInstallGuide() {
  const authScreen = document.querySelector(".auth-screen");
  authScreen.hidden = true;
  document.querySelector("#install-banner").hidden = true;
  authScreen.insertAdjacentHTML("afterend", `<main class="content" id="public-install-guide">${renderInstallGuide()}<button class="secondary-button" type="button" data-action="close-public-install-guide">Back</button></main>`);
}

export function showDemoShell() {
  onboardingAttempt += 1;
  onboardingBusy = false;
  onboardingPrivacyOpen = false;
  if (!demoMode) {
    resetDemoActions();
    resetDemoGoals();
    resetDemoLiabilities();
    resetDemoPolicies();
    resetDemoInvestments();
  }
  demoMode = true;
  currentUser = null;
  workspaceData = null;
  workspaceStatus = {};
  sessionStorage.setItem("finance-hub-demo", "true");
  renderShell();
}

export function showAuthenticatedShell(user, data = null, status = {}) {
  if (demoMode) {
    resetDemoActions();
    resetDemoGoals();
    resetDemoLiabilities();
    resetDemoPolicies();
    resetDemoInvestments();
  }
  if (currentUser?.id !== user?.id) {
    onboardingAttempt += 1;
    onboardingBusy = false;
    onboardingPrivacyOpen = false;
  }
  demoMode = false;
  currentUser = user;
  workspaceData = data;
  workspaceStatus = status;
  renderShell();
}

document.addEventListener("click", (event) => {
  const demoQuickDelete = event.target.closest("[data-demo-quick-delete]");
  if (demoMode && demoQuickDelete) {
    try {
      deleteDemoQuickTransaction(demoQuickDelete.dataset.demoQuickDelete);
      renderShell();
      showToast("Sample transaction deleted.");
    } catch (error) {
      showToast(error.message);
    }
    return;
  }
  const demoMatch = event.target.closest("[data-demo-match], [data-demo-unlink]");
  if (demoMode && demoMatch) {
    try {
      const unlink = demoMatch.hasAttribute("data-demo-unlink");
      updateDemoQuickMatch(unlink ? demoMatch.dataset.demoUnlink : demoMatch.dataset.demoMatch, demoMatch.dataset.statementId, unlink);
      renderShell();
      showToast(unlink ? "Sample transactions unlinked." : "Sample match confirmed.");
    } catch (error) {
      showToast(error.message);
    }
    return;
  }
  const demoAction = event.target.closest("[data-demo-action]");
  if (demoMode && demoAction) {
    try {
      const message = applyDemoAction(demoAction.dataset.demoAction);
      renderShell();
      showToast(message);
    } catch (error) {
      showToast(error.message);
    }
    return;
  }
  if (demoMode && event.target.closest("[data-demo-split-open]")) {
    const dialog = document.querySelector("#demo-split-dialog");
    const allocations = getDemoActionsState().allocations;
    dialog.innerHTML = `<form id="demo-split-form" class="finance-dialog-form">
      <div class="finance-dialog-header"><h2>Split sample ₹9,030 bill</h2></div>
      <p class="subheading">Sample only. Allocate at least the displayed payment amount. Add a sample loan or deposits on their pages to choose them here.</p>
      <div data-demo-split-rows>${(allocations.length ? allocations : [{}]).map(renderDemoSplitRow).join("")}</div>
      <button class="secondary-button" type="button" data-demo-split-add>Add allocation</button>
      <p class="finance-dialog-error" role="alert" hidden></p>
      <div class="finance-dialog-footer"><button class="secondary-button" type="button" data-demo-split-close>Cancel</button><button class="primary-button" type="submit">Save sample split</button></div>
    </form>`;
    dialog.showModal();
    return;
  }
  const demoEdit = event.target.closest("[data-demo-record-edit]");
  if (demoMode && demoEdit) {
    try {
      const dialog = document.querySelector("#demo-split-dialog");
      dialog.innerHTML = renderDemoRecordForm(demoEdit.dataset.demoRecordEdit);
      dialog.showModal();
    } catch (error) {
      showToast(error.message);
    }
    return;
  }
  if (demoMode && event.target.closest("[data-demo-passbook-open]")) {
    try {
      const dialog = document.querySelector("#demo-split-dialog");
      dialog.innerHTML = renderDemoPassbookForm();
      dialog.showModal();
    } catch (error) {
      showToast(error.message);
    }
    return;
  }
  if (demoMode && event.target.closest("#demo-split-dialog")) {
    const dialog = document.querySelector("#demo-split-dialog");
    if (event.target.closest("[data-demo-split-close], [data-demo-record-close]")) dialog.close();
    else if (event.target.closest("[data-demo-split-add]")) {
      const rows = dialog.querySelector("[data-demo-split-rows]");
      if (rows.children.length >= 50) showToast("A bill can have at most 50 allocations.");
      else rows.insertAdjacentHTML("beforeend", renderDemoSplitRow());
    } else if (event.target.closest("[data-demo-split-remove]")) {
      const row = event.target.closest("[data-demo-split-row]");
      if (dialog.querySelectorAll("[data-demo-split-row]").length > 1) row.remove();
      else showToast("Keep at least one allocation.");
    }
    return;
  }
  const pageButton = event.target.closest("[data-page]");
  if (pageButton) {
    if (onboardingRequired()) {
      showToast("Continue through the welcome screen first.");
      return;
    }
    activePage = pageButton.dataset.page;
    renderShell();
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }
  const actionButton = event.target.closest("[data-action]");
  if (!actionButton) return;
  const action = actionButton.dataset.action;
  if (action === "onboarding-privacy" && onboardingRequired() && !onboardingBusy) {
    onboardingPrivacyOpen = !onboardingPrivacyOpen;
    renderShell();
  } else if (action === "complete-onboarding" && onboardingRequired() && !onboardingBusy) {
    const userId = currentUser.id;
    const attempt = ++onboardingAttempt;
    onboardingBusy = true;
    document.querySelectorAll(".onboarding-actions button").forEach((button) => { button.disabled = true; });
    const errorElement = document.querySelector("#onboarding-error");
    errorElement.hidden = true;
    completeOnboarding(userId)
      .then((profile) => {
        if (attempt !== onboardingAttempt || currentUser?.id !== userId) return;
        if (workspaceData?.profile?.id === userId) workspaceData.profile = profile;
        onboardingPrivacyOpen = false;
        renderShell();
      })
      .catch((error) => {
        console.error("Could not save onboarding:", error);
        if (attempt !== onboardingAttempt || currentUser?.id !== userId) return;
        const visibleError = document.querySelector("#onboarding-error");
        if (visibleError) {
          visibleError.textContent = error.message || "Could not save your onboarding status. Please try again.";
          visibleError.hidden = false;
        } else {
          showToast(error.message || "Could not save your onboarding status. Please try again.");
        }
      })
      .finally(() => {
        if (attempt !== onboardingAttempt) return;
        onboardingBusy = false;
        document.querySelectorAll(".onboarding-actions button").forEach((button) => { button.disabled = false; });
      });
  } else if (action === "close-public-install-guide") {
    document.querySelector("#public-install-guide").remove();
    document.querySelector(".auth-screen").hidden = false;
    updateInstallBanner();
  } else if (action === "install-app") {
    if (installAction() === "guide") {
      if (!currentUser && !demoMode) {
        showPublicInstallGuide();
        return;
      }
      if (onboardingRequired()) {
        showToast("Continue through the welcome screen first.");
        return;
      }
      activePage = "install";
      renderShell();
    } else {
      promptForInstall().catch((error) => {
        console.error("Could not start app installation:", error);
        showToast("Could not start installation. Use the Install App guide in the menu.");
      });
    }
  } else if (action === "signout" && actionButton.dataset.demo === "true") {
    sessionStorage.removeItem("finance-hub-demo");
    activePage = "overview";
    showWelcome();
  } else if (action === "theme") {
    const dark = !document.body.classList.contains("dark");
    document.body.classList.toggle("dark", dark);
    localStorage.setItem("finance-hub-theme", dark ? "dark" : "light");
    updateThemeButton();
  } else if (action === "connect") {
    if (demoMode) {
      showToast("This is a demo. Connect a broker from your private workspace.");
    } else {
      document.dispatchEvent(new CustomEvent("financehub:zerodha-connect"));
    }
  } else if (action === "disconnect-zerodha") {
    if (!demoMode) document.dispatchEvent(new CustomEvent("financehub:zerodha-disconnect"));
  } else if (action === "add-goal") {
    document.dispatchEvent(new CustomEvent("financehub:goal-wizard", {
      detail: { demo: demoMode }
    }));
  } else if (action === "toggle-goal-details") {
    const goalId = actionButton.dataset.goalId;
    const details = [...document.querySelectorAll("[data-goal-details]")]
      .find((row) => row.dataset.goalDetails === goalId);
    if (details) {
      const expanded = actionButton.getAttribute("aria-expanded") === "true";
      details.hidden = expanded;
      actionButton.setAttribute("aria-expanded", String(!expanded));
    }
  } else if (["archive-goal", "restore-goal", "delete-goal"].includes(action)) {
    document.dispatchEvent(new CustomEvent("financehub:goal-manage", {
      detail: {
        action: action.replace("-goal", ""),
        goalId: actionButton.dataset.goalId,
        goalName: actionButton.dataset.goalName,
        demo: demoMode
      }
    }));
  } else if (action === "edit-goal") {
    document.dispatchEvent(new CustomEvent("financehub:goal-wizard", {
      detail: { goalId: actionButton.dataset.goalId, demo: demoMode }
    }));
  } else if (action === "refresh-data") {
    document.dispatchEvent(new CustomEvent("financehub:refresh"));
  }
});

document.addEventListener("submit", (event) => {
  if (!demoMode || !["demo-split-form", "demo-record-form", "demo-passbook-form"].includes(event.target.id)) return;
  event.preventDefault();
  const form = event.target;
  const errorElement = form.querySelector(".finance-dialog-error");
  try {
    if (form.id === "demo-record-form") {
      updateDemoRecord(form.dataset.kind, Object.fromEntries(new FormData(form)));
    } else if (form.id === "demo-passbook-form") {
      updateDemoPassbook(form.elements.balance.value);
    } else {
      const allocations = [...form.querySelectorAll("[data-demo-split-row]")].map((row) => {
        const [kind, target] = row.querySelector('[name="choice"]').value.split(":");
        return { kind, target, amount: row.querySelector('[name="amount"]').value };
      });
      saveDemoSplit(allocations);
    }
    form.closest("dialog").close();
    renderShell();
    showToast("Sample changes saved for this demo session.");
  } catch (error) {
    errorElement.textContent = error.message;
    errorElement.hidden = false;
  }
});

document.addEventListener("financehub:install-change", updateInstallBanner);
document.addEventListener("financehub:demo-refresh", () => { if (demoMode) renderShell(); });
document.addEventListener("change", (event) => {
  if (event.target.id === "goals-filter") {
    setGoalFilter(event.target.value);
    renderShell();
    document.querySelector("#goals-filter")?.focus();
    return;
  }
  if (event.target.id === "goal-wealth-filter") {
    setGoalWealthFilter(event.target.value);
    renderShell();
    document.querySelector("#goal-wealth-filter")?.focus();
    return;
  }
  if (!demoMode || !event.target.matches("[data-demo-category]")) return;
  try {
    updateDemoClassification(event.target.dataset.demoCategory, event.target.value);
    renderShell();
    showToast("Sample category updated.");
  } catch (error) {
    renderShell();
    showToast(error.message);
  }
});

document.addEventListener("toggle", (event) => {
  const menu = event.target;
  if (!menu.matches(".top-actions > details") || !menu.open) return;
  document.querySelectorAll(".top-actions > details[open]").forEach((other) => {
    if (other !== menu) other.open = false;
  });
}, true);

/* PHASE 4: Animation System & Micro-interactions */

// Animation Utilities
const AnimationUtils = {
  // Add entrance animation to elements
  animateEntrance(element, type = 'fadeIn', duration = 300) {
    if (!element) return;
    element.style.animation = `${type} ${duration}ms ease-out`;
  },

  // Add loading state to button
  startButtonLoading(button) {
    if (!button) return;
    const originalContent = button.innerHTML;
    button.disabled = true;
    button.setAttribute('data-original-content', originalContent);
    button.innerHTML = '<span class="loading-spinner small"></span>';
  },

  // Restore button from loading state
  stopButtonLoading(button) {
    if (!button) return;
    const originalContent = button.getAttribute('data-original-content');
    button.disabled = false;
    button.innerHTML = originalContent || button.innerHTML;
  },

  // Show validation error on form field
  showFieldError(field, message) {
    if (!field) return;
    field.classList.add('error');
    field.style.animation = 'shake 0.4s ease-in-out';
    
    const errorElement = field.parentElement.querySelector('.form-field-error') || 
      document.createElement('div');
    if (!errorElement.parentElement) {
      errorElement.className = 'form-field-error show';
      field.parentElement.appendChild(errorElement);
    }
    errorElement.textContent = message;
    errorElement.classList.add('show');
    
    setTimeout(() => {
      field.style.animation = '';
    }, 400);
  },

  // Clear field validation
  clearFieldError(field) {
    if (!field) return;
    field.classList.remove('error');
    const errorElement = field.parentElement.querySelector('.form-field-error');
    if (errorElement) {
      errorElement.classList.remove('show');
    }
  },

  // Show field success state
  showFieldSuccess(field, message = 'Valid') {
    if (!field) return;
    field.classList.remove('error');
    field.classList.add('success');
    
    const successElement = field.parentElement.querySelector('.form-field-success') || 
      document.createElement('div');
    if (!successElement.parentElement) {
      successElement.className = 'form-field-success show';
      field.parentElement.appendChild(successElement);
    }
    successElement.textContent = message;
    successElement.classList.add('show');
  },

  // Create loading skeleton
  createSkeleton(containerSelector, itemCount = 3) {
    const container = document.querySelector(containerSelector);
    if (!container) return;
    
    container.innerHTML = Array(itemCount)
      .fill()
      .map(() => `<div class="skeleton-loader skeleton-card"></div>`)
      .join('');
  },

  // Replace skeleton with content
  replaceSkeleton(containerSelector, content) {
    const container = document.querySelector(containerSelector);
    if (!container) return;
    
    container.style.animation = 'fadeIn 300ms ease-out';
    container.innerHTML = content;
  },

  // Animate scroll to element
  scrollToElement(element, smooth = true) {
    if (!element) return;
    element.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
  },

  // Add scroll-triggered animation
  observeScrollAnimations() {
    if (!('IntersectionObserver' in window)) return;

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.style.animation = 'cascadeIn 600ms ease-out forwards';
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -100px 0px' });

    document.querySelectorAll('[data-animate-scroll]').forEach((el) => {
      observer.observe(el);
    });
  },

  // Page transition animation
  transitionToPage(callback) {
    const content = document.querySelector('.content');
    if (!content) {
      callback?.();
      return;
    }
    
    content.style.animation = 'fadeIn 300ms ease-out';
    content.addEventListener('animationend', () => {
      callback?.();
    }, { once: true });
  },

  // Ripple effect on click (optional enhancement)
  createRipple(event, elementSelector = '.primary-button, .icon-button') {
    const element = event.target.closest(elementSelector);
    if (!element) return;

    const ripple = document.createElement('span');
    const rect = element.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    ripple.style.width = ripple.style.height = '20px';
    ripple.style.position = 'absolute';
    ripple.style.pointerEvents = 'none';
    ripple.style.borderRadius = '50%';
    ripple.style.backgroundColor = 'rgba(255, 255, 255, 0.5)';
    ripple.style.transform = 'translate(-50%, -50%)';
    ripple.style.left = x + 'px';
    ripple.style.top = y + 'px';

    element.style.position = 'relative';
    element.style.overflow = 'hidden';
    element.appendChild(ripple);

    setTimeout(() => ripple.remove(), 600);
  }
};

// Apply animations on page load and transitions
function initializeAnimations() {
  // Observe scroll animations
  AnimationUtils.observeScrollAnimations();

  // Add animation attributes to cards if not present
  document.querySelectorAll('.card:not([data-animated])').forEach((card) => {
    card.setAttribute('data-animated', 'true');
  });

  // Add micro-interactions to form inputs
  document.querySelectorAll('input[type="email"], input[type="password"], input[type="text"], textarea, select')
    .forEach((field) => {
      if (field.closest('dialog')) return; // Skip dialog inputs for now

      field.addEventListener('focus', () => {
        field.parentElement?.style.setProperty('--focus-scale', '1.02');
      });

      field.addEventListener('blur', () => {
        field.parentElement?.style.setProperty('--focus-scale', '1');
      });
    });

  // Add button click feedback
  document.querySelectorAll('.primary-button, .secondary-button, .icon-button')
    .forEach((button) => {
      button.addEventListener('click', (e) => {
        AnimationUtils.createRipple(e);
      });
    });
}

// Initialize animations when shell is rendered
const originalRenderShell = window.renderShell || function() {};
window.renderShell = function(shell) {
  if (typeof originalRenderShell === 'function') {
    originalRenderShell.call(this, ...arguments);
  }
  
  // Schedule animation initialization after DOM is updated
  requestAnimationFrame(() => {
    initializeAnimations();
  });
};

// Initialize animations on page load
document.addEventListener('DOMContentLoaded', () => {
  initializeAnimations();
});

// ==================== PHASE 5: MOBILE & RESPONSIVE ENHANCEMENTS ====================

/**
 * Mobile Navigation Handler
 * - Handle sidebar on small screens
 * - Close sidebar when navigation is clicked
 * - Support touch gestures
 */
const MobileNavigation = {
  init() {
    this.sidebar = document.querySelector('.sidebar');
    this.mainArea = document.querySelector('.main-area');
    this.setupEventListeners();
    this.detectScreenSize();
  },

  setupEventListeners() {
    // Close sidebar when a nav item is clicked
    document.addEventListener('click', (e) => {
      const navItem = e.target.closest('.nav-item');
      if (navItem && window.innerWidth <= 480) {
        this.closeSidebar();
      }
    });

    // Handle escape key to close sidebar
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && window.innerWidth <= 480) {
        this.closeSidebar();
      }
    });

    // Handle mobile menu toggle
    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-mobile-menu-toggle]')) {
        e.preventDefault();
        this.toggleSidebar();
      }
    });

    // Close sidebar on window resize if expanding beyond mobile
    window.addEventListener('resize', () => {
      if (window.innerWidth > 480) {
        this.closeSidebar();
      }
      this.detectScreenSize();
    });

    // Prevent body scroll when sidebar is open on mobile
    if (this.sidebar) {
      this.sidebar.addEventListener('scroll', (e) => {
        if (window.innerWidth <= 480) {
          document.body.style.overflow = this.sidebar.classList.contains('mobile-open') ? 'hidden' : '';
        }
      });
    }
  },

  toggleSidebar() {
    if (this.sidebar) {
      this.sidebar.classList.toggle('mobile-open');
      document.body.style.overflow = this.sidebar.classList.contains('mobile-open') ? 'hidden' : '';
    }
  },

  closeSidebar() {
    if (this.sidebar) {
      this.sidebar.classList.remove('mobile-open');
      document.body.style.overflow = '';
    }
  },

  detectScreenSize() {
    if (this.sidebar) {
      if (window.innerWidth <= 480) {
        this.sidebar.classList.add('mobile-ready');
      } else {
        this.sidebar.classList.remove('mobile-ready', 'mobile-open');
      }
    }
  }
};

/**
 * Touch Optimization Handler
 * - Ensure touch targets are at least 44x44px
 * - Optimize for touch interactions
 * - Reduce click delay
 */
const TouchOptimization = {
  init() {
    this.detectTouchDevice();
    this.optimizeTouchTargets();
    this.setupTouchListeners();
  },

  detectTouchDevice() {
    const isTouchDevice = () => {
      return (('ontouchstart' in window) ||
              (navigator.maxTouchPoints > 0) ||
              (navigator.msMaxTouchPoints > 0));
    };

    if (isTouchDevice()) {
      document.documentElement.classList.add('touch-device');
      document.body.style.touchAction = 'manipulation';
    }
  },

  optimizeTouchTargets() {
    // Ensure buttons and interactive elements have minimum 44x44px
    const interactiveElements = document.querySelectorAll(
      'button, a, input[type="checkbox"], input[type="radio"], [role="button"]'
    );

    interactiveElements.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 44 || rect.height < 44) {
        el.style.minWidth = '44px';
        el.style.minHeight = '44px';
        el.style.display = 'inline-flex';
        el.style.alignItems = 'center';
        el.style.justifyContent = 'center';
      }
    });
  },

  setupTouchListeners() {
    // Optimize button feedback on touch devices
    document.addEventListener('touchstart', (e) => {
      const button = e.target.closest('button, [role="button"]');
      if (button) {
        button.style.opacity = '0.8';
      }
    }, { passive: true });

    document.addEventListener('touchend', (e) => {
      const button = e.target.closest('button, [role="button"]');
      if (button) {
        button.style.opacity = '1';
      }
    }, { passive: true });
  }
};

/**
 * Performance Monitor
 * - Monitor paint times
 * - Log performance metrics
 * - Identify optimization opportunities
 */
const PerformanceMonitor = {
  init() {
    if (typeof PerformanceObserver === 'undefined') return;

    this.observePaint();
    this.observeLongTasks();
    this.monitorFCP();
  },

  observePaint() {
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          console.log(`Paint: ${entry.name} - ${entry.startTime.toFixed(2)}ms`);
        }
      });
      observer.observe({ entryTypes: ['paint'] });
    } catch (e) {
      // Browser doesn't support PerformanceObserver for paint
    }
  },

  observeLongTasks() {
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.duration > 50) {
            console.warn(`Long task detected: ${entry.duration.toFixed(2)}ms`);
          }
        }
      });
      observer.observe({ entryTypes: ['longtask'] });
    } catch (e) {
      // Browser doesn't support longtask
    }
  },

  monitorFCP() {
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          console.log(`First Contentful Paint: ${entry.startTime.toFixed(2)}ms`);
        }
      });
      observer.observe({ entryTypes: ['largest-contentful-paint'] });
    } catch (e) {
      // Browser doesn't support LCP
    }
  }
};

/**
 * Accessibility Enhancements
 * - Ensure keyboard navigation works
 * - Manage focus properly
 * - Support screen readers
 */
const AccessibilityEnhancements = {
  init() {
    this.setupKeyboardNavigation();
    this.improveFocusManagement();
    this.enhanceAriaLabels();
  },

  setupKeyboardNavigation() {
    document.addEventListener('keydown', (e) => {
      // Tab navigation - ensure focus is visible
      if (e.key === 'Tab') {
        document.body.classList.add('keyboard-focus');
      }
    });

    document.addEventListener('click', () => {
      document.body.classList.remove('keyboard-focus');
    });
  },

  improveFocusManagement() {
    // Add data attribute for keyboard focus visible
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        const focused = document.activeElement;
        if (focused) {
          focused.classList.add('keyboard-focused');
        }
      }
    });

    document.addEventListener('click', () => {
      document.querySelectorAll('.keyboard-focused').forEach((el) => {
        el.classList.remove('keyboard-focused');
      });
    });
  },

  enhanceAriaLabels() {
    // Ensure all icon buttons have aria-labels
    document.querySelectorAll('.icon-button:not([aria-label]):not([aria-labelledby])').forEach((button) => {
      const icon = button.querySelector('svg');
      if (icon && icon.getAttribute('aria-label')) {
        button.setAttribute('aria-label', icon.getAttribute('aria-label'));
      } else {
        button.setAttribute('aria-label', button.title || 'Button');
      }
    });

    // Ensure all action buttons have proper labels
    document.querySelectorAll('[data-action]:not([aria-label]):not(button[type])').forEach((button) => {
      if (!button.textContent.trim()) {
        button.setAttribute('aria-label', button.dataset.action.replace(/-/g, ' '));
      }
    });
  }
};

/**
 * Dark Mode Persistence
 * - Save theme preference
 * - Apply saved preference on load
 * - Support system preference
 */
const DarkModeManager = {
  init() {
    this.loadThemePreference();
    this.watchSystemPreference();
  },

  loadThemePreference() {
    const saved = localStorage.getItem('finance-hub-theme');
    if (saved) {
      document.body.classList.toggle('dark', saved === 'dark');
    } else if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
      document.body.classList.add('dark');
      localStorage.setItem('finance-hub-theme', 'dark');
    }
  },

  watchSystemPreference() {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    mediaQuery.addEventListener('change', (e) => {
      if (!localStorage.getItem('finance-hub-theme')) {
        document.body.classList.toggle('dark', e.matches);
      }
    });
  },

  toggle() {
    const isDark = document.body.classList.toggle('dark');
    localStorage.setItem('finance-hub-theme', isDark ? 'dark' : 'light');
  }
};

/**
 * Initialize all Phase 5 enhancements
 */
function initializePhase5Enhancements() {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      MobileNavigation.init();
      TouchOptimization.init();
      AccessibilityEnhancements.init();
      DarkModeManager.init();
      PerformanceMonitor.init();
    });
  } else {
    MobileNavigation.init();
    TouchOptimization.init();
    AccessibilityEnhancements.init();
    DarkModeManager.init();
    PerformanceMonitor.init();
  }
}

// Initialize Phase 5 enhancements
initializePhase5Enhancements();

// Export for use in modules
export { AnimationUtils, MobileNavigation, TouchOptimization, AccessibilityEnhancements, DarkModeManager };

