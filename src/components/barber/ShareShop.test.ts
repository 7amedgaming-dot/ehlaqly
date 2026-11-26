import { describe, expect, it } from 'vitest';
import { shopShareText } from './ShareShop';

describe('«ابعت لينك محلي» message', () => {
  it('has the name, the cheapest prices, the hours and the booking link', () => {
    const t = shopShareText({
      name: 'صالون حامد', area: 'المعادي', hours: 'كل يوم ١٢ الضهر – ٢ بالليل', offer: null, photos: [], barbers: [],
      services: [
        { key: 'hair', name: 'قص شعر', duration_min: 30, price: 100, offered: true },
        { key: 'beard', name: 'دقن', duration_min: 15, price: 50, offered: true },
        { key: 'kids', name: 'أطفال', duration_min: 20, price: 70, offered: false },
      ],
    }, 'hamed');
    expect(t).toContain('صالون حامد · المعادي');
    expect(t.indexOf('دقن')).toBeLessThan(t.indexOf('قص شعر'));
    expect(t).not.toContain('أطفال');
    expect(t).toContain('/s/hamed');
    expect(t).toContain('٥٠ جنيه');
  });
});
