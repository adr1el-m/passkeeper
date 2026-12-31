const el = (id) => document.getElementById(id)
const scans = [
  ['day', 'Meteor M2-4 · False color', '08 Dec 2026 · 14:39 PHT · 5,350 unique frames'],
  ['night', 'Meteor M2-4 · MCIR', '10 Dec 2026 · 02:49 PHT · 5,398 unique frames'],
  ['dec31', 'Meteor M2-3 · Partial reception', '31 Dec 2026 · 09:42 PHT · 1,274 unique frames'],
]
function show(i) {
  const [file, title, caption] = scans[i]
  el('scan').src = '/station/' + file + '.webp'
  el('product').textContent = title
  el('provenance').textContent = caption
  Array.from(el('gallery').children).forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)))
}
scans.forEach((item, i) => {
  const b = document.createElement('button')
  b.textContent = ['Day', 'Night', 'Partial'][i]
  b.onclick = () => show(i)
  el('gallery').append(b)
})
show(0)
el('enlarge').onclick = () => {
  el('fullScan').src = el('scan').src
  el('viewer').showModal()
}
el('closeView').onclick = () => el('viewer').close()
function openPlan(yes) {
  el('observatory').hidden = yes
  el('planner').hidden = !yes
  el('plan').setAttribute('aria-pressed', String(yes))
  el('field').setAttribute('aria-pressed', String(!yes))
  if (yes) document.querySelector('audio').pause()
}
el('plan').onclick = () => openPlan(true)
el('field').onclick = () => openPlan(false)
el('yieldPlan').onclick = () => {
  if (document.querySelector('[data-key=yield]').disabled) return openPlan(true)
  openPlan(true)
  el('brief').value = ''
  el('live').click()
  el('station').selectedIndex = 0
  el('station').dispatchEvent(new Event('change'))
  document.querySelector('[data-key=yield]').click()
  window.scrollTo(0, 0)
}
const local = (t) =>
  new Date(t).toLocaleString('en-GB', {
    timeZone: 'Asia/Manila',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
function render(s) {
  const h = s.receiver
  el('telemetry').textContent = !h
    ? 'Pi telemetry unavailable'
    : h.recording
      ? 'Pi recording I/Q'
      : h.sdr
        ? 'Pi online · SDR detected'
        : 'Pi online · SDR missing'
  el('jobs').replaceChildren()
  for (const j of s.jobs) {
    const line = document.createElement('div')
    const label = document.createElement('b'),
      badge = document.createElement('small'),
      detail = document.createElement('p')
    label.textContent = local(j.start) + ' – ' + local(j.end).slice(-5)
    badge.textContent = j.preferred ? 'PRIORITY' : ''
    detail.textContent =
      j.passes
        .map(
          (p) =>
            'Meteor ' +
            p.sat +
            ' · ' +
            p.peak +
            '° · ' +
            (p.estimate ? '~' + p.estimate.mean.toLocaleString() + ' frames' : 'Limited history'),
        )
        .join(' + ') +
      ' · ' +
      (j.bytes / 1e9).toFixed(2) +
      ' GB'
    line.append(label, badge, detail)
    el('jobs').append(line)
  }
  if (!s.jobs.length)
    el('jobs').textContent = 'No upcoming passes with a current forecast above the 30° threshold.'
  el('agenda').hidden = !s.jobs.length
  el('sync').textContent = s.origin + ' · ' + local(s.generated) + ' PHT · 30 s padding'
  el('learn').textContent = s.published + ' published captures from ' + s.count + ' attempts'
  const max = Math.max(...s.recent.map((r) => r.frames), 1)
  el('series').replaceChildren()
  s.recent.forEach((r) => {
    const b = document.createElement('button')
    const describe =
      r.id.slice(6, 8) +
      ' ' +
      (r.id.slice(4, 6) === '12' ? 'Dec' : r.id.slice(4, 6) === '11' ? 'Nov' : r.id.slice(4, 6)) +
      ' ' +
      r.id.slice(9, 11) +
      ':' +
      r.id.slice(11, 13) +
      ' PHT · ' +
      r.sat +
      ' · ' +
      r.peak +
      '° · ' +
      r.frames +
      ' frames · ' +
      r.outcome.replaceAll('_', ' ')
    b.setAttribute('aria-label', describe)
    b.title = describe
    b.style.height = Math.max(10, (r.frames / max) * 100) + '%'
    if (r.outcome !== 'published') b.className = 'miss'
    b.onfocus =
      b.onmouseenter =
      b.onclick =
        () => {
          el('sample').textContent = describe
        }
    el('series').append(b)
  })
  el('series').lastElementChild?.onclick()
  el('score').textContent =
    'Backtest · ' +
    s.audit.n +
    ' passes · mean absolute error ' +
    s.audit.model +
    ' frames vs ' +
    s.audit.baseline +
    ' for the satellite average'
  el('outcomes').textContent =
    Object.entries(s.outcomes)
      .map(([k, v]) => v + ' ' + k.replaceAll('_', ' '))
      .join(' · ') + '. Amber bars indicate unpublished attempts.'
}
async function load() {
  try {
    const r = await fetch('/station')
    if (!r.ok) throw Error()
    render(await r.json())
  } catch {
    el('telemetry').textContent = 'Station unavailable'
    el('jobs').textContent = 'Schedule unavailable. Retrying automatically.'
    el('agenda').hidden = true
  }
}
load()
setInterval(() => {
  if (!document.hidden && !el('observatory').hidden) load()
}, 90000)
