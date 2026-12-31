// The lap: where the road runs, how wide it is, how it rises and falls, its curbs and its worn-in line.
// The map gives the rough middle; the photographs show the painted edges, and the survey the surface.
const { map, heights, toGame } = require("./sources.cjs");
const { pitWalls } = require("./scenery.cjs");

const wrap = (i, n) => ((i % n) + n) % n;
/** Averages a closed row of numbers over a bell of so many steps. */
function smooth(row, sigma) {
  const reach = Math.ceil(sigma * 3), bell = [];
  for (let k = -reach; k <= reach; k++) bell.push(Math.exp((-k * k) / (2 * sigma * sigma)));
  const all = bell.reduce((a, b) => a + b);
  return row.map((_, i) => bell.reduce((sum, w, k) => sum + w * row[wrap(i + k - reach, row.length)], 0) / all);
}
const smoothLine = (line, sigma) => {
  const [x, z] = [0, 1].map((k) => smooth(line.map((p) => p[k]), sigma));
  return x.map((v, i) => [v, z[i]]);
};
/** A closed line through these points, evenly divided. */
function even(points, step) {
  const dense = [], n = points.length;
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [-1, 0, 1, 2].map((k) => points[wrap(i + k, n)]);
    const t = [0];
    for (const [p, q] of [[a, b], [b, c], [c, d]]) t.push(t[t.length - 1] + Math.sqrt(Math.max(1e-6, Math.hypot(q[0] - p[0], q[1] - p[1]))));
    const many = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 0.25));
    for (let k = 0; k < many; k++) {
      const s = t[1] + ((t[2] - t[1]) * k) / many;
      const mix = (p, q, from, to) => p.map((v, j) => ((to - s) * v + (s - from) * q[j]) / (to - from));
      const [p1, p2, p3] = [mix(a, b, t[0], t[1]), mix(b, c, t[1], t[2]), mix(c, d, t[2], t[3])];
      dense.push(mix(mix(p1, p2, t[0], t[2]), mix(p2, p3, t[1], t[3]), t[1], t[2]));
    }
  }
  const along = [0];
  for (let i = 0; i < dense.length; i++) {
    const [p, q] = [dense[i], dense[(i + 1) % dense.length]];
    along.push(along[i] + Math.hypot(q[0] - p[0], q[1] - p[1]));
  }
  const total = along[dense.length], count = Math.round(total / step), out = [];
  for (let k = 0, j = 0; k < count; k++) {
    const s = (k * total) / count;
    while (along[j + 1] < s) j++;
    const u = (s - along[j]) / (along[j + 1] - along[j]), [p, q] = [dense[j], dense[(j + 1) % dense.length]];
    out.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]);
  }
  return Object.assign(out, { total });
}
/** Which way a closed line runs at each point, and what lies to its left. */
const ways = (line, reach = 1) =>
  line.map((_, i) => {
    const [a, b] = [line[wrap(i - reach, line.length)], line[wrap(i + reach, line.length)]];
    const size = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [tx, tz] = [(b[0] - a[0]) / size, (b[1] - a[1]) / size];
    return { tx, tz, lx: tz, lz: -tx }; // forward is -z and left is -x, so left of (tx, tz) is (tz, -tx)
  });

/** The mapped lap from the start line on, a point a metre. */
function mapped({ nodes, ways: roads }) {
  const race = roads.filter(({ tags }) => tags.highway === "raceway" && tags.name !== "Pit Lane");
  const points = [];
  let piece = race.find(({ id }) => id === "10464852");
  for (let k = 0; k < race.length && piece; k++) {
    points.push(...piece.line.slice(0, -1));
    const end = piece.refs[piece.refs.length - 1];
    piece = race.find(({ refs }) => refs[0] === end);
  }
  const start = [...nodes.values()].find(({ tags }) => tags.description === "Start/Finish").at;
  return from(even(points, 1), start);
}
/** The same closed line, beginning at the point nearest to a place. */
function from(line, [x, z]) {
  const far = line.map((p) => Math.hypot(p[0] - x, p[1] - z));
  const first = far.indexOf(Math.min(...far));
  return Object.assign([...line.slice(first), ...line.slice(0, first)], { total: line.total });
}

const PIXEL = 0.25, WIDE = 240, ROW = 0.5; // the road laid out straight: metres to a pixel, pixels across and metres to a row
/** The photographs along a line, straightened: left of the road is on the left. */
function straighten(line, photo) {
  const way = ways(line, 3), rows = line.length / ROW, out = new Float32Array(rows * WIDE * 3);
  for (let y = 0; y < rows; y++) {
    const i = Math.floor(y * ROW), more = y * ROW - i, { tx, tz, lx, lz } = way[i];
    for (let k = 0; k < WIDE; k++) {
      const left = (WIDE / 2 - k - 0.5) * PIXEL;
      out.set(photo(line[i][0] + tx * more + lx * left, line[i][1] + tz * more + lz * left), (y * WIDE + k) * 3);
    }
  }
  return { rows, data: out };
}

/** Finds the painted lines at both edges: the best path down the picture, for each side. */
function edges({ rows, data }) {
  const light = new Float32Array(rows * WIDE), tan = new Float32Array(rows * WIDE), teal = new Float32Array(rows * WIDE);
  for (let i = 0; i < light.length; i++) {
    const [r, g, b] = data.subarray(i * 3, i * 3 + 3);
    light[i] = (r + g + b) / 3;
    tan[i] = Math.max(-10, Math.min(45, r - b));
    teal[i] = Math.max(0, Math.min(40, Math.min(g, b) - r - 12));
  }
  const along = (field) => {
    const out = new Float32Array(field.length);
    for (let y = 0; y < rows; y++) for (let k = 0; k < WIDE; k++) for (let h = -3; h <= 3; h++) out[y * WIDE + k] += field[wrap(y + h, rows) * WIDE + k] / 7;
    return out;
  };
  const [lights, tans, teals] = [light, tan, teal].map(along);
  const at = (field, y, k) => field[y * WIDE + Math.max(0, Math.min(WIDE - 1, k))];
  const mean = (field, y, a, b) => {
    let sum = 0;
    const [lo, hi] = a < b ? [a, b] : [b, a];
    for (let k = lo; k <= hi; k++) sum += at(field, y, k);
    return sum / (hi - lo + 1);
  };
  return [-1, 1].map((side) => {
    const first = side < 0 ? WIDE / 2 - 46 : WIDE / 2 + 12, n = 35;
    const cost = new Float32Array(n * rows);
    for (let y = 0; y < rows; y++)
      for (let k = 0; k < n; k++) {
        const x = first + k;
        const line = Math.max(at(lights, y, x - 1), at(lights, y, x), at(lights, y, x + 1)) - mean(lights, y, x - side * 3, x - side * 9);
        const [inside, outside] = [mean(tans, y, x - side * 2, x - side * 9), mean(tans, y, x + side * 3, x + side * 8)];
        const uneven = Math.abs(at(lights, y, x - side * 3) - at(lights, y, x - side * 9));
        const off = ((x + 0.5 - WIDE / 2) * PIXEL) * side - 6.2;
        // Green runoff belongs outside the line.
        const green = mean(teals, y, x - side, x - side * 9) * 9 - Math.min(12, mean(teals, y, x + side, x + side * 6) * 1.2);
        cost[y * n + k] = Math.max(0, inside - 14) * 1.5 + uneven * 0.15 + off * off * 0.35 + green - Math.max(0, Math.min(40, line)) - 0.9 * Math.max(-10, Math.min(20, outside - inside));
      }
    // Twice round, so that both ends meet.
    const back = new Int8Array(rows * 2 * n);
    let now = new Float32Array(n);
    for (let y = 0; y < rows * 2; y++) {
      const next = new Float32Array(n);
      for (let k = 0; k < n; k++) {
        let best = Infinity;
        for (const d of [-1, 0, 1]) if (k + d >= 0 && k + d < n && now[k + d] + Math.abs(d) * 7 < best) [best, back[y * n + k]] = [now[k + d] + Math.abs(d) * 7, d];
        next[k] = best + cost[(y % rows) * n + k];
      }
      now = next;
    }
    let k = now.indexOf(Math.min(...now));
    const path = new Array(rows);
    for (let y = rows * 2 - 1; y >= 0; y--) {
      if (y >= rows / 2 && y < rows * 1.5) path[y % rows] = (WIDE / 2 - (first + k) - 0.5) * PIXEL;
      k += back[y * n + k];
    }
    return path;
  });
}

const STEP = 2; // metres between the stations of the finished lap
const ACROSS = 7; // heights from the right edge to the left one
const LANES = 32; // of the worn-in picture, from edge to edge

function lap(photo) {
  const ground = heights();
  const rough = mapped(map());
  const strip = straighten(rough, photo);
  const way = ways(rough, 3);
  const found = edges(strip); // rows of half a metre
  // Along the pits the road ends at a wall, which hides its edge from the photographs.
  const walls = pitWalls(map()).flatMap((line) => line.slice(1).flatMap((to, i) => Array.from({ length: 12 }, (_, k) => line[i].map((v, c) => v + ((to[c] - v) * k) / 12))));
  rough.forEach((p, i) => {
    const { tx, tz, lx, lz } = way[i];
    for (const [x, z] of walls) {
      if (Math.abs((x - p[0]) * tx + (z - p[1]) * tz) > 7) continue;
      const room = (x - p[0]) * lx + (z - p[1]) * lz - 0.45;
      if (room > 1 && room < 14) for (const row of [2 * i, 2 * i + 1]) found[0][row] = Math.min(found[0][row], room);
    }
  });
  const [left, right] = found.map((path) => smooth(path, 5));
  // Its true middle, and how far it is from there to both edges.
  const place = (off) => rough.map((p, i) => [p[0] + way[i].lx * off[i * 2], p[1] + way[i].lz * off[i * 2]]);
  const sides = [place(left), place(right)];
  const start = rough[0];
  const middle = from(even(smoothLine(rough.map((_, i) => [(sides[0][i][0] + sides[1][i][0]) / 2, (sides[0][i][1] + sides[1][i][1]) / 2]), 5), STEP), start);
  const course = ways(middle);
  const n = middle.length;
  const reach = [1, -1].map((side, s) =>
    smooth(
      middle.map((p, i) => {
        // Where the line across the road meets the painted edge.
        const { tx, tz, lx, lz } = course[i];
        let best = 6;
        let nearest = Infinity;
        const edge = sides[s];
        for (let k = 0; k < edge.length; k++) {
          const [dx, dz] = [edge[k][0] - p[0], edge[k][1] - p[1]];
          const ahead = Math.abs(dx * tx + dz * tz), aside = (dx * lx + dz * lz) * side;
          if (aside > 0 && aside < 14 && ahead < nearest) [nearest, best] = [ahead, aside];
        }
        return best;
      }),
      1.5,
    ),
  );
  // The surface: the survey, averaged along the road, where it varies far more slowly than across.
  const lanes = Array.from({ length: ACROSS }, (_, k) =>
    smooth(
      middle.map((p, i) => {
        const off = -reach[1][i] + ((reach[0][i] + reach[1][i]) * k) / (ACROSS - 1);
        const inwards = off * 0.97; // not onto the curbs
        let sum = 0;
        for (const d of [-0.7, 0, 0.7]) sum += ground.near(p[0] + course[i].lx * (inwards + d * 0.7), p[1] + course[i].lz * (inwards + d * 0.7));
        return sum / 3;
      }),
      1.8,
    ),
  );
  // And across: a gentle curve, without the scatter of the survey.
  const surface = middle.map((_, i) => {
    const u = Array.from({ length: ACROSS }, (_, k) => (2 * k) / (ACROSS - 1) - 1), h = lanes.map((lane) => lane[i]);
    // Least squares for a parabola over evenly spread points.
    const [n0, s2, s4] = [0, 2, 4].map((e) => u.reduce((sum, v) => sum + v ** e, 0));
    const [h0, h1, h2] = [0, 1, 2].map((e) => u.reduce((sum, v, k) => sum + h[k] * v ** e, 0));
    const c = (h2 * n0 - h0 * s2) / (s4 * n0 - s2 * s2), b = h1 / s2, a = (h0 - c * s2) / n0;
    return [a, b, c];
  });
  const [a, b, c] = [0, 1, 2].map((k) => smooth(surface.map((s) => s[k]), k ? 3 : 1.2));
  return { step: middle.total / n, total: middle.total, n, middle, course, left: reach[0], right: reach[1], a, b, c, rough, strip, start: toGame([0, 0]) && start };
}
module.exports = { lap, smooth, smoothLine, even, ways, wrap, straighten, STEP, LANES, PIXEL, WIDE, ROW };
