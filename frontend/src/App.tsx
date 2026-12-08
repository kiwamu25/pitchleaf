import { useEffect, useMemo, useState } from 'react'
import './App.css'
import { IntonationPanel } from './IntonationPanel'
import { useIntonation } from './hooks/useIntonation'
import { useTuner } from './hooks/useTuner'
import { MAX_INPUT_THRESHOLD, MIN_INPUT_THRESHOLD, restoreInputThreshold } from './pitchDetection'

const STORAGE_KEY = 'pitchleaf.reference-pitch'
const SENSITIVITY_STORAGE_KEY = 'pitchleaf.input-sensitivity-v2'
const LEGACY_SENSITIVITY_STORAGE_KEY = 'pitchleaf.input-sensitivity'
const GAIN_STORAGE_KEY = 'pitchleaf.input-gain'
const MIN_GAIN = 1
const MAX_GAIN = 12
const DEFAULT_GAIN = 1.5
const MIN_PITCH = 430
const MAX_PITCH = 450
const strings = [
  { name: 'E2', midi: 40 }, { name: 'A2', midi: 45 }, { name: 'D3', midi: 50 },
  { name: 'G3', midi: 55 }, { name: 'B3', midi: 59 }, { name: 'E4', midi: 64 },
]
function frequencyForMidi(midi: number, referencePitch: number) { return referencePitch * Math.pow(2, (midi - 69) / 12) }
function formatCents(cents: number) { return (cents > 0 ? '+' : '') + cents.toFixed(1) + ' cent' }

function App() {
  const [referencePitch, setReferencePitch] = useState(() => {
    const stored = Number(localStorage.getItem(STORAGE_KEY))
    return Number.isFinite(stored) && stored >= MIN_PITCH && stored <= MAX_PITCH ? stored : 440
  })
  const [sensitivityThreshold, setSensitivityThreshold] = useState(() =>
    restoreInputThreshold(
      localStorage.getItem(SENSITIVITY_STORAGE_KEY),
      localStorage.getItem(LEGACY_SENSITIVITY_STORAGE_KEY),
    ),
  )
  const [inputGain, setInputGain] = useState(() => {
    const stored = Number(localStorage.getItem(GAIN_STORAGE_KEY))
    return Number.isFinite(stored) && stored >= MIN_GAIN && stored <= MAX_GAIN ? stored : DEFAULT_GAIN
  })
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [tuningOpen, setTuningOpen] = useState(() => window.innerWidth >= 601)
  const [mode, setMode] = useState<'tuner' | 'intonation'>('tuner')
  const [selectedString, setSelectedString] = useState(0)
  const [cueEnabled, setCueEnabled] = useState(true)
  const intonation = useIntonation(frequencyForMidi(strings[0].midi, referencePitch))
  const expectedOpen = frequencyForMidi(strings[selectedString].midi, referencePitch)
  const resetIntonation = intonation.reset
  useEffect(() => { resetIntonation(expectedOpen) }, [expectedOpen, resetIntonation])
  const tuner = useTuner(sensitivityThreshold, inputGain, mode === 'intonation' ? intonation.onSample : undefined, cueEnabled)

  function selectMode(next: typeof mode) {
    intonation.pause()
    setMode(next)
  }

  function toggleMicrophone() {
    intonation.pause()
    void (tuner.running ? tuner.stop() : tuner.start())
  }

  useEffect(() => { localStorage.setItem(STORAGE_KEY, String(referencePitch)) }, [referencePitch])
  useEffect(() => { localStorage.setItem(SENSITIVITY_STORAGE_KEY, String(sensitivityThreshold)) }, [sensitivityThreshold])
  useEffect(() => { localStorage.setItem(GAIN_STORAGE_KEY, String(inputGain)) }, [inputGain])

  const sensitivityLabel = sensitivityThreshold < 0.003 ? '高' : sensitivityThreshold >= 0.009 ? '低' : '標準'
  const sensitivityWarning = sensitivityThreshold < 0.003
  const target = useMemo(() => {
    if (!tuner.frequency) return null
    return strings.map(string => ({ ...string, frequency: frequencyForMidi(string.midi, referencePitch) }))
      .map(string => ({ ...string, cents: 1200 * Math.log2(tuner.frequency! / string.frequency) }))
      .sort((a, b) => Math.abs(a.cents) - Math.abs(b.cents))[0]
  }, [referencePitch, tuner.frequency])
  const cents = target?.cents ?? null
  const inTune = cents !== null && Math.abs(cents) <= 4
  const markerPosition = cents === null ? 50 : Math.max(0, Math.min(100, 50 + cents))
  const levelPercent = Math.max(0, Math.min(100, Math.round((20 * Math.log10(tuner.level) + 76) * 100 / 58)))
  const levelHint = tuner.tooLoud ? '大きすぎる' : tuner.aboveThreshold ? '解析できる音量' : '音量不足'
  const settingsSummary = 'A4 ' + referencePitch + 'Hz · GAIN ' + inputGain.toFixed(1) + 'x'

  return <div className="app-shell">
    <header className="app-header">
      <a className="wordmark" href="./">pitchleaf<span>guitar tuner</span></a>
      <div className="header-note">STANDARD · E A D G B E</div>
    </header>
    <main>
      <nav className="mode-switch" aria-label="モード切り替え">
        <button type="button" aria-pressed={mode === 'tuner'} onClick={() => selectMode('tuner')}>チューナー</button>
        <button type="button" aria-pressed={mode === 'intonation'} onClick={() => selectMode('intonation')}>オクターブ調整</button>
      </nav>
      <section className="hero"><p className="eyebrow">CHROMATIC GUITAR TUNER</p><p className="lead">マイクに向かって弦を鳴らしてください。検出はこのブラウザの中だけで行われます。</p></section>
      <section className="tuner-card" aria-label={mode === 'tuner' ? 'チューナー' : 'オクターブ調整'}>
        {mode === 'tuner' ? <>
        <div className="readout"><div className={'status-dot ' + (tuner.running ? 'live' : '')} aria-hidden="true" /><span>{tuner.error ? 'マイクを確認してください' : tuner.tooLoud ? '入力が大きすぎます' : tuner.running ? (tuner.frequency ? '検出中' : tuner.aboveThreshold ? '音程を判定できません' : '音量不足') : 'マイクは停止中'}</span></div>
        <div className={'note-display ' + (inTune ? 'in-tune' : '')} aria-live="polite"><span className="detected-note">{target?.name ?? '--'}</span><span className="target-note">{target ? '目標 ' + target.name : '弦を鳴らすと音名を表示します'}</span></div>
        <div className="measurements" aria-live="polite"><div><span>検出周波数</span><strong>{tuner.frequency ? <>{tuner.frequency.toFixed(1)}<small> Hz</small></> : '--'}</strong></div><div><span>音程のズレ</span><strong className={inTune ? 'good' : ''}>{cents !== null ? formatCents(cents) : '--'}</strong></div></div>
        <div className={'meter ' + (inTune ? 'meter-good' : '')} aria-label={cents === null ? '音程メーター' : formatCents(cents) + '。中央が正しい音程'}><div className="meter-scale"><span>低い</span><span>合っている</span><span>高い</span></div><div className="meter-track"><div className="meter-zone" /><div className="meter-center" /><div className="meter-marker" style={{ left: markerPosition + '%' }} /></div><div className="meter-ticks" aria-hidden="true"><span>−50</span><span>−25</span><span>0</span><span>+25</span><span>+50</span></div></div>
        </> : <IntonationPanel strings={strings} selected={selectedString} reading={intonation.reading} running={tuner.running}
          cueEnabled={cueEnabled} onCueChange={setCueEnabled} onSelect={setSelectedString}
          onReset={() => resetIntonation(expectedOpen)} />}
        {tuner.running && <div className="level" aria-label={'入力レベル ' + levelPercent + '%'}><span>入力レベル</span><div><i style={{ width: levelPercent + '%' }} /></div><span>{levelHint}</span></div>}
        <button className={'mic-button ' + (tuner.running ? 'stop' : '')} type="button" onClick={toggleMicrophone}><span className="mic-icon" aria-hidden="true">{tuner.running ? '■' : '●'}</span>{tuner.running ? 'マイクを停止' : 'マイクを開始'}</button>
        {tuner.error && <p className="error-message" role="alert">{tuner.error}</p>}{tuner.tooLoud && <p className="clip-warning" role="alert">入力が大きすぎます。入力ゲインを下げてください。</p>}
      </section>

      <section className="settings-shell" aria-label="設定">
        <button className="settings-toggle" type="button" aria-expanded={settingsOpen} aria-controls="settings-panel" onClick={() => setSettingsOpen(open => !open)}><span><span className="eyebrow">SETTINGS</span><strong>設定</strong></span><span className="settings-summary">{settingsSummary}<b>{settingsOpen ? '閉じる' : '開く'}</b></span></button>
        <div id="settings-panel" className={'settings-panel ' + (settingsOpen ? 'open' : '')} hidden={!settingsOpen}>
          <section className="settings-card" aria-labelledby="settings-title"><div className="settings-heading"><div><p className="eyebrow">REFERENCE PITCH</p><h2 id="settings-title">基準ピッチ</h2></div><strong>{referencePitch}<small> Hz</small></strong></div><div className="pitch-controls"><input aria-label="基準ピッチ" type="range" min={MIN_PITCH} max={MAX_PITCH} step="1" value={referencePitch} onChange={event => setReferencePitch(Number(event.target.value))} /><input aria-label="基準ピッチ（数値）" className="pitch-number" type="number" min={MIN_PITCH} max={MAX_PITCH} step="1" value={referencePitch} onChange={event => { const value = Number(event.target.value); if (value >= MIN_PITCH && value <= MAX_PITCH) setReferencePitch(value) }} /><button type="button" onClick={() => setReferencePitch(440)} disabled={referencePitch === 440}>440Hzに戻す</button></div><p className="settings-help">A4 = {referencePitch}Hz · 430〜450Hz · 1Hz刻み</p></section>
          <section className="settings-card sensitivity-card" aria-labelledby="sensitivity-title"><div className="settings-heading"><div><p className="eyebrow">INPUT SENSITIVITY</p><h2 id="sensitivity-title">入力感度</h2></div><strong>{sensitivityLabel}<small> 感度</small></strong></div><div className="pitch-controls sensitivity-controls"><input aria-label="入力感度" type="range" min={MIN_INPUT_THRESHOLD} max={MAX_INPUT_THRESHOLD} step="0.0005" value={sensitivityThreshold} onChange={event => setSensitivityThreshold(Number(event.target.value))} /><output className="sensitivity-value">RMS {sensitivityThreshold.toFixed(4)}</output></div><div className="sensitivity-scale"><span>高感度・小音量向け</span><span>低感度・ノイズに強い</span></div>{sensitivityWarning && <p className="sensitivity-warning" role="status">高感度では周囲のノイズも音として拾いやすくなります。</p>}<p className="settings-help">解析開始の閾値を調整します。音量不足なら左へ、ノイズが多ければ右へ。</p></section>
          <section className="settings-card gain-card" aria-labelledby="gain-title"><div className="settings-heading"><div><p className="eyebrow">INPUT GAIN</p><h2 id="gain-title">入力ゲイン</h2></div><strong>{inputGain.toFixed(1)}<small> 倍</small></strong></div><div className="pitch-controls gain-controls"><input aria-label="入力ゲイン" type="range" min={MIN_GAIN} max={MAX_GAIN} step="0.1" value={inputGain} onChange={event => setInputGain(Number(event.target.value))} /><output className="sensitivity-value">{inputGain.toFixed(1)}x</output></div><div className="sensitivity-scale"><span>1.0x</span><span>{MAX_GAIN.toFixed(1)}x</span></div><p className="settings-help">小さい音ではゲインを上げられます。ノイズも大きくなるので、クリップ警告が出たら下げてください。</p></section>
        </div>
      </section>

      {mode === 'tuner' && <section className="strings-card tuning-card" aria-labelledby="strings-title">
        <button className="tuning-toggle" type="button" aria-expanded={tuningOpen} aria-controls="tuning-list" onClick={() => setTuningOpen(open => !open)}><span><span className="eyebrow">STANDARD TUNING</span><strong id="strings-title">標準チューニング</strong></span><span>{tuningOpen ? '閉じる' : '開く'} <b>{tuningOpen ? '−' : '+'}</b></span></button>
        {tuningOpen && <div id="tuning-list" className="tuning-content"><div className="strings-heading"><span>目標周波数</span></div><div className="string-list">{strings.map((string, index) => <div className={'string-row ' + (target?.name === string.name ? 'selected' : '')} key={string.name}><span className="string-number">{index + 1}</span><strong>{string.name}</strong><span>{frequencyForMidi(string.midi, referencePitch).toFixed(2)} Hz</span></div>)}</div></div>}
      </section>}
    </main>
    <footer><span>pitchleaf</span><span>音程は端末上で処理され、音声は送信されません。</span></footer>
  </div>
}
export default App
