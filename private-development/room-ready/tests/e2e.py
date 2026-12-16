"""Requires isolated Auth fixtures and the short-lived staging adapter. No Stripe network."""
import hashlib,hmac,json,time,uuid,datetime
from pathlib import Path
from urllib import request,error
base='https://soqsewhbmvenemviirow.supabase.co'
fixture=json.loads(Path('/tmp/rr-fixture.json').read_text())
run=fixture['run']
prefix='test_rr_'+run+'_'
key=Path('/tmp/rr-public').read_text().strip()
secret=Path('/tmp/rr-sig').read_text().strip()
route='/functions/v1/rr-entitlement-qa-'+run
def call(path,token=None,data=None,method=None,headers=None,expect=(200,201,204)):
    h={'apikey':key,'Content-Type':'application/json','Cache-Control':'no-store','Prefer':'return=representation'}
    if token:h['Authorization']='Bearer '+token
    if headers:h.update(headers)
    if data is not None and not isinstance(data,bytes):data=json.dumps(data).encode()
    try:r=request.urlopen(request.Request(base+path,data,h,method=method),timeout=18)
    except error.HTTPError as exc:r=exc
    raw=r.read()
    assert r.code in expect,(path.split('?')[0],r.code,raw[:140] if r.code>=400 else 'unexpected success')
    if not raw:return None
    if 'json' in r.headers.get('content-type',''):return json.loads(raw)
    return raw
def login(name):
    return call('/auth/v1/token?grant_type=password',data={'email':prefix+name+'@example.invalid','password':fixture['pw']})['access_token']
def endpoint(token,action,data,expect=(200,)):
    return call(route,token,data,headers={'x-rr-run':secret,'x-rr-action':action},expect=expect)
def ctx(t):return call('/rest/v1/rpc/rr_context',t,{})
def register(t,name):
    return endpoint(t,'checkout',{'action':'checkout','name':prefix+name,'termsVersion':'qa'})['url']
def event(t,f,kind,state='active',n=1,price=None,negative=False,duplicate=False,cancel=False,expired=False):
    customer='cus_'+f.replace('-','')
    sub='sub_'+customer[4:]+str(n)
    obj={'id':sub,'customer':customer,'subscription':sub}
    if kind.startswith('invoice.'):obj={'customer':customer,'parent':{'subscription_details':{'subscription':sub}}}
    event={'id':'evt_'+run+'_'+uuid.uuid4().hex,'type':kind,'livemode':False,'data':{'object':obj}}
    now=int(time.time())
    latest={'customer':customer,'id':sub,'price':price,'status':state,'created':1700000000+n,'livemode':False,
        'current_period_end':now+(-100 if expired else 3600),'cancel_at_period_end':cancel,
        'latest_invoice':{'status':'open' if kind=='invoice.payment_failed' else 'paid'},
        'metadata':{'app_id':'room-ready','facility_id':f}}
    raw=json.dumps(event).encode()
    sig=hmac.new(secret.encode(),str(now).encode()+b'.'+raw,hashlib.sha256).hexdigest()
    headers={'x-rr-run':secret,'x-rr-action':'webhook','x-rr-latest':json.dumps(latest),
        'stripe-signature':'t='+str(now)+',v1='+('0'*64 if negative else sig)}
    call(route,t,raw,headers=headers,expect=(400,) if negative else (204,))
    if duplicate:
        headers['x-rr-latest']='null'
        call(route,t,raw,headers=headers,expect=(204,))
def denied(t,f,path):
    assert not ctx(t)['paid']
    for table in ['rooms','members','facilities','lost','defects']:
        assert call('/rest/v1/rr_'+table,t)==[]
    call('/rest/v1/rr_rooms',t,{'facility_id':f,'label':'blocked'},expect=(403,))
    call(path,t,method='POST',expect=(403,))
    assert endpoint(t,'portal',{})['url'].startswith('https://billing.stripe.com/')
print(prefix,'Auth via Supabase, external Stripe disabled')
A,B=login('a'),login('b')
assert register(A,'A')==register(A,'A')
register(B,'B')
f,g=ctx(A)['facility_id'],ctx(B)['facility_id']
assert f!=g and ctx(A)['manager'] and not ctx(A)['paid']
print('PASS manager provisioning, repeat registration, checkout idempotency')
event(A,f,'checkout.session.completed',negative=True)
assert not ctx(A)['paid']
event(A,f,'customer.subscription.created',price='price_bad')
assert not ctx(A)['paid']
event(A,f,'customer.subscription.updated',expired=True)
assert not ctx(A)['paid']
print('PASS bad signature, wrong price, expired period')
event(A,f,'checkout.session.completed',duplicate=True)
event(B,g,'customer.subscription.created')
assert ctx(A)['paid'] and ctx(B)['paid']
print('PASS activation x2 and duplicate replay')
room=call('/rest/v1/rr_rooms',A,{'facility_id':f,'label':'101'})[0]['room_id']
photo=f+'/'+room+'/'+datetime.date.today().isoformat()+'/'+str(uuid.uuid4())+'.png'
img=(Path(__file__).resolve().parents[3]/'assets/brand/orxelia-c-navy.png').read_bytes()
storage='/storage/v1/object/room-ready-photos'
call(storage+'/'+photo,A,img,headers={'Content-Type':'image/png','cache-control':'max-age=0'})
path='/functions/v1/rr-photo?path='+photo
link=call(path,A,method='POST')['url']
assert call(link,A)==img
call(path,None,method='POST',expect=(401,))
call(path,B,method='POST',expect=(403,))
call(link,B,expect=(403,))
call('/storage/v1/object/authenticated/room-ready-photos/'+photo,A,expect=(400,403,404))
for name in ['lost','defects']:
    call('/rest/v1/rr_'+name,A,{'facility_id':f,'room_id':room,'detail':prefix,'photo':photo})
for table in ['rooms','lost','defects']:
    url='/rest/v1/rr_'+table+'?facility_id=eq.'+f
    assert len(call(url,A))==1 and call(url,B)==[]
    assert call(url,B,{'label':'blocked'} if table=='rooms' else {'detail':'blocked'},'PATCH')==[]
print('PASS real Storage bytes, anonymous 401, cross 403, cross read/update zero')
event(A,f,'invoice.payment_failed','past_due')
denied(A,f,path)
call(link,A,expect=(403,))
print('PASS past_due immediate denial, portal only')
event(A,f,'invoice.paid')
assert ctx(A)['paid']
event(A,f,'customer.subscription.updated',cancel=True)
assert ctx(A)['paid'] and ctx(A)['cancel']
event(A,f,'customer.subscription.deleted','canceled')
denied(A,f,path)
print('PASS recovery, cancellation reservation, canceled denial and portal')
assert register(A,'A')
event(A,f,'customer.subscription.created',n=2)
event(A,f,'customer.subscription.deleted','canceled',n=1)
assert ctx(A)['paid']
assert call(call(path,A,method='POST')['url'],A)==img
call('/rest/v1/rr_subscriptions',A,{},expect=(401,403))
call('/rest/v1/rr_webhook_events',A,{},expect=(401,403))
print('PASS resubscription, stale event, signed bytes and protected tables')
