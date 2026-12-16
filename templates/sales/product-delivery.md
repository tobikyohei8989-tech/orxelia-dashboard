# 商品LP生成
リポジトリ直下で `python templates/sales/product-lp-template/render.py private-development/room-ready/evidence.json` を実行。入力と同じディレクトリの sales.html と sales.health.json を上書きする。公開処理なし。
入力の adopted_evidence_json は本テンプレート用の中間形式。台帳に同名列は確認できず、今回の入力は依頼内容と brief に基づく手動案。
- name、catch、target、before、after、price は文字列。steps は1〜3個の文字列。logo は assets/brand の orxelia-c-navy.png または orxelia-c-gold.png。
- kind は saas または service。既定では仮価格とページ内リンクのみ。承認後の生成側で承認記録を独立に検証してから render(data, release) に確定 price、status=approved_2（内部引数）、links を渡す。saas は checkout/contact、service は demo/quote/once のHTTPS URL。CLIは事前確認専用。確定版は再ハッシュする。
- file の配信バイト列を md5、LP応答を http、別途指定する認証必須APIの匿名応答を unauthenticated と照合する。現行監視とは未接続。
- 公開Partner Linkの配色、書体、2列ヒーロー、CTA、操作説明を抽出。デモやFAQは省略。390/1440pxで横溢れなし、リンク先存在、ロゴ表示、タップ高48px以上、通常文字コントラスト4.5対1以上。ROOM READYの verify.py で配置と動線を検査する。
