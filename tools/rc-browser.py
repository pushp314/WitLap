"""Offline-only. Routes intercept the complete auth and PostgREST exchange."""

import os, json, time, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

url = "http://127.0.0.1:5199/v5/"
out = Path(os.environ.get("V5_EVIDENCE", "../proof-rc"))
out.mkdir(exist_ok=True)
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
    ctx = b.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
    p = ctx.new_page()
    p.set_default_timeout(4200)
    errors = []
    p.on("pageerror", lambda e: errors.append(e.message))
    calls = []
    fixture = {"account": "a", "cloud": None, "stale": False, "grant": True}

    def mock(route):
        req = route.request
        if req.url.startswith("http://127.0.0.1:5199/"):
            route.continue_()
            return
        if not req.url.startswith("https://ngyqmqecdmkygsajvvia.supabase.co/"):
            errors.append("external request")
            route.abort()
            return
        h = {
            "access-control-allow-origin": "http://127.0.0.1:5199",
            "access-control-allow-headers": "*",
            "access-control-allow-methods": "GET,POST,OPTIONS",
        }

        def reply(data, status=200):
            route.fulfill(
                status=status,
                content_type="application/json",
                headers=h,
                body=json.dumps(data),
            )

        if req.method == "OPTIONS":
            reply({})
            return
        key = req.url.split("?")[0].split("/")[-1]
        calls.append(key)
        who = fixture["account"]
        u = {
            "id": who,
            "aud": "authenticated",
            "role": "authenticated",
            "app_metadata": {},
            "user_metadata": {},
        }
        if key == "authorize":
            assert "code_challenge_method=s256" in req.url.lower()
            route.fulfill(status=302, headers={"location": url + "?code=fake-code"})
        elif key == "token":
            assert (
                req.post_data_json["code_verifier"]
                and req.post_data_json["auth_code"] == "fake-code"
            )
            reply(
                {
                    "access_token": "stub-" + who,
                    "refresh_token": "unused",
                    "expires_in": 3600,
                    "token_type": "bearer",
                    "user": u,
                }
            )
        elif key == "logout":
            reply({})
        elif req.headers.get("authorization") != "Bearer stub-" + who:
            reply({}, 401)
        elif key == "user":
            reply(
                u if not fixture.get("expired") else {},
                401 if fixture.get("expired") else 200,
            )
        elif key == "witlap_rc1_sync":
            if fixture.get("drop"):
                route.abort("failed")
                return
            data = req.post_data_json
            if data["op"] == "save":
                if fixture["stale"]:
                    reply({}, 409)
                    return
                assert data["expected"] == (fixture["cloud"] or {}).get("version")
                fixture["cloud"] = {"version": "test-rev", "state": data["doc"]}
            reply(fixture["cloud"])
        elif key == "witlap_rc1_shelf":
            reply([{"slug": "test", "title": "Sample", "total": 2, "edition": 1}])
        elif key == "read_book_page":
            if not fixture["grant"]:
                reply({}, 403)
            else:
                reply({"body": "<img src=x> private text", "total": 2})
        else:
            errors.append(key)
            route.abort()

    ctx.route("**/*", mock)

    def click(s):
        p.locator('[data-a="' + s + '"]').first.click()

    def wait(s):
        p.locator('[data-a="' + s + '"]').first.wait_for()

    def shot(name):
        assert p.evaluate(
            "document.documentElement.scrollWidth<=innerWidth && (!document.querySelector('dialog[open]')||document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth+1)"
        )
        p.screenshot(path=str(out / ("rc-" + name + ".png")))

    def login():
        click("page:3")
        click("acct:signin")
        click("acct:login")
        assert not p.locator("#adult").is_checked()
        p.check("#adult")
        click("acct:login")
        p.get_by_text("Account", exact=True).wait_for()
        assert p.url == url

    p.goto(url + "?error=access_denied")
    wait("start")
    assert "cancelled" in p.inner_text("#notice") and not calls
    assert "Demo" not in p.inner_text("body")
    p.goto(url + "?code=no-verifier")
    wait("start")
    assert p.url == url and not calls and "Guest" in p.inner_text("#notice")
    p.evaluate(
        """()=>{sessionStorage.setItem('witlap-rc1-auth-start',String(Date.now()-660000));sessionStorage.setItem('witlap-rc1-auth-code-verifier','fixture')}"""
    )
    p.goto(url + "?code=expired")
    wait("start")
    assert "token" not in calls and p.url == url
    p.goto(url)
    wait("start")
    for width in [320, 390, 768, 1440]:
        p.set_viewport_size({"width": width, "height": 840})
        shot(str(width))
    p.set_viewport_size({"width": 360, "height": 760})
    click("guide")
    shot("intro")
    click("close")
    click("start")
    p.locator("main .options button").first.click()
    wait("keep")  # Wait for the IndexedDB commit before deliberate navigation.
    p.goto(url)
    wait("resume")
    assert not calls
    p.evaluate(
        "localStorage.setItem('witlap:lap:1',JSON.stringify({history:[{day:20000,initial:5,final:3}]}))"
    )
    click("page:3")
    click("acct:archive")
    assert "Final 3/5" in p.inner_text("#sheet")
    click("close")
    login()
    wait("start")
    p.reload()
    wait("start")
    click("page:3")
    wait("acct:sync")
    shot("account")
    click("acct:guest")
    click("acct:apply")
    p.get_by_text("Combined on this device.", exact=True).wait_for()
    click("close")
    click("acct:sync")
    click("acct:save")
    p.get_by_text("Backup saved", exact=True).wait_for()
    click("close")
    assert fixture["cloud"]["state"]["active"]
    fixture["stale"] = True
    click("acct:sync")
    click("acct:save")
    p.get_by_text("A newer copy", exact=False).wait_for()
    click("close")
    fixture["stale"] = False
    baseline = json.dumps(fixture["cloud"], sort_keys=True)
    fixture["drop"] = True
    click("acct:sync")
    p.get_by_text("Couldn’t verify", exact=False).wait_for()
    assert not p.locator('[data-a="acct:save"]').count()
    click("close")
    fixture["drop"] = False
    assert json.dumps(fixture["cloud"], sort_keys=True) == baseline
    # Simulate a conflicting second device, dismiss and inspect both copies.
    fixture["cloud"]["state"]["active"]["locked"] = "C"
    alt = json.dumps(fixture["cloud"], sort_keys=True)

    def state(page):
        return page.evaluate(
            """()=>new Promise(ok=>{const r=indexedDB.open('witlap-rc1-device-1');r.onsuccess=()=>{
    const db=r.result;const q=db.transaction('slots').objectStore('slots').get('account:a');q.onsuccess=()=>{ok(q.result);db.close()}}})"""
        )

    local = state(p)
    assert local["active"]["locked"] == "A"
    click("acct:sync")
    p.get_by_text("These histories differ", exact=False).wait_for()
    shot("conflict")
    click("close")
    assert state(p) == local and json.dumps(fixture["cloud"], sort_keys=True) == alt
    (out / "R05-mock.json").write_text(
        json.dumps(
            {
                "local_before": local,
                "remote_before": json.loads(alt),
                "local_after": state(p),
                "remote_after": fixture["cloud"],
            },
            indent=2,
        )
    )
    fixture["cloud"] = json.loads(baseline)
    # Fresh context, no imported cookies, no local progress. Restore only on confirm.
    first_page = p
    second = b.new_context(
        viewport={"width": 345, "height": 640}, service_workers="block"
    )
    second.route("**/*", mock)
    p = second.new_page()
    p.set_default_timeout(5500)
    p.goto(url)
    wait("start")
    login()
    wait("start")
    click("page:3")
    click("acct:sync")
    wait("acct:apply")
    assert state(p) is None
    click("acct:apply")
    p.get_by_text("Combined on this device.", exact=True).wait_for()
    click("close")
    p.reload()
    wait("resume")
    click("resume")
    wait("keep")
    assert state(p)["active"] == local["active"]
    fixture["expired"] = True
    count = calls.count("witlap_rc1_sync")
    p.reload()
    wait("start")
    assert p.inner_text("#who") == "Guest" and calls.count("witlap_rc1_sync") == count
    assert "Resume" not in p.inner_text("main")
    fixture["expired"] = False
    click("page:3")
    click("acct:restore")
    wait("resume")
    assert state(p)["active"] == local["active"]
    second.close()
    p = first_page
    print(
        "PASS no-verifier/expired callbacks, dropped backup request, divergent lock dismissal, clean second-device restore, expired session guest fallback and verified reconnect"
    )
    click("acct:books")
    click("acct:book:0-1")
    wait("acct:book:0-2")
    shot("reader")
    assert p.locator("article img").count() == 0
    fixture["grant"] = False
    click("acct:book:0-2")
    p.get_by_text("Couldn’t verify", exact=False).wait_for()
    assert "private text" not in p.inner_text("#sheet")
    click("close")
    click("acct:logout")
    wait("resume")
    assert not p.evaluate("sessionStorage.getItem('witlap-rc1-auth')")
    fixture["account"] = "b"
    login()
    wait("start")
    assert "Resume" not in p.inner_text("main")
    p.goto(url + "qa/")
    wait("start")
    assert "Demo A" in p.inner_text("body")
    assert not errors, errors
    print(
        "PASS guest, mobile layout, cancellation, synthetic Google PKCE callback, reload, separate accounts, explicit guest merge, stale save, guarded reader, logout, QA isolation",
        len(calls),
        "mock requests",
    )
    b.close()
