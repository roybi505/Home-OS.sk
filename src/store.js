import { apply, label } from "./model.js";
import { parse } from "./parser.js";
export const sql = (db, q, ...v) => db.prepare(q).bind(...v);
const row = (db, q, ...v) => sql(db, q, ...v).first();
const rows = async (db, q, ...v) => (await sql(db, q, ...v).all()).results;
export async function home(db, u) {
  let user = await row(db, "SELECT active FROM users WHERE uid=?", u);
  if (!user) {
    const id = "home-" + u;
    await db.batch([
      sql(
        db,
        "INSERT OR IGNORE INTO lists(id,name,owner) VALUES(?,?,?)",
        id,
        "🛒",
        u,
      ),
      sql(db, "INSERT OR IGNORE INTO members VALUES(?,?)", u, id),
      sql(db, "INSERT OR IGNORE INTO users(uid,active) VALUES(?,?)", u, id),
    ]);
    user = await row(db, "SELECT active FROM users WHERE uid=?", u);
  }
  return user.active;
}
export async function list(db, u, id) {
  const l = await row(
    db,
    "SELECT id,name,owner,rev,data FROM lists JOIN members ON members.list_id=lists.id WHERE uid=? AND id=?",
    u,
    id,
  );
  if (!l) throw Error("denied");
  return { ...l, owner: l.owner === u, data: JSON.parse(l.data) };
}
export const menus = (db, u) =>
  rows(
    db,
    "SELECT id,name FROM lists JOIN members ON lists.id=members.list_id WHERE uid=? ORDER BY name",
    u,
  );
export const history = (db, id, before) =>
  rows(
    db,
    "SELECT rev,action,purchases,at FROM changes WHERE list_id=? AND rev<? ORDER BY rev DESC LIMIT 50",
    id,
    before || Number.MAX_SAFE_INTEGER,
  );
export const receipt = (db, key) =>
  row(db, "SELECT reply,delivered FROM receipts WHERE id=?", key);
export const record = (db, key, reply) =>
  sql(
    db,
    "INSERT INTO receipts(id,reply) VALUES(?,?)",
    key,
    JSON.stringify(reply),
  );
export async function modify(db, u, id, cmd, key, expected) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const seen = await receipt(db, key);
    if (seen) return JSON.parse(seen.reply);
    const l = await list(db, u, id);
    if (expected != null && expected !== l.rev) throw Error("stale");
    const op = cmd.type === "text" ? parse(cmd.text, l.data.aliases) : cmd;
    const previous = JSON.stringify(l.data);
    let result;
    if (op.type === "undo") {
      const last = await row(
        db,
        "SELECT previous,actor,action FROM changes WHERE list_id=? AND rev=?",
        id,
        l.rev,
      );
      if (!last || last.actor !== u || last.action === "undo")
        throw Error("undo");
      result = { data: JSON.parse(last.previous), purchased: [] };
    } else result = apply(l.data, op);
    const reply = {
      type: op.type,
      rev: l.rev + 1,
      names: op.products?.map((p) => p.name),
      target: op.target,
      remaining: op.type === "buy" ? result.data.items.filter(i => !i.bought).length : undefined,
    };
    try {
      await db.batch([
        record(db, key, reply),
        sql(
          db,
          "INSERT INTO changes(list_id,rev,actor,action,previous,purchases) VALUES(?,?,?,?,?,?)",
          id,
          l.rev + 1,
          u,
          op.type,
          previous,
          JSON.stringify(result.purchased),
        ),
        sql(
          db,
          "UPDATE lists SET data=?, rev=rev+1 WHERE id=?",
          JSON.stringify(result.data),
          id,
        ),
        sql(
          db,
          "UPDATE changes SET previous='' WHERE list_id=? AND rev=?",
          id,
          l.rev,
        ),
      ]);
      return reply;
    } catch (e) {
      const saved = await receipt(db, key);
      if (saved) return JSON.parse(saved.reply);
      if (!String(e.cause ?? e).includes("stale revision")) throw e;
    }
  }
  throw Error("stale");
}
export async function manage(db, u, op, id) {
  if (op.type === "select") id = label(op.id);
  if (op.type === "create") {
    id = crypto.randomUUID();
    await db.batch([
      sql(
        db,
        "INSERT INTO lists(id,name,owner) VALUES(?,?,?)",
        id,
        label(op.name),
        u,
      ),
      sql(db, "INSERT INTO members VALUES(?,?)", u, id),
      sql(db, "UPDATE users SET active=? WHERE uid=?", id, u),
    ]);
  } else if (op.type === "join") {
    const token = label(op.token);
    const inv = await row(
      db,
      "SELECT list_id FROM invites WHERE token=? AND expires>unixepoch()",
      token,
    );
    if (!inv) throw Error("missing");
    id = inv.list_id;
    await db.batch([
      sql(
        db,
        "INSERT OR IGNORE INTO members SELECT ?,list_id FROM invites WHERE token=? AND expires>unixepoch()",
        u,
        token,
      ),
      sql(
        db,
        "UPDATE users SET active=? WHERE uid=? AND EXISTS(SELECT 1 FROM members WHERE uid=? AND list_id=?)",
        id,
        u,
        u,
        id,
      ),
      sql(
        db,
        "DELETE FROM invites WHERE token=? AND EXISTS(SELECT 1 FROM members WHERE uid=? AND list_id=?)",
        token,
        u,
        id,
      ),
    ]);
    await list(db, u, id);
  } else {
    const l = await list(db, u, id);
    if (op.type === "select")
      await sql(db, "UPDATE users SET active=? WHERE uid=? AND EXISTS(SELECT 1 FROM members WHERE uid=? AND list_id=?)", id, u, u, id).run();
    else if (op.type === "invite" && l.owner) {
      const token = crypto.randomUUID();
      await sql(
        db,
        "INSERT INTO invites VALUES(?,?,unixepoch()+86400)",
        token,
        id,
      ).run();
      return { token };
    } else if (op.type === "revoke" && l.owner) {
      const member = label(op.uid);
      if (member === u) throw Error("denied");
      await db.batch([
        sql(db, "DELETE FROM members WHERE list_id=? AND uid=?", id, member),
        sql(db, "UPDATE users SET active='home-'||uid WHERE uid=? AND active=?", member, id),
      ]);
    } else throw Error("denied");
  }
  return { id };
}
