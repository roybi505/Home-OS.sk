import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { database, token, signed } from "./helpers.js";
import { parse } from "../src/parser.js";
import { home, list, modify, manage } from "../src/store.js";
import { identity } from "../src/auth.js";
import worker from "../src/index.js";
for (const [text, expected] of [
  [
    "חלב, ביצים, עגבניות ולחם",
    [
      ["milk", 1, "each"],
      ["eggs", 1, "each"],
      ["tomatoes", 1, "each"],
      ["bread", 1, "each"],
    ],
  ],
  [
    "תוסיף 3 זירו ו-2 חלב",
    [
      ["coke zero", 3, "each"],
      ["milk", 2, "each"],
    ],
  ],
  ["תוסיף קילו עגבניות", [["tomatoes", 1, "kg"]]],
  [
    "Add 2 bottles of milk and 6 eggs",
    [
      ["milk", 2, "bottle"],
      ["eggs", 6, "each"],
    ],
  ],
  [
    "שתי ביצים\nbread",
    [
      ["eggs", 2, "each"],
      ["bread", 1, "each"],
    ],
  ],
  [
    "חלב שקדים, חלב",
    [
      ["חלב שקדים", 1, "each"],
      ["milk", 1, "each"],
    ],
  ],
])
  test(text, () =>
    assert.deepEqual(
      parse(text).products.map((p) => [p.key, p.qty, p.unit]),
      expected,
    ),
  );
test("authentication checks integrity and expiration", async () => {
  assert.equal(await identity(signed(7), token), "7");
  for (const s of [
    signed(7, 4000),
    signed(7, -120),
    signed(7) + "&hash=x",
    signed(7).replace("auth_date=", "auth_date=0") + "x",
  ])
    await assert.rejects(identity(s, token));
});
test("persistent shared edits, revision conflicts, replay, invites, undo and removal", async () => {
  const dir = mkdtempSync(tmpdir() + "/kniot-"),
    path = dir + "/db";
  let db = database(path);
  try {
    const id = await home(db, "1");
    await home(db, "2");
    await assert.rejects(list(db, "2", id));
    const { token } = await manage(db, "1", { type: "invite" }, id);
    await manage(db, "2", { type: "join", token });
    await assert.rejects(manage(db, "2", { type: "join", token }));
    const add = { type: "text", text: "חלב" };
    await Promise.all([
      modify(db, "1", id, add, "1a"),
      modify(db, "2", id, add, "2a"),
    ]);
    await modify(db, "1", id, add, "1a");
    let l = await list(db, "1", id);
    assert.equal(l.data.items[0].qty, 2);
    assert.equal(l.data.items[0].category, "dairy");
    await assert.rejects(modify(db, "1", id, add, "stale", 0));
    const edit = (cmd, key) => modify(db, "1", id, cmd, key);
    await edit(parse("שנה את הכמות של החלב ל-3"), "qty");
    await edit(parse("סמן את החלב כנקנה"), "buy");
    await edit({ type: "clear" }, "clear");
    await edit({ type: "undo" }, "undo");
    assert.equal((await list(db, "2", id)).data.items[0].bought, true);
    await edit({ type: "unbuy", target: "milk" }, "u");
    await edit(parse("Remove milk"), "r");
    db.conn.close();
    db = database(path);
    assert.equal((await list(db, "1", id)).data.items.length, 0);
    await manage(db, "1", { type: "revoke", uid: "2" }, id);
    await assert.rejects(list(db, "2", id));
  } finally {
    db.conn.close();
    rmSync(dir, { recursive: true });
  }
});
test("webhook and signed Mini App use the same list", async (t) => {
  const db = database(),
    env = { DB: db, API_token_telgram_bot: token, WEBHOOK_SECRET: "test-secret" };
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_url, opts) => {
    sent.push(JSON.parse(opts.body));
    return new Response("{}");
  });
  const call = (path, headers = {}, body) =>
    worker.fetch(
      new Request("https://example.test/api/" + path, {
        headers,
        method: body ? "POST" : "GET",
        body: body && JSON.stringify(body),
      }),
      env,
    );
  const update = (n, text) => ({
    update_id: n,
    message: { text, from: { id: 3 }, chat: { id: 3, type: "private" } },
  });
  assert.equal((await call("telegram", {}, update(1, "חלב"))).status, 401);
  const hook = (n, text) =>
    call(
      "telegram",
      { "X-Telegram-Bot-Api-Secret-Token": "test-secret" },
      update(n, text),
    );
  await hook(1, "חלב, ביצים");
  await hook(1, "חלב, ביצים");
  assert.match(sent[0].text, /חלב/);
  assert.ok(sent[0].reply_markup.inline_keyboard[0][0].web_app);
  const headers = { "X-Telegram-Init-Data": signed(3) };
  const get = async () => (await call("state", headers)).json();
  let s = await get();
  assert.equal(s.list.rev, 1);
  assert.equal(
    (await call("state?list=home-3", { "X-Telegram-Init-Data": signed(4) }))
      .status,
    403,
  );
  const op = {
    requestId: crypto.randomUUID(),
    rev: 1,
    type: "edit",
    id: s.list.data.items[0].id,
    name: "Milk",
    category: "dairy",
    qty: 5,
  };
  assert.equal((await call("change", headers, op)).status, 200);
  await hook(2, "תוריד את הביצים");
  assert.equal((await get()).list.data.items.length, 2);
  await hook(3, "אשר");
  assert.equal((await get()).list.data.items.length, 1);
  await hook(4, "מה יש ברשימה?");
  assert.match(sent.at(-1).text, /Milk × 5/);
  await hook(5, "/start");
  assert.match(sent.at(-1).text, /ברוכים הבאים/);
  for (const cmd of ["/start","/list","/undo","/languages"]) assert.ok(sent.at(-1).text.includes(cmd));
  assert.equal((await get()).list.data.items.length, 1);
  await hook(6, "סמן את milk כנקנה");
  assert.match(sent.at(-1).text, /לקופה/);
  await hook(7, "/languages");
  assert.equal(sent.at(-1).reply_markup.keyboard[0].length,2);
  await hook(8, "English 🇬🇧");
  assert.equal((await get()).language,"en");
  await hook(9, "תוסיף לחם");
  assert.match(sent.at(-1).text,/On the list/);
  await call("language",headers,{language:"he"});
  await hook(10,"/start");
  assert.match(sent.at(-1).text,/ברוכים הבאים/);
  await hook(11,"2 לחם");
  assert.match(sent.at(-1).text,/לחם × 2 \(עכשיו 3\)/);
  assert.match(sent.at(-1).reply_markup.inline_keyboard[0][0].web_app.url,/mode=shop/);
  db.conn.close();
});
test("backup restore, custom aliases, categories and explicit confirmation", async () => {
  const env = { DB: database(), API_token_telgram_bot: token };
  const headers = { "X-Telegram-Init-Data": signed(52) };
  const call = async (op) => {
    const r = await worker.fetch(
      new Request("https://example.test/api/change", {
        method: "POST",
        headers,
        body: JSON.stringify(op),
      }),
      env,
    );
    return [r.status, await r.json()];
  };
  let rev = 0;
  async function edit(op) {
    const [status, r] = await call({
      rev,
      requestId: crypto.randomUUID(),
      ...op,
    });
    assert.equal(status, 200, JSON.stringify(r));
    if (r.rev) rev = r.rev;
    return r;
  }
  await edit({ type: "alias", name: "moo", target: "milk" });
  await edit({ type: "category", name: "Friday" });
  await edit({ type: "text", text: "moo, חלב" });
  const original = (await list(env.DB, "52", "home-52")).data;
  assert.equal(original.items[0].qty, 2);
  assert.ok(original.categories.includes("Friday"));
  await edit({ type: "text", text: "לחם" });
  assert.equal((await edit({ type: "restore", data: original })).confirm, true);
  await edit({ type: "restore", data: original, confirmed: true });
  assert.deepEqual((await list(env.DB, "52", "home-52")).data, original);
  await assert.rejects(
    modify(
      env.DB,
      "52",
      "home-52",
      { type: "restore", data: { items: [{}] } },
      "invalid",
    ),
  );
  env.DB.conn.close();
});
test("ambiguous product variants remain separate; composite instructions prompt clarification", async () => {
  const db = database(),
    id = await home(db, "9");
  await modify(
    db,
    "9",
    id,
    { type: "text", text: "milk, 2 bottles of milk, almond milk" },
    "1",
  );
  assert.equal((await list(db, "9", id)).data.items.length, 3);
  await assert.rejects(
    modify(db, "9", id, parse("Remove milk"), "2"),
    /ambiguous/,
  );
  assert.throws(() => parse("milk and remove bread"));
  db.conn.close();
});

test("one-use registration verifies bilingual commands, webhook and Telegram-normalized menu URL", async t => {
  const {registerOnce} = await import("../src/setup.js");
  const {createHash, randomBytes} = await import("node:crypto");
  const {readFileSync} = await import("node:fs");
  const db = database();
  db.conn.exec(readFileSync(new URL("../migrations/0002_telegram_status.sql", import.meta.url), "utf8"));
  const base = "https://example.test", env = {DB:db, API_token_telgram_bot:token, WEBHOOK_SECRET:"test-secret", PUBLIC_ORIGIN:base};
  const commands = new Map();
  t.mock.method(globalThis, "fetch", async (url, opt) => {
    const method = url.split("/").pop(), body = JSON.parse(opt.body);
    let result = true;
    if(method === "getMe") result = {username:"Kniot_app_bot"};
    if(method === "setMyCommands") commands.set(body.language_code ?? "", body.commands);
    if(method === "getMyCommands") result = commands.get(body.language_code ?? "");
    if(method === "getWebhookInfo") result = {url:base + "/api/telegram"};
    if(method === "getChatMenuButton") result = {type:"web_app",web_app:{url:base + "/"}};
    return Response.json({ok:true,result});
  });
  const ticket = randomBytes(32).toString("hex");
  const request = value => new Request(base + "/api/register-telegram",{method:"POST",headers:{"X-Kniot-Registration":value}});
  db.conn.prepare("INSERT INTO telegram_status VALUES(1,unixepoch(),?)").run("requested:" + createHash("sha256").update(ticket).digest("hex"));
  await assert.rejects(registerOnce(request("bad"),env),/auth/);
  await registerOnce(request(ticket),env);
  assert.deepEqual(commands.get("he").map(c=>c.command),["start","list","undo","languages"]);
  assert.equal(db.conn.prepare("SELECT status FROM telegram_status").get().status,"verified");
  await assert.rejects(registerOnce(request(ticket),env),/auth/);
  db.conn.close();
});
