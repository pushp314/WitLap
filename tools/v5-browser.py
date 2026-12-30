"""Browser regression for the synthetic loopback Worker only. No sign-in required."""
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

URL = 'http://127.0.0.1:5198/v5/'
out = Path(os.environ['V5_EVIDENCE']) if 'V5_EVIDENCE' in os.environ else None
if out:
    out.mkdir(parents=True, exist_ok=True)


def snapshot(page, key="A"):
    return page.evaluate("""key=>new Promise((resolve,reject)=>{
      const r=indexedDB.open("witlap-v5-synthetic-1");
      r.onsuccess=()=>{const db=r.result;
        const v=db.transaction("slots").objectStore("slots").get(key);
        v.onsuccess=()=>{resolve(v.result);db.close()};v.onerror=()=>reject(v.error)}
    })""", key)


def button(page, name):
    node = page.locator("dialog[open]" if page.locator("dialog[open]").count() else "body")
    return node.get_by_role("button", name=name, exact=True)


def tap(page, name):
    button(page, name).click()


def fit(page, name):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), name
    assert page.evaluate("!document.querySelector('dialog[open]') || document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth+1")
    if out:
        page.screenshot(path=str(out / (name + ".png")))


def ready(page):
    page.goto(URL)
    page.locator('[data-a=start]').wait_for()
    page.evaluate("navigator.serviceWorker.ready.then(r=>r.scope)")


def replay(page, saved, entry):
    before = snapshot(page)
    if entry:
        tap(page, entry)
    tap(page, "Untimed rehearsal")
    for i in range(3):
        if i:
            tap(page, "Repeat")
        for x in range(8):
            tap(page, "Wait")
        expected = ["Repeat", "Done"]
        if saved:
            expected.insert(1, "View original")
        assert page.locator("#sheet button").all_text_contents() == expected
        assert not page.locator(".pad").count()
        assert snapshot(page) == before
    if saved:
        tap(page, "View original")
        assert "45 of 48" in page.locator("#sheet").inner_text()
        assert "10 of 12" in page.locator("#sheet").inner_text()
    tap(page, "Done")
    page.wait_for_timeout(80)
    assert snapshot(page) == before


def pilot(page):
    tap(page, "Try Memory Walk")
    page.route("**/memory.mp4",lambda route:route.abort())
    tap(page,"Watch Pip · 20 seconds")
    page.get_by_text("Video unavailable.",exact=False).wait_for()
    tap(page,"Read transcript")
    tap(page,"Back to lesson")
    page.unroute("**/memory.mp4")
    tap(page, "Watch Pip · 20 seconds")
    assert not page.locator("video").get_attribute("autoplay")
    page.locator("video").evaluate("""v=>v.readyState>=1?true:new Promise((ok,fail)=>{
        v.onloadedmetadata=ok;v.addEventListener("error",()=>fail(Error("No metadata")));
        setTimeout(()=>fail(Error("Metadata timeout")),3500);
    })""")
    assert 19 < page.locator("video").evaluate("v=>v.duration") < 21
    tap(page, "Back to lesson")
    tap(page, "Step by step")
    for _ in range(2):
        tap(page, "Next step")
    tap(page, "Back to lesson")
    tap(page, "Read transcript")
    assert not snapshot(page, "B")['memory']
    tap(page, "Try Market run")
    tap(page, "Hide and recall")
    page.locator("#recall input").first.wait_for()
    assert "mango" not in page.locator("#sheet").inner_html().lower()
    page.locator("#recall input").first.fill("Mango")
    tap(page, "Show hint")
    page.locator("[data-a=hint]").wait_for(state="detached")
    assert page.locator("#recall input").first.input_value() == "Mango"
    for field, value in zip(page.locator("#recall input").all(), ["Mango","brush","candle","sock"]):
        field.fill(value)
    tap(page, "Check recall")
    page.get_by_text("4 of 4 stops", exact=True).wait_for()
    first = snapshot(page, "B")['memory']['R11']
    assert first['help'] and first['guided'] and all(first['correct'])
    assert "mango" not in json.dumps(snapshot(page, "B")).lower()
    tap(page, "All routes")
    tap(page, "Review Market run · 4 stops")
    tap(page, "Show worked answer")
    tap(page, "Choose 6 stops")
    tap(page, "Hide and recall")
    page.reload()
    tap(page, "Practice")
    tap(page, "Try Memory Walk")
    tap(page, "Resume Late train · 6 stops")
    page.locator("#recall input").first.wait_for()
    assert page.locator("#recall input").count() == 6
    tap(page, "Show worked answer")
    tap(page, "Choose 8 stops")
    tap(page, "Hide and recall")
    page.locator("#recall input").first.wait_for()
    assert page.locator("#recall input").count() == 8
    tap(page, "Show worked answer")
    tap(page, "Done")
    assert snapshot(page, "B")['memory']['R11'] == first
    assert len(snapshot(page, "B")['memory']) == 3
    assert page.request.get(URL + "ps01.2/workbook.pdf").body().startswith(b"%PDF")
    print("PASS R1 video, steps, transcript, hidden text, hints, R11–13, resume, workbook and first attempt")


def main(browser):
    ctx = browser.new_context(viewport={'width':390,'height':844}, color_scheme='dark', reduced_motion='reduce', accept_downloads=True)
    ctx.set_default_timeout(4500)
    p = ctx.new_page()
    errors = []
    p.on("pageerror",lambda e: errors.append(str(e)[:120]))
    ready(p)
    p.keyboard.press('Tab')
    assert p.evaluate("document.activeElement.tagName") == "A"
    for w,h in [(320,640),(345,720),(360,720),(390,844),(430,932),(844,390),(820,1024),(1440,900)]:
        p.set_viewport_size({"width":w,"height":h})
        fit(p,"home-"+str(w))
    p.set_viewport_size({"width":390,"height":744})
    p.evaluate("document.documentElement.style.fontSize='200%'")
    fit(p,"text-200")
    p.evaluate("document.documentElement.style.fontSize=''")
    tap(p,"Start my lap")
    tap(p,"Pause")
    p.reload()
    tap(p,"Resume")
    assert not snapshot(p)['active']['locked']
    tap(p,"15")
    p.locator('[data-a=keep]').wait_for()
    assert button(p,'Keep').evaluate('b=>getComputedStyle(b).backgroundColor') == button(p,'Switch').evaluate('b=>getComputedStyle(b).backgroundColor')
    fit(p,"advice")
    before = snapshot(p)
    assert before["active"]["locked"] == "A"
    ctx.set_offline(True)
    p.reload()
    tap(p,"Resume")
    assert snapshot(p) == before
    tap(p,"Switch")
    tap(p,"18")
    tap(p,"Next question")
    tap(p,"I’m ready")
    tap(p,"Read the note again")
    p.reload()
    tap(p,"Resume")
    assert snapshot(p)['active']['reread'] and snapshot(p)['active']['help']
    tap(p,"No")
    tap(p,"Next question")
    for num in ["-1","3.7","1234567","000037"]:
        p.locator("#digits").fill(num)
        tap(p,"Check answer")
        if num != "000037":
            assert len(snapshot(p)['active']['lines']) == 2
    tap(p,"Next question")
    tap(p,"Yes")
    tap(p,"Switch")
    tap(p,"Next question")
    p.locator("#digits").fill("40")
    tap(p,"Check answer")
    tap(p,"See my lap")
    p.locator('[data-a="report:0"]').wait_for()
    assert p.locator(".scores b").all_text_contents() == ['4/5','4/5']
    assert "2 changed · 1 gained · 1 lost" in p.inner_text("body")
    assert p.locator('#main .cta').inner_text() == "Change the pace"
    assert not p.locator("dialog[open]").count()
    fit(p,"result")
    p.set_viewport_size({"width":345,"height":640})
    p.evaluate('window.scrollTo(0,134)')
    tap(p,"View report")
    assert "1 of 1 opportunities" in p.inner_text("#sheet")
    y = p.evaluate("window.scrollY")
    fit(p,"report")
    pdf=p.pdf(format="A4")
    assert pdf.startswith(b"%PDF") and len(pdf)>10000
    if out:
        (out/"report.pdf").write_bytes(pdf)
    p.go_back()
    p.wait_for_timeout(100)
    assert p.evaluate("document.activeElement.innerText") == "View report"
    assert abs(p.evaluate("window.scrollY")-y) <= 1
    before=snapshot(p)
    tap(p,"Preview sharing")
    assert not "4/5" in p.locator("#sheet").inner_text() and p.url == URL
    fit(p,"share")
    tap(p,"Cancel")
    p.wait_for_timeout(100)
    assert snapshot(p) == before
    tap(p,"Change the pace")
    tap(p,"Show worked answer")
    p.locator("[data-a=worked]").wait_for(state="detached")
    p.locator("#try input").fill("9")
    p.locator("#try input").press("Enter")
    p.get_by_text("Correct",exact=True).wait_for()
    tap(p,"Done")
    p.wait_for_timeout(100)
    assert snapshot(p)["practice"]["P1"] == {"assisted":True, "correct":True}
    assert snapshot(p)["history"] == before["history"]
    assert "REVIEW" in p.inner_text("#main").upper()
    tap(p,"Practice")
    replay(p,False,None)
    replay(p,False,"One-minute round")
    p.evaluate("""()=>new Promise(resolve=>{const r=indexedDB.open("witlap-v5-synthetic-1");
      r.onsuccess=()=>{const db=r.result,tx=db.transaction("slots","readwrite"),s=tx.objectStore("slots"),v=s.get("A");
        v.onsuccess=()=>{const d=v.result;d.focus=[{day:Date.parse(d.history[0].packet.date)/86400000,a:{hit:23,extra:1},b:{hit:22,extra:1}}];d.revision++;s.put(d,"A")};
        tx.oncomplete=()=>{db.close();resolve()}}})""")
    p.reload()
    tap(p,"Practice")
    replay(p,True,None)
    replay(p,True,"View original")
    tap(p,"Untimed rehearsal")
    tap(p,"Tap")
    p.keyboard.press("Escape")
    p.wait_for_timeout(100)
    tap(p,"View original")
    assert "45 of 48" in p.locator("#sheet").inner_text()
    tap(p,"Done")
    ctx.set_offline(False)
    p.reload()
    tap(p,"Library")
    with p.expect_download() as pending:
        tap(p,"Export synthetic progress")
    assert json.loads(pending.value.path().read_bytes()) == snapshot(p)
    paths=p.evaluate("caches.keys().then(async ks=>Promise.all(ks.map(async k=>(await(await caches.open(k)).keys()).map(r=>new URL(r.url).pathname))))")
    assert len(paths)==1 and len(paths[0]) == 13 and not any('today' in s or 'ps01' in s or 'features' in s for s in paths[0])
    tap(p,"Switch to profile B")
    tap(p,"Start my lap")
    tap(p,"15")
    p.locator('[data-a=keep]').wait_for()
    assert snapshot(p,"B")['active']['packet'] == before['history'][0]['packet']
    p.reload()
    tap(p,"Resume")
    tap(p,"Pause")
    tap(p,"Progress")
    p.locator("#sample").select_option("1")
    assert "One-sided" in p.inner_text("body")
    tap(p,"Practice")
    if "--r1" in sys.argv:
        pilot(p)
    else:
        assert p.request.get(URL+'ps01.2/lesson.json').status == 404
        assert not p.locator('[data-a=pip]').count()
    assert not errors, errors
    print("PASS 8 viewports, enlarged text, offline lap, advice, reread, numbers, equal totals, Back, PDF, share, 12 replays, export, shell allowlist, profiles")
    ctx.close()


def faults(browser):
    ctx=browser.new_context()
    ctx.set_default_timeout(4500)
    a,b=ctx.new_page(),ctx.new_page()
    ready(a)
    ready(b)
    tap(a,"Start my lap")
    tap(a,"15")
    a.locator("[data-a=keep]").wait_for()
    prior=snapshot(a)
    tap(b,"Start my lap")
    b.locator("#status").wait_for()
    assert snapshot(b) == prior and "Another tab" in b.inner_text("#status")
    ctx.close()
    ctx=browser.new_context()
    ctx.set_default_timeout(4500)
    ctx.add_init_script('Object.defineProperty(window,"indexedDB",{get(){throw Error("blocked")}})')
    a=ctx.new_page()
    ready(a)
    tap(a,"Start my lap")
    tap(a,"15")
    a.locator('[data-a=keep]').wait_for()
    assert "storage unavailable" in a.inner_text("#status")
    with a.expect_download() as pending:
        tap(a,"Export copy")
    assert json.loads(pending.value.path().read_bytes())['active']['locked']=='A'
    ctx.close()
    print("PASS two-tab stale writer refused, blocked storage in-memory first choice and export")


with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
    print("Chromium",browser.version)
    main(browser)
    faults(browser)
    browser.close()
