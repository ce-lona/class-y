-- Verlaufstexte der Plattform-Ansicht auf Deutsch: „Firmen-Admin“ statt „Company-Admin“.
-- Nur der Text neuer Einträge ändert sich; bestehende Verlaufseinträge bleiben unverändert.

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

  insert into platform_view_sessions (user_id, company_id, started_at, expires_at)
  values (auth.uid(), target_company_id, now(), now() + interval '2 hours')
  on conflict (user_id) do update
    set company_id = excluded.company_id, started_at = excluded.started_at, expires_at = excluded.expires_at
  returning expires_at into v_expires;

  perform audit_write(target_company_id, 'platform', 'view_start',
    'Als Firmen-Admin angesehen (nur lesend) durch ' || audit_person_label(auth.uid()));
  return v_expires;
end;
$$;

create or replace function end_view_as_company()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company uuid;
begin
  delete from platform_view_sessions where user_id = auth.uid() returning company_id into v_company;
  if v_company is not null then
    perform audit_write(v_company, 'platform', 'view_end', 'Ansicht als Firmen-Admin beendet');
  end if;
end;
$$;
