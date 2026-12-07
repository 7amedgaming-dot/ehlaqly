import type { Metadata } from 'next';
import ShareView from './ShareView';

export const metadata: Metadata = { title: 'حجز على احلقلي', robots: { index: false, follow: false } };

type Props = { params: Promise<{ token: string }> };

/** A shared booking (Ehlaqly 2.0 decision 89): view only, never indexed. */
export default async function SharePage({ params }: Props) {
  const { token } = await params;
  return <ShareView token={token} />;
}
