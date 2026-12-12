import { afterEach, expect, it, vi } from 'vitest';
import { shrink } from './shrink-photo';

afterEach(() => vi.unstubAllGlobals());

function fixture(contextAvailable = true, encodingSucceeds = true) {
  const bitmap = { width: 2560, height: 1280, close: vi.fn() };
  const drawImage = vi.fn();
  const blob = new Blob(['photo'], { type: 'image/jpeg' });
  const canvas = {
    width: 0, height: 0,
    getContext: vi.fn(() => contextAvailable ? { drawImage } : null),
    toBlob: vi.fn((callback: BlobCallback) => callback(encodingSucceeds ? blob : null)),
  };
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
  vi.stubGlobal('document', { createElement: vi.fn(() => canvas) });
  return { bitmap, canvas, blob, drawImage };
}

it('resizes the image and releases the decoded bitmap after drawing', async () => {
  const f = fixture();
  expect(await shrink(new File(['source'], 'photo.jpg'))).toBe(f.blob);
  expect(f.canvas.width).toBe(1280);
  expect(f.canvas.height).toBe(640);
  expect(f.drawImage).toHaveBeenCalledWith(f.bitmap, 0, 0, 1280, 640);
  expect(f.bitmap.close).toHaveBeenCalledOnce();
});

it('releases the bitmap if a canvas context is unavailable', async () => {
  const f = fixture(false);
  await expect(shrink(new File([], 'photo.jpg'))).rejects.toThrow('img');
  expect(f.bitmap.close).toHaveBeenCalledOnce();
});

it('releases the bitmap when JPEG encoding fails', async () => {
  const f = fixture(true, false);
  await expect(shrink(new File([], 'photo.jpg'))).rejects.toThrow('img');
  expect(f.bitmap.close).toHaveBeenCalledOnce();
});
