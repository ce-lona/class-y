-- Support-Posteingang: Nachrichten als beantwortet markieren, Seiten statt fester 20 Einträge,
-- Filter (offen/beantwortet, Thema, nicht zugestellt) und Suche serverseitig.
--
--   1. support_messages.answered_at / answered_by
--   2. set_support_message_answered(id, answered): nur Plattform-Admins
--   3. support_inbox(...): eine Seite des Posteingangs inkl. Absenderangaben
--   4. support_inbox_counts(...): Zahlen für die Filter-Chips und den Hinweis „nicht zugestellt“

-- ─────────────────────────────────────────────────────────────────
-- 1. SPALTEN
-- ─────────────────────────────────────────────────────────────────
alter table support_messages
  add column answered_at timestamptz,
  add column answered_by uuid references auth.users(id) on delete set null;

create index support_messages_open_idx on support_messages (created_at desc) where answered_at is null;

-- Die bestehenden Policies gelten weiter (eigene lesen, Plattform-Admin liest alle).
-- Schreiben bleibt gesperrt, Änderungen nur über die Funktion unten.

-- ─────────────────────────────────────────────────────────────────
-- 2. BEANTWORTET SETZEN / ZURÜCKNEHMEN
-- ─────────────────────────────────────────────────────────────────
create or replace function set_support_message_answered(p_id uuid, p_answered boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then
    raise exception 'not_authorized';
  end if;
  update support_messages
  set answered_at = case when p_answered then coalesce(answered_at, now()) end,
      answered_by = case when p_answered then coalesce(answered_by, auth.uid()) end
  where id = p_id;
  if not found then
    raise exception 'not_found';
  end if;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 3. POSTEINGANG-SEITE
-- ─────────────────────────────────────────────────────────────────
-- p_state:  'open' | 'answered' | 'all'
-- p_filter: 'all' | 'undelivered' | Thema ('question', 'problem', 'idea', 'other')
-- p_search: durchsucht Text, Name und E-Mail der Absender:in
create or replace function support_inbox(
  p_state text default 'open',
  p_filter text default 'all',
  p_search text default null,
  p_limit int default 20,
  p_offset int default 0
)
returns table (
  id uuid,
  topic text,
  message text,
  role text,
  attachment_name text,
  mail_status text,
  created_at timestamptz,
  answered_at timestamptz,
  sender_email text,
  sender_name text
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := nullif(trim(p_search), '');
begin
  if not is_platform_admin() then
    raise exception 'not_authorized';
  end if;
  return query
  select m.id, m.topic, m.message, m.role, m.attachment_name, m.mail_status, m.created_at,
         m.answered_at, u.email::text, p.full_name
  from support_messages m
  left join auth.users u on u.id = m.sender_id
  left join profiles p on p.id = m.sender_id
  where (p_state = 'all'
         or (p_state = 'open' and m.answered_at is null)
         or (p_state = 'answered' and m.answered_at is not null))
    and (p_filter = 'all'
         or (p_filter = 'undelivered' and m.mail_status in ('failed', 'not_configured'))
         or m.topic = p_filter)
    and (v_q is null
         or m.message ilike '%' || v_q || '%'
         or u.email ilike '%' || v_q || '%'
         or p.full_name ilike '%' || v_q || '%')
  order by m.created_at desc, m.id
  limit least(greatest(p_limit, 1), 100)
  offset greatest(p_offset, 0);
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 4. ZAHLEN FÜR FILTER
-- ─────────────────────────────────────────────────────────────────
-- open/answered: über alle Nachrichten (mit Suche).
-- Themen und undelivered: innerhalb von p_state (mit Suche).
-- undelivered_open: offene, nicht zugestellte Nachrichten (ohne Suche) für den Hinweis.
create or replace function support_inbox_counts(p_state text default 'open', p_search text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := nullif(trim(p_search), '');
  v_result jsonb;
begin
  if not is_platform_admin() then
    raise exception 'not_authorized';
  end if;
  with base as (
    select m.*
    from support_messages m
    left join auth.users u on u.id = m.sender_id
    left join profiles p on p.id = m.sender_id
    where v_q is null
       or m.message ilike '%' || v_q || '%'
       or u.email ilike '%' || v_q || '%'
       or p.full_name ilike '%' || v_q || '%'
  ), in_state as (
    select * from base
    where p_state = 'all'
       or (p_state = 'open' and answered_at is null)
       or (p_state = 'answered' and answered_at is not null)
  )
  select jsonb_build_object(
    'open',        (select count(*) from base where answered_at is null),
    'answered',    (select count(*) from base where answered_at is not null),
    'all',         (select count(*) from in_state),
    'undelivered', (select count(*) from in_state where mail_status in ('failed', 'not_configured')),
    'question',    (select count(*) from in_state where topic = 'question'),
    'problem',     (select count(*) from in_state where topic = 'problem'),
    'idea',        (select count(*) from in_state where topic = 'idea'),
    'other',       (select count(*) from in_state where topic = 'other'),
    'undelivered_open', (select count(*) from support_messages
                         where answered_at is null and mail_status in ('failed', 'not_configured'))
  ) into v_result;
  return v_result;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- RECHTE
-- ─────────────────────────────────────────────────────────────────
revoke all on function
  set_support_message_answered(uuid, boolean),
  support_inbox(text, text, text, int, int),
  support_inbox_counts(text, text)
from public, anon;

grant execute on function set_support_message_answered(uuid, boolean) to authenticated;
grant execute on function support_inbox(text, text, text, int, int) to authenticated;
grant execute on function support_inbox_counts(text, text) to authenticated;
