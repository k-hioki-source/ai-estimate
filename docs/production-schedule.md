# 制作スケジュール・進捗・相談予約

## 運用
- 制作完了は社内校正後に提出できる状態。修正依頼時に完了から外し、再校正後に戻す。
- 顧客には「校正中」のみ表示。校正点数・社内備考・他社案件は返さない。
- 公開日程変更は変更前後を確認し、1保存につき1通知にまとめる。
- カレンダーとガントは同じ工程データを使用。確約納期は既存projects.confirmed_deadlineを参照し、ドラッグで変更しない。
- 点数は total=unstarted+producing+proofing+finished、delivered<=approved<=finished。制作完了率と納品率は別。
- 明細連動・点数入力・工程進捗の3方式。明細の承認・修正・納品は既存状態から自動集計。DBにない工程日付・社内作業実績は管理者が登録する。日付経過だけでは進捗を増やさない。

## 画面
- /admin/schedule: 全案件／稼働中案件、顧客・案件・工程状態で絞り込み。月／週カレンダー、日／週／月ガント、一覧。
- /mypage/schedule: 自社案件のみ閲覧。管理者・顧客の案件詳細は標準で折りたたむ。
- 稼働中は既存案件一覧の進行中定義に合わせ、見積依頼〜請求中を含み、完了・見送りを除外。
- 工程編集・ドラッグ移動／期間変更、保存失敗時復元、変更履歴、同時編集競合を検知。
- PDFはA4／A3横・複数ページ。日本語を画像化するため文字検索不可。Excelは実xlsx。表示中の期間・絞り込みから出力し、折りたたんだ工程も含む。社内備考は出力しない。Excelからの逆同期はしない。
- /consultations: 登録前の相談予約。メール確認後に確定し、期限付きリンクで管理。会員予約は従来のマイページから利用。
- /admin/consultations: 曜日・時間・日付例外、予約一覧、相談内容、案件登録への引継ぎ。
- 既存の相談時間設定を引継ぎ、初期30分枠。公開受付は24時間後〜60日先。変更／取消は24時間前まで。それ以降は運営への連絡を案内。
- ゲスト確認リンクは1時間、管理リンクは終了7日後まで。参加URLは開始30分前〜終了まで表示。Google Meet側の入室許可はホスト設定に従う。

## 本番設定
- NEXT_PUBLIC_CSWORKS_SCHEDULE=true
- NEXT_PUBLIC_CSWORKS_PUBLIC_BOOKING=true
- CSWORKS_APP_ORIGIN=https://estimate.create-support.co.jp
- CSWORKS_BOOKING_TOKEN_KEY: 32文字以上のランダム秘密値。既存リンクを維持するため安易に変更しない。
- CSWORKS_SCHEDULE_EMAIL=true / CSWORKS_PUBLIC_BOOKING_EMAIL=true
- 既存Supabase・Google Calendar・Resend・CRON_SECRETを再利用。
- 新規メールはproductionのみ実送信。previewはDB捕捉。Google書込みもproduction以外は遮断。専用検証接続のみCSWORKS_BOOKING_EXTERNAL_WRITES=testで許可。
- 通知は保存時即時送信＋10分毎の再試行。予約メールは排他取得・最大5試行・Resend冪等キー。送信中断は10分後回収、23時間を越えた自動再送を停止。期限切れ確認メールは送信しない。

## DB移行
既存のproduction_scheduleと管理者限定pilotに加え、consultation_public_booking、schedule_customer_release、consultation_mail_retryを適用。顧客用RLSと所有者チェックを復帰。既存データは削除しない。

## 2026-11-28 検証
- 本番ビルド成功。
- PGlite: スケジュール16項目、予約10項目成功。
- Playwright: 管理者表示、ドラッグ、保存失敗、点数検証、PDF、xlsx、顧客表示、390pxスマートフォンの8項目成功（APIモック）。
- メール再試行: 失敗復帰、並行取得、ロック回収、確認期限、preview送信禁止、再試行期間をモック検証。
- Google外部書込みガード検証。
- テスト／本番Supabaseでロール別SQL確認。架空ユーザー・案件・予約をトランザクション内で生成しROLLBACK。通知は送信していない。
- 本番のプロフィール昇格保護を保持し、検証fixture生成時のみservice_role claimを設定。
- Resend送信元ドメインverifiedを確認。顧客への試験メールは未送信。
- 実際のメール受信からゲストのMeet入室までの通し確認は未実施。Google接続の稼働状態は公開後の空き枠APIでも確認する。

## 再検証コマンド
- node scripts/test-production-schedule-db.cjs
- node scripts/test-public-consultation-db.cjs
- node scripts/test-consultation-external-guard.cjs
- node scripts/test-consultation-mail-retry.cjs
- node scripts/test-production-schedule-browser.cjs
- npm run build

PGlite/Chromiumのテスト依存は/tmp/csworks-schedule-testsへインストール。PlaywrightはCSWORKS_PLAYWRIGHT_PATH、PGliteはCSWORKS_PGLITE_PATHで変更可能。静的サンプルはscripts/build-schedule-preview.cjsで生成できるが、実DB結合検証の代替ではない。
