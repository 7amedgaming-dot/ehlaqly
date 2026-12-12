/** Shrinks a photo on the phone (longest side 1280px, JPEG) before uploading. */
export async function shrink(file: File, side = 1280): Promise<Blob> {
  const img = await createImageBitmap(file);
  try {
    const k = Math.min(1, side / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const context = c.getContext('2d');
    if (!context) throw new Error('img');
    context.drawImage(img, 0, 0, c.width, c.height);
    return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('img'))), 'image/jpeg', 0.82));
  } finally {
    img.close();
  }
}
