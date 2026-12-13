"""Globe-to-town continuous zoom benchmark (#49 / #53). See docs/performance.md."""
import argparse
import functools
import http.server
import json
import mimetypes
import socketserver
import statistics
import subprocess
import threading
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("application/geo+json", ".geojson")
mimetypes.add_type("application/octet-stream", ".bin")


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


class ReusableTCPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def start_static_server(dist_dir: Path, port: int):
    handler = functools.partial(QuietHandler, directory=str(dist_dir))
    httpd = ReusableTCPServer(("127.0.0.1", port), handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd


def resolve_build(arg_build: str, repo_dir: Path) -> str:
    if arg_build and arg_build != "unspecified":
        return arg_build
    try:
        out = subprocess.check_output(
            ["git", "rev-parse", "HEAD"], cwd=repo_dir, text=True
        ).strip()
        return out or "unspecified"
    except Exception:
        return "unspecified"


def median_or_none(values):
    clean = [v for v in values if v is not None]
    return statistics.median(clean) if clean else None


def max_drift(report: dict):
    drifts = [
        entry["driftPx"]
        for entry in report.get("alignment", {}).values()
        if entry.get("driftPx") is not None
    ]
    return max(drifts) if drifts else None


def verify_normal_visit_zero_telemetry(browser, base_url: str, abort_external: bool):
    context = browser.new_context(
        viewport={"width": 1366, "height": 768}, device_scale_factor=1, has_touch=True
    )
    page = context.new_page()
    page.set_default_timeout(60000)
    if abort_external:
        page.route("https://**/*", lambda route: route.abort())
    page.goto(base_url, wait_until="domcontentloaded")
    page.wait_for_selector("#world-map, #earth-pier", timeout=30000)
    page.wait_for_timeout(400)
    has_bench = page.evaluate(
        "() => window.__WORLD_BENCH__ !== undefined || window.__PIER_BENCH__ !== undefined"
    )
    assert not has_bench, "Normal visit must collect zero benchmark telemetry"
    context.close()


def run_world_route(
    context,
    base_url: str,
    lod_mode: str,
    throttled: bool,
    disable_cache: bool,
    abort_external: bool,
    smoke: bool,
    screens_dir: Path | None = None,
) -> dict:
    page = context.new_page()
    page.set_default_timeout(180000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    if abort_external:
        page.route("https://**/*", lambda route: route.abort())

    if throttled or disable_cache:
        cdp = context.new_cdp_session(page)
        cdp.send("Network.enable")
        if disable_cache:
            cdp.send("Network.setCacheDisabled", {"cacheDisabled": True})
        if throttled:
            cdp.send(
                "Network.emulateNetworkConditions",
                {
                    "offline": False,
                    "latency": 50,
                    "downloadThroughput": 1250000,
                    "uploadThroughput": 1250000,
                },
            )

    params = ["worldBenchmark=1", f"lod={lod_mode}"]
    target_url = f"{base_url}?{'&'.join(params)}"

    page.goto(target_url, wait_until="commit")
    page.wait_for_function(
        "() => window.__WORLD_BENCH__ && window.__WORLD_BENCH__.report().marks.firstInteractiveGlobe !== null",
        timeout=120000,
        polling=100,
    )
    page.wait_for_selector("#earth-pier", state="visible", timeout=30000)

    if screens_dir:
        screens_dir.mkdir(parents=True, exist_ok=True)
        page.wait_for_timeout(400)
        page.screenshot(path=screens_dir / "01-globe.jpg", quality=85)

    # 1. Click pier shortcut
    page.click("#earth-pier")
    if screens_dir:
        page.wait_for_timeout(750)
        if page.locator("#world-map").count() > 0:
            page.screenshot(
                path=screens_dir / "02-approach-before-handoff.jpg", quality=85
            )

    page.wait_for_function(
        "() => window.__PTOWN_APP__ && window.__WORLD_BENCH__?.report().marks.firstControllableLocal !== null",
        timeout=180000,
        polling=100,
    )
    if screens_dir:
        page.screenshot(path=screens_dir / "03-local-after-handoff.jpg", quality=85)

    page.wait_for_function(
        "() => window.__WORLD_BENCH__?.report().marks.settledView !== null",
        timeout=60000,
        polling=100,
    )
    if screens_dir:
        page.wait_for_timeout(200)
        page.screenshot(path=screens_dir / "04-local-settled.jpg", quality=85)

    # 2. Manual zoom over waterfront
    page.evaluate("() => window.__WORLD_BENCH__.begin('local_zoom')")
    page.mouse.move(560, 360)
    for _ in range(2 if smoke else 3):
        page.mouse.wheel(0, -240)
        page.wait_for_timeout(160 if smoke else 220)
    page.wait_for_timeout(300 if smoke else 500)
    if screens_dir:
        page.screenshot(path=screens_dir / "05-local-zoom.jpg", quality=85)

    # 3. Pan away from pier
    page.evaluate("() => window.__WORLD_BENCH__.begin('local_pan')")
    page.mouse.move(683, 384)
    page.mouse.down(button="right")
    page.mouse.move(420, 260, steps=6)
    page.mouse.up(button="right")
    page.wait_for_timeout(300 if smoke else 500)
    if screens_dir:
        page.screenshot(path=screens_dir / "06-local-pan.jpg", quality=85)

    # 4. Reverse zoom back through transition to globe
    page.evaluate("() => window.__WORLD_BENCH__.begin('reverse')")
    page.mouse.move(683, 384)
    returned_to_globe = False
    for _ in range(18):
        if page.locator("#world-map").is_visible():
            returned_to_globe = True
            break
        page.mouse.wheel(0, 900)
        page.wait_for_timeout(180 if smoke else 240)
    if not returned_to_globe:
        page.wait_for_selector("#world-map", state="visible", timeout=30000)
    page.wait_for_timeout(350)
    if screens_dir:
        page.screenshot(path=screens_dir / "07-reverse-globe.jpg", quality=85)

    report = page.evaluate("() => window.__WORLD_BENCH__.report()")
    assert not errors, f"Page errors during world benchmark: {errors}"
    assert report["visited"]["globe"] and report["visited"]["local"], (
        f"Both globe and local renderers must be visited: {report['visited']}"
    )
    page.close()
    return report


def run_sustained_cycles(
    browser,
    base_url: str,
    lod_mode: str,
    abort_external: bool,
    cycles: int,
    minutes: float,
) -> dict:
    ctx = browser.new_context(
        viewport={"width": 1366, "height": 768},
        device_scale_factor=1,
        has_touch=True,
    )
    page = ctx.new_page()
    page.set_default_timeout(180000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    if abort_external:
        page.route("https://**/*", lambda route: route.abort())

    params = ["worldBenchmark=1", f"lod={lod_mode}"]
    page.goto(f"{base_url}?{'&'.join(params)}", wait_until="commit")
    page.wait_for_function(
        "() => window.__WORLD_BENCH__ && window.__WORLD_BENCH__.report().marks.firstInteractiveGlobe !== null",
        timeout=120000,
        polling=100,
    )
    page.wait_for_selector("#earth-pier", state="visible", timeout=30000)

    snapshots = []
    start_t = time.monotonic()
    cycle = 0
    while True:
        cycle += 1
        page.click("#earth-pier")
        page.wait_for_function(
            """() => {
                const w = document.getElementById('world-map');
                return window.__PTOWN_APP__ && w && getComputedStyle(w).visibility === 'hidden';
            }""",
            timeout=180000,
            polling=100,
        )
        page.wait_for_timeout(350)

        # Exercise local zoom & pan
        page.evaluate("() => window.__WORLD_BENCH__.begin('local_zoom')")
        page.mouse.move(560, 360)
        page.mouse.wheel(0, -240)
        page.wait_for_timeout(150)
        page.mouse.wheel(0, -240)
        page.wait_for_timeout(200)
        page.evaluate("() => window.__WORLD_BENCH__.begin('local_pan')")
        page.mouse.move(683, 384)
        page.mouse.down(button="right")
        page.mouse.move(480, 290, steps=5)
        page.mouse.up(button="right")
        page.wait_for_timeout(250)

        local_snap = page.evaluate(
            """() => ({
                terrain: window.__PTOWN_APP__?.terrain?.getStats() ?? null,
                bench: window.__WORLD_BENCH__.report()
            })"""
        )

        # Return to distant globe so releaseFarTiles() disposes LOD2 GPU resources
        page.evaluate("() => window.__WORLD_BENCH__.begin('reverse')")
        page.click("#local-earth")
        page.wait_for_function(
            """() => {
                const w = document.getElementById('world-map');
                return w && getComputedStyle(w).visibility === 'visible' && parseFloat(getComputedStyle(w).opacity) > 0.98;
            }""",
            timeout=60000,
            polling=100,
        )
        # Ensure we settle back at whole-Earth distance (> 25,000 ft)
        page.wait_for_function(
            "() => (window.__PTOWN_APP__?.terrain?.getStats().lod2Loaded ?? 0) === 0",
            timeout=30000,
            polling=100,
        )
        page.wait_for_timeout(250)
        globe_snap = page.evaluate(
            """() => ({
                terrain: window.__PTOWN_APP__?.terrain?.getStats() ?? null,
                bench: window.__WORLD_BENCH__.report()
            })"""
        )

        snapshots.append(
            {
                "cycle": cycle,
                "elapsedSec": round(time.monotonic() - start_t, 2),
                "localMemory": local_snap["bench"]["memory"],
                "localTerrain": local_snap["terrain"],
                "globeMemory": globe_snap["bench"]["memory"],
                "globeTerrain": globe_snap["terrain"],
                "frames": {
                    "count": globe_snap["bench"]["frames"]["count"],
                    "medianFPS": globe_snap["bench"]["frames"]["medianFPS"],
                    "p95IntervalMs": globe_snap["bench"]["frames"]["p95IntervalMs"],
                    "longestStallMs": globe_snap["bench"]["frames"]["longestStallMs"],
                },
                "resets": globe_snap["bench"]["resets"],
            }
        )
        print(
            f"Sustained cycle {cycle}:",
            f"localTex={local_snap['bench']['memory']['texturesCount']}",
            f"globeTex={globe_snap['bench']['memory']['texturesCount']}",
            f"globeLod2={globe_snap['terrain']['lod2Loaded'] if globe_snap['terrain'] else None}",
            f"p95={round(globe_snap['bench']['frames']['p95IntervalMs'] or 0, 1)}ms",
            f"resets={globe_snap['bench']['resets']}",
            flush=True,
        )

        done_cycles = cycles <= 0 or cycle >= cycles
        done_minutes = minutes <= 0 or (time.monotonic() - start_t) >= minutes * 60
        if done_cycles and done_minutes:
            break

    final_report = page.evaluate("() => window.__WORLD_BENCH__.report()")
    assert not errors, f"Page errors during sustained world run: {errors}"
    assert final_report["resets"] == 0, f"Unexpected WebGL resets: {final_report['resets']}"
    assert snapshots[-1]["globeTerrain"] is None or snapshots[-1]["globeTerrain"]["lod2Loaded"] == 0, (
        f"Expected lod2Loaded === 0 on return to globe: {snapshots[-1]['globeTerrain']}"
    )

    first = snapshots[0]
    last = snapshots[-1]

    def mem_delta(a: dict, b: dict, key: str):
        va = a.get(key)
        vb = b.get(key)
        return (vb - va) if (va is not None and vb is not None) else None

    ctx.close()
    return {
        "cycles": len(snapshots),
        "durationSec": round(time.monotonic() - start_t, 2),
        "early": final_report["frames"]["early"],
        "late": final_report["frames"]["late"],
        "longestStallMs": final_report["frames"]["longestStallMs"],
        "resets": final_report["resets"],
        "retainedDeltaLocal": {
            "texturesCount": mem_delta(first["localMemory"], last["localMemory"], "texturesCount"),
            "geometriesCount": mem_delta(first["localMemory"], last["localMemory"], "geometriesCount"),
            "estimatedGpuTextureBytes": mem_delta(
                first["localMemory"], last["localMemory"], "estimatedGpuTextureBytes"
            ),
            "estimatedGpuBufferBytes": mem_delta(
                first["localMemory"], last["localMemory"], "estimatedGpuBufferBytes"
            ),
            "jsHeapBytes": mem_delta(first["localMemory"], last["localMemory"], "jsHeapBytes"),
        },
        "retainedDeltaGlobe": {
            "texturesCount": mem_delta(first["globeMemory"], last["globeMemory"], "texturesCount"),
            "geometriesCount": mem_delta(first["globeMemory"], last["globeMemory"], "geometriesCount"),
            "estimatedGpuTextureBytes": mem_delta(
                first["globeMemory"], last["globeMemory"], "estimatedGpuTextureBytes"
            ),
            "estimatedGpuBufferBytes": mem_delta(
                first["globeMemory"], last["globeMemory"], "estimatedGpuBufferBytes"
            ),
            "jsHeapBytes": mem_delta(first["globeMemory"], last["globeMemory"], "jsHeapBytes"),
        },
        "snapshots": snapshots,
    }


def run_offline_and_missing_tile_check(browser, base_url: str, lod_mode: str) -> dict:
    # 1. Missing approach manifest/tiles + blocked external imagery must keep globe & local 3D functional
    ctx1 = browser.new_context(
        viewport={"width": 1366, "height": 768}, device_scale_factor=1, has_touch=True
    )
    p1 = ctx1.new_page()
    p1.set_default_timeout(120000)
    errors1 = []
    p1.on("pageerror", lambda err: errors1.append(str(err)))
    p1.route("https://**/*", lambda r: r.abort())
    p1.route("**/data/earth/approach/**", lambda r: r.fulfill(status=404, body=""))

    params = ["worldBenchmark=1", f"lod={lod_mode}"]
    p1.goto(f"{base_url}?{'&'.join(params)}", wait_until="commit")
    p1.wait_for_function(
        "() => window.__WORLD_BENCH__?.report().marks.firstInteractiveGlobe !== null",
        timeout=60000,
    )
    p1.click("#earth-pier")
    p1.wait_for_function(
        "() => window.__PTOWN_APP__ && window.__WORLD_BENCH__?.report().marks.firstControllableLocal !== null",
        timeout=120000,
    )
    assert not errors1, f"Page errors on missing approach tiles: {errors1}"
    ctx1.close()

    # 2. Missing LOD2 terrain tile triggers non-fatal retry state and recovers when unblocked
    ctx2 = browser.new_context(
        viewport={"width": 1366, "height": 768}, device_scale_factor=1, has_touch=True
    )
    p2 = ctx2.new_page()
    p2.set_default_timeout(120000)
    errors2 = []
    p2.on("pageerror", lambda err: errors2.append(str(err)))
    p2.route("https://**/*", lambda r: r.abort())
    fail_once = {"done": False}

    def fail_one_lod2(route):
        if not fail_once["done"]:
            fail_once["done"] = True
            route.fulfill(status=404, body="")
        else:
            route.continue_()

    p2.route("**/data/terrain/lod2/*.webp", fail_one_lod2)
    p2.goto(f"{base_url}?{'&'.join(params)}", wait_until="commit")
    p2.wait_for_selector("#earth-pier", state="visible", timeout=30000)
    p2.click("#earth-pier")
    p2.wait_for_function(
        "() => window.__PTOWN_APP__ && document.getElementById('world-map')?.style.visibility === 'hidden'",
        timeout=120000,
    )
    p2.wait_for_function(
        """() => {
            const btns = Array.from(document.querySelectorAll('#explore-tools .mini-btn'));
            return btns.some(b => b.textContent?.includes('Terrain incomplete') && !b.hidden);
        }""",
        timeout=30000,
    )
    p2.click("#local-tools")
    if p2.locator("#btn-dock-views").is_visible():
        p2.click("#btn-dock-views")
    else:
        p2.click("#btn-views")
    retry_btn = p2.locator("#explore-tools .mini-btn", has_text="Terrain incomplete")
    retry_btn.wait_for(state="visible", timeout=15000)
    retry_visible = retry_btn.is_visible()
    p2.unroute("**/data/terrain/lod2/*.webp")
    retry_btn.click()
    p2.wait_for_function(
        "() => (window.__PTOWN_APP__?.terrain?.getStats().lod2Loaded ?? 0) > 0",
        timeout=30000,
    )
    stats = p2.evaluate("() => window.__PTOWN_APP__.terrain.getStats()")
    assert stats["lod0Loaded"] == 1, stats
    assert stats["lod2Loaded"] > 0, stats
    assert not errors2, f"Page errors on missing terrain tile: {errors2}"
    ctx2.close()

    return {
        "approachUnavailablePassed": True,
        "terrainMissingTilePassed": True,
        "retryButtonSeen": retry_visible,
        "recoveredStats": stats,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", help="Base URL of built app (default http://127.0.0.1:<port>/)")
    parser.add_argument("--port", type=int, default=4174)
    parser.add_argument("--dist", type=Path, help="Optional dist directory to serve locally")
    parser.add_argument("--out", type=Path, default=Path("world-benchmark.json"))
    parser.add_argument("--runs", type=int, default=5)
    parser.add_argument("--smoke", action="store_true")
    parser.add_argument("--screens", type=Path, help="Separate capture directory (never mixed into timing)")
    parser.add_argument("--screens-only", action="store_true", help="Only capture --screens pass")
    parser.add_argument("--executable", help="Path to Chrome/Chromium executable")
    parser.add_argument("--cdp", help="Local forwarded debugging endpoint for device Chrome")
    parser.add_argument("--device", default="macOS Chrome emulation (ChromeOS hardware and power mode pending)")
    parser.add_argument("--build", default="unspecified")
    parser.add_argument("--lod", choices=["full", "progressive"], default="full")
    parser.add_argument("--abort-external", action="store_true", help="Abort external https:// tile servers")
    parser.add_argument("--no-swiftshader", action="store_true", help="Disable --enable-unsafe-swiftshader")
    parser.add_argument("--sustained-cycles", type=int, default=0, help="Run N repeated globe-to-town-to-globe cycles")
    parser.add_argument("--sustained-minutes", type=float, default=0, help="Run repeated cycles for M minutes")
    parser.add_argument("--offline", action="store_true", help="Run offline / missing-tile failure & recovery checks")
    args = parser.parse_args()

    repo_dir = Path(__file__).resolve().parent.parent
    build_sha = resolve_build(args.build, repo_dir)
    base_url = args.url or f"http://127.0.0.1:{args.port}/"
    if not base_url.endswith("/"):
        base_url += "/"

    httpd = start_static_server(args.dist.resolve(), args.port) if args.dist else None
    try:
        with sync_playwright() as p:
            launch_args = [] if args.no_swiftshader else ["--enable-unsafe-swiftshader"]
            browser = (
                p.chromium.connect_over_cdp(args.cdp)
                if args.cdp
                else p.chromium.launch(executable_path=args.executable, args=launch_args)
            )
            chrome_version = browser.version

            if not args.screens_only:
                verify_normal_visit_zero_telemetry(browser, base_url, args.abort_external)

                cold_runs = []
                num_cold = 1 if args.smoke else args.runs
                for i in range(num_cold):
                    ctx = browser.new_context(
                        viewport={"width": 1366, "height": 768},
                        device_scale_factor=1,
                        has_touch=True,
                    )
                    report = run_world_route(
                        ctx,
                        base_url,
                        args.lod,
                        throttled=not args.smoke,
                        disable_cache=True,
                        abort_external=args.abort_external,
                        smoke=args.smoke,
                    )
                    ctx.close()
                    cold_runs.append(report)
                    print(
                        f"Cold run {i + 1}/{num_cold}:",
                        report["marks"],
                        "initialGlobeBytes=",
                        report["transfers"]["initialGlobeBytes"],
                        "maxDriftPx=",
                        max_drift(report),
                        flush=True,
                    )

                warm_run = None
                if not args.smoke:
                    warm_ctx = browser.new_context(
                        viewport={"width": 1366, "height": 768},
                        device_scale_factor=1,
                        has_touch=True,
                    )
                    # Prime browser cache in this context
                    _ = run_world_route(
                        warm_ctx,
                        base_url,
                        args.lod,
                        throttled=True,
                        disable_cache=False,
                        abort_external=args.abort_external,
                        smoke=True,
                    )
                    warm_run = run_world_route(
                        warm_ctx,
                        base_url,
                        args.lod,
                        throttled=True,
                        disable_cache=False,
                        abort_external=args.abort_external,
                        smoke=False,
                    )
                    warm_ctx.close()
                    print(
                        "Warm run:",
                        warm_run["marks"],
                        "initialGlobeBytes=",
                        warm_run["transfers"]["initialGlobeBytes"],
                        flush=True,
                    )

                ref_run = cold_runs[-1]
                sustained_report = None
                if args.sustained_cycles > 0 or args.sustained_minutes > 0:
                    sustained_report = run_sustained_cycles(
                        browser,
                        base_url,
                        args.lod,
                        args.abort_external,
                        cycles=args.sustained_cycles,
                        minutes=args.sustained_minutes,
                    )
                offline_report = None
                if args.offline:
                    offline_report = run_offline_and_missing_tile_check(
                        browser, base_url, args.lod
                    )
                    print("Offline / missing-tile check:", offline_report, flush=True)

                suite = {
                    "route": "world",
                    "build": build_sha,
                    "device": args.device,
                    "chrome": chrome_version,
                    "gpu": ref_run["gpu"],
                    "software": ref_run["software"],
                    "viewport": ref_run["viewport"],
                    "dpr": ref_run["dpr"],
                    "lodMode": args.lod,
                    "smoke": args.smoke,
                    "coldRuns": cold_runs,
                    "coldMedian": {
                        "firstInteractiveGlobeMs": median_or_none(
                            [r["marks"]["firstInteractiveGlobe"] for r in cold_runs]
                        ),
                        "firstControllableLocalMs": median_or_none(
                            [r["marks"]["firstControllableLocal"] for r in cold_runs]
                        ),
                        "settledViewMs": median_or_none(
                            [r["marks"]["settledView"] for r in cold_runs]
                        ),
                        "initialGlobeBytes": int(
                            statistics.median(
                                [r["transfers"]["initialGlobeBytes"] for r in cold_runs]
                            )
                        ),
                        "medianFPS": median_or_none(
                            [r["frames"]["medianFPS"] for r in cold_runs]
                        ),
                        "p95IntervalMs": median_or_none(
                            [r["frames"]["p95IntervalMs"] for r in cold_runs]
                        ),
                        "maxDriftPx": median_or_none(
                            [max_drift(r) for r in cold_runs]
                        ),
                    },
                    "warmRun": warm_run,
                }
                if sustained_report is not None:
                    suite["sustained"] = sustained_report
                if args.sustained_minutes > 0:
                    suite["sustainedMinutes"] = args.sustained_minutes
                if offline_report is not None:
                    suite["offlineCheck"] = offline_report
                args.out.parent.mkdir(parents=True, exist_ok=True)
                args.out.write_text(json.dumps(suite, indent=2) + "\n")
                print(f"Wrote {args.out}", flush=True)

            if args.screens:
                screen_ctx = browser.new_context(
                    viewport={"width": 1366, "height": 768},
                    device_scale_factor=1,
                    has_touch=True,
                )
                run_world_route(
                    screen_ctx,
                    base_url,
                    args.lod,
                    throttled=False,
                    disable_cache=False,
                    abort_external=args.abort_external,
                    smoke=False,
                    screens_dir=args.screens,
                )
                screen_ctx.close()
                print(f"Captured screenshots into {args.screens}", flush=True)

            if not args.cdp:
                browser.close()
    finally:
        if httpd:
            httpd.shutdown()
            httpd.server_close()


if __name__ == "__main__":
    main()
