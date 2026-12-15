<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="112" height="112" alt="Diver のアイコン">
</p>

<h1 align="center">Diver</h1>

<p align="center">
  イラストレーターとデザイナーのための、手元で動く画像ライブラリ。<br>
  画像は自分のフォルダに、普通のファイルのまま置かれます。
</p>

<p align="center">
  <a href="https://github.com/khrtz/diver/releases/latest"><b>ダウンロード</b></a> ·
  <a href="https://khrtz.github.io/diver/">Web サイト</a> ·
  <a href="README.md">English</a>
</p>

![Diver のライブラリ画面](docs/screenshots/library.webp)

Diver は参考画像を集めるためのデスクトップアプリです。X や pixiv の URL を貼る、エクスプローラーからドロップする、画面を切り取る。どの方法でも、画像は選んだフォルダに普通のファイルとして保存されます。その上で、フォルダ、コレクション、タグ、重複検出、自動タグ、意味での検索が使えます。処理はすべて自分の PC の中で行います。

Tauri 2、Rust、React 製。Windows 10 / 11 (x64) 対応。

## 機能

| 機能 | 内容 |
|---|---|
| **URL 取り込み** | X や pixiv の URL を貼ると、投稿や連作の画像と動画をまとめて保存。作者、タイトル、元 URL も残ります。クリップボード監視を使えば、URL をコピーした時点で取り込みを提案します。 |
| **普通のファイル** | 画像はライブラリフォルダの `images/` に普通のファイルとして保存。エクスプローラーや Photoshop でそのまま開け、バックアップも自由。Diver を消しても残ります。 |
| **フォルダ、コレクション、タグ** | フォルダは置き場所、コレクションは文脈。同じ画像を複数のコレクションに入れられます。どちらも入れ子にできます。タグは手でもタガーでも付けられます。 |
| **重複検出** | 知覚ハッシュ (pHash) で、ほぼ同じ画像をまとめます。リサイズ違い、JPEG の再保存、刷りの違いも拾います。1 枚残して残りを消せます。 |
| **自動タグ** | [WD ViT Tagger v3](https://huggingface.co/SmilingWolf/wd-vit-tagger-v3) が、キャラクター、服装、構図、画風のタグをローカルで付けます。 |
| **意味で探す** | CLIP で「雪の積もった橋」のような文から画像を探せます。多言語モデルなので日本語でも英語でも通じます。 |
| **ボード** | 参考画像をメモ、矢印、フレームと一緒に並べる無限キャンバス。フォルダとは別に考える場所です。 |
| **表示** | マソンリー、正方形グリッド、リスト、タイムライン、フォルダエクスプローラー。同じ投稿の連作は 1 枚にまとめて表示できます。 |
| **スクリーンショット** | Windows の切り取り & スケッチを起動し、撮った画像をそのままライブラリへ。 |
| **複数ライブラリ** | 案件ごとに別のライブラリを、それぞれ別のフォルダに。Google Drive や OneDrive の中に置いたライブラリは同期中として表示します。 |
| **キーボード操作** | `j` `k` `h` `l` か矢印で移動、`Space` でプレビュー、`f` でお気に入り、`m` で移動、`/` で検索、`Ctrl+K` でコマンドパレット、`?` でショートカット一覧。 |
| **ブラウザ拡張** | Chrome、Edge、Brave 用の *Diver Saver* で、どのページの画像もドラッグして Diver に保存できます。 |

<table>
  <tr>
    <td><img src="docs/screenshots/board.webp" alt="参考画像を並べたボード"></td>
    <td><img src="docs/screenshots/duplicates.webp" alt="同じ絵の 3 枚をまとめた重複の画面"></td>
  </tr>
  <tr>
    <td align="center">ボード</td>
    <td align="center">重複検出</td>
  </tr>
</table>

## インストール

1. [Releases](https://github.com/khrtz/diver/releases/latest) から最新の `.msi` か `-setup.exe` をダウンロード。
2. インストーラーを実行して **Diver** を起動。
3. ライブラリにするフォルダを選ぶ。中に `images/` と `thumbs/` が作られます。

AI の機能は任意です。自動タグや意味での検索を使うときに、**設定** の「AI 自動タグ付け」と CLIP の欄からモデルをダウンロードします。それまでは何もダウンロードしません。

## ソースからビルド

必要なもの:

- Windows 10 / 11 と [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/)（Windows 11 は標準で入っています）
- [Node.js](https://nodejs.org/) 20.19 以上
- [Rust](https://rustup.rs/) stable（MSVC ツールチェーン）と [Visual Studio C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)

```powershell
git clone https://github.com/khrtz/diver.git
cd diver
npm ci
npm run tauri dev      # ホットリロードで起動
npm run tauri build    # インストーラーは src-tauri/target/release/bundle/ に
```

### ブラウザ拡張

```powershell
cd extension
npm ci
npm run build          # 展開済みの拡張が extension/dist に
```

デベロッパーモードを有効にした `chrome://extensions` から `extension/dist` を読み込み、アプリとつなぐネイティブメッセージングホストを登録します。手順は [extension/native-messaging/README.md](extension/native-messaging/README.md) にあります。

### Web サイト

[`web/`](web/) は Astro 製で、[`.github/workflows/pages.yml`](.github/workflows/pages.yml) が GitHub Pages に公開します。日本語、英語、簡体字中国語、韓国語に対応しています。

```powershell
cd web
npm ci
npm run dev            # http://localhost:4321/diver/
```

### リリース

`v0.1.0` のようなタグを push すると [`.github/workflows/release.yml`](.github/workflows/release.yml) が Windows のインストーラーを作り、下書きのリリースに添付します。

## データの置き場所

| もの | 場所 |
|---|---|
| 画像とサムネイル | 選んだライブラリフォルダの `images/`、`thumbs/` |
| データベースと設定 | `%APPDATA%\com.imagebox.app\` |
| AI モデルと ONNX Runtime | `%APPDATA%\com.imagebox.app\models\`、`runtime\` |

アカウントはなく、利用状況も送りません。ネットワークを使うのは、URL から取り込むときと AI モデルをダウンロードするときだけです。

## AI モデル

モデルは使うときに配布元から取得します。このリポジトリには含みません。

| モデル | 用途 | ライセンス |
|---|---|---|
| [SmilingWolf/wd-vit-tagger-v3](https://huggingface.co/SmilingWolf/wd-vit-tagger-v3) | 自動タグ | Apache-2.0 |
| [Xenova/clip-vit-base-patch32](https://huggingface.co/Xenova/clip-vit-base-patch32) | 検索用の画像の埋め込み | MIT |
| [sentence-transformers/clip-ViT-B-32-multilingual-v1](https://huggingface.co/sentence-transformers/clip-ViT-B-32-multilingual-v1) | 検索用の文の埋め込み | Apache-2.0 |
| [ONNX Runtime 1.31.1](https://github.com/microsoft/onnxruntime) | モデルの実行 | MIT |
| [clip-multilingual-ort](https://github.com/khrtz/clip-multilingual-ort) | 推論、前処理、pHash | MIT |

## 構成

```
src/                 React のフロントエンド
src-tauri/           Rust のバックエンド（取り込み、DB、サムネイル、pHash、AI）
extension/           ブラウザ拡張 Diver Saver
native-host/         ネイティブメッセージングホストのひな形
web/                 Web サイト（Astro、GitHub Pages）
docs/screenshots/    README の画像
```

## クレジット

画面写真と Web サイトに写っている作品は、[シカゴ美術館](https://www.artic.edu/open-access/open-access-images)のパブリックドメイン作品 (CC0) です。一覧は [docs/screenshots/CREDITS.md](docs/screenshots/CREDITS.md) にあります。

## ライセンス

[MIT](LICENSE)
