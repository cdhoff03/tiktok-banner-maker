import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DIR } from './fixtures.js'
import { exportVideo, probe } from './helpers.js'

const COPIED = 'Paste a link, or drop the file, since copied GIFs lose their animation.'
const BLOCKED = "That site doesn't let other sites load its files. Download it and drop it here instead."
const status = page => page.locator('#status')
const GIPHY = 'https://giphy.com/gifs/x-3o7aCSPqXE5C6T8tBC'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.route('https://i.giphy.com/**', r => r.fulfill({ body: readFileSync(DIR + 'red.gif'), contentType: 'image/gif', headers: { 'access-control-allow-origin': '*' } }))
})

// Build a File from a fixture in the page, then fire `type` on a target with it in a DataTransfer.
const fire = (page, type, fixture, mime, name = fixture) => page.evaluate(async ([type, fixture, mime, name]) => {
  const bytes = await (await fetch('/tests/.fixtures/' + fixture)).arrayBuffer()
  const dt = new DataTransfer()
  dt.items.add(new File([bytes], name, { type: mime }))
  if (type === 'drop') document.body.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }))
  document.body.dispatchEvent(type === 'drop' ? new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }) : new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
}, [type, fixture, mime, name])
const pasteText = (page, text) => page.evaluate(text => {
  const dt = new DataTransfer(); dt.setData('text/plain', text)
  document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
}, text)

test('dropping a file loads it', async ({ page }) => {
  await fire(page, 'drop', 'red.gif', 'image/gif')
  await expect(status(page)).toContainText('red.gif')
  await expect(page.locator('#work')).toBeVisible()
})
test('dropping a video loads it', async ({ page }) => {
  await fire(page, 'drop', 'clip.mp4', 'video/mp4')
  await expect(status(page)).toContainText('clip.mp4')
})
test('dropping a text file', async ({ page }) => {
  await page.evaluate(() => {
    const dt = new DataTransfer(); dt.items.add(new File(['hello'], 'a.txt', { type: 'text/plain' }))
    document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  })
  await expect(status(page)).toContainText('Choose a GIF or a video.')
})
test('dragging over the page marks it', async ({ page }) => {
  await page.evaluate(() => document.body.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true })))
  await expect(page.locator('body')).toHaveClass(/dragging/)
  await page.evaluate(() => document.body.dispatchEvent(new DragEvent('dragleave', { bubbles: true })))
  await expect(page.locator('body')).not.toHaveClass(/dragging/)
})
test('pasting a GIPHY link loads the GIF', async ({ page }) => {
  await pasteText(page, GIPHY)
  await expect(status(page)).toContainText('3o7aCSPqXE5C6T8tBC.gif')
})
test('link box loads a GIPHY link', async ({ page }) => {
  await expect(page.locator('#link')).toHaveAttribute('placeholder', 'Paste a GIPHY, Tenor or video link')
  await page.fill('#link', GIPHY)
  await page.click('#load-link')
  await expect(status(page)).toContainText('3o7aCSPqXE5C6T8tBC.gif')
})
test('Tenor page link explains', async ({ page }) => {
  await page.fill('#link', 'https://tenor.com/view/x-gif-123')
  await page.click('#load-link')
  await expect(status(page)).toContainText("Tenor page links can't be opened here.")
})
test('blocked site advice', async ({ page }) => {
  await page.route('https://example.com/**', r => r.abort())
  await page.fill('#link', 'https://example.com/a.gif')
  await page.click('#load-link')
  await expect(status(page)).toHaveText(BLOCKED)
})
test('link over 100 MB is refused', async ({ page }) => {
  await page.route('https://example.com/**', r => r.fulfill({ body: 'x', headers: { 'access-control-allow-origin': '*', 'content-length': String(101 * 1024 * 1024) } }).catch(() => {}))
  await page.fill('#link', 'https://example.com/a.gif')
  await page.click('#load-link')
  await expect(status(page)).toHaveText('That file is over 100 MB. Download it and drop it here instead.')
})
test('pasted still image explains', async ({ page }) => {
  await fire(page, 'paste', 'red.gif', 'image/png', 'image.png')
  await expect(status(page)).toHaveText(COPIED)
})
test('pasting a real GIF file loads it', async ({ page }) => {
  await fire(page, 'paste', 'red.gif', 'image/gif')
  await expect(status(page)).toContainText('red.gif')
})
test('loading locks export until the file is ready', async ({ page }) => {
  await page.setInputFiles('#pick', DIR + 'red.gif')
  await expect(status(page)).toContainText('red.gif')
  await expect(page.locator('#export')).toBeEnabled()
  await page.setInputFiles('#pick', DIR + 'long.mp4')
  await expect(page.locator('#export')).toBeDisabled()
  await expect(status(page)).toContainText('long.mp4')
  await expect(page.locator('#export')).toBeEnabled()
})
test('drop and link loading are ignored while exporting', async ({ page }) => {
  await page.setInputFiles('#pick', DIR + 'long.gif')
  await expect(status(page)).toContainText('long.gif')
  await page.click('#export')
  await expect(page.locator('#export')).toBeDisabled()
  await expect(page.locator('#load-link')).toBeDisabled()
  await fire(page, 'drop', 'red.gif', 'image/gif')
  await pasteText(page, GIPHY)
  await page.fill('#link', GIPHY, { force: true }).catch(() => {})
  await page.locator('#load-link').click({ force: true, noWaitAfter: true })
  await page.locator('#link').press('Enter').catch(() => {})
  await expect(status(page)).toContainText('Making video')
  await page.locator('#download:not([hidden])').waitFor()
  await expect(status(page)).toHaveText('Video ready. Save it, then post it on TikTok.')
  const f = join(tmpdir(), `tiktok-banner-${process.pid}-input.mp4`)
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#download')])
  await dl.saveAs(f)
  expect(probe(f).frames).toBe(200)
})
test('link box fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
test('non-link text shows the copy, not a browser bubble', async ({ page }) => {
  await page.fill('#link', 'not a link')
  await page.click('#load-link')
  await expect(status(page)).toHaveText("That doesn't look like a link.")
})
test('a malformed % escape in the link still loads', async ({ page }) => {
  const errors = []
  page.on('pageerror', e => errors.push(e))
  await page.route('https://example.com/**', r => r.fulfill({ body: readFileSync(DIR + 'red.gif'), contentType: 'image/gif', headers: { 'access-control-allow-origin': '*' } }))
  await page.fill('#link', 'https://example.com/a%zz.gif')
  await page.click('#load-link')
  await expect(status(page)).toContainText('a%zz.gif')
  expect(errors).toEqual([])
})
