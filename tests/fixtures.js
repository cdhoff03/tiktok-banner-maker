import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

export const DIR = new URL('./.fixtures/', import.meta.url).pathname

const gifs = {
  'red.gif': ['-f', 'lavfi', '-i', 'color=red:s=200x100:r=4', '-t', '0.5'],
  'red1.gif': ['-f', 'lavfi', '-i', 'color=red:s=200x100:r=25', '-frames:v', '1'],
  'tall.gif': ['-f', 'lavfi', '-i', 'color=blue:s=50x400:r=4', '-t', '0.5'],
  'test.gif': ['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10', '-t', '2'],
  'long.gif': ['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25', '-t', '8'],
  'ramp.gif': ['-f', 'lavfi', '-i', 'color=black:s=64x64:r=10', '-t', '1', '-vf', "geq=lum='N*25':cb=128:cr=128"],
  'forty.gif': ['-f', 'lavfi', '-i', 'color=green:s=16x16:r=2', '-t', '40'],
  'seventy.gif': ['-f', 'lavfi', '-i', 'color=green:s=16x16:r=1', '-t', '70'],
  'big.gif': ['-f', 'lavfi', '-i', 'testsrc=size=1080x1080:rate=25', '-t', '2'],
}

export default function setup() {
  mkdirSync(DIR, { recursive: true })
  for (const [name, args] of Object.entries(gifs))
    if (!existsSync(DIR + name)) execFileSync('ffmpeg', ['-v', 'error', ...args, DIR + name])
  // mixed.gif: a red frame of 0.1 s then a blue frame of 2 s (ffmpeg can't set uneven delays, so patch them in)
  if (!existsSync(DIR + 'mixed.gif')) {
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=16x16:r=2', '-t', '1', '-vf', "geq=r='if(eq(N,0),255,0)':g=0:b='if(eq(N,0),0,255)'", DIR + 'mixed.gif'])
    const buf = readFileSync(DIR + 'mixed.gif'), delays = [10, 200]
    for (let i = 0, n = 0; i < buf.length - 6; i++)
      if (buf[i] === 0x21 && buf[i + 1] === 0xf9 && buf[i + 2] === 4) buf.writeUInt16LE(delays[n++], i + 4)
    writeFileSync(DIR + 'mixed.gif', buf)
  }
  if (!existsSync(DIR + 'bad.gif')) writeFileSync(DIR + 'bad.gif', 'not a gif')
}
