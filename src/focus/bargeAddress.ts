import { container, decodeMarks, encodeMarks, type ContainerId, type Mark } from "./bargeShape";

// What someone set on the barge, as the end of its WoodBlock address:
//   ferry-barge/wet14               containers 1 and 4 flooded
//   ferry-barge/dry-noside/<marks>  no flooding, side barge off, with damage marks
// Everything there stays after the #, so it is never sent to a server.

export interface BargeState { flooded: Set<ContainerId>; joined: boolean; marks: Mark[] }

/** WoodBlock and the Design System kit refuse a longer address. */
const LONGEST = 2000;

/** Null when the marks don't fit. */
export function bargeAddress({ flooded, joined, marks }: BargeState): string | null {
  const water = flooded.size ? "wet" + [...flooded].sort().join("") : "dry";
  // An address holds letters, digits and hyphens only.
  const code = marks.length ? "/" + encodeMarks(marks).replaceAll("-", "-0").replaceAll("_", "-1") : "";
  const path = `ferry-barge/${water}${joined ? "" : "-noside"}${code}`;
  return path.length <= LONGEST ? path : null;
}

/** Reads the part after ferry-barge/. Null when it isn't one of ours. */
export function readBargeAddress(at: string): BargeState | null {
  const [state, code = "", more] = at.split("/");
  const found = /^(?:dry|wet([1-6]{1,6}))(-noside)?$/.exec(state);
  if (!found || more !== undefined) return null;
  return {
    flooded: new Set([...(found[1] ?? "")].map(id => container(Number(id))!.id)),
    joined: !found[2],
    marks: code ? decodeMarks(code.replaceAll("-1", "_").replaceAll("-0", "-")) : [],
  };
}
