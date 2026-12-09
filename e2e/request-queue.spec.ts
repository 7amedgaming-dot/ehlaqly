import { expect, test } from '@playwright/test';
import { ID, openFixture, useFixture } from './fixtures';

/** Ehlaqly 2.0 decision 69: the live queue count shows only for shops that run a queue; «محل بسيط» keeps the booking number and a call. */
for (const mode of ['system', 'simple'] as const) {
  test(`a ${mode} shop's booking ${mode === 'system' ? 'shows' : 'hides'} the queue count`, async ({ context, page }) => {
    await useFixture(context, 'customer', (name, route) => {
      const replies: Record<string, unknown> = {
        tickets: [{ id: 't-mine', no: 4, booking_no: 31, status: 'queued', services: ['hair'], price: 100, reject_reason: null, group_index: 0, shop_id: 's-1',
          name: 'أنا', scheduled_at: null, proposed_at: null, preferred_chair_id: null, checkout_managed: false }],
        booking_ticket_info: { name: 'صالون التجربة', slug: 'fixture', area: 'الدقي', lat: null, lng: null, phone: null, chat_open: false },
        shops: { name: 'صالون التجربة', slug: 'fixture' },
        shop_mode: mode,
        shop_state: { chairs: [{ id: 'c-1', barber: 'حسن' }], queue: [
          { id: 't-1', no: 2, start_min: 0, chair_id: 'c-1', mine: false },
          { id: 't-2', no: 3, start_min: 20, chair_id: 'c-1', mine: false },
          { id: 't-mine', no: 4, start_min: 40, chair_id: 'c-1', mine: true }] },
      };
      return Object.hasOwn(replies, name) ? route.fulfill({ json: replies[name] }) : undefined;
    });
    await openFixture(page, `/r/${ID}`);
    await expect(page.getByText('صالون التجربة').first()).toBeVisible();
    if (mode === 'system') {
      await expect(page.getByText(/قدامك (2|٢) في دور الكرسي/)).toBeVisible();
    } else {
      await expect(page.getByText('المحل هيكلمك على رقمك')).toBeVisible();
      await expect(page.getByText(/قدامك/)).toHaveCount(0);
    }
  });
}
