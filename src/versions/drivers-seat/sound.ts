/**
 * Everything you hear, made in the browser from a few oscillators and some noise: engine, tires, wind,
 * wipers, and time being pulled about. Silent until someone taps the sound button.
 */
export interface Hearing {
  /** Speed in m/s, gas pedal 0 to 1, how hard the tires slide 0 to 1, and how deep in the snow 0 to 1. */
  speed: number;
  gas: number;
  slide: number;
  /** How hard the anti-lock brakes are working, 0 to 1. */
  lockup: number;
  snow: number;
  /** How fast time runs: 1 is normal, 0 is stopped, negative is backwards. */
  pace: number;
  /** 0 is glare ice, 1 a dry road. */
  rough: number;
}

export interface Sound {
  readonly on: boolean;
  toggle(): void;
  update(now: Hearing): void;
  /** The blade going over the glass. */
  wipe(): void;
  /** A click of a switch or a notch, and the soft thump of landing in snow. */
  click(): void;
  thump(strength: number): void;
}

const LOUD = 0.55;

export function makeSound(): Sound {
  let context: AudioContext | null = null, master: GainNode, on = false;
  let parts: ReturnType<typeof build> | null = null;

  /** Two seconds of noise. `brown` leans towards the low end, like a road under a floor. */
  function noise(c: AudioContext, brown: number) {
    const buffer = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), data = buffer.getChannelData(0);
    let low = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      low = (low + 0.02 * white) / 1.02;
      data[i] = white * (1 - brown) + low * 3.5 * brown;
    }
    return buffer;
  }

  function build(c: AudioContext) {
    master = c.createGain();
    master.gain.value = 0;
    const calm = c.createDynamicsCompressor();
    // One filter over everything, closed when time stops, as if you'd gone under water.
    const veil = c.createBiquadFilter();
    veil.type = 'lowpass';
    veil.frequency.value = 9000;
    veil.connect(calm).connect(master).connect(c.destination);

    const layer = (buffer: AudioBuffer, type: BiquadFilterType, frequency: number, q: number) => {
      const source = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain();
      source.buffer = buffer;
      source.loop = true;
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(veil);
      source.start(0, Math.random() * 2);
      return { source, filter, gain };
    };
    const brown = noise(c, 0.92), white = noise(c, 0);
    const road = layer(brown, 'lowpass', 220, 0.5), crunch = layer(white, 'bandpass', 900, 0.7), wind = layer(brown, 'bandpass', 520, 0.6);
    const hiss = layer(white, 'bandpass', 2600, 1.1), fan = layer(brown, 'bandpass', 310, 1.4), plough = layer(brown, 'lowpass', 700, 0.4);

    // Four cylinders: the firing note, its octave, and half of it, a hair out of tune with each other.
    const engine = c.createGain(), box = c.createBiquadFilter();
    box.type = 'lowpass';
    box.frequency.value = 240;
    box.Q.value = 1.2;
    engine.gain.value = 0;
    const notes = ([['sawtooth', 1, 0.34], ['triangle', 0.5, 0.6], ['sine', 2.01, 0.16], ['triangle', 0.25, 0.34]] as const).map(([type, times, level]) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = type;
      g.gain.value = level;
      o.connect(g).connect(box);
      o.start();
      return { o, times };
    });
    box.connect(engine).connect(veil);

    // The low note that stays when time stands still, and the rush of it being pulled.
    const still = c.createGain();
    still.gain.value = 0;
    for (const [hz, level] of [[55, 0.5], [82.5, 0.22], [110.4, 0.12]]) {
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.value = hz;
      g.gain.value = level;
      o.connect(g).connect(still);
      o.start();
    }
    still.connect(calm);
    const rush = layer(white, 'bandpass', 700, 2.2);
    rush.gain.disconnect();
    rush.gain.connect(calm);
    // Anti-lock brakes: a dull knock under your foot, a dozen times a second.
    const knock = layer(brown, 'bandpass', 150, 1.6), beat = c.createGain(), clack = c.createOscillator();
    beat.gain.value = 0;
    clack.type = 'sawtooth';
    clack.frequency.value = 12.7;
    clack.connect(beat);
    beat.connect(knock.gain.gain);
    clack.start();
    return { veil, beat, road, crunch, wind, hiss, fan, plough, engine, box, notes, still, rush, white };
  }

  const to = (param: AudioParam, value: number, quick = 0.06) => param.setTargetAtTime(value, context!.currentTime, quick);

  /** A short burst of filtered noise. */
  function burst(hz: number, q: number, level: number, seconds: number, rise = 0.004) {
    if (!context || !parts || !on) return;
    const source = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain(), now = context.currentTime;
    source.buffer = parts.white;
    filter.type = 'bandpass';
    filter.frequency.value = hz;
    filter.Q.value = q;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(level, now + rise);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
    source.connect(filter).connect(gain).connect(master);
    source.start(now, Math.random());
    source.stop(now + seconds + 0.05);
  }

  return {
    get on() { return on; },
    toggle() {
      on = !on;
      if (on && !context) {
        context = new AudioContext();
        parts = build(context);
      }
      if (!context) return;
      void context.resume();
      to(master.gain, on ? LOUD : 0, 0.12);
    },
    update({ speed, gas, slide, lockup, snow, pace, rough }) {
      if (!context || !parts || !on) return;
      const p = parts, live = Math.min(1, Math.abs(pace)), v = Math.min(1, speed / 28);
      // An automatic with four gears, so the note climbs and drops as you speed up.
      const gear = speed < 5 ? 1 : speed < 10 ? 1.9 : speed < 18 ? 2.9 : 4;
      const turns = Math.max(760, (speed / gear) * 400 + 620 + gas * 420), hz = (turns / 60) * 2 * (0.25 + 0.75 * live);
      for (const { o, times } of p.notes) to(o.frequency, hz * times, 0.08);
      to(p.engine.gain, (0.1 + 0.17 * gas) * live);
      to(p.box.frequency, 170 + turns * 0.06 + gas * 420);
      to(p.road.gain.gain, (0.15 + 0.75 * v) * live * (1 - 0.5 * slide));
      to(p.road.filter.frequency, 130 + 260 * v + 160 * rough);
      to(p.road.source.playbackRate, 0.6 + 0.7 * v * live);
      to(p.crunch.gain.gain, 0.05 * v * live * (1 - slide) * (0.4 + 0.6 * rough));
      to(p.wind.gain.gain, 0.5 * v * v * live);
      to(p.wind.filter.frequency, 380 + 520 * v);
      to(p.hiss.gain.gain, 0.42 * slide * v * live, 0.04);
      to(p.hiss.filter.frequency, 1700 + 1500 * slide);
      to(p.beat.gain, 1.1 * lockup * live, 0.05);
      to(p.plough.gain.gain, 1.5 * snow * Math.min(1, speed / 8) * live, 0.03);
      to(p.fan.gain.gain, 0.16);
      to(p.veil.frequency, pace === 1 ? 9000 : 260 + 5200 * live ** 1.5, 0.1);
      to(p.still.gain, pace === 0 ? 0.11 : 0.05 * (1 - live), 0.3);
      const pulled = pace !== 1 && pace !== 0 ? Math.min(1, Math.abs(pace) / 2.5) : 0;
      to(p.rush.gain.gain, 0.12 * pulled, 0.05);
      to(p.rush.filter.frequency, 420 + 900 * pulled + (pace > 0 ? 350 : 0), 0.08);
    },
    wipe() {
      burst(420, 1.4, 0.05, 0.5, 0.2);
    },
    click() {
      burst(2400, 3, 0.14, 0.035, 0.001);
    },
    thump(strength) {
      burst(90, 0.8, 0.9 * strength, 0.5, 0.01);
    },
  };
}
