# The user guide and the app's pictures

Makes the PDF guides, the Google Play pictures, the square app icons and the shop pictures on the home page from the real app, running on this machine with demo data. No real person's data is used and nothing is written to staging or production.

| File | What it does |
| --- | --- |
| `local-app.cjs` | A small stand-in for Supabase on port 3198: every migration on an in-memory Postgres |
| `demo-data.cjs` | The demo shops, customers, bookings and sales, made through the real RPCs |
| `shots.cjs` | Photographs the screens, signed in as each role |
| `content.cjs` | The words of the guides: edit this when a feature changes |
| `build.cjs` | Prints the PDF; it fails when a page holds more than fits |
| `play.cjs` | `docs/play`, the square icons in `public/icons` and iOS, and `public/images/hero` |

## Making them again

```bash
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3198 NEXT_PUBLIC_SUPABASE_ANON_KEY=local NEXT_PUBLIC_SITE_URL=https://ehlaqly.com SUPABASE_SERVICE_ROLE_KEY=service
node scripts/guide/local-app.cjs            # leave it running
npx next build && npx next start -p 3178    # leave it running
node scripts/guide/shots.cjs <photos-dir>   # about 3 minutes; add names to retake only some
node scripts/guide/build.cjs <photos-dir> user public/guide
node scripts/guide/build.cjs <photos-dir> admin docs/guide
node scripts/guide/play.cjs <photos-dir>
powershell -ExecutionPolicy Bypass -File android-app/make-icons.ps1
```

The values above are not secrets: they only point the app at the stand-in. Look at every page before committing, and check the plan prices in `content.cjs` against https://ehlaqly.com/barbers (they are printed with their date).
