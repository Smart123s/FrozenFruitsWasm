#!/usr/bin/env python3
"""Regression checks for Xbox / standard Web Gamepad API controls and haptics."""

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

MOCK_GAMEPAD_INIT = """
() => {
  window.__mockRumbles = [];
  window.__mockFullscreenCalls = 0;
  const makeButtons = () => Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  window.__mockPad = {
    id: "Xbox Wireless Controller (STANDARD GAMEPAD)",
    index: 0,
    connected: true,
    mapping: "standard",
    axes: [0, 0, 0, 0],
    buttons: makeButtons(),
    vibrationActuator: {
      playEffect(type, params) {
        window.__mockRumbles.push({ type, ...params });
        return Promise.resolve("complete");
      }
    }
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


def set_stick(page, x=0.0, y=0.0):
    page.evaluate(
        "([x, y]) => { window.__mockPad.axes[0] = x; window.__mockPad.axes[1] = y; }",
        [x, y],
    )


with sync_playwright() as p:
    browser = p.chromium.launch(**launch_kwargs)
    ctx = browser.new_context(viewport={"width": 1280, "height": 720})
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_content(html)
    page.wait_for_function("window.__frozenReady===true", timeout=20000)
    page.evaluate(MOCK_GAMEPAD_INIT)

    # 1. Gamepad detection switches the controls panel to the controller tab
    page.wait_for_function("__frozenUI.gamepadConnected===true")
    assert page.get_attribute("#ctab-pad", "aria-selected") == "true", "Controller tab should be selected when connected"
    assert not page.locator("#cpanel-pad").is_hidden(), "Controller controls should show when connected"
    assert page.locator("#controls-pad-note").is_hidden(), "Connect note should hide when connected"

    # 2. Menu navigation: D-pad Down/Up and Left Stick Down/Up
    assert page.evaluate("__frozenUI.mode") == "main"
    assert page.evaluate("__frozenUI.selection") == 0
    tap_btn(page, 13)  # D-pad Down
    assert page.evaluate("__frozenUI.selection") == 1
    set_stick(page, 0.0, 0.8)  # Left Stick Down
    page.wait_for_timeout(60)
    set_stick(page, 0.0, 0.0)
    page.wait_for_timeout(40)
    assert page.evaluate("__frozenUI.selection") == 2
    tap_btn(page, 13)  # -> 3 (gamespeed)
    assert page.evaluate("__frozenUI.selection") == 3

    # 3. Adjust setting with D-pad Left/Right and Left Stick Left/Right
    speed0 = page.evaluate("__frozenUI.speed")
    tap_btn(page, 14)  # D-pad Left
    assert page.evaluate("__frozenUI.speed") == speed0 - 2
    set_stick(page, 0.8, 0.0)  # Left Stick Right
    page.wait_for_timeout(60)
    set_stick(page, 0.0, 0.0)
    page.wait_for_timeout(40)
    assert page.evaluate("__frozenUI.speed") == speed0

    # 4. X (2) and Y (3) both cycle textures
    tex0 = page.evaluate("__frozenUI.textures")
    tap_btn(page, 2)  # X
    tex1 = page.evaluate("__frozenUI.textures")
    assert tex1 != tex0, "X should cycle textures"
    tap_btn(page, 3)  # Y
    tex2 = page.evaluate("__frozenUI.textures")
    assert tex2 != tex1, "Y should cycle textures"

    # 5. View (8) triggers fullscreen toggle
    page.evaluate(
        """() => {
          const stage = document.getElementById("stage");
          stage.requestFullscreen = () => {
            window.__mockFullscreenCalls++;
            return Promise.resolve();
          };
        }"""
    )
    tap_btn(page, 8)  # View
    assert page.evaluate("window.__mockFullscreenCalls") == 1, "View should trigger fullscreen"
    # Exit fallback ios-fullscreen if entered
    page.evaluate('document.getElementById("stage").classList.remove("ios-fullscreen")')

    # 6. Navigate to Instructions (selection 8), open with A, exit with B
    for _ in range(5):
        tap_btn(page, 13)
    assert page.evaluate("__frozenUI.selection") == 8
    tap_btn(page, 0)  # A -> instructions
    assert page.evaluate("__frozenUI.mode") == "instructions"
    tap_btn(page, 1)  # B -> back to main
    assert page.evaluate("__frozenUI.mode") == "main"

    # 7. Start game with A; releasing A settles at waiting=2 (does not prematurely launch)
    assert page.evaluate("__frozenUI.selection") == 0
    set_btn(page, 0, True)
    page.wait_for_function('__frozenUI.mode==="game"')
    page.wait_for_timeout(60)
    set_btn(page, 0, False)
    page.wait_for_function("__frozenCore.get_waiting()===2")

    # 8. RB (5) / LB (4) increase / decrease game speed; RT (7) / LT (6) increase / decrease zoom
    spd0 = page.evaluate("__frozenUI.speed")
    tap_btn(page, 5)  # RB -> speed +2
    assert page.evaluate("__frozenUI.speed") == spd0 + 2, "RB should increase game speed"
    tap_btn(page, 4)  # LB -> speed -2
    assert page.evaluate("__frozenUI.speed") == spd0, "LB should decrease game speed"

    scale0 = page.evaluate("__frozenUI.viewport.scale")
    tap_btn(page, 7, value=0.6)  # RT -> zoom +10
    assert page.evaluate("__frozenUI.viewport.scale") == scale0 + 10, "RT should increase zoom"
    tap_btn(page, 6, value=0.6)  # LT -> zoom -10
    assert page.evaluate("__frozenUI.viewport.scale") == scale0, "LT should decrease zoom"
    assert page.evaluate("__frozenCore.get_waiting()") == 2, "Shoulders/triggers should not dismiss startwait"
    assert page.evaluate("__frozenUI.padMask") == 0

    # 9. A (0) dismisses startwait (2 -> 1 -> 0)
    set_btn(page, 0, True)
    page.wait_for_function("__frozenCore.get_waiting()===1")
    set_btn(page, 0, False)
    page.wait_for_function("__frozenCore.get_waiting()===0")

    # 10. Steer with D-pad Left and Left Stick Right
    x0 = page.evaluate("__frozenCore.get_x()")
    set_btn(page, 14, True)  # D-pad Left
    page.wait_for_timeout(200)
    set_btn(page, 14, False)
    x1 = page.evaluate("__frozenCore.get_x()")
    assert x1 < x0, f"D-pad Left should steer left ({x1} < {x0})"

    set_stick(page, 0.9, 0.0)  # Left Stick Right
    page.wait_for_timeout(260)
    set_stick(page, 0.0, 0.0)
    x2 = page.evaluate("__frozenCore.get_x()")
    assert x2 > x1, f"Left Stick Right should steer right ({x2} > {x1})"

    # 10b. Proportional left-stick speed: partial tilt moves slower than full tilt
    set_stick(page, 0.45, 0.0)  # partial right tilt (~0.353 after 0.15 deadzone)
    page.wait_for_timeout(160)
    vx_partial = page.evaluate("__frozenCore.get_vx()")
    steer_partial = page.evaluate("__frozenUI.padSteer")
    assert 0.3 < steer_partial < 0.45, f"Unexpected rescaled padSteer: {steer_partial}"
    assert 0 < vx_partial < 120, f"Partial tilt should cap below full speed: {vx_partial}"

    set_stick(page, 1.0, 0.0)  # full right tilt
    page.wait_for_timeout(200)
    vx_full = page.evaluate("__frozenCore.get_vx()")
    assert vx_full > vx_partial + 60, f"Full tilt ({vx_full}) should exceed partial ({vx_partial})"

    # Easing stick back to partial tilt smoothly lowers speed
    set_stick(page, 0.45, 0.0)
    page.wait_for_timeout(180)
    vx_eased = page.evaluate("__frozenCore.get_vx()")
    assert 0 < vx_eased < vx_full - 40, f"Easing stick back should reduce speed ({vx_eased} < {vx_full})"
    set_stick(page, 0.0, 0.0)
    page.wait_for_timeout(100)

    # 11. Menu (9) pauses; B (1) resumes; Menu (9) pauses & resumes
    tap_btn(page, 9)
    assert page.evaluate("__frozenUI.mode") == "pause"
    tap_btn(page, 1)  # B resumes
    assert page.evaluate("__frozenUI.mode") == "game"
    tap_btn(page, 9)
    assert page.evaluate("__frozenUI.mode") == "pause"
    tap_btn(page, 9)  # Menu resumes
    assert page.evaluate("__frozenUI.mode") == "game"

    # 12. A (0) also dismisses startwait after restart
    page.evaluate("__frozenCore.restart()")
    page.wait_for_function("__frozenCore.get_waiting()===2")
    set_btn(page, 0, True)
    page.wait_for_function("__frozenCore.get_waiting()===1")
    set_btn(page, 0, False)
    page.wait_for_function("__frozenCore.get_waiting()===0")

    # 13. Haptics: breaking a block and dying both trigger dual-rumble
    # Place a fruit directly below spawn in practice room 1 so it smashes immediately.
    page.evaluate(
        """() => {
          window.__mockRumbles.length = 0;
          __frozenUI.rumbleHistory.length = 0;
          const c = __frozenCore;
          const b = new Uint8Array(c.memory.buffer, c.level_buffer(), 39 * 481);
          const o = 13 * 481;
          b.fill(34, o, o + 480);
          b[o + 10] = 21;  // second fruit: the break must not also complete the room
          b[o + 250] = 35;
          b[o + 274] = 21;
          c.practice_room(1);
        }"""
    )
    page.wait_for_function("__frozenCore.get_waiting()===2")
    tap_btn(page, 0)  # launch ball
    page.wait_for_function(
        '__frozenUI.rumbleHistory.some(r => r.kind === "block")',
        timeout=5000,
    )
    block_rumbles = page.evaluate("window.__mockRumbles.filter(r => r.duration === 80)")
    assert len(block_rumbles) >= 1, "Breaking a block should trigger dual-rumble"
    assert block_rumbles[0]["type"] == "dual-rumble"

    # Place a wooden skull (tile 14) directly below spawn so the ball dies immediately.
    page.evaluate(
        """() => {
          window.__mockRumbles.length = 0;
          __frozenUI.rumbleHistory.length = 0;
          const c = __frozenCore;
          const b = new Uint8Array(c.memory.buffer, c.level_buffer(), 39 * 481);
          const o = 13 * 481;
          b.fill(34, o, o + 480);
          b[o + 10] = 21;
          b[o + 250] = 35;
          b[o + 274] = 14;
          c.practice_room(1);
        }"""
    )
    page.wait_for_function("__frozenCore.get_waiting()===2")
    tap_btn(page, 0)  # launch ball
    page.wait_for_function(
        '__frozenUI.rumbleHistory.some(r => r.kind === "death")',
        timeout=5000,
    )
    death_rumbles = page.evaluate("window.__mockRumbles.filter(r => r.duration === 280)")
    assert len(death_rumbles) >= 1, "Dying should trigger stronger dual-rumble"
    assert death_rumbles[0]["type"] == "dual-rumble"
    assert death_rumbles[0]["strongMagnitude"] > block_rumbles[0]["strongMagnitude"]

    # 13b. Sound options submenu and Vibrations toggle (on by default, disables rumble when off)
    assert page.evaluate("__frozenUI.vibrations") is True, "Vibrations should be on by default"
    page.evaluate("__frozenCore.practice_room(1)")
    page.wait_for_function("__frozenCore.get_waiting()===2")
    tap_btn(page, 9)  # Pause
    assert page.evaluate("__frozenUI.mode") == "pause"
    for _ in range(6):
        tap_btn(page, 13)  # -> 6 (sound options)
    assert page.evaluate("__frozenUI.selection") == 6
    tap_btn(page, 0)  # A -> open sound submenu
    assert page.evaluate("__frozenUI.mode") == "sound"
    assert page.evaluate("__frozenUI.selection") == 0
    music0 = page.evaluate("__frozenUI.music")
    tap_btn(page, 14)  # D-pad Left -> decrease music
    assert page.evaluate("__frozenUI.music") == music0 - 10
    tap_btn(page, 15)  # D-pad Right -> restore music
    assert page.evaluate("__frozenUI.music") == music0
    tap_btn(page, 13)  # -> 1 (sound)
    sound0 = page.evaluate("__frozenUI.sound")
    tap_btn(page, 14)  # D-pad Left -> decrease sound
    assert page.evaluate("__frozenUI.sound") == sound0 - 10
    tap_btn(page, 15)  # D-pad Right -> restore sound
    assert page.evaluate("__frozenUI.sound") == sound0
    track0 = page.evaluate("__frozenUI.track")
    tap_btn(page, 13)  # -> 2 (skip music)
    assert page.evaluate("__frozenUI.selection") == 2
    tap_btn(page, 0)  # A -> skip music
    assert page.evaluate("__frozenUI.track") == (1 if track0 == 11 else track0 + 1)
    tap_btn(page, 1)  # B -> back to pause
    assert page.evaluate("__frozenUI.mode") == "pause"
    assert page.evaluate("__frozenUI.selection") == 6
    tap_btn(page, 13)  # -> 7 (vibrations)
    assert page.evaluate("__frozenUI.selection") == 7
    tap_btn(page, 0)  # A -> open vibrations submenu
    assert page.evaluate("__frozenUI.mode") == "vibration"
    assert page.evaluate("__frozenUI.selection") == 0

    # 13c. Strength row: Right/Left change every effect and preview a block break.
    tap_btn(page, 13)  # -> 1 (strength)
    page.evaluate("window.__mockRumbles.length = 0")
    tap_btn(page, 15)  # D-pad Right -> 110%
    assert page.evaluate("__frozenUI.vibrationStrength") == 110
    preview = page.evaluate("window.__mockRumbles.slice()")
    assert preview and preview[-1]["duration"] == 80, preview
    assert abs(preview[-1]["strongMagnitude"] - 0.55 * 1.1) < 1e-6, preview
    for _ in range(20):
        tap_btn(page, 14)  # D-pad Left down to the 10% floor
    assert page.evaluate("__frozenUI.vibrationStrength") == 10
    # Group rows 2..5 toggle death, complete, explosions, movement.
    tap_btn(page, 13)
    tap_btn(page, 13)
    tap_btn(page, 13)  # -> 4 (explosions)
    tap_btn(page, 0)  # A -> explosions off
    assert page.evaluate("__frozenUI.vibrationGroups.explosions") is False
    # Reset defaults (row 6) restores strength and every group.
    tap_btn(page, 13)
    tap_btn(page, 13)
    assert page.evaluate("__frozenUI.selection") == 6
    tap_btn(page, 0)
    assert page.evaluate("__frozenUI.vibrationStrength") == 100
    assert set(page.evaluate("__frozenUI.vibrationGroups").values()) == {True}
    tap_btn(page, 13)  # -> 7 (back)
    tap_btn(page, 0)  # A -> back to pause, on the vibrations row
    assert page.evaluate("__frozenUI.mode") == "pause"
    assert page.evaluate("__frozenUI.selection") == 7
    tap_btn(page, 0)  # A -> reopen submenu
    tap_btn(page, 0)  # A on row 0 -> toggle vibrations off
    assert page.evaluate("__frozenUI.vibrations") is False
    tap_btn(page, 1)  # B -> back to pause
    assert page.evaluate("__frozenUI.mode") == "pause"
    tap_btn(page, 1)  # B -> resume game
    assert page.evaluate("__frozenUI.mode") == "game"

    # With vibrations off, breaking a block must NOT trigger dual-rumble
    page.evaluate(
        """() => {
          window.__mockRumbles.length = 0;
          __frozenUI.rumbleHistory.length = 0;
          const c = __frozenCore;
          const b = new Uint8Array(c.memory.buffer, c.level_buffer(), 39 * 481);
          const o = 13 * 481;
          b.fill(34, o, o + 480);
          b[o + 250] = 35;
          b[o + 274] = 21;
          c.practice_room(1);
        }"""
    )
    page.wait_for_function("__frozenCore.get_waiting()===2")
    tap_btn(page, 0)  # launch ball
    page.wait_for_timeout(350)
    assert page.evaluate("window.__mockRumbles.length") == 0, "Rumble should be suppressed when vibrations are off"
    assert page.evaluate("__frozenUI.rumbleHistory.length") == 0

    assert not errors, errors
    ctx.close()
    browser.close()

print("gamepad_controls: OK")
