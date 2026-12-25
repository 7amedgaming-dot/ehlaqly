'use client';
import { uiLocale } from '@/lib/i18n';

export const n = (x: number | null | undefined) => (x ?? 0).toLocaleString(uiLocale());

export const day = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' });
