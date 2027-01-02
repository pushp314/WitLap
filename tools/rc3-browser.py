"""Local V5, synthetic data only. Start v5-local.mjs --rc on 5199."""

import os, json
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

url = "http://127.0.0.1:5199/v5/"
out = Path(os.getenv("V5_EVIDENCE", "../rc3-evidence"))
out.mkdir(exist_ok=True)
with sync_playwright() as w:
    for engine in ("chromium", "webkit"):
        if engine == "webkit" and not os.getenv("WEBKIT"):
            continue
        b = getattr(w, engine).launch(executable_path=os.getenv(engine.upper()))
        ctx = b.new_context(
            viewport={"width": 390, "height": 844},
            has_touch=True,
            is_mobile=True,
            reduced_motion="reduce",
        )
        p = ctx.new_page()
        p.set_default_timeout(6000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        if engine == "chromium" and os.getenv("AXE_JS"):
            p.add_init_script(path=os.environ["AXE_JS"])

        def key(k):
            return p.locator('[data-a="' + k + '"]:visible').first

        def go(k):
            key(k).click()

        def see(s):
            expect(p.locator("main")).to_contain_text(s, timeout=4500)

        def fill(s):
            p.locator("#value").fill(str(s))
            p.locator("#value").press("Enter")

        def shot(name, axe=False):
            assert p.evaluate(
                "document.documentElement.scrollWidth<=innerWidth+1"
            ), name
            p.screenshot(path=out / (engine + "-" + name + ".png"))
            if axe and engine == "chromium" and os.getenv("AXE_JS"):
                issues = p.evaluate(
                    """async()=> (await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations.map(v=>[v.id,v.nodes.map(n=>n.target)])"""
                )
                print(name, issues, flush=True)
                assert not issues

        p.goto(url)
        key("start").wait_for()
        assert p.evaluate("navigator.serviceWorker.ready.then(r=>r.scope)") == url
        for size in [320, 345, 360, 390, 430, 820, 1440]:
            p.set_viewport_size({"width": size, "height": 844})
            shot("home-" + str(size))
            assert p.evaluate(
                """()=>{const n=document.querySelector('nav').getBoundingClientRect(),a=document.querySelector('[data-a=start]').getBoundingClientRect();return a.bottom<=n.top||a.left>n.right}"""
            )
        p.set_viewport_size({"width": 390, "height": 844})
        go("acct:signin")
        p.locator("#adult").wait_for()
        go("close")
        go("lab:guest")
        key("page:4").tap()
        see("Skill Dojo")
        shot("dojo", True)
        go("lab:open:times25")
        see("48 × 25")
        shot("try", True)
        go("lab:save")
        p.select_option("[name=certainty]", "3")
        fill(1020)
        see("Your first answer · 1020")
        go("lab:reflect:0")
        see("intermediate total")
        fill(1200)
        see("Corrected")
        go("lab:next")
        see("Check prediction")
        fill(20)
        expect(p.locator("#notice")).to_contain_text("equal groups")
        fill(25)
        see("48 × 100 = 4800")
        p.locator("#parts").press("End")
        see("4 × 25 = 100")
        assert p.locator(".segments .selected").count() == 4
        go("lab:reveal")
        see("4800 ÷ 4 = 1200")
        shot("quarters", True)
        go("lab:reveal")
        see("11.75")
        go("lab:next")
        see("First find 62")
        fill(6200)
        see("Now calculate")
        shot("notebook", True)
        if engine == "chromium":
            ctx.set_offline(True)
            p.reload()
            see("Now calculate")
            ctx.set_offline(False)
        fill(1550)
        see("Correct with help")
        go("lab:next")
        see("76 × 25")
        go("lab:timer")
        expect(p.locator("#time")).to_contain_text("s")
        go("lab:timer")
        fill(1900)
        see("Correct on your first try")
        go("lab:next")
        see("sketchbooks")
        assert "Multiply by 25" not in p.inner_text("main")
        shot("transfer", True)
        fill(850)
        go("lab:next")
        see("Next review")
        shot("summary", True)
        go("lab:list")
        see("Skill Dojo")
        go("page:2")
        see("2/3 independent")
        shot("lab", True)
        go("page:3")
        p.get_by_text("About WitLap", exact=True).click()
        expect(p.locator("#build")).to_contain_text("5.0.0-rc.4.3")
        p.get_by_text("Data, privacy & help", exact=True).click()
        with p.expect_download() as dl:
            go("lab:export")
        book = json.loads(dl.value.path().read_text())
        assert book["tracks"]["times25"][1][2] == 1020
        go("lab:plans")
        go("lab:preview")
        key("case:pick:0").wait_for()
        shot("preview-set", True)
        go("case:pick:0")
        go("case:next")
        go("case:pick:1")
        go("close")
        go("page:1")
        for mode, keys in {
            "advice": [0, 1, 1],
            "story": [1, 2, 1],
            "arcade": [1, 0, 2],
        }.items():
            go("case:open:" + mode)
            for n, k in enumerate(keys):
                go("case:pick:" + str(k))
                if mode == "advice":
                    go("case:accept" if n == 1 else "case:reject")
                    expect(p.locator("#sheet")).to_contain_text("spotted")
                if n < 2:
                    go("case:next")
            go("close")
        go("page:3")
        p.get_by_text("Learning & appearance", exact=True).click()
        go("lab:toggle:dark")
        go("lab:toggle:large")
        go("page:4")
        p.set_viewport_size({"width": 320, "height": 720})
        shot("dark-large", True)
        p.goto(url + "#learn/times5")
        see("28 × 5")
        go("lab:hint")
        see("Think of 10")
        go("lab:choices")
        go("lab:answer:140")
        see("Correct with help")
        p.go_back()
        see("Skill Dojo")
        # Simulate tomorrow's local clock, without changing the server date.
        p.add_init_script("const original=Date.now;Date.now=()=>original()+86400000")
        p.reload()
        go("page:4")
        see("Review due")
        go("lab:open:times25")
        see("101 × 25")
        fill(2525)
        go("lab:next")
        see("Delayed recall without help · 1 of 1")
        # A stale profile must never replace a newer answer or resume as an empty log.
        a = ctx.new_page()
        a.goto(url)
        a.locator('[data-a="page:4"]').click()
        a.locator('[data-a="lab:open:times99"]').first.click()
        a.locator("#value").wait_for()
        p.goto("about:blank")  # Load the same committed starting point in both tabs.
        p.goto(url + "#learn/times99")
        see("24 × 99")
        p.locator("#value").wait_for()
        a.locator("#value").fill("2376")
        a.locator("#value").press("Enter")
        expect(a.locator("main")).to_contain_text("Correct on your first try")
        fill(0)
        see("No history was replaced")
        p.reload()
        see("Your first answer · 2376")
        a.close()
        assert not errors, errors
        print(
            "PASS",
            engine,
            "guest, lesson, saved steps, fresh application, delayed review, download, decisions and preview",
        )
        b.close()
