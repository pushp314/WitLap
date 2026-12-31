"""Browser tests. Run against a clean guest build. All account calls are intercepted."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect
import os, sys, threading, subprocess, json

class Site(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
    def end_headers(self):
        for row in Path('public/_headers').read_text().splitlines()[1:]:
            if not row.startswith(' '): break
            k,v = row.strip().split(': ',1)
            self.send_header(k,v)
        super().end_headers()

def serve(root):
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(Site,directory=root))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    return server,'http://127.0.0.1:%d/' % server.server_port

def tap(p,sel): p.locator(sel).first.click()
def check(p,url,width):
    errors=[]
    p.on("pageerror",lambda err:errors.append(str(err)))
    p.on('console',lambda msg:errors.append(msg.text) if 'Content Security Policy' in msg.text and msg.type=='error' else None)
    p.add_init_script("""window.heard=[];const AudioBase=window.Audio;window.Audio=class extends AudioBase{
    constructor(src){super(src);this.addEventListener('playing',()=>{window.heard.push(src.slice(0,15));document.documentElement.dataset.heard="yes"})}}""")
    p.goto(url)
    p.set_default_timeout(5000)
    expect(p.locator('#voice')).to_have_attribute('aria-pressed','false')
    assert p.evaluate('heard.length')==0
    tap(p,'#voice')
    expect(p.locator("html")).to_have_attribute("data-heard","yes")
    tap(p,'#voice')
    expect(p.locator('#pipCaption')).to_have_text('')
    def fits(): assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    fits()
    tap(p,'nav [data-act=discover]')
    expect(p.locator('.paper')).to_have_count(19)
    links=p.locator('.paper a').evaluate_all('a=>a.map(x=>x.href)')
    assert len(set(links))==19 and all(x.startswith('https://') for x in links)
    p.fill('#paperSearch','wu et al')
    expect(p.locator('.paper:visible')).to_have_count(1)
    p.locator('.paper:visible summary').focus()
    p.keyboard.press('Enter')
    expect(p.locator('.paper:visible a')).to_be_visible()
    fits()
    tap(p,'#page [data-act=research]')
    tap(p,'#sheet [data-act=reference]')
    expect(p.locator('#sheet details[open] a')).to_be_visible()
    p.keyboard.press('Escape')
    tap(p,'.shelfNav [data-act=notes]')
    expect(p.locator('.notes button')).to_have_count(3)
    tap(p,'.notes button')
    expect(p.locator('#sheet .paper')).to_have_count(3)
    p.keyboard.press("Escape")
    tap(p,'.shelfNav [data-act=books]')
    expect(p.locator('.cover')).to_have_count(2)
    expect(p.locator('.volumes a,.volumes button')).to_have_count(0)
    fits()
    p.reload()
    expect(p.locator('.cover')).to_have_count(2)
    tap(p,'nav [data-act=home]')
    tap(p,'#board [data-act=pick]')
    tap(p,'#board [data-act=revise]')
    tap(p,'#sheet [data-act=pick]')
    tap(p,'#board [data-act=basis]')
    expect(p.locator('#sheet .paper')).to_have_count(4)
    p.keyboard.press("Escape")
    expect(p.locator('#board')).to_have_attribute('data-phase','review')
    fits()
    assert not errors, errors
    print("PASS",width,url.split(':')[0],"audio playback, keyboard, links, notes, books, reload, explanation and width")

def reader(p,url):
    requests=[]
    def mock(route):
        r=route.request
        headers={'Access-Control-Allow-Origin':url[:-1],'Access-Control-Allow-Headers':'content-type, apikey, authorization, prefer, x-client-info, x-supabase-api-version','Access-Control-Allow-Methods':'POST, GET, OPTIONS'}
        body=[]
        if r.method!='OPTIONS':
            if '/auth/v1/token' in r.url:
                body={'access_token':'synthetic','refresh_token':'synthetic-r','token_type':'bearer','expires_in':3600,'user':{'id':'u-1','email':'person@example.invalid','aud':'authenticated','role':'authenticated'}}
            elif r.url.endswith('/read_book_page'):
                assert r.method=='POST' and r.headers['authorization']=='Bearer synthetic'
                data=r.post_data_json
                requests.append(data)
                body={'body':'Sample <img src=x> '+str(data['page_no']),'total':2} if len(requests)<=2 else None
        route.fulfill(status=200,headers=headers,content_type='application/json',body=json.dumps(body))
    def oauth_bounce(route):
        # Simulate Google returning back to our app with a PKCE code
        route.fulfill(status=302,headers={'Location':url+'?code=mock-pkce-code'})
    p.route("https://stub.supabase.co/**",mock)
    p.route("https://stub.supabase.co/auth/v1/authorize**",oauth_bounce)
    p.goto(url+'#books')
    p.set_default_timeout(6000)
    tap(p,'[data-act=book]')
    assert not requests
    tap(p,'[data-act=signinBooks]')
    # Launch UI uses Google OAuth only (no email OTP form)
    expect(p.locator('#sendOTP')).to_have_count(0)
    expect(p.locator('.googleBtn')).to_contain_text('Continue with Google')
    expect(p.locator('.authPip')).to_be_visible()
    p.check('#googleAuth #ageCheck')
    tap(p,'#googleAuth .googleBtn')
    expect(p.locator('#dialogTitle')).to_have_text('Signed in')
    assert p.url==url+'#books', p.url
    # PKCE verifier & tokens must never remain in sessionStorage; session persists in localStorage
    assert not p.evaluate("JSON.stringify(sessionStorage).includes('synthetic')")
    assert not p.evaluate("Object.keys(sessionStorage).some(k => k.endsWith('-code-verifier'))")
    assert p.evaluate("!!localStorage.getItem('witlap-auth')")
    # Session must survive a normal page reload
    p.reload()
    tap(p,'#sheet [data-act=close]') if p.locator('#sheet [data-act=close]').count() else None
    tap(p,'[data-act=book]')
    expect(p.locator('.prose')).to_have_text('Sample <img src=x> 1')
    expect(p.locator('.prose img')).to_have_count(0)
    expect(p.locator('[data-act=previousPage]')).to_be_disabled()
    tap(p,'[data-act=nextPage]')
    expect(p.locator('.prose')).to_have_text('Sample <img src=x> 2')
    expect(p.locator('[data-act=nextPage]')).to_be_disabled()
    assert not p.evaluate("JSON.stringify(localStorage).includes('Sample <img')")
    p.evaluate("dispatchEvent(new PageTransitionEvent('pagehide'))")
    expect(p.locator('.prose')).to_have_count(0)
    tap(p,'[data-act=book]')
    expect(p.locator('#sheet')).to_contain_text('No active purchase')
    assert [r['page_no'] for r in requests]==[1,2,1]
    print('PASS Google OAuth PKCE callback, persistent session across reload, verifier cleared, single-page RPC, escaped text, clearing and denied re-entry')

with sync_playwright() as pw,TemporaryDirectory() as tmp:
    b=pw.chromium.launch(executable_path=sys.argv[1],args=['--disable-gpu'])
    server,web=serve('dist')
    for url in [web,Path('WitLap_Preview.html').resolve().as_uri()]:
        for width in (345,390,820,1440):
            p=b.new_page(viewport={'width':width,'height':844},reduced_motion='reduce')
            check(p,url,width)
            p.close()
    server.shutdown()
    env={**os.environ,'VITE_SUPABASE_URL':'https://stub.supabase.co','VITE_SUPABASE_PUBLISHABLE_KEY':'sb_publishable_fixture'}
    # The Vite closeBundle plugin resolves the output relative to cwd.
    # Keep the stub build and header replacement in their own temporary root.
    for name in ('node_modules','public','src','index.html','vite.config.ts','tsconfig.json','package.json'):
        import shutil
        if name=='node_modules':(Path(tmp)/name).symlink_to(Path(name).resolve())
        elif Path(name).is_dir():shutil.copytree(name,Path(tmp)/name)
        else:shutil.copyfile(name,Path(tmp)/name)
    subprocess.run(['node_modules/.bin/vite','build','--mode','test','--logLevel','error'],cwd=tmp,env=env,check=True)
    srv,url=serve(str(Path(tmp)/'dist'))
    reader(b.new_page(service_workers='block'),url)
    srv.shutdown()
    b.close()
