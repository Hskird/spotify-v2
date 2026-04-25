const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

function ensureFile(filePath, fallback) {
  if (!fs.existsSync(filePath)) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(fallback, null, 2) + "\n", "utf8");
  }
}

function readJson(filePath, fallback) {
  ensureFile(filePath, fallback);
  const raw = fs.readFileSync(filePath, "utf8").trim();
  if (!raw) {
    return fallback;
  }
  return JSON.parse(raw);
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2) + "\n", "utf8");
}

function parseKeysText(keysText) {
  return [...new Set(
    String(keysText || "")
      .split(/[\r\n,;]+/)
      .map((value) => value.trim())
      .filter(Boolean)
  )];
}

function maskKey(key) {
  if (!key) {
    return "N/A";
  }
  if (key.length <= 10) {
    return key;
  }
  return `${key.slice(0, 6)}...${key.slice(-4)}`;
}

function looksLikePermanentKeyError(message) {
  const value = String(message || "").toLowerCase();
  return /invalid key|used key|already used|expired key|unknown key|revoked|key was not found|not found in our database/.test(value);
}

function createStore({ dataDir }) {
  const keysPath = path.join(dataDir, "keys.json");
  const ordersPath = path.join(dataDir, "orders.json");

  ensureFile(keysPath, []);
  ensureFile(ordersPath, []);

  function getKeys() {
    return readJson(keysPath, []);
  }

  function saveKeys(keys) {
    writeJson(keysPath, keys);
  }

  function getOrders() {
    return readJson(ordersPath, []);
  }

  function saveOrders(orders) {
    writeJson(ordersPath, orders);
  }

  function importKeys(keysText, note = "") {
    const incoming = parseKeysText(keysText);
    const keys = getKeys();
    const existing = new Set(keys.map((item) => item.key));
    const now = new Date().toISOString();
    const created = [];

    for (const key of incoming) {
      if (existing.has(key)) {
        continue;
      }
      const record = {
        id: crypto.randomUUID(),
        key,
        keyPreview: maskKey(key),
        note: String(note || "").trim(),
        status: "unused",
        createdAt: now,
        updatedAt: now,
        claimedAt: null,
        usedAt: null,
        assignedOrderId: null,
        lastError: null
      };
      keys.unshift(record);
      created.push(record);
      existing.add(key);
    }

    saveKeys(keys);
    return created;
  }

  function claimNextUnusedKey() {
    const keys = getKeys();
    const index = keys.findIndex((item) => item.status === "unused");
    if (index === -1) {
      return null;
    }

    const now = new Date().toISOString();
    const claimed = {
      ...keys[index],
      status: "claimed",
      claimedAt: now,
      updatedAt: now
    };
    keys[index] = claimed;
    saveKeys(keys);
    return claimed;
  }

  function assignClaimedKeyToOrder(keyId, orderId) {
    const keys = getKeys();
    const index = keys.findIndex((item) => item.id === keyId);
    if (index === -1) {
      return null;
    }
    const updated = {
      ...keys[index],
      assignedOrderId: orderId,
      updatedAt: new Date().toISOString()
    };
    keys[index] = updated;
    saveKeys(keys);
    return updated;
  }

  function markKeyUsed(keyId, orderId) {
    const keys = getKeys();
    const index = keys.findIndex((item) => item.id === keyId);
    if (index === -1) {
      return null;
    }
    const now = new Date().toISOString();
    const updated = {
      ...keys[index],
      status: "used",
      usedAt: now,
      updatedAt: now,
      assignedOrderId: orderId,
      lastError: null
    };
    keys[index] = updated;
    saveKeys(keys);
    return updated;
  }

  function releaseKey(keyId, orderId, errorMessage = "") {
    const keys = getKeys();
    const index = keys.findIndex((item) => item.id === keyId);
    if (index === -1) {
      return null;
    }

    const current = keys[index];
    const nextStatus = looksLikePermanentKeyError(errorMessage) ? "error" : "unused";
    const updated = {
      ...current,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
      assignedOrderId: nextStatus === "error" ? orderId : null,
      claimedAt: null,
      lastError: errorMessage || null
    };
    keys[index] = updated;
    saveKeys(keys);
    return updated;
  }

  function createOrder(payload) {
    const orders = getOrders();
    const now = new Date().toISOString();
    const order = {
      id: crypto.randomUUID(),
      status: "processing",
      createdAt: now,
      updatedAt: now,
      customerEmail: payload.customerEmail,
      spotifyLogin: payload.spotifyLogin,
      requestedCountry: payload.requestedCountry,
      keyId: payload.keyId,
      keyPreview: payload.keyPreview,
      response: null,
      errorMessage: null
    };
    orders.unshift(order);
    saveOrders(orders);
    return order;
  }

  function completeOrder(orderId, updates) {
    const orders = getOrders();
    const index = orders.findIndex((item) => item.id === orderId);
    if (index === -1) {
      return null;
    }
    const updated = {
      ...orders[index],
      ...updates,
      updatedAt: new Date().toISOString()
    };
    orders[index] = updated;
    saveOrders(orders);
    return updated;
  }

  function resetKey(keyId) {
    const keys = getKeys();
    const index = keys.findIndex((item) => item.id === keyId);
    if (index === -1) {
      return null;
    }
    const updated = {
      ...keys[index],
      status: "unused",
      updatedAt: new Date().toISOString(),
      assignedOrderId: null,
      claimedAt: null,
      usedAt: null,
      lastError: null
    };
    keys[index] = updated;
    saveKeys(keys);
    return updated;
  }

  function deleteKey(keyId) {
    const keys = getKeys();
    const next = keys.filter((item) => item.id !== keyId);
    const deleted = next.length !== keys.length;
    if (deleted) {
      saveKeys(next);
    }
    return deleted;
  }

  function getSummary() {
    const keys = getKeys();
    const orders = getOrders();
    return {
      keys: {
        total: keys.length,
        unused: keys.filter((item) => item.status === "unused").length,
        claimed: keys.filter((item) => item.status === "claimed").length,
        used: keys.filter((item) => item.status === "used").length,
        error: keys.filter((item) => item.status === "error").length
      },
      orders: {
        total: orders.length,
        processing: orders.filter((item) => item.status === "processing").length,
        success: orders.filter((item) => item.status === "success").length,
        failed: orders.filter((item) => item.status === "failed").length
      }
    };
  }

  return {
    maskKey,
    getKeys,
    getOrders,
    getSummary,
    importKeys,
    claimNextUnusedKey,
    assignClaimedKeyToOrder,
    markKeyUsed,
    releaseKey,
    createOrder,
    completeOrder,
    resetKey,
    deleteKey
  };
}

module.exports = {
  createStore
};
