/**
 * Acoustic Validation Engine for 85+ dB Diesel Yard & Cold-Hub Noise
 * Computes RMS dBFS, Crest Factor, calibrated dB SPL, and averaged Hann-windowed
 * spectral band ratios to validate synthetic noise against real yard WAV/PCM recordings.
 */

const CALIBRATION_SPL_AT_0_DBFS = 98.0; // -13 dBFS => 85.0 dB SPL; -10.8 dBFS => 87.2 dB SPL

function parseWavBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44) {
    throw new Error('Invalid WAV buffer: too short');
  }
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Invalid WAV header: expected RIFF/WAVE');
  }

  let offset = 12;
  let audioFormat = 1;
  let numChannels = 1;
  let sampleRate = 16000;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;

    if (chunkId === 'fmt ' && chunkSize >= 16) {
      audioFormat = buffer.readUInt16LE(chunkStart);
      numChannels = buffer.readUInt16LE(chunkStart + 2);
      sampleRate = buffer.readUInt32LE(chunkStart + 4);
      bitsPerSample = buffer.readUInt16LE(chunkStart + 14);
    } else if (chunkId === 'data') {
      dataOffset = chunkStart;
      dataSize = Math.min(chunkSize, buffer.length - chunkStart);
      break;
    }

    offset = chunkStart + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || audioFormat !== 1 || bitsPerSample !== 16) {
    throw new Error('Unsupported WAV encoding: expected uncompressed 16-bit PCM');
  }

  const frameBytes = numChannels * 2;
  const frameCount = Math.floor(dataSize / frameBytes);
  const mono = new Float32Array(frameCount);

  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      sum += buffer.readInt16LE(dataOffset + i * frameBytes + ch * 2) / 32768.0;
    }
    mono[i] = sum / numChannels;
  }

  return { samples: mono, sampleRate, numChannels };
}

function int16BytesToFloat32(buffer) {
  const count = Math.floor(buffer.length / 2);
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = buffer.readInt16LE(i * 2) / 32768.0;
  }
  return out;
}

/**
 * Computes averaged single-sided DFT band energy ratios across short Hann-windowed frames
 * so every frequency bin in diesel (30-180 Hz), horn (340-490 Hz), and dock (650-1500 Hz)
 * is captured accurately without sinc-null artifacts.
 */
function computeSpectralBandRatios(samples, sampleRate) {
  const fftSize = 1024;
  if (samples.length < fftSize) {
    return { lowBandRatio: 0, hornPeakRatio: 0, dockMidRatio: 0 };
  }

  const hann = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
  }

  const binHz = sampleRate / fftSize;
  const maxBin = Math.floor(fftSize / 2);
  const maxFrames = 16;
  const step = Math.max(fftSize, Math.floor((samples.length - fftSize) / maxFrames));

  let totalPower = 0;
  let lowPower = 0;
  let hornPower = 0;
  let dockPower = 0;

  for (let start = 0; start + fftSize <= samples.length; start += step) {
    const windowed = new Float32Array(fftSize);
    for (let i = 0; i < fftSize; i++) {
      windowed[i] = samples[start + i] * hann[i];
    }

    for (let k = 1; k < maxBin; k++) {
      const freq = k * binHz;
      if (freq > 1600 && k % 2 === 1) continue; // Exact resolution below 1600 Hz, fast above
      const omega = (2 * Math.PI * k) / fftSize;
      const cosW = Math.cos(omega);
      const coeff = 2 * cosW;
      let q0 = 0;
      let q1 = 0;
      let q2 = 0;
      for (let i = 0; i < fftSize; i++) {
        q0 = coeff * q1 - q2 + windowed[i];
        q2 = q1;
        q1 = q0;
      }
      const real = q1 - q2 * cosW;
      const imag = q2 * Math.sin(omega);
      const power = (real * real + imag * imag) * (freq > 1600 ? 2 : 1);

      totalPower += power;
      if (freq >= 30 && freq <= 185) lowPower += power;
      else if (freq >= 340 && freq <= 490) hornPower += power;
      else if (freq >= 650 && freq <= 1500) dockPower += power;
    }
  }

  if (totalPower <= 1e-12) {
    return { lowBandRatio: 0, hornPeakRatio: 0, dockMidRatio: 0 };
  }

  return {
    lowBandRatio: Number(Math.min(1, lowPower / totalPower).toFixed(4)),
    hornPeakRatio: Number(Math.min(1, hornPower / totalPower).toFixed(4)),
    dockMidRatio: Number(Math.min(1, dockPower / totalPower).toFixed(4))
  };
}

function analyzePcmSamples(samples, sampleRate = 16000, options = {}) {
  const len = samples.length;
  if (!len) {
    throw new Error('Audio buffer contains zero samples');
  }

  let sqSum = 0;
  let peak = 0;
  for (let i = 0; i < len; i++) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
    sqSum += samples[i] * samples[i];
  }

  const rms = Math.sqrt(sqSum / len);
  const rmsDbfs = Number((20 * Math.log10(Math.max(rms, 1e-6))).toFixed(2));
  const peakDbfs = Number((20 * Math.log10(Math.max(peak, 1e-6))).toFixed(2));
  const crestFactorDb = Number((peakDbfs - rmsDbfs).toFixed(2));
  const estimatedSplDb = Number((CALIBRATION_SPL_AT_0_DBFS + rmsDbfs).toFixed(1));

  const { lowBandRatio, hornPeakRatio, dockMidRatio } = computeSpectralBandRatios(samples, sampleRate);

  let snrDb = null;
  if (Number.isFinite(options.speechRms) && options.speechRms > 0) {
    snrDb = Number((20 * Math.log10(options.speechRms / Math.max(rms, 1e-6))).toFixed(2));
  }

  const durationSec = Number((len / sampleRate).toFixed(2));
  const passed85Db = estimatedSplDb >= 85.0;

  return {
    sampleRate,
    durationSec,
    rmsDbfs,
    peakDbfs,
    crestFactorDb,
    estimatedSplDb,
    lowBandRatio,
    hornPeakRatio,
    dockMidRatio,
    snrDb,
    passed85Db
  };
}

function compareProfiles(simMetrics, realMetrics) {
  const splDelta = Number(Math.abs(simMetrics.estimatedSplDb - realMetrics.estimatedSplDb).toFixed(1));
  const lowBandDelta = Number(Math.abs(simMetrics.lowBandRatio - realMetrics.lowBandRatio).toFixed(4));
  const crestDelta = Number(Math.abs(simMetrics.crestFactorDb - realMetrics.crestFactorDb).toFixed(2));

  return {
    splDeltaDb: splDelta,
    lowBandDelta,
    crestDeltaDb: crestDelta,
    bothAbove85Db: simMetrics.passed85Db && realMetrics.passed85Db,
    summary: `Real recording (${realMetrics.estimatedSplDb} dB SPL) vs Simulator (${simMetrics.estimatedSplDb} dB SPL) | ΔSPL=${splDelta} dB, ΔCrest=${crestDelta} dB`
  };
}

module.exports = {
  parseWavBuffer,
  int16BytesToFloat32,
  analyzePcmSamples,
  compareProfiles
};
