"""Check the world arrival and fallback using the production preview."""
import argparse
from playwright.sync_api import sync_playwright, expect

parser = argparse.ArgumentParser()
parser.add_argument("--url", default="http://localhost:4173/")
parser.add_argument("--executable")
args = parser.parse_args()

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=args.executable, args=["--disable-webgl"])
    page = browser.new_page(viewport={"width": 1366, "height": 768})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(args.url)
    world = page.locator("#world-map")
    expect(world.locator("#world-go")).to_have_text("Pause")
    page.click("#world-start")
    expect(world.locator("h2")).to_have_text("World")
    expect(world.locator(".site strong")).to_have_text("Provincetown")
    page.set_viewport_size({"width": 390, "height": 844})
    world.locator("input").fill("1000")
    expect(world.locator(".site strong")).to_have_text("MacMillan Pier")
    page.click("#world-skip")
    expect(world).to_have_count(0)
    page.click("#world-2d")
    expect(world).to_be_visible()
    page.keyboard.press("Escape")
    expect(world).to_have_count(0)
    page.goto(args.url + "?map=2d")
    expect(page.locator("#world-2d")).to_be_enabled()
    expect(world).to_have_count(0)
    page.emulate_media(reduced_motion="reduce")
    page.goto(args.url)
    expect(page.locator("#world-2d")).to_be_enabled()
    expect(world).to_have_count(0)
    page.click("#world-2d")
    page.click("#world-go")
    expect(page.locator("#map-selection")).to_contain_text("MacMillan Pier")
    assert not errors, errors
    browser.close()
    print("World arrival, mobile zoom, 2D return and reduced motion passed.")
