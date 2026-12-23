import {
  getCurrentSession,
  onAuthStateChange,
  requestPasswordReset,
  signInWithPassword,
  signOut,
  updatePassword
} from "../lib/auth.js";
import { isSupabaseConfigured } from "../lib/supabase.js";
import { lockIncome, setIncomePrivacyUser } from "../lib/income-privacy.js";
import {
  showDemoShell,
  showPasswordRecovery,
  showPasswordReset,
  showToast,
  showWelcome
} from "../app.js";
import { cancelDashboardLoad, openDashboard } from "./dashboard.js";

let authSubscription;
let sessionVersion = 0;
let activeUser = null;
const recoveryUserKey = "finance-hub-password-recovery-user";

function routeSession(session, force = false) {
  const recoveryUser = sessionStorage.getItem(recoveryUserKey);
  if (recoveryUser && session?.user?.id === recoveryUser) {
    if (!document.querySelector("#password-recovery-form")) showPasswordRecovery();
    return;
  }
  if (recoveryUser) sessionStorage.removeItem(recoveryUserKey);
  if (!force && session?.user && activeUser?.id === session.user.id) return;
  if (!session?.user || activeUser?.id !== session.user.id) {
    if (activeUser || !session?.user) lockIncome();
    setIncomePrivacyUser(session?.user?.id);
  }
  sessionVersion += 1;
  cancelDashboardLoad();

  if (!session?.user) {
    activeUser = null;
    sessionStorage.removeItem("finance-hub-demo");
    showWelcome();
    return;
  }

  sessionStorage.removeItem("finance-hub-demo");
  activeUser = session.user;
  openDashboard(session.user);
}

async function handleSignIn(form) {
  const errorElement = form.querySelector("#auth-error");
  const submitButton = form.querySelector('button[type="submit"]');
  const formData = new FormData(form);
  const email = String(formData.get("email") || "").trim();
  const password = String(formData.get("password") || "");

  errorElement.textContent = "";
  errorElement.classList.remove("show");
  submitButton.disabled = true;

  try {
    const { user, session } = await signInWithPassword(email, password);
    if (!session || !user) throw new Error("Sign-in did not return an authenticated session.");
    routeSession(session);
  } catch (error) {
    console.error("Sign-in failed:", error);
    errorElement.textContent = isSupabaseConfigured()
      ? error.message
      : "Supabase is not configured. Set the local Supabase URL and anon key in .env.local.";
    errorElement.classList.add("show");
  } finally {
    submitButton.disabled = false;
  }
}

function showFormError(form, message) {
  const errorElement = form.querySelector("#auth-error");
  errorElement.textContent = message;
  errorElement.classList.add("show");
}

function showFailedAuthLink() {
  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  if (!url.searchParams.has("code") && !url.searchParams.has("error")
    && !fragment.has("error") && !fragment.has("error_code")) return false;
  for (const key of ["code", "sb_flow_id", "error", "error_code", "error_description", "error_uri"]) {
    url.searchParams.delete(key);
  }
  if (fragment.has("error") || fragment.has("error_code")) url.hash = "";
  window.history.replaceState(window.history.state, "", url.toString());
  showPasswordReset();
  showFormError(document.querySelector("#password-reset-form"),
    "This link is invalid, expired, or was opened in a different browser. Request a new link and open it in the same browser.");
  return true;
}

async function handlePasswordReset(form) {
  const formData = new FormData(form);
  const email = String(formData.get("email") || "").trim();
  const submitButton = form.querySelector('button[type="submit"]');
  const errorElement = form.querySelector("#auth-error");
  form.querySelector("#reset-status").hidden = true;
  errorElement.textContent = "";
  errorElement.classList.remove("show");
  submitButton.disabled = true;

  try {
    await requestPasswordReset(email);
    form.reset();
    form.querySelector("#reset-status").hidden = false;
  } catch (error) {
    console.error("Password recovery request failed:", error);
    showFormError(form, isSupabaseConfigured()
      ? error.message
      : "Supabase is not configured. Set its URL and anon key in .env.local.");
  } finally {
    submitButton.disabled = false;
  }
}

async function handlePasswordUpdate(form) {
  const formData = new FormData(form);
  const password = String(formData.get("password") || "");
  const confirmation = String(formData.get("confirm-password") || "");

  if (password.length < 8) {
    showFormError(form, "Your password must be at least 8 characters.");
    return;
  }
  if (password !== confirmation) {
    showFormError(form, "The passwords don't match.");
    return;
  }

  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  form.querySelector("#auth-error").classList.remove("show");

  let passwordUpdated = false;
  try {
    await updatePassword(password);
    passwordUpdated = true;
    form.reset();
    sessionStorage.removeItem(recoveryUserKey);
    showToast("Password updated.");
    routeSession(await getCurrentSession(), true);
  } catch (error) {
    if (passwordUpdated) {
      console.error("Could not restore the session after updating the password:", error);
      showWelcome();
      showToast("Password updated. Please sign in again.");
    } else {
      console.error("Password update failed:", error);
      showFormError(form, error.message);
    }
  } finally {
    submitButton.disabled = false;
  }
}

export async function initializeAuth() {
  document.addEventListener("submit", (event) => {
    const formHandlers = {
      "login-form": handleSignIn,
      "password-reset-form": handlePasswordReset,
      "password-recovery-form": handlePasswordUpdate
    };
    const handler = formHandlers[event.target.id];
    if (!handler) return;
    event.preventDefault();
    void handler(event.target);
  });

  document.addEventListener("click", (event) => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (action === "forgot-password") {
      showPasswordReset();
      return;
    }
    if (action === "back-to-signin") {
      showWelcome();
      return;
    }

    const signOutButton = event.target.closest('[data-action="signout"]');
    if (signOutButton && signOutButton.dataset.demo !== "true") {
      event.preventDefault();
      lockIncome();
      signOutButton.disabled = true;
      signOut()
        .then(() => routeSession(null))
        .catch((error) => {
          console.error("Sign-out failed:", error);
          showToast("Couldn't sign out. Please try again.");
          signOutButton.disabled = false;
        });
    }
  });

  document.addEventListener("financehub:refresh", () => {
    if (activeUser) openDashboard(activeUser);
    else if (sessionStorage.getItem("finance-hub-demo") === "true") showDemoShell();
  });

  if (!isSupabaseConfigured()) {
    routeSession(null);
    return;
  }

  authSubscription = onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") {
      if (!session?.user?.id) {
        routeSession(null, true);
        showToast("The recovery session is unavailable. Request another link.");
        return;
      }
      lockIncome();
      setIncomePrivacyUser(null);
      sessionVersion += 1;
      activeUser = null;
      cancelDashboardLoad();
      sessionStorage.setItem(recoveryUserKey, session.user.id);
      showPasswordRecovery();
      return;
    }
    if (event === "INITIAL_SESSION") return;
    if (!session?.user || (activeUser && activeUser.id !== session.user.id)) {
      lockIncome();
      setIncomePrivacyUser(null);
    }
    const currentVersion = ++sessionVersion;
    queueMicrotask(() => {
      if (currentVersion === sessionVersion) routeSession(session);
    });
  });

  const initialSessionVersion = sessionVersion;
  try {
    const session = await getCurrentSession();
    if (initialSessionVersion === sessionVersion && !showFailedAuthLink()) routeSession(session);
  } catch (error) {
    console.error("Could not restore the Supabase session:", error);
    if (initialSessionVersion === sessionVersion) {
      if (!showFailedAuthLink()) {
        showWelcome();
        showToast("Couldn't restore your session. Sign in again.");
      }
    }
  }
}

export function disposeAuth() {
  authSubscription?.unsubscribe();
}
