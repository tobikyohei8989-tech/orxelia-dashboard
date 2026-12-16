"""Local-only browser checks. Intercept every request, including signup and checkout."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import sys,json
root=Path(sys.argv[1]).resolve()
with sync_playwright() as engine:
    browser=engine.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    for width in [390,1440]:
        page=browser.new_page(viewport={'width':width,'height':844},service_workers='block')
        page.set_default_timeout(4000)
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        state={'user_id':'user','paid':False,'manager':True}
        def route(r):
            url=r.request.url.split('?')[0]
            if url.startswith('https://local.test/'):
                file=root/url.split('local.test/')[1]
                if file.is_dir():file=file/'index.html'
                if file.is_file() and file.resolve().is_relative_to(root):
                    return r.fulfill(path=file)
            if url.endswith('/auth/v1/token'):return r.fulfill(json={'access_token':'offline'})
            if url.endswith('/rr_context'):return r.fulfill(json=state)
            if url.endswith('/rr_facilities'):return r.fulfill(json=[{'facility_id':'facility','name':'施設'}])
            if url.endswith(('/rr_rooms','/rr_lost','/rr_defects')):return r.fulfill(content_type='application/json',body='[]')
            return r.abort()
        page.route('**/*',route)
        page.goto('https://local.test/')
        assert '月額4,980円（税込）' in page.inner_text('body')
        for slug in ['commerce','terms','privacy']:
            page.click(f'a[href="legal/{slug}.html"]')
            assert page.locator('h1').is_visible()
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            page.go_back()
        page.goto('https://local.test/app/?apply=1')
        assert page.locator('#signup').is_visible()
        page.fill('#email','offline@example.invalid')
        page.fill('#password','offline')
        page.click('#login button:first-of-type')
        page.locator('#order').wait_for()
        assert page.locator('#business').is_hidden()
        for status,paid in [('active',True),('past_due',False),('canceled',False),('active',True)]:
            state.update(status=status,paid=paid,facility_id='facility',customer_ready=True)
            page.evaluate('document.dispatchEvent(new Event("visibilitychange"))')
            page.locator('#app').wait_for()
            assert page.is_visible('#business')==paid
            assert page.is_visible('#portal')
            assert page.is_visible('#order')==(status=='canceled')
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert not errors,errors
        print(width,'PASS legal navigation, registration, active, past_due, canceled, restored')
        page.close()
    browser.close()
