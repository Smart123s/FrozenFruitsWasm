#!/usr/bin/env python3
"""Regression checks for hiding the mouse cursor in fullscreen on key/controller input."""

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

MOCK_INIT = """
() => {
  const stage = document.getElementById("stage");
  let fsEl = null;
  Object.defineProperty(document, "fullscreenElement", {
    configurable: true,
    get: () => fsEl,
  });
  stage.requestFullscreen = () => {
    fsEl = stage;
    document.dispatchEvent(new Event("fullscreenchange"));
    return Promise.resolve();
  };
  document.exitFullscreen = () => {
    fsEl = null;
    document.dispatchEvent(new Event("fullscreenchange"));
    return Promise.resolve();
  };

  const makeButtons = () => Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  window.__mockPad = {
    id: "Xbox Wireless Controller (STANDARD GAMEPAD)",
    index: 0,
    connected: true,
    mapping: "standard",
    axes: [0, 0, 0, 0],
    buttons: makeButtons(),
  };
  Object.defineProperty(Navigator.prototype, "getGamepads", {
    configurable: true,
    value: () => (window.__mockPad.connected ? [window.__mockPad] : []),
  });
}
"""


def set_btn(page, idx, pressed, value=None):
    val = (1.0 if pressed else 0.0) if value is None else value
    page.evaluate(
        "([i, p, v]) => { window.__mockPad.buttons[i] = { pressed: p, value: v }; }",
        [idx, pressed, val],
    )


def tap_btn(page, idx, value=None, frames=3):
    set_btn(page, idx, True, value)
    page.wait_for_timeout(frames * 18)
    set_btn(page, idx, False, 0.0)
    page.wait_for_timeout(frames * 18)


def cursor_state(page):
    return page.evaluate(
        """() => {
          const stage = document.getElementById("stage");
          const cvs = document.getElementById("game");
          return {
            hidden: __frozenUI.cursorHidden,
            cls: stage.classList.contains("cursor-hidden"),
            stageCursor: getComputedStyle(stage).cursor,
            canvasCursor: getComputedStyle(cvs).cursor,
            fs: document.fullscreenElement === stage,
          };
        }"""
    )


with sync_playwright() as p:
    browser = p.chromium.launch(**launch_kwargs)
    ctx = browser.new_context(viewport={"width": 1280, "height": 720})
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_content(html)
    page.wait_for_function("window.__frozenReady===true", timeout=20000)
    page.evaluate(MOCK_INIT)
    page.evaluate(
        """() => addEventListener("pointermove", (e) => {
          if (e.isTrusted) window.__lastScreen = { x: e.screenX, y: e.screenY };
        }, true)"""
    )
    page.wait_for_function("__frozenUI.gamepadConnected===true")

    # 1. Outside fullscreen: key and controller input must NOT hide cursor
    page.mouse.move(400, 300)
    page.keyboard.press("ArrowDown")
    st = cursor_state(page)
    assert not st["fs"] and not st["hidden"] and not st["cls"], st
    assert st["canvasCursor"] != "none", st

    tap_btn(page, 13)  # D-pad Down
    st = cursor_state(page)
    assert not st["hidden"] and not st["cls"], st

    # 2. Clicking Fullscreen button enters fullscreen without hiding cursor yet
    page.click("#fullscreen")
    st = cursor_state(page)
    assert st["fs"], st
    assert not st["hidden"] and not st["cls"], st

    # 3. Pressing a key in fullscreen hides the cursor (even over canvas)
    page.mouse.move(500, 320)
    page.keyboard.press("ArrowDown")
    st = cursor_state(page)
    assert st["hidden"] and st["cls"], st
    assert st["stageCursor"] == "none" and st["canvasCursor"] == "none", st

    # 4. Zero-delta pointermove at same coordinates does NOT unhide cursor
    sel_before = page.evaluate("__frozenUI.selection")
    page.evaluate(
        """() => {
          const cvs = document.getElementById("game");
          cvs.dispatchEvent(new PointerEvent("pointermove", {
            bubbles: true,
            pointerType: "mouse",
            clientX: 500,
            clientY: 320,
          }));
        }"""
    )
    st = cursor_state(page)
    assert st["hidden"] and st["cls"], "Zero-delta pointermove should keep cursor hidden"
    assert page.evaluate("__frozenUI.selection") == sel_before

    # 5. Touch pointermove does NOT unhide mouse cursor
    page.evaluate(
        """() => {
          const cvs = document.getElementById("game");
          cvs.dispatchEvent(new PointerEvent("pointermove", {
            bubbles: true,
            pointerType: "touch",
            clientX: 550,
            clientY: 360,
          }));
        }"""
    )
    st = cursor_state(page)
    assert st["hidden"] and st["cls"], "Touch pointermove should not unhide mouse cursor"

    # 6. Moving the mouse unhides the cursor
    page.mouse.move(520, 330)
    st = cursor_state(page)
    assert not st["hidden"] and not st["cls"], st
    assert st["canvasCursor"] != "none", st

    # 7. Controller input (D-pad, RT, stick) hides the cursor in fullscreen
    tap_btn(page, 12)  # D-pad Up
    st = cursor_state(page)
    assert st["hidden"] and st["cls"], st
    assert st["canvasCursor"] == "none", st

    # Synthetic mousemove after a viewport shift (client coords change, screen
    # coords and movement do not) must keep the cursor hidden
    page.evaluate(
        """() => {
          const last = window.__lastScreen;
          document.getElementById("game").dispatchEvent(new PointerEvent("pointermove", {
            bubbles: true,
            pointerType: "mouse",
            clientX: 520,
            clientY: 330 - 80,
            screenX: last.x,
            screenY: last.y,
          }));
        }"""
    )
    st = cursor_state(page)
    assert st["hidden"] and st["cls"], "Viewport-shift pointermove should keep cursor hidden"

    # Moving the mouse anywhere in stage (e.g. letterbox edge) unhides it
    page.mouse.move(5, 5)
    st = cursor_state(page)
    assert not st["hidden"] and not st["cls"], st

    # RT analog trigger also hides cursor
    tap_btn(page, 7, value=0.6)
    st = cursor_state(page)
    assert st["hidden"] and st["cls"], st

    # 8. Exiting fullscreen restores cursor
    page.keyboard.press("KeyF")
    st = cursor_state(page)
    assert not st["fs"] and not st["hidden"] and not st["cls"], st
    assert st["canvasCursor"] != "none", st

    # 9. Entering fullscreen via KeyF hides cursor immediately, mouse move shows it
    page.keyboard.press("KeyF")
    st = cursor_state(page)
    assert st["fs"] and st["hidden"] and st["cls"], st
    page.mouse.move(200, 200)
    st = cursor_state(page)
    assert not st["hidden"] and not st["cls"], st

    # 10. Entering fullscreen via controller View button hides cursor immediately
    tap_btn(page, 8)  # exit fullscreen
    assert not cursor_state(page)["fs"]
    tap_btn(page, 8)  # enter fullscreen
    st = cursor_state(page)
    assert st["fs"] and st["hidden"] and st["cls"], st
    page.mouse.move(250, 250)
    st = cursor_state(page)
    assert not st["hidden"] and not st["cls"], st

    assert not errors, errors
    ctx.close()
    browser.close()

print("fullscreen_cursor: OK")
