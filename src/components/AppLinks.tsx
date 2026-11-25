'use client';
import { useEffect } from 'react';
import { wireAppLinks } from '@/lib/native';

/** Inside the Android app: opens the link the app was launched with (e.g. back from Google sign-in). */
export default function AppLinks() {
  useEffect(() => wireAppLinks(), []);
  return null;
}
