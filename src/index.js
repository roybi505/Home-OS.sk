import { commands, additions } from "../public/guide.js";
import { configure, registerOnce } from "./setup.js";
import { identity, equal } from "./auth.js";
import {
  home,
  list,
  menus,
  history,
  modify,
  manage,
  receipt,
  record,
  sql,
} from "./store.js";
import { parse } from "./parser.js";
const errors = {
  auth: 401,
  denied: 403,
  input: 400,
  missing: 404,
  ambiguous: 409,
  undo: 409,
  stale: 409,
};
const json = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
const now = () => Math.floor(Date.now() / 1000);
const dangerous = new Set(["remove", "clear", "restore"]);
async function bot(env, body, origin) {
  const m = body.message;
  if (
    !Number.isSafeInteger(body.update_id) ||
    !m?.text ||
    m.chat?.type !== "private" ||
    m.chat.id !== m.from?.id
  )
    return json({ ok: true });
  const db = env.DB,
    u = String(m.from.id),
    key = "tg:" + body.update_id;
  const id = await home(db, u);
  let he = (await sql(db, "SELECT language FROM users WHERE uid=?", u).first()).language === "he";
  const tr = (a, b) => (he ? b : a);
  let saved = await receipt(db, key),
    reply = saved && JSON.parse(saved.reply);
  if (saved?.delivered) return json({ ok: true });
  if (!saved) {
    try {
      const l = await list(db, u, id);
      const input = m.text.trim();
      const languageCommand = input.match(/^\/languages(?:@kniot_app_bot)?(?:\s+(he|en))?$/i);
      const choice = languageCommand?.[1]?.toLowerCase() ??
        (input === "עברית 🇮🇱" ? "he" : input === "English 🇬🇧" ? "en" : null);
      if (choice) {
        he = choice === "he";
        reply = {message: tr("English it is! 🛒", "מעכשיו בעברית 🛒"), removeKeyboard: true};
        await db.batch([record(db, key, reply), sql(db, "UPDATE users SET language=? WHERE uid=?", choice, u)]);
        saved = true;
      } else if (languageCommand) {
        reply = {message: "באיזו שפה נדבר? · Choose your language", languages: true};
      } else if (/^\/start(?:@kniot_app_bot)?$/i.test(m.text.trim())) {
        reply = { message: tr(
          "Hey, welcome to Kniot 🛒\nWhat are we picking up? Send me “milk, 6 eggs and bread” and I’ll sort the list. At the shop, open it below and tick things off as you go.",
          "היי, ברוכים הבאים ל־Kniot 🛒\nמה חסר בבית? אפשר לכתוב לי ״חלב, 6 ביצים ולחם״ ואני כבר אסדר את הרשימה. בסופר פותחים אותה בכפתור למטה ומסמנים מה נכנס לעגלה."
        ) + "\n\n" + commands(he).map(([cmd, description]) => cmd + "  " + description).join("\n") };
      } else if (/^(?:confirm|אשר)$/i.test(m.text.trim())) {
        const p = await sql(
          db,
          "SELECT * FROM pending WHERE uid=? AND expires>?",
          u,
          now(),
        ).first();
        if (!p || p.list_id !== id) throw Error("stale");
        reply = await modify(db, u, id, JSON.parse(p.command), key, p.rev);
      } else {
        const cmd = parse(m.text, l.data.aliases);
        if (cmd.type === "show") {
          const lines = l.data.items.map(
            (i) =>
              (i.bought ? "☑" : "☐") +
              " " +
              i.name +
              " × " +
              i.qty +
              (i.unit === "each" ? "" : " " + i.unit),
          );
          reply = {
            message:
              lines.join("\n") || tr("A fresh list 📝 What shall we pick up?", "הרשימה ריקה 📝 מה להביא מהסופר?"),
          };
        } else if (dangerous.has(cmd.type)) {
          reply = {
            message:
              tr("Confirm", "לאישור") +
              " " +
              (cmd.target ??
                tr("clear purchased items", "מחיקת הפריטים שנקנו")) +
              "? " +
              tr(
                "Reply “confirm” within 2 minutes.",
                "שלח ״אשר״ תוך שתי דקות.",
              ),
          };
          await db.batch([
            record(db, key, reply),
            sql(
              db,
              "INSERT OR REPLACE INTO pending VALUES(?,?,?,?,?)",
              u,
              id,
              l.rev,
              JSON.stringify(cmd),
              now() + 120,
            ),
          ]);
          saved = true;
        } else
          reply = await modify(
            db,
            u,
            id,
            cmd,
            key,
            cmd.type === "add" ? null : l.rev,
          );
      }
    } catch (e) {
      if (!errors[e.message]) throw e;
      const messages = {
        missing: tr("Item not found.", "המוצר לא נמצא."),
        undo: tr(
          "Only your latest change can be undone.",
          "ניתן לבטל רק את השינוי האחרון שלך.",
        ),
        stale: tr(
          "The list changed or confirmation expired. Send the command again.",
          "הרשימה השתנתה או שהאישור פג. שלח שוב את הפקודה.",
        ),
      };
      reply = {
        message:
          messages[e.message] ??
          tr(
            "Please clarify the product or edit it in the list.",
            "איזה מוצר לשנות? אפשר גם לערוך אותו ברשימה.",
          ),
      };
    }
    if (reply.message && !saved) {
      await sql(
        db,
        "INSERT OR IGNORE INTO receipts(id,reply) VALUES(?,?)",
        key,
        JSON.stringify(reply),
      ).run();
      reply = JSON.parse((await receipt(db, key)).reply);
    }
  }
  const actions = {
    add: tr("On the list 📝", "רשמתי 📝"),
    undo: tr("One step back ↶", "חזרנו צעד אחורה ↶"),
    buy: tr("In the basket ✓", "נכנס לעגלה ✓"),
    unbuy: tr("Unmarked", "הסימון בוטל"),
    remove: tr("Removed", "הוסר"),
    clear: tr("Purchased items cleared", "הפריטים שנקנו נמחקו"),
    quantity: tr("Quantity updated", "הכמות עודכנה"),
  };
  const message =
    reply.message ??
    [actions[reply.type], reply.additions ? additions(reply.additions, he) : reply.names?.join(", ") ?? reply.target]
      .filter(Boolean)
      .join(" · ");
  const remaining = reply.type === "buy" && Number.isInteger(reply.remaining)
    ? (reply.remaining ? tr("Still to pick up: " + reply.remaining, "עוד פריטים לאסוף: " + reply.remaining) : tr("That’s everything. Happy checkout! 🛒", "זה הכול. לקופה! 🛒"))
    : "";
  const chunks = (message + (remaining ? "\n" + remaining : "")).match(/[\s\S]{1,3900}/gu) || [message];
  for (const text of chunks) {
    const response = await fetch(
      "https://api.telegram.org/bot" + env.API_token_telgram_bot + "/sendMessage",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: m.chat.id,
          text,
          reply_markup: reply.languages ? {
            keyboard: [[{text:"עברית 🇮🇱"}, {text:"English 🇬🇧"}]],
            resize_keyboard: true, one_time_keyboard: true,
          } : reply.removeKeyboard ? {remove_keyboard:true} : {
            inline_keyboard: [
              [
                {
                  text: tr("🛒 Go shopping", "🛒 לסופר"),
                  web_app: { url: origin + "/?mode=shop" },
                },
              ],
            ],
          },
        }),
      },
    );
    if (!response.ok) throw Error("delivery");
  }
  await sql(db, "UPDATE receipts SET delivered=1 WHERE id=?", key).run();
  return json({ ok: true });
}
export default {
  async scheduled(event, env) {
    await configure(env);
  },
  async fetch(req, env) {
    try {
      const url = new URL(req.url),
        path = url.pathname;
      if (!path.startsWith("/api/")) return env.ASSETS.fetch(req);
      if (path === "/api/register-telegram") {
        await registerOnce(req, env);
        return json({ ok: true });
      }
      if (path === "/api/telegram") {
        if (
          req.method !== "POST" ||
          !equal(
            env.WEBHOOK_SECRET,
            req.headers.get("X-Telegram-Bot-Api-Secret-Token"),
          )
        )
          throw Error("auth");
        return await bot(env, await req.json(), url.origin);
      }
      const u = await identity(
        req.headers.get("X-Telegram-Init-Data"),
        env.API_token_telgram_bot,
      );
      const active = await home(env.DB, u),
        id = url.searchParams.get("list") || active;
      if (req.method === "GET") {
        const l = await list(env.DB, u, id);
        if (path === "/api/state")
          return json({ list: l, lists: await menus(env.DB, u), language: (await sql(env.DB, "SELECT language FROM users WHERE uid=?", u).first()).language });
        if (path === "/api/history")
          return json(
            await history(env.DB, id, Number(url.searchParams.get("before"))),
          );
        if (path === "/api/members" && l.owner)
          return json(
            (
              await sql(
                env.DB,
                "SELECT uid FROM members WHERE list_id=? AND uid<>?",
                id,
                u,
              ).all()
            ).results,
          );
      }
      if (req.method === "POST") {
        const op = await req.json();
        if (path === "/api/language") {
          if (!["he","en"].includes(op.language)) throw Error("input");
          await sql(env.DB, "UPDATE users SET language=? WHERE uid=?", op.language, u).run();
          return json({language: op.language});
        }
        if (path === "/api/lists") return json(await manage(env.DB, u, op, id));
        if (path === "/api/change") {
          let cmd = op;
          if (op.type === "text") {
            const l = await list(env.DB, u, id);
            cmd = parse(op.text, l.data.aliases);
          }
          if (cmd.type === "show") return json({ type: "show" });
          if (
            ![
              "add",
              "remove",
              "buy",
              "unbuy",
              "quantity",
              "edit",
              "clear",
              "restore",
              "category",
              "alias",
              "undo",
            ].includes(cmd.type) ||
            (cmd.type === "add" && op.type !== "text")
          )
            throw Error("input");
          if (dangerous.has(cmd.type) && op.confirmed !== true)
            return json({ confirm: true });
          if (
            !/^[a-f0-9-]{36}$/i.test(op.requestId ?? "") ||
            !Number.isSafeInteger(op.rev)
          )
            throw Error("input");
          return json(
            await modify(
              env.DB,
              u,
              id,
              cmd,
              "app:" + u + ":" + id + ":" + op.requestId,
              op.rev,
            ),
          );
        }
      }
      return json({ error: "missing" }, 404);
    } catch (e) {
      const code =
        errors[e.message] ||
        (e instanceof SyntaxError || e instanceof TypeError ? 400 : 503);
      return json(
        {
          error: errors[e.message]
            ? e.message
            : code === 400
              ? "input"
              : "unavailable",
        },
        code,
      );
    }
  },
};
