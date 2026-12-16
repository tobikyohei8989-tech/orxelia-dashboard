# ROOM READY 本番準備記録
案件 151dd7e9-c84e-4e36-9b15-4c5e8a4bf0b0。実機確認と第2承認を受領。月額4,980円（税込）。実機用コピーを209e98fと同一内容のmain上の非公開版に統合。
- 検証先の削除結果は room-ready-iphone-cleanup.log に記録。削除時点で当該施設の画像は0件。
- 本番の専用業務5テーブルはRLS有効。非公開バケットは直接取得と直接署名を禁止。管理者の課金対応表はサービス専用。rr-photo v1 と rr-checkout v1 は無認証POSTで各401。実顧客・テストアカウントでの本番操作なし。
- 既存LPはHTTP 200。KUMIRATO 1297c0fa320b9426f0c5a0dfe6d8a23e、写真ぬけナビ 1f161e1ef30f8221b562b5aa2b34a2f8。
- 非公開LP候補のMD5は 7b097432b647a04cacdd6ecee8005a48。仮価格と受付前表示を確定価格・申込リンクへ変更。build-release.py は第2引数に確定済みの販売条件JSONがない場合、決済不可のレビュー版を出力する。
- 未完了項目はStripe本番カタログと専用シークレット、施設管理者・顧客・契約の紐付けと利用権連動、提供条件、法務・販売チェック、台帳スナップショット、公開版照合、Netlifyデプロイ。既存ゲートは final_approved を要求し、live_accepting には未対応。状態を変更する前に整合させる。
- room-ready-sales-health は RR_SALES_HEALTH_ENABLED が true の場合のみ起動する。既存商品の監視や通知を呼ばない。初回 healthy と observed_at は未取得。
