"""Exercise the production cutaway controls offline with a stub scene and real pier data."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
fixture = json.loads((root / "public/data/pier/macmillan_pier.json").read_text())
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as browser_api:
    bundle = Path(tmp) / "section.js"
    subprocess.run([
        "node_modules/.bin/esbuild", "src/ui/section.ts", "--bundle",
        "--global-name=sectionApi", "--outfile=" + str(bundle),
    ], cwd=root, check=True)
    browser = browser_api.chromium.launch(
        executable_path=os.getenv("CHROME_BIN") or shutil.which("chromium")
    )
    page = browser.new_page(viewport={"width": 1280, "height": 720}, reduced_motion="reduce", has_touch=True)
    page.set_content('<div id="inspect-tools" style="width:360px"></div>')
    page.add_style_tag(path=bundle.with_suffix(".css"))
    page.add_script_tag(path=bundle)
    page.evaluate("""data => {
        const groups = {modernization:{visible:false}};
        window.scene = {
            renderer:{clippingPlanes:[]}, raycaster:{firstHitOnly:true},
            layers:{getLayer:id=>groups[id], setVisible:(id,v)=>groups[id].visible=v},
            controls:{target:{copy(p){this.x=p.x}}, tTarget:{copy(p){this.x=p.x}}}
        };
        window.created = 0;
        window.state = {waterLevelNAVD88:0,datum:"MLW"};
        window.controller = sectionApi.initSection(scene,data,
            {state,pier:{ensureProposal(){created++}}},
            {getAssets:()=>[]}, {registerHandler(){}});
    }""", fixture)
    page.locator("summary").tap()
    page.wait_for_function("scene.renderer.clippingPlanes.length === 1")
    page.get_by_role("button", name="Approach").tap()
    slider = page.get_by_label("Pier bent")
    slider.press("ArrowRight")
    assert slider.input_value() == "15"
    page.get_by_role("button", name="T-Head").tap()
    assert page.evaluate("created") == 0
    pose = page.evaluate("JSON.stringify(scene.controls)")
    page.get_by_role("button", name="Proposed").tap()
    assert page.evaluate("JSON.stringify(scene.controls)") == pose
    assert page.locator(".footprints rect").count() == 1
    saved = page.evaluate("controller.snapshot()")
    assert saved["bent"] == 65 and saved["proposed"]
    graph = page.locator("svg g").first.inner_html()
    page.evaluate("state.waterLevelNAVD88=1; controller.update()")
    assert "Water 5.95" in page.locator("output").inner_text()
    assert page.locator("svg g").first.inner_html() == graph
    page.get_by_role("button", name="Close section").tap()
    page.wait_for_function("scene.renderer.clippingPlanes.length === 0")
    assert page.evaluate("scene.raycaster.firstHitOnly && !scene.layers.getLayer('modernization').visible")
    page.evaluate("s => controller.restore(s)", saved)
    page.wait_for_function("scene.renderer.clippingPlanes.length === 1")
    assert page.evaluate("controller.snapshot()") == saved
    timings = page.evaluate("""s => Array.from({length:70},(_,i)=>{
        const start=performance.now();
        controller.restore({...s,bent:i+1});
        return performance.now()-start;
    })""", saved)
    print(f"70 synchronous section restores, JS and SVG only, p95 {sorted(timings)[66]:.1f} ms, max {max(timings):.1f} ms")
    browser.close()
