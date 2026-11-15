# احلقلي — landing-page motion video

A Remotion project kept apart from the Next.js app: its own `package.json` and `node_modules`. Nothing here is imported by the app.

## Output
- `out/ehlaqly-vertical-1080x1920.mp4`: phones, 10 s, 30 fps, H.264
- `out/ehlaqly-landscape-1920x1080.mp4`: desktop, the same design scaled into 16:9
- `frames/`: check frames and contact sheets (not committed)

## Scene timeline (seconds)
| Time | What happens |
|---|---|
| 0.0 – 0.6 | White screen. A blue-and-red barber pole fades into the middle and keeps turning. |
| 0.6 – 1.7 | The pole turns on its own. |
| 1.7 – 2.6 | The pole slides to the right and uncovers the barber chair (the logo's chair, in blue), which fades and grows in. |
| 2.9 – 3.8 | The blue logo tile opens out in a circle from the chair: pin, signal arcs and red dot. The chair becomes the logo's white chair. A soft shadow settles under it. |
| 4.1 – 5.0 | The logo glides up. The pole shrinks and drops to the name row. |
| 5.0 – 5.9 | The pole sweeps right → left and «احلقلي» appears behind it. |
| 5.9 – 6.3 | The pole fades away. |
| 6.0 – 7.0 | The title comes in word by word from the right: «احجز دورك عند الحلاق / من غير ما تستنى». |
| 7.0 – 7.6 | The smaller line fades up: «احجز من البيت، وروح في معادك.» |
| 7.7 – 8.3 | The «احجز دلوقتي» button springs in. |
| 9.0 – 9.35 | The button gives one gentle "tap". The end frame holds until 10.0. |

## Brand fidelity
- The logo and the name are cut directly from the user's logo image (`assets-src/logo-original.png`) by `assets-src/prepare.py`. They are not redrawn, so they match the original exactly. The script writes `public/mark.png`, `public/chair-blue.png` (the same chair, recoloured `#0B5BD3` for the white opening) and `public/name.png` (navy `#0B2A5B`, transparent background).
- Colours: blue `#0B5BD3`, red `#FF5A4E`, navy `#0B2A5B`, white.
- Text uses IBM Plex Sans Arabic (the site's text font), right-to-left. The copy is the site's own wording only.

## Re-render
```bash
cd video
npm install
python assets-src/prepare.py      # only if the logo image changes (needs Pillow + numpy)
npm run render:vertical
npm run render:landscape
npm run studio                    # live preview / editing
```
Renders use `--concurrency=2` (low memory) and `--port=3123`, because the app's dev server already uses port 3000. Each render takes about 1 minute on this machine.

To check frames: `python frames.py out/ehlaqly-vertical-1080x1920.mp4 v 360` builds `frames/contact_v.png`.
