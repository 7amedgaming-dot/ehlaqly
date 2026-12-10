import { directionsUrl } from '@/lib/maps';

/** Directions to the shop (Location 2.0: a Google Maps link with the destination only). */
export function ticketMap(lat: number | null, lng: number | null) {
  if (lat === null || lng === null) return null;
  return directionsUrl(lat, lng);
}

export function ticketCustomerName(name: string, people: number) {
  return people > 1 ? name.replace(/ · فرد [0-9٠-٩]+$/, '') : name;
}


type QueueEntry = { id: string; start_min: number | null; chair_id: string | null; mine: boolean };

export function ticketEstimate(queue: QueueEntry[], id: string) {
  const index = queue.findIndex((row) => row.id === id && row.mine);
  if (index === -1) return null;
  const row = queue[index];
  if (row.start_min === null || !Number.isFinite(row.start_min) || row.start_min < 0) return null;
  const ahead = row.chair_id ? queue.slice(0, index).filter((entry) => entry.chair_id === row.chair_id).length : null;
  return { minutes: row.start_min, ahead };
}
