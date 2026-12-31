"""One-way, allowlisted import of local receiver diagnostics. No station control."""
from pathlib import Path
from datetime import datetime
import json,sys
root=Path(sys.argv[1])
dist=root/'software/receiver/sagapsat/dist'
def load(p): return json.loads(p.read_text())
archive=load(dist/'hosted-archive.json')
frames={c['id']:c.get('frames') for c in archive['captures']}
rows=[]
for path in sorted((root/'data/raw/meteor-automated').glob('*/publication.json')):
    pub=load(path)
    if pub['state']=='excluded_clock_unsynced':continue
    rec=load(path.parent/'receipt.json')
    if len(rec['captures'])!=1:continue
    c=rec['captures'][0]
    if c['satellite'] not in ['Meteor-M2-3','Meteor-M2-4']:continue
    count=max([frames.get(x) or 0 for x in pub['sagapsat_ids']]+[0])
    if not count:
        count=max([int(x.get('frames') or 0) for x in load(path.parent/'decode.json')]+[0])
    rows.append(dict(id=path.parent.name,sat=c['satellite'][-4:],peak=c['peak_deg'],frames=count,outcome=pub['state']))
assert rows
o=load(dist/'orbits.json')
schedule={k:o[k] for k in ['generated_utc','valid_until_utc']}
schedule['passes']=[{k:x[k] for k in ['aos','los','peak','satellite','max_elevation']} for x in o['passes']]
schedule['satellites']=[{k:x[k] for k in ['name','epoch']} for x in o['satellites']]
Path('observations.json').write_text(json.dumps(dict(rows=rows,forecast=schedule),indent=1)+'\n')
print(len(rows),'usable records;',sum(r['outcome']=='published' for r in rows),'published')
