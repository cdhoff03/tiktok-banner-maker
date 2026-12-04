import { test, expect } from '@playwright/test'
import { DIR, OUT } from './fixtures.js'
import { load, px, exportVideo, probe, rgbAt, grayAt } from './helpers.js'

const UNSUPPORTED = "This video's format isn't supported in this browser. Try Safari, or convert it to an H.264 MP4."
const isRed = p => p[0] > 180 && p[1] < 80 && p[2] < 80
const isBlue = p => p[2] > 180 && p[0] < 80 && p[1] < 80
const out = name => `${OUT}${name}.mp4`
const label = page => page.locator('#trim-label')
const press = async (page, sel, key, n) => { await page.locator(sel).focus(); for (let i = 0; i < n; i++) await page.keyboard.press(key) }

test.beforeEach(async ({ page }) => { await page.goto('/') })

test('MP4 loads; trimmed export', async ({ page }) => {
  await load(page, 'clip.mp4')
  await expect(page.locator('#status')).toHaveText('clip.mp4: drag the video to position it, use the slider to zoom.')
  await expect(label(page)).toHaveText('0.0s – 5.0s (5.0s)')
  await press(page, '#trim-end', 'Shift+ArrowLeft', 3)
  await expect(label(page)).toHaveText('0.0s – 2.0s (2.0s)')
  const f = out('clip')
  await exportVideo(page, f)
  const p = probe(f)
  expect(p).toMatchObject({ codec: 'h264', width: 1080, height: 1920, frames: 120 })
  expect(p.duration).toBeCloseTo(4, 3)
})

test('speed 2× halves the length', async ({ page }) => {
  await load(page, 'clip.mp4')
  await press(page, '#trim-end', 'Shift+ArrowLeft', 1)
  await page.click('[data-speed="2"]')
  await expect(label(page)).toHaveText('0.0s – 4.0s (4.0s)')
  const f = out('clip2x')
  await exportVideo(page, f)
  const p = probe(f)
  expect(p.frames).toBe(120)
  expect(p.duration).toBeCloseTo(4, 3)
})

test('bounce reverses video frames', async ({ page }) => {
  await load(page, 'counter.mp4')
  await press(page, '#trim-end', 'Shift+ArrowLeft', 1)
  await expect(label(page)).toHaveText('0.0s – 1.0s (1.0s)')
  await page.check('[name=loop][value=bounce]')
  const f = out('vbounce')
  await exportVideo(page, f)
  expect(probe(f).frames).toBe(116)
  const g = grayAt(f, 540, 960)
  for (let i = 1; i < 30; i++) expect(g[i]).toBeGreaterThan(g[i - 1])
  for (let i = 30; i < 58; i++) expect(g[i]).toBeLessThan(g[i - 1])
})

test('bounce preview runs the playhead backwards', async ({ page }) => {
  await load(page, 'counter.mp4')
  await press(page, '#trim-end', 'Shift+ArrowLeft', 1) // 1 s, like ramp.gif in the GIF version
  await page.check('[name=loop][value=bounce]')
  const xs = []
  for (let i = 0; i < 40; i++) { xs.push((await page.locator('#trim-playhead').boundingBox()).x); await page.waitForTimeout(50) }
  expect(xs.some((x, i) => i && x < xs[i - 1])).toBe(true)
  expect(xs.some((x, i) => i && x > xs[i - 1])).toBe(true)
})

test('video with a start offset trims and exports', async ({ page }) => {
  await load(page, 'offset.mp4')
  await expect(label(page)).toHaveText('0.0s – 5.0s (5.0s)')
  const f = out('offset')
  await exportVideo(page, f)
  expect(Math.max(...rgbAt(f, 540, 960))).toBeGreaterThan(40)
})

// rotated.mp4 is tagged with -display_rotation 90, which ffmpeg defines as counter-clockwise:
// the red top half ends up on the left.
test('rotated phone video shows upright', async ({ page }) => {
  await load(page, 'rotated.mp4')
  await page.click('#fit')
  const f = out('rotated')
  await exportVideo(page, f)
  expect(isRed(rgbAt(f, 540 - 80, 960))).toBe(true)
  expect(isBlue(rgbAt(f, 540 + 80, 960))).toBe(true)
})

test('unsupported codec message', async ({ page }) => {
  await page.setInputFiles('#pick', DIR + 'mpeg4.mp4')
  await expect(page.locator('#status')).toContainText(UNSUPPORTED)
})

test('audio-only file', async ({ page }) => {
  await page.setInputFiles('#pick', DIR + 'audio.m4a')
  await expect(page.locator('#status')).toContainText('That file has no video.')
})

test('WebM loads', async ({ page }) => {
  await load(page, 'clip.webm')
  await expect(page.locator('#status')).toContainText('clip.webm: drag the video')
})

test('3-minute video opens quickly with the Where slider', async ({ page }) => {
  await page.setInputFiles('#pick', DIR + 'long.mp4')
  await expect(page.locator('#status')).toContainText('long.mp4: drag the video', { timeout: 10_000 })
  await expect(page.locator('#where')).toBeVisible()
  await expect(label(page)).toHaveText('0.0s – 30.0s (30.0s)')
})

test('GIF users never load Mediabunny', async ({ page }) => {
  const urls = []
  page.on('request', r => urls.push(r.url()))
  await page.goto('/')
  await load(page, 'red.gif')
  await exportVideo(page, out('nomb'))
  expect(urls.length).toBeGreaterThan(0)
  expect(urls.filter(u => u.includes('mediabunny'))).toEqual([])
})

test("rapid control changes don't break video preview", async ({ page }) => {
  const errors = []
  page.on('pageerror', e => errors.push(e))
  page.on('console', m => m.type() === 'error' && errors.push(m.text()))
  await load(page, 'clip.mp4')
  await page.evaluate(async () => { // 12 speed clicks and 6 loop toggles in about 1 s
    const speeds = [...document.querySelectorAll('[data-speed]')], [normal, bounce] = document.querySelectorAll('[name=loop]')
    for (let i = 0; i < 12; i++) {
      speeds[i % 4].click()
      if (i % 2) (i % 4 === 1 ? bounce : normal).click()
      await new Promise(r => setTimeout(r, 80))
    }
  })
  await page.waitForTimeout(1000)
  expect(Math.max(...(await px(page, '#editor', 0.5, 0.5)).slice(0, 3))).toBeGreaterThan(40)
  expect(errors).toEqual([])
})

// Plain copy, never decoder internals. HEIC is an iPhone's default photo format; Mediabunny takes it for an MP4.
for (const name of ['photo.heic', 'truncated.mp4'])
  test(`${name} asks for a GIF or a video`, async ({ page }) => {
    await page.setInputFiles('#pick', DIR + name)
    await expect(page.locator('#status')).toHaveText(`${name}: Choose a GIF or a video.`)
  })

test('releasing Where restarts the player, even back where it started', async ({ page }) => {
  await load(page, 'long.mp4')
  await page.locator('#where').evaluate(el => {
    for (const v of [5, 0]) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })) }
    el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })) // no change event: the value ends where it began
  })
  const x = async () => (await page.locator('#trim-playhead').boundingBox()).x
  const before = await x()
  await page.waitForTimeout(1000)
  expect(await x()).toBeGreaterThan(before)
})

const MB = 'https://cdn.jsdelivr.net/npm/mediabunny@1.66.5/+esm*'
const TOOLS = "Couldn't load the video tools. Check your connection and try again."

test('video tools fail to download: plain message', async ({ page }) => {
  await page.route(MB, r => r.abort())
  await page.setInputFiles('#pick', DIR + 'clip.mp4')
  await expect(page.locator('#status')).toHaveText(`clip.mp4: ${TOOLS}`)
  await expect(page.locator('#pick')).toBeEnabled()
})

test('video tools retry after a failed download', async ({ page }) => {
  const urls = []
  await page.route(MB, r => { urls.push(r.request().url()); return r.abort() })
  await page.setInputFiles('#pick', DIR + 'clip.mp4')
  await expect(page.locator('#status')).toHaveText(`clip.mp4: ${TOOLS}`)
  await page.unroute(MB)
  await page.route(MB, r => { urls.push(r.request().url()); return r.continue() })
  await page.setInputFiles('#pick', DIR + 'clip.mp4') // the same file again: the failure must clear the picker
  await expect(page.locator('#status')).toContainText('clip.mp4: drag the video')
  expect(urls[0]).not.toContain('retry=')
  expect(urls[1]).toContain('?retry=')
})

test('cut-off faststart download says damaged', async ({ page }) => {
  await page.setInputFiles('#pick', DIR + 'cutoff.mp4')
  await expect(page.locator('#status')).toHaveText('cutoff.mp4: This video is damaged or incomplete. Try another file.', { timeout: 10000 })
})

test('bounce across a keyframe seam', async ({ page }) => {
  await load(page, 'counter.mp4')
  await page.check('[name=loop][value=bounce]')
  const f = out('seam')
  await exportVideo(page, f)
  expect(probe(f).frames).toBe(118)
  const g = grayAt(f, 540, 960)
  for (let i = 1; i < 60; i++) expect(g[i]).toBeGreaterThan(g[i - 1] - 8)
  expect(g[59]).toBeGreaterThan(g[0] + 100)
  for (let i = 61; i < 118; i++) expect(g[i]).toBeLessThan(g[i - 1] + 8)
  expect(g[117]).toBeLessThan(g[59] - 100)
})
