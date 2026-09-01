# Cursor Monthly Usage

A small, unofficial Cursor extension that keeps your monthly plan usage visible
without opening the billing dashboard.

## Features

- Status bar summary such as `$36.87 / $100`
- Compact usage card with a progress bar and billing reset date
- Automatic refresh every five minutes (configurable, minimum 60 seconds)
- Warning and critical status bar thresholds
- Dollar-based plan usage with request-quota fallback
- Automatic local sign-in detection, plus an optional token override stored in
  VS Code Secret Storage

## Install

Download `cursor-monthly-usage-0.2.2.vsix` from the
[latest GitHub release](https://github.com/HerbertChu/cursor-monthly-usage/releases/latest),
then in Cursor open the Command Palette and choose **Extensions: Install from VSIX…**.

To build it yourself:

1. Run `npm install`.
2. Run `npm run package`.
3. Install the generated `cursor-monthly-usage-0.2.2.vsix` the same way.

Click the usage item in Cursor's status bar to open the full card. You can also
run **Cursor Monthly Usage: Show** from the Command Palette.

## How usage is resolved

Plans expose usage differently, so the extension tries three sources in order:

1. `GetCurrentPeriodUsage` — `planUsage` or `spendLimitUsage`, in cents.
2. `GetAggregatedUsageEvents` — `totalCostCents` measured against
   `GetHardLimit.perUserMonthlyLimitDollars` (falling back to
   `displayThreshold`). This is the path used by Enterprise and token-based
   plans, which report no `planUsage`.
3. `/auth/usage` — per-model request quotas.

The reset date comes from `GetPlanInfo`, because the period endpoint can return
a cycle boundary equal to the current time.

## Authentication and privacy

The extension first checks its own Secret Storage for a manually supplied
access token. Otherwise, it reads `cursorAuth/accessToken` from Cursor's local
`state.vscdb` database in read-only mode:

- macOS: `~/Library/Application Support/Cursor/User/globalStorage/state.vscdb`
- Linux: `~/.config/Cursor/User/globalStorage/state.vscdb`
- Windows: `%APPDATA%\Cursor\User\globalStorage\state.vscdb`

That database can grow to several gigabytes, so it is queried with `node:sqlite`
when available, then the `sqlite3` binary, and only falls back to loading the
file into memory for small databases.

The token is held in memory and is sent only to `https://api2.cursor.sh`. It is
never logged and this extension has no telemetry.

If automatic detection fails, run **Cursor Monthly Usage: Set Token**. Both a
raw JWT and a `WorkosCursorSessionToken` cookie value are accepted. The override
is stored using VS Code Secret Storage. Run **Clear Token** to return to
automatic detection.

## Important limitation

Cursor does not provide a documented public API for individual monthly usage.
This extension calls Cursor's internal
`DashboardService/GetCurrentPeriodUsage` endpoint and falls back to
`/auth/usage`. These endpoints and response fields can change without notice.
This project is not affiliated with or endorsed by Cursor or Anysphere.

## Settings

- `cursorMonthlyUsage.refreshIntervalSeconds` — refresh interval, default 300
- `cursorMonthlyUsage.warningThreshold` — warning percentage, default 80
- `cursorMonthlyUsage.criticalThreshold` — critical percentage, default 95
- `cursorMonthlyUsage.stateDbPath` — optional custom `state.vscdb` path

## Development

```sh
npm install
npm test
npm run check
npm run build
```
