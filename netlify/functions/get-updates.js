const axios = require("axios");

/**
 * Netlify Serverless Function for long polling Telegram getUpdates.
 *
 * POST /api/get-updates
 * Headers: X-Proxy-Secret
 * Body:
 * {
 *   "offset": 123456789, // optional
 *   "limit": 100, // optional, 1-100
 *   "timeout": 25, // optional, 0-40 seconds
 *   "allowedUpdates": ["message", "edited_message"] // optional
 * }
 */

exports.handler = async (event) => {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Proxy-Secret",
    "Content-Type": "application/json",
  };

  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
  }

  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({ ok: false, error: "Only POST allowed" }),
    };
  }

  const proxySecret = process.env.PROXY_SECRET;
  if (proxySecret) {
    const providedSecret =
      event.headers?.["x-proxy-secret"] || event.headers?.["X-Proxy-Secret"];

    if (providedSecret !== proxySecret) {
      return {
        statusCode: 401,
        headers,
        body: JSON.stringify({ ok: false, error: "Unauthorized" }),
      };
    }
  }

  const botToken = process.env.BOT_TOKEN;
  if (!botToken) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ ok: false, error: "BOT_TOKEN is not configured" }),
    };
  }

  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ ok: false, error: "Invalid JSON in request body" }),
    };
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ ok: false, error: "Request body must be a JSON object" }),
    };
  }

  const { offset, limit } = body;
  const timeout = body.timeout === undefined ? 25 : body.timeout;
  const allowedUpdates = body.allowedUpdates ?? body.allowed_updates;

  if (offset !== undefined && (!Number.isInteger(offset) || offset < 0)) {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ ok: false, error: "offset must be a non-negative integer" }),
    };
  }

  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 100)) {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ ok: false, error: "limit must be an integer from 1 to 100" }),
    };
  }

  if (!Number.isInteger(timeout) || timeout < 0 || timeout > 40) {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ ok: false, error: "timeout must be an integer from 0 to 40" }),
    };
  }

  if (
    allowedUpdates !== undefined &&
    (!Array.isArray(allowedUpdates) ||
      allowedUpdates.some((value) => typeof value !== "string" || !value.trim()))
  ) {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({
        ok: false,
        error: "allowedUpdates must be an array of non-empty strings",
      }),
    };
  }

  const payload = { timeout };
  if (offset !== undefined) payload.offset = offset;
  if (limit !== undefined) payload.limit = limit;
  if (allowedUpdates !== undefined) payload.allowed_updates = allowedUpdates;

  try {
    const response = await axios.post(
      `https://api.telegram.org/bot${botToken}/getUpdates`,
      payload,
      {
        timeout: timeout * 1000 + 15000,
        headers: { "Content-Type": "application/json" },
      }
    );

    if (!Array.isArray(response.data?.result)) {
      return {
        statusCode: 502,
        headers,
        body: JSON.stringify({ ok: false, error: "Invalid response from Telegram API" }),
      };
    }

    const updates = response.data.result;
    const lastUpdate = updates[updates.length - 1];

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        ok: true,
        count: updates.length,
        updates,
        nextOffset: lastUpdate ? lastUpdate.update_id + 1 : offset ?? null,
        timestamp: new Date().toISOString(),
      }),
    };
  } catch (error) {
    let statusCode = 500;
    let errorMessage = "Internal server error";
    let retryAfter;

    if (error.response) {
      statusCode = error.response.status;
      const description = error.response.data?.description || "Telegram API error";
      retryAfter = error.response.data?.parameters?.retry_after;

      if (statusCode === 401) {
        errorMessage = "Unauthorized: Invalid bot token";
      } else if (statusCode === 409) {
        errorMessage =
          "Conflict: a webhook is active. Call /api/delete-webhook before polling.";
      } else {
        errorMessage = description;
      }
    } else if (error.code === "ECONNABORTED") {
      statusCode = 504;
      errorMessage = "Gateway timeout: Telegram did not respond in time";
    } else if (error.request) {
      statusCode = 502;
      errorMessage = "Network error: Unable to reach Telegram API";
    }

    return {
      statusCode,
      headers,
      body: JSON.stringify({
        ok: false,
        error: errorMessage,
        ...(retryAfter !== undefined ? { retryAfter } : {}),
        timestamp: new Date().toISOString(),
      }),
    };
  }
};
