/** Soft mining-hall ambience made with Web Audio: fan whine and motor buzz over
 * a steady rush of air. The tones lead; noise on its own sounds like wind. */

const LEVEL = 0.07;
const FADE_IN = 1.8;
const LOOP_SECONDS = 4;

/** Fan speed in turns per second (about 6,000 rpm) and blades per fan. */
const TURNS = 100;
const BLADES = 7;

/** White noise: even from moment to moment, and it loops without a click. */
function whiteNoise(ctx: BaseAudioContext) {
  const length = Math.floor(ctx.sampleRate * LOOP_SECONDS);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const out = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) out[i] = Math.random() * 2 - 1;
  return buffer;
}

export function buildMinerSound(ctx: BaseAudioContext) {
  const master = ctx.createGain();
  master.gain.setValueAtTime(0, ctx.currentTime);
  master.gain.linearRampToValueAtTime(LEVEL, ctx.currentTime + FADE_IN);
  master.connect(ctx.destination);

  const filter = (type: BiquadFilterType, frequency: number, q = 0.7) => {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    return node;
  };
  const tone = (
    type: OscillatorType,
    frequency: number,
    level: number,
    out: AudioNode | AudioParam,
  ) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = frequency;
    const gain = ctx.createGain();
    gain.gain.value = level;
    osc.connect(gain);
    if (out instanceof AudioParam) gain.connect(out);
    else gain.connect(out);
    osc.start();
  };

  // Motor buzz.
  const motor = filter("lowpass", 900);
  motor.connect(master);
  tone("sawtooth", TURNS, 0.15, motor);
  tone("sawtooth", TURNS * 1.012, 0.04, motor);

  // Blade whine: several fans at slightly different speeds.
  const whine = filter("lowpass", 2400);
  whine.connect(master);
  for (const speed of [0.985, 1, 1.009, 1.021]) {
    tone("sawtooth", TURNS * BLADES * speed, 0.09, whine);
  }
  tone("sine", 2830, 0.012, master);

  // Air through the machine, chopped by the fan so it stays mechanical.
  const air = ctx.createBufferSource();
  air.buffer = whiteNoise(ctx);
  air.loop = true;
  const chop = ctx.createGain();
  chop.gain.value = 0.14;
  tone("sine", TURNS, 0.05, chop.gain);
  air
    .connect(filter("highpass", 500))
    .connect(filter("bandpass", 1500, 0.5))
    .connect(chop)
    .connect(master);
  air.start();

  return master;
}
