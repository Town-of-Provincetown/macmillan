import type { FloodMode, ScenarioId } from "./types";

// A scenario as the last part of a WoodBlock address, such as
// #/digital-twin/scenarios/level950-rain20-wind45x30-ryder.
// It starts with the water: a level, live, or the year of a state projection,
// which sets its own level. Water level in hundredths of a foot NAVD88 (m for minus), rain in tenths of
// an inch an hour, wind as direction x knots.

export interface Scenario {
  /** Use the conditions at the pier now, not a chosen level and wind. */
  live: boolean;
  /** NaN when live conditions or a projection set the level. */
  level: number;
  rain: number;
  flood: FloodMode;
  /** Direction the wind comes from, and knots. Nothing when no wind is chosen. */
  wind: [number, number] | null;
  projects: ScenarioId[];
  /** True when the waves come from the SWAN model, not from the formulas. */
  swan: boolean;
}

/** The Scenarios screen with whatever is set now. */
export const START = "start";

const projectWords: Record<string, ScenarioId> = {
  ryder: "ryder_dune", westend: "west_end_barriers",
  longpoint: "long_point_dike", eastend: "east_end_corridor",
};

export function scenarioCode(s: Scenario): string {
  const level = Math.round(s.level * 100);
  return [
    s.flood !== "connected" ? `year${s.flood.replace("mcfrm", "")}`
      : s.live ? "live" : `level${level < 0 ? "m" : ""}${Math.abs(level)}`,
    s.rain > 0 && `rain${Math.round(s.rain * 10)}`,
    s.wind && `wind${Math.round(s.wind[0])}x${Math.round(s.wind[1])}`,
    s.swan && "swan",
    ...Object.keys(projectWords).filter(word => s.projects.includes(projectWords[word])),
  ].filter(Boolean).join("-");
}

/** Reads an address. Returns null when any part is unknown, out of range or repeated. */
export function readScenario(code: string): Scenario | null {
  const s: Scenario = { live: false, level: NaN, rain: 0, flood: "connected", wind: null, projects: [], swan: false };
  const seen = new Set<string>();
  for (const part of code.toLowerCase().split("-")) {
    const [, word, value] = /^([a-z]+?)(m?\d+(?:x\d+)?)?$/.exec(part) ?? [];
    if (!word || seen.has(word)) return null;
    seen.add(word);
    if (word === "live" && !value) s.live = true;
    else if (word === "level" && /^m?\d{1,4}$/.test(value)) s.level = Number(value.replace("m", "-")) / 100;
    else if (word === "rain" && /^\d{1,2}$/.test(value)) s.rain = Number(value) / 10;
    else if (word === "year" && /^20[357]0$/.test(value)) s.flood = `mcfrm${value}` as FloodMode;
    else if (word === "wind" && /^\d{1,3}x\d{1,3}$/.test(value)) s.wind = value.split("x").map(Number) as [number, number];
    else if (word === "swan" && !value) s.swan = true;
    else if (Object.hasOwn(projectWords, word) && !value) s.projects.push(projectWords[word]);
    else return null;
  }
  if (["level", "live", "year"].filter(word => seen.has(word)).length !== 1) return null;
  if (seen.has("level") && !(s.level >= -15 && s.level <= 35)) return null;
  if (s.rain > 6 || (s.wind && (s.wind[0] > 360 || s.wind[1] > 200))) return null;
  return s;
}
