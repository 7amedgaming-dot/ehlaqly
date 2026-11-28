'use client';
import { useEffect, useState } from 'react';
import { nativeApp } from './native';
import { isEhlaqlyIos } from './ios-app';

/** null on the server and until hydration, so restricted controls never flash in the native app. */
export function useIosApp(): boolean | null {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => { setOn(isEhlaqlyIos(navigator.userAgent)); }, []);
  return on;
}

/**
 * True inside the Android app (after mount, so the server and the first render agree).
 * There, plan prices and the payment form are hidden (Google Play billing rules); the website is unchanged.
 */
export function useNative(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(nativeApp()); }, []);
  return on;
}

export const MANAGE_ON_WEB = 'إدارة الباقة من الموقع ehlaqly.com';
