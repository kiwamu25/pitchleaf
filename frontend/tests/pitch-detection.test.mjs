import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createPitchTracker,
  DEFAULT_INPUT_THRESHOLD,
  MIN_INPUT_THRESHOLD,
  restoreInputThreshold,
  rms,
} from '../src/pitchDetection.ts'

function tone(hz, peak = 0.1, sampleRate = 48000) {
  return Float32Array.from({ length: 4096 }, (_, i) => peak * Math.sin(2 * Math.PI * hz * i / sampleRate))
}

function feed(track, buffer, now, { threshold = DEFAULT_INPUT_THRESHOLD, clipped = false, sampleRate = 48000 } = {}) {
  return track(buffer, sampleRate, rms(buffer), threshold, clipped, now)
}

function closeTo(value, hz) {
  assert.ok(value !== null && Math.abs(value - hz) < 0.1, `Expected ~${hz} Hz, got ${value}`)
}

test('quiet low E clears the new default threshold at both common sample rates', () => {
  for (const sampleRate of [44100, 48000]) {
    const lowE = tone(82.4069, 0.005, sampleRate)
    assert.equal(feed(createPitchTracker(), lowE, 0, { threshold: 0.006, sampleRate }), null)
    closeTo(feed(createPitchTracker(), lowE, 0, { sampleRate }), 82.4069)
  }
})

test('highest sensitivity accepts a quieter note, but silence is not a note', () => {
  const track = createPitchTracker()
  const lowE = tone(82.4069, 0.003)
  assert.equal(feed(track, new Float32Array(4096), 0, { threshold: MIN_INPUT_THRESHOLD }), null)
  assert.equal(feed(track, lowE, 50), null)
  closeTo(feed(track, lowE, 100, { threshold: MIN_INPUT_THRESHOLD }), 82.4069)
})

test('brief rejection holds the last pitch, but sustained silence clears it', () => {
  const track = createPitchTracker()
  const silence = new Float32Array(4096)
  closeTo(feed(track, tone(82.4069), 0), 82.4069)
  closeTo(feed(track, silence, 200), 82.4069)
  assert.equal(feed(track, silence, 240), null)
  closeTo(feed(track, tone(110), 250), 110)
})

test('changing strings does not wait for old samples, and clipping clears immediately', () => {
  const track = createPitchTracker()
  for (let i = 0; i < 5; i++) closeTo(feed(track, tone(82.4069), i * 50), 82.4069)
  closeTo(feed(track, tone(110), 250), 110)
  assert.equal(feed(track, tone(110, 1), 255, { clipped: true }), null)
  assert.equal(feed(track, new Float32Array(4096), 260), null)
})

test('old defaults migrate, other settings are preserved, and next explicit choices survive', () => {
  assert.equal(restoreInputThreshold(null), 0.003)
  assert.equal(restoreInputThreshold(null, '0.006'), 0.003)
  assert.equal(restoreInputThreshold(null, '0.009'), 0.009)
  assert.equal(restoreInputThreshold('0.006', '0.009'), 0.006)
  assert.equal(restoreInputThreshold('garbage'), 0.003)
})

function noisyString(frequency, noise, peak = 0.0012, sampleRate = 48000) {
  let seed = 927
  return Float32Array.from({ length: 4096 }, (_, i) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const t = i / sampleRate
    const phase = t * frequency * 2 * Math.PI
    return peak * (Math.sin(phase) + 0.45 * Math.sin(2 * phase)) * Math.exp(-t / 0.12)
      + noise * (2 * (seed / 2 ** 32) - 1)
  })
}

test('finds a weak, decaying low E mixed with noise and still rejects noise alone', () => {
  const track = createPitchTracker()
  const noisyE = noisyString(82.4, 0.0009).map(x => x * 3)
  const noise = noisyString(0, 0.002, 0).map(x => x * 3)
  const detected = feed(track, noisyE, 0, { threshold: MIN_INPUT_THRESHOLD })
  assert.ok(detected !== null && Math.abs(detected - 82.4) < 0.4)
  assert.equal(feed(track, noise, 300), null)
})

test('does not turn a decaying B3 into B2 just because two periods look similar', () => {
  const b = noisyString(246.94, 0.00015).map(x => x * 3)
  const detected = feed(createPitchTracker(), b, 0, { threshold: MIN_INPUT_THRESHOLD })
  assert.ok(detected !== null && Math.abs(detected - 246.94) < 0.4)
})

test('higher gain opens the quiet-level gate without changing the estimate', () => {
  const input = tone(82.4069, 0.00045)
  const track = createPitchTracker()
  assert.equal(feed(track, input.map(x => x * 3), 0, { threshold: MIN_INPUT_THRESHOLD }), null)
  closeTo(feed(track, input.map(x => x * 12), 50, { threshold: MIN_INPUT_THRESHOLD }), 82.4069)
})
