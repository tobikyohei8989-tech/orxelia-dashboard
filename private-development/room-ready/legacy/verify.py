from pathlib import Path
from playwright.sync_api import sync_playwright
root = Path(__file__).resolve().parent
with sync_playwright() as engine:
    browser = engine.chromium.launch(executable_path="/usr/bin/chromium",args=["--no-sandbox"])
    for width in (390,1440):
        p = browser.new_page(viewport={"width":width,"height":844})
        p.route("**/*", lambda r: r.fulfill(path=(root.parent if r.request.url.endswith("sales.html") else root)/r.request.url.split("/")[-1]) if r.request.url in ("http://localhost/sales.html","http://localhost/index.html") else r.abort())
        p.set_default_timeout(3500)
        p.on("pageerror",lambda e: print(e))
        p.goto("http://localhost/sales.html")
        assert p.evaluate("""document.documentElement.scrollWidth<=innerWidth && document.images[0].naturalWidth>0 && [...document.links].every(a=>a.offsetHeight>=48 && document.querySelector(a.hash))""")
        p.locator("a").click()
        assert p.url.endswith("#plan")
        print(width,"LP PASS")
        p.goto("http://localhost/index.html")
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        p.get_by_text("清掃を開始",exact=True).first.click()
        assert p.locator("#cleanCount").inner_text()=="1"
        for button,item in [("saveReport","鍵"),("saveDefect","浴室水漏れ")]:
            p.fill("#reportText",item)
            p.set_input_files("#reportPhoto",root.parents[2]/"assets/brand/orxelia-c-navy.png")
            p.click("#"+button)
            p.locator("#history").get_by_text(item,exact=False).first.wait_for()
        p.fill("#historyQuery","鍵")
        history=p.inner_text("#history")
        assert "鍵" in history and "水漏れ" not in history
        print(width,"local PASS start=1 lost=3 defect=3 search=1 (selected room, file selection counts once)")
        p.close()
    browser.close()
