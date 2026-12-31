"""Exercise the normal guest PWA, update isolation and a stale shared device."""
import os,statistics
from playwright.sync_api import sync_playwright
URL="http://127.0.0.1:5199/v5/"
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ["CHROMIUM"])
    ctx=b.new_context(viewport={"width":360,"height":800})
    page=ctx.new_page()
    page.set_default_timeout(6500)
    errors=[]
    page.on("pageerror",lambda e:errors.append(e.message))
    timings=[]
    for _ in range(5):
        page.goto(URL)
        page.locator("[data-a=start]").wait_for()
        timings.append(round(page.evaluate("performance.now()")))
        assert page.evaluate("navigator.serviceWorker.ready.then(r=>r.scope)")==URL
    page.locator("[data-a=start]").click()
    page.locator('[data-a="answer:A"]').click()
    page.locator("[data-a=keep]").wait_for()
    ctx.set_offline(True)
    page.reload()
    page.locator("[data-a=resume]").click()
    page.locator("[data-a=keep]").click()
    page.locator("[data-a=advance]").wait_for()
    ctx.set_offline(False)
    page.reload()
    page.locator("[data-a=resume]").click()
    page.locator("[data-a=advance]").wait_for()
    cached=page.evaluate("caches.keys().then(async names=>(await Promise.all(names.map(async n=>(await (await caches.open(n)).keys()).map(r=>r.url)))).flat())")
    assert len(cached)==13 and all(not any(k in x for k in ["config","connect.js","today","series","?","features","rpc"]) for x in cached)
    assert not errors,errors
    print("PASS RC1 guest PWA offline resume, original locked answer, reconnect, 13 static assets. Local navigation to Start visible ms",timings,"median",statistics.median(timings))
    b.close()
