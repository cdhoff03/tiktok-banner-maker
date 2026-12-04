import { test, expect } from '@playwright/test'
import { OUT } from './fixtures.js'
import { load, px, probe } from './helpers.js'

const label = page => page.locator('#trim-label')
test.beforeEach(async ({ page }) => { await page.goto('/') })

test('grabbing the end handle does not jump it', async ({ page }) => {
  await load(page, 'long.gif')
  await expect(label(page)).toContainText('0.0s – 8.0s')
  await page.locator('#trim-end').scrollIntoViewIfNeeded()
  const b = await page.locator('#trim-end').boundingBox(), y = b.y + b.height / 2
  await page.mouse.move(b.x + b.width / 2, y); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 + 1, y); await page.waitForTimeout(200)
  await expect(label(page)).toContainText('0.0s – 8.0s')
  await page.mouse.up()
})

test('a tap just outside the visible handle still grabs it', async ({ page }) => {
  await load(page, 'long.gif')
  await page.locator('#trim-end').scrollIntoViewIfNeeded()
  const b = await page.locator('#trim-end').boundingBox(), y = b.y + b.height / 2
  await page.mouse.move(b.x + b.width + 8, y); await page.mouse.down(); await page.mouse.move(b.x + b.width + 8 - 60, y)
  await page.mouse.up()
  const t = await label(page).textContent()
  expect(t).toMatch(/^0\.0s – [0-7]\./)
})

test('a file pasted into the link box loads; text does not', async ({ page }) => {
  await page.evaluate(async () => {
    const dt = new DataTransfer(); dt.setData('text/plain', 'https://i.giphy.com/x.gif')
    document.getElementById('link').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  })
  await page.waitForTimeout(300)
  await expect(page.locator('#status')).toHaveText('')
  await page.evaluate(async () => {
    const bytes = await (await fetch('/tests/.fixtures/red.gif')).arrayBuffer(), dt = new DataTransfer()
    dt.items.add(new File([bytes], 'red.gif', { type: 'image/gif' }))
    document.getElementById('link').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  })
  await expect(page.locator('#status')).toContainText('red.gif')
})

test('speed and loop rows are labelled and Normal/Bounce stay together', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await load(page, 'red.gif')
  await expect(page.getByRole('radiogroup', { name: 'Loop' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Speed' })).toBeVisible()
  await expect(page.locator('.opts')).toContainText('Speed')
  const a = await page.locator('input[value=normal]').boundingBox(), c = await page.locator('input[value=bounce]').boundingBox()
  expect(Math.abs(a.y - c.y)).toBeLessThan(4)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('trim sliders: rounded values, valuetext, Up/Down keys, group role', async ({ page }) => {
  await load(page, 'long.gif')
  await expect(page.locator('#trim')).toHaveAttribute('role', 'group')
  await page.locator('#trim-start').focus()
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
  const now = await page.locator('#trim-start').getAttribute('aria-valuenow')
  expect(now).toMatch(/^\d+(\.\d)?$/)
  expect(await page.locator('#trim-start').getAttribute('aria-valuetext')).toMatch(/ seconds$/)
  await page.locator('#trim-end').focus()
  await page.keyboard.press('Shift+ArrowLeft')
  const before = await label(page).textContent()
  await page.keyboard.press('Shift+ArrowUp')
  expect(await label(page).textContent()).not.toBe(before)
  const mid = await label(page).textContent()
  await page.keyboard.press('Shift+ArrowDown')
  expect(await label(page).textContent()).not.toBe(mid)
})

test('a video that opens but will not decode says so', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(e))
  await load(page, 'cut.mp4')
  await expect(page.locator('#status')).toHaveText('cut.mp4: This video is damaged or incomplete. Try another file.', { timeout: 10000 })
  expect(errs).toEqual([])
})

// --- trim / playback polish ---
const box = (page, sel) => page.locator(sel).boundingBox()
const drag = async (page, x, y, dx) => { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y); await page.mouse.move(x + dx, y) }
const canvasData = page => page.locator('#editor').evaluate(c => c.toDataURL())

test('short selection body can be dragged', async ({ page }) => {
  await load(page, 'long.gif')
  await page.locator('#trim-end').focus()
  for (let i = 0; i < 7; i++) await page.keyboard.press('Shift+ArrowLeft')
  await expect(label(page)).toContainText('0.0s – 1.0s (1.0s)')
  const b = await box(page, '#trim-sel')
  await drag(page, b.x + b.width / 2, b.y + b.height / 2, 60)
  await page.mouse.up()
  const t = await label(page).textContent()
  expect(t).toMatch(/\(1\.0s\)$/)
  expect(t).not.toMatch(/^0\.0s/)
})

test('handles at the bar ends are still grabbable', async ({ page }) => {
  await load(page, 'long.gif')
  await page.locator('#trim-end').scrollIntoViewIfNeeded()
  const s = await box(page, '#trim-start'), e = await box(page, '#trim-end'), y = s.y + s.height / 2
  await drag(page, e.x + e.width + 6, y, -60); await page.mouse.up()
  expect(await label(page).textContent()).toMatch(/^0\.0s – [0-7]\./)
  await drag(page, s.x - 6, y, 40); await page.mouse.up()
  expect(await label(page).textContent()).not.toMatch(/^0\.0s/)
})

test("hit area doesn't steal taps above or below the bar", async ({ page }) => {
  await load(page, 'long.gif')
  await page.locator('#trim-end').scrollIntoViewIfNeeded()
  const bar = await box(page, '#trim'), e = await box(page, '#trim-end')
  for (const y of [bar.y - 6, bar.y + bar.height + 6]) {
    await drag(page, e.x + e.width / 2, y, -60); await page.mouse.up()
    await expect(label(page)).toContainText('0.0s – 8.0s')
  }
})

test('end-handle drag previews a frame inside the selection', async ({ page }) => {
  await load(page, 'ramp.gif')
  await page.locator('#trim-end').focus()
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft')
  await expect(label(page)).toContainText('0.0s – 0.5s')
  const e = await box(page, '#trim-end'), y = e.y + e.height / 2
  await page.mouse.move(e.x + e.width / 2, y); await page.mouse.down()
  await page.mouse.move(e.x + e.width / 2 + 3, y); await page.mouse.move(e.x + e.width / 2, y)
  await expect.poll(async () => (await px(page, '#editor', 0.5, 0.5))[0], { timeout: 3000 }).toBeLessThan(108)
  expect(Math.abs((await px(page, '#editor', 0.5, 0.5))[0] - 100)).toBeLessThanOrEqual(8)
  await page.mouse.up()
})

test('second pointer on the trim bar is ignored', async ({ page }) => {
  await load(page, 'long.gif')
  await page.evaluate(() => {
    const ev = (id, type, pointerId, clientX) => document.getElementById(id).dispatchEvent(new PointerEvent(type, { pointerId, clientX, clientY: 0, bubbles: true }))
    const s = document.getElementById('trim-start').getBoundingClientRect().x, e = document.getElementById('trim-end').getBoundingClientRect().x
    ev('trim-end', 'pointerdown', 1, e)
    ev('trim-start', 'pointerdown', 2, s)
    ev('trim-start', 'pointermove', 2, s + 80)
    ev('trim-start', 'pointerup', 2, s + 80)
    ev('trim-end', 'pointermove', 1, e - 80)
  })
  const t = await label(page).textContent()
  expect(t).toMatch(/^0\.0s – [0-7]\./)
})

test('releasing Where off the slider at its starting value restarts playback', async ({ page }) => {
  await load(page, 'seventy.gif')
  await page.locator('#where').scrollIntoViewIfNeeded()
  const b = await box(page, '#where'), y = b.y + b.height / 2, x0 = b.x + 8
  await page.mouse.move(x0, y); await page.mouse.down()
  await page.mouse.move(x0 + 80, y); await page.mouse.move(x0, y); await page.mouse.move(x0, y + 150)
  await page.mouse.up()
  const x = async () => (await page.locator('#trim-playhead').boundingBox()).x
  const before = await x()
  await page.waitForTimeout(2500)
  expect(await x()).toBeGreaterThan(before)
})

test('hidden tab pauses preview; export unaffected', async ({ page }) => {
  const vis = hidden => page.evaluate(h => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h })
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => h ? 'hidden' : 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
  await load(page, 'test.gif')
  await vis(true)
  await page.waitForTimeout(300)
  const a = await canvasData(page)
  await page.waitForTimeout(800)
  expect(await canvasData(page)).toBe(a)
  await vis(false)
  await expect.poll(() => canvasData(page)).not.toBe(a)
  // export started before hiding still completes
  const ref = OUT + 'hidden.mp4'
  await page.click('#export')
  await expect(page.locator('#status')).toContainText('Making video') // hide while the export is really running
  await vis(true)
  await page.locator('#download:not([hidden])').waitFor({ timeout: 120_000 })
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#download')])
  await dl.saveAs(ref)
  expect(probe(ref).frames).toBe(40) // 20 frames, repeated to reach 3 s
  await vis(false)
})

test("trim drag released during export doesn't restart the player", async ({ page }) => {
  await load(page, 'long.gif')
  await page.locator('#trim-end').scrollIntoViewIfNeeded()
  const e = await box(page, '#trim-end'), y = e.y + e.height / 2
  await page.mouse.move(e.x + e.width / 2, y); await page.mouse.down(); await page.mouse.move(e.x + e.width / 2 - 20, y)
  await expect(label(page)).not.toContainText('– 8.0s')
  await page.evaluate(() => document.getElementById('export').click())
  await expect(page.locator('#status')).toContainText('Making video')
  const x = async () => (await page.locator('#trim-playhead').boundingBox()).x
  const before = await x() // the drag parked it at the preview time
  await page.mouse.up()
  await page.waitForTimeout(700)
  expect(await x()).toBe(before)
  await expect(page.locator('#status')).toContainText('Making video')
})

test('a drag started before the export does not move the selection during it', async ({ page }) => {
  await load(page, 'long.gif')
  await page.locator('#trim-end').scrollIntoViewIfNeeded()
  const b = await page.locator('#trim-end').boundingBox(), y = b.y + b.height / 2
  await page.mouse.move(b.x + b.width / 2, y); await page.mouse.down()
  await page.evaluate(() => document.getElementById('export').click()) // export while the handle is held
  await expect(page.locator('#export')).toBeDisabled()
  const before = await label(page).textContent()
  await page.mouse.move(b.x + b.width / 2 - 80, y)
  await page.waitForTimeout(200)
  await expect(label(page)).toHaveText(before)
  await page.mouse.up()
  await page.locator('#download:not([hidden])').waitFor()
})
