#!/usr/bin/env python3
"""Regression checks for phone vibration (Vibration API) tied to game sounds."""

from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
html = (root / "dist/standalone/index.html").read_text(encoding="utf-8")
chromium = Path("/usr/bin/chromium")
launch_kwargs = {
    "headless": True,
    "args": [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--autoplay-policy=no-user-gesture-required",
    ],
}
if chromium.is_file():
    launch_kwargs["executable_path"] = str(chromium)

MOCK_VIBRATE = (
    "window.__vib=[];"
    "Navigator.prototype.vibrate=function(ms){window.__vib.push(ms);return true}"
)
# Lay out practice room 1 and run three ticks so the ball smashes the tile
# below spawn. `extra` adds tiles (index: tile) before the room starts.
ROOM = """extra=>{window.__vib.length=0;__frozenUI.rumbleHistory.length=0;
let c=__frozenCore,b=new Uint8Array(c.memory.buffer,c.level_buffer(),39*481),o=13*481;
b.fill(34,o,o+480);for(const [i,t] of Object.entries(extra))b[o+Number(i)]=t;
c.practice_room(1);c.tick(0,0);c.tick(4,0);c.tick(0,0)}"""


def play(page, extra):
    page.evaluate(ROOM, extra)
    page.wait_for_timeout(800)
    kinds = page.evaluate("__frozenUI.rumbleHistory.map(r => r.kind)")
    return kinds, page.evaluate("window.__vib.slice()")


with sync_playwright() as p:
    browser = p.chromium.launch(**launch_kwargs)
    ctx = browser.new_context(
        viewport={"width": 900, "height": 600}, has_touch=True, is_mobile=True
    )
    ctx.add_init_script(MOCK_VIBRATE)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_content(html)
    page.wait_for_function("window.__frozenReady===true", timeout=20000)
    page.locator("#game").focus()
    page.keyboard.press("Enter")
    page.wait_for_function("__frozenUI.mode==='game'")

    # Block break with a fruit left over: one short buzz, shortened by its
    # lighter magnitude (65 ms * sqrt(0.45)).
    kinds, vib = play(page, {10: 21, 250: 35, 274: 21})
    assert "block" in kinds, kinds
    assert 44 in vib, vib
    print("PASS: phone buzzes on a block break.", flush=True)

    # Last fruit: completion outranks the block break in the same tick.
    kinds, vib = play(page, {250: 35, 274: 21})
    assert kinds and kinds[0] == "complete", kinds
    assert vib and vib[0] == 268, vib
    print("PASS: room completion gives the longer celebration buzz.", flush=True)

    # Death: the longest buzz.
    kinds, vib = play(page, {10: 21, 250: 35, 274: 14})
    assert "death" in kinds, kinds
    assert 242 in vib, vib
    print("PASS: death buzz.", flush=True)

    # A connected controller, even one without a motor, keeps the phone still.
    page.evaluate(
        """()=>{const pad={id:'x',index:0,connected:true,mapping:'standard',axes:[0,0,0,0],
        buttons:Array.from({length:16},()=>({pressed:false,value:0}))};
        Object.defineProperty(Navigator.prototype,'getGamepads',{configurable:true,value:()=>[pad]})}"""
    )
    page.wait_for_function("__frozenUI.gamepadConnected===true")
    kinds, vib = play(page, {10: 21, 250: 35, 274: 21})
    assert vib == [], vib
    print("PASS: phone stays still while a controller is connected.", flush=True)

    assert not errors, errors
    browser.close()
print("phone_vibration: OK")
