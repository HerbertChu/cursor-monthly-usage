import type {
  AggregatedUsageResponse,
  CurrentPeriodResponse,
  HardLimitResponse,
  LegacyUsageResponse,
  PlanInfoResponse,
  StripeProfileResponse,
  UsageSnapshot,
  UsageSummaryResponse
} from "./types";
import {
  fromAggregatedUsage,
  fromCurrentPeriod,
  fromLegacyUsage,
  fromUsageSummary
} from "../model/usage";

const API_ORIGIN = "https://api2.cursor.sh";
const SERVICE = "/aiserver.v1.DashboardService";

export class CursorApiError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = "CursorApiError";
  }
}

function describe(status: number, body: string): string {
  if (status === 401 || status === 403) {
    return "Cursor rejected the access token (not logged in).";
  }
  const detail = body.trim().slice(0, 140);
  return `Cursor API returned ${status}${detail ? `: ${detail}` : ""}`;
}

export class CursorClient {
  constructor(private readonly log: (message: string) => void = () => {}) {}

  private async rpc<T>(
    method: string,
    token: string,
    body: unknown = {},
    signal?: AbortSignal
  ): Promise<T | undefined> {
    const response = await fetch(`${API_ORIGIN}${SERVICE}/${method}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "Connect-Protocol-Version": "1"
      },
      body: JSON.stringify(body),
      signal
    });

    if (response.status === 401 || response.status === 403) {
      throw new CursorApiError(
        describe(response.status, await response.text().catch(() => "")),
        response.status
      );
    }

    if (!response.ok) {
      this.log(`${method} -> ${response.status}`);
      return undefined;
    }

    return (await response.json()) as T;
  }

  private async getJson<T>(
    pathname: string,
    token: string,
    signal?: AbortSignal
  ): Promise<T | undefined> {
    const response = await fetch(`${API_ORIGIN}${pathname}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal
    });

    if (response.status === 401 || response.status === 403) {
      throw new CursorApiError(
        describe(response.status, await response.text().catch(() => "")),
        response.status
      );
    }

    if (!response.ok) {
      this.log(`GET ${pathname} -> ${response.status}`);
      return undefined;
    }

    return (await response.json()) as T;
  }

  private async stripeProfile(
    token: string,
    signal?: AbortSignal
  ): Promise<StripeProfileResponse | undefined> {
    const response = await fetch(`${API_ORIGIN}/auth/full_stripe_profile`, {
      headers: { Authorization: `Bearer ${token}` },
      signal
    });
    if (!response.ok) {
      this.log(`full_stripe_profile -> ${response.status}`);
      return undefined;
    }
    return (await response.json()) as StripeProfileResponse;
  }

  async getUsage(token: string, signal?: AbortSignal): Promise<UsageSnapshot> {
    const summary = await this.getJson<UsageSummaryResponse>(
      "/auth/usage-summary",
      token,
      signal
    );
    if (summary) {
      const snapshot = fromUsageSummary(summary);
      if (snapshot) {
        return snapshot;
      }
    }

    const [current, plan, stripe] = await Promise.all([
      this.rpc<CurrentPeriodResponse>("GetCurrentPeriodUsage", token, {}, signal),
      this.rpc<PlanInfoResponse>("GetPlanInfo", token, {}, signal),
      this.stripeProfile(token, signal)
    ]);

    const currentPeriod = current ?? {};
    const planInfo = plan ?? {};
    const hardLimit =
      (await this.rpc<HardLimitResponse>(
        "GetHardLimit",
        token,
        stripe?.teamId ? { teamId: stripe.teamId } : {},
        signal
      )) ?? {};

    const fromPlan = fromCurrentPeriod(currentPeriod, planInfo);
    if (fromPlan) {
      return fromPlan;
    }

    const aggregated = await this.rpc<AggregatedUsageResponse>(
      "GetAggregatedUsageEvents",
      token,
      {},
      signal
    );
    if (aggregated) {
      const snapshot = fromAggregatedUsage(
        aggregated,
        currentPeriod,
        planInfo,
        hardLimit
      );
      if (snapshot) {
        return snapshot;
      }
    }

    const legacyResponse = await fetch(`${API_ORIGIN}/auth/usage`, {
      headers: { Authorization: `Bearer ${token}` },
      signal
    });
    if (legacyResponse.ok) {
      const legacy = (await legacyResponse.json()) as LegacyUsageResponse;
      const snapshot = fromLegacyUsage(legacy, planInfo);
      if (snapshot) {
        return snapshot;
      }
    } else if (legacyResponse.status === 401 || legacyResponse.status === 403) {
      throw new CursorApiError(
        describe(legacyResponse.status, ""),
        legacyResponse.status
      );
    }

    throw new CursorApiError("Cursor returned no usable usage data.");
  }
}
