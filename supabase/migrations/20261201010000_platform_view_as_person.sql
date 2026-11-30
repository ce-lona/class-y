-- „Als Person ansehen“ für Plattform-Admins (nur lesend), analog zu „Als Firmen-Admin ansehen“.
--
-- Die Ansicht nutzt dieselbe Sitzungstabelle (max. 2 Stunden, eine Ansicht pro Plattform-Admin)
-- und merkt sich zusätzlich die angesehene Person. Solange sie aktiv ist, liefern die
-- „meine“-Lesefunktionen der Trainer-Seiten die Daten dieser Person: Sie fragen
-- effective_user_id() statt auth.uid(). effective_user_id() weicht nur ab, wenn die aufrufende
-- Person Plattform-Admin ist und eine nicht abgelaufene Personen-Ansicht hat; für alle anderen
-- bleibt es auth.uid(). Schreibfunktionen bleiben bei auth.uid() und können die angesehene Person
-- damit gar nicht treffen; zusätzlich sperren die bestehenden read_only_view-Trigger jedes
-- Schreiben während einer Ansicht. Start und Ende stehen im Verlauf der Firma.

alter table platform_view_sessions
  add column viewed_user_id uuid references profiles(id) on delete cascade;

comment on column platform_view_sessions.viewed_user_id is
  'Gesetzt bei „Als Person ansehen“: Person, deren Trainer-Sicht angezeigt wird (nur lesend).';

-- ─────────────────────────────────────────────────────────────────
-- Wessen „meine“ Daten gelesen werden.
-- ─────────────────────────────────────────────────────────────────
create or replace function effective_user_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select s.viewed_user_id
      from platform_view_sessions s
      where s.user_id = auth.uid()
        and s.viewed_user_id is not null
        and s.expires_at > now()
        and is_platform_admin()
    ),
    auth.uid()
  );
$$;

-- ─────────────────────────────────────────────────────────────────
-- Starten, beenden, abfragen
-- ─────────────────────────────────────────────────────────────────
create or replace function start_view_as_person(target_user_id uuid, target_company_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expires timestamptz;
begin
  if not is_platform_admin() then
    raise exception 'not_authorized';
  end if;
  if target_user_id is null or target_user_id = auth.uid() then
    raise exception 'invalid_target';
  end if;
  -- Nur Personen mit Vereinbarung in dieser Firma: daran hängt der Verlaufseintrag.
  if not exists (
    select 1 from contracts c
    where c.trainer_id = target_user_id and c.company_id = target_company_id
  ) then
    raise exception 'person_not_found';
  end if;

  insert into platform_view_sessions (user_id, company_id, viewed_user_id, started_at, expires_at)
  values (auth.uid(), target_company_id, target_user_id, now(), now() + interval '2 hours')
  on conflict (user_id) do update
    set company_id = excluded.company_id,
        viewed_user_id = excluded.viewed_user_id,
        started_at = excluded.started_at,
        expires_at = excluded.expires_at
  returning expires_at into v_expires;

  perform audit_write(target_company_id, 'platform', 'view_person_start',
    'Als ' || audit_person_label(target_user_id) || ' angesehen (nur lesend) durch '
      || audit_person_label(auth.uid()),
    target_user_id);
  return v_expires;
end;
$$;

-- Firmen-Ansicht: eine laufende Personen-Ansicht wird ersetzt (viewed_user_id zurücksetzen).
create or replace function start_view_as_company(target_company_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expires timestamptz;
begin
  if not is_platform_admin() then
    raise exception 'not_authorized';
  end if;
  if not exists (select 1 from companies where id = target_company_id) then
    raise exception 'company_not_found';
  end if;

  insert into platform_view_sessions (user_id, company_id, viewed_user_id, started_at, expires_at)
  values (auth.uid(), target_company_id, null, now(), now() + interval '2 hours')
  on conflict (user_id) do update
    set company_id = excluded.company_id,
        viewed_user_id = null,
        started_at = excluded.started_at,
        expires_at = excluded.expires_at
  returning expires_at into v_expires;

  perform audit_write(target_company_id, 'platform', 'view_start',
    'Als Firmen-Admin angesehen (nur lesend) durch ' || audit_person_label(auth.uid()));
  return v_expires;
end;
$$;

-- Beendet jede Ansicht (Firma oder Person).
create or replace function end_view_as_company()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company uuid;
  v_person uuid;
begin
  delete from platform_view_sessions where user_id = auth.uid()
  returning company_id, viewed_user_id into v_company, v_person;
  if v_company is null then
    return;
  end if;
  if v_person is not null then
    perform audit_write(v_company, 'platform', 'view_person_end',
      'Ansicht als ' || audit_person_label(v_person) || ' beendet', v_person);
  else
    perform audit_write(v_company, 'platform', 'view_end', 'Ansicht als Firmen-Admin beendet');
  end if;
end;
$$;

drop function get_my_view_session();
create function get_my_view_session()
returns table (
  company_id uuid,
  expires_at timestamptz,
  viewed_user_id uuid,
  viewed_name text,
  viewed_email text
)
language sql
stable
security definer
set search_path = public
as $$
  select s.company_id, s.expires_at, s.viewed_user_id,
         case when s.viewed_user_id is not null then
           coalesce(nullif(trim(p.full_name), ''), split_part(u.email::text, '@', 1))
         end,
         u.email::text
  from platform_view_sessions s
  left join profiles p on p.id = s.viewed_user_id
  left join auth.users u on u.id = s.viewed_user_id
  where s.user_id = auth.uid() and s.expires_at > now();
$$;

-- ─────────────────────────────────────────────────────────────────
-- „Meine“-Lesefunktionen der Trainer-Seiten: auth.uid() → effective_user_id().
-- Übernimmt jeweils die aktuelle Definition, damit nichts von späteren Änderungen verloren geht.
-- Wer eine dieser Funktionen später neu anlegt, muss effective_user_id() beibehalten
-- (prüft supabase/tests/database/platform_view_as_person.test.sql).
-- ─────────────────────────────────────────────────────────────────
do $$
declare
  v_names text[] := array[
    'get_trainer_studios',
    'get_trainer_studio_slots',
    'get_my_course_sessions',
    'get_my_substitutions',
    'get_open_substitutions',
    'get_my_team_teach_invites',
    'get_company_colleagues',
    'get_my_contracts',
    'get_my_billing_documents',
    'get_my_billing_companies',
    'get_billing_export'
  ];
  v_fn record;
  v_def text;
  v_seen text[] := '{}';
begin
  for v_fn in
    select p.oid, p.proname, p.prosecdef
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any (v_names)
  loop
    -- effective_user_id() ist nur für security-definer-Funktionen ausführbar.
    if not v_fn.prosecdef then
      raise exception 'view_as_person: % ist nicht security definer', v_fn.proname;
    end if;
    v_def := pg_get_functiondef(v_fn.oid);
    if position('auth.uid()' in v_def) = 0 then
      raise exception 'view_as_person: % enthält kein auth.uid()', v_fn.proname;
    end if;
    execute replace(v_def, 'auth.uid()', 'effective_user_id()');
    v_seen := v_seen || v_fn.proname::text;
  end loop;

  if exists (select 1 from unnest(v_names) n where n <> all (v_seen)) then
    raise exception 'view_as_person: nicht alle Funktionen gefunden (%)', v_seen;
  end if;
end;
$$;

-- Steuer- und Bankdaten der Profilseite. Bisher direkt aus der Tabelle (RLS: nur eigene Zeile);
-- als Funktion auch in der Personen-Ansicht lesbar, die IBAN dort nur gekürzt.
create or replace function get_my_billing_details()
returns table (tax_number text, vat_id text, iban text)
language sql
stable
security definer
set search_path = public
as $$
  select d.tax_number,
         d.vat_id,
         case
           when effective_user_id() = auth.uid() or d.iban is null then d.iban
           else '•••• ' || right(d.iban, 4)
         end
  from trainer_billing_details d
  where d.user_id = effective_user_id();
$$;

-- ─────────────────────────────────────────────────────────────────
-- Schreibsperren ergänzen
-- ─────────────────────────────────────────────────────────────────
drop trigger if exists read_only_view_trainer_billing_details on trainer_billing_details;
create trigger read_only_view_trainer_billing_details
  before insert or update or delete on trainer_billing_details
  for each row execute function guard_read_only_view();

-- Profile: Während einer Personen-Ansicht keine Änderungen an Stammdaten oder Einstellungen.
-- Sprache und gesehene Rundgänge bleiben änderbar (Benutzermenü der Plattform-Admins).
create or replace function guard_person_view_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if effective_user_id() is distinct from auth.uid() then
    if tg_op = 'DELETE' then
      raise exception 'read_only_view';
    end if;
    if tg_op = 'INSERT'
       or (to_jsonb(new) - array['locale', 'onboarding_seen'])
          is distinct from (to_jsonb(old) - array['locale', 'onboarding_seen']) then
      raise exception 'read_only_view';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists read_only_person_view_profiles on profiles;
create trigger read_only_person_view_profiles
  before insert or update or delete on profiles
  for each row execute function guard_person_view_profile();

-- ─────────────────────────────────────────────────────────────────
-- Rechte
-- ─────────────────────────────────────────────────────────────────
revoke execute on function effective_user_id() from public, anon, authenticated;
revoke execute on function guard_person_view_profile() from public, anon, authenticated;
revoke execute on function start_view_as_person(uuid, uuid) from public, anon;
revoke execute on function get_my_view_session() from public, anon;
revoke execute on function get_my_billing_details() from public, anon;
grant execute on function start_view_as_person(uuid, uuid) to authenticated;
grant execute on function get_my_view_session() to authenticated;
grant execute on function get_my_billing_details() to authenticated;
