import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  decryptSafeStorageValue,
  isSafeStorageValue,
  type SafeStorageOptions,
  userDataDirFromStateDb
} from "./safeStorage";

const execFileAsync = promisify(execFile);

const TOKEN_KEY = "cursorAuth/accessToken";
const QUERY = `SELECT value FROM ItemTable WHERE key='${TOKEN_KEY}' LIMIT 1;`;

// sql.js must hold the whole database in memory, and Node cannot read files
// above 2 GiB. Cursor's state database routinely grows past both limits.
const SQL_JS_MAX_BYTES = 1_000_000_000;

export function defaultStateDbPath(platform = process.platform): string {
  if (platform === "darwin") {
    return path.join(
      homedir(),
      "Library",
      "Application Support",
      "Cursor",
      "User",
      "globalStorage",
      "state.vscdb"
    );
  }
  if (platform === "win32") {
    return path.join(
      process.env.APPDATA ?? path.join(homedir(), "AppData", "Roaming"),
      "Cursor",
      "User",
      "globalStorage",
      "state.vscdb"
    );
  }
  return path.join(
    process.env.XDG_CONFIG_HOME ?? path.join(homedir(), ".config"),
    "Cursor",
    "User",
    "globalStorage",
    "state.vscdb"
  );
}

export function normalizeToken(raw: string): string | undefined {
  let value = raw.trim();

  try {
    const parsed = JSON.parse(value) as unknown;
    if (typeof parsed === "string") {
      value = parsed;
    } else if (
      parsed &&
      typeof parsed === "object" &&
      "accessToken" in parsed &&
      typeof (parsed as { accessToken?: unknown }).accessToken === "string"
    ) {
      value = (parsed as { accessToken: string }).accessToken;
    }
  } catch {
    // The value is usually stored as a bare string.
  }

  if (value.includes("%")) {
    try {
      value = decodeURIComponent(value);
    } catch {
      // Keep malformed percent sequences as-is.
    }
  }

  // Browser cookies are shaped as "<userId>::<jwt>".
  if (value.includes("::")) {
    value = value.slice(value.lastIndexOf("::") + 2);
  }

  value = value.trim().replace(/^["']|["']$/g, "");
  return value.split(".").length === 3 ? value : undefined;
}

async function readWithNodeSqlite(dbPath: string): Promise<string | undefined> {
  const { DatabaseSync } = (await import("node:sqlite")) as {
    DatabaseSync: new (
      path: string,
      options?: { readOnly?: boolean }
    ) => {
      prepare(sql: string): { get(): { value?: unknown } | undefined };
      close(): void;
    };
  };

  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const row = db.prepare(QUERY).get();
    return typeof row?.value === "string" ? row.value : undefined;
  } finally {
    db.close();
  }
}

async function readWithSqliteCli(dbPath: string): Promise<string | undefined> {
  const { stdout } = await execFileAsync(
    "sqlite3",
    [`file:${dbPath}?immutable=1`, QUERY],
    { maxBuffer: 1024 * 1024, timeout: 10_000 }
  );
  const value = stdout.trim();
  return value.length > 0 ? value : undefined;
}

async function readWithSqlJs(dbPath: string): Promise<string | undefined> {
  const { size } = await stat(dbPath);
  if (size > SQL_JS_MAX_BYTES) {
    throw new Error(
      `state.vscdb is ${(size / 1e9).toFixed(1)} GB, too large to load in memory`
    );
  }

  const [{ default: initSqlJs }, { default: wasmBinary }] = await Promise.all([
    import("sql.js"),
    import("sql.js/dist/sql-wasm.wasm")
  ]);

  const SQL = await initSqlJs({ wasmBinary: Uint8Array.from(wasmBinary).buffer });
  const db = new SQL.Database(await readFile(dbPath));
  try {
    const result = db.exec(QUERY);
    const value = result[0]?.values?.[0]?.[0];
    return typeof value === "string" ? value : undefined;
  } finally {
    db.close();
  }
}

export async function readTokenFromStateDb(
  dbPath: string,
  onDiagnostic?: (message: string) => void,
  safeStorage: SafeStorageOptions = {}
): Promise<string | undefined> {
  const readers: Array<[string, (p: string) => Promise<string | undefined>]> = [
    ["node:sqlite", readWithNodeSqlite],
    ["sqlite3 CLI", readWithSqliteCli],
    ["sql.js", readWithSqlJs]
  ];

  for (const [label, read] of readers) {
    try {
      const raw = await read(dbPath);
      if (raw === undefined) {
        onDiagnostic?.(`${label}: no token stored under ${TOKEN_KEY}`);
        continue;
      }
      if (isSafeStorageValue(raw)) {
        // Every reader returns the same ciphertext, so a decryption failure
        // is final; retrying would only repeat any Keychain prompt.
        try {
          const decrypted = await decryptSafeStorageValue(raw, {
            userDataDir: userDataDirFromStateDb(dbPath),
            ...safeStorage
          });
          const token = normalizeToken(decrypted);
          onDiagnostic?.(
            `${label}: ${token ? "encrypted token decrypted" : "decrypted value is not a usable token"}`
          );
          return token;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          onDiagnostic?.(`${label}: token is encrypted (safeStorage), decryption failed: ${message}`);
          return undefined;
        }
      }
      const token = normalizeToken(raw);
      if (token) {
        onDiagnostic?.(`${label}: token found`);
        return token;
      }
      onDiagnostic?.(`${label}: stored value is not a usable token`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      onDiagnostic?.(`${label}: ${message}`);
    }
  }

  return undefined;
}
