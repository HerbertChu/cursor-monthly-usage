# Changelog

## 0.2.4

- Support Cursor 3.2x, which stores `cursorAuth/accessToken` encrypted with
  Electron safeStorage (`cursor-safe-storage:v1:`). The token is decrypted
  locally using the macOS Keychain, Windows DPAPI, or the Linux Secret Service.

## 0.2.3

- Prefer `GET /auth/usage-summary` for used/limit/reset date, matching the
  official dashboard card in a single request.

## 0.2.2

- For Enterprise plans, use `GetHardLimit.perUserMonthlyLimitDollars` as the
  monthly cap (the official dashboard's `$200`) instead of `displayThreshold`.
- Show zero spend instead of failing at the start of a billing cycle, when the
  aggregated usage endpoint returns an empty response.

## 0.2.1

- Recover automatically when a stored token is rejected: fall back to the local
  Cursor sign-in and discard the stale override without user action.

## 0.2.0

- Read the access token without loading the whole database, so multi-gigabyte
  `state.vscdb` files work.
- Support Enterprise and token-based plans, which report spend through
  aggregated usage events instead of `planUsage`.
- Take the reset date from plan info, ignoring the meaningless cycle boundary
  returned by the period endpoint.
- Normalize manually pasted session cookies into a bearer token.
- Offer to fall back to Cursor's own sign-in when a stored token is rejected.

## 0.1.0

- Show monthly Cursor plan usage in the status bar.
- Add a theme-aware usage card with progress and reset date.
- Read local Cursor authentication or use a Secret Storage override.
- Fall back to request quota data when dollar usage is unavailable.
