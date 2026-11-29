// Telegram credentials stay inside the Worker. Never include upstream request URLs in errors.
export async function configure(env) {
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
}
