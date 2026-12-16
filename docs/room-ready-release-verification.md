# ROOM READY 本番準備記録
案件 151dd7e9-c84e-4e36-9b15-4c5e8a4bf0b0。実機確認と第2承認を受領。月額4,980円（税込）。実機用コピーを209e98fと同一内容のmain上の非公開版に統合。
- 検証先の削除結果は room-ready-iphone-cleanup.log に記録。削除時点で当該施設の画像は0件。
- 本番の専用業務5テーブルはRLS有効。非公開バケットは直接取得と直接署名を禁止。管理者の課金対応表はサービス専用。rr-photo v1 と rr-checkout v1 は無認証POSTで各401。実顧客・テストアカウントでの本番操作なし。
- 既存LPはHTTP 200。KUMIRATO 1297c0fa320b9426f0c5a0dfe6d8a23e、写真ぬけナビ 1f161e1ef30f8221b562b5aa2b34a2f8。
- 非公開LP候補のMD5は 7b097432b647a04cacdd6ecee8005a48。仮価格と受付前表示を確定価格・申込リンクへ変更。build-release.py は第2引数に確定済みの販売条件JSONがない場合、決済不可のレビュー版を出力する。
- 未完了項目はStripe本番カタログと専用シークレット、施設管理者・顧客・契約の紐付けと利用権連動、提供条件、法務・販売チェック、台帳スナップショット、公開版照合、Netlifyデプロイ。既存ゲートは final_approved を要求し、live_accepting には未対応。状態を変更する前に整合させる。
- room-ready-sales-health は RR_SALES_HEALTH_ENABLED が true の場合のみ起動する。既存商品の監視や通知を呼ばない。初回 healthy と observed_at は未取得。

## 先行実装の追記（a84acb2 基準、隔離先のみ）

案件 151dd7e9-c84e-4e36-9b15-4c5e8a4bf0b0。本番未接続。台帳書き込み、live_accepting 有効化、Stripe顧客作成、決済、メール送信、公開はいずれも実施なし。以前の本番準備記録にあるハッシュは旧版のもの。

### 隔離検証

- 対象は soqsewhbmvenemviirow。既存施設0件を確認して既存課金対応表マイグレーションと 20261218000000_rr_entitlements.sql を適用。カタログ空欄時は利用不可。
- test_rr_40320f96f18a_ のみで実行。Authは確認済みの合成ユーザーをSQLで準備しパスワードログイン。送信を避けるためメール確認は未実行。初回は旧fixtureの既存施設に対し管理者権限なしで403。専用の事前作成施設だけを削除し空の状態から再実行。
- 実際の隔離Edge Function、PostgREST、Storageを使用。署名はローカル生成、Stripe部分は外部通信しない代替実装。Stripe側にオブジェクトは作らず、試験専用関数は処理をHTTP 410応答に置き換えた。関数名 rr-entitlement-qa-40320f96f18a は隔離側に残る。
- docs/room-ready-entitlement.log に6イベント、無効署名、同一イベント再送、不正価格、期限切れ、予約解約、旧契約の遅延イベント、写真認可と全13区分の残存0件を記録。実画像1件はStorage APIで削除。2回目の集計も全て0。
- 390px/1440px Chromiumは全リクエストをローカルで差し替え、法務リンク、申込画面、支払失敗、解約後の再契約、復帰を確認。実Portal内の操作は未検証。業務APIは同期確定後直ちに拒否。表示は最大約5秒ごとの照合と再表示時に更新する。Stripeイベントの配送遅延は含まない。
- 既存商品はコード差分とDB対象範囲のみで非干渉を確認。本番稼働への問い合わせなし。対象外の商品・監視・共通認証設定は変更していない。

### 公開ゲート登録案

private-development/room-ready/gate/ 配下。ledger-draft.json は直接UPDATE禁止。mobile_core は利用者報告の実機確認、access は実RLS・認可試験、terms は提示条件の記載と照合を根拠に passed。billing は隔離試験までで in_review。LP MD5 4b47b36000a9a838139084818cf996ec、規約版 rr-312e1117da084144037d7e12。manifest.json は3原文とHTML、レビュー用ビルドのSHA-256。実価格ID入りの最終ビルドはアプリJSが変わるため再ハッシュする。
legal-review.json は orxelia_save_legal_review 用の入力案。7審査項目の reviewer、reviewedAt、最新バージョン、design_revision は実記録と照合して登録する。未確認の審査や第三者レビューの合格は設定していない。特に住所・電話番号の請求開示方式の適用要件、契約終了後の削除運用を公開前に確認する。

### 接続後の順序

1. 本番反映時は別途対象・権限を確認。現行台帳の pending_approval_2 と承認RPCの awaiting_final_approval、公開照合の final_approved 要件を整合させる。整合するまで live_accepting へ書き換えない。
2. Stripeで提案IDをメタデータに持つ専用Product、税込JPY 4980の月額Priceを照合。専用Portalは支払方法更新と期間末解約だけを許可する。設定上の解約期限、利用規約URL、メール設定も確認。DBカタログ rr_catalog は実IDとlive=trueで1行を管理者が設定。
3. 本番DBマイグレーションは未適用。承認範囲内で適用後、RR_STRIPE_SECRET_KEY、RR_WEBHOOK_SECRET、RR_PORTAL_CONFIGURATION を安全に設定する。RR_CHECKOUT_ENABLED は確認完了までfalse。handler.ts と templates/sales/saas/stripe.ts の依存を同梱。rr-checkout、rr-billing-portal、rr-photo は JWT 必須。rr-stripe-webhook は Stripe 署名を検証し、Stripeの6イベントだけに接続。試験用adapterは本番に含めない。
4. 法務と販売チェックを実記録で確定。ledger-draft.json の sales_review.launch_offer に実IDを補い、private-development/room-ready から python build-release.py <新規の出力先> <offer.json> を実行。実際の承認対象HTML・リビジョン、販売条件、URL、根拠を照合し、既存の所有者承認RPCによるスナップショットを orxelia_assert_approved_launch で検証する。識別子や日時は推定しない。
5. 既存2商品の配信バイトを維持してNetlify公開。受付有効化後に許可された非破壊チェックだけを行い、専用監視の初回 healthy と observed_at を確認する。契約終了後の写真削除は「合理的な期間」の具体化と実行手順の確定が必要。

### 再現上の注意

fixtures.py init --auth-only の出力を隔離先だけに適用。空の隔離カタログに一時値 price_<run>、prod_<run>、live=false、4980、jpy、month、inclusive を設定。tests/adapter.ts の __RUN__、__A__、__B__、__UNTIL__（ミリ秒）、__SECRET__ を一時値に置換し、依存ファイルと隔離先専用にデプロイ。/tmp/rr-sig に一時署名鍵、/tmp/rr-public に隔離先の公開キーを用意。python tests/e2e.py を実行。終了時は成否によらず当該ユーザーの施設IDとオブジェクト一覧を照合し、関連レコード、Storage、課金対応表、施設、Auth、カタログの順で試験資産だけを削除する。旧 isolation_test.py 単独は新しい契約前提を満たさない。
