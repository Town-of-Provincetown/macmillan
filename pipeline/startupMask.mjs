import { readFileSync } from "node:fs";

// Encode only the changes between wet and dry cells at MHW. The shader uses
// the same inclusive 0.03 ft tolerance when the complete grids replace these.
export function startupMask(name) {
  const raw = readFileSync(`public/data/flood/reach_baseline_${name}.bin`);
  if (raw.length !== 512 * 384 * 2) throw Error("Unexpected flood grid geometry");
  const transitions = [];
  let wet = false;
  for (let i = 0; i < raw.length; i += 2) {
    const connected = raw.readInt16LE(i) * 0.02 <= 4.35 + 0.03;
    if (connected !== wet) transitions.push(i / 2);
    wet = connected;
  }
  return transitions;
}
