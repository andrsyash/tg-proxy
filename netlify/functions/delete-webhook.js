const axios = require("axios");

/**
 * Removes the Telegram webhook so getUpdates polling can be used.
 *
 * POST /api/delete-webhook
 * Headers: X-Proxy-Secret
 * Body: { "dropPendingUpdates": false }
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

  const dropPendingUpdates = body.dropPendingUpdates ?? body.drop_pending_updates ?? false;
  if (typeof dropPendingUpdates !== "boolean") {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ ok: false, error: "dropPendingUpdates must be a boolean" }),
    };
  }

  try {
    const response = await axios.post(
      `https://api.telegram.org/bot${botToken}/deleteWebhook`,
      { drop_pending_updates: dropPendingUpdates },
      {
        timeout: 10000,
        headers: { "Content-Type": "application/json" },
      }
    );

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        ok: true,
        deleted: response.data?.result === true,
        timestamp: new Date().toISOString(),
      }),
    };
  } catch (error) {
    let statusCode = 500;
    let errorMessage = "Internal server error";

    if (error.response) {
      statusCode = error.response.status;
      errorMessage =
        statusCode === 401
          ? "Unauthorized: Invalid bot token"
          : error.response.data?.description || "Telegram API error";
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
        timestamp: new Date().toISOString(),
      }),
    };
  }
};
