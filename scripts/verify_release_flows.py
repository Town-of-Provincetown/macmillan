#!/usr/bin/env python3
"""
Chromium/Playwright release verification suite for the Digital Twin.

  A  Adaptive layout and graphics detection, localStorage, URL overrides, zoom non-oscillation
  B  Graphics loss and offline notices
  C  Pier and Scenarios screens, feature checklist, layout, map controls, layer groups
  D  Lighting and water (Approach/Waterfront/T-Head x Dawn/Noon/Sunset/Night, Balanced/High, analysis)
  E  Scenario addresses and old view links (/macmillan/ subpath, notices, ?asset=)
  F  All 4 barriers + all, <=200ms settle, race test, trace, storm exercise
  H  Pier cutaway presets/tides, hidden-face pick exclusion, toggle invariance/leaks, proposal, profile
"""

from __future__ import annotations

import argparse
import base64
import functools
import http.server
import json
import os
import re
import socketserver
import sys
import threading
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from playwright.sync_api import Browser, Page, sync_playwright, expect


DEFAULT_URL = "http://127.0.0.1:4173/"
SUBPATH_PREFIX = "/macmillan"
SUN_HOURS = {"dawn": 6.0, "noon": 12.0, "sunset": 18.5, "night": 22.0}


class _ThreadedTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True


class _SubpathProxyHandler(http.server.BaseHTTPRequestHandler):
    def __init__(self, *args, upstream_base: str, **kwargs):
        self.upstream_base = upstream_base.rstrip("/")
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


def start_subpath_proxy(upstream_base: str) -> tuple[str, _ThreadedTCPServer]:
    handler = functools.partial(
        _SubpathProxyHandler,
        upstream_base=upstream_base,
    )
    server = _ThreadedTCPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return f"http://127.0.0.1:{port}{SUBPATH_PREFIX}/", server


def install_offline_external_guard(page: Page) -> list[str]:
    errors: list[str] = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.route("https://**/*", lambda route: route.abort())
    return errors


def open_local_3d(
    page: Page,
    url: str,
    *,
    timeout_ms: int = 120000,
) -> None:
    page.goto(url, wait_until="domcontentloaded")
    page.wait_for_function("() => !!window.__PTOWN_APP__", timeout=timeout_ms)
    # Wait for floodEngine & search ready
    page.wait_for_function(
        "() => !!window.__PTOWN_APP__?.floodEngine && !!window.__PTOWN_APP__?.search",
        timeout=timeout_ms,
    )


def old_view_link(base_url: str, **view: Any) -> str:
    """A link in the format that people copied before scenarios had addresses."""
    full = {"target": [-250, 15, 700], "tide": 9.5, "scenarios": [], "datum": "NAVD88", **view}
    code = base64.urlsafe_b64encode(json.dumps(full).encode()).decode().rstrip("=")
    return f"{base_url}?view=1.{code}"


def show(page: Page, screen: str) -> None:
    """Open a screen and its panel. A second press on the current screen hides the panel."""
    button = page.locator(f'#public-modes [data-workspace="{screen}"]')
    if button.get_attribute("aria-expanded") != "true":
        button.click()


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

    # 1. Touch CrOS laptop (1366x768 coarse + fine) -> must keep the normal button size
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
        open_local_3d(page, base_url)
        cros_state = page.evaluate("""() => ({
            touch: __PTOWN_APP__.screen.state.touch,
            touchClass: document.body.classList.contains('touch'),
        })""")
        assert cros_state == {"touch": False, "touchClass": False}, cros_state
        assert not errors, errors
    finally:
        ctx_cros.close()

    # 2. Laptop (1366x768), localStorage persistence, URL override precedence, zoom non-oscillation
    ctx_laptop = browser.new_context(viewport={"width": 1366, "height": 768}, has_touch=False, reduced_motion="reduce")
    try:
        page = ctx_laptop.new_page()
        page.set_default_timeout(120000)
        errors = install_offline_external_guard(page)
        open_local_3d(page, base_url)
        assert not page.evaluate("__PTOWN_APP__.screen.state.touch")

        # The picture quality choice stays after a reload, and the address wins over it.
        page.click('#perf-profile-grid [data-perf-pref="balanced"]')
        page.reload(wait_until="domcontentloaded")
        page.wait_for_function("() => !!window.__PTOWN_APP__")
        assert page.evaluate("__PTOWN_APP__.screen.state.perfPreference") == "balanced"
        page.evaluate("localStorage.setItem('ptown.perfMode', 'high')")
        open_local_3d(page, base_url + "?perf=balanced")
        assert page.evaluate("__PTOWN_APP__.screen.state.perfProfile") == "balanced"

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
        open_local_3d(page, base_url)
        board_state = page.evaluate("""() => ({
            touch: __PTOWN_APP__.screen.state.touch,
            touchClass: document.body.classList.contains('touch'),
        })""")
        assert board_state == {"touch": True, "touchClass": True}, board_state

        # Redetection on orientation/size & pointer change while preference is auto
        page.set_viewport_size({"width": 1024, "height": 768})
        page.evaluate("""() => {
            window.__MQ_CFG__.screenW = 1024;
            window.__MQ_CFG__.screenH = 768;
            window.dispatchEvent(new Event('orientationchange'));
            window.dispatchEvent(new Event('resize'));
        }""")
        page.wait_for_function("() => !__PTOWN_APP__.screen.state.touch")

        page.set_viewport_size({"width": 1366, "height": 768})
        page.evaluate("""() => {
            window.__MQ_CFG__.screenW = 1366;
            window.__MQ_CFG__.screenH = 768;
            window.dispatchEvent(new Event('orientationchange'));
        }""")
        page.wait_for_function("() => __PTOWN_APP__.screen.state.touch")

        # Fine hover attached -> redetects back to desktop
        page.evaluate("() => window.__triggerMqChange__({ fineHover: true })")
        page.wait_for_function("() => !__PTOWN_APP__.screen.state.touch")
        assert not errors, errors
    finally:
        ctx_board.close()

    print("  [Block A] PASS")
    return {"cros": cros_state, "board": board_state, "zoomLevels": levels}


# ---------------------------------------------------------------------------
# Block B: Graphics loss and offline notices
# ---------------------------------------------------------------------------
def run_block_b(browser: Browser, base_url: str) -> dict[str, Any]:
    print("\n=== Block B: Graphics loss and offline notices ===")
    ctx = browser.new_context(viewport={"width": 1280, "height": 720}, reduced_motion="reduce")
    try:
        page = ctx.new_page()
        page.set_default_timeout(60000)
        errors = install_offline_external_guard(page)
        open_local_3d(page, base_url)
        ctx.set_offline(True)
        expect(page.locator("#offline-notice")).to_contain_text("Offline")
        expect(page.locator("#btn-live")).to_be_disabled()
        ctx.set_offline(False)
        expect(page.locator("#offline-notice")).to_be_hidden()
        page.evaluate("""() => document.querySelector('#canvas-wrap canvas')
            .getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()""")
        expect(page.locator("#graphics-notice")).to_contain_text("The 3D view stopped")
        page.click("#graphics-notice button")
        page.wait_for_function("() => !!window.__PTOWN_APP__")
        expect(page.locator("#graphics-notice")).to_have_count(0)
        assert not errors, errors
    finally:
        ctx.close()

    ctx = browser.new_context(viewport={"width": 1280, "height": 720})
    try:
        page = ctx.new_page()
        page.add_init_script("HTMLCanvasElement.prototype.getContext = () => null")
        page.goto(base_url, wait_until="domcontentloaded")
        expect(page.locator("#graphics-notice")).to_contain_text("can't show the 3D view")
    finally:
        ctx.close()
    print("  [Block B] PASS")
    return {"graphicsNotice": True, "offlineNotice": True}


# ---------------------------------------------------------------------------
# Block C (#31, #33): Screens, checklist, keyboard, map controls
# ---------------------------------------------------------------------------
def run_block_c(browser: Browser, base_url: str) -> dict[str, Any]:
    print("\n=== Block C (#31, #33): Pier and Scenarios, checklist, layout, map controls ===")
    frame_metrics: dict[str, Any] = {}

    # Main desktop flow, checklist and layout at 1280x720 and 200% zoom (640x360)
    ctx = browser.new_context(viewport={"width": 1280, "height": 720}, reduced_motion="reduce")
    try:
        page = ctx.new_page()
        page.set_default_timeout(120000)
        errors = install_offline_external_guard(page)

        open_local_3d(page, base_url)

        # An empty search lists places
        page.click("#town-search-input")
        page.click('[data-quick-id="pilgrim_monument"]')
        expect(page.locator("#inspector")).to_be_visible()

        # Change the tide in Scenarios
        show(page, "scenarios")
        expect(page.locator("body")).to_have_attribute("data-workspace", "scenarios")
        page.evaluate("__PTOWN_APP__.applyTideNAVD88(9.5)")

        # Open a pier asset. A change of screen does not move the camera.
        show(page, "pier")
        expect(page.locator("body")).to_have_attribute("data-workspace", "pier")
        page.evaluate("""() => {
            const a = __PTOWN_APP__.pierInfra.getAssets()[0];
            __PTOWN_APP__.inspector.open({ inspKey: 'pierInfra', customData: a }, __PTOWN_APP__.state);
        }""")
        expect(page.locator("#inspector")).to_be_visible()
        cam_before = page.evaluate("""() => {
            const c = __PTOWN_APP__.sceneCtx.controls;
            return { x: c.tTarget.x, y: c.tTarget.y, z: c.tTarget.z, r: c.tRadius, th: c.tTheta, ph: c.tPhi };
        }""")
        show(page, "scenarios")
        expect(page.locator("body")).to_have_attribute("data-workspace", "scenarios")
        cam_after = page.evaluate("""() => {
            const c = __PTOWN_APP__.sceneCtx.controls;
            return { x: c.tTarget.x, y: c.tTarget.y, z: c.tTarget.z, r: c.tRadius, th: c.tTheta, ph: c.tPhi };
        }""")
        assert cam_before == cam_after, (cam_before, cam_after)

        # Feature checklist: search, measure, planning tools and scorecard
        page.fill("#town-search-input", "Town Hall")
        page.locator("#town-search-results [data-idx]").first.wait_for(state="visible", timeout=10000)
        page.locator("#town-search-results [data-idx]").first.click()

        show(page, "pier")
        page.click("#btn-measure")
        expect(page.locator("#measure-hud")).to_have_class(re.compile(r"\bopen\b"))
        page.evaluate("""() => {
            __PTOWN_APP__.measure.addPoint(new __PTOWN_APP__.sceneCtx.camera.position.constructor(0, 10, 0), 'NAVD88');
            __PTOWN_APP__.measure.addPoint(new __PTOWN_APP__.sceneCtx.camera.position.constructor(30, 14, 40), 'NAVD88');
        }""")
        expect(page.locator("#measure-text")).to_contain_text("3D: 50.16 ft")
        page.click("#measure-exit")

        show(page, "scenarios")
        expect(page.locator("#impact-scorecard")).to_be_visible()
        expect(page.locator("#sc-bldgs")).not_to_be_empty()
        page.click("#viewshed-subpanel > summary")
        expect(page.locator("#btn-viewshed-pick")).to_be_visible()

        # No overlaps at 1280x720
        overlaps_1280 = check_no_ui_overlaps(page, [
            "#public-modes", "#town-search-wrap", "#btn-fullscreen", "#drawer",
            "#impact-scorecard", "#map-controls", "#btn-compass",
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
        overlaps_200 = check_no_ui_overlaps(page, ["#public-modes", "#btn-views", "#btn-fullscreen"])
        assert not overlaps_200, overlaps_200
        page.set_viewport_size({"width": 1280, "height": 720})
        page.wait_for_timeout(150)
        frame_metrics["1280x720"] = sample_frame_times(page, 24)

        # Full screen keeps the button in step with the browser.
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
        full = page.locator("#btn-fullscreen")
        expect(full).to_have_attribute("aria-pressed", "false")
        full.click()
        expect(full).to_have_attribute("aria-pressed", "true")
        expect(full).to_have_text("Exit full screen")
        full.click()
        expect(full).to_have_attribute("aria-pressed", "false")

        # Five views. A choice closes the menu and Escape returns to the button.
        page.click("#btn-views")
        expect(page.locator("#board-views-popover .wb-choices button")).to_have_count(5)
        page.keyboard.press("Escape")
        expect(page.locator("#btn-views")).to_be_focused()
        page.click("#btn-views")
        page.click('#board-views-popover [data-cam="townOverview"]')
        expect(page.locator("#board-views-popover")).to_be_hidden()

        # Map controls: zoom by pointer and by key, slide, and plan view.
        radius = "() => __PTOWN_APP__.sceneCtx.controls.tRadius"
        before = page.evaluate(radius)
        page.click("#btn-zoom-in")
        assert page.evaluate(radius) < before
        before = page.evaluate(radius)
        page.focus("#btn-zoom-out")
        page.keyboard.press("Enter")
        assert page.evaluate(radius) > before
        page.click("#btn-pan")
        expect(page.locator("#btn-pan")).to_have_attribute("aria-pressed", "true")
        assert page.evaluate("__PTOWN_APP__.sceneCtx.controls.getTouchDragMode()") == "pan"
        page.click("#btn-pan")
        phi = page.evaluate("__PTOWN_APP__.sceneCtx.controls.tPhi")
        page.click("#btn-tilt")
        assert page.evaluate("__PTOWN_APP__.sceneCtx.controls.tPhi") != phi
        page.click("#btn-tilt")

        # A layer group switches every layer in it, and shows a partial choice.
        show(page, "pier")
        for group in page.locator("#layer-groups input").all():
            ids = group.get_attribute("data-layers").split()
            read = "ids => ids.map(id => document.querySelector(`#layer-list input[data-layer=\"${id}\"]`).checked)"
            on = group.is_checked()
            group.click()
            assert all(v is not on for v in page.evaluate(read, ids)), ids
            group.click()
            assert all(v is on for v in page.evaluate(read, ids)), ids

        # A link to one asset opens it.
        open_local_3d(page, base_url + "?asset=elec-panel-thead")
        expect(page.locator("#inspector.open")).to_be_visible()

        # The Labels button hides the names on the Ferry Barge.
        open_local_3d(page, base_url + "?focus=ferryBarge")
        names = page.locator(".barge-labels > :not([hidden])")
        expect(names).not_to_have_count(0)
        page.locator('#insp-body [data-show="labels"]').click()
        expect(names).to_have_count(0)
        page.locator('#insp-body [data-show="labels"]').click()
        expect(names).not_to_have_count(0)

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
            open_local_3d(page, f"{base_url}?perf={perf}")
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
            show(page, "scenarios")
            tod_metrics = {}
            for cam in ("approach", "waterfront", "thead"):
                page.evaluate("(c) => __PTOWN_APP__.sceneCtx.setCameraPreset(c)", cam)
                for tod, hour in SUN_HOURS.items():
                    page.evaluate("h => __PTOWN_APP__.env.applySun(h)", hour)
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
            page.evaluate("h => __PTOWN_APP__.env.applySun(h)", SUN_HOURS["night"])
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
# Block E (#34): Scenario Addresses & Old View Links
# ---------------------------------------------------------------------------
def run_block_e(browser: Browser, subpath_url: str) -> dict[str, Any]:
    print("\n=== Block E (#34): Scenario addresses, old view links, notices, ?asset= precedence ===")
    ctx = browser.new_context(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
    try:
        page = ctx.new_page()
        page.set_default_timeout(120000)
        errors = install_offline_external_guard(page)

        # A scenario address sets every part of the scenario.
        settings = """() => {
            const app = __PTOWN_APP__;
            const sc = app.floodEngine.getLastScorecard();
            return {
                screen: document.body.dataset.workspace,
                level: app.state.waterLevelNAVD88, rain: app.state.rainfallInHr, flood: app.state.floodMode,
                wind: [app.marineOps.state.windSet, app.marineOps.state.activeWindDirDeg, app.marineOps.state.activeWindKt], projects: app.state.activeScenarios,
                counts: [sc.baselineFloodedBuildings, sc.floodedBuildings],
            };
        }"""
        open_local_3d(page, subpath_url + "?scenarios=level950-wind45x30-ryder")
        assert page.evaluate(settings) == {"screen": "scenarios", "level": 9.5, "rain": 0, "flood": "connected",
            "wind": [True, 45, 30], "projects": ["ryder_dune"], "counts": [352, 255]}
        open_local_3d(page, subpath_url + "?scenarios=year2050-rain20")
        got = page.evaluate(settings)
        assert (got["rain"], got["flood"], got["projects"]) == (2, "mcfrm2050", []), got
        open_local_3d(page, subpath_url + "?scenarios=level435-moat")
        assert "This scenario address is not valid" in page.content()

        # Wind from any direction: the sliders, the dial and the readings agree.
        open_local_3d(page, subpath_url + "?scenarios=level435-wind180x30")
        rows = "() => Object.fromEntries(__PTOWN_APP__.marineOps.state.waves.map(w => [w.place, w.heightFt]))"
        south = page.evaluate(rows)
        assert 0.5 < south["Off the T-Head"] < 6, south
        page.click("#compare-keep")
        expect(page.locator("#compare-table .changed")).to_have_count(0)
        page.locator("#wind-from").fill("0")
        page.wait_for_function("() => __PTOWN_APP__.marineOps.state.activeWindDirDeg === 0 && document.querySelectorAll('#compare-table .changed').length > 1")
        north = page.evaluate(rows)
        assert north["Off the T-Head"] < south["Off the T-Head"], (north, south)
        page.click("#compare-swap")
        page.wait_for_function("() => __PTOWN_APP__.marineOps.state.activeWindDirDeg === 180")
        page.wait_for_function("h => Math.abs(__PTOWN_APP__.marineOps.state.waves[0].heightFt - h) < 1e-6", arg=south["Off the T-Head"])
        page.click("#compare-clear")
        expect(page.locator("#compare-table")).to_be_hidden()
        # SWAN beside the formulas. The address keeps the choice.
        open_local_3d(page, subpath_url + "?scenarios=level435-wind180x30-swan")
        page.wait_for_function("() => __PTOWN_APP__.marineOps.state.waveModel === 'swan'")
        page.click("#wave-models [data-waves=both]")
        expect(page.locator("#wave-table tr")).to_have_count(9)
        both = page.evaluate("() => __PTOWN_APP__.marineOps.state.waveModels")
        assert [w["place"] for w in both["swan"]] == [w["place"] for w in both["formulas"]]
        assert 1.5 < both["swan"][0]["heightFt"] < 2, both["swan"][0]
        page.locator("#wind-speed").fill("65")
        expect(page.locator("#wave-note")).to_be_visible()
        page.click("#wave-models [data-waves=formulas]")
        expect(page.locator("#wave-note")).to_be_hidden()
        expect(page.locator("#wave-table tr")).to_have_count(8)
        page.locator("#wind-dial").click(position={"x": 85, "y": 46})
        page.wait_for_function("() => __PTOWN_APP__.marineOps.state.activeWindDirDeg === 90")

        # Old links still open: they hold a place, a scenario and the pier cutaway.
        ext_url = old_view_link(subpath_url, scenarios=["ryder_dune"], feature="road:ryder",
            section={"bent": 65, "longitudinal": False, "reverse": False, "offset": 12, "proposed": False})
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
                bentText,
                offsetVal,
            };
        }""")
        assert restored_3d["tide"] == 9.5 and restored_3d["scenarios"] == ["ryder_dune"]
        assert restored_3d["counts"] == [352, 255]
        assert "Bent 65" in restored_3d["bentText"] and restored_3d["offsetVal"] == "12", restored_3d

        # Invalid view notice
        open_local_3d(page, subpath_url + "?view=1.@@@")
        assert "Invalid or unsupported view" in page.content()

        # ?asset= precedence over ?view=
        open_local_3d(page, ext_url + "&asset=elec-panel-thead")
        expect(page.locator("#inspector.open")).to_be_visible()
        assert page.evaluate("__PTOWN_APP__.inspector.selectedId()") == "infra:elec-panel-thead"
        assert not errors, errors
        print("  [Block E] PASS")
        return {"restored3d": restored_3d}
    finally:
        ctx.close()


# ---------------------------------------------------------------------------
# Block F (#36, #37): Flood Comparison, Parity, Race Test, Trace, Storm Exercise
# ---------------------------------------------------------------------------
def run_block_f(browser: Browser, base_url: str) -> dict[str, Any]:
    print("\n=== Block F (#36, #37): 4 barriers + all, <=200ms settle, race test, trace, storm exercise ===")
    ctx = browser.new_context(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
    try:
        page = ctx.new_page()
        page.set_default_timeout(120000)
        errors = install_offline_external_guard(page)

        open_local_3d(page, base_url)
        show(page, "scenarios")
        page.evaluate("__PTOWN_APP__.setDatum('NAVD88'); __PTOWN_APP__.applyTideNAVD88(9.5);")

        # 1. All 4 individual barriers + all: expected counts (buildings, roads, assessed parcel value)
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
        open_local_3d(page_race, base_url)
        show(page_race, "scenarios")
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

        # Storm exercise: Play, Pause, Step, Scrub, Reset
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

        assert not errors, errors
        print(f"  [Block F] PASS (settle={settle_ms:.1f} ms)")
        return {"parity3d": parity_3d, "settleMs": round(settle_ms, 2), "trace": trace_res}
    finally:
        ctx.close()


# ---------------------------------------------------------------------------
# Block H (#41, #42, #43): Pier Cutaway, Profile Measurements, Proposal & Inspection
# ---------------------------------------------------------------------------
def run_block_h(browser: Browser, base_url: str) -> dict[str, Any]:
    print("\n=== Block H (#41, #42, #43): Cutaway presets/tides, pick exclusion, toggle invariance/leaks, proposal, profile ===")
    ctx = browser.new_context(viewport={"width": 1366, "height": 768}, has_touch=True, reduced_motion="reduce")
    try:
        page = ctx.new_page()
        page.set_default_timeout(120000)
        errors = install_offline_external_guard(page)

        open_local_3d(page, base_url)
        show(page, "pier")

        # Baseline Measure 3D check before cutaway
        measure_before = page.evaluate("""async () => {
            const app = __PTOWN_APP__;
            app.measure.setActive(true);
            app.measure.addPoint(new app.sceneCtx.camera.position.constructor(100, 12, 700), 'NAVD88');
            app.measure.addPoint(new app.sceneCtx.camera.position.constructor(130, 12, 740), 'NAVD88');
            const mText = document.getElementById('measure-text').textContent;
            app.measure.setActive(false);
            return { mText };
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

        # Repeated toggling of Cutaway + X-ray + Bathymetry -> check WebGL memory, stale clipping, Measure 3D invariance
        # Run 1 warmup cycle so shaders are initialized before measuring leak stability.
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
                mText,
            };
        }""")
        assert after_toggles["clipCount"] == 0 and after_toggles["firstHitOnly"] is True, after_toggles
        assert after_toggles["geoms"] == mem_baseline["geoms"], (mem_baseline, after_toggles)
        assert after_toggles["textures"] == mem_baseline["textures"], (mem_baseline, after_toggles)
        assert after_toggles["progs"] == mem_baseline["progs"], (mem_baseline, after_toggles)
        assert after_toggles["mText"] == measure_before["mText"], (measure_before, after_toggles)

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
            expect(page.locator("#insp-body")).not_to_contain_text(re.compile("simulated|telemetry", re.I))
        page.evaluate("""() => {
            const pt = __PTOWN_APP__.sceneCtx.controls.target.clone();
            __PTOWN_APP__.inspector.open({ inspKey: 'pierSupport', customData: 'Pier pile', hitPoint: pt, instanceId: 0 }, __PTOWN_APP__.state);
        }""")
        expect(page.locator("#insp-body")).to_contain_text("No individual assessment or inspection date available for this component")

        # Profile offset drag, aria attributes, interaction latency, ?view= restore 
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

        # An old link opens the same section with the same reading.
        section = {"bent": 65, "longitudinal": False, "reverse": False, "offset": -15, "proposed": False}
        section["bent"] = int(page.locator('#inspect-tools input[type="range"]').first.input_value())
        tide = page.evaluate("__PTOWN_APP__.state.waterLevelNAVD88")
        datum = page.evaluate("__PTOWN_APP__.state.datum")
        open_local_3d(page, old_view_link(base_url, tide=tide, datum=datum, section=section))
        show(page, "pier")
        expect(page.locator('#inspect-tools details.pier-profile output[aria-live="polite"]')).to_have_text(out_3d, timeout=10000)

        assert not errors, errors
        metrics = {"cutawayFrames": cutaway_frames, "offsetLatencyMs": round(lat_ms, 2)}
        print(f"  [Block H] PASS ({metrics})")
        return metrics
    finally:
        ctx.close()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default=DEFAULT_URL, help="Preview URL ending in /")
    parser.add_argument("--executable", default=os.environ.get("CHROME_BIN"), help="Chromium executable path")
    parser.add_argument("--blocks", default="A,B,C,D,E,F,H", help="Comma-separated block letters to run")
    parser.add_argument("--out", type=Path, help="Optional path to write JSON metrics summary")
    args = parser.parse_args()

    base_url = args.url.rstrip("/") + "/"
    selected = {b.strip().upper() for b in args.blocks.split(",") if b.strip()}
    subpath_url, proxy = start_subpath_proxy(base_url)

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
                if "H" in selected:
                    report["blocks"]["H"] = run_block_h(browser, base_url)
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
