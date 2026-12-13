/** Row types and small formatters shared by the barber desk modules. */
import { uiLocale } from '@/lib/i18n';
import { svcList } from '@/lib/catalog';
import type { PlanKey, TicketStatus } from '@/lib/types';

export type MyShop = {
  id: string; slug: string; name: string; is_verified: boolean; is_open: boolean; owner: boolean; state: string;
  plan: PlanKey; tier: 1 | 2 | 3; mode: 'simple' | 'system'; plan_name: string; limit: number | null; used: number; auto_accept: boolean; home_service: boolean; home_radius_km: number;
  main_shop_id?: string | null;
};

export type Req = { request_id: string; booking_no?: number | null; name: string; people: number; requested_at: string; scheduled_at: string | null; price: number; duration_min: number; members: { services: string[]; price: number; style?: string | null; note?: string | null }[]; no_shows: number; visits: number; free_visit?: boolean; proposed_at?: string | null };

export type Accepted = { id: string; group_id: string | null; booking_no?: number | null; no: number | null; name: string; phone: string; services: string[]; price: number; status: TicketStatus; scheduled_at: string | null; accepted_at?: string | null; style?: string | null; note?: string | null; free_visit?: boolean; arrival?: string | null; late_min?: number | null; can_chat?: boolean; assigned_chair_id?: string | null; assigned_chair_status?: string | null; assigned_barber?: string | null; preferred_barber?: string | null; can_start?: boolean };

export type State = {
  chairs: { id: string; position: number; barber: string; status: string; ends_at?: string | null; started_at?: string | null; customer?: string | null }[];
  queue: { id: string; no: number; start_min: number; name: string | null; services: string[] | null; checked_in: boolean | null; late_min?: number | null; arrival?: string | null; chat?: string | null }[];
};

export const REASONS = ['المحل زحمة دلوقتي', 'زحمة، تعالى بعد ساعة', 'الحلاق مش موجود', 'هنقفل قريب'];

export const svcName = (k: string[]) => svcList(k);

export const dayTime = (iso: string) => new Date(iso).toLocaleString(uiLocale(), { weekday: 'long', day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });

export const time = (iso: string) => new Date(iso).toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });

export type OpenItems = { requests: number; waiting: number; serving: number; appointments: number; open_shift: boolean };
