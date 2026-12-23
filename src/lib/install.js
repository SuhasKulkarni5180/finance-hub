let installPrompt = null;
let installed = false;

export function isStandalone() {
  return installed || window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
}

export function isIosSafari() {
  const userAgent = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/i.test(userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return ios && /Safari/i.test(userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(userAgent);
}

export function installAction() {
  if (isStandalone()) return null;
  if (installPrompt) return "prompt";
  return isIosSafari() ? "guide" : null;
}

function notifyInstallChange() {
  document.dispatchEvent(new CustomEvent("financehub:install-change"));
}

export function initializeInstall() {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    notifyInstallChange();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    installPrompt = null;
    notifyInstallChange();
  });
}

export async function promptForInstall() {
  if (!installPrompt || isStandalone()) return;
  const prompt = installPrompt;
  installPrompt = null;
  notifyInstallChange();
  await prompt.prompt();
  await prompt.userChoice;
}
