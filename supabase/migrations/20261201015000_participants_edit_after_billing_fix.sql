-- Fix zu 20261201014500_participants_edit_after_billing: Der Trigger läuft als aufrufende Rolle
-- (authenticated), course_session_billed war aber nur für postgres ausführbar
-- („permission denied for function course_session_billed“ bei jeder TN-Änderung).
-- Jetzt für authenticated ausführbar, antwortet aber nur für die eigene Person (auth.uid());
-- für andere liefert sie false und verrät so nichts über fremde Belege.

create or replace function course_session_billed(p_trainer_id uuid, p_studio_id uuid, p_date date)
returns boolean language sql stable security definer set search_path = public as $$
  select p_trainer_id = auth.uid() and exists (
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
grant execute on function course_session_billed(uuid, uuid, date) to authenticated;
