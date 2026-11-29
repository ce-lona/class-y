-- Firmenlogo: Company-Admins (und Plattform-Admins) laden ein Logo hoch, das oben rechts auf den
-- Gutschriften/Stornogutschriften/Tätigkeitsnachweisen erscheint. Die PDFs werden bei jedem
-- Download neu erzeugt, sie zeigen also immer das aktuelle Logo.
--
-- Ablage: privater Storage-Bucket „company-logos“, Pfad „<company_id>/logo-<zeitstempel>.jpg“.
-- Die App rechnet jedes Bild vor dem Upload in ein JPEG (max. 800 × 300 px, weißer Hintergrund)
-- um; der Bucket nimmt deshalb nur image/jpeg bis 512 KB an. Ein neuer Upload bekommt einen neuen
-- Dateinamen (kein Überschreiben, kein Cache-Problem), die alte Datei löscht die App danach.

alter table companies add column logo_path text;

alter table companies
  add constraint companies_logo_path_format check (
    logo_path is null or logo_path ~ ('^' || id::text || '/logo-[0-9]{1,20}\.jpg$')
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('company-logos', 'company-logos', false, 524288, array['image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Company-ID aus dem Objektnamen; null bei jedem anderen Pfad (dann greift keine Policy).
create or replace function company_logo_company_id(p_name text)
returns uuid
language sql
immutable
set search_path = public
as $$
  select case
    when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/logo-[0-9]{1,20}\.jpg$'
      then split_part(p_name, '/', 1)::uuid
  end;
$$;

-- Lesen: alle, die Belege dieser Company sehen oder herunterladen können – Company-Admins,
-- Buchhaltung, Koordinator:innen, Trainer:innen mit (auch früherem) Vertrag oder Beleg dort,
-- Plattform-Admins.
create or replace function can_read_company_logo(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and p_company_id is not null and (
    is_platform_admin()
    or is_company_admin(p_company_id)
    or is_company_bookkeeper(p_company_id)
    or is_company_coordinator(p_company_id)
    or exists (select 1 from contracts where trainer_id = auth.uid() and company_id = p_company_id)
    or exists (select 1 from billing_documents where trainer_id = auth.uid() and company_id = p_company_id)
  );
$$;

-- Schreiben: Company-Admins und Plattform-Admins, nicht während „Als Company-Admin ansehen“.
create or replace function can_manage_company_logo(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and p_company_id is not null
    and (is_company_admin(p_company_id) or is_platform_admin())
    and not is_read_only_view();
$$;

create policy "company-logos: lesen"
  on storage.objects for select to authenticated
  using (bucket_id = 'company-logos' and public.can_read_company_logo(public.company_logo_company_id(name)));

create policy "company-logos: hochladen"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'company-logos' and public.can_manage_company_logo(public.company_logo_company_id(name)));

create policy "company-logos: ändern"
  on storage.objects for update to authenticated
  using (bucket_id = 'company-logos' and public.can_manage_company_logo(public.company_logo_company_id(name)))
  with check (bucket_id = 'company-logos' and public.can_manage_company_logo(public.company_logo_company_id(name)));

create policy "company-logos: löschen"
  on storage.objects for delete to authenticated
  using (bucket_id = 'company-logos' and public.can_manage_company_logo(public.company_logo_company_id(name)));

-- Logo-Pfad für einen Beleg: gleiche Berechtigung wie get_billing_document (Trainer:innen dürfen
-- companies nicht direkt lesen).
create or replace function get_billing_document_logo_path(target_document_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if billing_document_access(target_document_id) not in ('full', 'owner', 'read') then
    raise exception 'not_authorized';
  end if;
  return (
    select c.logo_path
    from billing_documents d
    join companies c on c.id = d.company_id
    where d.id = target_document_id
  );
end;
$$;

revoke all on function company_logo_company_id(text) from public, anon;
revoke all on function can_read_company_logo(uuid) from public, anon;
revoke all on function can_manage_company_logo(uuid) from public, anon;
revoke all on function get_billing_document_logo_path(uuid) from public, anon;
grant execute on function company_logo_company_id(text) to authenticated;
grant execute on function can_read_company_logo(uuid) to authenticated;
grant execute on function can_manage_company_logo(uuid) to authenticated;
grant execute on function get_billing_document_logo_path(uuid) to authenticated;

notify pgrst, 'reload schema';
