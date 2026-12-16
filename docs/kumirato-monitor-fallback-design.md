# KUMIRATO定期監視 フォールバック設計案

2026年12月16日時点で監視ワークフローは有効。定期実行設定はデフォルトブランチ main に反映済み。手動実行は成功し、schedule の実行は未観測。GitHub内部の未発火理由は未確定。

## 起動条件

1. Google Apps Script の5分トリガーで、商品ページと承認照合の最終観測時刻を確認する。観測時刻と監視対象キーのみを返す読み取りエンドポイントを用意する。応答の時刻はUTCで返す。
2. どちらかが20分以上古い、または未観測の場合に補完起動を検討する。読み取り先の一時障害は監視対象障害と区別し、連続失敗時のみ補完起動を検討する。
3. GitHubで同一ワークフローの進行中・待機中の実行と前回の補完起動時刻を確認する。進行中・待機中なら終了する。
4. Apps Scriptのロックで多重起動を防止し、補完起動は前回の成功した依頼から15分空ける。対象を `orxelia-sales-health.yml`、refを `main`、`smtp_smoke` を false に固定して workflow_dispatch を呼ぶ。
5. dispatch の受付と監視結果の更新を区別して記録する。障害・復旧のメール送信は既存のActionsと通知キューに委ねる。

## 認証と運用

- Apps ScriptにSupabaseのservice_roleは渡さない。読み取りエンドポイント用の専用認証を使い、観測時刻以外の情報を公開しない。
- GitHubは対象リポジトリだけに限定した Actions: write 権限を使う。トークンは Script Properties に保存し、編集者を制限する。ログやURLに含めない。
- GitHubのconcurrency設定を維持する。GitHub API自体に障害がある場合は、フォールバック起動不可を管理用ログで区別する。
- 隔離検証では、新鮮な記録で起動なし、古い記録で1回、並行実行中に重複なし、dispatch受付後に両時刻更新の4点を確認する。
- 本番稼働後は実行ログの起動元を区別する。フォールバック起動の成功とGitHub標準のschedule復旧を分けて判定する。

[Google Apps Scriptの時間主導トリガー](https://developers.google.com/apps-script/reference/script/clock-trigger-builder?hl=ja)
[GitHub Actionsのworkflow_dispatch API](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)
