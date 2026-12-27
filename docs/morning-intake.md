# 毎朝の審査結果の登録（隔離検証版）

実稼働タスクは未接続。審査AIは評価内容だけを渡す。信頼できる実行環境で scripts/submit-morning-review.mjs を呼ぶ。AIの出力から宛先、認証情報、所有者、審査日、実行ID、候補IDを決めない。専用の秘密管理・HTTPS送信ができないタスクでは、プロンプトに認証情報を書かず、別の信頼できる実行環境を用意する。

## 方式と認証

review-finalizer.mjs 単体は保存済みIDを確定するライブラリで、HTTP認証や所有者の拘束は行わない。専用Edge Functionに認証と入力検証を集約し、内部で同じ確定処理を使う。従来のimport先も再エクスポートで維持する。

* 受信先は固定の HTTPS /functions/v1/morning-review。POST application/json、本文上限64 KiB。構成時にこの関数だけプラットフォームJWT検証を無効にし、独自Bearer認証を必須とする。未設定は503、認証失敗401、所有者違い403。全体のJWT検証は無効化しない。
* 入口の MORNING_OWNER_ID は小文字UUIDで固定する。MORNING_TASK_TOKEN は暗号学的乱数32バイト以上をbase64url等で符号化し、専用送信環境と専用入口の秘密ストアだけに保存する。サービスキーは入口内部限定。service_role 自体は広い権限を持つので、任意のSQL、RPC名、URLを外部入力から指定できない構成を維持する。既存の他サービスの権限は変えない。
* 漏洩時は入口停止またはトークン即時無効化、実行停止、期間中のrun_id・決定・紐づく案件の監査、新しい独立トークンを入口→送信環境の順で設定、旧値の401と新値の受理を確認後に再開する。通常ローテーションも一時停止して同じ順序で実施する。認証ヘッダーや生の本文をログに出さない。送信基盤がOIDCを提供する場合は発行者、対象、主体、有効期限を検証する短命トークンへ移行する。現実装の共有トークンに自動失効はない。

## 実行単位と入力

JSTの当日を reviewDate とし、実行開始時に runId を発行する。候補ごとに安定した candidateId を割り当てる。事前に送信内容を固定、保管し、再試行は同じ内容で行う。複数候補は同じrunIdのitems配列で渡し、採択は最大1件。候補ごとに独立して確定するので、部分失敗時も配列全体を同じ内容で再送できる。調査失敗時は空配列を送らない。調査成功かつ候補なしの場合だけ items=[] とする。

候補1件のHTTP本文例（すべて架空）。brief は任意で problem、target、solution、competitive_position の文字列だけ許可する。実際に試作へ進める候補にはこれらの内容も用意する。

```json
{
  "owner_id": "00000000-0000-4000-8000-000000000001",
  "review_date": "2026-12-27",
  "run_id": "00000000-0000-4000-8000-000000000002",
  "candidate_id": "00000000-0000-4000-8000-000000000003",
  "title": "架空の審査候補",
  "score": 80,
  "score_breakdown": {
    "first_revenue": 20,
    "competitive_advantage": 16,
    "acquisition": 16,
    "recurring_profit": 16,
    "operability": 12
  },
  "mandatory_checks": {
    "paid_competitor_confirmed": "pass",
    "usage_evidence_confirmed": "pass",
    "free_alternative_compared": "pass",
    "switching_reason_verified": "pass",
    "customer_acquisition_verified": "pass",
    "recurring_profit_verified": "pass",
    "initial_cost_within_3000_jpy": "pass",
    "fixed_cost_before_revenue_zero": "pass",
    "single_operator_feasible": "pass",
    "legal_risk_checked": "pass",
    "duplicate_checked": "pass"
  },
  "evidence": {
    "sources": [
      "https://example.invalid/research"
    ]
  },
  "decision": "adopted",
  "decision_reason": "隔離用の架空データ"
}
```

候補なしの場合のHTTP本文例

```json
{
  "owner_id": "00000000-0000-4000-8000-000000000001",
  "review_date": "2026-12-27",
  "run_id": "00000000-0000-4000-8000-000000000002",
  "candidate_id": null,
  "title": null,
  "score": null,
  "score_breakdown": {},
  "mandatory_checks": {},
  "evidence": {},
  "decision": "rejected",
  "decision_reason": "当日審査対象の候補なし"
}
```

候補ありは adopted / rejected / on_hold。候補の実点、5つの内訳、11個の pass / fail / unknown、理由と資料を提出する。項目欠落や基準の上書きは400。整合性違反や未達の採択申請は履歴保存後にDBで incomplete または title_length_invalid として確定。根拠の内容や実在は審査側で検証する。

## 保存と復旧

1. 空の隔離環境では既存 isolated_morning_review.sql の後に isolated_morning_intake.sql を適用する。後者は既存行のrun_idをNULLのまま保つ。過去の確定済み案件の重複防止制約を維持する。
2. record_morning_review が同一所有者を直列化し、所有者・JST日付・候補IDの組で審査を保存する。候補なしのNULLも同日1件。空記録と同日の候補記録の混在、同じ所有者のrun_idの日付間再利用、同一候補の内容差は409。保存済みであれば翌日も同じ内容を再送できる。新規の過去日登録は拒否する。
3. finalize_morning_review には保存済み review_id のみ渡す。DB生成列をタイトル正規化の正本とし、JS側のnormalizeIdeaTitleとの違いは normalization_matches に表示する。
4. read_morning_result で確定後の審査と案件を所有者・審査IDで再照合する。通信断、503は同一入力で再送。409は再試行で上書きせず人が確認する。認証失敗や入力不備を採択0件として扱わない。

HTTP 200には review_date、run_id、requested_run_id、review_id、candidate_id、decision、outcome、proposal_id、score、threshold、criteria_version、normalized_title、normalization_matches が含まれる。別runでの同一候補再送時は最初のrun_idと今回のrequested_run_idを返す。日報は送信側の review_date、run_id、adopted、results[] を使い、各行の review_id、outcome と proposal_id を必ず残す。欠落・未確定・部分完了は「採択なし」にしない。送信前に保存した候補一覧と結果件数・ID集合を照合する。日次監視はスケジューラ履歴も確認し、当日行なしは「記録なし・要調査」、finalized_at がNULLなら「確定待ち」とする。タスク停止と送信障害はDBだけでは区別できない。

## 再現

専用の空のPostgreSQL 17クラスタでのみ TEST_SOCKET にUnixソケットのディレクトリを設定。ポート55674、ロールreviewer、node-postgresを使用。
```sh
node database/tests/morning-run.cjs
node database/tests/morning-intake.mjs
```
2つ目のスクリプトは追加SQL適用済みの検証環境でのみ --reuse を指定できる。HTTPのRequest/Responseと入口ロジックは実物、Supabaseの通信部分はローカルpgに置換。Deno、実際のPostgREST、実スケジューラの認証・配送は別途隔離環境で確認する。
