import type { Driven } from "./driven";

// Five pitch-stabilized loops per bank. Only turbo cars append a valve release.
// Each loop spans a whole number of firing cycles (three per crank revolution).
const anchors = [800, 1600, 2600, 4000, 5600];
const loopSeconds = 0.6;

const engines = {
  mk2: { file: "5m-ge", limiter: 61, cutoff: 0.36 },
  mk3: {
    file: "7m-gte", limiter: 54, cutoff: 0.15, valveHz: 1700, valveRate: 0.88,
    launch: 0.9, recovery: 0.52, whistleHz: 620, sweepHz: 2570, hiss: 1.35,
  },
  mk4: {
    file: "2jz", limiter: 68, cutoff: 0.19, valveHz: 2100, valveRate: 0.72,
    launch: 0.72, recovery: 0.4, whistleHz: 780, sweepHz: 3100, hiss: 1.5,
  },
};
type EngineId = keyof typeof engines;
/** An engine that has died runs down and falls silent. */
const turns = ({ rpm }: Driven) => Math.max(0, Math.min(1, (rpm - 120) / 450));

function createEngine(audio: AudioContext, bank: AudioBuffer, id: EngineId, out: AudioNode = audio.destination) {
  const profile = engines[id];
  const output = audio.createGain();
  output.gain.value = 0;
  output.connect(out);
  const exhaust = audio.createBiquadFilter();
  exhaust.Q.value = -3;
  // The naturally aspirated intake opens up immediately with the throttle.
  const induction = id === "mk2" ? audio.createBiquadFilter() : undefined;
  if (induction) {
    induction.type = "peaking";
    induction.Q.value = 1.4;
    exhaust.connect(induction).connect(output);
  } else {
    exhaust.connect(output);
  }
  const layers = anchors.map((rpm, i) => {
    const source = audio.createBufferSource();
    source.buffer = bank;
    source.loop = true;
    source.loopStart = i * loopSeconds;
    source.loopEnd = (i + 1) * loopSeconds;
    // Keep the 5M's aligned harmonics in phase even before the first RPM update.
    if (induction) source.playbackRate.value = 850 / rpm;
    const level = audio.createGain();
    level.gain.value = 0;
    source.connect(level).connect(exhaust);
    source.start(0, source.loopStart);
    return { source, level, rpm };
  });

  // An aftermarket valve lets the boost out into the open air instead.
  const hiss = audio.createBuffer(1, audio.sampleRate * 0.6, audio.sampleRate);
  const rush = hiss.getChannelData(0);
  for (let i = 0; i < rush.length; i++) rush[i] = Math.random() * 2 - 1;
  function vent(boost: number, size: number, now: number) {
    const release = audio.createBufferSource(),
      nozzle = audio.createBiquadFilter(),
      pressure = audio.createGain();
    release.buffer = hiss;
    nozzle.type = "bandpass";
    nozzle.Q.value = 1.1;
    nozzle.frequency.setValueAtTime(5200 - 700 * size, now);
    nozzle.frequency.exponentialRampToValueAtTime(1500 - 200 * size, now + 0.32);
    pressure.gain.setValueAtTime(0, now);
    pressure.gain.linearRampToValueAtTime(0.4 * boost, now + 0.012);
    pressure.gain.setTargetAtTime(0, now + 0.07, 0.07 + 0.02 * size);
    release.connect(nozzle).connect(pressure).connect(output);
    release.start(now);
  }

  let pulling = false;
  return (run: Driven, muted: boolean) => {
    const { car } = run;
    const { turbo = 0, ic = 0, exhaust: pipe = 0 } = run.car.kit ?? {};
    const now = audio.currentTime;
    const active = (car.engine ?? car.id) === id && !muted;
    output.gain.setTargetAtTime(active ? (1 + 0.12 * pipe) * turns(run) : 0, now, 0.008);
    const { loaded } = run;
    const shut = active && pulling && !loaded && run.boost > 0.25;
    if (shut && ic) vent(run.boost, turbo, now);
    else if (shut && "valveHz" in profile) {
      const release = audio.createBufferSource();
      const pressure = audio.createGain();
      // The stock bypass valve vents back into the intake, muffling the sharp chirp.
      const intake = audio.createBiquadFilter();
      intake.type = "lowpass";
      intake.frequency.value = profile.valveHz;
      intake.Q.value = -4;
      pressure.gain.setValueAtTime(0.32 * run.boost, now);
      pressure.gain.setTargetAtTime(0, now + 0.14, 0.085);
      release.buffer = bank;
      release.playbackRate.value = profile.valveRate;
      release.connect(intake).connect(pressure).connect(output);
      release.start(now, anchors.length * loopSeconds);
    }
    pulling = active && loaded;
    if (!active) return;

    const staged = run.phase === "countdown" || run.phase === "green";
    const limit = run.throttle > 0.5 && !run.shiftTime && run.rpm >= run.car.drive.redline - 40;
    const cut = limit && Math.sin(now * profile.limiter) > 0;
    const flutter = induction && loaded ? 0 : 8 * Math.sin(now * 17);
    const rpm = run.rpm + (cut ? -95 : flutter);
    // Keep the factory muffler subdued at idle and let harmonics open up under load.
    const revs = rpm / run.car.drive.redline;
    if (induction) {
      induction.frequency.setTargetAtTime(480 + 600 * revs, now, 0.025);
      induction.gain.setTargetAtTime(loaded && !cut ? 4 * revs : 0, now, 0.012);
    }
    const pull = induction ? 0.49 + 0.17 * revs : 0.55 + 0.14 * run.boost;
    const drive = cut ? 0.21 : loaded ? 0.24 + (pull - 0.24) * run.throttle : (staged ? 0.26 : 0.2) + 0.14 * run.throttle;
    const cutoff = loaded && !cut ? 540 + rpm * profile.cutoff : 240 + rpm * 0.1;
    exhaust.frequency.setTargetAtTime(cutoff * (1 + 0.28 * pipe), now, 0.025);

    // Crossfade only the neighboring recordings while both track the same firing rate.
    let low = 0;
    while (low < anchors.length - 2 && rpm > anchors[low + 1]) low++;
    const blend = Math.max(0, Math.min(1, (rpm - anchors[low]) / (anchors[low + 1] - anchors[low])));
    layers.forEach((layer, i) => {
      const weight = i === low ? 1 - blend : i === low + 1 ? blend : 0;
      layer.source.playbackRate.setTargetAtTime(rpm / layer.rpm, now, 0.018);
      // Correlated 5M loops add in amplitude, so use a linear crossfade.
      const gain = induction ? weight : Math.sqrt(weight);
      layer.level.gain.setTargetAtTime(drive * gain, now, limit ? 0.006 : 0.015);
    });
  };
}

// One crank revolution gives three firing pulses on a four-stroke inline six.
// A second, quieter crank-frequency voice adds the low mechanical note.
export function engineSound(roaming = false, rain = false) {
  const audio = new AudioContext();
  const volume = audio.createGain();
  volume.gain.value = 0;
  volume.connect(audio.destination);
  const filter = audio.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = 0.6;
  const synth = audio.createGain();
  filter.connect(synth).connect(volume);
  const exhaust = audio.createOscillator(),
    crank = audio.createOscillator();
  const wave = new Float32Array([
    0, 0.26, 0.14, 1, 0.04, 0.12, 0.67, 0.08, 0.14, 0.31, 0.08, 0.14, 0.3, 0.04, 0.04, 0.16,
  ]);
  exhaust.setPeriodicWave(audio.createPeriodicWave(new Float32Array(wave.length), wave));
  crank.type = "triangle";
  const bass = audio.createGain();
  bass.gain.value = 0.41;
  crank.connect(bass).connect(filter);
  exhaust.connect(filter);
  exhaust.start();
  crank.start();
  // Air rushing through the compressor, heard only on a turbocharged car.
  const air = audio.createBufferSource(),
    whistle = audio.createBiquadFilter(),
    spool = audio.createGain();
  air.buffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
  const noise = air.buffer.getChannelData(0);
  for (let i = 0; i < noise.length; i++) noise[i] = Math.random() * 2 - 1;
  air.loop = true;
  whistle.type = "bandpass";
  whistle.Q.value = 14;
  spool.gain.value = 0;
  air.connect(whistle).connect(spool).connect(volume);
  // Tires crying against the road.
  const tread = audio.createBiquadFilter(),
    squeal = audio.createGain();
  tread.type = "bandpass";
  tread.Q.value = 9;
  squeal.gain.value = 0;
  air.connect(tread).connect(squeal).connect(audio.destination);
  // The wind round the car, the ribs of a curb and what is thrown up beside the road.
  const gust = audio.createBiquadFilter(),
    wind = audio.createGain(),
    ribs = audio.createOscillator(),
    rumble = audio.createGain(),
    grit = audio.createBiquadFilter(),
    crunch = audio.createGain();
  gust.type = "lowpass";
  grit.type = "bandpass";
  grit.Q.value = 0.7;
  ribs.type = "sawtooth";
  for (const level of [wind, rumble, crunch]) level.gain.value = 0;
  if (roaming) {
    air.connect(gust).connect(wind).connect(audio.destination);
    air.connect(grit).connect(crunch).connect(audio.destination);
    const soft = audio.createBiquadFilter();
    soft.type = "lowpass";
    soft.frequency.value = 260;
    ribs.connect(soft).connect(rumble).connect(audio.destination);
    ribs.start();
  }
  // Rain on the roof and the road, and the water that the tires throw up.
  const shower = audio.createGain(),
    spray = audio.createGain(),
    jet = audio.createBiquadFilter();
  shower.gain.value = spray.gain.value = 0;
  if (rain) {
    // Longer than the other noise, or one would hear it repeat.
    const drops = audio.createBufferSource(), rate = audio.sampleRate;
    drops.buffer = audio.createBuffer(2, rate * 5, rate);
    for (let side = 0; side < 2; side++) {
      const patter = drops.buffer.getChannelData(side);
      for (let i = 0; i < patter.length; i++) patter[i] = 0.16 * (Math.random() * 2 - 1);
      for (let i = 0; i < 1600; i++) {
        const at = Math.floor(Math.random() * patter.length), loud = 0.9 * Math.random() ** 3, long = rate * (0.0006 + 0.0016 * Math.random());
        for (let n = 0; n < long * 5; n++) patter[(at + n) % patter.length] += loud * (Math.random() * 2 - 1) * Math.exp(-n / long);
      }
    }
    drops.loop = true;
    const soft = audio.createBiquadFilter();
    soft.type = "lowpass";
    soft.frequency.value = 5200;
    drops.connect(soft).connect(shower).connect(audio.destination);
    drops.start();
    jet.type = "bandpass";
    jet.Q.value = 0.5;
    air.connect(jet).connect(spray).connect(audio.destination);
  }
  air.start();
  const sampled = new Map<EngineId, ReturnType<typeof createEngine>>();
  // The car in the other lane, to the right and quieter with distance.
  const others = new Map<EngineId, ReturnType<typeof createEngine>>();
  const beside = audio.createStereoPanner(),
    far = audio.createGain();
  beside.pan.value = 0.55;
  far.gain.value = 0;
  far.connect(beside).connect(audio.destination);
  // On a circuit any number of cars can be heard, each from where it is.
  const banks = new Map<EngineId, AudioBuffer>();
  const pack: { near: GainNode; side: StereoPannerNode; id?: EngineId; update?: ReturnType<typeof createEngine> }[] = [];
  function voice(i: number) {
    if (!pack[i]) {
      const near = audio.createGain(), side = audio.createStereoPanner();
      near.gain.value = 0;
      near.connect(side).connect(audio.destination);
      pack[i] = { near, side };
    }
    return pack[i];
  }
  const requested = new Set<EngineId>();
  const controller = new AbortController();
  async function loadBank(id: EngineId) {
    requested.add(id);
    try {
      const response = await fetch(`/drag/${engines[id].file}.wav`, { signal: controller.signal });
      if (!response.ok) return;
      const bank = await audio.decodeAudioData(await response.arrayBuffer());
      if (!controller.signal.aborted) {
        banks.set(id, bank);
        sampled.set(id, createEngine(audio, bank, id));
        others.set(id, createEngine(audio, bank, id, far));
      }
    } catch {
      // Leave the synthesized engine running if offline or decoding fails.
    }
  }
  // Metal that folds: a thud, tearing, and every panel ringing on its own; and glass that falls on the road.
  const made = (seconds: number, draw: (t: number, i: number) => number) => {
    const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * seconds), audio.sampleRate), data = buffer.getChannelData(0);
    let most = 0;
    for (let i = 0; i < data.length; i++) most = Math.max(most, Math.abs((data[i] = draw(i / audio.sampleRate, i))));
    for (let i = 0; i < data.length; i++) data[i] /= most || 1;
    return buffer;
  };
  let crunch_: AudioBuffer | undefined, tinkle: AudioBuffer | undefined;
  const heard = new WeakMap<object, { energy: number; glass: number; tires: number; due: number; at: number }>();
  const grind = audio.createBiquadFilter(),
    grinding = audio.createGain();
  grind.type = "bandpass";
  grind.Q.value = 2.2;
  grinding.gain.value = 0;
  air.connect(grind).connect(grinding).connect(audio.destination);
  function play(buffer: AudioBuffer, loud: number, rate: number, low = 20000) {
    const source = audio.createBufferSource(), level = audio.createGain(), dull = audio.createBiquadFilter();
    source.buffer = buffer;
    source.playbackRate.value = rate * (0.9 + 0.2 * Math.random());
    dull.type = "lowpass";
    dull.frequency.value = low;
    level.gain.value = loud;
    source.connect(dull).connect(level).connect(audio.destination);
    source.start();
  }
  /** What is heard of a car that breaks, from so many metres away. */
  function wreck(run: Driven, far: number) {
    const { damage } = run.vehicle;
    if (!damage) return false;
    const now = audio.currentTime, glass = damage.glass.filter((v, i) => v > (i ? 0.5 : 0.05)).length;
    const before = heard.get(run) ?? { energy: damage.energy, glass, tires: damage.tires, due: 0, at: 0 };
    const near = 1 / Math.hypot(1, far / 9);
    before.due = Math.max(0, before.due + damage.energy - before.energy);
    let struck = false;
    if (before.due > 250 && now - before.at > 0.09) {
      const tones = Array.from({ length: 14 }, (_, i) => ({ hz: 90 + 190 * i * (0.7 + 0.6 * Math.random()), fade: 5 + 2.4 * i, loud: 0.5 / (1 + 0.35 * i), from: 0.13 * Math.random() }));
      let rough = 0;
      crunch_ ??= made(0.9, (t) => {
        rough += (Math.random() * 2 - 1 - rough) * 0.35;
        const tear = rough * (Math.random() < 0.06 ? 2.6 : 1) * Math.exp(-t * 7) * (0.55 + 0.45 * Math.sin(t * 190 + 9 * Math.sin(t * 33)));
        return 1.5 * Math.sin(2 * Math.PI * 46 * t) * Math.exp(-t * 15) + 1.6 * tear + tones.reduce((sum, { hz, fade, loud, from }) => sum + (t > from ? 0.34 * loud * Math.sin(2 * Math.PI * hz * (t - from)) * Math.exp(-(t - from) * fade) : 0), 0);
      });
      play(crunch_, Math.min(1, 0.16 + Math.sqrt(before.due / 130e3)) * near, 1.35 - 0.5 * Math.min(1, before.due / 90e3), 900 + 9000 * near);
      before.due = 0;
      before.at = now;
      struck = true;
    }
    if (glass > before.glass) {
      const bits = Array.from({ length: 60 }, () => ({ from: 0.03 + 0.9 * Math.random() ** 1.6, hz: 2600 + 5200 * Math.random(), loud: Math.random() }));
      tinkle ??= made(1.3, (t) => 0.5 * (Math.random() * 2 - 1) * Math.exp(-t * 28) + bits.reduce((sum, { from, hz, loud }) => sum + (t > from && t < from + 0.12 ? 0.3 * loud * Math.sin(2 * Math.PI * hz * (t - from)) * Math.exp(-(t - from) * 48) : 0), 0));
      play(tinkle, 0.5 * near, 1);
    }
    if (damage.tires > before.tires) play(hissed(), 0.8 * near, 1);
    Object.assign(before, { energy: damage.energy, glass, tires: damage.tires });
    heard.set(run, before);
    return struck;
  }
  let bang: AudioBuffer | undefined;
  const hissed = () => (bang ??= made(0.8, (t) => (Math.random() * 2 - 1) * (Math.exp(-t * 60) + 0.22 * Math.exp(-t * 5))));

  let lamp = -1;
  let rotor = 0;
  let lastUpdate = audio.currentTime;
  return {
    update(run: Driven, muted: boolean, foe?: Driven, field: readonly Driven[] = []) {
      const now = audio.currentTime;
      const id = run.car.engine ?? run.car.id;
      const profile = engines[id];
      for (const bank of [id, foe?.car.engine ?? foe?.car.id ?? id]) if (!requested.has(bank) && !muted) void loadBank(bank);
      for (const update of sampled.values()) update(run, muted);
      if (foe) {
        for (const update of others.values()) update(foe, muted);
        far.gain.setTargetAtTime(0.5 / Math.hypot(1, (foe.vehicle.z - run.vehicle.z) / 9, (Math.abs(foe.vehicle.x - run.vehicle.x) - 7) / 9), now, 0.05);
      }
      for (let i = 0; i < Math.max(pack.length, field.length); i++) {
        const other = field[i], one = voice(i);
        if (!other) {
          one.near.gain.setTargetAtTime(0, now, 0.05);
          continue;
        }
        const engine = other.car.engine ?? other.car.id, bank = banks.get(engine);
        if (!requested.has(engine) && !muted) void loadBank(engine);
        if (bank && one.id !== engine) {
          // Another car has taken this place: its own engine, and silence from the one before.
          one.near.disconnect();
          one.near = audio.createGain();
          one.near.gain.value = 0;
          one.near.connect(one.side);
          Object.assign(one, { id: engine, update: createEngine(audio, bank, engine, one.near) });
        }
        one.update?.(other, muted);
        const { right } = run.vehicle;
        const [dx, dz] = [other.vehicle.x - run.vehicle.x, other.vehicle.z - run.vehicle.z], far_ = Math.hypot(dx, dz);
        one.side.pan.setTargetAtTime((0.75 * (dx * right[0] + dz * right[2])) / Math.max(4, far_), now, 0.06);
        one.near.gain.setTargetAtTime(muted ? 0 : (0.42 / Math.hypot(1, far_ / 9)) * Math.max(0, 1 - far_ / 260), now, 0.05);
      }
      synth.gain.setTargetAtTime(sampled.has(id) ? 0 : 1, now, 0.015);
      const { loaded, vehicle } = run;
      const limit = run.rpm >= run.car.drive.redline - 40;
      volume.gain.setTargetAtTime(muted ? 0 : (loaded ? 0.21 : 0.09) * turns(run), now, 0.03);
      const rpm = run.rpm + (limit ? 140 * Math.sin(now * 60) : 11 * Math.sin(now * 19));
      exhaust.frequency.setTargetAtTime(rpm / 60, now, 0.024);
      crank.frequency.setTargetAtTime(rpm / 30.23, now, 0.035);
      filter.frequency.setTargetAtTime((loaded ? 0.39 : 0.22) * rpm, now, 0.035);
      // Any tire past its limit cries, whether it spins, locks or slides sideways. Wet ones only hiss.
      const rub = Math.max(...vehicle.wheels.map((wheel) => (wheel.slip > 1.25 && wheel.load > 200 ? Math.hypot(wheel.slide, wheel.vSide) * (1 - 0.7 * wheel.wet) : 0)));
      const slide = rub > 0.6 && !muted ? Math.min(1, rub / 4) : 0;
      tread.frequency.setTargetAtTime(760 + 45 * Math.min(9, rub) + 50 * Math.sin(now * 31), now, 0.03);
      squeal.gain.setTargetAtTime(0.42 * slide, now, 0.05);
      if (roaming) {
        const fast = Math.hypot(vehicle.speed, vehicle.sideways);
        const on = (what: string) => (muted ? 0 : vehicle.wheels.reduce((sum, wheel) => sum + (wheel.load > 200 && wheel.ground.surface.feel === what ? 0.25 : 0), 0));
        gust.frequency.setTargetAtTime(180 + 11 * fast, now, 0.1);
        wind.gain.setTargetAtTime(muted ? 0 : 0.34 * Math.min(1, fast / 62) ** 2, now, 0.1);
        ribs.frequency.setTargetAtTime(14 + 1.9 * fast, now, 0.02);
        rumble.gain.setTargetAtTime(0.5 * Math.sqrt(on("curb")) * Math.min(1, fast / 14), now, 0.015);
        grit.frequency.setTargetAtTime(420 + 16 * fast, now, 0.05);
        crunch.gain.setTargetAtTime(0.8 * Math.sqrt(on("loose")) * Math.min(1, fast / 18), now, 0.04);
      }
      if (rain) {
        const fast = Math.abs(vehicle.speed), wet = vehicle.wheels.reduce((sum, wheel) => sum + (wheel.load > 200 ? wheel.wet / 4 : 0), 0);
        shower.gain.setTargetAtTime(muted ? 0 : 0.2, now, 0.3);
        jet.frequency.setTargetAtTime(1500 + 32 * fast, now, 0.1);
        spray.gain.setTargetAtTime(muted ? 0 : 0.2 * wet * Math.min(1, fast / 45), now, 0.1);
      }
      const dt = now - lastUpdate;
      lastUpdate = now;
      // Bigger turbos sing lower and louder.
      const size = run.car.kit?.turbo ?? 0;
      const blower = "whistleHz" in profile ? profile : size ? engines.mk3 : undefined;
      if (blower) {
        // Boost builds quickly off the line. Let the compressor note keep climbing
        // with exhaust flow, retaining some shaft speed during the shift cut.
        const flow = Math.min(1, run.rpm / run.car.drive.redline);
        const target = run.boost * (0.55 + 0.45 * flow);
        const inertia = target < rotor ? 0.18 : run.gear === 1 ? blower.launch : blower.recovery;
        rotor += (target - rotor) * (1 - Math.exp(-dt / inertia));
        whistle.frequency.setTargetAtTime((blower.whistleHz + blower.sweepHz * rotor) * (1 - 0.09 * size), now, 0.04);
        spool.gain.setTargetAtTime((loaded ? blower.hiss * (1 + 0.25 * size) : 0.35) * rotor ** 1.6, now, loaded ? 0.12 : 0.04);
      } else {
        rotor = 0;
        spool.gain.setTargetAtTime(0, now, 0.008);
      }
      const around = foe ? [foe, ...field] : field;
      let struck = false;
      if (!muted) {
        struck = wreck(run, 0);
        for (const other of around) wreck(other, Math.hypot(other.vehicle.x - run.vehicle.x, other.vehicle.z - run.vehicle.z));
      }
      const { touch } = vehicle.damage ?? {};
      grind.frequency.setTargetAtTime(700 + 50 * Math.min(40, touch?.slide ?? 0), now, 0.03);
      grinding.gain.setTargetAtTime(muted || !touch?.power || touch.slide < 1 ? 0 : Math.min(0.9, Math.sqrt(touch.power / 90e3)), now, 0.03);
      if (run.knock > 0.6 && !muted && !struck) {
        // A dull thump and a scrape of metal.
        const scrape = audio.createBufferSource(),
          muffle = audio.createBiquadFilter(),
          level = audio.createGain();
        scrape.buffer = air.buffer;
        muffle.type = "lowpass";
        muffle.frequency.setValueAtTime(900, now);
        muffle.frequency.exponentialRampToValueAtTime(120, now + 0.3);
        level.gain.setValueAtTime(Math.min(1, run.knock / 8), now);
        level.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
        scrape.connect(muffle).connect(level).connect(audio.destination);
        scrape.start(now, 0, 0.45);
      }
      run.knock = 0;
      if (run.light !== lamp && run.light >= 0 && !muted) {
        const tone = audio.createOscillator(),
          level = audio.createGain();
        tone.frequency.value = run.light === 3 ? 1200 : run.light === 4 ? 220 : 670;
        tone.connect(level).connect(audio.destination);
        level.gain.setValueAtTime(0.072, now);
        level.gain.exponentialRampToValueAtTime(0.0001, now + (run.light < 3 ? 0.15 : 0.48));
        tone.start();
        tone.stop(now + 0.5);
      }
      lamp = run.light;
    },
    resume() {
      void audio.resume();
    },
    dispose() {
      controller.abort();
      void audio.close();
    },
  };
}
