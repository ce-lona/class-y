-- pgTAP-Test: Gutschrift stornieren ohne neue Gutschrift (Migration 20261208150000).
begin;
select plan(9);

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-0000000009a1', 'admin@storno.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000009b1', 'frei@storno.test', 'authenticated', 'authenticated');
insert into companies (id, name, studio_code, street, house_number, postal_code, city)
values ('00000000-0000-0000-0000-00000000f090', 'Storno GmbH', 'STOR', 'Hauptstr.', '1', '48143', 'Münster');
insert into company_admins (user_id, company_id)
values ('00000000-0000-0000-0000-0000000009a1', '00000000-0000-0000-0000-00000000f090');

insert into billing_documents (id, company_id, trainer_id, month, kind, number, status, net, gross, snapshot, paid_at) values
  ('00000000-0000-0000-0000-00000000f1a1', '00000000-0000-0000-0000-00000000f090', '00000000-0000-0000-0000-0000000009b1',
   date_trunc('month', current_date - interval '2 months')::date, 'credit_note', 'G-STOR-1', 'approved', 100, 100, '{}', now()),
  ('00000000-0000-0000-0000-00000000f1a2', '00000000-0000-0000-0000-00000000f090', '00000000-0000-0000-0000-0000000009b1',
   date_trunc('month', current_date - interval '1 month')::date, 'credit_note', 'G-STOR-2', 'open', 80, 80, '{}', null);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

select pg_temp.login('00000000-0000-0000-0000-0000000009b1');
select throws_ok($$ select cancel_billing_document('00000000-0000-0000-0000-00000000f1a1', 'Test') $$,
  'not_authorized', 'Trainer:in kann nicht stornieren');
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000009a1');
select throws_ok($$ select cancel_billing_document('00000000-0000-0000-0000-00000000f1a1', '  ') $$,
  'reason_required', 'Grund ist Pflicht');
select lives_ok($$ select cancel_billing_document('00000000-0000-0000-0000-00000000f1a1', 'Lief über die Lohnliste') $$,
  'Admin storniert die bezahlte Gutschrift');
select lives_ok($$ select cancel_billing_document('00000000-0000-0000-0000-00000000f1a2', 'Falsche Person') $$,
  'Admin storniert die offene Gutschrift');
select throws_ok($$ select cancel_billing_document('00000000-0000-0000-0000-00000000f1a1', 'Nochmal') $$,
  'document_not_cancellable', 'Schon stornierte Gutschrift lässt sich nicht erneut stornieren');
reset role;

select is((select status from billing_documents where id = '00000000-0000-0000-0000-00000000f1a1'), 'cancelled',
  'Original ist storniert');
select is((select gross from billing_documents where cancels_id = '00000000-0000-0000-0000-00000000f1a1'), -100.00::numeric,
  'Stornogutschrift über den vollen negativen Betrag');
select ok((select number is not null from billing_documents where cancels_id = '00000000-0000-0000-0000-00000000f1a1'),
  'Stornogutschrift hat eine Nummer');
select is((select snapshot->>'cancel_reason' from billing_documents where cancels_id = '00000000-0000-0000-0000-00000000f1a1'),
  'Lief über die Lohnliste', 'Grund steht im Snapshot');

select * from finish();
rollback;
