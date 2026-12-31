# Steel Ferry Barge

The pier has one model of the Ferry Barge, built from its drawings and used at every zoom level. Click the barge, or zoom in to it, and its controls open in the panel. Zoom out or close the panel and they go away. The barge rides the tide with its side barge and gangways, and stays flooded in the 3D view until the page closes.

| File | What it holds |
| --- | --- |
| `src/focus/bargeShape.ts` | Dimensions, containers, piles, and where the barge sits on the pier (`PLACE`) |
| `src/focus/bargeModel.ts` | The 3D model |
| `src/focus/bargeFloat.ts` | Weight, flooding and the side barge |
| `src/focus/bargeScene.ts` | The controls, labels and views |

In WoodBlock the barge is at `#/digital-twin/ferry-barge` and in the **Digital Twin** menu. That address flies to the barge and opens its controls. Opening or closing them calls `window.twinAddress.set()` (top of `index.html`), which moves WoodBlock's address and breadcrumb.

## Position

Along the pier, sheet 35 draws bents 53 and 54 at 18.4' and 37.4' from the barge's shore end. Across it, the barge is 5'-6" off the T-Head. The T-Head reaches 43' past the main pier's west edge (TP-090 sheets 14, 21 and 35). The side barge is on the pier side of container 1. State aerial photos from 2019, 2021 and 2023 show the same layout.

Those photos put the whole pier model about 20' from its true position on the map. That offset is the same for every part and is not corrected here.

## Controls

**Show.** Turn off **Labels** to hide the container numbers, pile names and the heights and load that appear when a container is flooded. Damage marks, **2016 inspection** and **Sizes** are separate. Hide the deck or hull to see the frames, take the water away, pull the containers apart, or show **Only the barge** without the pier and harbor. **Underneath** needs that last one, so it turns it on.

## Dimensions

Sources: [the drawings in the Data Catalog](https://town-of-provincetown.github.io/data-catalog/drawings/ferry-barge.2026-12-29.1.pdf), TP-090 sheet 35 (as-built, October 2003) and Bourne Consulting Engineering Exhibit E1 (June 2016).

| Part of the model | Basis |
| --- | --- |
| 87' × 30' plan, 45' / 12' / 30' deck, 1:12 slope, 4' and 5' freeboard, pile spacing, 24" piles | Written on sheet 35 |
| Six containers, each 29' × 15' | Scaled from the dashed lines on the sheet 35 plan |
| Hull depth, about 8' | Scaled. Elevation A-A gives about 8' and elevation B-B about 7' |
| Raked ends, rounded long edges, pile pockets, cleats, gangways | Scaled |
| Deck hatches | Scaled from the 2016 sheet. Sheet 35 shows the middle and sea-end pairs elsewhere |
| Frames and ballast | Shape from the typical section, which is not to scale. Four frames per container is an assumption |
| Container numbers 1 to 6 | Ours. The drawings don't number them |

Capacity is the volume up to the deck, less 15% for concrete ballast, frames and trapped air.

**Floating.** **Show flooded** opens a container to the sea and works out how the barge settles and leans, with the [buoyancy engine](structures.md). The barge's weight, about 315 tons, comes from the level dry freeboard on sheet 35 and the scaled hull shape. A flooded container has water inside at the same level as outside.

- **Ballast.** The 315 tons can't all be steel. 3/8" plate, frames, gangways and ramps come to about 95 to 135 tons, so the other 180 to 220 are concrete at the bottom. That leaves about 85% of a container for water, and puts the center of gravity about 1.5' below the dry waterline.
- Assumed: the walls between containers are tight, and the hole is open enough for the water to settle.
- **Side barge.** The 40' × 16' float sits beside the shore end. Two spacer piles (SB9 and SB10) keep it off the main barge, and four 3' chains join the facing edges. It is modeled as its own floating structure. Slack chains carry nothing. When the main barge's edge sinks about 2.5', they go taut, hold it up, and drag the side barge down. The panel gives the pull, and a button takes the side barge away to compare.
- With container 1 flooded it holds up about 4 tons, and the lowest deck corner stays about 4" above water. Without the side barge that corner goes about 3" under. A chain 6" shorter or longer moves it by about 4". Containers 1 and 4 together find a balance only with its help, with that end far under water. Those results depend on the assumptions, so read them as "close to the limit".
- **From a phone scan of the gap, December 31, 2026:** the gap is 1.95', the spacer piles are 17" wide, and the side barge sits 1.4' in from the main barge's shore end. The chains shackle to loops on the side barge's deck edge and through the main barge's hull side, about 7" below its deck. One 4' wood ramp has replaced the stairs and ramp on sheet 35. The scan puts the main deck 4.0' above the water, the same as the sheet.
- Not in the scan: the chains themselves (3' long and four of them, from the Harbormaster), the third loop on the side barge, the fourth on the main barge, and the low end of the ramp. Those are estimates.
- The spacer piles stand 14' above the main deck, from the Harbormaster. The model measures that at the water level of the scan (0.9' NAVD88 on the pier gauge), which puts their tops at about +23.9' MLW. The guide piles are +23' on the drawings.
- Scaled or assumed for the side barge: 3.1' draft, raked ends, one dry compartment. The chains and their welds are taken as strong enough, and only the up-and-down part of their pull counts.
- Left out: friction or jamming at the pile guides, changes in gangway load, tide and waves.
- Changing the hull depth to 7', or those assumptions, moves the lowest corner by up to about 1.5'. Treat the corners as good to a foot or two.
- When no balance exists, such as with both shore-end containers flooded, the view says so.

**Keys.** W A S D or the arrow keys move along the water. While the controls are open, Q and E move down and up.

**Damage marks.** Choose **Mark damage** and tap the steel, or type tape measurements to move a mark. Marks stay in that browser. Marks and flooding are also in the address, after the `#`, which browsers don't send to the server. Anyone with the link can read them. WoodBlock's address follows them, such as `#/digital-twin/ferry-barge/wet14` for containers 1 and 4 flooded ([bargeAddress.ts](../src/focus/bargeAddress.ts)). Older links with marks after `#` on this page forward there. Marks too long for a 2,000-character address stay on this page's own link.

Run `npm run verify:focus` after a change to the shape or the floating.
