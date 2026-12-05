#!/usr/bin/env python3
"""Build a native WASM single-file test page and/or a static website."""
import argparse
import base64
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from installer import DEFAULT_INSTALLER, ensure_installer
from soundfont import DEFAULT_SOUNDFONT, SOUNDFONT_SHA256, ensure_soundfont, verify_soundfont
from slopgs import COMMIT, slopgs_source
import zipfile

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.cache'
GRAPHICS = ('tilemap.png', 'background.png', 'skull.png')
DERIVED = ('tilemap-alpha.png', 'stars.png')
EFFECTS = tuple(n+'.wav' for n in ('bleep1','bleep10','bouncesound','colorswitch','coolfrau','coolmann','explosionbig','explosionfeind','explosionflyer','flushsound','tschirp','woosh'))
MIDIS = tuple(f'track{i:02}.mid' for i in range(1,12))
ASSETS = {**{n:f'assets/original/graphics/{n}' for n in GRAPHICS},
          **{n:f'assets/derived/graphics/{n}' for n in DERIVED},
          **{n:f'assets/original/sfx/{n}' for n in EFFECTS},
          **{n:f'assets/original/midi/{n}' for n in MIDIS},
          'levels.bin':'assets/original/levels/levels.bin'}
EXTRA_ORIGINAL = {'splashscreen.png':'assets/original/graphics/splashscreen.png',
                  'favicon.png':'assets/original/graphics/favicon.png'}


def run(cmd, **kwargs):
    return subprocess.run(cmd, check=True, cwd=ROOT, **kwargs)


def extract(args):
    missing = any(not (CACHE/p).is_file() for p in (ASSETS|EXTRA_ORIGINAL).values())
    if args.refresh_assets or missing or not args.offline or args.installer.is_file():
        installer = ensure_installer(args.installer, args.offline)
    else:
        print('Offline: using existing extracted original assets.', flush=True)
        installer = None
    if missing or args.refresh_assets:
        with tempfile.TemporaryDirectory() as d:
            run([sys.executable,'tools/extract_assets.py',str(installer),'--out',d,'--offline'])
            run([sys.executable,'tools/star_mask.py','--assets',d])
            for name, rel in (ASSETS|EXTRA_ORIGINAL).items():
                target=CACHE/rel;target.parent.mkdir(parents=True,exist_ok=True)
                shutil.copyfile(Path(d)/name,target)


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(data,bytes): path.write_bytes(data)
    else: path.write_text(data,encoding='utf-8')


def compile_engines(args, work):
    src=slopgs_source(args.offline, args.slopgs_archive); clang=os.environ.get('CLANG','clang')
    game=work/'game.wasm'; synth=work/'msgs.wasm'
    run([clang,'--target=wasm32','-O3','-nostdlib','-fno-builtin','-Wl,--no-entry','-Wl,--export-all',
         '-Wl,--initial-memory=262144','-Wl,--max-memory=262144','-o',str(game),'src/game/game.c'])
    run([clang,'--target=wasm32','-O2','-nostdlib','-fvisibility=hidden','-Wall','-Wextra',
         '-DRESAMPLE_FACTOR=1',f'-DSERVICE_BLOCK_FRAMES={args.service_block}',
         '-Wl,--no-entry','-Wl,--export-dynamic','-o',str(synth),str(src/'src/wasm.c'),
         *(str(p) for p in sorted((src/'src/engine').glob('*.c')))])
    return game,synth,src


def package(args, game, synth, slopgs):
    web=ROOT/'src/web'; page=(web/'page.html').read_text()
    scripts=('assets.js','music.js','browser.js')
    sources={**{n:CACHE/p for n,p in ASSETS.items()},'game.wasm':game,'msgs.wasm':synth,'slopgs-worker.js':web/'slopgs-worker.js'}
    paths={**ASSETS,'game.wasm':'assets/game.wasm','msgs.wasm':'assets/msgs.wasm',
           'slopgs-worker.js':'js/slopgs-worker.js','gm.dls':'assets/gm.dls'}
    common={'paths':paths,'effects':EFFECTS,'maxMidiBytes':max(sources[n].stat().st_size for n in MIDIS),
            'slopgsCommit':COMMIT,'serviceBlockFrames':args.service_block}
    favicon = (CACHE/EXTRA_ORIGINAL['favicon.png']).read_bytes()
    def config(data): return 'window.FROZEN_CONFIG='+json.dumps(data,separators=(',',':'))+';'
    if args.format in ('both','single'):
        dest=ROOT/'dist/single';shutil.rmtree(dest,ignore_errors=True)
        embedded={n:base64.b64encode(p.read_bytes()).decode('ascii') for n,p in sources.items()}
        html=page.replace('<!--__FAVICON__-->','<link rel="icon" type="image/png" href="data:image/png;base64,'+base64.b64encode(favicon).decode('ascii')+'">')
        html=html.replace('<!--__STYLE__-->','<style>'+ (web/'style.css').read_text()+'</style>')
        html=html.replace('<!--__SCRIPTS__-->','<script>'+config({**common,'siteBank':False,'embedded':embedded})+'</script>\n'+
                          '\n'.join('<script>'+ (web/n).read_text()+'</script>' for n in scripts))
        write(dest/'index.html',html)
        print(f'Standalone: {dest.relative_to(ROOT)}/index.html ({(dest/"index.html").stat().st_size:,} bytes)',flush=True)
    if args.format in ('both','split'):
        # Clean build: never accidentally retain old OGGs or an unrequested DLS.
        dest=ROOT/'dist/site';shutil.rmtree(dest,ignore_errors=True)
        for n,p in sources.items(): write(dest/paths[n],p.read_bytes())
        for n in scripts:write(dest/'js'/n,(web/n).read_bytes())
        write(dest/'favicon.png',favicon)
        write(dest/'style.css',(web/'style.css').read_bytes())
        write(dest/'js/config.js',config({**common,'siteBank':True,'embedded':None}))
        write(dest/'index.html',page.replace('<!--__FAVICON__-->','<link rel="icon" type="image/png" href="favicon.png">').replace('<!--__STYLE__-->','<link rel="stylesheet" href="style.css">').replace('<!--__SCRIPTS__-->','\n'.join(f'<script defer src="js/{n}"></script>' for n in ('config.js',*scripts))))
        write(dest/'SLOPGS.adoc', '= SlopGS upstream information\n\nUpstream: https://github.com/sloptainment/slopgs\n\nCommit: '+COMMIT+'\n\n'+(slopgs/'README.adoc').read_text())
        if args.with_soundfont:
            bank=ensure_soundfont(args.soundfont or DEFAULT_SOUNDFONT,args.offline,args.soundfont_sha256)
            write(dest/paths['gm.dls'],bank.read_bytes())
        elif args.soundfont:
            bank=verify_soundfont(args.soundfont,args.soundfont_sha256)
            write(dest/paths['gm.dls'],bank.read_bytes())
        print(f'Static site: {dest.relative_to(ROOT)}/ ({sum(p.stat().st_size for p in dest.rglob("*") if p.is_file()):,} bytes)',flush=True)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--format','--target',choices=('both','single','split'),default='both')
    p.add_argument('--installer',type=Path,default=DEFAULT_INSTALLER)
    p.add_argument('--offline',action='store_true')
    p.add_argument('--slopgs-archive',type=Path,help='Populate empty root slopgs/ from the exact upstream ZIP; no duplicate source tree')
    p.add_argument('--refresh-assets',action='store_true')
    p.add_argument('--service-block',type=int,choices=(512,1024),default=512)
    p.add_argument('--with-soundfont',action='store_true',help='Opt in to download/cache and copy a DLS to the split site only')
    p.add_argument('--soundfont',type=Path,help='Copy a local DLS to the split site only; never embed in HTML')
    p.add_argument('--soundfont-sha256',default=SOUNDFONT_SHA256,help='Expected DLS SHA-256; defaults to the verified Windows/GM16 bank')
    a=p.parse_args();a.installer=a.installer.expanduser().resolve()
    if a.format=='single' and (a.with_soundfont or a.soundfont):p.error('The standalone HTML intentionally never embeds a DLS. Load it in the browser.')
    try:
        extract(a)
        with tempfile.TemporaryDirectory() as t:
            game,synth,src=compile_engines(a,Path(t));package(a,game,synth,src)
    except (OSError,ValueError,KeyError,zipfile.BadZipFile,subprocess.CalledProcessError) as e:
        p.exit(1,f'Build failed: {e}\n')

if __name__=='__main__':main()
