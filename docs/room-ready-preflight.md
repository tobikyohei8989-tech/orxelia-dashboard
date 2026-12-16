# ROOM READY 隔離検証
正本 review/room-ready-preflight / 9bad64887063593ca89bfab93e2c23453716b915 起点
案件 151dd7e9-c84e-4e36-9b15-4c5e8a4bf0b0。月額税込4,980円仮案。iPhone実機でのカメラ・アップロード最終確認待ち。公開不可。

## 検証範囲
- docs/room-ready-isolation-test.log と docs/phase1-lease-verify.log を参照。旧端末版は legacy に隔離。
- アプリは単一施設所属の試験用アカウント向け。セッションはメモリのみ。画面は5秒ごとと復帰時に権限を照合する。ログアウトのサーバー失敗時は再認証が必要。データは最新に更新ボタンで同期。履歴の全件ページング、チェック途中の復元、旧版のCSV・JSON出力は未対応。
- rr-photo v2 は15秒の署名と現在のJWT・所属を毎回照合する。Storage直読みと直接署名は所属者も含め拒否（HTTP 400）。写真APIは未認証401、他施設403。
- 本番のstatus制約は対象ID限定で pending_approval_2 を追加する。既存UIの awaiting_final_approval とは別の値。毎時処理の稼働には既定ブランチへの別途反映が必要。現在の毎時処理は development_ready の試作と商品HTMLの検証のみ。旧開発・メンテナンスジョブは新ワークフローから呼ばない。

## 隔離試験の再現手順
専用の空の作業環境で /tmp/rr-public に隔離先の公開用キーを置き、private-development/room-ready で実行。isolation.sql と rr-photo は適用済み。fixtures.py は Python 3.12 の crypt を使用。出力SQLは隔離先 soqsewhbmvenemviirow に限定し、認証情報や一時ファイルをコミットしない。
1. python fixtures.py init の出力を隔離SQL接続で実行。python verify.py で Chromium 実機能試験。
2. python isolation_test.py に seed、before を順に指定。python fixtures.py revoke の出力を実行。その後 isolation_test.py の after、revoke、edge を順次実行。
3. 失敗時も必ず当該施設のオブジェクトを照合。isolation_test.py inventory、fixtures.py unlink のSQL、isolation_test.py clean、fixtures.py check のSQLの順で実施。objects=0 確認後に fixtures.py cleanup のSQLで全項目0を確認し、該当の /tmp/rr-fixture.json を破棄。
