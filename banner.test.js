import test from 'node:test'
import assert from 'node:assert/strict'
import { bannerSlice, scaleRange, defaultView, placeGif, clampView, frameDelay, loopCount, mux, muxParts, MAX_SEL, defaultTrim, clampTrim, gifSteps, videoSteps, stepsDuration, resolveLink } from './banner.js'

test('banner slices', () => {
  assert.deepEqual(bannerSlice(360), { y: 729, h: 462 })
  assert.ok(Math.abs(bannerSlice(430).h - 386.79) < 0.01)
  assert.ok(Math.abs(bannerSlice(393).h - 423.21) < 0.01)
  assert.ok(Math.abs(bannerSlice(412).y + bannerSlice(412).h / 2 - 960) < 1e-9)
})

test('scale range and default view', () => {
  assert.deepEqual(scaleRange(200, 100), { fit: 4.62, fill: 5.4, max: 21.6 })
  assert.deepEqual(defaultView(200, 100), { scale: 5.4, cx: 540, cy: 960 })
  assert.deepEqual(placeGif(200, 100, { scale: 5.4, cx: 540, cy: 960 }), { x: 0, y: 690, w: 1080, h: 540 })
})

test('extreme aspects cover the strip at fill', () => {
  for (const [gw, gh] of [[50, 400], [800, 50]]) {
    const r = placeGif(gw, gh, defaultView(gw, gh))
    assert.ok(r.x <= 0 && r.x + r.w >= 1080 && r.y <= 729 && r.y + r.h >= 1191)
    const f = placeGif(gw, gh, { ...defaultView(gw, gh), scale: scaleRange(gw, gh).fit })
    assert.ok(f.w <= 1080 + 1e-9 && f.h <= 462 + 1e-9 && Number.isFinite(f.x + f.y))
  }
})

test('clampView', () => {
  // 4320x2160 at scale 21.6: it may pan until an edge meets the strip's far edge
  assert.deepEqual(clampView({ scale: 100, cx: -50, cy: 5000 }, 200, 100), { scale: 21.6, cx: -50, cy: 1809 })
  assert.equal(clampView({ scale: 0.1, cx: 540, cy: 960 }, 200, 100).scale, 4.62)
  // a GIF no bigger than the strip keeps its centre inside the strip
  assert.deepEqual(clampView({ scale: 4.62, cx: -500, cy: 0 }, 200, 100), { scale: 4.62, cx: 0, cy: 729 })
})

test('every edge of a big GIF can be brought into the strip', () => {
  for (const [gw, gh, zoom] of [[270, 480, 1], [270, 480, 4], [480, 480, 4], [800, 50, 1]]) {
    const scale = scaleRange(gw, gh).fill * zoom
    const far = (cx, cy) => placeGif(gw, gh, clampView({ scale, cx, cy }, gw, gh))
    const within = (v, lo, hi) => v >= lo - 1e-9 && v <= hi + 1e-9
    const down = far(540, 1e9), up = far(540, -1e9), right = far(1e9, 960), left = far(-1e9, 960)
    assert.ok(within(down.y, 729, 1191), `${gw}x${gh}@${zoom}: top row can enter the strip (${down.y})`)
    assert.ok(within(up.y + up.h, 729, 1191), `${gw}x${gh}@${zoom}: bottom row can enter the strip (${up.y + up.h})`)
    assert.ok(within(right.x, 0, 1080), `${gw}x${gh}@${zoom}: left column can enter the frame (${right.x})`)
    assert.ok(within(left.x + left.w, 0, 1080), `${gw}x${gh}@${zoom}: right column can enter the frame (${left.x + left.w})`)
  }
})

test('timing', () => {
  assert.deepEqual([0, 10, 20, undefined].map(frameDelay), [100, 100, 20, 100])
  assert.deepEqual([1000, 2900, 3000, 10000].map(t => loopCount(t)), [3, 2, 1, 1])
})

// Locate a box by path, e.g. ['moov', 'trak', 'tkhd']; returns [bodyStart, end].
function findBox(b, path, start = 0, end = b.length) {
  const dv = new DataView(b.buffer, b.byteOffset)
  for (let p = start; p + 8 <= end; p += dv.getUint32(p)) {
    if (String.fromCharCode(...b.subarray(p + 4, p + 8)) !== path[0]) continue
    const body = [p + 8, p + dv.getUint32(p)]
    return path.length === 1 ? body : findBox(b, path.slice(1), ...body)
  }
  throw new Error('missing box ' + path.join('/'))
}

test('mux writes a consistent MP4', () => {
  const s = [{ data: new Uint8Array([1, 2, 3]), key: true, dur: 100 }, { data: new Uint8Array([4, 5]), key: false, dur: 100 }, { data: new Uint8Array([6]), key: false, dur: 50 }]
  const mp4 = mux(s, new Uint8Array([1, 100, 0, 40, 255]), 1080, 1920)
  const dv = new DataView(mp4.buffer)
  const u32 = p => dv.getUint32(p)
  const words = ([start, end]) => Array.from({ length: (end - start) / 4 }, (_, i) => u32(start + 4 * i))
  const stbl = ['moov', 'trak', 'mdia', 'minf', 'stbl']

  assert.equal(String.fromCharCode(...mp4.subarray(4, 8)), 'ftyp')
  const [stco] = findBox(mp4, [...stbl, 'stco'])
  assert.deepEqual(words([stco, stco + 8]), [0, 1])
  assert.deepEqual([...mp4.subarray(u32(stco + 8), u32(stco + 8) + 6)], [1, 2, 3, 4, 5, 6])
  assert.deepEqual(words(findBox(mp4, [...stbl, 'stsz'])), [0, 0, 3, 3, 2, 1])
  assert.deepEqual(words(findBox(mp4, [...stbl, 'stts'])), [0, 2, 2, 100, 1, 50])
  assert.deepEqual(words(findBox(mp4, [...stbl, 'stss'])), [0, 1, 1])
  const [mvhd] = findBox(mp4, ['moov', 'mvhd'])
  assert.deepEqual([u32(mvhd + 12), u32(mvhd + 16)], [1000, 250])
  const [tkhd] = findBox(mp4, ['moov', 'trak', 'tkhd'])
  assert.deepEqual([u32(tkhd + 76), u32(tkhd + 80)], [1080 * 65536, 1920 * 65536])
})

const near = (a, b) => Math.abs(a - b) < 1e-9
const trimIs = (got, [s, e]) => assert.ok(near(got.start, s) && near(got.end, e), JSON.stringify(got) + ' != ' + [s, e])
const ts = steps => steps.map(x => x.t)
const durs = steps => steps.map(x => x.dur)

test('defaultTrim', () => {
  assert.deepEqual(defaultTrim(5), { start: 0, end: 5 })
  assert.deepEqual(defaultTrim(100), { start: 0, end: MAX_SEL })
})

test('clampTrim', () => {
  const c = (a, b, lo, hi, m, how) => clampTrim({ start: a, end: b }, lo, hi, m, how)
  trimIs(c(2, 5, 0, 10, .1, 'end'), [2, 5])
  trimIs(c(10, 50, 0, 100, .1, 'end'), [20, 50])
  trimIs(c(5, 50, 0, 100, .1, 'start'), [5, 35])
  trimIs(c(4, 4.05, 0, 10, .1, 'end'), [4, 4.1])
  trimIs(c(4, 4.05, 0, 10, .1, 'start'), [3.95, 4.05])
  trimIs(c(8, 12, 0, 10, .1, 'both'), [6, 10])
  trimIs(c(-1, 3, 0, 10, .1, 'start'), [0, 3])
  trimIs(c(0, 1, 0, 0.05, .1, 'end'), [0, 0.05])
})

test('clampTrim rounds to whole ms so nudged GIF frames are kept', () => {
  let t = { start: 0, end: 5 }
  for (let i = 0; i < 3; i++) t = clampTrim({ start: t.start + 0.07, end: t.end }, 0, 14, 0.07, 'start')
  assert.equal(t.start, 0.21)
  const delays = Array(200).fill(70)
  assert.ok(gifSteps(delays, t.start, t.end, 1, false).some(s => s.t === 0.21))
})

test('clampTrim both: shifts up from below lo, shrinks to the window when too long', () => {
  const c = (a, b, lo, hi) => clampTrim({ start: a, end: b }, lo, hi, .1, 'both')
  trimIs(c(-3, 2, 0, 10), [0, 5])
  trimIs(c(-3, 20, 0, 10), [0, 10])
})

test('gifSteps', () => {
  const g = (d, a, b, sp, bn) => gifSteps(d, a, b, sp, bn)
  const four = [100, 100, 100, 100]
  assert.ok(ts(g(four, .1, .35, 1, false)).every((t, i) => near(t, [.1, .2, .3][i])))
  assert.deepEqual(durs(g(four, .1, .35, 1, false)), [100, 100, 100])
  assert.deepEqual(durs(g(four, .1, .35, 2, false)), [50, 50, 50])
  const b = ts(g(four, .1, .35, 1, true))
  assert.ok(b.length === 4 && b.every((t, i) => near(t, [.1, .2, .3, .2][i])))
  assert.equal(g([100], 0, .1, 1, true).length, 1)
  const m = g([20, 20, 20, 20], 0, 1, 2, false)
  assert.deepEqual(durs(m), [20, 20])
  assert.ok(near(m[1].t, .04))
  assert.deepEqual(g([20, 20, 20], 0, 1, 2, false), [{ t: 0, dur: 30 }])
  assert.deepEqual(durs(g([100, 100, 100], 0, 1, 1.5, false)), [67, 66, 67])
})

test('videoSteps', () => {
  const v = videoSteps(0, 1, 1, false)
  assert.equal(v.length, 30)
  assert.ok(near(v[1].t, 1 / 30))
  assert.equal(stepsDuration(v), 1000)
  const f = videoSteps(0, 1, 2, false)
  assert.equal(f.length, 15)
  assert.equal(stepsDuration(f), 500)
  const b = videoSteps(0, .2, 1, true)
  assert.equal(b.length, 10)
  assert.ok(ts(b).every((t, i) => near(t, [0, 1, 2, 3, 4, 5, 4, 3, 2, 1][i] / 30)))
  assert.ok(b.every(x => Number.isInteger(x.dur)))
})

test('muxParts', () => {
  const s = [{ data: new Uint8Array([1, 2, 3]), key: true, dur: 100 }, { data: new Uint8Array([4, 5]), key: false, dur: 100 }, { data: new Uint8Array([6]), key: false, dur: 50 }]
  const avcC = new Uint8Array([1, 100, 0, 40, 255])
  const parts = muxParts(s, avcC, 1080, 1920)
  assert.equal(parts.length, s.length + 3)
  assert.equal(parts[2], s[0].data)
  const flat = []
  for (const p of parts) flat.push(...p)
  assert.deepEqual(flat, [...mux(s, avcC, 1080, 1920)])
})

test('resolveLink', () => {
  const id = '3o7aCSPqXE5C6T8tBC', want = { url: `https://i.giphy.com/${id}.gif` }
  for (const u of [
    `https://giphy.com/gifs/funny-cat-${id}`,
    `https://giphy.com/gifs/${id}`,
    `https://www.giphy.com/gifs/funny-cat-${id}`,
    `https://media4.giphy.com/media/${id}/giphy.gif?cid=x`,
    `https://media.giphy.com/media/v1.Y2lk/${id}/giphy.gif`,
    `https://i.giphy.com/${id}.gif`,
    `https://giphy.com/stickers/funny-${id}`,
    `https://giphy.com/embed/${id}`,
    `https://media.giphy.com/media/${id}/200w.gif`,
    `  https://giphy.com/gifs/${id}  `,
  ]) assert.deepEqual(resolveLink(u), want, u)
  for (const u of ['https://media.tenor.com/HL_OJkbU77UAAAAM/hello-you-there.gif', 'https://example.com/a.mp4'])
    assert.deepEqual(resolveLink(u), { url: u })
  assert.deepEqual(resolveLink('https://tenor.com/view/hello-you-there-gif-2071601017406156725'),
    { error: "Tenor page links can't be opened here. Open the GIF, copy its image address (it starts with media.tenor.com), and paste that." })
  assert.deepEqual(resolveLink('https://m.tenor.com/view/x-gif-123'),
    { error: "Tenor page links can't be opened here. Open the GIF, copy its image address (it starts with media.tenor.com), and paste that." })
  for (const t of ['not a link', 'ftp://x/y.gif', 'https://giphy.com/gifs/'])
    assert.deepEqual(resolveLink(t), { error: "That doesn't look like a link." })
})

test('clampTrim never exceeds a non-whole-ms bound after rounding', () => {
  const t = clampTrim({ start: 0, end: 20 }, 0.0004, 9.9996, 0.07, 'end')
  assert.ok(t.end <= 9.9996 && t.start >= 0.0004, JSON.stringify(t))
})
