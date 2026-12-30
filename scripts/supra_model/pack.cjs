// Thins the baked car where nobody can tell, quantises it and writes one
// meshopt-compressed GLB plus its two textures.
// node pack.cjs <work dir> <atlas.png> <output dir> [mk2|mk3|mk4]     (needs `npm i meshoptimizer`)
const fs = require("fs"), path = require("path");
const sharp = require(path.join(__dirname, "../../website/node_modules/sharp"));
const [, , work, atlas, dest, car = "mk2"] = process.argv;

// Largest deviation in metres; bent normals and light steps count against it as well.
const LOOSE = { void: 0.0006, under: 0.0015, carpet: 0.0012, headliner: 0.0008, pillar: 0.0007, insert: 0.0006, leather: 0.00035, reflector: 0.001, amberback: 0.001, redback: 0.001, windshield: 0.0006, glass: 0.0006 };
const ROOM = car === "garage"; // never seen from as near as a car
const TIGHT = ROOM ? 0.0016 : 0.0004;
const FINE = { tire: 0.00025, machined: 0.00015, alloy: 0.0002, paint: 0.0003, flare: 0.00015, groove: 0.00015, chrome: 0.00012, emblem: 0.00012, steel: 0.00015 };
const WHOLE = ["amber", "redlens"];
// Seen close up in low sun: a bend or a shade line must keep its width.
const NEAR = { mk2: [-0.72, 0.8, 1.9, 0.72, 1.05, 2.3], mk3: [-0.72, 0.86, 1.9, 0.72, 1.05, 2.3], mk4: [-0.7, 0.93, 1.6, 0.7, 1.25, 2.2] }[car.split("-")[0]]; // the wing: long shallow curves right in front of the chase camera
const CRISP = { paint: [0.96, 0.08], chrome: [0.96, 0.08], emblem: [0.96, 0.08], steel: [0.96, 0.08], flare: [0.96, 0.08], machined: [0.96, 0.08], dash: [0.96, 0.08], trim: [0.88, 0.16], gloss: [0.88, 0.16], hard: [0.85, 0.2] };

(async () => {
  const { MeshoptEncoder: enc, MeshoptSimplifier: simp } = await import(process.env.MESHOPT || "meshoptimizer");
  await enc.ready;
  await simp.ready;
  const info = JSON.parse(fs.readFileSync(path.join(work, car + ".json")));
  const bin = fs.readFileSync(path.join(work, car + ".bin"));
  const get = ([at, n, kind]) => {
    const b = bin.buffer.slice(bin.byteOffset + at, bin.byteOffset + at + n * 4);
    return kind === "f4" ? new Float32Array(b) : new Uint32Array(b);
  };
  const gltf = {
    asset: { version: "2.0", generator: "TSRM supra_model" },
    extensionsUsed: ["KHR_mesh_quantization", "EXT_meshopt_compression"],
    extensionsRequired: ["KHR_mesh_quantization", "EXT_meshopt_compression"],
    scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [],
  };
  const chunks = [];
  let packed = 0, raw = 0, before = 0, after = 0;
  function view(data, count, stride, mode, filter, target) {
    // attributes and indices are stored compressed; the uncompressed view only reserves offsets
    const c = enc.encodeGltfBuffer(data, count, stride, mode);
    const ext = { buffer: 0, byteOffset: packed, byteLength: c.length, byteStride: stride, count, mode };
    if (filter) ext.filter = filter;
    chunks.push(Buffer.from(c));
    packed += c.length;
    const pad = (4 - (packed % 4)) % 4;
    if (pad) chunks.push(Buffer.alloc(pad)), (packed += pad);
    const v = { buffer: 1, byteOffset: raw, byteLength: count * stride, target, extensions: { EXT_meshopt_compression: ext } };
    if (mode === "ATTRIBUTES") v.byteStride = stride;
    raw += count * stride + ((4 - ((count * stride) % 4)) % 4);
    gltf.bufferViews.push(v);
    return gltf.bufferViews.length - 1;
  }
  const accessor = (a) => gltf.accessors.push(a) - 1;
  const names = [...new Set(info.parts.map((p) => p.node))];
  const parents = {};
  for (const n of names) {
    const matrix = info.nodes[n];
    gltf.nodes.push({ name: n, children: [], ...(matrix && matrix.some((v, i) => v !== (i % 5 ? 0 : 1)) ? { matrix } : {}), ...(info.extras?.[n] && { extras: info.extras[n] }) });
    parents[n] = gltf.nodes[gltf.nodes.length - 1];
    gltf.scenes[0].nodes.push(gltf.nodes.length - 1);
  }
  const tally = {};
  let locked = 0;
  for (const p of info.parts) {
    let pos = get(p.position), nrm = get(p.normal), light = get(p.light), idx = get(p.index), uv = p.uv && get(p.uv);
    let n = p.count;
    const tris = idx.length / 3;
    before += tris;
    const L = new Float32Array(n * 4);
    for (let i = 0; i < n * 4; i++) L[i] = i % 4 === 3 ? Math.min(1, light[i]) : Math.sqrt(Math.min(1, Math.max(0, light[i])));
    if (!process.env.RAW && !uv && tris > 60 && p.node !== "steering" && !WHOLE.includes(p.material)) {
      const at = new Float32Array(n * 5);
      for (let i = 0; i < n; i++) {
        at.set(nrm.subarray(i * 3, i * 3 + 3), i * 5);
        at[i * 5 + 3] = (L[i * 4] + L[i * 4 + 1] + L[i * 4 + 2]) / 3;
        at[i * 5 + 4] = L[i * 4 + 3];
        if (p.material === "paint" && [0, 1, 2].every((j) => pos[i * 3 + j] > NEAR[j] && pos[i * 3 + j] < NEAR[j + 3])) for (let j = 0; j < 5; j++) at[i * 5 + j] *= 30;
      }
      // Panels that share an edge must share its points to the last bit, or thinning would part them.
      for (let i = 0; i < pos.length; i++) pos[i] = Math.round(pos[i] * 65536) / 65536;
      const err = ROOM ? TIGHT : FINE[p.material] || LOOSE[p.material] || TIGHT;
      const shiny = ["paint", "gloss", "flare", "chrome", "emblem", "machined", "trim"].includes(p.material);
      const w = err / (ROOM ? 0.14 : shiny ? 0.045 : 0.09), l = err / (ROOM ? 0.035 : 0.008);
      // Collapsing across a rounded edge or into a gap would smear it over a whole panel.
      const lock = new Uint8Array(n);
      const [bent, step] = (!ROOM && CRISP[p.material]) || [];
      if (bent)
        for (let t = 0; t < idx.length; t++) {
          const a = idx[t], b = idx[t % 3 === 2 ? t - 2 : t + 1];
          const bend = nrm[a * 3] * nrm[b * 3] + nrm[a * 3 + 1] * nrm[b * 3 + 1] + nrm[a * 3 + 2] * nrm[b * 3 + 2];
          if (bend < bent || Math.abs(at[a * 5 + 3] - at[b * 5 + 3]) > step) lock[a] = lock[b] = 1;
        }
      locked += lock.reduce((s, v) => s + v, 0);
      idx = simp.simplifyWithAttributes(idx, pos, 3, at, 5, [w, w, w, l, l * 0.5], lock, 0, err, ["ErrorAbsolute"])[0];
    }
    if (!idx.length) continue;
    const [remap, unique] = enc.reorderMesh(idx, true, true);
    const move = (src, w, C = Float32Array) => {
      const out = new C(unique * w);
      for (let i = 0; i < n; i++) if (remap[i] !== 0xffffffff) for (let j = 0; j < w; j++) out[remap[i] * w + j] = src[i * w + j];
      return out;
    };
    pos = move(pos, 3); nrm = move(nrm, 3);
    const lit = move(L, 4);
    if (uv) uv = move(uv, 2);
    n = unique;
    after += idx.length / 3;
    tally[p.node + "/" + p.material] = [tris, idx.length / 3];
    // positions: 16-bit in a cube around the part
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < n * 3; i++) (lo[i % 3] = Math.min(lo[i % 3], pos[i])), (hi[i % 3] = Math.max(hi[i % 3], pos[i]));
    const mid = lo.map((v, i) => (v + hi[i]) / 2), half = Math.max(...lo.map((v, i) => (hi[i] - v) / 2), 1e-4);
    const q = new Int16Array(n * 4), qlo = [32767, 32767, 32767], qhi = [-32767, -32767, -32767];
    for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) {
      const v = Math.round(((pos[i * 3 + j] - mid[j]) / half) * 32767);
      q[i * 4 + j] = v; qlo[j] = Math.min(qlo[j], v); qhi[j] = Math.max(qhi[j], v);
    }
    const n4 = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) n4.set(nrm.subarray(i * 3, i * 3 + 3), i * 4);
    const c = new Uint8Array(n * 4);
    for (let i = 0; i < n * 4; i++) c[i] = Math.round(Math.min(1, Math.max(0, lit[i])) * 255);
    const prim = { attributes: {} };
    prim.attributes.POSITION = accessor({ bufferView: view(new Uint8Array(q.buffer), n, 8, "ATTRIBUTES", null, 34962), componentType: 5122, normalized: true, count: n, type: "VEC3", min: qlo, max: qhi });
    prim.attributes.NORMAL = accessor({ bufferView: view(enc.encodeFilterOct(n4, n, 8, 12), n, 8, "ATTRIBUTES", "OCTAHEDRAL", 34962), componentType: 5122, normalized: true, count: n, type: "VEC3" });
    prim.attributes.COLOR_0 = accessor({ bufferView: view(c, n, 4, "ATTRIBUTES", null, 34962), componentType: 5121, normalized: true, count: n, type: "VEC4" });
    if (uv) {
      const t = new Uint16Array(n * 2);
      for (let i = 0; i < n; i++) (t[i * 2] = Math.round(Math.min(1, Math.max(0, uv[i * 2])) * 65535)), (t[i * 2 + 1] = Math.round(Math.min(1, Math.max(0, 1 - uv[i * 2 + 1])) * 65535));
      prim.attributes.TEXCOORD_0 = accessor({ bufferView: view(new Uint8Array(t.buffer), n, 4, "ATTRIBUTES", null, 34962), componentType: 5123, normalized: true, count: n, type: "VEC2" });
    }
    const wide = n > 65535, ix = wide ? idx : Uint16Array.from(idx);
    prim.indices = accessor({ bufferView: view(new Uint8Array(ix.buffer, ix.byteOffset, ix.byteLength), idx.length, wide ? 4 : 2, "TRIANGLES", null, 34963), componentType: wide ? 5125 : 5123, count: idx.length, type: "SCALAR" });
    let m = gltf.materials.findIndex((x) => x.name === p.material);
    if (m < 0) m = gltf.materials.push({ name: p.material, ...(info.colors && { pbrMetallicRoughness: { baseColorFactor: [...info.colors[p.material], 1] } }) }) - 1;
    prim.material = m;
    gltf.meshes.push({ name: p.material, primitives: [prim] });
    gltf.nodes.push({ name: p.node + "_" + p.material, mesh: gltf.meshes.length - 1, translation: mid, scale: [half, half, half] });
    parents[p.node].children.push(gltf.nodes.length - 1);
  }
  gltf.buffers = [{ byteLength: packed }, { byteLength: raw, extensions: { EXT_meshopt_compression: { fallback: true } } }];
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]);
  const body = Buffer.concat(chunks);
  const u32 = (...v) => Buffer.from(new Uint32Array(v).buffer);
  const glb = Buffer.concat([u32(0x46546c67, 2, 28 + json.length + body.length), u32(json.length, 0x4e4f534a), json, u32(body.length, 0x004e4942), body]);
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, car + ".glb"), glb);
  if (info.shadow) {
  // road shadow: red channel average is enough, the tint of open shade is kept
  const npy = fs.readFileSync(path.join(work, car + "-shade.npy"));
  const head = 10 + npy.readUInt16LE(8);
  const f = new Float32Array(npy.buffer.slice(npy.byteOffset + head, npy.byteOffset + npy.length));
  const { w, h } = info.shadow, px = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const edge = Math.min(1, Math.min(x, w - 1 - x, y, h - 1 - y) / 26);
    for (let k = 0; k < 3; k++) {
      const v = Math.min(1, f[(y * w + x) * 3 + k]);
      px[(y * w + x) * 3 + k] = Math.round(255 * Math.sqrt(1 - (1 - v) * edge));
    }
  }
  await sharp(px, { raw: { width: w, height: h, channels: 3 } }).blur(0.8).webp({ quality: 88 }).toFile(path.join(dest, car + "-shade.webp"));
  }
  if (info.light) {
    // the light on the floor and the walls: its square root at two thirds, dithered so that slow falls do not band
    const npy = fs.readFileSync(path.join(work, car + "-light.npy"));
    const head = 10 + npy.readUInt16LE(8);
    const f = new Float32Array(npy.buffer.slice(npy.byteOffset + head, npy.byteOffset + npy.length));
    const { w, h } = info.light, px = Buffer.alloc(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      const dither = ((52.9829189 * ((0.06711056 * (i % w) + 0.00583715 * Math.floor(i / w)) % 1)) % 1) - 0.5;
      for (let k = 0; k < 3; k++) px[i * 3 + k] = Math.min(255, Math.max(0, Math.round(255 * Math.sqrt(Math.max(0, f[i * 3 + k]) / 2.25) + dither * 0.9)));
    }
    await sharp(px, { raw: { width: w, height: h, channels: 3 } }).webp({ quality: 93, smartSubsample: true }).toFile(path.join(dest, car + "-light.webp"));
  }
  if (atlas !== "-") await sharp(atlas).webp({ quality: 90, smartSubsample: true }).toFile(path.join(dest, car + "-panel.webp"));
  const size = (n) => (fs.statSync(path.join(dest, n)).size / 1024).toFixed(0) + " kB";
  const by = {};
  for (const [k, [a, b]] of Object.entries(tally)) { const n = k.split("/")[0]; by[n] = by[n] || [0, 0]; by[n][0] += a; by[n][1] += b; }
  console.log("triangles", before, "->", after, "locked", locked, JSON.stringify(by));
  console.log(Object.entries(tally).sort((a, b) => b[1][1] - a[1][1]).slice(0, 14).map(([k, v]) => k + " " + v.join(">")).join("  "));
  console.log([".glb", ...(info.light ? ["-light.webp"] : []), ...(info.shadow ? ["-shade.webp"] : []), ...(atlas !== "-" ? ["-panel.webp"] : [])].map((n) => car + n + " " + size(car + n)).join("  "));
})();
