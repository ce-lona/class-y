-- Nummernkreis „Nach Monat und Lieferantennummer“ wie im Altsystem (gsystem):
--
--   G-{Kürzel}-{JJJJ}-{MM}-{Lieferantennr.}        Gutschrift für Kurse
--   G-{Kürzel}-{JJJJ}-{MM}-{Lieferantennr.}-K      eigene Gutschrift Kurskoordination
--   G-…-S                                          Stornogutschrift zur jeweiligen Gutschrift
--   B-{Kürzel}-{JJJJ}-{MM}-{Lieferantennr.}        Tätigkeitsnachweis (Beleg) für Angestellte
--
-- Kürzel = company_billing_settings.number_prefix (z. B. BFMS), Monat = Abrechnungsmonat.
-- Gibt es die Nummer schon (z. B. neue Gutschrift nach Storno), bekommt sie -2, -3 … angehängt.
-- Ohne Lieferantennummer im Vertrag stehen stattdessen die ersten 6 Zeichen der Personen-ID.
-- Standard bleibt „fortlaufend“ (GS-JJJJ-00001); umgestellt wird je Company in
-- Einstellungen › Abrechnung. Umgesetzt als Trigger beim Anlegen eines Belegs, damit
-- billing_issue_internal unverändert bleibt.

alter table company_billing_settings
  add column number_scheme text not null default 'sequential'
    check (number_scheme in ('sequential', 'monthly'));

create or replace function billing_settings_for(p_company_id uuid)
returns company_billing_settings language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s from company_billing_settings s where s.company_id = p_company_id),
    row(p_company_id, 'manual', 1, 3, false, 10, 'GS', now(), true, true, true, null, true, 'sequential')::company_billing_settings
  );
$$;

revoke all on function billing_settings_for(uuid) from public, anon, authenticated;

-- Tätigkeitsnachweise dürfen jetzt eine Nummer tragen (nur im Monats-Schema).
alter table billing_documents drop constraint billing_documents_number_required;
alter table billing_documents add constraint billing_documents_number_required
  check (kind = 'statement' or number is not null);

create or replace function billing_documents_number_scheme()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_settings company_billing_settings := billing_settings_for(new.company_id);
  v_supplier text;
  v_base text;
  v_candidate text;
  v_n integer := 1;
begin
  if v_settings.number_scheme <> 'monthly' or new.kind not in ('credit_note', 'cancellation', 'statement') then
    return new;
  end if;

  v_supplier := nullif(btrim((billing_month_contract(
    new.company_id, new.trainer_id,
    case when new.kind = 'statement' then 'statement' else 'credit_note' end,
    new.month)).supplier_number), '');
  v_supplier := coalesce(v_supplier, upper(left(new.trainer_id::text, 6)));

  v_base := case when new.kind = 'statement' then 'B' else 'G' end
    || '-' || v_settings.number_prefix
    || '-' || to_char(new.month, 'YYYY-MM')
    || '-' || v_supplier
    || case when new.purpose = 'coordination' then '-K' else '' end
    || case when new.kind = 'cancellation' then '-S' else '' end;

  v_candidate := v_base;
  while exists (
    select 1 from billing_documents d where d.company_id = new.company_id and d.number = v_candidate
  ) loop
    v_n := v_n + 1;
    v_candidate := v_base || '-' || v_n;
  end loop;
  new.number := v_candidate;

  -- Die neue Gutschrift nennt die Nummer der Storno-Gutschrift, die direkt davor entstanden ist.
  if new.kind = 'credit_note' and new.replaces_id is not null and new.snapshot ? 'replaces' then
    new.snapshot := jsonb_set(
      new.snapshot, '{replaces,cancellation_number}',
      coalesce(to_jsonb((
        select d.number from billing_documents d
        where d.cancels_id = new.replaces_id and d.kind = 'cancellation'
        order by d.created_at desc limit 1)), new.snapshot -> 'replaces' -> 'cancellation_number'),
      true);
  end if;
  return new;
end;
$$;

create trigger billing_documents_number_scheme
  before insert on billing_documents
  for each row execute function billing_documents_number_scheme();

revoke all on function billing_documents_number_scheme() from public, anon, authenticated;
