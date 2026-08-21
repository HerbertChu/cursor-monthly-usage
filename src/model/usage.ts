import type {
  AggregatedUsageResponse,
  CurrentPeriodResponse,
  LegacyUsageResponse,
  PlanInfoResponse,
  UsageSnapshot
} from "../api/types";

function finiteNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") {
    return undefined;
  }
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function parseDate(value: unknown): Date | undefined {
  const numeric = finiteNumber(value);
  const date =
    numeric !== undefined
      ? new Date(numeric < 10_000_000_000 ? numeric * 1000 : numeric)
      : value
        ? new Date(String(value))
        : undefined;

  if (!date || Number.isNaN(date.getTime())) {
    return undefined;
  }

  // Cursor sometimes echoes "now" as the cycle boundary, which is meaningless.
  return Math.abs(date.getTime() - Date.now()) < 60_000 ? undefined : date;
}

export function planCycleEnd(plan: PlanInfoResponse): Date | undefined {
  return parseDate(plan.planInfo?.billingCycleEnd);
}

/**
 * Enterprise and token-based accounts report no `planUsage`; spend is only
 * available as aggregated usage events measured against `displayThreshold`.
 */
export function fromAggregatedUsage(
  aggregated: AggregatedUsageResponse,
  current: CurrentPeriodResponse,
  plan: PlanInfoResponse
): UsageSnapshot | undefined {
  const totalCents =
    finiteNumber(aggregated.totalCostCents) ??
    aggregated.aggregations?.reduce(
      (sum, entry) => sum + (finiteNumber(entry.totalCents) ?? 0),
      0
    );
  const threshold = finiteNumber(current.displayThreshold);

  if (totalCents === undefined || threshold === undefined || threshold <= 0) {
    return undefined;
  }

  return {
    kind: "money",
    used: totalCents / 100,
    limit: threshold,
    currency: "USD",
    planName: plan.planInfo?.planName,
    cycleEnd: planCycleEnd(plan) ?? parseDate(current.billingCycleEnd)
  };
}

export function fromCurrentPeriod(
  current: CurrentPeriodResponse,
  plan: PlanInfoResponse = {}
): UsageSnapshot | undefined {
  const cycleEnd = planCycleEnd(plan) ?? parseDate(current.billingCycleEnd);
  const planName = plan.planInfo?.planName;

  const totalSpend = finiteNumber(current.planUsage?.totalSpend);
  const planLimit = finiteNumber(current.planUsage?.limit);
  if (totalSpend !== undefined && planLimit !== undefined && planLimit > 0) {
    return {
      kind: "money",
      used: totalSpend / 100,
      limit: planLimit / 100,
      currency: "USD",
      planName,
      cycleEnd
    };
  }

  const spend = current.spendLimitUsage;
  const used =
    finiteNumber(spend?.individualUsed) ?? finiteNumber(spend?.pooledUsed);
  const limit =
    finiteNumber(spend?.individualLimit) ?? finiteNumber(spend?.pooledLimit);
  if (used !== undefined && limit !== undefined && limit > 0) {
    return {
      kind: "money",
      used: used / 100,
      limit: limit / 100,
      currency: "USD",
      planName,
      cycleEnd
    };
  }

  return undefined;
}

export function fromLegacyUsage(
  response: LegacyUsageResponse,
  plan: PlanInfoResponse = {}
): UsageSnapshot | undefined {
  const preferred = ["gpt-4", "claude-3.5-sonnet", "premium"];
  const rank = (model: string) => {
    const index = preferred.indexOf(model);
    return index === -1 ? preferred.length : index;
  };

  const entries = Object.entries(response)
    .filter(
      (
        entry
      ): entry is [
        string,
        { numRequests?: number; maxRequestUsage?: number | null }
      ] => typeof entry[1] === "object" && entry[1] !== null
    )
    .sort(([a], [b]) => rank(a) - rank(b));

  for (const [model, value] of entries) {
    const used = finiteNumber(value.numRequests);
    const limit = finiteNumber(value.maxRequestUsage);
    if (used !== undefined && limit !== undefined && limit > 0) {
      const monthStart = parseDate(response.startOfMonth);
      return {
        kind: "requests",
        used,
        limit,
        model,
        planName: plan.planInfo?.planName,
        cycleEnd:
          planCycleEnd(plan) ??
          (monthStart
            ? new Date(
                Date.UTC(
                  monthStart.getUTCFullYear(),
                  monthStart.getUTCMonth() + 1,
                  1
                )
              )
            : undefined)
      };
    }
  }

  return undefined;
}

export function usagePercent(snapshot: UsageSnapshot): number {
  return Math.max(0, Math.min(100, (snapshot.used / snapshot.limit) * 100));
}

export function formatAmount(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: value % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  }).format(value);
}
