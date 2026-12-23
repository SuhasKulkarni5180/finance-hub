import { escapeHtml } from "../components/finance-ui.js";

const values = new Map();
const listeners = new Set();
const storageKey = "finance-hub-income-visible-user";
let nextId = 0;
let visible = false;
let userId = null;
let channel;
let acceptingSync = false;
let generation = 0;
let cleanupQueued = false;

function updateDisplay() {
  for (const listener of listeners) listener(visible);
  if (typeof document === "undefined") return;
  document.querySelectorAll("[data-income-value]").forEach((element) => {
    const entry = values.get(element.dataset.incomeValue);
    element.textContent = visible && entry ? entry.value : entry?.placeholder || "---";
  });
  document.querySelectorAll("[data-income-revealed]").forEach((element) => {
    element.hidden = !visible;
  });
  document.querySelectorAll("[data-income-locked]").forEach((element) => {
    element.hidden = visible;
  });
  document.querySelectorAll('[data-action="income-privacy"]').forEach((button) => {
    button.setAttribute("aria-label", visible ? "Hide sensitive income data" : "Authenticate to view sensitive income data");
    button.title = visible ? "Hide sensitive income data" : "Authenticate to view sensitive income data";
  });
  if (!visible) {
    document.querySelectorAll("[data-income-transaction] .transaction-classification-editor").forEach((editor) => {
      editor.hidden = true;
      const classification = editor.closest(".transaction-classification");
      const display = classification?.querySelector(".transaction-classification-display");
      const button = classification?.querySelector('[data-action="toggle-transaction-classification"]');
      if (display) display.hidden = false;
      if (button) {
        button.textContent = "Edit";
        button.setAttribute("aria-expanded", "false");
        button.setAttribute("aria-label", "Edit income transaction category");
      }
    });
  }
}

export function onIncomeVisibilityChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function saveVisibility() {
  if (typeof sessionStorage === "undefined") return;
  if (visible && userId) sessionStorage.setItem(storageKey, userId);
  else sessionStorage.removeItem(storageKey);
}

function broadcast(type, state) {
  if (channel && userId) channel.postMessage({ type, userId, visible: state });
}

export function setIncomePrivacyUser(id) {
  const nextUser = id || null;
  if (userId === nextUser) return;
  generation += 1;
  userId = nextUser;
  visible = Boolean(userId && typeof sessionStorage !== "undefined" && sessionStorage.getItem(storageKey) === userId);
  saveVisibility();
  updateDisplay();
  if (!userId || typeof window === "undefined") return;
  if (!channel && typeof window.BroadcastChannel === "function") {
    channel = new window.BroadcastChannel("finance-hub-income-privacy");
    channel.addEventListener("message", ({ data }) => {
      if (!userId || data?.userId !== userId) return;
      if (data.type === "sync-request") {
        if (visible) broadcast("sync-visible", true);
      } else if (data.type === "state" && typeof data.visible === "boolean") {
        acceptingSync = false;
        if (!data.visible) generation += 1;
        visible = data.visible;
        saveVisibility();
        updateDisplay();
      } else if (data.type === "sync-visible" && data.visible === true && acceptingSync) {
        visible = true;
        saveVisibility();
        updateDisplay();
      }
    });
  }
  acceptingSync = true;
  broadcast("sync-request", false);
}

export function isIncomeVisible() {
  return visible;
}

export function lockIncome() {
  generation += 1;
  acceptingSync = false;
  visible = false;
  saveVisibility();
  updateDisplay();
  broadcast("state", false);
}

export async function unlockIncome(verifyPassword, password) {
  const requestGeneration = generation;
  await verifyPassword(password);
  if (generation !== requestGeneration) throw new Error("The session changed. Please authenticate again.");
  acceptingSync = false;
  visible = true;
  saveVisibility();
  updateDisplay();
  broadcast("state", true);
}

export function incomePrivacyButton() {
  const label = isIncomeVisible() ? "Hide sensitive income data" : "Authenticate to view sensitive income data";
  return `<button class="income-privacy-button" type="button" data-action="income-privacy" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg></button>`;
}

export function sensitiveIncome(value, placeholder = "---", { respectVisibility = false } = {}) {
  const id = String(++nextId);
  const entry = { value: String(value), placeholder };
  values.set(id, entry);
  if (typeof document !== "undefined" && !cleanupQueued) {
    cleanupQueued = true;
    queueMicrotask(() => {
      cleanupQueued = false;
      const active = new Set([...document.querySelectorAll("[data-income-value]")].map((element) => element.dataset.incomeValue));
      for (const key of values.keys()) {
        if (!active.has(key)) values.delete(key);
      }
    });
  }
  const initialValue = respectVisibility && !visible ? entry.placeholder : entry.value;
  return `<span class="sensitive-income"><span data-income-value="${id}">${escapeHtml(initialValue)}</span></span>`;
}

export function incomeVisibilityAttributes() {
  const visible = isIncomeVisible();
  return {
    revealed: visible ? "" : " hidden",
    locked: visible ? " hidden" : ""
  };
}
