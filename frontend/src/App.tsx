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
const tone: Record<string, string> = { high: 'bg-rose-100 text-rose-800', moderate: 'bg-amber-100 text-amber-900', low: 'bg-sky-100 text-sky-800', none: 'bg-emerald-100 text-emerald-800' }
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
  const cols = ['feature','type','severity','drifted','psi','ks_statistic','wasserstein','wasserstein_normalized','chi2_statistic','total_variation','p_value','q_value','missing_reference','missing_current','missing_q_value','n_reference','n_current','new_categories','disappeared_categories','notes']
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
      setResult(data); setPicked(data.features[0].name); setType('all'); setSeverity('all'); setQuery(''); setCopied(false)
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
  const ring = `conic-gradient(${score >= 80 ? colour.none : score >= 50 ? colour.moderate : colour.high} ${score}%, #e2e8f0 0)`

  return <>
    <header className="bg-ink px-6 py-5 text-white"><div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3">
      <Activity className="text-pink-400" /><h1 className="text-xl font-semibold">DriftWatch</h1><p className="text-sm text-slate-300">See what changed in your data</p></div></header>
    <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      <section className="panel">
        <div className="grid gap-4 md:grid-cols-2">
          {(['reference', 'current'] as const).map(k => <div key={k} className="relative">
            <label onDragOver={e => { e.preventDefault(); setOver(k) }} onDragLeave={() => setOver(undefined)}
              onDrop={e => { e.preventDefault(); setOver(undefined); choose(k, e.dataTransfer.files[0]) }}
              className={`flex min-h-32 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed p-4 text-center focus-within:ring-2 focus-within:ring-ink ${over === k ? 'border-cur bg-pink-50' : files[k] ? 'border-emerald-500 bg-emerald-50' : 'border-slate-300 hover:border-ink'}`}>
              {files[k] ? <FileText /> : <Upload />}
              <span className="font-medium">{k === 'reference' ? 'Old data (reference)' : 'New data (current)'}</span>
              <span className="max-w-full break-all text-sm text-slate-600">{files[k] ? `${files[k]!.name}, ${(files[k]!.size / 1024).toFixed(0)} KB` : 'Drop a CSV here or click to browse'}</span>
              <input type="file" accept=".csv" disabled={busy} className="sr-only" onChange={e => { choose(k, e.target.files?.[0]); e.target.value = '' }} />
            </label>
            {files[k] && <button aria-label={`Remove ${k} file`} onClick={() => choose(k)} className="absolute right-2 top-2 rounded p-1 hover:bg-white"><X size={16} /></button>}
          </div>)}
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-3">
          <button onClick={demo} disabled={busy} className="flex items-center gap-2 rounded-md border border-ink px-4 py-2 font-medium disabled:opacity-40"><Sparkles size={16} />Try with sample data</button>
          <button onClick={() => compare()} disabled={!files.reference || !files.current || busy} className="flex items-center gap-2 rounded-md bg-ink px-5 py-2 font-medium text-white disabled:opacity-40">{busy && <Loader2 size={16} className="animate-spin" />}{busy ? 'Comparing…' : 'Compare datasets'}</button>
        </div>
      </section>
      {error && <p role="alert" className="panel !border-rose-300 text-rose-800">{error}</p>}

      {result && s && <>
        <section className="panel flex flex-wrap items-center gap-6">
          <div className="grid size-28 place-items-center rounded-full" style={{ background: ring }} title="100 means every feature is stable">
            <div className="grid size-22 place-items-center rounded-full bg-white text-center"><div><b className="text-3xl">{score}</b><div className="text-xs text-slate-500">stability</div></div></div></div>
          <div className="min-w-60 flex-1">
            <h2 className="text-2xl font-semibold">{s.drifted ? `${s.drifted} of ${s.analyzed} features drifted` : `No moderate or high drift in ${s.analyzed} features`}</h2>
            <p className="mt-1 text-sm text-slate-600">{s.reference_rows.toLocaleString()} old rows compared with {s.current_rows.toLocaleString()} new rows. Numerical drifted: {s.numerical_drifted} of {s.numerical}. Categorical drifted: {s.categorical_drifted} of {s.categorical}.</p>
            <div className="mt-3 flex flex-wrap gap-2">{levels.map(l => <button key={l} aria-pressed={severity === l} onClick={() => setSeverity(severity === l ? 'all' : l)}
              className={`rounded-full px-3 py-1 text-sm font-medium ${tone[l]} ${severity === l ? 'ring-2 ring-ink' : ''}`}>{label[l]}: {count(l)}</button>)}</div>
          </div>
          <div className="flex flex-col gap-2 text-sm">
            <button onClick={() => download(result)} className="flex items-center gap-2 rounded-md border border-ink px-4 py-2 font-medium"><Download size={16} />Download CSV report</button>
            <button onClick={() => save('driftwatch-report.json', JSON.stringify(result, null, 2), 'application/json')} className="flex items-center gap-2 rounded-md border border-slate-300 px-4 py-2"><Download size={16} />Download JSON</button>
            <button onClick={() => copy(result)} className="flex items-center gap-2 rounded-md border border-slate-300 px-4 py-2">{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? 'Summary copied' : 'Copy summary'}</button>
          </div>
        </section>
        {(['only_reference', 'only_current'] as const).map(k => result.columns[k].length > 0 && <p key={k} className="text-sm">Only in {k.slice(5)} file: {result.columns[k].join(', ')}</p>)}
        {result.columns.skipped.map(x => <p key={x.name} className="text-sm">Skipped {x.name}: {x.reason}</p>)}

        <section className="panel"><h3 className="mb-3 font-semibold">Features ranked by drift severity</h3>
          <ResponsiveContainer height={200}><BarChart data={shown.slice(0, 20).map(x => ({ name: x.name, severity: x.severity, PSI: x.metrics.psi ?? 0 }))}>
            <CartesianGrid vertical={false} stroke="#e2e8f0" /><XAxis dataKey="name" fontSize={12} /><YAxis fontSize={12} /><Tooltip />
            <Bar dataKey="PSI" cursor="pointer" onClick={(d: any) => setPicked(d.name)}>{shown.slice(0, 20).map(x => <Cell key={x.name} fill={colour[x.severity]} />)}</Bar></BarChart></ResponsiveContainer>
          <div className="mt-3 max-h-72 overflow-auto"><table className="w-full whitespace-nowrap text-left text-sm">
            <thead><tr className="border-b">{['Feature', 'Type', 'Severity', 'PSI', 'Adjusted p', 'Missing (old, new)'].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
            <tbody>{shown.map(x => <tr key={x.name} className={`border-b border-slate-100 ${x === f ? 'bg-mist' : ''}`}>
              <td className="p-2"><button className="font-medium underline" onClick={() => setPicked(x.name)}>{x.name}</button></td><td className="p-2">{x.type}</td><td className="p-2"><Badge s={x.severity} /></td>
              <td className="p-2">{fmt(x.metrics.psi)}</td><td className="p-2">{fmt(x.q_value)}</td><td className="p-2">{pct(x.missing_reference)}, {pct(x.missing_current)}</td></tr>)}</tbody></table></div>
        </section>

        <div className="grid items-start gap-5 lg:grid-cols-[18rem_1fr]">
          <section className="panel space-y-3">
            <label className="flex items-center gap-2 rounded-md border border-slate-300 px-2"><Search size={16} /><input aria-label="Search features" placeholder="Search features" value={query} onChange={e => setQuery(e.target.value)} className="w-full py-2 text-sm outline-none" /></label>
            <select aria-label="Feature type" value={type} onChange={e => setType(e.target.value)} className="w-full rounded-md border border-slate-300 p-2 text-sm">
              <option value="all">All types</option><option value="numerical">Numerical</option><option value="categorical">Categorical</option></select>
            <ul className="max-h-[32rem] overflow-auto">{shown.map(x => <li key={x.name}><button aria-current={x === f} onClick={() => setPicked(x.name)}
              className={`flex w-full items-center justify-between gap-2 rounded-md p-2 text-left text-sm ${x === f ? 'bg-mist font-semibold' : 'hover:bg-slate-50'}`}>
              <span className="break-all">{x.name}</span><Badge s={x.severity} /></button></li>)}</ul>
            {!shown.length && <p className="text-sm text-slate-600">No features match. <button className="underline" onClick={() => { setQuery(''); setType('all'); setSeverity('all') }}>Clear filters</button></p>}
          </section>

          {f && <section className="panel min-w-0">
            <h3 className="mb-3 flex items-center gap-2 text-lg font-semibold">{f.name} <Badge s={f.severity} /></h3>
            <div className="mb-4 rounded-md border-l-4 bg-slate-50 p-3 text-sm leading-6" style={{ borderColor: colour[f.severity] }}>
              <p><b>What changed:</b> {explain(f).what}</p><p><b>What to do:</b> {explain(f).next}</p></div>
            <ResponsiveContainer height={280}><BarChart data={f.distribution}><CartesianGrid vertical={false} stroke="#e2e8f0" /><XAxis dataKey="bin" fontSize={11} /><YAxis unit="%" fontSize={12} /><Tooltip /><Legend />
              <Bar dataKey="reference" name="Old" fill="#6b819c" /><Bar dataKey="current" name="New" fill="#c2386b" /></BarChart></ResponsiveContainer>
            {f.notes.map(n => <p key={n} className="mt-2 rounded bg-amber-50 p-2 text-sm">{n}</p>)}
            <details className="mt-4 text-sm"><summary className="cursor-pointer font-medium">Show statistics</summary>
              <dl className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
                {Object.entries({ ...f.metrics, p_value: f.p_value, adjusted_p: f.q_value, missing_adjusted_p: f.missing_q_value, n_reference: f.n_reference, n_current: f.n_current }).filter(([k]) => !k.endsWith('_stats')).map(([k, v]) =>
                  <div key={k}><dt className="text-slate-500">{k.replace(/_/g, ' ')}</dt><dd className="break-words font-medium">{Array.isArray(v) ? v.join(', ') || 'none' : k.startsWith('n_') ? String(v) : fmt(v)}</dd></div>)}
              </dl>
              {f.metrics.reference_stats && <p className="mt-3">{['mean', 'median', 'std', 'min', 'max'].map(k => <span key={k} className="mr-4 inline-block">{k}: {fmt(f.metrics.reference_stats[k])} → {fmt(f.metrics.current_stats[k])}</span>)}</p>}
            </details>
          </section>}
        </div>
        <p className="text-sm text-slate-600">The stability score is a quick summary weighted by severity, not a statistical measure. The adjusted p-value only checks whether a change is likely to be more than sampling noise, not whether it matters. Thresholds are rules of thumb, and changes in relationships between features or in model accuracy are not detected.</p>
      </>}
    </main>
  </>
}
