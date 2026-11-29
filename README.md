# Kniot · קניות

A bilingual Telegram shopping list bot and Mini App. A Cloudflare Worker serves the webhook, authenticated JSON API and static interface. One D1 database owns the lists. There is no paid AI integration. The parser and UI run as native JavaScript modules.

## Infrastructure and recovery point

The legacy public URL returned HTTP 200 and the Home OS HTML. The original main branch defined Worker home-os-sk, a static ASSETS binding and no database binding. The legacy AI module referenced Gemini. A deployment workflow existed on a separate infrastructure branch. Cloudflare account-level resources, plan, bindings and account usage must be inspected during authenticated deployment.

The GitHub branch archive/home-os-before-kniot preserves commit 05ac41f62094b45c82ec0399fe02dc88bd69c7c5. Browser-local Home OS data is outside Git. Kniot uses separate keys and a dedicated D1 database. The retiring service worker removes only the former homeos-v1 asset cache.

## Deploy

1. In Cloudflare, verify Workers Free, D1 headroom and the existing Worker name/URL. Record its current deployment version and bindings. Keep the previous deployment available for rollback.
2. Use Node 24 and run npm ci and npm test. Authenticate Wrangler to the intended account. Run npx wrangler d1 create kniot, or identify the existing dedicated Kniot database on retry. Set its returned non-secret database ID in wrangler.jsonc. Do not point this binding at a legacy database.
3. Apply npx wrangler d1 migrations apply kniot --remote. Migrations are numbered and tracked by Wrangler. Export existing Kniot data before any subsequent migration.
4. On the existing Worker, add encrypted Secrets named API_token_telgram_bot and WEBHOOK_SECRET. Enter the BotFather token directly in Cloudflare. Generate an independent random webhook secret of at least 32 URL-safe characters. Avoid chat, source files, shell arguments and debug logging. Reuse the same secret across registration and delivery.
5. Verify PUBLIC_ORIGIN matches the HTTPS Worker origin. Run npx wrangler deploy --dry-run and npx wrangler deploy. The hourly scheduled handler verifies the bot username and configures Telegram's webhook and menu on minute 7 UTC. It preserves pending updates. Manual cron invocation via Cloudflare tooling can accelerate commissioning. Only the Worker contacts the Bot API with the token.
6. Open @Kniot_app_bot in a private Telegram chat. Send “חלב, ביצים, עגבניות ולחם”, inspect the reply and open the button. Change a quantity, purchase and undo. Join another user's single-use invitation and confirm changes on both devices. Check Android, iOS and desktop before production sign-off.

## Cost and capacity

Verified published Workers Free limits on 2026-11-29: 100,000 requests/day, 10 ms CPU per invocation, 128 MB memory and 50 subrequests per invocation. D1 Free provides 5 million rows read/day, 100,000 rows written/day, 500 MB per database, 5 GB across the account and 10 databases. D1 Free Time Travel is seven days. The architecture targets $0/month within those account-wide allowances. Actual account plan, traffic and billing require authenticated verification. A shared-list client checks for changes every 15 seconds while visible in list or shopping mode and pauses during entry. A continuously visible client can therefore use about 5,760 polling requests/day. Check account-wide headroom in Workers Metrics and D1 Row Metrics before cutover and during use.

- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/d1/platform/pricing/
- https://developers.cloudflare.com/d1/platform/limits/

## Backup, restore and rollback

Settings exports the selected list's products, quantities, bought flags, aliases and custom categories as versioned JSON. Restore requires membership, a current revision and confirmation. It replaces the open list contents. Invitations, membership and history are outside this portable export.

For a full backup run npx wrangler d1 export kniot --remote --output=kniot-backup.sql. Store the SQL securely outside Git because it contains Telegram IDs and shopping records. To verify recovery, import the SQL into a new empty D1 database with npx wrangler d1 execute NEW_DATABASE --remote --file=kniot-backup.sql and compare list, member and change counts before switching bindings. D1 Time Travel offers time-limited recovery. Preserve a current export before a point-in-time restoration. For application rollback, select the recorded previous version in Cloudflare Deployments and restore its triggers and bindings. Keep the Kniot database and its export. The Git archive supports rebuilding the original code.

## Reliability and product behavior

- Telegram Mini App HMAC validation, a one-hour freshness window, private bot chats, a secret webhook header, parameterized SQL and server-side membership checks protect list data. Reopen the Mini App when authentication expires.
- The transaction batches the receipt, revision-checked change record and list update. Changes from another shopper cause stale edits to refresh. Concurrent bot additions retry. Undo restores the most recent action by the current user only when nobody has changed the list since. No collaborator's intervening edits are overwritten.
- Confirmation of a destructive bot command expires after two minutes and is bound to its list and revision. Webhook replay cannot apply a mutation twice. A transport failure between Telegram accepting a reply and delivery acknowledgement can produce a duplicate reply.
- Sharing codes are single-use, valid for 24 hours, and issued by the owner. Redeeming a code grants editing access. Owners can revoke a member in Settings. Codes are bearer credentials.
- Unqualified matching merges only the same normalized product and unit on active rows. Milk, almond milk and bottled milk remain distinct. Custom aliases affect future input. Unknown product names use Other. Shopping suggestions summarize the history loaded in the interface, initially 50 recent actions. Earlier history is paginated.
- The parser supports a practical local vocabulary; unknown names remain user-entered text. Voice and images are outside this release. List contents must fit D1's row-size limit. The latest undo snapshot and chronological events occupy storage. Check D1 usage before large restores.

## Reproduce verification

Run npm test with Node 24. Tests exercise the real Worker handlers, parser and SQL schema with temporary SQLite databases; Bot API delivery uses a test transport. For the mobile browser check, apply migrations locally, start wrangler dev on port 8799 with local-only dummy API_token_telgram_bot=unit-test-placeholder, install Python Playwright and Chromium, and run python tests/mobile.py. Set CHROMIUM_BIN to override the browser binary. The test supplies synthetic Telegram launch data and uses the running local Worker/D1. It is independent of the live Telegram acceptance check above.

### Verify Telegram registration

The Worker registers /start, /list and /undo in English and Hebrew, then reads back the commands, webhook URL and default Mini App menu from Telegram. A successful registration writes verified to telegram_status. For commissioning between scheduled runs, an account operator can create a random 32-byte hex ticket, write requested: followed by its SHA-256 hex digest to telegram_status row 1 with the current Unix timestamp, then POST to /api/register-telegram with the ticket in X-Kniot-Registration. The ticket is single-use and expires after five minutes. This action uses the fixed production destination and preserves queued messages.
