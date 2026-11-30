-- Abgerechnete Kurse sperren: Gibt es für Trainer:in, Monat (und ggf. Studio) einen gültigen Beleg
-- (Gutschrift/Abrechnung, nicht storniert/ersetzt), dürfen Trainer:innen den Eintrag weder löschen
-- noch seinen Status ändern (z. B. gegeben → ausgefallen). Ergänzt die TN-Sperre aus
-- 20261201014500. Fehlercode: course_session_billed.
--
-- Rechte: Die Trigger-Funktion läuft als aufrufende Rolle (für current_user), ruft
-- course_session_billed auf, die seit 20261201015000 für authenticated ausführbar ist und nur für
-- die eigene Person (auth.uid()) true liefern kann. Admins und RPCs (postgres) bleiben frei.

create or replace function guard_course_session_billed_change()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    if course_session_billed(old.trainer_id, old.studio_id, old.date) then
      raise exception 'course_session_billed';
    end if;
    return old;
  end if;

  if new.status is distinct from old.status
     and course_session_billed(old.trainer_id, old.studio_id, old.date) then
    raise exception 'course_session_billed';
  end if;
  return new;
end;
$$;

revoke all on function guard_course_session_billed_change() from public, anon, authenticated;

drop trigger if exists course_sessions_billed_change on course_sessions;
create trigger course_sessions_billed_change
  before update of status or delete on course_sessions
  for each row execute function guard_course_session_billed_change();
