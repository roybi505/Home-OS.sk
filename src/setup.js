// Telegram credentials stay inside the Worker. Never include upstream request URLs in errors.
async function register(env) {
  if (!env.API_token_telgram_bot || !env.WEBHOOK_SECRET)
    throw Error("Missing Worker secrets");
  const call = async (method, payload) => {
    try {
      const res = await fetch(
        "https://api.telegram.org/bot" + env.API_token_telgram_bot + "/" + method,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json();
      if (!res.ok || !data.ok) throw Error();
      return data.result;
    } catch {
      throw Error("Telegram configuration failed: " + method);
    }
  };
  const bot = await call("getMe", {});
  if (bot.username?.toLowerCase() !== "kniot_app_bot")
    throw Error("Unexpected Telegram bot");
  const base = env.PUBLIC_ORIGIN;
  await call("setWebhook", {
    url: base + "/api/telegram",
    secret_token: env.WEBHOOK_SECRET,
    allowed_updates: ["message"],
    drop_pending_updates: false,
  });
  await call("setChatMenuButton", {
    menu_button: {
      type: "web_app",
      text: "Kniot · קניות",
      web_app: { url: base },
    },
  });
  const info = await call("getWebhookInfo", {});
  const menu = await call("getChatMenuButton", {});
  if (info.url !== base + "/api/telegram" || menu.web_app?.url !== base)
    throw Error("Telegram returned unexpected webhook or menu");
}

export async function configure(env) {
  let status = "verified";
  try {
    await register(env);
  } catch (e) {
    // register only throws sanitized messages, never token-bearing URLs.
    status = e.message;
    throw e;
  } finally {
    await env.DB.prepare(
      "INSERT OR REPLACE INTO telegram_status(id, checked_at, status) VALUES(1, unixepoch(), ?)"
    ).bind(status).run();
  }
}
