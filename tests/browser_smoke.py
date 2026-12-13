#!/usr/bin/env python3
from pathlib import Path
from playwright.sync_api import sync_playwright
from threading import Thread
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
import tempfile, struct, math

root = Path(__file__).resolve().parents[1]
screenshots = Path(tempfile.mkdtemp(prefix="frozen-fruits-browser-"))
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
        viewport={"width": 1280, "height": 720}, accept_downloads=True
    )
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    # Restricted browser runner prohibits HTTP and file navigation. Inject the
    # HTML and a Storage API test double; re-create the document with its snapshot.
    html = (root / "dist/standalone/index.html").read_text(encoding="utf-8")

    def load(page, storage):
        page.evaluate(
            """s=>{window.testStorage=s;Object.defineProperty(window,'localStorage',{configurable:true,value:{setItem:(k,v)=>s[k]=String(v),getItem:k=>s[k]??null,removeItem:k=>delete s[k]}})}""",
            storage,
        )
        page.set_content(html)
        page.wait_for_function("window.__frozenReady===true", timeout=20000)

    load(page, {})
    page.wait_for_function("window.__frozenReady===true", timeout=20000)
    assert page.evaluate("__frozenUI.mode") == "main"
    assert page.evaluate("__frozenUI.track") == 2
    assert page.evaluate("__frozenUI.backend") == "none"
    assert page.locator("#audio-hint").is_visible()
    stage_before = page.locator("#stage").bounding_box()
    # Scale option sits immediately below game speed, defaults to 100%, and
    # can be changed through the bitmap menu without altering game speed.
    assert page.evaluate("__frozenUI.viewport.scale") == 100
    for _ in range(4):
        page.keyboard.press("ArrowDown")
    page.wait_for_function(
        'document.querySelector("#audio-hint").classList.contains("is-hidden")'
    )
    assert not page.locator("#audio-hint").is_visible()
    assert page.locator("#stage").bounding_box() == stage_before
    assert page.evaluate("__frozenUI.selection") == 4

    # Verify a seamless original-colour background, full-width bottom strip,
    # all nine menu choices within the visible area and correctly scaled hits.
    def check_menu():
        data = page.evaluate(
            """()=>{let c=document.querySelector('#game'),w=c.width,h=c.height,rows=__frozenUI.hitRows,v=__frozenUI.viewport,footer=Math.round(Math.min(60,Math.floor(v.logicalH*.17))*h/v.logicalH),edge=[];for(let x of [0,w-1]){let a=__frozenUI.readPixels(x,h-footer,1,footer);edge.push([...a].some((v,i)=>i%4!==3&&v!==0));}return {w:v.logicalW,h:v.logicalH,rows,edge,footer:footer*v.logicalH/h,bg:Array.from(__frozenUI.readPixels(0,0,1,h-footer))};}"""
        )
        assert len(data["rows"]) == 10 and all(
            r["x"] >= 0
            and r["y"] >= 0
            and r["x"] + r["w"] <= data["w"] + 1
            and r["y"] + r["h"] <= data["h"] - data["footer"] + 1
            for r in data["rows"]
        ), data
        assert data["edge"] == [True, True], data
        assert all(
            data["bg"][i : i + 4] == [8, 16, 90, 255]
            for i in range(0, len(data["bg"]), 4)
        ), "background edge contains a seam"
        return data

    initial = check_menu()
    for _ in range(10):
        page.keyboard.press("ArrowRight")
        check_menu()
    assert page.evaluate("__frozenUI.viewport.scale") == 200
    page.screenshot(path=str(screenshots / "title-200-v9.png"))
    for _ in range(4):
        page.keyboard.press("ArrowLeft")
    assert page.evaluate("__frozenUI.viewport.scale") == 160
    check_menu()
    page.screenshot(path=str(screenshots / "title-160-v9.png"))
    for _ in range(11):
        page.keyboard.press("ArrowLeft")
        check_menu()
    assert page.evaluate("__frozenUI.viewport.scale") == 50
    page.screenshot(path=str(screenshots / "title-50-v9.png"))
    for _ in range(5):
        page.keyboard.press("ArrowRight")
    assert page.evaluate("__frozenUI.viewport.scale") == 100
    page.keyboard.press("ArrowRight")
    assert page.evaluate("__frozenUI.viewport.scale") == 110
    assert page.evaluate("__frozenUI.viewport.logicalW") == 582
    assert page.evaluate("__frozenUI.viewport.logicalH") == 436
    # Hit-testing remains correct after scaling. Click the scaled row, then
    # return to default and start.
    rect = page.locator("#game").bounding_box()
    row = page.evaluate("__frozenUI.hitRows.find(r=>r.index===4)")
    page.mouse.click(
        rect["x"] + (row["x"] + 10) * rect["width"] / 582,
        rect["y"] + (row["y"] + 8) * rect["height"] / 436,
    )
    assert page.evaluate("__frozenUI.viewport.scale") == 120
    page.keyboard.press("ArrowLeft")
    page.keyboard.press("ArrowLeft")
    assert page.evaluate("__frozenUI.viewport.scale") == 100
    for _ in range(4):
        page.keyboard.press("ArrowUp")
    assert page.evaluate("__frozenUI.selection") == 0
    page.screenshot(path=str(screenshots / "title-v8.png"))
    page.keyboard.press("Enter")
    page.wait_for_function('__frozenUI.mode==="game"')
    assert page.evaluate("__frozenCore.get_room()") == 1
    assert page.evaluate("__frozenUI.viewport.logicalW") == 640
    page.wait_for_function("__frozenCore.get_waiting()===2")
    x, y = page.evaluate("[__frozenCore.get_x(),__frozenCore.get_y()]")
    page.keyboard.down("ArrowLeft")
    page.wait_for_timeout(300)
    page.keyboard.up("ArrowLeft")
    assert page.evaluate("[__frozenCore.get_x(),__frozenCore.get_y()]") == [x, y]
    page.screenshot(path=str(screenshots / "start-v8.png"))
    page.keyboard.down("Space")
    page.wait_for_function("__frozenCore.get_waiting()===1")
    page.wait_for_timeout(200)
    assert page.evaluate("[__frozenCore.get_x(),__frozenCore.get_y()]") == [x, y]
    page.keyboard.up("Space")
    page.wait_for_function("__frozenCore.get_waiting()===0")
    start = page.evaluate("__frozenCore.get_x()")
    page.keyboard.down("ArrowLeft")
    page.wait_for_timeout(260)
    page.keyboard.up("ArrowLeft")
    assert page.evaluate("__frozenCore.get_x()") < start
    page.keyboard.press("p")
    assert page.evaluate("__frozenUI.mode") == "pause"
    pos = page.evaluate("[__frozenCore.get_x(),__frozenCore.get_y()]")
    page.wait_for_timeout(200)
    assert page.evaluate("[__frozenCore.get_x(),__frozenCore.get_y()]") == pos
    page.keyboard.press("p")
    assert page.evaluate("__frozenUI.mode") == "game"
    page.keyboard.press("Escape")
    assert page.evaluate("__frozenUI.mode") == "pause"
    page.keyboard.press("Enter")
    assert page.evaluate("__frozenUI.mode") == "game"
    page.locator("#fullscreen").click()
    page.wait_for_function(
        'document.fullscreenElement===document.getElementById("stage")'
    )
    page.wait_for_function("__frozenUI.viewport.logicalW>640")
    vp = page.evaluate("__frozenUI.viewport")
    assert vp["logicalW"] == 853 and vp["viewW"] == 792, vp
    bounds = page.locator("#game").bounding_box()
    assert abs(bounds["width"] / bounds["height"] - 853 / 480) < 0.01, bounds
    page.screenshot(path=str(screenshots / "hub-wide-v8.png"))
    # Fullscreen zoom removes horizontal margins at 110% on 16:9. Menu
    # selection and game physics remain independent of scale changes.
    # Hub rooms (pipes) omit the Leave Level row (index 2).
    page.keyboard.press("Enter")
    assert page.evaluate("__frozenUI.mode") == "pause"
    assert page.evaluate("__frozenUI.hitRows.every(r=>r.index!==2)")
    page.keyboard.press("ArrowDown")
    assert page.evaluate("__frozenUI.selection") == 1
    page.keyboard.press("ArrowDown")
    assert page.evaluate("__frozenUI.selection") == 3
    page.keyboard.press("ArrowUp")
    assert page.evaluate("__frozenUI.selection") == 1
    page.keyboard.press("ArrowDown")
    page.keyboard.press("ArrowDown")
    assert page.evaluate("__frozenUI.selection") == 4
    pos = page.evaluate("[__frozenCore.get_x(),__frozenCore.get_y()]")
    page.keyboard.press("ArrowRight")
    vp = page.evaluate("__frozenUI.viewport")
    assert (
        vp["scale"] == 110
        and vp["worldMargin"] == 0
        and vp["worldMarginY"] == 0
        and vp["viewW"] == vp["logicalW"]
        and vp["viewH"] == vp["logicalH"]
    ), vp
    assert page.evaluate("[__frozenCore.get_x(),__frozenCore.get_y()]") == pos
    bounds = page.locator("#game").bounding_box()
    assert abs(bounds["width"] / bounds["height"] - 16 / 9) < 0.01, bounds
    page.screenshot(path=str(screenshots / "zoom-pause-v8.png"))
    page.keyboard.press("Escape")
    page.screenshot(path=str(screenshots / "zoom-full-v8.png"))
    # At maximum zoom pause menu remains accessible, including the scale
    # setting. At 50% the complete map is visible with undistorted margins.
    page.keyboard.press("Enter")
    assert page.evaluate("__frozenUI.mode") == "pause"
    for _ in range(3):
        page.keyboard.press("ArrowDown")
    assert page.evaluate("__frozenUI.selection") == 4
    # At every tested zoom the pause panel is centered in canvas coordinates.
    for _ in range(9):
        page.keyboard.press("ArrowRight")
        vp = page.evaluate("__frozenUI.viewport")
        r = page.evaluate("__frozenUI.hitRows.find(r=>r.index===0)")
        assert abs(r["x"] - 10 - (vp["logicalW"] - 231) / 2) <= 0.5, (vp, r)
        assert abs(r["y"] - 16 - (vp["logicalH"] - 180) / 2) <= 0.5, (vp, r)
    assert page.evaluate("__frozenUI.viewport.scale") == 200
    page.screenshot(path=str(screenshots / "zoom-max-v8.png"))
    for _ in range(15):
        page.keyboard.press("ArrowLeft")
    vp = page.evaluate("__frozenUI.viewport")
    assert (
        vp["scale"] == 50
        and vp["viewW"] == 792
        and vp["viewH"] == 600
        and vp["worldMarginY"] > 0
    ), vp
    for _ in range(5):
        page.keyboard.press("ArrowRight")
    assert page.evaluate("__frozenUI.viewport.scale") == 100
    page.keyboard.press("Escape")
    page.keyboard.press("F")
    page.wait_for_function(
        "!document.fullscreenElement&&__frozenUI.viewport.logicalW===640"
    )
    # Real campaign autosave: enter a tube in the original hub, then complete a controlled one-fruit room.
    if page.evaluate("__frozenUI.mode") == "pause":
        page.keyboard.press("Enter")
    assert (
        page.evaluate(
            "()=>{let c=__frozenCore;c.new_game();c.tick(0,0);c.tick(4,0);c.tick(0,0);for(let i=0;i<500&&c.get_room()<=4;i++)c.tick(i<130?1:0,1/120);return c.get_room()}"
        )
        > 4
    )
    page.evaluate(
        """()=>{let c=__frozenCore,order=[1,2,3,4,14,15,16,17,18,11,12,13,5,6,7,8,9,10,...Array.from({length:21},(_,i)=>i+19)],o=(order[c.get_room()-1]-1)*481,b=new Uint8Array(c.memory.buffer,c.level_buffer(),39*481);b.fill(34,o,o+480);b[o+250]=35;b[o+274]=21;c.restart();c.tick(0,0);c.tick(4,0);c.tick(0,0)}"""
    )
    page.wait_for_function(
        "__frozenUI.progress.reduce((a,b)=>a+b,0)===1", timeout=10000
    )
    assert page.evaluate('__frozenUI.soundHistory.includes("explosionflyer.wav")')
    assert (
        page.evaluate(
            'JSON.parse(localStorage.getItem("frozen-fruits-wasm-progress-v4")).reduce((a,b)=>a+b,0)'
        )
        == 1
    )
    page.wait_for_function(
        "__frozenCore.get_room()<=3&&__frozenCore.get_waiting()!==0", timeout=10000
    )
    pos = page.evaluate(
        "[__frozenCore.get_room(),__frozenCore.get_x(),__frozenCore.get_y()]"
    )
    page.wait_for_timeout(350)
    assert (
        page.evaluate(
            "[__frozenCore.get_room(),__frozenCore.get_x(),__frozenCore.get_y()]"
        )
        == pos
    )
    page.keyboard.press("Enter")
    assert page.evaluate("__frozenUI.mode") == "pause"
    for _ in range(4):
        page.keyboard.press("ArrowDown")
    page.keyboard.press("ArrowRight")
    assert page.evaluate("__frozenUI.viewport.scale") == 110
    snapshot = page.evaluate("window.testStorage")
    page.close()
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.on("pageerror", lambda e: errors.append(str(e)))
    load(page, snapshot)
    assert page.evaluate("__frozenUI.progress.reduce((a,b)=>a+b,0)") == 1
    assert page.evaluate("__frozenUI.selection") == 0
    assert page.evaluate("__frozenUI.viewport.scale") == 110
    # Switch to Frozen Fruits 2 and back via the menu button below Start Game.
    page.keyboard.press("ArrowDown")
    assert page.evaluate("__frozenUI.selection") == 1
    page.keyboard.press("Enter")
    assert page.evaluate("__frozenUI.game") == 2
    assert page.evaluate("__frozenUI.selection") == 0
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    assert page.evaluate("__frozenUI.game") == 1
    assert page.evaluate("__frozenUI.selection") == 0
    # Manual save export via Manage Saves submenu, exact format. Then import a second fixture and reload from the slot.
    page.keyboard.press("ArrowDown")
    page.keyboard.press("ArrowDown")
    assert page.evaluate("__frozenUI.selection") == 2
    page.keyboard.press("Enter")
    assert page.evaluate("__frozenUI.mode") == "saves"
    assert page.evaluate("__frozenUI.selection") == 0
    page.keyboard.press("ArrowDown")
    assert page.evaluate("__frozenUI.selection") == 1
    page.evaluate(
        """()=>{let orig=URL.createObjectURL;URL.createObjectURL=function(b){b.arrayBuffer().then(a=>window.testExport=[...new Uint8Array(a)]);return orig.call(URL,b)};HTMLAnchorElement.prototype.click=function(){window.testFilename=this.download}}"""
    )
    page.keyboard.press("Enter")
    page.wait_for_function("window.testExport?.length===175")
    save = bytes(page.evaluate("window.testExport"))
    assert page.evaluate("window.testFilename") == "savegame.dat"
    assert save[:70].count(0) == 1 and save[140:144] == b"FFW1"
    page.keyboard.press("Escape")
    assert page.evaluate("__frozenUI.mode") == "main"
    assert page.evaluate("__frozenUI.selection") == 2
    page.keyboard.press("Enter")
    assert page.evaluate("__frozenUI.mode") == "saves"
    # Multi-slot OG save opens the fancy import modal (slots, numbered stars, game toggle, merge).
    fixture = bytearray(b"\x01" * 175)
    fixture[0] = 0
    fixture[34] = 0
    fixture[70] = 0
    fixture[71] = 0
    page.on("dialog", lambda dialog: dialog.accept())
    page.locator("#save-import").set_input_files(
        {
            "name": "savegame.dat",
            "mimeType": "application/octet-stream",
            "buffer": bytes(fixture),
        }
    )
    page.wait_for_function("__frozenUI.saveModalOpen===true")
    assert page.locator("#save-slots-list .save-slot-btn").count() == 5
    assert page.locator("#save-slots-list .save-slot-btn .save-star").count() == 175
    assert page.locator("#save-slots-list #save-merge-btn").count() == 1
    assert page.locator("#save-game-1").get_attribute("aria-checked") == "true"
    # Toggle to FF2 via keyboard, press Enter to move to slot selection, then click Merge All Slots (3 stars in FF2).
    page.keyboard.press("ArrowUp")
    page.keyboard.press("ArrowRight")
    assert page.locator("#save-game-2").get_attribute("aria-checked") == "true"
    page.keyboard.press("Enter")
    assert page.evaluate("document.activeElement?.dataset?.slot") == "0"
    page.locator("#save-merge-btn").click()
    page.wait_for_function("__frozenUI.saveModalOpen===false")
    assert sum(page.evaluate("__frozenUI.progressByGame[2]")) == 3
    # Import the same OG save again into FF1 (default) and confirm focused Slot 1 with Enter (2 stars).
    page.locator("#save-import").set_input_files(
        {
            "name": "savegame.dat",
            "mimeType": "application/octet-stream",
            "buffer": bytes(fixture),
        }
    )
    page.wait_for_function("__frozenUI.saveModalOpen===true")
    assert page.locator("#save-game-1").get_attribute("aria-checked") == "true"
    page.keyboard.press("Enter")
    page.wait_for_function("__frozenUI.saveModalOpen===false")
    page.wait_for_function("__frozenUI.progress.reduce((a,b)=>a+b,0)===2")
    assert page.evaluate("__frozenUI.mode") == "main"
    assert page.evaluate("__frozenUI.progress[34]") == 1
    # Export WASM dual-game save, reset FF1 progress via saves submenu, then re-import WASM save.
    page.keyboard.press("ArrowDown")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    assert page.evaluate("__frozenUI.mode") == "saves"
    page.evaluate("window.testExport = null")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    page.wait_for_function("window.testExport?.length===175")
    wasm_save = bytes(page.evaluate("window.testExport"))
    assert wasm_save[:35].count(0) == 2
    assert wasm_save[35:70].count(0) == 3
    assert wasm_save[140:144] == b"FFW1"
    # Reset progress option (index 2 in saves submenu).
    page.keyboard.press("ArrowDown")
    assert page.evaluate("__frozenUI.selection") == 2
    page.keyboard.press("Enter")
    page.wait_for_function("__frozenUI.progress.reduce((a,b)=>a+b,0)===0")
    # Re-importing the WASM save restores both FF1 and FF2 without opening the OG modal.
    page.locator("#save-import").set_input_files(
        {
            "name": "savegame.dat",
            "mimeType": "application/octet-stream",
            "buffer": wasm_save,
        }
    )
    page.wait_for_function("__frozenUI.progress.reduce((a,b)=>a+b,0)===2")
    assert page.evaluate("__frozenUI.saveModalOpen") is False
    assert sum(page.evaluate("__frozenUI.progressByGame[2]")) == 3
    assert page.evaluate("__frozenUI.mode") == "main"
    assert page.evaluate("__frozenUI.progress[34]") == 1
    page.keyboard.press("Enter")
    page.wait_for_function('__frozenUI.mode==="game"')
    assert page.evaluate("__frozenCore.get_stars()") == 2
    # Practice does not alter campaign save. Death menu still works.
    page.locator("#practice").select_option("1", force=True)
    page.wait_for_function("__frozenCore.get_room()===5")
    assert page.locator("#practice").input_value() == "1"
    page.evaluate(
        """()=>{let c=__frozenCore,b=new Uint8Array(c.memory.buffer,c.level_buffer(),39*481),o=13*481;b.fill(34,o,o+480);b[o+250]=35;b[o+274]=14;b[o+100]=22;c.practice_room(1);c.tick(0,0);c.tick(4,0);c.tick(0,0)}"""
    )
    page.wait_for_function('__frozenUI.mode==="death"', timeout=10000)
    assert page.evaluate("__frozenUI.selection") == 1
    assert page.locator("#practice").input_value() == "1"
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    assert page.evaluate("__frozenCore.get_room()") == 1
    assert page.locator("#practice").input_value() == "hub1"
    assert page.evaluate("__frozenUI.progress.reduce((a,b)=>a+b,0)") == 2
    # Bank playback is tested separately with the pinned engine in slopgs_browser.py.
    assert page.locator("#sound-bank").count() == 1
    # Restore the original maps before taking screenshots of real rooms.
    page.evaluate(
        '()=>{let c=__frozenCore;new Uint8Array(c.memory.buffer,c.level_buffer(),39*481).set(FrozenAssets.bytes("levels.bin"))}'
    )
    # Screenshot real rooms with the full-width enemy and preserved spawn hose.
    page.locator("#practice").select_option("1", force=True)
    page.wait_for_function("__frozenCore.get_room()===5")
    page.screenshot(path=str(screenshots / "room1-v4.png"))
    page.locator("#practice").select_option("11", force=True)
    page.wait_for_function("__frozenCore.get_room()===15")
    assert page.locator("#practice").input_value() == "11"
    page.keyboard.press("Space")
    page.wait_for_timeout(750)
    page.screenshot(path=str(screenshots / "room11-v8.png"))
    # Native simulation in a synthetic four-brick vertical gap at 160%.
    page.locator("#practice").select_option("1", force=True)
    page.wait_for_function("__frozenCore.get_room()===5")
    page.evaluate(
        """()=>{let c=__frozenCore,b=new Uint8Array(c.memory.buffer,c.level_buffer(),39*481),o=13*481;b.fill(34,o,o+480);for(let x=0;x<24;x++){b[o+8*24+x]=7;b[o+13*24+x]=7;}b[o+10*24+12]=35;b[o+2*24+3]=22;c.practice_room(1)}"""
    )
    page.wait_for_timeout(100)
    page.keyboard.press("p")
    assert page.evaluate("__frozenUI.mode") == "pause"
    assert page.evaluate("__frozenUI.hitRows.some(r=>r.index===2)")
    for _ in range(4):
        page.keyboard.press("ArrowDown")
    assert page.evaluate("__frozenUI.selection") == 4, page.evaluate(
        "__frozenUI.selection"
    )
    for _ in range((160 - page.evaluate("__frozenUI.viewport.scale")) // 10):
        page.keyboard.press("ArrowRight")
    assert page.evaluate("__frozenUI.viewport.scale") == 160
    page.keyboard.press("p")
    page.keyboard.press("Space")
    page.wait_for_function("__frozenCore.get_waiting()===0")
    result = []
    for _ in range(90):
        page.wait_for_timeout(40)
        result.append(
            page.evaluate(
                "()=>{let c=__frozenCore;for(let i=0;i<8;i++)c.tick(0,1/120);return [c.get_y(),__frozenUI.camera.y]}"
            )
        )
    ys = [q[0] for q in result[35:]]
    cams = [q[1] for q in result[35:]]
    assert max(ys) - min(ys) > 80, (min(ys), max(ys))
    assert max(cams) - min(cams) < 1, (min(cams), max(cams))
    page.keyboard.press("p")
    assert page.evaluate("__frozenUI.mode") == "pause"
    page.screenshot(path=str(screenshots / "zoom-160-pause-v8.png"))
    # Verify measured movement at the original 0/80/100 settings (not just menu labels).
    # Use the same free-fall fixture each time, so wall bounces cannot skew the result.
    page.keyboard.press("p")
    page.evaluate(
        """()=>{let c=__frozenCore,b=new Uint8Array(c.memory.buffer,c.level_buffer(),39*481),o=13*481;b.fill(34,o,o+480);b[o+3*24+12]=35;b[o+18*24+3]=22;c.practice_room(1)}"""
    )
    page.keyboard.press("p")
    assert page.evaluate("__frozenUI.mode") == "pause"
    for _ in range(3):
        page.keyboard.press("ArrowDown")
    assert page.evaluate("__frozenUI.selection") == 3
    distances = []
    for speed in [0, 80, 100]:
        current = page.evaluate("__frozenUI.speed")
        for _ in range(abs(speed - current) // 2):
            page.keyboard.press("ArrowRight" if speed > current else "ArrowLeft")
        assert page.evaluate("__frozenUI.speed") == speed
        assert abs(page.evaluate("__frozenUI.speedFactor") - 30 / (110 - speed)) < 1e-8
        page.evaluate("()=>__frozenCore.practice_room(1)")
        page.keyboard.press("p")
        page.wait_for_function("__frozenCore.get_waiting()===2")
        page.keyboard.press("Space")
        page.wait_for_function("__frozenCore.get_waiting()===0")
        y0 = page.evaluate("__frozenCore.get_y()")
        page.wait_for_timeout(600)
        y1 = page.evaluate("__frozenCore.get_y()")
        distances.append(y1 - y0)
        if speed == 80:
            page.keyboard.down("ArrowRight")
            page.keyboard.down("Numpad6")
            page.wait_for_function("__frozenCore.get_vx() > 150")
            page.keyboard.up("Numpad6")
            page.wait_for_timeout(120)
            assert page.evaluate("__frozenCore.get_vx()") > 150
            page.keyboard.up("ArrowRight")
            page.wait_for_function("__frozenCore.get_vx() === 0")
        page.keyboard.press("p")
        assert page.evaluate("__frozenUI.mode") == "pause"
        for _ in range(3):
            page.keyboard.press("ArrowDown")
    assert (
        distances[0] > 0
        and distances[1] > 2.5 * distances[0]
        and distances[2] > 2.5 * distances[1]
    ), distances
    print("Measured movement in 600 ms at speed 0/80/100:", distances, flush=True)
    assert (
        page.evaluate(
            'JSON.parse(localStorage.getItem("frozen-fruits-wasm-settings-v2")).speed'
        )
        == 100
    )
    assert not errors, errors
    print(
        "PASS: P pause/resume, responsive seamless title artwork, centered pause at 120-200%, stable 160% four-brick corridor; startup, release-press-release prompt, movement, 4:3 window, real fullscreen, 50-200% zoom, border-free 16:9 at 110%, scaled menu hit-testing, stored scale, campaign return, actual block-break playback path, autosave across recreated documents with Storage test double, original 175-byte save import/export, restore stars, death menu."
    )
    browser.close()
