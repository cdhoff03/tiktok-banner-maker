import test from 'node:test'
import assert from 'node:assert/strict'
import { bannerSlice, scaleRange, defaultView, placeGif, clampView, frameDelay, loopCount, mux } from './banner.js'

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
