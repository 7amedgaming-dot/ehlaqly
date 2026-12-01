export type ServiceKey = 'hair' | 'beard' | 'both' | 'kids' | 'wash' | 'style' | 'skin' | 'mask' | 'color' | 'thread';
export type PlanKey = 'system' | 'start' | 'pro' | 'chain';
export type PlanCycle = 'month' | 'year';

/** 'admin' is never chosen by the user: it comes from the database only. */
export type UserRole = 'customer' | 'barber' | 'admin';
