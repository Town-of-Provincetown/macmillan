"""Check the production workspace on touch, keyboard and Board with local fixtures."""
import argparse
from pathlib import Path
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--url", default="http://localhost:4173/")
parser.add_argument("--executable")
parser.add_argument("--output", type=Path, default=Path("dist/evidence"))
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=args.executable, args=["--enable-unsafe-swiftshader"])
    page = browser.new_page(viewport=dict(width=1280, height=720), has_touch=True, reduced_motion="reduce")
    page.set_default_timeout(60000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.route("https://**/*", lambda route: route.abort() if not route.request.url.startswith(args.url)
               else route.continue_())
    page.goto(args.url + "?mode=desktop")
    page.locator("#load-town").dispatch_event("click")
    page.wait_for_function("!!window.__PTOWN_APP__", timeout=240000)
    print("Town ready", flush=True)
    page.focus("button[data-workspace=inspect]")
    page.keyboard.press("Enter")
    page.wait_for_selector("[data-tab-btn=layers]:focus")
    page.keyboard.press("ArrowRight")
    page.wait_for_selector("[data-tab-btn=tools]:focus")
    print("Keyboard navigation passed", flush=True)
    for control in ["btn-measure", "btn-export-roi", "btn-infra-export-pts", "btn-infra-export-lines"]:
        assert page.locator("#"+control).is_visible(), control
    page.evaluate("""() => {
        const app = __PTOWN_APP__;
        if (app.infraAlerts.getFeedStatus().isLive) throw Error("Expected local alerts");
        app.infraAlerts.triggerScenario("ice_machine_fault");
        app.boardMode.setAnnotateMode(true);
    }""")
    page.wait_for_selector("body.has-alerts #pier-alerts-hud")
    assert page.inner_text("#ah-feed-pill") == "SIM"
    print("Simulated alert passed", flush=True)
    page.evaluate("""() => {
        __PTOWN_APP__.boardMode.setAnnotateMode(false);
        __PTOWN_APP__.infraAlerts.triggerScenario("reset_all");
    }""")
    page.tap("button[data-workspace=simulate]")
    page.wait_for_selector("#tide-slider")
    assert not page.locator("#pier-alerts-hud").is_visible()
    for board in [False, True]:
        if board:
            page.tap("#btn-board-mode")
            page.wait_for_selector("body.board-mode #board-nav-dock")
        for width, height in [(1280, 720), (640, 360), (390, 840)]:
            page.set_viewport_size(dict(width=width, height=height))
            page.wait_for_function("""() => {
                const rect = id => document.getElementById(id).getBoundingClientRect();
                const drawer = rect('drawer'), dock = rect('board-nav-dock'), score = rect('impact-scorecard');
                const inside = r => r.left >= 0 && r.right <= innerWidth + 1 &&
                  r.top >= 0 && r.bottom <= innerHeight + 1 && r.height > 0 && r.width > 100;
                return inside(drawer) && inside(score) && (!dock.width ||
                  (inside(dock) && dock.top >= Math.max(drawer.bottom,score.bottom))) &&
                  (drawer.right <= score.left || drawer.bottom <= score.top);
            }""", timeout=30000)
            name = ("board" if board else "desktop") + f"-{width}"
            print(name, "passed", flush=True)
            if width != 390:
                page.screenshot(path=args.output/(name+".jpg"), quality=80)
        page.set_viewport_size(dict(width=1280, height=720))
    assert not errors, errors
    browser.close()
