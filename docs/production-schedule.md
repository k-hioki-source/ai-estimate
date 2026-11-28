# 制作スケジュール・進捗・相談予約（実装ブランチ）

基点: cab797c。実装は feature/production-schedule。既存本番のDB・コードには未反映。

## 確定した運用
- 制作完了は社内校正後に提出可能な状態。修正依頼時に完了から外し、再校正後に戻す。
- 顧客には「校正中」のみ表示し、校正点数と社内備考は返さない。
- 公開日程の変更は変更前後を確認。1保存操作につき1通知にまとめる。
- カレンダーとガントは同じ工程テーブル。確約納期は既存 projects.confirmed_deadline の参照のみ。
- 手入力の完了・承認・納品数は内数。total=unstarted+producing+proofing+finished、delivered<=approved<=finished。

## 追加内容
- 管理者・顧客の横断スケジュールと案件詳細への組み込み。
- 月/週カレンダー、日/週/月ガント、一覧、予定編集、移動・期間変更、公開確認、バージョン競合検出。
- 点数入力、明細連動、工程進捗の3方式。明細の承認・修正・納品は既存状態から集計。
- 工程保存、変更履歴、通知キューを1トランザクションで保存。顧客読み取りは明示的な列・行の投影。
- 相談日時・日付例外設定、メール確認を伴う未登録者予約、期限付き管理リンク、会員/ゲストの日程変更、取消。
- 既存のMeet発行ロジックを共通化。相談から既存の案件受付・正式見積り画面へ入力内容を引き継ぐ。
- 祝日は内閣府の2026/2027年公表値を使用。それ以外の年は従来の推計ルールを継続。

## 検証
- `node scripts/test-production-schedule-db.cjs`: PGliteの独立した合成DB。権限、機密情報、整合性、競合、履歴、修正戻し。
- `node scripts/test-public-consultation-db.cjs`: ゲスト認証、重複予約、レート制限、予約切替、アクセス権。
- `node scripts/test-production-schedule-browser.cjs`: 実React画面とモックAPI。ドラッグ、失敗時復元、入力検証、顧客表示、390px幅。
- `npm run build`: 本番ビルド。検証用のダミーキーを使用し、実サービスへの送信は行わない。
- テスト用依存: `npm install --prefix /tmp/csworks-schedule-tests @electric-sql/pglite@0.3.14 @sparticuz/chromium@143.0.4`
  Playwrightは `CSWORKS_PLAYWRIGHT_PATH` で指定できる。PGliteは `CSWORKS_PGLITE_PATH`。

## 画面プレビュー
`node scripts/build-schedule-preview.cjs` は実画面をサンプルデータでビルドする。
出力は schedule-preview/。ネットワークAPIはブラウザ内の合成データ処理で置換する。
**このプレビューは実DB・実メール・実Google Meetの結合試験ではない。**

## 有効化と本番反映の条件
- `NEXT_PUBLIC_CSWORKS_SCHEDULE=true`
- `NEXT_PUBLIC_CSWORKS_PUBLIC_BOOKING=true`
- `CSWORKS_APP_ORIGIN` はサービスの正規URL。
- `CSWORKS_BOOKING_TOKEN_KEY` は十分に長いランダム秘密値（32文字以上）。ローテーション時に既存予約の案内再発行を計画する。
- `CSWORKS_SCHEDULE_EMAIL=true` / `CSWORKS_PUBLIC_BOOKING_EMAIL=true` は本番承認後のみ設定。Vercelのproduction以外では新規メールは捕捉する。
- 検証用Google接続での実API試験に限り `CSWORKS_BOOKING_EXTERNAL_WRITES=test`。プレビューに本番のGoogle/Supabase資格情報を設定しない。
- migrations をテストDBで既存スキーマと統合して検証後、本番承認時に適用。
- 支払リマインダーは変更せず、スケジュール通知用の日次再送エンドポイントを追加。

## 未完了の結合確認・リリース条件
テスト用Supabase jjiebuuasaimaqemhiua は管理API上ACTIVE_HEALTHYですが、health advisorがhibernatedを返し、RESTへの接続による復帰要求後もSQL接続がタイムアウトしたため、リモートDBへの適用は行っていない。
本番DBは tnswnyegvepundtepfqn。検証の代用として本番へ適用しない。

1. テストDB接続は復旧済み。追加migrationの適用とSQLロール別の検証は完了。ブラウザーから実認証・API経由の検証は未完了。
2. 専用Googleカレンダーで、予約作成・変更・取消・Google側エラー時の再試行を検証する。
3. 未登録の参加者がMeetへ参加できるか、ホストの入室許可設定も確認する。
4. メール失敗/通信切断、長時間pending、24時間を越えた通知再送の管理者対応を確認する。
   GoogleとDBは単一トランザクションにできない。未確定予約を無条件に解放しない。
5. 匿名フォームの実環境レート制限、期限切れ/再送/日程変更リンクを通しで確認する。
6. 本番の既存案件・見積・納品・相談予約の回帰確認後、利用者にプレビューを確認してもらう。

本番反映の承認は未取得。機能フラグの本番有効化、mainへのマージ、本番migration適用は未実施。

## ガントチャート出力
- 表示中の絞り込みと期間を使い、PDF（A4/A3横、日付・行の両方向に分割）とExcel（.xlsx）をダウンロードする。最大366日、PDF最大150ページ。
- 折りたたんだ工程も含む。お客様用は公開工程のみ。社内備考はどちらにも含めない。確約納期は工程とは別のマーカー。
- Excelの日付・進捗率は数値セル。日本語と数式のような案件名は文字列として保持する。Excel編集内容はCS Worksへ同期しない。PDFは日本語フォントをブラウザーで描画した画像のため文字検索は不可。
- 既存案件・工程のAPI読込結果が出力元。出力用に再入力は不要。既存DBにない工程日付や作業実績は管理者の登録・更新が必要。
- 静的プレビューはサンプルデータのみ。本番データの連携確認は上記リリース条件に従う。

## 2026-11-28 接続・既存構造の再確認
- テストDBはACTIVE_HEALTHY表示だがhealth advisorはhibernated、SQLは接続タイムアウト。REST疎通は401。リモートmigrationは未実行。
- 本番のメタデータのみ読取：projects/profiles/consultation_bookings、project_illustrations/project_delivery_assetsの参照列・型を照合。is_adminはprofiles.roleを参照するSECURITY DEFINER関数。制作明細に既存ユーザートリガーなし。
- 既存RLSは案件所有者と管理者を分離している。これらの確認は実ユーザーによる結合検証の代替ではない。
- Googleイベント削除にも作成時と同じ環境ガードを追加。専用テスト設定なしのpreview/developmentでは通信前に停止する。
- `node scripts/test-consultation-external-guard.cjs`：外部通信をモックし、作成/削除の環境ガードと許可経路を検証。TypeScriptチェック通過。

## 2026-11-28 テストSupabaseへの適用・SQL統合検証
- cs-works-testへの接続が復旧。production_schedule / consultation_public_bookingを適用。本番は未変更。
- 既存テスト用consultation_bookingsは空で、staff_id/google_event_id/updated_atと本番のNOT NULL・重複予約制約等が欠けていた。test_consultation_baseline_alignmentで補完。再現用SQLはscripts/test-consultation-baseline.sql（テスト専用。本番migrationに含めない）。
- scripts/test-remote-production-schedule.sqlを実行し成功：管理者保存、30%進捗、バージョン競合、顧客の非公開情報遮断、他社案件拒否、編集拒否、納期保持、履歴・通知キュー。
- scripts/test-remote-consultation.sqlを実行し成功：ゲスト予約、再送の同一結果、重複予約拒否、不正トークン拒否、日程変更、管理トークン引継ぎ、回数制限、匿名RPC拒否、顧客のゲスト個人情報読取拒否。
- 両試験ともトランザクション内に生成した架空ユーザー・案件・予約のみ使用し、ROLLBACK済み。実メール・Google操作はしていない。
- Security Advisorの新規テーブルの「RLS Enabled No Policy」は直接アクセス拒否の意図どおり。schedule RPCは内部で所有者/管理者検証をする。既存のrls_auto_enableの公開実行権と漏洩パスワード保護無効の警告は別途確認が必要。https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable
- テストDBにはgoogle_calendar_connectionsとconsultation_settingsが存在しない。画面→実認証→API→DBの試験、専用Google接続とメール送信の試験は未完了。静的プレビューは引き続きサンプル専用。
