-- Phase 3: Versionierte Rechtstexte (AGB-/AVV-Updates, Zusätze & Nachträge) mit
-- verbindlicher Klick-Annahme durch Firmen-Admins und revisionssicherer Protokollierung.
--
-- Prinzip:
--   - Plattform-Admins veröffentlichen eine Dokumentversion als unveränderlichen Markdown-Snapshot
--     (global für alle Firmen oder gezielt für eine einzelne Company als Nachtrag) inkl. SHA-256-Hash.
--   - Firmen-Admins sehen offene Dokumente/Updates und nehmen sie per Button verbindlich an.
--   - Zustimmungen speichern unveränderlich Dokument-Version, SHA-256-Hash, Zustimmungstext,
--     User-ID, Name, E-Mail und Zeitstempel (zusätzlich Eintrag im audit_log).
--   - Trigger sperren nachträgliche Änderungen/Löschungen an Snapshots und Zustimmungen.
--   - Nur Firmen-Admins und Plattform-Admins haben Zugriff (nicht Trainer:innen, Koordination, Buchhaltung).

-- ─────────────────────────────────────────────────────────────────
-- 1. TABELLEN
-- ─────────────────────────────────────────────────────────────────
create table legal_document_versions (
  id                  uuid primary key default gen_random_uuid(),
  doc_type            text not null check (doc_type in ('agb', 'avv', 'addendum')),
  company_id          uuid references companies(id) on delete cascade,
  version             text not null check (length(btrim(version)) between 1 and 40),
  title               text not null check (length(btrim(title)) between 1 and 160),
  summary             text not null default '' check (length(summary) <= 2000),
  content_md          text not null check (length(btrim(content_md)) >= 1),
  content_sha256      text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  announced_at        timestamptz not null default now(),
  effective_from      date not null,
  requires_acceptance boolean not null default true,
  superseded_at       timestamptz,
  published_by        uuid references profiles(id) on delete set null,
  published_at        timestamptz not null default now()
);

create unique index legal_document_versions_scope_version_idx
  on legal_document_versions (
    doc_type,
    coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
    lower(btrim(version))
  );

create index legal_document_versions_active_idx
  on legal_document_versions (company_id, doc_type, published_at desc)
  where superseded_at is null;

alter table legal_document_versions enable row level security;

-- Lese-Prüfung für die RLS-Policies. effective_user_id() und acts_as_platform_admin() sind bewusst
-- nicht direkt für authenticated ausführbar (Migrationen 20261201010000/20261201113000); Policies
-- rufen sie deshalb nur über diese security-definer-Funktion auf.
-- p_company_id null = globales Dokument (AGB/AVV): lesbar für Plattform-Admins und alle Firmen-Admins.
create or replace function can_read_legal_documents(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select acts_as_platform_admin()
    or (p_company_id is not null and is_company_admin(p_company_id))
    or (p_company_id is null and exists (
      select 1 from company_admins ca where ca.user_id = effective_user_id()
    ));
$$;

revoke all on function can_read_legal_documents(uuid) from public, anon;
grant execute on function can_read_legal_documents(uuid) to authenticated;

create policy "legal_document_versions: plattform und firmen-admins lesen"
  on legal_document_versions for select
  using (can_read_legal_documents(company_id));

grant select on legal_document_versions to authenticated;

create table company_legal_acceptances (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references companies(id) on delete cascade,
  document_version_id uuid not null references legal_document_versions(id) on delete restrict,
  accepted_by         uuid references profiles(id) on delete set null,
  signer_name         text not null check (length(btrim(signer_name)) between 1 and 160),
  signer_email        text not null check (length(btrim(signer_email)) between 1 and 320),
  consent_text        text not null check (length(btrim(consent_text)) >= 1),
  document_sha256     text not null check (document_sha256 ~ '^[0-9a-f]{64}$'),
  accepted_at         timestamptz not null default now(),
  unique (company_id, document_version_id)
);

create index company_legal_acceptances_company_idx
  on company_legal_acceptances (company_id, accepted_at desc);

create index company_legal_acceptances_version_idx
  on company_legal_acceptances (document_version_id, accepted_at desc);

alter table company_legal_acceptances enable row level security;

create policy "company_legal_acceptances: plattform und firmen-admins lesen"
  on company_legal_acceptances for select
  using (can_read_legal_documents(company_id));

grant select on company_legal_acceptances to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 2. REVISIONSSICHERHEIT & LESEANSICHT-SPERRE (TRIGGER)
-- ─────────────────────────────────────────────────────────────────
create or replace function legal_document_versions_immutable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    -- Nur Kaskade beim Löschen einer Company für firmenspezifische Nachträge erlauben.
    if old.company_id is not null and not exists (select 1 from companies where id = old.company_id) then
      return old;
    end if;
    raise exception 'legal_document_immutable';
  end if;

  -- UPDATE erlaubt nur: superseded_at einmalig setzen oder published_by auf null (Profil-Löschung).
  if new.id is distinct from old.id
     or new.doc_type is distinct from old.doc_type
     or new.company_id is distinct from old.company_id
     or new.version is distinct from old.version
     or new.title is distinct from old.title
     or new.summary is distinct from old.summary
     or new.content_md is distinct from old.content_md
     or new.content_sha256 is distinct from old.content_sha256
     or new.announced_at is distinct from old.announced_at
     or new.effective_from is distinct from old.effective_from
     or new.requires_acceptance is distinct from old.requires_acceptance
     or new.published_at is distinct from old.published_at
     or (new.published_by is distinct from old.published_by and new.published_by is not null)
     or (new.superseded_at is distinct from old.superseded_at and old.superseded_at is not null) then
    raise exception 'legal_document_immutable';
  end if;
  return new;
end;
$$;

revoke all on function legal_document_versions_immutable() from public, anon, authenticated;

create trigger legal_document_versions_immutable_trg
  before update or delete on legal_document_versions
  for each row execute function legal_document_versions_immutable();

create trigger legal_document_versions_ro_trg
  before insert or update or delete on legal_document_versions
  for each row execute function guard_read_only_view();

create or replace function company_legal_acceptances_immutable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    -- Nur Kaskade beim DSGVO-Löschen der gesamten Company erlauben.
    if not exists (select 1 from companies where id = old.company_id) then
      return old;
    end if;
    raise exception 'legal_acceptance_immutable';
  end if;

  -- UPDATE erlaubt ausschließlich das Nullsetzen von accepted_by bei Konto-Löschung (ON DELETE SET NULL).
  if new.id is distinct from old.id
     or new.company_id is distinct from old.company_id
     or new.document_version_id is distinct from old.document_version_id
     or new.signer_name is distinct from old.signer_name
     or new.signer_email is distinct from old.signer_email
     or new.consent_text is distinct from old.consent_text
     or new.document_sha256 is distinct from old.document_sha256
     or new.accepted_at is distinct from old.accepted_at
     or new.accepted_by is not null then
    raise exception 'legal_acceptance_immutable';
  end if;
  return new;
end;
$$;

revoke all on function company_legal_acceptances_immutable() from public, anon, authenticated;

create trigger company_legal_acceptances_immutable_trg
  before update or delete on company_legal_acceptances
  for each row execute function company_legal_acceptances_immutable();

create trigger company_legal_acceptances_ro_trg
  before insert or update or delete on company_legal_acceptances
  for each row execute function guard_read_only_view();

-- ─────────────────────────────────────────────────────────────────
-- 3. RPCs
-- ─────────────────────────────────────────────────────────────────
create or replace function publish_legal_document_version(
  p_doc_type text,
  p_version text,
  p_title text,
  p_summary text,
  p_content_md text,
  p_effective_from date,
  p_company_id uuid default null,
  p_requires_acceptance boolean default true
)
returns legal_document_versions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_version text := btrim(coalesce(p_version, ''));
  v_title text := btrim(coalesce(p_title, ''));
  v_summary text := btrim(coalesce(p_summary, ''));
  v_content text := btrim(coalesce(p_content_md, ''));
  v_sha256 text;
  v_row legal_document_versions;
begin
  if not is_platform_admin() or effective_user_id() is distinct from auth.uid() then
    raise exception 'not_authorized';
  end if;
  if p_doc_type not in ('agb', 'avv', 'addendum') then
    raise exception 'invalid_doc_type';
  end if;
  if v_version = '' or length(v_version) > 40 then
    raise exception 'version_required';
  end if;
  if v_title = '' or length(v_title) > 160 then
    raise exception 'title_required';
  end if;
  if v_content = '' then
    raise exception 'content_required';
  end if;
  if p_effective_from is null then
    raise exception 'effective_from_required';
  end if;
  if p_company_id is not null and not exists (select 1 from companies where id = p_company_id) then
    raise exception 'company_not_found';
  end if;

  -- Bei globalen/firmenbezogenen AGB- oder AVV-Updates löst die neue Version die bisher aktive ab.
  -- Nachträge (addendum) können parallel bestehen.
  if p_doc_type in ('agb', 'avv') then
    update legal_document_versions
    set superseded_at = now()
    where doc_type = p_doc_type
      and company_id is not distinct from p_company_id
      and superseded_at is null;
  end if;

  v_sha256 := encode(sha256(convert_to(v_content, 'UTF8')), 'hex');

  insert into legal_document_versions (
    doc_type, company_id, version, title, summary, content_md, content_sha256,
    effective_from, requires_acceptance, published_by
  ) values (
    p_doc_type, p_company_id, v_version, v_title, v_summary, v_content, v_sha256,
    p_effective_from, coalesce(p_requires_acceptance, true), auth.uid()
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function publish_legal_document_version(text, text, text, text, text, date, uuid, boolean) from public, anon;
grant execute on function publish_legal_document_version(text, text, text, text, text, date, uuid, boolean) to authenticated;

create or replace function accept_legal_document_version(
  p_company_id uuid,
  p_document_version_id uuid,
  p_consent_text text
)
returns company_legal_acceptances
language plpgsql
security definer
set search_path = public
as $$
declare
  v_doc legal_document_versions;
  v_consent text := btrim(coalesce(p_consent_text, ''));
  v_name text;
  v_email text;
  v_row company_legal_acceptances;
begin
  if not is_company_admin(p_company_id) or effective_user_id() is distinct from auth.uid() then
    raise exception 'not_authorized';
  end if;
  if v_consent = '' then
    raise exception 'consent_required';
  end if;

  select * into v_doc
  from legal_document_versions
  where id = p_document_version_id;

  if not found then
    raise exception 'document_not_found';
  end if;
  if v_doc.company_id is not null and v_doc.company_id <> p_company_id then
    raise exception 'not_authorized';
  end if;
  if v_doc.superseded_at is not null then
    raise exception 'document_superseded';
  end if;
  if exists (
    select 1 from company_legal_acceptances
    where company_id = p_company_id and document_version_id = p_document_version_id
  ) then
    raise exception 'already_accepted';
  end if;

  select
    coalesce(nullif(btrim(p.full_name), ''), u.email::text, 'Firmen-Admin'),
    coalesce(u.email::text, '')
  into v_name, v_email
  from auth.users u
  left join profiles p on p.id = u.id
  where u.id = auth.uid();

  if v_email = '' then
    raise exception 'signer_email_missing';
  end if;

  insert into company_legal_acceptances (
    company_id, document_version_id, accepted_by, signer_name, signer_email,
    consent_text, document_sha256
  ) values (
    p_company_id, v_doc.id, auth.uid(), v_name, v_email,
    v_consent, v_doc.content_sha256
  )
  returning * into v_row;

  perform audit_write(
    p_company_id,
    'contract',
    'legal_document_accepted',
    format('%s (Version %s) verbindlich angenommen von %s', v_doc.title, v_doc.version, v_name),
    v_doc.id
  );

  return v_row;
end;
$$;

revoke all on function accept_legal_document_version(uuid, uuid, text) from public, anon;
grant execute on function accept_legal_document_version(uuid, uuid, text) to authenticated;

-- Alle für eine Company relevanten Dokumentversionen (aktive + historisch angenommene) inkl. Status.
create or replace function get_company_legal_documents(p_company_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (acts_as_platform_admin() or is_company_admin(p_company_id)) then
    raise exception 'not_authorized';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', v.id,
        'doc_type', v.doc_type,
        'company_id', v.company_id,
        'version', v.version,
        'title', v.title,
        'summary', v.summary,
        'content_md', v.content_md,
        'content_sha256', v.content_sha256,
        'announced_at', v.announced_at,
        'effective_from', v.effective_from,
        'requires_acceptance', v.requires_acceptance,
        'superseded_at', v.superseded_at,
        'published_at', v.published_at,
        'acceptance', case when a.id is not null then jsonb_build_object(
          'id', a.id,
          'signer_name', a.signer_name,
          'signer_email', a.signer_email,
          'consent_text', a.consent_text,
          'document_sha256', a.document_sha256,
          'accepted_at', a.accepted_at
        ) else null end
      )
      order by
        (v.superseded_at is null and v.requires_acceptance and a.id is null) desc,
        v.superseded_at is not null asc,
        v.published_at desc
    )
    from legal_document_versions v
    left join company_legal_acceptances a
      on a.document_version_id = v.id and a.company_id = p_company_id
    where (v.company_id is null or v.company_id = p_company_id)
      and (v.superseded_at is null or a.id is not null)
  ), '[]'::jsonb);
end;
$$;

revoke all on function get_company_legal_documents(uuid) from public, anon;
grant execute on function get_company_legal_documents(uuid) to authenticated;

-- Plattform-Übersicht: alle veröffentlichten Versionen inkl. Annahme-Status je Company.
create or replace function get_platform_legal_documents()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_total_companies integer;
begin
  if not acts_as_platform_admin() then
    raise exception 'not_authorized';
  end if;

  select count(*)::integer into v_total_companies from companies;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', v.id,
        'doc_type', v.doc_type,
        'company_id', v.company_id,
        'company_name', c.name,
        'version', v.version,
        'title', v.title,
        'summary', v.summary,
        'content_md', v.content_md,
        'content_sha256', v.content_sha256,
        'announced_at', v.announced_at,
        'effective_from', v.effective_from,
        'requires_acceptance', v.requires_acceptance,
        'superseded_at', v.superseded_at,
        'published_at', v.published_at,
        'target_companies', case when v.company_id is not null then 1 else v_total_companies end,
        'accepted_count', coalesce(acc.cnt, 0),
        'acceptances', coalesce(acc.items, '[]'::jsonb)
      )
      order by v.superseded_at is not null asc, v.published_at desc
    )
    from legal_document_versions v
    left join companies c on c.id = v.company_id
    left join lateral (
      select
        count(*)::integer as cnt,
        jsonb_agg(
          jsonb_build_object(
            'company_id', a.company_id,
            'company_name', ac.name,
            'signer_name', a.signer_name,
            'signer_email', a.signer_email,
            'document_sha256', a.document_sha256,
            'accepted_at', a.accepted_at
          )
          order by a.accepted_at desc
        ) as items
      from company_legal_acceptances a
      join companies ac on ac.id = a.company_id
      where a.document_version_id = v.id
    ) acc on true
  ), '[]'::jsonb);
end;
$$;

revoke all on function get_platform_legal_documents() from public, anon;
grant execute on function get_platform_legal_documents() to authenticated;
