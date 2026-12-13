/** All sound is made here from noise and two tones. Browsers keep it silent until somebody presses something. */
const KEPT = 'five-curves-quiet';

export function makeSound() {
  let on = localStorage.getItem(KEPT) !== 'yes';
  let box: { context: AudioContext; out: GainNode; hiss: GainNode; tone: BiquadFilterNode; hum: GainNode; pitch: OscillatorNode; noise: AudioBuffer } | null = null;

  function open() {
    if (box || !on) return;
    const context = new AudioContext(), out = context.createGain();
    out.gain.value = 0.5;
    out.connect(context.destination);
    const noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate), data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const road = context.createBufferSource(), tone = context.createBiquadFilter(), hiss = context.createGain(), pitch = context.createOscillator(), hum = context.createGain();
    road.buffer = noise;
    road.loop = true;
    tone.type = 'lowpass';
    hiss.gain.value = hum.gain.value = 0;
    pitch.type = 'triangle';
    road.connect(tone).connect(hiss).connect(out);
    pitch.connect(hum).connect(out);
    road.start();
    pitch.start();
    box = { context, out, hiss, tone, hum, pitch, noise };
  }

  function burst(low: number, high: number, long: number, loud: number) {
    if (!box || !on) return;
    const { context, out, noise } = box, now = context.currentTime, source = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain();
    source.buffer = noise;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(high, now);
    filter.frequency.exponentialRampToValueAtTime(low, now + long);
    gain.gain.setValueAtTime(loud, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + long);
    source.connect(filter).connect(gain).connect(out);
    source.start(now, Math.random());
    source.stop(now + long);
  }
  function knock(from: number, to: number, long: number, loud: number) {
    if (!box || !on) return;
    const { context, out } = box, now = context.currentTime, tone = context.createOscillator(), gain = context.createGain();
    tone.frequency.setValueAtTime(from, now);
    tone.frequency.exponentialRampToValueAtTime(to, now + long);
    gain.gain.setValueAtTime(loud, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + long);
    tone.connect(gain).connect(out);
    tone.start(now);
    tone.stop(now + long);
  }

  // Opening the sound system takes a tenth of a second. Done now, it can't stall the first press.
  setTimeout(open, 150);

  return {
    get on() { return on; },
    set(next: boolean) {
      on = next;
      localStorage.setItem(KEPT, on ? 'no' : 'yes');
      open();
      if (box) box.out.gain.value = on ? 0.5 : 0;
    },
    /** Tyres and engine, for a speed and a sideways speed in m/s. */
    road(speed: number, slip: number) {
      if (!box) return;
      const now = box.context.currentTime;
      box.hiss.gain.setTargetAtTime(speed < 0.5 ? 0 : 0.05 + Math.min(0.28, slip * 0.12), now, 0.06);
      box.tone.frequency.setTargetAtTime(280 + speed * 22 + slip * 500, now, 0.06);
      box.hum.gain.setTargetAtTime(speed < 0.5 ? 0 : 0.07, now, 0.06);
      box.pitch.frequency.setTargetAtTime(42 + speed * 1.9, now, 0.1);
    },
    /** Call this straight from a hand's event, which is when browsers allow sound to start. */
    allow() { if (on && box?.context.state === 'suspended') void box.context.resume(); },
    press() {
      knock(190, 55, 0.16, 0.9);
      burst(200, 4000, 0.07, 0.4);
    },
    paint() { burst(700, 2600, 0.16, 0.12); },
    thud() { knock(95, 32, 0.5, 1.1); burst(90, 1500, 0.9, 0.7); },
  };
}
export type Sound = ReturnType<typeof makeSound>;
