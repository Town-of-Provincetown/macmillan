import { QualityGovernor } from "./quality";
import { startBenchmark } from "./benchmark";
import * as THREE from "three";
import { CSM } from "three/addons/csm/CSM.js";
import {
  acceleratedRaycast,
  computeBoundsTree,
  disposeBoundsTree,
} from "three-mesh-bvh";
import {
  compassDegFromCamDir,
  pierLocalToTown,
  pierPresetToTown,
} from "./coords";
import type { CameraPreset, LayerRegistry } from "./types";

// Enable three-mesh-bvh accelerated raycasting globally
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const PIER_CAM_PRESETS_LOCAL: Record<string, CameraPreset> = {
  overview: { target: [140, 12, 790], radius: 1120, theta: -0.78, phi: 1.02 },
  ortho: { target: [145, 10, 690], radius: 1760, theta: -0.8866, phi: 0.04 },
  thead: { target: [130, 18, 1245], radius: 360, theta: -0.45, phi: 1.05 },
  marina: { target: [260, 12, 710], radius: 460, theta: 0.72, phi: 1.02 },
  west: { target: [-55, 14, 620], radius: 480, theta: -1.35, phi: 1.08 },
  main: { target: [-12, 26, 955], radius: 295, theta: -0.95, phi: 1.08 },
  under: { target: [45, 7, 1050], radius: 210, theta: -1.15, phi: 1.48 },
  approach: { target: [-15, 18, 190], radius: 340, theta: -0.95, phi: 1.1 },
};

const TOWN_CAM_PRESETS: Record<string, CameraPreset> = {
  townOverview: { target: [-3500, 30, 1200], radius: 19500, theta: 0.24, phi: 1.04 },
  waterfront: { target: [-250, 15, 700], radius: 4800, theta: 0.36, phi: 1.06 },
  westEnd: { target: [-2100, 15, 3900], radius: 4200, theta: 0.48, phi: 1.06 },
  longPoint: { target: [-800, 12, 8500], radius: 5400, theta: 0.32, phi: 1.06 },
  racePoint: { target: [-10800, 35, -4800], radius: 9200, theta: -0.58, phi: 1.08 },
  eastEnd: { target: [5500, 20, -2200], radius: 6000, theta: 0.42, phi: 1.06 },
};

export const CAM_PRESETS: Record<string, CameraPreset> = {
  ...Object.fromEntries(
    Object.entries(PIER_CAM_PRESETS_LOCAL).map(([k, p]) => [k, pierPresetToTown(p)])
  ),
  ...TOWN_CAM_PRESETS,
};

export const PLAN_PHI = 0.01;
export const TILT_THRESHOLD_PHI = 0.25;
export const HANDOFF_ENTER_RADIUS_FT = 14500;
export const HANDOFF_MIN_RADIUS_FT = 5500;
export const HANDOFF_EXIT_RADIUS_FT = 15500;
export const REFERENCE_VIEWPORT_HEIGHT_PX = 768;

export function normalizeGroundRadiusFt(
  groundRadiusFt: number,
  viewportHeight = typeof window !== "undefined" ? window.innerHeight : REFERENCE_VIEWPORT_HEIGHT_PX
): number {
  return groundRadiusFt * (REFERENCE_VIEWPORT_HEIGHT_PX / Math.max(1, viewportHeight));
}

export interface SunProxy {
  position: THREE.Vector3;
  targetPosition: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
}

export type PerfProfile = "high" | "balanced";
export type TouchDragMode = "orbit" | "pan";

export interface SceneInitOptions {
  initialBoardMode?: boolean;
  initialPerfPref?: "auto" | "balanced" | "high";
}

export interface OrbitControlsState {
  target: THREE.Vector3;
  radius: number;
  theta: number;
  phi: number;
  tTarget: THREE.Vector3;
  tRadius: number;
  tTheta: number;
  tPhi: number;
  updateCamera: (dt?: number) => void;
  setTouchDragMode: (mode: TouchDragMode) => void;
  getTouchDragMode: () => TouchDragMode;
  onZoomOut?: () => void;
  zoomBy: (factor: number) => void;
  resetNorth: () => void;
  togglePlanView: () => void;
  isInteracting: () => boolean;
  getActivePointerCount: () => number;
}

export interface SceneContext {
  beforeDraw(callback: (pressure: number) => void): void;
  markReady(): void;
  markScorecard(): void;
  trackTideInput?: () => () => void;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  hemiLight: THREE.HemisphereLight;
  csm: CSM;
  sunLight: SunProxy;
  raycaster: THREE.Raycaster;
  controls: OrbitControlsState;
  layers: LayerRegistry;
  isSoftwareRenderer: boolean;
  isArmMobileGpu: boolean;
  isLowPowerGpu: boolean;
  gpuRenderer: string;
  getPerfProfile: () => PerfProfile;
  setPerfProfile: (profile: PerfProfile, adaptive?: boolean) => void;
  getQualityLevel?: () => number;
  isAdaptiveQuality?: () => boolean;
  isCameraMoving?: () => boolean;
  getRenderInfo: () => {
    width: number;
    height: number;
    dpr: number;
    cascades: number;
    shadowMapSize: number;
    perfProfile: PerfProfile;
    gpuRenderer: string;
  };
  setupCsmMaterial: (mat: THREE.Material) => void;
  setupCsmObject: (obj: THREE.Object3D) => void;
  computeBvhForObject: (obj: THREE.Object3D) => void;
  setSun: (
    dirTowardSun: THREE.Vector3,
    color: THREE.Color,
    intensity: number,
    sunDistance?: number
  ) => void;
  setCameraPreset: (name: string) => void;
  registerCameraPreset: (name: string, preset: CameraPreset) => void;
  setPointerHandlers: (handlers: {
    onClick?: (e: PointerEvent) => void;
    onHover?: (e: PointerEvent) => void;
    onDoubleTap?: (e: PointerEvent) => void;
  }) => void;
  handleResize: () => void;
}

export function createLayerRegistry(): LayerRegistry {
  const groups: Record<string, THREE.Group> = {};
  return {
    groups,
    registerLayer(id: string, group: THREE.Group, visible = true): THREE.Group {
      group.name = id;
      group.visible = visible;
      groups[id] = group;
      return group;
    },
    getLayer(id: string): THREE.Group | undefined {
      return groups[id];
    },
    setVisible(id: string, visible: boolean): void {
      if (groups[id]) groups[id].visible = visible;
    },
    isVisible(id: string): boolean {
      let cur: THREE.Object3D | null = groups[id] ?? null;
      if (!cur) return false;
      while (cur) {
        if (!cur.visible) return false;
        cur = cur.parent;
      }
      return true;
    },
  };
}

export function initScene(
  container: HTMLElement,
  options?: SceneInitOptions
): SceneContext {
  let adaptive = !options?.initialPerfPref || options.initialPerfPref === "auto";
  let governor = new QualityGovernor();
  const initialBalanced = options?.initialPerfPref !== "high";

  const renderer = new THREE.WebGLRenderer({
    antialias: !initialBalanced,
    powerPreference: "high-performance",
  });
  const gl = renderer.getContext();
  const dbg = gl.getExtension("WEBGL_debug_renderer_info");
  const gpuRenderer = dbg
    ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "")
    : "";
  const isSoftwareRenderer = /swiftshader|llvmpipe|softpipe/i.test(gpuRenderer);
  const isArmMobileGpu =
    /mali|rk3588|adreno|powervr|immortalis|vivante|etnaviv/i.test(gpuRenderer);
  const isLowPowerGpu = isSoftwareRenderer || isArmMobileGpu;

  let perfProfile: PerfProfile = isSoftwareRenderer
    ? "balanced"
    : options?.initialPerfPref === "balanced"
    ? "balanced"
    : options?.initialPerfPref === "high"
    ? "high"
    : "balanced";

  function computeTargetPixelRatio(profile: PerfProfile): number {
    const scale = [1, .86, .72, .6][governor.level];
    // CPU rasterizers can stall for seconds before the governor has five samples.
    // Keep text at native CSS resolution and reduce the initial canvas cost.
    if (isSoftwareRenderer) return Math.min(0.65, scale);
    const nativeDpr = Math.min(window.devicePixelRatio || 1, 2);
    if (profile === "high") return nativeDpr;
    const cssPx = Math.max(1, window.innerWidth * window.innerHeight);
    return scale * Math.max(
      0.55,
      Math.min(nativeDpr, 1.25, Math.sqrt(2_400_000 / cssPx))
    );
  }

  renderer.setPixelRatio(computeTargetPixelRatio(perfProfile));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = isSoftwareRenderer
    ? THREE.BasicShadowMap
    : perfProfile === "balanced"
    ? THREE.PCFShadowMap
    : THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9bd0f5);
  scene.fog = new THREE.FogExp2(0x9bd0f5, 0.000022);

  const camera = new THREE.PerspectiveCamera(
    46,
    window.innerWidth / window.innerHeight,
    2,
    115000
  );

  // Hemispherical sky/water ambient fill (Three r174 physical units)
  const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e3a5f, 1.7);
  scene.add(hemiLight);

  // Cascaded Shadow Maps covering close pier walkways (240 ft) to broad vistas (6000 ft)
  const useLiteCsm = isSoftwareRenderer || perfProfile === "balanced";
  const cascades = useLiteCsm ? 2 : 3;
  const csm = new CSM({
    camera,
    parent: scene,
    cascades,
    maxFar: 6000,
    mode: "custom",
    customSplitsCallback: (cnt, _near, _far, target) => {
      if (cnt === 3) {
        target.push(0.08, 0.32, 1.0);
      } else if (cnt === 2) {
        target.push(0.22, 1.0);
      } else {
        for (let i = 1; i <= cnt; i++) target.push(i / cnt);
      }
    },
    shadowMapSize: isSoftwareRenderer ? 512 : useLiteCsm ? 1024 : 2048,
    shadowBias: -0.0002,
    lightDirection: new THREE.Vector3(-0.35, -0.75, -0.56).normalize(),
    lightIntensity: 3.1,
    lightNear: 1,
    lightFar: 9000,
    lightMargin: 450,
  });
  csm.fade = !useLiteCsm;
  csm.updateFrustums();
  for (const light of csm.lights) {
    light.shadow.normalBias = 0.06;
  }

  function setPerfProfile(next: PerfProfile, auto = false): void {
    if (auto !== adaptive) governor = new QualityGovernor();
    adaptive = auto;
    perfProfile = isSoftwareRenderer ? "balanced" : next;
    renderer.setPixelRatio(computeTargetPixelRatio(perfProfile));
    renderer.setSize(window.innerWidth, window.innerHeight);

    const balanced = isSoftwareRenderer || perfProfile === "balanced";
    csm.fade = !balanced;
    if (!isSoftwareRenderer) {
      renderer.shadowMap.type = balanced
        ? THREE.PCFShadowMap
        : THREE.PCFSoftShadowMap;
    }

    const targetShadowSize = isSoftwareRenderer ? 512 : balanced ? 1024 : 2048;
    if (csm.shadowMapSize !== targetShadowSize) {
      csm.shadowMapSize = targetShadowSize;
      for (const light of csm.lights) {
        light.shadow.mapSize.set(targetShadowSize, targetShadowSize);
        if (light.shadow.map) {
          light.shadow.map.dispose();
          light.shadow.map = null;
        }
      }
      renderer.shadowMap.needsUpdate = true;
    }
    csm.updateFrustums();
  }

  const pierCenterTown = pierLocalToTown(140, 10, 750);
  const sunLight: SunProxy = {
    position: new THREE.Vector3(
      pierCenterTown[0] + 600,
      pierCenterTown[1] + 900,
      pierCenterTown[2] + 500
    ),
    targetPosition: new THREE.Vector3(...pierCenterTown),
    color: new THREE.Color(0xfff7ed),
    intensity: 3.1,
  };

  const csmSetupSet = new WeakSet<THREE.Material>();

  function isLitStandardMaterial(mat: THREE.Material): boolean {
    const anyMat = mat as unknown as Record<string, unknown>;
    return Boolean(
      anyMat.isMeshStandardMaterial ||
        anyMat.isMeshPhysicalMaterial ||
        anyMat.isMeshLambertMaterial ||
        anyMat.isMeshPhongMaterial
    );
  }

  function setupCsmMaterial(mat: THREE.Material): void {
    if (!mat || csmSetupSet.has(mat) || !isLitStandardMaterial(mat)) return;
    csmSetupSet.add(mat);
    csm.setupMaterial(mat);
  }

  function setupCsmObject(obj: THREE.Object3D): void {
    obj.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      if (Array.isArray(mesh.material)) {
        for (const m of mesh.material) setupCsmMaterial(m);
      } else {
        setupCsmMaterial(mesh.material);
      }
    });
  }

  function computeBvhForObject(obj: THREE.Object3D): void {
    obj.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const pos = mesh.geometry.getAttribute("position");
      if (pos && pos.count > 0 && !mesh.geometry.boundsTree) {
        mesh.geometry.computeBoundsTree();
      }
    });
  }

  function setSun(
    dirTowardSun: THREE.Vector3,
    color: THREE.Color,
    intensity: number,
    sunDistance = 1400
  ): void {
    sunLight.color.copy(color);
    sunLight.intensity = intensity;
    sunLight.position
      .copy(sunLight.targetPosition)
      .addScaledVector(dirTowardSun, sunDistance);

    // CSM lightDirection points FROM light TOWARD scene (-dirTowardSun)
    csm.lightDirection.copy(dirTowardSun).negate().normalize();
    csm.lightIntensity = intensity;
    for (const light of csm.lights) {
      light.color.copy(color);
      light.intensity = intensity;
    }
  }

  const raycaster = new THREE.Raycaster();
  raycaster.firstHitOnly = true;

  interface ActivePointer {
    id: number;
    pointerType: string;
    x: number;
    y: number;
    downX: number;
    downY: number;
    downTime: number;
    button: number;
    shiftKey: boolean;
  }

  const reduceCameraMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const initPreset = CAM_PRESETS.overview;
  const activePointers = new Map<number, ActivePointer>();
  let gestureHadMultiTouch = false;
  let singleMovedMax = 0;
  let prevPinchDist = 0;
  let prevPinchMid: { x: number; y: number } | null = null;
  let touchDragMode: TouchDragMode = "orbit";
  let last3dPhi = initPreset.phi;
  let lastTap: { x: number; y: number; time: number } | null = null;
  const keys: Record<string, boolean> = {};
  let pointerClickCb: ((e: PointerEvent) => void) | undefined;
  let pointerHoverCb: ((e: PointerEvent) => void) | undefined;
  let pointerDoubleTapCb: ((e: PointerEvent) => void) | undefined;

  const panRightVec = new THREE.Vector3();
  const panFwdVec = new THREE.Vector3();

  const OVERHEAD_BG = new THREE.Color(0x050c17);
  const nominalBg = new THREE.Color(0x9bd0f5);
  const lastWrittenBg = new THREE.Color(0x9bd0f5);
  let nominalFogDensity = 0.000022;
  let lastWrittenFogDensity = 0.000022;
  let hasWrittenOverheadAtmos = false;

  const controls: OrbitControlsState = {
    target: new THREE.Vector3(...initPreset.target),
    radius: initPreset.radius,
    theta: initPreset.theta,
    phi: initPreset.phi,
    tTarget: new THREE.Vector3(...initPreset.target),
    tRadius: initPreset.radius,
    tTheta: initPreset.theta,
    tPhi: initPreset.phi,
    setTouchDragMode(mode: TouchDragMode) {
      touchDragMode = mode;
    },
    getTouchDragMode() {
      return touchDragMode;
    },
    zoomBy(factor: number) {
      this.tRadius = Math.max(35, Math.min(36000, this.tRadius * factor));
      if (factor > 1) {
        const normRadius = normalizeGroundRadiusFt(this.tRadius);
        if (this.tPhi < TILT_THRESHOLD_PHI && normRadius >= HANDOFF_EXIT_RADIUS_FT) {
          this.onZoomOut?.();
        } else if (this.tPhi >= TILT_THRESHOLD_PHI && this.tRadius >= 19000) {
          this.onZoomOut?.();
        }
      }
    },
    resetNorth() {
      this.tTheta = Math.round(this.tTheta / (Math.PI * 2)) * Math.PI * 2;
    },
    togglePlanView() {
      if (this.tPhi < TILT_THRESHOLD_PHI) {
        this.tPhi = Math.max(0.45, Math.min(Math.PI * 0.45, last3dPhi));
      } else {
        last3dPhi = this.tPhi;
        this.tPhi = PLAN_PHI;
      }
    },
    getActivePointerCount() {
      return activePointers.size;
    },
    isInteracting() {
      if (activePointers.size > 0) return true;
      if (
        keys["KeyW"] ||
        keys["KeyS"] ||
        keys["KeyA"] ||
        keys["KeyD"] ||
        keys["ArrowUp"] ||
        keys["ArrowDown"] ||
        keys["ArrowLeft"] ||
        keys["ArrowRight"]
      ) {
        return true;
      }
      return (
        Math.abs(this.tTheta - this.theta) > 0.0005 ||
        Math.abs(this.tPhi - this.phi) > 0.0005 ||
        Math.abs(this.tRadius - this.radius) > 0.25 ||
        this.tTarget.distanceToSquared(this.target) > 0.25
      );
    },
    updateCamera(dt = 1 / 60) {
      const clampedDt = Math.max(0.001, Math.min(0.1, dt));
      const k = reduceCameraMotion.matches ? 1 : 1 - Math.exp(-9.05 * clampedDt);
      this.theta += (this.tTheta - this.theta) * k;
      this.phi += (this.tPhi - this.phi) * k;
      this.radius += (this.tRadius - this.radius) * k;
      this.target.lerp(this.tTarget, k);

      if (this.tPhi < TILT_THRESHOLD_PHI) {
        this.tTarget.y = 0;
      }
      if (this.phi < TILT_THRESHOLD_PHI) {
        this.target.y = 0;
      }

      if (this.tPhi >= 0.3) {
        last3dPhi = this.tPhi;
      }

      const panSpd = Math.max(1.5, this.radius * 0.015) * (clampedDt * 60);
      panFwdVec.set(-Math.sin(this.theta), 0, -Math.cos(this.theta));
      panRightVec.set(Math.cos(this.theta), 0, -Math.sin(this.theta));
      if (keys["KeyW"] || keys["ArrowUp"]) this.tTarget.addScaledVector(panFwdVec, panSpd);
      if (keys["KeyS"] || keys["ArrowDown"]) this.tTarget.addScaledVector(panFwdVec, -panSpd);
      if (keys["KeyD"] || keys["ArrowRight"]) this.tTarget.addScaledVector(panRightVec, panSpd);
      if (keys["KeyA"] || keys["ArrowLeft"]) this.tTarget.addScaledVector(panRightVec, -panSpd);

      const sp = Math.sin(this.phi);
      const cp = Math.cos(this.phi);
      camera.position.set(
        this.target.x + this.radius * sp * Math.sin(this.theta),
        this.target.y + this.radius * cp,
        this.target.z + this.radius * sp * Math.cos(this.theta)
      );
      camera.lookAt(this.target);
      camera.updateMatrixWorld(true);

      const desiredNear = Math.max(2, Math.min(45, this.radius * 0.002));
      if (Math.abs(desiredNear - camera.near) > 0.5) {
        camera.near = desiredNear;
        camera.updateProjectionMatrix();
        csm.updateFrustums();
      }

      const camDirX = this.target.x - camera.position.x;
      const camDirZ = this.target.z - camera.position.z;
      const compassDeg = compassDegFromCamDir(camDirX, camDirZ);
      const rotStyle = `rotate(${compassDeg.toFixed(1)}deg)`;
      const compassSvg = document.getElementById("compass-svg");
      if (compassSvg) {
        compassSvg.style.transform = rotStyle;
      }
      const dockCompassSvg = document.getElementById("dock-compass-svg");
      if (dockCompassSvg) {
        dockCompassSvg.style.transform = rotStyle;
      }
      const tiltBtn = document.getElementById("btn-dock-tilt");
      if (tiltBtn) {
        tiltBtn.classList.toggle("active", this.tPhi < 0.3);
      }

      csm.update();
    },
  };

  function getFirstTwoPointers(): [ActivePointer, ActivePointer] | null {
    const it = activePointers.values();
    const p1 = it.next().value as ActivePointer | undefined;
    const p2 = it.next().value as ActivePointer | undefined;
    if (!p1 || !p2) return null;
    return [p1, p2];
  }

  function overheadMap() {
    return controls.tPhi < 0.1 && document.body.classList.contains("minimal-twin");
  }
  function panFactor() {
    const h = Math.max(1, renderer.domElement.clientHeight);
    return (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / h;
  }
  function applyGroundPan(dx: number, dy: number, factor = 0.0014, useTargetScale = false): void {
    const r = useTargetScale ? controls.tRadius : controls.radius;
    const th = useTargetScale ? controls.tTheta : controls.theta;
    const scale = r * factor;
    panRightVec.set(Math.cos(th), 0, -Math.sin(th));
    panFwdVec.set(-Math.sin(th), 0, -Math.cos(th));
    controls.tTarget.addScaledVector(panRightVec, -dx * scale);
    controls.tTarget.addScaledVector(panFwdVec, dy * scale);
  }
  function zoomAtScreenPoint(factor: number, clientX: number, clientY: number): void {
    if (overheadMap()) {
      const rect = renderer.domElement.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const prevRadius = controls.tRadius;
      const nextRadius = Math.max(35, Math.min(36000, prevRadius * factor));
      const offset = (nextRadius - prevRadius) * panFactor();
      const dx = clientX - cx;
      const dy = clientY - cy;
      panRightVec.set(Math.cos(controls.tTheta), 0, -Math.sin(controls.tTheta));
      panFwdVec.set(-Math.sin(controls.tTheta), 0, -Math.cos(controls.tTheta));
      controls.tTarget.addScaledVector(panRightVec, -dx * offset);
      controls.tTarget.addScaledVector(panFwdVec, dy * offset);
    }
    controls.zoomBy(factor);
  }

  renderer.domElement.addEventListener("pointerdown", (e) => {
    try {
      renderer.domElement.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic PointerEvents without capture support
    }
    const now = performance.now();
    activePointers.set(e.pointerId, {
      id: e.pointerId,
      pointerType: e.pointerType || "mouse",
      x: e.clientX,
      y: e.clientY,
      downX: e.clientX,
      downY: e.clientY,
      downTime: now,
      button: e.button,
      shiftKey: e.shiftKey,
    });

    if (activePointers.size === 1) {
      gestureHadMultiTouch = false;
      singleMovedMax = 0;
      prevPinchDist = 0;
      prevPinchMid = null;
    } else if (activePointers.size >= 2) {
      gestureHadMultiTouch = true;
      const pair = getFirstTwoPointers();
      if (pair) {
        const [p1, p2] = pair;
        prevPinchDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        prevPinchMid = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
      }
    }
  });

  window.addEventListener("pointermove", (e) => {
    const ptr = activePointers.get(e.pointerId);
    if (!ptr) {
      if (
        activePointers.size === 0 &&
        e.target === renderer.domElement &&
        e.pointerType !== "touch"
      ) {
        pointerHoverCb?.(e);
      }
      return;
    }

    const prevX = ptr.x;
    const prevY = ptr.y;
    ptr.x = e.clientX;
    ptr.y = e.clientY;

    if (activePointers.size === 1) {
      const dx = ptr.x - prevX;
      const dy = ptr.y - prevY;
      singleMovedMax = Math.max(
        singleMovedMax,
        Math.hypot(ptr.x - ptr.downX, ptr.y - ptr.downY)
      );
      const isPan =
        overheadMap() ||
        ptr.button === 2 ||
        ptr.shiftKey ||
        e.shiftKey ||
        touchDragMode === "pan";
      if (!isPan) {
        controls.tTheta -= dx * 0.0055;
        controls.tPhi = Math.max(
          PLAN_PHI,
          Math.min(Math.PI * 0.495, controls.tPhi - dy * 0.0055)
        );
      } else if (overheadMap()) {
        applyGroundPan(dx, dy, panFactor(), true);
      } else {
        applyGroundPan(dx, dy, 0.0014, false);
      }
    } else {
      const pair = getFirstTwoPointers();
      if (!pair) return;
      const [p1, p2] = pair;
      const midX = (p1.x + p2.x) * 0.5;
      const midY = (p1.y + p2.y) * 0.5;
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);

      if (prevPinchDist > 8 && dist > 8 && prevPinchMid) {
        const ratio = Math.max(0.7, Math.min(1.4, prevPinchDist / dist));
        zoomAtScreenPoint(ratio, midX, midY);
        const mdx = midX - prevPinchMid.x;
        const mdy = midY - prevPinchMid.y;
        if (overheadMap()) {
          applyGroundPan(mdx, mdy, panFactor(), true);
        } else {
          applyGroundPan(mdx, mdy, 0.0015, false);
        }
      }
      prevPinchDist = dist;
      prevPinchMid = { x: midX, y: midY };
    }
  });

  function handlePointerEnd(e: PointerEvent, isCancel: boolean): void {
    const ptr = activePointers.get(e.pointerId);
    if (!ptr) return;

    activePointers.delete(e.pointerId);
    try {
      if (renderer.domElement.hasPointerCapture(e.pointerId)) {
        renderer.domElement.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore if capture was already released
    }

    if (activePointers.size === 1) {
      prevPinchDist = 0;
      prevPinchMid = null;
      return;
    }

    if (activePointers.size === 0) {
      prevPinchDist = 0;
      prevPinchMid = null;

      if (!isCancel && !gestureHadMultiTouch) {
        const isTouchLike =
          ptr.pointerType === "touch" ||
          ptr.pointerType === "pen" ||
          document.body.classList.contains("board-mode");
        const tapSlop = isTouchLike ? 15 : 5;
        const moved = Math.max(
          singleMovedMax,
          Math.hypot(e.clientX - ptr.downX, e.clientY - ptr.downY)
        );
        const now = performance.now();
        const elapsed = now - ptr.downTime;
        const primaryBtn = ptr.pointerType !== "mouse" || ptr.button === 0;
        const hitEl = document.elementFromPoint(e.clientX, e.clientY);
        const onCanvas =
          hitEl === renderer.domElement ||
          (hitEl === null && e.target === renderer.domElement);

        if (moved < tapSlop && elapsed < 650 && primaryBtn && onCanvas) {
          const isDouble =
            lastTap !== null &&
            now - lastTap.time < 340 &&
            Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 42;
          if (isDouble && pointerDoubleTapCb) {
            lastTap = null;
            pointerDoubleTapCb(e);
          } else {
            lastTap = { x: e.clientX, y: e.clientY, time: now };
            pointerClickCb?.(e);
          }
        }
      }

      gestureHadMultiTouch = false;
      singleMovedMax = 0;
    }
  }

  window.addEventListener("pointerup", (e) => handlePointerEnd(e, false));
  window.addEventListener("pointercancel", (e) => handlePointerEnd(e, true));
  renderer.domElement.addEventListener("lostpointercapture", (e) =>
    handlePointerEnd(e, true)
  );

  window.addEventListener("blur", () => {
    activePointers.clear();
    gestureHadMultiTouch = false;
    singleMovedMax = 0;
    prevPinchDist = 0;
    prevPinchMid = null;
    Object.keys(keys).forEach((k) => {
      keys[k] = false;
    });
  });

  document.getElementById("btn-compass")?.addEventListener("click", () => {
    controls.resetNorth();
  });

  renderer.domElement.addEventListener("contextmenu", (e) => e.preventDefault());
  renderer.domElement.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const factor = Math.exp(THREE.MathUtils.clamp(e.deltaY * 0.0011, -1, 1));
      zoomAtScreenPoint(factor, e.clientX, e.clientY);
    },
    { passive: false }
  );

  window.addEventListener("keydown", (e) => {
    const tag = (document.activeElement as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (document.body.classList.contains("world-globe-ui")) return;
    keys[e.code] = true;
  });
  window.addEventListener("keyup", (e) => {
    keys[e.code] = false;
  });

  function setCameraPreset(name: string): void {
    const p = CAM_PRESETS[name];
    if (!p) return;
    controls.tTarget.set(...p.target);
    controls.tRadius = p.radius;
    controls.tTheta = p.theta;
    controls.tPhi = p.phi;
    document
      .querySelectorAll<HTMLElement>("#cam-pills .pill, #board-views-popover [data-cam]")
      .forEach((b) => b.classList.toggle("active", b.dataset.cam === name));
  }

  function registerCameraPreset(name: string, preset: CameraPreset): void {
    CAM_PRESETS[name] = preset;
  }

  function handleResize(): void {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(computeTargetPixelRatio(perfProfile));
    renderer.setSize(window.innerWidth, window.innerHeight);
    csm.updateFrustums();
  }

  const layers = createLayerRegistry();
  const drawHooks: Array<(pressure: number) => void> = [];
  let shadowFrame = 0;
  const prevMotionCam = new THREE.Vector3(Number.NaN, 0, 0);
  const prevMotionTarget = new THREE.Vector3(Number.NaN, 0, 0);
  let prevMotionTheta = Number.NaN;
  let prevMotionPhi = Number.NaN;
  let lastMoving = false;
  scene.onBeforeRender = () => {
    // Capture any external environment changes before applying overhead fog/backdrop blend
    if (scene.background instanceof THREE.Color) {
      if (!hasWrittenOverheadAtmos || !scene.background.equals(lastWrittenBg)) {
        nominalBg.copy(scene.background);
      }
    }
    if (scene.fog instanceof THREE.FogExp2) {
      if (!hasWrittenOverheadAtmos || Math.abs(scene.fog.density - lastWrittenFogDensity) > 1e-8) {
        nominalFogDensity = scene.fog.density;
      }
    }

    const bgT = THREE.MathUtils.clamp(
      (controls.phi - TILT_THRESHOLD_PHI) / (0.45 - TILT_THRESHOLD_PHI),
      0,
      1
    );
    const fogT = THREE.MathUtils.clamp((controls.phi - 0.15) / (0.45 - 0.15), 0, 1);
    const skyDome = scene.getObjectByName("camera-sky-dome");
    if (skyDome) {
      skyDome.visible = controls.phi >= TILT_THRESHOLD_PHI;
    }
    if (scene.background instanceof THREE.Color) {
      scene.background.copy(OVERHEAD_BG).lerp(nominalBg, bgT);
      lastWrittenBg.copy(scene.background);
    }
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.density = controls.phi < TILT_THRESHOLD_PHI ? 0 : nominalFogDensity * fogT;
      lastWrittenFogDensity = scene.fog.density;
    }
    hasWrittenOverheadAtmos = true;

    const camMoved =
      !Number.isNaN(prevMotionCam.x) &&
      (camera.position.distanceToSquared(prevMotionCam) > 1e-3 ||
        controls.target.distanceToSquared(prevMotionTarget) > 1e-3 ||
        Math.abs(controls.theta - prevMotionTheta) > 1e-5 ||
        Math.abs(controls.phi - prevMotionPhi) > 1e-5);
    prevMotionCam.copy(camera.position);
    prevMotionTarget.copy(controls.target);
    prevMotionTheta = controls.theta;
    prevMotionPhi = controls.phi;
    lastMoving = Boolean(controls.isInteracting() || camMoved);

    if (adaptive && governor.sample(performance.now(), lastMoving)) {
      renderer.setPixelRatio(computeTargetPixelRatio(perfProfile));
      window.dispatchEvent(new Event("pier-quality"));
    }
    // One uniform switch for the harbor, kept independent of data and alert layers.
    scene.userData.harborDetail = scene.userData.analysis ||
      layers.isVisible("waveExposure") || layers.isVisible("ukcOverlay") ||
      layers.isVisible("townXray") || governor.level >= 2 ? 0 :
      perfProfile === "high" ? 1 : governor.level || lastMoving ? .35 : .65;
    for (const callback of drawHooks) callback(governor.level);
    renderer.shadowMap.autoUpdate = governor.level === 0;
    if (governor.level && ++shadowFrame % (1 << governor.level) === 0) {
      renderer.shadowMap.needsUpdate = true;
    }
  };
  const benchmark = startBenchmark(renderer, gpuRenderer, isSoftwareRenderer, controls);
  if (benchmark) scene.onAfterRender = benchmark.frame;

  return {
    beforeDraw: callback => drawHooks.push(callback),
    markReady: () => benchmark?.ready(),
    markScorecard: () => benchmark?.scorecard(),
    trackTideInput: benchmark?.tideInput,
    renderer,
    scene,
    camera,
    hemiLight,
    csm,
    sunLight,
    raycaster,
    controls,
    layers,
    isSoftwareRenderer,
    isArmMobileGpu,
    isLowPowerGpu,
    gpuRenderer,
    getPerfProfile: () => perfProfile,
    setPerfProfile,
    getQualityLevel: () => governor.level,
    isAdaptiveQuality: () => adaptive,
    isCameraMoving: () => lastMoving,
    getRenderInfo: () => ({
      width: renderer.domElement.width,
      height: renderer.domElement.height,
      dpr: renderer.getPixelRatio(),
      cascades: csm.cascades,
      shadowMapSize: csm.shadowMapSize,
      perfProfile,
      gpuRenderer,
    }),
    setupCsmMaterial,
    setupCsmObject,
    computeBvhForObject,
    setSun,
    setCameraPreset,
    registerCameraPreset,
    setPointerHandlers(handlers) {
      pointerClickCb = handlers.onClick;
      pointerHoverCb = handlers.onHover;
      pointerDoubleTapCb = handlers.onDoubleTap;
    },
    handleResize,
  };
}

