const loginPanel = document.getElementById("login-panel");
const dashboardPanel = document.getElementById("dashboard-panel");
const loginForm = document.getElementById("login-form");
const loginMessage = document.getElementById("login-message");
const importForm = document.getElementById("import-form");
const importMessage = document.getElementById("import-message");
const logoutButton = document.getElementById("logout-button");
const keysTableBody = document.querySelector("#keys-table tbody");
const ordersTableBody = document.querySelector("#orders-table tbody");

const summaryUnused = document.getElementById("summary-unused");
const summaryUsed = document.getElementById("summary-used");
const summaryFailed = document.getElementById("summary-failed");
const summarySuccess = document.getElementById("summary-success");

function setBox(element, message, tone = "") {
  element.className = `result-box ${tone ? `${tone}-box` : "muted-box"}`.trim();
  element.textContent = message;
}

function statusChip(value) {
  const safe = String(value || "unknown").toLowerCase();
  return `<span class="status-chip status-${safe}">${value || "Unknown"}</span>`;
}

function showDashboard() {
  loginPanel.classList.add("hidden");
  dashboardPanel.classList.remove("hidden");
}

function showLogin() {
  loginPanel.classList.remove("hidden");
  dashboardPanel.classList.add("hidden");
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {})
    }
  });

  const payload = await response.json();
  if (!payload.success) {
    throw new Error(payload.message || "Request failed.");
  }
  return payload.data;
}

function renderSummary(summary) {
  summaryUnused.textContent = summary.keys.unused;
  summaryUsed.textContent = summary.keys.used;
  summaryFailed.textContent = summary.orders.failed;
  summarySuccess.textContent = summary.orders.success;
}

function renderKeys(keys) {
  if (!keys.length) {
    keysTableBody.innerHTML = '<tr><td colspan="5">No keys imported yet.</td></tr>';
    return;
  }

  keysTableBody.innerHTML = keys
    .map(
      (item) => `
        <tr>
          <td>
            <strong>${item.keyPreview}</strong>
            <div>${item.key}</div>
          </td>
          <td>${statusChip(item.status)}</td>
          <td>${item.note || "—"}</td>
          <td>${item.assignedOrderId || "—"}</td>
          <td>
            <div class="table-actions">
              <button class="btn btn-secondary btn-small" data-reset-key="${item.id}" type="button">Reset</button>
              <button class="btn btn-danger btn-small" data-delete-key="${item.id}" type="button">Delete</button>
            </div>
          </td>
        </tr>
      `
    )
    .join("");
}

function renderOrders(orders) {
  if (!orders.length) {
    ordersTableBody.innerHTML = '<tr><td colspan="6">No orders yet.</td></tr>';
    return;
  }

  ordersTableBody.innerHTML = orders
    .map(
      (item) => `
        <tr>
          <td>${item.id}</td>
          <td>${item.customerEmail}</td>
          <td>${item.spotifyLogin}</td>
          <td>${item.requestedCountry}</td>
          <td>${statusChip(item.status)}</td>
          <td>${item.keyPreview || "—"}</td>
        </tr>
      `
    )
    .join("");
}

async function loadBootstrap() {
  const data = await api("/api/admin/bootstrap");
  renderSummary(data.summary);
  renderKeys(data.keys);
  renderOrders(data.orders);
  showDashboard();
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const password = new FormData(loginForm).get("password");

  try {
    await api("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({ password })
    });
    setBox(loginMessage, "Login successful.", "success");
    await loadBootstrap();
  } catch (error) {
    setBox(loginMessage, error.message, "error");
  }
});

logoutButton.addEventListener("click", async () => {
  try {
    await api("/api/admin/logout", { method: "POST" });
  } catch (error) {
    // ignore logout fetch error
  }
  showLogin();
  setBox(loginMessage, "Logged out.", "");
});

importForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(importForm);
  try {
    const data = await api("/api/admin/keys/import", {
      method: "POST",
      body: JSON.stringify({
        note: formData.get("note"),
        keysText: formData.get("keysText")
      })
    });
    setBox(importMessage, `${data.importedCount} keys imported.`, "success");
    importForm.reset();
    await loadBootstrap();
  } catch (error) {
    setBox(importMessage, error.message, "error");
  }
});

document.addEventListener("click", async (event) => {
  const resetButton = event.target.closest("[data-reset-key]");
  if (resetButton) {
    try {
      await api(`/api/admin/keys/${resetButton.dataset.resetKey}/reset`, {
        method: "POST"
      });
      await loadBootstrap();
    } catch (error) {
      setBox(importMessage, error.message, "error");
    }
  }

  const deleteButton = event.target.closest("[data-delete-key]");
  if (deleteButton) {
    if (!window.confirm("Delete this key from inventory?")) {
      return;
    }
    try {
      await api(`/api/admin/keys/${deleteButton.dataset.deleteKey}`, {
        method: "DELETE"
      });
      await loadBootstrap();
    } catch (error) {
      setBox(importMessage, error.message, "error");
    }
  }
});

(async function init() {
  try {
    await loadBootstrap();
  } catch (error) {
    showLogin();
  }
})();
