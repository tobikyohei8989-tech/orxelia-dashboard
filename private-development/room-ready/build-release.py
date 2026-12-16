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
assert price in page and '仮価格' not in page
(out/'index.html').write_text(page)
html=(here/'index.html').read_text().replace('隔離検証｜STAGING','ROOM READY').replace('隔離検証','施設ログイン').replace('隔離試験ログイン','ログイン').replace('架空の試験用アカウント専用です。','ご登録済みの施設アカウントでログインしてください。').replace('隔離環境専用。実際の施設・宿泊者情報の入力は禁止です。','宿泊者や身分証の写真を登録しないでください。')
html=html.replace('<main hidden id="app">','<main hidden id="app"><section class="panel" id="apply" hidden><h2>ROOM READY '+price+'</h2><p id="conditions"></p><button id="checkout" disabled>契約条件を確認して申込画面へ</button></section>')
(app/'index.html').write_text(html)
js=(here/'app.js').read_text().splitlines()
js[0]="const base='https://yzlxcfncdtojajlhihap.supabase.co'"
js[1]="const apikey='sb_publishable_T9287hFW7tudpePLIu9c_w_9xsxTujp'"
script='\n'.join(js).replace("    await check()\n    timer=", "    await check()\n    showOffer()\n    timer=")
script+="""
function showOffer(){
  if(new URLSearchParams(location.search).get('apply')!=='1')return
  $('apply').hidden=false
  $('conditions').textContent=offer?.terms || '受付準備中です。'
  if(!offer)return
  $('checkout').disabled=false
  $('checkout').onclick=()=>run(async()=>{
    const {url}=await api('/functions/v1/rr-checkout','POST',{action:'checkout',termsVersion:offer.terms_version})
    if(new URL(url).origin!=='https://checkout.stripe.com')throw Error('決済先を確認できません')
    location.assign(url)
  })
}
"""
offer=None
if len(sys.argv)>2:
    offer=json.loads(Path(sys.argv[2]).read_text())
    if not(offer.get('price_yen')==4980 and offer.get('currency')=='JPY' and offer.get('interval')=='month' and offer.get('public_url')==url and offer.get('terms_version') and offer.get('terms')):
        raise ValueError('Approved terms and offer required')
script+='const offer='+json.dumps(offer and {k:offer[k] for k in ['terms','terms_version']})+';\n'
assert 'soqsewhbmvenemviirow' not in script
(app/'app.js').write_text(script)
print('Checkout configured:',bool(offer),'LP MD5',hashlib.md5(page.encode()).hexdigest())
