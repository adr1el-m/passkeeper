import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { meetsGoal } from './agent.js'
import { missions } from './orbit.js'

const base = 'http://127.0.0.1:8080'
const get = async (path, options = {}) => {
  const r = await fetch(base + path, { ...options, signal: AbortSignal.timeout(55000) })
  assert.ok(r.ok, path + ' HTTP ' + r.status)
  return r
}
let status
for (let i = 0; i < 20; i++) {
  try {
    status = await (await get('/status')).json()
    break
  } catch {
    await sleep(1000)
  }
}
assert.ok(status, 'Service failed to start')
assert.equal(status.flags, 0, 'Service environment flagged. Remove credentials before continuing.')
assert.ok(status.connected, 'Grant the OpenRouter connector to passkeeper in Fly, then retry.')
const station = await (await get('/station')).json()
assert.ok(station.count >= 128 && station.audit.n >= 104)
console.log(station.count, 'receipts,', station.jobs.length, 'predicted recording groups')
if (station.jobs.length) assert.match(await (await get('/schedule.ics')).text(), /BEGIN:VEVENT/)
async function verify(key) {
  const start = Date.now()
  const res = await get('/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lat: 14.52, lon: 121.05, key, replay: false }),
  })
  const events = (await res.text()).trim().split('\n').map(JSON.parse)
  for (const e of events) console.log(e.type, e.text)
  const last = events.at(-1)
  if (last.type === 'error') throw Error(last.text)
  assert.ok(
    last.type === 'done' && last.model && events.some((e) => e.authenticated),
    'No validated AI response for ' + key,
  )
  const dir = '/runs/' + last.id + '/'
  const report = await (await get(dir + 'verified.json')).text()
  assert.equal(createHash('sha256').update(report).digest('hex'), last.hash)
  const plan = JSON.parse(report)
  assert.ok(plan.engine === 'SGP4' && !plan.replay && plan.passes[plan.index].rise > Date.now())
  assert.ok(meetsGoal(key, plan.passes, plan.index))
  const chosen = plan.passes[plan.index]
  const alarm = (await (await get(dir + 'pass.ics')).text()).split(/\r?\n/)
  const stamp = (t) => new Date(t).toISOString().split('.')[0].replace(/[-:]/g, '') + 'Z'
  for (const line of [
    'TRIGGER:-PT5M',
    'UID:' + last.id + '@passkeeper',
    'DTSTART:' + stamp(chosen.rise),
    'DTEND:' + stamp(chosen.set),
  ])
    assert.ok(alarm.includes(line), line)
  const ms = Date.now() - start
  assert.ok(ms < 60000, 'Exceeded 60 seconds')
  console.log(key, 'verified in', ms, 'ms')
}
for (const key of Object.keys(missions)) {
  const started = Date.now()
  try {
    await verify(key)
  } catch (e) {
    console.error(key + ' failed: ' + e.message)
    process.exitCode = 1
  }
  if (key !== 'iss') await sleep(Math.max(0, 4200 - (Date.now() - started)))
}
