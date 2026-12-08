const STABLE_MS = 150
const QUIET_MS = 120
const CUE_GUARD_MS = 160
export const REQUIRED_FRET_SAMPLES = 3

export type PitchSample = { frequency: number | null; quiet: boolean; at: number }
export type IntonationReading = {
  open: number | null
  fretted: number[]
  waitingForMute: boolean
}

export const centsBetween = (frequency: number, reference: number) => 1200 * Math.log2(frequency / reference)

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export function summarizeIntonation(open: number, fretted: number[]) {
  const differences = fretted.map(frequency => centsBetween(frequency, open * 2))
  const cents = median(differences)
  const spread = Math.max(...differences) - Math.min(...differences)
  const direction: 'unstable' | 'check' | 'ok' | 'away' | 'toward' = spread > 8 ? 'unstable' : Math.abs(cents) >= 50 ? 'check' : Math.abs(cents) <= 3 ? 'ok' : cents > 0 ? 'away' : 'toward'
  return { cents, spread, direction }
}

export function createIntonationMeter(expectedOpen: number) {
  let reading: IntonationReading = { open: null, fretted: [], waitingForMute: false }
  let stable: { at: number; frequency: number }[] = []
  let quietSince: number | null = null
  let muteAfter = 0

  function sample({ frequency, quiet, at }: PitchSample) {
    if (reading.fretted.length >= REQUIRED_FRET_SAMPLES) return false
    if (reading.waitingForMute) {
      if (at < muteAfter || !quiet) quietSince = null
      else {
        quietSince ??= at
        if (at - quietSince >= QUIET_MS) {
          reading = { ...reading, waitingForMute: false }
          quietSince = null
        }
      }
      return false
    }

    const target = reading.open === null ? expectedOpen : reading.open * 2
    // Screen out the wrong string and octave errors before taking a stable reading.
    if (frequency === null || !Number.isFinite(frequency) || frequency <= 0 || Math.abs(centsBetween(frequency, target)) > 170) {
      stable = []
      return false
    }

    const previous = stable.at(-1)
    if (previous && at - previous.at > 110) stable = []
    stable = stable.filter(point => at - point.at <= 260)
    stable.push({ at, frequency })
    if (stable.length < 4 || at - stable[0].at < STABLE_MS) return false

    const values = stable.map(point => point.frequency)
    if (centsBetween(Math.max(...values), Math.min(...values)) > 6) return false
    const measured = median(values)
    stable = []
    quietSince = null
    muteAfter = at + CUE_GUARD_MS
    if (reading.open === null) reading = { open: measured, fretted: [], waitingForMute: true }
    else {
      const fretted = [...reading.fretted, measured]
      reading = { ...reading, fretted, waitingForMute: fretted.length < REQUIRED_FRET_SAMPLES }
    }
    return true
  }

  return {
    sample,
    read: () => reading,
    pause: () => {
      stable = []
      quietSince = null
    },
  }
}
