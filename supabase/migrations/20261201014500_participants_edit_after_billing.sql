-- Teilnehmerzahl nachträglich bearbeiten: Trainer:innen dürfen die TN-Zahl eines gegebenen Kurses
-- ändern, solange für ihren Monat (Company, ggf. Studio) noch kein gültiger Beleg existiert
-- (Gutschrift oder Abrechnung, Status nicht storniert/ersetzt). Danach würde sich der Beleg nicht
-- mehr mitändern, also sperrt die DB die Änderung (Fehlercode course_session_billed).
-- Gilt für Schreibzugriffe aus der App (Rolle authenticated); RPCs als postgres bleiben frei.

-- Gibt es für Trainer:in, Studio und Kurstag schon einen gültigen Beleg?
create or replace function course_session_billed(p_trainer_id uuid, p_studio_id uuid, p_date date)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from billing_documents d
    join studios s on s.id = p_studio_id
    where d.trainer_id = p_trainer_id
      and d.company_id = s.company_id
      and d.month = date_trunc('month', p_date)::date
      and d.kind in ('credit_note', 'statement')
      and d.status not in ('cancelled', 'superseded')
      and (d.studio_id is null or d.studio_id = p_studio_id)
  );
$$;

revoke all on function course_session_billed(uuid, uuid, date) from public, anon, authenticated;

create or replace function guard_course_session_participants_billed()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon')
     and old.status = 'completed'
     and new.participant_count is distinct from old.participant_count
     and course_session_billed(old.trainer_id, old.studio_id, old.date) then
    raise exception 'course_session_billed';
  end if;
  return new;
end;
$$;

revoke all on function guard_course_session_participants_billed() from public, anon, authenticated;

drop trigger if exists course_sessions_participants_billed on course_sessions;
create trigger course_sessions_participants_billed
  before update of participant_count on course_sessions
  for each row execute function guard_course_session_participants_billed();

-- Für die UI („Bearbeiten“ nur, solange es geht): Monate mit gültigem Beleg der Person.
-- studio_id null = Beleg für die ganze Company. Liest effective_user_id() („Als Person ansehen“).
create or replace function get_my_billed_months()
returns table (company_id uuid, studio_id uuid, month date)
language sql stable security definer set search_path = public as $$
  select distinct d.company_id, d.studio_id, d.month
  from billing_documents d
  where d.trainer_id = effective_user_id()
    and d.kind in ('credit_note', 'statement')
    and d.status not in ('cancelled', 'superseded');
$$;

revoke all on function get_my_billed_months() from public, anon, authenticated;
grant execute on function get_my_billed_months() to authenticated;
