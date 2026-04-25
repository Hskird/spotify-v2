const API_BASE = "https://upgrader.cc/api";

async function parseJson(response) {
  try {
    return await response.json();
  } catch (error) {
    return {
      status: "error",
      message: "Invalid JSON response from Upgrader."
    };
  }
}

function createUpgraderClient({ apiKey, baseUrl = API_BASE }) {
  async function request(path, options = {}) {
    if (!apiKey) {
      throw new Error("Missing Upgrader API key on the server.");
    }

    const response = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers: {
        "X-API-Key": apiKey,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {})
      }
    });

    const payload = await parseJson(response);

    if (!response.ok) {
      throw new Error(payload.message || `Upgrader request failed with ${response.status}.`);
    }

    if (payload && typeof payload === "object") {
      const normalizedStatus = String(payload.status || payload.success || "").toLowerCase();
      if (normalizedStatus && normalizedStatus !== "success" && normalizedStatus !== "true") {
        throw new Error(payload.message || "Upgrader returned an application error.");
      }
    }

    return payload;
  }

  return {
    getStock() {
      return request("/stock", { method: "GET" });
    },
    getInfo({ key }) {
      return request("/info", {
        method: "POST",
        body: JSON.stringify({ key })
      });
    },
    upgrade({ key, login, password, country }) {
      return request("/upgrade", {
        method: "POST",
        body: JSON.stringify({ key, login, password, country })
      });
    },
    renew({ key, login, password, country, newemail }) {
      return request("/renew", {
        method: "POST",
        body: JSON.stringify({ key, login, password, country, newemail })
      });
    }
  };
}

module.exports = {
  createUpgraderClient
};
