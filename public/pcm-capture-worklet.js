/**
 * AudioWorklet processor that downsamples browser capture audio (e.g. 44.1kHz / 48kHz)
 * to exact 16,000 Hz 16-bit signed linear PCM mono frames for Gemini 3.8 Live.
 * Also reports clean mic RMS vs mixed (mic + yard noise) RMS for dB SPL & SNR telemetry.
 */
class Pcm16kCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.chunkSamples = 512; // 32ms at 16kHz
    this.outBuffer = new Int16Array(this.chunkSamples);
    this.outIndex = 0;
    this.phase = 0;
    this.sum = 0;
    this.count = 0;
    this.cleanSqSum = 0;
    this.mixedSqSum = 0;
    this.sqCount = 0;
  }

  process(inputs) {
    const micInput = inputs[0]?.[0];
    const noiseInput = inputs[1]?.[0];

    if ((!micInput || micInput.length === 0) && (!noiseInput || noiseInput.length === 0)) {
      return true;
    }

    const frameLength = micInput?.length || noiseInput?.length || 128;
    const ratio = sampleRate / this.targetRate;

    for (let i = 0; i < frameLength; i++) {
      const cleanSample = micInput ? micInput[i] : 0;
      const noiseSample = noiseInput ? noiseInput[i] : 0;
      const mixedSample = Math.max(-1, Math.min(1, cleanSample + noiseSample));

      this.cleanSqSum += cleanSample * cleanSample;
      this.mixedSqSum += mixedSample * mixedSample;
      this.sqCount++;

      this.sum += mixedSample;
      this.count++;
      this.phase++;

      if (this.phase >= ratio) {
        const avg = this.sum / this.count;
        const clamped = Math.max(-1, Math.min(1, avg));
        this.outBuffer[this.outIndex++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;

        this.phase -= ratio;
        this.sum = 0;
        this.count = 0;

        if (this.outIndex >= this.chunkSamples) {
          const denom = Math.max(1, this.sqCount);
          const cleanRms = Math.sqrt(this.cleanSqSum / denom);
          const mixedRms = Math.sqrt(this.mixedSqSum / denom);
          const previewSource = micInput || noiseInput;
          const copy = new Int16Array(this.outBuffer);
          this.port.postMessage(
            {
              pcm16Buffer: copy.buffer,
              cleanRms,
              mixedRms,
              preview: Array.from(previewSource.subarray(0, 64))
            },
            [copy.buffer]
          );
          this.outIndex = 0;
          this.cleanSqSum = 0;
          this.mixedSqSum = 0;
          this.sqCount = 0;
        }
      }
    }

    return true;
  }
}

registerProcessor('pcm-16k-capture-processor', Pcm16kCaptureProcessor);
