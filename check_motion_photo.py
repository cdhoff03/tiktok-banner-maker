"""Check a .MP.jpg the way each reader finds the video: Google v2 (media3), Google v1 MicroVideo, Samsung SEF.

usage: python3 check_motion_photo.py file.MP.jpg
"""
import re
import struct
import sys

b = open(sys.argv[1], 'rb').read()
attr = lambda name: [int(v) for v in re.findall(rb'%s="(-?\d+)"' % name.encode(), b)]

# Google v2, as androidx.media3 MotionPhotoDescription: walk the directory back from EOF.
(video_len,), (padding,) = attr('Item:Length')[1:], attr('Item:Padding')[:1]
v2_start = len(b) - video_len
jpeg_end = v2_start - padding

# Google v1: MicroVideoOffset counts back from EOF.
v1_start = len(b) - attr('GCamera:MicroVideoOffset')[0]

# Samsung SEF: "SEFT" footer, directory at SEFH, entry offsets count back from SEFH.
assert b[-4:] == b'SEFT'
sefh = len(b) - 8 - struct.unpack('<I', b[-8:-4])[0]
assert b[sefh:sefh + 4] == b'SEFH'
count = struct.unpack('<I', b[sefh + 8:sefh + 12])[0]
entries = [struct.unpack('<HHII', b[sefh + 12 + 12 * i:sefh + 24 + 12 * i]) for i in range(count)]
_, marker, off, size = next(e for e in entries if e[1] == 0x0A30)
tag = sefh - off
assert struct.unpack('<HHI', b[tag:tag + 8]) == (0, 0x0A30, 16) and b[tag + 8:tag + 24] == b'MotionPhoto_Data'
sef_start, sef_len = tag + 24, size - 24

assert b[:2] == b'\xff\xd8' and b[jpeg_end - 2:jpeg_end] == b'\xff\xd9', 'primary JPEG bounds'
assert v2_start == v1_start == sef_start, (v2_start, v1_start, sef_start)
assert b[sef_start + 4:sef_start + 8] == b'ftyp', 'video starts with ftyp'
open(sys.argv[1] + '.mp4', 'wb').write(b[sef_start:sef_start + sef_len])
print(f'ok: jpeg 0..{jpeg_end}, video {sef_start}..{sef_start + sef_len} ({sef_len} bytes), '
      f'{len(b) - sef_start - sef_len} byte Samsung tail -> {sys.argv[1]}.mp4')
