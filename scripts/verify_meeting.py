"""Run with Python Playwright against a fresh production build on localhost."""
import argparse
import json
from time import perf_counter
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("url", help="Site URL ending in /")
parser.add_argument("--chromium", default="/usr/bin/chromium")
parser.add_argument("--screenshot")
args = parser.parse_args()
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=args.chromium, args=["--enable-unsafe-swiftshader"])
    ctx = browser.new_context(viewport={"width": 1280, "height": 720}, has_touch=True)
    page = ctx.new_page()
    page.set_default_timeout(90000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    # Only this page lacks WebGL. Reopen the same pack in both rendering modes.
    page.add_init_script("""{
      performance.setResourceTimingBufferSize(2000);
      const context = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, ...args) {
        return type.includes("webgl") ? null : context.call(this, type, ...args);
      };
    }""")
    page.goto(args.url)
    page.wait_for_selector("#map-results:not(:empty)")
    page.locator("#ryder-map").tap()
    page.locator("#map-nine").tap()
    page.select_option("#map-project", "ryder_dune")
    assert "352 → 255" in page.inner_text("#map-results"), page.inner_text("#map-results")
    page.fill("#waterfront-map input[type=search]", "176 Bradford")
    page.press("#waterfront-map input[type=search]", "Enter")
    assert "Ground" in page.inner_text("#map-selection")
    page.click("#recover")
    page.wait_for_selector(".meeting-error:not(:empty)")
    page.click("#map-share")
    link = page.input_value("#waterfront-map .link")
    assert "?view=" in link
    assert page.evaluate("performance.getEntriesByType('resource').every(e => !e.name.endsWith('/meeting.json'))")
    page.click("#meeting-pack summary")
    page.wait_for_selector("#meeting-pack .install:enabled")
    page.click("#meeting-pack .install")
    page.wait_for_function("document.querySelector('#meeting-pack .saved').textContent.includes('Ready')")
    data = page.evaluate("""async () => {
      const pack = await (await caches.match(new URL('meeting-active',location.href))).json()
      return {bytes:pack.bytes, version:pack.version, files:pack.files.length,
        transfer:performance.getEntriesByType('resource').reduce((a,e)=>a+e.transferSize,0),
        footprint:(await navigator.storage.estimate()).usage}
    }""")
    # Emulate a deployment with changed HTML and a newly hashed manifest.
    page.click("#meeting-pack summary")
    version = page.evaluate("""async () => {
      const original = window.fetch;
      const hash = async str => Array.from(new Uint8Array(await crypto.subtle.digest(
        'SHA-256', new TextEncoder().encode(str))), n=>n.toString(16).padStart(2,'0')).join('');
      const manifest = await (await original('meeting.json')).json();
      const html = await (await original('index.html')).text() + '<!--updated-->';
      const entry = manifest.files.find(f=>f.path==='index.html');
      manifest.bytes -= entry.bytes;
      entry.bytes = new TextEncoder().encode(html).length;
      manifest.bytes += entry.bytes;
      entry.sha256 = await hash(html);
      manifest.version = (await hash(JSON.stringify(manifest.files))).slice(0,12);
      window.fetch = (url, opts) => String(url).endsWith('/meeting.json')
        ? Promise.resolve(Response.json(manifest)) : String(url).endsWith('/index.html')
        ? Promise.resolve(new Response(html, {headers:{'Content-Type':'text/html'}})) : original(url, opts);
      return manifest.version;
    }""")
    assert version != data["version"]
    page.click("#meeting-pack summary")
    page.wait_for_function("document.querySelector('#meeting-pack [role=status]').textContent.includes('Update available')")
    page.click("#meeting-pack .install")
    page.wait_for_function("v => document.querySelector('#meeting-pack .saved').textContent.includes(v)", arg=version)
    # A refresh must never partially replace the saved version.
    page.click("#meeting-pack .install")
    page.evaluate("document.querySelector('#meeting-pack .install').click()")
    page.wait_for_selector("#meeting-pack .remove:enabled")
    assert version in page.inner_text("#meeting-pack .saved")
    page.evaluate("""() => {
      const original = window.fetch;
      window.fetch = (url, options) => String(url).endsWith('macmillan_pier.json')
        ? Promise.resolve(new Response('', {status:404})) : original(url,options)
    }""")
    page.click("#meeting-pack .install")
    page.wait_for_function("document.querySelector('#meeting-pack [role=status]').textContent.includes('Unavailable file')")
    assert version in page.inner_text("#meeting-pack .saved")
    page.evaluate("navigator.storage.estimate = async () => ({quota:1,usage:1})")
    page.click("#meeting-pack .install")
    page.wait_for_function("document.querySelector('#meeting-pack [role=status]').textContent.includes('Insufficient')")
    assert version in page.inner_text("#meeting-pack .saved")
    page.close()
    ctx.set_offline(True)
    page = ctx.new_page()
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.set_default_timeout(90000)
    page.set_viewport_size({"width":1366,"height":768})
    page.emulate_media(reduced_motion="reduce")
    start = perf_counter()
    page.goto(args.url)
    page.wait_for_function("document.querySelector('#earth-status')?.textContent.includes('Offline')")
    page.click("#earth-pier")
    page.wait_for_selector("#local-pier")
    data["offline_globe_to_pier_ms"] = round((perf_counter()-start)*1000)
    page.close()
    page = ctx.new_page()
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.set_default_timeout(120000)
    page.set_viewport_size({"width":1366,"height":768})
    start = perf_counter()
    page.goto(link)
    page.wait_for_function("!!window.__PTOWN_APP__")
    data["offline_3d_ms"] = round((perf_counter()-start)*1000)
    assert page.evaluate("""() => {
      const app = __PTOWN_APP__, sc = app.floodEngine.getLastScorecard();
      return app.state.waterLevelNAVD88 === 9.5 && app.state.activeScenarios.includes('ryder_dune') &&
        sc.baselineFloodedBuildings === 352 && sc.floodedBuildings === 255;
    }""")
    assert page.evaluate("document.documentElement.nextSibling?.nodeValue === 'updated'")
    page.close()
    page = ctx.new_page()
    page.on("pageerror", lambda err: errors.append(str(err)))
    start = perf_counter()
    page.goto(link + "&map=2d")
    page.wait_for_selector("#map-results:not(:empty)")
    data["offline_2d_ms"] = round((perf_counter()-start)*1000)
    assert "Ground" in page.inner_text("#map-selection")
    assert "352 → 255" in page.inner_text("#map-results")
    page.click("#ryder-map")
    if args.screenshot:
        page.screenshot(path=args.screenshot)
    ctx.set_offline(False)
    page.click("#meeting-pack summary")
    page.wait_for_selector("#meeting-pack .install:enabled")
    page.click("#meeting-pack summary")
    page.evaluate("""async () => {
      const pack = await (await caches.match(new URL('meeting-active',location.href))).json()
      await (await caches.open(pack.name)).put(new URL('index.html',location.href), new Response("stale"))
    }""")
    page.click("#meeting-pack summary")
    page.wait_for_function("document.querySelector('#meeting-pack .saved').textContent.includes('Incomplete')")
    page.click("#meeting-pack .remove")
    page.wait_for_function("document.querySelector('#meeting-pack .saved').textContent.includes('No saved')")
    assert not errors, errors
    print(json.dumps(data))
    browser.close()
