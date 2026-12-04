import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

export const DIR = fileURLToPath(new URL('./.fixtures/', import.meta.url))
export const OUT = tmpdir() + '/tiktok-banner-tests/' // exported MP4s; removed in global teardown

const h264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p']

// In order: later entries may read earlier ones.
const files = {
  'red.gif': ['-f', 'lavfi', '-i', 'color=red:s=200x100:r=4', '-t', '0.5'],
  'red1.gif': ['-f', 'lavfi', '-i', 'color=red:s=200x100:r=25', '-frames:v', '1'],
  'tall.gif': ['-f', 'lavfi', '-i', 'color=blue:s=50x400:r=4', '-t', '0.5'],
  'test.gif': ['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10', '-t', '2'],
  'long.gif': ['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25', '-t', '8'],
  'ramp.gif': ['-f', 'lavfi', '-i', 'color=black:s=64x64:r=10', '-t', '1', '-vf', "geq=lum='N*25':cb=128:cr=128"],
  'forty.gif': ['-f', 'lavfi', '-i', 'color=green:s=16x16:r=2', '-t', '40'],
  'seventy.gif': ['-f', 'lavfi', '-i', 'color=green:s=16x16:r=1', '-t', '70'],
  'big.gif': ['-f', 'lavfi', '-i', 'testsrc=size=1080x1080:rate=25', '-t', '2'],
  'clip.mp4': ['-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30', '-t', '5', ...h264, '-g', '60'],
  // Starts at video black (Y 16): limited-range H.264 shows every Y <= 16 as black, so N*4 alone repeats frames 0-4
  'counter.mp4': ['-f', 'lavfi', '-i', 'color=black:s=160x120:r=30', '-t', '2', '-vf', "geq=lum='min(255,16+N*4)':cb=128:cr=128", ...h264, '-g', '30'],
  'offset.mp4': ['-i', DIR + 'clip.mp4', '-c', 'copy', '-output_ts_offset', '1.5'],
  'upright.mp4': ['-f', 'lavfi', '-i', 'color=blue:s=320x240:r=30', '-t', '1', '-vf', 'drawbox=x=0:y=0:w=320:h=120:color=red:t=fill', ...h264],
  // -display_rotation is counter-clockwise: players show red on the left, blue on the right
  'rotated.mp4': ['-display_rotation', '90', '-i', DIR + 'upright.mp4', '-c', 'copy'],
  'long.mp4': ['-f', 'lavfi', '-i', 'color=gray:s=64x48:r=5', '-t', '180', ...h264],
  'mpeg4.mp4': ['-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30', '-t', '1', '-c:v', 'mpeg4'],
  'audio.m4a': ['-f', 'lavfi', '-i', 'sine', '-t', '2'],
  'clip.webm': ['-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30', '-t', '2', '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p'],
}

const RECIPES = DIR + '.recipes.json'

export default function setup() {
  mkdirSync(DIR, { recursive: true }); mkdirSync(OUT, { recursive: true })
  const known = existsSync(RECIPES) ? JSON.parse(readFileSync(RECIPES, 'utf8')) : {}
  // Each fixture is rebuilt when its recipe string (ffmpeg args or the generating code) changed or the file is gone.
  const make = (name, recipe, build) => {
    if (known[name] === recipe && existsSync(DIR + name)) return
    build(); known[name] = recipe
  }
  const ff = (...a) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...a])
  for (const [name, args] of Object.entries(files)) make(name, args.join(' ') + args.filter(a => a.startsWith(DIR)).map(a => ' ' + known[a.slice(DIR.length)]).join(''), () => ff(...args, DIR + name))
  // mixed.gif: a red frame of 0.1 s then a blue frame of 2 s (ffmpeg can't set uneven delays, so patch them in)
  make('mixed.gif', 'v1', () => {
    ff('-f', 'lavfi', '-i', 'color=red:s=16x16:r=2', '-t', '1', '-vf', "geq=r='if(eq(N,0),255,0)':g=0:b='if(eq(N,0),0,255)'", DIR + 'mixed.gif')
    const buf = readFileSync(DIR + 'mixed.gif'), delays = [10, 200]
    for (let i = 0, n = 0; i < buf.length - 6; i++)
      if (buf[i] === 0x21 && buf[i + 1] === 0xf9 && buf[i + 2] === 4) buf.writeUInt16LE(delays[n++], i + 4)
    writeFileSync(DIR + 'mixed.gif', buf)
  })
  make('bad.gif', 'v1', () => writeFileSync(DIR + 'bad.gif', 'not a gif'))
  // photo.heic: how an iPhone photo starts (ftyp brand heic, a meta box, no moov). Mediabunny reads it as an MP4.
  const box = (type, body) => Buffer.concat([Buffer.from([0, 0, 0, 8 + body.length]), Buffer.from(type), body])
  make('photo.heic', 'v1', () => writeFileSync(DIR + 'photo.heic', Buffer.concat([box('ftyp', Buffer.from('heic\0\0\0\0mif1heic')), box('meta', Buffer.alloc(4)), box('mdat', Buffer.alloc(64))])))
  // truncated.mp4: the first half of clip.mp4, which loses the moov box at its end
  make('truncated.mp4', 'v1 ' + known['clip.mp4'], () => { const buf = readFileSync(DIR + 'clip.mp4'); writeFileSync(DIR + 'truncated.mp4', buf.subarray(0, buf.length >> 1)) })
  // clip.mp4 with moov at the front (faststart), rebuilt on demand so no fixture depends on another's leftovers
  const fast = () => {
    ff('-i', DIR + 'clip.mp4', '-c', 'copy', '-movflags', '+faststart', DIR + 'fast.tmp.mp4')
    const buf = readFileSync(DIR + 'fast.tmp.mp4'); rmSync(DIR + 'fast.tmp.mp4'); return buf
  }
  // cut.mp4: faststart clip with the middle of its video data wiped. It opens (the last packet is intact, and a
  // plainly truncated file would not open at all) but cannot be decoded past the damage.
  make('cut.mp4', 'v1 ' + known['clip.mp4'], () => {
    const buf = fast()
    buf.fill(0, buf.length * 0.35 | 0, buf.length * 0.85 | 0)
    writeFileSync(DIR + 'cut.mp4', buf)
  })
  // cutoff.mp4: faststart clip, then only the first half of the file (a download that stopped)
  make('cutoff.mp4', 'v1 ' + known['clip.mp4'], () => { const buf = fast(); writeFileSync(DIR + 'cutoff.mp4', buf.subarray(0, buf.length >> 1)) })
  writeFileSync(RECIPES, JSON.stringify(known, null, 2))
  return () => rmSync(OUT, { recursive: true, force: true })
}
