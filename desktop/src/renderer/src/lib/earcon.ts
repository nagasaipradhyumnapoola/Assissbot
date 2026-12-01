// Short, distinct non-speech sounds so a blind user always knows what state Assissbot is in.
let ctx: AudioContext | null = null

function tone(freqs: number[], ms = 90, gain = 0.08) {
  ctx ??= new AudioContext()
  const t0 = ctx.currentTime
  freqs.forEach((f, i) => {
    const o = ctx!.createOscillator()
    const g = ctx!.createGain()
    o.type = 'sine'
    o.frequency.value = f
    const start = t0 + (i * ms) / 1000
    g.gain.setValueAtTime(0, start)
    g.gain.linearRampToValueAtTime(gain, start + 0.012)
    g.gain.exponentialRampToValueAtTime(0.0001, start + ms / 1000)
    o.connect(g).connect(ctx!.destination)
    o.start(start)
    o.stop(start + ms / 1000 + 0.02)
  })
}

export const earcon = {
  /** Rising two-note: "I'm listening." */
  listening: () => tone([660, 990]),
  /** Falling two-note: "Got it, working." */
  heard: () => tone([880, 587]),
  /** Low single note: "stopped / didn't catch that." */
  stopped: () => tone([330], 140)
}
