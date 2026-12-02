-- Vertragsablage: unterschriebene Kundenverträge (PDF) je Firma.
--
-- Prinzip (Entscheidungen Jennifer 02.12.2026, Prototyp design/prototypes/vertragsablage.html):
--   - Nur Plattform-Admins laden hoch, bearbeiten die Angaben, blenden aus oder löschen.
--   - Firmen-Admins der eigenen Firma sehen und laden herunter. Kurskoordination, Buchhaltung und
--     Trainer:innen sehen nichts.
--   - Eine neue Fassung ersetzt eine frühere (superseded_by), die frühere bleibt abrufbar.
--   - „Entfernen“ = ausblenden (Aufbewahrungspflicht); endgültig löschen nur in den ersten 24 Stunden
--     nach dem Hochladen (Fehl-Upload). Alles mit Eintrag im Protokoll.
--   - Dateien liegen im privaten Bucket „company-contracts“ unter „<company_id>/<uuid>.pdf“,
--     Abruf nur über kurzlebige signierte URLs.

-- ─────────────────────────────────────────────────────────────────
-- 1. TABELLE
-- ─────────────────────────────────────────────────────────────────
create table company_contracts (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references companies(id) on delete cascade,
  kind           text not null check (kind in ('service', 'avv', 'addendum', 'other')),
  title          text not null check (length(btrim(title)) between 1 and 160),
  signed_on      date not null,
  valid_from     date not null,
  valid_until    date,
  file_path      text not null unique,
  file_name      text not null check (length(btrim(file_name)) between 1 and 255),
  file_size      integer not null check (file_size > 0 and file_size <= 10485760),
  file_sha256    text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  superseded_by  uuid references company_contracts(id) on delete set null,
  hidden_at      timestamptz,
  hidden_by      uuid references profiles(id) on delete set null,
  hidden_reason  text check (hidden_reason is null or length(hidden_reason) <= 500),
  uploaded_by    uuid references profiles(id) on delete set null,
  uploaded_at    timestamptz not null default now(),
  constraint company_contracts_valid_range check (valid_until is null or valid_until >= valid_from),
  constraint company_contracts_file_path_format check (
    file_path ~ ('^' || company_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$')
  ),
  constraint company_contracts_not_self_superseded check (superseded_by is distinct from id)
);

create index company_contracts_company_idx on company_contracts (company_id, valid_from desc);

alter table company_contracts enable row level security;

-- Lesen: Plattform-Admins alles, Firmen-Admins nur nicht ausgeblendete Verträge der eigenen Firma.
create or replace function can_read_company_contract(p_company_id uuid, p_hidden boolean)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and p_company_id is not null and (
    acts_as_platform_admin()
    or (not p_hidden and is_company_admin(p_company_id))
  );
$$;

revoke all on function can_read_company_contract(uuid, boolean) from public, anon;
grant execute on function can_read_company_contract(uuid, boolean) to authenticated;

-- Schreiben: echte Plattform-Admins, nicht während „Ansehen als“.
create or replace function can_manage_company_contracts()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and is_platform_admin() and not is_read_only_view();
$$;

revoke all on function can_manage_company_contracts() from public, anon;
grant execute on function can_manage_company_contracts() to authenticated;

create policy "company_contracts: plattform und firmen-admins lesen"
  on company_contracts for select to authenticated
  using (can_read_company_contract(company_id, hidden_at is not null));

grant select on company_contracts to authenticated;
-- Schreiben ausschließlich über die RPCs unten.

-- ─────────────────────────────────────────────────────────────────
-- 2. STORAGE
-- ─────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('company-contracts', 'company-contracts', false, 10485760, array['application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create or replace function company_contract_company_id(p_name text)
returns uuid
language sql
immutable
set search_path = public
as $$
  select case
    when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
      then split_part(p_name, '/', 1)::uuid
  end;
$$;

-- Datei lesen: nur wenn ein (für die Person sichtbarer) Vertrag auf sie zeigt. Plattform-Admins
-- dürfen zusätzlich verwaiste Dateien lesen (z. B. nach abgebrochenem Hochladen).
create or replace function can_read_company_contract_file(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select company_contract_company_id(p_name) is not null and (
    acts_as_platform_admin()
    or exists (
      select 1 from company_contracts c
      where c.file_path = p_name
        and c.hidden_at is null
        and is_company_admin(c.company_id)
    )
  );
$$;

-- Datei löschen: nur Plattform-Admins und nur, wenn kein Vertrag mehr auf die Datei zeigt
-- (also nach delete_company_contract oder bei verwaisten Uploads).
create or replace function can_delete_company_contract_file(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select company_contract_company_id(p_name) is not null
    and can_manage_company_contracts()
    and not exists (select 1 from company_contracts c where c.file_path = p_name);
$$;

revoke all on function can_read_company_contract_file(text) from public, anon;
revoke all on function can_delete_company_contract_file(text) from public, anon;
grant execute on function can_read_company_contract_file(text) to authenticated;
grant execute on function can_delete_company_contract_file(text) to authenticated;

create policy "company-contracts: lesen"
  on storage.objects for select to authenticated
  using (bucket_id = 'company-contracts' and public.can_read_company_contract_file(name));

create policy "company-contracts: hochladen"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'company-contracts'
    and public.company_contract_company_id(name) is not null
    and public.can_manage_company_contracts()
  );

create policy "company-contracts: löschen"
  on storage.objects for delete to authenticated
  using (bucket_id = 'company-contracts' and public.can_delete_company_contract_file(name));
-- Kein Update: Dateien werden nie überschrieben, eine neue Fassung ist ein neuer Vertrag.

-- ─────────────────────────────────────────────────────────────────
-- 3. RPCs
-- ─────────────────────────────────────────────────────────────────
create or replace function company_contract_kind_label(p_kind text)
returns text language sql immutable set search_path = public as $$
  select case p_kind
    when 'service' then 'Dienstleistungsvertrag'
    when 'avv' then 'AVV'
    when 'addendum' then 'Zusatzvereinbarung'
    else 'Vertrag'
  end;
$$;

-- Nach dem Hochladen der Datei den Vertrag anlegen; optional eine frühere Fassung ablösen.
create or replace function register_company_contract(
  p_company_id uuid,
  p_kind text,
  p_title text,
  p_signed_on date,
  p_valid_from date,
  p_valid_until date,
  p_file_path text,
  p_file_name text,
  p_file_size integer,
  p_file_sha256 text,
  p_replaces_id uuid default null
)
returns company_contracts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row company_contracts;
  v_old company_contracts;
begin
  if not can_manage_company_contracts() then
    raise exception 'not_authorized';
  end if;
  if company_contract_company_id(p_file_path) is distinct from p_company_id then
    raise exception 'invalid_file_path';
  end if;
  if not exists (
    select 1 from storage.objects where bucket_id = 'company-contracts' and name = p_file_path
  ) then
    raise exception 'file_missing';
  end if;

  if p_replaces_id is not null then
    select * into v_old from company_contracts where id = p_replaces_id for update;
    if not found or v_old.company_id <> p_company_id then
      raise exception 'replaced_contract_not_found';
    end if;
    if v_old.superseded_by is not null then
      raise exception 'already_superseded';
    end if;
  end if;

  insert into company_contracts (
    company_id, kind, title, signed_on, valid_from, valid_until,
    file_path, file_name, file_size, file_sha256, uploaded_by
  ) values (
    p_company_id, p_kind, btrim(p_title), p_signed_on, p_valid_from, p_valid_until,
    p_file_path, btrim(p_file_name), p_file_size, lower(p_file_sha256), auth.uid()
  )
  returning * into v_row;

  if p_replaces_id is not null then
    update company_contracts set superseded_by = v_row.id where id = p_replaces_id;
  end if;

  perform audit_write(
    p_company_id, 'contract', 'company_contract_uploaded',
    format('%s hochgeladen (gilt ab %s)%s', v_row.title, to_char(v_row.valid_from, 'DD.MM.YYYY'),
      case when p_replaces_id is not null then format(', ersetzt %s', v_old.title) else '' end),
    v_row.id
  );
  return v_row;
end;
$$;

-- Angaben korrigieren (nicht die Datei).
create or replace function update_company_contract(
  p_id uuid,
  p_kind text,
  p_title text,
  p_signed_on date,
  p_valid_from date,
  p_valid_until date
)
returns company_contracts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row company_contracts;
begin
  if not can_manage_company_contracts() then
    raise exception 'not_authorized';
  end if;
  update company_contracts
     set kind = p_kind, title = btrim(p_title), signed_on = p_signed_on,
         valid_from = p_valid_from, valid_until = p_valid_until
   where id = p_id
  returning * into v_row;
  if not found then
    raise exception 'contract_not_found';
  end if;
  perform audit_write(v_row.company_id, 'contract', 'company_contract_updated',
    format('Angaben zu %s geändert', v_row.title), v_row.id);
  return v_row;
end;
$$;

-- Ausblenden (mit Grund) bzw. wieder einblenden.
create or replace function set_company_contract_hidden(p_id uuid, p_hidden boolean, p_reason text default null)
returns company_contracts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row company_contracts;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not can_manage_company_contracts() then
    raise exception 'not_authorized';
  end if;
  if p_hidden and v_reason is null then
    raise exception 'reason_required';
  end if;
  update company_contracts
     set hidden_at = case when p_hidden then now() end,
         hidden_by = case when p_hidden then auth.uid() end,
         hidden_reason = case when p_hidden then left(v_reason, 500) end
   where id = p_id
  returning * into v_row;
  if not found then
    raise exception 'contract_not_found';
  end if;
  perform audit_write(v_row.company_id, 'contract',
    case when p_hidden then 'company_contract_hidden' else 'company_contract_unhidden' end,
    case when p_hidden then format('%s ausgeblendet: %s', v_row.title, v_reason)
         else format('%s wieder eingeblendet', v_row.title) end,
    v_row.id);
  return v_row;
end;
$$;

-- Endgültig löschen: nur in den ersten 24 Stunden nach dem Hochladen. Gibt den Dateipfad zurück;
-- die App löscht danach die Datei (Storage-Policy erlaubt das erst, wenn kein Vertrag mehr darauf zeigt).
create or replace function delete_company_contract(p_id uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row company_contracts;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not can_manage_company_contracts() then
    raise exception 'not_authorized';
  end if;
  if v_reason is null then
    raise exception 'reason_required';
  end if;
  select * into v_row from company_contracts where id = p_id for update;
  if not found then
    raise exception 'contract_not_found';
  end if;
  if v_row.uploaded_at < now() - interval '24 hours' then
    raise exception 'delete_window_over';
  end if;
  -- Eine abgelöste Fassung wird wieder aktuell.
  update company_contracts set superseded_by = null where superseded_by = p_id;
  delete from company_contracts where id = p_id;
  perform audit_write(v_row.company_id, 'contract', 'company_contract_deleted',
    format('%s endgültig gelöscht: %s', v_row.title, v_reason), null);
  return v_row.file_path;
end;
$$;

revoke all on function register_company_contract(uuid, text, text, date, date, date, text, text, integer, text, uuid) from public, anon;
revoke all on function update_company_contract(uuid, text, text, date, date, date) from public, anon;
revoke all on function set_company_contract_hidden(uuid, boolean, text) from public, anon;
revoke all on function delete_company_contract(uuid, text) from public, anon;
grant execute on function register_company_contract(uuid, text, text, date, date, date, text, text, integer, text, uuid) to authenticated;
grant execute on function update_company_contract(uuid, text, text, date, date, date) to authenticated;
grant execute on function set_company_contract_hidden(uuid, boolean, text) to authenticated;
grant execute on function delete_company_contract(uuid, text) to authenticated;
