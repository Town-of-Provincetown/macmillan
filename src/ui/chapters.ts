// Town coordinates, feet NAVD88. Camera and aim are separate so the ferry
// approach stays low over open water and clears roofs before crossing town.
type Point = [number, number, number];
interface Chapter {
  name: string;
  caption: string;
  eye: Point;
  aim: Point;
  duration: number;
  hoursBeforeSunset: number;
  layers: string[];
}

export const chapters: Chapter[] = [
  {
    name: "Long Point", duration: 8, hoursBeforeSunset: .68,
    eye: [6060, 126, 6390], aim: [4358, 31, 6436],
    caption: "Long Point Light marks the tip of Cape Cod. Turn into Provincetown Harbor.",
    layers: ["landmarks", "shore", "vesselTraffic"],
  },
  {
    name: "The crossing", duration: 12, hoursBeforeSunset: .60,
    eye: [2530, 79, 3250], aim: [790, 35, 570],
    caption: "Across the harbor, the ferry heads for MacMillan Pier.",
    layers: ["vesselTraffic", "pierDeck"],
  },
  {
    name: "MacMillan Pier", duration: 9, hoursBeforeSunset: .52,
    eye: [1050, 116, 1050], aim: [742, 23, 515],
    caption: "At the T-Head, look for the floating ferry landing beside the fixed pier.",
    layers: ["pierDeck", "buildings", "ferry"],
  },
  {
    name: "Commercial Street", duration: 9, hoursBeforeSunset: .45,
    eye: [340, 330, 410], aim: [-290, 40, -110],
    caption: "Follow the pier ashore to the shops and wharves of Commercial Street.",
    layers: ["townBuildings", "roads"],
  },
  {
    name: "High Pole Hill", duration: 7, hoursBeforeSunset: .38,
    eye: [-403, 555, 215], aim: [-1190, 190, -432],
    caption: "Pilgrim Monument rises above town. Explore the waterfront or search for Ryder Street.",
    layers: ["landmarks", "townBuildings"],
  },
];
