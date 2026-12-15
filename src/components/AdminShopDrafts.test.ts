import { describe, expect, it } from 'vitest';
import { parsePlace } from './AdminShopDrafts';

describe('parsePlace (A3.5)', () => {
  it('reads coordinates and Google Maps links', () => {
    expect(parsePlace('30.0444, 31.2357')).toEqual({ lat: 30.0444, lng: 31.2357 });
    expect(parsePlace('٣٠٫٥، ٣١٫٢')).toEqual({ lat: 30.5, lng: 31.2 });
    expect(parsePlace('٣٠.٥، ٣١.٢')).toEqual({ lat: 30.5, lng: 31.2 });
    expect(parsePlace('https://www.google.com/maps/place/x/@30.07,31.24,17z')).toEqual({ lat: 30.07, lng: 31.24 });
    expect(parsePlace('https://maps.google.com/?q=30.1,31.3')).toEqual({ lat: 30.1, lng: 31.3 });
    expect(parsePlace('https://www.google.com/maps/place/x/data=!3d30.2!4d31.4')).toEqual({ lat: 30.2, lng: 31.4 });
  });
  it('refuses text and impossible numbers', () => {
    expect(parsePlace('شارع الجيش')).toBeNull();
    expect(parsePlace('120, 31')).toBeNull();
  });
});
