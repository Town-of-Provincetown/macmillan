import assert from "node:assert/strict";
import { observationTime } from "../src/env/observations.ts";

const now = Date.parse("2026-12-13T22:30:00Z");
for (const input of [undefined, NaN, "", "invalid", now / 1000 - 3601, now / 1000 + 301]) {
  assert.equal(observationTime(input, 60, now), undefined);
}
assert.equal(observationTime(now / 1000 - 3600, 60, now), "2026-12-13T21:30:00.000Z");
assert.equal(observationTime("2026-12-13T16:15:00-05:00", 90, now), "2026-12-13T21:15:00.000Z");
assert.equal(observationTime("2026-12-13T15:59:59-05:00", 90, now), undefined);
