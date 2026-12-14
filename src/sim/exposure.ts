import type { AssetExposureData, ExposureBuilding, ExposureRoad, FloodMode, ScenarioId } from "../core/types";

type Asset = ExposureBuilding | ExposureRoad;

export function buildingThreshold(b: Pick<Asset, "minReach" | "scenarios">, active: ScenarioId[]) {
  if (active.length === 4) return b.scenarios.all;
  let threshold = b.minReach;
  for (const id of active) threshold = Math.max(threshold, b.scenarios[id]);
  return threshold;
}

export function parcelIndex(data: AssetExposureData) {
  const parcels = new Map<string, string[]>();
  for (const {id, locId} of data.buildings) {
    if (!locId) continue;
    if (!parcels.has(locId)) parcels.set(locId, []);
    parcels.get(locId)!.push(id);
  }
  return parcels;
}

export function exposureLabel(exposed: boolean, baseline: boolean, coastal: boolean) {
  if (exposed) return coastal ? "Exposed in both cases" : "Rain ponding only";
  return baseline ? "Baseline exposure removed" : "Below both thresholds";
}

// Assessor totals already include all condominium units. Exclude conflicts
// across the inventory consistently, even if only one structure is exposed.
const indexes = new WeakMap<AssetExposureData, Map<string, number | null>>();
function assessments(data: AssetExposureData) {
  let index = indexes.get(data);
  if (!index) {
    index = new Map();
    for (const { locId, totalVal } of data.buildings) {
      if (!locId || totalVal == null || !Number.isFinite(totalVal)) continue;
      index.set(locId, index.has(locId) && index.get(locId) !== totalVal ? null : totalVal);
    }
    indexes.set(data, index);
  }
  return index;
}

function tally() {
  return { buildings: 0, roads: 0, parcels: 0, unmatched: 0, value: 0 };
}

export function summarizeExposure(data: AssetExposureData, water: number, active: ScenarioId[],
  rain = 0, mode: FloodMode = "connected") {
  const index = assessments(data);
  const baseline = tally(), project = tally();
  const baseIds = new Set<string>(), projectIds = new Set<string>();
  const changed = new Set<string>(), flooded = new Set<string>();
  const mc = mode === "connected" ? -1 : mode === "mcfrm2030" ? 0 : mode === "mcfrm2050" ? 1 : 2;
  const tideLockFactor = mc < 0 ? 0.2 + 0.8 * Math.max(0, Math.min(1, (water - 1.5) / 3)) : 1;
  const rainScale = Math.max(0, Math.min(1, rain / 6)) * tideLockFactor;
  function record(b: ExposureBuilding, totals: ReturnType<typeof tally>, seen: Set<string>) {
    totals.buildings++;
    const amount = b.locId ? index.get(b.locId) : null;
    if (!b.locId || amount == null || b.totalVal == null) totals.unmatched++;
    else if (!seen.has(b.locId)) {
      seen.add(b.locId);
      totals.parcels++;
      totals.value += amount;
    }
  }
  const baseWet = (b: Asset) => b.pitFt * rainScale >= 0.5 ||
    (mc < 0 ? b.minReach <= water : b.mcfrm[Number(mc)] > 0);
  const stillWet = (b: Asset) => mc >= 0 || b.pitFt * rainScale >= 0.5 || buildingThreshold(b, active) <= water;
  for (const b of data.buildings) {
    if (!baseWet(b)) continue;
    record(b, baseline, baseIds);
    if (stillWet(b)) {
      flooded.add(b.id);
      record(b, project, projectIds);
    } else changed.add(b.id);
  }
  for (const r of data.roads) {
    if (!baseWet(r)) continue;
    baseline.roads++;
    if (stillWet(r)) project.roads++;
  }
  return { baseline, project, changed, flooded, rainScale, tideLockFactor };
}
