-- Beschäftigungsart „ungeklärt“ und Änderungsanfragen (2026-11-30)
--
-- Anlass: Per Import angelegte Verträge ohne bekannte Beschäftigungsart bekamen bisher einen
-- Platzhalter ('freelancer'), der wie ein echter Wert aussah.
--
--   * contracts.employment_type darf NULL sein = „ungeklärt“. Der bestehende Check
--     (freelancer | minijob | festangestellt) bleibt, NULL ist erlaubt.
--   * Solange die Beschäftigungsart eines Vertrags im Monat ungeklärt ist, entsteht für die Person
--     weder eine Gutschrift noch ein Tätigkeitsnachweis: billing_skip_reasons liefert
--     'employment_type_unresolved' (Prüfliste, automatischer Lauf, Zahlungslauf überspringen).
--     Lohnliste (get_payroll) und Minijob-Logik nehmen nur 'minijob'/'festangestellt' und lassen
--     ungeklärte Verträge aus, ohne einen Standard anzunehmen.
--   * Ändern nur noch per RPC (mit Verlaufseintrag), nie direkt per UPDATE:
--       - set_contract_employment_type: Firmen-Admin, Plattform-Admin, Kurskoordination mit Recht
--         „Verträge: darf“ (für Verträge, die sie sieht). Gilt für offene und aktive Verträge
--         (bewusste Ausnahme von der Sperre angenommener Konditionen). Bei einer Änderung muss der
--         Vertrag für die Abrechnung neu bestätigt werden (confirmed_at wird zurückgesetzt), die
--         Gutschrift-Form fällt bei Nicht-Freiberufler:innen auf „mit Kursliste“ zurück.
--       - Trainer:innen beantragen eine Änderung (employment_type_change_requests); erst die
--         Bestätigung durch die Firma (gleiche Rechte wie oben) ändert den Vertrag.
--   * Bereits ausgestellte Belege bleiben unverändert (eigene Kopie der Daten).

-- ─────────────────────────────────────────────────────────────────
-- 1. SCHEMA
-- ─────────────────────────────────────────────────────────────────

alter table contracts alter column employment_type drop not null;

comment on column contracts.employment_type is
  'freelancer | minijob | festangestellt; NULL = ungeklärt (keine Gutschrift/kein Nachweis, bis geklärt)';

-- Direkte Änderungen durch Endnutzer:innen sind gesperrt; security-definer-RPCs, Migrationen und
-- service_role laufen mit einer anderen Rolle (Muster wie enforce_contract_acceptance).
create or replace function guard_contract_employment_type()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if new.employment_type is distinct from old.employment_type then
    raise exception 'employment_type_change_via_rpc';
  end if;
  return new;
end;
$$;

revoke execute on function guard_contract_employment_type() from public, anon, authenticated;

drop trigger if exists contracts_guard_employment_type on contracts;
create trigger contracts_guard_employment_type
  before update on contracts
  for each row execute function guard_contract_employment_type();

create table employment_type_change_requests (
  id             uuid primary key default gen_random_uuid(),
  contract_id    uuid not null references contracts(id) on delete cascade,
  company_id     uuid not null references companies(id) on delete cascade,
  trainer_id     uuid not null references profiles(id) on delete cascade,
  current_type   text check (current_type in ('freelancer', 'minijob', 'festangestellt')),
  requested_type text not null check (requested_type in ('freelancer', 'minijob', 'festangestellt')),
  note           text check (note is null or length(note) <= 500),
  status         text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  decided_by     uuid references profiles(id) on delete set null,
  decided_at     timestamptz,
  decision_note  text check (decision_note is null or length(decision_note) <= 500),
  created_at     timestamptz not null default now()
);

-- Höchstens eine offene Anfrage je Vertrag.
create unique index employment_type_change_requests_one_pending
  on employment_type_change_requests (contract_id) where status = 'pending';
create index employment_type_change_requests_company_idx
  on employment_type_change_requests (company_id, status);
create index employment_type_change_requests_trainer_idx
  on employment_type_change_requests (trainer_id);

alter table employment_type_change_requests enable row level security;

-- Lesen: die Person selbst, Firmen-Admins, Plattform-Admins und die Kurskoordination, die den
-- Vertrag sieht. Schreiben ausschließlich über die RPCs unten.
create policy "employment_type_change_requests: lesen"
  on employment_type_change_requests for select
  using (
    trainer_id = auth.uid()
    or is_platform_admin()
    or is_company_admin(company_id)
    or coordinator_can_access_contract(contract_id)
  );

revoke all on employment_type_change_requests from anon, authenticated;
grant select on employment_type_change_requests to authenticated;

-- Schreibsperre für „Als Company-Admin ansehen“ (Migration 20261129120000).
create trigger read_only_view_employment_type_change_requests
  before insert or update or delete on employment_type_change_requests
  for each row execute function guard_read_only_view();

-- Datenschutz: Beim Anonymisieren einer Person (profiles.deleted_at) entfallen ihre Anfragen
-- (Freitext). Beim Löschen des Profils greift die Kaskade.
create or replace function gdpr_drop_employment_type_requests()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from employment_type_change_requests where trainer_id = new.id;
  return null;
end;
$$;

revoke execute on function gdpr_drop_employment_type_requests() from public, anon, authenticated;

create trigger profiles_gdpr_employment_type_requests
  after update of deleted_at on profiles
  for each row
  when (old.deleted_at is null and new.deleted_at is not null)
  execute function gdpr_drop_employment_type_requests();

-- ─────────────────────────────────────────────────────────────────
-- 2. RECHTE UND HILFSFUNKTIONEN
-- ─────────────────────────────────────────────────────────────────

create or replace function employment_type_label(p_type text)
returns text language sql immutable set search_path = public as $$
  select case p_type
    when 'freelancer' then 'Freiberuflich'
    when 'minijob' then 'Minijob'
    when 'festangestellt' then 'Festangestellt'
    else 'ungeklärt'
  end;
$$;

revoke execute on function employment_type_label(text) from public, anon, authenticated;

-- Wer darf die Beschäftigungsart eines Vertrags festlegen bzw. Anfragen entscheiden?
create or replace function can_set_contract_employment_type(target_contract_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from contracts c
    where c.id = target_contract_id
      and (
        is_platform_admin()
        or is_company_admin(c.company_id)
        or (coordinator_can_access_contract(c.id)
            and studio_admin_permission(c.company_id, 'contracts') = 'allowed')
      )
  );
$$;

revoke all on function can_set_contract_employment_type(uuid) from public, anon;
grant execute on function can_set_contract_employment_type(uuid) to authenticated;

-- Setzt die Beschäftigungsart (intern, ohne Rechteprüfung; Aufrufer prüft).
create or replace function contract_apply_employment_type(
  p_contract_id uuid, p_type text, p_reason text
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v contracts%rowtype;
begin
  select * into v from contracts where id = p_contract_id for update;
  if not found then
    raise exception 'contract_not_found';
  end if;
  if v.employment_type is not distinct from p_type then
    return;
  end if;

  update contracts
  set employment_type = p_type,
      -- Andere Beschäftigungsart = andere Abrechnung: Vertrag neu bestätigen.
      confirmed_at = null,
      confirmed_by = null,
      credit_note_form = case when p_type = 'freelancer' then credit_note_form else 'list' end,
      credit_note_label = case when p_type = 'freelancer' then credit_note_label else null end
  where id = p_contract_id;

  perform audit_write(
    v.company_id, 'contract', 'update',
    'Beschäftigungsart von ' || audit_person_label(v.trainer_id) || ': '
      || employment_type_label(v.employment_type) || ' → ' || employment_type_label(p_type)
      || coalesce(' (' || p_reason || ')', ''),
    v.id
  );
end;
$$;

revoke all on function contract_apply_employment_type(uuid, text, text) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 3. RPCs
-- ─────────────────────────────────────────────────────────────────

-- Firma legt die Beschäftigungsart direkt fest (NULL = ungeklärt).
create or replace function set_contract_employment_type(target_contract_id uuid, p_employment_type text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v contracts%rowtype;
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;

  select * into v from contracts where id = target_contract_id for update;
  if not found then
    raise exception 'contract_not_found';
  end if;
  if not can_set_contract_employment_type(target_contract_id) then
    raise exception 'not_authorized';
  end if;
  if v.status not in ('pending', 'active') then
    raise exception 'contract_not_editable';
  end if;
  if p_employment_type is not null
     and p_employment_type not in ('freelancer', 'minijob', 'festangestellt') then
    raise exception 'invalid_employment_type';
  end if;

  perform contract_apply_employment_type(target_contract_id, p_employment_type, null);

  -- Eine offene Anfrage mit genau diesem Wunsch ist damit erledigt.
  update employment_type_change_requests
  set status = 'approved', decided_by = auth.uid(), decided_at = now()
  where contract_id = target_contract_id
    and status = 'pending'
    and requested_type is not distinct from p_employment_type;
end;
$$;

revoke all on function set_contract_employment_type(uuid, text) from public, anon;
grant execute on function set_contract_employment_type(uuid, text) to authenticated;

-- Trainer:in beantragt eine andere Beschäftigungsart für den eigenen Vertrag.
create or replace function request_employment_type_change(
  target_contract_id uuid,
  p_employment_type text,
  p_note text default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v contracts%rowtype;
  v_id uuid;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;

  select * into v from contracts where id = target_contract_id for update;
  if not found or v.trainer_id <> auth.uid() or v.approval_status <> 'approved' then
    raise exception 'not_authorized';
  end if;
  if v.status not in ('pending', 'active') then
    raise exception 'contract_not_editable';
  end if;
  if p_employment_type is null
     or p_employment_type not in ('freelancer', 'minijob', 'festangestellt') then
    raise exception 'invalid_employment_type';
  end if;
  if v.employment_type is not distinct from p_employment_type then
    raise exception 'employment_type_unchanged';
  end if;
  if length(v_note) > 500 then
    raise exception 'note_too_long';
  end if;
  if exists (
    select 1 from employment_type_change_requests
    where contract_id = target_contract_id and status = 'pending'
  ) then
    raise exception 'employment_type_request_pending';
  end if;

  insert into employment_type_change_requests (
    contract_id, company_id, trainer_id, current_type, requested_type, note
  ) values (
    v.id, v.company_id, v.trainer_id, v.employment_type, p_employment_type, v_note
  )
  returning id into v_id;

  perform audit_write(
    v.company_id, 'contract', 'insert',
    audit_person_label(v.trainer_id) || ' beantragt Beschäftigungsart '
      || employment_type_label(p_employment_type) || ' (bisher ' || employment_type_label(v.employment_type) || ')',
    v.id
  );

  return v_id;
end;
$$;

revoke all on function request_employment_type_change(uuid, text, text) from public, anon;
grant execute on function request_employment_type_change(uuid, text, text) to authenticated;

-- Trainer:in zieht die eigene offene Anfrage zurück.
create or replace function withdraw_employment_type_change(target_request_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r employment_type_change_requests%rowtype;
begin
  select * into r from employment_type_change_requests where id = target_request_id for update;
  if not found or r.trainer_id <> auth.uid() then
    raise exception 'not_authorized';
  end if;
  if r.status <> 'pending' then
    raise exception 'request_not_pending';
  end if;

  update employment_type_change_requests
  set status = 'withdrawn', decided_by = auth.uid(), decided_at = now()
  where id = target_request_id;
end;
$$;

revoke all on function withdraw_employment_type_change(uuid) from public, anon;
grant execute on function withdraw_employment_type_change(uuid) to authenticated;

-- Firma bestätigt (ändert den Vertrag) oder lehnt ab.
create or replace function decide_employment_type_change(
  target_request_id uuid,
  p_approve boolean,
  p_note text default null
)
returns void language plpgsql security definer set search_path = public as $$
declare
  r employment_type_change_requests%rowtype;
  v contracts%rowtype;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;

  select * into r from employment_type_change_requests where id = target_request_id for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  if not can_set_contract_employment_type(r.contract_id) then
    raise exception 'not_authorized';
  end if;
  if r.status <> 'pending' then
    raise exception 'request_not_pending';
  end if;
  if length(v_note) > 500 then
    raise exception 'note_too_long';
  end if;

  select * into v from contracts where id = r.contract_id for update;

  if coalesce(p_approve, false) then
    if v.status not in ('pending', 'active') then
      raise exception 'contract_not_editable';
    end if;
    perform contract_apply_employment_type(r.contract_id, r.requested_type, 'Antrag bestätigt');
  else
    perform audit_write(
      v.company_id, 'contract', 'update',
      'Antrag auf Beschäftigungsart ' || employment_type_label(r.requested_type) || ' von '
        || audit_person_label(r.trainer_id) || ' abgelehnt',
      v.id
    );
  end if;

  update employment_type_change_requests
  set status = case when coalesce(p_approve, false) then 'approved' else 'rejected' end,
      decided_by = auth.uid(),
      decided_at = now(),
      decision_note = v_note
  where id = target_request_id;
end;
$$;

revoke all on function decide_employment_type_change(uuid, boolean, text) from public, anon;
grant execute on function decide_employment_type_change(uuid, boolean, text) to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 4. ABRECHNUNG: ungeklärt = keine Gutschrift, kein Nachweis
-- ─────────────────────────────────────────────────────────────────

-- Neueste Definition aus 20261126120000_credit_notes.sql, ergänzt um
-- 'employment_type_unresolved' (offene, aktive oder angenommene und beendete Verträge im Monat).
create or replace function billing_skip_reasons(
  p_company_id uuid, p_trainer_id uuid, p_kind text, p_month date, p_missing_rate integer
)
returns text[] language plpgsql stable security definer set search_path = public as $$
declare
  v_from date := date_trunc('month', p_month)::date;
  v_to date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;
  v_contract contracts%rowtype;
  v_reasons text[] := '{}';
  v_gaps text[];
begin
  if exists (
    select 1
    from contracts c
    where c.trainer_id = p_trainer_id
      and c.company_id = p_company_id
      and c.employment_type is null
      and c.approval_status = 'approved'
      and (c.status in ('pending', 'active') or (c.status = 'ended' and c.accepted_at is not null))
      and c.valid_from <= v_to
      and (c.valid_to is null or c.valid_to >= v_from)
  ) then
    v_reasons := array_append(v_reasons, 'employment_type_unresolved');
  end if;

  select c.* into v_contract
  from contracts c
  where c.trainer_id = p_trainer_id
    and c.company_id = p_company_id
    and c.status in ('active', 'ended')
    and ((p_kind = 'credit_note' and c.employment_type = 'freelancer')
         or (p_kind = 'statement' and c.employment_type <> 'freelancer'))
    and c.valid_from <= v_to
    and (c.valid_to is null or c.valid_to >= v_from)
  order by c.valid_from desc, c.created_at desc
  limit 1;

  if p_missing_rate > 0 then
    v_reasons := array_append(v_reasons, 'course_without_contract');
  end if;

  if v_contract.id is null then
    return array_append(v_reasons, 'contract_not_confirmed');
  end if;

  if v_contract.confirmed_at is null then
    v_reasons := array_append(v_reasons, 'contract_not_confirmed');
  end if;

  v_gaps := billing_master_data_gaps(v_contract.id);
  if p_kind = 'statement' then
    -- Für den Tätigkeitsnachweis genügt der Name.
    v_gaps := array(select g from unnest(v_gaps) g where g = 'name_missing');
  end if;

  return v_reasons || v_gaps;
end;
$$;

revoke all on function billing_skip_reasons(uuid, uuid, text, date, integer) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 5. DATENSCHUTZ: Anfragen in der Datenauskunft
-- ─────────────────────────────────────────────────────────────────

-- Neueste Definition aus 20261130112000_gdpr_team_teach_slots.sql, ergänzt um
-- employment_type_change_requests.
create or replace function export_user_data(target_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_all boolean := is_platform_admin();
  v_scope uuid[];
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;

  if not exists (select 1 from profiles where id = target_user_id) then
    raise exception 'user_not_found';
  end if;

  if not v_all then
    select array_agg(c) into v_scope
    from gdpr_user_company_ids(target_user_id) c
    where is_company_admin(c);

    if v_scope is null then
      raise exception 'not_authorized';
    end if;
  end if;

  select jsonb_build_object(
    'meta', jsonb_build_object(
      'type', 'user',
      'exported_at', now(),
      'exported_by', auth.uid(),
      'scope', case when v_all then 'all' else 'company' end,
      'company_ids', to_jsonb(v_scope)
    ),
    'account', (
      select jsonb_build_object(
        'id', p.id,
        'email', u.email,
        'account_created_at', u.created_at,
        'last_sign_in_at', u.last_sign_in_at,
        'deleted_at', p.deleted_at
      )
      from profiles p left join auth.users u on u.id = p.id
      where p.id = target_user_id
    ),
    'profile', (select to_jsonb(p) from profiles p where p.id = target_user_id),
    'company_admin_memberships', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'company_id', ca.company_id, 'company_name', co.name, 'created_at', ca.created_at
      ) order by ca.created_at), '[]'::jsonb)
      from company_admins ca join companies co on co.id = ca.company_id
      where ca.user_id = target_user_id
        and (v_all or ca.company_id = any(v_scope))
    ),
    'coordinator_memberships', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'company_id', s.company_id, 'studio_id', s.id, 'studio_name', s.name, 'created_at', sc.created_at
      ) order by sc.created_at), '[]'::jsonb)
      from studio_coordinators sc join studios s on s.id = sc.studio_id
      where sc.user_id = target_user_id
        and (v_all or s.company_id = any(v_scope))
    ),
    'contracts', (
      select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'company_name', co.name,
        'studio_ids', (select coalesce(jsonb_agg(cs.studio_id), '[]'::jsonb)
                       from contract_studios cs where cs.contract_id = c.id)
      ) order by c.valid_from), '[]'::jsonb)
      from contracts c join companies co on co.id = c.company_id
      where c.trainer_id = target_user_id
        and (v_all or c.company_id = any(v_scope))
    ),
    'course_plan_slots', (
      select coalesce(jsonb_agg(to_jsonb(sl) || jsonb_build_object(
        'studio_id', s.id, 'studio_name', s.name, 'company_id', s.company_id,
        'plan_status', cp.status, 'plan_valid_from', cp.valid_from, 'plan_valid_to', cp.valid_to,
        'course_type_name', ct.name,
        -- Rolle im Slot: erste Trainer:in oder zweite (Team Teach)
        'role', case when sl.trainer_id = target_user_id then 'trainer' else 'team_teach' end
      ) order by cp.valid_from, sl.weekday, sl.start_time), '[]'::jsonb)
      from course_plan_slots sl
      join course_plans cp on cp.id = sl.course_plan_id
      join studios s on s.id = cp.studio_id
      left join course_types ct on ct.id = sl.course_type_id
      where target_user_id in (sl.trainer_id, sl.team_teach_trainer_id)
        and (v_all or s.company_id = any(v_scope))
    ),
    'course_sessions', (
      select coalesce(jsonb_agg(to_jsonb(cs) || jsonb_build_object(
        'studio_name', s.name, 'company_id', s.company_id, 'course_type_name', ct.name
      ) order by cs.date, cs.start_time), '[]'::jsonb)
      from course_sessions cs
      join studios s on s.id = cs.studio_id
      left join course_types ct on ct.id = cs.course_type_id
      where cs.trainer_id = target_user_id
        and (v_all or s.company_id = any(v_scope))
    ),
    'substitute_assignments', (
      select coalesce(jsonb_agg(to_jsonb(sa) || jsonb_build_object(
        'studio_id', s.id, 'studio_name', s.name, 'company_id', s.company_id
      ) order by sa.date), '[]'::jsonb)
      from substitute_assignments sa
      join course_plan_slots sl on sl.id = sa.course_plan_slot_id
      join course_plans cp on cp.id = sl.course_plan_id
      join studios s on s.id = cp.studio_id
      where target_user_id in (sa.original_trainer_id, sa.substitute_trainer_id)
        and (v_all or s.company_id = any(v_scope))
    ),
    'employment_type_change_requests', (
      select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at), '[]'::jsonb)
      from employment_type_change_requests r
      where r.trainer_id = target_user_id
        and (v_all or r.company_id = any(v_scope))
    )
  ) into v_result;

  perform gdpr_log('user_exported', target_user_id,
    jsonb_build_object('scope', case when v_all then 'all' else 'company' end,
                       'company_ids', to_jsonb(v_scope)));

  return v_result;
end;
$$;

notify pgrst, 'reload schema';
