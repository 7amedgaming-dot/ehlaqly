export const canSkipIntro = (phase: 'in' | 'up' | 'out' | 'gone') => phase === 'in';

/**
 * On the website the opening scene ends on the landing page itself (its own buttons are there), and only
 * the first time on a device. Inside the Android app it ends on its buttons, since the landing page is
 * for visitors who don't have the app yet.
 */
export const introEndsOnLanding = (inApp: boolean) => !inApp;
