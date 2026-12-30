import { convertElevation, formatElev } from "../core/coords";
import { degToCompass } from "../env/environment";
import type { AppController } from "./controls";

// Two scenarios side by side. A person keeps one, changes the settings and reads
// both sets of results in one table.

type Row = [label: string, value: string];
interface Kept { code: string; rows: Row[] }

export function installScenarioCompare(app: AppController, code: () => string, open: (code: string) => Promise<void>) {
  const { state, floodEngine, marineOps } = app;
  const get = (id: string) => document.getElementById(id)!;
  const table = get("compare-table");
  let kept: Kept | null = null;

  function results(): Row[] {
    const sc = floodEngine.getLastScorecard();
    const { waves, activeWindDirDeg, activeWindKt, waveModel } = marineOps.state;
    const names = state.activeScenarios.map(id => floodEngine.scenarios.getSpecById(id)?.name ?? id);
    return [
      ["Water", state.floodMode === "connected" ? formatElev(state.waterLevelNAVD88, state.datum) : `${state.floodMode.replace("mcfrm", "")} projection`],
      ["Wind", `${degToCompass(activeWindDirDeg)} ${Math.round(activeWindKt)} kt`],
      ["Rain", `${state.rainfallInHr} in/hr`],
      ["Projects", names.length === 4 ? "All four" : names.join(", ") || "None"],
      ["Wave method", waveModel === "swan" ? "SWAN" : "Formulas"],
      ...waves.map((w): Row => [`Waves, ${w.place}`, waveText(w)]),
      ["Flooded buildings", sc.floodedBuildings.toLocaleString("en-US")],
      ["Flooded roads", `${sc.floodedRoadMiles.toFixed(1)} mi`],
      ["Pier deck above water", `${(16.53 - convertElevation(state.waterLevelNAVD88, "MLW")).toFixed(1)} ft`],
    ];
  }

  function render() {
    get("compare-swap").hidden = get("compare-clear").hidden = table.hidden = !kept;
    get("compare-keep").textContent = kept ? "Keep this one instead" : "Keep this scenario";
    if (!kept) return;
    const now = results();
    const cell = (tag: string, text: string) => Object.assign(document.createElement(tag), { textContent: text });
    const head = document.createElement("tr");
    head.append(cell("th", ""), cell("th", "Kept"), cell("th", "Now"));
    table.replaceChildren(head, ...now.map(([label, value], i) => {
      const row = document.createElement("tr");
      const before = kept!.rows[i][1];
      row.append(cell("th", label), cell("td", before), cell("td", value));
      row.classList.toggle("changed", before !== value);
      return row;
    }));
  }

  get("compare-keep").onclick = () => {
    kept = { code: code(), rows: results() };
    render();
  };
  get("compare-clear").onclick = () => {
    kept = null;
    render();
  };
  get("compare-swap").onclick = async () => {
    if (!kept) return;
    const next = kept.code;
    kept = { code: code(), rows: results() };
    await open(next);
    render();
  };
  floodEngine.onFloodChange(render);
  marineOps.onWaves(render);
}

export const waveText = (w: { heightFt: number; periodSec: number }) =>
  w.heightFt < 0.1 ? "Calm" : `${w.heightFt.toFixed(1)} ft, ${w.periodSec.toFixed(1)} s`;
