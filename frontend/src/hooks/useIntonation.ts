import { useCallback, useRef, useState } from 'react'
import { createIntonationMeter } from '../intonation'
import type { PitchSample } from '../intonation'

export function useIntonation(initialFrequency: number) {
  const meter = useRef<ReturnType<typeof createIntonationMeter> | null>(null)
  meter.current ??= createIntonationMeter(initialFrequency)
  const [reading, setReading] = useState(meter.current.read)

  const reset = useCallback((expectedOpen: number) => {
    meter.current = createIntonationMeter(expectedOpen)
    setReading(meter.current.read())
  }, [])

  const pause = useCallback(() => { meter.current?.pause() }, [])
  const onSample = useCallback((sample: PitchSample) => {
    const active = meter.current
    if (!active) return false
    const previous = active.read()
    const accepted = active.sample(sample)
    const next = active.read()
    if (previous !== next) setReading(next)
    return accepted
  }, [])

  return { reading, reset, pause, onSample }
}
