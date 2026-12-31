const axios = require("axios");

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Proxy-Secret",
  "Content-Type": "application/json",
};

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
  }

  if (event.httpMethod !== "GET" && event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({ ok: false, error: "Only GET or POST allowed" }),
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

  try {
    const response = await axios.get(
      `https://api.telegram.org/bot${botToken}/getWebhookInfo`,
      { timeout: 10000 }
    );

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ ok: true, result: response.data?.result || null }),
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
