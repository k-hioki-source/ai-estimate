# CS Works｜接続試験
対象は www.create-support.co.jp のテスト投稿1件のみ。公開、固定ページ、SiteOrigin、HTML、ショートコードは対象外。永続的な管理権限は不要。運用開始前に接続先と権限を確認する。

1. WordPressの専用「寄稿者」を用意する。管理者は使用不可。本人所有の通常投稿を「CS Works 接続テスト」というタイトル、空でないプレーンテキスト本文で下書き保存。ブロックのHTMLコメントも不可。顧客情報は禁止。
2. wp-config.php で CSWM_DRAFT_ID と CSWM_USER_ID をそれぞれテスト投稿IDと寄稿者IDの整数として定義。wordpress/cs-draft.php だけをプラグインとして配置して有効化する。テストファイルは配置しない。
3. 専用寄稿者にアプリケーションパスワードを発行。これは標準APIでも寄稿者として操作できるので専用アカウントを他用途に流用しない。Vercel の対象プロジェクト・検証ブランチ限定で CSWM_USER（ログイン名）、CSWM_APP_PASSWORD、CSWM_ADMIN_ID（操作担当者のSupabaseユーザーUUID）をサーバー側で設定し再ビルド。チャット、リポジトリ、NEXT_PUBLIC_* に秘密を残さない。
4. /admin/web-manager/pilot で接続確認 → 変更 → 再読込 → 復元。管理画面側でも本文と下書き状態を照合。接続試験中は同じ投稿を他の画面で編集しない。通信失敗時は再送せず状態を確認。
5. 自動保存は同じWordPress DB内のオプション cswm_previous_投稿ID に直前の本文1世代のみ。画像、レイアウト、サイト全体のバックアップは含まない。復元も更新扱い。別経路での編集は完全に排他できない。異常終了時は管理者が本文とオプションを確認し、処理終了を確認してから残った cswm_busy_投稿ID を解除する。
6. 停止時はアプリケーションパスワードを失効し、環境変数を削除して再デプロイ。プラグインを無効化する。

## 検証
- Node 24、TypeScript 5 で node wordpress/test-proxy.cjs（通信モック）。
- 独立した使い捨て環境のみで WordPress Playground CLI 3.1.71 の php --mount "$PWD/wordpress:/lab" -- /lab/test-draft.php を実行。最後の DONE まで確認する。実サイトでは実行禁止。
