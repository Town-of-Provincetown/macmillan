"""Verify a presentation, public copy and fresh-session 3D and 2D restore."""
import argparse
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright, expect


def verify(browser, url):
    options = dict(reduced_motion="reduce", viewport={"width": 960, "height": 540}, device_scale_factor=.5)
    page = browser.new_page(**options)
    page.set_default_timeout(120000)
    page.add_init_script("Object.defineProperty(navigator,'clipboard',{value:undefined})")
    page.goto(url + "?mode=desktop&perf=balanced&token=private")
    page.locator("#load-town").dispatch_event("click")
    page.wait_for_function("!!window.__PTOWN_APP__", timeout=120000)
    page.locator("#btn-views").dispatch_event("click")
    page.locator("#present").dispatch_event("click")
    expect(page.get_by_role("button", name="Exit presentation")).to_be_focused()
    page.keyboard.press("Escape")
    expect(page.locator("#presentation")).to_be_hidden()
    expect(page.locator("#btn-views")).to_be_focused()
    page.evaluate("""async () => {
      const app = window.__PTOWN_APP__;
      app.search.selectById("lm:town_hall");
      app.applyTideNAVD88(9.5);
      await app.applyRainfall(1);
      await app.applyScenarios(["ryder_dune"]);
    }""")
    page.wait_for_function("!window.__PTOWN_APP__.sceneCtx.controls.isInteracting()")
    page.locator("#btn-views").dispatch_event("click")
    page.locator("#share-view").dispatch_event("click")
    link = page.get_by_label("Public view link", exact=True).input_value()
    assert urlparse(link).path == urlparse(url).path and list(parse_qs(urlparse(link).query)) == ["view"]
    target = page.evaluate("window.__PTOWN_APP__.sceneCtx.controls.target.toArray()")
    page.close()

    fresh = browser.new_page(**options)
    fresh.set_default_timeout(120000)
    fresh.goto(link)
    fresh.wait_for_function("!!window.__PTOWN_APP__", timeout=120000)
    assert fresh.evaluate("""target => {
      const {sceneCtx,state,search} = window.__PTOWN_APP__;
      return sceneCtx.controls.target.toArray().every((v,i) => Math.abs(v-target[i]) < .01)
        && state.waterLevelNAVD88 === 9.5 && state.rainfallInHr === 1
        && state.activeScenarios.join() === "ryder_dune" && search.selectedId() === "lm:town_hall";
    }""", target)
    fresh.goto(link + "&map=2d")
    expect(fresh.locator("#map-datum")).to_have_value("MLW", timeout=60000)
    expect(fresh.locator("#map-level")).to_have_value("14.45")
    fresh.select_option("#map-datum", "NAVD88")
    expect(fresh.locator("#map-level")).to_have_value("9.50", timeout=60000)
    expect(fresh.locator("#map-project")).to_have_value("ryder_dune")
    expect(fresh.locator("#map-selection")).to_contain_text("Town Hall")
    fresh.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://localhost:4173/")
    parser.add_argument("--executable")
    args = parser.parse_args()
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path=args.executable, args=["--enable-unsafe-swiftshader"])
        verify(chromium, args.url)
        chromium.close()
    print("Presentation, copy, fresh-session 3D and 2D passed.")
