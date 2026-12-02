import { useCallback, useEffect, useRef, useState } from 'react'

export type VoiceState = 'idle' | 'listening' | 'transcribing' | 'speaking'

const RATE = 16000
const FRAME = 320 // 20 ms
const CALIBRATION_FRAMES = 12
const START_FRAMES = 3
const PRE_ROLL = 15
const END_SILENCE_MS = 900
const NO_SPEECH_MS = 7000
const MAX_MS = 20000
const MIN_THRESHOLD = 0.012

interface Options {
  onTranscript: (text: string) => void
  speechRate: number
  engine: 'auto' | 'sarvam' | 'system'
  language: string
}

/**
 * Voice Engine (renderer side).
 * Capture → on-device VAD → finished utterance → Sarvam Saaras (or Windows offline speech).
 * `amplitude` is the REAL mic level. Starting to listen interrupts any speech (barge-in).
 */
export function useVoice(opts: Options) {
  const [state, setState] = useState<VoiceState>('idle')
  const [amplitude, setAmplitude] = useState(0)
  const [engine, setEngine] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  const optsRef = useRef(opts)
  optsRef.current = opts

  const ctxRef = useRef<AudioContext | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const stopRequested = useRef(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const urlRef = useRef<string | null>(null)

  const cleanupMic = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    void ctxRef.current?.close()
    ctxRef.current = null
    setAmplitude(0)
  }, [])

  const stopSpeaking = useCallback(() => {
    audioRef.current?.pause()
    audioRef.current = null
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = null
    window.speechSynthesis.cancel()
    void window.assissbot.stopNative().catch(() => undefined)
    setState((s) => (s === 'speaking' ? 'idle' : s))
  }, [])

  const offlineDictate = useCallback(async (note?: string) => {
    setState('listening')
    setEngine('Windows offline speech')
    if (note) setError(note)
    const r = await window.assissbot.dictate()
    setState('idle')
    if (r.ok && r.text) { setError(null); optsRef.current.onTranscript(r.text) }
    else setError(r.reason ?? "I didn't catch that.")
  }, [])

  const start = useCallback(async () => {
    stopSpeaking()
    setError(null)
    if (optsRef.current.engine === 'system') return offlineDictate()

    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
    } catch {
      setError('Microphone access was blocked. Allow it in Windows Settings → Privacy → Microphone.')
      return
    }
    streamRef.current = stream
    const ctx = new AudioContext({ sampleRate: RATE })
    ctxRef.current = ctx
    await ctx.audioWorklet.addModule('./tap-worklet.js')
    const src = ctx.createMediaStreamSource(stream)
    const tap = new AudioWorkletNode(ctx, 'assissbot-tap')
    src.connect(tap)
    stopRequested.current = false
    setState('listening')
    setEngine('Sarvam Saaras')

    const pcm: Int16Array[] = []
    const preRoll: Int16Array[] = []
    let buf = new Float32Array(0)
    let calibrated = 0, noise = 0, voiced = 0, started = false, silence = 0, elapsed = 0, smooth = 0
    let finished = false

    const finish = async () => {
      if (finished) return
      finished = true
      tap.port.onmessage = null
      cleanupMic()
      if (!started) { setState('idle'); setError("I didn't hear anything."); return }
      setState('transcribing')
      const total = pcm.reduce((n, f) => n + f.length, 0)
      const all = new Int16Array(total)
      let off = 0
      for (const f of pcm) { all.set(f, off); off += f.length }
      const r = await window.assissbot.transcribe(all.buffer, RATE)
      if (r.ok && r.text) { setState('idle'); optsRef.current.onTranscript(r.text) }
      else if (r.ok) { setState('idle'); setError("I couldn't make that out. Please try again.") }
      else if (r.reason === 'cloud-unavailable') await offlineDictate('No Sarvam key — using Windows offline speech. Please say that again.')
      else await offlineDictate(`Cloud speech failed (${r.reason?.slice(0, 60)}). Using Windows offline speech — please say that again.`)
    }

    tap.port.onmessage = (ev: MessageEvent<Float32Array>) => {
      if (stopRequested.current) { void finish(); return }
      const merged = new Float32Array(buf.length + ev.data.length)
      merged.set(buf); merged.set(ev.data, buf.length)
      buf = merged
      while (buf.length >= FRAME) {
        const frame = buf.subarray(0, FRAME)
        buf = buf.slice(FRAME)
        elapsed += 20
        let sum = 0
        const i16 = new Int16Array(FRAME)
        for (let i = 0; i < FRAME; i++) {
          const v = Math.max(-1, Math.min(1, frame[i]))
          sum += v * v
          i16[i] = v < 0 ? v * 0x8000 : v * 0x7fff
        }
        const rms = Math.sqrt(sum / FRAME)
        smooth = 0.6 * smooth + 0.4 * Math.min(1, rms * 8)
        setAmplitude(smooth)
        if (calibrated < CALIBRATION_FRAMES) { noise = (noise * calibrated + rms) / (calibrated + 1); calibrated++ }
        const threshold = Math.max(MIN_THRESHOLD, noise * 2.5)
        const isVoice = rms > threshold
        if (!started) {
          preRoll.push(i16); if (preRoll.length > PRE_ROLL) preRoll.shift()
          voiced = isVoice ? voiced + 1 : 0
          if (voiced >= START_FRAMES) { started = true; pcm.push(...preRoll) }
          else if (elapsed > NO_SPEECH_MS) { void finish(); return }
        } else {
          pcm.push(i16)
          silence = isVoice ? 0 : silence + 20
          if (silence >= END_SILENCE_MS || elapsed > MAX_MS) { void finish(); return }
        }
      }
    }
  }, [cleanupMic, offlineDictate, stopSpeaking])

  const stopListening = useCallback(() => { stopRequested.current = true }, [])

  const speak = useCallback(async (text: string, opts: { localOnly?: boolean } = {}) => {
    const clean = text.replace(/[*`#_]+/g, '').replace(/\[(.*?)\]\(.*?\)/g, '$1').trim().slice(0, 900)
    if (!clean) return
    stopSpeaking()
    const wav = optsRef.current.engine === 'system' || opts.localOnly ? null : await window.assissbot.speak(clean)
    if (wav && wav.byteLength > 1000) {
      const url = URL.createObjectURL(new Blob([new Uint8Array(wav)], { type: 'audio/wav' }))
      urlRef.current = url
      const audio = new Audio(url)
      audio.playbackRate = optsRef.current.speechRate
      audioRef.current = audio
      audio.onended = () => setState((s) => (s === 'speaking' ? 'idle' : s))
      setState('speaking')
      try { await audio.play(); return } catch { /* fall through to the system voice */ }
    }
    const nativeSpoke = await window.assissbot.speakNative(clean).catch(() => false)
    if (nativeSpoke) return
    const u = new SpeechSynthesisUtterance(clean)
    u.rate = optsRef.current.speechRate
    const lang = optsRef.current.language
    if (lang && lang !== 'auto') u.lang = lang
    u.onend = () => setState((s) => (s === 'speaking' ? 'idle' : s))
    setState('speaking')
    window.speechSynthesis.speak(u)
  }, [stopSpeaking])

  useEffect(() => () => { cleanupMic(); stopSpeaking() }, [cleanupMic, stopSpeaking])

  return { state, amplitude, engine, error, setError, start, stopListening, speak, stopSpeaking }
}
