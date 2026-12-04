import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'

export const DIR = new URL('./.fixtures/', import.meta.url).pathname

const gifs = {
  'red.gif': ['-f', 'lavfi', '-i', 'color=red:s=200x100:r=4', '-t', '0.5'],
  'red1.gif': ['-f', 'lavfi', '-i', 'color=red:s=200x100:r=25', '-frames:v', '1'],
  'tall.gif': ['-f', 'lavfi', '-i', 'color=blue:s=50x400:r=4', '-t', '0.5'],
  'test.gif': ['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10', '-t', '2'],
  'long.gif': ['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25', '-t', '8'],
  'big.gif': ['-f', 'lavfi', '-i', 'testsrc=size=1080x1080:rate=25', '-t', '2'],
}

export default function setup() {
  mkdirSync(DIR, { recursive: true })
  for (const [name, args] of Object.entries(gifs))
    if (!existsSync(DIR + name)) execFileSync('ffmpeg', ['-v', 'error', ...args, DIR + name])
  if (!existsSync(DIR + 'bad.gif')) writeFileSync(DIR + 'bad.gif', 'not a gif')
}
