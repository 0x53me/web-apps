# Spotilyze

Spotify の「拡張ストリーミング履歴」（Extended Streaming History）の JSON を読み込み、
自分の再生傾向を**ブラウザの中だけで**分析・可視化する静的Webアプリです。

**公開URL：** https://0x53me.github.io/web-apps/spotilyze/

> Spotilyze は Spotify とは無関係の非公式ツールです。

---

## できること

| 分析 | 内容 |
|---|---|
| サマリー | 総再生時間・総再生回数・ユニーク曲数・アーティスト数・データ期間 |
| ランキング | トップアーティスト / 曲 / アルバム（回数順・時間順、10〜100件）。アーティスト名・曲名を押すとその内容で絞り込み |
| 推移 | 月別・年別の再生時間（楽曲・ポッドキャスト・動画の積み上げ） |
| 習慣 | 曜日 × 時間帯（開始時刻・日本時間）のヒートマップ |
| 聴き方のクセ | スキップ率・シャッフル率・再生が終わった理由・プラットフォーム |
| ポッドキャスト | 番組別の再生時間ランキング（データがある場合のみ） |
| 期間フィルター | 年の選択 or 開始日〜終了日。すべてのグラフに反映 |
| アーティスト・曲の絞り込み | アーティスト1組 or 曲1曲を選ぶと、ダッシュボード全体がその内容だけに（順位・割合・初めて聴いた日も表示。曲は Spotify で開くリンク付き） |
| ジャケ写（任意） | スイッチを ON にしたときだけ、ランキングにジャケ写を表示（下記プライバシー方針を参照） |
| 画像で共有 | 総再生時間・トップ5曲・トップ5アーティスト・よく聴く時間帯をまとめた 1080×1920 の画像を作成し、保存 or 共有メニューで送る |

「1再生」とみなす最低再生時間（初期値30秒）は画面で変更できます。

## 使い方

1. 公開URLを開く
2. Spotify からダウンロードした `Streaming_History_*.json` を**まとめて**ドラッグ＆ドロップ（または「ファイルを選択」で複数選択）
3. ダッシュボードが表示されます。上部のバーで期間やしきい値を変更できます（スマホでは「条件を変更」で開閉）

データが手元にない場合は「サンプルデータで試す」で架空のデータを表示できます。

## データの取得方法

1. ブラウザで Spotify のアカウントページを開き、**プライバシー設定**（Privacy settings）へ進む
2. 「データをダウンロード」で **拡張ストリーミング履歴**（Extended streaming history）にチェックを入れて申請
3. 届いた確認メールのリンクを開いて申請を確定する
4. 準備ができるとメールが届く（**最大30日ほど**かかる）。ZIP をダウンロードして展開する
5. 中の `Streaming_History_Audio_～.json`（と `Streaming_History_Video_～.json`）を読み込む

## プライバシー方針

- **履歴データはブラウザの外に送信されません。** ファイルはブラウザの File API で読み込み、集計もすべてお使いの端末上で行います。サーバーへのアップロード処理はありません（GitHub Pages は静的ファイルを配信するだけです）。
- **通信先を技術的にも制限しています。** `index.html` の Content-Security-Policy で、通信できる相手を自分自身と `open.spotify.com`（下記のジャケ写機能用）だけに限定しています。仮にコードに誤りがあっても、それ以外への送信はブラウザがブロックします。
- **ジャケ写機能（任意・初期状態 OFF）について**
  - 「ジャケ写を表示」を ON にしたときだけ、Spotify の公開API（oEmbed）に**画面に表示中の曲・エピソードの ID** を問い合わせて画像を取得します。ON にする前に確認ダイアログで説明が表示されます。
  - 送るのは ID だけで、再生日時・再生回数・ほかの履歴・個人情報は送りません。ただし Spotify には「その曲の画像を見ようとした」ことが伝わります。
  - Cookie と参照元（Referer）は送りません。ログインも不要です。
  - 設定は保存されず、ページを開き直すと OFF に戻ります。OFF のままなら外部への通信は一切ありません。
  - アーティストの写真は履歴データに ID が無いため取得できず、そのアーティストでいちばん聴いた曲のジャケ写で代用しています。
- **個人情報は読み込み直後に破棄します。** `username` / `ip_addr_decrypted` / `user_agent_decrypted` などは集計用のデータにコピーせず、元データごとメモリから解放されます。
- **共有画像はブラウザの中で作ります。** 画像の作成に外部サービスは使いません。保存・共有はボタンを押したときだけ行われ、共有先（LINE や X など）はあなたが選びます。
- **保存しません。** localStorage や Cookie にも何も保存しません。ページを閉じる（再読み込みする）とデータは消えます。
- **アナリティクス・トラッキングはありません。**
- 外部から読み込むのはグラフ描画ライブラリ Chart.js（cdnjs）のみで、改ざん検知のため SRI（`integrity` 属性）でファイルの内容を固定しています。
- 曲で絞り込んだときの「Spotify で開く」リンク（open.spotify.com）は、クリックしたときだけ Spotify のページが開きます。

## ローカルで動かす

ES Modules と `fetch` を使うため、`index.html` をダブルクリックで開くのではなく、ローカルサーバー経由で開きます。

```sh
cd spotilyze
npx serve .                 # → http://localhost:3000
# または
python -m http.server 8000  # → http://localhost:8000
```

VS Code の Live Server でも動きます（自動リロード用スクリプトが CSP でブロックされ、コンソールにエラーが1件出ますが動作には影響ありません）。

## GitHub Pages での公開手順

ビルドは不要で、ファイルを push するだけで公開できます。

### A. 現在の構成（`web-apps` リポジトリのサブフォルダ）

`web-apps` リポジトリは GitHub Pages が設定済みのため、`spotilyze/` フォルダを main ブランチに push すれば数分で反映されます。

```sh
git add spotilyze
git commit -m "spotilyze: 更新"
git push origin main
```

→ `https://<ユーザー名>.github.io/web-apps/spotilyze/` で公開されます。
反映状況はリポジトリの **Actions** タブ（pages build and deployment）で確認できます。

### B. 単独のリポジトリとして公開する場合

1. GitHub で新しいリポジトリ（例：`spotilyze`）を **Public** で作成
2. このフォルダの中身をリポジトリの**ルート**に置いて push する
   ```sh
   cd spotilyze
   git init
   git add .
   git commit -m "first commit"
   git branch -M main
   git remote add origin https://github.com/<ユーザー名>/spotilyze.git
   git push -u origin main
   ```
3. リポジトリの **Settings → Pages** を開く
4. **Build and deployment → Source** を **Deploy from a branch** にする
5. **Branch** を **main**、フォルダを **/ (root)** にして **Save**
6. 1〜2分後、同じ画面の上部に表示される `https://<ユーザー名>.github.io/spotilyze/` で公開される

パスはすべて相対パスで書いているので、A・B どちらの置き方でもコードの変更は不要です。

### 実データをコミットしないために

`.gitignore` で `Streaming_History*.json`・`my_spotify_data*/`・`*.zip` などを除外しています。
動作確認で実データをこのフォルダに置いても、誤ってコミットされません。
（`git status` に表示されないことを確認してから push してください）

## ファイル構成

```
spotilyze/
├─ index.html          画面の骨組み（案内画面 + ダッシュボード）・CSP
├─ css/style.css       見た目（ライト/ダーク、スマホ基準＋PC用の調整）
├─ js/
│  ├─ main.js          UI・イベント・全体の流れ（状態はここにだけ持つ）
│  ├─ parser.js        ファイル読み込み・形式チェック・前処理・個人情報の破棄
│  ├─ analyze.js       集計（DOM に触らない純粋な計算）
│  ├─ charts.js        描画（サマリー・ランキング・Chart.js・ヒートマップ）
│  ├─ artwork.js       ジャケ写の取得（唯一の外部通信。ON のときだけ動く）
│  └─ share.js         共有用まとめ画像の描画（Canvas）
├─ sample/sample.json  動作確認用のダミーデータ（架空・640件）
├─ .gitignore
└─ README.md
```

### データの流れ

```
ファイル ─→ parser.js ─→ records[]（前処理済み・一度だけ作る）
                              │  期間・しきい値が変わったときだけ
                              ▼
                        analyze.js aggregate()  … 1回のループで全指標を集計
                              │
                              ▼
                        result ─→ charts.js（表示の切り替えは result を使い回す）
```

## 集計のルール

| 項目 | ルール |
|---|---|
| 日時 | `ts`（UTC・再生終了時刻）を日本時間に変換。日付・期間は終了時刻、ヒートマップは開始時刻（`ts − ms_played`）で集計 |
| 種別 | ファイル名に `Video` → 動画 / `spotify_track_uri` あり → 楽曲 / `spotify_episode_uri` あり → ポッドキャスト / それ以外（オーディオブック等）は集計対象外 |
| 再生回数 | `ms_played` がしきい値（初期30秒）以上のものだけ数える |
| 再生時間 | しきい値に関係なくすべて合算する |
| ユニーク曲数 | `spotify_track_uri` で区別。しきい値以上で1回以上再生した曲 |
| スキップ | `skipped === true` または `reason_end === "fwdbtn"`（楽曲のみ） |
| シャッフル率 | `shuffle` の記録がある再生のうち `true` の割合（楽曲のみ） |
| 重複 | 終了時刻・再生時間・URI が同じレコードは1件として扱う（同じファイルを2回入れても二重に数えない） |

## 使用ライブラリ

- [Chart.js](https://www.chartjs.org/) 4.4.1（MIT License）— cdnjs から読み込み
