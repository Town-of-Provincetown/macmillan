# Close-up views

A close-up shows one asset by itself, fullscreen, without the pier or the town. Open it with `?focus=<id>`, from the asset's Inspector card, from **Views**, or from search. A direct link loads only that asset, so it opens quickly on a phone.

## Steel Ferry Barge (`?focus=ferryBarge`)

Sources: [the drawings](../public/data/pier/drawings/steel-ferry-barge.pdf), TP-090 sheet 35 (as-built, October 2003) and Bourne Consulting Engineering Exhibit E1 (June 2016).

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
- Left out: friction or jamming at the pile guides, the pull of the access float, changes in gangway load, tide and waves.
- Changing the hull depth to 7', or those assumptions, moves the lowest corner by up to about 1.5'. Treat the corners as good to a foot or two.
- With an end pair, two neighbors on one side, or more flooded, no level balance exists and the view says so.

**Keys.** W A S D or the arrow keys move along the water, Q and E move down and up, and Shift is faster. The mouse orbits and zooms.

**Damage marks.** Choose **Mark damage** and tap the steel, or type tape measurements to move a mark. Marks stay in that browser and in the copied link, after the `#`, which browsers don't send to the server. Anyone with the link can read them.

## Add an asset

1. Add its id and loader to `src/focus/index.ts`. Use the asset's Inspector key as the id, and its card gets the **Open close-up** button.
2. Describe its shape in the [structure format](structures.md). A structure that floats gets flooding from the same engine.
3. Export `mount(host, close)` from a new module. Return `destroy()`.
4. Record which dimensions are written on the drawings and which are scaled.
5. Extend `scripts/verify_focus.mjs` and run `npm run verify:focus`.
