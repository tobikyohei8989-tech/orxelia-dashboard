# KUMIRATO 隔離申込みレビュー

既存の審査版は申し込みを意図的に止めています。公開候補・本番・既存の決済関数は変えず、接続先と試験用規約版が固定された開発用のペアを生成します。

1. 開発専用ブランチで `node --test scripts/kumirato-isolated-preview.test.mjs` を実行。これは Stripe / DB 通信を模擬する検証です。
2. 専用 staging の publishable キーのみ既存の安全な経路から環境変数 `KUMIRATO_STAGING_PUBLISHABLE_KEY` として設定し、`node scripts/kumirato-isolated-preview.mjs /tmp/kumirato-review-local`。生成物は公開やデプロイの対象ディレクトリへ書かない。専用サイトは loopback 専用。サイトへの会員登録ボタンは隠し、既存の確認済み合成テストユーザーを使う。実在の顧客・カード・会社アカウントは使わない。
3. 実接続は専用 staging の **別関数名** `partner-link-billing-session-review` のみ。生成した `edge/` の候補は従来の v19 と置換しない。専用の `KUMIRATO_REVIEW_ORIGIN=http://127.0.0.1:8765`、`KUMIRATO_REVIEW_MODE=test`、`KUMIRATO_REVIEW_TERMS_VERSION=sandbox-2026-12-08-v1`、指定のサンドボックス価格ID、専用の制限付き Sandbox キーとメール確認済みの合成ユーザーIDを安全な経路で設定。別の Sandbox や実キー、通常の設定変数を流用しない。Stripe のテスト用規約 URL と既存のテスト Webhook の接続先を確認するまで `KUMIRATO_REVIEW_ENABLED` を有効にしない。規約URLの公開や変更はこの部品では行わない。共有の staging を使う場合、既存の関数・設定と隔離できなければ配置しない。
4. 起動コマンド（アプリ側）：`python3 -m http.server 8765 --bind 127.0.0.1 --directory /tmp/kumirato-review-local/site`。表示だけでは合格にせず、テスト企業ログイン → 会社登録 → Stripe Checkout の同意と版 → Webhook → 利用可否 → Portal まで通す。試用の初回請求と、その後の請求または期間末解約は別々に記録する。決済と別に、隔離した本体で会社の月間カレンダー→パートナー招待→打診→承諾を架空データで確認。試験結果には接続先・試験時刻・結果を残し、キーや個人情報は残さない。

この変更は生成と模擬試験まで。実際のテスト用ユーザーでのログイン、Stripe上の同意、Webhook、Portal の通し試験は未実施。本番公開、実決済、支出、販売承認の状態は変えません。
