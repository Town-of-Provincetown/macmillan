import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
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
    manifestPath: path.join(
      ROOT_DIR,
      "public",
      "data",
      "earth",
      "approach",
      "manifest.json"
    ),
    distDir: path.join(ROOT_DIR, "dist"),
    requireDist: false,
    skipPixels: false,
    executable: process.env.CHROME_BIN || DEFAULT_CHROME,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--manifest" && argv[i + 1]) opts.manifestPath = path.resolve(argv[++i]);
    else if (a === "--dist" && argv[i + 1]) opts.distDir = path.resolve(argv[++i]);
    else if (a === "--require-dist") opts.requireDist = true;
    else if (a === "--skip-pixels") opts.skipPixels = true;
    else if (a === "--executable" && argv[i + 1]) opts.executable = argv[++i];
  }
  return opts;
}

async function transpileTsModule(tsPath, name) {
  const src = fs.readFileSync(tsPath, "utf8");
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const tmpFile = path.join(os.tmpdir(), `ptown_verify_${name}_${process.pid}.mjs`);
  fs.writeFileSync(tmpFile, transpiled, "utf8");
  try {
    return await import(pathToFileURL(tmpFile).href);
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
}

/**
 * Parse WebP RIFF container header to read actual encoded dimensions and alpha flag.
 */
function parseWebpHeader(buf) {
  assert(buf.length >= 30, "WebP file too small");
  assert.equal(buf.toString("ascii", 0, 4), "RIFF", "Missing RIFF header");
  assert.equal(buf.toString("ascii", 8, 12), "WEBP", "Missing WEBP signature");
  const chunk = buf.toString("ascii", 12, 16);
  if (chunk === "VP8X") {
    const flags = buf[20];
    const hasAlpha = Boolean(flags & 0x10);
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { codec: "VP8X", width, height, hasAlpha };
  }
  if (chunk === "VP8 ") {
    // Keyframe starts at offset 20: 3 bytes frame tag, then 0x9d 0x01 0x2a
    assert.equal(buf[23], 0x9d);
    assert.equal(buf[24], 0x01);
    assert.equal(buf[25], 0x2a);
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { codec: "VP8", width, height, hasAlpha: false };
  }
  if (chunk === "VP8L") {
    assert.equal(buf[20], 0x2f, "Invalid VP8L signature");
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    const hasAlpha = Boolean((bits >> 28) & 1);
    return { codec: "VP8L", width, height, hasAlpha };
  }
  throw new Error(`Unsupported WebP chunk: ${chunk}`);
}

/**
 * Web Mercator projection [0..1] for comparing MapLibre's corner interpolation
 * against Town orthographic pixel coordinates.
 */
function lonLatToMercator01(lon, lat) {
  const x = (lon + 180) / 360;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const y = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
  return [x, y];
}

function bilinearProjectPointInCorners(cornersLonLat, lon, lat, width, height) {
  const [mx, my] = lonLatToMercator01(lon, lat);
  const c = cornersLonLat.map(([lo, la]) => lonLatToMercator01(lo, la)); // NW, NE, SE, SW
  // Solve bilinear interpolation iteratively: p(u,v) = (1-u)(1-v)c0 + u(1-v)c1 + uv*c2 + (1-u)v*c3
  let u = 0.5;
  let v = 0.5;
  for (let iter = 0; iter < 8; iter++) {
    const px =
      (1 - u) * (1 - v) * c[0][0] +
      u * (1 - v) * c[1][0] +
      u * v * c[2][0] +
      (1 - u) * v * c[3][0];
    const py =
      (1 - u) * (1 - v) * c[0][1] +
      u * (1 - v) * c[1][1] +
      u * v * c[2][1] +
      (1 - u) * v * c[3][1];
    const dx = mx - px;
    const dy = my - py;
    const dpxDu = (1 - v) * (c[1][0] - c[0][0]) + v * (c[2][0] - c[3][0]);
    const dpxDv = (1 - u) * (c[3][0] - c[0][0]) + u * (c[2][0] - c[1][0]);
    const dpyDu = (1 - v) * (c[1][1] - c[0][1]) + v * (c[2][1] - c[3][1]);
    const dpyDv = (1 - u) * (c[3][1] - c[0][1]) + u * (c[2][1] - c[1][1]);
    const det = dpxDu * dpyDv - dpxDv * dpyDu;
    u += (dx * dpyDv - dy * dpxDv) / det;
    v += (dpxDu * dy - dpyDu * dx) / det;
  }
  return [u * width, v * height];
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
        if (msg.error) rej(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        else res(msg.result);
      }
    });
    ws.addEventListener("error", reject);
  });
}

async function inspectTilePixelsWithChrome(executable, manifest, dataDir) {
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), "ptown-verify-chrome-"));
  const chromeProc = spawn(
    executable,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${tmpProfile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  let cdp;
  try {
    const browserWsUrl = await new Promise((resolve, reject) => {
      let stderrBuf = "";
      const timer = setTimeout(() => reject(new Error("Chrome startup timeout")), 15000);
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
        reject(new Error(`Chrome exited (${code})`));
      });
    });

    const cdpOrigin = new URL(browserWsUrl).origin.replace(/^ws:/, "http:");
    const targets = await (await fetch(`${cdpOrigin}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === "page") ?? targets[0];
    cdp = await connectCdp(pageTarget.webSocketDebuggerUrl);
    await cdp.call("Runtime.enable");

    const tilePayloads = manifest.levels.map((t) => {
      const filePath = path.join(dataDir, t.file);
      const b64 = fs.readFileSync(filePath).toString("base64");
      return {
        id: t.id,
        tier: t.tier,
        width: t.width,
        height: t.height,
        featherEdges: t.featherEdges,
        dataUrl: `data:image/webp;base64,${b64}`,
      };
    });

    const evalExpr = `
      (async (tiles) => {
        const decoded = {};
        const metrics = [];
        for (const t of tiles) {
          const img = new Image();
          img.src = t.dataUrl;
          await img.decode();
          if (img.naturalWidth !== t.width || img.naturalHeight !== t.height) {
            throw new Error("Decoded size mismatch on " + t.id);
          }
          const c = document.createElement("canvas");
          c.width = t.width;
          c.height = t.height;
          const ctx = c.getContext("2d");
          ctx.drawImage(img, 0, 0);
          const data = ctx.getImageData(0, 0, t.width, t.height).data;
          decoded[t.id] = { width: t.width, height: t.height, data };

          // RGB variance in central non-feathered region
          const x0 = Math.floor(t.width * 0.2), x1 = Math.floor(t.width * 0.8);
          const y0 = Math.floor(t.height * 0.2), y1 = Math.floor(t.height * 0.8);
          let sum = 0, sumSq = 0, cnt = 0;
          for (let y = y0; y < y1; y += 2) {
            for (let x = x0; x < x1; x += 2) {
              const i = (y * t.width + x) * 4;
              const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
              sum += lum;
              sumSq += lum * lum;
              cnt++;
            }
          }
          const mean = sum / cnt;
          const std = Math.sqrt(Math.max(0, sumSq / cnt - mean * mean));

          // Check alpha along each edge (center 50% of edge to stay away from perpendicular outer corners)
          const edgeAlpha = (edgeIdx) => {
            let minA = 255, maxA = 0;
            if (edgeIdx === 0 || edgeIdx === 2) {
              const y = edgeIdx === 0 ? 0 : t.height - 1;
              for (let x = Math.floor(t.width * 0.25); x < Math.floor(t.width * 0.75); x++) {
                const a = data[(y * t.width + x) * 4 + 3];
                if (a < minA) minA = a;
                if (a > maxA) maxA = a;
              }
            } else {
              const x = edgeIdx === 3 ? 0 : t.width - 1;
              for (let y = Math.floor(t.height * 0.25); y < Math.floor(t.height * 0.75); y++) {
                const a = data[(y * t.width + x) * 4 + 3];
                if (a < minA) minA = a;
                if (a > maxA) maxA = a;
              }
            }
            return { minA, maxA };
          };
          const centerA = data[(Math.floor(t.height / 2) * t.width + Math.floor(t.width / 2)) * 4 + 3];
          metrics.push({
            id: t.id,
            meanLum: mean,
            stdLum: std,
            centerAlpha: centerA,
            edges: [0, 1, 2, 3].map(edgeAlpha),
          });
        }

        // Check interior seam continuity for 2x2 tiers (town, waterfront)
        const seamChecks = [];
        const checkHorizSeam = (leftId, rightId) => {
          const L = decoded[leftId], R = decoded[rightId];
          let rgbDiffSum = 0, leftGradSum = 0, rightGradSum = 0, maxAlphaDiff = 0;
          const h = L.height;
          for (let y = 0; y < h; y++) {
            const il2 = (y * L.width + (L.width - 2)) * 4;
            const il = (y * L.width + (L.width - 1)) * 4;
            const ir = (y * R.width + 0) * 4;
            const ir2 = (y * R.width + 1) * 4;
            rgbDiffSum += (Math.abs(L.data[il] - R.data[ir]) + Math.abs(L.data[il+1] - R.data[ir+1]) + Math.abs(L.data[il+2] - R.data[ir+2])) / 3;
            leftGradSum += (Math.abs(L.data[il2] - L.data[il]) + Math.abs(L.data[il2+1] - L.data[il+1]) + Math.abs(L.data[il2+2] - L.data[il+2])) / 3;
            rightGradSum += (Math.abs(R.data[ir] - R.data[ir2]) + Math.abs(R.data[ir+1] - R.data[ir2+1]) + Math.abs(R.data[ir+2] - R.data[ir2+2])) / 3;
            maxAlphaDiff = Math.max(maxAlphaDiff, Math.abs(L.data[il+3] - R.data[ir+3]));
          }
          const meanRgbDiff = rgbDiffSum / h;
          const neighborGrad = 0.5 * (leftGradSum + rightGradSum) / h;
          seamChecks.push({
            seam: leftId + "|" + rightId,
            meanRgbDiff,
            neighborGrad,
            seamExcess: meanRgbDiff - neighborGrad,
            maxAlphaDiff,
          });
        };
        const checkVertSeam = (topId, botId) => {
          const T = decoded[topId], B = decoded[botId];
          let rgbDiffSum = 0, topGradSum = 0, botGradSum = 0, maxAlphaDiff = 0;
          const w = T.width;
          for (let x = 0; x < w; x++) {
            const it2 = ((T.height - 2) * T.width + x) * 4;
            const it = ((T.height - 1) * T.width + x) * 4;
            const ib = (0 * B.width + x) * 4;
            const ib2 = (1 * B.width + x) * 4;
            rgbDiffSum += (Math.abs(T.data[it] - B.data[ib]) + Math.abs(T.data[it+1] - B.data[ib+1]) + Math.abs(T.data[it+2] - B.data[ib+2])) / 3;
            topGradSum += (Math.abs(T.data[it2] - T.data[it]) + Math.abs(T.data[it2+1] - T.data[it+1]) + Math.abs(T.data[it2+2] - T.data[it+2])) / 3;
            botGradSum += (Math.abs(B.data[ib] - B.data[ib2]) + Math.abs(B.data[ib+1] - B.data[ib2+1]) + Math.abs(B.data[ib+2] - B.data[ib2+2])) / 3;
            maxAlphaDiff = Math.max(maxAlphaDiff, Math.abs(T.data[it+3] - B.data[ib+3]));
          }
          const meanRgbDiff = rgbDiffSum / w;
          const neighborGrad = 0.5 * (topGradSum + botGradSum) / w;
          seamChecks.push({
            seam: topId + "|" + botId,
            meanRgbDiff,
            neighborGrad,
            seamExcess: meanRgbDiff - neighborGrad,
            maxAlphaDiff,
          });
        };

        for (const tier of ["town", "waterfront"]) {
          checkHorizSeam(tier + "_r0_c0", tier + "_r0_c1");
          checkHorizSeam(tier + "_r1_c0", tier + "_r1_c1");
          checkVertSeam(tier + "_r0_c0", tier + "_r1_c0");
          checkVertSeam(tier + "_r0_c1", tier + "_r1_c1");
        }

        return { metrics, seamChecks };
      })(${JSON.stringify(tilePayloads)})
    `;

    const res = await cdp.call("Runtime.evaluate", {
      expression: evalExpr,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Pixel inspection failed: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result.value;
  } finally {
    try { cdp?.close(); } catch {}
    try { chromeProc.kill("SIGKILL"); } catch {}
    fs.rmSync(tmpProfile, { recursive: true, force: true });
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const coords = await transpileTsModule(
    path.join(ROOT_DIR, "src", "core", "coords.ts"),
    "coords"
  );
  const loader = await transpileTsModule(
    path.join(ROOT_DIR, "src", "ui", "approachLoader.ts"),
    "approachLoader"
  );

  assert(fs.existsSync(opts.manifestPath), `Missing manifest: ${opts.manifestPath}`);
  const manifest = JSON.parse(fs.readFileSync(opts.manifestPath, "utf8"));
  const dataDir = path.join(ROOT_DIR, "public", "data");

  console.log("=== 1. Approach Manifest Schema, Coverage & Byte Budgets ===");
  assert.equal(manifest.version, "1");
  assert.equal(manifest.crs, "EPSG:2249");
  assert.equal(manifest.waterLevelNAVD88, 4.35);
  assert(typeof manifest.generatedAt === "string" && !Number.isNaN(Date.parse(manifest.generatedAt)));
  assert(typeof manifest.attribution === "string" && manifest.attribution.length > 0);
  assert(Array.isArray(manifest.levels) && manifest.levels.length === 9, `Expected 9 tiles, got ${manifest.levels?.length}`);

  const expectedTierBounds = {
    town: { xMin: -20000, xMax: 12000, zMin: -14000, zMax: 10000, count: 4, w: 1024, h: 768 },
    waterfront: { xMin: -4500, xMax: 4500, zMin: -3375, zMax: 3375, count: 4, w: 1024, h: 768 },
    pier: { xMin: -900, xMax: 1500, zMin: -800, zMax: 1600, count: 1, w: 1024, h: 1024 },
  };

  let totalBytes = 0;
  let maxRoundtripErrFt = 0;
  for (const tile of manifest.levels) {
    const exp = expectedTierBounds[tile.tier];
    assert(exp, `Unexpected tier: ${tile.tier}`);
    assert.equal(tile.width, exp.w);
    assert.equal(tile.height, exp.h);
    assert.equal(tile.decodedBytes, tile.width * tile.height * 4);
    assert(tile.decodedBytes <= 4 * 1024 * 1024, `${tile.id} decodedBytes > 4 MiB`);

    const spanX = tile.townBounds.xMax - tile.townBounds.xMin;
    const spanZ = tile.townBounds.zMax - tile.townBounds.zMin;
    const ftPerPxX = spanX / tile.width;
    const ftPerPxZ = spanZ / tile.height;
    assert(
      Math.abs(ftPerPxX - ftPerPxZ) < 1e-6,
      `${tile.id} non-isotropic ft/px: ${ftPerPxX} vs ${ftPerPxZ}`
    );

    const filePath = path.join(dataDir, tile.file);
    assert(fs.existsSync(filePath), `Missing WebP file: ${filePath}`);
    const buf = fs.readFileSync(filePath);
    assert.equal(buf.length, tile.bytes, `${tile.id} byte length mismatch`);
    totalBytes += buf.length;

    const header = parseWebpHeader(buf);
    assert.equal(header.width, tile.width, `${tile.id} WebP header width mismatch`);
    assert.equal(header.height, tile.height, `${tile.id} WebP header height mismatch`);
    if (tile.featherEdges.some(Boolean)) {
      assert(header.hasAlpha, `${tile.id} feathered tile must carry alpha channel`);
    }

    // Check cornersLonLat matches townBounds via townXZToLonLat & roundtrips cleanly
    const expectedCorners = [
      [tile.townBounds.xMin, tile.townBounds.zMin],
      [tile.townBounds.xMax, tile.townBounds.zMin],
      [tile.townBounds.xMax, tile.townBounds.zMax],
      [tile.townBounds.xMin, tile.townBounds.zMax],
    ];
    assert.equal(tile.cornersLonLat.length, 4);
    for (let i = 0; i < 4; i++) {
      const [lon, lat] = tile.cornersLonLat[i];
      const [expLon, expLat] = coords.townXZToLonLat(
        expectedCorners[i][0],
        expectedCorners[i][1]
      );
      assert(
        Math.hypot(lon - expLon, lat - expLat) < 1e-9,
        `${tile.id} corner ${i} lon/lat mismatch`
      );
      const [rx, rz] = coords.lonLatToTownXZ(lon, lat);
      const errFt = Math.hypot(rx - expectedCorners[i][0], rz - expectedCorners[i][1]);
      maxRoundtripErrFt = Math.max(maxRoundtripErrFt, errFt);
      assert(errFt < 1e-3, `${tile.id} corner ${i} roundtrip err ${errFt} ft`);
    }
  }

  for (const [tier, exp] of Object.entries(expectedTierBounds)) {
    const tiles = manifest.levels.filter((t) => t.tier === tier);
    assert.equal(tiles.length, exp.count, `Tier ${tier} tile count`);
    assert.equal(Math.min(...tiles.map((t) => t.townBounds.xMin)), exp.xMin);
    assert.equal(Math.max(...tiles.map((t) => t.townBounds.xMax)), exp.xMax);
    assert.equal(Math.min(...tiles.map((t) => t.townBounds.zMin)), exp.zMin);
    assert.equal(Math.max(...tiles.map((t) => t.townBounds.zMax)), exp.zMax);
  }

  assert(totalBytes < 1_200_000, `Total approach size ${totalBytes} exceeds 1.2 MB`);
  console.log(
    `  PASS: 9 tiles verified, total ${(totalBytes / 1024).toFixed(1)} KB (< 1200 KB), ` +
      `max corner roundtrip ${maxRoundtripErrFt.toExponential(2)} ft\n`
  );

  console.log("=== 2. Canonical Landmark Registration (< 1.0 px native) ===");
  const landmarksJson = JSON.parse(
    fs.readFileSync(path.join(dataDir, "buildings", "landmarks.json"), "utf8")
  );
  const townHall = landmarksJson.landmarks.find((l) => l.id === "town_hall");
  assert(townHall, "Missing town_hall in landmarks.json");

  const pierHeadXZ = coords.pierLocalXZToTown(130, 1245);
  const pierShoreXZ = coords.pierLocalXZToTown(0, 291.05);
  const waterfrontRefXZ = [townHall.townXYZ[0], townHall.townXYZ[2]];

  const canonicalLandmarks = [
    { id: "pier_head", label: "MacMillan Pier T-Head", xz: pierHeadXZ },
    { id: "pier_shore", label: "MacMillan Pier Shore End", xz: pierShoreXZ },
    { id: "waterfront_ref", label: "Provincetown Town Hall", xz: waterfrontRefXZ },
  ];

  let maxRegErrPx = 0;
  for (const lm of canonicalLandmarks) {
    const [lon, lat] = coords.townXZToLonLat(lm.xz[0], lm.xz[1]);
    const [rx, rz] = coords.lonLatToTownXZ(lon, lat);

    for (const tile of manifest.levels) {
      const b = tile.townBounds;
      if (lm.xz[0] < b.xMin || lm.xz[0] > b.xMax || lm.xz[1] < b.zMin || lm.xz[1] > b.zMax) {
        continue;
      }
      const truePxX = ((lm.xz[0] - b.xMin) / (b.xMax - b.xMin)) * tile.width;
      const truePxY = ((lm.xz[1] - b.zMin) / (b.zMax - b.zMin)) * tile.height;

      const rtPxX = ((rx - b.xMin) / (b.xMax - b.xMin)) * tile.width;
      const rtPxY = ((rz - b.zMin) / (b.zMax - b.zMin)) * tile.height;
      const rtErrPx = Math.hypot(rtPxX - truePxX, rtPxY - truePxY);

      const [mercPxX, mercPxY] = bilinearProjectPointInCorners(
        tile.cornersLonLat,
        lon,
        lat,
        tile.width,
        tile.height
      );
      const mercErrPx = Math.hypot(mercPxX - truePxX, mercPxY - truePxY);
      const errPx = Math.max(rtErrPx, mercErrPx);
      maxRegErrPx = Math.max(maxRegErrPx, errPx);
      assert(
        errPx < 1.0,
        `Landmark ${lm.id} on ${tile.id} registration error ${errPx.toFixed(3)} px >= 1.0 px`
      );
      console.log(
        `  ${lm.id} @ ${tile.id}: px=(${truePxX.toFixed(1)}, ${truePxY.toFixed(1)}), ` +
          `rtErr=${rtErrPx.toExponential(2)} px, mercWarpErr=${mercErrPx.toFixed(4)} px`
      );
    }
  }
  console.log(`  PASS: max landmark registration error = ${maxRegErrPx.toFixed(4)} px (< 1.0 px)\n`);

  console.log("=== 3. approachLoader.ts Viewport/Zoom Selection ===");
  const pierBounds = loader.boundsLonLatFromCorners(
    manifest.levels.find((t) => t.id === "pier_r0_c0").cornersLonLat
  );
  const selTown = loader.selectApproachTiles(manifest, 9.5, pierBounds);
  assert(selTown.some((t) => t.tier === "town") && !selTown.some((t) => t.tier === "pier"));
  const selPier = loader.selectApproachTiles(manifest, 13.5, pierBounds);
  assert(selPier.some((t) => t.tier === "pier"));
  const selAway = loader.selectApproachTiles(manifest, 13.5, [-10, -10, -9, -9]);
  assert.equal(selAway.length, 0);
  console.log("  PASS: selectApproachTiles filters zoom and bounds accurately.\n");

  if (!opts.skipPixels && fs.existsSync(opts.executable)) {
    console.log("=== 4. WebP Pixel Variance, Alpha Feathering & 2x2 Interior Seam Continuity ===");
    const pxRes = await inspectTilePixelsWithChrome(opts.executable, manifest, dataDir);
    for (const m of pxRes.metrics) {
      const tile = manifest.levels.find((t) => t.id === m.id);
      assert(m.stdLum > 5, `${m.id} looks blank (stdLum=${m.stdLum.toFixed(2)})`);
      assert.equal(m.centerAlpha, 255, `${m.id} center pixel must be opaque`);
      for (let edge = 0; edge < 4; edge++) {
        const feathered = tile.featherEdges[edge];
        const { minA, maxA } = m.edges[edge];
        if (feathered) {
          assert(
            minA <= 8,
            `${m.id} outer feathered edge ${edge} minAlpha=${minA} expected <= 8`
          );
        } else {
          assert.equal(
            minA,
            255,
            `${m.id} interior edge ${edge} must have zero alpha drop (got minA=${minA}, maxA=${maxA})`
          );
        }
      }
      console.log(
        `  ${m.id}: meanLum=${m.meanLum.toFixed(1)}, std=${m.stdLum.toFixed(1)}, ` +
          `edgeMinAlpha=[${m.edges.map((e) => e.minA).join(",")}]`
      );
    }
    for (const s of pxRes.seamChecks) {
      console.log(
        `  seam ${s.seam}: meanRgbDiff=${s.meanRgbDiff.toFixed(2)}/255, neighborGrad=${s.neighborGrad.toFixed(2)}/255, excess=${s.seamExcess.toFixed(2)}, maxAlphaDiff=${s.maxAlphaDiff}`
      );
      assert.equal(s.maxAlphaDiff, 0, `Seam ${s.seam} alpha mismatch`);
      assert(
        s.seamExcess < 8.0,
        `Seam ${s.seam} excess RGB step over neighbor gradient too high: ${s.seamExcess.toFixed(2)} (seam=${s.meanRgbDiff.toFixed(2)}, neighbor=${s.neighborGrad.toFixed(2)})`
      );
    }
    console.log("  PASS: All tiles non-blank, outer-only feathering verified, interior seams continuous.\n");
  } else {
    console.log("=== 4. WebP Pixel Check Skipped ===");
  }

  const meetingJsonPath = path.join(opts.distDir, "meeting.json");
  if (fs.existsSync(meetingJsonPath)) {
    console.log("=== 5. dist/meeting.json Inclusion Check ===");
    const meeting = JSON.parse(fs.readFileSync(meetingJsonPath, "utf8"));
    const byPath = new Map(meeting.files.map((f) => [f.path, f]));
    const expectedPaths = [
      "data/earth/approach/manifest.json",
      ...manifest.levels.map((l) => `data/${l.file}`),
    ];
    for (const rel of expectedPaths) {
      const entry = byPath.get(rel);
      assert(entry, `Missing ${rel} in dist/meeting.json`);
      const diskBytes = fs.readFileSync(path.join(opts.distDir, rel));
      const diskSha = createHash("sha256").update(diskBytes).digest("hex");
      assert.equal(entry.bytes, diskBytes.length, `${rel} bytes mismatch in meeting.json`);
      assert.equal(entry.sha256, diskSha, `${rel} sha256 mismatch in meeting.json`);
    }
    console.log(`  PASS: ${expectedPaths.length} approach files verified in dist/meeting.json.\n`);
  } else {
    assert(
      !opts.requireDist,
      `Missing ${meetingJsonPath} (run npm run build first)`
    );
    console.log("=== 5. dist/meeting.json Not Present Yet (run npm run build to verify) ===\n");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
