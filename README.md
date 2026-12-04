# TikTok Banner Maker

[![tests](https://github.com/cdhoff03/tiktok-banner-maker/actions/workflows/test.yml/badge.svg)](https://github.com/cdhoff03/tiktok-banner-maker/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Turn a GIF or video into a video for your animated TikTok profile banner, and see how it will look on different phones before you post it.

**[Open the app →](https://cdhoff03.github.io/tiktok-banner-maker/)**

![The editor with the banner strip outlined, next to banner previews for four phone sizes](docs/screenshot.png)

## How to use it

1. Choose or drop a GIF or video (MP4, MOV or WebM), or paste a GIPHY, Tenor or video link. You can also paste a copied GIF or video file.
2. Trim it: drag the handles on the bar to pick up to 30 seconds (for a video over a minute, **Where** moves the minute you're trimming in). Pick a speed (0.5×, 1×, 1.5× or 2×), and **Normal** or **Bounce** (plays forward, then backward).
3. Position it: drag it (or use the arrow keys) and zoom until the phone previews look right. **Fit** shows the whole picture; **Fill** covers the whole banner.
4. Tap **Make video**, then **Save video** or **Download video**.
5. Post the video **publicly** on TikTok. Then go to **Edit profile → background**, pick the video, and leave the slider in the middle.

## How it works

TikTok's animated profile background is one of your own public videos. It plays in a strip across the top of your profile that is the full width of the screen and 154 dp tall, with the video scaled to fill it. Phones differ in width, so each one shows a slightly different slice of the video. The previews show four common widths.

The app makes a 1080×1920 video (a normal vertical TikTok):

- **Your GIF or video sits in the middle band** that the banner shows. The editor outlines it: the solid lines are what a small phone shows, and the dashed lines are what every phone shows.
- **The rest of the frame is a blurred copy of it**, so the post still looks good in the feed.
- **The clip loops** until the video is at least 3 seconds long, TikTok's minimum.

Everything happens in your browser, and your file is never uploaded (a pasted link is fetched by your browser, straight from its site). Videos are decoded in your browser too, with WebCodecs and [Mediabunny](https://mediabunny.dev), which is loaded from the jsDelivr CDN only when you open a video. The video is encoded as H.264 with [WebCodecs](https://developer.mozilla.org/docs/Web/API/WebCodecs_API) and packed into an MP4 by a small built-in writer.

## Browser support

- Chrome or Edge, on a computer or on Android
- Safari 16.4 or newer (iPhone, iPad and Mac)

Browsers that can't encode H.264 video show a message instead. Video input uses the browser's own decoder, so HEVC and MOV files work only where your browser can play them. Links work when the site allows it: GIPHY links and direct links to a GIF or video are fine, but Tenor page links can't be loaded, so copy the GIF's address instead. Files from links are limited to 100 MB. Very large GIFs, roughly over 50 million pixels in total (for example 480×480 with more than about 200 frames), are refused so your phone doesn't run out of memory.

## Development

There's no build step: serve the folder and open it.

```sh
python3 -m http.server 8765 --bind 127.0.0.1   # then open http://127.0.0.1:8765
```

Run `npm install` once, then `npm test` for the unit tests and the browser tests (Playwright; needs ffmpeg and Google Chrome).

- `index.html`: the page, covering GIF and video decoding, the editor, the previews and the export
- `banner.js`: the banner measurements, trim and timing, link handling and the MP4 writer, as plain functions with tests in `banner.test.js`
- `tests/`: the browser tests, which run in CI on every push

## Credits and license

GIF decoding uses [gifuct-js](https://github.com/matt-way/gifuct-js) (MIT) and video decoding uses [Mediabunny](https://mediabunny.dev) (MPL-2.0). This project is [MIT licensed](LICENSE).

Not affiliated with or endorsed by TikTok.
