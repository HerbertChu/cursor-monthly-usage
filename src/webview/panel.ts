import * as vscode from "vscode";
import type { UsageSnapshot } from "../api/types";
import { formatAmount, usagePercent } from "../model/usage";

type PanelState =
  | { kind: "loading" }
  | { kind: "signedOut" }
  | { kind: "error"; message: string }
  | { kind: "ready"; snapshot: UsageSnapshot; updatedAt: Date };

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function nonce(): string {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from(
    { length: 32 },
    () => chars[Math.floor(Math.random() * chars.length)]
  ).join("");
}

export class UsagePanel implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private state: PanelState = { kind: "loading" };

  constructor(
    private readonly onRefresh: () => void,
    private readonly onSetToken: () => void
  ) {}

  show(): void {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Active);
      return;
    }
    this.panel = vscode.window.createWebviewPanel(
      "cursorMonthlyUsage",
      "Cursor Monthly Usage",
      vscode.ViewColumn.Active,
      { enableScripts: true }
    );
    this.panel.iconPath = new vscode.ThemeIcon("pulse");
    this.panel.onDidDispose(() => {
      this.panel = undefined;
    });
    this.panel.webview.onDidReceiveMessage((message: { command?: string }) => {
      if (message.command === "refresh") {
        this.onRefresh();
      } else if (message.command === "setToken") {
        this.onSetToken();
      }
    });
    this.render();
  }

  setLoading(): void {
    this.state = { kind: "loading" };
    this.render();
  }

  setSignedOut(): void {
    this.state = { kind: "signedOut" };
    this.render();
  }

  setError(message: string): void {
    this.state = { kind: "error", message };
    this.render();
  }

  update(snapshot: UsageSnapshot): void {
    this.state = { kind: "ready", snapshot, updatedAt: new Date() };
    this.render();
  }

  private render(): void {
    if (!this.panel) {
      return;
    }
    const webview = this.panel.webview;
    const scriptNonce = nonce();
    const content = this.renderContent();
    webview.html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${scriptNonce}';">
  <title>Cursor Monthly Usage</title>
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: start center;
      padding: clamp(28px, 8vw, 92px) 24px;
      color: var(--vscode-foreground);
      background: var(--vscode-editor-background);
      font-family: var(--vscode-font-family);
    }
    main { width: min(980px, 100%); }
    .card {
      padding: 20px 18px 17px;
      border: 1px solid color-mix(in srgb, var(--vscode-foreground) 10%, transparent);
      border-radius: 15px;
      background: color-mix(in srgb, var(--vscode-editor-background) 96%, var(--vscode-foreground) 4%);
      box-shadow: 0 1px 3px color-mix(in srgb, #000 8%, transparent);
    }
    .eyebrow {
      margin: 0 0 11px;
      color: var(--vscode-descriptionForeground);
      font-size: 12px;
      font-weight: 500;
      letter-spacing: .01em;
    }
    .amount { display: flex; align-items: baseline; gap: 6px; margin-bottom: 10px; }
    .used { font-size: 19px; font-weight: 500; letter-spacing: -.015em; }
    .limit { color: var(--vscode-descriptionForeground); font-size: 17px; }
    .track {
      height: 4px;
      overflow: hidden;
      border-radius: 999px;
      background: color-mix(in srgb, var(--vscode-foreground) 8%, transparent);
    }
    .fill {
      height: 100%;
      width: var(--progress);
      border-radius: inherit;
      background: #7899b5;
      transition: width .35s ease;
    }
    .meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: 17px;
      color: var(--vscode-descriptionForeground);
      font-size: 12px;
    }
    .reset { display: flex; align-items: center; gap: 5px; }
    .info {
      display: inline-grid;
      width: 13px;
      height: 13px;
      place-items: center;
      border: 1px solid currentColor;
      border-radius: 50%;
      font-size: 9px;
      font-style: normal;
    }
    .actions { display: flex; gap: 8px; }
    button {
      padding: 4px 8px;
      border: 0;
      border-radius: 5px;
      color: var(--vscode-button-foreground);
      background: var(--vscode-button-background);
      font: inherit;
      cursor: pointer;
    }
    button:hover { background: var(--vscode-button-hoverBackground); }
    .message { padding: 10px 0 2px; color: var(--vscode-descriptionForeground); }
    .error { color: var(--vscode-errorForeground); }
    .updated { opacity: .8; }
  </style>
</head>
<body>
  <main>${content}</main>
  <script nonce="${scriptNonce}">
    const vscode = acquireVsCodeApi();
    document.querySelector('[data-action="refresh"]')?.addEventListener('click', () => vscode.postMessage({ command: 'refresh' }));
    document.querySelector('[data-action="setToken"]')?.addEventListener('click', () => vscode.postMessage({ command: 'setToken' }));
  </script>
</body>
</html>`;
  }

  private renderContent(): string {
    if (this.state.kind === "loading") {
      return `<section class="card"><p class="eyebrow">Your monthly usage</p><p class="message">Loading usage…</p></section>`;
    }
    if (this.state.kind === "signedOut") {
      return `<section class="card"><p class="eyebrow">Your monthly usage</p><p class="message">Sign in to Cursor, or set an access token to load usage.</p><button data-action="setToken">Set token</button></section>`;
    }
    if (this.state.kind === "error") {
      return `<section class="card"><p class="eyebrow">Your monthly usage</p><p class="message error">${escapeHtml(this.state.message)}</p><button data-action="refresh">Try again</button></section>`;
    }

    const { snapshot, updatedAt } = this.state;
    const percent = usagePercent(snapshot);
    const used = snapshot.kind === "money"
      ? formatAmount(snapshot.used)
      : snapshot.used.toLocaleString();
    const limit = snapshot.kind === "money"
      ? formatAmount(snapshot.limit)
      : snapshot.limit.toLocaleString();
    const unit = snapshot.kind === "requests" ? " requests" : "";
    const reset = snapshot.cycleEnd
      ? snapshot.cycleEnd.toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
          year: "numeric"
        })
      : "Unknown";

    const eyebrow = snapshot.planName
      ? `Your monthly usage · ${escapeHtml(snapshot.planName)}`
      : "Your monthly usage";

    return `<section class="card">
      <p class="eyebrow">${eyebrow}</p>
      <div class="amount"><span class="used">${escapeHtml(used)}</span><span class="limit">/ ${escapeHtml(limit)}${unit}</span></div>
      <div class="track" role="progressbar" aria-label="Monthly usage" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent.toFixed(1)}">
        <div class="fill" style="--progress: ${percent.toFixed(2)}%"></div>
      </div>
      <div class="meta">
        <span class="reset">Resets ${escapeHtml(reset)} <i class="info" title="Usage is fetched directly from Cursor's unofficial dashboard API.">i</i></span>
        <span class="actions"><span class="updated">Updated ${updatedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span><button data-action="refresh">Refresh</button></span>
      </div>
    </section>`;
  }

  dispose(): void {
    this.panel?.dispose();
  }
}
