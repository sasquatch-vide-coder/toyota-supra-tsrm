// What stands round the track: walls, buildings, bridges, water, and what is painted along the edges of the road.

/** Metres from the start line. Read off the photographs, as are the curbs' colours. */
const CURBS = [
  // side (1 is left), from, to, kind
  [1, 47, 355, "green"], [-1, 283, 320, "red"], [-1, 402, 506, "green"],
  [1, 433, 466, "red"], [1, 446, 452, "yellow"], [1, 510, 537, "red"], [1, 523, 529, "yellow"],
  [-1, 603, 621, "red"], [1, 676, 730, "red"], [-1, 776, 808, "red"], [-1, 787, 794, "yellow"],
  [1, 858, 985, "red"], [-1, 1040, 1068, "red"], [-1, 1052, 1058, "yellow"], [1, 1155, 1187, "red"],
  [-1, 1236, 1470, "red"], [1, 1508, 1558, "red"], [1, 1530, 1537, "yellow"], [-1, 1640, 1905, "red"],
  [1, 1937, 1953, "red"], [1, 1942, 1948, "yellow"], [-1, 1980, 2060, "red"], [-1, 1969, 2064, "green"],
  [1, 2239, 2287, "red"], [1, 2227, 2301, "green"], [-1, 2365, 2400, "red"], [-1, 2348, 2532, "green"],
  [1, 2450, 2469, "red"], [1, 2437, 2483, "green"], [-1, 2484, 2520, "red"], [-1, 2502, 2508, "yellow"],
  [-1, 2622, 2678, "red"], [1, 2668, 2773, "green"], [1, 2743, 2753, "red"], [1, 2744, 2751, "yellow"],
  [1, 2900, 2928, "red"], [-1, 2968, 3010, "red"], [-1, 2986, 2992, "yellow"], [-1, 3163, 3250, "red"],
  [1, 3262, 3285, "red"], [1, 3266, 3273, "yellow"], [-1, 3296, 3368, "red"], [-1, 3296, 3398, "green"],
];
const CORNERS = [
  // number, name, and where it begins, turns in tightest and ends
  ["1", "", 60, 130, 230], ["2", "Andretti Hairpin", 395, 490, 580], ["3", "", 740, 792, 840], ["4", "", 1010, 1054, 1110],
  ["5", "", 1475, 1534, 1590], ["6", "", 1905, 1945, 1990], ["7", "Rahal Straight", 2290, 2360, 2410], ["8", "The Corkscrew", 2425, 2460, 2483],
  ["8A", "The Corkscrew", 2483, 2508, 2560], ["9", "Rainey Curve", 2610, 2740, 2790], ["10", "", 2930, 2989, 3040], ["11", "", 3225, 3271, 3310],
];
/** Boards that count down to the corners, 3 to 1. */
const BRAKING = [[2, 285], [3, 640], [4, 900], [5, 1345], [6, 1800], [8, 2300], [10, 2850], [11, 3110]];

// The walls between the road and the pits, by their numbers on the map, which has them this far beside where the
// photographs show them, metres.
const PIT_WALLS = ["640173929", "640173930", "640173931", "640173932"], ASIDE = [-0.5, 0.75];
const lineOf = ({ id, line }) => (PIT_WALLS.includes(id) ? line.map(([x, z]) => [x + ASIDE[0], z + ASIDE[1]]) : line);
const pitWalls = ({ ways }) => ways.filter(({ id }) => PIT_WALLS.includes(id)).map(lineOf);

const area = (line) => line.reduce((sum, [ax, az], i) => {
  const [bx, bz] = line[(i + 1) % line.length];
  return sum + (ax * bz - bx * az) / 2;
}, 0);
const round = (line) => line.map((p) => p.map((v) => Math.round(v * 100) / 100));

function scenery({ ways }) {
  const near = ({ line }) => line.length > 1 && line.every(([x, z]) => Math.abs(x) < 1000 && Math.abs(z) < 1000);
  const closed = (way) => way.refs[0] === way.refs[way.refs.length - 1];
  const buildings = [], walls = [], bridges = [], water = [], roads = [];
  for (const way of ways.filter(near)) {
    const { tags, id } = way, line = round(lineOf(way));
    if (tags.building || tags.man_made === "storage_tank") {
      const size = Math.abs(area(line)), kind = tags.name === "Tower" ? "tower" : tags.building === "grandstand" ? "stand" : tags.building === "garage" ? "garages" : tags.man_made ? "tank" : size < 25 ? "post" : tags.amenity === "toilets" ? "hut" : size > 380 ? "hall" : "house";
      const high = { tower: 17, stand: 6.5, garages: 7.2, tank: 8, post: 3.2, hut: 3.4, hall: 6.5, house: 4.6 }[kind];
      buildings.push({ id: +id, kind, high, line: line.slice(0, -1), ...(tags.name && { name: tags.name }) });
    } else if (tags.barrier === "wall") walls.push({ kind: tags.area === "yes" || closed(way) ? "tires" : "wall", line });
    else if (tags.bridge) bridges.push({ kind: tags.highway === "footway" ? "foot" : tags.name ? "road" : "service", line });
    else if (tags.natural === "water") water.push({ line: line.slice(0, -1) });
    else if (tags.highway && !["raceway", "footway", "path"].includes(tags.highway)) roads.push({ kind: tags.highway, line });
  }
  return { buildings, walls, bridges, water, roads, curbs: CURBS, corners: CORNERS, braking: BRAKING };
}
module.exports = { scenery, pitWalls, CURBS };
