export type ServiceKey = 'hair' | 'beard' | 'both' | 'kids' | 'wash' | 'style' | 'skin' | 'mask' | 'color' | 'thread';
export type PlanKey = 'system' | 'startup' | 'start' | 'plus' | 'pro' | 'chain';

/** 'admin' is never chosen by the user: it comes from the database only. */
export type UserRole = 'customer' | 'barber' | 'admin';

/** A booking ticket's status: the same list as tickets_status_check in supabase/migrations/20261119000000_appointments.sql. */
export type TicketStatus = 'requested' | 'rejected' | 'expired' | 'booked' | 'queued' | 'called' | 'serving' | 'done' | 'paid' | 'cancelled' | 'no_show';
/** Still going: the customer has a live booking (the same list book() checks for an active booking). */
export const LIVE: readonly TicketStatus[] = ['requested', 'booked', 'queued', 'called', 'serving'];
