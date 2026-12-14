"""Run against a production preview. Optional matched stills retain the actual GPU profile."""
import argparse
from pathlib import Path
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("url")
parser.add_argument("--chromium", default="/usr/bin/chromium")
parser.add_argument("--out", type=Path)
args = parser.parse_args()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=args.chromium, args=["--enable-unsafe-swiftshader"])
    for profile in (["balanced", "high"] if args.out else ["auto"]):
        page = browser.new_page(viewport={"width": 1366, "height": 768}, has_touch=True)
        page.set_default_timeout(240000)
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.on("console", lambda msg: errors.append(msg.text) if "Shader Error" in msg.text else None)
        page.goto(args.url + "?mode=desktop&perf=" + profile, wait_until="commit")
        page.locator("#load-town").dispatch_event("click")
        page.wait_for_function("!!window.__PTOWN_APP__", polling=300)
        assert not page.evaluate("performance.getEntriesByType('resource').some(e=>e.name.includes('waterfrontMap'))")
        actual = page.evaluate("window.__PTOWN_APP__.sceneCtx.getPerfProfile()")
        print(profile, "resolved to", actual, flush=True)
        if args.out and actual == profile:
            args.out.mkdir(exist_ok=True, parents=True)
            page.wait_for_load_state("networkidle")
            for camera in ["approach", "waterfront", "thead"]:
                for hour in [5.25, 12, 19.5, 23]:
                    page.evaluate("""async ([camera,hour]) => {
                      const {sceneCtx:ctx, env, applyTideNAVD88} = window.__PTOWN_APP__;
                      env.setLivePinned(false);
                      env.applyDateIso("2024-07-15");
                      env.applyWeather("clear");
                      env.applySun(hour);
                      applyTideNAVD88(hour < 12 ? -4.95 : 4.35);
                      ctx.setCameraPreset(camera);
                      const c = ctx.controls;
                      c.target.copy(c.tTarget);
                      c.theta = c.tTheta; c.radius = c.tRadius; c.phi = c.tPhi;
                      c.updateCamera(0);
                      for(let i=0;i<6;i++) await new Promise(requestAnimationFrame);
                    }""", [camera, hour])
                    page.screenshot(path=args.out / f"{actual}-{camera}-{hour}.jpg")
        for width, height in [(1280,720), (1366,768)]:
            page.set_viewport_size({"width": width, "height": height})
            page.evaluate("""() => {
                const app = window.__PTOWN_APP__;
                app.setDatum("NAVD88");
                app.search.selectById("309104_868191");
                app.applyTideNAVD88(9.5);
                app.pierSection.restore({bent:47, offset:0, longitudinal:false, reverse:false, proposed:true});
                app.sceneCtx.renderer.forceContextLoss();
            }""")
            page.wait_for_selector("#map-results:not(:empty)")
            assert "176 Bradford" in page.inner_text("#map-selection")
            assert page.input_value("#map-level") == "9.50"
            station = page.locator('#map-section [aria-label="Pier bent"]')
            assert station.input_value() == "47"
            station.press("ArrowRight")
            page.press("#waterfront-map canvas", "ArrowUp")
            page.tap("#zoom-in")
            page.press("#recover", "Enter")
            page.wait_for_selector("#waterfront-map", state="detached")
            assert page.evaluate("""() => {
                const app = window.__PTOWN_APP__;
                return !app.sceneCtx.renderer.getContext().isContextLost()
                    && app.search.selectedId() === '309104_868191'
                    && app.pierSection.snapshot()?.bent === 48
                    && app.pierSection.snapshot()?.proposed
                    && app.state.waterLevelNAVD88 === 9.5;
            }""")
            print("Recovered", width, height, flush=True)
        assert not errors, errors
        page.close()
    browser.close()
