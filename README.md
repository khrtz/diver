<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="112" height="112" alt="Diver icon">
</p>

<h1 align="center">Diver</h1>

<p align="center">
  A local image library for illustrators and designers.<br>
  Your images stay as plain files in your own folders.
</p>

<p align="center">
  <a href="https://github.com/khrtz/diver/releases/latest"><b>Download</b></a> ·
  <a href="https://khrtz.github.io/diver/en/">Website</a> ·
  <a href="README.ja.md">日本語</a>
</p>

![Diver library view](docs/screenshots/library.webp)

Diver is a desktop app for collecting reference images. Paste an X or pixiv URL, drop files from Explorer, or snip the screen, and Diver keeps every image as a normal file in the folder you choose. Folders, collections, tags, duplicate detection, auto tagging and semantic search sit on top of that, all running on your PC.

Built with Tauri 2, Rust and React. Windows 10 / 11 (x64).

## Features

| Feature | Details |
|---|---|
| **URL import** | Paste an X or pixiv URL and Diver saves every image and video in the post or series, with author, title and source URL. The clipboard watcher can offer to import a URL the moment you copy it. |
| **Plain files** | Images are written as normal files under `images/` in your library folder. Open them in Explorer or Photoshop and back them up however you like. They stay if you uninstall Diver. |
| **Folders, collections, tags** | Folders are where a file lives; collections are context, so one image can be in many. Both nest. Tags can be added by hand or by the tagger. |
| **Duplicate detection** | Perceptual hashes (pHash) group near-identical images: resized copies, re-encoded JPEGs, different impressions of the same print. Keep one, remove the rest. |
| **Auto tagging** | [WD ViT Tagger v3](https://huggingface.co/SmilingWolf/wd-vit-tagger-v3) adds character, clothing, composition and style tags to illustrations, locally. |
| **Semantic search** | CLIP finds images from a sentence such as “a bridge covered in snow”. The multilingual text model understands Japanese and English. |
| **Boards** | An infinite canvas to lay out references next to notes, arrows and frames, separate from your folders. |
| **Views** | Masonry, square grid, list, timeline and a folder explorer. Images from the same post can be grouped into one tile. |
| **Screenshots** | Starts the Windows Snipping Tool and imports the capture straight into the library. |
| **Multiple libraries** | Keep separate libraries per project, each in its own folder. Libraries inside Google Drive or OneDrive are shown as synced. |
| **Keyboard first** | `j` `k` `h` `l` or arrows to move, `Space` to preview, `f` to favorite, `m` to move, `/` to search, `Ctrl+K` for the command palette, `?` for all shortcuts. |
| **Browser extension** | *Diver Saver* for Chrome, Edge and Brave saves images you drag on any page into Diver. |

<table>
  <tr>
    <td><img src="docs/screenshots/board.webp" alt="A board with reference images laid out on a canvas"></td>
    <td><img src="docs/screenshots/duplicates.webp" alt="Duplicate view grouping three prints of the same image"></td>
  </tr>
  <tr>
    <td align="center">Boards</td>
    <td align="center">Duplicate detection</td>
  </tr>
</table>

## Install

1. Download the latest `.msi` or `-setup.exe` from [Releases](https://github.com/khrtz/diver/releases/latest).
2. Run the installer and start **Diver**.
3. Choose a folder for your library. Diver creates `images/` and `thumbs/` inside it.

The AI features are optional. When you want auto tagging or semantic search, open **Settings** and download the models from the AI tagging and CLIP sections. Nothing is downloaded before that.

## Build from source

Requirements:

- Windows 10 / 11 with [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) (included in Windows 11)
- [Node.js](https://nodejs.org/) 20.19 or newer
- [Rust](https://rustup.rs/) stable with the MSVC toolchain, and the [Visual Studio C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)

```powershell
git clone https://github.com/khrtz/diver.git
cd diver
npm ci
npm run tauri dev      # run with hot reload
npm run tauri build    # installers in src-tauri/target/release/bundle/
```

### Browser extension

```powershell
cd extension
npm ci
npm run build          # unpacked extension in extension/dist
```

Load `extension/dist` from `chrome://extensions` with Developer mode on, then register the native messaging host so the extension can reach the app. See [extension/native-messaging/README.md](extension/native-messaging/README.md).

### Website

The site in [`web/`](web/) is built with Astro and published to GitHub Pages by [`.github/workflows/pages.yml`](.github/workflows/pages.yml). It comes in Japanese, English, Simplified Chinese and Korean.

```powershell
cd web
npm ci
npm run dev            # http://localhost:4321/diver/
```

### Releases

Pushing a tag such as `v0.1.0` runs [`.github/workflows/release.yml`](.github/workflows/release.yml), which builds the Windows installers and attaches them to a draft release.

## Where data lives

| What | Where |
|---|---|
| Images and thumbnails | The library folder you chose: `images/`, `thumbs/` |
| Database and settings | `%APPDATA%\com.imagebox.app\` |
| AI models and ONNX Runtime | `%APPDATA%\com.imagebox.app\models\`, `runtime\` |

Diver has no account and sends no usage data. It uses the network only when you import from a URL or download the AI models.

## AI models

Models are downloaded on demand from their original sources and are not part of this repository.

| Model | Used for | License |
|---|---|---|
| [SmilingWolf/wd-vit-tagger-v3](https://huggingface.co/SmilingWolf/wd-vit-tagger-v3) | Auto tagging | Apache-2.0 |
| [Xenova/clip-vit-base-patch32](https://huggingface.co/Xenova/clip-vit-base-patch32) | Image embeddings for search | MIT |
| [sentence-transformers/clip-ViT-B-32-multilingual-v1](https://huggingface.co/sentence-transformers/clip-ViT-B-32-multilingual-v1) | Text embeddings for search | Apache-2.0 |
| [ONNX Runtime 1.31.1](https://github.com/microsoft/onnxruntime) | Running the models | MIT |
| [clip-multilingual-ort](https://github.com/khrtz/clip-multilingual-ort) | Inference, preprocessing and pHash | MIT |

## Project layout

```
src/                 React front end
src-tauri/           Rust back end: import, database, thumbnails, pHash, AI
extension/           Diver Saver browser extension
native-host/         Native messaging host manifest template
web/                 Website (Astro, GitHub Pages)
docs/screenshots/    Images used in this README
```

## Credits

The artworks in the screenshots and on the website are public domain works from the [Art Institute of Chicago](https://www.artic.edu/open-access/open-access-images), released under CC0. See [docs/screenshots/CREDITS.md](docs/screenshots/CREDITS.md).

## License

[MIT](LICENSE)
