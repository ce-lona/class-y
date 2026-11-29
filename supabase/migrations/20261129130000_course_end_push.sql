-- Redesign Phase 3: Push nach Kursende (PWA Web Push).
-- 15 Minuten nach dem Ende eines geplanten Kurses fragt eine Push-Nachricht „Kurs gegeben?“ mit den
-- Aktionen „Gegeben“ / „Ausgefallen“. Voraussetzungen (siehe STATUS.md):
--   * VAPID-Schlüssel als Secrets der Edge Function course-end-push (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
--     VAPID_SUBJECT) und NEXT_PUBLIC_VAPID_PUBLIC_KEY in der App
--   * Vault-Secrets course_push_url und course_push_secret (gleich COURSE_PUSH_SECRET der Function)
-- Ohne diese Einrichtung passiert nichts (lokal, CI).

create table push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now(),
  last_error  text
);
create index push_subscriptions_user_idx on push_subscriptions (user_id);

alter table push_subscriptions enable row level security;
create policy "push_subscriptions: eigene lesen" on push_subscriptions for select using (user_id = auth.uid());
create policy "push_subscriptions: eigene löschen" on push_subscriptions for delete using (user_id = auth.uid());
grant select, delete on push_subscriptions to authenticated;

-- Schalter im Profil (Standard: an, sobald ein Gerät abonniert ist).
alter table profiles add column push_course_end boolean not null default true;

-- Bereits verschickte Erinnerungen (je Slot, Datum, Person höchstens einmal).
create table course_push_log (
  course_plan_slot_id uuid not null references course_plan_slots(id) on delete cascade,
  date                date not null,
  trainer_id          uuid not null references profiles(id) on delete cascade,
  sent_at             timestamptz not null default now(),
  primary key (course_plan_slot_id, date, trainer_id)
);
alter table course_push_log enable row level security;

create or replace function save_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;
  if coalesce(p_endpoint, '') !~ '^https://' or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then
    raise exception 'invalid_subscription';
  end if;
  insert into push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, last_error = null;
end;
$$;

create or replace function set_push_course_end(p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;
  update profiles set push_course_end = coalesce(p_enabled, true) where id = auth.uid();
end;
$$;

-- Fällige Erinnerungen: Kurse aus aktiven Plänen von heute (Europe/Berlin), deren Ende 15–75 Minuten
-- zurückliegt, ohne Erfassung und noch nicht erinnert. Bei angenommener Vertretung die Vertretung.
create or replace function get_due_course_pushes()
returns table (
  course_plan_slot_id uuid,
  date date,
  trainer_id uuid,
  course_type_name text,
  studio_name text,
  start_time time,
  end_time time,
  endpoint text,
  p256dh text,
  auth text
)
language sql
stable
security definer
set search_path = public
as $$
  with now_local as (
    select (now() at time zone 'Europe/Berlin') as ts
  ),
  due as (
    select
      sl.id as slot_id,
      (n.ts)::date as d,
      coalesce(sa.substitute_trainer_id, sl.trainer_id) as person,
      ct.name as course_type_name,
      s.name as studio_name,
      sl.start_time,
      sl.end_time
    from now_local n
    join course_plan_slots sl on sl.weekday = extract(isodow from n.ts)::int
    join course_plans cp on cp.id = sl.course_plan_id
      and cp.status = 'active' and cp.valid_from <= (n.ts)::date
      and (cp.valid_to is null or cp.valid_to >= (n.ts)::date)
    join studios s on s.id = cp.studio_id
    join course_types ct on ct.id = sl.course_type_id
    left join substitute_assignments sa
      on sa.course_plan_slot_id = sl.id and sa.date = (n.ts)::date and sa.status = 'accepted'
    where (n.ts)::time >= sl.end_time + interval '15 minutes'
      and (n.ts)::time < sl.end_time + interval '75 minutes'
      and not exists (
        select 1 from course_sessions cs
        where cs.course_plan_slot_id = sl.id and cs.date = (n.ts)::date
      )
  )
  select d.slot_id, d.d, d.person, d.course_type_name, d.studio_name, d.start_time, d.end_time,
         ps.endpoint, ps.p256dh, ps.auth
  from due d
  join profiles p on p.id = d.person and p.push_course_end
  join push_subscriptions ps on ps.user_id = d.person
  where not exists (
    select 1 from course_push_log l
    where l.course_plan_slot_id = d.slot_id and l.date = d.d and l.trainer_id = d.person
  );
$$;

create or replace function mark_course_push_sent(p_slot_id uuid, p_date date, p_trainer_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  insert into course_push_log (course_plan_slot_id, date, trainer_id)
  values (p_slot_id, p_date, p_trainer_id)
  on conflict do nothing;
$$;

-- Abgelaufene Abos (HTTP 404/410 vom Push-Dienst) entfernt die Function.
create or replace function remove_push_subscription(p_endpoint text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from push_subscriptions where endpoint = p_endpoint;
$$;

-- pg_cron ruft alle 5 Minuten die Edge Function auf (nur wenn eingerichtet und etwas fällig ist).
create or replace function course_push_dispatch()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
begin
  if to_regclass('vault.decrypted_secrets') is null
     or not exists (select 1 from pg_extension where extname = 'pg_net') then
    return false;
  end if;
  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'course_push_url' limit 1$q$ into v_url;
  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'course_push_secret' limit 1$q$ into v_secret;
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    return false;
  end if;
  if not exists (select 1 from get_due_course_pushes()) then
    return false;
  end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3, timeout_milliseconds := 60000)'
    using v_url,
          jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
          '{}'::jsonb;
  return true;
end;
$$;

revoke execute on function save_push_subscription(text, text, text, text) from public, anon;
revoke execute on function set_push_course_end(boolean) from public, anon;
revoke execute on function get_due_course_pushes() from public, anon, authenticated;
revoke execute on function mark_course_push_sent(uuid, date, uuid) from public, anon, authenticated;
revoke execute on function remove_push_subscription(text) from public, anon, authenticated;
revoke execute on function course_push_dispatch() from public, anon, authenticated;
grant execute on function save_push_subscription(text, text, text, text) to authenticated;
grant execute on function set_push_course_end(boolean) to authenticated;
grant execute on function get_due_course_pushes() to service_role;
grant execute on function mark_course_push_sent(uuid, date, uuid) to service_role;
grant execute on function remove_push_subscription(text) to service_role;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule('course-end-push', '*/5 * * * *', 'select public.course_push_dispatch()');
  end if;
end;
$$;
