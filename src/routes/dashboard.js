import { loadFinanceWorkspace } from "../services/finance.js";
import { showAuthenticatedShell } from "../app.js";

let renderVersion = 0;

export function openDashboard(user) {
  const version = ++renderVersion;
  showAuthenticatedShell(user, null, { loading: true });

  loadFinanceWorkspace()
    .then((workspace) => {
      if (version === renderVersion) {
        showAuthenticatedShell(user, workspace);
      }
    })
    .catch((error) => {
      console.error("Could not load the Finance Hub workspace:", error);
      if (version === renderVersion) {
        showAuthenticatedShell(user, null, { error });
      }
    });
}

export function cancelDashboardLoad() {
  renderVersion += 1;
}
