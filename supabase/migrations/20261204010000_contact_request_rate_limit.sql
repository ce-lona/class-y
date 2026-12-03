-- Kontaktformular auf der Startseite (Edge Function send-contact-request, ohne Anmeldung).
-- Gespeichert wird nur, was das Rate-Limit braucht: gesalzene SHA-256-Hashes von IP und E-Mail
-- mit Zeitstempel. Name, Nachricht usw. gehen nur per Mail an class-y und werden nicht abgelegt.
-- Einträge älter als 24 Stunden löscht die Prüffunktion bei jedem Aufruf.

create table public.contact_request_log (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  email_hash text not null,
  created_at timestamptz not null default now()
);

create index contact_request_log_ip_idx on public.contact_request_log (ip_hash, created_at);
create index contact_request_log_email_idx on public.contact_request_log (email_hash, created_at);

-- RLS an, keine Policies: nur die Edge Function (service_role) kommt über die Funktion unten dran.
alter table public.contact_request_log enable row level security;
revoke all on public.contact_request_log from anon, authenticated;

-- Prüft das Limit und trägt die Anfrage ein, wenn sie erlaubt ist (atomar, Advisory-Lock je IP).
-- Höchstens 5 Anfragen je IP und 3 je E-Mail-Adresse pro Stunde, 20 je IP pro Tag.
create or replace function public.contact_request_allowed(p_ip_hash text, p_email_hash text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ip_hour int;
  v_ip_day int;
  v_email_hour int;
begin
  if coalesce(length(p_ip_hash), 0) < 16 or coalesce(length(p_email_hash), 0) < 16 then
    raise exception 'invalid_input';
  end if;

  perform pg_advisory_xact_lock(hashtext('contact_request:' || p_ip_hash));

  delete from public.contact_request_log where created_at < now() - interval '24 hours';

  select count(*) filter (where created_at > now() - interval '1 hour'), count(*)
    into v_ip_hour, v_ip_day
    from public.contact_request_log
   where ip_hash = p_ip_hash;
  select count(*) into v_email_hour
    from public.contact_request_log
   where email_hash = p_email_hash and created_at > now() - interval '1 hour';

  if v_ip_hour >= 5 or v_ip_day >= 20 or v_email_hour >= 3 then
    return false;
  end if;

  insert into public.contact_request_log (ip_hash, email_hash) values (p_ip_hash, p_email_hash);
  return true;
end;
$$;

revoke all on function public.contact_request_allowed(text, text) from public, anon, authenticated;
grant execute on function public.contact_request_allowed(text, text) to service_role;
