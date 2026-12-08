import assert from 'node:assert/strict'
import test from 'node:test'
import { centsBetween, createIntonationMeter, summarizeIntonation } from '../src/intonation.ts'
import { readPitch } from '../src/pitchDetection.ts'

const shift = (hz, cents) => hz * 2 ** (cents / 1200)

function fixture(open) {
  const meter = createIntonationMeter(open)
  let at = 0
  const feed = (frequency, frames, quiet = frequency === null) => {
    let accepted = 0
    for (let i = 0; i < frames; i++) {
      accepted += Number(meter.sample({ frequency, quiet, at }))
      at += 50
    }
    return accepted
  }
  return { meter, feed }
}

test('measures one open and three separate fretted strikes, ignores a held note', () => {
  const open = 245.8
  const { meter, feed } = fixture(246.94)
  assert.equal(feed(open, 16), 1)
  assert.equal(meter.read().open, open)
  assert.equal(feed(shift(open * 2, 8), 20), 0)
  for (const cents of [8, 9, 7]) {
    feed(null, 9)
    assert.equal(feed(shift(open * 2, cents), 15), 1)
  }
  const result = summarizeIntonation(meter.read().open, meter.read().fretted)
  assert.ok(Math.abs(result.cents - 8) < 0.01)
  assert.equal(result.direction, 'away')
})

test('rejects the wrong octave and ignores a cue or unstable input', () => {
  const { meter, feed } = fixture(82.4)
  assert.equal(feed(164.8, 12), 0)
  for (let i = 0; i < 12; i++) assert.equal(feed(i % 2 ? 82.4 : 83.4, 1), 0)
  assert.equal(feed(82.4, 10), 1)
  assert.equal(feed(null, 10, false), 0)
  assert.equal(feed(164.8, 10), 0)
  feed(null, 9)
  assert.equal(meter.read().waitingForMute, false)
  assert.equal(feed(82.4, 10), 0)
  assert.equal(feed(164.8, 10), 1)
})

test('does not combine samples across a pause, and calculates useful saddle directions', () => {
  const { meter, feed } = fixture(110)
  assert.equal(feed(110, 3), 0)
  meter.pause()
  assert.equal(feed(110, 3), 0)
  assert.equal(feed(110, 2), 1)
  const direction = cents => summarizeIntonation(110, cents.map(x => shift(220, x))).direction
  assert.equal(direction([-9, -7, -8]), 'toward')
  assert.equal(direction([-1, 0, 1]), 'ok')
  assert.equal(direction([-5, 2, 10]), 'unstable')
  assert.equal(direction([69, 70, 72]), 'check')
})

test('reads the open and fretted pitches of all six strings including high E5', () => {
  for (const rate of [44100, 48000]) {
    for (const midi of [40, 45, 50, 55, 59, 64]) {
      const hz = 440 * 2 ** ((midi - 69) / 12)
      for (const f of [hz, shift(hz * 2, 8)]) {
        const wave = Float32Array.from({ length: 4096 }, (_, i) => {
          const phase = 2 * Math.PI * f * i / rate
          return 0.08 * (Math.sin(phase) + 0.35 * Math.sin(2 * phase) + 0.2 * Math.sin(3 * phase))
        })
        const measured = readPitch(wave, rate, 850)
        assert.ok(measured !== null && Math.abs(centsBetween(measured, f)) < 2, `${rate} Hz sample: expected ${f}, got ${measured}`)
      }
    }
  }
})

test('exact B-string octave remains in tune when the open note has a stronger second harmonic', () => {
  for (const rate of [44100, 48000]) {
    const fundamental = 246.9417
    const meter = createIntonationMeter(fundamental)
    for (let pluck = 0; pluck < 4; pluck++) {
      const start = pluck * 550
      const hz = fundamental * (pluck === 0 ? 1 : 2)
      const [first, second] = pluck === 0 ? [0.25, 1] : [1, 0.45]
      for (const frame of [0, 51, 102, 153]) {
        const samples = Float32Array.from({ length: 4096 }, (_, i) => {
          const t = i / rate + frame / 1000
          const phase = 2 * Math.PI * hz * t
          return 0.06 * Math.exp(-t / 0.2) * (first * Math.sin(phase) + second * Math.sin(2 * phase))
        })
        meter.sample({ frequency: readPitch(samples, rate, 850), quiet: false, at: start + frame })
      }
      for (const frame of [320, 370, 420, 470]) meter.sample({ frequency: null, quiet: true, at: start + frame })
    }
    const { open, fretted } = meter.read()
    assert.notEqual(open, null)
    assert.equal(fretted.length, 3)
    const result = summarizeIntonation(open, fretted)
    assert.ok(Math.abs(result.cents) < 0.5, `${rate} Hz: expected an octave, got ${result.cents} cents`)
    assert.equal(result.direction, 'ok')
  }
})
