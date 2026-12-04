import { test, expect } from '@playwright/test'
import { DIR, OUT } from './fixtures.js'
import { load, px, exportVideo, probe, rgbAt, grayAt } from './helpers.js'

const isRed = p => p[0] > 200 && p[1] < 60 && p[2] < 60
const isBlue = p => p[2] > 200 && p[0] < 60 && p[1] < 60
const out = name => `${OUT}${name}.mp4`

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
  await page.setInputFiles('#pick', DIR + 'bad.gif')
  await expect(page.locator('#status')).toContainText('Choose a GIF or a video.') // its bytes aren't GIF8, so it's tried as a video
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
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))) // the editor has redrawn after Fit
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
  await page.setInputFiles('#pick', DIR + 'big.gif')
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
    ev('pointermove', 2, cx + 300, cy) // the second finger moving must not drag the GIF
    ev('pointerup', 2, cx + 300, cy)
    ev('pointerup', 1, cx + 1, cy)
  })
  expect(isRed(await px(page, '#editor', 0.5, 0.5))).toBe(true)
  // 150 css px right of centre, in output terms: had the GIF followed finger 2 it would have moved there
  const off = await page.locator('#editor').evaluate(c => 0.5 + 150 / c.getBoundingClientRect().width)
  expect(isRed(await px(page, '#editor', off, 0.5))).toBe(false)
})

test('arrow keys move the GIF', async ({ page }) => {
  await load(page, 'red.gif')
  await page.click('#fit')
  await page.locator('#editor').focus()
  for (let i = 0; i < 12; i++) await page.keyboard.press('Shift+ArrowLeft')
  await expect.poll(async () => isRed(await px(page, '#editor', 0.5, 0.5))).toBe(false)
})

const label = page => page.locator('#trim-label')
const press = async (page, sel, key, n) => { await page.locator(sel).focus(); for (let i = 0; i < n; i++) await page.keyboard.press(key) }

test('trim end shortens the export', async ({ page }) => {
  await load(page, 'long.gif')
  await press(page, '#trim-end', 'Shift+ArrowLeft', 6)
  await expect(label(page)).toHaveText('0.0s – 2.0s (2.0s)')
  const f = out('trim')
  await exportVideo(page, f)
  const p = probe(f)
  expect(p.frames).toBe(100)
  expect(p.duration).toBeCloseTo(4, 3)
})

test('speed 2× halves frame time', async ({ page }) => {
  await load(page, 'red.gif')
  await page.click('[data-speed="2"]')
  const f = out('fast')
  await exportVideo(page, f)
  const p = probe(f)
  expect(p.frames).toBe(24)
  expect(p.duration).toBeCloseTo(3, 3)
})

test('bounce plays forwards then backwards', async ({ page }) => {
  await load(page, 'ramp.gif')
  await page.check('[name=loop][value=bounce]')
  const f = out('bounce')
  await exportVideo(page, f)
  const g = grayAt(f, 540, 960)
  expect(g).toHaveLength(36)
  for (let i = 1; i < 10; i++) expect(g[i]).toBeGreaterThan(g[i - 1])
  for (let i = 11; i < 18; i++) expect(g[i]).toBeLessThan(g[i - 1])
  for (let i = 0; i < 18; i++) expect(Math.abs(g[i + 18] - g[i])).toBeLessThanOrEqual(8)
})

test('bounce preview runs the playhead backwards', async ({ page }) => {
  await load(page, 'ramp.gif')
  await page.check('[name=loop][value=bounce]')
  const xs = []
  for (let i = 0; i < 40; i++) { xs.push((await page.locator('#trim-playhead').boundingBox()).x); await page.waitForTimeout(50) }
  expect(xs.some((x, i) => i && x < xs[i - 1])).toBe(true)
  expect(xs.some((x, i) => i && x > xs[i - 1])).toBe(true)
})

test('dragging the selection keeps its length', async ({ page }) => {
  await load(page, 'long.gif')
  await press(page, '#trim-end', 'Shift+ArrowLeft', 6)
  const bar = await page.locator('#trim').boundingBox(), sel = await page.locator('#trim-sel').boundingBox()
  const x = sel.x + sel.width / 2, y = sel.y + sel.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + bar.width * 0.3, y, { steps: 5 })
  await page.mouse.up()
  await expect(label(page)).toHaveText('2.4s – 4.4s (2.0s)')
})

test('moving the end past 30 s drags the start along', async ({ page }) => {
  await load(page, 'forty.gif')
  await expect(label(page)).toHaveText('0.0s – 30.0s (30.0s)')
  await press(page, '#trim-end', 'Shift+ArrowRight', 10)
  await expect(label(page)).toHaveText('10.0s – 40.0s (30.0s)')
})

test('long GIF gets the Where slider', async ({ page }) => {
  await load(page, 'seventy.gif')
  await expect(page.locator('#where')).toBeVisible()
  await page.locator('#where').evaluate(el => { el.value = 5; el.dispatchEvent(new Event('input', { bubbles: true })) })
  await expect(label(page)).toHaveText('5.0s – 35.0s (30.0s)')
  await load(page, 'long.gif')
  await expect(page.locator('#where')).toBeHidden()
})

test('new file resets speed, loop and trim', async ({ page }) => {
  await load(page, 'long.gif')
  await page.click('[data-speed="2"]')
  await page.check('[name=loop][value=bounce]')
  await press(page, '#trim-end', 'Shift+ArrowLeft', 6)
  await load(page, 'red.gif')
  await expect(page.locator('[data-speed="1"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[name=loop][value=normal]')).toBeChecked()
  await expect(label(page)).toHaveText('0.0s – 0.5s (0.5s)')
})

test('trim controls lock during export', async ({ page }) => {
  await load(page, 'long.gif')
  await page.click('#export')
  await expect(page.locator('#status')).toContainText('Making video')
  for (const id of ['#trim-start', '#trim-end', '#trim-sel']) await expect(page.locator(id)).toHaveAttribute('aria-disabled', 'true')
  for (const sel of ['[data-speed="2"]', '[name=loop][value=bounce]']) await expect(page.locator(sel)).toBeDisabled()
  await page.locator('#trim-end').focus()
  await page.keyboard.press('Shift+ArrowLeft')
  await expect(label(page)).toHaveText('0.0s – 8.0s (8.0s)')
  await expect(page.locator('#download')).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('#trim-start')).toHaveAttribute('aria-disabled', 'false')
  await expect(page.locator('[data-speed="2"]')).toBeEnabled()
})

test('where slider is disabled during export', async ({ page }) => {
  await load(page, 'seventy.gif')
  await page.click('#export')
  await expect(page.locator('#status')).toContainText('Making video')
  await expect(page.locator('#where')).toBeDisabled()
  await expect(page.locator('#download')).toBeVisible({ timeout: 120_000 })
})

test('restart while playing keeps animating', async ({ page }) => {
  const errors = []
  page.on('pageerror', e => errors.push(e))
  page.on('console', m => m.type() === 'error' && errors.push(m.text()))
  await load(page, 'test.gif')
  for (const s of ['0.5', '2', '1.5', '1']) { await page.click(`[data-speed="${s}"]`); await page.check('[name=loop][value=bounce]'); await page.check('[name=loop][value=normal]') }
  const snap = () => page.locator('#editor').evaluate(c => c.toDataURL())
  const seen = new Set()
  for (let i = 0; i < 20; i++) { seen.add(await snap()); await page.waitForTimeout(50) }
  expect(seen.size).toBeGreaterThan(2)
  expect(errors).toEqual([])
})

test('a selection narrower than a long frame still plays', async ({ page }) => {
  // mixed.gif: red 0.1 s, then blue 2 s. Sizes are free to shrink to 0.1 s (the shortest frame),
  // so a selection can sit wholly inside the blue frame, with no frame start in it.
  await load(page, 'mixed.gif')
  await press(page, '#trim-start', 'ArrowRight', 2)
  await press(page, '#trim-end', 'Shift+ArrowLeft', 2)
  await expect(label(page)).toHaveText('0.2s – 0.3s (0.1s)')
  const f = out('narrow')
  await exportVideo(page, f)
  const p = probe(f)
  expect(p.duration).toBeGreaterThanOrEqual(3)
  const c = rgbAt(f, 540, 960, 0)
  expect(c[2]).toBeGreaterThan(200); expect(c[0]).toBeLessThan(60)
})
