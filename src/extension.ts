import * as vscode from "vscode";
import { CursorApiError, CursorClient } from "./api/cursorClient";
import type { UsageSnapshot } from "./api/types";
import { TokenProvider } from "./auth/tokenProvider";
import { UsageStatusBar } from "./statusBar";
import { UsagePanel } from "./webview/panel";

class UsageController implements vscode.Disposable {
  private readonly output = vscode.window.createOutputChannel(
    "Cursor Monthly Usage"
  );
  private readonly tokenProvider: TokenProvider;
  private readonly client = new CursorClient((message) =>
    this.output.appendLine(message)
  );
  private readonly statusBar = new UsageStatusBar();
  private readonly panel: UsagePanel;
  private timer: NodeJS.Timeout | undefined;
  private refreshPromise: Promise<void> | undefined;

  constructor(private readonly context: vscode.ExtensionContext) {
    this.tokenProvider = new TokenProvider(context.secrets, this.output);
    this.panel = new UsagePanel(
      () => void this.refresh(true),
      () => void this.setToken()
    );

    context.subscriptions.push(
      this,
      vscode.commands.registerCommand("cursorMonthlyUsage.show", () => {
        this.panel.show();
        void this.refresh(true);
      }),
      vscode.commands.registerCommand("cursorMonthlyUsage.refresh", () =>
        this.refresh(true)
      ),
      vscode.commands.registerCommand("cursorMonthlyUsage.setToken", () =>
        this.setToken()
      ),
      vscode.commands.registerCommand("cursorMonthlyUsage.clearToken", () =>
        this.clearToken()
      ),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration("cursorMonthlyUsage")) {
          this.schedule();
          void this.refresh();
        }
      })
    );

    this.schedule();
  }

  async refresh(showNotification = false): Promise<void> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = this.performRefresh(showNotification).finally(() => {
      this.refreshPromise = undefined;
    });
    return this.refreshPromise;
  }

  private async performRefresh(showNotification: boolean): Promise<void> {
    this.statusBar.setLoading();
    this.panel.setLoading();
    const token = await this.tokenProvider.getToken();
    if (!token) {
      this.statusBar.setSignedOut();
      this.panel.setSignedOut();
      if (showNotification) {
        const choice = await vscode.window.showWarningMessage(
          "Cursor Monthly Usage could not find your Cursor access token.",
          "Set token"
        );
        if (choice === "Set token") {
          await this.setToken();
        }
      }
      return;
    }

    try {
      const snapshot = await this.fetchUsage(token);
      this.statusBar.update(snapshot);
      this.panel.update(snapshot);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.output.appendLine(
        `[${new Date().toISOString()}] Refresh failed: ${message}`
      );
      this.statusBar.setError(message);
      this.panel.setError(message);

      if (showNotification) {
        const action = await vscode.window.showErrorMessage(
          `Cursor Monthly Usage: ${message}`,
          "Set token",
          "Show log"
        );
        if (action === "Set token") {
          await this.setToken();
        } else if (action === "Show log") {
          this.output.show();
        }
      }
    }
  }

  /**
   * A stored token can go stale while the local Cursor sign-in stays valid, so
   * a rejected override is discarded and the local token is tried instead.
   */
  private async fetchUsage(credential: {
    token: string;
    source: "override" | "local";
  }): Promise<UsageSnapshot> {
    try {
      return await this.client.getUsage(credential.token);
    } catch (error) {
      const rejected =
        error instanceof CursorApiError &&
        (error.status === 401 || error.status === 403);
      if (!rejected || credential.source !== "override") {
        throw error;
      }

      const local = await this.tokenProvider.getLocalToken();
      if (!local || local === credential.token) {
        throw error;
      }

      this.output.appendLine(
        "Stored token was rejected; falling back to the local Cursor sign-in."
      );
      const snapshot = await this.client.getUsage(local);
      await this.tokenProvider.clear();
      this.output.appendLine("Discarded the rejected token override.");
      return snapshot;
    }
  }

  private async setToken(): Promise<void> {
    if (await this.tokenProvider.promptAndStore()) {
      setTimeout(() => void this.refresh(true), 0);
    }
  }

  private async clearToken(): Promise<void> {
    await this.tokenProvider.clear();
    vscode.window.showInformationMessage(
      "Cursor Monthly Usage token override cleared. Local Cursor sign-in will be used."
    );
    setTimeout(() => void this.refresh(), 0);
  }

  private schedule(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
    const configured = vscode.workspace
      .getConfiguration("cursorMonthlyUsage")
      .get<number>("refreshIntervalSeconds", 300);
    const intervalSeconds = Math.max(60, configured);
    this.timer = setInterval(() => void this.refresh(), intervalSeconds * 1000);
  }

  dispose(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
    this.panel.dispose();
    this.statusBar.dispose();
    this.output.dispose();
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const controller = new UsageController(context);
  void controller.refresh();
}

export function deactivate(): void {}
