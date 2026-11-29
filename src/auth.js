const enc = new TextEncoder();
export async function hmac(key, message) {
  const k = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", k, enc.encode(message));
}
export function equal(a, b) {
  if (
    typeof a !== "string" ||
    typeof b !== "string" ||
    !a.length ||
    a.length !== b.length
  )
    return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
export async function identity(raw, token) {
  if (!raw || !token || raw.length > 16384) throw Error("auth");
  const p = new URLSearchParams(raw),
    hash = p.get("hash");
  if (new Set(p.keys()).size !== p.size) throw Error("auth");
  p.delete("hash");
  p.sort();
  const bytes = await hmac(
    await hmac(enc.encode("WebAppData"), token),
    [...p].map(([k, v]) => k + "=" + v).join("\n"),
  );
  const expected = Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  const age = Date.now() / 1000 - Number(p.get("auth_date"));
  if (
    !equal(expected, hash) ||
    !Number.isFinite(age) ||
    age < -30 ||
    age > 3600
  )
    throw Error("auth");
  const u = JSON.parse(p.get("user") || "null");
  if (!Number.isSafeInteger(u?.id) || u.id <= 0) throw Error("auth");
  return String(u.id);
}
