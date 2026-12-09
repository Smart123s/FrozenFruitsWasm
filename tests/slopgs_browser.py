#!/usr/bin/env python3
"""Actual WebAudio/Worker playback plus split-resource and playlist checks.
With --fixture-site, inject the split static resources in memory when the
browser runner prohibits local HTTP. This tests browser code, not HTTP serving.
The local bank is a test input only and is never added to dist.
"""

import argparse, base64, json, re, struct
from pathlib import Path
from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from functools import partial

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "dist/site"


def encode(b):
    return base64.b64encode(b).decode()


def setup_fixture(page, bank, short=False):
    config = json.loads(
        (SITE / "js/config.js")
        .read_text()
        .removeprefix("window.FROZEN_CONFIG=")
        .rstrip(";")
    )
    # The generated site still has external scripts and resources. The test
    # injects the scripts and maps resource requests to exact build bytes.
    fixtures = {
        rel: encode((SITE / rel).read_bytes())
        for rel in config["paths"].values()
        if (SITE / rel).is_file()
    }
    fixtures[config["paths"]["gm.dls"]] = encode(bank.read_bytes())
    if short:
        t = bytes([0, 0xC0, 0, 0, 0x90, 60, 90, 12, 0x80, 60, 0, 0, 0xFF, 0x2F, 0])
        mid = (
            b"MThd"
            + struct.pack(">IHHH", 6, 0, 1, 96)
            + b"MTrk"
            + struct.pack(">I", len(t))
            + t
        )
        for k, v in config["paths"].items():
            if k.endswith(".mid"):
                fixtures[v] = encode(mid)
    page.evaluate(
        """files=>{
      window.requests=[];
      const key=u=>new URL(String(u),document.baseURI).pathname.replace(/^\\/game\\//,'');
      const decoded=n=>Uint8Array.from(atob(files[n]),c=>c.charCodeAt(0));
      window.fetch=async u=>{const n=key(u);requests.push(n);return n in files?new Response(decoded(n)):new Response('',{status:404});};
      const NativeImage=Image;window.Image=function(){const i=new NativeImage();const d=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');Object.defineProperty(i,'src',{get(){return d.get.call(this)},set(u){const n=key(u);requests.push(n);d.set.call(this,'data:image/png;base64,'+files[n]);}});return i;};
      const NativeWorker=Worker;window.Worker=function(u){const n=key(u);requests.push(n);const p=URL.createObjectURL(new Blob([decoded(n)],{type:'text/javascript'}));try{return new NativeWorker(p)}finally{URL.revokeObjectURL(p)}};
    }""",
        fixtures,
    )
    html = (
        (SITE / "index.html")
        .read_text()
        .replace("<head>", '<head><base href="https://fixture.invalid/game/">')
    )
    html = re.sub(
        r'<link rel="stylesheet" href="style.css">',
        "<style>" + (SITE / "style.css").read_text() + "</style>",
        html,
    )
    html = re.sub(
        r'<script defer src="([^\"]+)"></script>',
        lambda m: "<script>" + (SITE / m[1]).read_text() + "</script>",
        html,
    )
    page.set_content(html)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--bank", type=Path, required=True)
    ap.add_argument("--fixture-site", action="store_true")
    a = ap.parse_args()
    with sync_playwright() as p:
        browser = p.chromium.launch(
            **(
                {"executable_path": "/usr/bin/chromium"}
                if Path("/usr/bin/chromium").exists()
                else {}
            ),
            headless=True,
            args=[
                "--no-sandbox",
                "--disable-dev-shm-usage",
                "--autoplay-policy=no-user-gesture-required",
            ],
        )
        page = browser.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.set_content((ROOT / "dist/standalone/index.html").read_text())
        page.wait_for_function("window.__frozenReady===true")
        assert page.evaluate("__frozenUI.backend") == "none"
        page.keyboard.press("ArrowDown")
        page.locator("#bank-import").set_input_files(str(a.bank))
        page.wait_for_function(
            '__frozenUI.backend==="slopgs"&&__frozenUI.audioStats.scheduledFrames>0'
        )
        assert page.locator("#sound-bank").evaluate("e=>!e.hidden")
        page.wait_for_timeout(2200)
        stats = page.evaluate("__frozenUI.audioStats")
        assert stats["peak"] > 0 and stats["underruns"] == 0, stats
        assert page.evaluate("__frozenUI.track") == 2
        # Open Sound Options submenu, adjust music down to 0% (muted), then back up; no new audio while muted.
        for _ in range(4):
            page.keyboard.press("ArrowDown")
        assert page.evaluate("__frozenUI.selection") == 5
        page.keyboard.press("Enter")
        assert page.evaluate("__frozenUI.mode") == "sound"
        assert page.evaluate("__frozenUI.selection") == 0
        for _ in range(10):
            page.keyboard.press("ArrowLeft")
        assert page.evaluate("__frozenUI.music") == 0 and page.evaluate(
            "__frozenUI.audio.paused"
        )
        n = page.evaluate("__frozenUI.audioStats.scheduledFrames")
        page.wait_for_timeout(250)
        assert page.evaluate("__frozenUI.audioStats.scheduledFrames") == n
        page.keyboard.press("ArrowRight")
        page.wait_for_function(
            "!__frozenUI.audio.paused&&__frozenUI.audioStats.scheduledFrames>" + str(n)
        )
        assert page.evaluate("__frozenUI.music") == 10
        # Skip music button advances to the next track and keeps playing.
        page.keyboard.press("ArrowDown")
        page.keyboard.press("ArrowDown")
        assert page.evaluate("__frozenUI.selection") == 2
        n_skip = page.evaluate("__frozenUI.audioStats.scheduledFrames")
        page.keyboard.press("Enter")
        assert page.evaluate("__frozenUI.track") == 3
        page.wait_for_function(
            "!__frozenUI.audio.paused&&__frozenUI.audioStats.scheduledFrames>"
            + str(n_skip)
        )
        # Skip through track 11 -> wraps to track 1.
        for _ in range(9):
            page.keyboard.press("Enter")
        assert page.evaluate("__frozenUI.track") == 1
        page.keyboard.press("ArrowDown")
        assert page.evaluate("__frozenUI.selection") == 3
        page.keyboard.press("Enter")
        assert page.evaluate("__frozenUI.mode") == "main"
        assert page.evaluate("__frozenUI.selection") == 5
        # Losing window focus must pause music; regaining focus must resume it.
        page.evaluate("window.dispatchEvent(new Event('blur'))")
        page.wait_for_function("__frozenUI.audio.paused")
        n_blur = page.evaluate("__frozenUI.audioStats.scheduledFrames")
        page.wait_for_timeout(250)
        assert page.evaluate("__frozenUI.audioStats.scheduledFrames") == n_blur
        page.evaluate("window.dispatchEvent(new Event('focus'))")
        page.wait_for_function(
            "!__frozenUI.audio.paused&&__frozenUI.audioStats.scheduledFrames>"
            + str(n_blur)
        )
        # Invalid replacement must not destroy the valid, playing bank.
        page.locator("#bank-import").set_input_files(
            {
                "name": "bad.dls",
                "mimeType": "application/octet-stream",
                "buffer": b"not a dls",
            }
        )
        page.wait_for_function("!__frozenUI.bankLoading")
        assert page.evaluate("__frozenUI.backend") == "slopgs" and not errors, errors
        print(
            "PASS: standalone real Worker and WebAudio playback, manual DLS selection, music toggle, invalid-bank rejection.",
            stats,
            flush=True,
        )
        page.close()
        page = browser.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        if a.fixture_site:
            setup_fixture(page, a.bank)
        else:
            server = ThreadingHTTPServer(
                ("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(SITE))
            )
            Thread(target=server.serve_forever, daemon=True).start()
            page.route(
                "**/assets/gm.dls",
                lambda r: r.fulfill(
                    path=str(a.bank), content_type="application/octet-stream"
                ),
            )
            page.add_init_script("window.requests=[]")
            page.on("request", lambda r: None)
            page.goto(f"http://127.0.0.1:{server.server_port}/")
        page.wait_for_function("window.__frozenReady===true")
        if a.fixture_site:
            before = page.evaluate("requests")
            assert not any(
                x.endswith((".mid", ".dls", "msgs.wasm", "slopgs-worker.js"))
                for x in before
            ), before
        page.keyboard.press("ArrowDown")
        page.wait_for_function(
            '__frozenUI.backend==="slopgs"&&__frozenUI.audioStats.scheduledFrames>0'
        )
        page.wait_for_timeout(700)
        assert page.locator("#sound-bank").evaluate("e=>e.hidden")
        if a.fixture_site:
            after = page.evaluate("requests")
            assert [x for x in after if x.endswith(".mid")] == [
                "assets/midi/track02.mid"
            ], after
            assert "assets/gm.dls" in after and "assets/msgs.wasm" in after, after
        print(
            "PASS: split site auto bank and lazy initial Track02 loading"
            + (" (static resource fixture)" if a.fixture_site else " (HTTP)"),
            flush=True,
        )
        page.close()
        if not a.fixture_site:
            server.shutdown()
        # Accelerated test with tiny MIDI fixtures, not a 40-minute actual playlist.
        page = browser.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        setup_fixture(page, a.bank, short=True)
        page.wait_for_function("window.__frozenReady===true")
        page.keyboard.press("ArrowDown")
        page.wait_for_function('__frozenUI.backend==="slopgs"')
        page.wait_for_function("__frozenUI.audioStats.completed>=12", timeout=60000)
        requested = page.evaluate('requests.filter(x=>x.endsWith(".mid"))')
        expected = [f"assets/midi/track{i:02}.mid" for i in [*range(2, 12), 1]]
        assert requested == expected, (requested, expected)
        assert not errors, errors
        print(
            "PASS: original playlist order, wraparound, no duplicate MIDI downloads, short synthetic MIDI fixtures.",
            flush=True,
        )
        browser.close()


if __name__ == "__main__":
    main()
