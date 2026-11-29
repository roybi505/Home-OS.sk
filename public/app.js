import { commands, additions } from "./guide.js";
const tg = window.Telegram?.WebApp,
  $ = (id) => document.getElementById(id);
let he = localStorage.kniotLanguage !== "en";
let screen = new URLSearchParams(location.search).get("mode") === "shop" ? "shop" : "list",
  state,
  events = [],
  generation = 0,
  loading = false;
const t = (en, il) => (he ? il : en);
const titles = () => ({
  list: t("List", "רשימה"),
  shop: t("Shopping mode", "מצב קנייה"),
  lists: t("Lists", "רשימות"),
  history: t("History", "היסטוריה"),
  settings: t("Settings", "הגדרות"),
});
const category = (c) =>
  ({
    dairy: t("Dairy & eggs", "חלב וביצים"),
    produce: t("Fruit & vegetables", "פירות וירקות"),
    bakery: t("Bakery", "מאפים"),
    drinks: t("Drinks", "משקאות"),
    pantry: t("Pantry", "מזווה"),
    meat: t("Meat", "בשר"),
    household: t("Household", "לבית"),
    other: t("Other", "אחר"),
  })[c] ?? c;
const unit = (u) =>
  ({
    each: "",
    kg: t("kg", "ק״ג"),
    g: t("g", "גרם"),
    l: t("L", "ל׳"),
    ml: t("mL", "מ״ל"),
    bottle: t("btl", "בק׳"),
    pack: t("pack", "חב׳"),
  })[u] ?? u;
function el(tag, txt, cls) {
  const n = document.createElement(tag);
  if (txt != null) n.textContent = txt;
  if (cls) n.className = cls;
  return n;
}
function status(msg) {
  $("status").textContent = msg;
}
function fail(e) {
  const messages = {
    auth: t("Reopen this list from Telegram.", "פתח מחדש דרך טלגרם."),
    stale: t(
      "The list changed. Review it and try again.",
      "הרשימה השתנתה. בדוק ונסה שוב.",
    ),
    ambiguous: t(
      "Choose the exact item in the list.",
      "בחר את המוצר המדויק ברשימה.",
    ),
    undo: t(
      "Only your latest action can be undone.",
      "אפשר לבטל רק את הפעולה האחרונה שלך.",
    ),
    missing: t("Item or invitation not found.", "המוצר או ההזמנה לא נמצאו."),
    denied: t("Access denied.", "אין הרשאה."),
    input: t("Check your entry.", "בדוק את הפרטים."),
  };
  status(
    messages[e.message] ||
      t("Could not complete. Try again.", "הפעולה נכשלה. נסה שוב."),
  );
}
function button(txt, fn, cls) {
  const b = el("button", txt, cls);
  b.type = "button";
  b.onclick = async () => {
    b.disabled = true;
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      b.disabled = false;
    }
  };
  return b;
}
async function api(path, op) {
  const r = await fetch("/api/" + path, {
    method: op ? "POST" : "GET",
    headers: {
      "X-Telegram-Init-Data": tg.initData,
      "Content-Type": "application/json",
    },
    body: op && JSON.stringify(op),
  });
  const v = await r.json();
  if (!r.ok) throw Error(v.error);
  return v;
}
function dialog(title, fields, submit) {
  const f = $("form"),
    d = $("dialog");
  f.replaceChildren(el("h2", title));
  for (const [name, caption, value, type] of fields) {
    const l = el("label", caption),
      i = el("input");
    i.name = name;
    i.value = value || "";
    i.type = type || "text";
    if (name === "category") {
      const choices = el("datalist");
      choices.id = "category-options";
      for (const c of new Set([
        ...state.list.data.categories,
        ...state.list.data.items.map((x) => category(x.category)),
      ])) {
        const o = el("option");
        o.value = c;
        choices.append(o);
      }
      i.setAttribute("list", choices.id);
      f.append(choices);
    }
    if (type === "number") {
      i.step = "any";
      i.min = "0.000001";
    }
    i.dir = "auto";
    i.required = true;
    l.append(i);
    f.append(l);
  }
  const ok = el("button", t("Save", "שמור"), "primary");
  f.append(
    ok,
    button(t("Cancel", "ביטול"), () => d.close()),
  );
  f.onsubmit = async (e) => {
    e.preventDefault();
    ok.disabled = true;
    try {
      await submit(Object.fromEntries(new FormData(f)));
      d.close();
    } catch (err) {
      d.close();
      fail(err);
    } finally {
      ok.disabled = false;
    }
  };
  d.showModal();
}
let undoTimer;
function dismissUndo() {
  clearTimeout(undoTimer);
  $("quick-undo").replaceChildren();
}
function offerUndo(id, rev, name) {
  dismissUndo();
  const undo = button(t("Undo", "ביטול"), async () => {
    dismissUndo();
    if (state.list.id === id) await change({type:"undo"}, rev);
  });
  $("quick-undo").append(el("bdi", name + t(" · In the basket ✓", " · בעגלה ✓")), undo);
  undoTimer = setTimeout(dismissUndo, 8000);
}
async function change(op, expectedRev = state.list.rev) {
  const id = state.list.id,
    query = "change?list=" + encodeURIComponent(id);
  const payload = {
    ...op,
    rev: expectedRev,
    requestId: crypto.randomUUID(),
  };
  try {
    let r = await api(query, payload);
    if (r.confirm) {
      if (!window.confirm(t("Confirm this change?", "לאשר את השינוי?")))
        return false;
      r = await api(query, { ...payload, confirmed: true });
    }
    const feedback = {
      add: t("On the list 📝", "נוסף לרשימה 📝"),
      buy: r.remaining === 0 ? t("All packed. Checkout time! 🛒", "הכול בעגלה. לקופה! 🛒") : t("In the basket ✓", "נכנס לעגלה ✓"),
      unbuy: t("Back on the list", "חזר לרשימה"),
      undo: t("One step back ↶", "חזרנו צעד אחורה ↶"),
    };
    dismissUndo();
    if (r.type === "buy") {
      offerUndo(id, r.rev, state.list.data.items.find(i => i.id === op.id)?.name ?? t("Item", "פריט"));
      status("");
    } else {
      status(r.additions ? feedback.add + " · " + additions(r.additions, he) : feedback[r.type] ?? t("Saved", "נשמר"));
    }
    if (r.type === "buy") tg?.HapticFeedback?.selectionChanged?.();
    return true;
  } finally {
    await refresh();
  }
}
async function manage(op) {
  const r = await api("lists?list=" + encodeURIComponent(state.list.id), op);
  await refresh();
  return r;
}
function recent() {
  const counts = new Map();
  for (const event of events)
    for (const p of JSON.parse(event.purchases)) {
      counts.set(p.name, (counts.get(p.name) || 0) + 1);
    }
  return counts;
}
function active(v) {
  const { items, categories } = state.list.data;
  if (screen === "list") {
    const form = el("form", null, "entry"),
      input = el("input"),
      suggest = el("datalist");
    suggest.id = "suggestions";
    input.placeholder = t("Add milk, bread…", "הוסף חלב, לחם…");
    input.setAttribute("aria-label", input.placeholder);
    input.dir = "auto";
    input.setAttribute("list", suggest.id);
    for (const s of new Set([
      ...recent().keys(),
      ...items.map((x) => x.name),
    ])) {
      const o = el("option");
      o.value = s;
      suggest.append(o);
    }
    const plus = el("button", "＋", "primary");
    plus.setAttribute("aria-label", t("Add", "הוסף"));
    form.append(input, suggest, plus);
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (!input.value.trim() || plus.disabled) return;
      plus.disabled = true;
      try {
        if (await change({ type: "text", text: input.value })) input.value = "";
      } catch (err) {
        fail(err);
      } finally {
        plus.disabled = false;
      }
    };
    v.append(form);
  }
  const groups = new Map();
  for (const i of items.filter((x) => !x.bought)) {
    if (!groups.has(i.category)) groups.set(i.category, []);
    groups.get(i.category).push(i);
  }
  const section = (caption, rows, kind) => {
    if (!rows.length) return;
    const group = el("section", null, "group");
    group.dataset.kind = kind;
    const heading = el("h2", caption);
    heading.append(el("span", String(rows.length), "count"));
    group.append(heading);
    v.append(group);
    for (const i of rows) {
      const row = el("div", null, "row" + (i.bought ? " bought" : "")),
        name = el("bdi", i.name, "name");
      const check = button(
        i.bought ? "✓" : "□",
        () => change({ type: i.bought ? "unbuy" : "buy", id: i.id }),
        "check",
      );
      check.setAttribute("role", "checkbox");
      check.setAttribute("aria-checked", i.bought);
      check.setAttribute("aria-label", i.name);
      const quantity = button([i.qty, unit(i.unit)].join(" ").trim(), () =>
        dialog(i.name, [["qty", t("Quantity", "כמות"), i.qty, "number"]], (f) =>
          change({ type: "quantity", id: i.id, qty: Number(f.qty) }),
        ),
      );
      row.append(check, name, quantity);
      if (screen === "list")
        row.append(
          button("✎", () =>
            dialog(
              t("Edit item", "עריכת מוצר"),
              [
                ["name", t("Product", "מוצר"), i.name],
                ["qty", t("Quantity", "כמות"), i.qty, "number"],
                ["category", t("Category", "קטגוריה"), category(i.category)],
              ],
              (f) =>
                change({
                  type: "edit",
                  id: i.id,
                  ...f,
                  category:
                    f.category === category(i.category)
                      ? i.category
                      : f.category,
                  qty: Number(f.qty),
                }),
            ),
          ),
          button("×", () => change({ type: "remove", id: i.id })),
        );
      quantity.className = "qty";
      quantity.setAttribute("aria-label", t("Quantity", "כמות") + " · " + i.name + " · " + quantity.textContent);
      if (screen === "list") {
        row.children[3].setAttribute("aria-label", t("Edit", "עריכה") + " · " + i.name);
        row.children[4].setAttribute("aria-label", t("Remove", "הסרה") + " · " + i.name);
      }
      group.append(row);
    }
  };
  if (!groups.size) {
    const card = el("div", null, "mascot-state");
    const image = el("img"); image.src = "/kniot-avatar.jpg"; image.alt = ""; image.width = image.height = 68;
    card.append(image, el("h2", items.length ? t("All packed. Checkout time! 🛒", "הכול בעגלה. לקופה! 🛒") : t("What shall we pick up?", "מה חסר בבית?")));
    if (!items.length) {
      if (screen === "shop") card.append(button(t("Add products", "להוספת מוצרים"), () => go("list")));
      else card.append(el("p", t("Try milk, 6 eggs and bread.", "אפשר להתחיל עם חלב, 6 ביצים ולחם.")));
    }
    v.append(card);
  }
  for (const [c, rows] of groups) section(category(c), rows, c);
  section(
    t("Purchased", "נקנו"),
    items.filter((x) => x.bought),
    "purchased",
  );

  v.append(button(t("Undo", "בטל פעולה"), () => change({ type: "undo" })));
  if (items.some((x) => x.bought))
    v.append(
      button(t("Clear purchased", "מחק פריטים שנקנו"), () =>
        change({ type: "clear" }),
      ),
    );
}
function lists(v) {
  for (const l of state.lists)
    v.append(
      button((state.list.id === l.id ? "✓ " : "") + l.name, () =>
        manage({ type: "select", id: l.id }).then(() => go("list")),
      ),
    );
  v.append(
    button(t("New list", "רשימה חדשה"), () =>
      dialog(t("New list", "רשימה חדשה"), [["name", t("Name", "שם")]], (f) =>
        manage({ type: "create", ...f }),
      ),
    ),
    button(t("Join list", "הצטרף לרשימה"), () =>
      dialog(
        t("Join list", "הצטרף לרשימה"),
        [["token", t("Invitation code", "קוד הזמנה")]],
        (f) => manage({ type: "join", ...f }),
      ),
    ),
  );
}
const actionName = (a) =>
  ({
    add: t("Added", "נוסף"),
    buy: t("Purchased", "נקנה"),
    unbuy: t("Unmarked", "סימון בוטל"),
    remove: t("Removed", "נמחק"),
    edit: t("Edited", "נערך"),
    quantity: t("Quantity changed", "הכמות שונתה"),
    undo: t("Undone", "פעולה בוטלה"),
    clear: t("Cleared purchased", "נמחקו פריטים שנקנו"),
    restore: t("Restored", "שוחזר"),
    alias: t("Alias added", "נוסף כינוי"),
    category: t("Category added", "נוספה קטגוריה"),
  })[a] || a;
function historyView(v) {
  const counts = recent();
  for (const [title, names] of [
    [t("Recently purchased", "נקנו לאחרונה"), [...counts.keys()]],
    [
      t("Frequently purchased", "נקנים לעיתים קרובות"),
      [...counts].sort((a, b) => b[1] - a[1]).map((x) => x[0]),
    ],
  ]) {
    if (names.length) {
      v.append(el("h2", title));
      for (const name of names.slice(0, 10))
        v.append(
          button("+ " + name, () => change({ type: "text", text: name })),
        );
    }
  }
  for (const e of events)
    v.append(
      el(
        "p",
        new Date(e.at * 1000).toLocaleString(he ? "he" : "en") +
          " · " +
          actionName(e.action) +
          " " +
          JSON.parse(e.purchases)
            .map((i) => i.name)
            .join(", "),
      ),
    );
  if (!events.length)
    v.append(el("p", t("No changes yet.", "עדיין אין שינויים.")));
  if (events.length && events.length % 50 === 0)
    v.append(
      button(t("Earlier changes", "שינויים קודמים"), async () => {
        events.push(
          ...(await api(
            "history?list=" + state.list.id + "&before=" + events.at(-1).rev,
          )),
        );
        render();
      }),
    );
}
function settings(v) {
  const guide = el("details", null, "command-guide");
  guide.append(el("summary", t("💬 Chat commands", "💬 פקודות בצ׳אט")));
  for (const [cmd, desc] of commands(he)) {
    const line = el("p"); line.append(el("bdi", cmd), document.createTextNode("  " + desc)); guide.append(line);
  }
  v.append(guide);
  const theme = el("select");
  for (const [val, txt] of [
    ["auto", t("Telegram theme", "ערכת הנושא של טלגרם")],
    ["light", t("Light", "בהיר")],
    ["dark", t("Dark", "כהה")],
  ]) {
    const o = el("option", txt);
    o.value = val;
    theme.append(o);
  }
  theme.value = localStorage.kniotTheme || "auto";
  theme.onchange = () => {
    document.documentElement.dataset.theme = localStorage.kniotTheme =
      theme.value;
  };
  v.append(theme);
  v.append(
    el("h2", t("Products", "מוצרים")),
    button(t("Add alias", "הוסף כינוי"), () =>
      dialog(
        t("Product alias", "כינוי מוצר"),
        [
          ["name", t("Alias", "כינוי")],
          ["target", t("Product", "מוצר")],
        ],
        (f) => change({ type: "alias", ...f }),
      ),
    ),
    button(t("Add category", "הוסף קטגוריה"), () =>
      dialog(
        t("New category", "קטגוריה חדשה"),
        [["name", t("Name", "שם")]],
        (f) => change({ type: "category", ...f }),
      ),
    ),
  );
  for (const name of state.list.data.categories)
    v.append(el("small", " " + name));
  if (state.list.owner) {
    v.append(
      el("h2", t("Sharing", "שיתוף")),
      button(t("Create one-use invitation", "צור הזמנה חד־פעמית"), async () => {
        const { token } = await manage({ type: "invite" });
        const p = el(
          "p",
          t(
            "Share this code privately. Valid for 24 hours.",
            "שתף את הקוד בפרטי. תקף ל־24 שעות.",
          ),
        );
        p.append(el("br"), el("code", token));
        $("view").append(p);
      }),
      button(t("List members", "חברי הרשימה"), async () => {
        const members = await api("members?list=" + state.list.id);
        for (const { uid } of members)
          v.append(
            button(
              t("Remove member ", "הסר חבר ") + uid,
              () =>
                window.confirm(t("Remove access?", "להסיר גישה?")) &&
                manage({ type: "revoke", uid }),
            ),
          );
        if (!members.length)
          status(t("No other members.", "אין חברים נוספים."));
      }),
    );
  }
  v.append(
    el("h2", t("List backup", "גיבוי רשימה")),
    button(t("Export JSON", "ייצוא JSON"), () => {
      const a = el("a");
      a.href = URL.createObjectURL(
        new Blob(
          [
            JSON.stringify({
              version: 1,
              name: state.list.name,
              data: state.list.data,
            }),
          ],
          { type: "application/json" },
        ),
      );
      a.download = "kniot-list.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }),
    button(t("Restore list", "שחזור רשימה"), () => {
      const f = el("input");
      f.type = "file";
      f.accept = ".json";
      f.onchange = async () => {
        try {
          const b = JSON.parse(await f.files[0].text());
          if (b.version !== 1) throw Error("input");
          await change({ type: "restore", data: b.data });
        } catch (e) {
          fail(e);
        }
      };
      f.click();
    }),
  );
}
function render() {
  document.documentElement.lang = he ? "he" : "en";
  document.documentElement.dir = he ? "rtl" : "ltr";
  const nav = $("nav"),
    v = $("view");
  nav.replaceChildren();
  v.replaceChildren();
  for (const [k, title] of Object.entries(titles())) {
    const b = button(title, () => go(k));
    if (screen === k) b.setAttribute("aria-current", "page");
    nav.append(b);
  }
  $("heading").textContent =
    screen === "list" && state?.list.name !== "🛒" && state
      ? state.list.name
      : titles()[screen];
  const progress = $("progress");
  progress.replaceChildren();
  if (state && (screen === "list" || screen === "shop") && state.list.data.items.length) {
    const total = state.list.data.items.length;
    const done = state.list.data.items.filter(i => i.bought).length;
    const label = t(done + " of " + total + " purchased", "נקנו " + done + " מתוך " + total);
    const bar = el("progress");
    bar.max = total;
    bar.value = done;
    bar.setAttribute("aria-label", label);
    progress.append(el("span", label), bar);
  }
  if (!state) return;
  if (screen === "list" || screen === "shop") active(v);
  else if (screen === "lists") lists(v);
  else if (screen === "settings") settings(v);
  else historyView(v);
}
async function refresh(force = true) {
  const gen = ++generation,
    next = await api("state");
  if (gen !== generation) return;
  if (
    !force && state?.language === next.language &&
    state?.list.rev === next.list.rev &&
    state.list.id === next.list.id
  )
    return;
  const h = await api("history?list=" + next.list.id);
  if (gen !== generation) return;
  if (state && state.list.id !== next.list.id) dismissUndo();
  state = next;
  he = next.language === "he";
  localStorage.kniotLanguage = next.language;
  events = h;
  render();
}
function go(k) {
  dismissUndo();
  screen = k;
  status("");
  render();
}
$("lang").onclick = async () => {
  const language = he ? "en" : "he";
  $("lang").disabled = true;
  try {
    if (tg?.initData) await api("language", {language});
    generation++;
    if (state) state.language = language;
    localStorage.kniotLanguage = language;
    he = language === "he";
    render();
  } catch (e) { fail(e); }
  finally { $("lang").disabled = false; }
};
document.documentElement.dataset.theme = localStorage.kniotTheme || "auto";
render();
tg?.ready();
tg?.expand();
if (tg?.initData) {
  refresh().catch(fail);
  setInterval(async () => {
    if (
      document.hidden ||
      loading ||
      $("dialog").open ||
      !["list", "shop"].includes(screen) ||
      document.activeElement?.tagName === "INPUT"
    )
      return;
    loading = true;
    try {
      await refresh(false);
    } catch (e) {
      fail(e);
    } finally {
      loading = false;
    }
  }, 15000);
} else {
  status(
    t(
      "Open Kniot in Telegram to access your list.",
      "פתח את קניות בטלגרם כדי לגשת לרשימה.",
    ),
  );
  const a = el("a", "@Kniot_app_bot");
  a.href = "https://t.me/Kniot_app_bot";
  $("view").append(a);
}
