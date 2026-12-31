// The fast way round: the line that bends least between the edges of the road, a wheel on the flat curbs.
const { smooth, wrap } = require("./lap.cjs");

/** Metres left of the middle at every station. */
function racingLine({ n, step, middle, course, left, right }, curbs) {
  const room = [left, right].map((edge, k) => {
    const row = edge.map((v) => v - 0.95); // half a car, and a little
    for (const [side, from, to, kind] of curbs) {
      if ((side > 0) !== (k === 0) || kind === "green") continue;
      for (let i = Math.ceil(from / step); i * step < to; i++) row[wrap(i, n)] = edge[wrap(i, n)] - (kind === "red" ? 0.45 : 1.1);
    }
    return smooth(row, 2);
  });
  // The lap unrolled, with some of it again at both ends.
  const OVER = 160, m = n + 2 * OVER, at = (k) => wrap(k - OVER, n);
  const lo = Float64Array.from({ length: m }, (_, k) => -room[1][at(k)]), hi = Float64Array.from({ length: m }, (_, k) => room[0][at(k)]);
  const z = new Float64Array(m), u = new Float64Array(m), o = new Float64Array(m);
  const spot = (k) => [0, 1].map((d) => middle[at(k)][d] + z[k] * (d ? course[at(k)].lz : course[at(k)].lx));
  const COEF = [1, -2, 1];
  for (let round = 0; round < 14; round++) {
    // Smallest sum of squared bends. Close to the line there was, that is a quadratic in the offsets, each tied to two on either side.
    const H = Array.from({ length: 3 }, () => new Float64Array(m)), g = new Float64Array(m);
    for (let k = 1; k < m - 1; k++) {
      const [p, q] = [spot(k - 1), spot(k + 1)], long = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const [nx, nz] = [(q[1] - p[1]) / long, (p[0] - q[0]) / long];
      const weight = (2 * step / long) ** 3;
      const c = COEF.map((v, j) => v * (course[at(k - 1 + j)].lx * nx + course[at(k - 1 + j)].lz * nz));
      const base = COEF.reduce((sum, v, j) => sum + v * (middle[at(k - 1 + j)][0] * nx + middle[at(k - 1 + j)][1] * nz), 0);
      for (let i = 0; i < 3; i++) {
        g[k - 1 + i] += weight * c[i] * base;
        for (let j = i; j < 3; j++) H[j - i][k - 1 + i] += weight * c[i] * c[j];
      }
    }
    for (const [rho, times] of round < 12 ? [[2e-3, 500], [3e-4, 900]] : [[3e-4, 4000], [3e-3, 2000]]) {
      // (H + rho) = L D L'
      const d = new Float64Array(m), l1 = new Float64Array(m), l2 = new Float64Array(m), y = new Float64Array(m);
      for (let k = 0; k < m; k++) {
        d[k] = H[0][k] + rho - (k ? l1[k - 1] ** 2 * d[k - 1] : 0) - (k > 1 ? l2[k - 2] ** 2 * d[k - 2] : 0);
        l1[k] = (H[1][k] - (k ? l1[k - 1] * l2[k - 1] * d[k - 1] : 0)) / d[k];
        l2[k] = H[2][k] / d[k];
      }
      u.fill(0);
      for (let t = 0; t < times; t++) {
        for (let k = 0; k < m; k++) y[k] = -g[k] + rho * (z[k] - u[k]) - (k ? l1[k - 1] * y[k - 1] : 0) - (k > 1 ? l2[k - 2] * y[k - 2] : 0);
        for (let k = m - 1; k >= 0; k--) o[k] = y[k] / d[k] - (k < m - 1 ? l1[k] * o[k + 1] : 0) - (k < m - 2 ? l2[k] * o[k + 2] : 0);
        for (let k = 0; k < m; k++) {
          const v = o[k] + u[k];
          z[k] = Math.max(lo[k], Math.min(hi[k], v));
          u[k] = v - z[k];
        }
      }
    }
  }
  return smooth(Array.from(z.subarray(OVER, OVER + n)), 1.5);
}
module.exports = { racingLine };
