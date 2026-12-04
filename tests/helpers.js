import { execFileSync } from 'node:child_process'
import { DIR } from './fixtures.js'

export async function load(page, name) {
  await page.setInputFiles('#pick', DIR + name)
  await page.locator('#status').filter({ hasText: name }).waitFor()
}

// Pixel of a canvas at fractional position (fx, fy) -> [r, g, b, a]
export const px = (page, selector, fx, fy, index = 0) =>
  page.locator(selector).nth(index).evaluate((c, [fx, fy]) =>
    [...c.getContext('2d').getImageData(Math.min(c.width - 1, Math.floor(fx * c.width)), Math.min(c.height - 1, Math.floor(fy * c.height)), 1, 1).data], [fx, fy])

export async function exportVideo(page, outPath) {
  await page.click('#export')
  await page.locator('#download:not([hidden])').waitFor()
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#download')])
  await dl.saveAs(outPath)
}

export function probe(path) {
  const out = (...a) => execFileSync('ffprobe', ['-v', 'error', ...a, path]).toString().trim()
  const [codec, width, height, frames] = out('-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height,nb_read_frames', '-of', 'csv=p=0').split(',')
  const duration = out('-show_entries', 'format=duration', '-of', 'csv=p=0')
  return { codec, width: +width, height: +height, frames: +frames, duration: +duration }
}

// Gray value of pixel (x, y) in every frame
export const grayAt = (path, x, y) =>
  [...execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-vf', `crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 26 })]

export const rgbAt = (path, x, y, frame = 0) =>
  [...execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-vf', `select=eq(n\\,${frame}),format=rgb24,crop=1:1:${x}:${y}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])]
