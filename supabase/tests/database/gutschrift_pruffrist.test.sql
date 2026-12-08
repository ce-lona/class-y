-- pgTAP-Test für die Gutschrift-Prüffrist (Variante A): Prüffrist 1–15 Tage, Standard 10
-- (20261206120000, 20261208160000, 20261208180000) und Zustimmung zum Gutschriftverfahren in Fassung 2 mit gespeichertem
-- Wortlaut (20261206122000), Zahlungsziel länger als die Prüffrist (20261208170000). Wird zurückgerollt.
begin;
select plan(22);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000009a1', 'admin@pruef.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b1', 'paula@pruef.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b2', 'nina@pruef.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b3', 'olaf@pruef.test', 'authenticated', 'authenticated');

insert into companies (id, name, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-00000000e090', 'Prüf GmbH', 'Musterstraße', '1', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000009a1', '00000000-0000-0000-0000-00000000e090');

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ── Prüffrist ──────────────────────────────────────────────────
select is((billing_settings_for('00000000-0000-0000-0000-00000000e090')).review_days, 10::smallint,
  'Ohne eigene Einstellung gilt eine Prüffrist von 10 Tagen');

insert into company_billing_settings (company_id) values ('00000000-0000-0000-0000-00000000e090');
select is((select review_days from company_billing_settings where company_id = '00000000-0000-0000-0000-00000000e090'),
  10::smallint, 'Neue Einstellungen starten mit 10 Tagen');

select throws_ok(
  $$ update company_billing_settings set review_days = 0 where company_id = '00000000-0000-0000-0000-00000000e090' $$,
  '23514', null, '0 Tage sind nicht erlaubt');
select throws_ok(
  $$ update company_billing_settings set review_days = 16 where company_id = '00000000-0000-0000-0000-00000000e090' $$,
  '23514', null, 'Mehr als 15 Tage sind nicht erlaubt');

select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
update company_billing_settings set review_days = 1 where company_id = '00000000-0000-0000-0000-00000000e090';
reset role;
select is((select review_days from company_billing_settings where company_id = '00000000-0000-0000-0000-00000000e090'),
  1::smallint, 'Firmen-Admin stellt 1 Tag ein');

select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
update company_billing_settings set review_days = 15, payment_days = 16 where company_id = '00000000-0000-0000-0000-00000000e090';
reset role;
select is((select review_days from company_billing_settings where company_id = '00000000-0000-0000-0000-00000000e090'),
  15::smallint, 'Firmen-Admin stellt 15 Tage ein');

-- Bestandswert 3 Tage (wie bene System/beneFit vor der Migration) bleibt erhalten.
update company_billing_settings set review_days = 3 where company_id = '00000000-0000-0000-0000-00000000e090';
select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
update company_billing_settings set payment_days = 12, review_days = 3
where company_id = '00000000-0000-0000-0000-00000000e090';
reset role;
select is((select review_days from company_billing_settings where company_id = '00000000-0000-0000-0000-00000000e090'),
  3::smallint, 'Bestandswert 3 Tage bleibt beim Speichern anderer Einstellungen erhalten');

-- ── Zahlungsziel länger als die Prüffrist (20261208170000) ─────
-- Stand jetzt: Prüffrist 3, Zahlungsziel 12.
select throws_ok(
  $$ update company_billing_settings set payment_days = 3 where company_id = '00000000-0000-0000-0000-00000000e090' $$,
  '23514', null, 'Zahlungsziel gleich der Prüffrist ist nicht erlaubt (Freigabe erst am Tag danach)');
select throws_ok(
  $$ update company_billing_settings set review_days = 12 where company_id = '00000000-0000-0000-0000-00000000e090' $$,
  '23514', null, 'Prüffrist bis zum Zahlungsziel ist ohne Anheben nicht erlaubt');
select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
update company_billing_settings set review_days = 13, payment_days = 14
where company_id = '00000000-0000-0000-0000-00000000e090';
reset role;
select is((select review_days || '/' || payment_days from company_billing_settings
           where company_id = '00000000-0000-0000-0000-00000000e090'),
  '13/14', 'Zahlungsziel = Prüffrist + 1 ist erlaubt');
select is((billing_settings_for('00000000-0000-0000-0000-00000000e0ff')).payment_days, 14::smallint,
  'Ohne eigene Einstellung: Zahlungsziel 14 Tage (länger als die Prüffrist 10)');

-- ── Zustimmung Fassung 2 ───────────────────────────────────────
-- Paula: Vereinbarung aus dem Altverfahren (Zustimmung ohne Fassung = Fassung 1).
insert into contracts (id, company_id, trainer_id, employment_type, rate_model, rate_amount,
                       valid_from, status, accepted_at, confirmed_at, credit_note_consent_at, credit_note_consent_source)
values ('00000000-0000-0000-0000-00000000e4c1', '00000000-0000-0000-0000-00000000e090',
        '00000000-0000-0000-0000-0000000009b1', 'freelancer', 'per_course', 45,
        current_date - 60, 'active', now(), now(), now() - interval '400 days', 'legacy_import');
update profiles set full_name = 'Paula Alt', street = 'Ring', house_number = '3', postal_code = '48143', city = 'Münster'
where id = '00000000-0000-0000-0000-0000000009b1';
insert into trainer_billing_details (user_id, tax_number, iban)
values ('00000000-0000-0000-0000-0000000009b1', '33/444/55555', 'DE02120300000000202051');

-- Nina und Olaf: neue Angebote.
create temp table tmp_c (k text primary key, id uuid);
grant all on tmp_c to authenticated;
select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
insert into tmp_c select 'nina', offer_contract('00000000-0000-0000-0000-00000000e090', 'nina@pruef.test',
  'freelancer', 'per_course', 40, current_date - 10, null);
insert into tmp_c select 'olaf', offer_contract('00000000-0000-0000-0000-00000000e090', 'olaf@pruef.test',
  'freelancer', 'per_course', 40, current_date - 10, null);
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000009b1');
select is(
  (select coalesce(credit_note_consent_version, 1) || ' / ' || review_days
   from get_my_contracts() where id = '00000000-0000-0000-0000-00000000e4c1'),
  '1 / 13',  -- Prüffrist steht nach dem Zahlungsziel-Block oben auf 13 Tagen
  'Trainer:in sieht Fassung 1 und die Prüffrist der Firma'
);

-- Kein direkter Schreibzugriff auf Fassung und Wortlaut.
select throws_ok(
  $$ select accept_credit_note_consent('00000000-0000-0000-0000-00000000e4c1', '') $$,
  'consent_text_invalid', 'Ohne Wortlaut keine Zustimmung');

select lives_ok(
  $$ select accept_credit_note_consent('00000000-0000-0000-0000-00000000e4c1',
       'Ich bin einverstanden, dass Prüf GmbH meine Leistungen per Gutschrift abrechnet. Dafür gilt: …') $$,
  'Neu zustimmen ohne Stammdaten-Formular');
select is(
  (select credit_note_consent_version || ' / ' || credit_note_consent_source || ' / '
          || (credit_note_consent_at::date = current_date)::text || ' / ' || left(credit_note_consent_text, 24)
   from get_my_contracts() where id = '00000000-0000-0000-0000-00000000e4c1'),
  '2 / user / true / Ich bin einverstanden, d',
  'Fassung 2 mit Datum und Wortlaut gespeichert'
);
reset role;

-- Direktes Update durch die Trainer:in scheitert am Trigger bzw. an RLS.
select pg_temp.login('00000000-0000-0000-0000-0000000009b1');
update contracts set credit_note_consent_version = 1 where id = '00000000-0000-0000-0000-00000000e4c1';
reset role;
select is((select credit_note_consent_version from contracts where id = '00000000-0000-0000-0000-00000000e4c1'),
  2::smallint, 'Fassung nur über RPC änderbar');

-- Nina nimmt mit Stammdaten an: neuer Client schickt den Wortlaut mit.
select pg_temp.login('00000000-0000-0000-0000-0000000009b2');
select lives_ok(
  $$ select accept_contract_with_master_data((select id from tmp_c where k = 'nina'), 'Nina Neu', 'Weg', '1', '48143', 'Münster',
       'DE02120300000000202051', '11/222/33333', null, true, true,
       'Ich bin einverstanden, dass Prüf GmbH meine Leistungen per Gutschrift abrechnet. Dafür gilt: …') $$,
  'Annahme mit Wortlaut');
select is(
  (select credit_note_consent_version || ' / ' || status from get_my_contracts() where id = (select id from tmp_c where k = 'nina')),
  '2 / active',
  'Annahme speichert Fassung 2'
);
reset role;

-- Alter Client ohne Wortlaut (Olaf): Zustimmung gilt, aber ohne Fassung.
select pg_temp.login('00000000-0000-0000-0000-0000000009b3');
select accept_contract_with_master_data((select id from tmp_c where k = 'olaf'), 'Olaf Alt', 'Weg', '2', '48143', 'Münster',
       'DE02120300000000202051', '11/222/44444', null, true, true);
select is(
  (select coalesce(credit_note_consent_version::text, 'null') || ' / ' || (credit_note_consent_at is not null)::text
   from get_my_contracts() where id = (select id from tmp_c where k = 'olaf')),
  'null / true',
  'Ohne Wortlaut (alte App) bleibt es bei Fassung 1'
);
reset role;

-- Rechte
select ok(not has_function_privilege('anon', 'public.accept_credit_note_consent(uuid, text)', 'execute'),
  'anon darf nicht neu zustimmen');
select ok(has_function_privilege('authenticated', 'public.accept_credit_note_consent(uuid, text)', 'execute'),
  'authenticated darf neu zustimmen');
select ok(not has_function_privilege('authenticated', 'public.credit_note_consent_text_ok(text)', 'execute'),
  'Hilfsfunktion nur intern');

select * from finish();
rollback;
