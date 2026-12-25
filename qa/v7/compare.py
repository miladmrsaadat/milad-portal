"""Compare two local visual.py runs. Visual changes require human/design review."""
import argparse
import json
from pathlib import Path
from PIL import Image, ImageChops

parser = argparse.ArgumentParser()
parser.add_argument('baseline', type=Path)
parser.add_argument('candidate', type=Path)
parser.add_argument('--max-changed', type=float, help='Allowed changed pixel fraction per screen, 0 to 1')
args = parser.parse_args()
if args.max_changed is not None and not 0 <= args.max_changed <= 1:
    parser.error('Invalid changed pixel fraction')
if args.baseline.resolve() == args.candidate.resolve():
    parser.error('Choose two distinct runs')

def records(root):
    if root.resolve().is_relative_to(Path(__file__).resolve().parents[2]):
        raise ValueError('Keep comparison runs outside Git')
    rows = json.loads((root/'visual.json').read_text())
    data = {(row['mode'], row['capture']): row for row in rows}
    expected = {(mode, f'{route}-{size}') for mode in ('demo','private')
                for route in ('home','dashboard','music')
                for size in ('1920x1080','1440x900','1080x1920','390x844','360x800')}
    if len(rows)!=len(expected) or set(data)!=expected:
        raise ValueError('Incomplete set of captures')
    return data

old, new = records(args.baseline), records(args.candidate)
results=[]
for key, rec in sorted(new.items()):
    mode, name = key
    filename = Path('private' if mode=='private' else 'before/viewport')/(name+'.png')
    dimensions=tuple(map(int,name.split('-')[-1].split('x')))
    with Image.open(args.baseline/filename) as a, Image.open(args.candidate/filename) as b:
        if a.size!=dimensions or b.size!=dimensions:
            raise ValueError('Wrong viewport '+name)
        channels=ImageChops.difference(a.convert('RGB'), b.convert('RGB')).split()
        peak=ImageChops.lighter(ImageChops.lighter(channels[0],channels[1]),channels[2])
        changed=sum(peak.histogram()[13:])/(a.width*a.height)
    results.append(dict(mode=mode, capture=name, fraction_over_12=changed,
                        moved=[s for s,bounds in rec['bounds'].items() if bounds!=old[key]['bounds'].get(s)],
                        failed=bool(rec['errors'] or rec.get('violations') or rec['overflow']>1 or
                                    (args.max_changed is not None and changed>args.max_changed))))
(args.candidate/'comparison.json').write_text(json.dumps(results, indent=2))
print(len(results),'screens compared. Clock and video pixels included. Inspect comparison.json.')
raise SystemExit(int(any(row['failed'] for row in results)))
