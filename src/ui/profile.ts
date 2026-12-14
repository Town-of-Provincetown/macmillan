import { convertElevation } from "../core/coords";
import type { Datum, PierData } from "../core/types";
import { bedAt, bentFrame, readings, proposalFootprints } from "../pier/profileGeometry";
import "./profile.css";

export type SectionState = {
  bent: number;
  longitudinal: boolean;
  reverse: boolean;
  offset: number;
  proposed: boolean;
};

const defaults: SectionState = { bent: 47, longitudinal: false, reverse: false, offset: 0, proposed: false };
const span = 50;
const Y = (n: number) => 65 - 2.5 * n;
const fixed = (n: number) => Math.abs(n) < .05 ? "0.0" : n.toFixed(1);

export function initProfile(
  container: HTMLElement, data: PierData, waterNAVD88: number, datum: Datum,
  onChange?: (state: SectionState, restore: boolean) => void
) {
  const root = document.createElement("details");
  root.className = "pier-profile";
  root.innerHTML = `<summary>${onChange ? "Pier cutaway" : "Pier section · schematic"}</summary>
  <div class="profile-body">
    <div class="profile-stops">
      <button type="button" data-bent="14">Approach</button>
      <button type="button" data-bent="47">Main deck</button>
      <button type="button" data-bent="65">T-Head</button>
    </div>
    <strong></strong>
    <div class="profile-stops">
      <button type="button" aria-label="Previous bent">−</button>
      <input aria-label="Pier bent" type="range" min="1" max="${data.bents.length + data.tBents.length}" step="1">
      <button type="button" aria-label="Next bent">+</button>
    </div>
    <div class="profile-stops">
      <select aria-label="Section orientation"><option>Transverse</option><option>Longitudinal</option></select>
      <button type="button">Reverse</button>
      <button type="button">Reset</button>
    </div>
    <svg viewBox="0 0 300 145" role="img" aria-label="Deck, pile caps, piles, waterline and seabed in feet">
      <g></g><g class="footprints" fill="#67e8f9"></g>
      <line stroke="#2dd4ff" x1="40" x2="290" stroke-width="2"/>
      <line stroke="#ffcc65" y1="5" y2="140" stroke-dasharray="4 2"/>
    </svg>
    <label>Sample offset from center (ft)
      <input aria-label="Sample offset in feet" type="range" min="-50" max="50" step="1">
    </label>
    <output aria-live="polite"></output>
    <small></small>
    <div class="profile-stops">
      <button type="button">Existing</button>
      <button type="button">Proposed</button>
    </div>
    <p></p>
    <div class="profile-actions"></div>
    <button type="button">Close section</button>
  </div>`;
  container.append(root);
  const [back, next, reverse, reset, existing, proposed, close] =
    root.querySelectorAll<HTMLButtonElement>("button:not([data-bent])");
  const [bent, offset] = root.querySelectorAll("input");
  const orient = root.querySelector("select")!;
  const graph = root.querySelector("g")!;
  const [waterLine, cursor] = root.querySelectorAll("line");
  const output = root.querySelector("output")!;
  const overlay = root.querySelector(".footprints")!;
  const changeText = root.querySelector("p")!;
  const state = { ...defaults };
  const frames = [...data.bents, ...data.tBents].map(b => bentFrame(data, b.num));
  let f = frames[state.bent - 1];
  let restorePending = false;
  let sample = bedAt(data, f.x, f.z);
  let pointFrame: typeof f | null = f;
  const dir = () => f.h + (state.longitudinal ? -Math.PI / 2 : 0);
  const X = (n: number) => 165 + (state.reverse ? -1 : 1) * 2.5 * n;
  function bed(offsetFt: number) {
    return bedAt(data, f.x + offsetFt * Math.cos(dir()), f.z - offsetFt * Math.sin(dir()));
  }
  function read() {
    const elev = (n: number) => convertElevation(n, datum).toFixed(2);
    const { depth, clearance, freeboard } = readings(
      pointFrame?.deck ?? 0, pointFrame?.underside ?? 0, sample.bed, waterNAVD88
    );
    const waterY = String(Y(waterNAVD88));
    waterLine.setAttribute("y1", waterY);
    waterLine.setAttribute("y2", waterY);
    output.textContent = [
      `Offset ${state.offset} ft · ft ${datum} · 1× vertical`,
      pointFrame ? `Deck ${elev(pointFrame.deck)} · underside ${elev(pointFrame.underside)}` : "Beyond profiled deck",
      `Water ${elev(waterNAVD88)} · bed ${sample.bed === null ? "unknown" : elev(sample.bed)}`,
      pointFrame ? `Freeboard ${fixed(freeboard)}${freeboard < 0 ? " (overtopped)" : ""} · clearance ${fixed(clearance)}` : "",
      `Depth ${depth === null ? "unknown" : depth === 0 ? "0 (dry)" : fixed(depth)}`
    ].filter(Boolean).join("\n");
  }

  // Project neighboring supports onto the local tangent for the longitudinal
  // schematic. Bed samples always follow the actual straight clipping plane.
  function positions() {
    return frames.filter(b => (b.zone === "thead") === (f.zone === "thead")).map(b => ({
      frame: b, at: (b.x - f.x) * Math.sin(f.h) + (b.z - f.z) * Math.cos(f.h),
    }));
  }
  function measure() {
    state.offset = Number(offset.value) * (state.reverse ? -1 : 1);
    offset.setAttribute("aria-valuetext", `${state.offset} feet`);
    cursor.setAttribute("x1", String(X(state.offset)));
    cursor.setAttribute("x2", String(X(state.offset)));
    sample = bed(state.offset);
    const supports = positions();
    pointFrame = state.longitudinal
      ? state.offset < supports[0].at || state.offset > supports.at(-1)!.at ? null :
        supports.reduce((a,b) => Math.abs(a.at-state.offset) <= Math.abs(b.at-state.offset) ? a : b).frame
      : Math.abs(state.offset) <= f.width / 2 ? f : null;
    root.querySelector("small")!.textContent = `${sample.source}. Green bed = CCS, brown = estimate. Model deck and projected piles. Pile tips unknown.`;
    read();
  }
  function draw() {
    const path: string[] = [];
    for (let tick = -25; tick <= 20; tick += 10) {
      const y = Y(tick);
      path.push(`<path d="M40 ${y}h250" stroke="#34516b"/><text x="2" y="${y+4}" fill="#bdd8ec" font-size="11">${fixed(convertElevation(tick, datum))}</text>`);
    }
    const slab = (start: number, end: number, top: number, bottom: number, color: string) =>
      path.push(`<rect x="${Math.min(X(start), X(end))}" y="${Y(top)}" width="${2.5 * Math.abs(end-start)}" height="${2.5*(top-bottom)}" fill="${color}"/>`);
    const pile = (at: number, top: number) => {
      const bottom = bed(at).bed;
      if (bottom !== null && bottom < top) slab(at-.65, at+.65, top, bottom, "#96a8bd");
    };
    if (state.longitudinal) {
      const supports = positions();
      supports.forEach(({frame, at}, i) => {
        if (Math.abs(at) <= span - 1.4) {
          pile(at, frame.cap);
          slab(at-1.4, at+1.4, frame.underside, frame.cap, "#b2cce5");
        }
        const a = Math.max(-span, ((supports[i-1]?.at ?? at) + at)/2);
        const b = Math.min(span, ((supports[i+1]?.at ?? at) + at)/2);
        if (a < b) slab(a, b, frame.deck, frame.underside, "#fff2d2");
      });
    } else {
      slab(-f.width/2, f.width/2, f.deck, f.underside, "#fff2d2");
      slab(-f.width/2+.6, f.width/2-.6, f.underside, f.cap, "#b2cce5");
      f.piles.forEach(at => pile(at, f.cap));
    }
    const traces = { fine: "", coarse: "" };
    let prev = bed(-span);
    for (let i = -span+1; i <= span; i++) {
      const now = bed(i);
      if (prev.bed !== null && now.bed !== null) {
        const key = now.source.startsWith("CCS") && prev.source.startsWith("CCS") ? "fine" : "coarse";
        traces[key] += `M${X(i-1)} ${Y(prev.bed)}L${X(i)} ${Y(now.bed)}`;
      }
      prev = now;
    }
    path.push(`<path d="${traces.fine}" stroke="#78dcaa" stroke-width="2"/>
      <path d="${traces.coarse}" stroke="#ba986c" stroke-width="2"/>`);
    graph.innerHTML = path.join("");
    measure();
  }
  function proposal(value: boolean, notify = true) {
    state.proposed = value;
    existing.setAttribute("aria-pressed", String(!value));
    proposed.setAttribute("aria-pressed", String(value));
    const info = data.inspections[f.zone];
    const t = data.tBents[f.num - data.bents.length - 1];
    const ends = t ? ` North / south deck ${t.deckElNorth} / ${t.deckElSouth} ft MLW. Model uses a flat deck.` : "";
    const footprints = value ? proposalFootprints(data, f, state.longitudinal, span) : [];
    overlay.innerHTML = footprints.map(({start, end}) =>
      `<rect x="${Math.min(X(start), X(end))}" y="4" width="${2.5*(end-start)}" height="6"/>`
    ).join("");
    const crossing = footprints.length
      ? "Cyan bar shows approximate footprint · " + footprints.map(p => p.label).join(", ")
      : "No proposed footprint crosses this profile";
    changeText.textContent = value
      ? `Foth Phase 1 · proposed${onChange ? " in cyan" : ""}. Replace finger piers with floats, extend attenuator 190 ft and add T-Head ice building. ${crossing}. Design elevations unknown. Profile shows existing structure.`
      : `Zone condition · ${info.rating}. No individual pile assessment. ${info.source}.${ends}`;
    if (notify && root.open) onChange?.(state, true);
  }
  function render(restore = false) {
    f = frames[state.bent - 1];
    root.querySelector("strong")!.textContent = `Bent ${f.num} · ${f.station}`;
    bent.value = String(f.num);
    back.disabled = f.num === 1;
    next.disabled = f.num === frames.length;
    orient.selectedIndex = Number(state.longitudinal);
    reverse.setAttribute("aria-pressed", String(state.reverse));
    offset.value = String(state.offset * (state.reverse ? -1 : 1));
    draw();
    proposal(state.proposed, false);
    if (root.open) onChange?.(state, restore);
  }
  root.ontoggle = () => {
    if (root.open) render(restorePending);
    else onChange?.(state, false);
    restorePending = false;
  };
  root.querySelectorAll<HTMLButtonElement>("[data-bent]").forEach(button => button.onclick = () => {
    state.bent = Number(button.dataset.bent);
    render();
  });
  back.onclick = () => { state.bent--; render(); };
  next.onclick = () => { state.bent++; render(); };
  reset.onclick = () => { Object.assign(state, defaults); render(); };
  reverse.onclick = () => { state.reverse = !state.reverse; render(); };
  bent.oninput = () => { state.bent = Number(bent.value); render(); };
  offset.oninput = measure;
  orient.onchange = () => { state.longitudinal = !!orient.selectedIndex; render(); };
  existing.onclick = () => proposal(false);
  proposed.onclick = () => proposal(true);
  close.onclick = () => { root.open = false; };
  return {
    root, proposal,
    snapshot: () => root.open ? { ...state } : null,
    restore(value: unknown) {
      if (!value || typeof value !== "object") { root.open = false; return; }
      const v = value as SectionState;
      if (!Number.isInteger(v.bent) || v.bent < 1 || v.bent > frames.length ||
        !Number.isInteger(v.offset) || Math.abs(v.offset) > span ||
        [v.longitudinal, v.reverse, v.proposed].some(x => typeof x !== "boolean")) return;
      Object.assign(state, { bent: v.bent, longitudinal: v.longitudinal, reverse: v.reverse, offset: v.offset, proposed: v.proposed });
      if (root.open) render(true);
      else { restorePending = true; root.open = true; }
    },
    update(water: number, newDatum: Datum) {
      if (water === waterNAVD88 && newDatum === datum) return;
      waterNAVD88 = water;
      const redraw = datum !== newDatum;
      datum = newDatum;
      if (root.open) redraw ? draw() : read();
    },
  };
}
