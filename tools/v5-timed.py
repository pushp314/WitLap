"""Optional timed browser regression against tools/v5-local.mjs. No network hosts."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
    page = browser.new_page(viewport={"width": 390, "height": 844})
    page.set_default_timeout(4000)
    page.goto("http://127.0.0.1:5198/v5/")
    page.locator('[data-a=start]').wait_for()

    def tap(label):
        page.locator("dialog[open]" if page.locator("dialog[open]").count() else "body").get_by_role("button", name=label, exact=True).click()

    def warm_up():
        tap("One-minute round")
        tap("Practise 4 shapes")
        for a in ["Tap", "Wait", "Tap", "Wait"]:
            tap(a)
        tap("Start 60 seconds")
        page.locator(".pad").wait_for()

    tap("Practice")
    warm_up()
    tap("Stop round")
    page.wait_for_timeout(100)
    warm_up()
    page.wait_for_timeout(3350)
    page.keyboard.press("Space")
    page.locator(".focusReport").wait_for(timeout=68000)
    report = page.locator(".focusReport").inner_text()
    tap("Untimed rehearsal")
    for _ in range(8):
        tap("Tap")
    page.locator("#sheet").get_by_text("View original").click()
    assert report == page.locator(".focusReport").inner_text()
    tap("Done")
    page.reload()
    page.locator('[data-a=start]').wait_for()
    tap("Practice")
    tap("View original")
    assert report == page.locator(".focusReport").inner_text()
    assert not page.locator('[data-act=run]').count()
    print("PASS interrupted round, real 60s Focus, keyboard, replay and persistence")
    browser.close()
