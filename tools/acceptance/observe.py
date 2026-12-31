"""Independent synthetic observations only. Run in the root of the unpacked kit."""

import datetime as dt, hashlib, json, os, sys, subprocess as sp, traceback
from pathlib import Path
from playwright.sync_api import sync_playwright

out = Path("runs")
out.mkdir(exist_ok=True)


def read(n):
    return json.loads(Path(n).read_text())


def digest(v):
    return hashlib.sha256(
        json.dumps(
            v, sort_keys=True, separators=(",", ":"), ensure_ascii=False
        ).encode()
    ).hexdigest()


def write(n, v):
    (out / n).write_text(json.dumps(v, ensure_ascii=False, indent=2) + "\n")


meta = read("identity.json")
assert (
    hashlib.sha256(Path("candidate.mjs").read_bytes()).hexdigest()
    == meta["worker_sha256"]
)
cases = read("inputs/cases.json")
day = read("inputs/day.json")
url = "http://127.0.0.1:5212/v5/"


def instant(m=0):
    return dt.datetime.fromisoformat("2026-12-30T18:29:00+00:00") + dt.timedelta(
        minutes=m
    )


spy = """()=>{
window.ob={writes:[],events:[],send:0,copy:[],timedLock:0,timedPad:0};
for(const key of ['put','add','delete','clear']){
 const old=IDBObjectStore.prototype[key];
 IDBObjectStore.prototype[key]=function(...args){ob.writes.push({store:this.name,key,state:structuredClone(args[0])});return old.apply(this,args)}
}
Object.defineProperty(navigator,'share',{value:async()=>{ob.send++}});
Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{ob.copy.push(s)}}});
if(navigator.locks){const old=navigator.locks.request.bind(navigator.locks);navigator.locks.request=(k,...args)=>{if(k.startsWith('witlap-focus-'))ob.timedLock++;return old(k,...args)}}
new MutationObserver(ms=>{for(const m of ms)for(const e of m.addedNodes)if(e?.matches?.('.pad')||e.querySelector?.('.pad'))ob.timedPad++}).observe(document,{childList:true,subtree:true});
document.addEventListener('click',e=>{const b=e.target.closest('button');if(b)ob.events.push(b.dataset.a||b.innerText)},true)
}"""


def sel(name):
    return p.locator('[data-a="' + name + '"]:visible').first


def click(name):
    sel(name).click()


def wait(name):
    sel(name).wait_for()


def nav(i):
    p.locator('[data-page="' + str(i) + '"]').click()


def close():
    p.keyboard.press("Escape")
    until("!document.querySelector('dialog').open && !history.state?.panel")


def until(condition):
    for _ in range(120):
        if p.evaluate(condition):
            return
        p.wait_for_timeout(35)
    raise RuntimeError(condition)


def probe():
    p.evaluate(
        """async()=>{window.m=await import('/probe.mjs');window.v=new m.Vault('witlap-rc1-device-1');await v.open();}"""
    )


def profile():
    return p.evaluate("v.read('guest')")


def save():
    trace["segments"].append(p.evaluate("ob"))


def reload(offline=False):
    save()
    p.reload()
    p.wait_for_selector("main button")
    p.wait_for_load_state("domcontentloaded")
    if not offline:
        probe()


def seed(value):
    p.evaluate(
        """s=>new Promise((ok,fail)=>{const tx=v.db.transaction("slots","readwrite");tx.objectStore("slots").put(s,"guest");tx.oncomplete=()=>ok(1);tx.onabort=fail})""",
        value,
    )
    p.evaluate("ob.writes=[]")
    reload()


def offline():
    until("!!navigator.serviceWorker.controller")
    ctx.set_offline(True)
    trace["offline"] = p.evaluate("!navigator.onLine")


def online():
    ctx.set_offline(False)
    until("navigator.onLine")


def shot(n):
    p.evaluate("document.fonts.ready")
    p.screenshot(path=out / (n + ".png"), animations="disabled")


def snap(n):
    trace[n] = dict(state=profile(), text=p.locator("main").inner_text())


def number(v):
    field = p.locator("#digits")
    field.fill(v)
    field.press("Enter")


def start():
    click("start")
    wait("answer:A")


def lock():
    start()
    click("answer:A")
    wait("keep")


def report(n):
    click("report:0")
    wait("print")
    txt = p.locator("#sheet").inner_text()
    path = out / (id + "-" + n + ".pdf")
    p.pdf(path=path, format="A4", print_background=True)
    pdf = sp.check_output(["pdftotext", str(path), "-"]).decode().strip()
    close()
    return dict(report_text=txt, pdf_facts=pdf)


def export():
    with p.expect_download() as job:
        click("export")
    return read(job.value.path())


def score(c):
    if id == "S12":
        trace["surface"] = "model"
        trace["result"] = p.evaluate(
            "a=>m.aggregateOnly(a.first,a.final)", c["initial"]["archive"]
        )
        return
    if id == "S08":
        s = profile()
        s["practice"]["P5"] = dict(correct=True, assisted=False)
        seed(s)
    snap("before")
    start()
    vector = c["actions"][0]
    trace["locks"] = []
    for i, (a, b) in enumerate(zip(vector["first"], vector["final"])):
        if i == 1:
            click("read")
            if id == "paired":
                click("reread")
                p.locator("blockquote").wait_for()
        if i in [2, 4]:
            number(a)
        else:
            click("answer:" + a)
        if i in [0, 3]:
            wait("keep")
            trace["locks"].append(
                dict(
                    active=profile()["active"],
                    text=p.locator("main").inner_text(),
                    emphasis=p.locator("main .pair button").evaluate_all(
                        "els=>els.map(e=>{const s=getComputedStyle(e);return [s.backgroundColor,s.color,s.fontWeight,s.height,Math.round(e.getBoundingClientRect().width)]})"
                    ),
                )
            )
            if id == "S01" and not i:
                shot("advice")
            click("keep" if a == b else "switch")
            if a != b and i == 0:
                click("answer:" + b)
        wait("advance")
        trace.setdefault("committed", []).append(profile()["active"]["lines"][-1])
        click("advance")
    wait("report:0")
    snap("home")
    trace["default_open"] = p.locator("dialog").evaluate("d=>d.open")
    trace["primary"] = p.locator("main .panel .cta").get_attribute("data-a")
    if id == "S01":
        shot("complete")
    trace.update(report("initial"))
    reload()
    wait("report:0")
    snap("reopened")
    trace["later"] = report("reopened")
    if id == "S09":
        offline()
        trace["miss"] = p.evaluate(
            """async()=>{try{await fetch('/v5/uncached-inventory',{cache:'no-store'});return false}catch{return !navigator.onLine}}"""
        )
    trace["outcome"] = p.evaluate(
        """async link=>{
    const s=await v.read('guest'),l=s.history[0],f=m.facts(l);
    const inv=link==='offline_missing'?[]:link==='wrong_method'?m.drills.map(x=>({...x,method:'unrelated'})):m.drills;
    const cue=m.next(l,s,inv);
    return {facts:f,cue,available:inv.map(x=>[x.id,x.method]),home_primary:cue?.review?'labelled_review':(cue?.drill.id??'free_choice')}
    }""",
        c["initial"].get("link", ""),
    )
    if id == "S09":
        online()


def original(c):
    s = p.evaluate(
        """({day,a})=>{const s=m.blank();m.start(s,day);for(let i=0;i<5;i++){
    if(i===1)s.active.phase='ask';m.answer(s.active,a.first[i]);if(s.active.phase==='advice')m.answer(s.active,a.final[i]);m.advance(s)}return s}""",
        {"day": day, "a": cases[0]["actions"][0]},
    )
    if c.get("official"):
        s["focus"] = [dict(c["official"], day=20817)]
    seed(s)
    wait("report:0")


def offer():
    replacement = read("inputs/replacement.json")

    def route(r):
        trace["offered"] = replacement
        r.fulfill(json=replacement)

    p.route("**/v5/today", route)


def recovery(c):
    if id == "R01":
        snap("entry")
        return
    if id == "R12":
        trace["surface"] = "route-control"
        trace["delta"] = meta["frozenV4Delta"]
        trace["legacy"] = p.evaluate(
            "async()=>{const r=await fetch('/');return [r.status,await r.text()]}"
        )
        return
    if id in ("R09", "R10"):
        original({})
        snap("original")
        if id == "R09":
            p.evaluate("window.scrollTo(0,134)")
            trace["before_scroll"] = p.evaluate("scrollY")
            sel("report:0").evaluate("e=>{e.focus({preventScroll:true});e.click()}")
            wait("print")
            p.go_back()
            until("!document.querySelector('dialog').open")
            trace["back"] = p.evaluate(
                "()=>[scrollY,document.activeElement.innerText,document.querySelector('nav [aria-current=page]').innerText]"
            )
        else:
            trace["before"] = report("v1")
            offer()
            reload()
            wait("report:0")
            trace["after"] = report("substitution")
        snap("restored")
        return
    if id == "R02":
        start()
        click("pause")
        wait("resume")
        snap("paused")
        p.clock.set_fixed_time(instant(2))
        p.route("**/v5/today", lambda r: r.fulfill(json=read("inputs/tomorrow.json")))
        reload()
        wait("resume")
        snap("restored")
        return
    lock()
    if id == "R06":
        trace["status"] = p.locator("#status").inner_text()
        trace["memory"] = export()
        return
    snap("lock")
    if id in ["R03", "R07"]:
        if id == "R07":
            click("keep")
            click("advance")
            click("read")
            click("reread")
            p.locator("blockquote").wait_for()
        snap("before")
        offline()
        if id == "R03":
            p.clock.set_fixed_time(instant(2))
        reload(True)
        click("resume")
        wait("keep" if id == "R03" else "answer:No")
        trace["offline_text"] = p.locator("main").inner_text()
        online()
        probe()
    if id == "R04":
        click("pause")
        nav(3)
        click("acct:signin")
        wait("acct:login")
        p.locator("#sheet [data-a=close]").click()
        nav(0)
        click("resume")
        wait("keep")
    if id == "R05":
        trace["surface"] = "merge-model + guest"
        trace["conflict"] = p.evaluate(
            """async()=>{const a=await v.read('guest'),b=structuredClone(a);b.active.locked='C';b.revision++;
        const before=structuredClone({a,b});let error=null;try{m.merge(a,b)}catch(e){error=e.message}return {before,after:{a,b},error}}"""
        )
    if id in ["R08", "R11"]:
        click("keep")
        click("advance")
        click("read")
        click("answer:No")
        click("advance")
        p.locator("#digits").wait_for()
        snap("before")
        if id == "R08":
            offline()
            number("000037")
            click("advance")
            wait("answer:Yes")
            offer()
            with p.expect_response("**/v5/today"):
                online()
        else:
            for v0 in ["1234567", "-1", "3.7"]:
                number(v0)
                trace.setdefault("rejected", []).append(
                    [
                        v0,
                        p.locator("#digits").evaluate("e=>!e.validity.valid"),
                        profile()["revision"],
                    ]
                )
    snap("restored")


def focused(c):
    if id == "F05":
        trace["surface"] = "two IndexedDB transactions"
        trace["race"] = p.evaluate("""async()=>{
        const w=new m.Vault(v.name);await w.open();const a=await v.read('guest'),b=await w.read('guest');
        const line=(hit,extra)=>({hit,extra}),commit=async(db,s,x,y)=>{try{await db.write('guest',s,d=>m.recordFocus(d,{day:20817,a:x,b:y}));return 'accepted'}catch(e){return e.constructor.name}}
        const outcomes=[await commit(v,a,line(23,1),line(22,1)),await commit(w,b,line(24,0),line(24,0))];
        const after=await w.read('guest');return {a,b,outcomes,after}}""")
        reload()
        nav(1)
        click("focus")
        trace["retry"] = p.locator("#sheet").inner_text()
        return
    original(c["initial"])

    def protect(n):
        s = profile()
        facts = report(n)
        nav(3)
        copy = export()
        nav(0)
        wait("report:0")
        facts.update(
            history=s["history"],
            official=(s["focus"] or [None])[0],
            first_vector=[r["first"] for r in s["history"][0]["lines"]],
            export_facts=copy,
        )
        trace[n] = dict(raw=facts, sha256={k: digest(v) for k, v in facts.items()})

    protect("before")
    nav(1)
    trace["entry"] = p.locator("main").inner_text()
    if id in ("F03", "F04"):
        click("focus")
        p.locator("#sheet [data-a=rehearse]").click()
    else:
        click("rehearse")
    sheet = p.locator("#sheet")

    def push(name):
        sheet.get_by_role("button", name=name, exact=True).click()

    if id == "F06":
        push("Wait")
        close()
    else:
        for i in range(3):
            if i:
                push("Repeat")
            for j in range(8):
                push("Wait")
            trace.setdefault("rounds", []).append(
                sheet.locator("button").all_inner_texts()
            )
        push("Done")
    if c["initial"]["official"]:
        click("focus")
        trace["original"] = sheet.inner_text()
        close()
    reload()
    wait("report:0")
    protect("after")


def ui(c):
    original({})
    snap("before")
    if id == "U02":

        session = ctx.new_cdp_session(p)
        session.send("Network.enable")
        session.send(
            "Network.emulateNetworkConditions",
            dict(
                offline=False,
                latency=400,
                downloadThroughput=500000,
                uploadThroughput=250000,
            ),
        )
        reload()
        wait("report:0")
        snap("guest")
        nav(3)
        snap("account")
        p.go_back()
        p.wait_for_timeout(200)
        trace["route"] = p.url
        if p.url.startswith(url):
            snap("returned")
        return
    for width in (320, 345):
        p.set_viewport_size(dict(width=width, height=640))
        click("share")
        wait("copy")
        p.evaluate("document.fonts.ready")
        for shape in ("wide", "square"):
            p.locator(".preview." + shape).screenshot(path=out / f"{width}-{shape}.png")
        p.evaluate("document.querySelector('dialog').scrollTop=0")
        p.wait_for_timeout(120)
        shot(f"{width}-preview")

        def pixels():
            return hashlib.sha256(p.screenshot(animations="disabled")).hexdigest()

        normal = pixels()
        p.evaluate("document.querySelector('.skills').style.visibility='hidden'")
        masked = pixels()
        p.evaluate("document.querySelector('.skills').style.visibility=''")
        restored = pixels()
        trace.setdefault("pixels", {})[width] = [normal, masked, restored]
        p.locator("#sheet [data-a=close]").click()
    trace["cancel"] = p.evaluate("ob")
    click("share")
    click("copy")
    trace["interception"] = p.evaluate("ob")


def screens():
    measurements = []
    for w, h in [(320, 640), (345, 640), (390, 844), (820, 1050), (1440, 900)]:
        p.set_viewport_size(dict(width=w, height=h))
        p.goto(url)
        wait("start")
        probe()
        for i in range(4):
            if i:
                nav(i)
            name = str(w) + "-" + str(i)
            shot(name)
            measurements.append(
                p.evaluate(
                    """name=>({name,scroll:document.documentElement.scrollWidth,width:innerWidth,small:[...document.querySelectorAll('button,a')].filter(e=>e.offsetHeight&&Math.min(e.offsetHeight,e.offsetWidth)<44).map(e=>[e.innerText,e.offsetWidth,e.offsetHeight])})""",
                    name,
                )
            )
        nav(0)
        start()
        shot(str(w) + "-q1")
        click("answer:A")
        wait("keep")
        shot(str(w) + "-advice")
        click("keep")
        click("advance")
        click("read")
        click("answer:No")
        click("advance")
        p.locator("#digits").wait_for()
        shot(str(w) + "-number")
        p.evaluate("v.db?.close()")
        p.evaluate(
            "async()=>{const db=await new Promise(ok=>{const r=indexedDB.open('witlap-rc1-device-1');r.onsuccess=()=>ok(r.result)});await new Promise(ok=>{const t=db.transaction('slots','readwrite');t.objectStore('slots').clear();t.oncomplete=ok});db.close()}"
        )
    trace["screens"] = measurements


def run(c):
    global p, ctx, trace, id
    id = c["id"]
    size = {"width": 345, "height": 640}
    ctx = b.new_context(
        viewport=size,
        has_touch=True,
        is_mobile=True,
        reduced_motion="reduce",
        timezone_id="Asia/Kolkata",
        locale="en-IN",
        accept_downloads=True,
    )
    trace = dict(
        id=id,
        run=meta["commit"][:7] + "-" + id,
        browser=b.version,
        simulated=True,
        viewport=size,
        surface="offline-loopback-guest",
        build=meta,
        segments=[],
        errors=[],
        requests=[],
    )
    try:
        p = ctx.new_page()
        p.set_default_timeout(3500)
        p.on("pageerror", lambda e: trace["errors"].append(e.message))
        p.on(
            "request",
            lambda r: trace["requests"].append([r.method, r.url.split("?")[0]]),
        )
        p.clock.set_fixed_time(instant())
        p.add_init_script("(" + spy + ")()")
        if id == "R06":
            p.add_init_script(
                "Object.defineProperty(window,'indexedDB',{get(){throw Error('Blocked')}})"
            )
        p.goto(url)
        wait("start")
        trace["ms_to_start"] = p.evaluate("performance.now()")
        until("!!navigator.serviceWorker.controller")
        trace["cache"] = p.evaluate("caches.keys()")
        if id != "R06":
            probe()
        if id == "screens":
            screens()
        elif id.startswith("S") or id == "paired":
            score(c)
        elif id.startswith("R"):
            recovery(c)
        elif id.startswith("F"):
            focused(c)
        else:
            ui(c)
        if p.url.startswith(url):
            save()
        print(id, "recorded", trace["errors"], flush=True)
    except Exception as e:
        trace["exception"] = str(e)[:500]
        print(id, "error", trace["exception"][:140], flush=True)
        traceback.print_exc(limit=3)
        try:
            shot(id + "-error")
        except Exception:
            pass
    finally:
        write(id + ".json", trace)
        ctx.close()


srv = sp.Popen(["node", "serve.mjs"], stdout=sp.PIPE, text=True)
try:
    assert url in srv.stdout.readline()
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        for c in cases + [dict(cases[0], id="paired"), dict(id="screens")]:
            if not sys.argv[1:] or c["id"] in sys.argv:
                run(c)
        b.close()
finally:
    srv.terminate()
    srv.wait()
