import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

export const missions = {
  yield: {
    id: 59051,
    name: 'Meteor M2-4',
    goal: 'Prioritize high estimated frames from similar passes, then longer clear time. Historical counts are not guarantees.',
  },
  meteor: {
    id: 59051,
    name: 'Meteor M2-4',
    goal: 'Maximize time above 10 degrees for weather reception',
  },
  soon: {
    id: 59051,
    name: 'Meteor M2-4',
    goal: 'Find the earliest useful pass, choosing the first peak of at least 25 degrees or the first pass if none qualify',
  },
  iss: {
    id: 25544,
    name: 'ISS',
    goal: 'Choose the highest pass for antenna tracking, regardless of sunlight',
  },
}
// Published elements for reproducible offline analysis, never used for live alarms.
const archive = {
  59051: [
    '1 59051U 24039A   26357.19117347 -.00000032  00000-0  53053-5 0  9991',
    '2 59051  98.7301 314.3654 0006936 352.2989   7.8081 14.22446726146135',
  ],
  25544: [
    '1 25544U 98067A   26364.86035738  .00009442  00000-0  17273-3 0 09993',
    '2 25544  51.6327  46.6228 0006381 185.8291 174.2624 15.50071502602242',
  ],
}
const day = 86400000,
  rad = Math.PI / 180
const { sin, cos, atan2, hypot, sqrt } = Math
export function epoch(lines, id) {
  if (
    !Array.isArray(lines) ||
    lines.length !== 2 ||
    !lines.every(
      (l, i) =>
        typeof l === 'string' && l.startsWith(i + 1 + ' ' + id + (i ? ' ' : 'U')) && l.length >= 68,
    )
  )
    throw Error('Invalid satellite elements')
  const t =
    Date.UTC(2000 + Number(lines[0].slice(18, 20)), 0, 1) + (Number(lines[0].slice(20, 32)) - 1) * day
  if (!Number.isFinite(t)) throw Error('Invalid epoch')
  return Math.round(t)
}
// SatNOGS DB, https://db.satnogs.org/satellite/57166/ . Same expiry as network records.
export const meteorSeed = [
  '1 57166U 23091A   26364.97250175 -.00000029  00000-0  60609-5 0  9995',
  '2 57166  98.5832  55.6450 0003258 332.1634  27.9370 14.24059271182528',
]
export function fresh(lines, id, now) {
  const age = now - epoch(lines, id)
  if (age > 4 * day || age < -4 * day) throw Error('epoch outside four-day limit')
  return lines
}
export async function elements(id, replay, now, log = () => {}) {
  if (replay) return { lines: archive[id], source: 'Archive' }
  await mkdir('data', { recursive: true })
  const file = 'data/' + id + '.json'
  let cache
  try {
    cache = JSON.parse(await readFile(file, 'utf8'))
    fresh(cache.lines, id, now)
    if (now - cache.saved < 3 * 3600000) return { lines: cache.lines, source: 'Disk cache' }
  } catch {
    cache = null
  }
  const urls = [
    'https://celestrak.org/NORAD/elements/gp.php?CATNR=' + id + '&FORMAT=TLE',
    'https://db.satnogs.org/api/tle/?norad_cat_id=' + id,
  ]
  if (id === 25544) urls.push('https://api.wheretheiss.at/v1/satellites/25544/tles?format=text')
  for (const url of urls) {
    const source = new URL(url).hostname
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(3500) })
      if (!r.ok) throw Error('HTTP ' + r.status)
      let lines
      if (source === 'db.satnogs.org') {
        const rows = await r.json()
        const row = (rows.results ?? rows).find((x) => x.tle1?.startsWith('1 ' + id + 'U'))
        lines = [row?.tle1, row?.tle2]
      } else lines = (await r.text()).trim().split(/\r?\n/).slice(-2)
      fresh(lines, id, now)
      const temp = file + randomUUID()
      await writeFile(temp, JSON.stringify({ lines, saved: now }))
      await rename(temp, file)
      return { lines, source }
    } catch (e) {
      const detail =
        /^(HTTP \d{3}|Invalid satellite elements|Invalid epoch|epoch outside four-day limit)$/.test(
          e.message,
        )
          ? e.message
          : e.name
      log('warning', id + ' · ' + source + ' · ' + detail)
    }
  }
  if (cache) return { lines: cache.lines, source: 'Disk cache' }
  if (id === 57166) {
    try {
      return { lines: fresh(meteorSeed, id, now), source: 'SatNOGS · bundled record' }
    } catch {}
  }
  throw Error('No fresh orbital elements for ' + id + '. Try again or select archive replay.')
}

export async function resolveTarget(key, replay, now, log, load = elements) {
  let mission = missions[key]
  try {
    return { mission, ...(await load(mission.id, replay, now, log)) }
  } catch (e) {
    if (replay || mission.id !== 59051 || !e.message.startsWith('No fresh orbital')) throw e
    mission = { ...mission, id: 57166, name: 'Meteor M2-3' }
    log('warning', 'Meteor M2-4 has no fresh data. Switching to Meteor M2-3 · NORAD 57166')
    return { mission, ...(await load(mission.id, false, now, log)) }
  }
}

// Offline approximation only. Rotate the orbital plane for secular J2 drift.
function replayTracker(lines, site) {
  const t0 = epoch(lines, Number(lines[0].slice(2, 7)))
  const [, , inc, node, eDigits, per, mean, motion] = lines[1].trim().split(/\s+/)
  const i = inc * rad,
    n = (Number(motion.slice(0, 11)) * 2 * Math.PI) / 86400,
    e = Number('0.' + eDigits)
  const a = Math.cbrt(398600.4418 / n ** 2),
    k = 1.5 * 0.00108263 * n * (6378.137 / (a * (1 - e * e))) ** 2
  const f = site.lat * rad,
    l = site.lon * rad,
    N = 6378.137 / sqrt(1 - 0.00669438 * sin(f) ** 2)
  return (t) => {
    const dt = (t - t0) / 1000,
      m = mean * rad + n * dt
    let E = m
    for (let j = 0; j < 4; j++) E = m + e * sin(E)
    const u =
      atan2(sqrt(1 - e * e) * sin(E), cos(E) - e) + per * rad + (k * (5 * cos(i) ** 2 - 1) * dt) / 2
    const r = a * (1 - e * cos(E)),
      theta = (280.46061837 + 360.98564736629 * (t / day - 10957.5)) * rad
    const b = node * rad - k * cos(i) * dt - theta - l
    const x = r * (cos(b) * cos(u) - sin(b) * sin(u) * cos(i)) - N * cos(f)
    const east = r * (sin(b) * cos(u) + cos(b) * sin(u) * cos(i))
    const z = r * sin(u) * sin(i) - N * (1 - 0.00669438) * sin(f)
    const north = z * cos(f) - x * sin(f),
      up = x * cos(f) + z * sin(f)
    return [atan2(up, hypot(east, north)) / rad, (atan2(east, north) / rad + 360) % 360]
  }
}
export async function liveTracker(lines, site) {
  const module = await import('satellite.js')
  const s = module.default ?? module
  const sat = s.twoline2satrec(...lines)
  const obs = { latitude: site.lat * rad, longitude: site.lon * rad, height: 0 }
  return (t) => {
    const date = new Date(t),
      state = s.propagate(sat, date)
    if (!state?.position) throw Error('Propagation failed')
    const look = s.ecfToLookAngles(obs, s.eciToEcf(state.position, s.gstime(date)))
    return [look.elevation / rad, look.azimuth / rad]
  }
}
export async function scan(key, site, replay, log = () => {}) {
  const now = Date.now()
  const { lines, source, mission } = await resolveTarget(key, replay, now, log)
  const { id } = mission
  const asOf = epoch(lines, id),
    start = replay ? asOf : now
  const track = replay ? replayTracker(lines, site) : await liveTracker(lines, site)
  const passes = []
  let p
  for (let t = start; t <= start + 2 * day; t += 10000) {
    const [el, az] = track(t)
    if (!Number.isFinite(el + az)) throw Error('Invalid coordinates')
    if (el >= 10) {
      p ??= { rise: t, peak: 0, path: [] }
      p.path.push([Math.round(az), +el.toFixed(1)])
      if (el > p.peak) {
        p.peak = el
        p.top = t
      }
    } else if (p) {
      if (p.rise >= start + (replay ? 300000 : 360000) && p.path.length >= 12)
        passes.push({ ...p, peak: +p.peak.toFixed(1), set: t, seconds: (t - p.rise) / 1000 })
      p = null
    }
  }
  return { mission, asOf, source, passes, start, engine: replay ? 'Kepler + J2 · approximate' : 'SGP4' }
}
export function preferred(key, passes) {
  if (key === 'soon')
    return passes.findIndex((p) => p.peak >= 25) === -1 ? 0 : passes.findIndex((p) => p.peak >= 25)
  if (key === 'yield')
    return passes.reduce((best, p, i) => {
      const diff = (p.history?.mean ?? 0) - (passes[best].history?.mean ?? 0)
      return (diff || p.seconds - passes[best].seconds) > 0 ? i : best
    }, 0)
  const score = (p) => (key === 'iss' ? p.peak : p.seconds + p.peak / 100)
  return passes.reduce((best, p, i) => (score(p) > score(passes[best]) ? i : best), 0)
}

// Each sector spans 45 degrees centered on a compass point. Keep one contiguous
// interval per orbit so a building cannot split a single calendar event in two.
export function clearWindows(passes, blocked = []) {
  return passes.flatMap((p) => {
    let best = null,
      start = 0
    for (let i = 0; i <= p.path.length; i++) {
      const point = p.path[i]
      if (point && (!blocked.includes(Math.floor((point[0] + 22.5) / 45) % 8) || point[1] >= 40))
        continue
      if (i - start >= 12 && (!best || i - start > best.length)) best = { start, length: i - start }
      start = i + 1
    }
    if (!best) return []
    const path = p.path.slice(best.start, best.start + best.length)
    const topIndex = path.reduce((a, v, i) => (v[1] > path[a][1] ? i : a), 0)
    const rise = p.rise + best.start * 10000
    return [
      {
        path,
        rise,
        top: rise + topIndex * 10000,
        peak: path[topIndex][1],
        set: rise + path.length * 10000,
        seconds: path.length * 10,
        lost: p.seconds - path.length * 10,
      },
    ]
  })
}
