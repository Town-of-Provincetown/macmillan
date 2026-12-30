import { NAVD88_IN_MLW } from "../core/coords";
import type { CorridorEgressStatus, Datum, ImpactScorecardData } from "../core/types";

export interface ImpactScorecardController {
  element: HTMLElement;
  update: (data: ImpactScorecardData, datum: Datum) => void;
  setCollapsed: (collapsed: boolean) => void;
}

function formatMillionsUsd(usd: number): string {
  const m = usd / 1e6;
  return `$${m.toLocaleString("en-US", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}M`;
}

function computePierStatus(waterNavd88Ft: number): {
  freeboardFt: number;
  slopeText: string;
  adaOk: boolean;
  overtopping: boolean;
  rampWarning: boolean;
} {
  const valMlw = waterNavd88Ft + NAVD88_IN_MLW;
  const freeboardFt = 16.53 - valMlw;
  const dy = Math.abs(16.5 - (valMlw + 4.5));
  const horiz = Math.sqrt(Math.max(100, 55.0 * 55.0 - dy * dy));
  const slopeRatio = dy < 0.2 ? 99 : horiz / dy;
  const adaOk = slopeRatio >= 12.0;
  const slopeText =
    slopeRatio >= 90
      ? "Level"
      : `1:${slopeRatio.toFixed(1)} ${adaOk ? "OK" : "Steep"}`;
  return {
    freeboardFt,
    slopeText,
    adaOk,
    overtopping: valMlw >= 16.5,
    rampWarning: valMlw >= 13.6,
  };
}

export function createImpactScorecard(parent: HTMLElement = document.body): ImpactScorecardController {
  const el = document.createElement("aside");
  el.className = "twin-float impact-scorecard";
  el.id = "impact-scorecard";
  el.setAttribute("aria-label", "Town impact");

  el.innerHTML = `
    <div class="panel-head">
      <h2>Town impact</h2>
      <span class="wb-status" id="sc-status"></span>
      <button type="button" class="wb-button" data-size="compact" id="sc-toggle" aria-controls="sc-body" aria-expanded="true">Hide</button>
    </div>
    <div class="wb-stack" id="sc-body">
      <p class="wb-small wb-muted"><span id="sc-mode-pill"></span><span id="sc-rain-pill"></span></p>
      <dl class="wb-facts kpis" data-kind="row">
        <div><dt>Buildings flooded</dt><dd id="sc-bldgs">0</dd><dd class="wb-small wb-muted" id="sc-bldgs-sub"></dd></div>
        <div><dt>Roads flooded</dt><dd id="sc-roads-mi">0.00 mi</dd><dd class="wb-small wb-muted" id="sc-roads-seg"></dd></div>
        <div><dt>Assessed value</dt><dd id="sc-val">$0.0M</dd><dd class="wb-small wb-muted" id="sc-parcels"></dd></div>
      </dl>
      <div class="wb-notice wb-small" id="sc-mit-row" hidden></div>
      <div>
        <h3>Emergency routes</h3>
        <div class="wb-rows" id="sc-egress"></div>
        <p class="wb-small wb-muted" id="sc-egress-detail" hidden></p>
      </div>
      <div class="wb-row wb-small" id="sc-depth-legend" hidden>
        <span><i class="swatch" style="background:#67e8f9"></i> &lt;1'</span>
        <span><i class="swatch" style="background:#0ea5e9"></i> 1–3'</span>
        <span><i class="swatch" style="background:#1d4ed8"></i> 3–6'</span>
        <span><i class="swatch" style="background:#6d28d9"></i> &gt;6'</span>
        <span id="sc-leg-rain"><i class="swatch" style="background:#14b8a6"></i> Ponding</span>
      </div>
      <dl class="wb-facts">
        <dt>Pier deck above water</dt><dd id="sc-pier-fb">+7.2'</dd>
        <dt>Ferry gangway slope</dt><dd id="sc-pier-ada">1:18.2 OK</dd>
      </dl>
      <p class="wb-small wb-muted" id="sc-screening"></p>
    </div>
  `;

  parent.appendChild(el);

  const toggleBtn = el.querySelector<HTMLButtonElement>("#sc-toggle")!;
  const statusEl = el.querySelector<HTMLElement>("#sc-status")!;
  const modePill = el.querySelector<HTMLElement>("#sc-mode-pill")!;
  const rainPill = el.querySelector<HTMLElement>("#sc-rain-pill")!;
  const bldgsEl = el.querySelector<HTMLElement>("#sc-bldgs")!;
  const bldgsSubEl = el.querySelector<HTMLElement>("#sc-bldgs-sub")!;
  const valEl = el.querySelector<HTMLElement>("#sc-val")!;
  const roadsMiEl = el.querySelector<HTMLElement>("#sc-roads-mi")!;
  const roadsSegEl = el.querySelector<HTMLElement>("#sc-roads-seg")!;
  const mitRowEl = el.querySelector<HTMLElement>("#sc-mit-row")!;
  const egressEl = el.querySelector<HTMLElement>("#sc-egress")!;
  const egressDetailEl = el.querySelector<HTMLElement>("#sc-egress-detail")!;
  const depthLegendEl = el.querySelector<HTMLElement>("#sc-depth-legend")!;
  const rainLegendEl = el.querySelector<HTMLElement>("#sc-leg-rain")!;
  const pierFbEl = el.querySelector<HTMLElement>("#sc-pier-fb")!;
  const pierAdaEl = el.querySelector<HTMLElement>("#sc-pier-ada")!;

  let selectedCorridorKey: string | null = null;
  const latestCorridors = new Map<string, CorridorEgressStatus>();

  const pillMap = new Map<
    string,
    { root: HTMLButtonElement; stateEl: HTMLSpanElement }
  >();
  for (const [key, label] of [
    ["route6", "Route 6"],
    ["commercial", "Commercial St"],
    ["bradford", "Bradford St"],
    ["west_end", "West End"],
    ["east_end", "East End"],
  ]) {
    const root = document.createElement("button");
    root.type = "button";
    root.className = "wb-link route";
    root.dataset.corridor = key;
    root.setAttribute("aria-pressed", "false");
    const nameSpan = document.createElement("span");
    nameSpan.textContent = label;
    const stateSpan = document.createElement("span");
    stateSpan.className = "wb-status";
    root.append(nameSpan, stateSpan);
    egressEl.appendChild(root);
    pillMap.set(key, { root, stateEl: stateSpan });
  }

  function renderSelectedCorridorDetail(): void {
    for (const [key, ref] of pillMap.entries()) {
      const sel = key === selectedCorridorKey;
      ref.root.setAttribute("aria-pressed", sel ? "true" : "false");
    }
    const c = selectedCorridorKey ? latestCorridors.get(selectedCorridorKey) : undefined;
    egressDetailEl.hidden = !c;
    if (c) egressDetailEl.textContent = `${c.label}: ${c.floodedSegs} of ${c.totalSegs} road segments flooded, up to ${c.maxDepthFt.toFixed(1)}' deep.`;
  }

  egressEl.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-corridor]");
    const key = btn?.dataset.corridor;
    if (!key) return;
    selectedCorridorKey = selectedCorridorKey === key ? null : key;
    renderSelectedCorridorDetail();
  });

  function setCollapsed(collapsed: boolean): void {
    el.classList.toggle("collapsed", collapsed);
    toggleBtn.textContent = collapsed ? "Show" : "Hide";
    toggleBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
  }

  toggleBtn.addEventListener("click", () => {
    setCollapsed(!el.classList.contains("collapsed"));
  });

  function update(data: ImpactScorecardData, datum: Datum): void {
    const isConnected = data.floodMode === "connected";
    const modeTitle = isConnected
      ? `Connected Surge ${data.waterLevelNAVD88 >= 0 ? "+" : ""}${data.waterLevelNAVD88.toFixed(2)}' NAVD88`
      : data.floodMode === "mcfrm2030"
      ? "MC-FRM 2030 1%"
      : data.floodMode === "mcfrm2050"
      ? "MC-FRM 2050 1%"
      : "MC-FRM 2070 1%";
    modePill.textContent = modeTitle;

    rainPill.textContent = data.rainfallInHr > 0
      ? ` · Rain ${data.rainfallInHr.toFixed(1)}"/hr · ${Math.round(data.tideLockFactor * 100)}% held by the tide`
      : "";

    bldgsEl.textContent = data.floodedBuildings.toLocaleString("en-US");
    bldgsSubEl.textContent = `${data.floodedBuildingPct.toFixed(1)}% of ${data.totalBuildings.toLocaleString("en-US")}`;
    valEl.textContent = formatMillionsUsd(data.exposedValUsd);
    valEl.title = "$" + data.exposedValUsd.toLocaleString("en-US");
    el.querySelector("#sc-parcels")!.textContent = data.assessedParcels + " parcels";
    el.querySelector("#sc-screening")!.textContent = `${data.unmatchedBuildings} structures without matched assessments. Screening only · no damage estimates.`;
    roadsMiEl.textContent = `${data.floodedRoadMiles.toFixed(2)} mi`;
    roadsSegEl.textContent = `${data.floodedRoadSegs} / ${data.totalRoads} segs`;

    const [kind, word] = data.floodedBuildings >= 400 || data.corridors.some((c) => c.impassable && c.key === "route6")
      ? ["stop", "Major flooding"]
      : data.floodedBuildings > 0 || data.floodedRoadSegs > 0
      ? ["warn", "Flooding"]
      : ["ok", "No flooding"];
    statusEl.dataset.kind = kind;
    statusEl.textContent = word;

    // Mitigation delta row
    mitRowEl.hidden = data.activeScenarios.length === 0;
    if (data.activeScenarios.length > 0) {
      if (isConnected) {
        mitRowEl.textContent =
          `${data.activeScenarios.length === 2 || data.activeScenarios.length === 3 ? "Approximate combination · " : ""}` +
          `Baseline → proposal · ${data.baselineFloodedBuildings} → ${data.floodedBuildings} structures · ` +
          `${data.baselineFloodedRoadSegs} → ${data.floodedRoadSegs} road segments · ` +
          `${formatMillionsUsd(data.baselineExposedValUsd)} → ${formatMillionsUsd(data.exposedValUsd)} assessed`;
      } else {
        mitRowEl.textContent = `Barriers (${data.activeScenarios.length}) apply in Connected Surge mode`;
      }
    }

    // Egress pills
    for (const c of data.corridors) {
      latestCorridors.set(c.key, c);
      const ref = pillMap.get(c.key);
      if (!ref) continue;
      ref.stateEl.dataset.kind = c.impassable ? "stop" : "ok";
      ref.stateEl.textContent = c.impassable ? `Impassable, ${c.maxDepthFt.toFixed(1)}'` : "Clear";
      ref.root.title = `${c.label}: ${c.floodedSegs}/${c.totalSegs} segs flooded (max ${c.maxDepthFt.toFixed(1)}' depth)`;
    }
    renderSelectedCorridorDetail();

    // Depth legend visibility
    const showDepthLegend = !isConnected || data.rainfallInHr > 0;
    depthLegendEl.hidden = !showDepthLegend;
    rainLegendEl.hidden = data.rainfallInHr <= 0;

    // Pier freeboard & ADA slope
    const pierStat = computePierStatus(data.effectiveCoastalTideNAVD88);
    void datum;
    pierFbEl.textContent = `${pierStat.freeboardFt >= 0 ? "+" : ""}${pierStat.freeboardFt.toFixed(1)}'`;
    pierFbEl.style.color = `var(--wb-${pierStat.overtopping ? "stop" : pierStat.rampWarning ? "warn" : "ok"})`;
    pierAdaEl.textContent = pierStat.slopeText;
    pierAdaEl.style.color = `var(--wb-${pierStat.adaOk ? "ok" : "warn"})`;
  }

  return {
    element: el,
    update,
    setCollapsed,
  };
}
