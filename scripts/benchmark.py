"""Local production benchmark. See docs/performance.md."""
import argparse
import json
import statistics
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--url", default="http://localhost:4173/")
parser.add_argument("--out", type=Path, default=Path("benchmark.json"))
parser.add_argument("--runs", type=int, default=5)
parser.add_argument("--minutes", type=float, default=0)
parser.add_argument("--board", action="store_true")
parser.add_argument("--screens", type=Path)
parser.add_argument("--executable")
parser.add_argument("--cdp", help="Local forwarded debugging endpoint for device Chrome")
parser.add_argument("--device", default="ChromeOS hardware and power mode pending")
parser.add_argument("--build", default="unspecified")
parser.add_argument("--smoke", action="store_true")
args = parser.parse_args()
profile = "board" if args.board else "desktop"
viewport = dict(width=3840, height=2160) if args.board else dict(width=1366, height=768)
runs = []
with sync_playwright() as p:
    browser = (p.chromium.connect_over_cdp(args.cdp) if args.cdp else
               p.chromium.launch(executable_path=args.executable, args=["--enable-unsafe-swiftshader"]))
    for index in range(1 if args.smoke else args.runs):
        page = browser.new_page(viewport=viewport, has_touch=True)
        page.on("pageerror", lambda error: print("Page error", error, flush=True))
        cdp = page.context.new_cdp_session(page)
        cdp.send("Network.enable")
        cdp.send("Network.setCacheDisabled", {"cacheDisabled": True})
        cdp.send("Network.emulateNetworkConditions", dict(
            offline=False, latency=50, downloadThroughput=1250000, uploadThroughput=1250000))
        page.goto(args.url + "?benchmark=1&mode=" + profile, wait_until="commit")
        page.wait_for_function("window.__PTOWN_APP__ && window.__PIER_BENCH__?.report().marks.firstMap", timeout=180000, polling=250)
        report = page.evaluate("__PIER_BENCH__.report()")
        print("Run", index + 1, report["marks"], report["gpu"], flush=True)
        runs.append(report["marks"]["controllablePier"])
        if index + 1 < args.runs and not args.smoke:
            page.context.close()
    started = time.monotonic()
    while True:
        for camera in ["overview", "thead", "marina", "waterfront", "townOverview", "waterfront"]:
            page.evaluate("""name => {
              __PIER_BENCH__.begin(name);
              __PTOWN_APP__.sceneCtx.setCameraPreset(name);
            }""", camera)
            page.wait_for_timeout(300 if args.smoke else 2400)
            if args.screens:
                args.screens.mkdir(exist_ok=True, parents=True)
                page.screenshot(path=args.screens / (camera + ".jpg"), quality=80)
        for tide in [10, 12, 14, 16, 13, 9.3]:
            page.evaluate("""value => {
                __PIER_BENCH__.begin('tide');
                const slider = document.getElementById('tide-slider');
                slider.value = value;
                slider.dispatchEvent(new Event('input', {bubbles:true}));
            }""", tide)
            page.wait_for_timeout(300)
        if time.monotonic()-started >= 60 * args.minutes:
            break
    result = page.evaluate("__PIER_BENCH__.report()")
    median = statistics.median(runs)
    result.update(device=args.device, chrome=browser.version, build=args.build, runs=runs,
                  medianColdMs=median, coldPass=median < 5000, duration=time.monotonic()-started,
                  transferBytes=sum(row[-1] for row in result["requests"]))
    args.out.write_text(json.dumps(result, indent=2) + "\n")
    assert result["route"]["frames"] and result["scorecardMs"] and result["marks"]["optionalReady"]
    assert result["board"] == args.board
    page.context.close()
