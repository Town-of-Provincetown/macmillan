"""Local production benchmark. See docs/performance.md."""
import argparse
import json
import statistics
import time
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--url", default="http://localhost:4173/")
parser.add_argument("--out", type=Path, default=Path("benchmark.json"))
parser.add_argument("--runs", type=int, default=5)
parser.add_argument("--minutes", type=float, default=0)
parser.add_argument("--board", action="store_true")
parser.add_argument("--entry", choices=["direct", "globe"], default="direct",
                    help="Start at the pier or let the public globe introduction play")
parser.add_argument("--screens", type=Path)
parser.add_argument("--executable")
parser.add_argument("--cdp", help="Local forwarded debugging endpoint for device Chrome")
parser.add_argument("--device", default="ChromeOS hardware and power mode pending")
parser.add_argument("--build", default="unspecified")
parser.add_argument("--smoke", action="store_true")
args = parser.parse_args()
if args.runs < 1 or args.minutes < 0:
    parser.error("--runs must be positive and --minutes must be nonnegative")
profile = "board" if args.board else "desktop"
viewport = dict(width=3840, height=2160) if args.board else dict(width=1366, height=768)
base = urlsplit(args.url)
query = dict(parse_qsl(base.query))
if query.keys() & {"view", "asset", "relay", "map"}:
    parser.error("Use a base URL without a deep link or map override")
query.update(benchmark="1", entry=args.entry, mode=profile)
target = base._replace(query=urlencode(query)).geturl()
count = 1 if args.smoke else args.runs
cold_runs = []
errors = []
with sync_playwright() as p:
    browser = (p.chromium.connect_over_cdp(args.cdp) if args.cdp else
               p.chromium.launch(executable_path=args.executable, args=["--enable-unsafe-swiftshader"]))
    for index in range(count):
        # The automatic globe approach is intentionally disabled for reduced
        # motion. Keep this profile consistent even on forwarded device Chrome.
        page = browser.new_page(viewport=viewport, has_touch=True, reduced_motion="no-preference")
        # Globe imagery can fill the default 250-entry buffer before analysis.
        page.add_init_script("performance.setResourceTimingBufferSize(4096)")
        page.on("pageerror", lambda error: errors.append(str(error)))
        cdp = page.context.new_cdp_session(page)
        cdp.send("Network.enable")
        cdp.send("Network.setCacheDisabled", {"cacheDisabled": True})
        cdp.send("Network.emulateNetworkConditions", dict(
            offline=False, latency=50, downloadThroughput=1250000, uploadThroughput=1250000))
        page.goto(target, wait_until="commit")
        # Don't wait for __PTOWN_APP__ here. It's published only after analysis
        # loads, which would add optional data latency to every cold startup.
        page.wait_for_function("""entry =>
            (entry === 'direct' || document.getElementById('world-map')?.style.pointerEvents === 'none')
            && window.__PIER_BENCH__?.probe()""", arg=args.entry, timeout=180000)
        report = page.evaluate("__PIER_BENCH__.report()")
        print("Run", index + 1, report["marks"], report["gpu"], flush=True)
        marks = report["marks"]
        assert (0 < marks["firstMap"] <= marks["firstLocalFrame"] <= marks["cameraInput"]
                < marks["controllablePier"]), marks
        cold_runs.append(marks)
        if index + 1 < count:
            page.context.close()
    page.wait_for_function(
        "() => window.__PTOWN_APP__ && __PIER_BENCH__.report().marks.optionalReady",
        timeout=300000, polling=250)
    started = time.monotonic()
    releases = 0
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
                slider.dispatchEvent(new Event('change', {bubbles:true}));
            }""", tide)
            releases += 1
            page.wait_for_function("n => __PIER_BENCH__.scorecardCount() >= n", arg=releases)
        if time.monotonic()-started >= 60 * args.minutes:
            break
    result = page.evaluate("__PIER_BENCH__.report()")
    cold_runs[-1] = result["marks"]
    runs = [marks["controllablePier"] for marks in cold_runs]
    median = statistics.median(runs)
    result.update(device=args.device, chrome=browser.version, build=args.build, runs=runs,
                  coldRuns=cold_runs, entry=args.entry, smoke=args.smoke, pageErrors=errors,
                  medianColdMs=median, coldPass=median < 5000 if count >= 5 else None,
                  duration=time.monotonic()-started,
                  transferBytes=sum(row[-1] for row in result["requests"]))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, indent=2) + "\n")
    page.context.close()
    assert not errors, errors
    assert result["route"]["frames"] and result["marks"]["optionalReady"]
    assert len(result["scorecardMs"]) == releases, result["scorecardMs"]
    assert result["board"] == args.board
