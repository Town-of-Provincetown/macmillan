/** The Data Catalog keeps the official copy of each drawing set. Link to it. Don't add a copy here. */
export const bargeDrawings =
  "https://town-of-provincetown.github.io/data-catalog/drawings/ferry-barge.2026-12-29.1.pdf";

const catalog = "https://town-of-provincetown.github.io/data-catalog/drawings/";
const pier = { url: catalog + "macmillan-pier-2003.2026-12-29.1.pdf", label: "Pier drawings, as-built 2003" };
const marina = { url: catalog + "macmillan-marina-2018.2026-12-29.1.pdf", label: "Marina drawings, 2018 design (not as-built)" };
const assetDrawings: Record<string, { url: string; label: string }> = {
  approach: pier, main: pier, thead: pier, northFinger: pier,
  waveAttenuator: marina, northDock: marina, southDock: marina,
  ferryBarge: { url: bargeDrawings, label: "Ferry barge drawings" },
};

/** A link to the drawing set that shows this part of the pier, or nothing when no public set does. */
export function drawingLink(key: string): string {
  const set = assetDrawings[key];
  return set
    ? `<div class="insp-row"><a href="${set.url}" target="_blank" rel="noopener">${set.label} ↗</a></div>`
    : "";
}
