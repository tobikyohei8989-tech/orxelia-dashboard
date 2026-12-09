# KUMIRATO 業務フローの隔離試験前確認 2026-12-09 JST
対象は既存 partner-link-staging。読み取りのみ、本番・既存ユーザー・設定・決済変更なし。
- 業務テーブル11個のRLSが有効。依頼・空き・通知・実働の契約制限ポリシーは RESTRICTIVE、既存の所属・所有者用 PERMISSIVE と併用。これはメタデータ確認であり、二社間分離の実証ではない。
- 必須RPC 6個（招待発行・参加・空き登録・打診・承諾辞退・取消）はすべて未配置。既存の review SQL は適用前であることを実環境のカタログから確認。招待の token_hash / expires_at / claimed_at / claimed_by / revoked_at 列も未配置。空き・依頼IDに既定値なし。よって現状態の本体E2Eは実行不可。
- 既存の内部運用環境を試験に流用しない。既存ステージング内で他のデータ・利用者と分離できることを確認してから、レビューSQLのスキーマ・制約・RPCを適用順に検証。既存の設定変更が必要な場合は別のローカル隔離DBを使用する。テスト利用者は架空の二企業と各職人。通知・外部通信は停止。契約アクセス、招待の期限と再利用、複数日打診、同時予約容量、承諾辞退、取消、二重操作、他社参照、解約後の拒否を検証し、テストデータのみ後処理。既存ユーザーやデータは変更しない。
- LP・契約・法務の5端末幅は run 48196990415 で合格。操作デモの遅延読み込みタイムアウトを a88e626bd400cd463c19918170027ed43fffd04f で修正し、run 48197434316 で5端末の打診・承諾・詳細・リセット・辞退を含む全工程合格。本体のテストとは別。
## 再現用の読み取りSQL
```sql
with required(sig) as (values ('public.tobita_match_cancel(uuid)'),('public.tobita_match_claim_invite(text,text)'),('public.tobita_match_create_invite()'),('public.tobita_match_respond(uuid,boolean)'),('public.tobita_match_send_capacity(uuid,text,date[],text,text,text,integer)'),('public.tobita_match_set_capacity(date[],text,integer)')), resolved as (select sig,to_regprocedure(sig) as oid from required) select sig,oid is not null as present,coalesce(has_function_privilege('authenticated',oid,'EXECUTE'),false) as authenticated_execute,coalesce(has_function_privilege('anon',oid,'EXECUTE'),false) as anon_execute from resolved order by sig;
```
販売判定は未合格。公開・実決済・支出の承認条件を維持。
