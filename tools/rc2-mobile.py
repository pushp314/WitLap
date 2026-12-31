"""Loopback guest, touch emulation across WebKit and Chromium. No actual devices."""

import os, subprocess, atexit


def start_server():
    global srv
    srv = subprocess.Popen(
        [
            "node",
            "--experimental-strip-types",
            "tools/v5-local.mjs",
            "--rc",
            "--guest-assets",
        ],
        env={**os.environ, "TEST_PORT": "5199"},
        text=True,
        stdout=subprocess.PIPE,
    )
    assert "5199" in srv.stdout.readline()


def stop_server():
    if srv.poll() is None:
        srv.terminate()
        srv.wait()


start_server()
atexit.register(stop_server)
from pathlib import Path
from playwright.sync_api import sync_playwright

url = "http://127.0.0.1:5199/v5/"
out = Path(os.getenv("V5_EVIDENCE", "../auth2"))
out.mkdir(exist_ok=True)
with sync_playwright() as pw:
    for engine in ("webkit", "chromium"):
        b = getattr(pw, engine).launch(executable_path=os.getenv(engine.upper()))
        for width, height in [(320, 640), (390, 844)]:
            ctx = b.new_context(
                viewport={"width": width, "height": height},
                has_touch=True,
                is_mobile=True,
                locale="en-IN",
                reduced_motion="reduce",
            )
            p = ctx.new_page()
            p.set_default_timeout(7500)
            errors = []
            p.on("pageerror", lambda e: errors.append(str(e)[:120]))

            def el(k):
                return p.locator('[data-a="' + k + '"]:visible').first

            def tap(k):
                el(k).tap()

            def shot(k):
                assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
                p.screenshot(path=out / f"{engine}-{width}-{k}.png")

            p.goto(url)
            el("start").wait_for()
            shot("start")
            assert p.evaluate("navigator.serviceWorker.ready.then(r=>r.scope)") == url
            tap("page:3")
            el("acct:signin").wait_for()
            p.go_back()
            el("start").wait_for()
            tap("start")
            tap("answer:A")
            el("keep").wait_for()
            shot("advice")
            p.go_back()
            el("resume").wait_for()
            assert p.evaluate("!!navigator.serviceWorker.controller")
            stop_server()
            p.reload()
            tap("resume")
            el("keep").wait_for()
            assert "Your first choice 15" in p.inner_text("main")
            start_server()
            tap("switch")
            tap("answer:B")
            tap("advance")
            tap("read")
            tap("answer:No")
            tap("advance")

            def number(val):
                field = p.locator("#digits")
                field.fill(val)
                field.press("Enter")

            number("3.7")
            assert not p.locator("#digits").evaluate("e=>e.validity.valid")
            number("000037")
            tap("advance")
            tap("answer:Yes")
            tap("switch")
            tap("advance")
            number("40")
            tap("advance")
            el("report:0").wait_for()
            assert p.inner_text("main").count("4/5") == 2
            shot("complete")
            assert p.evaluate(
                "document.querySelector('main .suggestion .cta').getBoundingClientRect().bottom<=document.querySelector('nav').getBoundingClientRect().top"
            )
            tap("share")
            el("copy").wait_for()
            shot("preview")
            assert p.evaluate(
                "getComputedStyle(document.querySelector('.frame')).visibility==='hidden'"
            )
            p.go_back()
            p.locator("dialog").wait_for(state="hidden")
            assert p.locator("main .skills").is_visible()
            tap("report:0")
            assert "First · 15" in p.inner_text(
                "#sheet"
            ) and "Final · 18" in p.inner_text("#sheet")
            p.go_back()
            el("report:0").wait_for()
            tap("page:1")
            tap("rehearse")
            shot("practice")
            assert not errors, errors
            print(
                "PASS",
                engine,
                b.version,
                width,
                "touch, Back, stopped origin reload, advice, numbers, completion, sharing, report and rehearsal entry",
                flush=True,
            )
            ctx.close()
        b.close()
