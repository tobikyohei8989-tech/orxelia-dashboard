\set ON_ERROR_STOP on
create role anon nologin;
create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.orxelia_workspace(owner_id uuid primary key);
create table public.orxelia_billing_admins(user_id uuid primary key);
create table public.orxelia_proposals(id uuid primary key default gen_random_uuid(), owner_id uuid not null, title text not null,status text not null,design_status text not null,brief jsonb not null,created_at timestamptz default now());
insert into public.orxelia_workspace values('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into public.orxelia_billing_admins values('00000000-0000-0000-0000-000000000001');
\ir ../review/orxelia_prompt_intake.sql
grant usage on schema public to authenticated,anon;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$begin
 begin perform public.orxelia_register_prompt_proposal('これは不正な管理者ではないアカウントによるテスト入力です。'); raise exception 'unauthorized accepted'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $$declare a public.orxelia_proposals; b public.orxelia_proposals;begin
 a:=public.orxelia_register_prompt_proposal('これは新しい点検管理システムの登録を確認する架空のテストです。');
 b:=public.orxelia_register_prompt_proposal('これは新しい点検管理システムの登録を確認する架空のテストです。');
 if a.id<>b.id or a.status<>'awaiting_selection' or a.design_status<>'pending' or a.brief->>'intake_state'<>'queued' then raise exception 'bad intake'; end if;
 begin perform public.orxelia_register_prompt_proposal('短い');raise exception 'short accepted';exception when raise_exception then if SQLERRM='short accepted' then raise; end if; end;
end$$;
reset role;
do $$begin if (select count(*) from public.orxelia_proposals)<>1 then raise exception 'duplicate or unexpected row'; end if; if has_function_privilege('anon','public.orxelia_register_prompt_proposal(text)','EXECUTE') then raise exception 'anon execute granted';end if;end$$;

\ir ../review/orxelia_proposal_display_name.sql
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $$declare a public.orxelia_proposals; b public.orxelia_proposals;begin
 a:=public.orxelia_register_prompt_proposal('これは新しい点検管理システムの登録を確認する架空のテストです。');
 b:=public.orxelia_rename_proposal(a.id,'新しい名前');
 if b.id<>a.id or b.title<>a.title or b.display_name<>'新しい名前' or b.status<>a.status or b.brief<>a.brief then raise exception 'rename altered other data'; end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
 begin perform public.orxelia_rename_proposal(a.id,'不正'); raise exception 'unauthorized accepted';exception when insufficient_privilege then null;end;
end$$;
reset role;
do $$begin if has_function_privilege('anon','public.orxelia_rename_proposal(uuid,text)','EXECUTE') then raise exception 'anon rename granted'; end if;end$$;
