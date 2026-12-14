import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

const DEFAULT_CHROME =
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function parseArgs(argv) {
  const opts = {
    executable: process.env.CHROME_BIN || DEFAULT_CHROME,
    port: 4175,
    outDir: path.join(ROOT_DIR, "public", "data", "earth", "approach"),
    featherPx: 96,
    webpQuality: 0.86,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--executable" && argv[i + 1]) opts.executable = argv[++i];
    else if (a === "--port" && argv[i + 1]) opts.port = Number(argv[++i]);
    else if (a === "--out" && argv[i + 1]) opts.outDir = path.resolve(argv[++i]);
    else if (a === "--feather-px" && argv[i + 1]) opts.featherPx = Number(argv[++i]);
    else if (a === "--quality" && argv[i + 1]) opts.webpQuality = Number(argv[++i]);
  }
  return opts;
}

async function loadCoords() {
  const coordsTsPath = path.join(ROOT_DIR, "src", "core", "coords.ts");
  const src = fs.readFileSync(coordsTsPath, "utf8");
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const tmpFile = path.join(os.tmpdir(), `ptown_coords_${process.pid}.mjs`);
  fs.writeFileSync(tmpFile, transpiled, "utf8");
  try {
    return await import(pathToFileURL(tmpFile).href);
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
}

function buildTileSpecs(coords) {
  const specs = [];

  const tiers = [
    {
      tier: "town",
      bounds: { xMin: -20000, xMax: 12000, zMin: -14000, zMax: 10000 },
      cols: 2,
      rows: 2,
      width: 1024,
      height: 768,
      minZoom: 9.0,
      fadeStartZoom: 9.2,
      fadeEndZoom: 10.2,
      maxZoom: 12.5,
    },
    {
      tier: "waterfront",
      bounds: { xMin: -4500, xMax: 4500, zMin: -3375, zMax: 3375 },
      cols: 2,
      rows: 2,
      width: 1024,
      height: 768,
      minZoom: 10.5,
      fadeStartZoom: 10.7,
      fadeEndZoom: 11.7,
      maxZoom: 14.0,
    },
    {
      tier: "pier",
      bounds: { xMin: -900, xMax: 1500, zMin: -800, zMax: 1600 },
      cols: 1,
      rows: 1,
      width: 1024,
      height: 1024,
      minZoom: 12.0,
      fadeStartZoom: 12.2,
      fadeEndZoom: 13.2,
      maxZoom: 16.0,
    },
  ];

  for (const t of tiers) {
    const tierCx = 0.5 * (t.bounds.xMin + t.bounds.xMax);
    const tierCz = 0.5 * (t.bounds.zMin + t.bounds.zMax);
    const tileW = (t.bounds.xMax - t.bounds.xMin) / t.cols;
    const tileH = (t.bounds.zMax - t.bounds.zMin) / t.rows;

    for (let r = 0; r < t.rows; r++) {
      for (let c = 0; c < t.cols; c++) {
        const xMin = t.bounds.xMin + c * tileW;
        const xMax = xMin + tileW;
        const zMin = t.bounds.zMin + r * tileH;
        const zMax = zMin + tileH;
        const id = `${t.tier}_r${r}_c${c}`;
        const featherEdges = [
          r === 0, // top (North, zMin)
          c === t.cols - 1, // right (East, xMax)
          r === t.rows - 1, // bottom (South, zMax)
          c === 0, // left (West, xMin)
        ];
        const cornersLonLat = [
          coords.townXZToLonLat(xMin, zMin), // NW [w, n]
          coords.townXZToLonLat(xMax, zMin), // NE [e, n]
          coords.townXZToLonLat(xMax, zMax), // SE [e, s]
          coords.townXZToLonLat(xMin, zMax), // SW [w, s]
        ];
        specs.push({
          id,
          tier: t.tier,
          tierCx,
          tierCz,
          tierBounds: t.bounds,
          tierWidth: t.width * t.cols,
          tierHeight: t.height * t.rows,
          col: c,
          row: r,
          file: `earth/approach/${id}.webp`,
          width: t.width,
          height: t.height,
          townBounds: { xMin, xMax, zMin, zMax },
          cornersLonLat,
          featherEdges,
          minZoom: t.minZoom,
          fadeStartZoom: t.fadeStartZoom,
          fadeEndZoom: t.fadeEndZoom,
          maxZoom: t.maxZoom,
        });
      }
    }
  }
  return specs;
}

async function waitForHttp(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function connectCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();

    ws.addEventListener("open", () => {
      resolve({
        call(method, params = {}) {
          const id = nextId++;
          return new Promise((res, rej) => {
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        close() {
          ws.close();
        },
      });
    });

    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) {
          rej(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        } else {
          res(msg.result);
        }
      }
    });

    ws.addEventListener("error", (err) => reject(err));
  });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(opts.executable)) {
    throw new Error(`Chrome executable not found at ${opts.executable}`);
  }
  const coords = await loadCoords();
  const tileSpecs = buildTileSpecs(coords);

  const viteBin = path.join(ROOT_DIR, "node_modules", "vite", "bin", "vite.js");
  const viteProc = spawn(
    process.execPath,
    [viteBin, "--host", "127.0.0.1", "--port", String(opts.port), "--strictPort"],
    { cwd: ROOT_DIR, stdio: ["ignore", "pipe", "pipe"] }
  );

  let viteLogs = "";
  viteProc.stdout.on("data", (d) => (viteLogs += d.toString()));
  viteProc.stderr.on("data", (d) => (viteLogs += d.toString()));

  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), "ptown-approach-chrome-"));
  let chromeProc;
  let cdp;

  try {
    const baseUrl = `http://127.0.0.1:${opts.port}/`;
    await waitForHttp(baseUrl, 20000);

    chromeProc = spawn(
      opts.executable,
      [
        "--headless=new",
        "--remote-debugging-port=0",
        `--user-data-dir=${tmpProfile}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-background-timer-throttling",
        "--disable-renderer-backgrounding",
        "--window-size=1280,960",
        "about:blank",
      ],
      { stdio: ["ignore", "pipe", "pipe"] }
    );

    const browserWsUrl = await new Promise((resolve, reject) => {
      let stderrBuf = "";
      const timer = setTimeout(() => {
        reject(new Error(`Chrome CDP startup timed out. Stderr:\n${stderrBuf}`));
      }, 20000);
      chromeProc.stderr.on("data", (chunk) => {
        stderrBuf += chunk.toString();
        const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      });
      chromeProc.on("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`Chrome exited early (${code}). Stderr:\n${stderrBuf}`));
      });
    });

    const cdpOrigin = new URL(browserWsUrl).origin.replace(/^ws:/, "http:");
    const targetsRes = await fetch(`${cdpOrigin}/json/list`);
    const targets = await targetsRes.json();
    const pageTarget = targets.find((t) => t.type === "page") ?? targets[0];
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error("Could not find page target in Chrome DevTools");
    }

    cdp = await connectCdp(pageTarget.webSocketDebuggerUrl);
    await cdp.call("Page.enable");
    await cdp.call("Runtime.enable");

    const targetUrl = `${baseUrl}?mode=desktop&perf=high`;
    console.log(`Navigating headless Chrome to ${targetUrl} ...`);
    await cdp.call("Page.navigate", { url: targetUrl });

    const prepExpr = `
      (async () => {
        const deadline = performance.now() + 90000;
        while (!window.__PTOWN_APP__) {
          document.getElementById("load-town")?.click();
          if (performance.now() > deadline) throw new Error("Timed out waiting for __PTOWN_APP__");
          await new Promise(r => setTimeout(r, 100));
        }
        const app = window.__PTOWN_APP__;

        // Hide all UI chrome & #labels-layer
        for (const el of Array.from(document.body.children)) {
          if (el.id !== "canvas-wrap") el.style.display = "none";
        }

        // Enforce deterministic baseline environment (10:30 EST clear, +4.35 ft NAVD88 MHW, realistic)
        app.env.setLivePinned(false);
        app.env.applyDateIso("2026-12-06");
        app.env.applySun(10.5);
        app.env.applyWeather("clear");
        await app.applyFloodMode("connected");
        await app.applyRainfall(0);
        await app.applyScenarios([]);
        app.applyTideNAVD88(4.35, "MHW");
        app.applyMode("realistic");

        // Ensure analysis/overlay layers are off
        for (const id of [
          "femaZones", "adaptationBarriers", "townXray",
          "ccsVectors", "eelgrass", "modernization", "labels"
        ]) {
          app.sceneCtx.layers.setVisible(id, false);
        }

        // Stream all 28 terrain tiles (lod0=1, lod1=12, lod2=15)
        app.terrain.startTownStream();
        const camPos = app.sceneCtx.camera.position.clone();
        const tgtPos = app.sceneCtx.controls.target.clone();
        let step = 0;
        const lodCenters = [
          [0, 0],
          [-16000, -10000], [-8000, -10000], [0, -10000], [8000, -10000],
          [-16000, -2000], [-8000, -2000], [0, -2000], [8000, -2000],
          [-16000, 6000], [-8000, 6000], [0, 6000], [8000, 6000],
          [-6000, -4000], [2000, -4000], [10000, -4000],
          [-6000, 0], [2000, 0], [10000, 0],
          [-6000, 4000], [2000, 4000], [10000, 4000],
        ];
        while (true) {
          const st = app.terrain.getStats();
          if (st.lod0Loaded === 1 && st.lod1Loaded === 12 && st.lod2Loaded === 15) break;
          if (performance.now() > deadline) {
            throw new Error("Timed out loading terrain tiles: " + JSON.stringify(st));
          }
          const [cx, cz] = lodCenters[step % lodCenters.length];
          step++;
          camPos.set(cx, 600, cz);
          tgtPos.set(cx, 0, cz);
          app.terrain.update(camPos, tgtPos);
          await new Promise(r => setTimeout(r, 120));
        }

        // Force all LOD2 tiles visible and conform roads/canopy/water
        app.terrain.update({ x: 2000, y: 100, z: 0 }, { x: 2000, y: 0, z: 0 });
        await new Promise(r => setTimeout(r, 150));

        const st = app.terrain.getStats();
        return {
          stats: st,
          gpu: app.sceneCtx.gpuRenderer,
          software: app.sceneCtx.isSoftwareRenderer,
        };
      })()
    `;

    const prepRes = await cdp.call("Runtime.evaluate", {
      expression: prepExpr,
      awaitPromise: true,
      returnByValue: true,
    });
    if (prepRes.exceptionDetails) {
      throw new Error(
        `Prep failed: ${JSON.stringify(prepRes.exceptionDetails)}`
      );
    }
    console.log("Scene ready:", JSON.stringify(prepRes.result.value));

    const renderExpr = `
      ((tiles, featherPx, quality) => {
        const app = window.__PTOWN_APP__;
        const { renderer, scene, camera, csm } = app.sceneCtx;
        const { Color } = camera.position.constructor ? {} : {};

        // Freeze RAF loop so animate() cannot mutate camera or uTime mid-capture
        const origRaf = window.requestAnimationFrame;
        window.requestAnimationFrame = () => 0;

        // Save state
        const origBg = scene.background ? scene.background.clone() : null;
        const origFog = scene.fog;
        const origWaterFog = app.water.material.uniforms.uFogDensity.value;
        const origPos = camera.position.clone();
        const origUp = camera.up.clone();
        const origQuat = camera.quaternion.clone();
        const origMatAuto = camera.matrixWorldAutoUpdate;
        const origRatio = renderer.getPixelRatio();
        const origW = window.innerWidth;
        const origH = window.innerHeight;

        scene.fog = null;
        app.water.material.uniforms.uFogDensity.value = 0;
        if (scene.background && scene.background.setHex) {
          scene.background.setHex(0x050c17);
        }

        // Fix water wave time deterministically across all tiles
        app.water.setWind(app.env.state.windDirDeg, app.env.state.windKt, 0);

        const out = [];
        const featherCanvas = document.createElement("canvas");
        const fCtx = featherCanvas.getContext("2d", { willReadFrequently: true });

        try {
          renderer.setPixelRatio(1);
          let lastTier = "";

          for (const t of tiles) {
            if (t.tier !== lastTier) {
              // Render the full tier in a single orthographic pass so 2x2 quadrants
              // share identical pixels, shadows, canopy, and water across interior seams.
              renderer.setSize(t.tierWidth, t.tierHeight, false);
              camera.position.set(t.tierCx, 2500, t.tierCz);
              camera.up.set(0, 0, -1);
              camera.lookAt(t.tierCx, 0, t.tierCz);
              camera.updateMatrixWorld(true);
              camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
              camera.updateProjectionMatrix();
              app.env.updateFrame(0, 0);
              app.water.setWind(app.env.state.windDirDeg, app.env.state.windKt, 0);
              csm.update();
              renderer.shadowMap.needsUpdate = true;

              const halfW = 0.5 * (t.tierBounds.xMax - t.tierBounds.xMin);
              const halfH = 0.5 * (t.tierBounds.zMax - t.tierBounds.zMin);
              camera.projectionMatrix.makeOrthographic(-halfW, halfW, halfH, -halfH, 10, 12000);
              camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
              renderer.render(scene, camera);
              lastTier = t.tier;
            }

            if (featherCanvas.width !== t.width || featherCanvas.height !== t.height) {
              featherCanvas.width = t.width;
              featherCanvas.height = t.height;
            }

            // Synchronous quadrant slice & perimeter-only linear alpha feathering in same JS turn
            fCtx.globalCompositeOperation = "copy";
            fCtx.clearRect(0, 0, t.width, t.height);
            fCtx.drawImage(
              renderer.domElement,
              t.col * t.width,
              t.row * t.height,
              t.width,
              t.height,
              0,
              0,
              t.width,
              t.height
            );

            const [fTop, fRight, fBottom, fLeft] = t.featherEdges;
            if (fTop || fRight || fBottom || fLeft) {
              const img = fCtx.getImageData(0, 0, t.width, t.height);
              const d = img.data;
              const w = t.width;
              const h = t.height;
              const fp = featherPx;
              for (let y = 0; y < h; y++) {
                let ay = 1.0;
                if (fTop && y < fp) ay *= y / fp;
                if (fBottom && h - 1 - y < fp) ay *= (h - 1 - y) / fp;
                if (ay <= 0) {
                  for (let x = 0; x < w; x++) d[(y * w + x) * 4 + 3] = 0;
                  continue;
                }
                for (let x = 0; x < w; x++) {
                  let ax = 1.0;
                  if (fLeft && x < fp) ax *= x / fp;
                  if (fRight && w - 1 - x < fp) ax *= (w - 1 - x) / fp;
                  const a = ay * ax;
                  if (a < 1.0) {
                    const idx = (y * w + x) * 4 + 3;
                    d[idx] = Math.round(d[idx] * a);
                  }
                }
              }
              fCtx.putImageData(img, 0, 0);
            }

            const dataUrl = featherCanvas.toDataURL("image/webp", quality);
            out.push({ id: t.id, dataUrl });
          }
        } finally {
          window.requestAnimationFrame = origRaf;
          scene.fog = origFog;
          app.water.material.uniforms.uFogDensity.value = origWaterFog;
          if (scene.background && origBg) scene.background.copy(origBg);
          camera.position.copy(origPos);
          camera.up.copy(origUp);
          camera.quaternion.copy(origQuat);
          camera.matrixWorldAutoUpdate = origMatAuto;
          camera.updateMatrixWorld(true);
          camera.updateProjectionMatrix();
          renderer.setPixelRatio(origRatio);
          renderer.setSize(origW, origH);
        }

        return out;
      })(${JSON.stringify(tileSpecs)}, ${opts.featherPx}, ${opts.webpQuality})
    `;

    const renderRes = await cdp.call("Runtime.evaluate", {
      expression: renderExpr,
      awaitPromise: false,
      returnByValue: true,
    });
    if (renderRes.exceptionDetails) {
      throw new Error(
        `Render failed: ${JSON.stringify(renderRes.exceptionDetails)}`
      );
    }

    fs.mkdirSync(opts.outDir, { recursive: true });
    const byId = new Map(
      renderRes.result.value.map((r) => [r.id, r.dataUrl])
    );

    const levels = [];
    let totalBytes = 0;
    for (const spec of tileSpecs) {
      const dataUrl = byId.get(spec.id);
      if (!dataUrl || !dataUrl.startsWith("data:image/webp;base64,")) {
        throw new Error(`Missing or invalid WebP dataUrl for ${spec.id}`);
      }
      const buf = Buffer.from(dataUrl.slice("data:image/webp;base64,".length), "base64");
      const outPath = path.join(opts.outDir, `${spec.id}.webp`);
      fs.writeFileSync(outPath, buf);
      totalBytes += buf.length;
      const decodedBytes = spec.width * spec.height * 4;
      console.log(
        `  wrote ${spec.id}.webp (${spec.width}x${spec.height}, ${(buf.length / 1024).toFixed(1)} KB, decoded ${(decodedBytes / 1048576).toFixed(2)} MiB)`
      );
      levels.push({
        id: spec.id,
        tier: spec.tier,
        file: spec.file,
        width: spec.width,
        height: spec.height,
        townBounds: spec.townBounds,
        cornersLonLat: spec.cornersLonLat,
        featherEdges: spec.featherEdges,
        minZoom: spec.minZoom,
        fadeStartZoom: spec.fadeStartZoom,
        fadeEndZoom: spec.fadeEndZoom,
        maxZoom: spec.maxZoom,
        bytes: buf.length,
        decodedBytes,
      });
    }

    const manifest = {
      version: "1",
      generatedAt: new Date().toISOString(),
      crs: "EPSG:2249",
      waterLevelNAVD88: 4.35,
      attribution:
        "Town of Provincetown Digital Twin · MassGIS 2023 Orthophotos · USGS 3DEP · NOAA CUDEM",
      levels,
    };
    fs.writeFileSync(
      path.join(opts.outDir, "manifest.json"),
      JSON.stringify(manifest, null, 2) + "\n",
      "utf8"
    );
    console.log(
      `Generated ${levels.length} WebP tiles + manifest.json (${(totalBytes / 1024).toFixed(1)} KB total).`
    );
  } finally {
    try {
      cdp?.close();
    } catch {
      // ignore
    }
    try {
      chromeProc?.kill("SIGKILL");
    } catch {
      // ignore
    }
    try {
      viteProc.kill("SIGKILL");
    } catch {
      // ignore
    }
    fs.rmSync(tmpProfile, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
