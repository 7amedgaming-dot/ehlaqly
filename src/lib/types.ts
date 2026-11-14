export type ServiceKey = 'hair' | 'beard' | 'both' | 'kids' | 'wash' | 'style' | 'skin' | 'mask' | 'color' | 'thread';
export type ChairStatus = 'free' | 'busy' | 'waiting' | 'off';
export type TicketStatus = 'queued' | 'called' | 'serving' | 'done' | 'paid' | 'cancelled' | 'no_show';
export type TicketSource = 'app' | 'walk_in' | 'qr';
export type TravelMode = 'walk' | 'car';
export type PayMethod = 'app_wallet' | 'vodafone_cash' | 'instapay' | 'card' | 'cash';
export type Audience = 'customer' | 'shop';
export type EventKind = 'info' | 'warn' | 'bell' | 'ok';

export interface Ticket {
  id: string;
  shopId: string;
  no: number;
  name: string;
  phone?: string;
  service: ServiceKey;
  /** All services in this booking (first one is `service`). Missing on older tickets = just `service`. */
  services?: ServiceKey[];
  /** How many people the booking is for (each gets the same services). Default 1. */
  people?: number;
  /** Person-specific queue metadata for group bookings. */
  groupId?: string;
  groupIndex?: number;
  groupSize?: number;
  durationMin: number;
  price: number;
  source: TicketSource;
  preferredChair: number | null;
  checkedIn: boolean;
  graceUsed: boolean;
  bumps: number;
  isMine: boolean;
  travelMode: TravelMode;
  status: TicketStatus;
  createdAt: number;
  initialWaitMin: number;
  notifiedLeaveAt: number | null;
  calledAt: number | null;
  startedAt: number | null;
  finishedAt: number | null;
  chairIndex: number | null;
  barber: string | null;
  /** Legacy storage field; new bookings always use zero and never charge a deposit. */
  deposit: number;
  depositRefunded?: boolean;
  payment?: { method: PayMethod; tip: number; total: number; stars: number };
}

export interface Chair {
  barber: string;
  commissionPct: number;
  status: ChairStatus;
  ticketId: string | null;
  endsAt: number | null;
  graceUntil: number | null;
}

export interface Review {
  name: string;
  stars: number;
  text: string;
  tags?: string[];
  at?: number;
}

export interface Shop {
  id: string;
  slug: string;
  name: string;
  area: string;
  lat: number;
  lng: number;
  rating: number;
  reviewsCount: number;
  priceMultiplier: number;
  offer?: string;
  hours: string;
  verified: boolean;
  /** Code the owner shares so barbers can join the shop. */
  inviteCode: string;
  /** Owner-set prices; falls back to base price × priceMultiplier. */
  prices?: Partial<Record<ServiceKey, number>>;
  /** Photos the owner uploaded (small JPEG data URLs in the demo; storage URLs later). */
  photos?: string[];
  isOpen: boolean;
  autoAdvance: boolean;
  /** Legacy shop setting; retained for stored-state compatibility and always set to zero. */
  depositAmount: number;
  graceMin: number;
  nextNo: number;
  nextArrivalAt: number;
  chairs: Chair[];
  queue: string[];
  reviews: Review[];
}

export interface Sale {
  id: string;
  shopId: string;
  ticketId: string;
  at: number;
  name: string;
  service: ServiceKey;
  /** Readable services text for bookings with several services or people. */
  label?: string;
  barber: string;
  price: number;
  tip: number;
  method: PayMethod | null;
  source: TicketSource;
}

export interface AppEvent {
  id: string;
  to: Audience;
  shopId: string;
  title: string;
  body: string;
  kind: EventKind;
  at: number;
}

export interface HistoryItem {
  shop: string;
  service: string;
  at: number;
  price: number;
  stars: number;
}

export type UserRole = 'customer' | 'barber';
export type StaffRole = 'owner' | 'worker';

export interface Me {
  loggedIn: boolean;
  role: UserRole | null;
  name: string;
  phone: string;
  phoneVerified: boolean;
  /** For barbers: the shop they own or work in, and their chair (workers). */
  shopId: string | null;
  staffRole: StaffRole | null;
  chairIndex: number | null;
  wallet: number;
  points: number;
  visits: number;
  missed: number;
  history: HistoryItem[];
  location: { lat: number; lng: number; label: string };
}

export interface State {
  schema: number;
  version: number;
  seed: number;
  seq: number;
  clock: { baseSim: number; baseReal: number; speed: number };
  lastSim: number;
  shops: Shop[];
  tickets: Record<string, Ticket>;
  sales: Sale[];
  events: AppEvent[];
  me: Me;
  myTicketId: string | null;
  /** All queue tickets created together for a group. Older states only have myTicketId. */
  myTicketIds?: string[];
}
