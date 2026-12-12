"""Check globe navigation and the 3D handoff without external tile servers."""
import argparse
from playwright.sync_api import sync_playwright, expect

parser = argparse.ArgumentParser()
parser.add_argument("--url", default="http://localhost:4173/")
parser.add_argument("--executable")
args = parser.parse_args()
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=args.executable, args=["--enable-unsafe-swiftshader"])
    page = browser.new_page(viewport={"width": 960, "height": 640}, reduced_motion="reduce")
    page.set_default_timeout(120000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.route("https://**/*", lambda route: route.abort())
    page.goto(args.url)
    light = page.locator("#town-light")
    expect(light).to_be_visible(timeout=30000)
    expect(page.locator("#tour, #start-tour")).to_have_count(0)
    original = light.bounding_box()
    page.mouse.move(480,320)
    page.mouse.down()
    page.mouse.move(620,320,steps=6)
    page.mouse.up()
    page.wait_for_function("x => document.querySelector('#town-light').getBoundingClientRect().x > x+30",arg=original["x"])
    page.click("#earth-home")
    page.wait_for_function("x => Math.abs(document.querySelector('#town-light').getBoundingClientRect().x-x)<2",arg=original["x"])
    # The light should not intercept wheel or drag gestures on the globe.
    page.mouse.click(original["x"]+22,original["y"]+22)
    expect(light).to_have_text("MacMillan Pier",timeout=15000)
    for _ in range(3):
        page.click("#earth-in")
    page.wait_for_function("window.__PTOWN_APP__")
    assert 8000 < page.evaluate("__PTOWN_APP__.sceneCtx.controls.radius") < 10000
    expect(page.locator("#labels-layer")).to_be_hidden()
    page.mouse.move(480,320)
    page.mouse.wheel(0,1200)
    page.wait_for_selector("#town-light")
    page.click("#earth-pier")
    page.wait_for_selector("#local-tools")
    page.click("#local-tilt")
    page.wait_for_function("window.__PTOWN_APP__.sceneCtx.controls.tPhi < .1")
    page.click("#local-tools")
    page.wait_for_selector("#btn-views")

    # Interrupt the flight after the marker moves but before it reaches the center.
    page.emulate_media(reduced_motion="no-preference")
    page.reload()
    expect(light).to_be_visible(timeout=30000)
    start = light.bounding_box()["x"]
    page.click("#earth-pier")
    page.wait_for_function("""start => {
        const marker = document.querySelector('#town-light');
        if (!marker) throw Error('The pier button skipped the flight');
        const rect = marker.getBoundingClientRect();
        return rect.x > start + 4 && rect.x + rect.width / 2 < innerWidth / 2 - 4;
    }""", arg=start, timeout=15000)
    page.click("#earth-home")
    page.wait_for_function("""start =>
        Math.abs(document.querySelector('#town-light').getBoundingClientRect().x - start) < 2
    """, arg=start, timeout=15000)

    # Keep the globe in view until the local scene can draw its first frame.
    cover = page.locator("#world-handoff")
    pending = []
    page.route("**/data/pier/macmillan_pier.json", lambda route: pending.append(route), times=1)
    with page.expect_request("**/data/pier/macmillan_pier.json"):
        page.click("#earth-pier")
    expect(cover).to_be_visible(timeout=30000)
    pending.pop().continue_()
    page.wait_for_function("""() => {
        const orbit = window.__PTOWN_APP__?.sceneCtx.controls;
        return orbit && Math.abs(orbit.radius - 1120) < 1 && Math.abs(orbit.phi - 1.02) < .01;
    }""")
    expect(cover).to_have_count(0)
    expect(page.locator("#local-tilt")).to_have_text("2D")
    assert not errors, errors
    browser.close()
    print("Globe drag, recenter, local zoom, reverse zoom, pier flight, interruption, handoff and tools passed.")
