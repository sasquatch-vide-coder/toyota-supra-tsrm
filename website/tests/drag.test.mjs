import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { test } from "node:test";
import { build } from "esbuild";

// Load the same TypeScript simulation as the browser, without requiring a DOM or a Next build.
const { outputFiles } = await build({
  stdin: {
    contents: 'export * from "./src/app/drag/simulation"; export { Driver, RIVALS, outcome } from "./src/app/drag/rival"; export { prize, balance, earn, spend } from "./src/app/drag/purse"; export { dyno } from "./src/app/drag/engine"; export { keep as remember } from "./src/app/drag/storage"; export * as UPGRADES from "./src/app/drag/upgrades"; export * as TIRES from "./src/app/drag/tires"; export * as DRESS from "./src/app/drag/dress"; export { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"; export { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js"; export { Box3, Vector3 } from "three"; export { CARS } from "./src/app/drag/cars"; export * as GARAGE from "./src/app/drag/garage/parts"; export * as ONLINE from "./src/app/drag/online"; export { Rooms } from "./src/app/drag/rooms"; export * as COURSE from "./src/app/drag/course"; export * as PHYSICS from "./src/app/drag/physics/vehicle"; export { Pilot, Route } from "./src/app/drag/physics/pilot"; export { bound, collide } from "./src/app/drag/physics/contact"; export { setupOf } from "./src/app/drag/physics/setup"; export { ASPHALT, flat } from "./src/app/drag/physics/ground"; export { controller } from "./src/app/drag/gamepad"; export { makePace } from "./src/app/drag/pace"; export * as LAGUNA from "./src/app/drag/laguna-seca/circuit"; export * as WATCH from "./src/app/drag/laguna-seca/watch"; export { Drive } from "./src/app/drag/laguna-seca/drive"; export { Ace, paceOf } from "./src/app/drag/laguna-seca/ace";',
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: "esm",
});
const { Run, FINISH, MPH, COUNTDOWN, CARS, GARAGE, dyno, prize, balance, earn, Driver, RIVALS, outcome, spend, UPGRADES, TIRES, DRESS, GLTFLoader, MeshoptDecoder, Box3, Vector3, remember, ONLINE, Rooms, COURSE, PHYSICS, Pilot, Route, bound, collide, setupOf, ASPHALT, flat, controller, makePace, LAGUNA, WATCH, Drive, Ace, paceOf } = await import(
  "data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64")
);

// A driver whose foot and track are exactly average, launching just under the limit.
const even = () => 0.5;
const dialed = (car) => car.drive.bite - 100;

// Feathers the gas to keep the engine near an rpm.
function hover(run, seconds, revs) {
  for (let i = 0; i < Math.round(seconds * 240); i++) {
    run.gas = run.rpm < revs;
    run.advance(1 / 240);
  }
}

function launch(car, reaction = 0, revs = dialed(car), chance = even) {
  const run = new Run(car, chance);
  run.act();
  hover(run, COUNTDOWN, revs);
  run.advance(reaction);
  assert.ok(reaction > 0.3 || Math.abs(run.rpm - revs) < 1500);
  run.rpm = revs;
  run.gas = false; // the launch itself puts the gas down
  run.act();
  assert.equal(run.phase, "running");
  run.pilot = new Pilot(COURSE.downTrack(run.side)); // steers straight ahead
  return run;
}

test("the three ambers precede green by half-second intervals", () => {
  const run = new Run(CARS.mk2);
  assert.equal(run.light, -1);
  run.act();
  run.advance(COUNTDOWN - 1.5);
  for (const index of [0, 1, 2]) {
    assert.equal(run.light, index);
    assert.equal(run.phase, "countdown");
    run.advance(0.5);
  }
  assert.equal(run.light, 3);
  assert.equal(run.phase, "green");
  assert.equal(run.distance, 0);
});

test("a false start turns on the red light and cannot become a timed pass", () => {
  const run = new Run(CARS.mk2);
  run.act();
  run.advance(COUNTDOWN - 0.001);
  run.act();
  run.advance(30);
  assert.equal(run.phase, "foul");
  assert.equal(run.light, 4);
  assert.equal(run.elapsed, 0);
  assert.equal(run.distance, 0);
});

function pass(car, fps, reaction, shiftAt) {
  const run = launch(car, reaction);
  for (let i = 0; i < fps * 40 && run.phase === "running"; i++) {
    run.advance(1 / fps);
    if (run.shiftReady && run.rpm > shiftAt) run.act();
  }
  assert.equal(run.phase, "finished");
  return run;
}

for (const car of Object.values(CARS)) {
  test(car.name + ": a missed shift hits the limiter and one shift cannot skip gears", () => {
    const { redline } = car.drive;
    const run = launch(car, 0.3);
    run.act();
    assert.equal(run.gear, 1);
    run.advance(4);
    assert.ok(run.rpm <= redline && run.rpm > redline - 10);
    assert.ok(run.shiftReady);
    run.act();
    assert.equal(run.shiftReady, false);
    assert.equal(run.shiftNote, "Late shift");
    run.act();
    run.advance(0.4);
    assert.equal(run.gear, 2);
    assert.ok(run.rpm < 1.1 * redline * (car.drive.ratios[1] / car.drive.ratios[0]));
  });

  test(car.name + ": ET is independent of reaction, splits cross in order and coasting preserves the slip", () => {
    assert.ok(Math.abs(FINISH - 402.336) < 1e-8);
    const run = pass(car, 60, 0.42, 6100);
    assert.ok(Math.abs(run.reaction - 0.42) < 1e-6);
    // Waiting on the line lets a turbo settle, which may be worth a few thousandths.
    assert.ok(Math.abs(run.elapsed - pass(car, 60, 0, 6100).elapsed) <= 0.03);
    assert.ok(run.sixtyFoot > 0 && run.sixtyFoot < run.eighth && run.eighth < run.elapsed);
    assert.ok(run.distance >= FINISH);
    assert.ok(run.trapSpeed > 80 && run.trapSpeed < run.speed * MPH);
    const { elapsed, trapSpeed } = run;
    run.lift = true;
    run.advance(4);
    assert.ok(run.speed < 15);
    assert.equal(run.elapsed, elapsed);
    assert.equal(run.trapSpeed, trapSpeed);
  });

  test(car.name + ": timed upshifts beat early shifts and results are stable across refresh rates", () => {
    const run = pass(car, 30, 0.2, 6100);
    assert.ok(run.elapsed < pass(car, 30, 0.2, 4200).elapsed);
    assert.ok(Math.abs(run.elapsed - pass(car, 144, 0.2, 6100).elapsed) < 0.04);
    assert.ok(car.drive.shift < car.drive.redline);
  });
}

test("the MK3's turbo makes it quicker than the MK2, close to a stock car's time", () => {
  const [mk2, mk3] = [CARS.mk2, CARS.mk3].map((car) => pass(car, 60, 0.2, 6100));
  assert.ok(mk3.elapsed < mk2.elapsed - 0.5);
  assert.ok(Math.abs(mk3.elapsed - 15.1) < 0.4, "MK3 " + mk3.elapsed);
});

test("the MK4 is the quickest of the three, close to a stock six-speed's time", () => {
  const [mk3, mk4] = [CARS.mk3, CARS.mk4].map((car) => pass(car, 60, 0.2, car.drive.shift + 100));
  assert.ok(mk4.elapsed < mk3.elapsed - 1);
  assert.ok(Math.abs(mk4.elapsed - 13.6) < 0.35 && Math.abs(mk4.trapSpeed - 106) < 3, `MK4 ${mk4.elapsed} at ${mk4.trapSpeed}`);
});

function drive(car, revs, { chance = even, catches = false } = {}) {
  const run = launch(car, 0.25, revs, chance);
  run.shifts = 0;
  for (let i = 0; i < 2400 && run.phase === "running"; i++) {
    run.lift = catches && run.slip > 0 && run.spun > 0.25;
    run.advance(1 / 60);
    if (run.shiftReady && run.rpm > car.drive.shift + 100) run.act(), run.shifts++;
  }
  assert.equal(run.phase, "finished");
  return run;
}

for (const car of Object.values(CARS)) {
  test(car.name + ": launching too low bogs, too high spins, and lifting saves a spin", () => {
    const { bite } = car.drive;
    const good = drive(car, bite - 100),
      low = drive(car, bite - 1000),
      high = drive(car, bite + 500),
      saved = drive(car, bite + 500, { catches: true });
    assert.equal(good.verdict, "hooked up");
    assert.equal(low.verdict, "bogged");
    assert.match(high.verdict, /wheelspin/);
    assert.ok(good.elapsed < low.elapsed - 0.3 && good.elapsed < high.elapsed - 0.4);
    assert.ok(saved.elapsed < high.elapsed - 0.3 && saved.elapsed > good.elapsed + 0.05);
    assert.ok(high.heat > good.heat + 5);
    // Lifting with the tires gripping only costs time.
    const run = launch(car, 0.25);
    run.lift = true;
    run.advance(1);
    const full = launch(car, 0.25);
    full.advance(1);
    assert.ok(run.speed < full.speed);
  });

  test(car.name + ": the same launch rpm does not always give the same launch", () => {
    const { bite } = car.drive;
    const runs = [0.05, 0.3, 0.5, 0.7, 0.95].map((luck) => drive(car, bite, { chance: () => luck }));
    assert.ok(new Set(runs.map((run) => run.elapsed.toFixed(3))).size >= 4);
    assert.ok(runs.some((run) => run.spun > 0.15) && runs.some((run) => run.spun === 0));
    // Well under the limit no foot is clumsy enough to spin the tires.
    assert.equal(drive(car, bite - 400, { chance: () => 0.999 }).spun, 0);
  });
}

test("the gas revs the engine on the line, letting go drops it and the limiter holds it", () => {
  const run = new Run(CARS.mk3, even);
  run.act();
  run.advance(1);
  assert.equal(run.rpm, 850);
  run.gas = true;
  run.advance(0.7);
  const high = run.rpm;
  assert.ok(high > 2500 && high < 3500, "rpm " + high);
  run.gas = false;
  run.advance(0.7);
  assert.ok(run.rpm < high - 700);
  run.advance(5);
  assert.equal(run.rpm, 850);
  run.gas = true;
  run.advance(5);
  assert.equal(run.rpm, CARS.mk3.drive.redline);
  assert.ok(run.vehicle.z === new Run(CARS.mk3).vehicle.z || Math.abs(run.toBeam) < 0.01);
  // Feathering can hold a launch rpm.
  hover(run, 4, 3900);
  assert.ok(Math.abs(run.rpm - 3900) < 150, "rpm " + run.rpm);
});

test("a launch holds full throttle by itself, and lifting mid-run slows the car", () => {
  const run = launch(CARS.mk4, 0.2);
  run.advance(1.8);
  assert.ok(run.throttle > 0.99);
  const { speed } = run;
  run.lift = true;
  run.advance(0.5);
  const coasting = run.speed;
  run.advance(1);
  assert.ok(run.speed < coasting);
  const braked = run.speed;
  run.lift = false;
  run.advance(1.5);
  assert.ok(run.speed > braked + 3 && braked < speed);
});

test("only a win pays, and driving well pays more", () => {
  for (const car of Object.values(CARS)) {
    const good = drive(car, car.drive.bite - 100);
    const spun = drive(car, car.drive.bite + 800);
    const paid = prize(good, true, 400, false),
      less = prize(spun, true, 400, false);
    assert.equal(paid.total, paid.lines.reduce((sum, [, amount]) => sum + amount, 0));
    assert.ok(paid.total >= 650 && paid.total <= 900, car.name + " " + paid.total);
    assert.ok(less.total >= 400 && less.total < paid.total - 100, car.name + " " + less.total);
    assert.equal(prize(good, true, 400, true).total, paid.total + 100);
    assert.ok(good.shifts >= 3 && good.perfect === good.shifts);
    assert.equal(prize(good, false, 400, true).total, 0);
  }
  const foul = new Run(CARS.mk2, even);
  foul.act();
  foul.act();
  assert.equal(foul.phase, "foul");
  assert.equal(outcome(foul, drive(CARS.mk2, 3000)).won, false);
});

const powerOf = (car) => dyno(car.drive).power.hp;
const everything = (id, swap = 0) =>
  UPGRADES.partsFor(id, { swap }).reduce((levels, { slot, level }) => (slot === "swap" ? levels : { ...levels, [slot]: level }), swap ? { swap } : {});
// Each car with each engine that goes in it.
const BUILDS = [["mk2", 0, "mk2"], ["mk2", 1, "mk3"], ["mk2", 2, "mk4"], ["mk3", 0, "mk3"], ["mk3", 2, "mk4"], ["mk4", 0, "mk4"]];

test("every upgrade makes its car quicker, a bigger one more so, and all of them together the most", () => {
  const { partsFor, tuned, potential } = UPGRADES;
  for (const { id } of Object.values(CARS)) assert.equal(tuned(id, {}), CARS[id]);
  for (const [id, swap, engine] of BUILDS) {
    const all = everything(id, swap);
    const stock = CARS[engine].drive;
    const fresh = tuned(id, { swap }).drive;
    const quickest = potential(id, all);
    for (const part of partsFor(id, { swap }).filter(({ slot }) => slot !== "swap")) {
      const before = { swap, ...part.needs, ...(part.level > 1 && { [part.slot]: part.level - 1 }) };
      const gain = potential(id, before) - potential(id, { ...before, [part.slot]: part.level });
      assert.ok(gain > 0.02 && potential(id, before) > quickest + 1, id + " " + part.id + " " + gain);
    }
    const { torque, grip, mass } = tuned(id, all).drive;
    assert.ok(torque.every(([rpm], i) => !i || rpm > torque[i - 1][0]) && torque.at(-1)[0] === stock.redline);
    assert.ok(grip > fresh.grip && mass < fresh.mass);
    const gain = powerOf(tuned(id, all)) / powerOf(CARS[engine]);
    assert.ok(gain > 3 && gain < 5, id + " " + gain);
  }
});

test("a bigger turbo makes more power but wakes later", () => {
  for (const { id } of Object.values(CARS)) {
    const cars = [1, 2, 3].map((turbo) => UPGRADES.tuned(id, { turbo }));
    const early = ({ drive: { torque, lag } }) => dyno({ torque, redline: 2500 }).torque.lbft * (1 - lag);
    for (const i of [1, 2]) {
      assert.ok(powerOf(cars[i]) > powerOf(cars[i - 1]) * 1.1);
      assert.ok(early(cars[i]) < early(cars[i - 1]) && cars[i].drive.spool < cars[i - 1].drive.spool);
    }
  }
});

test("another engine brings its own power, note, gearbox and upgrades, and a newer one is quicker stock or built", () => {
  const { partsFor, tuned, potential, engineOf } = UPGRADES;
  for (const [id, swap, engine] of BUILDS) {
    const car = tuned(id, { swap });
    assert.equal(engineOf(id, { swap }), engine);
    if (!swap) continue;
    assert.equal(car.engine, engine);
    assert.deepEqual(car.specs, [CARS[id].specs[0], ...CARS[engine].specs.slice(1)]);
    assert.equal(powerOf(car), powerOf(CARS[engine]));
    assert.equal(car.drive.redline, CARS[engine].drive.redline);
    const before = swap === 2 && id === "mk2" ? 1 : 0;
    for (const build of [(swap) => ({ swap }), (swap) => everything(id, swap)]) assert.ok(potential(id, build(swap)) < potential(id, build(before)) - 0.1, id + swap);
    // The same shop as for the car the engine came out of.
    const own = (list) => list.filter(({ slot }) => slot === "turbo").map(({ name, price }) => name + price);
    assert.deepEqual(own(partsFor(id, { swap })), own(partsFor(engine)));
  }
  assert.ok(!partsFor("mk4").some(({ slot }) => slot === "swap"));
  assert.equal(engineOf("mk3", { swap: 1 }), "mk3");
});

test("each engine keeps its own parts while the car's parts stay on", () => {
  const { partsFor, buy, fit, shelf, fittedTo } = UPGRADES;
  const part = (id) => partsFor("mk2", fittedTo("mk2", shelf("mk2"))).find((one) => one.id === id);
  earn(200000);
  assert.ok(buy("mk2", part("air1")) && buy("mk2", part("tires1")) && buy("mk2", part("swap2")));
  assert.deepEqual(fittedTo("mk2", shelf("mk2")), { swap: 2, tires: 1 });
  assert.equal(buy("mk2", part("ic1")), true); // the 2JZ has turbos already
  assert.ok(buy("mk2", part("exhaust1")) && buy("mk2", part("swap1")));
  assert.deepEqual(fittedTo("mk2", shelf("mk2")), { swap: 1, tires: 1, exhaust: 1 });
  assert.equal(shelf("mk2").swap2, false);
  fit("mk2", part("swap2"), true);
  assert.deepEqual(fittedTo("mk2", shelf("mk2")), { swap: 2, tires: 1, exhaust: 1, ic: 1 });
  fit("mk2", part("swap2"), false);
  assert.deepEqual(fittedTo("mk2", shelf("mk2")), { air: 1, tires: 1, exhaust: 1 });
  spend(balance());
});

test("the older engines take an intake that faces the front, and the 7M's stroker goes with it", () => {
  const { partsFor, shelf, fittedTo, change, missing, shows } = UPGRADES;
  const part = (id, swap, name) => partsFor(id, { swap }).find((one) => one.id === name);
  for (const [id, swap, engine] of BUILDS) assert.equal(!!part(id, swap, "intake1"), engine !== "mk4", id + swap);
  assert.deepEqual(missing("mk2", part("mk2", 0, "intake1"), {}).map((one) => one.id), ["turbo1"]);
  assert.deepEqual(change("mk2", { turbo: 1, intake: 1 }, part("mk2", 0, "turbo1"), false), { turbo: 0, intake: 0 });
  assert.equal(change("mk3", { intake: 1, engine: 2 }, part("mk3", 0, "intake1"), false).engine, 0);
  // Strokers bought before the intake was sold by itself came with it.
  for (const [key, id, swap] of [["tsrm-mk3-parts", "mk3", 0], ["tsrm-mk2-with-mk3-parts", "mk2", 1]]) {
    if (swap) remember("tsrm-mk2-parts", '{"swap1":true}');
    remember(key, '{"engine2":true}');
    assert.deepEqual(fittedTo(id, shelf(id)), { ...(swap && { swap }), intake: 1, engine: 2 });
    remember(key, '{"engine2":true,"intake1":false}');
    assert.equal(shelf(id).intake1, false);
    remember(key, "{}");
  }
  remember("tsrm-mk2-parts", "{}");
  assert.ok(shows("ic=0;intake=0", {}) && !shows("ic=0;intake=0", { intake: 1 }));
});

test("a car races in the quickest class it can hold its own in", () => {
  const { partsFor, classFor, classesFor, change, missing, rivalCar, potential } = UPGRADES;
  for (const { id } of Object.values(CARS)) {
    const classes = classesFor(id);
    classes.forEach((league, i) => {
      assert.equal(classFor(id, league.rivals), league);
      // Nothing on a rival's car that the shop would not fit.
      const parts = partsFor(id, league.rivals).filter(({ slot, level }) => league.rivals[slot] === level);
      assert.ok(parts.every((part) => !missing(id, part, league.rivals).length));
      if (!i) return assert.equal(rivalCar(id, league), CARS[id]);
      assert.ok(league.pays > classes[i - 1].pays);
      assert.ok(potential(id, league.rivals) < potential(id, classes[i - 1].rivals) - 0.4, id + league.name);
    });
    // One part alone gives an edge over stock rivals rather than a tougher class.
    const [filter] = partsFor(id).filter((part) => part.id === "air1");
    assert.equal(classFor(id, change(id, {}, filter, true)).name, "Stock");
    assert.equal(classFor(id, everything(id)).name, "Unlimited");
    if (id !== "mk4") assert.equal(classFor(id, everything(id, 2)).name, "Swapped");
  }
});

test("a part is paid for once, only when the bank covers it, and comes off and on for free", () => {
  const { partsFor, buy, fit, shelf, fittedTo } = UPGRADES;
  const part = (id) => partsFor("mk3").find((one) => one.id === id);
  const filter = part("air1");
  spend(balance());
  earn(filter.price - 5);
  assert.equal(buy("mk3", filter), false);
  assert.deepEqual(shelf("mk3"), {});
  earn(15);
  assert.equal(buy("mk3", filter), true);
  assert.equal(balance(), 10);
  earn(50000);
  assert.equal(buy("mk3", filter), false);
  assert.equal(balance(), 50010);
  assert.deepEqual(fittedTo("mk3", shelf("mk3")), { air: 1 });
  assert.deepEqual(shelf("mk4"), {});
  // Another part for the same place takes over; the first stays in the garage.
  assert.equal(buy("mk3", part("air2")), false); // needs the tune
  assert.ok(buy("mk3", part("ecu1")) && buy("mk3", part("air2")));
  assert.deepEqual(shelf("mk3"), { air1: false, air2: true, ecu1: true });
  // What cannot stay without a part comes off with it.
  fit("mk3", part("ecu1"), false);
  assert.deepEqual(shelf("mk3"), { air1: false, air2: false, ecu1: false });
  fit("mk3", part("air2"), true);
  assert.equal(shelf("mk3").air2, false);
  fit("mk3", part("air1"), true);
  assert.deepEqual(fittedTo("mk3", shelf("mk3")), { air: 1 });
  spend(balance());
});

test("parts bought before there were sizes are still owned", () => {
  const { shelf, fittedTo } = UPGRADES;
  assert.equal(typeof localStorage, "undefined"); // so the game keeps its own record here
  remember("tsrm-mk4-parts", JSON.stringify({ intake: true, tune: true, turbo: false }));
  assert.deepEqual(shelf("mk4"), { air1: true, ecu1: true, turbo1: false });
  assert.deepEqual(fittedTo("mk4", shelf("mk4")), { air: 1, ecu: 1 });
  for (const broken of ["{", "null", "7", '{"air1":"yes","rocket1":true}']) {
    remember("tsrm-mk4-parts", broken);
    assert.deepEqual(shelf("mk4"), {});
  }
});

test("every swappable piece in the models answers to a part in the shop", () => {
  const { partsFor, shows } = UPGRADES;
  for (const { id } of Object.values(CARS)) {
    const names = (file) => {
      const glb = readFileSync(new URL("../public/drag/" + id + file + ".glb", import.meta.url));
      const { scenes, nodes } = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
      return scenes[0].nodes.map((node) => nodes[node].name);
    };
    const swaps = { mk2: ["-7m", "-2jz"], mk3: ["-2jz"], mk4: [] }[id].map(names);
    for (const [i, engine] of swaps.entries()) assert.ok(engine.every((name) => name.startsWith("swap=" + (i + 3 - swaps.length)))); // 7M is 1, 2JZ is 2
    const [stock, extra] = [names("-garage"), [...names("-tuned"), ...swaps.flat()]];
    assert.ok(stock.includes("body") && stock.every((name) => shows(name, {})));
    assert.ok(extra.every((name) => !shows(name, {})));
    const levels = new Set(partsFor(id).map((part) => part.id));
    for (const name of [...stock, ...extra].filter((name) => name.includes("=")))
      for (const rule of name.split(";")) {
        const [slot, wanted] = rule.split("=");
        assert.ok(wanted.split(",").every((level) => level === "0" || levels.has(slot + level)), id + " " + name);
      }
    // All can be seen: some only by a change of colour, and the tires are a file of their own.
    for (const [, swap] of BUILDS.filter(([car]) => car === id))
      for (const part of partsFor(id, { swap }).filter(({ id }) => !/tires|weight2|cams2|swap/.test(id))) {
        const look = (levels) => [...stock, ...extra].filter((name) => shows(name, levels)).join();
        assert.notEqual(look({ swap, ...part.needs, [part.slot]: part.level }), look({ swap, ...part.needs, [part.slot]: part.level - 1 }), id + swap + part.id);
      }
    assert.equal(shows("fan", { cooling: 1 }), false);
  }
});

// Races the clock with a driver whose luck is fixed by a seed.
function rivalRun(rival, car, seed, fps = 60) {
  let state = seed;
  const driver = new Driver(rival, car, () => (state = (state * 16807) % 2147483647) / 2147483647);
  driver.run.act();
  for (let i = 0; i < fps * 40 && !["finished", "foul"].includes(driver.run.phase); i++) driver.advance(1 / fps);
  return driver.run;
}

test("rivals get quicker with their level, finish every run and sometimes jump the lights", () => {
  for (const car of Object.values(CARS)) {
    const typical = Object.values(RIVALS).map((rival) => {
      const runs = Array.from({ length: 60 }, (_, i) => rivalRun(rival, car, 7919 * (i + 1)));
      const done = runs.filter((run) => run.phase === "finished");
      assert.ok(done.length > 45 && runs.every((run) => run.phase === "finished" || run.phase === "foul"));
      return done.map((run) => run.reaction + run.elapsed).sort((a, b) => a - b)[done.length >> 1];
    });
    assert.ok(typical[0] > typical[1] + 0.2 && typical[1] > typical[2] + 0.15, car.name + " " + typical);
    // A dialed launch with good shifts and a quick reaction can beat even the best of them.
    assert.ok(drive(car, dialed(car)).elapsed + 0.15 < typical[2] + 0.05, car.name);
  }
  assert.ok(Array.from({ length: 200 }, (_, i) => rivalRun(RIVALS.dale, CARS.mk2, 7919 * (i + 1))).some((run) => run.phase === "foul"));
});

test("a rival drives the same run at any refresh rate", () => {
  const [a, b] = [30, 144].map((fps) => rivalRun(RIVALS.rosa, CARS.mk3, 4242, fps));
  assert.ok(Math.abs(a.elapsed - b.elapsed) < 1e-6 && Math.abs(a.reaction - b.reaction) < 1e-6);
});

test("the first car over the line wins, reaction included", () => {
  const [slow, quick] = [launch(CARS.mk2, 0.5), launch(CARS.mk2, 0.1)];
  assert.equal(outcome(slow, quick).margin, undefined);
  for (const run of [slow, quick])
    while (run.phase === "running") {
      run.advance(1 / 240);
      if (run.shiftReady && run.rpm > 6000) run.act();
    }
  assert.equal(outcome(quick, slow).won, true);
  assert.equal(outcome(slow, quick).won, false);
  assert.ok(Math.abs(outcome(quick, slow).margin - 0.4) < 0.05);
});

test("prize money adds up in the bank", () => {
  assert.equal(balance(), 0);
  assert.equal(earn(350), 350);
  assert.equal(earn(75), 425);
  assert.equal(balance(), 425);
});

test("each engine makes its factory power and torque, at the factory rpm", () => {
  const rated = { mk2: [161, 5600, 169, 4400], mk3: [232, 5600, 254, 3200], mk4: [320, 5600, 315, 4000] };
  for (const car of Object.values(CARS)) {
    const { power, torque, readings } = dyno(car.drive);
    assert.deepEqual([Math.round(power.hp), power.rpm, Math.round(torque.lbft), torque.rpm], rated[car.id], car.name);
    assert.ok(readings.every(({ hp, lbft }) => hp > 0 && lbft > 0));
    assert.equal(readings.at(-1).rpm, car.drive.redline);
  }
});

test("boost builds after launch, drops for a shift and recovers", () => {
  const run = launch(CARS.mk3, 0.3);
  const staged = run.boost;
  assert.ok(staged > 0.1 && staged < 0.4);
  run.advance(1.2);
  const full = run.boost;
  assert.ok(full > 0.95 && full <= 1);
  while (run.rpm < 6000) run.advance(1 / 60);
  run.act();
  run.advance(0.2);
  assert.ok(run.boost < 0.6);
  run.advance(1.2);
  assert.ok(run.boost > 0.9);
});

for (const car of Object.values(CARS)) test(car.name + ": the packed car matches the finishes and moving parts the renderer expects", async () => {
  const glb = await readFile("public/drag/" + car.id + ".glb");
  assert.equal(glb.toString("latin1", 0, 4), "glTF");
  assert.equal(glb.readUInt32LE(8), glb.length);
  const gltf = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
  const groups = gltf.scenes[0].nodes.map((i) => gltf.nodes[i]);
  assert.deepEqual(groups.map((node) => node.name).sort(), ["body", "cabin", "steering", "wheel", ...Object.keys(car.needles)].sort());
  const source = await readFile("src/app/drag/finishes.ts", "utf8");
  const finishes = [...gltf.materials.map((m) => m.name), ...Object.keys(car.finishes ?? {})];
  for (const name of finishes) assert.match(source, new RegExp(`^  ${name}: \\{`, "m"), name);
  const names = groups.flatMap((node) => node.children.map((i) => gltf.nodes[i].name));
  for (const part of ["body_redlens", "body_amber", "body_mirror", "cabin_rearview", "tach_needle"])
    assert.ok(names.includes(part), part);
  // Every vertex must carry the light that was traced onto it.
  for (const { primitives } of gltf.meshes)
    for (const { attributes } of primitives) assert.ok("COLOR_0" in attributes && "NORMAL" in attributes);
  // The body must keep the real car's length, in metres.
  const box = groups
    .find((node) => node.name === "body")
    .children.map((i) => gltf.nodes[i])
    .map(({ mesh, translation, scale }) => {
      const { min, max } = gltf.accessors[gltf.meshes[mesh].primitives[0].attributes.POSITION];
      return [2, 2].map((axis, end) => translation[axis] + ((end ? max : min)[axis] / 32767) * scale[axis]);
    });
  const length = Math.max(...box.map((b) => b[1])) - Math.min(...box.map((b) => b[0]));
  assert.ok(Math.abs(length - { mk2: 4.66, mk3: 4.62, mk4: 4.515 }[car.id]) < 0.03, `length ${length}`);
});

const unpack = async (name) => {
  const glb = await readFile("public/drag/" + name + ".glb");
  return JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
};

test("everything that opens in the garage has a hinge in the model and a finish in the game", async () => {
  const source = await readFile("src/app/drag/finishes.ts", "utf8");
  assert.deepEqual(Object.keys(GARAGE.GARAGE), Object.keys(CARS));
  for (const [id, { panels, struts, engine }] of Object.entries(GARAGE.GARAGE)) {
    const gltf = await unpack(id + "-garage");
    const nodes = new Map(gltf.scenes[0].nodes.map((i) => [gltf.nodes[i].name, gltf.nodes[i]]));
    for (const { nodes: names, on } of Object.values(panels))
      for (const name of [...names, on]) {
        const { at, axis, angle } = nodes.get(name).extras.hinge;
        assert.equal(at.length, 3);
        assert.ok(Math.abs(Math.hypot(...axis) - 1) < 0.1, id + " " + name);
        assert.ok(Math.abs(angle) > 30 && Math.abs(angle) < 120, id + " " + name + " " + angle);
      }
    // A trim panel that swung on its own hinge would part from its door.
    for (const door of ["doorL", "doorR"]) assert.deepEqual(nodes.get(door + "_in").extras, nodes.get(door).extras);
    for (const { node } of struts) assert.ok(nodes.has(node));
    for (const name of ["body", "cabin", "wheel", "steering", "fan", ...Object.keys(CARS[id].needles)]) assert.ok(nodes.has(name), id + " " + name);
    const others = { mk2: ["-tuned", "-tires", "-7m", "-2jz"], mk3: ["-tuned", "-tires", "-2jz"], mk4: ["-tuned", "-tires"] }[id];
    const materials = await Promise.all(others.map(async (file) => (await unpack(id + file)).materials));
    for (const { name } of [...gltf.materials, ...materials.flat()]) assert.match(source, new RegExp(`^  ${name}: \\{`, "m"), name);
    assert.equal(new Set(engine.map((part) => part.id)).size, engine.length);
    for (const [, swap] of BUILDS.filter(([car]) => car === id))
      for (const levels of [{ swap }, everything(id, swap)]) {
        const parts = GARAGE.underHood(id, levels);
        assert.equal(new Set(parts.map((part) => part.id)).size, parts.length);
        assert.ok(parts.every(({ at }) => at.length === 3 && at.every(Number.isFinite)));
      }
  }
  for (const { pbrMetallicRoughness } of (await unpack("garage")).materials) assert.equal(pbrMetallicRoughness.baseColorFactor.length, 4);
});

test("better tires go on the wheels, and the factory ones come back", async () => {
  const { hang, isTire, mount } = TIRES;
  const item = (name) => ({ name, visible: true, clone: () => item(name) });
  for (const { id } of Object.values(CARS)) {
    const [car, gltf] = [await unpack(id), await unpack(id + "-tires")];
    // Both models must have the factory rubber under the name that hides it.
    for (const { nodes } of [car, await unpack(id + "-garage")]) assert.ok(nodes.some(({ name }) => name === "wheel_tire"));
    const names = gltf.scenes[0].nodes.map((i) => gltf.nodes[i].name);
    assert.deepEqual([...names].sort(), ["radial", "runner", "slick"]);
    assert.ok(names.every(isTire));
    const wheels = [-1.3, 1.3].map((z) => {
      const children = [item("wheel_tire"), item("wheel_alloy")];
      return { position: { z }, children, add: (child) => children.push(child) };
    });
    const seen = () => wheels.map(({ children }) => children.filter(({ visible }) => visible).map(({ name }) => name).sort().join());
    mount(wheels, 2);
    assert.deepEqual(seen(), ["wheel_alloy,wheel_tire", "wheel_alloy,wheel_tire"]); // not loaded yet
    for (const name of names) hang(wheels, item(name));
    for (const [level, looks] of [[1, ["wheel_alloy,wheel_tire", "radial,wheel_alloy"]], [2, ["runner,wheel_alloy", "slick,wheel_alloy"]], [undefined, ["wheel_alloy,wheel_tire", "wheel_alloy,wheel_tire"]]]) {
      mount(wheels, level);
      assert.deepEqual(seen(), looks);
    }
  }
});

test("the driven car takes the carbon hood and the tailpipes that the garage shows", async () => {
  const { cutHood, cutTips } = DRESS;
  const model = async (name) => {
    const file = await readFile("public/drag/" + name + ".glb");
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const { scene } = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), "");
    scene.updateMatrixWorld();
    return scene;
  };
  const parts = (scene, node, name) => {
    const found = [];
    scene.children.find((item) => item.name === node).traverse((item) => item.material?.name === name && found.push(item));
    return found;
  };
  // Only the corners that triangles use: both pieces share the rest.
  const box = (mesh) => {
    const { attributes, index } = mesh.geometry;
    const made = new Box3(), spot = new Vector3();
    for (let i = 0; i < index.count; i++) made.expandByPoint(spot.fromBufferAttribute(attributes.position, index.getX(i)).applyMatrix4(mesh.matrixWorld));
    return made;
  };
  const near = (a, b, what) => {
    for (const end of ["min", "max"]) for (const axis of ["x", "z"]) assert.ok(Math.abs(a[end][axis] - b[end][axis]) < 0.02, `${what}: ${end}.${axis} ${a[end][axis]} and ${b[end][axis]}`);
  };
  await Promise.all(Object.values(CARS).map(async ({ id }) => {
    const [car, garage, tuned, pipes] = await Promise.all(["", "-garage", "-tuned", "-pipes"].map((part) => model(id + part)));
    const [paint] = parts(car, "body", "paint");
    const [whole, corners] = [paint.geometry, paint.geometry.index.count];
    const hood = cutHood(paint);
    assert.ok(hood, id + " has a hood");
    hood.updateMatrixWorld();
    near(box(hood), box(parts(garage, "hood", "paint")[0]), id + " hood");
    assert.equal(hood.geometry.index.count + paint.geometry.index.count, corners);
    assert.equal(whole.index.count, corners); // still whole for another car of the kind
    for (const name of ["chrome", "void"]) {
      const tips = cutTips(parts(car, "body", name)[0]);
      assert.ok(tips, id + " has tips");
      tips.updateMatrixWorld();
      near(box(tips), box(parts(garage, "exhaust=0", name)[0]), id + " tips");
    }
    assert.deepEqual(pipes.children.map(({ name }) => name).sort(), ["exhaust=1", "exhaust=2"]);
    for (const { name } of pipes.children) assert.ok(new Box3().setFromObject(pipes.children.find((item) => item.name === name)).equals(new Box3().setFromObject(tuned.children.find((item) => item.name === name))));
  }));
});

test("a garage panel swings fully open, fully shut and can turn back halfway", () => {
  const { advance, ease } = GARAGE;
  let share = 0;
  for (let i = 0; i < 30; i++) share = advance(share, true, 1 / 60, 1);
  assert.ok(Math.abs(share - 0.5) < 1e-9);
  const back = advance(share, false, 1 / 60, 1);
  assert.ok(back < share);
  for (let i = 0; i < 120; i++) share = advance(share, true, 1 / 60, 1);
  assert.equal(share, 1);
  for (let i = 0; i < 120; i++) share = advance(share, false, 1 / 60, 1);
  assert.equal(share, 0);
  assert.deepEqual([ease(0), ease(0.5), ease(1)], [0, 0.5, 1]);
});

test("the whole tailgate lifts: its lettering and lock hang on the hatch, down to the taillights", async () => {
  const gltf = await unpack("mk2-garage");
  const parts = (name) => gltf.scenes[0].nodes.map((i) => gltf.nodes[i]).find((n) => n.name === name).children.map((i) => gltf.nodes[i]);
  const lowest = ({ mesh, translation, scale }) => {
    const { min } = gltf.accessors[gltf.meshes[mesh].primitives[0].attributes.POSITION]; // 16-bit steps
    return (min[1] / 32767) * (scale?.[1] ?? 1) + (translation?.[1] ?? 0);
  };
  const hatch = new Map(parts("hatch").map((n) => [n.name.replace("hatch_", ""), n]));
  for (const name of ["paint", "glass", "decal", "chrome"]) assert.ok(hatch.has(name), name);
  assert.ok(Math.abs(lowest(hatch.get("paint")) - 0.8) < 0.02, "paint ends at " + lowest(hatch.get("paint")));
});

// Two browsers racing with reports that take a while to arrive, each with its own idea of the start.
function duel(cars, { delay = 0.15, every = 0.1, reactions = [0.2, 0.3], silent = Infinity } = {}) {
  const { Player, report, understood } = ONLINE;
  const seen = ({ run, offset }) => run.distance - offset.z;
  const sides = cars.map((car, i) => ({ run: new Run(car, even), foe: new Player("Sam", cars[1 - i], [0, 0, 0]), starts: i * 0.07, reaction: reactions[i], jumps: [] }));
  const post = [];
  for (let frame = 0; frame < 60 * 40; frame++) {
    const now = frame / 60;
    sides.forEach((side, i) => {
      const { run, foe } = side;
      if (run.phase === "ready" && now >= side.starts) run.act(), foe.start();
      if (run.phase === "running") run.pilot ??= new Pilot(COURSE.downTrack(run.side));
      const before = seen(foe);
      while (post[0]?.due <= now && post[0].to === i) foe.hear(understood({ car: cars[1 - i].id, levels: cars[1 - i].kit, run: JSON.parse(post.shift().text) }).run);
      foe.advance(1 / 60);
      if (frame) side.jumps.push(seen(foe) - before - foe.run.speed / 60);
      if (run.phase === "countdown" || run.phase === "green") run.rpm = dialed(run.car);
      if ((run.phase === "green" && run.treeTime >= COUNTDOWN + side.reaction) || (side.reaction < 0 && run.treeTime > 2)) run.phase === "foul" || run.act();
      if (run.shiftReady && run.rpm >= run.car.drive.shift + 100) run.act();
      run.advance(1 / 60);
      const over = run.phase === "finished" || run.phase === "foul";
      if (run.phase !== "ready" && now < silent && ((over && !side.sent) || frame % Math.round(every * 60) === i)) {
        side.sent = over;
        post.push({ due: now + delay, to: 1 - i, text: JSON.stringify(report(run, 1, run.clock)) });
        post.sort((a, b) => a.due - b.due);
      }
      side.verdict ??= foe.result(run).known ? { ...foe.result(run) } : undefined;
    });
  }
  return sides;
}

test("both players see the same winner, however slow the connection", () => {
  for (const [a, b] of [["mk2", "mk2"], ["mk3", "mk4"]])
    for (const delay of [0.02, 0.15, 0.6])
      for (const reactions of [[0.2, 0.21], [0.4, 0.1], [0.1, 1.4]]) {
        const [left, right] = duel([CARS[a], CARS[b]], { delay, reactions });
        assert.notEqual(left.verdict.won, right.verdict.won, [a, b, delay, reactions].join());
        const [mine, theirs] = [left, right].map(({ run }) => run.reaction + run.elapsed);
        assert.equal(left.verdict.won, mine < theirs);
        assert.ok(Math.abs(left.foe.result(left.run).margin - Math.abs(mine - theirs)) < 1e-4);
      }
});

test("the other player's car moves smoothly between their reports", () => {
  for (const { jumps } of duel([CARS.mk3, CARS.mk4])) assert.ok(Math.max(...jumps.map(Math.abs)) < 0.4, String(Math.max(...jumps.map(Math.abs))));
});

test("jumping the lights online loses, and so does going silent", () => {
  const [early, steady] = duel([CARS.mk3, CARS.mk3], { reactions: [-1, 0.2] });
  assert.equal(early.run.phase, "foul");
  assert.deepEqual([early.verdict.won, steady.verdict.won], [false, true]);
  const [left] = duel([CARS.mk3, CARS.mk3], { silent: 6 });
  assert.ok(left.foe.gone && left.verdict.won);
});

test("nothing impossible is taken from another browser", () => {
  const { understood, cleanName, report } = ONLINE;
  for (const junk of [null, 3, "x", {}, { car: "constructor" }, { car: "mk9" }]) assert.equal(understood(junk), undefined);
  const run = report(new Run(CARS.mk3), 1, 0);
  const said = understood({ name: "<b>Sam\u202e</b>  O'Neil the Great", car: "mk3", levels: { turbo: 99, tires: 2, swap: 7, ecu: "2" }, ready: "yes", run });
  assert.deepEqual(said.levels, { tires: 2 });
  assert.equal(said.ready, 0);
  assert.ok(said.run && said.name.length <= 14 && !/[<>\u202e]/.test(said.name));
  assert.equal(cleanName(12), "");
  for (const bad of [{ speed: "9" }, { z: -5000 }, { steer: 3 }, { yaw: NaN }, { fault: 0.5 }, { rpm: 1e9 }, { gear: -1 }, { gear: 2.5 }, { gear: 9 }, { phase: "won" }, { at: null }])
    assert.equal(understood({ car: "mk3", run: { ...run, ...bad } }).run, undefined, JSON.stringify(bad));
  assert.deepEqual(understood({ car: "mk3", levels: { swap: 2, turbo: 3 } }).levels, { swap: 2, turbo: 3 });
});

test("a room seats two, starts them together and keeps a friend's seat for a while", () => {
  let now = 1e6;
  const rooms = new Rooms(() => now, 3);
  const sit = (code, me) => {
    const heard = [];
    const line = { closed: false, send: (message) => heard.push(message), close: () => (line.closed = true) };
    return { heard, line, drop: rooms.join(code, me, line), starts: () => heard.filter(({ start }) => start).map(({ start }) => start) };
  };
  const [sam, kim] = [sit("ROOM", "sam"), sit("ROOM", "kim")];
  assert.equal(sit("ROOM", "eve").drop, "full");
  assert.deepEqual(kim.heard[0], { room: "ROOM", race: 0, used: 0, foe: null, here: true });
  rooms.say("ROOM", "sam", { ready: 5 });
  assert.deepEqual(kim.heard.at(-1), { foe: { ready: 5 }, here: true });
  assert.ok(!JSON.stringify(kim.heard).includes("sam"), "a player's key stays theirs");
  assert.equal(sam.starts().length, 0);
  rooms.say("ROOM", "kim", { ready: 8 });
  assert.equal(sam.starts().length, 1);
  assert.deepEqual(sam.starts(), kim.starts());
  rooms.say("ROOM", "sam", { ready: 5 });
  assert.equal(sam.starts().length, 1, "the same word does not start two races");
  assert.equal(rooms.say("ROOM", "eve", {}), false);

  sam.drop();
  assert.equal(kim.heard.at(-1).here, false);
  now += 5 * 60_000;
  const back = sit("ROOM", "sam");
  assert.deepEqual([back.heard[0].used, back.heard[0].race], [5, sam.starts()[0]]);
  sam.drop(); // the old line has no say any more
  assert.equal(kim.heard.at(-1).here, true);
  back.drop();
  now += 11 * 60_000;
  rooms.sweep();
  assert.equal(kim.heard.at(-1).foe, null);
  rooms.leave("ROOM", "kim");
  assert.ok(kim.line.closed && rooms.size === 0);

  // Strangers are paired up with whoever waits, and the next one takes a free seat.
  const [a, b] = [sit("any", "a"), sit("any", "b")];
  const { room } = a.heard[0];
  assert.equal(b.heard[0].room, room);
  const c = sit("any", "c");
  assert.notEqual(c.heard[0].room, room);
  rooms.leave(room, "b");
  assert.equal(a.heard.at(-1).foe, null);
  assert.equal(sit("any", "d").heard[0].room, room);
  sit("X", "x");
  assert.equal(sit("Y", "y").drop, "busy");
});

test("a run begins behind the water: the burnout there warms the tires, and the car stages by hand or by itself", () => {
  for (const car of Object.values(CARS)) {
    const run = new Run(car, even, -1, "water");
    assert.ok(!run.staged && run.heat < 30);
    run.act();
    assert.equal(run.phase, "ready"); // no lights before both wheels are in the beams
    run.send("water");
    while (run.pilot) run.advance(1 / 60);
    assert.ok(run.inBox);
    const cold = run.warmth;
    run.gas = run.lift = true;
    run.advance(4);
    assert.ok(run.spinning && run.heat > 60 && run.toBeam > 0, `${car.name} ${run.heat} at ${run.toBeam}`);
    run.gas = run.lift = false;
    run.advance(0.8);
    assert.ok(run.warmth > cold + 0.15);
    run.send("line");
    for (let i = 0; i < 1200 && !run.staged; i++) run.advance(1 / 60);
    assert.ok(run.staged, car.name);
    run.act();
    assert.equal(run.phase, "countdown");
  }
  // Too deep: the brake at a standstill backs the car up.
  const run = new Run(CARS.mk3, even);
  run.vehicle.place(0, COURSE.START - 1.5, 0);
  assert.equal(run.staged, false);
  run.advance(0.1);
  run.lift = true;
  for (let i = 0; i < 600 && run.toBeam < 0; i++) run.advance(1 / 60);
  assert.ok(run.toBeam >= 0 && run.gear === 0);
  run.lift = false;
  run.gas = true;
  run.advance(0.5);
  run.gas = false;
  assert.equal(run.gear, 1);
});

test("hot tires launch harder than cold ones, and wet ones worst", () => {
  const sixty = (temperature, wet) => {
    const run = new Run(CARS.mk4, even);
    for (const wheel of run.vehicle.wheels) Object.assign(wheel, { temperature, wet });
    run.act();
    hover(run, COUNTDOWN, dialed(CARS.mk4));
    run.rpm = dialed(CARS.mk4) - 150;
    run.gas = false;
    run.act();
    run.advance(5);
    return run.sixtyFoot;
  };
  const [hot, cold, wet] = [sixty(90, 0), sixty(25, 0), sixty(25, 1)];
  assert.ok(hot < cold && cold < wet, [hot, cold, wet].join());
});

test("a car left to itself drifts out of its lane, steering keeps it there, and a wall or the center line costs the run", () => {
  const run = (steer) => {
    const run = launch(CARS.mk4, 0.2, dialed(CARS.mk4), () => 0.9);
    run.pilot = undefined;
    let far = 0;
    while (run.phase === "running") {
      run.steer = steer(run);
      run.advance(1 / 60);
      far = Math.max(far, Math.abs(run.vehicle.x));
      if (run.shiftReady && run.rpm > CARS.mk4.drive.shift + 100) run.act();
    }
    return { far, fault: run.fault, run };
  };
  const loose = run(() => 0);
  assert.ok(loose.far > 1.5, String(loose.far));
  // Two keys, pressed the way a person would.
  const held = run(({ vehicle: { x, yaw } }) => (x - yaw * 60 > 0.35 ? 1 : x - yaw * 60 < -0.35 ? -1 : 0));
  assert.ok(held.far < 1 && !held.fault, String(held.far));
  const [left, right] = [run(({ elapsed }) => +(elapsed > 3 && elapsed < 4)), run(({ elapsed }) => -(elapsed > 3 && elapsed < 4))];
  assert.equal(left.fault, "wall");
  assert.equal(right.fault, "line");
  assert.equal(right.run.phase, "foul"); // spun into the other wall, and never got to the finish
  assert.equal(outcome(left.run, drive(CARS.mk2, 3000)).won, false);
});

test("after the finish the brakes stop the car well before the sand, and either exit leads back to the start", () => {
  for (const car of Object.values(CARS)) {
    const stopping = drive(car, dialed(car));
    const { distance } = stopping;
    stopping.lift = true;
    while (stopping.speed > 0.3) stopping.advance(1 / 60);
    const metres = stopping.distance - distance;
    assert.ok(metres > 35 && metres < 105, car.name + " " + metres);
    for (const late of [false, true]) {
      const run = drive(car, dialed(car));
      if (late) run.vehicle.place(0, COURSE.EXITS[0] - 20, 0, 15);
      run.send("home");
      let hardest = 0;
      for (let i = 0; i < 60 * 150 && !run.returned; i++) {
        run.advance(1 / 60);
        hardest = Math.max(hardest, run.knock);
      }
      assert.ok(run.returned && hardest === 0, `${car.name} ${late} ${run.vehicle.x} ${run.vehicle.z}`);
      const next = new Run(car, even, -1, "water");
      next.carryOn(run);
      assert.ok(Math.abs(next.vehicle.z - run.vehicle.z) < 0.01 && Math.abs(next.speed - run.speed) < 0.1 && next.heat > 28);
    }
  }
});

test("a rival warms its tires, stages, races and drives itself back", () => {
  for (const rival of Object.values(RIVALS)) {
    for (const [id, league] of [["mk2", 0], ["mk4", UPGRADES.classesFor("mk4").length - 1]]) {
      const driver = new Driver(rival, UPGRADES.rivalCar(id, UPGRADES.classesFor(id)[league]), even, "water");
      let hottest = 0;
      for (let i = 0; i < 60 * 30 && !driver.staged; i++) driver.advance(1 / 60), (hottest = Math.max(hottest, driver.run.heat));
      assert.ok(driver.staged && hottest > 35, `${rival.name} ${id} ${hottest}`);
      driver.start();
      for (let i = 0; i < 60 * 150 && !driver.run.returned; i++) driver.advance(1 / 60);
      assert.ok(driver.run.returned && !driver.run.fault && driver.run.elapsed > 8, rival.name + id);
    }
  }
});

// The engine knows nothing of drag strips: any ground, any line, any walls.
function car(id = "mk4", ground = flat(ASPHALT)) {
  const vehicle = new PHYSICS.Vehicle(setupOf(CARS[id]), ground);
  vehicle.place(0, 0, 0);
  return vehicle;
}
const settle = (vehicle, seconds, each) => {
  for (let i = 0; i < seconds / PHYSICS.STEP; i++) each?.(vehicle, i * PHYSICS.STEP), vehicle.step(PHYSICS.STEP);
};

test("a car rests on its springs with its weight on all four wheels, and stops from 60 mph in less than a real one needs", () => {
  for (const id of ["mk2", "mk3", "mk4"]) {
    const vehicle = car(id);
    vehicle.controls.brake = 0.5;
    settle(vehicle, 3);
    const load = vehicle.wheels.reduce((sum, wheel) => sum + wheel.load, 0);
    assert.ok(Math.abs(load / (vehicle.setup.mass * 9.81) - 1) < 0.01 && Math.abs(vehicle.speed) < 0.01);
    vehicle.place(0, 0, 0, 60 / MPH);
    for (const wheel of vehicle.wheels) wheel.temperature = 60;
    vehicle.controls.brake = 1;
    vehicle.assist = true;
    const from = vehicle.z;
    settle(vehicle, 6);
    const feet = (from - vehicle.z) / 0.3048;
    assert.ok(feet > 70 && feet < 115, id + " " + feet);
  }
});

test("steering turns the car that way, grip limits how fast, and too much of it slides", () => {
  const corner = (speed, steer) => {
    const vehicle = car();
    vehicle.place(0, 0, 0, speed);
    for (const wheel of vehicle.wheels) wheel.temperature = 60;
    vehicle.controls.steer = steer;
    settle(vehicle, 1.5);
    return vehicle;
  };
  assert.ok(corner(10, 0.3).yaw > 0.3 && corner(10, 0.3).x < -1);
  assert.ok(Math.abs(corner(10, 0.3).yaw + corner(10, -0.3).yaw) < 1e-6);
  const hard = corner(28, 1);
  const pull = Math.abs(hard.turning[1]) * hard.speed;
  assert.ok(pull < 13, "sideways " + pull);
  assert.ok(Math.max(...hard.wheels.map((wheel) => wheel.slip)) > 1);
});

test("a circuit with hills and banked bends can be driven, and does not depend on the size of the steps", () => {
  const { PI, sin, cos, hypot } = Math;
  // An oval, up and down by 4 m, its bends tilted inwards.
  const height = (x, z) => 2 * sin(z / 45) + 0.0022 * Math.max(0, hypot(x, Math.max(0, Math.abs(z) - 80)) - 40) ** 2;
  const ground = (x, z, spot) => {
    const e = 0.05;
    const [dx, dz] = [(height(x + e, z) - height(x - e, z)) / (2 * e), (height(x, z + e) - height(x, z - e)) / (2 * e)];
    const size = hypot(dx, 1, dz);
    spot.height = height(x, z);
    [spot.normal[0], spot.normal[1], spot.normal[2]] = [-dx / size, 1 / size, -dz / size];
    spot.surface = ASPHALT;
  };
  const oval = [];
  for (let z = 80; z > -80; z -= 8) oval.push([50, z]);
  for (let a = 0; a < PI; a += PI / 24) oval.push([50 * cos(a), -80 - 50 * sin(a)]);
  for (let z = -80; z < 80; z += 8) oval.push([-50, z]);
  for (let a = 0; a <= PI; a += PI / 24) oval.push([-50 * cos(a), 80 + 50 * sin(a)]);
  const lap = (fps) => {
    const vehicle = car("mk3", ground);
    vehicle.place(50, 78, 0, 5);
    vehicle.gear = 3;
    const pilot = new Pilot(new Route(oval), { top: 24, corner: 6, brake: 5 });
    let [seconds, off, fastest] = [0, 0, 0];
    while (pilot.left(vehicle) > 5 && seconds < 90) {
      vehicle.clutch = 500;
      vehicle.steady = 1500;
      for (let left = 1 / fps; left > 1e-9; left -= PHYSICS.STEP) {
        pilot.drive(vehicle);
        vehicle.step(Math.min(left, PHYSICS.STEP));
      }
      seconds += 1 / fps;
      fastest = Math.max(fastest, vehicle.speed);
      off = Math.max(off, Math.min(...oval.map(([x, z]) => hypot(x - vehicle.x, z - vehicle.z))));
      assert.ok(Math.abs(vehicle.position[1] - height(vehicle.x, vehicle.z)) < 1.2, "left the ground");
    }
    return { seconds, off, fastest };
  };
  const [slow, quick] = [lap(30), lap(120)];
  assert.ok(slow.seconds < 60 && slow.off < 5.5 && slow.fastest > 12, JSON.stringify(slow));
  assert.ok(Math.abs(slow.seconds - quick.seconds) < 0.5, JSON.stringify([slow, quick]));
});

test("walls hold a car in and two cars push each other away without gaining anything", () => {
  const vehicle = car();
  vehicle.place(0, 0, 0.3, 30);
  const walls = [[-4, 100, -4, -400]];
  let hardest = 0;
  settle(vehicle, 4, () => (hardest = Math.max(hardest, bound(vehicle, walls))));
  assert.ok(hardest > 3 && vehicle.x > -4 && vehicle.speed < 30);

  const [a, b] = [car("mk4"), car("mk2")];
  a.place(0, 10, 0, 12);
  b.place(0.5, 0, 0, 0);
  const energy = () => [a, b].reduce((sum, { setup, velocity: [x, , z], turning }) => sum + (setup.mass * (x * x + z * z) + setup.inertia[1] * turning[1] ** 2) / 2, 0);
  let hit = 0;
  for (let i = 0; i < 3 / PHYSICS.STEP; i++) {
    a.step(PHYSICS.STEP);
    b.step(PHYSICS.STEP);
    const before = energy();
    hit = Math.max(hit, collide(a, b));
    assert.ok(energy() <= before + 1);
  }
  assert.ok(hit > 8 && b.z < -1 && a.z > b.z + 3);
});

// The files that the browser loads.
let laguna;
function circuit() {
  if (!laguna) {
    const { buffer, byteOffset, length } = gunzipSync(readFileSync("public/drag/laguna/circuit.bin"));
    laguna = LAGUNA.readCircuit(buffer.slice(byteOffset, byteOffset + length));
  }
  return laguna;
}
/** Lets the driver that knows the fast line go on until something is true. */
function lead(drive, effort, until, limit = 400) {
  const ace = new Ace(drive, paceOf(drive.car, drive.circuit, effort));
  let seconds = 0;
  for (; !until() && seconds < limit; seconds += 1 / 120) {
    ace.act();
    drive.advance(1 / 120);
  }
  assert.ok(seconds < limit, "it got there");
  return drive;
}

test("Laguna Seca is as long and as hilly as the real one, and nothing stands in its road", () => {
  const track = circuit();
  assert.ok(Math.abs(track.total - 3602) < 30, "2.238 miles");
  const heights = Array.from({ length: track.n }, (_, i) => track.roadHeight(i, 0, 0));
  const climb = Math.max(...heights) - Math.min(...heights);
  assert.ok(climb > 50 && climb < 60, "180 feet from the lowest to the highest place");
  // The Corkscrew falls six floors in the length of a few cars.
  const at = (s) => track.roadHeight(Math.round(s / track.step), 0, 0);
  assert.ok(at(2440) - at(2580) > 14);
  for (const { line, kind } of track.walls)
    for (const [x, z] of line) {
      const spot = track.locate(x, z);
      if (spot) assert.ok(Math.abs(spot.off) > track.edge(spot.off, spot.station, spot.share), `${kind} at ${spot.along}`);
    }
});

test("those who watch at Laguna Seca stand behind its walls, never in the run-off, the gravel or the lake", () => {
  const track = circuit();
  let state = 5;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  const { seats, tents, fences } = WATCH.gather(track, WATCH.watch(track), random);
  assert.ok(seats.length > 1100, `${seats.length} people`);
  assert.ok(tents.length > 25, `${tents.length} tents`);
  // Two lines cross where each has the ends of the other on both of its sides.
  const side = (ax, az, bx, bz, x, z) => Math.sign((bx - ax) * (z - az) - (bz - az) * (x - ax));
  const walls = track.walls.flatMap(({ line }) => line.slice(1).map((to, i) => [...line[i], ...to]));
  const open = (x, z) => {
    for (let i = 0; i < track.n; i += 3) {
      const [rx, rz] = [track.x[i], track.z[i]];
      if (Math.hypot(rx - x, rz - z) > 85) continue;
      if (!walls.some(([ax, az, bx, bz]) => side(rx, rz, x, z, ax, az) !== side(rx, rz, x, z, bx, bz) && side(ax, az, bx, bz, rx, rz) !== side(ax, az, bx, bz, x, z))) return i * track.step;
    }
  };
  const fair = [track.kinds.grass, track.kinds.scrub, track.kinds.paved];
  const places = [...seats.map(({ at: [x, , z] }) => [x, z]), ...tents.map(({ x, z }) => [x, z])];
  for (const [x, z] of places) {
    assert.ok(fair.includes(track.kindAt(x, z)), `someone at ${x.toFixed()}, ${z.toFixed()} stands on ground of kind ${track.kindAt(x, z)}`);
    assert.equal(open(x, z), undefined, `nothing between someone at ${x.toFixed()}, ${z.toFixed()} and the road`);
  }
  for (const [x, z] of fences.flat()) assert.equal(open(x, z), undefined, `a fence in the run-off at ${x.toFixed()}, ${z.toFixed()}`);
  // On their feet on the ground, or on a chair.
  for (const { at: [x, y, z], sits } of seats) assert.ok(Math.abs(y - track.height(x, z) - (sits ? 0.42 : 0)) < 1e-6);
});

test("each car laps Laguna Seca from a standing start in about the time of a real one, and no lap counts that left the road", () => {
  for (const [id, from, to] of [["mk2", 121, 131], ["mk3", 114, 124], ["mk4", 106, 116]]) {
    const drive = new Drive(CARS[id], circuit());
    assert.equal(drive.phase, "ready");
    lead(drive, 0.95, () => drive.last);
    const { time, clean, sectors } = drive.last;
    assert.ok(clean && time > from && time < to, `${id} ${time}`);
    assert.ok(sectors.length === 3 && sectors[0] < sectors[1] && sectors[2] === time);
    assert.equal(drive.best, drive.last);
    assert.ok(drive.bestMarks.length > 350);
  }
  const wild = new Drive(CARS.mk4, circuit());
  lead(wild, 0.8, () => wild.lap === 1 && wild.along > 700);
  assert.ok(wild.clean && wild.behind === undefined);
  // Straight on into the dirt, and then back on the road at the touch of a button.
  Object.assign(wild, { angle: 0, gas: 1, brake: 0 });
  for (let i = 0; i < 900 && wild.clean; i++) wild.advance(1 / 120);
  assert.ok(!wild.clean);
  wild.rescue();
  assert.ok(Math.abs(wild.off) < 0.1 && wild.speed < 0.01 && !wild.clean && wild.lap === 1);
  lead(wild, 0.8, () => wild.last);
  assert.ok(!wild.last.clean && !wild.best);
  wild.grid();
  assert.ok(wild.phase === "ready" && wild.lap === 0 && wild.time === 0 && wild.clean);
});

test("with its aids on, no car spins on a circuit however hard the keys are held", () => {
  for (const id of ["mk2", "mk3", "mk4"])
    for (const levels of [{}, UPGRADES.CLASSES[4].rivals]) {
      const drive = new Drive(UPGRADES.tuned(id, levels), circuit());
      // Across the paddock, which is as good as flat and as wide as it takes.
      drive.vehicle.place(290, -60, 0.6, 14);
      Object.assign(drive, { gas: 1, steer: 1, keys: true });
      let worst = 0;
      for (let i = 0; i < 4 * 120; i++) {
        if (i === 200) drive.steer = -1;
        drive.advance(1 / 120);
        const { speed, sideways } = drive.vehicle;
        if (drive.knock > 0.1) break;
        worst = Math.max(worst, Math.abs(Math.atan2(sideways, Math.max(1, speed))));
      }
      assert.ok(worst < 0.21, `${id} ${JSON.stringify(levels)} slid ${worst}`);
    }
});

test("a crash at Laguna Seca never leaves the track's walls, whatever the car lands on", () => {
  const track = circuit();
  const crosses = ([px, pz], [qx, qz], [ax, az, bx, bz]) => {
    const side = (x1, z1, x2, z2, x, z) => (x2 - x1) * (z - z1) - (z2 - z1) * (x - x1);
    return side(px, pz, qx, qz, ax, az) * side(px, pz, qx, qz, bx, bz) < 0 && side(ax, az, bx, bz, px, pz) * side(ax, az, bx, bz, qx, qz) < 0;
  };
  let hits = 0;
  for (let s = 0; s < track.total; s += 60)
    for (const way of [-0.6, 0.6]) {
      const drive = new Drive(CARS.mk4, track);
      const { x, z, yaw } = track.place(s, 0);
      drive.vehicle.place(x, z, yaw + way, 45);
      Object.assign(drive, { phase: "running", gas: 1 });
      let before = [x, z];
      for (let i = 0; i < 180; i++) {
        drive.advance(1 / 60);
        const now = [drive.vehicle.x, drive.vehicle.z];
        assert.ok(Number.isFinite(now[0] + now[1] + drive.vehicle.position[1]), `at ${s}`);
        assert.ok(!track.wallsNear(...now).some((wall) => crosses(before, now, wall)), `through the wall at ${s}`);
        // Nor does it sink into the ground, on its wheels or on its roof.
        assert.ok(drive.vehicle.position[1] > track.height(...now) - 0.3, `sunk at ${s}`);
        before = now;
      }
      assert.equal(drive.placed, 1, "it was not put back because the arithmetic failed");
      if (drive.knock > 1) hits++;
    }
  assert.ok(hits > 100);
});

test("a manual gearbox changes when it is told to, but never into a gear that would burst the engine", () => {
  const drive = new Drive(CARS.mk4, circuit());
  drive.manual = true;
  lead(drive, 0.7, () => drive.speed > 12);
  assert.equal(drive.gear, 1);
  drive.shift(1);
  drive.advance(0.5);
  assert.equal(drive.gear, 2);
  drive.shift(1);
  drive.advance(0.5);
  drive.vehicle.place(drive.vehicle.x, drive.vehicle.z, drive.vehicle.yaw, 45);
  drive.advance(0.1);
  const { gear } = drive;
  for (let i = 0; i < 4; i++) {
    drive.shift(-1);
    drive.advance(0.2);
  }
  assert.ok(gear === 3 && drive.gear === 3, "still in third");
});

test("a report puts a car on the other side of the strip, facing the same way", () => {
  const mine = new Run(CARS.mk4, even);
  mine.vehicle.place(-20, -612, 2, 8);
  const theirs = new Run(CARS.mk4, even, 1);
  theirs.hear(ONLINE.understood({ car: "mk4", run: ONLINE.report(mine, 0, 0) }).run);
  assert.ok(Math.abs(theirs.vehicle.x - 27) < 0.01 && Math.abs(theirs.vehicle.z + 612) < 0.01);
  assert.ok(Math.abs(theirs.vehicle.yaw + 2) < 0.01 && Math.abs(theirs.vehicle.speed - 8) < 0.1);
});

test("one button does the whole start: tap or hold it into the water, hold for the burnout, let go to stage", () => {
  for (const car of [...Object.values(CARS), UPGRADES.tuned("mk4", everything("mk4"))]) {
    // Held from the very start, it does everything by itself.
    for (const lets of [Infinity, 60]) {
      const run = new Run(car, even, -1, "water");
      run.roll();
      run.held = true;
      let hottest = 0;
      for (let i = 0; i < 60 * 25 && !run.staged; i++) {
        run.advance(1 / 60);
        hottest = Math.max(hottest, run.heat);
        if (run.heat > lets) run.held = false;
      }
      assert.ok(run.staged && hottest > 60 && hottest < 125, `${car.name} ${hottest} ${run.toBeam}`);
      run.advance(2);
      assert.ok(run.staged, "stays there while the button is held");
    }
    // Anywhere in the water will do.
    for (const z of [10, 10.6, 11.2]) {
      const deep = new Run(car, even, -1, "water");
      deep.vehicle.place(0, z, 0);
      deep.advance(0.5);
      assert.ok(deep.inBox);
      deep.gas = deep.lift = true;
      let seconds = 0;
      for (; seconds < 15 && deep.heat < 85; seconds += 1 / 60) deep.advance(1 / 60);
      assert.ok(seconds < 12, `${car.name} at ${z} ${deep.heat}`);
    }
    // Two taps skip the burnout.
    const run = new Run(car, even, -1, "water");
    run.roll();
    run.advance(8);
    assert.ok(run.inBox && !run.pilot && run.speed < 0.2);
    run.roll();
    run.advance(8);
    assert.ok(run.staged && run.heat < 50, car.name);
  }
});

test("after a run the button brakes hard, the wheel is the player’s alone, and nothing limits the speed on the road back", () => {
  for (const car of Object.values(CARS)) {
    const braking = drive(car, dialed(car));
    braking.held = true;
    braking.advance(10);
    assert.ok(braking.speed < 0.1 && braking.gear > 0);
    // No hands on the wheel, no turning off.
    const straight = drive(car, dialed(car));
    straight.vehicle.place(0, COURSE.EXITS[0] + 30, 0, 12);
    straight.advance(1);
    assert.equal(straight.vehicle.controls.steer, 0);
    for (const exit of [0, 1]) {
      const run = drive(car, dialed(car));
      // Two keys, tapped by someone who looks at the road ahead.
      const eyes = new Pilot(COURSE.homeward(-1, exit), { top: 200, corner: 5, brake: 8 });
      let hardest = 0,
        fastest = 0;
      for (let i = 0; i < 60 * 150 && !run.returned; i++) {
        const { yaw, speed, controls, setup } = run.vehicle;
        const was = { ...controls };
        for (let j = 0; j < 40; j++) eyes.drive(run.vehicle);
        const { steer, brake, throttle } = controls;
        Object.assign(controls, was);
        const most = Math.min(setup.lock, (2.6 * 8) / Math.max(1, speed * speed) + 0.045) / setup.lock;
        const off = steer / most;
        run.steer = Math.abs(off) < 0.15 ? 0 : Math.max(-1, Math.min(1, off));
        run.held = brake > 0.1;
        run.gas = throttle > 0;
        fastest = Math.max(fastest, Math.cos(yaw) < -0.9 ? speed : 0);
        run.advance(1 / 60);
        hardest = Math.max(hardest, run.knock);
      }
      assert.ok(fastest * MPH > 80, `${car.name} ${fastest * MPH} mph on the road back`);
      const next = new Run(car, even, -1, "water");
      next.carryOn(run);
      next.roll();
      next.advance(10);
      assert.ok(next.inBox && next.speed < 0.2, `${car.name} ${next.toBeam}`);
      assert.ok(run.returned && hardest === 0, `${car.name} ${exit} ${run.vehicle.x} ${run.vehicle.z} ${hardest}`);
    }
  }
});

test("one button brakes in steady presses, never with flickering brake lights, on the way to the line and home", () => {
  const presses = (run, seconds, each) => {
    let [on, count] = [run.braking, 0];
    for (let i = 0; i < seconds * 60; i++) {
      each();
      if (run.braking !== on) count++;
      on = run.braking;
    }
    return count;
  };
  for (const car of Object.values(CARS)) {
    const run = new Run(car, even, -1, "water");
    run.roll();
    run.held = true;
    const up = presses(run, 20, () => run.advance(1 / 60));
    assert.ok(run.staged && up <= 4, `${car.name} ${up}`);
    const back = drive(car, dialed(car));
    back.send("home");
    const home = presses(back, 90, () => back.returned || back.advance(1 / 60));
    assert.ok(home <= 14, `${car.name} home ${home}`);
  }
  const driver = new Driver(RIVALS.dale, UPGRADES.rivalCar("mk2", UPGRADES.classesFor("mk2")[0]), even, "water");
  assert.ok(presses(driver.run, 25, () => driver.advance(1 / 60)) <= 4 && driver.staged);
});

test("a trigger pushed part of the way gives part of the gas, the brake and the lift", () => {
  const car = CARS.mk4;
  const revs = [0.35, 0.7, 1].map((squeeze) => {
    const run = new Run(car, even);
    run.act();
    Object.assign(run, { gas: true, squeeze });
    run.advance(0.4);
    return run.rpm;
  });
  assert.ok(revs[0] < revs[1] && revs[1] < revs[2], revs.join());
  const stop = (press) => {
    const run = drive(car, dialed(car));
    Object.assign(run, { lift: true, press });
    run.advance(1.5);
    return run.speed;
  };
  assert.ok(stop(1) < stop(0.4) - 5 && stop(0.4) < stop(0) - 1);
  // Easing off a little during a run is neither all of the gas nor the brake.
  const eased = (press) => {
    const run = launch(car);
    run.advance(2);
    Object.assign(run, { lift: press > 0, press: press || 1 });
    run.advance(1);
    return [run.throttle, run.vehicle.controls.brake, run.speed];
  };
  const [full, half, none] = [0, 0.4, 1].map(eased);
  assert.ok(Math.abs(half[0] - 0.6) < 0.02 && half[1] === 0 && none[1] > 0.5);
  assert.ok(full[2] > half[2] && half[2] > none[2]);
});

test("an Xbox controller is read with its dead zones, and a button held since before does nothing", () => {
  const button = (value = 0) => ({ value, pressed: value > 0.5 });
  const pad = { connected: true, mapping: "standard", index: 0, timestamp: 1, axes: [0.05, 0, 0, 0], buttons: Array.from({ length: 17 }, () => button()) };
  const page = { focused: true };
  const { document: hadDocument } = globalThis;
  const had = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  globalThis.document = { hasFocus: () => page.focused };
  Object.defineProperty(globalThis, "navigator", { value: { getGamepads: () => [null, pad] }, configurable: true });
  try {
    const xbox = controller();
    pad.buttons[0] = button(1);
    assert.deepEqual(xbox.read().pressed, [], "held when the page opened");
    pad.buttons[0] = button();
    const still = xbox.read();
    assert.ok(!still.used && still.steer === 0);
    pad.buttons[0] = button(1);
    assert.deepEqual(xbox.read().pressed, ["A"]);
    assert.deepEqual(xbox.read().pressed, []);
    assert.ok(xbox.read().down.has("A"));
    pad.buttons[7] = button(0.5);
    pad.axes = [0.6, 0, 0, -1];
    const driving = xbox.read();
    assert.ok(driving.gas > 0.4 && driving.gas < 0.55 && driving.steer < -0.2 && driving.steer > -0.6 && driving.look[1] === -1);
    pad.axes[0] = 1;
    assert.equal(xbox.read().steer, -1);
    xbox.settle();
    assert.equal(xbox.read().gas, 0);
    pad.buttons[7] = button();
    xbox.read();
    pad.buttons[7] = button(1);
    assert.equal(xbox.read().gas, 1);
    page.focused = false;
    const away = xbox.read();
    assert.ok(!away.used && away.gas === 0 && away.steer === 0);
  } finally {
    globalThis.document = hadDocument;
    Object.defineProperty(globalThis, "navigator", had);
  }
});

test("the picture quality follows a slow graphics card and nothing else", () => {
  const costs = [40, 30, 20, 12, 8]; // ms a picture takes at each level
  const watch = (pace, seconds, gapAt, resting = false) => {
    for (const until = watch.time + seconds * 1000; watch.time < until; ) pace.note((watch.time += gapAt(pace.level)), resting);
    return pace.level;
  };
  watch.time = 1000;

  const quick = makePace(4);
  assert.equal(watch(quick, 20, () => 8), 0);
  assert.equal(watch(quick, 60, () => 42, true), 0, "waiting at the line is not slowness");
  assert.equal(watch(quick, 20, () => 8), 0);

  const slow = makePace(4);
  assert.equal(watch(slow, 30, (level) => costs[level]), 2);
  assert.ok(slow.retry());
  assert.equal(watch(slow, 30, (level) => costs[level]), 2);
  assert.ok(!slow.retry(), "a level that proved too much is not tried again");

  const hiccup = makePace(4);
  assert.equal(watch(hiccup, 2.5, () => 30), 1);
  assert.ok(hiccup.retry());
  assert.equal(watch(hiccup, 20, () => 8), 0);

  assert.equal(watch(makePace(4), 30, () => 33.3), 0, "a display that shows no more pictures is no reason to blur them");
  assert.equal(watch(makePace(4), 60, () => 90), 0);
  assert.equal(watch(makePace(4), 60, (level) => 100 - level * 15), 4);
});
