"""Measure five preset orbits and save matched, stationary 1366 × 768 captures."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--url", default="http://127.0.0.1:4173/")
parser.add_argument("--executable")
parser.add_argument("--build", required=True)
parser.add_argument("--out", type=Path, required=True)
args = parser.parse_args()
args.out.mkdir(exist_ok=True, parents=True)

# Drive the normal render loop. Freeze the exact preset only for the still.
sample = """async name => {
    const app = window.__PTOWN_APP__;
    const ctx = app.sceneCtx;
    const c = ctx.controls;
    const tick = () => new Promise(resolve => requestAnimationFrame(resolve));
    ctx.setCameraPreset(name);
    c.target.copy(c.tTarget);
    c.radius = c.tRadius;
    c.phi = c.tPhi;
    const center = c.tTheta;
    c.theta = center;
    c.updateCamera(0);
    for (let i=0; i<60; i++) await tick();
    const bench = window.__PIER_BENCH__;
    bench.begin(name);
    for (let i=0; i<120; i++) {
        c.theta = c.tTheta = center + 0.10*Math.sin(2*Math.PI*i/120);
        await tick();
    }
    bench.begin('startup');
    c.theta = c.tTheta = center;
    for (let i=0; i<12; i++) await tick();
    const leg = bench.report().legs[name];
    if (leg.frames < 100) throw Error('Insufficient rendered frames at '+name);
    return {...leg, radius:c.radius, target:c.target.toArray(), theta:c.theta, phi:c.phi,
            detail:app.getLodMetrics(), profile:ctx.getPerfProfile(),
            renderRatio:ctx.renderer.getPixelRatio()};
}"""

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=args.executable, args=["--enable-unsafe-swiftshader"])
    page = browser.new_page(viewport={"width": 1366, "height": 768}, device_scale_factor=1)
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(args.url + "?benchmark=1&mode=desktop&perf=balanced&lod=progressive")
    page.click("#load-town")
    page.wait_for_function("!!window.__PTOWN_APP__", timeout=120000)
    page.wait_for_load_state("networkidle")
    page.mouse.move(1, 1)
    views = {}
    for name in ["overview", "thead", "marina", "waterfront", "townOverview"]:
        views[name] = v = page.evaluate(sample, name)
        print(name, v["calls"], v["triangles"], round(v["p95"], 2), v["frames"], flush=True)
        page.screenshot(path=args.out / (name + ".jpg"), quality=92)
    report = page.evaluate("__PIER_BENCH__.report()")
    assert not errors and not report["resets"], (errors, report["resets"])
    result = dict(build=args.build, chrome=browser.version, views=views,
                  **{key:report[key] for key in ("gpu","software","viewport","dpr","resets")})
    (args.out / "views.json").write_text(json.dumps(result, indent=2) + "\n")
    browser.close()
