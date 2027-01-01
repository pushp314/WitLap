"""Usage: python upgrade.py <verified baseline folder> <verified candidate folder>."""

from contextlib import contextmanager
from pathlib import Path
import sys, json, os, hashlib, statistics, subprocess
from playwright.sync_api import sync_playwright

url = "http://127.0.0.1:5212/v5/"
before, after = map(Path, sys.argv[1:])


@contextmanager
def serving(folder):
    worker = (folder / "candidate.mjs").read_bytes()
    meta = json.loads((folder / "identity.json").read_text())
    assert hashlib.sha256(worker).hexdigest() == meta["worker_sha256"]
    s = subprocess.Popen(
        ["node", "serve.mjs"], cwd=folder, stdout=subprocess.PIPE, text=True
    )
    try:
        assert url in s.stdout.readline()
        yield meta["commit"]
    finally:
        s.terminate()
        s.wait()


def wait(p, k):
    p.locator('[data-a="' + k + '"]').first.wait_for()


def click(p, k):
    p.locator('[data-a="' + k + '"]').first.click()


def cached(p):
    return p.evaluate(
        "caches.keys().then(a=>a.filter(n=>n.startsWith('witlap-stage-v5-')))"
    )


def cycle(p):
    p.goto(url)
    wait(p, "start")
    p.evaluate("navigator.serviceWorker.ready.then(r=>r.scope)")
    return p.evaluate(
        """()=>({start:Math.round(window.visibleAt),nav:Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd),bytes:performance.getEntriesByType("resource").filter(r=>r.name.endsWith('/entry.js'))[0]?.decodedBodySize})"""
    )


def update(p):
    p.evaluate(
        """async()=>{const reg=await navigator.serviceWorker.ready;
    const change=new Promise(ok=>navigator.serviceWorker.addEventListener('controllerchange',()=>ok(1),{once:true}));
    await reg.update();return await Promise.race([change,new Promise((_,fail)=>setTimeout(()=>fail(Error('no new controller')),12000))])}"""
    )
    # controllerchange can precede the end of the activate event's waitUntil.
    # Observe the actual completion barrier before asserting the cache invariant.
    print("controllerchange", cached(p),p.evaluate("navigator.serviceWorker.controller.state"))
    for _ in range(100):
        if p.evaluate("navigator.serviceWorker.controller.state")=="activated":break
        p.wait_for_timeout(40)
    assert p.evaluate("navigator.serviceWorker.controller.state")=="activated"
    print("activated",cached(p))
    assert len(cached(p)) == 1
    assert p.evaluate("caches.has('unchanged-control')")


def resume(p):
    p.reload()
    click(p, "resume")
    wait(p, "keep")
    assert "Your first choice 15" in p.locator("main").inner_text()
    click(p, "pause")
    wait(p, "resume")


with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
    params = dict(
        viewport=dict(width=360, height=800),
        has_touch=True,
        is_mobile=True,
        reduced_motion="reduce",
        timezone_id="Asia/Kolkata",
    )
    print(b.version, params)
    for folder in [before, after]:
        with serving(folder) as commit:
            rows = []
            for i in range(5):
                c = b.new_context(**params)
                p = c.new_page()
                p.set_default_timeout(7000)
                p.add_init_script("""new MutationObserver((_,obs)=>{
                    const e=document.querySelector('[data-a=start]');
                    if(e&&e.offsetHeight){window.visibleAt=performance.now();obs.disconnect()}
                }).observe(document,{subtree:true,childList:true})""")
                cold = cycle(p)
                warm = cycle(p)
                rows.append([cold, warm])
                c.close()
            print(
                json.dumps(
                    dict(
                        commit=commit,
                        runs=rows,
                        median_ms=[
                            statistics.median(r[i]["start"] for r in rows)
                            for i in (0, 1)
                        ],
                    )
                ),
                flush=True,
            )
    ctx = b.new_context(**params)
    p = ctx.new_page()
    p.set_default_timeout(7000)
    with serving(before):
        p.goto(url)
        wait(p, "start")
        p.evaluate("navigator.serviceWorker.ready.then(r=>r.scope)")
        p.evaluate("caches.open('unchanged-control').then(()=>true)")
        old = cached(p)
        click(p, "start")
        click(p, "answer:A")
        wait(p, "keep")
        click(p, "pause")
    with serving(after):
        update(p)
        new = cached(p)
        assert new != old
        resume(p)
        ctx.set_offline(True)
        resume(p)
        ctx.set_offline(False)
    with serving(before):
        update(p)
        assert cached(p) == old
        resume(p)
    with serving(after):
        update(p)
        assert cached(p) == new
        resume(p)
    print(
        f"PASS {before.name} -> {after.name} -> {before.name} -> {after.name}, one V5 cache, unrelated cache retained, offline restart and locked answer",
        old,
        new,
    )
    b.close()
