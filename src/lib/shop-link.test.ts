import { expect, it } from 'vitest';
import { isFullShop, shopLinkMetadata } from './shop-link';

it('includes the public shop and a usable photo in a share preview', () => {
  const meta = shopLinkMetadata({ slug: 's-abc', name: 'صالون حسن', area: 'الدقي', photos: ['http://old/photo', 'https://example.com/photo'] });
  expect(meta).toMatchObject({
    title: 'صالون حسن | احلقلي',
    alternates: { canonical: 'https://ehlaqly.com/s/s-abc' },
    openGraph: { images: ['https://example.com/photo'] },
  });
  expect(meta.description).toContain('الدقي');
});

it('a shop without a photo still gets a preview image (the logo)', () => {
  const meta = shopLinkMetadata({ slug: 's-xyz', name: 'صالون منى', area: '', photos: [] });
  expect(meta.openGraph).toMatchObject({ images: ['/brand/logo.png'], siteName: 'احلقلي' });
});

it('only a whole public shop reply becomes the server-rendered shop page', () => {
  const shop = { id: 'a', slug: 's-abc', name: 'صالون حسن', area: '', photos: [], services: [], chairs: [] };
  expect(isFullShop(shop)).toBe(true);
  // the link-preview shape, a hidden shop (null), a failed lookup (undefined) and odd replies load in the browser instead
  expect(isFullShop({ slug: 's-abc', name: 'صالون حسن', area: '', photos: [] })).toBe(false);
  expect(isFullShop(null)).toBe(false);
  expect(isFullShop(undefined)).toBe(false);
  expect(isFullShop([])).toBe(false);
  expect(isFullShop({ ...shop, services: null })).toBe(false);
});
