# Close-up views

A close-up shows one asset by itself, fullscreen, without the pier or the town. Open it with `?focus=<id>`, from the asset's Inspector card, from **Views**, or from search. A direct link loads only that asset, so it opens quickly on a phone.

Inside WoodBlock the barge is at `#/digital-twin/ferry-barge` and in the **Digital Twin** menu. Opening or closing a close-up or a pier asset calls `window.twinAddress.set()` (top of `index.html`), which moves WoodBlock's address and breadcrumb. WoodBlock's menu, Back and Forward send a `twin-address` event, and the running 3D view changes screen without loading again. WoodBlock keeps the history, so the tool adds no entries of its own there.

## Steel Ferry Barge (`?focus=ferryBarge`)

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

Capacity is the gross volume up to the deck. Frames and ballast are not subtracted.

**Floating.** **Show flooded** opens a container to the sea and works out how the barge settles and leans, with the [buoyancy engine](structures.md). The barge's weight, about 315 tons, comes from the level dry freeboard on sheet 35 and the scaled hull shape. A flooded container has water inside at the same level as outside.

- Assumed: water fills 95% of a flooded container, the center of gravity is at the dry waterline, and the walls between containers are tight.
- **Side barge.** The 40' × 16' float hinged at the shore end carries part of the load through its two hinges. It is modeled as its own floating structure, free to fold about the hinge line. The panel gives the load at each hinge, and a button takes the side barge away to compare.
- With container 1 flooded it holds up 10 to 14 tons and raises the lowest deck corner by about 2 feet. Some pairs, such as 1 and 3, float only with its help. Those results depend on the assumptions, so read them as "close to the limit".
- Scaled or assumed for the side barge: 3.1' draft, raked ends, hinge height and position, one dry compartment. Its hinges are taken as strong enough.
- Left out: friction or jamming at the pile guides, changes in gangway load, tide and waves.
- Changing the hull depth to 7', or those assumptions, moves the lowest corner by up to about 1.5'. Treat the corners as good to a foot or two.
- When no balance exists, such as with both shore-end containers flooded, the view says so.

**Keys.** W A S D or the arrow keys move along the water, Q and E move down and up, and Shift is faster. The mouse orbits and zooms.

**Damage marks.** Choose **Mark damage** and tap the steel, or type tape measurements to move a mark. Marks and flooding stay in that browser and in the address, after the `#`, which browsers don't send to the server. Anyone with the link can read them. WoodBlock's address follows them, such as `#/digital-twin/ferry-barge/wet14` for containers 1 and 4 flooded ([bargeAddress.ts](../src/focus/bargeAddress.ts)). Older links with marks after `#` on this page forward there. Marks too long for a 2,000-character address stay on this page's own link.

## Add an asset

1. Add its id and loader to `src/focus/index.ts`. Use the asset's Inspector key as the id, and its card gets the **Open close-up** button.
2. Describe its shape in the [structure format](structures.md). A structure that floats gets flooding from the same engine.
3. Export `mount(host, close)` from a new module. Return `destroy()`.
4. Record which dimensions are written on the drawings and which are scaled.
5. Extend `scripts/verify_focus.mjs` and run `npm run verify:focus`.
