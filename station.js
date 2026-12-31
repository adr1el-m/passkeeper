import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { elements, epoch, liveTracker } from './orbit.js'
import { randomUUID } from 'node:crypto'
const seed = JSON.parse(await readFile(new URL('observations.json', import.meta.url), 'utf8'))
const hour = 3600000
const satellites = ['M2-3', 'M2-4']
const outcomes = [
  'published',
  'frames_not_published',
  'no_identified_images',
  'no_lock',
  'skipped_dark_channels',
]
const valid = (x) =>
  /^20\d{6}T\d{6}$/.test(x.id) &&
  satellites.includes(x.sat) &&
  outcomes.includes(x.outcome) &&
  Number.isFinite(x.peak) &&
  x.peak >= 0 &&
  x.peak <= 90 &&
  Number.isInteger(x.frames) &&
  x.frames >= 0 &&
  x.frames < 100000
export function mergeRows(previous, updates) {
  const byId = new Map()
  for (const r of [...previous, ...updates]) {
    if (!r || !valid(r) || r.id === '20261227T093500') continue
    const { id, sat, peak, frames, outcome } = r
    byId.set(id, { id, sat, peak, frames, outcome })
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id))
}
let rows = mergeRows(seed.rows, [])
let forecast = seed.forecast,
  lastSync = 0,
  live = null,
  origin = 'SSD snapshot',
  pending
const average = (a) => a.reduce((sum, r) => sum + r.frames, 0) / a.length
export function estimate(sat, peak, history = rows) {
  const samples = history
    .filter((x) => x.sat === sat)
    .sort((a, b) => Math.abs(a.peak - peak) - Math.abs(b.peak - peak) || b.id.localeCompare(a.id))
    .slice(0, 12)
  if (samples.length < 5 || peak < 30) return null
  return {
    mean: Math.round(average(samples)),
    n: samples.length,
    published: samples.filter((x) => x.outcome === 'published').length,
    low: Math.min(...samples.map((x) => x.peak)),
    high: Math.max(...samples.map((x) => x.peak)),
  }
}
export function backtest(history) {
  let n = 0,
    baseline = 0,
    model = 0
  for (let i = 24; i < history.length; i++) {
    const { sat, peak, frames } = history[i],
      prior = history.slice(0, i).filter((r) => r.sat === sat)
    const pred = estimate(sat, peak, prior)
    if (!pred) continue
    n++
    baseline += Math.abs(frames - average(prior))
    model += Math.abs(frames - pred.mean)
  }
  return n ? { n, baseline: Math.round(baseline / n), model: Math.round(model / n) } : null
}
export function schedule(f, now = Date.now(), history = rows) {
  if (!(Date.parse(f?.valid_until_utc) > now && Date.parse(f.generated_utc) <= now + 60000)) return []
  const jobs = []
  for (const p of f.passes) {
    const sat = p.satellite,
      peak = p.max_elevation,
      top = Date.parse(p.peak)
    const start = Date.parse(p.aos) - 30000,
      end = Date.parse(p.los) + 30000
    const epoch = Date.parse(f.satellites.find((x) => x.name === sat)?.epoch)
    if (
      !satellites.includes(sat) ||
      !Number.isFinite(peak) ||
      peak < 30 ||
      peak > 90 ||
      !(
        epoch >= now - 5 * 24 * hour &&
        epoch <= now + 24 * hour &&
        end > now &&
        start < top &&
        top < end &&
        end - start <= 1500000 &&
        top <= Math.min(now + 48 * hour, Date.parse(f.valid_until_utc)) &&
        top < Date.parse('2027-04-01T00:00:00+08:00')
      )
    )
      continue
    if (jobs.some((j) => j.sat === sat && Math.abs(j.top - top) < 35 * 60000)) continue
    jobs.push({ start, end, top, sat, peak, estimate: estimate(sat, peak, history) })
  }
  jobs.sort((a, b) => a.start - b.start)
  const groups = []
  for (const j of jobs) {
    let g = groups.at(-1)
    if (!g || j.start > g.end) {
      g = { start: j.start, end: j.end, passes: [] }
      groups.push(g)
    }
    g.end = Math.max(g.end, j.end)
    g.passes.push(j)
  }
  for (const g of groups) {
    g.bytes = (g.end - g.start) * 2560
    g.priority = Math.max(...g.passes.map((p) => p.estimate?.mean ?? 0))
  }
  const best = groups.slice().sort((a, b) => b.priority - a.priority)[0]
  if (best?.priority) best.preferred = true
  return groups
}
export function agenda(groups) {
  const stamp = (t) => new Date(t).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z'
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Passkeeper//Taguig//EN']
  for (const g of groups) {
    const name = g.passes.map((p) => p.sat).join(' + ')
    lines.push(
      'BEGIN:VEVENT',
      'UID:' +
        g.passes.map((p) => p.sat).join('-') +
        '-' +
        Math.round(g.passes[0].top / 900000) +
        '@passkeeper',
      'DTSTAMP:' + stamp(Date.now()),
      'DTSTART:' + stamp(g.start),
      'DTEND:' + stamp(g.end),
      'SUMMARY:Meteor ' + name + ' | Taguig reception' + (g.preferred ? ' | Priority' : ''),
      'BEGIN:VALARM',
      'TRIGGER:-PT5M',
      'ACTION:DISPLAY',
      'DESCRIPTION:Check the receiver',
      'END:VALARM',
      'END:VEVENT',
    )
  }
  return [...lines, 'END:VCALENDAR', ''].join('\r\n')
}
async function feed(kind) {
  const r = await fetch('https://orbit.adrielmagalona.com/api/feed?kind=' + kind, {
    signal: AbortSignal.timeout(6500),
    redirect: 'error',
  })
  if (!r.ok) throw Error('ORBIT unavailable')
  return r.json()
}
async function persist(file, value) {
  const tmp = file + '.' + randomUUID()
  await writeFile(tmp, value)
  await rename(tmp, file)
}
// Keep the forecast moving even when the receiver archive has stopped updating.
async function regenerate(now) {
  const next = {
    generated_utc: new Date(now).toISOString(),
    valid_until_utc: new Date(now + 48 * hour).toISOString(),
    satellites: [],
    passes: [],
  }
  await Promise.allSettled(
    [57166, 59051].map(async (id) => {
      const name = id === 57166 ? 'M2-3' : 'M2-4'
      const { lines } = await elements(id, false, now)
      const track = await liveTracker(lines, { lat: 14.52, lon: 121.05 })
      next.satellites.push({ name, epoch: new Date(epoch(lines, id)).toISOString() })
      let pass = null
      for (let t = now - 1800000; t <= now + 48 * hour; t += 10000) {
        const [el] = track(t)
        if (el >= 10) {
          pass ??= { aos: new Date(t).toISOString(), satellite: name, max_elevation: 0 }
          if (el > pass.max_elevation) {
            pass.peak = new Date(t).toISOString()
            pass.max_elevation = el
          }
        } else if (pass) {
          if (pass.max_elevation >= 30)
            next.passes.push({
              ...pass,
              max_elevation: +pass.max_elevation.toFixed(2),
              los: new Date(t).toISOString(),
            })
          pass = null
        }
      }
    }),
  )
  if (next.passes.length) {
    forecast = next
    origin = 'Sprite SGP4 · city coordinates'
  }
}
async function refresh() {
  await mkdir('data', { recursive: true })
  if (!lastSync) {
    try {
      const saved = JSON.parse(await readFile('data/station.json', 'utf8'))
      rows = mergeRows(saved.rows, rows)
      if (Date.parse(saved.forecast.generated_utc) > Date.parse(forecast.generated_utc)) {
        forecast = saved.forecast
        origin = 'Sprite cache'
      }
    } catch {}
  }
  const [archive, orbits, heartbeat] = await Promise.all(
    ['archive', 'orbits', 'station'].map((k) => feed(k).catch(() => null)),
  )
  if (Array.isArray(archive?.pass_diagnostics)) {
    const updates = archive.pass_diagnostics
      .filter((x) => x?.id > seed.rows.at(-1).id)
      .map((x) => ({
        id: x.id,
        sat: x.satellite,
        peak: x.peak_elevation_deg,
        frames: x.frames,
        outcome: x.outcome,
      }))
    rows = mergeRows(rows, updates)
  }
  if (
    Array.isArray(orbits?.passes) &&
    Array.isArray(orbits.satellites) &&
    Date.parse(orbits.generated_utc) >= Date.parse(forecast.generated_utc)
  ) {
    forecast = {
      generated_utc: orbits.generated_utc,
      valid_until_utc: orbits.valid_until_utc,
      satellites: orbits.satellites.filter(Boolean).map(({ name, epoch }) => ({ name, epoch })),
      passes: orbits.passes
        .filter(Boolean)
        .map(({ satellite, aos, peak, los, max_elevation }) => ({
          satellite,
          aos,
          peak,
          los,
          max_elevation,
        })),
    }
    origin = 'ORBIT feed'
  } else if (origin === 'ORBIT feed') origin = 'Sprite cache'
  live = heartbeat
    ? {
        sample: Date.parse(heartbeat.sampled_utc),
        recording: heartbeat.recording_iq === true,
        sdr: heartbeat.sdr_present === true,
      }
    : null
  if (!schedule(forecast).length || Date.parse(forecast.valid_until_utc) < Date.now() + 6 * hour)
    await regenerate(Date.now())
  const jobs = schedule(forecast)
  await persist('data/station.json', JSON.stringify({ rows, forecast, jobs }))
  await persist('data/reception.ics', agenda(jobs))
  lastSync = Date.now()
}
export function sync() {
  if (!pending && Date.now() - lastSync > 60000)
    pending = refresh().finally(() => {
      pending = null
    })
  return pending ?? Promise.resolve()
}
export function station(now = Date.now()) {
  const jobs = schedule(forecast, now)
  const receiver = live && now - live.sample >= 0 && now - live.sample < 150000 ? live : null
  return {
    jobs,
    origin,
    generated: forecast.generated_utc,
    receiver,
    count: rows.length,
    published: rows.filter((x) => x.outcome === 'published').length,
    outcomes: Object.fromEntries(outcomes.map((k) => [k, rows.filter((x) => x.outcome === k).length])),
    latest: rows.at(-1),
    audit: backtest(rows),
    recent: rows.slice(-40),
  }
}
