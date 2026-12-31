"""Offline-only. Routes intercept the complete auth and PostgREST exchange."""
import os,json,time,sys
from pathlib import Path
from playwright.sync_api import sync_playwright

url='http://127.0.0.1:5199/v5/'
out=Path(os.environ.get('V5_EVIDENCE','../proof-rc'))
out.mkdir(exist_ok=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
 ctx=b.new_context(viewport={"width":390,"height":844},service_workers="block")
 p=ctx.new_page()
 p.set_default_timeout(4200)
 errors=[]
 p.on("pageerror",lambda e:errors.append(e.message))
 calls=[]
 fixture={"account":"a","cloud":None,"stale":False,"grant":True}
 def mock(route):
    req=route.request
    if req.url.startswith("http://127.0.0.1:5199/"):
        route.continue_()
        return
    if not req.url.startswith("https://ngyqmqecdmkygsajvvia.supabase.co/"):
        errors.append("external request")
        route.abort()
        return
    h={"access-control-allow-origin":"http://127.0.0.1:5199","access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,OPTIONS"}
    def reply(data,status=200):
        route.fulfill(status=status,content_type="application/json",headers=h,body=json.dumps(data))
    if req.method=="OPTIONS":reply({});return
    key=req.url.split("?")[0].split("/")[-1];calls.append(key)
    who=fixture["account"]
    u={"id":who,"aud":"authenticated","role":"authenticated","app_metadata":{},"user_metadata":{}}
    if key=="authorize":
        assert "code_challenge_method=s256" in req.url.lower()
        route.fulfill(status=302,headers={"location":url+"?code=fake-code"})
    elif key=="token":
        assert req.post_data_json["code_verifier"] and req.post_data_json["auth_code"]=="fake-code"
        reply({"access_token":"stub-"+who,"refresh_token":"unused","expires_in":3600,"token_type":"bearer","user":u})
    elif key=="logout":reply({})
    elif req.headers.get("authorization")!="Bearer stub-"+who:reply({},401)
    elif key=="user":reply(u)
    elif key=="witlap_rc1_sync":
        data=req.post_data_json
        if data['op']=='save':
            if fixture['stale']:reply({},409);return
            assert data['expected']==(fixture['cloud'] or {}).get('version')
            fixture['cloud']={"version":"test-rev","state":data["doc"]}
        reply(fixture['cloud'])
    elif key=="witlap_rc1_shelf":reply([{"slug":"test","title":"Sample","total":2,"edition":1}])
    elif key=="read_book_page":
        if not fixture['grant']:reply({},403)
        else:reply({"body":"<img src=x> private text","total":2})
    else:errors.append(key);route.abort()
 ctx.route("**/*",mock)
 def click(s):
    p.locator('[data-a="'+s+'"]').first.click()
 def wait(s):
    p.locator('[data-a="'+s+'"]').first.wait_for()
 def shot(name):
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth && (!document.querySelector('dialog[open]')||document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth+1)")
    p.screenshot(path=str(out/("rc-"+name+".png")))
 def login():
    click("page:3");click("acct:signin");click("acct:login")
    assert not p.locator("#adult").is_checked()
    p.check("#adult");click("acct:login")
    p.get_by_text("Account",exact=True).wait_for()
    assert p.url==url
 p.goto(url+"?error=access_denied");wait("start")
 assert "cancelled" in p.inner_text("#notice") and not calls
 assert "Demo" not in p.inner_text("body")
 p.goto(url);wait("start")
 for width in [320,390,768,1440]:
    p.set_viewport_size({'width':width,'height':840})
    shot(str(width))
 p.set_viewport_size({'width':360,'height':760})
 click("guide");shot("intro");click("close")
 click("start");p.locator("main .options button").first.click()
 p.goto(url);wait("resume");assert not calls
 p.evaluate("localStorage.setItem('witlap:lap:1',JSON.stringify({history:[{day:20000,initial:5,final:3}]}))")
 click("page:3");click("acct:archive");assert "Final 3/5" in p.inner_text("#sheet")
 click("close")
 login();wait("start");p.reload();wait("start")
 click("page:3");wait("acct:sync");shot("account")
 click("acct:guest");click("acct:apply");p.get_by_text("Combined on this device.",exact=True).wait_for();click("close")
 click("acct:sync");click("acct:save");p.get_by_text("Backup saved",exact=True).wait_for();click("close")
 assert fixture["cloud"]["state"]["active"]
 fixture["stale"]=True
 click("acct:sync");click("acct:save");p.get_by_text("A newer copy",exact=False).wait_for();click("close")
 click("acct:books");click("acct:book:0-1");wait("acct:book:0-2");shot("reader")
 assert p.locator("article img").count()==0
 fixture["grant"]=False
 click("acct:book:0-2");p.get_by_text("Couldn’t verify",exact=False).wait_for();assert "private text" not in p.inner_text("#sheet")
 click("close");click("acct:logout");wait("resume")
 assert not p.evaluate("sessionStorage.getItem('witlap-rc1-auth')")
 fixture["account"]="b";login();wait("start")
 assert "Resume" not in p.inner_text("main")
 p.goto(url+"qa/");wait("start");assert "Demo A" in p.inner_text("body")
 assert not errors,errors
 print("PASS guest, mobile layout, cancellation, synthetic Google PKCE callback, reload, separate accounts, explicit guest merge, stale save, guarded reader, logout, QA isolation",len(calls),"mock requests")
 b.close()
