import { CursorClient } from "../src/api/cursorClient";
import { defaultStateDbPath, readTokenFromStateDb } from "../src/auth/stateDbReader";
import { formatAmount, usagePercent } from "../src/model/usage";

const token = await readTokenFromStateDb(defaultStateDbPath(), (m) =>
  console.log("  [lookup]", m)
);

if (!token) {
  console.error("No token found.");
  process.exit(1);
}

const client = new CursorClient((m) => console.log("  [api]", m));
const snapshot = await client.getUsage(token);

const used =
  snapshot.kind === "money" ? formatAmount(snapshot.used) : String(snapshot.used);
const limit =
  snapshot.kind === "money" ? formatAmount(snapshot.limit) : String(snapshot.limit);

console.log("\nStatus bar:", `${used} / ${limit}`);
console.log("Plan:", snapshot.planName ?? "unknown");
console.log("Percent:", usagePercent(snapshot).toFixed(1) + "%");
console.log(
  "Resets:",
  snapshot.cycleEnd?.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }) ?? "unknown"
);
