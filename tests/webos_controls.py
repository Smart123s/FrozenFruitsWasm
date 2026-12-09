#!/usr/bin/env python3
"""Regression checks for LG webOS / Smart TV remote controls and desktop parity."""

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

with sync_playwright() as p:
    browser = p.chromium.launch(**launch_kwargs)

    # 1. Desktop: Enter pauses in game; ArrowUp also starts / thrusts.
    ctx = browser.new_context(viewport={"width": 1280, "height": 720})
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_content(html)
    page.wait_for_function("window.__frozenReady===true", timeout=20000)
    assert page.evaluate("__frozenUI.mode") == "main"
    page.keyboard.press("Enter")
    page.wait_for_function('__frozenUI.mode==="game"')
    page.wait_for_function("__frozenCore.get_waiting()===2")
    page.keyboard.press("Enter")
    assert page.evaluate("__frozenUI.mode") == "pause", "Desktop Enter should pause"
    page.keyboard.press("Enter")
    assert page.evaluate("__frozenUI.mode") == "game", "Desktop Enter should resume"
    page.keyboard.down("ArrowUp")
    page.wait_for_function("__frozenCore.get_waiting()===1")
    page.keyboard.up("ArrowUp")
    page.wait_for_function("__frozenCore.get_waiting()===0")
    assert not errors, errors
    ctx.close()

    # 2. webOS TV: OK/Enter starts & thrusts, Back (461) pauses & resumes,
    #    ArrowLeft/Right steer, and Magic Remote pointer clicks work in-game.
    webos_ua = (
        "Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/94.0.4606.128 Safari/537.36 WebAppManager"
    )
    ctx = browser.new_context(
        viewport={"width": 1280, "height": 720}, user_agent=webos_ua
    )
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_content(html)
    page.wait_for_function("window.__frozenReady===true", timeout=20000)
    assert page.evaluate("__frozenUI.mode") == "main"

    # Menu navigation with Up/Down
    page.keyboard.press("ArrowDown")
    assert page.evaluate("__frozenUI.selection") == 1
    page.keyboard.press("ArrowUp")
    assert page.evaluate("__frozenUI.selection") == 0

    # Middle button (Enter) activates Start Game; releasing settles at waiting=2
    page.keyboard.down("Enter")
    page.wait_for_function('__frozenUI.mode==="game"')
    page.keyboard.up("Enter")
    page.wait_for_function("__frozenCore.get_waiting()===2")
    assert page.evaluate("__frozenUI.mode") == "game"

    # Middle button (Enter) dismisses "Push Space or Shift" instead of pausing
    page.keyboard.down("Enter")
    page.wait_for_function("__frozenCore.get_waiting()===1")
    assert (
        page.evaluate("__frozenUI.mode") == "game"
    ), "webOS Enter should not open pause menu"
    page.keyboard.up("Enter")
    page.wait_for_function("__frozenCore.get_waiting()===0")
    assert page.evaluate("__frozenUI.mode") == "game"

    # ArrowLeft steers left
    x0 = page.evaluate("__frozenCore.get_x()")
    page.keyboard.down("ArrowLeft")
    page.wait_for_timeout(250)
    page.keyboard.up("ArrowLeft")
    assert page.evaluate("__frozenCore.get_x()") < x0

    # webOS Back button (keyCode 461, Unidentified key, empty code) pauses & resumes
    def press_webos_back():
        page.evaluate(
            """() => {
              const e = new KeyboardEvent('keydown', {
                key: 'Unidentified', code: '', bubbles: true, cancelable: true
              });
              Object.defineProperty(e, 'keyCode', { value: 461 });
              Object.defineProperty(e, 'which', { value: 461 });
              window.dispatchEvent(e);
            }"""
        )

    press_webos_back()
    assert page.evaluate("__frozenUI.mode") == "pause"
    press_webos_back()
    assert page.evaluate("__frozenUI.mode") == "game"

    # Magic Remote pointer click in center dismisses waiting state; top-center pauses
    page.evaluate("__frozenCore.restart()")
    page.wait_for_function("__frozenCore.get_waiting()===2")
    box = page.locator("#game").bounding_box()
    page.mouse.click(box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.5)
    page.wait_for_function("__frozenCore.get_waiting()===0")
    assert page.evaluate("__frozenUI.mode") == "game"
    page.mouse.click(box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.05)
    assert page.evaluate("__frozenUI.mode") == "pause"

    assert not errors, errors
    ctx.close()
    browser.close()
    print(
        "PASS: webOS TV remote (OK/Enter start & thrust, Back 461 pause/resume, Magic Remote pointer) and desktop parity."
    )
