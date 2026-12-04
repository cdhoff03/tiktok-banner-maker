import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { DIR, OUT } from './fixtures.js'
import { exportVideo, load, probe } from './helpers.js'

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
  let release
  const held = new Promise(r => { release = r })
  await page.route('https://example.com/**', async r => { await held; await r.fulfill({ body: readFileSync(DIR + 'red.gif'), contentType: 'image/gif', headers: { 'access-control-allow-origin': '*' } }) })
  await page.fill('#link', 'https://example.com/b.gif')
  await page.click('#load-link')
  await expect(status(page)).toHaveText('Fetching link…')
  await expect(page.locator('#export')).toBeDisabled()
  release()
  await expect(status(page)).toContainText('b.gif')
  await expect(page.locator('#export')).toBeEnabled()
})
test('drop and link loading are ignored while exporting', async ({ page }) => {
  let hits = 0
  page.on('request', r => { if (r.url().includes('giphy.com')) hits++ })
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
  await dropLink(page, GIPHY)
  await expect(status(page)).toContainText('Making video')
  await page.locator('#download:not([hidden])').waitFor()
  expect(hits).toBe(0)
  await expect(status(page)).toHaveText('Video ready. Save it, then post it on TikTok.')
  const f = OUT + 'input.mp4'
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#download')])
  await dl.saveAs(f)
  expect(probe(f).frames).toBe(200)
})
test('link box fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await load(page, 'red.gif')
  await expect(page.locator('#work')).toBeVisible()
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

const dropLink = (page, url, type = 'text/uri-list') => page.evaluate(([url, type]) => {
  const dt = new DataTransfer(); dt.setData(type, type === 'text/uri-list' ? `# comment\n${url}\n` : url)
  document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
}, [url, type])
const dragEv = (page, type, sel = 'body') => page.evaluate(([type, sel]) => document.querySelector(sel).dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true })), [type, sel])
const OK = { 'access-control-allow-origin': '*' }

// A fetch for https://stream.test/** whose body the test feeds by hand (Playwright's fulfill can't trickle bytes
// and always sets content-length). Needs a reload after install so the init script runs.
async function streamStub(page, { clock = false, holdHeaders = false } = {}) {
  if (clock) await page.clock.install()
  await page.addInitScript(hold => {
    const real = fetch, abort = () => new DOMException('Aborted', 'AbortError')
    window.fetch = (u, o) => !String(u).startsWith('https://stream.test/') ? real(u, o) : new Promise((resolve, reject) => {
      if (o?.signal?.aborted) return reject(abort())
      o?.signal?.addEventListener('abort', () => reject(abort())) // no-op once the headers are in
      const respond = () => resolve(new Response(new ReadableStream({
        start: c => { window.__ctl = c; o?.signal?.addEventListener('abort', () => c.error(abort())) }
      }), { headers: { 'content-type': 'image/gif' } }))
      if (hold) window.__respond = respond; else respond()
    })
  }, holdHeaders)
  await page.reload()
}
const feed = (page, n) => page.evaluate(n => __ctl.enqueue(new Uint8Array(n)), n)

test('404 link says it didn\'t work', async ({ page }) => {
  await page.route('https://example.com/**', r => r.fulfill({ status: 404, body: 'no', headers: OK }))
  await page.fill('#link', 'https://example.com/a.gif')
  await page.click('#load-link')
  await expect(status(page)).toHaveText("That link didn't work (error 404). Check it, or download the file and drop it here instead.")
  await expect(page.locator('#load-link')).toBeEnabled()
})
test('stalled link times out', async ({ page }) => {
  await page.clock.install()
  await page.reload()
  await page.route('https://example.com/**', () => {}) // never answers
  await page.fill('#link', 'https://example.com/a.gif')
  await page.click('#load-link')
  await expect(status(page)).toHaveText('Fetching link…')
  await page.clock.runFor(20_000)
  await expect(status(page)).toHaveText('That link stopped responding. Try again, or download the file and drop it here instead.')
  await expect(page.locator('#load-link')).toBeEnabled()
  await expect(page.locator('#link')).toBeEnabled()
})
test('slow but steady link is not cut off', async ({ page }) => {
  await streamStub(page, { clock: true })
  await page.fill('#link', 'https://stream.test/slow.gif')
  await page.click('#load-link')
  const gif = [...readFileSync(DIR + 'red.gif')], k = Math.ceil(gif.length / 4)
  for (let i = 0; i < 4; i++) {
    await page.clock.runFor(15_000) // 60 s in all, no gap over 20 s
    await page.evaluate(b => __ctl.enqueue(new Uint8Array(b)), gif.slice(i * k, (i + 1) * k))
  }
  await page.evaluate(() => __ctl.close())
  await expect(status(page)).toContainText('slow.gif')
  await expect(page.locator('#work')).toBeVisible()
})
test('link that stalls after the first chunk times out', async ({ page }) => {
  await streamStub(page, { clock: true })
  await page.fill('#link', 'https://stream.test/stall.gif')
  await page.click('#load-link')
  await page.clock.runFor(15_000)
  await feed(page, 100)
  await page.clock.runFor(15_000)
  await feed(page, 100)
  await page.clock.runFor(20_000) // nothing more
  await expect(status(page)).toHaveText('That link stopped responding. Try again, or download the file and drop it here instead.')
  await expect(page.locator('#load-link')).toBeEnabled()
  await expect(page.locator('#link')).toBeEnabled()
})
test('headers at 19 s and the first byte at 21 s is not cut off', async ({ page }) => {
  await streamStub(page, { clock: true, holdHeaders: true })
  await page.fill('#link', 'https://stream.test/late.gif')
  await page.click('#load-link')
  await page.clock.runFor(19_000)
  await page.evaluate(() => __respond())
  await page.clock.runFor(2_000)
  await page.evaluate(b => { __ctl.enqueue(new Uint8Array(b)); __ctl.close() }, [...readFileSync(DIR + 'red.gif')])
  await expect(status(page)).toContainText('late.gif')
  await expect(page.locator('#work')).toBeVisible()
})
test('fetch shows progress in MB', async ({ page }) => {
  await streamStub(page)
  await page.fill('#link', 'https://stream.test/p.gif')
  await page.click('#load-link')
  await feed(page, 1.5 * 1024 * 1024)
  await expect(status(page)).toHaveText(/^Fetching link… \d+\.\d MB$/)
  await expect(status(page)).toHaveText('Fetching link… 1.5 MB')
})
test('streamed download over 100 MB is refused', async ({ page }) => {
  await streamStub(page)
  await page.fill('#link', 'https://stream.test/big.gif')
  await page.click('#load-link')
  for (let i = 0; i < 101; i++) await feed(page, 1024 * 1024 + (i ? 0 : 1)).catch(() => {}) // the refusal aborts the fetch, which now errors the stream
  await expect(status(page)).toHaveText('That file is over 100 MB. Download it and drop it here instead.')
  await expect(page.locator('#load-link')).toBeEnabled()
})
test('Enter in the link box loads', async ({ page }) => {
  await page.fill('#link', GIPHY)
  await page.press('#link', 'Enter')
  await expect(status(page)).toContainText('3o7aCSPqXE5C6T8tBC.gif')
})
test('dragging a link from another tab loads it', async ({ page }) => {
  await dropLink(page, GIPHY)
  await expect(status(page)).toContainText('3o7aCSPqXE5C6T8tBC.gif')
})
test('a dropped image file with a link uses the link', async ({ page }) => {
  await page.evaluate(() => {
    const dt = new DataTransfer()
    dt.items.add(new File([new Uint8Array(8)], 'x.png', { type: 'image/png' }))
    dt.setData('text/uri-list', 'https://giphy.com/gifs/x-3o7aCSPqXE5C6T8tBC')
    document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  })
  await expect(status(page)).toContainText('3o7aCSPqXE5C6T8tBC.gif')
})
test('a dropped image file alone is refused', async ({ page }) => {
  await page.evaluate(() => {
    const dt = new DataTransfer()
    dt.items.add(new File([new Uint8Array(8)], 'x.png', { type: 'image/png' }))
    document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  })
  await expect(status(page)).toHaveText('x.png: Choose a GIF or a video.')
})
test('dragged plain text link loads', async ({ page }) => {
  await dropLink(page, GIPHY, 'text/plain')
  await expect(status(page)).toContainText('3o7aCSPqXE5C6T8tBC.gif')
})
test('drag outline not shown while exporting', async ({ page }) => {
  await page.setInputFiles('#pick', DIR + 'long.gif')
  await expect(status(page)).toContainText('long.gif')
  await page.click('#export')
  await expect(page.locator('#export')).toBeDisabled()
  await dragEv(page, 'dragenter'); await dragEv(page, 'dragover')
  await expect(page.locator('body')).not.toHaveClass(/dragging/)
  await page.locator('#download:not([hidden])').waitFor()
})
test('dragend clears a stuck drag outline', async ({ page }) => {
  await dragEv(page, 'dragenter'); await dragEv(page, 'dragenter', '#link')
  await expect(page.locator('body')).toHaveClass(/dragging/)
  await dragEv(page, 'dragend')
  await expect(page.locator('body')).not.toHaveClass(/dragging/)
})
test("dragleave over child elements doesn't flicker", async ({ page }) => {
  const body = page.locator('body')
  await dragEv(page, 'dragenter')
  await dragEv(page, 'dragenter', '#link')
  await dragEv(page, 'dragleave', '#link')
  expect(await body.evaluate(b => b.classList.contains('dragging'))).toBe(true) // no dragover in between
  await dragEv(page, 'dragover')
  await expect(body).toHaveClass(/dragging/)
  await dragEv(page, 'dragleave')
  await expect(body).not.toHaveClass(/dragging/)
  await dragEv(page, 'dragenter'); await dragEv(page, 'drop')
  await expect(body).not.toHaveClass(/dragging/)
})
