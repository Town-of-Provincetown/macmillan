import { startupMask } from "./pipeline/startupMask.mjs";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vite";
import approachImagery from "./src/ui/approachImagery.json";

const digest = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

// Only bundled code and the named public GIS layers belong in a meeting pack.
// Never crawl fetch history, the relay, private imports or optional archives.
function meetingLayers(dir: string) {
  const earth = [0,1,2].flatMap(z => Array.from({ length: 4**z }, (_,i) =>
    `earth/${z}-${i % 2**z}-${Math.floor(i / 2**z)}.jpg`));
  const terrain = JSON.parse(readFileSync(join(dir, "data/terrain/manifest.json"), "utf8"));
  const lods: {tiles: {heightmap: string; texture: string}[]}[] = Object.values(terrain.lods);
  const tiles = lods.flatMap(lod => lod.tiles.flatMap(t => [t.heightmap, t.texture]));
  if (!tiles.length || tiles.some(t => !/^lod\d+\/lod\d+_r\d+_c\d+\.(bin|webp)$/.test(t))) {
    throw Error("Invalid terrain tile paths");
  }
  const approach = JSON.parse(readFileSync(join(dir, "data/earth/approach/manifest.json"), "utf8"));
  const approachTiles: string[] = (approach.levels ?? []).map((l: { file: string }) => l.file);
  if (!approachTiles.length || approachTiles.some(t => !/^earth\/approach\/[a-z0-9_]+\.webp$/.test(t))) {
    throw Error("Invalid approach tile paths");
  }
  return [
    ...earth,
    ...approachImagery.map(({id}) => `earth/${id}.jpg`),
    "earth/approach/manifest.json",
    ...approachTiles,
    "replay/2024-07-15.json", "replay/2024-12-21.json", "replay/manifest.json", "replay/shore.json",
    "terrain/manifest.json", "terrain/water_depth_grid.bin", "terrain/coastal_structures.json",
    ...tiles.map(t => "terrain/" + t),
    ...["manifest","center","east_end","west_end","seashore","upland","landmarks","search_index"]
      .map(t => "buildings/" + t + ".json"),
    "roads/roads.json", "canopy/trees.bin", "canopy/manifest.json",
    "pier/macmillan_pier.json", "pier/infra_points.geojson", "pier/infra_lines.geojson",
    "marine/manifest.json", "marine/navigation.json", "marine/eelgrass.json", "marine/harbor_bathy.bin",
    "flood/manifest.json", "flood/asset_exposure.json", "flood/fema_zones.json",
    ...["dem", "reach_baseline", "compound_pits", "scenarios/ryder_dune"].flatMap(layer =>
      ["core","town"].map(id => "flood/" + layer + "_" + id + ".bin")),
  ];
}

export default defineConfig({
  base: "./",
  define: {
    __PUBLIC_DATASET__: JSON.stringify(digest([
      "buildings/manifest.json", "flood/manifest.json", "pier/macmillan_pier.json",
      "replay/manifest.json", "terrain/manifest.json"
    ].map(path => digest(readFileSync(join("public/data", path)))).join("")).slice(0, 12)),
    __MHW_MASK__: JSON.stringify([startupMask("town"), startupMask("core")]) },
  build: {
    outDir: "dist",
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
  plugins: [{
    name: "meeting-manifest",
    apply: "build",
    writeBundle({ dir }, bundle) {
      if (!dir) throw Error("Missing meeting output directory");
      const data = meetingLayers(dir);
      const paths = [...Object.keys(bundle), ...data.map(name => "data/" + name)].sort();
      const files = paths.map(path => {
        const bytes = readFileSync(join(dir, path));
        return { path, bytes: bytes.length, sha256: digest(bytes) };
      });
      const sourceDate = (layer: string) =>
        JSON.parse(readFileSync(join(dir, "data", layer, "manifest.json"), "utf8")).generatedAt;
      const manifest = {
        version: digest(JSON.stringify(files)).slice(0, 12),
        terrain: sourceDate("terrain"), exposure: sourceDate("flood"),
        bytes: files.reduce((n, file) => n + file.bytes, 0), files,
      };
      writeFileSync(join(dir, "meeting.json"), JSON.stringify(manifest));
    },
  }],
});
