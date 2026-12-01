-- Einmalig (benesystem, City Nord): Trainerin A und Trainer B geben Mo 18:00 CORE und Mo 18:30 BODY ATTACK
-- als Team Teach. Die jeweils andere Person wird im Slot als zweite Trainer:in eingetragen, im
-- November-Plan (archiviert, gültig bis 30.11.) und im Dezember-Plan (aktiv ab 01.12.).
--
-- Voraussetzung: Migrationen 20261129233000_course_plan_team_teach und
-- 20261201120000_team_teach_not_given sind eingespielt.
--
-- Aufruf (aus dem Repo):
--   supabase db query --linked -f scripts/oneoff/benesystem_team_teach_montag.sql
--
-- Standard ist ein PROBELAUF: Am Ende steht ROLLBACK, die Ausgabe zeigt, was sich ändern würde.
-- Für den echten Lauf die Zeile „rollback;“ unten durch „commit;“ ersetzen (nur nach jds Okay).
--
-- Bewusste Ausnahme von „Kursplan-Änderungen nur über Archivieren + Neuanlage“ (wie beim
-- Sonntags-Skript benesystem_team_teach_sonntag.sql): Der November-Plan ist archiviert und hat
-- erfasste Kurse; eine neue Version würde sie vom Slot trennen. Der Dezember-Plan ist von heute.
--
-- Was mit den November-Einträgen passiert: nichts an Datum, Person oder Status. Wer gegeben hat,
-- bleibt dokumentiert (je Person ein eigener Eintrag). Bei noch nicht abgerechneten (nicht
-- gesperrten) Einträgen der beiden wird „Vertretung“ zurückgenommen, weil beide jetzt im Plan
-- stehen, und offene Prüfgründe werden neu berechnet. Gesperrte (abgerechnete) Einträge bleiben,
-- wie sie sind.
--
-- Bricht mit Fehler ab (und ändert dann nichts), wenn Company/Studio, Trainerin A, Trainer B oder einer
-- der vier Slots nicht genau einmal gefunden wird, wenn im Slot jemand anderes als Trainerin A/Trainer B
-- steht oder schon eine andere zweite Person eingetragen ist.

begin;

-- Vorher
select 'vorher' as wann, cp.valid_from, cp.status as plan, sl.start_time, ct.name as kurs,
       p1.full_name as trainer, p2.full_name as team_teach
from course_plan_slots sl
join course_plans cp on cp.id = sl.course_plan_id
join course_types ct on ct.id = sl.course_type_id
left join profiles p1 on p1.id = sl.trainer_id
left join profiles p2 on p2.id = sl.team_teach_trainer_id
where cp.studio_id = 'f25a1289-5b0e-4551-b97b-c7c8749b9138'
  and sl.weekday = 1
  and sl.start_time in ('18:00', '18:30')
  and cp.valid_from <= '2026-12-07' and (cp.valid_to is null or cp.valid_to >= '2026-11-02')
order by cp.valid_from, sl.start_time;

do $$
declare
  c_company_id constant uuid := '5f5873e4-9e1f-4c15-9cf5-a67c28405872';
  c_studio_id constant uuid := 'f25a1289-5b0e-4551-b97b-c7c8749b9138';
  v_person_a uuid;
  v_person_b uuid;
  v_plan_id uuid;
  v_slot course_plan_slots%rowtype;
  v_partner uuid;
  v_n integer;
  v_day date;
  v_kurs record;
begin
  select count(*) into v_n from studios where id = c_studio_id and company_id = c_company_id;
  if v_n <> 1 then
    raise exception 'Studio % der Company % nicht gefunden', c_studio_id, c_company_id;
  end if;

  if not (course_settings_for(c_company_id)).team_teach then
    raise exception 'Team Teach ist für die Company ausgeschaltet (company_course_settings.team_teach)';
  end if;

  -- Personen mit Vertrag bei der Company (Vorname reicht, muss eindeutig sein)
  select count(distinct p.id), min(p.id::text)::uuid into v_n, v_person_a
  from profiles p
  join contracts c on c.trainer_id = p.id and c.company_id = c_company_id and c.status in ('active', 'ended')
  where lower(trim(p.full_name)) like 'trainerin a %';
  if v_n <> 1 then
    raise exception 'Trainerin A mit Vertrag bei der Company: % Treffer statt 1', v_n;
  end if;

  select count(distinct p.id), min(p.id::text)::uuid into v_n, v_person_b
  from profiles p
  join contracts c on c.trainer_id = p.id and c.company_id = c_company_id and c.status in ('active', 'ended')
  where lower(trim(p.full_name)) like 'trainer b %';
  if v_n <> 1 then
    raise exception 'Trainer B mit Vertrag bei der Company: % Treffer statt 1', v_n;
  end if;

  -- November-Plan (Stichtag Mo 02.11.) und Dezember-Plan (Stichtag Mo 07.12.)
  foreach v_day in array array['2026-11-02'::date, '2026-12-07'::date]
  loop
    select count(*), min(cp.id::text)::uuid into v_n, v_plan_id
    from course_plans cp
    where cp.studio_id = c_studio_id
      and cp.valid_from <= v_day
      and (cp.valid_to is null or cp.valid_to >= v_day);
    if v_n <> 1 then
      raise exception 'Plan für %: % Treffer statt 1', v_day, v_n;
    end if;

    for v_kurs in select * from (values ('18:00'::time, 'CORE'), ('18:30'::time, 'BODY ATTACK')) k(start_time, name)
    loop
      select count(*) into v_n
      from course_plan_slots sl
      join course_types ct on ct.id = sl.course_type_id
      where sl.course_plan_id = v_plan_id and sl.weekday = 1
        and sl.start_time = v_kurs.start_time and upper(trim(ct.name)) = v_kurs.name;
      if v_n <> 1 then
        raise exception 'Slot Mo % % im Plan für %: % Treffer statt 1', v_kurs.start_time, v_kurs.name, v_day, v_n;
      end if;

      select sl.* into v_slot
      from course_plan_slots sl
      join course_types ct on ct.id = sl.course_type_id
      where sl.course_plan_id = v_plan_id and sl.weekday = 1
        and sl.start_time = v_kurs.start_time and upper(trim(ct.name)) = v_kurs.name;

      if v_slot.trainer_id = v_person_a then
        v_partner := v_person_b;
      elsif v_slot.trainer_id = v_person_b then
        v_partner := v_person_a;
      else
        raise exception 'Slot Mo % % (%): Trainer:in ist weder Trainerin A noch Trainer B', v_kurs.start_time, v_kurs.name, v_day;
      end if;

      if v_slot.team_teach_trainer_id is not null and v_slot.team_teach_trainer_id <> v_partner then
        raise exception 'Slot Mo % % (%): schon eine andere zweite Person eingetragen', v_kurs.start_time, v_kurs.name, v_day;
      end if;

      if v_slot.team_teach_trainer_id is null then
        update course_plan_slots set team_teach_trainer_id = v_partner where id = v_slot.id;
        raise notice 'Plan ab %: Mo % % – zweite Person eingetragen', v_day, v_kurs.start_time, v_kurs.name;
      end if;

      -- Noch nicht abgerechnete Einträge der beiden: keine Vertretung mehr
      update course_sessions cs
      set is_substitution = false
      where cs.course_plan_slot_id = v_slot.id
        and cs.locked_at is null
        and cs.trainer_id in (v_person_a, v_person_b)
        and cs.is_substitution;
      get diagnostics v_n = row_count;
      raise notice '  Vertretung zurückgenommen: % Einträge', v_n;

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
        and cs.course_plan_slot_id = v_slot.id
        and cs.locked_at is null
        and cs.status = 'completed'
        and cs.review_status = 'pending'
        and cs.reviewed_at is null
        and cs.review_reasons is distinct from r.reasons;
      get diagnostics v_n = row_count;
      raise notice '  Prüfgründe neu berechnet: % Einträge', v_n;
    end loop;
  end loop;
end;
$$;

-- Nachher: Slots
select 'nachher' as wann, cp.valid_from, cp.status as plan, sl.start_time, ct.name as kurs,
       p1.full_name as trainer, p2.full_name as team_teach
from course_plan_slots sl
join course_plans cp on cp.id = sl.course_plan_id
join course_types ct on ct.id = sl.course_type_id
left join profiles p1 on p1.id = sl.trainer_id
left join profiles p2 on p2.id = sl.team_teach_trainer_id
where cp.studio_id = 'f25a1289-5b0e-4551-b97b-c7c8749b9138'
  and sl.weekday = 1
  and sl.start_time in ('18:00', '18:30')
  and cp.valid_from <= '2026-12-07' and (cp.valid_to is null or cp.valid_to >= '2026-11-02')
order by cp.valid_from, sl.start_time;

-- Nachher: November-Einträge Mo 18:00/18:30 (wer wann gegeben hat, auch Ad-hoc ohne Slot)
select cs.date, cs.start_time, ct.name as kurs, p.full_name as trainer, cs.status,
       cs.course_plan_slot_id is null as ad_hoc, cs.team_teach_of is not null as team_teach_eintrag,
       cs.is_substitution, cs.review_status, cs.locked_at is not null as abgerechnet
from course_sessions cs
left join course_plan_slots sl on sl.id = cs.course_plan_slot_id
left join course_types ct on ct.id = coalesce(cs.course_type_id, sl.course_type_id)
join profiles p on p.id = cs.trainer_id
where cs.studio_id = 'f25a1289-5b0e-4551-b97b-c7c8749b9138'
  and extract(isodow from cs.date) = 1
  and cs.start_time between '17:45' and '18:45'
  and cs.date between '2026-11-01' and '2026-11-30'
order by cs.date, cs.start_time, p.full_name;

rollback;
