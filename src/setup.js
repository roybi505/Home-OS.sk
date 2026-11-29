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
  const commands = ["start", "list", "undo", "languages"];
  for (const [language, descriptions] of [
    ["", ["Open your shopping list", "Show your shopping list", "Undo your last change", "Choose your language"]],
    ["he", ["פתיחת רשימת הקניות", "הצגת רשימת הקניות", "ביטול השינוי האחרון", "בחירת שפה"]],
  ]) {
    const scope = language ? { language_code: language } : {};
    const expected = commands.map((command, i) => ({ command, description: descriptions[i] }));
    await call("setMyCommands", { ...scope, commands: expected });
    const actual = await call("getMyCommands", scope);
    if (!expected.every(e => actual.some(a => a.command === e.command && a.description === e.description)))
      throw Error("Telegram command registration mismatch");
  }
  const info = await call("getWebhookInfo", {});
  const menu = await call("getChatMenuButton", {});
  if (info.url !== base + "/api/telegram")
    throw Error("Telegram webhook URL mismatch");
  if (menu.type !== "web_app" || ![base, base + "/"].includes(menu.web_app?.url))
    throw Error("Telegram menu URL mismatch");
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

// An operator may arm one registration by writing the SHA-256 ticket digest to D1.
// The ticket expires after five minutes. A concurrent or replayed call cannot reuse it.
export async function registerOnce(req, env) {
  const ticket = req.headers.get("X-Kniot-Registration");
  if (req.method !== "POST" || !/^[0-9a-f]{64}$/.test(ticket ?? "")) throw Error("auth");
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ticket));
  const hash = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
  const claimed = await env.DB.prepare(
    "UPDATE telegram_status SET status='registering' WHERE id=1 AND status=? AND checked_at BETWEEN unixepoch()-300 AND unixepoch() RETURNING id"
  ).bind("requested:" + hash).first();
  if (!claimed) throw Error("auth");
  await configure(env);
  if (req.headers.get("X-Kniot-Profile") === "update") {
    const asset = await env.ASSETS.fetch(new Request(env.PUBLIC_ORIGIN + "/kniot-avatar.jpg"));
    if (!asset.ok) throw Error("Missing avatar");
    const form = new FormData();
    form.append("photo", JSON.stringify({type:"static", photo:"attach://avatar"}));
    form.append("avatar", await asset.blob(), "kniot.jpg");
    const res = await fetch("https://api.telegram.org/bot" + env.API_token_telgram_bot + "/setMyProfilePhoto", {method:"POST",body:form});
    if (!res.ok || (await res.json()).result !== true) throw Error("Profile update failed");
  }
}
