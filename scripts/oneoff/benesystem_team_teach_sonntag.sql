-- Einmalig nach dem gsystem-Import (benesystem): Trainer B wird zweite Trainer:in (Team Teach)
-- im Kursplan-Slot „Sonntag 17:00 BODY PUMP“ von Trainerin A.
--
-- Voraussetzung: Migration 20261129233000_course_plan_team_teach ist eingespielt
-- (supabase db push --linked).
--
-- Aufruf (aus dem Repo):
--   supabase db query --linked -f scripts/oneoff/benesystem_team_teach_sonntag.sql
--
-- Erst NACH dem gsystem-Import ausführen (der legt den Kursplan an).
--
-- Company und Studio sind fest über ihre IDs eingetragen (Prod: „bene System GmbH“,
-- Studio f25a1289-…).
--
-- Idempotent: Ist Trainer B schon eingetragen, ändert das Skript nichts am Slot und rechnet nur die
-- Einträge neu. Es bricht mit Fehler ab (und ändert dann nichts), wenn Company/Studio, Slot oder
-- Trainer B nicht genau einmal gefunden werden, wenn im Slot schon jemand anderes als zweite Person steht
-- oder wenn Team Teach für die Company ausgeschaltet ist.
--
-- Bewusste Ausnahme von „Kursplan-Änderungen nur über Archivieren + Neuanlage“: Der Slot wurde
-- vom Import gerade angelegt, die Plan-Datei hat ihn schon als „Trainerin A + Trainer B“
-- (Team Teach) geführt, der Import konnte die zweite Person nur noch nicht speichern. Eine neue
-- Version würde die importierten Kurse vom Slot trennen.
--
-- Danach werden die vorhandenen, noch nicht abgerechneten Einträge dieses Slots neu bewertet:
-- Trainer B ist dort keine Vertretung mehr und bestätigtes Team Teach zwischen den beiden kein
-- Prüfgrund mehr. Bereits entschiedene (bestätigte/abgelehnte) Prüfungen bleiben, wie sie sind.

begin;

do $$
declare
  c_company_id constant uuid := '5f5873e4-9e1f-4c15-9cf5-a67c28405872';
  c_studio_id constant uuid := 'f25a1289-5b0e-4551-b97b-c7c8749b9138';
  v_company_id uuid;
  v_slot_id uuid;
  v_brit uuid;
  v_kay uuid;
  v_current uuid;
  v_n integer;
begin
  -- Company und Studio (über die IDs)
  select count(*), min(c.id::text)::uuid into v_n, v_company_id
  from companies c
  join studios s on s.company_id = c.id and s.id = c_studio_id
  where c.id = c_company_id;
  if v_n <> 1 then
    raise exception 'Company % mit Studio % nicht gefunden (% Treffer statt 1)', c_company_id, c_studio_id, v_n;
  end if;

  if not (course_settings_for(v_company_id)).team_teach then
    raise exception 'Team Teach ist für die Company ausgeschaltet (company_course_settings.team_teach)';
  end if;

  -- Slot: aktiver Plan des Studios, Sonntag 17:00, BODY PUMP, Trainerin A
  select count(*), min(sl.id::text)::uuid, min(sl.trainer_id::text)::uuid, min(sl.team_teach_trainer_id::text)::uuid
  into v_n, v_slot_id, v_brit, v_current
  from course_plan_slots sl
  join course_plans cp on cp.id = sl.course_plan_id and cp.status = 'active'
  join course_types ct on ct.id = sl.course_type_id
  join profiles p on p.id = sl.trainer_id
  where cp.studio_id = c_studio_id
    and sl.weekday = 7
    and sl.start_time = '17:00'
    and upper(trim(ct.name)) = 'BODY PUMP'
    and p.id = '7005bc21-f650-4e69-bb3a-bc5b10bd6dbd';
  if v_n = 0 then
    raise exception 'Slot nicht gefunden – Import schon gelaufen? (So 17:00 BODY PUMP, Trainerin A, aktiver Plan des Studios)';
  elsif v_n > 1 then
    raise exception 'Slot So 17:00 BODY PUMP (Trainerin A) im aktiven Plan: % Treffer statt 1', v_n;
  end if;

  -- Trainer B mit aktivem Vertrag bei der Company
  select count(distinct p.id), min(p.id::text)::uuid into v_n, v_kay
  from profiles p
  join contracts c on c.trainer_id = p.id
    and c.company_id = v_company_id
    and c.status = 'active'
  where p.id = '2b13d759-27a5-43c4-a4f2-f836ff50e948';
  if v_n <> 1 then
    raise exception 'Trainer B mit aktivem Vertrag bei der Company: % Treffer statt 1', v_n;
  end if;

  if v_current is not null and v_current <> v_kay then
    raise exception 'Im Slot steht schon eine andere zweite Trainer:in (%)', v_current;
  end if;

  if v_current is null then
    update course_plan_slots set team_teach_trainer_id = v_kay where id = v_slot_id;
    raise notice 'Trainer B als zweite Trainer:in eingetragen (Slot %)', v_slot_id;
  else
    raise notice 'Trainer B war schon eingetragen (Slot %), nur Neubewertung', v_slot_id;
  end if;

  -- Vorhandene Einträge neu bewerten (ohne gesperrte, d. h. schon abgerechnete).
  update course_sessions cs
  set is_substitution = false
  where cs.course_plan_slot_id = v_slot_id
    and cs.locked_at is null
    and cs.trainer_id in (v_brit, v_kay)
    and cs.is_substitution;
  get diagnostics v_n = row_count;
  raise notice 'Vertretung zurückgenommen: % Einträge', v_n;

  update course_sessions cs
  set review_reasons = r.reasons,
      review_status = case when cardinality(r.reasons) = 0 then null else 'pending' end
  from course_sessions src
  cross join lateral (
    select course_session_review_reasons(
      src.studio_id, src.course_plan_slot_id, src.date, src.start_time, src.end_time,
      src.course_type_id, src.trainer_id, src.team_teach_of
    ) as reasons
  ) r
  where src.id = cs.id
    and cs.course_plan_slot_id = v_slot_id
    and cs.locked_at is null
    and cs.status = 'completed'
    and cs.review_status = 'pending'
    and cs.reviewed_at is null
    and cs.review_reasons is distinct from r.reasons;
  get diagnostics v_n = row_count;
  raise notice 'Prüfgründe neu berechnet: % Einträge', v_n;
end;
$$;

commit;

-- Kontrolle
select
  s.name as studio,
  sl.weekday,
  sl.start_time,
  ct.name as kurs,
  p1.full_name as trainer,
  p2.full_name as team_teach,
  (select count(*) from course_sessions cs where cs.course_plan_slot_id = sl.id) as eintraege,
  (select count(*) from course_sessions cs where cs.course_plan_slot_id = sl.id and cs.review_status = 'pending') as zu_pruefen,
  (select count(*) from course_sessions cs where cs.course_plan_slot_id = sl.id and cs.is_substitution) as vertretungen
from course_plan_slots sl
join course_plans cp on cp.id = sl.course_plan_id and cp.status = 'active'
join studios s on s.id = cp.studio_id and s.id = 'f25a1289-5b0e-4551-b97b-c7c8749b9138'
join course_types ct on ct.id = sl.course_type_id
left join profiles p1 on p1.id = sl.trainer_id
left join profiles p2 on p2.id = sl.team_teach_trainer_id
where sl.team_teach_trainer_id is not null;
