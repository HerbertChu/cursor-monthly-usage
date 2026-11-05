import assert from "node:assert/strict";
import { createCipheriv, pbkdf2Sync, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  decryptSafeStorageValue,
  isSafeStorageValue,
  userDataDirFromStateDb
} from "../src/auth/safeStorage";
import { readTokenFromStateDb } from "../src/auth/stateDbReader";

const JWT = `eyJ${"a".repeat(48)}.${"b".repeat(24)}.${"c".repeat(24)}`;

function envelope(ciphertext: Buffer): string {
  return `cursor-safe-storage:v1:${ciphertext.toString("base64")}`;
}

function cbc(password: string, iterations: number, version: string, text: string): Buffer {
  const key = pbkdf2Sync(password, "saltysalt", iterations, 16, "sha1");
  const cipher = createCipheriv("aes-128-cbc", key, Buffer.alloc(16, 0x20));
  return Buffer.concat([Buffer.from(version), cipher.update(text), cipher.final()]);
}

test("recognizes safeStorage envelopes", () => {
  assert.equal(isSafeStorageValue("cursor-safe-storage:v1:djEw"), true);
  assert.equal(isSafeStorageValue(JWT), false);
});

test("derives the user data directory from state.vscdb", () => {
  assert.equal(
    userDataDirFromStateDb(path.join("/x", "Cursor", "User", "globalStorage", "state.vscdb")),
    path.resolve("/x", "Cursor")
  );
});

test("decrypts a macOS Keychain-backed value", async () => {
  const raw = envelope(cbc("keychain-secret", 1003, "v10", JWT));
  const value = await decryptSafeStorageValue(raw, {
    platform: "darwin",
    getSecret: async () => pbkdf2Sync("keychain-secret", "saltysalt", 1003, 16, "sha1")
  });
  assert.equal(value, JWT);
});

test("decrypts a Linux v10 value without a keyring", async () => {
  const raw = envelope(cbc("peanuts", 1, "v10", JWT));
  assert.equal(await decryptSafeStorageValue(raw, { platform: "linux" }), JWT);
});

test("decrypts a Windows AES-GCM value", async () => {
  const key = randomBytes(32);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const body = Buffer.concat([cipher.update(JWT), cipher.final()]);
  const raw = envelope(Buffer.concat([Buffer.from("v10"), nonce, body, cipher.getAuthTag()]));
  const value = await decryptSafeStorageValue(raw, {
    platform: "win32",
    getSecret: async () => key
  });
  assert.equal(value, JWT);
});

test("rejects a value decrypted with the wrong key", async () => {
  const raw = envelope(cbc("right", 1003, "v10", JWT));
  await assert.rejects(
    decryptSafeStorageValue(raw, {
      platform: "darwin",
      getSecret: async () => pbkdf2Sync("wrong", "saltysalt", 1003, 16, "sha1")
    })
  );
});

test("reads an encrypted access token from a state database", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "cursor-usage-"));
  const dbPath = path.join(directory, "state.vscdb");
  const db = new DatabaseSync(dbPath);
  db.exec("CREATE TABLE ItemTable (key TEXT PRIMARY KEY, value TEXT)");
  db.prepare("INSERT INTO ItemTable (key, value) VALUES (?, ?)").run(
    "cursorAuth/accessToken",
    envelope(cbc("keychain-secret", 1003, "v10", JWT))
  );
  db.close();

  const diagnostics: string[] = [];
  try {
    const token = await readTokenFromStateDb(dbPath, (m) => diagnostics.push(m), {
      platform: "darwin",
      getSecret: async () => pbkdf2Sync("keychain-secret", "saltysalt", 1003, 16, "sha1")
    });
    assert.equal(token, JWT);
    assert.match(diagnostics.at(-1) ?? "", /encrypted token decrypted/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
