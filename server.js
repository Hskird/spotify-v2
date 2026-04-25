require("dotenv").config();

const express = require("express");
const path = require("path");
const crypto = require("crypto");
const { createStore } = require("./lib/store");
const { createUpgraderClient } = require("./lib/upgrader");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const SITE_NAME = process.env.SITE_NAME || "Subsaver V2";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const UPGRADER_API_KEY = process.env.UPGRADER_API_KEY || "";
const UPGRADER_API_BASE = process.env.UPGRADER_API_BASE || "https://upgrader.cc/api";

const sessions = new Map();

const store = createStore({
  dataDir: path.join(__dirname, "data")
});

const upgrader = createUpgraderClient({
  apiKey: UPGRADER_API_KEY,
  baseUrl: UPGRADER_API_BASE
});

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, "public")));

function jsonOk(res, data, status = 200) {
  return res.status(status).json({
    success: true,
    data
  });
}

function jsonFail(res, message, status = 400, extra = {}) {
  return res.status(status).json({
    success: false,
    message,
    ...extra
  });
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  return Object.fromEntries(
    header
      .split(";")
      .map((item) => item.trim())
      .filter(Boolean)
      .map((chunk) => {
        const index = chunk.indexOf("=");
        if (index === -1) {
          return [chunk, ""];
        }
        return [chunk.slice(0, index), decodeURIComponent(chunk.slice(index + 1))];
      })
  );
}

function makeSession() {
  return crypto.randomBytes(24).toString("hex");
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function requireAdmin(req, res, next) {
  const cookies = parseCookies(req);
  const token = cookies.subsaver_admin;
  if (!token || !sessions.has(token)) {
    return jsonFail(res, "Admin login required.", 401);
  }
  next();
}

function countryCode(value) {
  const input = String(value || "ANY").trim().toUpperCase();
  return input || "ANY";
}

function sanitizeOrderInput(body) {
  return {
    customerEmail: String(body.customerEmail || "").trim(),
    spotifyLogin: String(body.spotifyLogin || "").trim(),
    spotifyPassword: String(body.spotifyPassword || "").trim(),
    requestedCountry: countryCode(body.country)
  };
}

app.get("/api/health", (req, res) => {
  jsonOk(res, {
    siteName: SITE_NAME,
    apiConfigured: Boolean(UPGRADER_API_KEY),
    summary: store.getSummary()
  });
});

app.get("/api/stock", async (req, res) => {
  try {
    const payload = await upgrader.getStock();
    jsonOk(res, payload);
  } catch (error) {
    jsonFail(res, error.message, 502);
  }
});

app.post("/api/info", async (req, res) => {
  const key = String(req.body.key || "").trim();
  if (!key) {
    return jsonFail(res, "Key is required.");
  }

  try {
    const payload = await upgrader.getInfo({ key });
    jsonOk(res, payload);
  } catch (error) {
    jsonFail(res, error.message, 502);
  }
});

app.post("/api/orders/upgrade", async (req, res) => {
  const payload = sanitizeOrderInput(req.body);
  if (!payload.customerEmail || !payload.spotifyLogin || !payload.spotifyPassword) {
    return jsonFail(res, "Customer email, Spotify login, and Spotify password are required.");
  }

  if (!UPGRADER_API_KEY) {
    return jsonFail(res, "Server API key is not configured yet.", 500);
  }

  const claimedKey = store.claimNextUnusedKey();
  if (!claimedKey) {
    return jsonFail(res, "No unused keys are available right now.", 409);
  }

  const order = store.createOrder({
    customerEmail: payload.customerEmail,
    spotifyLogin: payload.spotifyLogin,
    requestedCountry: payload.requestedCountry,
    keyId: claimedKey.id,
    keyPreview: claimedKey.keyPreview
  });
  store.assignClaimedKeyToOrder(claimedKey.id, order.id);

  try {
    const upgradeResponse = await upgrader.upgrade({
      key: claimedKey.key,
      login: payload.spotifyLogin,
      password: payload.spotifyPassword,
      country: payload.requestedCountry
    });

    store.markKeyUsed(claimedKey.id, order.id);
    const completedOrder = store.completeOrder(order.id, {
      status: "success",
      response: upgradeResponse,
      errorMessage: null
    });

    return jsonOk(res, {
      message: "Upgrade sent successfully.",
      order: {
        id: completedOrder.id,
        status: completedOrder.status,
        customerEmail: completedOrder.customerEmail,
        spotifyLogin: completedOrder.spotifyLogin,
        requestedCountry: completedOrder.requestedCountry,
        keyPreview: completedOrder.keyPreview
      },
      upgrade: upgradeResponse
    });
  } catch (error) {
    store.releaseKey(claimedKey.id, order.id, error.message);
    const failedOrder = store.completeOrder(order.id, {
      status: "failed",
      response: null,
      errorMessage: error.message
    });

    return jsonFail(
      res,
      error.message,
      502,
      {
        order: {
          id: failedOrder.id,
          status: failedOrder.status,
          keyPreview: failedOrder.keyPreview
        }
      }
    );
  }
});

app.post("/api/admin/login", (req, res) => {
  const password = String(req.body.password || "");
  if (!ADMIN_PASSWORD) {
    return jsonFail(res, "Admin password is not configured on the server.", 500);
  }
  if (!safeEqual(password, ADMIN_PASSWORD)) {
    return jsonFail(res, "Invalid admin password.", 401);
  }

  const token = makeSession();
  sessions.set(token, { createdAt: Date.now() });
  res.setHeader(
    "Set-Cookie",
    `subsaver_admin=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=28800`
  );
  jsonOk(res, { loggedIn: true });
});

app.post("/api/admin/logout", requireAdmin, (req, res) => {
  const cookies = parseCookies(req);
  if (cookies.subsaver_admin) {
    sessions.delete(cookies.subsaver_admin);
  }
  res.setHeader("Set-Cookie", "subsaver_admin=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0");
  jsonOk(res, { loggedOut: true });
});

app.get("/api/admin/bootstrap", requireAdmin, (req, res) => {
  jsonOk(res, {
    siteName: SITE_NAME,
    summary: store.getSummary(),
    keys: store.getKeys(),
    orders: store.getOrders().slice(0, 60)
  });
});

app.post("/api/admin/keys/import", requireAdmin, (req, res) => {
  const imported = store.importKeys(req.body.keysText, req.body.note);
  jsonOk(res, {
    importedCount: imported.length,
    imported,
    summary: store.getSummary()
  });
});

app.post("/api/admin/keys/:keyId/reset", requireAdmin, (req, res) => {
  const key = store.resetKey(req.params.keyId);
  if (!key) {
    return jsonFail(res, "Key not found.", 404);
  }
  jsonOk(res, {
    key,
    summary: store.getSummary()
  });
});

app.delete("/api/admin/keys/:keyId", requireAdmin, (req, res) => {
  const deleted = store.deleteKey(req.params.keyId);
  if (!deleted) {
    return jsonFail(res, "Key not found.", 404);
  }
  jsonOk(res, {
    deleted: true,
    summary: store.getSummary()
  });
});

app.post("/api/admin/renew", requireAdmin, async (req, res) => {
  const key = String(req.body.key || "").trim();
  const login = String(req.body.login || "").trim();
  const password = String(req.body.password || "").trim();
  const country = countryCode(req.body.country);
  const newemail = String(req.body.newemail || "").trim();

  if (!key || !login || !password) {
    return jsonFail(res, "Key, login, and password are required.");
  }

  try {
    const payload = await upgrader.renew({ key, login, password, country, newemail });
    jsonOk(res, payload);
  } catch (error) {
    jsonFail(res, error.message, 502);
  }
});

app.listen(PORT, () => {
  console.log(`Subsaver V2 running on http://localhost:${PORT}`);
});
