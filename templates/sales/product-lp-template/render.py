import base64, hashlib, json, sys
from html import escape
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[3]
ROUTES = {"saas":{"checkout":"申し込む","contact":"問い合わせる"},
          "service":{"demo":"デモを見る","quote":"見積もりを依頼する","once":"単発で購入する"}}

def render(data, release=None):
    d = data["adopted_evidence_json"]
    routes = ROUTES[d["kind"]]
    logo = d["logo"]
    if logo not in ("orxelia-c-navy.png", "orxelia-c-gold.png"):
        raise ValueError("official logo required")
    image = base64.b64encode((ROOT/"assets/brand"/logo).read_bytes()).decode()
    if not isinstance(d["steps"],list) or not 1 <= len(d["steps"]) <= 3:
        raise ValueError("1–3 steps")
    steps = "".join(f"<li>{escape(s)}</li>" for s in d["steps"])
    price = "仮価格　" + escape(d["price"])
    actions = "現在、受付開始前です。"
    if release is not None:
        if release["status"] != "approved_2" or not release["links"] or not release["price"].strip():
            raise ValueError("approval required")
        price = escape(release["price"])
        actions = ""
        for key, url in release["links"].items():
            parsed = urlsplit(url)
            if parsed.scheme != "https" or not parsed.hostname or parsed.username is not None:
                raise ValueError("HTTPS required")
            actions += f'<a class="cta" href="{escape(url)}">{routes[key]}</a>'
    e = {k:escape(d[k]) for k in ("name","target","catch","before","after")}
    css = Path(__file__).with_name("base.css").read_text()
    return f"""<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>{e['name']} | ORXELIA</title>
<style>{css}</style><header><img width="55" src="data:image/png;base64,{image}" alt="ORXELIA"> ORXELIA</header>
<main><div class="hero-grid"><div>{e['target']}<h1>{e['name']}</h1><strong>{e['catch']}</strong>
<br><a class="cta" href="#plan">料金と受付状況を見る</a></div>
<article><h2>現場のお悩み</h2>{e['before']}<h2>{e['name']}なら</h2>{e['after']}</article></div>
<section class="section"><h2>使い方</h2><ol>{steps}</ol></section>
<section id="plan" class="section"><h2>料金</h2><strong>{price}</strong><p>{actions}</p></section></main></html>"""

if __name__ == "__main__":
    source = Path(sys.argv[1])
    output = source.with_name("sales.html")
    raw = render(json.loads(source.read_text())).encode()
    output.write_bytes(raw)
    output.with_suffix(".health.json").write_text(json.dumps(dict(file=output.name, md5=hashlib.md5(raw).hexdigest(), http=200, unauthenticated=401),indent=2)+"\n")
