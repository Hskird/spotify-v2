const countrySelect = document.getElementById("country-select");
const refreshStockButton = document.getElementById("refresh-stock");
const stockGrid = document.getElementById("stock-grid");
const orderForm = document.getElementById("upgrade-form");
const orderResult = document.getElementById("order-result");
const publicHealth = document.getElementById("public-health");
const publicUnusedKeys = document.getElementById("public-unused-keys");

const FALLBACK_COUNTRIES = [
  ["ANY", "Any available country"],
  ["US", "United States"],
  ["GB", "United Kingdom"],
  ["CA", "Canada"],
  ["FR", "France"],
  ["DE", "Germany"],
  ["ES", "Spain"],
  ["IT", "Italy"],
  ["MA", "Morocco"]
];

function setResult(message, tone = "") {
  orderResult.className = `result-box ${tone ? `${tone}-box` : "muted-box"}`.trim();
  orderResult.textContent = message;
}

function fillCountrySelect(items) {
  const entries = items && items.length
    ? [["ANY", "Any available country"], ...items.map((item) => [item.country_code, item.country])]
    : FALLBACK_COUNTRIES;

  countrySelect.innerHTML = entries
    .map(([code, label]) => `<option value="${code}">${label} (${code})</option>`)
    .join("");
}

function renderStock(items) {
  if (!Array.isArray(items) || !items.length) {
    stockGrid.innerHTML = '<div class="empty-state">No stock returned by the API right now.</div>';
    fillCountrySelect([]);
    return;
  }

  stockGrid.innerHTML = items
    .slice(0, 8)
    .map((item) => {
      const available = item.available_slots ?? item.slots ?? 0;
      return `
        <div class="stock-card">
          <span>${item.country} (${item.country_code})</span>
          <strong>${available} available slots</strong>
        </div>
      `;
    })
    .join("");

  fillCountrySelect(items);
}

async function loadHealth() {
  try {
    const response = await fetch("/api/health");
    const payload = await response.json();
    if (!payload.success) {
      throw new Error(payload.message || "Health check failed.");
    }

    const summary = payload.data.summary || {};
    publicUnusedKeys.textContent = `${summary.keys?.unused ?? 0} keys`;
    publicHealth.textContent = payload.data.apiConfigured ? "API connected" : "API missing";
  } catch (error) {
    publicHealth.textContent = "Backend check failed";
  }
}

async function loadStock() {
  stockGrid.innerHTML = '<div class="empty-state">Loading stock...</div>';
  try {
    const response = await fetch("/api/stock");
    const payload = await response.json();
    if (!payload.success) {
      throw new Error(payload.message || "Stock request failed.");
    }

    const stockItems = payload.data.data || payload.data;
    renderStock(stockItems);
  } catch (error) {
    stockGrid.innerHTML = `<div class="empty-state">${error.message}</div>`;
    fillCountrySelect([]);
  }
}

orderForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submitButton = orderForm.querySelector('button[type="submit"]');
  const formData = new FormData(orderForm);
  const body = Object.fromEntries(formData.entries());

  submitButton.disabled = true;
  setResult("Submitting order and claiming an unused key...", "");

  try {
    const response = await fetch("/api/orders/upgrade", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });
    const payload = await response.json();

    if (!payload.success) {
      throw new Error(payload.message || "Upgrade request failed.");
    }

    const order = payload.data.order;
    setResult(
      `Upgrade sent successfully. Order ${order.id} is marked as ${order.status} using key ${order.keyPreview}.`,
      "success"
    );
    orderForm.reset();
    await loadHealth();
  } catch (error) {
    setResult(error.message, "error");
  } finally {
    submitButton.disabled = false;
  }
});

refreshStockButton.addEventListener("click", loadStock);

fillCountrySelect([]);
loadHealth();
loadStock();
