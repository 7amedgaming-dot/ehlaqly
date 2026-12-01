-- reviews (phase 14: R23.3, R23.4, R23.5)
--   * review_suggestions: three suggestions per star, Arabic + English, edited by the admin. Seeded with the plan's texts (§23).
--   * rate_visit keeps only tags that are suggestions for the chosen stars, and edits the customer's own review
--     (within 30 days of the first review) with edited_at. The shop's rating is recounted from visible reviews.
--   * my_review(ticket): the customer's own review, to edit it.
--   * shop_reviews(shop, limit, sort): newest / highest / lowest, with edited_at and English tags. No barber reply (R23.2).
--   * admin_review_hide(ticket, hidden, reason): hiding needs a reason; the reason is kept and shown to the admin.

-- ============================================================ suggestions
create table if not exists review_suggestions (
  stars smallint not null check (stars between 1 and 5),
  pos smallint not null check (pos between 1 and 3),
  text_ar text not null check (length(trim(text_ar)) between 2 and 80),
  text_en text not null check (length(trim(text_en)) between 2 and 80),
  updated_at timestamptz not null default now(),
  primary key (stars, pos)
);
alter table review_suggestions enable row level security;
drop policy if exists review_suggestions_read on review_suggestions;
create policy review_suggestions_read on review_suggestions for select using (true);
revoke all on review_suggestions from public, anon, authenticated;
grant select on review_suggestions to anon, authenticated;

insert into review_suggestions (stars, pos, text_ar, text_en) values
  (1, 1, 'تجربة غير مرضية', 'An unsatisfying experience'),
  (1, 2, 'المكان غير نظيف', 'The place was not clean'),
  (1, 3, 'عدم احترام الموعد', 'The appointment time was not respected'),
  (2, 1, 'انتظار طويل', 'A long wait'),
  (2, 2, 'الخدمة تحتاج تحسينًا', 'The service needs improvement'),
  (2, 3, 'الحلاقة لم تكن كما طلبت', 'The haircut was not what I asked for'),
  (3, 1, 'الخدمة مقبولة', 'The service was acceptable'),
  (3, 2, 'يحتاج تنظيمًا أفضل', 'Needs better organisation'),
  (3, 3, 'التجربة متوسطة', 'An average experience'),
  (4, 1, 'حلاقة جيدة جدًا', 'A very good haircut'),
  (4, 2, 'تعامل محترم', 'Respectful service'),
  (4, 3, 'مكان نظيف', 'A clean place'),
  (5, 1, 'حلاقة ممتازة', 'An excellent haircut'),
  (5, 2, 'احترافية عالية', 'Very professional'),
  (5, 3, 'هكرر الزيارة', 'I will come back')
on conflict (stars, pos) do nothing;

/** Admin: replace one star's three suggestions (Arabic and English, in order). Old reviews keep their texts. */
create or replace function admin_set_review_suggestions(p_stars int, p_ar text[], p_en text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_stars is null or p_stars not between 1 and 5 then raise exception 'اختار من 1 لـ 5 نجوم.' using errcode = 'P0001'; end if;
  if coalesce(array_length(p_ar, 1), 0) <> 3 or coalesce(array_length(p_en, 1), 0) <> 3 then
    raise exception 'لازم 3 اقتراحات بالعربي و3 بالإنجليزي.' using errcode = 'P0001';
  end if;
  for i in 1..3 loop
    if length(trim(coalesce(p_ar[i], ''))) not between 2 and 80 or length(trim(coalesce(p_en[i], ''))) not between 2 and 80 then
      raise exception 'كل اقتراح من 2 لـ 80 حرف.' using errcode = 'P0001';
    end if;
  end loop;
  if (select count(distinct trim(x)) from unnest(p_ar) x) <> 3 then
    raise exception 'الاقتراحات لازم تكون مختلفة.' using errcode = 'P0001';
  end if;
  insert into review_suggestions (stars, pos, text_ar, text_en, updated_at)
  select p_stars, i, trim(p_ar[i]), trim(p_en[i]), now() from generate_series(1, 3) i
  on conflict (stars, pos) do update set text_ar = excluded.text_ar, text_en = excluded.text_en, updated_at = now();
end $$;

-- ============================================================ reviews: edit with a date, hide with a reason
alter table reviews add column if not exists edited_at timestamptz;
alter table reviews add column if not exists hidden_reason text check (hidden_reason is null or length(hidden_reason) <= 200);

/** Recount a shop's rating from its visible reviews (internal). */
create or replace function shop_rating_recount(p_shop uuid) returns void
language sql security definer set search_path = public as $$
  update shops set rating_count = (select count(*) from reviews where shop_id = p_shop and not hidden),
                   rating_avg = coalesce((select round(avg(stars), 2) from reviews where shop_id = p_shop and not hidden), 0)
  where id = p_shop;
$$;

-- live version: 20261121000000_shop_tools; tags limited to the star's suggestions, and a second call edits (30 days)
create or replace function rate_visit(p_ticket uuid, p_stars int, p_comment text default '', p_tags text[] default '{}')
returns void language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); t tickets; old reviews; clean text[];
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null or t.customer_id is distinct from u then raise exception 'الحجز ده مش بتاعك.' using errcode = 'P0001'; end if;
  if t.status not in ('done', 'paid') then raise exception 'تقدر تقيّم بعد ما تخلص الحلاقة.' using errcode = 'P0001'; end if;
  if p_stars is null or p_stars not between 1 and 5 then raise exception 'اختار من 1 لـ 5 نجوم.' using errcode = 'P0001'; end if;
  -- only this star's suggestions, each once, in the suggestions' order
  select coalesce(array_agg(s.text_ar order by s.pos), '{}') into clean
    from review_suggestions s where s.stars = p_stars and s.text_ar = any (coalesce(p_tags, '{}'));
  select * into old from reviews where ticket_id = p_ticket for update;
  if found then
    if old.created_at < now() - interval '30 days' then
      raise exception 'التقييم بيتعدّل في خلال 30 يوم بس.' using errcode = 'P0001';
    end if;
    update reviews set stars = p_stars, tags = clean, comment = left(trim(coalesce(p_comment, '')), 500), edited_at = now()
      where ticket_id = p_ticket;
  else
    insert into reviews (ticket_id, shop_id, chair_id, customer_id, stars, tags, comment)
    values (t.id, t.shop_id, t.chair_id, u, p_stars, clean, left(trim(coalesce(p_comment, '')), 500));
  end if;
  perform shop_rating_recount(t.shop_id);
end $$;

/** The signed-in customer's own review of a visit (null = not rated). */
create or replace function my_review(p_ticket uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('stars', r.stars, 'tags', to_jsonb(r.tags), 'comment', r.comment, 'at', r.created_at,
                            'edited_at', r.edited_at, 'can_edit', r.created_at >= now() - interval '30 days')
  from reviews r where r.ticket_id = p_ticket and r.customer_id = auth.uid()
$$;

-- live version: 20261126000000_shop_growth; a reason is required to hide and is kept
drop function if exists admin_review_hide(uuid, boolean);
create function admin_review_hide(p_ticket uuid, p_hidden boolean, p_reason text default 'اتبلغ عنه وراجعته الإدارة') returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid; why text := left(trim(coalesce(p_reason, '')), 200);
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if coalesce(p_hidden, true) and length(why) < 3 then raise exception 'اكتب سبب الإخفاء.' using errcode = 'P0001'; end if;
  update reviews set hidden = coalesce(p_hidden, true), hidden_reason = case when coalesce(p_hidden, true) then why end
    where ticket_id = p_ticket returning shop_id into sid;
  if sid is not null then perform shop_rating_recount(sid); end if;
end $$;

-- live version: 20261128000000_admin_tools; adds hidden_reason and edited_at
create or replace function admin_reviews(p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by x->>'at' desc) from (
    select jsonb_build_object('ticket_id', r.ticket_id, 'shop', s.name, 'stars', r.stars, 'comment', r.comment, 'reply', r.reply,
             'hidden', r.hidden, 'hidden_reason', r.hidden_reason, 'at', r.created_at, 'edited_at', r.edited_at,
             'name', coalesce(nullif(split_part(trim(p.full_name), ' ', 1), ''), 'زبون')) as x
    from reviews r join shops s on s.id = r.shop_id left join profiles p on p.id = r.customer_id
    order by r.created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) y), '[]'::jsonb);
end $$;

-- live version: 20261212000120_app_store_safeguards; adds the sort, edited_at and English tags; no barber reply
drop function if exists shop_reviews(uuid, int);
create function shop_reviews(p_shop uuid, p_limit int default 20, p_sort text default 'new') returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(y.x order by y.rn), '[]'::jsonb) from (
    select jsonb_build_object('id', r.safety_id, 'stars', r.stars, 'comment', r.comment, 'tags', to_jsonb(r.tags),
                              'tags_en', to_jsonb(array(select coalesce((select s2.text_en from review_suggestions s2 where s2.text_ar = tg limit 1), tg)
                                                        from unnest(r.tags) with ordinality u(tg, o) order by o)),
                              'at', r.created_at, 'edited_at', r.edited_at,
                              'name', coalesce(nullif(split_part(trim(p.full_name), ' ', 1), ''), 'زبون')) as x,
           row_number() over (order by
             case when p_sort = 'high' then r.stars end desc nulls last,
             case when p_sort = 'low' then r.stars end asc nulls last,
             r.created_at desc) as rn
    from reviews r join shops s on s.id = r.shop_id left join profiles p on p.id = r.customer_id
    where r.shop_id = p_shop and not r.hidden and safety_visible('review', r.safety_id::text, r.customer_id)
    order by rn
    limit least(greatest(coalesce(p_limit, 20), 1), 50)) y
$$;

do $$
declare f text;
begin
  -- internal helper
  revoke all on function shop_rating_recount(uuid) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function shop_rating_recount(uuid) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function shop_rating_recount(uuid) from authenticated; end if;
  -- signed-in RPCs (each checks the user or is_admin inside)
  foreach f in array array['admin_set_review_suggestions(int, text[], text[])', 'my_review(uuid)', 'admin_review_hide(uuid, boolean, text)',
                           'rate_visit(uuid, int, text, text[])', 'admin_reviews(int)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
  -- public: the shop page shows reviews to guests too
  if exists (select 1 from pg_roles where rolname = 'anon') then grant execute on function shop_reviews(uuid, int, text) to anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function shop_reviews(uuid, int, text) to authenticated; end if;
end $$;
