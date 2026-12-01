-- Nachmeldungen: Kurse aus einem früheren Monat mit der nächsten Gutschrift abrechnen.
--
--   • course_sessions.billing_month: Monat, in dem der Kurs abgerechnet wird, wenn er nicht im
--     eigenen Monat abgerechnet wird (null = Monat des Kursdatums). Setzen nur über die RPCs
--     unten bzw. log_course_for_trainer (Guard-Trigger), nie direkt durch Trainer:innen.
--   • defer_billing_courses(company, monat, person): Firmen-Admins (und die Kurskoordination mit
--     dem Recht „Abrechnungen ausstellen“) schieben die noch nicht abgerechneten Kurse einer Person
--     aus einem vergangenen Monat auf die nächste Gutschrift. Zielmonat = der nächste Monat nach dem
--     Kursmonat, für den die Person noch keinen Beleg hat (und in dem sie eine Vereinbarung hat).
--   • undo_billing_course_deferral(company, zielmonat, person): zurücknehmen, solange die
--     Nachmeldung noch nicht auf einem Beleg steht.
--   • billing_compute: rechnet Nachmeldungen im Zielmonat mit ab (Zeile mit "late": true, Extras
--     "late" mit Anzahl, frühestem Datum und Monaten) und lässt sie im Kursmonat weg. Gibt es am
--     Kursdatum keine Vereinbarung, gilt der Satz der Vereinbarung im Zielmonat.
--   • log_course_for_trainer: Admins dürfen einen Kurs vor Beginn der Vereinbarung eintragen, wenn
--     der Monat vorbei ist und die Vereinbarung später beginnt. Der Kurs ist dann automatisch eine
--     Nachmeldung (billing_month = nächste Gutschrift).
--   • Sperre abgerechneter Kurse (course_session_billed) prüft den Abrechnungsmonat.

alter table course_sessions
  add column billing_month date
    check (billing_month is null or billing_month = date_trunc('month', billing_month)::date);

comment on column course_sessions.billing_month is
  'Nachmeldung: Monat (1. des Monats), in dem der Kurs abgerechnet wird. null = Monat des Kursdatums.';

create index course_sessions_billing_month_idx on course_sessions (billing_month)
  where billing_month is not null;

-- Nur RPCs (security definer) setzen billing_month.
create or replace function guard_course_session_billing_month()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if (tg_op = 'INSERT' and new.billing_month is not null)
     or (tg_op = 'UPDATE' and new.billing_month is distinct from old.billing_month) then
    raise exception 'not_authorized';
  end if;
  return new;
end;
$$;

revoke all on function guard_course_session_billing_month() from public, anon, authenticated;

drop trigger if exists course_sessions_billing_month on course_sessions;
create trigger course_sessions_billing_month
  before insert or update of billing_month on course_sessions
  for each row execute function guard_course_session_billing_month();

-- ─────────────────────────────────────────────────────────────────
-- Hilfsfunktionen
-- ─────────────────────────────────────────────────────────────────

-- Honorar einer Kurszeile (gleiche Regeln wie billing_export_rows).
create or replace function billing_line_fee(
  p_rate_model text, p_rate_amount numeric, p_minutes integer, p_round_45 boolean
)
returns numeric language sql immutable set search_path = public as $$
  select case
    when p_rate_model is null or p_rate_amount is null then null
    when p_rate_model = 'per_course' then round(p_rate_amount, 2)
    when p_rate_model = 'hourly' and p_round_45 then
      round(p_rate_amount * billing_hours(greatest(0, p_minutes), true), 2)
    when p_rate_model = 'hourly' then round(p_rate_amount * greatest(0, p_minutes) / 60.0, 2)
    when p_rate_model = 'per_minute' then round(p_rate_amount * greatest(0, p_minutes), 2)
    else null -- fixed: Monatspauschale, nicht je Kurs
  end;
$$;

-- Nächster Monat nach p_after, für den die Person noch keinen (gültigen) Kurs-Beleg hat und in dem
-- sie eine Vereinbarung hat. Ohne Vereinbarung im Monat, aber mit einer späteren: deren Startmonat.
create or replace function billing_late_target_month(p_company_id uuid, p_trainer_id uuid, p_after date)
returns date language plpgsql stable security definer set search_path = public as $$
declare
  v_month date := (date_trunc('month', p_after) + interval '1 month')::date;
  v_next date;
  i integer := 0;
begin
  loop
    i := i + 1;
    if i > 60 then
      return v_month;
    end if;

    if exists (
      select 1 from billing_documents d
      where d.company_id = p_company_id
        and d.trainer_id = p_trainer_id
        and d.month = v_month
        and d.kind in ('credit_note', 'statement')
        and d.purpose = 'courses'
        and d.status not in ('cancelled', 'superseded')
    ) then
      v_month := (v_month + interval '1 month')::date;
      continue;
    end if;

    if not exists (
      select 1 from contracts c
      where c.company_id = p_company_id
        and c.trainer_id = p_trainer_id
        and c.status in ('active', 'ended')
        and c.valid_from <= (v_month + interval '1 month' - interval '1 day')::date
        and (c.valid_to is null or c.valid_to >= v_month)
    ) then
      select min(c.valid_from) into v_next
      from contracts c
      where c.company_id = p_company_id
        and c.trainer_id = p_trainer_id
        and c.status in ('active', 'ended')
        and c.valid_from > v_month;
      if v_next is not null then
        v_month := date_trunc('month', v_next)::date;
        continue;
      end if;
    end if;

    return v_month;
  end loop;
end;
$$;

-- Steht der Kurs auf einem gültigen Kurs-Beleg seines Abrechnungsmonats?
create or replace function billing_session_on_document(p_session_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from course_sessions cs
    join studios s on s.id = cs.studio_id
    join billing_documents d
      on d.company_id = s.company_id
     and d.trainer_id = cs.trainer_id
     and d.month = coalesce(cs.billing_month, date_trunc('month', cs.date)::date)
     and d.kind in ('credit_note', 'statement')
     and d.purpose = 'courses'
     and d.status not in ('cancelled', 'superseded')
     and (d.studio_id is null or d.studio_id = cs.studio_id)
    where cs.id = p_session_id
      and exists (
        select 1 from jsonb_array_elements(coalesce(d.snapshot -> 'lines', '[]'::jsonb)) l
        where l ->> 'key' = 'session:' || cs.id::text)
  );
$$;

-- Darf ein Admin den Kurs vor Beginn der Vereinbarung als Nachmeldung eintragen? Liefert den
-- Abrechnungsmonat oder null (dann gilt trainer_not_cleared).
create or replace function late_course_billing_month(
  p_company_id uuid, p_trainer_id uuid, p_studio_id uuid, p_date date
)
returns date language sql stable security definer set search_path = public as $$
  select case
    when p_date < date_trunc('month', current_date)::date and exists (
      select 1
      from contracts c
      where c.company_id = p_company_id
        and c.trainer_id = p_trainer_id
        and c.status = 'active'
        and c.approval_status = 'approved'
        and c.valid_from > p_date
        and (
          not exists (select 1 from contract_studios x where x.contract_id = c.id)
          or exists (select 1 from contract_studios x where x.contract_id = c.id and x.studio_id = p_studio_id)
        )
    ) then billing_late_target_month(p_company_id, p_trainer_id, p_date)
  end;
$$;

revoke all on function
  billing_line_fee(text, numeric, integer, boolean),
  billing_late_target_month(uuid, uuid, date),
  billing_session_on_document(uuid),
  late_course_billing_month(uuid, uuid, uuid, date)
from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- Sperre abgerechneter Kurse: Abrechnungsmonat statt Kursmonat
-- ─────────────────────────────────────────────────────────────────

create or replace function guard_course_session_billed_change()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    if course_session_billed(old.trainer_id, old.studio_id, coalesce(old.billing_month, old.date)) then
      raise exception 'course_session_billed';
    end if;
    return old;
  end if;

  if new.status is distinct from old.status
     and course_session_billed(old.trainer_id, old.studio_id, coalesce(old.billing_month, old.date)) then
    raise exception 'course_session_billed';
  end if;
  return new;
end;
$$;

create or replace function guard_course_session_participants_billed()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon')
     and old.status = 'completed'
     and new.participant_count is distinct from old.participant_count
     and course_session_billed(old.trainer_id, old.studio_id, coalesce(old.billing_month, old.date)) then
    raise exception 'course_session_billed';
  end if;
  return new;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- Berechnung
-- ─────────────────────────────────────────────────────────────────

create or replace function billing_compute(p_company_id uuid, p_month date, p_studio_id uuid)
returns table (
  trainer_id uuid,
  kind text,
  purpose text,
  employment_type text,
  lines jsonb,
  course_count integer,
  minutes integer,
  fixed_amount numeric,
  net numeric,
  missing_rate integer,
  extras jsonb
)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_from date := date_trunc('month', p_month)::date;
  v_to date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;
  v_all_studios uuid[];
  v_rules company_billing_rules := billing_rules_for(p_company_id);
  v_deduct boolean;
begin
  v_deduct := v_rules.deduction_enabled and v_rules.deduction_confirmed and v_rules.deduction_amount > 0;

  select coalesce(array_agg(st.id), '{}') into v_all_studios
  from studios st where st.company_id = p_company_id;

  return query
  with deferred_in as (
    -- Nachmeldungen aus früheren Monaten, die in diesem Monat abgerechnet werden.
    select cs.trainer_id, min(cs.date) as min_date, array_agg(cs.id) as ids
    from course_sessions cs
    join studios st on st.id = cs.studio_id
    where st.company_id = p_company_id
      and cs.billing_month = v_from
      and cs.date < v_from
    group by cs.trainer_id
  ),
  src as (
    select r.*, false as late
    from billing_export_rows(p_company_id, v_from, v_to, v_all_studios, null) r
    -- Auf eine spätere Gutschrift geschoben: nicht in diesem Monat.
    where not exists (
      select 1 from course_sessions d
      where d.id = r.session_id and d.billing_month is not null and d.billing_month <> v_from)
    union all
    select r.*, true as late
    from deferred_in di
    cross join lateral billing_export_rows(p_company_id, di.min_date, (v_from - 1), v_all_studios, di.trainer_id) r
    where r.session_id = any(di.ids)
  ),
  resolved as (
    -- Nachmeldung ohne Vereinbarung am Kursdatum (z. B. vor Vertragsbeginn): Satz der Vereinbarung
    -- im Abrechnungsmonat.
    select r.row_key, r.session_id, r.studio_id, r.studio_name, r.course_date, r.start_time,
           r.end_time, r.duration_min, r.course_type_name, r.trainer_id, r.category, r.is_ad_hoc,
           r.late,
           coalesce(r.employment_type, fb.employment_type) as employment_type,
           coalesce(r.rate_model, fb.rate_model) as rate_model,
           case when r.rate_model is null then fb.rate_amount else r.rate_amount end as rate_amount,
           case when r.rate_model is null and fb.rate_model is not null
                then billing_line_fee(fb.rate_model, fb.rate_amount, r.duration_min, v_rules.round_45)
                else r.fee end as fee
    from src r
    left join lateral (
      select c.employment_type, c.rate_model, c.rate_amount
      from contracts c
      where c.trainer_id = r.trainer_id
        and c.company_id = p_company_id
        and c.status in ('active', 'ended')
        and c.valid_from <= v_to
        and (c.valid_to is null or c.valid_to >= v_from)
      order by (c.status = 'active') desc, c.valid_from desc, c.created_at desc
      limit 1
    ) fb on r.late and r.rate_model is null
    where r.category in ('given', 'substitution')
      and (p_studio_id is null or r.studio_id = p_studio_id)
  ),
  all_rows as (
    select r.*,
           case when r.employment_type = 'freelancer' or r.employment_type is null
                then 'credit_note' else 'statement' end as doc_kind
    from resolved r
  ),
  with_prov as (
    select a.*,
           cs.participant_count,
           case
             when a.rate_model is not null
                  and (a.late or (billing_contract_on(p_company_id, a.trainer_id, a.course_date)).id is not null)
               then billing_provision_amount(v_rules, a.studio_id, a.course_type_name, a.course_date, a.start_time, a.duration_min, cs.participant_count)
             else 0::numeric
           end as provision
    from all_rows a
    left join course_sessions cs on cs.id = a.session_id
  ),
  course_agg as (
    select
      s.trainer_id,
      s.doc_kind,
      (array_agg(s.employment_type order by s.course_date desc) filter (where s.employment_type is not null))[1] as employment_type,
      jsonb_agg(
        jsonb_build_object(
          'key', s.row_key,
          'date', s.course_date,
          'start', to_char(s.start_time, 'HH24:MI'),
          'end', to_char(s.end_time, 'HH24:MI'),
          'minutes', s.duration_min,
          'studio_id', s.studio_id,
          'studio', s.studio_name,
          'course', s.course_type_name,
          'substitution', s.category = 'substitution',
          'ad_hoc', s.is_ad_hoc,
          'rate_model', s.rate_model,
          'fee', s.fee
        )
        || case when s.provision > 0
                then jsonb_build_object('participants', s.participant_count, 'provision', s.provision)
                else '{}'::jsonb end
        || case when s.late then jsonb_build_object('late', true) else '{}'::jsonb end
        order by s.course_date, s.start_time, s.studio_name, s.row_key
      ) as lines,
      count(*)::integer as course_count,
      sum(s.duration_min)::integer as minutes,
      case when p_studio_id is null then max(s.rate_amount) filter (where s.rate_model = 'fixed') end as fixed_amount,
      coalesce(sum(s.fee), 0) as fees,
      coalesce(sum(s.provision), 0) as provision,
      (count(*) filter (where s.provision > 0))::integer as provision_count,
      coalesce(sum(ceil(s.duration_min / 60.0)) filter (where s.provision > 0), 0)::integer as provision_hours,
      (count(*) filter (where s.rate_model is null))::integer as missing_rate,
      (count(*) filter (where s.late))::integer as late_count,
      min(s.course_date) filter (where s.late) as late_from,
      to_jsonb(array(
        select distinct to_char(x.course_date, 'YYYY-MM')
        from with_prov x
        where x.late and x.trainer_id = s.trainer_id and x.doc_kind = s.doc_kind
        order by 1
      )) as late_months
    from with_prov s
    group by s.trainer_id, s.doc_kind
  ),
  coord_src as (
    select f.trainer_id, f.studio_id, st.name as studio_name, f.amount,
           billing_month_contract(p_company_id, f.trainer_id, 'credit_note', v_from) as fc
    from studio_coordination_fees f
    join studios st on st.id = f.studio_id
    where p_studio_id is null and f.company_id = p_company_id
  ),
  -- Angestellte bekommen die Pauschale über die Lohnliste, nicht über einen Beleg. Ohne
  -- Freiberufler-Vertrag im Monat (z. B. vor Vertragsbeginn) gibt es keine Pauschale.
  coord as (
    select c.trainer_id,
           jsonb_agg(jsonb_build_object('studio_id', c.studio_id, 'studio', c.studio_name, 'amount', c.amount)
                     order by c.studio_name, c.studio_id) as items,
           sum(c.amount) as amount,
           max(coalesce((c.fc).credit_note_form, 'list')) as form
    from coord_src c
    where (c.fc).id is not null
    group by c.trainer_id
  ),
  credit_courses as (
    select coalesce(ca.trainer_id, co.trainer_id) as trainer_id,
           ca.employment_type,
           coalesce(ca.lines, '[]'::jsonb) as lines,
           coalesce(ca.course_count, 0) as course_count,
           coalesce(ca.minutes, 0) as minutes,
           ca.fixed_amount,
           coalesce(ca.fees, 0) as fees,
           coalesce(ca.provision, 0) as provision,
           coalesce(ca.provision_count, 0) as provision_count,
           coalesce(ca.provision_hours, 0) as provision_hours,
           co.items as coord_items,
           coalesce(co.amount, 0) as coord_amount,
           coalesce(ca.missing_rate, 0) as missing_rate,
           coalesce(ca.late_count, 0) as late_count,
           ca.late_from,
           ca.late_months
    from (select * from course_agg x where x.doc_kind = 'credit_note') ca
    full join (
      -- Zeile auf der Kurs-Gutschrift; bei „Eine Summenzeile“ immer im selben Betrag.
      select * from coord y where v_rules.coordination_document = 'line' or y.form = 'summary'
    ) co on co.trainer_id = ca.trainer_id
  ),
  credit_calc as (
    select cc.*,
           coalesce((k.c).credit_note_form, 'list') as form,
           (k.c).credit_note_label as label,
           cc.fees + coalesce(cc.fixed_amount, 0) + cc.provision + cc.coord_amount as pre_net
    from credit_courses cc
    cross join lateral (
      select billing_month_contract(p_company_id, cc.trainer_id, 'credit_note', v_from) as c
    ) k
  ),
  credit_final as (
    select x.*,
           case when v_deduct and x.pre_net > 0 and x.pre_net >= v_rules.deduction_min_net
                then least(v_rules.deduction_amount, x.pre_net)
                else 0::numeric end as deduction
    from credit_calc x
  )
  select f.trainer_id, 'credit_note'::text, 'courses'::text, f.employment_type, f.lines,
         f.course_count, f.minutes, f.fixed_amount, f.pre_net - f.deduction, f.missing_rate,
         jsonb_strip_nulls(jsonb_build_object(
           'provision', case when f.provision > 0 then jsonb_build_object(
               'amount', f.provision, 'count', f.provision_count, 'hours', f.provision_hours,
               'rate', v_rules.provision_amount) end,
           'coordination', case when f.coord_amount > 0 then f.coord_items end,
           'deduction', case when f.deduction > 0 then jsonb_build_object(
               'label', v_rules.deduction_label, 'amount', f.deduction) end,
           'summary', case
               when f.form = 'summary' then jsonb_build_object(
                 'label', coalesce(nullif(trim(f.label), ''), 'Kurskoordination'), 'amount', f.pre_net)
               -- Zusammengefasste Gutschrift: Kurse + Kurskoordination als ein Betrag.
               when v_rules.coordination_document = 'line' and f.coord_amount > 0 then jsonb_build_object(
                 'label', coalesce(nullif(trim(v_rules.coordination_label), ''), 'Kurskoordination'),
                 'amount', f.pre_net)
             end,
           'late', case when f.late_count > 0 then jsonb_build_object(
               'count', f.late_count, 'from', f.late_from, 'months', f.late_months) end
         ))
  from credit_final f
  union all
  select s.trainer_id, 'statement'::text, 'courses'::text, s.employment_type, s.lines,
         s.course_count, s.minutes, s.fixed_amount, s.fees + coalesce(s.fixed_amount, 0) + s.provision,
         s.missing_rate,
         jsonb_strip_nulls(jsonb_build_object(
           'provision', case when s.provision > 0 then jsonb_build_object(
               'amount', s.provision, 'count', s.provision_count, 'hours', s.provision_hours,
               'rate', v_rules.provision_amount) end,
           'late', case when s.late_count > 0 then jsonb_build_object(
               'count', s.late_count, 'from', s.late_from, 'months', s.late_months) end
         ))
  from course_agg s
  where s.doc_kind = 'statement'
  union all
  select c.trainer_id, 'credit_note'::text, 'coordination'::text, 'freelancer'::text, '[]'::jsonb,
         0, 0, null::numeric, c.amount, 0, jsonb_build_object('coordination', c.items)
  from coord c
  where v_rules.coordination_document = 'own' and c.form <> 'summary' and c.amount > 0;
end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- RPCs: auf nächste Gutschrift / zurücknehmen
-- ─────────────────────────────────────────────────────────────────

-- Schiebt die noch nicht abgerechneten Kurse der Person aus p_month auf die nächste Gutschrift.
-- Liefert {count, target_month}.
create or replace function defer_billing_courses(target_company_id uuid, p_month date, p_trainer_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_target date;
  v_count integer;
begin
  if not billing_can_issue(target_company_id, null) then
    raise exception 'not_authorized';
  end if;
  if v_month >= date_trunc('month', current_date)::date then
    raise exception 'month_not_finished';
  end if;

  v_target := billing_late_target_month(target_company_id, p_trainer_id, v_month);

  update course_sessions cs
  set billing_month = v_target
  from studios s
  where s.id = cs.studio_id
    and s.company_id = target_company_id
    and cs.trainer_id = p_trainer_id
    and cs.status = 'completed'
    and coalesce(cs.review_status, 'approved') <> 'rejected'
    and coalesce(cs.billing_month, date_trunc('month', cs.date)::date) = v_month
    and not billing_session_on_document(cs.id);
  get diagnostics v_count = row_count;

  if v_count = 0 then
    raise exception 'nothing_to_defer';
  end if;

  return jsonb_build_object('count', v_count, 'target_month', v_target);
end;
$$;

-- Nimmt Nachmeldungen im Monat p_month zurück (Kurse zählen wieder in ihrem eigenen Monat),
-- solange sie noch nicht auf einem Beleg stehen. Liefert die Anzahl.
create or replace function undo_billing_course_deferral(target_company_id uuid, p_month date, p_trainer_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_count integer;
begin
  if not billing_can_issue(target_company_id, null) then
    raise exception 'not_authorized';
  end if;

  update course_sessions cs
  set billing_month = null
  from studios s
  where s.id = cs.studio_id
    and s.company_id = target_company_id
    and cs.trainer_id = p_trainer_id
    and cs.billing_month = v_month
    and cs.date < v_month
    and not billing_session_on_document(cs.id);
  get diagnostics v_count = row_count;

  if v_count = 0 then
    raise exception 'nothing_to_defer';
  end if;
  return v_count;
end;
$$;

revoke all on function defer_billing_courses(uuid, date, uuid) from public, anon;
grant execute on function defer_billing_courses(uuid, date, uuid) to authenticated;
revoke all on function undo_billing_course_deferral(uuid, date, uuid) from public, anon;
grant execute on function undo_billing_course_deferral(uuid, date, uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- Kurs für Trainer:in eintragen: vor Vertragsbeginn als Nachmeldung
-- ─────────────────────────────────────────────────────────────────

create or replace function log_course_for_trainer(
  p_studio_id uuid,
  p_trainer_id uuid,
  p_date date,
  p_start_time time,
  p_end_time time,
  p_course_type_id uuid,
  p_participant_count integer default null,
  p_notes text default null,
  p_team_teach_trainer_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company_id uuid;
  v_session_id uuid;
  v_review_status text;
  v_partner_session_id uuid;
  v_partner_review text;
  v_late date;
  v_partner_late date;
begin
  select company_id into v_company_id from studios where id = p_studio_id;
  if v_company_id is null then
    raise exception 'studio_not_found';
  end if;

  if not (is_platform_admin()
          or is_company_admin(v_company_id)
          or is_studio_coordinator(p_studio_id)) then
    raise exception 'not_authorized';
  end if;

  if p_trainer_id is null then
    raise exception 'trainer_required';
  end if;

  if p_date is null or p_start_time is null or p_end_time is null or p_end_time <= p_start_time then
    raise exception 'invalid_time_range';
  end if;

  if (p_date + p_start_time) > (now() at time zone 'Europe/Berlin') then
    raise exception 'course_not_started';
  end if;

  if p_course_type_id is null then
    raise exception 'course_type_required';
  end if;
  if not exists (
    select 1 from course_types ct
    where ct.id = p_course_type_id
      and ct.company_id = v_company_id
      and ct.approval_status = 'approved'
  ) then
    raise exception 'course_type_required';
  end if;
  -- Kurstypen mit Studio-Zuordnung gibt es nur in diesen Studios.
  if exists (select 1 from course_type_studios cts where cts.course_type_id = p_course_type_id)
     and not exists (
       select 1 from course_type_studios cts
       where cts.course_type_id = p_course_type_id and cts.studio_id = p_studio_id
     ) then
    raise exception 'course_type_not_in_studio';
  end if;

  -- Vor Beginn der Vereinbarung (Monat vorbei): Nachmeldung auf die nächste Gutschrift.
  if not trainer_cleared_for_studio(p_trainer_id, p_studio_id, p_date) then
    v_late := late_course_billing_month(v_company_id, p_trainer_id, p_studio_id, p_date);
    if v_late is null then
      raise exception 'trainer_not_cleared';
    end if;
  end if;

  -- Team Teach: zweite Person bekommt einen eigenen Eintrag (team_teach_of) wie nach einer
  -- bestätigten Team-Teach-Anfrage und wird nach ihrer eigenen Vereinbarung vergütet.
  if p_team_teach_trainer_id is not null then
    if not (course_settings_for(v_company_id)).team_teach then
      raise exception 'team_teach_disabled';
    end if;
    if p_team_teach_trainer_id = p_trainer_id then
      raise exception 'team_teach_invalid';
    end if;
    if not trainer_cleared_for_studio(p_team_teach_trainer_id, p_studio_id, p_date) then
      v_partner_late := late_course_billing_month(v_company_id, p_team_teach_trainer_id, p_studio_id, p_date);
      if v_partner_late is null then
        raise exception 'trainer_not_cleared';
      end if;
    end if;
  end if;

  if p_notes is not null and length(p_notes) > 1000 then
    raise exception 'notes_too_long';
  end if;

  -- Doppelklick bzw. doppeltes Nachtragen: gleicher Kurs ohne Plan schon da.
  if exists (
    select 1 from course_sessions cs
    where cs.studio_id = p_studio_id
      and cs.trainer_id in (p_trainer_id, coalesce(p_team_teach_trainer_id, p_trainer_id))
      and cs.date = p_date
      and cs.start_time = p_start_time
      and cs.course_plan_slot_id is null
      and cs.team_teach_of is null
  ) then
    raise exception 'already_logged';
  end if;

  insert into course_sessions (
    studio_id, course_plan_slot_id, course_type_id, date, start_time, end_time,
    trainer_id, is_substitution, status, notes, participant_count, logged_by, billing_month
  ) values (
    p_studio_id, null, p_course_type_id, p_date, p_start_time, p_end_time,
    p_trainer_id, false, 'completed', nullif(trim(coalesce(p_notes, '')), ''),
    p_participant_count, auth.uid(), v_late
  )
  returning id, review_status into v_session_id, v_review_status;

  -- Der Admin hat den Kurs selbst eingetragen, also nicht zusätzlich in die Prüfliste.
  if v_review_status = 'pending' then
    update course_sessions
    set review_status = 'approved',
        reviewed_by = auth.uid(),
        reviewed_at = now()
    where id = v_session_id;
  end if;

  if p_team_teach_trainer_id is not null then
    insert into course_sessions (
      studio_id, course_plan_slot_id, course_type_id, date, start_time, end_time,
      trainer_id, is_substitution, status, notes, participant_count, logged_by, team_teach_of,
      billing_month
    ) values (
      p_studio_id, null, p_course_type_id, p_date, p_start_time, p_end_time,
      p_team_teach_trainer_id, false, 'completed', nullif(trim(coalesce(p_notes, '')), ''),
      p_participant_count, auth.uid(), v_session_id, v_partner_late
    )
    returning id, review_status into v_partner_session_id, v_partner_review;

    insert into team_teach_invites (session_id, partner_id, status, partner_session_id, responded_at)
    values (v_session_id, p_team_teach_trainer_id, 'accepted', v_partner_session_id, now());

    if v_partner_review = 'pending' then
      update course_sessions
      set review_status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
      where id = v_partner_session_id;
    end if;
  end if;

  return v_session_id;
end;
$$;
revoke all on function log_course_for_trainer(uuid, uuid, date, time, time, uuid, integer, text, uuid) from public, anon;
grant execute on function log_course_for_trainer(uuid, uuid, date, time, time, uuid, integer, text, uuid) to authenticated;

notify pgrst, 'reload schema';
