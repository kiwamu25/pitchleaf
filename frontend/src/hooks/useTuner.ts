import { useCallback, useEffect, useRef, useState } from 'react'
import { createPitchTracker, DEFAULT_INPUT_THRESHOLD, readPitch, rms } from '../pitchDetection'
import type { PitchSample } from '../intonation'

type TunerState = { running: boolean; frequency: number | null; level: number; aboveThreshold: boolean; tooLoud: boolean; error: string | null }
type SafariWindow = Window & typeof globalThis & { webkitAudioContext?: typeof AudioContext }

export function useTuner(inputThreshold = DEFAULT_INPUT_THRESHOLD, inputGain = 1.5, onSample?: (sample: PitchSample) => boolean, cueEnabled = true) {
  const thresholdRef = useRef(inputThreshold)
  const gainRef = useRef(inputGain)
  const sampleRef = useRef(onSample)
  const cueRef = useRef(cueEnabled)
  useEffect(() => { sampleRef.current = onSample }, [onSample])
  useEffect(() => { cueRef.current = cueEnabled }, [cueEnabled])
  useEffect(() => { thresholdRef.current = inputThreshold }, [inputThreshold])
  useEffect(() => { gainRef.current = inputGain }, [inputGain])
  const [state, setState] = useState<TunerState>({ running: false, frequency: null, level: 0, aboveThreshold: false, tooLoud: false, error: null })
  const audioRef = useRef<{ context: AudioContext; stream: MediaStream; gainNode: GainNode; analyser: AnalyserNode; frame: number } | null>(null)
  const stop = useCallback(async () => {
    const audio = audioRef.current
    audioRef.current = null
    if (audio) { cancelAnimationFrame(audio.frame); audio.stream.getTracks().forEach(track => track.stop()); await audio.context.close() }
    setState({ running: false, frequency: null, level: 0, aboveThreshold: false, tooLoud: false, error: null })
  }, [])
  const start = useCallback(async () => {
    if (audioRef.current) return
    if (!navigator.mediaDevices?.getUserMedia) { setState(current => ({ ...current, error: 'このブラウザではマイク入力を利用できません。HTTPS接続を確認してください。' })); return }
    let context: AudioContext | null = null
    try {
      // Construct and resume inside the button's user gesture before the permission prompt.
      const AudioContextConstructor = window.AudioContext ?? (window as SafariWindow).webkitAudioContext
      if (!AudioContextConstructor) throw new Error('AudioContext is not supported')
      context = new AudioContextConstructor()
      await context.resume()
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false } })
      const activeContext = context
      if (!activeContext) throw new Error('AudioContext was not created')
      const analyser = activeContext.createAnalyser()
      const gainNode = activeContext.createGain()
      gainNode.gain.value = gainRef.current
      analyser.fftSize = 4096
      analyser.smoothingTimeConstant = 0
      activeContext.createMediaStreamSource(stream).connect(gainNode).connect(analyser)
      const buffer = new Float32Array(analyser.fftSize)
      const audio = { context: activeContext, stream, gainNode, analyser, frame: 0 }
      const trackPitch = createPitchTracker()
      const cue = () => {
        const oscillator = activeContext.createOscillator()
        const volume = activeContext.createGain()
        const t = activeContext.currentTime
        oscillator.frequency.value = 1046.5
        volume.gain.setValueAtTime(0, t)
        volume.gain.linearRampToValueAtTime(0.055, t + 0.01)
        volume.gain.linearRampToValueAtTime(0, t + 0.075)
        oscillator.connect(volume).connect(activeContext.destination)
        oscillator.onended = () => { oscillator.disconnect(); volume.disconnect() }
        oscillator.start(t)
        oscillator.stop(t + 0.08)
      }
      let lastProcess = -Infinity
      let lastDisplay = 0
      let lastDetected: number | null = null
      let displayFrequency: number | null = null
      let displayLevel = 0
      let displayTooLoud = false
      audioRef.current = audio
      setState({ running: true, frequency: null, level: 0, aboveThreshold: false, tooLoud: false, error: null })
      const tick = () => {
        if (audioRef.current !== audio) return
        analyser.getFloatTimeDomainData(buffer)
        const peak = buffer.reduce((maximum, sample) => Math.max(maximum, Math.abs(sample)), 0)
        const level = rms(buffer)
        const tooLoud = peak >= 0.98 || level >= 0.45
        const currentGain = gainRef.current
        if (Math.abs(gainNode.gain.value - currentGain) > 0.001) gainNode.gain.setTargetAtTime(currentGain, activeContext.currentTime, 0.01)
        const now = performance.now()
        if (now - lastProcess >= 50 || tooLoud) {
          lastProcess = now
          const threshold = thresholdRef.current
          const measure = sampleRef.current
          if (measure) {
            const quiet = !tooLoud && level <= threshold
            const frequency = tooLoud || quiet ? null : readPitch(buffer, activeContext.sampleRate, 850)
            if (measure({ frequency, quiet, at: now }) && cueRef.current) cue()
            lastDetected = null
          } else {
            lastDetected = trackPitch(buffer, activeContext.sampleRate, level, threshold, tooLoud, now)
          }
        }
        if (now - lastDisplay >= 60 || (tooLoud && !displayTooLoud)) {
          lastDisplay = now
          if (lastDetected === null) displayFrequency = null
          else if (displayFrequency === null) displayFrequency = lastDetected
          else {
            const jump = Math.abs(lastDetected - displayFrequency) / Math.max(displayFrequency, 1)
            const alpha = jump > 0.08 ? 0.8 : 0.35
            displayFrequency += (lastDetected - displayFrequency) * alpha
          }
          displayLevel += (level - displayLevel) * 0.35
          displayTooLoud = tooLoud
          setState(current => ({ ...current, frequency: displayFrequency, level: displayLevel, aboveThreshold: level > thresholdRef.current, tooLoud: displayTooLoud }))
        }
        audio.frame = requestAnimationFrame(tick)
      }
      audio.frame = requestAnimationFrame(tick)
    } catch (error) {
      if (context) await context.close().catch(() => undefined)
      const message = error instanceof DOMException && error.name === 'NotAllowedError' ? 'マイクの使用が許可されていません。ブラウザの設定からマイクを許可してください。' : 'マイクを開始できませんでした。HTTPS接続とデバイス設定を確認してください。'
      setState({ running: false, frequency: null, level: 0, aboveThreshold: false, tooLoud: false, error: message })
    }
  }, [])
  useEffect(() => () => { void stop() }, [stop])
  return { ...state, start, stop }
}
