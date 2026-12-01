-- Firmen-Einstellung „Offene Kursslots erlauben“ mit eigener Bezeichnung.
--
-- Offene Kursslots (course_plan_slots.is_special, bisher immer „Kursspecial“): feste Zeit, Kurstyp
-- und Trainer:in dürfen offen bleiben, wer den Kurs gibt, trägt ihn ein und wählt das Format.
-- Ab jetzt je Firma schaltbar (Standard aus) und frei benennbar (Standard „Kursspecial“).
--   • company_course_settings.open_slots: Option im Kursplan-Dialog zeigen.
--   • company_course_settings.open_slot_label: Name der Option in Kursplan und Dialog.
-- Bestehende Kursspecials bleiben, wie sie sind; die Einstellung blendet nur die Option im
-- Dialog aus (publish_course_plan prüft sie nicht, damit Pläne mit vorhandenen Specials sich
-- weiter veröffentlichen lassen).
--
-- Eingeschaltet für die beneFit-Firmen (Name enthält „bene“) und alle Firmen, die schon
-- Kursspecials im Plan haben.

alter table company_course_settings
  add column open_slots boolean not null default false,
  add column open_slot_label text not null default 'Kursspecial'
    check (char_length(trim(open_slot_label)) between 1 and 24);

-- course_settings_for baut die Zeile positionsweise: um die neuen Spalten ergänzen.
create or replace function course_settings_for(p_company_id uuid)
returns company_course_settings language sql stable security definer set search_path = public as $$
  select coalesce(
    (
      select row(
        s.company_id,
        s.participants_mode,
        s.team_teach,
        true,
        0::smallint,
        true,
        s.updated_at,
        s.updated_by,
        s.open_slots,
        s.open_slot_label
      )::company_course_settings
      from company_course_settings s
      where s.company_id = p_company_id
    ),
    row(p_company_id, 'off', false, true, 0::smallint, true, now(), null, false, 'Kursspecial')::company_course_settings
  );
$$;
revoke all on function course_settings_for(uuid) from public, anon, authenticated;

-- Bestehende Firmen: beneFit und alle mit Kursspecials im Plan.
insert into company_course_settings (company_id, open_slots)
select c.id, true
from companies c
where c.name ilike '%bene%'
   or exists (
     select 1
     from course_plan_slots sl
     join course_plans cp on cp.id = sl.course_plan_id
     join studios s on s.id = cp.studio_id
     where s.company_id = c.id and sl.is_special
   )
on conflict (company_id) do update set open_slots = true;
