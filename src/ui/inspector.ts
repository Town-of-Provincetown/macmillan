import { drawingLink } from "../focus/drawings";
import { place } from "./place";
import type * as THREE from "three";
import {
  M_TO_FT,
  NAVD88_IN_MLW,
  approxStationTown,
  convertElevation,
  formatElev,
  formatStation,
  townToStatePlane,
  townXZToLonLat,
} from "../core/coords";
import type {
  BuildingRecord,
  CcsTarget,
  Datum,
  FloodAssetTelemetry,
  InspectorPayload,
  LandmarkRecord,
  PierData,
  WestFloatSpace,
} from "../core/types";
import {
  CCS_BATHY_OFFSET_FT,
  type MacMillanPierBuild,
} from "../pier/buildMacMillanPier";

import { status } from "./status";

export type CustomInspectorHandler = (
  payload: InspectorPayload,
  ctx: { datum: Datum; waterLevelNAVD88: number }
) => { title: string; html: string; keep?: boolean } | null;

export type BuildingResolver = (
  obj: THREE.Object3D | undefined,
  faceIndex: number | null | undefined
) => BuildingRecord | null;

export type FloodTelemetryResolver = (
  id: string,
  kind: "building" | "road"
) => FloodAssetTelemetry | null;

export interface InspectorController {
  selectedId(): string | undefined;
  /** The kind of thing the panel shows, or nothing when it is closed. */
  showing(): string | undefined;
  open: (
    payload: InspectorPayload,
    ctx: { datum: Datum; waterLevelNAVD88: number }
  ) => void;
  close: () => void;
  /** Close the panel only if it shows a pier asset. */
  closeAsset: () => void;
  refresh: (ctx: { datum: Datum; waterLevelNAVD88: number }) => void;
  /** address: the WoodBlock address while the panel shows it. */
  registerHandler: (inspKey: string, handler: CustomInspectorHandler, address?: () => string) => void;
  setBuildingResolver: (resolver: BuildingResolver) => void;
  setFloodTelemetryResolver: (resolver: FloodTelemetryResolver) => void;
}

const USD_FMT = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatUsd(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return "N/A";
  if (val === 0) return "$0 (Exempt / Public)";
  return USD_FMT.format(val);
}

export function formatCoordBlock(xTown: number, zTown: number): string {
  const [spE, spN] = townToStatePlane(xTown, zTown);
  const [lon, lat] = townXZToLonLat(xTown, zTown);
  const copyStr = `${lat.toFixed(6)}, ${lon.toFixed(6)} | EPSG:2249 E ${spE.toFixed(1)}, N ${spN.toFixed(1)}`;
  return (
    `<div class="wb-row wb-between coords">` +
    `<span class="wb-small wb-muted">WGS84 ${lat.toFixed(6)}, ${lon.toFixed(6)}<br>` +
    `EPSG:2249 E ${spE.toFixed(1)} ft, N ${spN.toFixed(1)} ft</span> ` +
    `<button type="button" class="wb-button" data-size="compact" data-copy-coords="${escapeHtml(copyStr)}">Copy</button>` +
    `</div>`
  );
}

async function copyTextWithFallback(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall back to execCommand below
    }
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  try {
    document.execCommand("copy");
  } finally {
    ta.remove();
  }
}

export function createInspector(
  pierData: PierData,
  pier: MacMillanPierBuild
): InspectorController {
  const panelEl = document.getElementById("inspector");
  const titleEl = document.getElementById("insp-title");
  const bodyEl = document.getElementById("insp-body");
  const closeBtn = document.getElementById("insp-close");

  const customHandlers = new Map<string, CustomInspectorHandler>();
  const addresses = new Map<string, () => string>();
  let buildingResolver: BuildingResolver | null = null;
  let floodResolver: FloodTelemetryResolver | null = null;
  let lastPayload: InspectorPayload | null = null;

  const assetOf = (payload: InspectorPayload | null) =>
    payload?.inspKey === "pierInfra"
      ? (payload.customData as { assetId?: string } | undefined)?.assetId
      : undefined;

  /** WoodBlock's address names the open asset. */
  function reportAddress(): void {
    const twin = window.twinAddress;
    if (!twin) return;
    const id = assetOf(lastPayload);
    const own = addresses.get(lastPayload?.inspKey ?? "");
    twin.set(own ? own() : id ? `asset/${id}` : place());
  }

  function closeAsset(): void {
    if (assetOf(lastPayload) || addresses.has(lastPayload?.inspKey ?? "")) close();
  }

  function close(): void {
    const wasOpen = lastPayload !== null;
    lastPayload = null;
    if (wasOpen) reportAddress();
    window.dispatchEvent(new CustomEvent("property-selection", { detail: null }));
    panelEl?.classList.remove("open");
  }

  closeBtn?.addEventListener("click", close);

  bodyEl?.addEventListener("click", (e) => {
    const copyBtn = (e.target as HTMLElement).closest<HTMLButtonElement>(
      "[data-copy-coords]"
    );
    if (!copyBtn?.dataset.copyCoords) return;
    const text = copyBtn.dataset.copyCoords;
    void copyTextWithFallback(text).then(() => {
      const prev = copyBtn.textContent || "Copy";
      copyBtn.textContent = "Copied ✓";
      window.setTimeout(() => {
        if (copyBtn.isConnected) copyBtn.textContent = prev;
      }, 1600);
    });
  });

  function registerHandler(inspKey: string, handler: CustomInspectorHandler, address?: () => string): void {
    customHandlers.set(inspKey, handler);
    if (address) addresses.set(inspKey, address);
  }

  function setBuildingResolver(resolver: BuildingResolver): void {
    buildingResolver = resolver;
  }

  function setFloodTelemetryResolver(resolver: FloodTelemetryResolver): void {
    floodResolver = resolver;
  }

  function open(
    payload: InspectorPayload,
    ctx: { datum: Datum; waterLevelNAVD88: number }
  ): void {
    if (!panelEl || !titleEl || !bodyEl) return;
    lastPayload = payload;
    reportAddress();
    if (payload.inspKey !== "townBuilding") window.dispatchEvent(new CustomEvent("property-selection", { detail: null }));

    const custom = customHandlers.get(payload.inspKey);
    if (custom) {
      const res = custom(payload, ctx);
      if (res) {
        titleEl.textContent = res.title;
        if (!res.keep) bodyEl.innerHTML = res.html;
        panelEl.classList.add("open");
        return;
      }
    }

    if (payload.inspKey === "townBuilding") {
      const b =
        (payload.customData as BuildingRecord | undefined) ??
        buildingResolver?.(payload.hitObject, payload.faceIndex) ??
        null;
      if (!b) return;
      if (!payload.customData) lastPayload = { ...payload, customData: b };

      window.dispatchEvent(new CustomEvent("property-selection", { detail: b }));
      const navd = b.groundNavd88Ft;
      const mlw = convertElevation(navd, "MLW");
      const activeGround = formatElev(navd, ctx.datum, 2);
      const peakElev = formatElev(navd + b.ridgeFt, ctx.datum, 1);

      const tel = floodResolver?.(b.id, "building") ?? null;
      const freeboard = navd - ctx.waterLevelNAVD88;

      let tideBadgeColor = "#22c55e";
      let tideBadgeText = `+${freeboard.toFixed(1)} ft dry freeboard`;

      if (tel) {
        if (tel.mitigatedFlooded) {
          const d = Math.max(tel.coastalDepthFt, tel.livePondDepthFt);
          tideBadgeColor = d > 2.0 ? "#ef4444" : "#f59e0b";
          if (tel.floodMode !== "connected") {
            const yr = tel.floodMode.replace("mcfrm", "");
            tideBadgeText = `MC-FRM ${yr} FLOOD (+${d.toFixed(1)}' depth)`;
          } else if (tel.livePondDepthFt >= 0.5 && tel.coastalDepthFt <= 0) {
            tideBadgeText = `RAIN PONDING (+${tel.livePondDepthFt.toFixed(1)}' depth)`;
          } else {
            tideBadgeText =
              ctx.waterLevelNAVD88 >= navd + b.eaveFt
                ? `INUNDATED ABOVE EAVE (+${d.toFixed(1)}' depth)`
                : `FLOODING (+${d.toFixed(1)}' above grade)`;
          }
        } else if (tel.savedByBarrier) {
          tideBadgeColor = "#34d399";
          tideBadgeText = `MODEL FLAGS BASELINE ONLY (Reach +${tel.baselineMinReach.toFixed(1)}' → +${tel.mitigatedMinReach.toFixed(1)}')`;
        } else if (tel.floodMode === "connected" && ctx.waterLevelNAVD88 >= navd) {
          const barrierMargin = tel.mitigatedMinReach - ctx.waterLevelNAVD88;
          tideBadgeColor = "#22c55e";
          tideBadgeText = `MODEL BELOW REACH (Threshold +${tel.mitigatedMinReach.toFixed(1)}' NAVD88, +${barrierMargin.toFixed(1)}' margin)`;
        }
      } else {
        tideBadgeColor =
          ctx.waterLevelNAVD88 >= navd
            ? "#ef4444"
            : ctx.waterLevelNAVD88 >= b.groundMinFt
            ? "#f59e0b"
            : "#22c55e";
        tideBadgeText =
          ctx.waterLevelNAVD88 >= navd + b.eaveFt
            ? `INUNDATED ABOVE EAVE (+${(ctx.waterLevelNAVD88 - navd).toFixed(1)}' over ground)`
            : ctx.waterLevelNAVD88 >= navd
            ? `GROUND FLOOR FLOODING (+${(ctx.waterLevelNAVD88 - navd).toFixed(1)}' above grade)`
            : ctx.waterLevelNAVD88 >= b.groundMinFt
            ? `LOW-GRADE EXPOSURE (${freeboard >= 0 ? "+" : ""}${freeboard.toFixed(1)}' above median grade)`
            : `+${freeboard.toFixed(1)} ft dry freeboard`;
      }

      const femaHtml = tel
        ? tel.femaZone
          ? `<strong>Zone ${escapeHtml(tel.femaZone)}</strong>${tel.femaBfe !== undefined ? ` (BFE +${tel.femaBfe.toFixed(1)}' NAVD88)` : ""}`
          : "Zone X (Outside 1% SFHA)"
        : "Loading…";
      const mcfrmHtml = tel
        ? `2030: <strong>${tel.mcfrm[0].toFixed(1)}'</strong> &nbsp;·&nbsp; 2050: <strong>${tel.mcfrm[1].toFixed(1)}'</strong> &nbsp;·&nbsp; 2070: <strong>${tel.mcfrm[2].toFixed(1)}'</strong>`
        : "Loading…";
      const hydroHtml = tel
        ? `${tel.floodMode === "connected" ? `Modeled center threshold · baseline ${formatElev(tel.baselineMinReach, ctx.datum)} → selected ${formatElev(tel.mitigatedMinReach, ctx.datum)}` : "MC-FRM excludes project effects."} &nbsp;·&nbsp; Rain Pit ${tel.pitFt.toFixed(1)}'${tel.livePondDepthFt > 0 ? ` (Live ${tel.livePondDepthFt.toFixed(1)}')` : ""}`
        : "";

      const roofLabel = b.roofType.charAt(0).toUpperCase() + b.roofType.slice(1);
      titleEl.textContent = b.addr || `Unaddressed Structure · ${b.id}`;
      bodyEl.innerHTML = `
        <div class="fact"><div class="wb-small wb-muted">Tide / Surge Exposure</div>${status(tideBadgeColor, tideBadgeText)}</div>
        <div class="fact"><div class="wb-small wb-muted">FEMA NFHL &amp; MC-FRM 1% Flood Depth</div><div>${femaHtml}<br>${mcfrmHtml}${hydroHtml ? `<br><span class="wb-muted">${hydroHtml}</span>` : ""}</div></div>
        <div class="fact"><div class="wb-small wb-muted">Land Use</div><div><strong>${escapeHtml(b.useDesc || "Unclassified")}</strong>${b.useCode ? ` <span class="wb-muted">(${escapeHtml(b.useCode)})</span>` : ""}</div></div>
        <div class="fact"><div class="wb-small wb-muted">Zoning &amp; Neighborhood</div><div>${escapeHtml(b.zoning || "Unzoned / Seashore")}${b.neighborhood ? ` &nbsp;·&nbsp; ${escapeHtml(b.neighborhood)}` : ""}</div></div>
        <div class="fact"><div class="wb-small wb-muted">Stories &amp; Architectural Style</div><div>${b.stories !== null ? `${b.stories} stories` : "Unspecified"} &nbsp;·&nbsp; ${escapeHtml(b.style || "Cape Cod")} &nbsp;·&nbsp; ${Math.round(b.areaSqFt).toLocaleString()} sq ft footprint</div></div>
        <div class="fact"><div class="wb-small wb-muted">Year Built</div><div>${b.yearBuilt ?? "N/A"}</div></div>
        <div class="fact"><div class="wb-small wb-muted">Ground Elevation</div><div><strong>${activeGround}</strong> &nbsp;(${navd >= 0 ? "+" : ""}${navd.toFixed(2)} ft NAVD88 &nbsp;/&nbsp; ${mlw >= 0 ? "+" : ""}${mlw.toFixed(2)} ft MLW)</div></div>
        <div class="fact"><div class="wb-small wb-muted">Eave &amp; Roof Peak</div><div>+${b.eaveFt.toFixed(1)}' eave &nbsp;·&nbsp; +${b.ridgeFt.toFixed(1)}' peak (${roofLabel} roof) &nbsp;·&nbsp; Peak ${peakElev}</div></div>
        <div class="fact"><div class="wb-small wb-muted">Parcel assessment (MassGIS)</div><div>All improvements ${formatUsd(b.bldgVal)} &nbsp;·&nbsp; Parcel total <strong>${formatUsd(b.totalVal)}</strong></div></div>
        <div class="fact"><div class="wb-small wb-muted">Parcel LOC_ID &amp; Coordinates</div><div>${escapeHtml(b.locId || "Unparceled")} &nbsp;·&nbsp; Struct ${escapeHtml(b.id)}${formatCoordBlock(b.cx, b.cz)}</div></div>
      `;
    } else if (payload.inspKey === "townLandmark" && payload.customData) {
      const lm = payload.customData as LandmarkRecord;
      const navd = lm.groundNavd88Ft;
      const mlw = convertElevation(navd, "MLW");
      const freeboard = navd - ctx.waterLevelNAVD88;
      const tideColor =
        freeboard <= 0 ? "#ef4444" : freeboard <= 2.5 ? "#f59e0b" : "#22c55e";
      const tideText =
        freeboard <= 0
          ? `SITE FLOODING (+${Math.abs(freeboard).toFixed(1)}' over grade)`
          : `+${freeboard.toFixed(1)} ft site freeboard`;

      titleEl.textContent = lm.name;
      bodyEl.innerHTML = `
        <div class="fact"><div class="wb-small wb-muted">Landmark Category &amp; Status</div>${status("#38bdf8", escapeHtml(lm.category.toUpperCase()))} &nbsp;${status(tideColor, tideText)}</div>
        <div class="fact"><div class="wb-small wb-muted">Overview</div><div>${escapeHtml(lm.description)}</div></div>
        <div class="fact"><div class="wb-small wb-muted">Street Address</div><div>${escapeHtml(lm.addr)}</div></div>
        <div class="fact"><div class="wb-small wb-muted">Structure Height &amp; Peak</div><div><strong>${lm.heightFt.toFixed(1)} ft</strong> above grade &nbsp;·&nbsp; Top ${formatElev(lm.topNavd88Ft, ctx.datum, 1)}</div></div>
        <div class="fact"><div class="wb-small wb-muted">Ground Elevation</div><div><strong>${formatElev(navd, ctx.datum, 2)}</strong> &nbsp;(${navd >= 0 ? "+" : ""}${navd.toFixed(2)} ft NAVD88 &nbsp;/&nbsp; ${mlw >= 0 ? "+" : ""}${mlw.toFixed(2)} ft MLW)</div></div>
        <div class="fact"><div class="wb-small wb-muted">Footprint &amp; Coordinates</div><div>${Math.round(lm.areaSqFt).toLocaleString()} sq ft &nbsp;·&nbsp; Town (${lm.townXYZ[0].toFixed(0)}, ${lm.townXYZ[2].toFixed(0)})${formatCoordBlock(lm.townXYZ[0], lm.townXYZ[2])}</div></div>
        <div class="fact"><div class="wb-small wb-muted">Parcel LOC_ID</div><div>${escapeHtml(lm.locId || "Federal / Municipal Reserve")}</div></div>
      `;
    } else if (payload.inspKey === "ccsBathy" && payload.hitPoint) {
      const cb = pierData.ccsBathy;
      // hitPoint is in Town World Space: Y = ft NAVD88 (+ 0.20 anti-z-fighting offset)
      const navdFt = payload.hitPoint.y - CCS_BATHY_OFFSET_FT;
      const mlw = convertElevation(navdFt, "MLW");
      const mllw = convertElevation(navdFt, "MLLW");
      const navdM = navdFt / M_TO_FT;
      const depthFt = ctx.waterLevelNAVD88 - navdFt;
      const staStr = formatStation(
        approxStationTown(payload.hitPoint.x, payload.hitPoint.z, pierData.meta.curve)
      );
      const tideInDatum = convertElevation(ctx.waterLevelNAVD88, ctx.datum);

      titleEl.textContent = "CCS 2025 Harbor Floor Bathymetry";
      bodyEl.innerHTML = `
        <div class="fact"><div class="wb-small wb-muted">Interpolated model elevation</div><div><strong>${navdM.toFixed(2)} m NAVD88</strong> (6 ft runtime grid from 50 cm survey)</div></div>
        <div class="fact"><div class="wb-small wb-muted">Converted Elevations</div><div>${navdFt >= 0 ? "+" : ""}${navdFt.toFixed(2)} ft NAVD88 &nbsp;|&nbsp; ${mlw >= 0 ? "+" : ""}${mlw.toFixed(2)} ft MLW &nbsp;|&nbsp; ${mllw >= 0 ? "+" : ""}${mllw.toFixed(2)} ft MLLW</div></div>
        <div class="fact"><div class="wb-small wb-muted">Water Depth at Current Tide (${tideInDatum >= 0 ? "+" : ""}${tideInDatum.toFixed(2)}' ${ctx.datum})</div><div><strong>${depthFt > 0 ? depthFt.toFixed(1) + " ft" : "Exposed / Dry"}</strong></div></div>
        <div class="fact"><div class="wb-small wb-muted">Location</div><div>STA ${staStr}${formatCoordBlock(payload.hitPoint.x, payload.hitPoint.z)}</div></div>
        <div class="fact"><div class="wb-small wb-muted">Survey Metadata</div><div>Center for Coastal Studies (Oct 7 &amp; 10, 2025 · 232 lines · 2.6 km² · ${cb.validCells.toLocaleString()} grid nodes in pier window)</div></div>
        <div class="fact"><div class="wb-small wb-muted">Authoritative Source</div><div>${cb.source}</div></div>
      `;
    } else if (payload.inspKey === "ccsTarget" && payload.customData) {
      const tg = payload.customData as CcsTarget;
      const yBedMlw = pier.sampleBathyLocalMlw(tg.x, tg.z);
      const yBedNavd = yBedMlw - NAVD88_IN_MLW;
      const yBedDatum = convertElevation(yBedNavd, ctx.datum);
      const depthFt = ctx.waterLevelNAVD88 - yBedNavd;
      titleEl.textContent = `Sonar Contact: ${tg.name}`;
      bodyEl.innerHTML = `
        <div class="fact"><div class="wb-small wb-muted">Classification</div><div>${tg.uclass}</div></div>
        <div class="fact"><div class="wb-small wb-muted">Target Dimensions (Sonar)</div><div>${tg.len_m} m L × ${tg.wid_m} m W × ${tg.h_m} m H</div></div>
        <div class="fact"><div class="wb-small wb-muted">Seabed &amp; Depth</div><div>${yBedDatum >= 0 ? "+" : ""}${yBedDatum.toFixed(2)} ft ${ctx.datum} (${yBedMlw.toFixed(2)} ft MLW / ${yBedNavd.toFixed(2)} ft NAVD88 · ${depthFt > 0 ? depthFt.toFixed(1) + " ft water depth" : "Dry"})</div></div>
        <div class="fact"><div class="wb-small wb-muted">Survey Date &amp; Source</div><div>${tg.date || "2025-10"} · CCS 2025 Harbor Survey (Mooring_field_rev0.shp)</div></div>
      `;
    } else if (payload.inspKey === "westFloat" && payload.customData) {
      const fs = payload.customData as WestFloatSpace;
      titleEl.textContent = `Float Space ${fs.space} (West Side)`;
      bodyEl.innerHTML = `
        <div class="fact"><div class="wb-small wb-muted">Licensee</div><div>${fs.licensee}</div></div>
        <div class="fact"><div class="wb-small wb-muted">Watersheet Footprint</div><div>${fs.width_ft} ft usable × ${fs.depth_ft} ft depth (54' grid w/ 5' side margins = 10' buffer)</div></div>
        <div class="fact"><div class="wb-small wb-muted">Pier Chainage</div><div>ch ${fs.ch_from.toFixed(2)} – ${fs.ch_to.toFixed(2)} ft from parking bulkhead</div></div>
        <div class="fact"><div class="wb-small wb-muted">Source</div><div>MacMillan West Float Spaces 2026-10-21.gpkg &amp; 2026.10.21 Marking Plan</div></div>
      `;
    } else {
      const info = pierData.inspections[payload.inspKey];
      if (!info) return;
      titleEl.textContent = info.title;
      bodyEl.innerHTML = `
        <div class="fact"><div class="wb-small wb-muted">Zone condition · individual component rating unavailable</div>${status(info.ratingColor, info.rating)}</div>
        <div class="fact"><div class="wb-small wb-muted">Built / Modified</div><div>${info.built}</div></div>
        <div class="fact"><div class="wb-small wb-muted">Dimensions</div><div>${info.dims}</div></div>
        <div class="fact"><div class="wb-small wb-muted">Elevations</div><div>${info.elev}</div></div>
        <div class="fact"><div class="wb-small wb-muted">Structural System</div><div>${info.structure}</div></div>
        <div class="fact"><div class="wb-small wb-muted">Authoritative Source</div><div>${info.source}</div></div>
        ${drawingLink(payload.inspKey)}
      `;
    }

    panelEl.classList.add("open");
  }

  function refresh(ctx: { datum: Datum; waterLevelNAVD88: number }): void {
    if (lastPayload && panelEl?.classList.contains("open")) {
      open(lastPayload, ctx);
    }
  }

  return {
    selectedId() {
      if (!lastPayload?.customData) return;
      const data = lastPayload.customData as {id?: string; assetId?: string};
      if (lastPayload.inspKey === "townBuilding") return data.id;
      if (lastPayload.inspKey === "townLandmark") return "lm:" + data.id;
      if (lastPayload.inspKey === "pierInfra") return "infra:" + data.assetId;
    },
    showing: () => lastPayload?.inspKey,
    open,
    close,
    closeAsset,
    refresh,
    registerHandler,
    setBuildingResolver,
    setFloodTelemetryResolver,
  };
}
