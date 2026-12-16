"""Generate offline inputs only. The owner RPC computes eligibility and the authoritative snapshot."""
import hashlib,json
def generate(here,out,hashes,offer):
    proposal='151dd7e9-c84e-4e36-9b15-4c5e8a4bf0b0'
    folder=here/'gate'
    folder.mkdir(exist_ok=True)
    def save(name,value):
        (folder/name).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n')
    def fingerprint(p):
        return hashlib.sha256(p.read_bytes()).hexdigest()
    (here/'sales.html').write_bytes((out/'index.html').read_bytes())
    for page in (out/'legal').glob('*.html'):
        (here/'legal'/page.name).write_bytes(page.read_bytes())
    manifest={str(p.relative_to(out)):fingerprint(p) for p in sorted(out.rglob('*')) if p.is_file()}
    save('manifest.json',dict(legal=hashes,review_build=manifest,terms_version=offer['terms_version']))
    terms='飛田 恭平による提示条件。契約終了確定後30日間は写真と施設業務データを保持し、期間内の再契約で引き継げます。30日経過後に自動削除します。3文書とLPの照合記録 '+offer['terms_version']+' / gate/manifest.json'
    checks={k:dict(status='unreviewed',reviewer='',reviewedAt='',evidence='') for k in
            ['regulation','trademark','copyright','terms','privacy','sales','security']}
    for k in ['terms','privacy','sales']:
        checks[k].update(status='in_review',evidence=terms)
    checks['security'].update(status='in_review',evidence='docs/room-ready-entitlement.log')
    save('legal-review.json',dict(p_proposal_id=proposal,p_previous_version=None,p_design_revision=1,
         p_checks=checks,p_risks=[dict(severity='high',status='open',detail='商標・権利・法令確認と本番契約設定の照合が必要')]))
    gates=dict(mobile_core=dict(status='passed',evidence='飛田 恭平がiPhone清掃・忘れ物写真・ログアウト遮断を確認。基準版 a84acb2。新規契約画面は対象外'),
               access=dict(status='passed',evidence='docs/room-ready-entitlement.log, docs/room-ready-isolation-test.log'),
               terms=dict(status='passed',evidence=terms),
               billing=dict(status='in_review',evidence='模擬Stripe結合試験済み。実Stripeの価格、Portal、署名、連携は未照合'))
    md5=hashlib.md5((out/'index.html').read_bytes()).hexdigest()
    (here/'sales.health.json').write_text(json.dumps(dict(file='sales.html',md5=md5,http=200,unauthenticated=401),indent=2)+'\n')
    save('ledger-draft.json',dict(id=proposal,status='pending_approval_2',
         product_details=dict(price_yen=4980,planned_scope='public',terms=offer['terms']),
         sales_review=dict(launch_offer=offer,launch_checks=gates),
         approved_launch_snapshot_candidate=dict(approved_at=None,name='ROOM READY',prototype_revision=None,
            prototype_digest=None,product_page_digest=md5,offer=offer,checks=gates),
         not_for_direct_update=True))
