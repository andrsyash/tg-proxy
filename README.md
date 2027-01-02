# Telegram Bot Proxy API

Netlify Functions gateway for sending Telegram messages and receiving bot
updates through long polling.

## Endpoints

```text
POST /api/send-message
POST /api/send-photo
POST /api/send-operator-alert
POST /api/get-updates
POST /api/delete-webhook
POST /api/telegram-webhook
POST /api/set-webhook
GET  /api/webhook-info
```

When PROXY_SECRET is configured, every POST request must include:

```http
X-Proxy-Secret: <PROXY_SECRET>
```

## Netlify Environment Variables

| Variable                         | Required                     | Purpose                                               |
| -------------------------------- | ---------------------------- | ----------------------------------------------------- |
| BOT_TOKEN                        | Yes, for polling             | Telegram bot token from BotFather                     |
| PROXY_SECRET                     | Strongly recommended         | Shared secret required by API callers                 |
| OPERATOR_ALERT_BOT_TOKEN         | Required for operator alerts | Token of the separate notification bot                |
| OPERATOR_ALERT_CHAT_ID           | Required for operator alerts | Destination Telegram group chat ID                    |
| CHAT_ID                          | Optional                     | Default destination for outgoing messages             |
| TELEGRAM_WEBHOOK_SECRET          | Required for webhook mode    | Secret verified in Telegram webhook header            |
| RABBITMQ_PUBLISH_URL             | Required for webhook mode    | Public RabbitMQ Management publish endpoint           |
| RABBITMQ_PUB_USER                | Required for webhook mode    | Publish-only RabbitMQ username                        |
| RABBITMQ_PUB_PASSWORD            | Required for webhook mode    | Publish-only RabbitMQ password                        |
| RABBITMQ_ROUTING_KEY             | Optional                     | Routing key, defaults to `telegram.update`            |
| WEBHOOK_URL                      | Optional                     | Telegram webhook URL registered by `/api/set-webhook` |
| TELEGRAM_WEBHOOK_ALLOWED_UPDATES | Optional                     | JSON array or comma-separated Telegram update types   |
| TELEGRAM_WEBHOOK_MAX_CONNECTIONS | Optional                     | Telegram webhook concurrency, defaults to 10          |

The functions prefer BOT_TOKEN from the environment and do not allow request
data to replace it. Never commit the bot token or a local .env file.

## Send a Message

Request:

```http
POST /api/send-message
Content-Type: application/json
X-Proxy-Secret: <PROXY_SECRET>
```

```json
{
  "chatId": 123456789,
  "message": "Hello from API!",
  "parseMode": "HTML",
  "threadId": 123
}
```

parseMode and threadId are optional. threadId is used for Telegram forum topics.

Successful response:

```json
{
  "success": true,
  "messageId": 123,
  "chatId": 123456789,
  "timestamp": "2026-12-28T13:10:23.856Z"
}
```

## Send a Photo

Send raw image bytes to:

```text
POST /api/send-photo?chatId=123456789&caption=Chart
```

Optional query parameters:

- threadId - Telegram forum topic ID;
- caption - image caption.

Send the same X-Proxy-Secret header as for /api/send-message.

## Send an Operator Alert

This endpoint always uses `OPERATOR_ALERT_BOT_TOKEN` and
`OPERATOR_ALERT_CHAT_ID` from Netlify Environment Variables. The caller cannot
override either value.

```http
POST /api/send-operator-alert
Content-Type: application/json
X-Proxy-Secret: <PROXY_SECRET>
```

```json
{
  "message": "Требуется оператор\nБеседа: #42"
}
```

The message must contain from 1 to 4096 characters. A successful response
contains the Telegram `messageId`.

## Receive Incoming Updates

The server should repeatedly call:

```http
POST /api/get-updates
Content-Type: application/json
X-Proxy-Secret: <PROXY_SECRET>
```

```json
{
  "offset": 123456790,
  "limit": 100,
  "timeout": 25,
  "allowedUpdates": ["message", "edited_message", "callback_query"]
}
```

All body fields are optional:

- offset - non-negative integer; use the previous response's nextOffset;
- limit - integer from 1 to 100;
- timeout - long-polling timeout from 0 to 40 seconds; defaults to 25;
- allowedUpdates - optional array of Telegram update types.

Safe polling response:

```json
{
  "ok": true,
  "count": 1,
  "updates": [],
  "nextOffset": 123456791,
  "timestamp": "2026-12-28T13:10:23.856Z"
}
```

Store nextOffset in a database after processing each batch. Only one server
process should poll the same bot at a time.

Telegram does not allow getUpdates while a webhook is active. Before the first
polling run, call /api/delete-webhook.

## RabbitMQ Webhook Mode

Telegram can deliver updates to:

```text
POST /api/telegram-webhook
```

The webhook function verifies `X-Telegram-Bot-Api-Secret-Token`, publishes the
raw update to RabbitMQ with `delivery_mode=2`, and returns HTTP 200 only after
RabbitMQ confirms `routed: true`.

Register the webhook through the protected helper:

```http
POST /api/set-webhook
Content-Type: application/json
X-Proxy-Secret: <PROXY_SECRET>

{}
```

Check Telegram delivery status:

```http
GET /api/webhook-info
X-Proxy-Secret: <PROXY_SECRET>
```

Webhook and `/api/get-updates` are mutually exclusive. Stop the polling process
before enabling the webhook. To roll back, call `/api/delete-webhook`.

## Delete a Webhook

```http
POST /api/delete-webhook
Content-Type: application/json
X-Proxy-Secret: <PROXY_SECRET>
```

```json
{
  "dropPendingUpdates": false
}
```

The body is optional and defaults to dropPendingUpdates: false. Set it to true
only when pending Telegram updates should be discarded.

## Local Development

Requirements: Node.js 22.13 or newer.

```bash
npm install
cp .env.example .env
npm run dev
```

The local site is available at http://localhost:8888. Put real values in .env;
it is ignored by Git. Outbound Telegram requests require HTTPS access to
api.telegram.org from the machine running Netlify Dev.

## AI Bot Architecture

```text
Telegram users
      |  updates via getUpdates
      v
Netlify /api/get-updates
      |
      v
Your server: AI / LLM / dialogue state
      |
      v
Netlify /api/send-message
      |
      v
Telegram users
```

Netlify handles the Telegram connection. The AI logic, model keys, dialogue
storage, and operator handover remain on the server.

The Netlify project is not a Telegram webhook receiver and does not run AI
logic itself. A synchronous Netlify Function can run for up to 60 seconds, so
the polling endpoint caps Telegram's long-polling timeout at 40 seconds.

## Security

- Set PROXY_SECRET in Netlify and use the same value on the server.
- Send PROXY_SECRET only in the X-Proxy-Secret header over HTTPS.
- Keep BOT_TOKEN in Netlify Environment Variables with Functions scope.
- Keep local .env files ignored by Git.
- Persist Telegram offset values to prevent duplicate processing after restart.
- Do not expose /api/get-updates or /api/delete-webhook in browser code.
