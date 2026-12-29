"""From patched WitLap root: python /path/to/check-routes.py /path/to/chromium [--control]"""
import sys,runpy
from pathlib import Path
globals().update({k:v for k,v in runpy.run_path('tools/check-guest.py').items() if not k.startswith('_')})
control='--control' in sys.argv
def probe(p):
    p.evaluate("window.fault = 'full'"); pick(p,1); lock(p)
    sample(p,'menu'); hit(p,'plans','#page');hit(p,'interest','#page')
    for route in ['plans','stats','library']:
        if route!='plans':hit(p,route,'nav')
        visible='Storage unavailable' in p.locator('body').inner_text()
        assert visible == (not control)
        if control: data=export(p)
        else:
            x=p.locator('#page [data-act=export]')
            expect(x).to_be_in_viewport()
            x.focus()
            with p.expect_download() as ev:p.keyboard.press('Enter')
            data=json.loads(ev.value.path().read_text())
        assert data['lap']['first']=='₹960' and not data['history']
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    sample(p,'menu');expect(p.locator('#guestWarning')).to_have_count(0)
    leave(p,'banner'); lock(p); p.evaluate("window.fault='off'");grade(p)
    hit(p,'stats','nav')
    assert 'Storage unavailable' not in p.locator('body').inner_text()
with ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory='dist')) as server,sync_playwright() as pw:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    browser=pw.chromium.launch(executable_path=sys.argv[1],args=['--disable-gpu'])
    print(browser.version, 'control' if control else 'patched')
    for label,url in [('dist','http://127.0.0.1:%d/'%server.server_port),('file',Path('WitLap_Preview.html').resolve().as_uri())]:
        for w in [345,390,820,1440]:
            run(browser,url,probe,w)
            print(label,w,'Plans, Progress, Practice | export retained first answer | warning visible:',not control)
    browser.close();server.shutdown()
