"""Cuts the user's logo image into the three layers the video animates.
Run: python assets-src/prepare.py   (writes public/mark.png, public/chair-blue.png, public/name.png)"""
import numpy as np
from PIL import Image
from collections import deque

src = np.asarray(Image.open('assets-src/logo-original.png').convert('RGB')).astype(np.float32)
MARK = (195, 155, 970, 915)   # x0, y0, x1, y1 of the blue tile
NAME = (250, 955, 915, 1225)  # the word «احلقلي»

# 1) mark: the tile exactly as drawn, white page around it made transparent (flood fill from the edges)
m = src[MARK[1]:MARK[3], MARK[0]:MARK[2]]
h, w, _ = m.shape
light = m.min(axis=2) > 200
bg = np.zeros((h, w), bool)
q = deque([(0, 0), (0, w - 1), (h - 1, 0), (h - 1, w - 1)])
while q:
    y, x = q.popleft()
    if 0 <= y < h and 0 <= x < w and light[y, x] and not bg[y, x]:
        bg[y, x] = True
        q.extend([(y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)])
# soften the tile edge: pixels next to the background get alpha from how blue they are
blue = np.array([1, 82, 215], np.float32)
alpha = np.where(bg, 0, 255).astype(np.float32)
edge = (~bg) & (m.min(axis=2) > 120) & (np.abs(m - blue).sum(axis=2) > 60)
near_bg = np.zeros_like(bg)
near_bg[1:] |= bg[:-1]; near_bg[:-1] |= bg[1:]; near_bg[:, 1:] |= bg[:, :-1]; near_bg[:, :-1] |= bg[:, 1:]
soft = edge & near_bg
wf = np.clip((m.min(axis=2) - blue.min()) / (255 - blue.min()), 0, 1)
alpha[soft] = (1 - wf[soft]) * 255
out = m.copy(); out[soft] = blue
Image.fromarray(np.dstack([out, alpha]).astype(np.uint8), 'RGBA').save('public/mark.png')

# 2) chair alone, recoloured blue for the white page (same canvas as the mark so they line up)
brand = np.array([0x0B, 0x5B, 0xD3], np.float32)
chair = np.zeros((h, w, 4), np.float32)
d = np.clip((np.abs(m - blue).sum(axis=2) - 45) / 260, 0, 1)
ys, xs = np.mgrid[0:h, 0:w]
X, Y = xs + MARK[0], ys + MARK[1]
region = ((Y >= 388) & (Y <= 607) & (X >= 428) & (X <= 728)) | ((Y > 607) & (Y <= 704) & (X >= 509) & (X <= 651))
stem = (X >= 557) & (X <= 606) & (Y >= 606) & (Y <= 678)
a = np.where(region, d, 0); a[stem] = 1
whiteness = np.clip((m.min(axis=2) - 150) / 100, 0, 1)[..., None]
col = m * (1 - whiteness) + brand * whiteness
chair[..., :3] = col; chair[..., 3] = a * 255
Image.fromarray(chair.astype(np.uint8), 'RGBA').save('public/chair-blue.png')

# 3) name: navy letters on a transparent background (alpha from how dark each pixel is)
n = src[NAME[1]:NAME[3], NAME[0]:NAME[2]]
lum = n.mean(axis=2)
navy = np.array([0x0B, 0x2A, 0x5B], np.float32)
na = np.clip((250 - lum) / (250 - navy.mean()), 0, 1) * 255
Image.fromarray(np.dstack([np.broadcast_to(navy, n.shape), na]).astype(np.uint8), 'RGBA').save('public/name.png')
print('mark', (w, h), 'name', n.shape[1::-1])
