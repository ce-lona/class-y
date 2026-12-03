-- Einmalig: Trainerin S. (beneFit MS1, Münster) – Beschäftigungsart auf „ungeklärt“ setzen.
--
-- Hintergrund: Der Import (Skript außerhalb des Repos) hat die Trainerin ohne bekannte Beschäftigungsart
-- angelegt. Ihr Vertrag ist ein offenes Angebot (status 'pending') mit dem Platzhalter
-- 'freelancer' (30 €/h), der wie ein echter Wert aussieht. Danach steht dort NULL = ungeklärt;
-- Firma bzw. Kurskoordination (Recht „Verträge: darf“) legen den echten Wert im UI fest, oder
-- die Trainerin beantragt ihn.
--
-- Voraussetzung: Migration 20261130140000_employment_type_unresolved ist eingespielt
-- (supabase db push --linked).
--
-- Aufruf (aus dem Repo):
--   supabase db query --linked -f scripts/oneoff/20261130_trainerin_beschaeftigungsart_ungeklaert.sql
-- oder Inhalt in den Supabase SQL Editor kopieren.
--
-- Sicherheit: Alles läuft in einer Transaktion. Das Skript bricht mit Fehler ab (und ändert dann
-- nichts), wenn die Firma, die Trainerin oder der Vertrag nicht genau einmal gefunden werden. Geändert
-- wird nur ein offener Vertrag ('pending') mit 'freelancer', Vergütung pro Stunde, 30 €. Nach dem
-- UPDATE wird geprüft, dass genau 1 Zeile betroffen ist (get diagnostics). Ein Eintrag im
-- Verlauf der Firma wird geschrieben (wie bei einer Änderung im UI). Idempotent: Steht schon NULL drin, bricht es mit
-- einer klaren Meldung ab, ohne etwas zu ändern.

begin;

-- Vorschau: alle Verträge von Trainerin S. bei Firmen mit „beneFit“ im Namen
select
  co.id as company_id,
  co.name as firma,
  (select string_agg(s.name, ', ' order by s.name) from studios s where s.company_id = co.id) as studios,
  p.full_name as trainerin,
  c.id as contract_id,
  c.status,
  c.approval_status,
  c.employment_type,
  c.rate_model,
  c.rate_amount,
  c.valid_from,
  c.valid_to,
  c.created_at
from contracts c
join companies co on co.id = c.company_id
join profiles p on p.id = c.trainer_id
where p.id = '8f5f3478-c8cc-4121-aabd-af6ac5fdadac'
  and co.name ilike '%benefit%'
order by co.name, c.created_at;

do $$
declare
  v_company_id uuid;
  v_trainer_id uuid;
  v_contract_id uuid;
  v_n integer;
begin
  -- Firma beneFit MS1: „beneFit“ im Firmennamen und „MS1“ im Firmen- oder einem Studionamen
  select count(*), min(co.id::text)::uuid into v_n, v_company_id
  from companies co
  where co.name ilike '%benefit%'
    and (co.name ilike '%ms1%' or co.name ilike '%ms 1%'
         or exists (select 1 from studios s
                    where s.company_id = co.id and (s.name ilike '%ms1%' or s.name ilike '%ms 1%')));
  if v_n <> 1 then
    raise exception 'Firma beneFit MS1: % Treffer statt 1', v_n;
  end if;

  -- Trainerin S. mit Vertrag bei dieser Firma
  select count(distinct p.id), min(p.id::text)::uuid into v_n, v_trainer_id
  from profiles p
  join contracts c on c.trainer_id = p.id and c.company_id = v_company_id
  where p.id = '8f5f3478-c8cc-4121-aabd-af6ac5fdadac';
  if v_n <> 1 then
    raise exception 'Trainerin S. bei beneFit MS1: % Personen statt 1', v_n;
  end if;

  -- Ein Vertrag bei der Firma, der noch auf eine Beschäftigungsart wartet?
  if exists (
    select 1 from contracts
    where trainer_id = v_trainer_id and company_id = v_company_id
      and status = 'pending' and employment_type is null
  ) then
    raise exception 'Ihr offener Vertrag ist bereits „ungeklärt“ – nichts zu tun';
  end if;

  -- Genau der offene Import-Vertrag mit Platzhalter
  select count(*), min(c.id::text)::uuid into v_n, v_contract_id
  from contracts c
  where c.trainer_id = v_trainer_id
    and c.company_id = v_company_id
    and c.status = 'pending'
    and c.employment_type = 'freelancer'
    and c.rate_model = 'hourly'
    and c.rate_amount = 30;
  if v_n <> 1 then
    raise exception 'Offener freelancer-Vertrag (30 €/h) der Trainerin: % Treffer statt 1', v_n;
  end if;

  -- Setzen: nur genau diese Zeile, Bedingungen noch einmal im WHERE
  update contracts
  set employment_type = null,
      confirmed_at = null,
      confirmed_by = null,
      credit_note_form = 'list',
      credit_note_label = null
  where id = v_contract_id
    and status = 'pending'
    and employment_type = 'freelancer';
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    raise exception 'UPDATE hat % Zeilen getroffen statt 1 – Abbruch, nichts geändert', v_n;
  end if;

  -- Verlaufseintrag (Einstellungen › Verlauf), wie bei einer Änderung im UI
  perform audit_write(
    v_company_id, 'contract', 'update',
    'Beschäftigungsart von ' || audit_person_label(v_trainer_id)
      || ': Freiberuflich → ungeklärt (Import-Platzhalter entfernt)',
    v_contract_id
  );

  raise notice 'Vertrag % von Trainerin S.: freelancer → ungeklärt', v_contract_id;
end;
$$;

commit;

-- Kontrolle
select co.name as firma, p.full_name as trainerin, c.id as contract_id, c.status,
       coalesce(c.employment_type, 'UNGEKLÄRT') as beschaeftigungsart, c.rate_model, c.rate_amount
from contracts c
join companies co on co.id = c.company_id
join profiles p on p.id = c.trainer_id
where p.id = '8f5f3478-c8cc-4121-aabd-af6ac5fdadac'
  and co.name ilike '%benefit%'
order by co.name, c.created_at;
