# Spotilyze

Spotify の拡張ストリーミング履歴(`Streaming_History_*.json`)をブラウザ内だけで分析・可視化する静的Webアプリ。
公開: https://0x53me.github.io/web-apps/spotilyze/ (`web-apps` リポジトリの GitHub Pages)

機能一覧・集計ルール・プライバシー方針・公開手順は `README.md` を正とする。ここには作業時のルールだけを書く。

## 構成
- `index.html`: 画面の骨組み + CSP(`<meta http-equiv="Content-Security-Policy">`)
- `css/style.css`: ライト/ダーク対応。スマホ基準で、720px〜 は上部固定バー、1024px〜 は左280pxの条件パネル + 右 `.dash-main` の2列。ヘッダーは全幅で sticky(`--header-h: 56px`)
- `js/main.js`: UI・イベント・状態管理(**状態はここにだけ持つ**)。結果は5つのタブ（`#tabs`、`state.tab`）に分け、各セクションの `data-tab`（overview / change / tracks / time / habits）で出し分ける（`applyTab()`。新しいセクションを足すときは必ず `data-tab` を付ける）。似たセクションは `.pane-group`（切り替えボタン `.pane-switch` ＋中身 `.pane`。中身には data-tab を付けない）にまとめ、`applyPaneGroups()` が `state.panes` で1つだけ見せる。絞り込みは `state.artist / album / track` の階層、ブラウザの戻る/進むは `history.pushState`(URLには載せない)
- `js/parser.js`: 読み込み・形式チェック・前処理・個人情報の破棄
- `js/analyze.js`: 集計。**DOM に触らない純粋な計算**。`aggregate()` 1回のループで全指標を出す
- `js/charts.js`: 描画(サマリー・ランキング・Chart.js・ヒートマップ)
- `js/insights.js`: 「聴いた日」カレンダー（連続日数つき）・「順位の移り変わり」の表・「ハマった曲」・「再ブーム」（判定は analyze.js の `trackPatterns()`）・「最後まで聴いた曲」・「再生の始まり方」・「時間帯ごとのトップ曲」（4列、スマホはタブ：`renderColumns()`）・「○年前の今日」（集計は `onThisDay()`）・「○○との出会い」（アーティスト／曲／アルバム切り替え、絞り込み中は下の階層だけ。SVG の線グラフ、集計は `journeyMonthly()`）・「好みの広さ」の表・「自己ベスト」（集計は analyze.js の `personalBests()`）・「聴き続けているアーティスト」「1曲集中のアーティスト」（集計は `aggregate()` の streaks / oneHits。条件の数値は analyze.js の `STREAK_*` / `ONEHIT_*` / `SESSION_GAP_MS`）・「マイルストーン」（集計は `findMilestones()`、節目は `MILE_*`。順位とバーは CSS `.milestone-list` で隠す）・「連続リピート記録」（集計は `repeatRuns()`、絞り込み前の並びで途切れを判定してから絞り込む）・「一気に聴いたアルバム」（`albumRuns()`、`BINGE_MIN_TRACKS`）・「自分で選んで聴く曲」（trackMap の `self` / `startKnown`）・「年ごとの1位」（`renderYearTops()`、集計は aggregate() の yearTops）
- `js/yearly.js`: 「○年のまとめ」カード(期間がちょうど1年 かつ 絞り込みなし のときだけ表示)
- `js/compare.js`: 「期間の比較」（集計は analyze.js の `comparePeriods()`。期間 A・B は `state.compare` に持ち、上の「期間」とは別。絞り込み・しきい値は共通）
- `js/artwork.js`: ジャケ写取得(Spotify oEmbed)。**唯一の外部通信**
- `js/storage.js`: 「このブラウザに保存する」（IndexedDB）。前処理後のレコードを列ごとの型付き配列＋文字の一覧に詰めて保存（`pack()` / `unpack()`。年月などは `parser.js` の `timeFields()` で計算し直す）。形式を変えたら `FORMAT` を上げる
- `js/share.js`: 共有画像(Canvas。種類 summary/artists/tracks/bests × 形 portrait 1080×1920 / square 1080×1080。ダイアログの選択は `state.share`)
- `js/story.js`: 「ストーリーで見る」（`buildStory()` がスライドのデータを作り、`openStory()` が全画面ダイアログ `#story` で再生。1枚 `DURATION` 5秒・右タップ次／左前／長押し一時停止・← → スペース。色は共有画像と同じ固定の濃い色）
- `sample/sample.json`: 架空のダミーデータ(曲IDも架空なので oEmbed の CORS エラーがコンソールに出るのは正常)

## 守ること
- **プライバシー最優先**: 履歴データを外部に送らない。外部通信は artwork.js の「表示中の曲ID」だけ。localStorage/Cookie は使わない。保存は「このブラウザに保存する」にチェックしたときだけ IndexedDB に（最初はオフ・データだけで設定は保存しない・リセットで保存も消す）。絞り込み内容を URL に入れない
- 通信先や読み込み元を増やすときは CSP と README のプライバシー方針も一緒に直す(増やす前にユーザーに相談)
- 外部ライブラリは Chart.js 4.4.1(cdnjs + SRI)のみ。追加する場合は先に相談
- ビルド不要の HTML/CSS/ES Modules。ローカル確認は `npx serve .` などのサーバー経由(ダブルクリックでは動かない)
- デザインは Linear / Vercel 風のフラット: 白基調(`#fff` / `#fafafa` / `#f4f4f5`)、区切りは 1px の線 `#e4e4e7` と余白だけ。影・ピル型・大きな角丸・絵文字は使わない(アイコンは線画SVG)。数値は `tabular-nums`
- 「順位の移り変わり」の10本の線は `--series-1〜8`（dataviz の参照パレット）＋ 9・10本目は1・2色目の点線。色だけに頼らず点の形（●■▲◆▼）と表でも区別する（`charts.js` の `bumpStyle()`）
- 「聴く時間帯」と「聴いた日」のマスは同じ大きさ（CSS 変数 `--cell`：PC 14px / スマホ 11px）
- 「聴いた国・地域」「ポッドキャスト番組ランキング」「最近聴かなくなった曲」「季節の曲」はユーザーの希望で削除済み（国コードも読み込まない）
- 色: ボタンなどのアクセントは `#16a34a`(上の文字は必ず白)、グラフ・ヒートマップの楽曲は `#1db954`、明るい背景上の緑文字は `--accent-ink: #15803d`
- 実データ(`Streaming_History*.json`・`*.zip` など)は `.gitignore` 済み。絶対にコミットしない
- 機能を変えたら `README.md`(できること・ファイル構成・プライバシー方針)も更新する

## 進め方
- 返答・コードのコメントは日本語。ユーザーはWeb開発初心者なので、変更内容と確認方法をわかりやすく説明する
- 仕様があいまいな点は勝手に決めず、おすすめ案を添えて質問する
- 区切りごとに commit & push(メッセージは `spotilyze: 〜` の形式)
- 残っているアイデア（未着手）: CSV 書き出し（J）、Web Worker 化、ライトモードのグラフ用に濃い緑
