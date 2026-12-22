// Runs beside the page: passes the microphone on as 16-bit audio in 80 ms pieces.
registerProcessor("mic", class extends AudioWorkletProcessor {
  size = Math.round(sampleRate * 0.08);
  piece = new Int16Array(this.size);
  at = 0;
  process([[sound]]) {
    for (const s of sound || []) {
      this.piece[this.at++] = Math.max(-1, Math.min(1, s)) * 32767;
      if (this.at === this.size) {
        this.port.postMessage(this.piece.buffer, [this.piece.buffer]);
        this.piece = new Int16Array(this.size);
        this.at = 0;
      }
    }
    return true;
  }
});
