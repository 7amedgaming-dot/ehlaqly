"""Pull frames from a rendered MP4 into one contact sheet: python frames.py <mp4> <name> <tile_width>"""
import subprocess, sys
from PIL import Image, ImageDraw
mp4, name, tw = sys.argv[1], sys.argv[2], int(sys.argv[3])
times = [0.3, 1.2, 2.2, 2.8, 3.3, 3.9, 4.6, 5.4, 6.3, 7.3, 8.2, 9.9]
ims = []
for t in times:
    p = f'frames/{name}_{t}.png'
    subprocess.run(f'npx remotion ffmpeg -loglevel error -y -ss {t} -i {mp4} -frames:v 1 -vf scale={tw}:-1 {p}', shell=True, check=True)
    ims.append(Image.open(p))
w, h = ims[0].size
cols = 6 if w < h else 4
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (cols * (w + 10), rows * (h + 30)), '#888')
d = ImageDraw.Draw(sheet)
for i, (t, im) in enumerate(zip(times, ims)):
    x, y = (i % cols) * (w + 10), (i // cols) * (h + 30)
    sheet.paste(im, (x, y + 28)); d.text((x + 4, y + 6), f'{t}s', fill='black')
sheet.save(f'frames/contact_{name}.png')
