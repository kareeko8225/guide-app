#!/usr/bin/env python3
"""Test common-scope encodings using the unmodified round-1 validator.
Optional argument: path to the actual roster (never copied into the delivery).
"""
from pathlib import Path
import json, subprocess, sys, tempfile
root=Path(__file__).resolve().parent
validator=root/'reference/validate.py'
sample=(root/'common-sample/self/_common/vs/mario.md').read_text(encoding='utf-8')
roster=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else root/'samples/characters.json'
ids={c['id'] for c in json.loads(roster.read_text(encoding='utf-8'))}
assert 'mario' in ids and '_common' not in ids and '*' not in ids
cases=[('a-star','self: "*"',1),('b-common','self: _common',1),('b-quoted-common','self: "_common"',1),('b-common-scope','self: _common\nscope: common',1),('b-omitted','',1),('b-empty','self:',1),('b-common-word','self: common',1),('control-real-id','self: mario',0),('control-real-id-scope','self: mario\nscope: common',0)]
print(f'roster entries: {len(ids)}; _common and * absent; original validator unchanged')
with tempfile.TemporaryDirectory() as temp:
    work=Path(temp)
    for label,replacement,expected in cases:
        base=work/label
        path=base/'self/_common/vs/mario.md'
        path.parent.mkdir(parents=True)
        (base/'characters.json').write_bytes(roster.read_bytes())
        path.write_text(sample.replace('self: _common\n',replacement+'\n' if replacement else ''),encoding='utf-8')
        rel=path.relative_to(work)
        run=subprocess.run([sys.executable,str(validator),str(rel)],cwd=work,capture_output=True,text=True)
        print(f'\n[{label}] exit={run.returncode}; self field: {replacement!r}')
        print(run.stdout,end='');print(run.stderr,end='')
        assert run.returncode==expected,(label,run.returncode,expected)
print('\nControls with a real ID pass syntactically but misrepresent common scope; no schema-consistent common encoding passed.')
