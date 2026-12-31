// Package the same orbital calculations and plot for a network-free historical viewer.
import { readFile, writeFile } from 'node:fs/promises'
const read = (path) => readFile(path, 'utf8')
let html = (await read('public/index.html'))
  .replace(/<nav id="pages"[\s\S]*?<section id="planner" hidden>/, '<section>')
  .replace('<script type="module" src="/station.js"></script>', '')
  .replace(/<button data-key="yield">.*?<\/button>/, '')
const orbit = (await read('orbit.js'))
  .replace(/^import .*$/gm, '')
  .replace(/export /g, '')
  .replace(
    /async function elements[\s\S]*?\/\/ Offline/,
    'async function resolveTarget(key){const mission=missions[key];return {mission,lines:archive[mission.id],source:"Archive"}}\n// Offline',
  )
  .replace(/async function liveTracker[\s\S]*?async function scan/, 'async function scan')
  .replace(
    'replay ? replayTracker(lines, site) : await liveTracker(lines, site)',
    'replayTracker(lines,site)',
  )
const ui = (await read('public/ui.js'))
  .split('async function launch')[0]
  .replace(/function audit[\s\S]*?function reset\(\)/, 'let urls = [], generation = 0\nfunction reset()')
  .replace("  $('response').textContent = 'No call yet'", '')
  .replace(/  if \(e.audit\)[\s\S]*?  if \(e.passes\)/, '  if (e.passes)')
  .replace(/  if \(e.type === 'done'\)[\s\S]*?  if \(e.type === 'error'\)/, "  if (e.type === 'error')")
const offline = `
async function launch(button){
  reset()
  const key=button.dataset.key
  const [lat,lon]=$('station').value.split(',').map(Number)
  const start=performance.now()
  const runId=generation
  const result=await scan(key,{lat,lon},true)
  if(runId!==generation)return
  result.passes=clearWindows(result.passes,blocked)
  if(!result.passes.length){$('reason').textContent='No clear interval. Adjust the skyline or try another target.';return}
  const index=preferred(key,result.passes)
  button.setAttribute('aria-pressed','true')
  $('target').textContent=missions[key].name+' · Replay'
  $('log').replaceChildren()
  event({type:'orbit',text:'NORAD '+missions[key].id+' · historical elements'})
  event({...result,type:'orbit',text:result.passes.length+' passes · 48 h at 10 s intervals'})
  event({type:'decision',text:missions[key].goal+'.',index})
  $('time').textContent=Math.round(performance.now()-start)+' ms'
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([JSON.stringify({...result,index,key,replay:true},null,2)],{type:'application/json'}))
  urls.push(link.href)
  link.download='replay-'+key+'.json';link.textContent='Save replay ↓';$('files').append(link)
}
buttons.forEach(b=>b.onclick=()=>launch(b))
$('station').onchange=()=>{skyline();return launch(buttons.find(b=>b.getAttribute('aria-pressed')==='true')||buttons[0])}
mode(true)
await launch(buttons[0])
`
html = html
  .replace(/<link .*?<\/script>/, '<style>' + (await read('public/style.css')) + '</style>')
  .replace('Checking gateway', 'Historical replay · offline')
  .replace('class="mode"', 'class="mode" hidden')
  .replace('repeat(4, 1fr)', 'repeat(3,1fr)')
  .replace('Execution log', 'Replay calculations')
  .replace(
    /<section class="panel inspector">[\s\S]*?<\/section>/,
    '<section class="panel inspector"><h2>Historical data only</h2><p>This viewer computes approximate tracks from December 2026 records in your browser. For current SGP4 predictions, OpenRouter decisions and calendar alarms, run the Sprite service.</p></section>',
  )
  .replace('</body>', '<script type="module">' + orbit + '\n' + ui + '\n' + offline + '</script></body>')
  .replace('class="mode" hidden', 'hidden')
const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))
for (const [, id] of html.matchAll(/\$\('([^']+)'\)/g)) {
  if (!ids.has(id)) throw Error('Missing replay element: ' + id)
}
if (/fetch\(|<script[^>]*src=|data-key="yield"/.test(html))
  throw Error('Replay includes a live dependency')
await writeFile('Replay.html', html)
