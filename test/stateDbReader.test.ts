import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { normalizeToken, readTokenFromStateDb } from "../src/auth/stateDbReader";

const JWT = `eyJ${"a".repeat(48)}.${"b".repeat(24)}.${"c".repeat(24)}`;

test("normalizes tokens stored as bare strings", () => {
  assert.equal(normalizeToken(JWT), JWT);
  assert.equal(normalizeToken(`  ${JWT}  `), JWT);
  assert.equal(normalizeToken(JSON.stringify(JWT)), JWT);
});

test("normalizes a pasted browser session cookie", () => {
  assert.equal(normalizeToken(`user_01ABC::${JWT}`), JWT);
  assert.equal(normalizeToken(encodeURIComponent(`user_01ABC::${JWT}`)), JWT);
});

test("rejects values that are not JWTs", () => {
  assert.equal(normalizeToken("not-a-token"), undefined);
  assert.equal(normalizeToken(""), undefined);
});

test("reads the access token from a state database", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "cursor-usage-"));
  const dbPath = path.join(directory, "state.vscdb");
  const db = new DatabaseSync(dbPath);
  db.exec("CREATE TABLE ItemTable (key TEXT PRIMARY KEY, value TEXT)");
  db.prepare("INSERT INTO ItemTable (key, value) VALUES (?, ?)").run(
    "cursorAuth/accessToken",
    JWT
  );
  db.close();

  try {
    assert.equal(await readTokenFromStateDb(dbPath), JWT);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
