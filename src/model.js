import { product, normalize } from "./parser.js";
export function label(s) {
  if (
    typeof s !== "string" ||
    !s.trim() ||
    s.length > 120 ||
    /[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(s)
  )
    throw Error("input");
  return s.trim();
}
function quantity(n) {
  if (!Number.isFinite(n) || n <= 0 || n > 1e7) throw Error("input");
  return n;
}
const units = ["each", "g", "kg", "l", "ml", "pack", "bottle"];
export function locate(items, target, aliases) {
  const key = normalize(label(target)),
    keys = new Set([key, product(key, aliases).key]);
  if (key.startsWith("ה")) keys.add(product(key.slice(1), aliases).key);
  const matches = items.filter(
    (i) => keys.has(i.key) || keys.has(normalize(i.name)),
  );
  if (matches.length !== 1)
    throw Error(matches.length ? "ambiguous" : "missing");
  return matches[0];
}
export function restore(raw) {
  if (
    !raw ||
    !Array.isArray(raw.items) ||
    !Array.isArray(raw.categories) ||
    !raw.aliases ||
    Array.isArray(raw.aliases) ||
    typeof raw.aliases !== "object"
  )
    throw Error("input");
  const aliases = Object.fromEntries(
    Object.entries(raw.aliases).map(([a, b]) => [
      normalize(label(a)),
      normalize(label(b)),
    ]),
  );
  const ids = new Set(),
    active = new Set();
  const items = raw.items.map((i) => {
    const name = label(i.name),
      key = product(name, aliases).key,
      id = label(i.id),
      signature = JSON.stringify([key, i.unit]);
    if (
      ids.has(id) ||
      !units.includes(i.unit) ||
      typeof i.bought !== "boolean" ||
      (!i.bought && active.has(signature))
    )
      throw Error("input");
    ids.add(id);
    if (!i.bought) active.add(signature);
    return {
      id,
      name,
      key,
      qty: quantity(i.qty),
      unit: i.unit,
      category: label(i.category),
      bought: i.bought,
    };
  });
  return {
    items,
    aliases,
    categories: [...new Set(raw.categories.map(label))],
  };
}
export function apply(data, cmd) {
  let purchased = [];
  const additions = new Map();
  if (cmd.type === "add") {
    for (const p of cmd.products) {
      label(p.name);
      const existing = data.items.find(
        (i) => !i.bought && i.key === p.key && i.unit === p.unit,
      );
      const group = JSON.stringify([p.key, p.unit]);
      const entry = additions.get(group) ?? { name: existing?.name ?? p.name, unit: p.unit, added: 0, total: 0 };
      entry.added += p.qty;
      entry.total = (existing?.qty ?? 0) + p.qty;
      additions.set(group, entry);
      if (existing) existing.qty = quantity(existing.qty + p.qty);
      else data.items.push({ ...p, id: crypto.randomUUID(), bought: false });
    }
  } else if (cmd.type === "clear") {
    data.items = data.items.filter((i) => !i.bought);
  } else if (cmd.type === "restore") {
    data = restore(cmd.data);
  } else if (cmd.type === "category") {
    const name = label(cmd.name);
    if (!data.categories.includes(name)) data.categories.push(name);
  } else if (cmd.type === "alias") {
    const a = normalize(label(cmd.name)),
      b = normalize(label(cmd.target));
    data.aliases = Object.fromEntries([
      ...Object.entries(data.aliases),
      [a, b],
    ]);
  } else {
    const i = cmd.id
      ? data.items.find((i) => i.id === cmd.id)
      : locate(data.items, cmd.target, data.aliases);
    if (!i) throw Error("missing");
    switch (cmd.type) {
      case "remove":
        data.items = data.items.filter((x) => x !== i);
        break;
      case "quantity":
        i.qty = quantity(cmd.qty);
        break;
      case "edit":
        i.name = label(cmd.name);
        i.key = product(i.name, data.aliases).key;
        i.qty = quantity(cmd.qty);
        i.category = label(cmd.category);
        break;
      case "buy":
        if (!i.bought) purchased = [{ ...i }];
        i.bought = true;
        break;
      case "unbuy":
        i.bought = false;
        break;
      default:
        throw Error("input");
    }
    if (
      !i.bought &&
      data.items.some(
        (x) => x !== i && !x.bought && x.key === i.key && x.unit === i.unit,
      )
    )
      throw Error("ambiguous");
  }
  return { data, purchased, additions: cmd.type === "add" ? [...additions.values()] : undefined };
}
