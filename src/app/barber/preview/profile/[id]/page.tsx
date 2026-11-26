'use client';
import { useParams } from 'next/navigation';
import LiveBarber from '@/components/LiveBarber';

export default function ProfilePreview() {
  const { id } = useParams<{ id: string }>();
  return <LiveBarber id={id} preview />;
}
