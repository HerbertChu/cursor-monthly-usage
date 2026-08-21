import * as vscode from "vscode";
import {
  defaultStateDbPath,
  normalizeToken,
  readTokenFromStateDb
} from "./stateDbReader";

const SECRET_KEY = "cursorMonthlyUsage.accessToken";

export class TokenProvider {
  constructor(
    private readonly secrets: vscode.SecretStorage,
    private readonly output: vscode.OutputChannel
  ) {}

  async getToken(): Promise<
    { token: string; source: "override" | "local" } | undefined
  > {
    const override = await this.secrets.get(SECRET_KEY);
    if (override) {
      return { token: override, source: "override" };
    }

    const token = await this.getLocalToken();
    return token ? { token, source: "local" } : undefined;
  }

  async getLocalToken(): Promise<string | undefined> {
    const configured = vscode.workspace
      .getConfiguration("cursorMonthlyUsage")
      .get<string>("stateDbPath", "")
      .trim();
    const dbPath = configured || defaultStateDbPath();

    return readTokenFromStateDb(dbPath, (message) =>
      this.output.appendLine(`Token lookup: ${message}`)
    );
  }

  async promptAndStore(): Promise<boolean> {
    const entered = await vscode.window.showInputBox({
      title: "Cursor Monthly Usage",
      prompt:
        "Paste your Cursor access token (JWT, or the WorkosCursorSessionToken cookie value)",
      password: true,
      ignoreFocusOut: true,
      validateInput: (value) =>
        normalizeToken(value)
          ? undefined
          : "That does not look like a Cursor token. Expected a JWT with three dot-separated parts."
    });

    const token = entered ? normalizeToken(entered) : undefined;
    if (!token) {
      return false;
    }

    await this.secrets.store(SECRET_KEY, token);
    return true;
  }

  async clear(): Promise<void> {
    await this.secrets.delete(SECRET_KEY);
  }
}
