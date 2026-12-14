"""Check on-demand town data, failed analysis recovery and direct asset entry."""
import argparse
import asyncio
import re
from urllib.parse import urlsplit

from playwright.async_api import async_playwright, expect


OPTIONAL = re.compile(
    r"/data/(buildings/|roads/|canopy/|flood/|marine/|pier/infra_)"
    r"|/assets/(routing|roiExport|search|floodEngine|marineOps|pierInfra)-"
)


def assert_priority(requests, suffix):
    matches = [i for i, path in enumerate(requests) if path.endswith(suffix)]
    buildings = next(i for i, path in enumerate(requests) if path.endswith("/buildings/manifest.json"))
    assert len(matches) == 1 and matches[0] < buildings, (suffix, matches, buildings)


async def verify(page, base_url):
    requests = []
    errors = []
    page.on("request", lambda req: requests.append(urlsplit(req.url).path))
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    flood_requested = asyncio.Event()
    fail_first = asyncio.Event()
    attempts = 0

    async def intercept(route):
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            flood_requested.set()
            await fail_first.wait()
            await route.fulfill(status=503, body="Test outage")
        else:
            await route.continue_()

    await page.route("**/data/flood/manifest.json", intercept)
    await page.goto(base_url + "?mode=desktop")
    await expect(page.locator("#load-town")).to_be_visible(timeout=30000)
    await page.wait_for_load_state("networkidle", timeout=10000)
    early = [path for path in requests if OPTIONAL.search(path)]
    assert not early, f"Optional data requested before interaction: {early}"
    assert await page.evaluate("!window.__PTOWN_APP__ && !window.__PIER_BENCH__")

    # Keep the request pending until an actual drag rotates the early scene.
    await page.mouse.move(683, 384)
    await page.mouse.down()
    try:
        await asyncio.wait_for(flood_requested.wait(), timeout=90)
        await expect(page.locator("#startup [role=status]")).to_contain_text("Flood")
        await expect(page.locator("#sc-bldgs")).to_be_hidden()
        before = await page.evaluate("document.querySelector('#compass-svg').style.transform")
        await page.mouse.move(793, 384, steps=8)
        await page.wait_for_function(
            "old => document.querySelector('#compass-svg').style.transform !== old",
            arg=before, timeout=5000,
        )
    finally:
        await page.mouse.up()
        fail_first.set()

    retry = page.locator("#startup button").filter(has_text=re.compile("Flood.*Retry", re.I))
    await expect(retry).to_be_visible(timeout=15000)
    await expect(page.locator("#sc-bldgs")).to_be_hidden()
    assert not await page.evaluate("!!window.__PTOWN_APP__")
    await page.get_by_role("button", name="Simulate", exact=True).click()
    pending = page.locator("#pending-tide")
    await expect(pending).to_be_visible()
    for camera, tide in [("marina", "10"), ("thead", "15")]:
        await page.locator("#btn-views").click(timeout=5000)
        await page.locator(f'[data-cam="{camera}"]').click(timeout=5000)
        await pending.fill(tide)
    await expect(page.locator("#sc-bldgs")).to_be_hidden()
    await retry.click()
    await page.wait_for_function("!!window.__PTOWN_APP__")
    await expect(page.locator("#startup")).to_have_count(0)
    assert attempts == 2, attempts
    await expect(page.locator("body")).to_have_attribute("data-workspace", "simulate")
    state = await page.evaluate("""() => {
        const app = __PTOWN_APP__;
        return [app.sceneCtx.controls.tRadius, app.state.waterLevelNAVD88,
                app.floodEngine.getLastScorecard().floodedBuildings];
    }""")
    assert state[0] == 360 and abs(state[1] - 10.05) < 1e-6, state  # T-Head, 15 ft MLW
    assert state[2] > 0, state
    assert await page.evaluate("__PTOWN_APP__.search.selectById('road:ryder')")
    shared_url = await page.evaluate("""async () => {
        const app = __PTOWN_APP__;
        app.setDatum('NAVD88');
        app.applyTideNAVD88(9.5);
        await app.applyScenarios(['ryder_dune']);
        document.getElementById('share-view').click();
        return document.querySelector('#explore-tools input[readonly]').value;
    }""")
    assert "?view=1." in shared_url

    # The QR destination must start analysis and select its inspector without input.
    requests.clear()
    await page.goto(base_url + "?asset=elec-panel-thead")
    await page.wait_for_function("!!window.__PTOWN_APP__")
    await expect(page.locator("#inspector.open")).to_be_visible()
    assert await page.evaluate("__PTOWN_APP__.inspector.selectedId()") == "infra:elec-panel-thead"
    assert_priority(requests, "/pier/infra_points.geojson")
    assert_priority(requests, "/pier/infra_lines.geojson")

    requests.clear()
    await page.goto(shared_url)
    await page.wait_for_function("!!window.__PTOWN_APP__")
    assert_priority(requests, "/flood/manifest.json")
    for grid in ("core", "town"):
        assert sum(path.endswith(f"/scenarios/ryder_dune_{grid}.bin") for path in requests) == 1
    restored = await page.evaluate("""() => {
        const app = __PTOWN_APP__;
        const sc = app.floodEngine.getLastScorecard();
        return [app.state.waterLevelNAVD88, app.state.activeScenarios,
                sc.baselineFloodedBuildings, sc.floodedBuildings];
    }""")
    assert restored == [9.5, ["ryder_dune"], 352, 255], restored
    # A failed priority fetch must offer recovery, not an empty asset registry.
    await page.route("**/data/pier/infra_points.geojson",
                     lambda route: route.fulfill(status=503, body="Test outage"), times=1)
    await page.goto(base_url + "?asset=elec-panel-thead")
    await page.locator('#startup button[data-layer-name="Infrastructure"]').click()
    await page.wait_for_function("!!window.__PTOWN_APP__")
    assert await page.evaluate("__PTOWN_APP__.inspector.selectedId()") == "infra:elec-panel-thead"
    assert not errors, errors
    print("Idle deferral, early orbit, flood recovery, queued controls and prioritized asset and scenario links passed.")


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://localhost:4173/")
    parser.add_argument("--executable")
    args = parser.parse_args()
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(
            executable_path=args.executable, args=["--enable-unsafe-swiftshader"]
        )
        try:
            page = await browser.new_page(viewport={"width": 1366, "height": 768})
            page.set_default_timeout(90000)
            await verify(page, args.url)
        finally:
            await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
