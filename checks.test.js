import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { Duplex } from 'node:stream'
import { createHash } from 'node:crypto'
import { handle } from './server.js'
import { calendar, inspect, validate } from './agent.js'
import { missions, scan, preferred, epoch } from './orbit.js'

// Feed real HTTP requests into Node's parser over an in-memory transport.
async function request(path, body, origin = 'same-origin') {
  const parts = []
  const socket = new Duplex({
    read() {},
    write(chunk, enc, cb) {
      parts.push(chunk)
      cb()
    },
  })
  const server = createServer(handle)
  const done = new Promise((resolve) => socket.on('finish', resolve))
  server.emit('connection', socket)
  const data = body ? JSON.stringify(body) : ''
  socket.push(
    [
      (body ? 'POST' : 'GET') + ' ' + path + ' HTTP/1.0',
      'Host: localhost',
      'Connection: close',
      'Content-Type: application/json',
      'Sec-Fetch-Site: ' + origin,
      'Content-Length: ' + Buffer.byteLength(data),
      '',
      data,
    ].join('\r\n'),
  )
  await done
  const [headers, ...result] = Buffer.concat(parts).toString().split('\r\n\r\n')
  socket.destroy()
  return { status: Number(headers.split(' ')[1]), data: result.join('\r\n\r\n') }
}
const site = { lat: 14.52, lon: 121.05 }
for (const key of Object.keys(missions).filter((k) => k !== 'yield'))
  test(key + ' HTTP replay and report', async () => {
    const res = await request('/run', { key, ...site, replay: true })
    assert.equal(res.status, 200)
    const events = res.data.trim().split('\n').map(JSON.parse)
    const last = events.at(-1)
    assert.equal(last.type, 'done')
    assert.equal(last.model, null)
    const file = await request('/runs/' + last.id + '/verified.json')
    assert.equal(createHash('sha256').update(file.data).digest('hex'), last.hash)
    const { passes, index } = JSON.parse(file.data)
    assert.equal(index, { meteor: 1, soon: 0, iss: 5 }[key])
    for (const p of passes) {
      assert.ok(p.rise <= p.top && p.top < p.set && p.peak <= 90)
      assert.equal(p.path.length * 10, p.seconds)
      assert.ok(p.path.every(([az, el]) => el >= 10 && el <= 90 && az >= 0 && az <= 360))
    }
    assert.equal((await request('/runs/' + last.id + '/pass.ics')).status, 404)
  })
test('static assets and secret-free status', async () => {
  for (const path of ['/', '/style.css', '/ui.js', '/status'])
    assert.equal((await request(path)).status, 200)
  assert.deepEqual(Object.keys(JSON.parse((await request('/status')).data)).sort(), [
    'checked',
    'connected',
    'flags',
  ])
  assert.equal(inspect({ A: 'sk-' + 'x'.repeat(24), API_KEY: 'x', PATH: 'x' }).flags, 2)
})
test('bad requests, traversal and cross-origin', async () => {
  for (const path of ['/agent.js', '/runs/../server.js', '/constructor'])
    assert.equal((await request(path)).status, 404)
  assert.equal((await request('/run', { key: '__proto__', ...site, replay: true })).status, 400)
  assert.equal((await request('/run', { key: 'iss', ...site, replay: true }, 'cross-site')).status, 403)
  assert.equal((await request('/run', { a: 'x'.repeat(1500) })).status, 413)
  assert.throws(() => validate({ key: 'iss', lat: 91, lon: 0, replay: true }))
  assert.throws(() => epoch(['garbage'], 25544))
})
test('calendar time and reminder', async () => {
  const { passes } = await scan('iss', site, true)
  const p = passes[preferred('iss', passes)]
  const ics = calendar(p, 'ISS', 'test')
  assert.match(ics, /TRIGGER:-PT5M\r\n/)
  assert.match(ics, /DTSTART:\d{8}T\d{6}Z\r\n/)
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'))
})
test('all five stations have usable replay windows', async () => {
  for (const [lat, lon] of [
    [14.52, 121.05],
    [10.32, 123.89],
    [37.77, -122.42],
    [51.51, -0.13],
    [-33.87, 151.21],
  ])
    for (const key of Object.keys(missions).filter((k) => k !== 'yield'))
      assert.ok((await scan(key, { lat, lon }, true)).passes.length)
})
test('Meteor secondary satellite uses its own name, epoch and alarm', async () => {
  const { resolveTarget, meteorSeed, fresh } = await import('./orbit.js')
  const now = Date.UTC(2026, 11, 31)
  const result = await resolveTarget(
    'meteor',
    false,
    now,
    () => {},
    async (id) => {
      if (id === 59051) throw Error('No fresh orbital elements for 59051')
      return { lines: fresh(meteorSeed, id, now) }
    },
  )
  assert.equal(result.mission.id, 57166)
  assert.equal(result.mission.name, 'Meteor M2-3')
  assert.match(
    calendar({ rise: now, set: now + 600000, peak: 50 }, result.mission.name, 'test'),
    /SUMMARY:Meteor M2-3/,
  )
  assert.throws(() => fresh(meteorSeed, 59051, now))
  assert.throws(() => fresh(meteorSeed, 57166, Date.UTC(2027, 0, 5)))
  await assert.rejects(
    resolveTarget(
      'iss',
      false,
      now,
      () => {},
      async () => {
        throw Error('No fresh orbital elements')
      },
    ),
  )
})
test('roof mask splits a pass, keeps the longest uninterrupted section and shifts the alarm', async () => {
  const { clearWindows } = await import('./orbit.js')
  const path = Array.from({ length: 40 }, (_, i) => [i < 16 ? 359 : 90, 20 + i / 10])
  const [p] = clearWindows([{ path, seconds: 400, rise: 0 }], [0])
  assert.equal(p.rise, 160000)
  assert.equal(p.lost, 160)
  assert.equal(p.seconds, 240)
  assert.equal(p.set, 400000)
  assert.equal(p.top, 390000)
  assert.equal(clearWindows([p], [2]).length, 0)
  assert.throws(() => validate({ ...site, key: 'iss', replay: false, blocked: [9] }))
})
test('accept compact model replies and reject fabricated passes', async () => {
  const { readChoice } = await import('./agent.js')
  const passes = [{}, {}]
  for (const raw of ['1', '{"index":1}', '```json\n{"index":1}\n```'])
    assert.equal(readChoice(raw, passes), 1)
  for (const raw of ['', 'null', '-1', '{"index":2}', 'maybe 0', '0.5'])
    assert.throws(() => readChoice(raw, passes))
})
test('masked HTTP report uses measured directions and keeps operator notes private on disk', async () => {
  const res = await request('/run', {
    key: 'meteor',
    ...site,
    replay: true,
    blocked: [0, 1, 2, 3],
    note: 'before class',
  })
  const events = res.data.trim().split('\n').map(JSON.parse)
  assert.ok(events.some((e) => e.type === 'skyline'))
  const result = events.at(-1)
  assert.equal(result.type, 'done')
  const { data } = await request('/runs/' + result.id + '/verified.json')
  assert.ok(!data.includes('before class'))
  const report = JSON.parse(data)
  assert.ok(report.passes.some((p) => p.lost > 0))
  for (const p of report.passes)
    for (const [az, el] of p.path) assert.ok(el >= 40 || Math.floor((az + 22.5) / 45) % 8 >= 4)
})
import { readFile } from 'node:fs/promises'
import { mergeRows, estimate, backtest, schedule, agenda } from './station.js'
const record = JSON.parse(await readFile('observations.json', 'utf8'))
test('observed history excludes invalid clocks, deduplicates and learns both publication and frame yield', () => {
  const rows = mergeRows(record.rows, record.rows)
  assert.equal(rows.length, record.rows.length)
  assert.ok(!rows.some((x) => x.id === '20261227T093500'))
  assert.ok(rows.some((x) => x.outcome === 'no_lock' && x.frames === 0))
  assert.ok(rows.some((x) => x.outcome === 'frames_not_published' && x.frames > 0))
  const i = rows.findIndex((x) => x.outcome === 'no_lock'),
    x = rows[i]
  assert.ok(
    estimate(x.sat, x.peak, rows.slice(0, i + 1)).mean < estimate(x.sat, x.peak, rows.slice(0, i)).mean,
  )
  assert.equal(estimate('ISS', 60, rows), null)
  assert.equal(estimate('M2-3', 22, rows), null)
  const audit = backtest(rows.slice(0, 128))
  assert.deepEqual(audit, { n: 104, model: 858, baseline: 1085 })
})
test('real forecast uses station mask, padding, priority, overlap grouping and expiry', () => {
  const f = record.forecast,
    now = Date.parse(f.generated_utc)
  const jobs = schedule(f, now)
  assert.ok(jobs.length)
  assert.equal(jobs.filter((j) => j.preferred).length, 1)
  assert.ok(jobs.every((g) => g.passes.every((p) => p.peak >= 30)))
  assert.equal(schedule({ ...f, passes: [...f.passes, ...f.passes] }, now).length, jobs.length)
  const pass = f.passes.find((p) => Date.parse(p.peak) === jobs[0].passes[0].top)
  assert.equal(jobs[0].start, Date.parse(pass.aos) - 30000)
  assert.equal(jobs[0].end, Date.parse(pass.los) + 30000)
  assert.equal(schedule(f, Date.parse(f.valid_until_utc)).length, 0)
  assert.equal(agenda(jobs).split('BEGIN:VEVENT').length - 1, jobs.length)
  assert.equal(schedule({ ...f, satellites: [] }, now).length, 0)
})
test('public media is allowlisted while private data stays inaccessible', async () => {
  for (const name of [
    'day.webp',
    'dec31.webp',
    'mast.webp',
    'signal-example.mp3',
    'box-open.webp',
    'night.webp',
    'dipole.webp',
  ])
    assert.equal((await request('/station/' + name)).status, 200)
  for (const name of ['/observations.json', '/data/station.json', '/station/../station.js'])
    assert.equal((await request(name)).status, 404)
  assert.equal((await request('/run', { key: 'yield', ...site, replay: true })).status, 400)
})

import { clearWindows } from './orbit.js'
import { meetsGoal } from './agent.js'

test('3,840 sky searches agree with an independent clear-interval calculation', async () => {
  const html = await readFile('public/index.html', 'utf8')
  const sites = [...html.matchAll(/<option value="([-\d.]+),([-\d.]+)"/g)]
  assert.equal(sites.length, 5)
  for (const [, lat, lon] of sites)
    for (const key of ['meteor', 'soon', 'iss']) {
      const { passes } = await scan(key, { lat: +lat, lon: +lon }, true)
      for (let mask = 0; mask < 256; mask++) {
        const blocked = Array.from({ length: 8 }, (_, i) => i).filter((i) => mask & (1 << i))
        const out = clearWindows(passes, blocked)
        const expected = []
        for (const p of passes) {
          const visible = p.path
            .map(([az, el]) => (el >= 40 || !(mask & (1 << Math.round(az / 45) % 8)) ? '1' : '0'))
            .join('')
          const longest = [...visible.matchAll(/1{12,}/g)].sort((a, b) => b[0].length - a[0].length)[0]
          if (!longest) continue
          const path = p.path.slice(longest.index, longest.index + longest[0].length)
          const rise = p.rise + 10000 * longest.index
          const peak = Math.max(...path.map((pt) => pt[1]))
          expected.push({
            path,
            rise,
            peak,
            top: rise + 10000 * path.findIndex((pt) => pt[1] === peak),
            set: rise + path.length * 10000,
            seconds: path.length * 10,
            lost: p.seconds - path.length * 10,
          })
        }
        assert.deepEqual(out, expected)
        if (!out.length) continue
        const best =
          key === 'soon'
            ? out.find((p) => p.peak >= 25) || out[0]
            : [...out].sort((a, b) =>
                key === 'iss' ? b.peak - a.peak : b.seconds - a.seconds || b.peak - a.peak,
              )[0]
        assert.equal(out[preferred(key, out)], best)
        assert.ok(meetsGoal(key, out, out.indexOf(best)))
      }
    }
})
test('wrong model objectives rejected and equal expected frames favor clear time', () => {
  const candidates = [
    { peak: 22, seconds: 200, history: { mean: 150 } },
    { peak: 33, seconds: 400, history: { mean: 150 } },
    { peak: 77, seconds: 500, history: { mean: 120 } },
  ]
  for (const [key, winner] of Object.entries({ yield: 1, meteor: 2, soon: 1, iss: 2 })) {
    for (let i = 0; i < 4; i++) assert.equal(meetsGoal(key, candidates, i), i === winner)
  }
})
test('1,000 static HTTP reads return identical bytes under concurrent load', async () => {
  const paths = ['/', '/style.css', '/ui.js', '/station.js']
  const reference = await Promise.all(paths.map((p) => request(p)))
  for (let i = 0; i < 25; i++) {
    const batch = await Promise.all(Array.from({ length: 40 }, (_, j) => request(paths[j % 4])))
    batch.forEach((r, j) => {
      assert.equal(r.status, 200)
      assert.equal(r.data, reference[j % 4].data)
    })
  }
})
test('burst of 16 planner requests admits one, rejects overlaps and recovers', async () => {
  const run = () => request('/run', { key: 'meteor', ...site, replay: true })
  const batch = await Promise.all(Array.from({ length: 16 }, run))
  assert.equal(batch.filter((r) => r.status === 429).length, 15)
  const complete = (r) => JSON.parse(r.data.trim().split('\n').at(-1))
  const first = complete(batch.find((r) => r.status === 200))
  const next = complete(await run())
  assert.equal(first.type, 'done')
  assert.equal(next.type, 'done')
  assert.notEqual(first.id, next.id)
})
test('replay and non-Taguig requests cannot use station-specific prediction', async () => {
  for (const data of [
    { ...site, replay: true },
    { lat: 0, lon: 0, replay: false },
  ]) {
    assert.equal((await request('/run', { key: 'yield', ...data })).status, 400)
  }
  assert.equal(
    (await request('/run', { key: 'meteor', ...site, replay: true, note: 'x'.repeat(2000) })).status,
    413,
  )
})
