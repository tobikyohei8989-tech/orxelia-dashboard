"""Build a review artifact outside the published checkout. Do not upload without gate verification."""
from pathlib import Path
import json, hashlib, sys, runpy
here=Path(__file__).resolve().parent
base=here.parents[1]
render=runpy.run_path(str(base/'templates/sales/product-lp-template/render.py'))['render']
url='https://phenomenal-basbousa-1200eb.netlify.app/products/room-ready/'
price='月額4,980円（税込）'
out=Path(sys.argv[1]).resolve()
if out.is_relative_to(base): raise ValueError('Use an isolated output directory')
app=out/'app'
app.mkdir(parents=True,exist_ok=False)
data=json.loads((here/'evidence.json').read_text())
page=render(data,dict(status='approved_2',price=price,links={'checkout':url+'app/?apply=1'}))
page=page.replace('申し込む','施設管理者として申し込む')
from html import escape
def digest(raw): return hashlib.sha256(raw).hexdigest()
links=[]
hashes={}
(out/'legal').mkdir()
for slug in ['commerce','terms','privacy']:
    raw=(here/'legal'/f'{slug}.txt').read_bytes()
    title,*lines=raw.decode().splitlines()
    if len(lines)%2: raise ValueError(slug)
    sections=''.join(f'<h2>{escape(h)}</h2><p>{escape(t)}</p>' for h,t in zip(lines[::2],lines[1::2]))
    document=f"""<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>{escape(title)}</title>
<style>body{{margin:auto;padding:24px;max-width:46rem;color:#17304a;font:17px/1.8 system-ui;overflow-wrap:anywhere}}h1{{font-size:1.65rem}}h2{{font-size:1.14rem;margin:2em 0 .3em}}p{{margin:0}}a{{color:#134d77;display:inline-block;padding:12px 0}}</style>
<main><a href="../">← ROOM READY</a><h1>{escape(title)}</h1>{sections}<a href="../">商品ページに戻る</a></main></html>"""
    (out/'legal'/f'{slug}.html').write_text(document)
    hashes[slug]={'source_sha256':digest(raw),'html_sha256':digest(document.encode())}
    links.append(f'<a style="display:inline-block;padding:12px;text-decoration:underline" href="legal/{slug}.html">{escape(title)}</a>')
terms_version='rr-'+digest(json.dumps(hashes,sort_keys=True).encode())[:24]
notice='<p>1施設単位・所属スタッフ利用可。クレジットカードで毎月自動更新。次回更新日の前日までに解約すると期間満了で終了します。返金・日割り精算はありません。決済失敗時は業務機能を即時停止します。契約終了確定後30日間は写真と施設業務データを保持し、期間内の再契約で引き継げます。30日経過後に自動削除します。</p>'
page=page.replace('<p><a class="cta"',notice+'<nav aria-label="契約条件">'+''.join(links)+'</nav><p><a class="cta"')
assert 'legal/terms.html' in page
assert price in page and '仮価格' not in page
(out/'index.html').write_text(page)
html=(here/'index.html').read_text().replace('隔離検証｜STAGING','ROOM READY').replace('隔離検証','施設ログイン').replace('隔離試験ログイン','ログイン').replace('架空の試験用アカウント専用です。','ご登録済みの施設アカウントでログインしてください。').replace('隔離環境専用。実際の施設・宿泊者情報の入力は禁止です。','宿泊者や身分証の写真を登録しないでください。')
(app/'index.html').write_text(html)
js=(here/'app.js').read_text().splitlines()
js[0]="const base='https://yzlxcfncdtojajlhihap.supabase.co'"
js[1]="const apikey='sb_publishable_T9287hFW7tudpePLIu9c_w_9xsxTujp'"
script='\n'.join(js)
terms='1施設あたり月額4,980円（税込）。クレジットカード（Stripe）で毎月自動更新。次回更新日の前日までの解約で期間満了時に終了。返金・日割り精算なし。支払失敗時は業務機能を即時停止。契約終了確定後30日間は写真と施設業務データを保持し、期間内の再契約で引き継げます。30日経過後に自動削除します。'
offer=dict(price_yen=4980,currency='JPY',interval='month',terms=terms,terms_version=terms_version,
           public_url=url,stripe_product_id=None,stripe_price_id=None)
if len(sys.argv)>2:
    import re
    supplied=json.loads(Path(sys.argv[2]).read_text())
    for k,v in offer.items():
        if v is not None and supplied.get(k)!=v: raise ValueError(k)
    for k,prefix in [('stripe_product_id','prod_'),('stripe_price_id','price_')]:
        if not re.fullmatch(prefix+'[a-zA-Z0-9]+',supplied[k]): raise ValueError(k)
        offer[k]=supplied[k]
    script=script.replace('const offer=null','const offer='+json.dumps({'terms_version':terms_version}))
assert 'soqsewhbmvenemviirow' not in script
(app/'app.js').write_text(script)
if len(sys.argv)==2:
    runpy.run_path(str(here/'gate.py'))['generate'](here,out,hashes,offer)
print('Checkout configured:',bool(offer['stripe_price_id']),'LP MD5',hashlib.md5(page.encode()).hexdigest())
