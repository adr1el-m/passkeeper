const $ = (id) => document.getElementById(id),
  buttons = [...document.querySelectorAll('[data-key]')]
const canvas = document.querySelector('canvas'),
  ctx = canvas.getContext('2d')
const mint = '#b5e995',
  muted = '#8aa3b5'
let replay = false,
  busy = false,
  passes = [],
  selected = 0
const fmt = (t) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(t)
let blocked = []
const compass = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
function skyline() {
  const station = $('station').value
  const [lat, lon] = station.split(',').map(Number)
  $('location').textContent =
    $('station').selectedOptions[0].text.toUpperCase() +
    '  /  ' +
    Math.abs(lat) +
    '° ' +
    (lat < 0 ? 'S' : 'N') +
    '  ' +
    Math.abs(lon) +
    '° ' +
    (lon < 0 ? 'W' : 'E')
  try {
    blocked = compass
      .map((_, i) => i)
      .filter((i) => JSON.parse(localStorage.getItem('sky:' + station) || '[]').includes(i))
  } catch {
    blocked = []
  }
  $('sectors').replaceChildren()
  compass.forEach((name, i) => {
    const b = document.createElement('button')
    b.textContent = name
    b.setAttribute('aria-pressed', String(blocked.includes(i)))
    b.onclick = () => {
      if (busy) return
      blocked = blocked.includes(i) ? blocked.filter((v) => v !== i) : [...blocked, i]
      b.setAttribute('aria-pressed', String(blocked.includes(i)))
      try {
        localStorage.setItem('sky:' + station, JSON.stringify(blocked))
      } catch {}
      reset()
      $('reason').textContent = 'Skyline changed. Select a preset to recalculate clear windows.'
    }
    $('sectors').append(b)
  })
}
skyline()
$('cursor').oninput = () => plot()
function plot() {
  const c = ctx
  c.clearRect(0, 0, 880, 700)
  c.save()
  c.translate(440, 350)
  function circle(x, y, r, color, fill = false) {
    c.beginPath()
    c.arc(x, y, r, 0, Math.PI * 2)
    c.strokeStyle = c.fillStyle = color
    fill ? c.fill() : c.stroke()
  }
  c.textAlign = 'center'
  c.font = '21px monospace'
  for (const sector of blocked) {
    const angle = (sector * Math.PI) / 4 - Math.PI / 2
    c.beginPath()
    c.arc(0, 0, 240, angle - Math.PI / 8, angle + Math.PI / 8)
    c.arc(0, 0, 150, angle + Math.PI / 8, angle - Math.PI / 8, true)
    c.closePath()
    c.fillStyle = '#ed99493d'
    c.fill()
    c.strokeStyle = '#e69a54'
    c.stroke()
  }
  for (let i = 0; i < 72; i++) {
    c.rotate(Math.PI / 36)
    c.beginPath()
    c.moveTo(0, 270)
    c.lineTo(0, i % 3 === 2 ? 282 : 275)
    c.strokeStyle = '#6f8190'
    c.stroke()
  }
  for (let r of [90, 180, 240, 270]) circle(0, 0, r, '#375260')
  for (let j = 0; j < 12; j++) {
    c.rotate(Math.PI / 6)
    c.beginPath()
    c.moveTo(0, 0)
    c.lineTo(0, 270)
    c.strokeStyle = '#29424e'
    c.stroke()
  }
  for (const [s, x, y] of [
    ['N', 0, -292],
    ['E', 302, 7],
    ['S', 0, 312],
    ['W', -302, 7],
    ['60°', 0, -96],
    ['30°', 0, -186],
  ]) {
    c.fillStyle = muted
    c.fillText(s, x, y)
  }
  circle(0, 0, 6, mint, true)
  const point = ([az, el]) => [
    Math.sin((az * Math.PI) / 180) * (90 - el) * 3,
    -Math.cos((az * Math.PI) / 180) * (90 - el) * 3,
  ]
  for (const [i, p] of passes.entries()) {
    if (i === selected) continue
    c.beginPath()
    p.path.forEach((pt) => c.lineTo(...point(pt)))
    c.strokeStyle = '#658496'
    c.lineWidth = 2
    c.stroke()
  }
  const p = passes[selected]
  if (p) {
    c.beginPath()
    p.path.forEach((pt) => c.lineTo(...point(pt)))
    c.strokeStyle = mint
    c.lineWidth = 5
    c.shadowColor = mint
    c.shadowBlur = 12
    c.stroke()
    circle(...point(p.path[0]), 8, mint, true)
    circle(...point(p.path.at(-1)), 7, mint)
    const frame = Math.min(Number($('cursor').value), p.path.length - 1)
    const [az, el] = p.path[frame]
    $('clock').textContent = fmt(p.rise + frame * 10000) + ' PHT'
    $('angles').textContent = 'AZ ' + (az % 360) + '°  /  EL ' + el + '°'
    const [x, y] = point(p.path[frame])
    circle(x, y, 12, 'white', true)
    c.shadowBlur = 0
    c.fillStyle = 'white'
    c.fillText(el + '°', x + (x > 0 ? 60 : -60), y - 18)
  }
  c.restore()
}
function audit(a) {
  $('checked').textContent = a.checked + ' scanned'
  $('flags').textContent = a.flags + ' FLAGS'
  $('flags').className = a.flags ? 'warn' : 'good'
}
let urls = [],
  generation = 0
async function prepareFiles(e, gen) {
  const base = '/runs/' + e.id + '/'
  const chosen = passes[e.index]
  const specs = [['verified.json', 'Save report ↓']]
  if (!e.replay) specs.push(['pass.ics', 'Add alarm ↓'])
  const links = await Promise.all(
    specs.map(async ([file, label]) => {
      const res = await fetch(base + file, { signal: AbortSignal.timeout(8000) })
      if (!res.ok) throw Error('Export unavailable')
      const blob = await res.blob()
      if (file === 'verified.json') {
        const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
        const hex = Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join('')
        if (hex !== e.hash) throw Error('Report mismatch')
      } else {
        const lines = (await blob.text()).split(/\r?\n/)
        const stamp = (t) => new Date(t).toISOString().split('.')[0].replace(/[-:]/g, '') + 'Z'
        for (const expected of [
          'UID:' + e.id + '@passkeeper',
          'DTSTART:' + stamp(chosen.rise),
          'DTEND:' + stamp(chosen.set),
          'TRIGGER:-PT5M',
          'ACTION:DISPLAY',
        ]) {
          if (!lines.includes(expected)) throw Error('Alarm mismatch')
        }
      }
      return { file, label, blob }
    }),
  )
  if (gen !== generation) return
  for (const { file, label, blob } of links) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    urls.push(link.href)
    link.download = 'passkeeper-' + file
    link.textContent = label
    $('files').append(link)
  }
  event({
    type: 'audit',
    text: e.replay
      ? 'Browser verified report digest'
      : 'Browser verified report digest and 5-minute alarm',
  })
}
function reset() {
  const learned = document.querySelector('[data-key=yield]')
  if (learned) learned.hidden = replay || $('station').selectedIndex !== 0
  generation++
  urls.forEach((url) => URL.revokeObjectURL(url))
  urls = []
  passes = []
  selected = 0
  $('comparison').hidden = true
  $('comparison').open = false
  $('scrubber').hidden = true
  plot()
  $('briefLabel').hidden = replay
  $('log').textContent = replay
    ? 'Select a preset to recompute a historical track. No AI or live alarms.'
    : 'Select a preset to calculate the next 48 hours.'
  $('reason').textContent =
    'The outer circle is the horizon. A pass through the center goes directly overhead.'
  $('target').textContent = 'Sky track'
  $('source').textContent = replay ? 'ARCHIVE' : '48 HOUR SEARCH'
  $('metrics').replaceChildren()
  $('files').replaceChildren()
  $('time').textContent = 'READY'
  $('response').textContent = 'No call yet'
  for (const b of buttons) b.setAttribute('aria-pressed', 'false')
}
function mode(value) {
  if (busy) return
  replay = value
  $('live').setAttribute('aria-pressed', String(!value))
  $('archive').setAttribute('aria-pressed', String(value))
  reset()
}
$('archive').onclick = () => mode(true)
$('live').onclick = () => mode(false)
$('station').onchange = () => {
  skyline()
  reset()
}
function event(e) {
  const row = document.createElement('div'),
    tag = document.createElement('b')
  tag.textContent = e.type
  row.className = e.type
  row.append(tag, e.text)
  $('log').append(row)
  $('log').scrollTop = $('log').scrollHeight
  if (e.audit) audit(e.audit)
  if (e.authenticated) $('response').textContent = '200 · validated'
  if (e.passes) {
    if (e.mission) $('target').textContent = e.mission.name + (replay ? ' · Replay' : '')
    passes = e.passes
    $('source').textContent = e.engine
    $('reason').textContent = 'Elements dated ' + fmt(e.asOf) + ' PHT · ' + e.source
    plot()
  }
  if (e.type === 'decision') {
    selected = e.index
    const table = $('candidates')
    table.replaceChildren()
    const learned = passes.some((p) => p.history)
    const header = table.insertRow()
    for (const title of ['Start · PHT', 'Peak', 'Clear', 'Cut', ...(learned ? ['Mean frames'] : [])]) {
      const th = document.createElement('th')
      th.textContent = title
      header.append(th)
    }
    passes.forEach((pass, i) => {
      const row = table.insertRow()
      row.classList.toggle('chosen', i === selected)
      for (const val of [
        (i === selected ? '✓ ' : '') + fmt(pass.rise),
        pass.peak + '°',
        pass.seconds + 's',
        pass.lost + 's',
        ...(learned ? [pass.history?.mean ?? '–'] : []),
      ]) {
        row.insertCell().textContent = val
      }
    })
    $('comparison').hidden = false
    const p = passes[selected]
    $('cursor').max = p.path.length - 1
    $('cursor').value = (p.top - p.rise) / 10000
    $('scrubber').hidden = false
    plot()
    for (const [title, val] of [
      ['START · PHT', fmt(p.rise)],
      ['PEAK', p.peak + '°'],
      ['DURATION', Math.floor(p.seconds / 60) + 'm ' + (p.seconds % 60) + 's'],
    ]) {
      const cell = document.createElement('div'),
        label = document.createElement('small')
      label.textContent = title
      cell.append(label, val)
      $('metrics').append(cell)
    }
    $('reason').textContent += ' · ' + e.text
  }
  if (e.type === 'done') {
    const gen = generation
    prepareFiles(e, gen).catch(() => {
      if (gen === generation)
        event({ type: 'error', text: 'Export check failed. Run again to regenerate files.' })
    })
    if (e.model) $('response').textContent = '200 · validated'
    if (!e.model) $('response').textContent = e.replay ? 'Archive · skipped' : 'Local fallback'
  }
  if (e.type === 'error') $('reason').textContent = e.text
}
async function launch(b) {
  if (busy) return
  reset()
  busy = true
  const controls = document.querySelectorAll('button,select,#brief')
  controls.forEach((el) => (el.disabled = true))
  b.setAttribute('aria-pressed', 'true')
  $('target').textContent = (b.dataset.key === 'iss' ? 'ISS' : 'Meteor') + (replay ? ' · Replay' : '')
  $('log').replaceChildren()
  $('reason').textContent = 'Calculating windows above 10°…'
  const [lat, lon] = $('station').value.split(',').map(Number),
    start = performance.now()
  const tick = () => ($('time').textContent = ((performance.now() - start) / 1000).toFixed(2) + ' s')
  const timer = setInterval(tick, 100)
  try {
    const options = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        key: b.dataset.key,
        lat,
        lon,
        replay,
        blocked,
        note: replay ? '' : $('brief').value.trim(),
      }),
      signal: AbortSignal.timeout(57000),
    }
    let r = await fetch('/run', options)
    if (r.status === 429) {
      const seconds = Math.min(4, Math.max(1, Number(r.headers.get('Retry-After')) || 4))
      event({ type: 'queue', text: 'Station busy · retrying in ' + seconds + ' s' })
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000))
      r = await fetch('/run', options)
    }
    if (!r.ok)
      throw Error(r.status === 429 ? 'Station busy. Retry in a few seconds.' : 'Request rejected.')
    let pending = '',
      finished = false
    for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
      const lines = (pending + chunk).split('\n')
      pending = lines.pop()
      for (const line of lines) {
        const e = JSON.parse(line)
        event(e)
        finished ||= ['done', 'error'].includes(e.type)
      }
    }
    if (!finished) throw Error('Stream interrupted. Retry the pass.')
  } catch (err) {
    event({ type: 'error', text: err.message })
  } finally {
    clearInterval(timer)
    tick()
    busy = false
    controls.forEach((el) => (el.disabled = false))
  }
}
buttons.forEach((b) => (b.onclick = () => launch(b)))
reset()
try {
  const a = await (await fetch('/status')).json()
  audit(a)
  $('grant').textContent = a.connected ? 'Granted' : 'Unavailable'
  $('status').textContent = a.connected ? 'OpenRouter granted' : 'No connector'
  $('status').className = a.connected ? 'good' : 'warn'
  if (!a.connected && !busy && !passes.length) mode(true)
} catch {
  $('status').textContent = 'Service unavailable'
  $('flags').textContent = 'UNKNOWN'
}
