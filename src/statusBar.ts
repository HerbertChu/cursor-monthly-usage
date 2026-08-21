import * as vscode from "vscode";
import type { UsageSnapshot } from "./api/types";
import { formatAmount, usagePercent } from "./model/usage";

export class UsageStatusBar implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100
  );

  constructor() {
    this.item.name = "Cursor Monthly Usage";
    this.item.command = "cursorMonthlyUsage.show";
    this.setLoading();
    this.item.show();
  }

  setLoading(): void {
    this.item.text = "$(sync~spin) Cursor usage";
    this.item.tooltip = "Loading Cursor monthly usage…";
    this.item.backgroundColor = undefined;
  }

  setSignedOut(): void {
    this.item.text = "$(account) Cursor usage";
    this.item.tooltip =
      "Could not find a Cursor access token. Click to open setup.";
    this.item.backgroundColor = undefined;
  }

  setError(message: string): void {
    this.item.text = "$(warning) Cursor usage";
    this.item.tooltip = `Could not refresh usage: ${message}`;
    this.item.backgroundColor = new vscode.ThemeColor(
      "statusBarItem.warningBackground"
    );
  }

  update(snapshot: UsageSnapshot): void {
    const percent = usagePercent(snapshot);
    if (snapshot.kind === "money") {
      this.item.text = `$(pulse) ${formatAmount(snapshot.used)} / ${formatAmount(snapshot.limit)}`;
    } else {
      this.item.text = `$(pulse) ${snapshot.used} / ${snapshot.limit}`;
    }

    const reset = snapshot.cycleEnd
      ? snapshot.cycleEnd.toLocaleDateString()
      : "unknown";
    this.item.tooltip = `Cursor monthly usage: ${percent.toFixed(1)}%\nResets ${reset}\nClick for details`;

    const config = vscode.workspace.getConfiguration("cursorMonthlyUsage");
    const warning = config.get<number>("warningThreshold", 80);
    const critical = config.get<number>("criticalThreshold", 95);
    this.item.backgroundColor =
      percent >= critical
        ? new vscode.ThemeColor("statusBarItem.errorBackground")
        : percent >= warning
          ? new vscode.ThemeColor("statusBarItem.warningBackground")
          : undefined;
  }

  dispose(): void {
    this.item.dispose();
  }
}
