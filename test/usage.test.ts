import assert from "node:assert/strict";
import test from "node:test";
import {
  fromAggregatedUsage,
  fromCurrentPeriod,
  fromLegacyUsage,
  fromUsageSummary,
  parseDate,
  usagePercent
} from "../src/model/usage";

const SEP_1_2026 = 1788220800000;
const OCT_1_2026 = Date.parse("2026-10-01T00:00:00.000Z");

test("maps usage-summary cents to the dashboard card", () => {
  const snapshot = fromUsageSummary({
    billingCycleStart: "2026-09-01T00:00:00.000Z",
    billingCycleEnd: "2026-10-01T00:00:00.000Z",
    membershipType: "enterprise",
    individualUsage: {
      overall: { enabled: true, used: 649, limit: 20000, remaining: 19351 }
    }
  });

  assert.ok(snapshot);
  assert.equal(snapshot.kind, "money");
  assert.equal(snapshot.used, 6.49);
  assert.equal(snapshot.limit, 200);
  assert.equal(snapshot.planName, "Enterprise");
  assert.equal(snapshot.cycleEnd?.getTime(), OCT_1_2026);
});

test("treats missing usage-summary spend as zero", () => {
  const snapshot = fromUsageSummary({
    billingCycleEnd: "2026-10-01T00:00:00.000Z",
    membershipType: "enterprise",
    individualUsage: { overall: { enabled: true, limit: 20000 } }
  });

  assert.ok(snapshot);
  assert.equal(snapshot.used, 0);
  assert.equal(snapshot.limit, 200);
});

test("maps current-period cents to monthly dollars", () => {
  const snapshot = fromCurrentPeriod({
    billingCycleEnd: String(SEP_1_2026),
    planUsage: { totalSpend: "3687", limit: "10000" }
  });

  assert.ok(snapshot);
  assert.equal(snapshot.kind, "money");
  assert.equal(snapshot.used, 36.87);
  assert.equal(snapshot.limit, 100);
  assert.equal(usagePercent(snapshot), 36.87);
  assert.equal(snapshot.cycleEnd?.getTime(), SEP_1_2026);
});

test("falls back to spend-limit usage", () => {
  const snapshot = fromCurrentPeriod({
    spendLimitUsage: { individualUsed: 1250, individualLimit: 5000 }
  });

  assert.ok(snapshot);
  assert.equal(snapshot.used, 12.5);
  assert.equal(snapshot.limit, 50);
});

test("ignores the team-wide hardLimit when choosing the card cap", () => {
  const snapshot = fromAggregatedUsage(
    { totalCostCents: 235 },
    { displayThreshold: 100 },
    {},
    { hardLimit: 51000 }
  );

  assert.ok(snapshot);
  assert.equal(snapshot.limit, 100);
});

test("prefers the per-user hard limit over displayThreshold", () => {
  const snapshot = fromAggregatedUsage(
    { totalCostCents: 235 },
    { displayThreshold: 100 },
    { planInfo: { planName: "Enterprise", billingCycleEnd: String(SEP_1_2026) } },
    { hardLimit: 51000, hardLimitPerUser: 200, perUserMonthlyLimitDollars: 200 }
  );

  assert.ok(snapshot);
  assert.equal(snapshot.used, 2.35);
  assert.equal(snapshot.limit, 200);
});

test("builds enterprise usage from aggregated events and display threshold", () => {
  const snapshot = fromAggregatedUsage(
    { totalCostCents: 4280.271331999999 },
    { displayThreshold: 100 },
    { planInfo: { planName: "Enterprise", billingCycleEnd: String(SEP_1_2026) } }
  );

  assert.ok(snapshot);
  assert.equal(snapshot.kind, "money");
  assert.equal(snapshot.used.toFixed(2), "42.80");
  assert.equal(snapshot.limit, 100);
  assert.equal(snapshot.planName, "Enterprise");
  assert.equal(snapshot.cycleEnd?.getTime(), SEP_1_2026);
});

test("reports zero spend when a fresh cycle has no usage events yet", () => {
  const snapshot = fromAggregatedUsage(
    {},
    {},
    { planInfo: { planName: "Enterprise", billingCycleEnd: String(SEP_1_2026) } },
    { perUserMonthlyLimitDollars: 200 }
  );

  assert.ok(snapshot);
  assert.equal(snapshot.used, 0);
  assert.equal(snapshot.limit, 200);
  assert.equal(usagePercent(snapshot), 0);
});

test("sums per-model cents when no total is provided", () => {
  const snapshot = fromAggregatedUsage(
    { aggregations: [{ totalCents: 1000 }, { totalCents: 500 }] },
    { displayThreshold: 100 },
    {}
  );

  assert.ok(snapshot);
  assert.equal(snapshot.used, 15);
});

test("ignores a billing cycle boundary that is just the current time", () => {
  assert.equal(parseDate(String(Date.now())), undefined);
  assert.equal(parseDate(String(SEP_1_2026))?.getTime(), SEP_1_2026);
});

test("rejects null request quotas from enterprise accounts", () => {
  const snapshot = fromLegacyUsage({
    startOfMonth: "2026-08-01T00:00:00.000Z",
    "gpt-4": { numRequests: 0, maxRequestUsage: null }
  });

  assert.equal(snapshot, undefined);
});

test("maps legacy request quotas and prefers gpt-4", () => {
  const snapshot = fromLegacyUsage({
    startOfMonth: "2026-08-01T00:00:00.000Z",
    other: { numRequests: 4, maxRequestUsage: 10 },
    "gpt-4": { numRequests: 120, maxRequestUsage: 500 }
  });

  assert.ok(snapshot);
  assert.equal(snapshot.kind, "requests");
  assert.equal(snapshot.model, "gpt-4");
  assert.equal(snapshot.cycleEnd?.getTime(), SEP_1_2026);
});

test("clamps display percentage to one hundred", () => {
  assert.equal(
    usagePercent({ kind: "money", used: 150, limit: 100, currency: "USD" }),
    100
  );
});
