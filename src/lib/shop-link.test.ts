import { expect, it } from 'vitest';
import { shopLinkMetadata } from './shop-link';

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
