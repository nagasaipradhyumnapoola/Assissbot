// Copies raw mic frames to the main thread. All VAD runs in the page, on-device.
class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (ch) this.port.postMessage(ch.slice(0))
    return true
  }
}
registerProcessor('assissbot-tap', Tap)
