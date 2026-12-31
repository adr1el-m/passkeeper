// Rebuild the README figure from the same historical pass as Replay.html.
import { writeFile } from 'node:fs/promises'
import { scan, preferred } from '../orbit.js'
const { passes } = await scan('meteor', { lat: 14.52, lon: 121.05 }, true)
const best = preferred('meteor', passes)
const pass = passes[best]
const point = ([az, el]) => {
  const a = (az * Math.PI) / 180,
    r = (90 - el) * 1.75
  return [(852 + r * Math.sin(a)).toFixed(1), (192 - r * Math.cos(a)).toFixed(1)]
}
const line = (x, y, msg, size = 16, color = '#a4bac4', font = 'monospace') =>
  `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-family="${font}">${msg}</text>`
const mint = '#b5e995'
const parts = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 384" width="1120" height="384" role="img">',
  '<title>Historical Meteor M2-4 track over Taguig. The highlighted path is the longest window.</title>',
  '<rect width="1120" height="384" rx="14" fill="#10181c"/>',
  line(46, 58, 'TAGUIG   /   PHILIPPINES     +     137 MHz', 17, mint),
  line(42, 149, 'Passkeeper', 83, '#f4f8fa', 'Arial, sans-serif'),
  line(46, 194, 'A personal satellite reception agent', 26, '#d5e1e4', 'Arial, sans-serif'),
  '<path d="M46 239 H514" stroke="#34454d"/>',
  line(46, 281, 'METEOR M2-4    /    23 DEC 2026 UTC    /    REPLAY', 16),
  line(
    46,
    329,
    pass.peak + '° peak   ·   ' + Math.floor(pass.seconds / 60) + 'm ' + (pass.seconds % 60) + 's clear',
    23,
    mint,
  ),
]
for (const radius of [52.5, 105, 140, 157.5])
  parts.push(`<circle cx="852" cy="192" r="${radius}" stroke="#364a51" fill="none"/>`)
for (let i = 0; i < 72; i++)
  parts.push(
    `<path d="M852 35v${i % 6 ? 5 : 14}" transform="rotate(${i * 5} 852 192)" stroke="#627d87"/>`,
  )
for (const [s, x, y] of [
  ['N', 847, 24],
  ['S', 847, 372],
  ['E', 1020, 198],
  ['W', 674, 198],
])
  parts.push(line(x, y, s))
for (const p of passes) {
  const chosen = p === pass
  parts.push(
    `<polyline points="${p.path.map(point).join(' ')}" stroke="${chosen ? mint : '#5a7b85'}" stroke-width="${chosen ? 3.5 : 1.5}" fill="none"/>`,
  )
}
for (const [i, pt] of [
  pass.path[0],
  pass.path[(pass.top - pass.rise) / 10000],
  pass.path.at(-1),
].entries()) {
  const [x, y] = point(pt)
  parts.push(
    `<circle cx="${x}" cy="${y}" r="${i === 1 ? 7 : 4}" stroke="${mint}" fill="${i === 1 ? 'white' : mint}"/>`,
  )
}
parts.push('</svg>')
console.log(new Date(pass.rise).toISOString(), pass.peak, pass.seconds)
await writeFile(new URL('track.svg', import.meta.url), parts.join('\n') + '\n')
