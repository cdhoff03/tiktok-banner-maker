import { test, expect } from '@playwright/test'
import { DIR } from './fixtures.js'
import { load } from './helpers.js'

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
  const errs = []; page.on('pageerror', e => errs.push(e)); page.on('console', m => console.log('CON', m.text()))
  await load(page, 'cut.mp4')
  await expect(page.locator('#status')).toHaveText('cut.mp4: This video is damaged or incomplete. Try another file.', { timeout: 10000 })
  expect(errs).toEqual([])
})
