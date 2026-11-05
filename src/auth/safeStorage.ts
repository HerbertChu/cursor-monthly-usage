import { execFile } from "node:child_process";
import { createDecipheriv, pbkdf2Sync } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

// Cursor 3.2x stores auth values encrypted with Electron safeStorage, wrapped
// as "cursor-safe-storage:v1:<base64 of Chromium os_crypt ciphertext>".
const PREFIX = "cursor-safe-storage:";

const SALT = "saltysalt";
const CBC_IV = Buffer.alloc(16, 0x20);

// Keychain access may show a macOS permission prompt; give the user time.
const KEY_LOOKUP_TIMEOUT_MS = 60_000;

export function isSafeStorageValue(raw: string): boolean {
  return raw.trim().startsWith(PREFIX);
}

export interface SafeStorageOptions {
  platform?: NodeJS.Platform;
  /** Directory holding Cursor's `Local State` (Windows key). */
  userDataDir?: string;
  /** Overrides how the OS secret is fetched; used by tests. */
  getSecret?: (scheme: string) => Promise<Buffer>;
}

/** Derives Cursor's Electron user-data directory from a state.vscdb path. */
export function userDataDirFromStateDb(dbPath: string): string {
  // <userData>/User/globalStorage/state.vscdb
  return path.resolve(path.dirname(dbPath), "..", "..");
}

const keyCache = new Map<string, Promise<Buffer>>();

export function clearSafeStorageKeyCache(): void {
  keyCache.clear();
}

export async function decryptSafeStorageValue(
  raw: string,
  options: SafeStorageOptions = {}
): Promise<string> {
  const platform = options.platform ?? process.platform;
  const ciphertext = parseEnvelope(raw);
  const version = ciphertext.subarray(0, 3).toString("latin1");
  if (version !== "v10" && version !== "v11") {
    throw new Error(`unsupported safeStorage ciphertext version "${version}"`);
  }

  const scheme = `${platform}:${version}`;
  const cacheKey = `${scheme}:${options.userDataDir ?? ""}`;
  const useCache = !options.getSecret;

  let keyPromise = useCache ? keyCache.get(cacheKey) : undefined;
  if (!keyPromise) {
    keyPromise = (options.getSecret ?? ((s) => fetchKey(s, options)))(scheme);
    if (useCache) {
      keyCache.set(cacheKey, keyPromise);
    }
  }

  try {
    const key = await keyPromise;
    return platform === "win32"
      ? decryptGcm(key, ciphertext.subarray(3))
      : decryptCbc(key, ciphertext.subarray(3));
  } catch (error) {
    keyCache.delete(cacheKey);
    throw error;
  }
}

function parseEnvelope(raw: string): Buffer {
  const value = raw.trim();
  if (!value.startsWith(PREFIX)) {
    throw new Error("value is not a cursor-safe-storage envelope");
  }
  // "cursor-safe-storage:v1:<base64>"; base64 never contains ":".
  const payload = value.slice(value.lastIndexOf(":") + 1);
  const bytes = Buffer.from(payload, "base64");
  if (bytes.length < 4) {
    throw new Error("safeStorage payload is empty");
  }
  return bytes;
}

function decryptCbc(key: Buffer, data: Buffer): string {
  const decipher = createDecipheriv("aes-128-cbc", key, CBC_IV);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

function decryptGcm(key: Buffer, data: Buffer): string {
  const nonce = data.subarray(0, 12);
  const tag = data.subarray(data.length - 16);
  const body = data.subarray(12, data.length - 16);
  const decipher = createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}

/** Returns the AES key for a scheme ("<platform>:<version>"). */
async function fetchKey(scheme: string, options: SafeStorageOptions): Promise<Buffer> {
  const [platform, version] = scheme.split(":");

  if (platform === "darwin") {
    const password = await macKeychainPassword();
    return pbkdf2Sync(password, SALT, 1003, 16, "sha1");
  }

  if (platform === "win32") {
    if (!options.userDataDir) {
      throw new Error("cannot locate Cursor's Local State file");
    }
    return windowsMasterKey(path.join(options.userDataDir, "Local State"));
  }

  // Linux: v10 uses a fixed password, v11 a password from the Secret Service.
  const password = version === "v10" ? "peanuts" : await linuxSecretServicePassword();
  return pbkdf2Sync(password, SALT, 1, 16, "sha1");
}

async function macKeychainPassword(): Promise<string> {
  try {
    const { stdout } = await execFileAsync(
      "security",
      ["find-generic-password", "-w", "-s", "Cursor Safe Storage"],
      { timeout: KEY_LOOKUP_TIMEOUT_MS }
    );
    const password = stdout.trim();
    if (password) {
      return password;
    }
  } catch {
    // Fall through to a uniform error below.
  }
  throw new Error(
    'could not read "Cursor Safe Storage" from the macOS Keychain (access denied or missing)'
  );
}

async function linuxSecretServicePassword(): Promise<string> {
  for (const application of ["cursor", "Cursor"]) {
    try {
      const { stdout } = await execFileAsync(
        "secret-tool",
        ["lookup", "application", application],
        { timeout: KEY_LOOKUP_TIMEOUT_MS }
      );
      const password = stdout.replace(/\n$/, "");
      if (password) {
        return password;
      }
    } catch {
      // Try the next attribute value.
    }
  }
  throw new Error("could not read Cursor's safeStorage password via secret-tool");
}

async function windowsMasterKey(localStatePath: string): Promise<Buffer> {
  const localState = JSON.parse(await readFile(localStatePath, "utf8")) as {
    os_crypt?: { encrypted_key?: unknown };
  };
  const encoded = localState.os_crypt?.encrypted_key;
  if (typeof encoded !== "string") {
    throw new Error("Local State has no os_crypt.encrypted_key");
  }
  const blob = Buffer.from(encoded, "base64");
  if (blob.subarray(0, 5).toString("latin1") !== "DPAPI") {
    throw new Error("unexpected os_crypt.encrypted_key format");
  }

  const script =
    "Add-Type -AssemblyName System.Security;" +
    "$b=[Convert]::FromBase64String($env:CMU_DPAPI_BLOB);" +
    "[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser'))";
  const { stdout } = await execFileAsync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", script],
    {
      timeout: KEY_LOOKUP_TIMEOUT_MS,
      env: { ...process.env, CMU_DPAPI_BLOB: blob.subarray(5).toString("base64") }
    }
  );
  const key = Buffer.from(stdout.trim(), "base64");
  if (key.length !== 32) {
    throw new Error("DPAPI returned an unexpected key length");
  }
  return key;
}
