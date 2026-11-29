-- „Gegeben“ erst ab Kursbeginn: Ein Kurs in der Zukunft darf eingetragen werden, aber nur als
-- „geplant“ (oder vorab „ausgefallen“). Bestätigt wird er, sobald er begonnen hat.
-- Kurszeiten sind Ortszeit (Europe/Berlin).
--
-- Gilt für Schreibzugriffe aus der App (Rolle authenticated). SECURITY-DEFINER-RPCs, die selbst
-- prüfen (z. B. resolve_overdue_course nur für vergangene Termine), laufen als postgres.
-- pgTAP-Tests mit Kursen „in der Zukunft“ können die Prüfung transaktionslokal mit
-- set local class_y.allow_future_completed = 'on' abschalten; Clients können keine GUCs setzen.

create or replace function guard_course_session_not_before_start()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status <> 'completed'
     or current_user not in ('authenticated', 'anon')
     or coalesce(current_setting('class_y.allow_future_completed', true), '') = 'on' then
    return new;
  end if;

  -- Bestehende „gegeben“-Einträge nur prüfen, wenn Status, Datum oder Beginn sich ändern.
  if tg_op = 'UPDATE'
     and old.status = 'completed'
     and new.date is not distinct from old.date
     and new.start_time is not distinct from old.start_time then
    return new;
  end if;

  if (new.date + new.start_time) > (now() at time zone 'Europe/Berlin') then
    raise exception 'course_not_started';
  end if;
  return new;
end;
$$;

revoke all on function guard_course_session_not_before_start() from public, anon, authenticated;

drop trigger if exists course_sessions_not_before_start on course_sessions;
create trigger course_sessions_not_before_start
  before insert or update of status, date, start_time on course_sessions
  for each row execute function guard_course_session_not_before_start();
