#!/usr/bin/env python3
"""Exercise WAV playback from menu actions and native WASM completion events."""

from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path="/usr/bin/chromium",
        headless=True,
        args=[
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--autoplay-policy=no-user-gesture-required",
        ],
    )
    page = browser.new_page(viewport={"width": 1000, "height": 720}, has_touch=True)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.evaluate(
        """()=>{let s={};Object.defineProperty(window,'localStorage',{configurable:true,value:{setItem:(k,v)=>s[k]=String(v),getItem:k=>s[k]??null,removeItem:k=>delete s[k]}})}"""
    )
    page.set_content((root / "dist/standalone/index.html").read_text())
    page.wait_for_function("window.__frozenReady===true", timeout=20000)

    def history():
        return page.evaluate("[...__frozenUI.soundHistory]")

    def reset_history():
        page.evaluate("__frozenUI.soundHistory.length=0")
        page.wait_for_timeout(30)

    page.keyboard.press("ArrowDown")
    page.wait_for_timeout(50)
    assert history()[-1] == "bleep1.wav", history()
    page.keyboard.press("ArrowDown")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(50)
    assert history()[-1] == "bleep10.wav", history()
    row = page.evaluate("__frozenUI.hitRows.find(r=>r.index===4)")
    v = page.evaluate("__frozenUI.viewport")
    b = page.locator("#game").bounding_box()
    page.touchscreen.tap(
        b["x"] + (row["plusX"] + 5) * b["width"] / v["logicalW"],
        b["y"] + (row["y"] + 7) * b["height"] / v["logicalH"],
    )
    page.wait_for_timeout(50)
    assert history()[-1] == "bleep10.wav", history()
    for _ in range(4):
        page.keyboard.press("ArrowUp")
    page.keyboard.press("Enter")
    page.wait_for_function('__frozenUI.mode==="game"')
    assert history()[-1] == "bleep10.wav", history()
    assert set(history()) <= {"bleep1.wav", "bleep10.wav"}, history()
    print("PASS: original keyboard/touch menu samples; no false whistle.", flush=True)
    sounds = {"coolfrau.wav", "coolmann.wav", "tschirp.wav"}
    for number, expected in [
        (0.00, "coolfrau.wav"),
        (0.42, "coolfrau.wav"),
        (0.43, "coolmann.wav"),
        (0.85, "coolmann.wav"),
        (0.86, "tschirp.wav"),
        (0.99, "tschirp.wav"),
    ]:
        reset_history()
        page.evaluate(
            """n=>{Math.random=()=>n;let c=__frozenCore,b=new Uint8Array(c.memory.buffer,c.level_buffer(),39*481),o=13*481;b.fill(34,o,o+480);b[o+250]=35;b[o+274]=21;c.practice_room(1);c.tick(0,0);c.tick(4,0);c.tick(0,0)}""",
            number,
        )
        page.wait_for_function(
            "(name)=>__frozenUI.soundHistory.includes(name)", arg=expected, timeout=5000
        )
        page.wait_for_timeout(200)
        assert [s for s in history() if s in sounds] == [expected], (
            expected,
            history(),
        )
        assert "explosionflyer.wav" in history(), history()
    assert not errors, errors
    print(
        "PASS: all six completion probability boundaries; one celebration per final fruit; correct break WAV.",
        flush=True,
    )
    browser.close()
