// Wait until network requests work again. The online event can precede a usable connection.
window.addEventListener('online', async () => {
  for (const delay of [0, 350, 1000]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    if (!navigator.onLine) return;
    try {
      const response = await fetch('/api/health', { cache: 'no-store' });
      if (response.ok) { location.reload(); return; }
    } catch { /* let the connection settle before trying again */ }
  }
});

// The offline fallback never reads the session, bookings, or cached staff records.
if (document.body.hasAttribute('data-offline-discovery')) {
  try {
    // Keep the key and expiry in sync with NearbyBarbers.tsx.
    const saved = JSON.parse(localStorage.getItem('ehlaqly:nearby:last-page') ?? 'null');
    const age = Date.now() - saved?.at;
    const shops = saved?.data?.shops;
    if (age >= 0 && age < 24 * 60 * 60 * 1000 && Array.isArray(shops)) {
      const panel = document.getElementById('offline-nearby');
      const list = panel.querySelector('ul');
      for (const shop of shops.slice(0, 12)) {
        if (typeof shop?.name !== 'string' || !shop.name.trim()) continue;
        const item = document.createElement('li');
        item.textContent = shop.name.slice(0, 150);
        list.append(item);
      }
      if (list.childElementCount) {
        if (typeof saved.areaLabel === 'string' && saved.areaLabel) {
          panel.querySelector('h2').append(' · ', saved.areaLabel.slice(0, 100));
        }
        panel.hidden = false;
      }
    }
  } catch { /* the generic offline fallback still works */ }
}
