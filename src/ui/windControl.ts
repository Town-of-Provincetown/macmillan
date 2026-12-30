import { degToCompass } from "../env/environment";
import type { MarineOpsController } from "../sim/marineOps";
import { waveText } from "./scenarioCompare";

/** The highest wind speed in the SWAN runs. */
const SWAN_MAX_KT = 60;

/** The wind dial, the two wind sliders, the quick choices and the wave readings. */
export function installWindControl(marineOps: MarineOpsController, onLive: () => void) {
  const get = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
  const dial = get<SVGSVGElement>("wind-dial");
  const from = get<HTMLInputElement>("wind-from");
  const speed = get<HTMLInputElement>("wind-speed");
  const buttons = document.querySelectorAll<HTMLElement>("#wind-presets [data-wind]");

  const models = document.querySelectorAll<HTMLElement>("#wave-models [data-waves]");
  let comparing = false;

  const set = (deg: number, kt: number) => marineOps.setWind([((deg % 360) + 360) % 360, kt]);
  function render() {
    const { activeWindDirDeg: deg, activeWindKt: kt, windSet, waves } = marineOps.state;
    const compass = degToCompass(deg);
    get("marine-ops-badge").textContent = `${compass} ${Math.round(kt)} kt${windSet ? "" : " live"}`;
    from.value = String(Math.round(deg));
    speed.value = String(Math.round(kt));
    from.setAttribute("aria-valuetext", `${compass}, ${Math.round(deg)} degrees`);
    get("wind-from-label").textContent = `${compass} ${Math.round(deg)}°`;
    get("wind-speed-label").textContent = `${Math.round(kt)} kt`;
    get("wind-arrow").setAttribute("transform", `rotate(${deg} 50 50)`);
    const now = windSet ? `${Math.round(deg)}x${Math.round(kt)}` : "live";
    buttons.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.wind === now)));
    const { waveModel, waveModels } = marineOps.state;
    const both = comparing && waveModels;
    models.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.waves === (both ? "both" : waveModel))));
    const row = (label: string, ...values: string[]) => {
      const tr = document.createElement("tr");
      tr.append(
        Object.assign(document.createElement("th"), { textContent: label }),
        ...values.map(textContent => Object.assign(document.createElement("td"), { textContent })));
      return tr;
    };
    const table = get("wave-table");
    table.classList.toggle("compare", Boolean(both));
    table.replaceChildren(...(both
      ? [row("", "Formulas", "SWAN"), ...both.formulas.map((w, i) => row(w.place, waveText(w), waveText(both.swan[i])))]
      : waves.map(w => row(w.place, waveText(w)))));
    const note = get("wave-note");
    note.hidden = waveModel !== "swan" || kt <= SWAN_MAX_KT;
    note.textContent = `SWAN was run up to ${SWAN_MAX_KT} kt. This shows ${SWAN_MAX_KT} kt.`;
  }

  from.oninput = speed.oninput = () => {
    set(from.valueAsNumber, speed.valueAsNumber);
    render();
  };
  // Drag or press the dial to point at where the wind comes from.
  function aim(e: PointerEvent) {
    const box = dial.getBoundingClientRect();
    const east = e.clientX - box.left - box.width / 2;
    const south = e.clientY - box.top - box.height / 2;
    if (Math.hypot(east, south) < 6) return;
    const deg = (Math.atan2(east, -south) * 180) / Math.PI;
    set(Math.round(deg / 5) * 5, speed.valueAsNumber);
    render();
  }
  dial.addEventListener("pointerdown", e => {
    dial.setPointerCapture(e.pointerId);
    aim(e);
  });
  dial.addEventListener("pointermove", e => {
    if (dial.hasPointerCapture(e.pointerId)) aim(e);
  });
  get("wind-presets").addEventListener("click", e => {
    const wind = (e.target as Element).closest<HTMLElement>("[data-wind]")?.dataset.wind;
    if (!wind) return;
    if (wind === "live") {
      marineOps.setWind(null);
      onLive();
    } else {
      const [deg, kt] = wind.split("x").map(Number);
      set(deg, kt);
    }
    render();
  });
  get("wave-models").addEventListener("click", async e => {
    const wanted = (e.target as Element).closest<HTMLElement>("[data-waves]")?.dataset.waves;
    if (!wanted) return;
    comparing = wanted === "both";
    try {
      // The comparison shows SWAN on the map.
      await marineOps.setWaveModel(wanted === "formulas" ? "formulas" : "swan");
    } catch (err) {
      console.warn("SWAN results did not load", err);
      const note = get("wave-note");
      note.hidden = false;
      note.textContent = "The SWAN results did not load. Try again.";
    }
  });
  marineOps.onWaves(render);
  render();
}
