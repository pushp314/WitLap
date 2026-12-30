"""Controlled IST rollover, replacement, history and stale-tab tests on loopback only."""
import os
from datetime import datetime, timezone, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
import copy
import subprocess
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:5198/v5/"


def db(page):
    return page.evaluate("""()=>new Promise(resolve=>{
      const req=indexedDB.open("witlap-v5-synthetic-1");
      req.onsuccess=()=>{
        const d=req.result,r=d.transaction("slots").objectStore("slots").get("A");
        r.onsuccess=()=>{resolve(r.result);d.close()}
      }
    })""")


def click(page, key):
    page.locator('[data-a="'+key+'"]').first.click()


def report(page):
    click(page,"report:0")
    page.locator("#sheet .detail").first.wait_for()
    html=page.locator("#sheet").inner_html()
    with TemporaryDirectory() as tmp:
        pdf=Path(tmp)/"report.pdf"
        page.pdf(path=pdf,format="A4")
        text=subprocess.check_output(["pdftotext",str(pdf),"-"])
    page.go_back()
    page.locator("dialog").wait_for(state="hidden")
    assert b"40 km/h" in text and b"15" in text
    return html,text


with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
    for answered in [False,True]:
        ctx=browser.new_context(viewport={"width":390,"height":844})
        ctx.set_default_timeout(6000)
        p=ctx.new_page()
        current=p.request.get(URL+"today").json()
        start=datetime.fromisoformat(current["date"]).replace(tzinfo=timezone.utc,hour=18,minute=29)
        p.clock.set_fixed_time(start)
        p.goto(URL)
        p.evaluate("navigator.serviceWorker.ready.then(r=>r.scope)")
        click(p,"start")
        p.locator('[data-a="answer:A"]').wait_for()
        if answered:
            click(p,"answer:A")
            p.locator('[data-a=keep]').wait_for()
        click(p,"pause")
        prior=db(p)
        ctx.set_offline(True)
        p.clock.set_fixed_time(start+timedelta(minutes=2))
        p.reload()
        click(p,"resume")
        assert db(p)==prior and prior['active']['packet']==current
        if not answered:
            p.locator('[data-a="answer:A"]').wait_for()
            assert prior["active"]["locked"]==""
            ctx.close()
            continue
        assert prior["active"]["locked"]=="A"
        for key in ["switch","answer:B","advance","read","answer:No","advance"]:
            click(p,key)
        p.locator("#digits").fill("000037")
        p.locator("#digits").press("Enter")
        click(p,"advance")
        p.locator('[data-a="answer:Yes"]').wait_for()
        prior=db(p)
        assert prior["active"]["lines"][2]["first"]=="37"
        new=copy.deepcopy(current)
        new["cards"][0]["key"]="C"
        new["cards"][0]["version"]=2
        new["release"]="a"*64
        p.route("**/v5/today",lambda route:route.fulfill(json=new))
        ctx.set_offline(False)
        with p.expect_response("**/v5/today"):
            p.reload()
        click(p,"resume")
        assert db(p)==prior
        for key in ["answer:Yes","switch","advance"]:
            click(p,key)
        p.locator("#digits").fill("40")
        p.locator("#digits").press("Enter")
        click(p,"advance")
        p.locator('[data-a="report:0"]').wait_for()
        before=db(p)
        first=report(p)
        with p.expect_response("**/v5/today"):
            p.reload()
        second=report(p)
        assert before==db(p) and first==second
        assert before["history"][0]["packet"]==current
        assert first[0].count("4/5")==2 and "1 gained" in first[0] and "1 lost" in first[0]
        print("PASS IST rollover before lock and during advice, offline Q3, changed key on reconnect, identical HTML and decoded PDF after reload")
        ctx.close()
    browser.close()
