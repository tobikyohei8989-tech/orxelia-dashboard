# Phase 3 と非公開試作の接続

ダッシュボードの開発承認後、初回開発と修正でブラウザ検査・品質検査を通った試作品を対象にする。正式採択IDと所有者を審査テーブルで照合し、案件UUID由来の固定パスと試作品のSHA-256を brief.sales_phase3 に保存する。旧ジョブ経路は deliverables の sales_assets.phase3 に保存する。旧ジョブの成果物を自動で販売審査に昇格させない。

販売審査を依頼すると sales_review.phase3 に held または test_preview を記録する。改修で旧プレビューは無効になる。テスト設定が後から整った場合は販売審査の再実行が必要。既存の審査済み案件を一括再処理しない。自動生成した商品名・価格案・既存商品のカタログ一致だけで決済を許可しない。

## 隔離試験

Node 24 で販売基盤リポジトリの 360039f2566847dfc58fa243c9225f34bf152cad を別途チェックアウトする。ダッシュボードのルートから実行する。

```sh
PHASE3_ROOT="$(cd ../orxelia-sales-phase3 && pwd)" node scripts/phase3-integration.test.mjs
node database/tests/morning-workers.mjs
```

PHASE3_ROOT を省くと Checkout 連携試験はスキップされる。このCheckout試験は合成2商品を使用し、実決済・DB書き込み・通知・公開を行わない。

## テスト価格の照合

管理者が確認したテスト専用設定を ORXELIA_PHASE3_REVIEWED_TEST_JSON から受け取る。未設定での既定値は保留。GitHub Actions では同名の Secret を処理ステップだけに渡す。値は次の3要素を持つオブジェクトの配列。具体例は試験の entry 関数を参照する。

- draft は対象の brief.sales_phase3。状態が draft のものだけを使う。
- 月額の approval は確認済みの proposal_id、review_id、prototype_sha256、name、usageUnit、monthlyAmountJpy、monthlyLimit、stripeProductId、stripePriceId、termsVersion。
- price はテストモードの Stripe Price の照合用スナップショット。JPY、内税、per_unit、テスト専用。月額は毎月・licensed に限定する。秘密鍵や顧客情報を含めない。

出力は対象商品だけのカタログ。月額のみ approved_offer の候補を含む。実際の価格再取得、販売DBへの登録、認証・権限、解約・返金・契約更新の実機確認は別工程。決済は無効で、ドメインは example.invalid に固定。既存商品、公開画面、法務審査、最終承認の条件は変更しない。

## 自動開発からライセンス管理への引き渡し

案件の brief.license_request は方式の希望だけを持つ。未指定の場合は従来の月額・
ゲスト不可。明示する場合は次の2キーを必須とし、月額で guestBinding=true は認めない。

```json
{"mode":"one_time","guestBinding":true}
```

- salesDraft が案件・採択IDから license を組み立てる。本人確認、利用権必須、
  返金停止、紛争停止、証跡一致時のみ復旧の方針はコードで固定する。
  商品側で月額は既存の契約利用枠判定、買い切りは販売基盤の productHandler を使う設計。
  設定値自体には権限がない。生成AIの出力は承認や価格の情報源にしない。
- 販売審査では保存済みドラフトと再生成結果、管理者のテスト設定を照合する。
  買い切りの approval は月額の2項目を amountJpy、licenseScope に置き換え、
  license に確認済みの draft.license 全項目と stripeProductId、stripePriceId を指定する。
  price.type は one_time、recurring は null。追加画像枠と混用しない。
  月額は従来の承認形式も許容し、license を明示した場合は全項目を照合する。
  どちらも旧ドラフトの license 欠落時は再生成・再確認が必要。自動補完はしない。
- 失敗は sales_review.phase3.status=held、成功も test_preview のみ。
  買い切りのカタログは隔離Webhook用。販売基盤の現行Checkoutは買い切りを拒否する。
  licenseAdapter は信頼済みサーバーからテスト用サービスと認証関数を注入し、
  URLやリクエスト本文の appId に依存せず商品を固定する。ゲスト用トークンは
  同じ商品の注文にだけ発行する。実際のAPI配備・商品の保護操作への適用は別工程。

## 再現

Node 24、pg、PostgreSQL 17.11 の initdb と pg_ctl が使える一般ユーザーで実行する。
PHASE3_ROOT は上記SHAで変更のない販売基盤の絶対パス。専用の空クラスタを自動作成し、
Unixソケットのみで試験後に停止する。クラスタは表示された一時ディレクトリに残る。

```sh
export PHASE3_ROOT="$(cd ../orxelia-sales-phase3 && pwd)"
node --test scripts/phase3-integration.test.mjs scripts/orxelia-developer-phase3.test.mjs
node --test scripts/stripe-*.test.mjs scripts/development-checkpoint.test.mjs scripts/test-development-checkpoint.mjs
scripts/test-license-integration.sh
"$PHASE3_ROOT/phase3/tests/license/check.sh"
```

統合試験は実際のパイプライン分岐と販売基盤のWebhook、台帳、アクセス判定、監査を使用。
生成、審査読取、REST更新、購入、本人認証、署名・Stripe照会、通知管理ポートは模擬する。
本番移行前に正式審査のrun_id、採択時のadoption_review_idと所有者、初回承認、品質試験、
最新の試作品ハッシュを照合する。不採択の日は審査履歴だけを確認し、開発を開始しない。
