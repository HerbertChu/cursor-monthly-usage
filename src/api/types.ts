export type MoneyUsage = {
  kind: "money";
  used: number;
  limit: number;
  currency: "USD";
  planName?: string;
  cycleEnd?: Date;
};

export type RequestUsage = {
  kind: "requests";
  used: number;
  limit: number;
  model: string;
  planName?: string;
  cycleEnd?: Date;
};

export type UsageSnapshot = MoneyUsage | RequestUsage;

export interface CurrentPeriodResponse {
  billingCycleStart?: string | number;
  billingCycleEnd?: string | number;
  displayThreshold?: string | number;
  planUsage?: {
    totalSpend?: string | number;
    includedSpend?: string | number;
    bonusSpend?: string | number;
    limit?: string | number;
  };
  spendLimitUsage?: {
    individualUsed?: string | number;
    individualLimit?: string | number;
    pooledUsed?: string | number;
    pooledLimit?: string | number;
  };
}

export interface PlanInfoResponse {
  planInfo?: {
    planName?: string;
    price?: string;
    billingCycleEnd?: string | number;
  };
}

export interface HardLimitResponse {
  hardLimit?: string | number;
  hardLimitPerUser?: string | number;
  perUserMonthlyLimitDollars?: string | number;
}

export interface StripeProfileResponse {
  teamId?: string | number;
}

export interface UsageBucket {
  enabled?: boolean;
  used?: string | number;
  limit?: string | number;
  remaining?: string | number;
}

export interface UsageSummaryResponse {
  billingCycleStart?: string;
  billingCycleEnd?: string;
  membershipType?: string;
  limitType?: string;
  isUnlimited?: boolean;
  individualUsage?: {
    overall?: UsageBucket;
  };
  teamUsage?: {
    onDemand?: UsageBucket;
  };
}

export interface AggregatedUsageResponse {
  totalCostCents?: number;
  aggregations?: Array<{
    modelIntent?: string;
    totalCents?: number;
  }>;
}

export interface LegacyUsageResponse {
  startOfMonth?: string;
  [model: string]:
    | string
    | undefined
    | {
        numRequests?: number;
        maxRequestUsage?: number | null;
      };
}
