# KUMIRATO 販売判定
販売開始不可（未検証項目あり）。24時間は目標であり承認省略不可。
| 項目 | 状態 | 証跡 |
|---|---|---|
| 契約画面の模擬テスト | 合格 | https://github.com/tobikyohei8989-tech/orxelia-dashboard/actions/runs/47665048587 |
| Stripe関連模擬テスト | 合格 | https://github.com/tobikyohei8989-tech/orxelia-dashboard/actions/runs/47665334109 |
| 統合スモーク | 合格 | https://github.com/tobikyohei8989-tech/orxelia-dashboard/actions/runs/47665334100 |
| 最新変更の再検証 | 未完了 | 上記は過去コミットの証跡 |
| メール認証・企業登録実証 | 未完了 | 隔離環境で実施 |
| Stripeテスト申込・解約・Webhook | 未完了 | テストモード専用設定が必要 |
| 二社間分離・契約停止実証 | 未完了 | 隔離環境で実施 |
| 法務条件・規約同意 | 未完了 | docs/legal/kumirato-release-draft.md |
| 本番反映・販売承認 | 未承認 | 別途明示承認 |
## 共通運用
証跡には対象コミット、環境、日時、結果を記録する。模擬テストを実接続の証跡に代用しない。変更の影響範囲だけ再検証する。未完了項目を合格と表示しない。既存の販売承認ゲートを維持する。本書自体は実行時の販売禁止ゲートではない。
