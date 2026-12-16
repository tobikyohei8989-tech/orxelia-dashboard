"""Print SQL for the staging connector only. Never print plaintext credentials."""
import json, os, secrets, sys, uuid
from pathlib import Path
os.umask(0o077)
p=Path('/tmp/rr-fixture.json')
op=sys.argv[1]
if op=="init":
    with p.open('x') as out:
        json.dump(dict(run=uuid.uuid4().hex[:12],ids=[str(uuid.uuid4()) for _ in range(8)],pw=secrets.token_hex(24)),out)
d=json.loads(p.read_text())
a,b,c,f,g,r,s,obj=d['ids']
prefix='test_rr_'+d['run']+'_'
print('-- rr',prefix)
if op=='init':
    import crypt
    hashed=crypt.crypt(d['pw'],crypt.mksalt(crypt.METHOD_BLOWFISH,rounds=1024))
    for user,name in zip([a,b,c],'ABC'):
        email=prefix+name.lower()+'@example.invalid'
        print(f"""insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,
        confirmation_token,recovery_token,email_change_token_new,email_change,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values('00000000-0000-0000-0000-000000000000','{user}','authenticated','authenticated','{email}','{hashed}',now(),
        '','','','','{{"provider":"email","providers":["email"]}}','{{}}',now(),now());
        insert into auth.identities(provider_id,user_id,identity_data,provider,created_at,updated_at)
        values('{user}','{user}',jsonb_build_object('sub','{user}','email','{email}'),'email',now(),now());""")
    if '--auth-only' in sys.argv:
        sys.exit(0)
    print(f"""insert into rr_facilities values('{f}','{prefix}facility_A'),('{g}','{prefix}facility_B');
    insert into rr_members values('{f}','{a}'),('{g}','{b}'),('{f}','{c}');
    insert into rr_rooms(facility_id,room_id,label) values('{f}','{r}','101'),('{g}','{s}','202');
    select count(*) seeded from rr_members where facility_id in ('{f}','{g}');""")
if op=='revoke':
    print(f"delete from rr_members where user_id='{c}' and facility_id='{f}' returning 'revoked' as result;")
if op=='unlink':
    for t in ['rr_lost','rr_defects']:
        print(f"delete from {t} where facility_id in ('{f}','{g}');")
    print("select 'unlinked' as result;")
if op=='cleanup':
    print(f"""delete from rr_facilities where facility_id in ('{f}','{g}') and name in ('{prefix}facility_A','{prefix}facility_B');
    delete from auth.users where id in ('{a}','{b}','{c}') and starts_with(email,'{prefix}');""")
if op in ('check','cleanup'):
    cols=[f"(select count(*) from {t} where facility_id in ('{f}','{g}')) {t}" for t in ['rr_facilities','rr_members','rr_rooms','rr_lost','rr_defects']]
    print("select "+','.join(cols)+f""",(select count(*) from auth.users where starts_with(email,'{prefix}')) users,
    (select count(*) from auth.sessions where user_id in ('{a}','{b}','{c}')) sessions,
    (select count(*) from auth.identities where user_id in ('{a}','{b}','{c}')) identities,
    (select count(*) from storage.objects where bucket_id='room-ready-photos' and split_part(name,'/',1) in ('{f}','{g}')) objects;""")
