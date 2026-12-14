#!/usr/bin/env python3
"""
Comprehensive Chromium/Playwright release verification suite for MacMillan Pier (#29–#45).

Covers Blocks A–I from SPEC.md Milestone 3:
  A (#29)        Adaptive layout & graphics detection, localStorage, URL overrides, zoom non-oscillation
  B (#30)        Runtime WEBGL_lose_context -> 2D fallback -> single-click Try 3D, 2D nav, deferred chunk
  C (#31, #33)   Explore/Simulate/Inspect flow, feature checklist, a11y/layout, Presentation Mode, Globe handoff
  D (#32)        Lighting & water (Approach/Waterfront/T-Head x Dawn/Noon/Sunset/Night, Balanced/High, analysis)
  E (#34)        Share view link (clipboard-denied, /macmillan/ subpath 3D/2D, notices, ?asset=, exclusions)
  F (#36, #37)   All 4 barriers + all 3D/2D parity (incl. parcel values), <=200ms settle, race test, paths, exercise
  G (#39)        3D offline open under /macmillan/, skip-prep check, offline metrics, manifest refresh
  H (#41–#43)    Pier cutaway presets/tides, hidden-face pick exclusion, toggle invariance/leaks/ROI, proposal, profile
  I (#45)        60s Summer/Winter harbor replay, controls, camera/alert isolation, ?view= restore, buffer stability
"""

from __future__ import annotations

import argparse
import functools
import http.server
import json
import os
import re
import socketserver
import statistics
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit, urlunsplit

from playwright.sync_api import Browser, BrowserContext, Page, sync_playwright, expect


DEFAULT_URL = "http://127.0.0.1:4173/"
SUBPATH_PREFIX = "/macmillan"


class _ThreadedTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True


class _SubpathProxyHandler(http.server.BaseHTTPRequestHandler):
    def __init__(self, *args, upstream_base: str, manifest_override: dict[str, Any], **kwargs):
        self.upstream_base = upstream_base.rstrip("/")
        self.manifest_override = manifest_override
        super().__init__(*args, **kwargs)

    def log_message(self, format: str, *args: Any) -> None:
        return

    def do_GET(self) -> None:
        self._proxy("GET")

    def do_HEAD(self) -> None:
        self._proxy("HEAD")

    def _proxy(self, method: str) -> None:
        parsed = urlsplit(self.path)
        path = parsed.path
        if path == SUBPATH_PREFIX:
            self.send_response(301)
            self.send_header("Location", SUBPATH_PREFIX + "/")
            self.end_headers()
            return
        if not path.startswith(SUBPATH_PREFIX + "/"):
            self.send_error(404, "Not under /macmillan/ subpath")
            return

        rel_path = path[len(SUBPATH_PREFIX):]
        if rel_path == "/meeting.json" and self.manifest_override.get("patch"):
            # Proxy original manifest and patch version/terrain to simulate a new deployment
            upstream_url = self.upstream_base + rel_path
            with urllib.request.urlopen(upstream_url, timeout=15) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            data.update(self.manifest_override["patch"])
            body = json.dumps(data).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if method != "HEAD":
                self.wfile.write(body)
            return

        upstream_url = self.upstream_base + rel_path + (("?" + parsed.query) if parsed.query else "")
        req = urllib.request.Request(upstream_url, method=method)
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                body = b"" if method == "HEAD" else resp.read()
                self.send_response(resp.status)
                for k, v in resp.headers.items():
                    if k.lower() in ("transfer-encoding", "connection", "content-length"):
                        continue
                    self.send_header(k, v)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                if method != "HEAD":
                    self.wfile.write(body)
        except urllib.error.HTTPError as exc:
            self.send_error(exc.code, str(exc.reason))
        except Exception as exc:
            self.send_error(502, str(exc))


def start_subpath_proxy(upstream_base: str) -> tuple[str, dict[str, Any], _ThreadedTCPServer]:
    manifest_override: dict[str, Any] = {"patch": None}
    handler = functools.partial(
        _SubpathProxyHandler,
        upstream_base=upstream_base,
        manifest_override=manifest_override,
    )
    server = _ThreadedTCPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return f"http://127.0.0.1:{port}{SUBPATH_PREFIX}/", manifest_override, server


def install_offline_external_guard(page: Page) -> list[str]:
    errors: list[str] = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.route("https://**/*", lambda route: route.abort())
    return errors


def open_local_3d(
    page: Page,
    url: str,
    *,
    via_globe: bool = False,
    reveal_tools: bool = True,
    timeout_ms: int = 120000,
) -> None:
    page.goto(url, wait_until="domcontentloaded")
    if via_globe:
        page.locator("#earth-pier").wait_for(state="visible", timeout=30000)
        page.click("#earth-pier")
        page.wait_for_function(
            "() => !!window.__PTOWN_APP__ && getComputedStyle(document.getElementById('world-map')).visibility === 'hidden'",
            timeout=timeout_ms,
        )
        if reveal_tools and page.locator("#local-tools").is_visible():
            page.click("#local-tools")
    else:
        page.wait_for_function(
            "() => !!window.__PTOWN_APP__ || (document.getElementById('load-town') && getComputedStyle(document.getElementById('load-town')).display !== 'none')",
            timeout=30000,
        )
        btn = page.locator("#load-town")
        if btn.count() > 0 and btn.is_visible():
            btn.click()
        page.wait_for_function("() => !!window.__PTOWN_APP__", timeout=timeout_ms)
    # Wait for floodEngine & search ready
    page.wait_for_function(
        "() => !!window.__PTOWN_APP__?.floodEngine && !!window.__PTOWN_APP__?.search",
        timeout=timeout_ms,
    )


def sample_frame_times(page: Page, frames: int = 36) -> dict[str, float]:
    return page.evaluate(
        """(count) => new Promise(resolve => {
            const app = window.__PTOWN_APP__;
            const dts = [];
            const calls = [];
            let prev = performance.now();
            function tick(now) {
                dts.push(now - prev);
                prev = now;
                if (app?.sceneCtx?.renderer?.info?.render) {
                    calls.push(app.sceneCtx.renderer.info.render.calls);
                }
                if (dts.length >= count) {
                    const sorted = [...dts].sort((a, b) => a - b);
                    const p50 = sorted[Math.floor(sorted.length * 0.5)];
                    const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
                    const avgCalls = calls.length ? calls.reduce((a, b) => a + b, 0) / calls.length : 0;
                    resolve({
                        frames: dts.length,
                        medianMs: Math.round(p50 * 100) / 100,
                        p95Ms: Math.round(p95 * 100) / 100,
                        medianFps: p50 > 0 ? Math.round((1000 / p50) * 10) / 10 : 0,
                        avgCalls: Math.round(avgCalls * 10) / 10,
                    });
                    return;
                }
                requestAnimationFrame(tick);
            }
            requestAnimationFrame(() => { prev = performance.now(); requestAnimationFrame(tick); });
        })""",
        frames,
    )


def check_no_ui_overlaps(page: Page, selectors: list[str]) -> list[str]:
    return page.evaluate(
        """(sels) => {
            const boxes = [];
            for (const sel of sels) {
                const el = document.querySelector(sel);
                if (!el) continue;
                const st = getComputedStyle(el);
                if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) continue;
                const r = el.getBoundingClientRect();
                if (r.width <= 1 || r.height <= 1) continue;
                boxes.push({ sel, left: r.left, top: r.top, right: r.right, bottom: r.bottom });
            }
            const overlaps = [];
            for (let i = 0; i < boxes.length; i++) {
                for (let j = i + 1; j < boxes.length; j++) {
                    const a = boxes[i], b = boxes[j];
                    const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                    const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                    if (ix > 2 && iy > 2) {
                        overlaps.push(`${a.sel} overlaps ${b.sel} by ${ix.toFixed(0)}x${iy.toFixed(0)}`);
                    }
                }
            }
            return overlaps;
        }""",
        selectors,
    )


# ---------------------------------------------------------------------------
# Block A (#29): Adaptive Layout & Graphics Detection
# ---------------------------------------------------------------------------
def run_block_a(browser: Browser, base_url: str) -> dict[str, Any]:
    print("\n=== Block A (#29): Adaptive layout, localStorage, URL override, redetection, zoom non-oscillation ===")
    media_mock_js = """((cfg) => {
        window.__MQ_CFG__ = cfg;
        const listeners = new Map();
        window.__triggerMqChange__ = (patch) => {
            Object.assign(window.__MQ_CFG__, patch);
            for (const [q, cbs] of listeners.entries()) {
                const m = matchQuery(q);
                for (const cb of cbs) cb({ matches: m, media: q });
            }
        };
        function matchQuery(q) {
            if (q.includes('prefers-reduced-motion')) return !!window.__MQ_CFG__.reducedMotion;
            if (q.includes('any-hover: hover') && q.includes('any-pointer: fine')) return !!window.__MQ_CFG__.fineHover;
            if (q.includes('pointer: coarse')) return !!window.__MQ_CFG__.coarse;
            return false;
        }
        try {
            Object.defineProperty(window, 'screen', {
                configurable: true,
                get: () => ({ width: window.__MQ_CFG__.screenW, height: window.__MQ_CFG__.screenH }),
            });
        } catch {}
        window.matchMedia = (q) => ({
            media: q,
            get matches() { return matchQuery(q); },
            addEventListener: (_ev, cb) => {
                if (!listeners.has(q)) listeners.set(q, new Set());
                listeners.get(q).add(cb);
            },
            removeEventListener: (_ev, cb) => listeners.get(q)?.delete(cb),
            addListener: (cb) => {
                if (!listeners.has(q)) listeners.set(q, new Set());
                listeners.get(q).add(cb);
            },
            removeListener: (cb) => listeners.get(q)?.delete(cb),
        });
    })"""

    # 1. Touch CrOS laptop (1366x768 coarse + fine) -> must stay Desktop
    ctx_cros = browser.new_context(
        viewport={"width": 1366, "height": 768},
        has_touch=True,
        reduced_motion="reduce",
        user_agent="Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36",
    )
    try:
        page = ctx_cros.new_page()
        page.set_default_timeout(120000)
        errors = install_offline_external_guard(page)
        page.add_init_script(media_mock_js + "({ coarse: true, fineHover: true, screenW: 1366, screenH: 768, reducedMotion: true });")
        open_local_3d(page, base_url, via_globe=True)
        cros_state = page.evaluate("""() => ({
            uiMode: __PTOWN_APP__.boardMode.state.uiMode,
            autoDetectedBoard: __PTOWN_APP__.boardMode.state.autoDetectedBoard,
            hasBoardClass: document.body.classList.contains('board-mode'),
        })""")
        assert cros_state["uiMode"] == "desktop" and not cros_state["autoDetectedBoard"] and not cros_state["hasBoardClass"], cros_state
        assert not errors, errors
    finally:
        ctx_cros.close()

    # 2. Laptop (1366x768), localStorage persistence, URL override precedence, zoom non-oscillation
    ctx_laptop = browser.new_context(viewport={"width": 1366, "height": 768}, has_touch=False, reduced_motion="reduce")
    try:
        page = ctx_laptop.new_page()
        page.set_default_timeout(120000)
        errors = install_offline_external_guard(page)
        open_local_3d(page, base_url, via_globe=True)
        assert page.evaluate("__PTOWN_APP__.boardMode.state.uiMode") == "desktop"

        # Toggle Board ON + Balanced perf via UI -> verify localStorage persistence across reload
        page.click("#btn-board-mode")
        page.wait_for_function("() => document.body.classList.contains('board-mode')")
        page.click('#public-modes [data-workspace="inspect"]')
        page.click('[data-tab-btn="tools"]')
        page.click('#perf-profile-grid [data-perf-pref="balanced"]')
        stored = page.evaluate("""() => [localStorage.getItem('ptown.uiMode'), localStorage.getItem('ptown.perfMode')]""")
        assert stored == ["board", "balanced"], stored

        page.reload(wait_until="domcontentloaded")
        page.locator("#earth-pier").wait_for(state="visible", timeout=30000)
        page.click("#earth-pier")
        page.wait_for_function("() => !!window.__PTOWN_APP__")
        assert page.evaluate("__PTOWN_APP__.boardMode.state.uiMode") == "board"
        assert page.evaluate("document.body.classList.contains('board-mode')")

        # URL ?mode=desktop overrides saved localStorage["ptown.uiMode"] === "board"
        open_local_3d(page, base_url + "?mode=desktop&perf=balanced")
        assert page.evaluate("__PTOWN_APP__.boardMode.state.uiMode") == "desktop"
        assert page.evaluate("localStorage.getItem('ptown.uiMode')") == "board"

        # Zoom quality non-oscillation across repeated zoom-in / zoom-out steps
        levels = []
        dprs = []
        canvas = page.locator("#canvas-wrap canvas")
        box = canvas.bounding_box()
        assert box is not None
        cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        page.mouse.move(cx, cy)
        for step in range(8):
            page.mouse.wheel(0, -180 if step % 2 == 0 else 180)
            page.wait_for_timeout(120)
            info = page.evaluate("""() => ({
                lvl: __PTOWN_APP__.sceneCtx.getQualityLevel?.() ?? 0,
                dpr: __PTOWN_APP__.sceneCtx.getRenderInfo().dpr,
            })""")
            levels.append(info["lvl"])
            dprs.append(info["dpr"])
        # Quality level must not oscillate back-and-forth across consecutive short zoom events
        flips = sum(1 for i in range(2, len(levels)) if (levels[i] - levels[i - 1]) * (levels[i - 1] - levels[i - 2]) < 0)
        assert flips == 0, f"Quality level oscillated during zoom: {levels}, dprs={dprs}"
        assert not errors, errors
    finally:
        ctx_laptop.close()

    # 3. 4K Board (3840x2160 coarse without fine hover) + resize/orientation/pointer redetection
    ctx_board = browser.new_context(viewport={"width": 3840, "height": 2160}, has_touch=True, reduced_motion="reduce")
    try:
        page = ctx_board.new_page()
        page.set_default_timeout(120000)
        errors = install_offline_external_guard(page)
        page.add_init_script(media_mock_js + "({ coarse: true, fineHover: false, screenW: 3840, screenH: 2160, reducedMotion: true });")
        open_local_3d(page, base_url, via_globe=True)
        board_state = page.evaluate("""() => ({
            uiMode: __PTOWN_APP__.boardMode.state.uiMode,
            autoDetectedBoard: __PTOWN_APP__.boardMode.state.autoDetectedBoard,
            hasBoardClass: document.body.classList.contains('board-mode'),
        })""")
        assert board_state == {"uiMode": "board", "autoDetectedBoard": True, "hasBoardClass": True}, board_state

        # Redetection on orientation/size & pointer change while preference is auto
        page.set_viewport_size({"width": 1024, "height": 768})
        page.evaluate("""() => {
            window.__MQ_CFG__.screenW = 1024;
            window.__MQ_CFG__.screenH = 768;
            window.dispatchEvent(new Event('orientationchange'));
            window.dispatchEvent(new Event('resize'));
        }""")
        page.wait_for_function("() => __PTOWN_APP__.boardMode.state.uiMode === 'desktop'")

        page.set_viewport_size({"width": 1366, "height": 768})
        page.evaluate("""() => {
            window.__MQ_CFG__.screenW = 1366;
            window.__MQ_CFG__.screenH = 768;
            window.dispatchEvent(new Event('orientationchange'));
        }""")
        page.wait_for_function("() => __PTOWN_APP__.boardMode.state.uiMode === 'board'")

        # Fine hover attached -> redetects back to desktop
        page.evaluate("() => window.__triggerMqChange__({ fineHover: true })")
        page.wait_for_function("() => __PTOWN_APP__.boardMode.state.uiMode === 'desktop'")
        assert not errors, errors
    finally:
        ctx_board.close()

    print("  [Block A] PASS")
    return {"cros": cros_state, "board": board_state, "zoomLevels": levels}


# ---------------------------------------------------------------------------
# Block B (#30): Runtime WebGL loss -> 2D fallback -> single-click Try 3D
# ---------------------------------------------------------------------------
def run_block_b(browser: Browser, base_url: str) -> dict[str, Any]:
    print("\n=== Block B (#30): Deferred 2D chunk, runtime WEBGL_lose_context -> 2D -> single-click Try 3D, 2D keyboard nav ===")
    ctx = browser.new_context(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
    try:
        page = ctx.new_page()
        page.set_default_timeout(120000)
        errors = install_offline_external_guard(page)
        reqs: list[str] = []
        page.on("request", lambda r: reqs.append(urlsplit(r.url).path))

        open_local_3d(page, base_url + "?mode=desktop")
        assert not any("waterfrontMap" in p for p in reqs), f"waterfrontMap loaded eagerly during 3D startup: {reqs}"

        # Select Ryder Street and set +9.50 ft NAVD88
        page.evaluate("""() => {
            const app = __PTOWN_APP__;
            app.search.selectById('road:ryder');
            app.setDatum('NAVD88');
            app.applyTideNAVD88(9.5);
        }""")

        # Trigger runtime WebGL context loss via Three's WEBGL_lose_context hook
        page.evaluate("""() => {
            const gl = __PTOWN_APP__.sceneCtx.renderer.getContext();
            if (!gl.getExtension('WEBGL_lose_context')) throw new Error('WEBGL_lose_context unsupported');
            __PTOWN_APP__.sceneCtx.renderer.forceContextLoss();
        }""")

        expect(page.locator("#waterfront-map")).to_be_visible(timeout=20000)
        expect(page.locator("#map-results")).to_contain_text("352")
        expect(page.locator("#map-selection")).to_contain_text("Ryder")
        assert page.evaluate("document.querySelector('#map-level').value") == "9.50"

        # 2D keyboard navigation at 1366x768 and 1280x720
        for w, h in [(1366, 768), (1280, 720)]:
            page.set_viewport_size({"width": w, "height": h})
            page.wait_for_timeout(100)
            canvas_2d = page.locator("#waterfront-map canvas")
            before_png = canvas_2d.screenshot()
            canvas_2d.focus()
            page.keyboard.press("ArrowRight")
            page.keyboard.press("ArrowDown")
            page.keyboard.press("+")
            page.wait_for_timeout(100)
            after_png = canvas_2d.screenshot()
            assert before_png != after_png, f"2D keyboard pan/zoom did not update canvas at {w}x{h}"
            page.keyboard.press("-")

        # Single-click Try 3D recovery preserving selection & water level with zero duplicate loops
        page.set_viewport_size({"width": 1366, "height": 768})
        page.click("#recover")
        expect(page.locator("#waterfront-map")).to_have_count(0, timeout=15000)

        recovered = page.evaluate("""() => ({
            water: __PTOWN_APP__.state.waterLevelNAVD88,
            selected: __PTOWN_APP__.search.selectedId(),
            lost: __PTOWN_APP__.sceneCtx.renderer.getContext().isContextLost(),
            dialogs: document.querySelectorAll('#waterfront-map').length,
        })""")
        assert abs(recovered["water"] - 9.5) < 1e-6, recovered
        assert recovered["selected"] == "road:ryder", recovered
        assert recovered["lost"] is False, recovered
        assert recovered["dialogs"] == 0, recovered

        # Verify rAF frame cadence is normal (not duplicated by recovery) and wheel zoom fires once
        cadence = page.evaluate("""() => new Promise(resolve => {
            const c = __PTOWN_APP__.sceneCtx.controls;
            const beforeR = c.tRadius;
            const el = __PTOWN_APP__.sceneCtx.renderer.domElement;
            const rect = el.getBoundingClientRect();
            el.dispatchEvent(new WheelEvent('wheel', {
                clientX: rect.left + rect.width / 2,
                clientY: rect.top + rect.height / 2,
                deltaY: -100, bubbles: true, cancelable: true,
            }));
            const afterR = c.tRadius;
            let rafCount = 0;
            const t0 = performance.now();
            function step() {
                rafCount++;
                if (performance.now() - t0 >= 250) {
                    resolve({ beforeR, afterR, ratio: afterR / beforeR, rafCount });
                    return;
                }
                requestAnimationFrame(step);
            }
            requestAnimationFrame(step);
        })""")
        assert 0.85 < cadence["ratio"] < 0.95, f"Unexpected wheel zoom ratio (duplicate listener?): {cadence}"
        assert not errors, errors

        # Regression (#30): webglcontextlost on #world-map canvas AFTER approach imagery tiles have loaded
        page_globe = ctx.new_page()
        page_globe.set_default_timeout(120000)
        globe_errors = install_offline_external_guard(page_globe)
        open_local_3d(page_globe, base_url, via_globe=True, reveal_tools=False)
        # Return to Earth so #world-map is visible with approach imagery layers active
        page_globe.click("#local-earth")
        page_globe.wait_for_function(
            "() => { const w = document.getElementById('world-map'); return w && getComputedStyle(w).visibility === 'visible' && parseFloat(getComputedStyle(w).opacity) > 0.95; }",
            timeout=30000,
        )
        page_globe.evaluate("""() => {
            const c = document.querySelector('#world-map canvas');
            if (!c) throw new Error('Missing #world-map canvas');
            const gl = c.getContext('webgl2') || c.getContext('webgl');
            const ext = gl?.getExtension('WEBGL_lose_context');
            if (ext) ext.loseContext();
            else c.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
        }""")
        expect(page_globe.locator("#world-map")).to_have_count(0, timeout=15000)
        assert page_globe.evaluate("() => !!window.__PTOWN_APP__ || !!document.getElementById('waterfront-map')")
        assert not globe_errors, f"Page errors on globe webglcontextlost after approach tiles: {globe_errors}"
        page_globe.close()

        print("  [Block B] PASS")
        return {"recovered": recovered, "cadence": cadence}
    finally:
        ctx.close()


# ---------------------------------------------------------------------------
# Block C (#31, #33): Workspaces, Checklist, A11y, Presentation Mode, Globe
# ---------------------------------------------------------------------------
def run_block_c(browser: Browser, base_url: str) -> dict[str, Any]:
    print("\n=== Block C (#31, #33): Explore/Simulate/Inspect, checklist, layout/a11y, Presentation Mode, Globe handoff ===")
    frame_metrics: dict[str, Any] = {}

    # 1. Main desktop flow, checklist, Presentation Mode, layout/a11y at 1280x720 and 200% zoom (640x360)
    ctx = browser.new_context(viewport={"width": 1280, "height": 720}, reduced_motion="reduce")
    try:
        page = ctx.new_page()
        page.set_default_timeout(120000)
        errors = install_offline_external_guard(page)

        open_local_3d(page, base_url, via_globe=True)

        # Explore -> Places quick jump -> Pilgrim Monument
        page.click("#btn-quick-jump")
        page.click('[data-quick-id="pilgrim_monument"]')
        expect(page.locator("#inspector")).to_be_visible()

        # Simulate tide change
        page.click('#public-modes [data-workspace="simulate"]')
        expect(page.locator("body")).to_have_attribute("data-workspace", "simulate")
        page.evaluate("__PTOWN_APP__.applyTideNAVD88(9.5)")

        # Inspect pier asset -> record camera -> return to Explore preserving camera
        page.click('#public-modes [data-workspace="inspect"]')
        expect(page.locator("body")).to_have_attribute("data-workspace", "inspect")
        page.evaluate("""() => {
            const a = __PTOWN_APP__.pierInfra.getAssets()[0];
            __PTOWN_APP__.inspector.open({ inspKey: 'pierInfra', customData: a }, __PTOWN_APP__.state);
        }""")
        expect(page.locator("#inspector")).to_be_visible()
        cam_before = page.evaluate("""() => {
            const c = __PTOWN_APP__.sceneCtx.controls;
            return { x: c.tTarget.x, y: c.tTarget.y, z: c.tTarget.z, r: c.tRadius, th: c.tTheta, ph: c.tPhi };
        }""")
        page.click('#public-modes [data-workspace="explore"]')
        expect(page.locator("body")).to_have_attribute("data-workspace", "explore")
        cam_after = page.evaluate("""() => {
            const c = __PTOWN_APP__.sceneCtx.controls;
            return { x: c.tTarget.x, y: c.tTarget.y, z: c.tTarget.z, r: c.tRadius, th: c.tTheta, ph: c.tPhi };
        }""")
        assert cam_before == cam_after, (cam_before, cam_after)

        # Feature checklist: search, measure, GIS export, routing, scorecard, critical alert HUD
        page.fill("#town-search-input", "Town Hall")
        page.locator("#town-search-results .search-item").first.wait_for(state="visible", timeout=10000)
        page.locator("#town-search-results .search-item").first.click()

        page.click('#public-modes [data-workspace="inspect"]')
        page.click('[data-tab-btn="tools"]')
        page.click("#btn-measure")
        expect(page.locator("#measure-hud")).to_have_class(re.compile(r"\bopen\b"))
        page.evaluate("""() => {
            __PTOWN_APP__.measure.addPoint(new __PTOWN_APP__.sceneCtx.camera.position.constructor(0, 10, 0), 'NAVD88');
            __PTOWN_APP__.measure.addPoint(new __PTOWN_APP__.sceneCtx.camera.position.constructor(30, 14, 40), 'NAVD88');
        }""")
        expect(page.locator("#measure-text")).to_contain_text("3D: 50.16 ft")
        page.click("#measure-exit")

        with page.expect_download() as dl_pts:
            page.click("#btn-infra-export-pts")
        assert dl_pts.value.suggested_filename.endswith(".geojson")

        page.click('#public-modes [data-workspace="simulate"]')
        expect(page.locator("#impact-scorecard")).to_be_visible()
        expect(page.locator("#sc-bldgs")).not_to_be_empty()
        page.click('[data-tab-btn="plan"]')
        expect(page.locator("#routing-summary-badge")).to_be_visible()

        # Critical alert HUD visible in Explore/Simulate and Presentation Mode
        page.evaluate("__PTOWN_APP__.infraAlerts.triggerScenario('ice_machine_fault')")
        expect(page.locator("body")).to_have_class(re.compile(r"\bhas-alerts\b"))
        expect(page.locator("#pier-alerts-hud")).to_be_visible()

        # Check #hide-tools >= 44px touch target & zero overlaps at 1280x720
        hide_box = page.locator("#hide-tools").bounding_box()
        assert hide_box is not None and hide_box["width"] >= 44 and hide_box["height"] >= 44, hide_box
        overlaps_1280 = check_no_ui_overlaps(page, [
            "#public-modes", "#town-search-wrap", "#btn-board-mode",
            "#impact-scorecard", "#pier-alerts-hud", "#btn-compass",
        ])
        assert not overlaps_1280, overlaps_1280

        # Keyboard Tab traversal order (no focus trap)
        focused_ids = []
        for _ in range(10):
            page.keyboard.press("Tab")
            fid = page.evaluate("document.activeElement?.id || document.activeElement?.tagName")
            focused_ids.append(fid)
        assert len(set(focused_ids)) >= 3, f"Keyboard Tab did not advance: {focused_ids}"

        # 200% zoom (640x360 CSS viewport) zero crash & no topbar button collision
        page.set_viewport_size({"width": 640, "height": 360})
        page.wait_for_timeout(150)
        overlaps_200 = check_no_ui_overlaps(page, ["#public-modes", "#btn-views", "#btn-board-mode"])
        assert not overlaps_200, overlaps_200
        page.set_viewport_size({"width": 1280, "height": 720})
        page.wait_for_timeout(150)

        # Presentation Mode (#33) + Fullscreen sync (#btn-fullscreen / #btn-dock-fullscreen):
        # enter from Simulate with drawer open; verify localStorage unchanged, alerts visible, Escape restores
        local_ui_before = page.evaluate("localStorage.getItem('ptown.uiMode')")
        page.evaluate("""() => {
            let fsEl = null;
            Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fsEl });
            document.documentElement.requestFullscreen = async () => {
                fsEl = document.documentElement;
                document.dispatchEvent(new Event('fullscreenchange'));
            };
            document.exitFullscreen = async () => {
                fsEl = null;
                document.dispatchEvent(new Event('fullscreenchange'));
            };
        }""")
        page.click("#btn-views")
        expect(page.locator("#btn-fullscreen")).to_be_visible()
        expect(page.locator("#btn-fullscreen")).to_have_attribute("aria-pressed", "false")
        page.click("#btn-fullscreen")
        expect(page.locator("#btn-fullscreen")).to_have_attribute("aria-pressed", "true")
        expect(page.locator("#btn-fullscreen")).to_have_text("Exit full screen")
        expect(page.locator("#btn-dock-fullscreen")).to_have_attribute("aria-pressed", "true")
        page.click("#btn-fullscreen")
        expect(page.locator("#btn-fullscreen")).to_have_attribute("aria-pressed", "false")
        expect(page.locator("#btn-dock-fullscreen")).to_have_attribute("aria-pressed", "false")

        expect(page.locator("#btn-present")).to_be_visible()
        page.click("#btn-present")
        expect(page.locator("body")).to_have_class(re.compile(r"\bpresentation-mode\b"))
        expect(page.locator("body")).to_have_class(re.compile(r"\bboard-mode\b"))
        assert page.evaluate("localStorage.getItem('ptown.uiMode')") == local_ui_before
        expect(page.locator("#pier-alerts-hud")).to_be_visible()

        # Toggle Fullscreen + Clean View inside Presentation Mode, then Exit via Escape
        page.click("#btn-dock-fullscreen")
        expect(page.locator("#btn-dock-fullscreen")).to_have_attribute("aria-pressed", "true")
        expect(page.locator("#btn-fullscreen")).to_have_attribute("aria-pressed", "true")
        page.click("#btn-dock-annotate")
        expect(page.locator("body")).to_have_class(re.compile(r"\bannotate-mode\b"))
        expect(page.locator("#pier-alerts-hud")).to_be_visible()
        page.keyboard.press("Escape")
        page.wait_for_function("() => !document.body.classList.contains('presentation-mode')")
        expect(page.locator("#btn-fullscreen")).to_have_attribute("aria-pressed", "false")
        expect(page.locator("#btn-dock-fullscreen")).to_have_attribute("aria-pressed", "false")
        assert page.evaluate("document.fullscreenElement === null")
        restored_ui = page.evaluate("""() => ({
            uiMode: __PTOWN_APP__.boardMode.state.uiMode,
            workspace: document.body.dataset.workspace,
            drawerCollapsed: document.getElementById('drawer').classList.contains('collapsed'),
            annotateMode: __PTOWN_APP__.boardMode.state.annotateMode,
            stored: localStorage.getItem('ptown.uiMode'),
        })""")
        assert restored_ui["uiMode"] == "desktop"
        assert restored_ui["workspace"] == "simulate"
        assert restored_ui["drawerCollapsed"] is False
        assert restored_ui["annotateMode"] is False
        assert restored_ui["stored"] == local_ui_before

        # Direct deep link ?asset= must NOT auto-enter presentation-mode
        open_local_3d(page, base_url + "?asset=elec-panel-thead")
        assert not page.evaluate("document.body.classList.contains('presentation-mode')")

        # Tab suspension (visibilitychange) dt clamping & no NaNs
        page.evaluate("""() => {
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
            document.dispatchEvent(new Event('visibilitychange'));
        }""")
        page.wait_for_timeout(200)
        page.evaluate("""() => {
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
            document.dispatchEvent(new Event('visibilitychange'));
        }""")
        page.wait_for_timeout(150)
        assert page.evaluate("Number.isFinite(__PTOWN_APP__.sceneCtx.controls.radius)")

        assert not errors, errors
    finally:
        ctx.close()

    # 2. Escape mid-flight (focus outside #world-map) + Globe entry & return-to-Earth at 1366x768 & 3840x2160
    for label, vp, touch in [("laptop-1366x768", {"width": 1366, "height": 768}, False),
                             ("board-3840x2160", {"width": 3840, "height": 2160}, True)]:
        ctx_g = browser.new_context(viewport=vp, has_touch=touch, reduced_motion="no-preference")
        try:
            page = ctx_g.new_page()
            page.set_default_timeout(120000)
            errors = install_offline_external_guard(page)
            page.goto(base_url, wait_until="domcontentloaded")
            expect(page.locator("#town-light")).to_be_visible(timeout=30000)

            # Verify #town-light placement & #labels-layer hidden on globe
            light_box = page.locator("#town-light").bounding_box()
            assert light_box is not None and light_box["width"] > 10, light_box
            expect(page.locator("#labels-layer")).to_be_hidden()

            # Start flight with #earth-pier, move focus outside #world-map, press Escape mid-flight
            page.click("#earth-pier")
            page.wait_for_timeout(150)
            page.evaluate("document.body.focus()")
            page.keyboard.press("Escape")
            page.wait_for_timeout(250)
            # Globe should still be visible (flight canceled before handoff completed)
            still_globe = page.evaluate("""() => {
                const w = document.getElementById('world-map');
                return w && getComputedStyle(w).visibility === 'visible';
            }""")
            assert still_globe, f"Escape mid-flight failed to cancel flight on {label}"

            # Now complete globe entry -> pier -> record frame times -> return-to-Earth
            page.click("#earth-pier")
            page.wait_for_function(
                "() => window.__PTOWN_APP__ && getComputedStyle(document.getElementById('world-map')).visibility === 'hidden'",
                timeout=60000,
            )
            expect(page.locator("#town-light")).to_be_hidden()
            frame_metrics[label + "_local"] = sample_frame_times(page, 24)

            page.click("#local-earth")
            page.wait_for_function(
                "() => { const w = document.getElementById('world-map'); return w && getComputedStyle(w).visibility === 'visible' && parseFloat(getComputedStyle(w).opacity) > 0.95; }",
                timeout=30000,
            )
            expect(page.locator("#labels-layer")).to_be_hidden()
            frame_metrics[label + "_globe"] = sample_frame_times(page, 24)
            assert not errors, errors
        finally:
            ctx_g.close()

    print(f"  [Block C] PASS (frames={frame_metrics})")
    return frame_metrics


# ---------------------------------------------------------------------------
# Block D (#32): Lighting, Water Optics, Analytical Mode & Zero Vessels
# ---------------------------------------------------------------------------
def run_block_d(browser: Browser, base_url: str) -> dict[str, Any]:
    print("\n=== Block D (#32): Matched cameras x TOD (Dawn/Noon/Sunset/Night), Balanced vs High, analysis glow, zero vessels ===")
    results: dict[str, Any] = {"profiles": {}}
    for perf in ("balanced", "high"):
        ctx = browser.new_context(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
        try:
            page = ctx.new_page()
            page.set_default_timeout(120000)
            errors = install_offline_external_guard(page)
            open_local_3d(page, f"{base_url}?mode=desktop&perf={perf}")
            page.evaluate("__PTOWN_APP__.setDatum('NAVD88'); __PTOWN_APP__.applyTideNAVD88(9.5); void __PTOWN_APP__.applyScenarios(['ryder_dune']);")
            page.wait_for_function("() => __PTOWN_APP__.floodEngine.getLastScorecard().floodedBuildings === 255")

            # Verify zero vessel layers
            vessel_check = page.evaluate("""() => {
                const app = __PTOWN_APP__;
                return ["vessels", "vesselTraffic", "vesselTracks"].some(k =>
                    !!app.sceneCtx.layers.getLayer(k) || !!document.querySelector(`[data-layer="${k}"]`)
                );
            }""")
            assert not vessel_check, "Unexpected vessel layer present!"

            prof_info = page.evaluate("""() => ({
                actualPerf: __PTOWN_APP__.sceneCtx.getPerfProfile(),
                software: __PTOWN_APP__.sceneCtx.isSoftwareRenderer,
                uDecor: __PTOWN_APP__.water.material.uniforms.uDecor.value,
            })""")
            if perf == "balanced" or prof_info["software"]:
                assert prof_info["uDecor"] == 0, prof_info
            else:
                assert prof_info["uDecor"] == 1, prof_info

            # Matched Approach, Waterfront, T-Head x Dawn, Noon, Sunset, Night + high/low tide
            page.click('#public-modes [data-workspace="simulate"]')
            page.click('[data-tab-btn="marine"]')
            tod_metrics = {}
            for cam in ("approach", "waterfront", "thead"):
                page.evaluate("(c) => __PTOWN_APP__.sceneCtx.setCameraPreset(c)", cam)
                for tod in ("dawn", "noon", "sunset", "night"):
                    page.click(f'#tod-presets [data-tod="{tod}"]')
                    page.wait_for_timeout(80)
                    sc = page.evaluate("""() => {
                        const s = __PTOWN_APP__.floodEngine.getLastScorecard();
                        return [s.baselineFloodedBuildings, s.floodedBuildings];
                    }""")
                    assert sc == [352, 255], f"Exposure count drifted on {cam}/{tod}: {sc}"
                tod_metrics[cam] = sample_frame_times(page, 18)

            # High vs low tide water level uniform check
            page.evaluate("__PTOWN_APP__.applyTideNAVD88(-4.95)")
            low_u = page.evaluate("__PTOWN_APP__.water.material.uniforms.uWaterLevel.value")
            page.evaluate("__PTOWN_APP__.applyTideNAVD88(7.5)")
            high_u = page.evaluate("__PTOWN_APP__.water.material.uniforms.uWaterLevel.value")
            assert abs(low_u - (-4.95)) < 1e-4 and abs(high_u - 7.5) < 1e-4, (low_u, high_u)

            # Analytical mode cleanliness: Night + switch to xray/condition/bathy WITHOUT moving sun slider
            page.click('#tod-presets [data-tod="night"]')
            page.wait_for_timeout(80)
            # Check 16m window emissiveIntensity > 0 in realistic night, and === 0 in analysis modes
            realistic_glow = page.evaluate("""() => {
                let maxEm = 0;
                __PTOWN_APP__.pier.pierRoot.traverse(o => {
                    if (o.isMesh && o.material) {
                        const list = Array.isArray(o.material) ? o.material : [o.material];
                        for (const m of list) {
                            if (m.emissive?.getHex?.() === 0xffbc79) {
                                maxEm = Math.max(maxEm, m.emissiveIntensity);
                            }
                        }
                    }
                });
                return { analysis: !!__PTOWN_APP__.sceneCtx.scene.userData.analysis, maxEm };
            }""")
            assert realistic_glow["analysis"] is False and realistic_glow["maxEm"] > 0, realistic_glow

            for amode in ("xray", "condition", "bathy"):
                page.evaluate("(m) => __PTOWN_APP__.applyMode(m)", amode)
                page.wait_for_timeout(80)
                st = page.evaluate("""() => {
                    const mats = [];
                    __PTOWN_APP__.pier.pierRoot.traverse(o => {
                        if (o.isMesh && o.material) {
                            const list = Array.isArray(o.material) ? o.material : [o.material];
                            for (const m of list) {
                                if (m.emissive?.getHex?.() === 0xffbc79) {
                                    mats.push(m.emissiveIntensity);
                                }
                            }
                        }
                    });
                    return {
                        analysis: !!__PTOWN_APP__.sceneCtx.scene.userData.analysis,
                        windowEmissives: mats,
                        uDecor: __PTOWN_APP__.water.material.uniforms.uDecor.value,
                    };
                }""")
                assert st["analysis"] is True, (amode, st)
                assert st["windowEmissives"] and all(v == 0 for v in st["windowEmissives"]), f"Night window glow leaked in {amode}: {st}"
                assert st["uDecor"] == 0, (amode, st)

            results["profiles"][perf] = {"info": prof_info, "cameras": tod_metrics}
            assert not errors, errors
        finally:
            ctx.close()
    print(f"  [Block D] PASS ({results})")
    return results


# ---------------------------------------------------------------------------
# Block E (#34): Share View Link & Subpath Restoration
# ---------------------------------------------------------------------------
def run_block_e(browser: Browser, subpath_url: str) -> dict[str, Any]:
    print("\n=== Block E (#34): Clipboard-denied fallback, /macmillan/ 3D & 2D restore, notices, ?asset= precedence, exclusions, extensions ===")
    ctx = browser.new_context(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
    try:
        page = ctx.new_page()
        page.set_default_timeout(120000)
        errors = install_offline_external_guard(page)

        # Open under /macmillan/?mode=desktop&relay=http://127.0.0.1:8787
        open_local_3d(page, subpath_url + "?mode=desktop&relay=http://127.0.0.1:8787")

        # Put token & fault simulator active, apply section + replay/shore + tide + scenarios
        page.evaluate("""async () => {
            const app = __PTOWN_APP__;
            const tokenInput = document.getElementById('relay-staff-token');
            if (tokenInput) tokenInput.value = 'secret-staff-token';
            app.infraAlerts.triggerScenario('ice_machine_fault');
            app.setDatum('NAVD88');
            app.applyTideNAVD88(9.5);
            await app.applyScenarios(['ryder_dune']);
            app.search.selectById('road:ryder');
            navigator.clipboard.writeText = () => Promise.reject(new Error('Clipboard denied'));
            document.getElementById('btn-views').click();
            document.getElementById('share-view').click();
        }""")
        # Wait for clipboard fallback input[readonly]
        link_input = page.locator('#explore-tools input[readonly]')
        expect(link_input).to_be_visible(timeout=5000)
        expect(page.locator('#explore-tools > span[role="status"]')).to_contain_text("Copy the selected link")
        shared_url = link_input.input_value()
        assert "/macmillan/?view=1." in shared_url, shared_url
        assert "relay" not in shared_url and "secret" not in shared_url and "fault" not in shared_url, shared_url

        # Open section + replay extension roundtrip
        page.click('#public-modes [data-workspace="inspect"]')
        page.click('#inspect-tools details.pier-profile summary')
        page.click('#inspect-tools [data-bent="65"]')
        page.evaluate("""() => {
            const el = document.querySelector('#inspect-tools input[aria-label="Sample offset in feet"]');
            el.value = '12';
            el.dispatchEvent(new Event('input', { bubbles: true }));
        }""")
        page.click('#btn-views')
        page.click('#share-view')
        ext_url = link_input.input_value()

        # Restore on /macmillan/ in 3D: verifies exclusions + section + scenario
        open_local_3d(page, ext_url)
        restored_3d = page.evaluate("""() => {
            const app = __PTOWN_APP__;
            const sc = app.floodEngine.getLastScorecard();
            const bentText = document.querySelector('#inspect-tools details.pier-profile strong')?.textContent || '';
            const offsetVal = document.querySelector('#inspect-tools input[aria-label="Sample offset in feet"]')?.value;
            return {
                tide: app.state.waterLevelNAVD88,
                scenarios: app.state.activeScenarios,
                counts: [sc.baselineFloodedBuildings, sc.floodedBuildings],
                isLive: app.infraAlerts.getFeedStatus().isLive,
                alarms: app.infraAlerts.getSummary().alarmCount,
                bentText,
                offsetVal,
            };
        }""")
        assert restored_3d["tide"] == 9.5 and restored_3d["scenarios"] == ["ryder_dune"]
        assert restored_3d["counts"] == [352, 255]
        assert not restored_3d["isLive"] and restored_3d["alarms"] == 0, restored_3d
        assert "Bent 65" in restored_3d["bentText"] and restored_3d["offsetVal"] == "12", restored_3d

        # Restore on /macmillan/ in 2D (&map=2d)
        page.goto(ext_url + "&map=2d", wait_until="domcontentloaded")
        expect(page.locator("#map-results")).to_contain_text("352 → 255", timeout=20000)
        expect(page.locator("#map-section strong")).to_contain_text("Bent 65")

        # Invalid view notice
        open_local_3d(page, subpath_url + "?view=1.@@@")
        assert "Invalid or unsupported view" in page.content()

        # ?asset= precedence over ?view=
        open_local_3d(page, ext_url + "&asset=elec-panel-thead")
        expect(page.locator("#inspector.open")).to_be_visible()
        assert page.evaluate("__PTOWN_APP__.inspector.selectedId()") == "infra:elec-panel-thead"
        assert not errors, errors
        print("  [Block E] PASS")
        return {"sharedUrl": shared_url, "restored3d": restored_3d}
    finally:
        ctx.close()


# ---------------------------------------------------------------------------
# Block F (#36, #37): Flood Comparison, Parity, Race Test, Trace, Storm Exercise
# ---------------------------------------------------------------------------
def run_block_f(browser: Browser, base_url: str) -> dict[str, Any]:
    print("\n=== Block F (#36, #37): 4 barriers + all 3D/2D parity, <=200ms settle, race test, trace, storm exercise ===")
    ctx = browser.new_context(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
    try:
        page = ctx.new_page()
        page.set_default_timeout(120000)
        errors = install_offline_external_guard(page)

        open_local_3d(page, base_url + "?mode=desktop")
        page.click('#public-modes [data-workspace="simulate"]')
        page.evaluate("__PTOWN_APP__.setDatum('NAVD88'); __PTOWN_APP__.applyTideNAVD88(9.5);")

        # 1. All 4 individual barriers + all: 3D vs 2D parity (buildings, roads, assessed parcel value)
        cases = [
            (["ryder_dune"], "ryder_dune", [255, 105, 618294780]),
            (["west_end_barriers"], "west_end_barriers", [276, 99, 663797680]),
            (["long_point_dike"], "long_point_dike", [333, 126, 819421000]),
            (["east_end_corridor"], "east_end_corridor", [232, 93, 630659880]),
            (["ryder_dune", "west_end_barriers", "long_point_dike", "east_end_corridor"], "all", [39, 37, 85384200]),
        ]
        parity_3d = {}
        for active, key, expected in cases:
            sc = page.evaluate(
                """async (ids) => {
                    await __PTOWN_APP__.applyScenarios(ids);
                    const s = __PTOWN_APP__.floodEngine.getLastScorecard();
                    return [s.floodedBuildings, s.floodedRoadSegs, s.exposedValUsd];
                }""",
                active,
            )
            assert sc == expected, (key, sc, expected)
            parity_3d[key] = sc

        # <= 200 ms scorecard settle verification on tide slider
        settle_ms = page.evaluate("""() => new Promise(resolve => {
            const slider = document.getElementById('tide-slider');
            const t0 = performance.now();
            slider.value = '11.50';
            slider.dispatchEvent(new Event('input', { bubbles: true }));
            slider.dispatchEvent(new Event('change', { bubbles: true }));
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - t0)));
        })""")
        assert settle_ms <= 200, f"Scorecard settle took {settle_ms:.1f} ms > 200 ms"

        # Reset to 9.5 ft and test MC-FRM disclaimer
        page.evaluate("__PTOWN_APP__.applyTideNAVD88(9.5)")
        page.click('[data-flood-mode="mcfrm2030"]')
        expect(page.locator("#compare-counts")).to_contain_text("MC-FRM probability layers exclude project effects")
        expect(page.locator("#sc-mit-row")).to_contain_text("Connected Surge mode")
        page.click('[data-flood-mode="connected"]')

        # Rapid project/tide race-condition test: delay ryder_dune fetch, switch to Baseline, release delayed fetch -> Baseline must win
        page.evaluate("__PTOWN_APP__.applyScenarios([])")
        # Clear scenario cache via fresh page with route interception
        page_race = ctx.new_page()
        page_race.set_default_timeout(120000)
        install_offline_external_guard(page_race)
        ryder_hold: list[Any] = []

        def hold_ryder(route):
            if len(ryder_hold) < 2:
                ryder_hold.append(route)
            else:
                route.continue_()

        page_race.route("**/data/flood/scenarios/ryder_dune_*.bin", hold_ryder)
        open_local_3d(page_race, base_url + "?mode=desktop")
        page_race.click('#public-modes [data-workspace="simulate"]')
        page_race.evaluate("__PTOWN_APP__.setDatum('NAVD88'); __PTOWN_APP__.applyTideNAVD88(9.5);")
        page_race.click("#compare-ryder")
        page_race.wait_for_timeout(100)
        page_race.click("#compare-base")
        for r in ryder_hold:
            r.continue_()
        page_race.wait_for_timeout(400)
        race_res = page_race.evaluate("""() => {
            const s = __PTOWN_APP__.floodEngine.getLastScorecard();
            return { scenarios: s.activeScenarios, flooded: s.floodedBuildings };
        }""")
        assert race_res == {"scenarios": [], "flooded": 352}, f"Stale delayed scenario overwrote newer baseline: {race_res}"
        page_race.close()

        # Trace rising water to property: waterfront, inland, multi-building parcel, missing match, quantization boundary, MC-FRM/rain omission
        trace_res = page.evaluate("""async () => {
            const app = __PTOWN_APP__;
            const exp = app.floodEngine.exposure.buildings;
            const bldgs = app.townBuildings.buildings;
            const byId = new Map(bldgs.map(b => [b.id, b]));
            const wf = exp.find(b => b.minReach <= 9.5 && b.scenarios.ryder_dune > 9.5);
            const inland = exp.find(b => b.minReach > 20);
            const counts = new Map();
            for (const b of exp) if (b.locId) counts.set(b.locId, (counts.get(b.locId) || 0) + 1);
            const multi = exp.find(b => b.locId && counts.get(b.locId) >= 2);
            const quant = exp.find(b => b.id === '308006_866051') || wf;

            await app.applyScenarios([]);
            app.applyTideNAVD88(9.5);
            app.inspector.open({ inspKey: 'townBuilding', customData: byId.get(wf.id) }, app.state);
            const wfBaseTxt = document.getElementById('compare-property').textContent;
            const wfBasePath = app.floodEngine.traceBuilding(byId.get(wf.id)).length;
            await app.applyScenarios(['ryder_dune']);
            const wfRyderTxt = document.getElementById('compare-property').textContent;
            const wfRyderPath = app.floodEngine.traceBuilding(byId.get(wf.id)).length;

            await app.applyScenarios([]);
            app.inspector.open({ inspKey: 'townBuilding', customData: byId.get(inland.id) }, app.state);
            const inlandTxt = document.getElementById('compare-property').textContent;

            app.inspector.open({ inspKey: 'townBuilding', customData: byId.get(multi.id) }, app.state);
            const multiHidden = document.getElementById('parcel-label').hidden;
            const multiOpts = document.getElementById('parcel-building').options.length;

            // Missing match (landmark/non-building)
            window.dispatchEvent(new CustomEvent('property-selection', { detail: { id: 'missing-bldg', addr: 'Nowhere' } }));
            const missingTxt = document.getElementById('compare-property').textContent;

            // Quantization boundary lowering across scaleI16/2
            app.applyTideNAVD88(quant.minReach + 0.01);
            const qUpper = app.floodEngine.traceBuilding(byId.get(quant.id)).length;
            app.applyTideNAVD88(quant.minReach);
            const qLower = app.floodEngine.traceBuilding(byId.get(quant.id)).length;

            // Omitted on MC-FRM and rain-only
            app.applyTideNAVD88(0);
            await app.applyRainfall(6);
            const rainPath = app.floodEngine.traceBuilding(byId.get(wf.id)).length;
            await app.applyRainfall(0);
            await app.applyFloodMode('mcfrm2030');
            const mcfrmPath = app.floodEngine.traceBuilding(byId.get(wf.id)).length;
            await app.applyFloodMode('connected');

            return { wfBaseTxt, wfBasePath, wfRyderTxt, wfRyderPath, inlandTxt, multiHidden, multiOpts, missingTxt, qUpper, qLower, rainPath, mcfrmPath };
        }""")
        assert trace_res["wfBasePath"] > 1 and "illustrative coastal connection" in trace_res["wfBaseTxt"], trace_res
        assert trace_res["wfRyderPath"] == 0 and "Below coastal threshold" in trace_res["wfRyderTxt"], trace_res
        assert "Below coastal threshold" in trace_res["inlandTxt"], trace_res
        assert not trace_res["multiHidden"] and trace_res["multiOpts"] >= 2, trace_res
        assert "No exposure match" in trace_res["missingTxt"], trace_res
        assert trace_res["qUpper"] > 1 and trace_res["qLower"] == 0, trace_res
        assert trace_res["rainPath"] == 0 and trace_res["mcfrmPath"] == 0, trace_res

        # Storm exercise: Play, Pause, Step, Scrub, Reset + 2D agreement
        page.click("#exercise-panel summary")
        page.click("#exercise-play")
        page.wait_for_timeout(350)
        page.click("#exercise-play")  # Pause
        page.click("#exercise-next")
        page.click("#exercise-back")
        page.evaluate("""() => {
            const s = document.getElementById('exercise-index');
            s.value = '30';
            s.dispatchEvent(new Event('input', { bubbles: true }));
        }""")
        expect(page.locator("#exercise-time")).to_contain_text("13.50 ft NAVD88")
        ex_score_3d = page.evaluate("__PTOWN_APP__.floodEngine.getLastScorecard().floodedBuildings")
        assert ex_score_3d == 1051, ex_score_3d
        page.click("#exercise-reset")
        expect(page.locator("#exercise-time")).to_contain_text("4.00 ft NAVD88")

        # 2D parity across all 4 barriers + all and storm exercise tide (13.50 ft)
        page.goto(base_url + "?map=2d", wait_until="domcontentloaded")
        expect(page.locator("#map-results")).not_to_be_empty(timeout=20000)
        page.click("#map-nine")
        for _, key, expected in cases:
            page.select_option("#map-project", key)
            txt = page.inner_text("#map-results")
            assert f"→ {expected[0]:,}" in txt or f"→ {expected[0]}" in txt, (key, txt)
            assert f"→ {expected[1]}" in txt, (key, txt)
            assert f"→ ${expected[2]:,}" in txt, (key, txt)

        page.select_option("#map-project", "")
        page.fill("#map-level", "13.50")
        page.press("#map-level", "Enter")
        expect(page.locator("#map-results")).to_contain_text("1,051")
        assert not errors, errors
        print(f"  [Block F] PASS (settle={settle_ms:.1f} ms)")
        return {"parity3d": parity_3d, "settleMs": round(settle_ms, 2), "trace": trace_res}
    finally:
        ctx.close()


# ---------------------------------------------------------------------------
# Block G (#39): 3D Offline Open under /macmillan/ Subpath
# ---------------------------------------------------------------------------
def run_block_g(browser: Browser, subpath_url: str, manifest_override: dict[str, Any]) -> dict[str, Any]:
    print("\n=== Block G (#39): 3D offline open under /macmillan/, skip-prep zero SW/bulk, offline metrics, manifest refresh ===")
    ctx = browser.new_context(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
    try:
        # 1. Skipping preparation triggers zero SW registration and zero bulk download
        page = ctx.new_page()
        page.set_default_timeout(120000)
        errors = install_offline_external_guard(page)
        reqs: list[str] = []
        page.on("request", lambda r: reqs.append(urlsplit(r.url).path))
        open_local_3d(page, subpath_url + "?mode=desktop")
        sw_regs = page.evaluate("async () => (await navigator.serviceWorker.getRegistrations()).length")
        assert sw_regs == 0, f"Unexpected SW registration without preparation: {sw_regs}"
        assert not any(p.endswith("/meeting.json") or p.endswith("/meeting-sw.js") for p in reqs), reqs

        # 2. Prepare offline copy under /macmillan/
        page.click("#btn-views")
        page.click("#meeting-pack summary")
        page.locator("#meeting-pack .install:enabled").wait_for(state="visible", timeout=15000)
        page.click("#meeting-pack .install")
        page.wait_for_function(
            "() => document.querySelector('#meeting-pack .saved')?.textContent.includes('Ready')",
            timeout=120000,
        )
        prep_metrics = page.evaluate("""async () => {
            const pack = await (await caches.match(new URL('meeting-active', location.href))).json();
            const res = performance.getEntriesByType('resource').filter(e => e.name.startsWith(location.origin));
            const transferBytes = res.reduce((sum, e) => sum + (e.transferSize || 0), 0);
            const est = await navigator.storage.estimate();
            return {
                version: pack.version,
                packBytes: pack.bytes,
                packFiles: pack.files.length,
                transferBytes,
                storageUsageBytes: est.usage ?? null,
            };
        }""")
        page.close()

        # 3. Go offline and reopen GLOBE -> PIER -> RYDER +9.50 -> 352->255 in 3D!
        ctx.set_offline(True)
        offline_page = ctx.new_page()
        offline_page.set_default_timeout(120000)
        offline_errors = install_offline_external_guard(offline_page)
        t0 = time.perf_counter()
        offline_page.goto(subpath_url, wait_until="domcontentloaded")
        expect(offline_page.locator("#earth-pier")).to_be_visible(timeout=30000)
        offline_page.click("#earth-pier")
        offline_page.wait_for_function(
            "() => !!window.__PTOWN_APP__?.floodEngine && getComputedStyle(document.getElementById('world-map')).visibility === 'hidden'",
            timeout=60000,
        )
        offline_3d_startup_ms = round((time.perf_counter() - t0) * 1000)
        if offline_page.locator("#local-tools").is_visible():
            offline_page.click("#local-tools")

        # Must be 3D, NOT 2D fallback
        assert offline_page.locator("#waterfront-map").count() == 0
        assert offline_page.evaluate("!__PTOWN_APP__.sceneCtx.renderer.getContext().isContextLost()")

        offline_scores = offline_page.evaluate("""async () => {
            const app = __PTOWN_APP__;
            app.setDatum('NAVD88');
            app.applyTideNAVD88(9.5);
            await app.applyScenarios(['ryder_dune']);
            const sc = app.floodEngine.getLastScorecard();
            document.getElementById('btn-views').click();
            document.getElementById('share-view').click();
            const link = document.querySelector('#explore-tools input[readonly]').value;
            return { counts: [sc.baselineFloodedBuildings, sc.floodedBuildings], link };
        }""")
        assert offline_scores["counts"] == [352, 255], offline_scores
        assert "/macmillan/?view=1." in offline_scores["link"], offline_scores

        # Reopen in-scope ?view= link while still offline -> restores 352->255 in 3D
        open_local_3d(offline_page, offline_scores["link"])
        assert offline_page.evaluate("""() => {
            const s = __PTOWN_APP__.floodEngine.getLastScorecard();
            return [s.baselineFloodedBuildings, s.floodedBuildings];
        }""") == [352, 255]
        assert not offline_errors, offline_errors

        # 4. Back online: simulate deployment manifest refresh -> updates copy cleanly
        ctx.set_offline(False)
        manifest_override["patch"] = {"version": "refresh-v2", "terrain": "2026-12-14T00:00:00Z"}
        offline_page.evaluate("window.dispatchEvent(new Event('online'))")
        offline_page.click("#btn-views")
        offline_page.click("#meeting-pack summary")
        offline_page.wait_for_function(
            "() => document.querySelector('#meeting-pack [role=status]')?.textContent.includes('refresh-v2')",
            timeout=20000,
        )
        offline_page.click("#meeting-pack .install")
        offline_page.wait_for_function(
            "() => document.querySelector('#meeting-pack .saved')?.textContent.includes('Ready · refresh-v2')",
            timeout=120000,
        )
        # Cleanup offline pack
        offline_page.click("#meeting-pack .remove")
        offline_page.wait_for_function(
            "() => document.querySelector('#meeting-pack .saved')?.textContent.includes('No saved')",
            timeout=20000,
        )
        assert not errors, errors
        metrics = {
            **prep_metrics,
            "offline3dStartupMs": offline_3d_startup_ms,
        }
        print(f"  [Block G] PASS ({metrics})")
        return metrics
    finally:
        manifest_override["patch"] = None
        ctx.close()


# ---------------------------------------------------------------------------
# Block H (#41, #42, #43): Pier Cutaway, Profile Measurements, Proposal & Inspection
# ---------------------------------------------------------------------------
def run_block_h(browser: Browser, base_url: str) -> dict[str, Any]:
    print("\n=== Block H (#41, #42, #43): Cutaway presets/tides, pick exclusion, toggle invariance/leaks/ROI, proposal, profile ===")
    ctx = browser.new_context(viewport={"width": 1366, "height": 768}, has_touch=True, reduced_motion="reduce")
    try:
        page = ctx.new_page()
        page.set_default_timeout(120000)
        errors = install_offline_external_guard(page)

        open_local_3d(page, base_url + "?mode=desktop")
        page.click('#public-modes [data-workspace="inspect"]')

        # Baseline ROI export & Measure 3D invariance check before cutaway
        roi_before = page.evaluate("""async () => {
            const app = __PTOWN_APP__;
            const res = await app.roiExport.exportRoi('pier', 'glb', { includeTerrainRoads: false });
            app.measure.setActive(true);
            app.measure.addPoint(new app.sceneCtx.camera.position.constructor(100, 12, 700), 'NAVD88');
            app.measure.addPoint(new app.sceneCtx.camera.position.constructor(130, 12, 740), 'NAVD88');
            const mText = document.getElementById('measure-text').textContent;
            app.measure.setActive(false);
            return { tris: res.triangleCount, meshes: res.meshCount, bytes: res.byteLength, mText };
        }""")

        # Open Pier cutaway
        page.click("#inspect-tools details.pier-profile summary")
        expect(page.locator("#inspect-tools details.pier-profile[open]")).to_be_visible()

        # Presets: Approach (14, curved), Main deck (47), T-Head (65) at low & high tide
        for bent_id, label in [("14", "Bent 14"), ("47", "Bent 47"), ("65", "Bent 65")]:
            page.click(f'#inspect-tools [data-bent="{bent_id}"]')
            expect(page.locator("#inspect-tools details.pier-profile strong")).to_contain_text(label)

        # High vs low tide in cutaway: deck stays fixed, floats move
        page.evaluate("__PTOWN_APP__.applyTideNAVD88(-4.95)")
        low_y = page.evaluate("""() => ({
            deckY: __PTOWN_APP__.sceneCtx.layers.getLayer('pierDeck').children[0].position.y,
            floatY: __PTOWN_APP__.pier.floatGroups.north_marina.position.y,
        })""")
        page.evaluate("__PTOWN_APP__.applyTideNAVD88(7.5)")
        high_y = page.evaluate("""() => ({
            deckY: __PTOWN_APP__.sceneCtx.layers.getLayer('pierDeck').children[0].position.y,
            floatY: __PTOWN_APP__.pier.floatGroups.north_marina.position.y,
        })""")
        assert low_y["deckY"] == high_y["deckY"], (low_y, high_y)
        assert high_y["floatY"] > low_y["floatY"] + 10.0, (low_y, high_y)

        # Hidden-face raycast pick exclusion: clipped front face never blocks picking behind plane
        page.click('#inspect-tools [data-bent="47"]')
        page.wait_for_timeout(150)
        pick_check = page.evaluate("""() => {
            const app = __PTOWN_APP__;
            const { raycaster, camera, renderer } = app.sceneCtx;
            const plane = renderer.clippingPlanes[0];
            if (!plane) return { hasPlane: false };
            for (const y of [-0.05, 0, 0.05, 0.1, -0.15]) {
                for (const x of [-0.1, 0.1, 0]) {
                    raycaster.setFromCamera({ x, y }, camera);
                    const rawHits = raycaster.intersectObjects(app.pier.clickableObjects, false);
                    const negHits = rawHits.filter(h => plane.distanceToPoint(h.point) < 0);
                    const posHits = rawHits.filter(h => plane.distanceToPoint(h.point) >= 0);
                    if (negHits.length > 0 && posHits.length > 0) {
                        const rect = renderer.domElement.getBoundingClientRect();
                        return {
                            hasPlane: true,
                            firstHitOnly: raycaster.firstHitOnly,
                            clippedCount: negHits.length,
                            visibleCount: posHits.length,
                            clientX: rect.left + (x * 0.5 + 0.5) * rect.width,
                            clientY: rect.top + (-y * 0.5 + 0.5) * rect.height,
                        };
                    }
                }
            }
            return { hasPlane: true, firstHitOnly: raycaster.firstHitOnly, clippedCount: 0, visibleCount: 0 };
        }""")
        assert pick_check["hasPlane"] and pick_check["firstHitOnly"] is False, pick_check
        assert pick_check["clippedCount"] > 0 and pick_check["visibleCount"] > 0, pick_check
        page.mouse.click(pick_check["clientX"], pick_check["clientY"])
        expect(page.locator("#inspector")).to_be_visible(timeout=5000)
        page.click("#insp-close")

        # Cutaway p95 frame time & render calls
        cutaway_frames = sample_frame_times(page, 30)

        # Verify ROI GLB export is NOT cropped even while cutaway is open
        roi_during_cutaway = page.evaluate("""async () => {
            const res = await __PTOWN_APP__.roiExport.exportRoi('pier', 'glb', { includeTerrainRoads: false });
            return { tris: res.triangleCount, meshes: res.meshCount, bytes: res.byteLength };
        }""")
        assert roi_during_cutaway["tris"] == roi_before["tris"] and roi_during_cutaway["meshes"] == roi_before["meshes"], (roi_before, roi_during_cutaway)

        # Repeated toggling of Cutaway + X-ray + Bathymetry -> check WebGL memory, stale clipping, Measure 3D & ROI invariance
        # Run 1 warmup cycle so lazy-loaded layers (townXray) & shaders are initialized before measuring leak stability.
        page.click('#inspect-tools details.pier-profile button:has-text("Close section")')
        for cycle in range(5):
            page.click("#inspect-tools details.pier-profile summary")
            page.click('#mode-grid [data-mode="xray"]')
            page.click('#mode-grid [data-mode="bathy"]')
            page.click('#mode-grid [data-mode="realistic"]')
            page.click('#inspect-tools details.pier-profile button:has-text("Close section")')
            if cycle == 0:
                page.wait_for_timeout(150)
                mem_baseline = page.evaluate("""() => {
                    const m = __PTOWN_APP__.sceneCtx.renderer.info.memory;
                    return { geoms: m.geometries, textures: m.textures, progs: __PTOWN_APP__.sceneCtx.renderer.info.programs?.length ?? 0 };
                }""")

        after_toggles = page.evaluate("""async () => {
            const app = __PTOWN_APP__;
            const m = app.sceneCtx.renderer.info.memory;
            const progs = app.sceneCtx.renderer.info.programs?.length ?? 0;
            app.townXray.setVisible(false);
            const res = await app.roiExport.exportRoi('pier', 'glb', { includeTerrainRoads: false });
            app.measure.setActive(true);
            app.measure.addPoint(new app.sceneCtx.camera.position.constructor(100, 12, 700), 'NAVD88');
            app.measure.addPoint(new app.sceneCtx.camera.position.constructor(130, 12, 740), 'NAVD88');
            const mText = document.getElementById('measure-text').textContent;
            app.measure.setActive(false);
            return {
                clipCount: app.sceneCtx.renderer.clippingPlanes.length,
                firstHitOnly: app.sceneCtx.raycaster.firstHitOnly,
                geoms: m.geometries,
                textures: m.textures,
                progs,
                tris: res.triangleCount,
                meshes: res.meshCount,
                bytes: res.byteLength,
                mText,
            };
        }""")
        assert after_toggles["clipCount"] == 0 and after_toggles["firstHitOnly"] is True, after_toggles
        assert after_toggles["geoms"] == mem_baseline["geoms"], (mem_baseline, after_toggles)
        assert after_toggles["textures"] == mem_baseline["textures"], (mem_baseline, after_toggles)
        assert after_toggles["progs"] == mem_baseline["progs"], (mem_baseline, after_toggles)
        assert after_toggles["tris"] == roi_before["tris"] and after_toggles["meshes"] == roi_before["meshes"], (roi_before, after_toggles)
        assert after_toggles["mText"] == roi_before["mText"], (roi_before, after_toggles)

        # Lazy modernization creation on Proposed & Existing <-> Proposed at fixed camera/station/tide
        page.click("#inspect-tools details.pier-profile summary")
        assert page.evaluate("__PTOWN_APP__.sceneCtx.layers.getLayer('modernization').children.length") == 0
        cam_fixed_before = page.evaluate("""() => {
            const c = __PTOWN_APP__.sceneCtx.controls;
            return [c.tTarget.x, c.tTarget.y, c.tTarget.z, c.tRadius, c.tTheta, c.tPhi, __PTOWN_APP__.state.waterLevelNAVD88];
        }""")
        page.click('#inspect-tools details.pier-profile button:has-text("Proposed")')
        assert page.evaluate("__PTOWN_APP__.sceneCtx.layers.getLayer('modernization').children.length") > 0
        assert page.evaluate("__PTOWN_APP__.sceneCtx.layers.isVisible('modernization')") is True
        page.click('#inspect-tools details.pier-profile button:has-text("Existing")')
        assert page.evaluate("__PTOWN_APP__.sceneCtx.layers.isVisible('modernization')") is False
        cam_fixed_after = page.evaluate("""() => {
            const c = __PTOWN_APP__.sceneCtx.controls;
            return [c.tTarget.x, c.tTarget.y, c.tTarget.z, c.tRadius, c.tTheta, c.tPhi, __PTOWN_APP__.state.waterLevelNAVD88];
        }""")
        assert cam_fixed_before == cam_fixed_after, (cam_fixed_before, cam_fixed_after)

        # Inspect zone vs Equipment vs pierSupport distinction
        page.click('#inspect-tools .profile-actions button:has-text("Inspect zone")')
        expect(page.locator("#insp-body")).to_contain_text("Zone condition")
        eq_btn = page.locator('#inspect-tools .profile-actions button:has-text("Equipment")')
        if eq_btn.count() > 0 and eq_btn.is_enabled():
            eq_btn.click()
            assert page.evaluate("__PTOWN_APP__.inspector.selectedId()?.startsWith('infra:')")
            expect(page.locator("#insp-body")).to_contain_text("Simulated")
        page.evaluate("""() => {
            const pt = __PTOWN_APP__.sceneCtx.controls.target.clone();
            __PTOWN_APP__.inspector.open({ inspKey: 'pierSupport', customData: 'Pier pile', hitPoint: pt, instanceId: 0 }, __PTOWN_APP__.state);
        }""")
        expect(page.locator("#insp-body")).to_contain_text("No individual assessment or inspection date available for this component")

        # Profile offset drag, aria attributes, interaction latency, ?view= restore + 2D schematic agreement
        offset_slider = page.locator('#inspect-tools input[aria-label="Sample offset in feet"]')
        lat_ms = page.evaluate("""() => {
            const t0 = performance.now();
            const s = document.querySelector('#inspect-tools input[aria-label="Sample offset in feet"]');
            s.value = '-15';
            s.dispatchEvent(new Event('input', { bubbles: true }));
            return performance.now() - t0;
        }""")
        assert offset_slider.get_attribute("aria-valuetext") == "-15 feet"
        out_3d = page.locator('#inspect-tools details.pier-profile output[aria-live="polite"]').inner_text()
        assert "Offset -15 ft" in out_3d, out_3d

        page.click("#btn-views")
        page.click("#share-view")
        sec_url = page.locator("#explore-tools input[readonly]").input_value()

        # Restore in 3D & 2D schematic and compare output readings
        open_local_3d(page, sec_url)
        page.click('#public-modes [data-workspace="inspect"]')
        expect(page.locator('#inspect-tools details.pier-profile output[aria-live="polite"]')).to_have_text(out_3d, timeout=10000)
        page.goto(sec_url + "&map=2d", wait_until="domcontentloaded")
        expect(page.locator("#map-section output")).to_have_text(out_3d, timeout=20000)

        assert not errors, errors
        metrics = {"cutawayFrames": cutaway_frames, "offsetLatencyMs": round(lat_ms, 2)}
        print(f"  [Block H] PASS ({metrics})")
        return metrics
    finally:
        ctx.close()


# ---------------------------------------------------------------------------
# Block I (#45): 60s Harbor Replay (Summer & Winter)
# ---------------------------------------------------------------------------
def run_block_i(browser: Browser, base_url: str) -> dict[str, Any]:
    print("\n=== Block I (#45): Summer & Winter 60s replay, Play/Pause/Seek/Time/Restart, camera/alert isolation, ?view= restore, buffer check ===")
    ctx = browser.new_context(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
    try:
        page = ctx.new_page()
        page.set_default_timeout(120000)
        errors = install_offline_external_guard(page)

        open_local_3d(page, base_url + "?mode=desktop")
        # Set session tide, flood & simulated fault BEFORE starting replay
        page.evaluate("""async () => {
            const app = __PTOWN_APP__;
            app.setDatum('NAVD88');
            app.applyTideNAVD88(9.5);
            await app.applyScenarios(['ryder_dune']);
            app.infraAlerts.triggerScenario('ice_machine_fault');
        }""")
        page.click('#public-modes [data-workspace="simulate"]')
        page.click('[data-tab-btn="marine"]')

        day_sel = page.locator('#marine-tools select[aria-label="Harbor day"]')
        play_btn = page.locator('#marine-tools [data-play]')
        seek_slider = page.locator('#marine-tools input[aria-label="Seek harbor day"]')
        time_input = page.locator('#marine-tools input[aria-label="Eastern local time"]')
        reset_btn = page.locator('#marine-tools [data-reset]')
        exit_btn = page.locator('#marine-tools [data-exit]')
        out_el = page.locator('#marine-tools output')

        # Select Summer (2024-07-15)
        day_sel.select_option("2024-07-15")
        expect(out_el).to_contain_text("EDT", timeout=15000)
        assert page.locator('#marine-tools select[aria-label="Playback speed"]').input_value() == "1440"

        # Play -> verify clock advances -> Pause
        play_btn.click()
        expect(play_btn).to_have_text("Pause")
        t_start = out_el.inner_text()
        page.wait_for_timeout(350)
        t_mid = out_el.inner_text()
        assert t_mid != t_start, f"Replay clock did not advance during Play: {t_start}"
        play_btn.click()
        expect(play_btn).to_have_text("Play")

        # Seek slider & Time picker & Restart
        page.evaluate("""() => {
            const s = document.querySelector('#marine-tools input[aria-label="Seek harbor day"]');
            s.value = '21600';
            s.dispatchEvent(new Event('input', { bubbles: true }));
        }""")
        expect(out_el).to_contain_text("06:00:00 EDT")

        # Missing wind direction in 2024-07-15 at 18:00:00 EDT (sec 64800)
        page.evaluate("""() => {
            const s = document.querySelector('#marine-tools input[aria-label="Seek harbor day"]');
            s.value = '64800';
            s.dispatchEvent(new Event('input', { bubbles: true }));
        }""")
        expect(out_el).to_contain_text("wind direction unavailable (illustrative)")

        time_input.fill("12:00:00")
        time_input.dispatch_event("change")
        expect(out_el).to_contain_text("12:00:00 EDT")

        # Free navigation during playback
        play_btn.click()
        cam_before_nav = page.evaluate("__PTOWN_APP__.sceneCtx.controls.tRadius")
        canvas = page.locator("#canvas-wrap canvas")
        box = canvas.bounding_box()
        assert box is not None
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        page.mouse.wheel(0, -180)
        page.wait_for_timeout(150)
        cam_after_nav = page.evaluate("__PTOWN_APP__.sceneCtx.controls.tRadius")
        assert cam_after_nav < cam_before_nav, (cam_before_nav, cam_after_nav)
        play_btn.click()

        # Switch season at same local time preserving camera
        # Missing wind direction in 2024-07-15 at 18:00:00 EDT (sec 64800)
        page.evaluate("""() => {
            const s = document.querySelector('#marine-tools input[aria-label="Seek harbor day"]');
            s.value = '64800';
            s.dispatchEvent(new Event('input', { bubbles: true }));
        }""")
        expect(out_el).to_contain_text("wind direction unavailable (illustrative)")

        time_input.fill("12:00:00")
        time_input.dispatch_event("change")
        cam_pre_season = page.evaluate("""() => {
            const c = __PTOWN_APP__.sceneCtx.controls;
            return [c.tTarget.x, c.tTarget.y, c.tTarget.z, c.tRadius, c.tTheta, c.tPhi];
        }""")
        day_sel.select_option("2024-12-21")
        expect(out_el).to_contain_text("12:00:00 EST", timeout=15000)
        cam_post_season = page.evaluate("""() => {
            const c = __PTOWN_APP__.sceneCtx.controls;
            return [c.tTarget.x, c.tTarget.y, c.tTarget.z, c.tRadius, c.tTheta, c.tPhi];
        }""")
        assert cam_pre_season == cam_post_season, (cam_pre_season, cam_post_season)

        # Verify session tide, flood scorecard & alerts remain untouched during replay
        session_intact = page.evaluate("""() => {
            const app = __PTOWN_APP__;
            const sc = app.floodEngine.getLastScorecard();
            return {
                tide: app.state.waterLevelNAVD88,
                counts: [sc.baselineFloodedBuildings, sc.floodedBuildings],
                alarms: app.infraAlerts.getSummary().alarmCount,
            };
        }""")
        assert session_intact == {"tide": 9.5, "counts": [352, 255], "alarms": 1}, session_intact

        # Zero growing buffers across repeated 24h seeks / loops (after network/tile uploads settle)
        page.wait_for_load_state("networkidle", timeout=15000)
        for k in range(24):
            sec = (k * 3600) % 86400
            page.evaluate(
                """(sec) => {
                    const s = document.querySelector('#marine-tools input[aria-label="Seek harbor day"]');
                    s.value = String(sec);
                    s.dispatchEvent(new Event('input', { bubbles: true }));
                }""",
                sec,
            )
        page.wait_for_timeout(150)
        mem_before = page.evaluate("""() => {
            const m = __PTOWN_APP__.sceneCtx.renderer.info.memory;
            return { geoms: m.geometries, textures: m.textures };
        }""")
        for k in range(24):
            sec = (k * 3600) % 86400
            page.evaluate(
                """(sec) => {
                    const s = document.querySelector('#marine-tools input[aria-label="Seek harbor day"]');
                    s.value = String(sec);
                    s.dispatchEvent(new Event('input', { bubbles: true }));
                }""",
                sec,
            )
        page.wait_for_timeout(150)
        mem_after = page.evaluate("""() => {
            const m = __PTOWN_APP__.sceneCtx.renderer.info.memory;
            return { geoms: m.geometries, textures: m.textures };
        }""")
        assert mem_after == mem_before, (mem_before, mem_after)

        # Restart & ?view= share/restore
        reset_btn.click()
        expect(out_el).to_contain_text("00:00:00 EST")
        page.evaluate("""() => {
            const s = document.querySelector('#marine-tools input[aria-label="Seek harbor day"]');
            s.value = '43200';
            s.dispatchEvent(new Event('input', { bubbles: true }));
        }""")
        page.click("#btn-views")
        page.click("#share-view")
        replay_url = page.locator("#explore-tools input[readonly]").input_value()
        open_local_3d(page, replay_url)
        page.click('#public-modes [data-workspace="simulate"]')
        page.click('[data-tab-btn="marine"]')
        expect(page.locator("#marine-tools output")).to_contain_text("12:00:00 EST", timeout=15000)

        # Return to session restores water & exits replay
        page.click('#marine-tools [data-exit]')
        expect(page.locator("#marine-tools div")).to_be_hidden()
        assert abs(page.evaluate("__PTOWN_APP__.water.material.uniforms.uWaterLevel.value") - 9.5) < 1e-4

        # Verify missing hourly weather record (!wx) explicitly surfaces "weather record unavailable"
        def drop_first_wx(route):
            resp = route.fetch()
            data = resp.json()
            data["weather"] = data["weather"][1:]
            route.fulfill(response=resp, json=data)

        page.route("**/data/replay/2024-07-15.json", drop_first_wx)
        day_sel.select_option("2024-07-15")
        expect(out_el).to_contain_text("weather record unavailable", timeout=15000)
        page.click('#marine-tools [data-exit]')

        assert not errors, errors
        print("  [Block I] PASS")
        return {"memBefore": mem_before, "memAfter": mem_after, "sessionIntact": session_intact}
    finally:
        ctx.close()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default=DEFAULT_URL, help="Preview URL ending in /")
    parser.add_argument("--executable", default=os.environ.get("CHROME_BIN"), help="Chromium executable path")
    parser.add_argument("--blocks", default="A,B,C,D,E,F,G,H,I", help="Comma-separated block letters to run")
    parser.add_argument("--out", type=Path, help="Optional path to write JSON metrics summary")
    args = parser.parse_args()

    base_url = args.url.rstrip("/") + "/"
    selected = {b.strip().upper() for b in args.blocks.split(",") if b.strip()}
    subpath_url, manifest_override, proxy = start_subpath_proxy(base_url)

    report: dict[str, Any] = {"baseUrl": base_url, "subpathUrl": subpath_url, "blocks": {}}
    try:
        with sync_playwright() as p:
            launch_kwargs: dict[str, Any] = {"args": ["--enable-unsafe-swiftshader"]}
            if args.executable:
                launch_kwargs["executable_path"] = args.executable
            browser = p.chromium.launch(**launch_kwargs)
            try:
                if "A" in selected:
                    report["blocks"]["A"] = run_block_a(browser, base_url)
                if "B" in selected:
                    report["blocks"]["B"] = run_block_b(browser, base_url)
                if "C" in selected:
                    report["blocks"]["C"] = run_block_c(browser, base_url)
                if "D" in selected:
                    report["blocks"]["D"] = run_block_d(browser, base_url)
                if "E" in selected:
                    report["blocks"]["E"] = run_block_e(browser, subpath_url)
                if "F" in selected:
                    report["blocks"]["F"] = run_block_f(browser, base_url)
                if "G" in selected:
                    report["blocks"]["G"] = run_block_g(browser, subpath_url, manifest_override)
                if "H" in selected:
                    report["blocks"]["H"] = run_block_h(browser, base_url)
                if "I" in selected:
                    report["blocks"]["I"] = run_block_i(browser, base_url)
            finally:
                browser.close()
    finally:
        proxy.shutdown()
        proxy.server_close()

    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    print("\nRELEASE FLOWS SUMMARY:", json.dumps(report, indent=2))
    print("ALL SELECTED RELEASE FLOW CHECKS PASSED!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
