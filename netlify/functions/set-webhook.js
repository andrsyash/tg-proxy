const axios = require("axios");

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Proxy-Secret",
  "Content-Type": "application/json",
};

function parseAllowedUpdates(value) {
  if (!value) return ["message", "edited_message", "callback_query"];

  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === "string")) {
      return parsed;
    }
  } catch {
    // Fall back to comma-separated format.
  }

  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

exports.handler = async (event) => {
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
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const webhookUrl =
    process.env.WEBHOOK_URL || "https://tg-tyul.netlify.app/api/telegram-webhook";
  const maxConnections = Number(process.env.TELEGRAM_WEBHOOK_MAX_CONNECTIONS || 10);

  if (!botToken || !webhookSecret) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({
        ok: false,
        error: "BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET must be configured",
      }),
    };
  }

  if (!Number.isInteger(maxConnections) || maxConnections < 1 || maxConnections > 100) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({
        ok: false,
        error: "TELEGRAM_WEBHOOK_MAX_CONNECTIONS must be an integer from 1 to 100",
      }),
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

  const dropPendingUpdates =
    body.dropPendingUpdates ?? body.drop_pending_updates ?? false;

  if (typeof dropPendingUpdates !== "boolean") {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ ok: false, error: "dropPendingUpdates must be a boolean" }),
    };
  }

  try {
    const response = await axios.post(
      `https://api.telegram.org/bot${botToken}/setWebhook`,
      {
        url: webhookUrl,
        secret_token: webhookSecret,
        allowed_updates: parseAllowedUpdates(process.env.TELEGRAM_WEBHOOK_ALLOWED_UPDATES),
        max_connections: maxConnections,
        drop_pending_updates: dropPendingUpdates,
      },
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
        configured: response.data?.result === true,
        url: webhookUrl,
        maxConnections,
        timestamp: new Date().toISOString(),
      }),
    };
  } catch (error) {
    const status = error.response?.status || 502;
    const description =
      error.response?.data?.description || error.message || "Telegram API error";

    return {
      statusCode: status,
      headers,
      body: JSON.stringify({ ok: false, error: description }),
    };
  }
};
