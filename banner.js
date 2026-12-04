// Banner geometry, GIF timing and the MP4 writer. Pure functions, shared by the page and the tests.

export const OUT_W = 1080, OUT_H = 1920, BANNER_DP = 154

// TikTok shows the profile background full width x 154dp, the video scaled to cover it and centred.
export const PHONES = [
  { w: 360, label: 'Small Android' },
  { w: 393, label: 'iPhone 15' },
  { w: 412, label: 'Pixel 8' },
  { w: 430, label: 'iPhone Pro Max' },
]

// Rows of the 1080x1920 post that a phone `phoneW` dp wide shows in its banner.
export function bannerSlice(phoneW) {
  const h = BANNER_DP * OUT_W / phoneW
  return { y: OUT_H / 2 - h / 2, h }
}

export const STRIP = bannerSlice(360) // the GIF lives here; narrowest phone shows all of it
export const SAFE = bannerSlice(430) // every phone shows this

export function scaleRange(gw, gh) {
  const fit = Math.min(OUT_W / gw, STRIP.h / gh), fill = Math.max(OUT_W / gw, STRIP.h / gh)
  return { fit, fill, max: 4 * fill }
}

export const defaultView = (gw, gh) => ({ scale: scaleRange(gw, gh).fill, cx: OUT_W / 2, cy: OUT_H / 2 })

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

// A big GIF pans until its far edge meets the strip's far edge, so every part of it can be shown;
// a GIF no bigger than the strip keeps its centre inside the strip.
export function clampView(view, gw, gh) {
  const { fit, max } = scaleRange(gw, gh)
  const scale = clamp(view.scale, fit, max), w = gw * scale, h = gh * scale
  return {
    scale,
    cx: clamp(view.cx, Math.min(0, OUT_W - w / 2), Math.max(OUT_W, w / 2)),
    cy: clamp(view.cy, Math.min(STRIP.y, STRIP.y + STRIP.h - h / 2), Math.max(STRIP.y + STRIP.h, STRIP.y + h / 2)),
  }
}

export function placeGif(gw, gh, { scale, cx, cy }) {
  const w = gw * scale, h = gh * scale
  return { x: cx - w / 2, y: cy - h / 2, w, h }
}

export const frameDelay = ms => ms >= 20 ? ms : 100 // browsers play tiny GIF delays at 100ms

export const loopCount = (totalMs, minMs = 3000) => Math.max(1, Math.ceil(minMs / totalMs))

// --- MP4 ---
const utf8 = new TextEncoder()
const cat = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length } return out }
const u8 = n => new Uint8Array([n])
const u16 = n => new Uint8Array([n >> 8 & 255, n & 255])
const u32 = n => new Uint8Array([n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255])
const str = s => utf8.encode(s)
const zeros = n => new Uint8Array(n)
const box = (type, ...parts) => { const body = cat(parts); return cat([u32(body.length + 8), str(type), body]) }
const full = (type, flags, ...parts) => box(type, u32(flags), ...parts) // version 0
const matrix = cat([0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].map(u32))

// samples: H.264 chunks in presentation order (no B-frames), dur in ms.
export function muxParts(samples, avcC, w, h) {
  const ftyp = box('ftyp', str('isom'), u32(512), str('isomiso2avc1mp41'))
  const mdatStart = ftyp.length + 8
  const dur = samples.reduce((n, s) => n + s.dur, 0)
  const stts = []
  for (const s of samples) { const last = stts.at(-1); if (last?.[1] === s.dur) last[0]++; else stts.push([1, s.dur]) }
  const keys = samples.flatMap((s, i) => s.key ? [i + 1] : [])

  const trak = box('trak',
    full('tkhd', 3, u32(0), u32(0), u32(1), u32(0), u32(dur), zeros(16), matrix, u32(w * 65536), u32(h * 65536)),
    box('mdia',
      full('mdhd', 0, u32(0), u32(0), u32(1000), u32(dur), u16(0x55c4), u16(0)),
      full('hdlr', 0, u32(0), str('vide'), zeros(12), u8(0)),
      box('minf', full('vmhd', 1, zeros(8)), box('dinf', full('dref', 0, u32(1), full('url ', 1))), box('stbl',
        full('stsd', 0, u32(1), box('avc1', zeros(6), u16(1), zeros(16), u16(w), u16(h), u32(0x480000), u32(0x480000), u32(0), u16(1), zeros(32), u16(24), u16(0xffff), box('avcC', avcC))),
        full('stts', 0, u32(stts.length), ...stts.flatMap(([c, d]) => [u32(c), u32(d)])),
        full('stss', 0, u32(keys.length), ...keys.map(u32)),
        full('stsz', 0, u32(0), u32(samples.length), ...samples.map(s => u32(s.data.length))),
        full('stsc', 0, u32(1), u32(1), u32(samples.length), u32(1)),
        full('stco', 0, u32(1), u32(mdatStart))))))

  const mvhd = full('mvhd', 0, u32(0), u32(0), u32(1000), u32(dur), u32(0x10000), u16(0x100), zeros(10), matrix, zeros(24), u32(2))
  const mdatSize = 8 + samples.reduce((n, s) => n + s.data.length, 0)
  return [ftyp, cat([u32(mdatSize), str('mdat')]), ...samples.map(s => s.data), box('moov', mvhd, trak)]
}

export const mux = (samples, avcC, w, h) => cat(muxParts(samples, avcC, w, h))

export const MAX_SEL = 30, WINDOW = 60, FPS = 30, SPEEDS = [0.5, 1, 1.5, 2]

export const defaultTrim = duration => ({ start: 0, end: Math.min(duration, MAX_SEL) })

// Keep the selection inside [lo, hi]; the edge named by `moved` wins, the other follows past MAX_SEL.
export function clampTrim(sel, lo, hi, minLen, moved) {
  const { start, end } = clampTrimRaw(sel, lo, hi, minLen, moved), ms = t => Math.round(t * 1000) / 1000 // whole ms: float drift would miss GIF frame starts
  return { start: Math.max(lo, ms(start)), end: Math.min(hi, ms(end)) } // rounding must not push past a non-whole-ms bound
}
function clampTrimRaw({ start, end }, lo, hi, minLen, moved) {
  if (hi - lo < minLen) return { start: lo, end: hi }
  if (moved === 'both') {
    const len = Math.min(end - start, hi - lo), s = clamp(start, lo, hi - len)
    return { start: s, end: s + len }
  }
  let s = clamp(start, lo, hi), e = clamp(end, lo, hi)
  if (moved === 'start') {
    s = Math.max(lo, Math.min(s, e - minLen)); e = Math.max(e, s + minLen)
    if (e - s > MAX_SEL) e = s + MAX_SEL
  } else {
    e = Math.min(hi, Math.max(e, s + minLen)); s = Math.min(s, e - minLen)
    if (e - s > MAX_SEL) s = e - MAX_SEL
  }
  return { start: s, end: e }
}

// items: [{ t, d }] with float d (ms) -> bounce, then integer durs from rounded cumulative ends.
function finishSteps(items, bounce) {
  const all = bounce ? [...items, ...items.slice(1, -1).reverse()] : items
  let cum = 0, prev = 0
  return all.map(({ t, d }) => { cum += d; const r = Math.round(cum); const dur = r - prev; prev = r; return { t, dur } })
}

export function gifSteps(delays, start, end, speed, bounce) {
  const groups = []
  let at = 0, acc = null
  for (const ms of delays) {
    const t = at / 1000
    at += ms
    if (t < start || t >= end) continue
    if (!acc) groups.push(acc = { t, d: 0 })
    acc.d += ms / speed
    if (acc.d >= 17) acc = null
  }
  if (acc && groups.length > 1) { groups.pop(); groups.at(-1).d += acc.d } // short tail joins previous
  return finishSteps(groups, bounce)
}

export function videoSteps(start, end, speed, bounce, fps = FPS) {
  const items = []
  for (let i = 0; start + i * speed / fps < end - 1e-9; i++) items.push({ t: start + i * speed / fps, d: 1000 / fps })
  return finishSteps(items, bounce)
}

export const stepsDuration = steps => steps.reduce((n, s) => n + s.dur, 0)

// Turns pasted text into a fetchable URL. GIPHY page links become i.giphy.com direct links.
export function resolveLink(text) {
  let u
  try { u = new URL(String(text).trim()) } catch { u = null }
  if (!u || !/^https?:$/.test(u.protocol)) return { error: "That doesn't look like a link." }
  const host = u.hostname.replace(/^www\./, '')
  const parts = u.pathname.split('/').filter(Boolean)
  const giphy = id => /^[A-Za-z0-9]+$/.test(id) ? { url: `https://i.giphy.com/${id}.gif` } : null
  if (/^(m\.)?tenor\.com$/.test(host)) return { error: "Tenor page links can't be opened here. Open the GIF, copy its image address (it starts with media.tenor.com), and paste that." }
  if (host === 'giphy.com' && ['gifs', 'stickers', 'embed'].includes(parts[0])) return !parts[1] ? { error: "That doesn't look like a link." } : giphy(parts[1].split('-').pop()) || { url: u.href }
  if (/^media\d*\.giphy\.com$/.test(host) && parts[0] === 'media' && parts.length >= 3) return giphy(parts.at(-2)) || { url: u.href }
  return { url: u.href }
}
