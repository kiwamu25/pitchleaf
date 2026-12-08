import { REQUIRED_FRET_SAMPLES, summarizeIntonation } from './intonation'
import type { IntonationReading } from './intonation'

type Props = {
  strings: { name: string; midi: number }[]
  selected: number
  onSelect: (index: number) => void
  reading: IntonationReading
  running: boolean
  cueEnabled: boolean
  onCueChange: (value: boolean) => void
  onReset: () => void
}

export function IntonationPanel({ strings, selected, onSelect, reading, running, cueEnabled, onCueChange, onReset }: Props) {
  const { open, fretted, waitingForMute } = reading
  const result = open !== null && fretted.length === REQUIRED_FRET_SAMPLES ? summarizeIntonation(open, fretted) : null
  const directions = {
    ok: 'ほぼ合っているよ。サドルはそのままでOK。',
    away: 'サドルをネックから遠ざける（弦長を長く）。',
    toward: 'サドルをネックに近づける（弦長を短く）。',
    unstable: '3回の値にばらつきがあるよ。押さえる強さを揃えて測り直してね。',
    check: 'ズレが大きいので、まず弦と押さえるフレットを確認して測り直してね。',
  }
  const rounded = result ? Math.round(result.cents * 10) / 10 : 0
  return <div className="intonation">
    <div className="intonation-heading">
      <h2>オクターブ調整</h2>
      <label><input type="checkbox" checked={cueEnabled} onChange={event => onCueChange(event.target.checked)} /> 確認音</label>
    </div>
    <p className="intonation-help">調弦してから、調整したい弦を選んでね。ほかの弦は鳴らさず、12Fは普段の力で押さえる。</p>
    <div className="intonation-strings" role="group" aria-label="測る弦">
      {strings.map((string, index) =>
        <button key={string.midi} type="button" aria-pressed={selected === index} onClick={() => onSelect(index)}>
          <small>{6 - index}弦</small>{string.name}
        </button>
      )}
    </div>
    <div className="intonation-steps">
      <div><span>1. 開放</span><strong>{open === null ? '未測定' : `${open.toFixed(2)} Hz`}</strong></div>
      <div><span>2. 12F</span><strong>{fretted.length} / {REQUIRED_FRET_SAMPLES} 回</strong></div>
    </div>
    <div className="intonation-feedback" aria-live="polite" aria-atomic="true">
      {result ? <>
        <div className={'intonation-offset' + (result.direction === 'ok' ? ' good' : '')}>
          {rounded > 0 ? '+' : ''}{rounded.toFixed(1)} <small>cent</small>
        </div>
        <p>{directions[result.direction]}</p>
        {(result.direction === 'away' || result.direction === 'toward') && <p className="intonation-help">サドルを動かしたら、開放を調弦し直してから再測定。</p>}
      </> : <p>{!running ? '「マイクを開始」を押すと測定できるよ。'
        : waitingForMute ? '音が取れたよ。いったん弦をミュートしてね。'
        : open === null ? '開放弦を1回鳴らしてね。'
        : '12Fを押さえて1回鳴らしてね。'}</p>}
    </div>
    {open !== null && <button className="intonation-reset" type="button" onClick={onReset}>同じ弦を測り直す</button>}
  </div>
}
