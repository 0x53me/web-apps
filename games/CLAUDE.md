# ゲーム集

ブラウザで遊べるシンプルなゲームを置くフォルダ。各ゲームはサブフォルダごとに独立している。

## 構成
- `index.html`: 全ゲームの一覧トップページ。タグで絞り込める(絞り込み中は `others/` 内のゲームも対象)
- `catalog.js`: 全ゲームのデータ(名前・説明・アイコン・タグ・section)と一覧の描画処理。**ゲームを追加したらここの `GAMES` に1行足す**
  - `section: 'main'` はトップに直接並ぶ、`'others'` は「その他ゲーム」の中に並ぶ
  - タグの表示順は `TAG_ORDER`。新しいタグを作ったらここにも足す。カードに出るのは先頭2つ
  - `thumb(c, w, h)`: サムネイルを Canvas に描く関数(320×240 座標)。画像ファイルは使わない
  - `best()`: カード右上の BEST 表示。各ゲームの localStorage のキーを読む(なければ null で非表示)
  - 一覧はスマホ2列 / タブレット3列 / PC4列のグリッド。タグは1行の横スクロールで、スクロールしても上部に残る
  - 選んだタグは URL の `?tag=` に入るので、絞り込んだ状態でリンクを共有できる
- `list.css`: 一覧ページ共通のスタイル
- 新しいゲームは `games/<ゲーム名>/` として追加し、本体はフォルダ直下の `index.html` に置く
- 各ゲームには一覧へ戻るリンク(`../`)を付け、スマホのタッチ操作でも遊べるようにする
- `share.js`: 結果シェアの共通スクリプト。ゲーム終了時に結果テキスト+ページURLを共有(Web Share API、使えなければクリップボードにコピー)
  - オーバーレイ型(orbit-dash など): GAME OVER 画面のボタンから `GameShare.share(text)` を呼ぶ
  - それ以外: 終了時に `GameShare.show(text)` で画面下にボタンを出し、リスタート時に `GameShare.hide()`
  - 新しいゲームにも付ける。読み込みは `<script src="../share.js">`(others 配下は `../../share.js`)

## 収録ゲーム
- `orbit-dash/`: Orbit Dash(タップで回転方向を反転)
- `color-gate/`: Color Gate(タップで色を切り替えてゲートを通過)
- `tsumiage/`: ツミアゲ(タップでブロックを落として積み上げる)
- `kart-race/`: ターボサーキット(3Dカートレース。Three.js とオンライン対戦用の PeerJS を CDN から使う例外。詳細と進捗は `kart-race/CLAUDE.md`)
- `purun-run/`: プルン・ラン(横スクロールアクション。js/ に分割。進捗は `purun-run/CLAUDE.md`)
- `rope-swing/`: スイングロープ(長押しでリングにロープを掛けて振り子で飛び移る。1ファイル完結、WebAudio の簡単な効果音付き)
- `others/`: その他ゲーム(一覧ページ `others/index.html` から開く。定番ゲームはここに置き、`catalog.js` に `section: 'others'` で足す)
  - `others/snake/`: スネークゲーム
  - `others/tetris/`: テトリス風ゲーム
  - `others/breakout/`: ブロック崩し
  - `others/game2048/`: 2048
  - `others/minesweeper/`: マインスイーパー

## 共通ルール
- 返答・コメントは日本語
- 外部ライブラリは追加しない(必要なら先に相談)
- HTML/CSS/JS のみ、ビルド不要でブラウザで開けば動く形にする
- ゲームごとの個別ルールは、そのフォルダ内の `CLAUDE.md` に書く
