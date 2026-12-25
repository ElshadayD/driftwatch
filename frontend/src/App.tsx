import { useState } from 'react'
import { Activity, Check, Copy, Download, FileText, Loader2, Search, Sparkles, Upload, X } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

type Feature = { name: string; type: string; severity: string; drifted: boolean; p_value: number | null; q_value?: number
  missing_reference: number; missing_current: number; missing_q_value?: number; n_reference: number; n_current: number
  metrics: Record<string, any>; distribution: { bin: string; reference: number; current: number }[]; notes: string[] }
type Result = { summary: Record<string, number>; features: Feature[]
  columns: { only_reference: string[]; only_current: string[]; skipped: { name: string; reason: string }[] } }
type Side = 'reference' | 'current'

const levels = ['high', 'moderate', 'low', 'none']
const tone: Record<string, string> = { high: 'bg-rose-500/20 text-rose-300', moderate: 'bg-amber-500/20 text-amber-300', low: 'bg-sky-500/20 text-sky-300', none: 'bg-emerald-500/20 text-emerald-300' }
const colour: Record<string, string> = { high: '#e11d48', moderate: '#f59e0b', low: '#38bdf8', none: '#10b981' }
const label: Record<string, string> = { high: 'High', moderate: 'Moderate', low: 'Low', none: 'Stable' }
const fmt = (v: unknown) => typeof v !== 'number' ? '–' : v !== 0 && Math.abs(v) < 0.001 ? v.toExponential(2) : v.toFixed(3)
const pct = (v: number) => `${(v * 100).toFixed(1)}%`
const Badge = ({ s }: { s: string }) => <span className={`rounded px-2 py-0.5 text-xs font-semibold ${tone[s]}`}>{label[s]}</span>

/** Plain-language findings for one feature. */
function explain(f: Feature) {
  const out: string[] = []
  const a = f.metrics.reference_stats, b = f.metrics.current_stats
  if (a && b && f.severity !== 'none') {
    out.push(`The average went from ${fmt(a.mean)} to ${fmt(b.mean)}.`)
    if (a.std > 0 && Math.abs(b.std / a.std - 1) > 0.25) out.push(`The spread became ${b.std > a.std ? 'wider' : 'narrower'}.`)
  }
  if (f.metrics.new_categories?.length) out.push(`New values appeared: ${f.metrics.new_categories.slice(0, 5).join(', ')}.`)
  if (f.metrics.disappeared_categories?.length) out.push(`Values no longer seen: ${f.metrics.disappeared_categories.slice(0, 5).join(', ')}.`)
  if (Math.abs(f.missing_current - f.missing_reference) >= 0.02) out.push(`Missing values went from ${pct(f.missing_reference)} to ${pct(f.missing_current)}.`)
  if (!out.length) out.push(f.severity === 'none' ? 'No meaningful change detected.' : 'The overall shape of the values changed. Compare the bars below.')
  const next = f.drifted ? 'Check where this column comes from, then decide whether models or reports that use it need updating.'
    : f.severity === 'low' ? 'Keep an eye on it in the next comparison.' : 'No action needed.'
  return { what: out.join(' '), next }
}

function save(name: string, text: string, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name; a.click(); URL.revokeObjectURL(a.href)
}

function download(r: Result) {
  const cols = ['feature','type','severity','drifted','kl','js','psi','ks_statistic','wasserstein','wasserstein_normalized','chi2_statistic','total_variation','p_value','q_value','missing_reference','missing_current','missing_q_value','n_reference','n_current','new_categories','disappeared_categories','notes']
  const cell = (v: unknown) => { let s = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"` }
  const rows = r.features.map(f => { const row: Record<string, any> = { ...f, ...f.metrics, feature: f.name }
    return cols.map(c => cell(Array.isArray(row[c]) ? row[c].join('; ') : row[c])).join(',') })
  r.columns.skipped.forEach(s => rows.push(cols.map(c => cell(({ feature: s.name, type: 'skipped', notes: s.reason } as any)[c])).join(',')))
  save('driftwatch-report.csv', [cols.join(','), ...rows].join('\n'), 'text/csv')
}

/** Built-in demo data with deliberate drift. */
function sample(drift: boolean) {
  const normal = (m: number, s: number) => m + s * Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random())
  const pick = (v: string[]) => v[Math.floor(Math.random() * v.length)]
  const rows = Array.from({ length: 1500 }, () => [
    normal(50, 10), normal(drift ? 63 : 50, 10), normal(100, drift ? 28 : 10),
    pick(drift ? ['basic', 'plus', 'pro', 'pro', 'pro'] : ['basic', 'basic', 'basic', 'plus', 'pro']),
    pick(drift ? ['web', 'app'] : ['web', 'shop']), pick(['north', 'south']),
    Math.random() < (drift ? 0.3 : 0.02) ? '' : Math.floor(18 + Math.random() * 52)].join(','))
  const name = drift ? 'sample-current.csv' : 'sample-reference.csv'
  return new File([['score,income,latency,plan,channel,region,age', ...rows].join('\n')], name, { type: 'text/csv' })
}

export default function App() {
  const [files, setFiles] = useState<Partial<Record<Side, File>>>({})
  const [result, setResult] = useState<Result>()
  const [picked, setPicked] = useState('')
  const [type, setType] = useState('all')
  const [severity, setSeverity] = useState('all')
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState<Side>()
  const [copied, setCopied] = useState(false)
  const [target, setTarget] = useState('')

  function choose(side: Side, file?: File) {
    if (busy) return
    if (file && !file.name.toLowerCase().endsWith('.csv')) return setError(`${file.name} is not a CSV file. Choose a file ending in .csv.`)
    setFiles(old => ({ ...old, [side]: file })); setResult(undefined); setError('')
  }

  async function compare(input = files) {
    setBusy(true); setError(''); setResult(undefined)
    try {
      const body = new FormData(); body.append('reference', input.reference!); body.append('current', input.current!)
      const res = await fetch('/api/analyze', { method: 'POST', body })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data) throw new Error(typeof data?.detail === 'string' ? data.detail : `Analysis failed (${res.status}). Check that the backend is running.`)
      setResult(data); setPicked(data.features[0].name); setType('all'); setSeverity('all'); setQuery(''); setCopied(false); setTarget(data.features.find((x: Feature) => x.type === 'categorical')?.name ?? data.features[0].name)
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  function demo() {
    const input = { reference: sample(false), current: sample(true) }
    setFiles(input); compare(input)
  }

  async function copy(r: Result) {
    const lines = r.features.filter(f => f.drifted).map(f => `- ${f.name} (${f.severity}): ${explain(f).what}`)
    const text = [`DriftWatch: ${r.summary.drifted} of ${r.summary.analyzed} features drifted.`, ...lines].join('\n')
    try { await navigator.clipboard.writeText(text); setCopied(true) }
    catch { setError('Could not copy. Download the report instead.') }
  }

  const s = result?.summary
  const all = result?.features ?? []
  const count = (l: string) => all.filter(f => f.severity === l).length
  const weight: Record<string, number> = { high: 1, moderate: 0.6, low: 0.2, none: 0 }
  const score = all.length ? Math.round(100 * (1 - all.reduce((t, f) => t + weight[f.severity], 0) / all.length)) : 0
  const shown = all.filter(f => (type === 'all' || f.type === type) && (severity === 'all' || f.severity === severity)
    && f.name.toLowerCase().includes(query.toLowerCase()))
  const f = shown.find(x => x.name === picked) ?? shown[0]

  const t = all.find(x => x.name === target) ?? all[0]
  const top = f ? Math.ceil(Math.max(...f.distribution.flatMap(d => [d.reference, d.current]), 1)) : 1
  const tip = { contentStyle: { background: '#141824', border: '1px solid #334155' }, cursor: { fill: '#ffffff10' } }
  const btn = 'flex items-center gap-2 rounded-md border border-slate-600 px-3 py-2 text-sm hover:border-teal-400 disabled:opacity-40'

  return <div className="md:flex">
    <aside className="bg-side p-4 md:sticky md:top-0 md:h-screen md:w-52 md:shrink-0">
      <h1 className="mb-4 flex items-center gap-2 text-lg font-semibold"><Activity className="text-teal-400" />DriftWatch</h1>
      <nav className="flex flex-wrap gap-1 text-sm md:flex-col">{[['upload', 'Datasets'], ...(result ? [['overview', 'Overview'], ['target', 'Target drift'], ['features', 'Feature drift'], ['integrity', 'Data integrity']] : [])].map(([id, text]) =>
        <a key={id} href={`#${id}`} className="rounded px-3 py-2 hover:bg-teal-900/40 hover:text-teal-300">{text}</a>)}</nav>
    </aside>
    <main className="min-w-0 flex-1 space-y-5 p-4 sm:p-6">
      <section id="upload" className="panel flex flex-wrap items-center gap-3">
        {(['reference', 'current'] as const).map(k => <label key={k} onDragOver={e => { e.preventDefault(); setOver(k) }} onDragLeave={() => setOver(undefined)}
          onDrop={e => { e.preventDefault(); setOver(undefined); choose(k, e.dataTransfer.files[0]) }}
          className={`min-w-52 flex-1 cursor-pointer rounded-md border border-dashed p-3 text-sm focus-within:ring-2 focus-within:ring-teal-400 ${over === k || files[k] ? 'border-teal-400' : 'border-slate-600'}`}>
          <span className="flex items-center gap-2 font-medium">{files[k] ? <FileText size={16} /> : <Upload size={16} />}{k === 'reference' ? 'Old data (reference)' : 'New data (current)'}</span>
          <span className="break-all text-slate-400">{files[k]?.name ?? 'Drop a CSV or click to browse'}</span>
          <input type="file" accept=".csv" disabled={busy} className="sr-only" onChange={e => { choose(k, e.target.files?.[0]); e.target.value = '' }} />
        </label>)}
        <button onClick={demo} disabled={busy} className={btn}><Sparkles size={16} />Try with sample data</button>
        <button onClick={() => compare()} disabled={!files.reference || !files.current || busy} className={`${btn} bg-teal-700`}>{busy && <Loader2 size={16} className="animate-spin" />}{busy ? 'Comparing…' : 'Compare datasets'}</button>
      </section>
      {error && <p role="alert" className="panel !border-rose-500 text-rose-300">{error}</p>}

      {result && s && t && <>
        <section id="overview" className="panel flex flex-wrap items-center justify-between gap-4">
          <div><h2 className="text-xl font-semibold">{s.drifted} of {s.analyzed} features drifted. Stability score: {score}/100</h2>
            <p className="mt-1 text-sm text-slate-400">Numerical: {s.numerical_drifted} of {s.numerical}. Categorical: {s.categorical_drifted} of {s.categorical}. Rows: {s.reference_rows.toLocaleString()} old, {s.current_rows.toLocaleString()} new.</p>
            <div className="mt-3 flex flex-wrap gap-2">{levels.map(l => <button key={l} aria-pressed={severity === l} onClick={() => setSeverity(severity === l ? 'all' : l)} className={`rounded-full px-3 py-1 text-sm ${tone[l]} ${severity === l ? 'ring-2 ring-white' : ''}`}>{label[l]}: {count(l)}</button>)}</div></div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => download(result)} className={btn}><Download size={16} />CSV report</button>
            <button onClick={() => save('driftwatch-report.json', JSON.stringify(result, null, 2), 'application/json')} className={btn}><Download size={16} />JSON</button>
            <button onClick={() => copy(result)} className={btn}>{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? 'Copied' : 'Copy summary'}</button></div>
        </section>

        <section id="target" className="panel">
          <div className="mb-3 flex flex-wrap items-center gap-4"><h3 className="font-semibold">Target column drift</h3>
            <select aria-label="Target column" value={t.name} onChange={e => setTarget(e.target.value)} className="rounded border border-slate-600 bg-side p-1 text-sm">{all.map(x => <option key={x.name}>{x.name}</option>)}</select>
            <span className="text-sm">KL: {fmt(t.metrics.kl)}</span><span className="text-sm">JS: {fmt(t.metrics.js)}</span></div>
          <ResponsiveContainer height={200}><BarChart data={t.distribution}><CartesianGrid vertical={false} stroke="#2d3446" /><XAxis dataKey="bin" fontSize={11} /><YAxis unit="%" fontSize={11} /><Tooltip {...tip} /><Legend />
            <Bar dataKey="current" name="New data" fill="#3b5bdb" /><Bar dataKey="reference" name="Old data" fill="#a23b9a" /></BarChart></ResponsiveContainer>
        </section>

        <div id="features" className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <section className="panel">
            <h3 className="mb-3 font-semibold">Feature drift</h3>
            <div className="mb-2 flex gap-2">
              <label className="flex min-w-0 flex-1 items-center gap-2 rounded border border-slate-600 px-2"><Search size={14} /><input aria-label="Search features" placeholder="Search" value={query} onChange={e => setQuery(e.target.value)} className="w-full bg-transparent py-1 text-sm outline-none" /></label>
              <select aria-label="Feature type" value={type} onChange={e => setType(e.target.value)} className="rounded border border-slate-600 bg-side text-sm">{['all', 'numerical', 'categorical'].map(o => <option key={o}>{o}</option>)}</select></div>
            <div className="max-h-96 overflow-auto"><table className="w-full text-left text-sm"><thead className="sticky top-0 bg-head"><tr>{['Feature', 'KL', 'JS', 'WS', 'KS', 'Severity'].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
              <tbody>{shown.map(x => <tr key={x.name} onClick={() => setPicked(x.name)} className={`cursor-pointer border-b border-slate-700/60 ${x === f ? 'bg-pick' : 'hover:bg-white/5'}`}>
                <td className="p-2"><button className="break-all text-left">{x.name}</button></td>{['kl', 'js', 'wasserstein', 'ks_statistic'].map(k => <td key={k} className="p-2">{fmt(x.metrics[k])}</td>)}<td className="p-2"><Badge s={x.severity} /></td></tr>)}</tbody></table></div>
            {!shown.length && <p className="mt-2 text-sm">No features match. <button className="underline" onClick={() => { setQuery(''); setType('all'); setSeverity('all') }}>Clear filters</button></p>}
          </section>
          {f && <section className="panel min-w-0">
            <h3 className="mb-3 font-semibold">Distribution for {f.name}</h3>
            <div className="grid gap-3 md:grid-cols-2">{([['current', 'New data', '#7dd3e8'], ['reference', 'Old data', '#e8cd7d']] as const).map(([k, text, c]) =>
              <div key={k}><p className="text-center text-sm" style={{ color: c }}>{text} (%)</p><ResponsiveContainer height={220}><BarChart data={f.distribution} barCategoryGap={1}><CartesianGrid vertical={false} stroke="#2d3446" /><XAxis dataKey="bin" fontSize={10} /><YAxis domain={[0, top]} width={30} fontSize={10} /><Tooltip {...tip} /><Bar dataKey={k} name={text} fill={c} /></BarChart></ResponsiveContainer></div>)}</div>
            <div className="mt-3 rounded border-l-4 bg-white/5 p-3 text-sm leading-6" style={{ borderColor: colour[f.severity] }}><p><b>What changed:</b> {explain(f).what}</p><p><b>What to do:</b> {explain(f).next}</p></div>
            {f.notes.map(n => <p key={n} className="mt-2 text-sm text-amber-300">{n}</p>)}
            <p className="mt-2 text-sm text-slate-400">PSI {fmt(f.metrics.psi)}, adjusted p {fmt(f.q_value)}, total variation {fmt(f.metrics.total_variation)}, chi-square {fmt(f.metrics.chi2_statistic)}</p>
          </section>}
        </div>

        <section id="integrity" className="panel text-sm"><h3 className="mb-2 text-base font-semibold">Data integrity</h3>
          {all.map(x => <p key={x.name}>{x.name}: missing {pct(x.missing_reference)} old, {pct(x.missing_current)} new</p>)}
          {(['only_reference', 'only_current'] as const).map(k => result.columns[k].length > 0 && <p key={k}>Only in {k.slice(5)} file: {result.columns[k].join(', ')}</p>)}
          {result.columns.skipped.map(x => <p key={x.name}>Skipped {x.name}: {x.reason}</p>)}
          <p className="mt-3 text-slate-400">KL and JS use natural logs on smoothed bins. The adjusted p-value checks for sampling noise, not importance. Severity thresholds and the stability score are rules of thumb.</p></section>
      </>}
    </main>
  </div>
}
