"""A-004. Run from the project root after check + preview. Synthetic guests only."""
import argparse
import json
import subprocess
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

KEY = "witlap:lap:1"
FAULT = """
window.fault = 'off';
const put = Storage.prototype.setItem, get = Storage.prototype.getItem;
Storage.prototype.setItem = function(k, v) {
  if (k === 'witlap:lap:1' && ['once','full'].includes(window.fault)) {
    if (window.fault === 'once') window.fault = 'off';
    throw new DOMException('fixture', 'QuotaExceededError');
  }
  return put.call(this, k, v);
};
Storage.prototype.getItem = function(k) {
  if (k === 'witlap:lap:1' && window.fault === 'read')
    throw new DOMException('fixture', 'SecurityError');
  return get.call(this, k);
};
"""


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def hit(page, action, scope=""):
    page.locator(f'{scope} [data-act="{action}"]:visible').first.click()


def pick(page, i, scope="#board"):
    page.locator(f'{scope} [data-act=pick][data-idx="{i}"]').click()


def saved(page):
    return page.evaluate("k => JSON.parse(localStorage.getItem(k))", KEY)


def phase(page, name):
    expect(page.locator("#board")).to_have_attribute("data-phase", name)


def lock(page):
    phase(page, "advice")
    expect(page.locator(".mine strong")).to_have_text("₹960")


def sample(page, entry):
    if entry == "menu":
        hit(page, "menu")
        hit(page, "demo", "#sheet")
    else:
        hit(page, "stats", "nav")
        hit(page, "demo", "#page")
    expect(page.locator("#sandbox")).to_be_visible()


def leave(page, exit_action):
    if exit_action == "interest":
        hit(page, "plans", "#page")
        hit(page, "interest", "#page")
        hit(page, "home", "nav")
    elif exit_action == "menu":
        hit(page, "menu")
        hit(page, "real", "#sheet")
    else:
        hit(page, "real", "#sandbox")
    expect(page.locator("#sandbox")).to_be_hidden()


def export(page):
    hit(page, "menu")
    hit(page, "account", "#sheet")
    with page.expect_download() as event:
        hit(page, "export", "#sheet")
    data = json.loads(event.value.path().read_text())
    hit(page, "close", "#sheet")
    return data


def grade(page):
    hit(page, "revise")
    pick(page, 0, "#sheet")
    phase(page, "review")
    expect(page.locator(".answers strong")).to_have_text(["₹960", "₹1,000", "₹1,000"])


def recovery(page, fault, entry, exit_action):
    page.evaluate("mode => window.fault = mode", "off" if fault == "read" else fault)
    pick(page, 1)
    lock(page)
    before = saved(page)
    if fault in ("once", "full"):
        assert before is None
    sample(page, entry)
    if fault == "full":
        hit(page, "library", "nav")
        hit(page, "recall", "#page")
        page.fill("#recall textarea", "synthetic")
        page.click("#recall button")
        hit(page, "got", "#sheet")
    assert saved(page) == before
    if fault == "read":
        page.evaluate("window.fault = 'read'")
    leave(page, exit_action)
    lock(page)
    if fault == "read":
        page.evaluate("window.fault = 'off'")
    if fault == "once":
        assert saved(page)["lap"]["first"] == "₹960"
        page.reload()
        lock(page)
    if fault == "off":
        assert saved(page) == before
    grade(page)
    if fault == "full":
        expect(page.locator(".under")).to_contain_text("Storage unavailable")
        assert saved(page) is None
        data = export(page)
        assert data["lap"]["lines"][0]["first"] == "₹960"
        assert not data.get("reviews") and not data["history"]
        page.evaluate("window.fault = 'off'")
        hit(page, "next")
    data = saved(page)
    assert not data["history"] and not data.get("reviews") and not data.get("sessions")
    row, = data["lap"]["lines"]
    assert (row["first"], row["last"]) == ("₹960", "₹1,000")
    expect(page.locator(".under")).not_to_contain_text("Storage unavailable")
    page.reload()
    assert saved(page) == data
    phase(page, data["lap"]["phase"])


def other_tab(page, dirty):
    if dirty:
        page.evaluate("window.fault = 'once'")
    pick(page, 1)
    lock(page)
    sample(page, "menu")
    peer = page.context.new_page()
    peer.goto(page.url.split("#")[0])
    if dirty:
        pick(peer, 0)
    else:
        lock(peer)
    hit(peer, "keep")
    latest = saved(peer)
    leave(page, "banner")
    if dirty:
        lock(page)
        expect(page.locator(".under")).to_contain_text("Export this lap")
        hit(peer, "next")
        latest = saved(peer)
        page.wait_for_function("JSON.parse(localStorage.getItem('witlap:lap:1')).lap.phase === 'read'")
        lock(page)
        grade(page)
        assert export(page)["lap"]["lines"][0]["first"] == "₹960"
    else:
        phase(page, "review")
        expect(page.locator(".answers strong").first).to_have_text("₹960")
    assert saved(page) == latest
    assert latest["lap"]["lines"][0]["first"] == ("₹1,000" if dirty else "₹960")


def embedded(page):
    url = page.url
    # Use a same-origin local harness. An opaque parent can block frame storage.
    page.route(url+"fixture-host",lambda r:r.fulfill(content_type="text/html",body="<main></main>"))
    page.goto(url+"fixture-host")
    page.set_content(f'<body style="margin:0;background:black"><iframe style="border:0;width:100%;height:100vh" src="{url}"></iframe>')
    frame = page.frames[1]
    frame.evaluate("window.fault = 'full'")
    pick(frame, 1)
    lock(frame)
    sample(frame, "menu")
    leave(frame, "banner")
    lock(frame)
    hint = frame.locator(".under")
    expect(hint).to_be_visible()
    expect(hint).to_contain_text("Storage unavailable")
    assert frame.evaluate("document.documentElement.scrollWidth <= innerWidth")
    frame.locator("[data-act=keep]").focus()
    page.keyboard.press("Tab")
    expect(frame.locator("[data-act=revise]")).to_be_focused()
    page.keyboard.press("Enter")
    expect(frame.locator("#dialogTitle")).to_be_focused()
    pick(frame, 0, "#sheet")
    phase(frame, "review")


def check_report(page, scope):
    panel = page.locator(scope + " .report")
    expect(panel.locator(".figures b")).to_have_text(["4/5", "2", "4/5"])
    expect(panel.locator(".rgrid > div:first-child > .pair b")).to_have_text(["1 of 1", "1 of 1"])
    expected = [
        ["₹960", "₹1,000", "₹1,000", "₹960"],
        ["No", "No", "No"], ["37", "37", "37"],
        ["Yes", "No", "No", "No"], ["40", "40", "40"],
    ]
    rows = panel.locator(".itemRow")
    expect(rows).to_have_count(5)
    for i, fields in enumerate(expected):
        expect(rows.nth(i).locator(".pair b")).to_have_text(fields)
    with page.expect_download(timeout=12000) as download:
        panel.locator("[data-act=pdf]").click()
    path = download.value.path()
    text = subprocess.check_output(["pdftotext", "-layout", path, "-"], text=True)
    assert len([p for p in text.split("\f") if p.strip()]) == 4
    summary = " ".join(text.split())
    for phrase in ("4/5 2 4/5", "1 fixed", "1 changed away from correct",
                   "Corrected an error when Pip was right 1 of 1",
                   "Moved from right to Pip’s wrong answer 1 of 1"):
        assert phrase in summary, phrase
    for row in expected:
        first, *pip, last, key = row
        phrase = f"First {first} Pip {pip[0] if pip else '—'} Final {last} Key {key}"
        assert phrase in summary, phrase
    return text


def offline(page):
    page.wait_for_function("!!navigator.serviceWorker.controller", timeout=15000)
    page.context.set_offline(True)
    page.reload()
    phase(page, "ask")
    hit(page, "movie", "#intro")
    expect(page.locator("#sheet [data-act=skip]")).to_be_visible()
    hit(page, "skip", "#sheet")
    expect(page.locator("#board")).to_be_focused()
    page.evaluate("window.fault = 'once'")
    page.keyboard.press("b")
    lock(page)
    sample(page, "stats")
    leave(page, "banner")
    page.reload()
    lock(page)
    grade(page)
    for action in ("next", "hide", "reread", "hide"):
        hit(page, action)
    pick(page, 1)
    hit(page, "next")
    page.fill("#numeric input", "37")
    page.press("#numeric input", "Enter")
    hit(page, "next")
    # This failure has a valid, older lap on disk. Never rewind to that snapshot.
    prior = saved(page)
    page.evaluate("window.fault = 'once'")
    pick(page, 0)
    assert saved(page) == prior
    sample(page, "menu")
    leave(page, "interest")
    page.reload()
    expect(page.locator(".mine strong")).to_have_text("Yes")
    hit(page, "revise")
    pick(page, 1, "#sheet")
    hit(page, "next")
    page.fill("#numeric input", "40")
    page.press("#numeric input", "Enter")
    hit(page, "next")
    phase(page, "done")
    data = saved(page)
    assert len(data["history"]) == 1 and data["lap"]["lines"][1]["reopened"]
    pdf = check_report(page, "#board")
    page.reload()
    hit(page, "stats", "nav")
    hit(page, "history", "#page")
    assert check_report(page, "#sheet") == pdf
    assert saved(page) == data


def run(browser, url, case, width=390):
    ctx = browser.new_context(viewport={"width": width, "height": 844},
                              reduced_motion="reduce", timezone_id="Asia/Kolkata")
    try:
        errors = []
        page = ctx.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(4500)
        page.add_init_script(FAULT)
        page.goto(url)
        phase(page, "ask")
        case(page)
        assert not errors, errors
    finally:
        ctx.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--chromium", help="optional executable path")
    parser.add_argument("--control", action="store_true", help="require original P0 on both builds")
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="dist")) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=args.chromium, args=["--disable-gpu"])
        print("Chromium", browser.version)
        web = "http://127.0.0.1:%d/" % server.server_port
        for label, url in [("dist", web), ("portable", Path("WitLap_Preview.html").resolve().as_uri())]:
            if args.control:
                def reproduce(page):
                    page.evaluate("window.fault = 'once'")
                    pick(page, 1)
                    lock(page)
                    assert saved(page) is None
                    sample(page, "menu")
                    leave(page, "banner")
                    phase(page, "ask")
                    pick(page, 0)
                    assert saved(page)["lap"]["first"] == "₹1,000"
                run(browser, url, reproduce)
                print("P0 reproduced", label, "first changed from ₹960 to ₹1,000")
                continue
            for entry in ("menu", "stats"):
                for fault, exit_action in [("once", "banner"), ("full", "menu"),
                                           ("off", "interest"), ("read", "banner")]:
                    run(browser, url, lambda page: recovery(page, fault, entry, exit_action))
                    print("PASS", label, entry, fault, exit_action)
        if not args.control:
            run(browser, web, offline, 345)
            print("PASS offline guest, two recovered advice choices, keyboard, live and historical four-page PDFs")
            for width in (345, 390, 820, 1440):
                run(browser, web, embedded, width)
                print("PASS dark parent, warning, width and keyboard focus", width)
            for dirty in (False, True):
                run(browser, web, lambda page: other_tab(page, dirty))
                print("PASS dist two tabs, unsaved =", dirty)
        browser.close()
        server.shutdown()


if __name__ == "__main__":
    main()
