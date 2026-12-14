"""Check blended globe-to-town navigation, label fade, alignment, and reversals."""
import argparse
from playwright.sync_api import sync_playwright, expect


def check_world_session(page, base_url: str, viewport_name: str, is_mobile: bool):
    errors = []
    page.on("pageerror", lambda error: errors.append(f"{viewport_name}: {error}"))
    page.route("https://**/*", lambda route: route.abort())

    # Use ?worldBenchmark=1 on desktop to verify <= 2.0 CSS px landmark alignment
    url = base_url + ("?worldBenchmark=1" if not is_mobile else "")
    page.goto(url)

    world = page.locator("#world-map")
    light = page.locator("#town-light")
    expect(world).to_be_visible(timeout=30000)
    expect(light).to_be_visible(timeout=30000)
    expect(page.locator("#tour, #start-tour")).to_have_count(0)

    # 1. Non-dialog region, no sunburst, crisp Provincetown label, suppressed #startup
    meta = page.evaluate("""() => {
        const w = document.getElementById('world-map');
        const l = document.getElementById('town-light');
        const s = document.getElementById('startup');
        const cs = getComputedStyle(l);
        const before = getComputedStyle(l, '::before');
        return {
            tag: w?.tagName,
            role: w?.getAttribute('role'),
            text: l?.textContent,
            pointerEvents: cs.pointerEvents,
            bg: cs.backgroundImage,
            beforeContent: before.content,
            tabIndex: l?.tabIndex,
            ariaHidden: l?.getAttribute('aria-hidden'),
            startupVisible: s ? getComputedStyle(s).display !== 'none' : false,
        };
    }""")
    assert meta["tag"] == "DIV" and meta["role"] == "region", meta
    assert meta["text"] == "Provincetown", meta
    assert meta["pointerEvents"] == "none", meta
    assert meta["bg"] == "none", meta
    assert meta["beforeContent"] in ("none", ""), meta
    assert meta["tabIndex"] == 0 and meta["ariaHidden"] == "false", meta
    assert not meta["startupVisible"], meta
    compass_inert = page.evaluate("""() => {
        const c = document.getElementById('btn-compass');
        if (!c) return false;
        c.focus();
        return document.activeElement !== c;
    }""")
    assert compass_inert, "Background #btn-compass must not receive focus while globe is active"

    # 2. Drag globe & recenter with #earth-home; verify drag centered on label moves globe
    original = light.bounding_box()
    assert original is not None
    cx = original["x"] + original["width"] / 2
    cy = original["y"] + original["height"] / 2
    page.mouse.move(cx, cy)
    page.mouse.down()
    page.mouse.move(cx + 120, cy, steps=6)
    page.mouse.up()
    page.wait_for_function(
        "x => document.querySelector('#town-light').getBoundingClientRect().x > x + 30",
        arg=original["x"],
    )
    page.click("#earth-home")
    page.wait_for_function(
        "x => Math.abs(document.querySelector('#town-light').getBoundingClientRect().x - x) < 2",
        arg=original["x"],
    )

    # 3. Keyboard selection on #town-light centers Provincetown (~zoom 10) without renaming
    light.focus()
    page.keyboard.press("Enter")
    page.wait_for_function(
        """() => {
            const el = document.querySelector('#town-light');
            const rect = el?.getBoundingClientRect();
            if (!rect) return false;
            const d = Math.hypot(rect.x + rect.width / 2 - innerWidth / 2, rect.y + rect.height / 2 - innerHeight / 2);
            return d < 25;
        }""",
        timeout=15000,
    )
    assert page.locator("#town-light").text_content() == "Provincetown"
    assert page.locator(".town-label").count() == 1

    # 4. Label fades out over zoom [9.5, 11.2] and becomes non-focusable / aria-hidden when <= 0.02
    for _ in range(4):
        page.click("#earth-in")
    page.wait_for_function(
        """() => {
            const l = document.getElementById('town-light');
            if (!l) return false;
            return parseFloat(getComputedStyle(l).opacity) <= 0.02 && l.tabIndex === -1 && l.getAttribute('aria-hidden') === 'true';
        }""",
        timeout=15000,
    )
    assert page.locator("#town-light").text_content() == "Provincetown"

    # 5. Continue zooming in freely to cross-fade into north-up overhead 3D scene (alpha === 1)
    for _ in range(8):
        state = page.evaluate("""() => {
            const w = document.getElementById('world-map');
            return { hidden: !w || getComputedStyle(w).visibility === 'hidden', inert: Boolean(w?.inert) };
        }""")
        if state["hidden"]:
            break
        if state["inert"]:
            page.mouse.move(page.viewport_size["width"] / 2, page.viewport_size["height"] / 2)
            page.mouse.wheel(0, -300)
        else:
            page.click("#earth-in")
        page.wait_for_timeout(120)

    page.wait_for_function(
        """() => {
            const w = document.getElementById('world-map');
            return window.__PTOWN_APP__ && w && getComputedStyle(w).visibility === 'hidden';
        }""",
        timeout=60000,
    )
    local_state = page.evaluate("""() => {
        const o = window.__PTOWN_APP__.sceneCtx.controls;
        const c = document.querySelector('#canvas-wrap canvas');
        const tilt = document.getElementById('local-tilt')?.textContent;
        return { phi: o.phi, tPhi: o.tPhi, radius: o.radius, tilt, w: c?.width || 0, h: c?.height || 0 };
    }""")
    assert local_state["phi"] < 0.05 and local_state["tPhi"] < 0.05, local_state
    assert local_state["tilt"] == "3D", local_state
    assert local_state["w"] > 0 and local_state["h"] > 0, local_state
    expect(page.locator("#labels-layer")).to_be_hidden()

    # Check non-blank frame via screenshot byte check / canvas read
    canvas_shot = page.locator("#canvas-wrap canvas").screenshot(type="jpeg", quality=60)
    assert len(canvas_shot) > 3500, f"Canvas screenshot suspiciously small ({len(canvas_shot)} bytes)"

    # Verify <= 2.0 CSS px landmark drift on desktop benchmark session
    if not is_mobile:
        report = page.evaluate("() => window.__WORLD_BENCH__?.report()")
        assert report is not None
        for lm_id, entry in report["alignment"].items():
            drift = entry.get("driftPx")
            assert drift is not None and drift <= 2.0, f"{lm_id} drift {drift} > 2.0 CSS px: {entry}"
        print(
            f"  [{viewport_name}] alignment drifts (CSS px):",
            {k: round(v["driftPx"], 3) for k, v in report["alignment"].items()},
        )

    # 6. Explicit tilt (#local-tilt) and tools toggle
    page.click("#local-tilt")
    page.wait_for_function("window.__PTOWN_APP__.sceneCtx.controls.tPhi >= 0.45")
    expect(page.locator("#local-tilt")).to_have_text("2D")
    page.click("#local-tilt")
    page.wait_for_function("window.__PTOWN_APP__.sceneCtx.controls.tPhi < 0.05")
    expect(page.locator("#local-tilt")).to_have_text("3D")

    if not is_mobile:
        page.click("#local-tools")
        page.wait_for_selector("#btn-views", state="visible")
        page.click("#hide-tools")
        page.wait_for_selector("#local-tools", state="visible")

    # 7. Reverse zoom-out restores #world-map and brings back Provincetown label
    page.mouse.move(page.viewport_size["width"] / 2, page.viewport_size["height"] / 2)
    for _ in range(16):
        if page.evaluate("() => { const w = document.getElementById('world-map'); return w && getComputedStyle(w).visibility === 'visible' && parseFloat(getComputedStyle(w).opacity) > 0.99; }"):
            break
        page.mouse.wheel(0, 900)
        page.wait_for_timeout(120)
    expect(world).to_be_visible(timeout=15000)

    # Zoom out further until Provincetown label returns
    for _ in range(8):
        if page.evaluate("() => parseFloat(getComputedStyle(document.getElementById('town-light')).opacity) > 0.9"):
            break
        page.click("#earth-out")
        page.wait_for_timeout(80)
    page.wait_for_function(
        """() => {
            const l = document.getElementById('town-light');
            return l && parseFloat(getComputedStyle(l).opacity) > 0.9 && l.tabIndex === 0 && l.getAttribute('aria-hidden') === 'false' && l.textContent === 'Provincetown';
        }""",
        timeout=15000,
    )

    if not is_mobile:
        # 8. Immediate reversal mid-overlap blend (0 < alpha < 1)
        page.emulate_media(reduced_motion="no-preference")
        page.click("#earth-home")
        page.click("#earth-pier")
        page.wait_for_function(
            """() => {
                const w = document.getElementById('world-map');
                if (!w) return false;
                const op = parseFloat(getComputedStyle(w).opacity);
                return op > 0.05 && op < 0.95;
            }""",
            timeout=20000,
        )
        # Interrupt mid-blend and zoom back out immediately
        page.mouse.move(683, 384)
        for _ in range(8):
            if page.evaluate("() => { const w = document.getElementById('world-map'); return w && getComputedStyle(w).visibility === 'visible' && parseFloat(getComputedStyle(w).opacity) > 0.98; }"):
                break
            page.mouse.wheel(0, 1200)
            page.wait_for_timeout(80)
        page.wait_for_function(
            """() => {
                const w = document.getElementById('world-map');
                return w && getComputedStyle(w).visibility === 'visible' && parseFloat(getComputedStyle(w).opacity) > 0.98;
            }""",
            timeout=15000,
        )

        # 9. Canceled #earth-pier flight mid-motion
        page.click("#earth-home")
        page.wait_for_timeout(100)
        start = light.bounding_box()["x"]
        page.click("#earth-pier")
        page.wait_for_function(
            """start => {
                const marker = document.querySelector('#town-light');
                if (!marker) return false;
                const rect = marker.getBoundingClientRect();
                return rect.x > start + 4 && rect.x + rect.width / 2 < innerWidth / 2 - 4;
            }""",
            arg=start,
            timeout=15000,
        )
        page.click("#earth-home")
        page.wait_for_function(
            "start => Math.abs(document.querySelector('#town-light').getBoundingClientRect().x - start) < 2",
            arg=start,
            timeout=15000,
        )

        # 10. Delayed detail assets + early resize during pre-warm/blend keeping camera.aspect matched
        page.reload()
        expect(light).to_be_visible(timeout=30000)
        pending = []
        page.route("**/data/pier/macmillan_pier.json", lambda route: pending.append(route), times=1)
        with page.expect_request("**/data/pier/macmillan_pier.json"):
            page.click("#earth-pier")
        page.wait_for_timeout(800)
        page.set_viewport_size({"width": 960, "height": 720})
        page.wait_for_timeout(400)
        delayed_state = page.evaluate("""() => {
            const w = document.getElementById('world-map');
            const s = document.getElementById('startup');
            return {
                worldVisible: w && getComputedStyle(w).visibility === 'visible',
                worldOpacity: w ? parseFloat(getComputedStyle(w).opacity) : 0,
                startupVisible: s ? getComputedStyle(s).display !== 'none' : false,
            };
        }""")
        assert delayed_state["worldVisible"] and delayed_state["worldOpacity"] == 1.0, delayed_state
        assert not delayed_state["startupVisible"], delayed_state

        pending.pop().continue_()
        page.wait_for_function(
            """() => {
                const w = document.getElementById('world-map');
                const o = window.__PTOWN_APP__?.sceneCtx.controls;
                return o && w && getComputedStyle(w).visibility === 'hidden' && o.phi < 0.05 && o.radius < 1600;
            }""",
            timeout=60000,
        )
        aspect_check = page.evaluate("""() => {
            const cam = window.__PTOWN_APP__.sceneCtx.camera;
            const c = window.__PTOWN_APP__.sceneCtx.renderer.domElement;
            return {
                camAspect: cam.aspect,
                winAspect: innerWidth / innerHeight,
                canvasAspect: c.width / Math.max(1, c.height),
            };
        }""")
        assert abs(aspect_check["camAspect"] - aspect_check["winAspect"]) < 1e-3, aspect_check
        assert abs(aspect_check["canvasAspect"] - aspect_check["winAspect"]) < 1e-2, aspect_check
        page.set_viewport_size({"width": 1366, "height": 768})
        page.wait_for_timeout(200)
        expect(page.locator("#local-tilt")).to_have_text("3D")

        # 11. #local-earth from tilted 3D mode smoothly untilts and restores globe
        page.click("#local-tilt")
        page.wait_for_function("window.__PTOWN_APP__.sceneCtx.controls.phi >= 0.45")
        expect(page.locator("#local-tilt")).to_have_text("2D")
        page.click("#local-earth")
        page.wait_for_function(
            """() => {
                const w = document.getElementById('world-map');
                return w && getComputedStyle(w).visibility === 'visible' && parseFloat(getComputedStyle(w).opacity) > 0.98;
            }""",
            timeout=20000,
        )

        # 12. Overlap-band resize invariance (1366x768 -> 800x600 -> 1366x768) without flipping owner or jumping alpha
        page.emulate_media(reduced_motion="reduce")
        page.click("#earth-home")
        page.wait_for_function(
            "() => { const l = document.getElementById('town-light'); return l && l.tabIndex === 0; }",
            timeout=15000,
        )
        light.focus()
        page.keyboard.press("Enter")
        page.wait_for_timeout(150)
        for _ in range(4):
            page.click("#earth-in")
        page.wait_for_function(
            """() => {
                const w = document.getElementById('world-map');
                const alpha = w ? 1 - parseFloat(getComputedStyle(w).opacity) : 0;
                return alpha > 0.15 && alpha < 0.48 && !w.inert;
            }""",
            timeout=15000,
        )
        overlap_before = page.evaluate("""() => {
            const w = document.getElementById('world-map');
            return { alpha: 1 - parseFloat(getComputedStyle(w).opacity), inert: w.inert };
        }""")
        page.set_viewport_size({"width": 800, "height": 600})
        page.wait_for_timeout(250)
        overlap_mid = page.evaluate("""() => {
            const w = document.getElementById('world-map');
            return { alpha: 1 - parseFloat(getComputedStyle(w).opacity), inert: w.inert };
        }""")
        assert abs(overlap_mid["alpha"] - overlap_before["alpha"]) < 0.05, (overlap_before, overlap_mid)
        assert overlap_mid["inert"] == overlap_before["inert"], (overlap_before, overlap_mid)
        page.set_viewport_size({"width": 1366, "height": 768})
        page.wait_for_timeout(250)
        overlap_after = page.evaluate("""() => {
            const w = document.getElementById('world-map');
            return { alpha: 1 - parseFloat(getComputedStyle(w).opacity), inert: w.inert };
        }""")
        assert abs(overlap_after["alpha"] - overlap_before["alpha"]) < 0.05, (overlap_before, overlap_after)
        assert overlap_after["inert"] == overlap_before["inert"], (overlap_before, overlap_after)

        # Also check overlap-band resize while owner === "local" (alpha in [0.55, 0.90])
        page.mouse.move(683, 384)
        for _ in range(5):
            a = page.evaluate("() => 1 - parseFloat(getComputedStyle(document.getElementById('world-map')).opacity)")
            if a >= 0.55:
                break
            page.mouse.wheel(0, -180)
            page.wait_for_timeout(120)
        page.wait_for_function("() => !window.__PTOWN_APP__.sceneCtx.controls.isInteracting()", timeout=10000)
        local_before = page.evaluate("""() => {
            const w = document.getElementById('world-map');
            return { alpha: 1 - parseFloat(getComputedStyle(w).opacity), inert: w.inert };
        }""")
        assert 0.52 <= local_before["alpha"] < 0.98 and local_before["inert"], local_before
        page.set_viewport_size({"width": 800, "height": 600})
        page.wait_for_timeout(250)
        local_mid = page.evaluate("""() => {
            const w = document.getElementById('world-map');
            return { alpha: 1 - parseFloat(getComputedStyle(w).opacity), inert: w.inert };
        }""")
        assert abs(local_mid["alpha"] - local_before["alpha"]) < 0.06, (local_before, local_mid)
        assert local_mid["inert"] == local_before["inert"], (local_before, local_mid)
        page.set_viewport_size({"width": 1366, "height": 768})
        page.wait_for_timeout(200)

        # 13. #btn-world returns to Earth from ?mode=desktop (direct route) and zooms back in cleanly
        page.goto(base_url + "?mode=desktop")
        page.click("#load-town")
        page.wait_for_function("() => !!window.__PTOWN_APP__", timeout=60000)
        page.click("#btn-views")
        page.click("#btn-world")
        page.wait_for_function(
            """() => {
                const w = document.getElementById('world-map');
                return w && getComputedStyle(w).visibility === 'visible' && parseFloat(getComputedStyle(w).opacity) > 0.98 && !w.inert;
            }""",
            timeout=30000,
        )
        page.click("#earth-pier")
        page.wait_for_function(
            """() => {
                const w = document.getElementById('world-map');
                const o = window.__PTOWN_APP__?.sceneCtx.controls;
                return o && w && getComputedStyle(w).visibility === 'hidden' && o.phi < 0.05;
            }""",
            timeout=60000,
        )
    else:
        # Mobile: #earth-pier arrives north-up overhead, tilt works, #local-earth returns
        page.click("#earth-pier")
        page.wait_for_function(
            """() => {
                const w = document.getElementById('world-map');
                const o = window.__PTOWN_APP__?.sceneCtx.controls;
                return o && w && getComputedStyle(w).visibility === 'hidden' && o.phi < 0.05;
            }""",
            timeout=60000,
        )
        page.click("#local-earth")
        page.wait_for_function(
            """() => {
                const w = document.getElementById('world-map');
                return w && getComputedStyle(w).visibility === 'visible' && parseFloat(getComputedStyle(w).opacity) > 0.98;
            }""",
            timeout=20000,
        )

    assert not errors, errors
    print(f"  [{viewport_name}] PASS")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://localhost:4173/")
    parser.add_argument("--executable")
    args = parser.parse_args()

    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=args.executable,
            args=["--enable-unsafe-swiftshader"],
        )

        # Desktop 1366x768
        ctx_desktop = browser.new_context(
            viewport={"width": 1366, "height": 768},
            reduced_motion="reduce",
        )
        page_desktop = ctx_desktop.new_page()
        page_desktop.set_default_timeout(120000)
        check_world_session(page_desktop, args.url, "desktop-1366x768", is_mobile=False)
        ctx_desktop.close()

        # Mobile 390x844
        ctx_mobile = browser.new_context(
            viewport={"width": 390, "height": 844},
            has_touch=True,
            reduced_motion="reduce",
        )
        page_mobile = ctx_mobile.new_page()
        page_mobile.set_default_timeout(120000)
        check_world_session(page_mobile, args.url, "mobile-390x844", is_mobile=True)
        ctx_mobile.close()

        browser.close()
        print("Blended globe-to-town handoff, label fade, alignment, cancellation, delayed assets, and reversals passed.")


if __name__ == "__main__":
    main()
