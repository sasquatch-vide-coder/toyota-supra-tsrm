// Takes the tailpipes out of the garage's aftermarket parts, for the car that is driven: <car>-pipes.glb.
// node pipes.cjs <folder of the models> [mk2|mk3|mk4 ...]
const fs = require("fs"), path = require("path");
const [, , dir, ...cars] = process.argv;
const WANTED = /^exhaust=\d$/; // the ones that go on whichever engine is in the car
const pad = (n) => (4 - (n % 4)) % 4;

for (const car of cars.length ? cars : ["mk2", "mk3", "mk4"]) {
  const file = fs.readFileSync(path.join(dir, car + "-tuned.glb"));
  const length = file.readUInt32LE(12);
  const from = JSON.parse(file.subarray(20, 20 + length)), bin = file.subarray(28 + length);
  const to = { ...from, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [] };
  const chunks = [];
  let packed = 0, raw = 0;
  /** Copies whatever stands at an index of a list once, and says where it went. */
  const moved = {};
  function move(list, index, change = (item) => item) {
    const at = ((moved[list] ??= {})[index] ??= -1);
    if (at >= 0) return at;
    const item = change(structuredClone(from[list][index]));
    return (moved[list][index] = to[list].push(item) - 1);
  }
  // The data stays compressed as it is.
  const view = (index) => move("bufferViews", index, (item) => {
    const packing = item.extensions.EXT_meshopt_compression;
    const start = packing.byteOffset ?? 0;
    chunks.push(bin.subarray(start, start + packing.byteLength), Buffer.alloc(pad(packing.byteLength)));
    packing.byteOffset = packed;
    packed += packing.byteLength + pad(packing.byteLength);
    item.byteOffset = raw;
    raw += item.byteLength + pad(item.byteLength);
    return item;
  });
  const accessor = (index) => move("accessors", index, (item) => ({ ...item, bufferView: view(item.bufferView) }));
  const mesh = (index) => move("meshes", index, (item) => {
    for (const part of item.primitives) {
      for (const name in part.attributes) part.attributes[name] = accessor(part.attributes[name]);
      part.indices = accessor(part.indices);
      part.material = move("materials", part.material);
    }
    return item;
  });
  function node(index) {
    const item = structuredClone(from.nodes[index]);
    if (item.mesh !== undefined) item.mesh = mesh(item.mesh);
    if (item.children) item.children = item.children.map(node);
    return to.nodes.push(item) - 1;
  }
  to.scenes[0].nodes = from.scenes[0].nodes.filter((index) => WANTED.test(from.nodes[index].name)).map(node);
  if (!to.scenes[0].nodes.length) throw new Error(car + " has no tailpipes");
  to.buffers = from.buffers.map((buffer, i) => ({ ...buffer, byteLength: i ? raw : packed }));

  let json = Buffer.from(JSON.stringify(to));
  json = Buffer.concat([json, Buffer.alloc(pad(json.length), " ")]);
  const head = Buffer.alloc(20), next = Buffer.alloc(8);
  [0x46546c67, 2, 28 + json.length + packed, json.length, 0x4e4f534a].forEach((v, i) => head.writeUInt32LE(v, i * 4));
  [packed, 0x004e4942].forEach((v, i) => next.writeUInt32LE(v, i * 4));
  const out = path.join(dir, car + "-pipes.glb");
  fs.writeFileSync(out, Buffer.concat([head, json, next, ...chunks]));
  console.log(path.basename(out), (fs.statSync(out).size / 1024).toFixed(0) + " KB", to.scenes[0].nodes.map((i) => to.nodes[i].name).join(", "));
}
