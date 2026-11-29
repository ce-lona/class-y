-- Einstellungen › Abrechnung neu (Prototyp Variante D).
--
--   * Korrekturwünsche/Kommentare: Firmen-Admins wählen, welche Admins eine Mail bekommen
--     (company_billing_settings.correction_admin_ids, null = alle) und ob die
--     Kurskoordinator:innen des Studios mitbenachrichtigt werden (correction_coordinators).
--     Mails zu neuen Belegen und Erinnerungen stellt jede Person in ihrem Profil ein; die
--     Firmen-Schalter bleiben in der Datenbank unverändert, die Oberfläche zeigt sie nicht mehr.
--   * Kurskoordination: kein eigener Schalter mehr. Wer Personen einträgt, zahlt die Pauschale.
--     „Zusammengefasste Gutschrift“ (coordination_document = 'line') steht als ein Betrag mit
--     eigener Bezeichnung (coordination_label, Standard „Kurskoordination“) auf der Gutschrift.
--   * Provision: Zeitfenster (Tage, Uhrzeit von–bis oder ganztags) und Schwellen je Kursformat
--     sind frei pflegbar, jeweils mit abweichenden Schwellen je Studio
--     (company_provision_rules, company_provision_rule_studios). Ein Format geht vor der
--     Uhrzeit, gilt aber nur dort, wo es einen Wert hat. Bestehende Schwellen
--     (provision_wd_* / provision_weekend) werden als Zeitfenster übernommen; die alten Spalten
--     bleiben ungenutzt stehen.
--   * class-y-Rechnung: Angestellte mit eigenem Beleg (Tätigkeitsnachweis) kosten wie eine
--     Gutschrift (freelancer_fee), eigene Position „employees_statement“.

-- ─────────────────────────────────────────────────────────────────
-- 1. KORREKTURWUNSCH-EMPFÄNGER
-- ─────────────────────────────────────────────────────────────────

alter table company_billing_settings
  add column correction_admin_ids uuid[],
  add column correction_coordinators boolean not null default true;

create or replace function billing_settings_for(p_company_id uuid)
returns company_billing_settings language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s from company_billing_settings s where s.company_id = p_company_id),
    row(p_company_id, 'manual', 1, 3, false, 10, 'GS', now(), true, true, true, null, true)::company_billing_settings
  );
$$;

revoke all on function billing_settings_for(uuid) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 2. KURSKOORDINATION
-- ─────────────────────────────────────────────────────────────────

alter table company_billing_rules
  add column coordination_label text not null default 'Kurskoordination'
    check (length(trim(coordination_label)) between 1 and 60);

-- Ohne eigenen Schalter gilt: eingetragene Pauschalen werden gezahlt.
update company_billing_rules r
set coordination_enabled = true
where not r.coordination_enabled
  and exists (select 1 from studio_coordination_fees f where f.company_id = r.company_id);

-- ─────────────────────────────────────────────────────────────────
-- 3. PROVISION: ZEITFENSTER UND FORMATE
-- ─────────────────────────────────────────────────────────────────

create table company_provision_rules (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references companies(id) on delete cascade,
  kind           text not null check (kind in ('window', 'format')),
  -- Zeitfenster: 'wd' = Mo–Fr, 'we' = Sa+So, 'all' = Mo–So, '1'–'7' = einzelner Tag (ISO)
  days           text check (days in ('wd', 'we', 'all', '1', '2', '3', '4', '5', '6', '7')),
  -- beide leer = ganztags; Fenster gilt von start_time bis ausschließlich end_time
  start_time     time,
  end_time       time,
  course_type_id uuid references course_types(id) on delete cascade,
  -- Schwelle für alle Studios; bei Formaten darf sie fehlen (dann nur einzelne Studios)
  threshold      smallint check (threshold between 1 and 999),
  position       integer not null default 0,
  created_at     timestamptz not null default now(),

  constraint company_provision_rules_window
    check (kind <> 'window' or (days is not null and course_type_id is null and threshold is not null)),
  constraint company_provision_rules_format
    check (kind <> 'format' or (course_type_id is not null and days is null
                                and start_time is null and end_time is null)),
  constraint company_provision_rules_times
    check ((start_time is null) = (end_time is null)
           and (start_time is null or start_time < end_time or end_time = time '00:00'))
);

create index company_provision_rules_company_idx on company_provision_rules (company_id, kind, position);
create unique index company_provision_rules_format_once
  on company_provision_rules (company_id, course_type_id) where kind = 'format';

create table company_provision_rule_studios (
  rule_id   uuid not null references company_provision_rules(id) on delete cascade,
  studio_id uuid not null references studios(id) on delete cascade,
  threshold smallint not null check (threshold between 1 and 999),
  primary key (rule_id, studio_id)
);

alter table company_provision_rules enable row level security;
alter table company_provision_rule_studios enable row level security;

create policy "company_provision_rules: admins lesen"
  on company_provision_rules for select
  using (is_platform_admin() or is_company_admin(company_id));
create policy "company_provision_rules: admins anlegen"
  on company_provision_rules for insert
  with check (is_platform_admin() or is_company_admin(company_id));
create policy "company_provision_rules: admins bearbeiten"
  on company_provision_rules for update
  using (is_platform_admin() or is_company_admin(company_id))
  with check (is_platform_admin() or is_company_admin(company_id));
create policy "company_provision_rules: admins löschen"
  on company_provision_rules for delete
  using (is_platform_admin() or is_company_admin(company_id));

create policy "company_provision_rule_studios: admins lesen"
  on company_provision_rule_studios for select
  using (exists (select 1 from company_provision_rules r
                 where r.id = rule_id and (is_platform_admin() or is_company_admin(r.company_id))));
create policy "company_provision_rule_studios: admins anlegen"
  on company_provision_rule_studios for insert
  with check (exists (select 1 from company_provision_rules r
                      where r.id = rule_id and (is_platform_admin() or is_company_admin(r.company_id))));
create policy "company_provision_rule_studios: admins bearbeiten"
  on company_provision_rule_studios for update
  using (exists (select 1 from company_provision_rules r
                 where r.id = rule_id and (is_platform_admin() or is_company_admin(r.company_id))))
  with check (exists (select 1 from company_provision_rules r
                      where r.id = rule_id and (is_platform_admin() or is_company_admin(r.company_id))));
create policy "company_provision_rule_studios: admins löschen"
  on company_provision_rule_studios for delete
  using (exists (select 1 from company_provision_rules r
                 where r.id = rule_id and (is_platform_admin() or is_company_admin(r.company_id))));

grant select, insert, update, delete on company_provision_rules, company_provision_rule_studios to authenticated;

-- Studio und Kursformat müssen zur Company der Regel gehören.
create or replace function check_company_provision_rule()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.course_type_id is not null and not exists (
    select 1 from course_types ct where ct.id = new.course_type_id and ct.company_id = new.company_id
  ) then
    raise exception 'course_type_not_in_company';
  end if;
  return new;
end;
$$;

create trigger company_provision_rules_check
  before insert or update on company_provision_rules
  for each row execute function check_company_provision_rule();

create or replace function check_company_provision_rule_studio()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from company_provision_rules r
    join studios s on s.company_id = r.company_id
    where r.id = new.rule_id and s.id = new.studio_id
  ) then
    raise exception 'studio_not_in_company';
  end if;
  return new;
end;
$$;

create trigger company_provision_rule_studios_check
  before insert or update on company_provision_rule_studios
  for each row execute function check_company_provision_rule_studio();

-- Standard-Zeitfenster für eine Company (gleiche Werte wie bisher).
create or replace function seed_company_provision_windows(
  p_company_id uuid,
  p_wd_07_12 smallint default 25, p_wd_12_18 smallint default 35, p_wd_18_21 smallint default 35,
  p_wd_21_23 smallint default 35, p_weekend smallint default 35
)
returns void language sql security definer set search_path = public as $$
  insert into company_provision_rules (company_id, kind, days, start_time, end_time, threshold, position)
  select p_company_id, 'window', w.days, w.s, w.e, w.t, w.pos
  from (values
    ('wd', time '07:00', time '12:00', p_wd_07_12, 0),
    ('wd', time '12:00', time '18:00', p_wd_12_18, 1),
    ('wd', time '18:00', time '21:00', p_wd_18_21, 2),
    ('wd', time '21:00', time '23:00', p_wd_21_23, 3),
    ('we', null::time, null::time, p_weekend, 4)
  ) as w(days, s, e, t, pos)
  where not exists (
    select 1 from company_provision_rules r where r.company_id = p_company_id and r.kind = 'window'
  );
$$;

select seed_company_provision_windows(
  c.id,
  coalesce(r.provision_wd_07_12, 25::smallint), coalesce(r.provision_wd_12_18, 35::smallint),
  coalesce(r.provision_wd_18_21, 35::smallint), coalesce(r.provision_wd_21_23, 35::smallint),
  coalesce(r.provision_weekend, 35::smallint))
from companies c
left join company_billing_rules r on r.company_id = c.id;

create or replace function seed_company_provision_windows_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform seed_company_provision_windows(new.id);
  return new;
end;
$$;

create trigger companies_seed_provision_windows
  after insert on companies
  for each row execute function seed_company_provision_windows_trigger();

-- Schwelle für einen Kurs: zuerst das Kursformat (falls es für dieses Studio einen Wert hat),
-- sonst das erste passende Zeitfenster. null = keine Provision.
create or replace function billing_provision_threshold(
  p_company_id uuid, p_studio_id uuid, p_course_type_name text, p_date date, p_start time
)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce(
    (select coalesce(rs.threshold, r.threshold)::integer
     from company_provision_rules r
     join course_types ct on ct.id = r.course_type_id
     left join company_provision_rule_studios rs on rs.rule_id = r.id and rs.studio_id = p_studio_id
     where r.company_id = p_company_id
       and r.kind = 'format'
       and ct.name = p_course_type_name
       and coalesce(rs.threshold, r.threshold) is not null
     limit 1),
    (select coalesce(rs.threshold, r.threshold)::integer
     from company_provision_rules r
     left join company_provision_rule_studios rs on rs.rule_id = r.id and rs.studio_id = p_studio_id
     where r.company_id = p_company_id
       and r.kind = 'window'
       and case r.days
             when 'wd' then extract(isodow from p_date) <= 5
             when 'we' then extract(isodow from p_date) >= 6
             when 'all' then true
             else extract(isodow from p_date) = r.days::integer
           end
       and (r.start_time is null
            or (p_start >= r.start_time and (p_start < r.end_time or r.end_time = time '00:00')))
     order by r.position, r.created_at
     limit 1)
  );
$$;

create or replace function billing_provision_amount(
  p_rules company_billing_rules, p_studio_id uuid, p_course_type_name text,
  p_date date, p_start time, p_minutes integer, p_participants integer
)
returns numeric language sql stable security definer set search_path = public as $$
  select case
    when not p_rules.provision_enabled or p_participants is null or coalesce(p_minutes, 0) <= 0 then 0::numeric
    when p_participants >= billing_provision_threshold(p_rules.company_id, p_studio_id, p_course_type_name, p_date, p_start)
      then ceil(p_minutes / 60.0) * p_rules.provision_amount
    else 0::numeric
  end;
$$;

-- ─────────────────────────────────────────────────────────────────
-- 4. CLASS-Y-RECHNUNG: ANGESTELLTE MIT TÄTIGKEITSNACHWEIS
-- ─────────────────────────────────────────────────────────────────

-- Angestellte (nicht zugleich freiberuflich aktiv) mit einem ausgestellten Tätigkeitsnachweis im Monat.
create or replace function platform_invoice_statement_people(p_company_id uuid, p_month date)
returns integer language sql stable security definer set search_path = public as $$
  select count(distinct d.trainer_id)::integer
  from billing_documents d
  where d.company_id = p_company_id
    and d.month = date_trunc('month', p_month)::date
    and d.kind = 'statement'
    and d.status not in ('cancelled', 'superseded')
    and not exists (
      select 1 from billing_documents c
      where c.company_id = p_company_id
        and c.month = d.month
        and c.trainer_id = d.trainer_id
        and c.kind = 'credit_note'
        and c.status not in ('cancelled', 'superseded')
    );
$$;

revoke all on function
  check_company_provision_rule(),
  check_company_provision_rule_studio(),
  seed_company_provision_windows(uuid, smallint, smallint, smallint, smallint, smallint),
  seed_company_provision_windows_trigger(),
  billing_provision_threshold(uuid, uuid, text, date, time),
  billing_provision_amount(company_billing_rules, uuid, text, date, time, integer, integer),
  platform_invoice_statement_people(uuid, date)
from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
-- NEUESTE DEFINITIONEN, ANGEPASST
-- ─────────────────────────────────────────────────────────────────

-- Aus 20261128120000_billing_notifications.sql; Empfänger laut Einstellung.
create or replace function enqueue_billing_correction_request()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_doc billing_documents%rowtype;
  v_settings company_billing_settings;
begin
  select * into v_doc from billing_documents where id = new.document_id;
  if not found then
    return new;
  end if;
  v_settings := billing_settings_for(v_doc.company_id);
  if not v_settings.notify_correction_request then
    return new;
  end if;

  insert into billing_notifications (company_id, document_id, comment_id, recipient_id, kind)
  select v_doc.company_id, v_doc.id, new.id, r.user_id, 'correction_request'
  from (
    select ca.user_id
    from company_admins ca
    where ca.company_id = v_doc.company_id
      and (v_settings.correction_admin_ids is null or ca.user_id = any(v_settings.correction_admin_ids))
    union
    select sc.user_id
    from studio_coordinators sc
    join studios s on s.id = sc.studio_id and s.company_id = v_doc.company_id
    where v_settings.correction_coordinators
      and (sc.studio_id = v_doc.studio_id
       or (v_doc.studio_id is null and sc.studio_id in (
             select (l ->> 'studio_id')::uuid
             from jsonb_array_elements(v_doc.snapshot -> 'lines') l)))
  ) r
  where r.user_id is distinct from new.author_id
    and billing_notify_recipient_ok(r.user_id, 'correction_request')
  on conflict do nothing;

  return new;
end;
$$;

-- Aus 20261130201000_billing_no_active_contract.sql; Provision je Studio/Format, Zusammengefasste
-- Gutschrift mit eigener Bezeichnung, Kurskoordination ohne eigenen Schalter.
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
  with all_rows as (
    select r.*,
           case when r.employment_type = 'freelancer' or r.employment_type is null
                then 'credit_note' else 'statement' end as doc_kind
    from billing_export_rows(p_company_id, v_from, v_to, v_all_studios, null) r
    where r.category in ('given', 'substitution')
      and (p_studio_id is null or r.studio_id = p_studio_id)
  ),
  with_prov as (
    select a.*,
           cs.participant_count,
           case
             when a.rate_model is not null
                  and coalesce((billing_contract_on(p_company_id, a.trainer_id, a.course_date)).provision_enabled, false)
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
        order by s.course_date, s.start_time, s.studio_name, s.row_key
      ) as lines,
      count(*)::integer as course_count,
      sum(s.duration_min)::integer as minutes,
      case when p_studio_id is null then max(s.rate_amount) filter (where s.rate_model = 'fixed') end as fixed_amount,
      coalesce(sum(s.fee), 0) as fees,
      coalesce(sum(s.provision), 0) as provision,
      (count(*) filter (where s.provision > 0))::integer as provision_count,
      coalesce(sum(ceil(s.duration_min / 60.0)) filter (where s.provision > 0), 0)::integer as provision_hours,
      (count(*) filter (where s.rate_model is null))::integer as missing_rate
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
           coalesce(ca.missing_rate, 0) as missing_rate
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
             end
         ))
  from credit_final f
  union all
  select s.trainer_id, 'statement'::text, 'courses'::text, s.employment_type, s.lines,
         s.course_count, s.minutes, s.fixed_amount, s.fees + coalesce(s.fixed_amount, 0) + s.provision,
         s.missing_rate,
         case when s.provision > 0 then jsonb_build_object('provision', jsonb_build_object(
             'amount', s.provision, 'count', s.provision_count, 'hours', s.provision_hours,
             'rate', v_rules.provision_amount))
              else '{}'::jsonb end
  from course_agg s
  where s.doc_kind = 'statement'
  union all
  select c.trainer_id, 'credit_note'::text, 'coordination'::text, 'freelancer'::text, '[]'::jsonb,
         0, 0, null::numeric, c.amount, 0, jsonb_build_object('coordination', c.items)
  from coord c
  where v_rules.coordination_document = 'own' and c.form <> 'summary';
end;
$$;

revoke all on function billing_compute(uuid, date, uuid) from public, anon, authenticated;

-- Aus 20261129212000_provision_employees.sql; Provision je Studio/Format.
create or replace function get_billing_export(
  target_company_id uuid,
  p_month date,
  p_scope text default 'company',
  p_studio_id uuid default null,
  p_trainer_id uuid default null
)
returns table (
  row_key text,
  session_id uuid,
  studio_id uuid,
  studio_name text,
  course_date date,
  start_time time,
  end_time time,
  duration_min integer,
  course_type_name text,
  trainer_id uuid,
  trainer_name text,
  trainer_email text,
  trainer_kleinunternehmer boolean,
  category text,
  substituted_trainer_name text,
  is_ad_hoc boolean,
  notes text,
  employment_type text,
  rate_model text,
  rate_amount numeric,
  fee numeric,
  participant_count integer,
  provision numeric
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_is_full_admin boolean;
  v_from date;
  v_to date;
  v_studio_ids uuid[];
  v_trainer_id uuid;
  v_rules company_billing_rules;
begin
  if v_uid is null or target_company_id is null then
    raise exception 'not_authorized';
  end if;

  if p_month is null then
    raise exception 'invalid_month';
  end if;

  v_from := date_trunc('month', p_month)::date;
  v_to := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;

  if p_scope = 'company' then
    v_is_full_admin := can_read_company_billing(target_company_id);

    if not (v_is_full_admin or is_company_coordinator(target_company_id)) then
      raise exception 'not_authorized';
    end if;

    if not v_is_full_admin and p_studio_id is not null and not is_studio_coordinator(p_studio_id) then
      raise exception 'not_authorized';
    end if;

    select coalesce(array_agg(s.id), '{}')
    into v_studio_ids
    from studios s
    where s.company_id = target_company_id
      and (p_studio_id is null or s.id = p_studio_id)
      and (v_is_full_admin or is_studio_coordinator(s.id));

    v_trainer_id := p_trainer_id;
  elsif p_scope = 'mine' then
    -- Trainer:innen sehen ausschließlich eigene Kurse, egal welcher Filter übergeben wird.
    if p_trainer_id is not null and p_trainer_id <> v_uid then
      raise exception 'not_authorized';
    end if;

    if not exists (
      select 1 from contracts c
      where c.trainer_id = v_uid
        and c.company_id = target_company_id
        and c.status in ('active', 'ended')
    ) then
      raise exception 'not_authorized';
    end if;

    select coalesce(array_agg(s.id), '{}')
    into v_studio_ids
    from studios s
    where s.company_id = target_company_id
      and (p_studio_id is null or s.id = p_studio_id);

    v_trainer_id := v_uid;
  else
    raise exception 'invalid_scope';
  end if;

  v_rules := billing_rules_for(target_company_id);

  return query
    select r.*,
           cs.participant_count,
           case
             when r.category in ('given', 'substitution') and r.rate_model is not null
                  and coalesce((billing_contract_on(target_company_id, r.trainer_id, r.course_date)).provision_enabled, false)
               then billing_provision_amount(v_rules, r.studio_id, r.course_type_name, r.course_date, r.start_time, r.duration_min, cs.participant_count)
             else 0::numeric
           end
    from billing_export_rows(target_company_id, v_from, v_to, v_studio_ids, v_trainer_id) r
    left join course_sessions cs on cs.id = r.session_id;
end;
$$;

revoke all on function get_billing_export(uuid, date, text, uuid, uuid) from public, anon;
grant execute on function get_billing_export(uuid, date, text, uuid, uuid) to authenticated;

-- Aus 20261129160000_billing_blocks.sql; Provision je Studio/Format, Kurskoordination ohne Schalter.
create or replace function get_payroll(target_company_id uuid, p_month date)
returns table (
  trainer_id uuid,
  personnel_number text,
  trainer_name text,
  employment_type text,
  row_type text,
  studio_id uuid,
  studio_name text,
  course_count integer,
  minutes integer,
  hours numeric,
  rate_model text,
  rate numeric,
  amount numeric
)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_from date := date_trunc('month', p_month)::date;
  v_to date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;
  v_all_studios uuid[];
  v_rules company_billing_rules := billing_rules_for(target_company_id);
begin
  if not billing_can_read_payments(target_company_id) then
    raise exception 'not_authorized';
  end if;

  select coalesce(array_agg(st.id), '{}') into v_all_studios
  from studios st where st.company_id = target_company_id;

  return query
  with base as (
    select r.*,
           billing_hours(r.duration_min, v_rules.round_45) as hrs,
           case
             when coalesce((billing_contract_on(target_company_id, r.trainer_id, r.course_date)).provision_enabled, false)
               then billing_provision_amount(v_rules, r.studio_id, r.course_type_name, r.course_date, r.start_time, r.duration_min, cs.participant_count)
             else 0::numeric
           end as provision
    from billing_export_rows(target_company_id, v_from, v_to, v_all_studios, null) r
    left join course_sessions cs on cs.id = r.session_id
    where r.category in ('given', 'substitution')
      and r.employment_type in ('minijob', 'festangestellt')
  ),
  course_rows as (
    select b.trainer_id, max(b.trainer_name) as trainer_name, b.employment_type,
           'courses'::text as row_type, b.studio_id, b.studio_name,
           count(*)::integer as course_count, sum(b.duration_min)::integer as minutes,
           round(sum(b.hrs), 2) as hours,
           max(b.rate_model) as rate_model,
           max(b.rate_amount) filter (where b.rate_model <> 'fixed') as rate,
           sum(b.fee) as amount
    from base b
    group by b.trainer_id, b.employment_type, b.studio_id, b.studio_name
  ),
  provision_rows as (
    select b.trainer_id, max(b.trainer_name), b.employment_type, 'provision'::text,
           null::uuid, null::text, count(*)::integer, sum(b.duration_min)::integer,
           sum(ceil(b.duration_min / 60.0))::numeric, null::text, v_rules.provision_amount,
           sum(b.provision)
    from base b
    where b.provision > 0
    group by b.trainer_id, b.employment_type
  ),
  coordination_rows as (
    select f.trainer_id,
           coalesce(nullif(trim(p.full_name), ''), split_part(u.email::text, '@', 1)),
           (k.ec).employment_type, 'coordination'::text, f.studio_id, st.name,
           0, 0, 0::numeric, null::text, f.amount, f.amount
    from studio_coordination_fees f
    join studios st on st.id = f.studio_id
    join auth.users u on u.id = f.trainer_id
    left join profiles p on p.id = f.trainer_id
    cross join lateral (
      select billing_month_contract(target_company_id, f.trainer_id, 'statement', v_from) as ec,
             billing_month_contract(target_company_id, f.trainer_id, 'credit_note', v_from) as fc
    ) k
    where f.company_id = target_company_id
      and (k.ec).id is not null
      and (k.fc).id is null
  ),
  all_rows as (
    select * from course_rows
    union all select * from provision_rows
    union all select * from coordination_rows
  )
  select a.trainer_id,
         (billing_month_contract(target_company_id, a.trainer_id, 'statement', v_from)).personnel_number,
         a.trainer_name, a.employment_type, a.row_type, a.studio_id, a.studio_name,
         a.course_count, a.minutes, a.hours, a.rate_model, a.rate, a.amount
  from all_rows a
  order by a.employment_type, a.trainer_name, a.trainer_id,
           case a.row_type when 'courses' then 0 when 'provision' then 1 else 2 end,
           a.studio_name;
end;
$$;

-- Aus 20261129211000_platform_invoices.sql; Angestellte mit Tätigkeitsnachweis zum Gutschrift-Preis.
create or replace function platform_invoice_compute(p_company_id uuid, p_month date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_month_end date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;
  v_pricing company_platform_pricing;
  v_studios integer;
  v_freelancers integer;
  v_employees integer;
  v_statements integer := 0;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric(12, 2);
  v_discount_label text;
  v_discount_percent numeric(5, 2) := 0;
  v_discount numeric(12, 2) := 0;
  v_net numeric(12, 2);
begin
  select * into v_pricing from company_platform_pricing where company_id = p_company_id;
  if not found then
    v_pricing.base_fee := 29;
    v_pricing.extra_studio_fee := 19;
    v_pricing.freelancer_fee := 4;
    v_pricing.employee_fee := 2;
    v_pricing.discount_percent := 0;
    v_pricing.followup_discount_percent := 0;
  end if;

  select count(*)::integer into v_studios
  from studios where company_id = p_company_id and created_at::date <= v_month_end;

  select a.freelancers, a.employees into v_freelancers, v_employees
  from platform_invoice_active_people(p_company_id, v_month) a;

  v_lines := v_lines || jsonb_build_object(
    'key', 'base', 'quantity', 1, 'unit_price', v_pricing.base_fee, 'amount', v_pricing.base_fee);
  if v_studios > 1 then
    v_lines := v_lines || jsonb_build_object(
      'key', 'extra_studios', 'quantity', v_studios - 1, 'unit_price', v_pricing.extra_studio_fee,
      'amount', round((v_studios - 1) * v_pricing.extra_studio_fee, 2));
  end if;
  if v_freelancers > 0 then
    v_lines := v_lines || jsonb_build_object(
      'key', 'freelancers', 'quantity', v_freelancers, 'unit_price', v_pricing.freelancer_fee,
      'amount', round(v_freelancers * v_pricing.freelancer_fee, 2));
  end if;
  -- Angestellte mit eigenem Beleg (Tätigkeitsnachweis) kosten wie eine Gutschrift.
  v_statements := least(platform_invoice_statement_people(p_company_id, v_month), v_employees);
  if v_employees - v_statements > 0 then
    v_lines := v_lines || jsonb_build_object(
      'key', 'employees', 'quantity', v_employees - v_statements, 'unit_price', v_pricing.employee_fee,
      'amount', round((v_employees - v_statements) * v_pricing.employee_fee, 2));
  end if;
  if v_statements > 0 then
    v_lines := v_lines || jsonb_build_object(
      'key', 'employees_statement', 'quantity', v_statements, 'unit_price', v_pricing.freelancer_fee,
      'amount', round(v_statements * v_pricing.freelancer_fee, 2));
  end if;

  select coalesce(sum((l->>'amount')::numeric), 0) into v_subtotal from jsonb_array_elements(v_lines) l;

  if v_pricing.discount_percent > 0
     and (v_pricing.discount_until is null or v_month <= v_pricing.discount_until) then
    v_discount_label := v_pricing.discount_label;
    v_discount_percent := v_pricing.discount_percent;
  elsif v_pricing.followup_discount_percent > 0 then
    v_discount_label := v_pricing.followup_discount_label;
    v_discount_percent := v_pricing.followup_discount_percent;
  end if;

  if v_discount_percent > 0 then
    v_discount := round(v_subtotal * v_discount_percent / 100, 2);
    v_lines := v_lines || jsonb_build_object(
      'key', 'discount', 'label', v_discount_label, 'percent', v_discount_percent,
      'quantity', 1, 'unit_price', -v_discount, 'amount', -v_discount);
  end if;

  v_net := v_subtotal - v_discount;

  return jsonb_build_object(
    'company_id', p_company_id,
    'period_month', v_month,
    'period_from', v_month,
    'period_to', v_month_end,
    'pricing_configured', v_pricing.company_id is not null,
    'billing_start', v_pricing.billing_start,
    'counts', jsonb_build_object(
      'studios', v_studios, 'freelancers', v_freelancers, 'employees', v_employees,
      'employees_statement', v_statements),
    'lines', v_lines,
    'subtotal', v_subtotal,
    'discount', v_discount,
    'net', v_net,
    'vat', 0,
    'total', v_net
  );
end;
$$;

revoke all on function platform_invoice_compute(uuid, date) from public, anon, authenticated;

notify pgrst, 'reload schema';
