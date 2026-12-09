#!/usr/bin/env python3
"""Regression checks for v10 native-pixel menu stripes and real multitouch events.
Uses Chromium touch emulation through CDP; no touchscreen hardware required.
"""

from pathlib import Path
from playwright.sync_api import sync_playwright
import json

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
with sync_playwright() as p:
    browser = p.chromium.launch(**launch_kwargs)
    page = browser.new_page(
        viewport={"width": 1000, "height": 720},
        has_touch=True,
        is_mobile=True,
        device_scale_factor=1,
    )
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.evaluate(
        """()=>{let s={};Object.defineProperty(window,'localStorage',{configurable:true,value:{setItem:(k,v)=>s[k]=String(v),getItem:k=>s[k]??null,removeItem:k=>delete s[k]}})}"""
    )
    page.set_content(html)
    page.wait_for_function("window.__frozenReady===true", timeout=20000)
    canvas = page.locator("#game")
    cdp = page.context.new_cdp_session(page)

    def mode():
        return page.evaluate("__frozenUI.mode")

    def mask(n):
        page.wait_for_function(f"__frozenUI.touchMask==={n}", timeout=3000)

    def pos(x, y):
        b = canvas.bounding_box()
        return (b["x"] + x * b["width"], b["y"] + y * b["height"])

    def send(kind, points):
        cdp.send(
            "Input.dispatchTouchEvent",
            {
                "type": kind,
                "touchPoints": [
                    {
                        "id": i,
                        "x": pos(x, y)[0],
                        "y": pos(x, y)[1],
                        "radiusX": 3,
                        "radiusY": 3,
                        "force": 1,
                    }
                    for i, x, y in points
                ],
            },
        )

    def tap(x, y):
        send("touchStart", [(0, x, y)])
        send("touchEnd", [])

    def tap_row(index, which=None):
        r = page.evaluate(f"__frozenUI.hitRows.find(r=>r.index==={index})")
        v = page.evaluate("__frozenUI.viewport")
        x = (
            r["minusX"] + 5
            if which == "minus"
            else r["plusX"] + 5
            if which == "plus"
            else r["x"] + r["w"] / 2
        )
        tap(x / v["logicalW"], (r["y"] + r["h"] * 0.45) / v["logicalH"])

    def set_scale(value):
        old = page.evaluate("__frozenUI.viewport.scale")
        for i in range(abs(old - value) // 10):
            tap_row(4, "plus" if value > old else "minus")
        assert page.evaluate("__frozenUI.viewport.scale") == value

    def check_stripes():
        # Sample the original panel background along the right margin, and the
        # selected highlight in the empty gap between "scale" and its value.
        info = page.evaluate(
            """()=>{let c=document.querySelector('#game'),v=__frozenUI.viewport,r=__frozenUI.hitRows.find(r=>r.index===4),sx=c.width/v.logicalW,sy=c.height/v.logicalH;let px=Math.floor((r.x+r.w-3)*sx),py=Math.round(r.y*sy);let textGap=Math.floor((r.x+r.w*.34)*sx);function read(x,y,n){let d=__frozenUI.readPixels(x,y,1,n);return [...Array(n)].map((_,i)=>[d[i*4],d[i*4+1],d[i*4+2]]);}return {size:[c.width,c.height],bar:read(textGap,py,Math.min(7,Math.round(14*sy))),panel:read(px,py-Math.max(2,Math.round(4*sy)),2),edge:read(px,py,Math.min(7,Math.round(14*sy)))};}"""
        )
        assert info["size"][1] >= 480, info
        for key, palette in [
            ("bar", [[49, 33, 123], [33, 24, 90]]),
            ("edge", [[49, 33, 123], [33, 24, 90]]),
            ("panel", [[0, 16, 49], [0, 8, 16]]),
        ]:
            lines = info[key]
            assert all(row in palette for row in lines) and all(
                a != b for a, b in zip(lines, lines[1:])
            ), (key, info)

    # All settings can be adjusted with actual touch events. The highlight is
    # continuous and its one-pixel stripe pattern is invariant at 50-200%.
    tap_row(3, "minus")
    assert page.evaluate("__frozenUI.speed") == 78
    tap_row(3, "plus")
    assert page.evaluate("__frozenUI.speed") == 80
    tap_row(4, "plus")
    tap_row(4, "minus")
    assert page.evaluate("__frozenUI.selection") == 4
    for scale in [50, 70, 100, 130, 160, 200, 100]:
        set_scale(scale)
        check_stripes()
    tap_row(0)
    page.wait_for_function('__frozenUI.mode==="game"')
    mask(0)
    page.wait_for_function("__frozenCore.get_waiting()===2")
    # Center press and release exactly reproduce the original start handshake.
    send("touchStart", [(1, 0.5, 0.5)])
    mask(4)
    page.wait_for_function("__frozenCore.get_waiting()===1")
    send("touchEnd", [])
    mask(0)
    page.wait_for_function("__frozenCore.get_waiting()===0")
    # Steer from very top and bottom of the full-height side strips. They do
    # not accidentally open the pause menu. Multi-touch combines thrust and steer.
    send("touchStart", [(1, 0.1, 0.03)])
    mask(1)
    assert mode() == "game"
    send("touchStart", [(1, 0.1, 0.03), (2, 0.5, 0.65)])
    mask(5)
    send("touchEnd", [(1, 0.1, 0.03)])
    mask(4)
    send("touchMove", [(2, 0.92, 0.97)])
    mask(2)
    send("touchStart", [(2, 0.92, 0.97), (3, 0.92, 0.03)])
    mask(2)
    send("touchEnd", [(3, 0.92, 0.03)])
    mask(2)
    send("touchCancel", [])
    mask(0)
    # Real movement: use an empty original-format fixture, start and steer.
    page.evaluate(
        """()=>{let c=__frozenCore,b=new Uint8Array(c.memory.buffer,c.level_buffer(),39*481),o=13*481;b.fill(34,o,o+480);b[o+5*24+12]=35;b[o+18*24+3]=22;c.practice_room(1)}"""
    )
    page.wait_for_function("__frozenCore.get_waiting()===2")
    tap(0.5, 0.6)
    page.wait_for_function("__frozenCore.get_waiting()===0")
    x = page.evaluate("__frozenCore.get_x()")
    send("touchStart", [(1, 0.12, 0.9)])
    page.wait_for_timeout(200)
    send("touchEnd", [])
    mask(0)
    assert page.evaluate("__frozenCore.get_x()") < x
    # Pause with a second finger, clear held inputs, then adjust speed and
    # scale in the pause menu without resuming or sending thrust into the game.
    send("touchStart", [(1, 0.1, 0.5)])
    mask(1)
    send("touchStart", [(1, 0.1, 0.5), (2, 0.5, 0.05)])
    page.wait_for_function('__frozenUI.mode==="pause"')
    mask(0)
    send("touchEnd", [])
    xy = page.evaluate("[__frozenCore.get_x(),__frozenCore.get_y()]")
    tap_row(3, "minus")
    assert page.evaluate("__frozenUI.speed") == 78
    tap_row(3, "plus")
    assert page.evaluate("__frozenUI.speed") == 80
    tap_row(4, "plus")
    assert page.evaluate("__frozenUI.viewport.scale") == 110
    check_stripes()
    tap_row(4, "minus")
    assert page.evaluate("__frozenUI.viewport.scale") == 100
    assert (
        mode() == "pause"
        and page.evaluate("[__frozenCore.get_x(),__frozenCore.get_y()]") == xy
    )
    tap_row(0)
    page.wait_for_function('__frozenUI.mode==="game"')
    mask(0)
    # Fullscreen touch areas still use the real canvas rectangle.
    page.locator("#fullscreen").tap()
    page.wait_for_function(
        'document.fullscreenElement===document.getElementById("stage")'
    )
    page.wait_for_function("__frozenUI.viewport.logicalW>=640")
    send("touchStart", [(1, 0.9, 0.03), (2, 0.5, 0.6)])
    mask(6)
    send("touchEnd", [])
    mask(0)
    tap(0.5, 0.05)
    page.wait_for_function('__frozenUI.mode==="pause"')
    assert page.locator("#touch-fullscreen").count() == 0
    tap_row(8)
    page.wait_for_function('__frozenUI.mode==="main"')
    tap_row(9)
    page.wait_for_function('__frozenUI.mode==="quit"&&!document.fullscreenElement')
    assert not errors, errors
    print(
        "PASS: exact 1px alternating atlas stripes and continuous selected scale row at 50-200%; actual Chromium touch events, full-height steering, start handshake, combined thrust/steer, multiple fingers per zone, drag, cancellation, pause, +/- settings, real movement and fullscreen.",
        flush=True,
    )
    browser.close()
