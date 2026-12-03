-- Einmalige Hinweise in der App (z. B. Kampagne „class-y Empfehlungsbonus“ für Trainer:innen).
-- profiles.notices_seen: Schlüssel der Hinweise, die die Person mit „Zeig mir mehr“ oder
-- „Überspringen“ abgeschlossen hat; sie erscheinen dann nie wieder. „Später erinnern“ wird nur im
-- Browser gemerkt (sessionStorage) und braucht keinen Eintrag. Gleiches Muster wie onboarding_seen.

alter table profiles
  add column notices_seen text[] not null default '{}';

create or replace function mark_notice_seen(p_key text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;
  if coalesce(p_key, '') !~ '^[a-z0-9][a-z0-9_-]{0,63}$' then
    raise exception 'invalid_notice_key';
  end if;
  update profiles
  set notices_seen = array(select distinct unnest(notices_seen || p_key))
  where id = auth.uid();
end;
$$;

revoke all on function mark_notice_seen(text) from public, anon;
grant execute on function mark_notice_seen(text) to authenticated;
