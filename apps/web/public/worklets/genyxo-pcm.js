// Gemini Live microphone tap: averages input down to 16 kHz and posts 40 ms
// frames of 16-bit PCM to the page. Loaded by widgets/chat/model/live-engine.ts.
class GenyxoPcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.t = 0;
    this.acc = 0;
    this.count = 0;
    this.out = new Int16Array(640);
    this.outIdx = 0;
  }
  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (!input) return true;
    for (let i = 0; i < input.length; i++) {
      this.acc += input[i];
      this.count++;
      this.t += 1;
      while (this.t >= this.ratio) {
        this.t -= this.ratio;
        const avg = this.count > 0 ? this.acc / this.count : 0;
        const s = Math.max(-1, Math.min(1, avg));
        this.out[this.outIdx++] = s < 0 ? s * 0x8000 : s * 0x7fff;
        this.acc = 0;
        this.count = 0;
        if (this.outIdx >= 640) {
          const pcm = this.out.slice();
          this.port.postMessage(pcm.buffer, [pcm.buffer]);
          this.outIdx = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor("genyxo-pcm", GenyxoPcm);
