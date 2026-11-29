import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
export function database(path = ":memory:") {
  const conn = new DatabaseSync(path);
  conn.exec("PRAGMA foreign_keys=ON");
  if (!conn.prepare("SELECT name FROM sqlite_master WHERE name='lists'").get())
    conn.exec(
      readFileSync(
        new URL("../migrations/0001_kniot.sql", import.meta.url),
        "utf8",
      ),
    );
  if (!conn.prepare("PRAGMA table_info(users)").all().some(c => c.name === "language"))
    conn.exec(readFileSync(new URL("../migrations/0003_language.sql", import.meta.url), "utf8"));
  return {
    conn,
    prepare(q) {
      return {
        bind(...v) {
          const s = conn.prepare(q);
          return {
            first: async () => s.get(...v),
            run: async () => s.run(...v),
            all: async () => ({ results: s.all(...v) }),
            exec: () => s.run(...v),
          };
        },
      };
    },
    async batch(statements) {
      conn.exec("BEGIN");
      try {
        const r = statements.map((s) => s.exec());
        conn.exec("COMMIT");
        return r;
      } catch (e) {
        conn.exec("ROLLBACK");
        throw e;
      }
    },
  };
}
export const token = "unit-test-placeholder";
export function signed(id, age = 0) {
  const p = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000) - age),
    user: JSON.stringify({ id }),
  });
  p.sort();
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  p.set(
    "hash",
    createHmac("sha256", secret)
      .update([...p].map(([k, v]) => k + "=" + v).join("\n"))
      .digest("hex"),
  );
  return p.toString();
}
