const crypto = require("node:crypto");
const axios = require("axios");

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Proxy-Secret",
  "Content-Type": "application/json",
};

function secretsEqual(left, right) {
  const leftBuffer = Buffer.from(String(left || ""));
  const rightBuffer = Buffer.from(String(right || ""));

  if (leftBuffer.length !== rightBuffer.length) return false;
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers, body: "" };
  }

  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({ success: false, error: "Only POST allowed" }),
    };
  }

  const proxySecret = process.env.PROXY_SECRET;
  if (!proxySecret) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({
        success: false,
        error: "PROXY_SECRET is not configured",
      }),
    };
  }

  const providedSecret =
    event.headers?.["x-proxy-secret"] || event.headers?.["X-Proxy-Secret"];
  if (!secretsEqual(providedSecret, proxySecret)) {
    return {
      statusCode: 401,
      headers,
      body: JSON.stringify({ success: false, error: "Unauthorized" }),
    };
  }

  const botToken = process.env.OPERATOR_ALERT_BOT_TOKEN;
  const chatId = process.env.OPERATOR_ALERT_CHAT_ID;
  if (!botToken || !chatId) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({
        success: false,
        error:
          "OPERATOR_ALERT_BOT_TOKEN and OPERATOR_ALERT_CHAT_ID must be configured",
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
      body: JSON.stringify({ success: false, error: "Invalid JSON" }),
    };
  }

  const message = typeof body.message === "string" ? body.message : "";
  if (!message.trim() || message.length > 4096) {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({
        success: false,
        error: "Message must contain 1 to 4096 characters",
      }),
    };
  }

  try {
    const response = await axios.post(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        chat_id: chatId,
        text: message,
        disable_web_page_preview: true,
      },
      {
        timeout: 10000,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      },
    );

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        success: true,
        messageId: response.data?.result?.message_id,
      }),
    };
  } catch (error) {
    const statusCode = error.response?.status || 502;
    const errorMessage =
      error.response?.data?.description ||
      (error.request
        ? "Unable to reach Telegram API"
        : error.message || "Telegram API error");

    console.error("Error sending operator alert:", errorMessage);

    return {
      statusCode,
      headers,
      body: JSON.stringify({ success: false, error: errorMessage }),
    };
  }
};
