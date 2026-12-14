import { Plane, Vector3 } from "three";
import { PIER_ROT_Y, pierLocalToTown, townXZToPierLocal, approxStation } from "../core/coords";
import type { SceneContext } from "../core/scene";
import type { PierData } from "../core/types";
import { bentFrame } from "../pier/profileGeometry";
import { revealSupportInteriors, setSectionPlane } from "../pier/sectionPlane";
import type { PierInfraController } from "../sim/pierInfra";
import type { InspectorController } from "./inspector";
import type { AppController } from "./controls";
import { initProfile, type SectionState } from "./profile";

export function initSection(
  scene: SceneContext, data: PierData, app: AppController,
  infra: PierInfraController, inspector: InspectorController
) {
  const { renderer, controls, layers, raycaster } = scene;
  const plane = new Plane();
  const profile = initProfile(document.getElementById("inspect-tools")!, data,
    app.state.waterLevelNAVD88, app.state.datum, apply);
  const actions = profile.root.querySelector(".profile-actions")!;
  const inspect = document.createElement("button");
  const equipment = document.createElement("button");
  inspect.type = equipment.type = "button";
  inspect.textContent = "Inspect zone";
  actions.append(inspect, equipment);
  let previous: { planes: Plane[]; first?: boolean; proposal: boolean; restoreSides: () => void } | undefined;
  let proposal = false;
  function setProposal(value: boolean) {
    proposal = value;
    if (value) app.pier.ensureProposal();
    layers.setVisible("modernization", value);
    for (const box of document.querySelectorAll<HTMLInputElement>('input[data-layer="modernization"],#chk-foth-sync')) {
      box.checked = value;
    }
  }

  function apply(state: SectionState, keepCamera: boolean) {
    if (!profile.root.open) {
      if (previous) {
        renderer.clippingPlanes = previous.planes;
        raycaster.firstHitOnly = previous.first;
        previous.restoreSides();
        setSectionPlane(null);
        setProposal(previous.proposal);
        previous = undefined;
      }
      return;
    }
    if (!previous) {
      previous = {
        planes: renderer.clippingPlanes, first: raycaster.firstHitOnly,
        restoreSides: revealSupportInteriors(layers.getLayer("substructure")),
        proposal: layers.getLayer("modernization")?.visible ?? false
      };
      // BVH must return deeper intersections when the front face is clipped.
      raycaster.firstHitOnly = false;
      renderer.clippingPlanes = [...previous.planes, plane];
      setSectionPlane(plane);
    }
    setProposal(state.proposed);
    const frame = bentFrame(data, state.bent);
    const target = new Vector3(...pierLocalToTown(frame.x, 4, frame.z));
    const theta = PIER_ROT_Y + frame.h + (state.reverse ? Math.PI : 0) -
      (state.longitudinal ? Math.PI / 2 : 0);
    plane.setFromNormalAndCoplanarPoint(new Vector3(-Math.sin(theta), 0, -Math.cos(theta)), target);
    if (!keepCamera) {
      controls.target.copy(target);
      controls.tTarget.copy(target);
      controls.radius = controls.tRadius = 108;
      controls.theta = controls.tTheta = theta;
      controls.phi = controls.tPhi = 1.49;
    }
    inspect.onclick = () => inspector.open({ inspKey: frame.zone }, app.state);
    // Reuse the normal asset inspector and its current source / heartbeat.
    // Opening evidence must never trigger a camera move, write or simulation.
    let nearest = "";
    let distance = Infinity;
    for (const asset of infra.getAssets()) {
      if (asset.telemetryMode === "manual") continue;
      const p = infra.getAssetWorldPosition(asset.assetId);
      if (!p || plane.distanceToPoint(p) < 0) continue;
      const d = target.distanceTo(p);
      if (d < distance) {
        nearest = asset.assetId;
        distance = d;
      }
    }
    equipment.disabled = !nearest;
    equipment.textContent = nearest
      ? `Equipment · ${nearest} (${Math.round(distance)} ft away)`
      : "No telemetry asset on this side";
    equipment.onclick = () => {
      const asset = infra.getAssetById(nearest);
      if (asset) inspector.open({ inspKey: "pierInfra", customData: asset }, app.state);
    };
  }

  inspector.registerHandler("pierSupport", ({ hitPoint, customData, instanceId }) => {
    if (!hitPoint) return null;
    const [x, z] = townXZToPierLocal(hitPoint.x, hitPoint.z);
    const station = approxStation(x, z, data.meta.curve);
    const zone = z >= 1220 ? "thead" : station >= 931 ? "main" : "approach";
    const info = data.inspections[zone];
    const id = instanceId == null ? "" : ` · model instance ${instanceId + 1}`;
    return {
      title: `${customData}${id}`,
      html: `<p>No individual assessment or inspection date available for this component.</p>
        <div class="insp-row"><div class="insp-lbl">Zone condition · ${info.title}</div>
        <span class="rating-pill" style="background:${info.ratingColor}">${info.rating}</span></div>
        <p>${info.structure}</p><p>${info.source}</p>`
    };
  });
  inspector.registerHandler("proposedPier", ({ customData }) => ({
    title: String(customData),
    html: "<p>Oct 2026 · Foth Phase 1 proposal. Cyan volumes illustrate approximate footprints. Final elevations, structural details and equipment are unknown. Existing geometry remains for comparison.</p>"
  }));
  document.querySelectorAll("#public-modes [data-workspace=explore]").forEach(button => {
    button.addEventListener("click", () => { profile.root.open = false; });
  });
  return {
    snapshot: profile.snapshot,
    restore: profile.restore,
    update() {
      const visible = layers.getLayer("modernization")?.visible ?? false;
      if (visible) app.pier.ensureProposal();
      if (!previous) return;
      if (visible !== proposal) profile.proposal(visible);
      profile.update(app.state.waterLevelNAVD88, app.state.datum);
    },
  };
}
