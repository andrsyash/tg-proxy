const crypto = require("node:crypto");

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Content-Type": "application/json",
};

function getHeader(eventHeaders, name) {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(eventHeaders || {})) {
    if (key.toLowerCase() === target) return value;
  }
  return undefined;
}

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
      body: JSON.stringify({ ok: false, error: "Only POST allowed" }),
    };
  }

  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!expectedSecret) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ ok: false, error: "TELEGRAM_WEBHOOK_SECRET is not configured" }),
    };
  }

  const providedSecret = getHeader(event.headers, "x-telegram-bot-api-secret-token");
  if (!secretsEqual(providedSecret, expectedSecret)) {
    return {
      statusCode: 401,
      headers,
      body: JSON.stringify({ ok: false, error: "Unauthorized" }),
    };
  }

  let rawBody = event.body || "";
  if (event.isBase64Encoded) {
    rawBody = Buffer.from(rawBody, "base64").toString("utf8");
  }

  let update;
  try {
    update = JSON.parse(rawBody);
  } catch {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ ok: false, error: "Invalid JSON in Telegram update" }),
    };
  }

  if (
    !update ||
    typeof update !== "object" ||
    Array.isArray(update) ||
    !Number.isInteger(update.update_id)
  ) {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ ok: false, error: "Telegram update_id is required" }),
    };
  }

  const publishUrl = process.env.RABBITMQ_PUBLISH_URL;
  const publishUser = process.env.RABBITMQ_PUB_USER;
  const publishPassword = process.env.RABBITMQ_PUB_PASSWORD;

  if (!publishUrl || !publishUser || !publishPassword) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ ok: false, error: "RabbitMQ publisher is not configured" }),
    };
  }

  const rabbitPayload = {
    properties: {
      delivery_mode: 2,
      content_type: "application/json",
      message_id: String(update.update_id),
      correlation_id: String(update.update_id),
      headers: {
        "x-telegram-update-id": String(update.update_id),
      },
    },
    routing_key: process.env.RABBITMQ_ROUTING_KEY || "telegram.update",
    payload: JSON.stringify(update),
    payload_encoding: "string",
  };

  let response;
  try {
    response = await fetch(publishUrl, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${publishUser}:${publishPassword}`).toString("base64")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(rabbitPayload),
      signal: AbortSignal.timeout(8000),
    });
  } catch (error) {
    console.error("RabbitMQ publish request failed:", error.message);
    return {
      statusCode: 502,
      headers,
      body: JSON.stringify({ ok: false, error: "Unable to reach RabbitMQ" }),
    };
  }

  let result = {};
  try {
    result = await response.json();
  } catch {
    result = {};
  }

  if (!response.ok || result.routed !== true) {
    console.error("RabbitMQ did not route Telegram update:", response.status, result);
    return {
      statusCode: 502,
      headers,
      body: JSON.stringify({ ok: false, error: "RabbitMQ did not route Telegram update" }),
    };
  }

  return {
    statusCode: 200,
    headers,
    body: JSON.stringify({
      ok: true,
      updateId: update.update_id,
      routed: true,
    }),
  };
};
