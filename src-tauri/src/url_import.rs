use anyhow::{anyhow, Result};
use scraper::{Html, Selector};
use url::Url;

use crate::import::{self, ImportResult};
use crate::reporter::Reporter;
use crate::state::AppState;

pub struct FetchedAsset {
    pub bytes: Vec<u8>,
    pub source_url: String,
    pub site: String,
    pub title: Option<String>,
    pub author: Option<String>,
    pub filename: Option<String>,
}

pub async fn ingest_url(
    state: &AppState,
    rep: &Reporter,
    library_id: i64,
    url: &str,
) -> Result<Vec<ImportResult>> {
    let parsed = Url::parse(url).map_err(|e| anyhow!("invalid url: {e}"))?;
    let host = parsed.host_str().unwrap_or("").to_lowercase();

    rep.info(format!("URL を解析: {}", url));

    let assets = if is_pixiv(&host) {
        rep.info("Pixiv の作品ページとして処理");
        fetch_pixiv(state, rep, &parsed).await?
    } else if is_x(&host) {
        rep.info("X (Twitter) のツイートとして処理");
        fetch_x(state, rep, &parsed).await?
    } else if looks_like_image_url(&parsed) {
        rep.info("直リンクのメディアとして取得");
        vec![fetch_direct(state, &parsed).await?]
    } else {
        rep.info("一般 Web ページ → og:image を解析");
        fetch_og_image(state, &parsed).await?
    };

    if assets.is_empty() {
        rep.warn("画像が見つかりませんでした");
    } else {
        rep.info(format!("{} 件のメディアを発見", assets.len()));
        rep.progress(0, Some(assets.len()));
    }

    let mut results = Vec::new();
    for (i, a) in assets.into_iter().enumerate() {
        let label = a
            .filename
            .as_deref()
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("{}", i + 1));
        rep.info(format!("保存中: {} ({} bytes)", label, a.bytes.len()));
        let r = import::ingest_bytes(
            state,
            library_id,
            &a.bytes,
            a.filename.as_deref(),
            Some(&a.source_url),
            Some(&a.site),
            a.title.as_deref(),
            a.author.as_deref(),
        )?;
        if r.deduped {
            rep.info(format!("既に存在（スキップ）: {}", label));
        } else {
            rep.info(format!("追加完了 #{}: {}", r.item_id, label));
        }
        results.push(r);
        rep.progress(i + 1, None);
    }
    Ok(results)
}

fn is_pixiv(host: &str) -> bool {
    host == "www.pixiv.net" || host == "pixiv.net" || host.ends_with(".pximg.net")
}

fn is_x(host: &str) -> bool {
    matches!(host, "x.com" | "twitter.com" | "www.x.com" | "www.twitter.com" | "mobile.twitter.com")
}

/// Largest image or video taken from the web. Bodies are held in memory,
/// so an endless or huge response must not be read to the end.
pub(crate) const MAX_REMOTE_BYTES: u64 = 500 * 1024 * 1024;

pub(crate) async fn read_body_limited(resp: reqwest::Response) -> Result<Vec<u8>> {
    if resp.content_length().map(|n| n > MAX_REMOTE_BYTES).unwrap_or(false) {
        return Err(anyhow::anyhow!("file is larger than {} MB", MAX_REMOTE_BYTES / 1024 / 1024));
    }
    use futures_util::StreamExt;
    let mut out = Vec::new();
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk?;
        if out.len() as u64 + chunk.len() as u64 > MAX_REMOTE_BYTES {
            return Err(anyhow::anyhow!("file is larger than {} MB", MAX_REMOTE_BYTES / 1024 / 1024));
        }
        out.extend_from_slice(&chunk);
    }
    Ok(out)
}

fn looks_like_image_url(u: &Url) -> bool {
    let path = u.path().to_lowercase();
    [".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".bmp", ".mp4", ".webm", ".mov"]
        .iter()
        .any(|ext| path.ends_with(ext))
}

async fn fetch_direct(state: &AppState, u: &Url) -> Result<FetchedAsset> {
    let resp = state.http.get(u.as_str()).send().await?;
    let resp = resp.error_for_status()?;
    let bytes = read_body_limited(resp).await?;
    let filename = u
        .path_segments()
        .and_then(|mut s| s.next_back())
        .map(|s| s.to_string());
    Ok(FetchedAsset {
        bytes,
        source_url: u.to_string(),
        site: "web".to_string(),
        title: None,
        author: None,
        filename,
    })
}

async fn fetch_html(state: &AppState, u: &Url) -> Result<String> {
    let resp = state.http.get(u.as_str()).send().await?;
    let resp = resp.error_for_status()?;
    Ok(resp.text().await?)
}

fn meta_content(doc: &Html, prop: &str) -> Option<String> {
    let sel = Selector::parse(&format!(r#"meta[property="{prop}"], meta[name="{prop}"]"#)).ok()?;
    doc.select(&sel)
        .filter_map(|el| el.value().attr("content").map(|s| s.to_string()))
        .next()
}

async fn fetch_og_image(state: &AppState, u: &Url) -> Result<Vec<FetchedAsset>> {
    let html = fetch_html(state, u).await?;
    // Scope the Html doc so its non-Send Rc internals are dropped before await.
    let (og_img, title, author, fallback_imgs) = {
        let doc = Html::parse_document(&html);
        let og = meta_content(&doc, "og:image")
            .or_else(|| meta_content(&doc, "twitter:image"))
            .or_else(|| meta_content(&doc, "twitter:image:src"));
        let title = meta_content(&doc, "og:title").or_else(|| meta_content(&doc, "twitter:title"));
        let author = meta_content(&doc, "author");
        // Fallback: harvest every <img src> on the page. Useful for sites
        // that don't bother with og:image (image hosts, gallery readers,
        // forum threads). We filter out icons/sprites/data: URIs and keep
        // only realistic content images.
        let imgs = if og.is_none() {
            scrape_content_images(&doc)
        } else {
            Vec::new()
        };
        (og, title, author, imgs)
    };

    if let Some(img_url) = og_img {
        let img_abs = u.join(&img_url)?;
        let mut a = fetch_direct(state, &img_abs).await?;
        a.source_url = u.to_string();
        a.site = "web".to_string();
        a.title = title.clone();
        a.author = author.clone();
        return Ok(vec![a]);
    }

    if !fallback_imgs.is_empty() {
        let mut out: Vec<FetchedAsset> = Vec::new();
        // Cap to avoid pulling 500 images from a forum page accidentally.
        for src in fallback_imgs.into_iter().take(20) {
            let abs = match u.join(&src) {
                Ok(v) => v,
                Err(_) => continue,
            };
            match fetch_direct(state, &abs).await {
                Ok(mut a) => {
                    a.source_url = u.to_string();
                    a.site = "web".to_string();
                    a.title = title.clone();
                    a.author = author.clone();
                    out.push(a);
                }
                Err(_) => continue,
            }
        }
        if !out.is_empty() {
            return Ok(out);
        }
    }

    // Helpful nudge for known JS-rendered readers — their static HTML has
    // no image refs at all so the user sees this generic error instead of
    // wondering what we tried.
    let host = u.host_str().unwrap_or("").to_lowercase();
    if host.ends_with("hitomi.la") {
        return Err(anyhow!(
            "hitomi.la reader は JavaScript で画像を読み込むため、静的取得不可。ギャラリーページや画像ホストの直リンクを試してください。"
        ));
    }
    Err(anyhow!("no og:image found and no usable <img> fallback"))
}

/**
 * Harvests realistic content-image URLs from a page. Skips data URIs, 1×1
 * pixels, sprite/icon names, and anything obviously a UI chrome asset.
 * Order is preserved (page DOM order) so the first hit is usually the
 * largest hero image on the page.
 */
fn scrape_content_images(doc: &Html) -> Vec<String> {
    let img_sel = Selector::parse("img").unwrap();
    let mut out: Vec<String> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for el in doc.select(&img_sel) {
        // Prefer the largest variant if srcset is present.
        let from_srcset = el.value().attr("srcset").and_then(largest_srcset);
        let raw = from_srcset
            .or_else(|| el.value().attr("src").map(|s| s.to_string()))
            .or_else(|| el.value().attr("data-src").map(|s| s.to_string()))
            .or_else(|| el.value().attr("data-original").map(|s| s.to_string()));
        let Some(raw) = raw else { continue };
        let raw = raw.trim().to_string();
        if raw.is_empty() || raw.starts_with("data:") {
            continue;
        }
        let lower = raw.to_lowercase();
        // Reject obvious UI chrome.
        if [
            "/icon", "/icons", "/sprite", "/logo", "/avatar", "/emoji",
            "1x1.", "blank.", "spacer.", "pixel.gif",
        ]
        .iter()
        .any(|n| lower.contains(n))
        {
            continue;
        }
        // Reject tiny declared sizes when present (likely tracking pixels).
        let w = el.value().attr("width").and_then(|s| s.parse::<u32>().ok());
        let h = el.value().attr("height").and_then(|s| s.parse::<u32>().ok());
        if let (Some(w), Some(h)) = (w, h) {
            if w < 64 || h < 64 {
                continue;
            }
        }
        if seen.insert(raw.clone()) {
            out.push(raw);
        }
    }
    out
}

/// Pick the largest entry from an `srcset` attribute (`url 1x, url2 2x`).
fn largest_srcset(s: &str) -> Option<String> {
    let mut best: Option<(f64, String)> = None;
    for piece in s.split(',') {
        let p = piece.trim();
        if p.is_empty() {
            continue;
        }
        let mut it = p.split_whitespace();
        let url = it.next()?.to_string();
        let descriptor = it.next().unwrap_or("1x");
        let weight = if let Some(stripped) = descriptor.strip_suffix('w') {
            stripped.parse::<f64>().unwrap_or(0.0)
        } else if let Some(stripped) = descriptor.strip_suffix('x') {
            stripped.parse::<f64>().unwrap_or(1.0) * 1000.0
        } else {
            1.0
        };
        if best.as_ref().map(|b| weight > b.0).unwrap_or(true) {
            best = Some((weight, url));
        }
    }
    best.map(|(_, u)| u)
}

// X (Twitter): public-only best-effort.
// Strategy: use the publish.twitter.com oEmbed endpoint, then try to read meta tags
// from the original tweet URL. For media, fall back to og:image / twitter:image.
async fn fetch_x(state: &AppState, rep: &Reporter, u: &Url) -> Result<Vec<FetchedAsset>> {
    let mut url = u.clone();
    if matches!(
        url.host_str(),
        Some("twitter.com") | Some("www.twitter.com") | Some("mobile.twitter.com")
    ) {
        url.set_host(Some("x.com")).ok();
    }
    let tweet_id = extract_tweet_id(&url);

    if let Some(id) = tweet_id.as_deref() {
        rep.info(format!("ツイート ID: {}", id));
        match fetch_x_syndication(state, id, &url).await {
            Ok(assets) if !assets.is_empty() => return Ok(assets),
            Ok(_) => rep.warn("syndication にメディアなし → fxtwitter にフォールバック"),
            Err(e) => rep.warn(format!("syndication 失敗: {} → fxtwitter にフォールバック", e)),
        }

        match fetch_x_fxtwitter(state, &url).await {
            Ok(assets) if !assets.is_empty() => return Ok(assets),
            Ok(_) => rep.warn("fxtwitter にメディアなし → og:image にフォールバック"),
            Err(e) => rep.warn(format!("fxtwitter 失敗: {} → og:image にフォールバック", e)),
        }
    }

    fetch_og_image(state, &url).await.map(|mut v| {
        for a in v.iter_mut() {
            a.site = "x".to_string();
        }
        v
    })
}

/// Public mirror that proxies X content with structured JSON. Used as a last-resort
/// fallback when the syndication endpoint is empty or rate-limited.
async fn fetch_x_fxtwitter(state: &AppState, original: &Url) -> Result<Vec<FetchedAsset>> {
    let path = original.path();
    let api = format!("https://api.fxtwitter.com{}", path);
    let resp = state.http.get(&api).send().await?;
    if !resp.status().is_success() {
        return Err(anyhow!("fxtwitter HTTP {}", resp.status()));
    }
    let v: serde_json::Value = resp.json().await?;
    let tweet = v.get("tweet").ok_or_else(|| anyhow!("fxtwitter: missing tweet"))?;

    let title = tweet
        .get("text")
        .and_then(|t| t.as_str())
        .map(|s| s.to_string());
    let author = tweet
        .get("author")
        .and_then(|a| a.get("name"))
        .and_then(|n| n.as_str())
        .map(|s| s.to_string());

    let media_all = tweet
        .get("media")
        .and_then(|m| m.get("all"))
        .and_then(|a| a.as_array())
        .cloned()
        .unwrap_or_default();

    let mut out = Vec::new();
    for m in &media_all {
        let mtype = m.get("type").and_then(|s| s.as_str()).unwrap_or("photo");
        let media_url = if mtype == "video" || mtype == "gif" {
            m.get("url").and_then(|s| s.as_str()).map(String::from)
        } else {
            // For photos, prefer ?name=orig for max-resolution
            m.get("url")
                .and_then(|s| s.as_str())
                .map(|s| {
                    if s.contains("?name=") || s.contains("&name=") {
                        s.to_string()
                    } else if s.contains('?') {
                        format!("{}&name=orig", s)
                    } else {
                        format!("{}?name=orig", s)
                    }
                })
        };
        if let Some(murl) = media_url {
            if let Ok(parsed) = Url::parse(&murl) {
                if let Ok(mut a) = fetch_direct(state, &parsed).await {
                    a.source_url = original.to_string();
                    a.site = "x".to_string();
                    a.title = title.clone();
                    a.author = author.clone();
                    out.push(a);
                }
            }
        }
    }
    Ok(out)
}

fn extract_tweet_id(u: &Url) -> Option<String> {
    let segs: Vec<_> = u.path_segments()?.collect();
    let i = segs.iter().position(|s| *s == "status")?;
    segs.get(i + 1).map(|s| s.to_string())
}

/// Replicates the JS embed-token formula used by twitter.com:
///   ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '')
fn syndication_token(tweet_id: &str) -> Option<String> {
    let n: f64 = tweet_id.parse().ok()?;
    let v = (n / 1e15) * std::f64::consts::PI;
    let s = number_to_string_36(v);
    Some(s.chars().filter(|c| *c != '0' && *c != '.').collect())
}

/// JavaScript-compatible Number.prototype.toString(36) for non-negative finite floats.
fn number_to_string_36(v: f64) -> String {
    if !v.is_finite() {
        return v.to_string();
    }
    if v == 0.0 {
        return "0".to_string();
    }
    let neg = v < 0.0;
    let v = v.abs();
    let int_part = v.trunc();
    let mut frac = v - int_part;

    let int_str = if int_part == 0.0 {
        "0".to_string()
    } else {
        let mut s = String::new();
        let mut n = int_part as u128;
        while n > 0 {
            let d = (n % 36) as u32;
            s.insert(0, char::from_digit(d, 36).unwrap());
            n /= 36;
        }
        s
    };

    let mut result = if neg { format!("-{}", int_str) } else { int_str };
    if frac > 0.0 {
        result.push('.');
        // V8 emits up to ~30 base-36 digits for floats — keep similar precision.
        let mut emitted = 0;
        while frac > 0.0 && emitted < 30 {
            frac *= 36.0;
            let d = frac.trunc() as u32;
            result.push(char::from_digit(d, 36).unwrap());
            frac -= d as f64;
            emitted += 1;
            if frac.abs() < 1e-16 {
                break;
            }
        }
    }
    result
}

async fn fetch_x_syndication(
    state: &AppState,
    tweet_id: &str,
    original: &Url,
) -> Result<Vec<FetchedAsset>> {
    let token = syndication_token(tweet_id)
        .ok_or_else(|| anyhow!("could not compute syndication token"))?;
    let api = format!(
        "https://cdn.syndication.twimg.com/tweet-result?id={}&lang=en&token={}",
        tweet_id, token
    );
    let resp = state
        .http
        .get(&api)
        .header("Referer", "https://platform.twitter.com/")
        .header("Accept", "application/json, text/javascript, */*; q=0.01")
        .header("Accept-Language", "en-US,en;q=0.9,ja;q=0.8")
        .send()
        .await?;
    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(anyhow!(
            "syndication HTTP {}: {}",
            status,
            body.chars().take(200).collect::<String>()
        ));
    }
    let text = resp.text().await?;
    if text.trim().is_empty() {
        return Err(anyhow!("syndication returned empty body"));
    }
    let v: serde_json::Value = serde_json::from_str(&text)
        .map_err(|e| anyhow!("syndication JSON parse failed: {} (body: {})", e, text.chars().take(200).collect::<String>()))?;
    if let Some(err) = v.get("errors") {
        return Err(anyhow!("syndication errors: {}", err));
    }
    if v.get("__typename").and_then(|s| s.as_str()) == Some("TweetTombstone") {
        return Err(anyhow!("tweet is unavailable (deleted, age-gated, or private)"));
    }

    let user = v.get("user");
    let author = user
        .and_then(|u| u.get("name"))
        .and_then(|n| n.as_str())
        .map(|s| s.to_string());
    let title = v.get("text").and_then(|t| t.as_str()).map(|s| s.to_string());

    let mut out = Vec::new();

    // mediaDetails: array of {type, media_url_https, video_info?}
    if let Some(arr) = v.get("mediaDetails").and_then(|a| a.as_array()) {
        for m in arr {
            let mtype = m.get("type").and_then(|s| s.as_str()).unwrap_or("photo");
            let media_url: Option<String> = if mtype == "video" || mtype == "animated_gif" {
                m.get("video_info")
                    .and_then(|vi| vi.get("variants"))
                    .and_then(|v| v.as_array())
                    .and_then(|variants| {
                        variants
                            .iter()
                            .filter(|x| x.get("content_type").and_then(|c| c.as_str()) == Some("video/mp4"))
                            .max_by_key(|x| x.get("bitrate").and_then(|b| b.as_i64()).unwrap_or(0))
                            .and_then(|x| x.get("url").and_then(|u| u.as_str()).map(|s| s.to_string()))
                    })
            } else {
                m.get("media_url_https")
                    .and_then(|u| u.as_str())
                    .map(|s| format!("{}?format=jpg&name=orig", s))
            };
            if let Some(murl) = media_url {
                if let Ok(parsed) = Url::parse(&murl) {
                    if let Ok(mut a) = fetch_direct(state, &parsed).await {
                        a.source_url = original.to_string();
                        a.site = "x".to_string();
                        a.title = title.clone();
                        a.author = author.clone();
                        out.push(a);
                    }
                }
            }
        }
    }
    Ok(out)
}

// Pixiv: artwork pages need to be parsed. The illust meta is in a JSON blob.
async fn fetch_pixiv(state: &AppState, rep: &Reporter, u: &Url) -> Result<Vec<FetchedAsset>> {
    let _ = rep;
    // Direct pximg.net image URLs require Referer header.
    if u.host_str().map(|h| h.ends_with(".pximg.net")).unwrap_or(false) {
        let resp = state
            .http
            .get(u.as_str())
            .header("Referer", "https://www.pixiv.net/")
            .send()
            .await?
            .error_for_status()?;
        let bytes = read_body_limited(resp).await?;
        let filename = u
            .path_segments()
            .and_then(|mut s| s.next_back())
            .map(|s| s.to_string());
        return Ok(vec![FetchedAsset {
            bytes,
            source_url: u.to_string(),
            site: "pixiv".to_string(),
            title: None,
            author: None,
            filename,
        }]);
    }

    // Artwork page: https://www.pixiv.net/artworks/<id>  or /<lang>/artworks/<id>
    let illust_id = extract_pixiv_illust_id(u)
        .ok_or_else(|| anyhow!("could not extract illust id"))?;

    let api = format!("https://www.pixiv.net/ajax/illust/{}/pages?lang=en", illust_id);
    let pages_resp = state
        .http
        .get(&api)
        .header("Referer", "https://www.pixiv.net/")
        .send()
        .await?;

    let meta_api = format!("https://www.pixiv.net/ajax/illust/{}?lang=en", illust_id);
    let meta_resp = state
        .http
        .get(&meta_api)
        .header("Referer", "https://www.pixiv.net/")
        .send()
        .await
        .ok();

    let (title, author) = if let Some(r) = meta_resp {
        if let Ok(v) = r.json::<serde_json::Value>().await {
            let body = v.get("body");
            let t = body
                .and_then(|b| b.get("title"))
                .and_then(|x| x.as_str())
                .map(|s| s.to_string());
            let a = body
                .and_then(|b| b.get("userName"))
                .and_then(|x| x.as_str())
                .map(|s| s.to_string());
            (t, a)
        } else {
            (None, None)
        }
    } else {
        (None, None)
    };

    let pages: serde_json::Value = pages_resp.error_for_status()?.json().await?;
    let body = pages
        .get("body")
        .and_then(|b| b.as_array())
        .ok_or_else(|| anyhow!("pixiv pages: unexpected body"))?;

    let mut out = Vec::new();
    for p in body {
        let original = p
            .get("urls")
            .and_then(|u| u.get("original"))
            .and_then(|s| s.as_str());
        if let Some(url) = original {
            if let Ok(parsed) = Url::parse(url) {
                let resp = state
                    .http
                    .get(parsed.as_str())
                    .header("Referer", "https://www.pixiv.net/")
                    .send()
                    .await?
                    .error_for_status()?;
                let bytes = read_body_limited(resp).await?;
                let filename = parsed
                    .path_segments()
                    .and_then(|mut s| s.next_back())
                    .map(|s| s.to_string());
                out.push(FetchedAsset {
                    bytes,
                    source_url: u.to_string(),
                    site: "pixiv".to_string(),
                    title: title.clone(),
                    author: author.clone(),
                    filename,
                });
            }
        }
    }
    Ok(out)
}

fn extract_pixiv_illust_id(u: &Url) -> Option<String> {
    let segs: Vec<_> = u.path_segments()?.collect();
    let i = segs.iter().position(|s| *s == "artworks")?;
    segs.get(i + 1).map(|s| s.to_string())
}
