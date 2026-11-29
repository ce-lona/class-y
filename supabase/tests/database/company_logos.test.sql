-- pgTAP-Test für Firmenlogos (Migration 20261130121000_company_logos):
-- Pfadformat, Lese-/Schreibrechte im Bucket „company-logos“, Logo-Pfad zum Beleg.
begin;
select plan(20);

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-000000000c11', 'admin@logo.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000c12', 'trainer@logo.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000c13', 'fremd@logo.test', 'authenticated', 'authenticated');

insert into companies (id, name) values
  ('00000000-0000-0000-0000-00000000c101', 'Logo Company'),
  ('00000000-0000-0000-0000-00000000c102', 'Fremde Company');

insert into company_admins (user_id, company_id) values
  ('00000000-0000-0000-0000-000000000c11', '00000000-0000-0000-0000-00000000c101'),
  ('00000000-0000-0000-0000-000000000c13', '00000000-0000-0000-0000-00000000c102');

insert into billing_documents (id, company_id, trainer_id, month, kind, number, status, review_due, net, gross, snapshot)
values (
  '00000000-0000-0000-0000-00000000c1d1', '00000000-0000-0000-0000-00000000c101',
  '00000000-0000-0000-0000-000000000c12', date_trunc('month', (current_date - interval '1 month')::date)::date,
  'credit_note', 'GS-LOGO-1', 'open', current_date + 3, 100, 100, '{"recipient": {"name": "Trainer"}, "lines": []}'
);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ─── Pfadformat ──────────────────────────────────────────────────
select is(
  company_logo_company_id('00000000-0000-0000-0000-00000000c101/logo-1732886400000.jpg'),
  '00000000-0000-0000-0000-00000000c101'::uuid,
  'Gültiger Pfad liefert die Company-ID'
);
select is(company_logo_company_id('00000000-0000-0000-0000-00000000c101/logo.png'), null, 'Andere Endung: kein Treffer');
select is(company_logo_company_id('foo/logo-1.jpg'), null, 'Ordner ohne UUID: kein Treffer');
select is(company_logo_company_id('00000000-0000-0000-0000-00000000c101/x/logo-1.jpg'), null, 'Unterordner: kein Treffer');

select throws_ok(
  $$ update companies set logo_path = '00000000-0000-0000-0000-00000000c102/logo-1.jpg'
     where id = '00000000-0000-0000-0000-00000000c101' $$,
  '23514', null,
  'logo_path muss im Ordner der eigenen Company liegen'
);
select lives_ok(
  $$ update companies set logo_path = '00000000-0000-0000-0000-00000000c101/logo-1.jpg'
     where id = '00000000-0000-0000-0000-00000000c101' $$,
  'Gültiger logo_path wird gespeichert'
);

-- ─── Rechte ──────────────────────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-000000000c11');
select ok(can_manage_company_logo('00000000-0000-0000-0000-00000000c101'), 'Admin darf eigenes Logo verwalten');
select ok(not can_manage_company_logo('00000000-0000-0000-0000-00000000c102'), 'Admin darf fremdes Logo nicht verwalten');
select ok(can_read_company_logo('00000000-0000-0000-0000-00000000c101'), 'Admin liest eigenes Logo');
select ok(not can_read_company_logo('00000000-0000-0000-0000-00000000c102'), 'Admin liest fremdes Logo nicht');
select is(
  get_billing_document_logo_path('00000000-0000-0000-0000-00000000c1d1'),
  '00000000-0000-0000-0000-00000000c101/logo-1.jpg',
  'Admin bekommt den Logo-Pfad zum Beleg'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-000000000c12');
select ok(not can_manage_company_logo('00000000-0000-0000-0000-00000000c101'), 'Trainer:in darf Logo nicht verwalten');
select ok(can_read_company_logo('00000000-0000-0000-0000-00000000c101'), 'Trainer:in mit Beleg liest das Logo');
select ok(not can_read_company_logo('00000000-0000-0000-0000-00000000c102'), 'Trainer:in liest fremdes Logo nicht');
select is(
  get_billing_document_logo_path('00000000-0000-0000-0000-00000000c1d1'),
  '00000000-0000-0000-0000-00000000c101/logo-1.jpg',
  'Trainer:in bekommt den Logo-Pfad zum eigenen Beleg'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner)
     values ('company-logos', '00000000-0000-0000-0000-00000000c101/logo-2.jpg', '00000000-0000-0000-0000-000000000c12') $$,
  '42501', null,
  'Trainer:in kann kein Logo hochladen'
);

reset role;
select pg_temp.login('00000000-0000-0000-0000-000000000c13');
select throws_ok(
  $$ select get_billing_document_logo_path('00000000-0000-0000-0000-00000000c1d1') $$,
  'P0001', 'not_authorized',
  'Fremder Admin bekommt keinen Logo-Pfad'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner)
     values ('company-logos', '00000000-0000-0000-0000-00000000c101/logo-3.jpg', '00000000-0000-0000-0000-000000000c13') $$,
  '42501', null,
  'Fremder Admin kann kein Logo für eine andere Company hochladen'
);

reset role;
select is(
  (select public from storage.buckets where id = 'company-logos'), false, 'Bucket ist privat'
);
select is(
  (select allowed_mime_types from storage.buckets where id = 'company-logos'), array['image/jpeg'],
  'Bucket nimmt nur JPEG an'
);

select * from finish();
rollback;
