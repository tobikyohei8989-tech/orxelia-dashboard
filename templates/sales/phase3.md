# Phase 3 と非公開試作の接続

ダッシュボードの開発承認後、初回開発と修正でブラウザ検査・品質検査を通った試作品を対象にする。正式採択IDと所有者を審査テーブルで照合し、案件UUID由来の固定パスと試作品のSHA-256を brief.sales_phase3 に保存する。旧ジョブ経路は deliverables の sales_assets.phase3 に保存する。旧ジョブの成果物を自動で販売審査に昇格させない。

販売審査を依頼すると sales_review.phase3 に held または test_preview を記録する。改修で旧プレビューは無効になる。テスト設定が後から整った場合は販売審査の再実行が必要。既存の審査済み案件を一括再処理しない。自動生成した商品名・価格案・既存商品のカタログ一致だけで決済を許可しない。

## 隔離試験

Node 24 で販売基盤リポジトリの daa4850d1727bb9911d4da1ff7dac8f9947d6734 を別途チェックアウトする。ダッシュボードのルートから実行する。

```sh
PHASE3_ROOT="$(cd ../orxelia-sales-phase3 && pwd)" node scripts/phase3-integration.test.mjs
node database/tests/morning-workers.mjs
```

PHASE3_ROOT を省くと Checkout 連携試験はスキップされる。試験は合成2商品を使用し、実決済・DB書き込み・通知・公開を行わない。

## テスト価格の照合

管理者が確認したテスト専用設定を ORXELIA_PHASE3_REVIEWED_TEST_JSON から受け取る。未設定での既定値は保留。GitHub Actions では同名の Secret を処理ステップだけに渡す。値は次の3要素を持つオブジェクトの配列。具体例は試験の entry 関数を参照する。

- draft は対象の brief.sales_phase3。状態が draft のものだけを使う。
- approval は確認済みの proposal_id、review_id、prototype_sha256、name、usageUnit、monthlyAmountJpy、monthlyLimit、stripeProductId、stripePriceId、termsVersion。
- price はテストモードの Stripe Price の照合用スナップショット。JPY、内税、毎月、licensed、per_unit に限定する。秘密鍵や顧客情報を含めない。

出力は対象商品だけのカタログと approved_offer の候補。実際の価格再取得、販売DBへの登録、認証・権限、解約・返金・契約更新の実機確認は別工程。決済は無効で、ドメインは example.invalid に固定。既存商品、公開画面、法務審査、最終承認の条件は変更しない。
