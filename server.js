import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { inspect, connector, run, validate } from './agent.js'
import { station, sync, agenda } from './station.js'
const files = {
  '/': 'index.html',
  '/style.css': 'style.css',
  '/ui.js': 'ui.js',
  '/station.js': 'station.js',
}
for (const file of [
  'box-open.webp',
  'mast.webp',
  'dipole.webp',
  'day.webp',
  'night.webp',
  'dec31.webp',
  'signal-example.mp3',
  'signal-waterfall.webp',
  'signal-decoded-preview.webp',
])
  files['/station/' + file] = 'station/' + file
const mime = {
  webp: 'image/webp',
  mp3: 'audio/mpeg',
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  json: 'application/json',
  ics: 'text/calendar',
}
let active = false,
  last = 0
export async function handle(req, res) {
  const path = req.url
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  )
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'no-store')
  const send = (code, body, type = 'json') => {
    res.writeHead(code, {
      'Content-Type': mime[type] + (['webp', 'mp3'].includes(type) ? '' : '; charset=utf-8'),
    })
    res.end(body)
  }
  try {
    if (req.method === 'GET') {
      if (path === '/station' || path === '/schedule.ics') {
        await sync().catch(() => {})
        const state = station()
        if (path === '/station') return send(200, JSON.stringify(state))
        if (!state.jobs.length) return send(404, '{}')
        res.setHeader('Content-Disposition', 'attachment; filename="Taguig.ics"')
        return send(200, agenda(state.jobs), 'ics')
      }
      if (Object.hasOwn(files, path))
        return send(200, await readFile('public/' + files[path]), files[path].split('.').pop())
      if (path === '/status')
        return send(200, JSON.stringify({ ...inspect(), connected: !!(await connector('openrouter')) }))
      if (/^\/runs\/[a-f0-9-]{36}\/(verified\.json|pass\.ics)$/.test(path)) {
        const data = await readFile(path.slice(1))
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="passkeeper.' + path.split('.').pop() + '"',
        )
        return send(200, data, path.split('.').pop())
      }
    }
    if (req.method !== 'POST' || path !== '/run') return send(404, '{}')
    if (
      req.headers['content-type'] !== 'application/json' ||
      req.headers['sec-fetch-site'] === 'cross-site'
    )
      return send(403, '{}')
    let raw = ''
    for await (const chunk of req) {
      raw += chunk
      if (raw.length > 1024) return send(413, '{}')
    }
    const input = validate(JSON.parse(raw))
    const cooldown = 4000 - (Date.now() - last)
    if (active || (!input.replay && cooldown > 0)) {
      res.setHeader('Retry-After', active ? 4 : Math.ceil(cooldown / 1000))
      return send(429, '{}')
    }
    active = true
    if (!input.replay) last = Date.now()
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'X-Accel-Buffering': 'no' })
    const emit = (type, text, props) => res.write(JSON.stringify({ type, text, ...props }) + '\n')
    try {
      await run(input, emit)
    } catch (e) {
      emit(
        'error',
        /^(No fresh|Potential credential|No qualifying|Propagation failed)/.test(e.message)
          ? e.message
          : 'Run failed. Check dependencies, disk and service logs.',
      )
      console.error(e.code || e.name)
    } finally {
      active = false
      res.end()
    }
  } catch (e) {
    send(e.code === 'ENOENT' ? 404 : 400, '{}')
  }
}
if (process.argv[1] === import.meta.filename) {
  const refresh = () => sync().catch((e) => console.error('Schedule sync', e.name))
  refresh()
  setInterval(refresh, 15 * 60000).unref()
  createServer(handle).listen(8080, '0.0.0.0')
}
