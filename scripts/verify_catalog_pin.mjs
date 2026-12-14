import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CATALOG_CANONICAL_EDITION,
  CATALOG_CONSUMERS,
  CATALOG_RECORDS,
  CATALOG_RELEASE_VERSION,
  CATALOG_SCHEMA_VERSION,
  formatSyntheticLabel,
  getMaxAgeSeconds,
  isFreshTimestamp,
  isMetadataOnlyRecord,
  isSyntheticRecord,
  resolveCatalogPath,
  resolveServiceUrl,
} from "../src/core/catalog.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const pinPath = path.join(rootDir, "public", "data", "catalog-pin.json");
const distDir = path.join(rootDir, "dist");

const EXPECTED_CONSUMERS = [
  "world",
  "terrain",
  "built",
  "flood",
  "marine",
  "weather",
  "replay",
  "pier",
  "relay",
  "pack",
];

const METADATA_ONLY_IDS = [
  "weather.current",
  "terrain.bathymetry-survey",
  "coast.eelgrass-survey",
  "infrastructure.asset-registry",
  "operations.asset-status",
];

const SECRET_RE = /(?:sk_live|ghp_|gho_|github_pat_|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|READ_AUTH_TOKEN\s*=|STAFF_WRITE_TOKEN\s*=)/;

console.log("=== 1. Catalog Pin Manifest & Edition Uniformity ===");
const pin = JSON.parse(fs.readFileSync(pinPath, "utf8"));
assert.equal(pin.schema_version, CATALOG_SCHEMA_VERSION);
assert.equal(pin.release_version, CATALOG_RELEASE_VERSION);
assert.equal(pin.canonical_edition, CATALOG_CANONICAL_EDITION);
assert.equal(pin.rollback?.immutable_catalog_unchanged, true);

for (const consumer of EXPECTED_CONSUMERS) {
  const cPin = pin.consumers[consumer];
  const cTs = CATALOG_CONSUMERS[consumer];
  assert.ok(cPin, `Missing consumer ${consumer} in catalog-pin.json`);
  assert.ok(cTs, `Missing consumer ${consumer} in src/core/catalog.ts`);
  assert.ok(cPin.reads.length > 0, `Consumer ${consumer} has empty reads`);
  for (const read of cPin.reads) {
    assert.equal(
      read.edition,
      CATALOG_CANONICAL_EDITION,
      `Mixed edition in ${consumer}.${read.id}: ${read.edition}`
    );
    assert.ok(pin.records[read.id], `Missing record ${read.id} in catalog-pin.json`);
    assert.ok(CATALOG_RECORDS[read.id], `Missing record ${read.id} in src/core/catalog.ts`);
  }
}
console.log(`  PASS: All ${EXPECTED_CONSUMERS.length} consumers pinned to ${CATALOG_RELEASE_VERSION} (${CATALOG_CANONICAL_EDITION})`);

console.log("=== 2. Restricted Metadata Boundaries & Synthetic Labeling ===");
for (const id of METADATA_ONLY_IDS) {
  const rec = pin.records[id];
  assert.ok(rec, `Missing restricted/reference record ${id}`);
  assert.equal(rec.metadata_only, true, `${id} must be metadata_only=true`);
  assert.equal(isMetadataOnlyRecord(id), true, `${id} helper must report metadataOnly=true`);
  assert.equal(rec.distribution?.url, undefined, `${id} must not expose distribution.url`);
  assert.equal(rec.local_path, undefined, `${id} must not expose local_path`);
  assert.equal(resolveCatalogPath(id, "/"), "", `${id} must resolve to empty path`);
}
assert.equal(isSyntheticRecord("flood.scenarios"), true);
assert.match(formatSyntheticLabel("flood.scenarios", "Ryder Dune"), /Hypothetical|Synthetic/i);
console.log("  PASS: Restricted metadata boundaries and synthetic labeling verified");

console.log("=== 3. Freshness Limits & Offline Fallback Resolution ===");
assert.equal(getMaxAgeSeconds("water.observed", 999), 1200);
assert.equal(getMaxAgeSeconds("wind.observed", 999), 3600);
const now = Date.now();
assert.equal(isFreshTimestamp("water.observed", now - 600_000, now), true);
assert.equal(isFreshTimestamp("water.observed", now - 1_500_000, now), false);
assert.match(resolveServiceUrl("water.observed"), /api\.water\.noaa\.gov/);

let checkedOffline = 0;
for (const [id, rec] of Object.entries(pin.records)) {
  if (rec.local_path && !/^https?:\/\//i.test(rec.local_path)) {
    const target = path.join(rootDir, "public", rec.local_path);
    assert.ok(fs.existsSync(target), `Missing offline public asset for ${id}: ${target}`);
    checkedOffline++;
  }
}
console.log(`  PASS: Verified ${checkedOffline} offline public fallback paths and freshness gates`);

console.log("=== 4. Confidentiality Scan on catalog-pin.json & dist/ ===");
assert.equal(SECRET_RE.test(fs.readFileSync(pinPath, "utf8")), false, "Secret pattern in catalog-pin.json");
if (fs.existsSync(distDir)) {
  const distPin = path.join(distDir, "data", "catalog-pin.json");
  assert.ok(fs.existsSync(distPin), "dist/data/catalog-pin.json missing; run npm run build");
  const stack = [distDir];
  let scanned = 0;
  while (stack.length > 0) {
    const cur = stack.pop();
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (/\.(json|js|html|css|geojson)$/i.test(entry.name)) {
        const text = fs.readFileSync(full, "utf8");
        assert.equal(SECRET_RE.test(text), false, `Secret pattern matched in ${full}`);
        scanned++;
      }
    }
  }
  console.log(`  PASS: Scanned ${scanned} dist/ text artifacts with 0 secrets`);
}
