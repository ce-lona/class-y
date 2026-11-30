-- Personal › Person: Firmen-Admins sehen und pflegen die Stammdaten einer Person (2026-12-01)
--
-- Bisher pflegte nur die Person selbst ihre Stammdaten (profiles, trainer_billing_details).
-- Jetzt dürfen Firmen-Admins (und Plattform-Admins) sie im Personen-Panel lesen und ändern:
--   * get_member_master_data: Name, Telefon, Anschrift, Land, § 19, Steuernummer, IBAN.
--   * set_member_master_data: schreibt dieselben Felder. Weil die Firma die Daten damit selbst
--     eingetragen hat, gelten sie für ihre aktiven Vereinbarungen gleich als bestätigt
--     (confirmed_at/confirmed_by), sofern keine Pflichtangabe mehr fehlt.
-- Sichtbar sind die Daten wie bisher erst, wenn die Person die Vereinbarung angenommen hat oder
-- eine andere Rolle in der Firma hat (Admin, Kurskoordination, Buchhaltung). Gelöschte Konten
-- sind tabu. Es werden keine Mails verschickt.

create or replace function member_master_data_visible(p_company_id uuid, p_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = p_user_id and deleted_at is null)
     and (
       exists (select 1 from contracts c
               where c.company_id = p_company_id and c.trainer_id = p_user_id
                 and c.accepted_at is not null)
       or exists (select 1 from company_admins a
                  where a.company_id = p_company_id and a.user_id = p_user_id)
       or exists (select 1 from company_bookkeepers b
                  where b.company_id = p_company_id and b.user_id = p_user_id)
       or exists (select 1 from studio_coordinators sc join studios s on s.id = sc.studio_id
                  where s.company_id = p_company_id and sc.user_id = p_user_id)
     );
$$;

revoke all on function member_master_data_visible(uuid, uuid) from public, anon, authenticated;

create or replace function get_member_master_data(target_company_id uuid, target_user_id uuid)
returns table (
  full_name text,
  phone text,
  street text,
  house_number text,
  postal_code text,
  city text,
  country text,
  kleinunternehmer boolean,
  tax_number text,
  iban text
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;
  if not member_master_data_visible(target_company_id, target_user_id) then
    raise exception 'not_visible';
  end if;

  return query
    select p.full_name, p.phone, p.street, p.house_number, p.postal_code, p.city, p.country,
           p.kleinunternehmer, d.tax_number, d.iban
    from profiles p
    left join trainer_billing_details d on d.user_id = p.id
    where p.id = target_user_id;
end;
$$;

revoke all on function get_member_master_data(uuid, uuid) from public, anon;
grant execute on function get_member_master_data(uuid, uuid) to authenticated;

create or replace function set_member_master_data(
  target_company_id uuid,
  target_user_id uuid,
  p_full_name text,
  p_phone text,
  p_street text,
  p_house_number text,
  p_postal_code text,
  p_city text,
  p_country text,
  p_kleinunternehmer boolean,
  p_tax_number text,
  p_iban text
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_contract record;
begin
  if not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;
  if not member_master_data_visible(target_company_id, target_user_id) then
    raise exception 'not_visible';
  end if;
  if coalesce(trim(p_full_name), '') = '' then
    raise exception 'name_required';
  end if;

  update profiles
  set full_name = trim(p_full_name),
      phone = nullif(trim(p_phone), ''),
      street = nullif(trim(p_street), ''),
      house_number = nullif(trim(p_house_number), ''),
      postal_code = nullif(trim(p_postal_code), ''),
      city = nullif(trim(p_city), ''),
      country = coalesce(nullif(trim(p_country), ''), country),
      kleinunternehmer = coalesce(p_kleinunternehmer, kleinunternehmer)
  where id = target_user_id;

  -- Steuernummer/IBAN: Trigger normalisiert und prüft die IBAN (invalid_iban).
  insert into trainer_billing_details (user_id, tax_number, iban)
  values (target_user_id, p_tax_number, p_iban)
  on conflict (user_id) do update
    set tax_number = excluded.tax_number,
        iban = excluded.iban;

  -- Von der Firma selbst eingetragen = von der Firma bestätigt (nur vollständige, aktive).
  for v_contract in
    select c.id from contracts c
    where c.company_id = target_company_id and c.trainer_id = target_user_id and c.status = 'active'
  loop
    if cardinality(billing_master_data_gaps(v_contract.id)) = 0 then
      update contracts set confirmed_at = now(), confirmed_by = auth.uid() where id = v_contract.id;
    end if;
  end loop;
end;
$$;

revoke all on function set_member_master_data(uuid, uuid, text, text, text, text, text, text, text, boolean, text, text)
  from public, anon;
grant execute on function set_member_master_data(uuid, uuid, text, text, text, text, text, text, text, boolean, text, text)
  to authenticated;

notify pgrst, 'reload schema';
