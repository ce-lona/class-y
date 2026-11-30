-- Support-Posteingang: interne Notizen und Absender-Firma.
--
--   1. support_message_notes: Notizen der Plattform-Admins zu einer Nachricht (gehen nicht an
--      die Absender:in). Lesen/Schreiben nur über die Funktionen unten.
--   2. add_support_message_note(message_id, body) / support_message_notes(message_id)
--   3. support_inbox(...) liefert zusätzlich die Firma der Absender:in, wer als beantwortet
--      markiert hat und die Zahl der Notizen.

-- ─────────────────────────────────────────────────────────────────
-- 1. TABELLE
-- ─────────────────────────────────────────────────────────────────
create table support_message_notes (
  id          uuid primary key default gen_random_uuid(),
  message_id  uuid not null references support_messages(id) on delete cascade,
  author_id   uuid references auth.users(id) on delete set null,
  body        text not null check (char_length(body) between 1 and 5000),
  created_at  timestamptz not null default now()
);

create index support_message_notes_message_idx on support_message_notes (message_id, created_at);

alter table support_message_notes enable row level security;

create policy "support_message_notes: platform_admin liest"
  on support_message_notes for select
  using (is_platform_admin());

revoke insert, update, delete on support_message_notes from authenticated;
revoke all on support_message_notes from anon;

-- ─────────────────────────────────────────────────────────────────
-- 2. NOTIZEN
-- ─────────────────────────────────────────────────────────────────
create or replace function add_support_message_note(p_message_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_body text := trim(p_body);
  v_id uuid;
begin
  if not is_platform_admin() then
    raise exception 'not_authorized';
  end if;
  if v_body is null or v_body = '' then
    raise exception 'note_required';
  end if;
  if char_length(v_body) > 5000 then
    raise exception 'note_too_long';
  end if;
  if not exists (select 1 from support_messages where id = p_message_id) then
    raise exception 'not_found';
  end if;
  insert into support_message_notes (message_id, author_id, body)
  values (p_message_id, auth.uid(), v_body)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function support_message_notes(p_message_id uuid)
returns table (id uuid, body text, created_at timestamptz, author_id uuid, author_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then
    raise exception 'not_authorized';
  end if;
  return query
  select n.id, n.body, n.created_at, n.author_id, coalesce(p.full_name, u.email::text)
  from support_message_notes n
  left join profiles p on p.id = n.author_id
  left join auth.users u on u.id = n.author_id
  where n.message_id = p_message_id
  order by n.created_at, n.id;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 3. POSTEINGANG MIT FIRMA, BEANTWORTET VON, NOTIZEN
-- ─────────────────────────────────────────────────────────────────
-- Firma: alle Firmen, in denen die Absender:in Admin, Kurskoordination oder Trainer:in mit
-- aktiver Vereinbarung ist; die erste nach Name, dazu die Anzahl.
drop function support_inbox(text, text, text, int, int);

create function support_inbox(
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
  sender_name text,
  answered_by_name text,
  company_id uuid,
  company_name text,
  company_count int,
  note_count int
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
         m.answered_at, u.email::text, p.full_name,
         coalesce(ap.full_name, au.email::text),
         co.first_id, co.first_name, coalesce(co.n, 0)::int,
         (select count(*)::int from support_message_notes n where n.message_id = m.id)
  from support_messages m
  left join auth.users u on u.id = m.sender_id
  left join profiles p on p.id = m.sender_id
  left join auth.users au on au.id = m.answered_by
  left join profiles ap on ap.id = m.answered_by
  left join lateral (
    select (array_agg(c.id order by c.name, c.id))[1] as first_id,
           (array_agg(c.name order by c.name, c.id))[1] as first_name,
           count(*) as n
    from companies c
    where c.id in (
      select ca.company_id from company_admins ca where ca.user_id = m.sender_id
      union
      select s.company_id from studio_coordinators sc join studios s on s.id = sc.studio_id
      where sc.user_id = m.sender_id
      union
      select ct.company_id from contracts ct where ct.trainer_id = m.sender_id and ct.status = 'active'
    )
  ) co on true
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
-- RECHTE
-- ─────────────────────────────────────────────────────────────────
revoke all on function
  add_support_message_note(uuid, text),
  support_message_notes(uuid),
  support_inbox(text, text, text, int, int)
from public, anon;

grant execute on function add_support_message_note(uuid, text) to authenticated;
grant execute on function support_message_notes(uuid) to authenticated;
grant execute on function support_inbox(text, text, text, int, int) to authenticated;
