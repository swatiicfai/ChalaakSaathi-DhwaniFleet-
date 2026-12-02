const fs = require('fs');
const path = require('path');

/**
 * Generates calibrated 16kHz 16-bit PCM WAV acoustic reference fixtures
 * modeling 85+ dB Indian cold-storage diesel truck yard noise profiles
 * (multi-harmonic diesel firing order + exhaust sub-bass + air-horn burst + dock clatter).
 */
const OUT_DIR = path.join(__dirname, '..', 'public', 'audio');
fs.mkdirSync(OUT_DIR, { recursive: true });

function writeWav16k(filename, floatSamples) {
  const sampleRate = 16000;
  const numSamples = floatSamples.length;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20);  // PCM format
  buf.writeUInt16LE(1, 22);  // Mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, floatSamples[i]));
    buf.writeInt16LE(s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), 44 + i * 2);
  }

  const outPath = path.join(OUT_DIR, filename);
  fs.writeFileSync(outPath, buf);
  return outPath;
}

// Deterministic pseudo-random for reproducible calibration fixtures
let seed = 424242;
function nextRand() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return (seed / 0xffffffff) * 2 - 1;
}

function buildDieselYardProfile(seconds = 4) {
  const sr = 16000;
  const len = sr * seconds;
  const out = new Float32Array(len);
  let lp = 0;

  for (let i = 0; i < len; i++) {
    const t = i / sr;
    // 12-cylinder diesel firing harmonics (46 Hz fundamental + 92 Hz + 138 Hz)
    const diesel =
      0.34 * Math.sin(2 * Math.PI * 46 * t) +
      0.21 * Math.sin(2 * Math.PI * 92 * t + 0.4) +
      0.12 * Math.sin(2 * Math.PI * 138 * t + 0.9);

    // Filtered pink/brown dockyard rumble
    const white = nextRand();
    lp = lp * 0.92 + white * 0.08;
    const dock = lp * 0.35 + white * 0.04;

    // Periodic pneumatic air horn burst at t = 1.2s..2.0s (370 Hz + 440 Hz)
    let horn = 0;
    if (t >= 1.2 && t <= 2.0) {
      const env = Math.sin(((t - 1.2) / 0.8) * Math.PI);
      horn = env * (0.28 * Math.sin(2 * Math.PI * 370 * t) + 0.24 * Math.sin(2 * Math.PI * 440 * t));
    }

    // Metallic dock plate clank transient at t = 2.8s
    let clank = 0;
    if (t >= 2.8 && t <= 2.95) {
      const decay = Math.exp(-(t - 2.8) * 28);
      clank = decay * 0.35 * Math.sin(2 * Math.PI * 980 * t);
    }

    out[i] = Math.max(-0.98, Math.min(0.98, diesel + dock + horn + clank));
  }
  return out;
}

const p1 = writeWav16k('sonipat_yard_87db_calibration.wav', buildDieselYardProfile(4));
console.log('Generated calibration WAV:', p1);
