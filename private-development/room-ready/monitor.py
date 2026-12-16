"""Read-only probes. Never supply user credentials or follow redirects."""
import datetime, hashlib, json, os
from urllib.request import Request, HTTPRedirectHandler, build_opener
from urllib.error import HTTPError
class Strict(HTTPRedirectHandler):
    def redirect_request(self,*args): return None
def get(url,**kwargs):
    try: response=build_opener(Strict).open(Request(url,**kwargs),timeout=10)
    except HTTPError as err: response=err
    return response.code,response.read()
def check():
    url='https://phenomenal-basbousa-1200eb.netlify.app/products/room-ready/'
    code,html=get(url)
    checks={'http':code==200,'digest':hashlib.md5(html).hexdigest()==os.environ['LP_MD5']}
    code,_=get('https://yzlxcfncdtojajlhihap.supabase.co/functions/v1/rr-checkout',method='POST')
    checks['anonymous_denied']=code==401
    price_id=os.environ['PRICE_ID']
    if not price_id.startswith('price_') or not price_id[6:].isalnum():raise ValueError('price id')
    code,body=get('https://api.stripe.com/v1/prices/'+price_id,headers={'Authorization':'Bearer '+os.environ['PRICE_READ_KEY']})
    p=json.loads(body)
    cycle=p.get('recurring') or {}
    checks['price']=bool(code==200 and p.get('id')==price_id and p.get('product')==os.environ['PRODUCT_ID'] and p.get('livemode') and p.get('active') and p.get('unit_amount')==4980 and p.get('currency')=='jpy' and p.get('tax_behavior')=='inclusive' and cycle.get('interval')=='month' and cycle.get('interval_count')==1)
    return checks
try:
    results=check()
    healthy=all(results.values())
except Exception as exc:
    results={'failure':type(exc).__name__}
    healthy=False
print(json.dumps(dict(healthy=healthy,observed_at=datetime.datetime.now(datetime.timezone.utc).isoformat(),checks=results)))
raise SystemExit(0 if healthy else 1)
