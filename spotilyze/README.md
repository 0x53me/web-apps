# Spotilyze

Spotify の「拡張ストリーミング履歴」（Extended Streaming History）の JSON を読み込み、
再生傾向を**ブラウザ内だけで**分析・可視化する静的Webアプリです。

> 開発中（段階2 / 6）。使い方・公開手順・プライバシー方針は最終段階で追記します。

## ローカルで動かす

ES Modules と `fetch` を使うため、`index.html` をダブルクリックで開くのではなく、ローカルサーバー経由で開きます。

```sh
cd spotilyze
npx serve .            # または: python -m http.server 8000
```
