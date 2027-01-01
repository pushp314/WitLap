"""Shared IndexedDB, real browser locks and a virtual timer. No remote hosts."""

import os
from playwright.sync_api import sync_playwright, expect

url = "http://127.0.0.1:5199/v5/"
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
    c = b.new_context(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
    c.set_default_timeout(4500)
    a, stale, open_sheet, missed = [c.new_page() for _ in range(4)]
    errors = []
    a.clock.install()
    missed.add_init_script("delete window.BroadcastChannel")

    def press(p, name):
        region = p.locator(
            "dialog[open]" if p.locator("dialog[open]").count() else "body"
        )
        region.get_by_role("button", name=name, exact=True).click()

    def warm(p):
        press(p, "One-minute round")
        press(p, "Practise 4 shapes")
        for k in ("Tap", "Wait", "Tap", "Wait"):
            press(p, k)

    for p in c.pages:
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.goto(url)
        p.locator("[data-a=start]").wait_for()
        press(p, "Practice")
    warm(a)
    warm(stale)
    press(open_sheet, "One-minute round")
    press(open_sheet, "Practise 4 shapes")
    press(missed, "One-minute round")
    press(a, "Start 60 seconds")
    a.locator(".pad").wait_for()
    press(stale, "Start 60 seconds")
    expect(stale.locator("#sheet")).to_contain_text("already open")
    press(stale, "Done")
    a.clock.run_for(64000)
    original = a.locator(".focusReport").inner_text()
    expect(open_sheet.locator(".focusReport")).to_have_text(original, use_inner_text=True)
    press(stale, "View original")
    # Even without cross-tab notification a stale button must re-read the vault.
    press(missed, "Practise 4 shapes")
    for p in (stale, open_sheet, missed):
        expect(p.locator(".focusReport")).to_have_text(original, use_inner_text=True)
        assert not p.locator('[data-act="run"],[data-a="warm"],.pad').count()
    missed.reload()
    missed.locator("[data-a=start]").wait_for()
    press(missed, "Practice")
    press(missed, "View original")
    expect(missed.locator(".focusReport")).to_have_text(original, use_inner_text=True)
    assert not errors, errors
    print(
        "PASS F05 four tabs, blocked second timer, open warm-up replaced, missed notification fallback, saved result identical after reload (virtual clock)"
    )
    b.close()
