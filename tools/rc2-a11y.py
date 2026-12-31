"""Run axe-core on a local synthetic guest. Supply a local axe.min.js via AXE_JS."""

import os, json
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as w:
    b = w.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
    p = b.new_page(
        viewport=dict(width=320, height=640),
        reduced_motion="reduce",
        is_mobile=True,
        has_touch=True,
    )
    p.set_default_timeout(6500)
    p.add_init_script(path=os.environ["AXE_JS"])
    p.goto("http://127.0.0.1:5199/v5/")

    def select(k):
        return p.locator('[data-a="' + k + '"]:visible').first

    def click(k):
        select(k).click()

    def scan(name):
        result = p.evaluate(
            """async()=>{const a=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});return {axe:axe.version,issues:a.violations.map(v=>[v.id,v.nodes.map(n=>n.target)]),manual:a.incomplete.map(v=>v.id),width:document.documentElement.scrollWidth,tests:a.passes.length}}"""
        )
        print(name, result, flush=True)
        rows[name] = result

    rows = {}
    select("start").wait_for()
    scan("Home")
    for i in [1, 2, 3]:
        p.locator('[data-page="' + str(i) + '"]').click()
        scan(["", "Practice", "Progress", "Library"][i])
        if i == 1:
            click("rehearse")
            scan("Rehearsal")
            p.keyboard.press("Escape")
    click("acct:signin")
    scan("Consent")
    p.keyboard.press("Escape")
    click("page:0")
    click("start")
    select("answer:A").wait_for()
    scan("Choices")
    click("answer:A")
    select("keep").wait_for()
    scan("Advice")
    click("switch")
    click("answer:B")
    click("advance")
    select("read").wait_for()
    scan("Reading")
    click("read")
    click("answer:No")
    click("advance")

    def number(n):
        p.fill("#digits", n)
        p.press("#digits", "Enter")
        click("advance")

    p.locator("#digits").wait_for()
    scan("Number")
    number("37")
    click("answer:Yes")
    click("switch")
    click("advance")
    number("40")
    select("report:0").wait_for()
    scan("Complete")
    click("report:0")
    scan("Report")
    p.keyboard.press("Escape")
    click("share")
    scan("Preview")
    Path(os.getenv("V5_EVIDENCE", ".."), "axe.json").write_text(
        json.dumps(rows, indent=2)
    )
    assert all(not v["issues"] and v["width"] <= 320 for v in rows.values())
    b.close()
