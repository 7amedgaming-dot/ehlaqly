-- Smart Home D: expose real assignment and server-authorized start capability on accepted bookings.
-- The UI may show the «وصل، ابدأ» action only when this payload says can_start=true.
create or replace function public.shop_accepted(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', t.id,
      'group_id', t.group_id,
      'no', t.no,
      'booking_no', t.booking_no,
      'name', t.name,
      'phone', coalesce(p.phone, t.phone),
      'services', to_jsonb(t.services),
      'price', t.price,
      'status', t.status,
      'scheduled_at', t.scheduled_at,
      'accepted_at', t.responded_at,
      'style', t.style,
      'note', t.style_note,
      'free_visit', coalesce(t.group_index, 1) = 1 and loyalty_free_next(t.shop_id, t.customer_id),
      'arrival', case when t.customer_id is not null then booking_arrival_state(t.group_id) end,
      'late_min', case when t.late_at > now() - interval '3 hours' then t.late_minutes end,
      'can_chat', t.customer_id is not null and t.group_id is not null
                 and booking_comms_on(t.shop_id, 'chat')
                 and booking_staff_ok(t.shop_id, t.group_id, auth.uid()),
      'assigned_chair_id', assigned.id,
      'assigned_chair_status', assigned.status,
      'assigned_barber', assigned.barber_name,
      'preferred_barber', preferred.barber_name,
      'can_start', t.status = 'called'
                  and assigned.status = 'waiting'
                  and assigned.ticket_id = t.id
                  and shop_can(p_shop, 'queue')
                  and (
                    exists (select 1 from shops s where s.id = p_shop and s.owner_id = auth.uid() and s.deleted_at is null)
                    or is_admin()
                    or assigned.profile_id = auth.uid()
                  )
    ) order by (t.status = 'booked'), coalesce(t.scheduled_at, t.responded_at), t.queue_pos)
    from tickets t
    left join profiles p on p.id = t.customer_id
    left join chairs assigned on assigned.id = t.chair_id and assigned.shop_id = t.shop_id
    left join chairs preferred on preferred.id = t.preferred_chair_id and preferred.shop_id = t.shop_id
    where t.shop_id = p_shop and t.status in ('booked', 'queued', 'called', 'serving')
  ), '[]'::jsonb);
end $$;
