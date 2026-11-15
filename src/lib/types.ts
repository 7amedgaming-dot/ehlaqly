export type ServiceKey = 'hair' | 'beard' | 'both' | 'kids' | 'wash' | 'style' | 'skin' | 'mask' | 'color' | 'thread';
export type ChairStatus = 'free' | 'busy' | 'waiting' | 'off';
export type TicketStatus = 'queued' | 'called' | 'serving' | 'done' | 'paid' | 'cancelled' | 'no_show';
export type TicketSource = 'app' | 'walk_in' | 'qr';
export type TravelMode = 'walk' | 'car';
/** 'app_wallet' only appears on old demo sales: customers now pay the shop directly. */
export type PayMethod = 'app_wallet' | 'vodafone_cash' | 'instapay' | 'card' | 'cash';
export type PlanKey = 'start' | 'pro' | 'chain';
export type PlanCycle = 'month' | 'year';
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
  /** discount: the shop's free 10th haircut (given by the shop). */
  payment?: { method: PayMethod; tip: number; total: number; stars: number; discount?: number };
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
  /** Where customers send money. The money goes straight to the shop, never through احلقلي. */
  payTo?: { vodafone?: string; instapay?: string; card?: boolean };
  /** The shop gives every 10th haircut free to its regular customers. */
  loyalty10?: boolean;
  /** The shop's احلقلي subscription. */
  sub?: Subscription;
  /** Tickets created this calendar month (every source, counted once at creation). */
  usage?: { month: string; count: number };
}

/** What a signed-out account keeps, so the next person on this device sees none of it. */
export interface DemoAccount {
  phone: string;
  role: UserRole;
  name: string;
  shopId: string | null;
  staffRole: StaffRole | null;
  chairIndex: number | null;
  data?: Pick<Me, 'favorites' | 'lastBooking' | 'reminderAt' | 'history' | 'visits' | 'points' | 'missed' | 'phoneVerified'> & { myTicketIds?: string[] };
}

export interface Subscription {
  plan: PlanKey;
  cycle: PlanCycle;
  status: 'trial' | 'active' | 'canceled';
  trialEndsAt?: number;
  periodEnd?: number;
  /** Renews by itself only if the owner approved the amount and the date. */
  autoRenew: boolean;
  renewApprovedAt?: number;
}

/** An احلقلي subscription invoice (separate from the customer's payment to the shop). */
export interface Invoice {
  id: string;
  shopId: string;
  plan: PlanKey;
  cycle: PlanCycle;
  usd: number;
  /** The exchange rate used for this invoice, and its date. */
  egpPerUsd: number;
  rateDate: number;
  egp: number;
  status: 'pending' | 'paid' | 'failed' | 'void';
  createdAt: number;
  settledAt?: number;
  periodStart?: number;
  periodEnd?: number;
  autoRenew: boolean;
  provider: 'sandbox' | 'paymob';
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
  /** The shop's free 10th haircut, taken off the price. */
  discount?: number;
  /** false = the customer says they paid; the shop has not confirmed receiving it yet. */
  confirmed?: boolean;
  /** What the shop says it received. */
  received?: number;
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

/** 'admin' is never chosen by the user: in production it comes from the database only. */
export type UserRole = 'customer' | 'barber' | 'admin';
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
  /** True once the customer shared their location or picked an area. */
  locationSet?: boolean;
  /** Shops the customer saved with the heart. */
  favorites?: string[];
  /** The last booking, so it can be repeated with one tap. */
  lastBooking?: { shopId: string; members: ServiceKey[][]; pref: number | null; mode: TravelMode } | null;
  /** When to remind the customer to book again. */
  reminderAt?: number | null;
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
  invoices?: Invoice[];
  /** Demo accounts saved on this device (production: Supabase Auth + profiles). One per phone and system. */
  accounts?: DemoAccount[];
  /** USD→EGP rate set by the admin, with its date. */
  fx?: { egpPerUsd: number; date: number; demo?: boolean };
  /** Recent booking request ids, so a retried request does not create (or count) tickets twice. */
  requests?: string[];
}
