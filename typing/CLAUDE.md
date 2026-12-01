# タイピング練習

日本語(ローマ字)と英語のタイピング練習サイト。PC のキーボード前提(タッチだけの端末には案内を出す)。
公開: https://0x53me.github.io/web-apps/typing/

## 構成
- `index.html`: メニュー(`#home`)・スコアアタック(`#play`)・単語おとし(`#drop`)・苦手キー練習(`#weak`)・結果(`#result`)。`.screen` の hidden を切り替える
  - キーボード(`#keyboard`)と IME の注意(`#ime`)は1つだけで、表示する画面の `.slot` に移す
- `css/style.css`: ライト/ダーク対応(`prefers-color-scheme`)。色は `:root` の変数
- `js/romaji.js`: かな→ローマ字の判定。`Romaji.matcher(よみ)` / `Romaji.plain(英文)`
  - よみを「打つ単位」に分け、単位ごとに打ち方の候補を持つ(`BASE` 1文字 / `DIGRAPH` きゃ・ふぁ など。2文字は「1文字目+小さい字」の打ち方も自動で足す)
  - っ は次の音とくっつけて、子音を重ねる(kka・tchi)か xtu/ltu+次の音
  - ん は nn / xn。次の音が母音・y・n で始まらず、文の最後でもなければ n 1回でもOK
  - 打つたびに候補を絞り込み、画面のローマ字もその打ち方に合わせて変わる
  - `test(k)` は状態を変えずに「このキーを受け付けるか」だけ調べる
- `js/words.js`: お題 `WORDS.ja`([文, よみがな])/ `WORDS.en`(文字列)。単語おとし用の短い単語は `WORDS.jaWords` / `WORDS.enWords`。よみがなは「は」「を」など実際に打つかなで書く
- `js/engine.js`: 共通部品。`keyOf(e)`(IME 入力中は 'IME')・`makePrompt()`・`shuffle()`・`Stats`(正打・ミス・ミスしたキー)・`esc()`
- `js/keyboard.js`: 画面のキーボード。次のキーを指の色で光らせ、使う指の名前を出す(Shift は反対の手)。指の色は CSS の `--c0〜c4`(小指〜親指、左右同じ色)
- `js/sound.js`: 効果音(打鍵・ミス・お題クリア・時間切れ)
- `js/keylog.js`: キーごとの正打・ミス回数を `typing-keylog` に合計。`weakest(n)` はミス率順(合計10回以上のキーだけ)
- `js/modes/score.js`: スコアアタック(60秒、最初のキーでスタート)。最後まで遊んだときだけ KeyLog に足す
- `js/modes/drop.js`: 単語おとし。最初のキーで「その文字から打てる、いちばん下の単語」を選んで打ち切る。下に着くとライフ -1(3つ)。8個ごとにレベルアップ(`fallTime` / `spawnInterval`)。得点 = ローマ字の長さ × レベル
- `js/modes/weak.js`: 苦手キー練習(`#weak`)。`KeyLog.weakest` の上位5キー(お題に出てこないキー・スペースは除く。3つに満たなければ `DEFAULTS` の打ちにくいキーで埋める)を的にする。文+単語の全お題を「的キーの重み合計 ÷ √長さ」で並べ、上位36件から12問。時間制限なし。結果の数字 = 的キーの正確率(%)。結果のキー欄は `keysTitle` で見出しを変え、キー別の正確率を出す。お題とキーボード(`Keyboard.mark`)の的キーに赤い印
- 結果画面の「結果をシェア」は `../games/share.js` の `GameShare.share(text)`(読めないときはボタンを隠す)。ゲーム一覧(`../games/catalog.js`)に `path: '../typing/'` で載せている(BEST はスコアアタックの日英の高いほう)
- `js/main.js`: 画面切り替え・言語設定・ベスト記録・キー入力の振り分け。モードは `MODES` に1件足す(`start(lang, 終了時の関数)` / `onKey` / `abort` を持つオブジェクト。終了時に `{ lang, main, stats: [[名前, 値]], topMiss }` を渡すと結果画面が共通で出る)

## ルール
- HTML/CSS/バニラ JS のみ。普通の `<script>`(ES Modules にしない)= ダブルクリックで開いても動く
- 外部ライブラリなし・画像ファイルなし。効果音は Web Audio で生成
- localStorage のキーは `typing-` で始める(`typing-lang`、`typing-score-best-ja` / `-en`、`typing-drop-best-ja` / `-en`、`typing-weak-best-ja` / `-en`、`typing-keylog`、設定 `typing-kbd` / `typing-sound` は '0' でオフ)。読み書きは try/catch
- 主な処理に日本語のコメント
- お題を足したら、表示どおりのローマ字で最後まで打てるか確認する(Node で `Romaji.matcher(よみ)` に `rest()` を流し込むと確認できる)

## 動作確認のしかた
- headless Chrome の `--virtual-time-budget` + `--dump-dom` で、キーを `dispatchEvent` するテスト用スクリプトを足したコピーを開くと、時間を早送りして確認できる
- ただしこの方法だと requestAnimationFrame が1回しか動かないので、テスト用コピーでは `setTimeout(16ms)` に置き換える

## 進捗(ユーザーの OK を待ってから次へ)
- [x] 1. 土台:ローマ字判定・お題(日英 各50件)・スコアアタック・結果画面・ベスト記録
- [x] 2. キーボードガイド+効果音+キー別ミスの記録(メニューに苦手キー上位8つ・記録を消すボタン)
- [x] 3. 単語おとし(落ちてくる単語を打って消す、だんだん速く、ライフ制)
- [x] 4. 苦手キー練習(キー別ミス記録から、苦手キーが多いお題を優先)
- [x] 5. 仕上げ:結果シェア(`../games/share.js` の `GameShare.share(text)`)、ゲーム一覧からのリンク
