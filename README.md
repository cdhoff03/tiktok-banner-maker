# TikTok Banner Maker

[![tests](https://github.com/cdhoff03/tiktok-banner-maker/actions/workflows/test.yml/badge.svg)](https://github.com/cdhoff03/tiktok-banner-maker/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Turn a GIF into a video for your animated TikTok profile banner, and see how it will look on different phones before you post it.

**[Open the app →](https://cdhoff03.github.io/tiktok-banner-maker/)**

![The editor with the banner strip outlined, next to banner previews for four phone sizes](docs/screenshot.png)

## How to use it

1. Choose a GIF.
2. Position it: drag it (or use the arrow keys) and zoom until the phone previews look right. **Fit** shows the whole GIF; **Fill** covers the whole banner.
3. Tap **Make video**, then **Save video** or **Download video**.
4. Post the video **publicly** on TikTok. Then go to **Edit profile → background**, pick the video, and leave the slider in the middle.

## How it works

TikTok's animated profile background is one of your own public videos. It plays in a strip across the top of your profile that is the full width of the screen and 154 dp tall, with the video scaled to fill it. Phones differ in width, so each one shows a slightly different slice of the video. The previews show four common widths.

The app makes a 1080×1920 video (a normal vertical TikTok):

- **Your GIF sits in the middle band** that the banner shows. The editor outlines it: the solid lines are what a small phone shows, and the dashed lines are what every phone shows.
- **The rest of the frame is a blurred copy of the GIF**, so the post still looks good in the feed.
- **The GIF loops** until the video is at least 3 seconds long, TikTok's minimum.

Everything happens in your browser, and your GIF is never uploaded. The video is encoded as H.264 with [WebCodecs](https://developer.mozilla.org/docs/Web/API/WebCodecs_API) and packed into an MP4 by a small built-in writer.

## Browser support

- Chrome or Edge, on a computer or on Android
- Safari 16.4 or newer (iPhone, iPad and Mac)

Browsers that can't encode H.264 video show a message instead. Very large GIFs, roughly over 50 million pixels in total (for example 480×480 with more than about 200 frames), are refused so your phone doesn't run out of memory.

## Development

There's no build step: serve the folder and open it.

```sh
python3 -m http.server 8765 --bind 127.0.0.1   # then open http://127.0.0.1:8765
node --test banner.test.js                     # unit tests
```

- `index.html`: the page, covering GIF decoding, the editor, the previews and the export
- `banner.js`: the banner measurements, GIF timing and the MP4 writer, as plain functions with tests in `banner.test.js`

## Credits and license

GIF decoding uses [gifuct-js](https://github.com/matt-way/gifuct-js) (MIT). This project is [MIT licensed](LICENSE).

Not affiliated with or endorsed by TikTok.
