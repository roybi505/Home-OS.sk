const groups = {
  dairy: [
    "milk|חלב",
    "cheese|גבינה",
    "yogurt|יוגורט",
    "butter|חמאה",
    "eggs|egg|ביצים|ביצה",
  ],
  produce: [
    "tomatoes|tomato|עגבניות|עגבניה|עגבנייה",
    "cucumbers|cucumber|מלפפונים|מלפפון",
    "lemons|lemon|לימון|לימונים",
    "onions|onion|בצל|בצלים",
    "apples|apple|תפוח|תפוחים",
    "bananas|banana|בננה|בננות",
  ],
  bakery: ["bread|לחם", "baguette|בגט"],
  drinks: ["coke zero|זירו|קולה זירו", "beer|בירה", "water|מים"],
  pantry: ["rice|אורז", "pasta|פסטה", "sugar|סוכר", "salt|מלח"],
  meat: ["chicken|עוף", "beef|בקר"],
  household: ["soap|סבון", "toilet paper|נייר טואלט"],
};
export const catalog = new Map();
for (const [category, rows] of Object.entries(groups))
  for (const row of rows) {
    const words = row.split("|");
    for (const word of words) catalog.set(word, { key: words[0], category });
  }
const numbers = {
  אחד: 1,
  אחת: 1,
  שני: 2,
  שתי: 2,
  שניים: 2,
  שתיים: 2,
  שלוש: 3,
  שלושה: 3,
  ארבע: 4,
  ארבעה: 4,
  חמש: 5,
  חמישה: 5,
  שש: 6,
  שישה: 6,
  חצי: 0.5,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
};
const units = {
  kg: "kg|kilograms?|kilos?|קילו|קילוגרם",
  g: "g|grams?|גרם",
  l: "l|liters?|litres?|ליטר",
  ml: "ml|מיליליטר",
  bottle: "bottles?|בקבוקי?ם?|בקבוק",
  pack: "packs?|packages?|חבילות|חבילת|חבילה",
};
export const normalize = (s) =>
  s.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
export function product(raw, aliases = {}) {
  let s = normalize(raw),
    qty = 1,
    unit = "each";
  const suffix = s.match(/\s*[*×]\s*(\d+(?:\.\d+)?)$/);
  if (suffix) {
    qty = Number(suffix[1]);
    s = s.slice(0, suffix.index).trim();
  }
  const [first] = s.split(" ");
  if (Object.hasOwn(numbers, first) || /^\d+(?:\.\d+)?$/.test(first)) {
    qty = Number(numbers[first] ?? first);
    s = s.slice(first.length).trim();
  }
  for (const [key, pattern] of Object.entries(units)) {
    const m = s.match(new RegExp("^(?:" + pattern + ")(?: +of)? +", "i"));
    if (m) {
      unit = key;
      s = s.slice(m[0].length);
      break;
    }
  }
  if (
    !s ||
    s.length > 120 ||
    !Number.isFinite(qty) ||
    qty <= 0 ||
    qty > 1e7 ||
    /^[+-]?\d|[\u0000-\u001f]/.test(s)
  )
    throw Error("input");
  const name = s;
  if (Object.hasOwn(aliases, s)) s = aliases[s];
  const info = catalog.get(s);
  return {
    name,
    key: info?.key ?? s,
    category: info?.category ?? "other",
    qty,
    unit,
  };
}
export function parse(text, aliases = {}) {
  if (typeof text !== "string") throw Error("input");
  let s = normalize(text.replace(/\n/g, ","))
    .replace(/[.!?؟]+$/, "")
    .trim();
  if (!s || s.length > 4096) throw Error("input");
  if (
    /^(?:מה יש ברשימה|הצג רשימה|רשימה|show(?: my)? list|list|\/list|\/start)$/.test(
      s,
    )
  )
    return { type: "show" };
  if (/^(?:בטל פעולה אחרונה|undo|\/undo)$/.test(s)) return { type: "undo" };
  if (
    /^(?:תמחק את כל מה שקניתי|נקה מוצרים שנקנו|clear purchased|clear bought)$/.test(
      s,
    )
  )
    return { type: "clear" };
  const edit = s.match(
    /^(?:שנה את הכמות של (.+?) ל[- ]?|set (.+?) (?:quantity )?to )(\d+(?:\.\d+)?)$/,
  );
  if (edit)
    return {
      type: "quantity",
      target: edit[1] ?? edit[2],
      qty: Number(edit[3]),
    };
  const commands = [
    ["unbuy", /^(?:unmark|בטל סימון) /],
    ["buy", /^(?:mark|סמן) /],
    ["remove", /^(?:remove|delete|תוריד|הסר|תמחק) /],
    ["add", /^(?:add|תוסיף|הוסף) /],
  ];
  let type = "add";
  for (const [kind, re] of commands)
    if (re.test(s)) {
      type = kind;
      s = s.replace(re, "");
      break;
    }
  if (type !== "add")
    return {
      type,
      target: s
        .replace(/^(?:את |the )/, "")
        .replace(/ (?:כנקנה|כנקנתה|as purchased|as bought)$/, ""),
    };
  if (
    /^(?:\/|שנה |בטל |תמחק|delete|clear|set |change |remove$|mark$|add$|תוסיף$)|[?？]/.test(
      s,
    ) ||
    /[?？]\s*$/.test(text)
  )
    throw Error("input");
  const parts = s
    .split(/\s*[,;]\s*|\s+and\s+|\s+ו[-־]\s*|\s+ו(?=[א-ת])/)
    .filter(Boolean);
  if (
    !parts.length ||
    parts.some((p) =>
      /^(?:remove|delete|clear|mark|unmark|תוריד|תמחק|סמן|בטל)(?: |$)/.test(p),
    )
  )
    throw Error("input");
  return { type, products: parts.map((p) => product(p, aliases)) };
}
