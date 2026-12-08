export const MIN_INPUT_THRESHOLD = 0.0015
export const MAX_INPUT_THRESHOLD = 0.012
export const DEFAULT_INPUT_THRESHOLD = 0.003
const PITCH_HOLD_MS = 240

export function restoreInputThreshold(stored: string | null, legacy: string | null = null) {
  const value = Number(stored ?? legacy)
  // The previous release saved 0.006 on first load, even without user input.
  if (stored === null && value === 0.006) return DEFAULT_INPUT_THRESHOLD
  return Number.isFinite(value) && value >= MIN_INPUT_THRESHOLD && value <= MAX_INPUT_THRESHOLD
    ? value
    : DEFAULT_INPUT_THRESHOLD
}

export function readPitch(samples: Float32Array, sampleRate: number, maxFrequency = 500) {
  // Reduce high-frequency noise before comparing periods, without changing
  // the input-level check or the clipping indicator.
  const window = Math.max(1, Math.round(sampleRate / 6000))
  if (samples.length < window) return null
  const buffer = new Float32Array(samples.length - window + 1)
  let smoothedSum = 0
  for (let i = 0; i < samples.length; i++) {
    smoothedSum += samples[i]
    if (i >= window) smoothedSum -= samples[i - window]
    if (i >= window - 1) buffer[i - window + 1] = smoothedSum / window
  }
  const minTau = Math.max(2, Math.floor(sampleRate / maxFrequency))
  const maxTau = Math.min(Math.floor(sampleRate / 55), Math.floor(buffer.length / 2) - 1)
  if (maxTau <= minTau) return null
  const differences = new Float32Array(maxTau + 1)
  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0
    for (let i = 0; i < buffer.length - maxTau; i++) { const delta = buffer[i] - buffer[i + tau]; sum += delta * delta }
    differences[tau] = sum
  }
  const cmndf = new Float32Array(maxTau + 1)
  let runningSum = 0
  for (let tau = 1; tau <= maxTau; tau++) { runningSum += differences[tau]; cmndf[tau] = runningSum ? differences[tau] * tau / runningSum : 1 }
  let tau = -1
  for (let candidate = minTau; candidate <= maxTau; candidate++) {
    if (cmndf[candidate] < 0.14) { while (candidate + 1 <= maxTau && cmndf[candidate + 1] < cmndf[candidate]) candidate++; tau = candidate; break }
  }
  if (tau < 0) return null
  const interpolatePeriod = (lag: number) => {
    if (lag <= 1 || lag >= maxTau) return lag
    const left = cmndf[lag - 1]
    const middle = cmndf[lag]
    const right = cmndf[lag + 1]
    const curvature = left - 2 * middle + right
    return curvature > 0 ? lag + (left - right) / (2 * curvature) : lag
  }
  const frequency = sampleRate / interpolatePeriod(tau)
  const confidence = 1 - cmndf[tau]
  if (!Number.isFinite(frequency) || confidence < 0.78 || frequency < 55 || frequency > maxFrequency) return null
  // Only halve a detected pitch if the longer period is substantially better.
  // A similar match is expected at any multiple of a note’s true period.
  const doubled = tau * 2
  if (doubled <= maxTau) {
    // The short-period estimate can be biased by unequal cycles. Locate the
    // longer minimum and interpolate that minimum, rather than doubling a biased estimate.
    let longer = doubled
    for (let lag = doubled - 3; lag <= Math.min(doubled + 3, maxTau); lag++) {
      if (cmndf[lag] < cmndf[longer]) longer = lag
    }
    // Ignore tiny differences caused by rounding a period to whole samples.
    if (cmndf[longer] < cmndf[tau] * 0.6 && cmndf[tau] - cmndf[longer] >= 0.01) {
      const corrected = sampleRate / interpolatePeriod(longer)
      if (corrected >= 55) return corrected
    }
  }
  return frequency
}
export function rms(buffer: Float32Array) { let sum = 0; for (const sample of buffer) sum += sample * sample; return Math.sqrt(sum / buffer.length) }

export function createPitchTracker() {
  let history: number[] = []
  let frequency: number | null = null
  let lastValidAt = -Infinity

  function clear() {
    history = []
    frequency = null
    lastValidAt = -Infinity
    return null
  }

  return function track(buffer: Float32Array, sampleRate: number, level: number, threshold: number, clipped: boolean, now: number) {
    if (clipped) return clear()
    if (now - lastValidAt >= PITCH_HOLD_MS) clear()

    const detected = level > threshold ? readPitch(buffer, sampleRate) : null
    if (detected === null) return frequency

    // Don't let old samples drag the needle through unrelated notes when changing strings.
    if (frequency !== null && Math.abs(Math.log2(detected / frequency)) > 1 / 12) history = []
    history = [...history, detected].slice(-5)
    const sorted = [...history].sort((a, b) => a - b)
    frequency = sorted[Math.floor(sorted.length / 2)]
    lastValidAt = now
    return frequency
  }
}
