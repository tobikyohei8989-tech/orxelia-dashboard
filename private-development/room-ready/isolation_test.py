import json, sys, datetime, uuid, os
from pathlib import Path
from urllib import request, error

os.umask(0o077)
base='https://soqsewhbmvenemviirow.supabase.co'
key=Path('/tmp/rr-public').read_text().strip()
fixture=Path('/tmp/rr-fixture.json')
d=json.loads(fixture.read_text())
a,b,c,f,g,r,s,obj=d['ids']
prefix='test_rr_'+d['run']+'_'
print(prefix,sys.argv[1])
day=datetime.date.today().isoformat()
photo=d.setdefault('photo',f'{f}/{r}/{day}/{obj}.png')
fixture.write_text(json.dumps(d))
bucket='/room-ready-photos/'
storage='/storage/v1/object'
img=(Path(__file__).resolve().parents[2]/'assets/brand/orxelia-c-navy.png').read_bytes()
def api(url,token=None,data=None,method=None,expect=(200,201,204),cookie=False):
    headers={'apikey':key,'Cache-Control':'no-store','Prefer':'return=representation','Content-Type':'application/json'}
    if token:
        if cookie: headers['Cookie']='sb-soqsewhbmvenemviirow-auth-token='+token
        else: headers['Authorization']='Bearer '+token
    if isinstance(data,bytes): headers['Content-Type']='image/png'; headers['cache-control']='max-age=0'
    elif data is not None: data=json.dumps(data).encode()
    try:
        res=request.urlopen(request.Request(base+url,data,headers,method=method),timeout=15)
    except error.HTTPError as err: res=err
    raw=res.read()
    try: body=json.loads(raw)
    except ValueError: body=raw
    if expect is None: return res.code,body
    if res.code not in expect:
        raise RuntimeError(url.split('?')[0][:50],res.code,body.get('message',body.get('msg','')) if isinstance(body,dict) else 'unexpected response')
    return body
def login(who):
    return api('/auth/v1/token?grant_type=password',data={'email':prefix+who+'@example.invalid','password':d['pw']})['access_token']
def denied(token,label,cookie=False):
    codes=[]
    for url,data in [(storage+'/authenticated'+bucket+photo+'?v='+str(uuid.uuid4()),None),(storage+'/sign'+bucket+photo,{'expiresIn':10})]:
        code,body=api(url,token,data,expect=None,cookie=cookie)
        codes.append(code)
        assert code in (400,401,403,404) and isinstance(body,dict) and not body.get('signedURL'),(label,code)
    print(label,'Storage GET/sign HTTP',codes)
def blocked(token,label,cookie=False):
    code,rows=api('/rest/v1/rr_rooms',token,expect=None,cookie=cookie)
    assert (code==200 and rows==[]) or code in (401,403)
    post,_=api('/rest/v1/rr_rooms',token,dict(facility_id=f,label='denied'),expect=None,cookie=cookie)
    assert post in (401,403)
    print(label,'rooms=0 or denied, insert',post)
    denied(token,label,cookie)
op=sys.argv[1]
if op=='seed':
    A,B,C=map(login,'abc')
    print('real password login x3 OK')
    for t in ['rr_rooms','rr_lost','rr_defects']:
        url='/rest/v1/'+t+'?facility_id=eq.'+g
        if t!='rr_rooms' and not api(url,B):
            api('/rest/v1/'+t,B,dict(facility_id=g,room_id=s,detail='test',photo=f'{g}/{s}/{day}/{uuid.uuid4()}.png'))
        assert len(api(url,B))==1
        assert api(url,A)==[]
        assert api(url,A,{'label':'blocked'} if t=='rr_rooms' else {'detail':'blocked'},'PATCH')==[]
        print(t,'B=1 A SELECT=0 UPDATE=0')
    if not any(row['photo']==photo for row in api('/rest/v1/rr_lost?facility_id=eq.'+f,A)):
        api(storage+bucket+photo,A,img)
        api('/rest/v1/rr_lost',A,dict(facility_id=f,room_id=r,detail='test',photo=photo))
    denied(C,'member raw')
    code,body=api(storage+'/sign'+bucket+photo,C,{'expiresIn':10},expect=None)
    assert code in (400,401,403,404) and not body.get('signedURL')
    print('direct native signing blocked',code)
    signed=api('/functions/v1/rr-photo?path='+photo,C,method='POST')['url']
    assert api(signed,C)==img
    print('member rr-photo signed bytes OK')
    denied(None,'anon')
    denied(B,'B')
    api('/auth/v1/logout?scope=local',A,method='POST')
    blocked(A,'logout')
    blocked(A,'logout cookie',True)
    d['old']=C
    fixture.write_text(json.dumps(d))
if op=='revoke':
    blocked(d['old'],'revoked')
    blocked(d['old'],'revoked cookie',True)
if op=='inventory':
    A=login('a')
    paths=[row['photo'] for t in ['rr_lost','rr_defects'] for row in api('/rest/v1/'+t+'?facility_id=eq.'+f,A)]
    assert paths and all(path.startswith(f+'/'+r+'/') for path in paths)
    d['paths']=paths
    fixture.write_text(json.dumps(d))
    print('linked A images',len(paths))
if op=='clean':
    A=login('a')
    print('Storage deleted',len(api(storage+'/room-ready-photos',A,{'prefixes':d.get('paths',[photo])},'DELETE')))

edge='/functions/v1/rr-photo?path='+photo
def edge_denied(token,label,url,cookie=False):
    codes=[api(endpoint,token,method=method,expect=None,cookie=cookie)[0] for endpoint,method in [(url,'GET'),(edge,'POST')]]
    print(label,'rr-photo GET/sign HTTP',codes)
    assert all(code in (401,403) for code in codes)
if op=='edge':
    A,B=login('a'),login('b')
    link=api(edge,A,method='POST')['url']
    assert api(link,A)==img
    print('rr-photo signed download OK')
    edge_denied(None,'anonymous',link)
    edge_denied(B,'B',link)
    edge_denied(d['old'],'revoked',link)
    api('/auth/v1/logout?scope=local',A,method='POST')
    edge_denied(A,'logout',link)
    edge_denied(A,'logout cookie',link,True)
if op=='before':
    C=d['old']
    link=api(edge,C,method='POST')['url']
    assert api(link,C)==img
    denied(C,'member raw')
    code,_=api(storage+'/authenticated'+bucket+photo,C,expect=None)
    assert code in (400,401,403,404)
    print('member direct read blocked before revoke',code)
    d['before']=link
    fixture.write_text(json.dumps(d))
    print('C same facility signed GET 200 before removal')
if op=='after':
    edge_denied(d['old'],'C replay pre-revocation URL',d['before'])
    edge_denied(d['old'],'C cookie',d['before'],True)
    code,body=api(storage+'/authenticated'+bucket+photo,d['old'],expect=None)
    print('direct no-store object replay',code)
    assert code in (400,401,403,404)
