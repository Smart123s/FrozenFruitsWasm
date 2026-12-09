# Frozen Fruits - native WebAssembly port (v14)

Native C/WASM game engine, Canvas2D frontend, original Frozen Fruits 1.4.1 assets,
and the original MIDI soundtrack played directly by SlopGS WASM. No Windows
runtime, x86 emulation, FluidSynth, browser-side MIDI reimplementation or
pre-rendered soundtrack. v14 adds GitHub Pages automation and centralizes
external download metadata, without changing either engine.

## Play

- **Standalone:** open `dist/standalone/index.html` in a browser. Use **Load Windows soundfont** to choose your own `gm.dls`. Both engines, the game graphics, sound effects and MIDI tracks are embedded; the bank is intentionally external.
- **Static website:** deploy the contents of `dist/site/` to a static host. Place your authorized `gm.dls` at `assets/gm.dls` in the site, or build with `--with-soundfont`. The same-origin bank is loaded automatically on audio activation. If absent or invalid, use the local bank picker. Serve over HTTP(S), not `file://`.
- Arrows steer; Space/Shift starts or speeds up the ball; Esc/P pauses; F toggles actual fullscreen. Touch: outer left/right strips steer, center thrust, top-center pause. The original bitmap menu provides speed, scale, music/sound switches, and save/load. Browser save format and gameplay are unchanged.

## Clean source tree

```text
.gitignore
.gitmodules
README.md
downloads.json                external download URLs, hashes and cache paths
.github/workflows/pages.yml   build and deployment workflow
src/
  game/game.c
  web/                        frontend, worker, asset loader, CSS
slopgs/                       pinned Git submodule at repository root
tools/                        download, extraction and build scripts
tests/                        regression tests
docs/                         origins and verification notes
.cache/                       ignored; generated locally
  Fruits_setup.exe            original installer
  windows/gm.dls              optional sound bank
  assets/
    original/                 extracted graphics, levels, MIDI, sound effects
    derived/                  transparency masks
dist/                         ignored; generated locally
  standalone/index.html       standalone test page
  site/                       deployable website
```

The parent Git history contains only its own text/source files, dependency
URLs/checksums and a mode-160000 gitlink named `slopgs`. No original assets,
Windows bank, installer, generated WASM, reference recordings or build outputs
are tracked. There is no `third_party/` directory or duplicate upstream tree.
A real recursive clone may include upstream fixtures in the submodule's own
working tree/history, but those are not part of the parent repository and are
never copied into the port's distribution.

### Website layout

```text
dist/site/
  index.html
  style.css
  js/                         frontend scripts and MIDI worker
  assets/
    game.wasm
    msgs.wasm
    gm.dls                    optional; never embedded in standalone HTML
    original/                 graphics, levels, MIDI, sound effects
    derived/                  generated masks
  ORIGINS.md
  SLOPGS.adoc                   upstream readme and revision
```

Both WASM modules and the optional DLS sit directly in `assets/`. There is no
`third_party/` or separate `wasm/` folder. MIDI synthesis and tracks are loaded
on demand after audio activation, not on initial page load. Files use relative
URLs, so the website works under a deployment subdirectory.

## Rebuild from clean Git source

Requires Python 3 (3.10+), Pillow, Clang with the `wasm32` target and `wasm-ld`,
and Git for the submodule. Node.js is used only for tests. No Emscripten, npm
bundler, FluidSynth, ffmpeg or music pre-rendering step is required.

```sh
python3 -m pip install Pillow
git submodule update --init --recursive
python3 tools/build.py --with-soundfont
```

The builder downloads the original installer if needed, verifies its exact
SHA-256 and extracts resources into `.cache/assets/`. `--with-soundfont` also
obtains/verifies the external DLS, caches it and copies it into the website.
The standalone build never embeds the DLS. The normal build without the flag
produces both formats without packaging a bank.

```sh
python3 tools/build.py                         # both, without a DLS
python3 tools/build.py --format standalone         # standalone only
python3 tools/build.py --format split --with-soundfont
python3 tools/build.py --offline                # after caching dependencies
python3 tools/build.py --offline --format split --with-soundfont
python3 tools/build.py --offline --installer /path/to/Fruits_setup.exe --refresh-assets
python3 tools/build.py --offline --format split --soundfont /path/to/gm.dls
python3 -m http.server 8000 --directory dist/site
# Open http://localhost:8000/
```

The cache is disposable. Delete `.cache/` to force fresh acquisition/extraction;
`--refresh-assets` re-extracts from the verified installer. Delete `dist/` at
any time. Neither directory is included in the source releases.

## Deploy automatically to GitHub Pages

1. Push the parent source repository, including `.github/workflows/pages.yml`,
   `downloads.json` and the `slopgs` gitlink, to GitHub. Do not commit `.cache/`,
   `dist/` or the contents of the SlopGS submodule to the parent repository.
2. In **Settings > Pages > Build and deployment**, select **GitHub Actions**
   as the source. Keep the `github-pages` deployment environment restricted to
   the default branch. The workflow uses the built-in `GITHUB_TOKEN` and does
   not require a separate deployment secret.
3. Open **Actions > Build and deploy Frozen Fruits to GitHub Pages > Run
   workflow** and select the default branch. Later pushes to that branch run
   the workflow automatically. Other branches do not build or deploy.
4. Open the published URL shown by the deploy job or in Settings > Pages.

Each clean hosted runner checks out the pinned submodule recursively, installs
Clang/LLD and Python dependencies, downloads and verifies both external files,
extracts resources, compiles both WASM engines and builds only the split website
(`--format split --with-soundfont`). The
cache/download, source-layout, engine, tube-return and Track02 native/WASM PCM
parity checks must pass before publication. Failed downloads, hash mismatches
or failed tests stop deployment rather than publishing an incomplete game.

Only `dist/site/` is uploaded as the Pages artifact, including the verified
`assets/gm.dls` for same-origin automatic music loading. The workflow does not
build or upload the standalone HTML. To build it locally, run
`python3 tools/build.py --format standalone` (without a bundled DLS). Source files,
submodule contents, the installer and `.cache/` are not published. There is no
`gh-pages` branch and no committed build output. Both formats retain their
relative asset paths and the existing runtime behavior.

**Before enabling public deployment**, confirm permission to redistribute the
original game resources, Microsoft sound bank and SlopGS compiled code. The
workflow intentionally publishes the DLS along with the site; see
`docs/ORIGINS.md`. If you do not have permission to publish the bank, remove
the bank download/verification and `--with-soundfont` from the workflow, and
omit the bank-dependent parity check or run it against an authorized local
bank without copying that bank into the Pages artifact. Manual bank selection
will still work. The workflow does not modify any GitHub repository settings.

## Offline SlopGS source preparation

The parent Git submodule is pinned to commit
`66d2917f9f8331b349870e76823676d52313c895` at `slopgs/`.
A GitHub source ZIP does not contain Git objects, so it cannot initialize a
real submodule checkout without GitHub access. To build without GitHub access,
use the optional prepared source release (root `slopgs/` already populated), or
seed an empty root `slopgs/` from the exact archive yourself:

```sh
python3 tools/slopgs.py --offline --archive /path/to/slopgs-master.zip
python3 tools/build.py --offline --installer /path/to/Fruits_setup.exe
```

Equivalently, pass `--slopgs-archive /path/to/slopgs-master.zip` to `build.py`.
The helper extracts the upstream source directly into `slopgs/`,
and refuses to overwrite a populated directory. No duplicate copy is created.
The prepared source folder is not an initialized Git checkout and omits upstream
fixtures and unrelated files. The parent gitlink remains pinned. To switch from
this prepared folder to a real Git checkout, move the prepared folder out of the
project, then run `git submodule update --init --recursive` with network access.

## Windows bank integrity

The exact installer and GM16.DLS URLs, expected digests, cache paths and
exact installer size are centralized in the root `downloads.json`. There is
no maximum size configured for the soundfont; its RIFF/DLS structure and
pinned SHA-256 are still verified. Edit that
file to change the download sources; the build helpers and CI use the same
manifest. SlopGS remains a pinned Git submodule (`.gitmodules` and the gitlink).
The bank SHA-256 is:

```text
3229b09b9d7d9f3f4793b0d9b34fe6abc75cfa4a2503c0c90f43ff651ba7f2c0
```

The user confirmed that the external file matches the supplied Windows bank.
The digest was measured locally on that supplied bank; a fresh remote download
could not be tested here. Downloads and existing cache files are validated for
DLS structure and SHA-256. A different authorized bank requires an explicit
expected digest via `--soundfont-sha256` (or `--sha256` in `tools/soundfont.py`).

No DLS is committed or supplied in the source release. `--with-soundfont` is an explicit
opt-in to copying the verified bank to the split build. The Pages workflow uses
this flag so the deployed game can play music without a manual bank selection.
Without it (or an explicit `--soundfont`), a rebuild removes stale bank copies. The browser's
manual bank picker remains available. No remote third-party runtime fetches
occur during normal play.

## Audio architecture and exact settings

Upstream: https://github.com/sloptainment/slopgs

Revision: `66d2917f9f8331b349870e76823676d52313c895`

| Setting | Value |
|---|---|
| `BASE_RATE` | 22050 Hz (upstream) |
| `RESAMPLE_FACTOR` | 1 |
| `SERVICE_BLOCK_FRAMES` | 512 (compile-time override, no upstream edits) |
| Timing jitter | 0 ms (upstream ABI default) |
| Loops | 0 per SMF (play once) |
| Maximum frames | 10,000,000 per track |
| Synthesis output | Stereo interleaved signed 16-bit PCM |
| Rendering request size | 4096 frames, same as the native CLI |
| Added effects | None: no gain shaping, normalization, EQ, reverb, chorus or tempo changes |

`--service-block 1024` builds with the upstream original service-block size. The native WASM engine receives the original DLS and SMF bytes and produces PCM in a dedicated Worker. JavaScript transports bounded chunks to Web Audio and schedules them on the audio clock; it does not parse MIDI, synthesize voices or modify the SlopGS signal. PCM integers are converted to Web Audio float samples by division by 32768, with the browser's normal device-rate resampling. Track order is 02 through 11, then 01 and repeat. The original synth's voice decay tails are preserved. When music is turned off, queued sources are stopped; turning it on restarts the current track, as in the earlier port. Original PCM game effects have their existing independent volume controls and are not processed through SlopGS.

## Verification

```sh
node tests/core_smoke.mjs
node tests/tube_returns.mjs
python3 tests/installer_cache.py
python3 tests/soundfont_cache.py
python3 tests/source_layout.py
node tests/slopgs_parity.mjs /path/to/gm.dls --all
# Browser tests require Playwright and Chromium.
python3 tests/sound_events.py
python3 tests/touch_menu.py
python3 tests/browser_smoke.py
python3 tests/slopgs_browser.py --bank /path/to/gm.dls
# When HTTP navigation is blocked in a restricted test runner:
python3 tests/slopgs_browser.py --bank /path/to/gm.dls --fixture-site
```

See `docs/VERIFICATION-v13.md` for the packaging regression results and
`docs/VERIFICATION-v12.md` for the earlier full-track synthesis parity tests.
See `docs/ORIGINS.md` for provenance and redistribution notes.
