"""Run the 51 private workbook tasks on loopback. No outbound traffic."""
import os,json,base64
from pathlib import Path
from playwright.sync_api import sync_playwright
url='http://127.0.0.1:5199/v5/'
payload=json.loads(Path(".wrangler/v5/series.json").read_text())
def load(k):return json.loads(base64.b64decode(payload["/v5/series/"+k+".json"][1]))
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
 p=b.new_page(viewport={"width":345,"height":780})
 errors=[]
 p.on("pageerror",lambda e:errors.append(e.message))
 p.set_default_timeout(4800)
 def click(s):
    p.locator('dialog[open]' if p.locator('dialog[open]').count() else 'body').locator('[data-a="'+s+'"]').first.click()
 def act(s):click("learn:"+s)
 def shot(s):
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth && document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth+1")
    if os.environ.get("V5_EVIDENCE"):p.screenshot(path=os.environ["V5_EVIDENCE"]+"/pip-"+s+".png")
 def profile():
    return p.evaluate("""()=>new Promise(resolve=>{const open=indexedDB.open("witlap-rc1-device-1");open.onsuccess=()=>{const db=open.result;const r=db.transaction("slots").objectStore("slots").get("guest");r.onsuccess=()=>{resolve(r.result);db.close()}}})""")
 p.goto(url)
 click("page:1");act("list")
 p.locator('[data-a="learn:open:R1"]').wait_for();shot("lessons")
 for row in load("index"):
    k=row["id"]
    act("open:"+k)
    if k=="R1":
        act("watch")
        assert not p.locator("video").get_attribute("autoplay")
        p.locator("video").evaluate("v=>v.readyState>=1?true:new Promise((ok,fail)=>{v.onloadedmetadata=ok;v.onerror=()=>fail(Error('media'));setTimeout(()=>fail(Error('timeout')),3500)})")
        assert 19.9<p.locator("video").evaluate("v=>v.duration")<20.2
        assert p.locator("track").get_attribute("kind")=="captions"
        act("text");assert "fridge" in p.inner_text("#sheet");act("menu")
        act("step:0");act("step:1");act("step:2");shot("step");act("menu")
    for j,t in enumerate(load(k)["items"]):
        act("try:"+str(j))
        key=t["key"] if type(t["key"])==list else [t["key"]]
        if t["mode"] in ["recall","num"]:
            if t["mode"]=="recall":act("hide")
            if t["id"]=="R11":
                assert "mango" not in p.inner_html("#sheet").lower()
                act("hint")
            for i,value in enumerate(key):
                p.locator("#pipTry input").nth(i).fill(value)
            if t["id"]=="A63":shot("table")
            p.locator("#pipTry button").click()
        else:
            for v in key:
                n=t["tokens"].index(v) if "tokens" in t else int(v)-1
                act("pick:"+str(n))
            act("submit")
        p.get_by_text("That works",exact=True).wait_for()
        act("menu")
    act("list")
 assert len(profile()["lessons"])==51 and profile()["lessons"]["R11"]=="assisted"
 assert "mango" not in json.dumps(profile()).lower()
 before=profile()
 act("open:R1");act("try:0");act("answer");act("menu")
 assert profile()==before
 assert p.evaluate("caches.keys().then(async names=>(await Promise.all(names.map(async n=>(await (await caches.open(n)).keys()).map(r=>r.url)))).flat().every(u=>!u.includes('/series/')))")
 assert not errors,errors
 print("PASS 15 lessons + mixed, 51 UI submissions, captions, transcript, steps, review immutability, no raw recall or cached media")
 b.close()
