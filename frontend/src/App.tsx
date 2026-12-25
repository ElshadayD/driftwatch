import { useState } from 'react'
import { Activity, Download, Upload } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

type Feature = { name: string; type: string; severity: string; drifted: boolean; p_value: number | null; q_value?: number
  missing_reference: number; missing_current: number; missing_q_value?: number; n_reference: number; n_current: number
  metrics: Record<string, any>; distribution: { bin: string; reference: number; current: number }[]; notes: string[] }
type Result = { summary: Record<string, number>; features: Feature[]
  columns: { only_reference: string[]; only_current: string[]; skipped: { name: string; reason: string }[] } }

const tone: Record<string, string> = { high: 'bg-rose-100 text-rose-800', moderate: 'bg-amber-100 text-amber-900', low: 'bg-sky-100 text-sky-800', none: 'bg-emerald-100 text-emerald-800' }
const fmt = (v: unknown) => typeof v !== 'number' ? '–' : v !== 0 && Math.abs(v) < 0.001 ? v.toExponential(2) : v.toFixed(3)
const pct = (v: number) => `${(v * 100).toFixed(1)}%`
const Badge = ({ s }: { s: string }) => <span className={`rounded px-2 py-0.5 text-xs font-semibold ${tone[s]}`}>{s}</span>

function download(r: Result) {
  const cols = ['feature','type','severity','drifted','psi','ks_statistic','wasserstein','wasserstein_normalized','chi2_statistic','total_variation','p_value','q_value','missing_reference','missing_current','missing_q_value','n_reference','n_current','new_categories','disappeared_categories','notes']
  const cell = (v: unknown) => { let s = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"` }
  const rows = r.features.map(f => { const row: Record<string, any> = { ...f, ...f.metrics, feature: f.name }
    return cols.map(c => cell(Array.isArray(row[c]) ? row[c].join('; ') : row[c])).join(',') })
  r.columns.skipped.forEach(s => rows.push(cols.map(c => cell(({ feature: s.name, type: 'skipped', notes: s.reason } as any)[c])).join(',')))
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([[cols.join(','), ...rows].join('\n')], { type: 'text/csv' }))
  a.download = 'driftwatch-report.csv'; a.click(); URL.revokeObjectURL(a.href)
}

export default function App() {
  const [files, setFiles] = useState<{ reference?: File; current?: File }>({})
  const [result, setResult] = useState<Result>()
  const [picked, setPicked] = useState('')
  const [filter, setFilter] = useState('all')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function compare() {
    setBusy(true); setError(''); setResult(undefined)
    try {
      const body = new FormData(); body.append('reference', files.reference!); body.append('current', files.current!)
      const res = await fetch('/api/analyze', { method: 'POST', body })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data) throw new Error(typeof data?.detail === 'string' ? data.detail : `Analysis failed (${res.status}). Check that the backend is running.`)
      setResult(data); setPicked(data.features[0].name); setFilter('all')
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  const s = result?.summary
  const shown = result?.features.filter(f => filter === 'all' || f.type === filter) ?? []
  const f = shown.find(x => x.name === picked) ?? shown[0]
  return <>
    <header className="bg-ink px-6 py-5 text-white"><div className="mx-auto flex max-w-6xl items-center gap-3">
      <Activity className="text-pink-400" /><h1 className="text-xl font-semibold">DriftWatch</h1><p className="text-sm text-slate-300">Automated data drift detection</p></div></header>
    <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      <section className="panel grid items-end gap-4 md:grid-cols-[1fr_1fr_auto]">
        {(['reference', 'current'] as const).map(k => <label key={k} className="block cursor-pointer rounded-md border-2 border-dashed border-slate-300 p-4 focus-within:border-ink hover:border-ink">
          <span className="flex items-center gap-2 font-medium"><Upload size={16} />{k === 'reference' ? 'Reference CSV (historical)' : 'Current CSV (new)'}</span>
          <input type="file" accept=".csv" className="mt-2 w-full text-sm" onChange={e => { setFiles({ ...files, [k]: e.target.files?.[0] }); setResult(undefined) }} /></label>)}
        <button onClick={compare} disabled={!files.reference || !files.current || busy} className="rounded-md bg-ink px-5 py-3 font-medium text-white disabled:opacity-40">{busy ? 'Comparing…' : 'Compare datasets'}</button>
      </section>
      {error && <p role="alert" className="panel !border-rose-300 text-rose-800">{error}</p>}
      {!result && !error && <p className="text-slate-600">Choose two CSV files with matching column names to see which features have changed.</p>}
      {result && s && f && <>
        <section className="panel flex flex-wrap items-center justify-between gap-4">
          <div><h2 className="text-2xl font-semibold">{s.drifted ? `${s.drifted} of ${s.analyzed} features drifted (${pct(s.share)})` : `No moderate or high drift in ${s.analyzed} features`}</h2>
            <p className="mt-1 text-sm text-slate-600">Numerical: {s.numerical_drifted} of {s.numerical} drifted. Categorical: {s.categorical_drifted} of {s.categorical}. Rows: {s.reference_rows.toLocaleString()} reference, {s.current_rows.toLocaleString()} current.</p></div>
          <button onClick={() => download(result)} className="flex items-center gap-2 rounded-md border border-ink px-4 py-2 font-medium"><Download size={16} />Download CSV report</button>
        </section>
        {(['only_reference', 'only_current'] as const).map(k => result.columns[k].length > 0 && <p key={k} className="text-sm">Only in {k.slice(5)} file: {result.columns[k].join(', ')}</p>)}
        {result.columns.skipped.map(x => <p key={x.name} className="text-sm">Skipped {x.name}: {x.reason}</p>)}
        <section className="panel"><div className="mb-3 flex justify-between"><h3 className="font-semibold">Features ranked by drift severity</h3>
          <select aria-label="Feature type" value={filter} onChange={e => setFilter(e.target.value)} className="rounded border px-2 text-sm">{['all', 'numerical', 'categorical'].map(o => <option key={o} disabled={o !== 'all' && !s[o]}>{o}</option>)}</select></div>
          <ResponsiveContainer height={220}><BarChart data={shown.slice(0, 20).map(x => ({ name: x.name, PSI: x.metrics.psi ?? 0 }))}>
            <CartesianGrid vertical={false} stroke="#e2e8f0" /><XAxis dataKey="name" fontSize={12} /><YAxis fontSize={12} /><Tooltip /><Bar dataKey="PSI" fill="#14263d" onClick={(d: any) => setPicked(d.name)} cursor="pointer" /></BarChart></ResponsiveContainer>
          <div className="mt-3 max-h-80 overflow-auto"><table className="w-full whitespace-nowrap text-left text-sm"><thead><tr className="border-b">{['Feature', 'Type', 'Severity', 'PSI', 'Adjusted p', 'Missing (ref → cur)'].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
            <tbody>{shown.map(x => <tr key={x.name} className={`border-b border-slate-100 ${x === f ? 'bg-mist' : ''}`}><td className="p-2"><button className="font-medium underline" onClick={() => setPicked(x.name)}>{x.name}</button></td><td className="p-2">{x.type}</td><td className="p-2"><Badge s={x.severity} /></td><td className="p-2">{fmt(x.metrics.psi)}</td><td className="p-2">{fmt(x.q_value)}</td><td className="p-2">{pct(x.missing_reference)} → {pct(x.missing_current)}</td></tr>)}</tbody></table></div>
        </section>
        <section className="panel"><h3 className="mb-3 flex items-center gap-2 font-semibold">{f.name}: reference vs current (% of non-missing) <Badge s={f.severity} /></h3>
          <ResponsiveContainer height={260}><BarChart data={f.distribution}><CartesianGrid vertical={false} stroke="#e2e8f0" /><XAxis dataKey="bin" fontSize={11} /><YAxis unit="%" fontSize={12} /><Tooltip /><Legend />
            <Bar dataKey="reference" fill="#6b819c" /><Bar dataKey="current" fill="#c2386b" /></BarChart></ResponsiveContainer>
          {f.notes.map(n => <p key={n} className="mt-2 rounded bg-amber-50 p-2 text-sm">{n}</p>)}
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
            {Object.entries({ ...f.metrics, p_value: f.p_value, adjusted_p: f.q_value, missing_adjusted_p: f.missing_q_value, n_reference: f.n_reference, n_current: f.n_current }).filter(([k]) => !k.endsWith('_stats')).map(([k, v]) =>
              <div key={k}><dt className="text-slate-500">{k.replace(/_/g, ' ')}</dt><dd className="break-words font-medium">{Array.isArray(v) ? v.join(', ') || 'none' : k.startsWith('n_') ? String(v) : fmt(v)}</dd></div>)}
          </dl>
          {f.metrics.reference_stats && <p className="mt-3 text-sm">{['mean', 'median', 'std', 'min', 'max'].map(k => <span key={k} className="mr-4 inline-block">{k}: {fmt(f.metrics.reference_stats[k])} → {fmt(f.metrics.current_stats[k])}</span>)}</p>}
        </section>
        <section className="panel text-sm leading-6"><h3 className="font-semibold">How to read these results</h3>
          <p>Severity comes from the size of the change (PSI, KS distance, Wasserstein distance in reference standard deviations, total variation, new or lost categories). The adjusted p-value (Benjamini–Hochberg) only checks whether the change is likely to be more than sampling noise. With large samples, trivial changes can be significant; with small ones, real changes can be missed.</p>
          <p>Thresholds are rules of thumb, not business limits. Features are tested one at a time, so changes in relationships between features, or in model accuracy, are not detected.</p></section>
      </>}
    </main>
  </>
}
