import { PHASE_PRODUCTION_BUILD } from 'next/constants';

export function register() {
  const hosted = process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_ENVIRONMENT_NAME || process.env.VERCEL;
  if (hosted && process.env.NEXT_PHASE !== PHASE_PRODUCTION_BUILD && !process.env.OTP_SECRET?.trim()) {
    throw new Error('OTP_SECRET is required for this deployment.');
  }
}
