# Structures and the buoyancy engine

The twin keeps one plain description of each structure. Engineering drawings are the source. The description is what the twin draws, measures and floods.

## The format (`src/structure/model.ts`)

| Field | Holds |
| --- | --- |
| `frame` | Where x, y and z are zero. Feet, y up |
| `sources`, `assumptions` | The drawings used, and what was estimated |
| `compartments` | Spaces that can hold water: closed solids and the share that water can fill |
| `openings` | Hatches, doors and vents where water can get in |
| `corners` | Points to report heights for |
| `floating` | Center of gravity and water weight. Leave it out for a structure that stands on the ground |

`between()` makes a solid from a bottom and a top. The barge (`src/focus/bargeFloat.ts`) is the first example.

## The engine (`src/structure/buoyancy.ts`)

`floater(structure)` gives the dry weight and `settle(open)`. Pass the ids of the compartments open to the sea and it returns the water surface in the structure's frame, or nothing when the structure would sink or roll over.

- Pass a second structure and the chains between them. A slack chain does nothing, and a taut one shares load. `settle` then also gives the pull of each chain. Only the up-and-down part of a pull counts, because something else, such as spacer piles, must hold the two apart.
- It cuts the exact shape at the water surface, so any closed shape works: a barge, a float, a pontoon or a boat hull.
- The dry weight comes from the depth at which the structure floats level.
- It rejects a balance that a small push would upset.
- It gives the final position. It doesn't show how fast water comes in, or waves, current, moorings and pile friction.

Only floating structures flood today. A building or fixed pier needs water depth inside at a given sea level, which is not built.

Run `npm run verify:structure`. It checks volumes, trim and sinking against box shapes worked out by hand.
