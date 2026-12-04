import { test, expect } from '@playwright/test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { load, px, exportVideo, probe, rgbAt } from './helpers.js'

const isRed = p => p[0] > 200 && p[1] < 60 && p[2] < 60
const isBlue = p => p[2] > 200 && p[0] < 60 && p[1] < 60
const out = name => join(tmpdir(), `tiktok-banner-${process.pid}-${name}.mp4`)

test.beforeEach(async ({ page }) => { await page.goto('/') })

test('GIF loads into editor and previews', async ({ page }) => {
  await load(page, 'red.gif')
  expect(isRed(await px(page, '#editor', 0.5, 0.5))).toBe(true)
  for (let i = 0; i < 4; i++) expect(isRed(await px(page, 'canvas.preview', 0.5, 0.5, i))).toBe(true)
})

test('Fit shows filler at the edges', async ({ page }) => {
  await load(page, 'red.gif')
  await page.click('#fit')
  await expect.poll(async () => (await px(page, 'canvas.preview', 0.01, 0.5, 0))[0]).toBeLessThan(200)
})

test('tall GIF at Fill covers every preview', async ({ page }) => {
  await load(page, 'tall.gif')
  await page.click('#fill')
  for (let i = 0; i < 4; i++)
    await expect.poll(async () => [isBlue(await px(page, 'canvas.preview', 0, 0.5, i)), isBlue(await px(page, 'canvas.preview', 1, 0.5, i))]).toEqual([true, true])
})

test('bad file shows error, page recovers', async ({ page }) => {
  await page.setInputFiles('#pick', new URL('./.fixtures/bad.gif', import.meta.url).pathname)
  await expect(page.locator('#status')).toContainText("isn't a GIF")
  await load(page, 'red.gif')
  expect(isRed(await px(page, '#editor', 0.5, 0.5))).toBe(true)
})

test('new GIF resets the view', async ({ page }) => {
  await load(page, 'test.gif')
  await page.click('#fit')
  await drag(page, -400, 0)
  await load(page, 'red.gif')
  await expect.poll(async () => isRed(await px(page, '#editor', 0.5, 0.5))).toBe(true)
})

async function drag(page, dx, dy) {
  const b = await page.locator('#editor').boundingBox()
  const x = b.x + b.width / 2, y = b.y + b.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 5 })
  await page.mouse.up()
}

test('no horizontal scroll at 390', async ({ page }) => {
  await load(page, 'red.gif')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('export: red.gif → h264 1080×1920, 12 frames, 3.000 s', async ({ page }) => {
  await load(page, 'red.gif')
  const f = out('red')
  await exportVideo(page, f)
  await expect(page.locator('#status')).toHaveText('Video ready. Save it, then post it on TikTok.')
  const p = probe(f)
  expect(p).toMatchObject({ codec: 'h264', width: 1080, height: 1920, frames: 12 })
  expect(p.duration).toBeCloseTo(3, 3)
})

test('export: red1.gif → 75 frames, 3.000 s', async ({ page }) => {
  await load(page, 'red1.gif')
  const f = out('red1')
  await exportVideo(page, f)
  const p = probe(f)
  expect(p.frames).toBe(75)
  expect(p.duration).toBeCloseTo(3, 3)
})

test("export keeps the GIF's own timing", async ({ page }) => {
  await load(page, 'long.gif') // 200 frames × 40 ms
  const f = out('long')
  await exportVideo(page, f)
  const p = probe(f)
  expect(p.frames).toBe(200)
  expect(p.duration).toBeCloseTo(8, 3)
})

test('export pixels', async ({ page }) => {
  await load(page, 'red.gif')
  const f = out('pixels')
  await exportVideo(page, f)
  const c = rgbAt(f, 540, 960)
  expect(c[0]).toBeGreaterThan(210); expect(c[1]).toBeLessThan(40); expect(c[2]).toBeLessThan(40)
  expect(rgbAt(f, 540, 200)[0]).toBeLessThan(200)
})

test('posting instructions shown', async ({ page }) => {
  await load(page, 'red.gif')
  await expect(page.getByText('Post this video publicly → Edit profile → background → pick the video → leave the slider in the middle')).toBeVisible()
})

test('no encoder → message, editor works', async ({ page }) => {
  await page.addInitScript(() => { delete window.VideoEncoder })
  await page.goto('/')
  await load(page, 'red.gif')
  await page.click('#export')
  await expect(page.locator('#status')).toHaveText("This browser can't make video. Try Chrome, or Safari on iOS 16.4+.")
  await page.click('#fit')
  expect(isRed(await px(page, '#editor', 0.5, 0.5))).toBe(true)
})

test('dying encoder → "Couldn\'t make the video"', async ({ page }) => {
  await page.addInitScript(() => {
    window.VideoEncoder = class {
      static async isConfigSupported(config) { return { supported: true, config } }
      constructor({ error }) { this.onerr = error; this.state = 'unconfigured'; this.encodeQueueSize = 0 }
      configure() { this.state = 'configured'; setTimeout(() => { this.state = 'closed'; this.onerr(new DOMException('Encoder died', 'EncodingError')) }, 0) }
      encode() { if (this.state === 'closed') throw new TypeError("Cannot call 'encode' on a closed codec") }
      async flush() { if (this.state === 'closed') throw new DOMException('closed', 'InvalidStateError') }
      close() { this.state = 'closed' }
    }
  })
  await page.goto('/')
  await load(page, 'red.gif')
  await page.click('#export')
  await expect(page.locator('#status')).toHaveText("Couldn't make the video in this browser. Try Chrome, or Safari on iOS 16.4+.")
})

test('controls locked during export', async ({ page }) => {
  await load(page, 'long.gif')
  await page.click('#fit')
  await page.waitForTimeout(300) // let the editor redraw
  const before = await px(page, '#editor', 0.75, 0.5)
  await page.click('#export')
  await expect(page.locator('#status')).toContainText('Making video')
  for (const id of ['#pick', '#zoom', '#fit', '#fill']) await expect(page.locator(id)).toBeDisabled()
  await drag(page, -200, 0)
  await expect(page.locator('#download')).toBeVisible({ timeout: 120_000 })
  for (const id of ['#pick', '#zoom', '#fit', '#fill']) await expect(page.locator(id)).toBeEnabled()
  // The editor doesn't redraw while exporting. Paint a sentinel on the probed pixel and wait for the
  // render loop to overwrite it, so the comparison is against a fresh frame, not a stale canvas.
  await page.locator('#editor').evaluate(c => { const x = c.getContext('2d'); x.fillStyle = '#f0f'; x.fillRect(Math.floor(c.width * 0.75) - 2, Math.floor(c.height * 0.5) - 2, 5, 5) })
  await expect.poll(async () => (await px(page, '#editor', 0.75, 0.5)).join()).not.toBe('255,0,255,255')
  const after = await px(page, '#editor', 0.75, 0.5)
  for (let i = 0; i < 3; i++) expect(Math.abs(after[i] - before[i])).toBeLessThanOrEqual(10)
})

test('oversized GIF refused', async ({ page }) => {
  await page.setInputFiles('#pick', new URL('./.fixtures/big.gif', import.meta.url).pathname)
  await expect(page.locator('#status')).toContainText('too big')
})

test('Fit after drag recentres', async ({ page }) => {
  await load(page, 'red.gif')
  await page.click('#fit')
  await drag(page, 150, 0)
  await page.click('#fit')
  await expect.poll(async () => isRed(await px(page, '#editor', 0.5, 0.5))).toBe(true)
})

test('Fill after drag covers strip', async ({ page }) => {
  await load(page, 'red.gif')
  await drag(page, 150, 0)
  await page.click('#fill')
  await expect.poll(async () => [isRed(await px(page, '#editor', 0.02, 0.5)), isRed(await px(page, '#editor', 0.98, 0.5))]).toEqual([true, true])
})

test('editor and previews have willReadFrequently false', async ({ page }) => {
  const attrs = await page.evaluate(() => [...document.querySelectorAll('#editor, canvas.preview')].map(c => c.getContext('2d').getContextAttributes().willReadFrequently))
  expect(attrs).toHaveLength(5)
  expect(attrs.every(a => a === false)).toBe(true)
})

test("second finger doesn't jump", async ({ page }) => {
  await load(page, 'red.gif')
  await page.click('#fit')
  await page.locator('#editor').evaluate(el => {
    const r = el.getBoundingClientRect(), cx = r.x + r.width / 2, cy = r.y + r.height / 2
    const ev = (type, id, x, y) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }))
    ev('pointerdown', 1, cx, cy)
    ev('pointerdown', 2, cx + 150, cy)
    ev('pointermove', 1, cx + 1, cy)
    ev('pointerup', 2, cx + 150, cy)
    ev('pointerup', 1, cx + 1, cy)
  })
  expect(isRed(await px(page, '#editor', 0.5, 0.5))).toBe(true)
})

test('arrow keys move the GIF', async ({ page }) => {
  await load(page, 'red.gif')
  await page.click('#fit')
  await page.locator('#editor').focus()
  for (let i = 0; i < 12; i++) await page.keyboard.press('Shift+ArrowLeft')
  await expect.poll(async () => isRed(await px(page, '#editor', 0.5, 0.5))).toBe(false)
})
