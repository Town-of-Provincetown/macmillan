"""Exercise the integrated public demo in a clean browser with no relay."""
import argparse
import json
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
    page = browser.new_page(viewport=dict(width=1366, height=768), has_touch=True)
    page.set_default_timeout(180000)
    errors = []
    page.on("pageerror", lambda exc: (errors.append(str(exc)), print("Error",exc,flush=True)))
    page.on("console",lambda msg: print(msg.text[:500],flush=True) if msg.type == "error" else None)
    cdp = page.context.new_cdp_session(page)
    cdp.send("Network.enable")
    cdp.send("Network.setCacheDisabled", {"cacheDisabled":True})
    cdp.send("Network.emulateNetworkConditions",dict(offline=False,latency=50,
             downloadThroughput=1250000,uploadThroughput=1250000))
    page.on("requestfailed",lambda r: print("Request failed",r.url,r.failure,flush=True))
    page.add_init_script("""document.addEventListener("DOMContentLoaded",() => {
      let status;
      const observer = new MutationObserver(() => {
        const next = document.getElementById("startup")?.textContent;
        if(next !== status) { status = next; console.debug("Startup",next); }
        if(!next) observer.disconnect();
      });
      observer.observe(document.body, {subtree:true,childList:true});
    })""")
    page.on("console",lambda msg: print(msg.text,flush=True) if msg.text.startswith("Startup") else None)
    page.goto(args.url + "?mode=desktop", wait_until="commit")
    page.click("#load-town")
    page.wait_for_function("!!window.__PTOWN_APP__")
    assert page.evaluate("typeof window.__PIER_BENCH__ === 'undefined'"), "Benchmark must be opt-in"
    page.goto(args.url+"?benchmark=1&mode=desktop",wait_until="commit")
    page.wait_for_function("() => window.__PIER_BENCH__?.probe() || document.querySelector('.meeting-error')")
    page.wait_for_function("window.__PTOWN_APP__ || document.querySelector('.meeting-error')", polling=300)
    assert page.evaluate("!!window.__PTOWN_APP__"), "3D unavailable"
    metrics = page.evaluate("__PIER_BENCH__.report()")
    print("Startup",metrics["marks"],metrics["gpu"],flush=True)
    (args.output/"startup.json").write_text(json.dumps(metrics,indent=2))
    assert not any("/data/replay/" in row[0] for row in metrics["requests"])
    page.screenshot(path=args.output/"pier.jpg",quality=75)
    result = page.evaluate("""async () => {
      const app = __PTOWN_APP__;
      for (const key of ["vessels","vesselTraffic"]) {
        if (app.sceneCtx.layers.getLayer(key) || document.querySelector('[data-layer="'+key+'"]'))
          throw Error("Unexpected vessel layer "+key);
      }
      for (const key of ["ferry","moorings","navAids"]) {
        if (!app.sceneCtx.layers.getLayer(key)?.children.length) throw Error("Missing infrastructure "+key);
      }
      if (!app.search.selectById('road:ryder')) throw Error("Ryder missing");
      document.querySelector('[data-workspace=simulate]').click();
      app.setDatum("NAVD88");
      const scores = [];
      for (const tide of [9.5,13.5,14,9.5]) {
        app.applyTideNAVD88(tide);
        await app.applyScenarios(['ryder_dune']);
        const sc = app.floodEngine.getLastScorecard();
        scores.push([sc.baselineFloodedBuildings,sc.floodedBuildings,
                     sc.baselineExposedValUsd,sc.exposedValUsd]);
      }
      const alerts = app.infraAlerts;
      if (alerts.getFeedStatus().isLive) throw Error("Expected local simulation");
      alerts.triggerScenario('ice_machine_fault');
      if (!alerts.getSummary().alarmCount) throw Error("Simulated alarm missing");
      alerts.triggerScenario('reset_all');
      return scores;
    }""")
    print("Ryder",result,flush=True)
    assert result[0] == [352,255,878131780,618294780]
    assert [s[:2] for s in result[1:]] == [[1051,859],[1080,1080],[352,255]]
    page.screenshot(path=args.output/"ryder.jpg",quality=75)
    link = page.evaluate("""() => {
      document.getElementById('share-view').click();
      return document.querySelector('#explore-tools input[readonly]').value;
    }""")
    assert "?view=1." in link
    page.goto(link+"&map=2d")
    page.wait_for_function("document.querySelector('#map-results')?.textContent.includes('255')")
    print("2D", page.locator("#map-results").text_content(),flush=True)
    page.screenshot(path=args.output/"map.jpg",quality=75)
    assert not errors, errors
    browser.close()
