-- Rollen von Personen im Team ändern (2026-11-29)
--
--   * change_team_member_role: Company-Admins (und Plattform-Admins) ändern die Rolle einer
--     Person ihrer Company zwischen Company-Admin, Kurskoordination (intern `coordinator`,
--     Tabelle studio_coordinators) und Buchhaltung, oder geben einer Person der Company
--     (z. B. Trainer:in mit Vertrag) eine dieser Rollen zusätzlich. Trainer:in ist keine Rolle,
--     die man hier setzt: sie entsteht über ein Vertragsangebot und bleibt beim Rollenwechsel
--     unberührt.
--   * Regeln:
--       - Nur Company-Admins der Company bzw. Plattform-Admins. Kurskoordination und
--         Buchhaltung ändern keine Rollen. Company-Admin ist die höchste Rolle in einer Company,
--         daher vergibt ein Company-Admin nie mehr als die eigene Rolle.
--       - Niemand gibt sich selbst eine Rolle (keine Selbst-Eskalation); herabstufen darf man
--         sich selbst, aber
--       - der letzte Company-Admin einer Company kann nicht herabgestuft werden.
--       - Kurskoordination braucht mindestens ein Studio der Company. Ohne Angabe und bei genau
--         einem Studio wird dieses Studio genommen.
--   * Es wird keine E-Mail verschickt: die Person hat bereits ein Konto, die Funktion ändert nur
--     die Rollen-Tabellen. Verlauf: company_admins/studio_coordinators über audit_row,
--     Buchhaltung über audit_write.
--   * audit_row: „Studio-Admin“ heißt in der Oberfläche jetzt „Kurskoordination“, auch in den
--     Texten des Verlaufs (neue Einträge).

-- ─────────────────────────────────────────────────────────────────
-- 1. ROLLE ÄNDERN
-- ─────────────────────────────────────────────────────────────────

create or replace function change_team_member_role(
  target_company_id uuid,
  target_user_id uuid,
  p_from_role text,
  p_to_role text,
  p_studio_ids uuid[] default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_platform boolean := is_platform_admin();
  v_studio_ids uuid[] := p_studio_ids;
  v_sid uuid;
  v_studio_count int;
begin
  if not (v_is_platform or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  if p_to_role is null or p_to_role not in ('company_admin', 'coordinator', 'bookkeeper')
     or (p_from_role is not null and p_from_role not in ('company_admin', 'coordinator', 'bookkeeper')) then
    raise exception 'invalid_role';
  end if;
  if p_from_role = p_to_role then
    raise exception 'invalid_role';
  end if;

  -- Keine Selbst-Eskalation: sich selbst nur herabstufen (Company-Admin → andere Rolle).
  if target_user_id = auth.uid() and not v_is_platform
     and coalesce(p_from_role, '') <> 'company_admin' then
    raise exception 'cannot_change_own_role';
  end if;

  -- Person muss die bisherige Rolle haben bzw. (ohne bisherige Rolle) zur Company gehören.
  if p_from_role = 'company_admin' and not exists (
       select 1 from company_admins where company_id = target_company_id and user_id = target_user_id) then
    raise exception 'role_not_found';
  elsif p_from_role = 'coordinator' and not exists (
       select 1 from studio_coordinators sc join studios s on s.id = sc.studio_id
       where s.company_id = target_company_id and sc.user_id = target_user_id) then
    raise exception 'role_not_found';
  elsif p_from_role = 'bookkeeper' and not exists (
       select 1 from company_bookkeepers where company_id = target_company_id and user_id = target_user_id) then
    raise exception 'role_not_found';
  elsif p_from_role is null and not (
       exists (select 1 from company_admins where company_id = target_company_id and user_id = target_user_id)
       or exists (select 1 from studio_coordinators sc join studios s on s.id = sc.studio_id
                  where s.company_id = target_company_id and sc.user_id = target_user_id)
       or exists (select 1 from company_bookkeepers where company_id = target_company_id and user_id = target_user_id)
       or exists (select 1 from contracts where company_id = target_company_id and trainer_id = target_user_id)) then
    raise exception 'not_a_member';
  end if;

  -- Neue Rolle darf die Person noch nicht haben.
  if (p_to_role = 'company_admin' and exists (
        select 1 from company_admins where company_id = target_company_id and user_id = target_user_id))
     or (p_to_role = 'coordinator' and exists (
        select 1 from studio_coordinators sc join studios s on s.id = sc.studio_id
        where s.company_id = target_company_id and sc.user_id = target_user_id))
     or (p_to_role = 'bookkeeper' and exists (
        select 1 from company_bookkeepers where company_id = target_company_id and user_id = target_user_id)) then
    raise exception 'already_has_role';
  end if;

  -- Der letzte Company-Admin bleibt.
  if p_from_role = 'company_admin' and (
       select count(*) from company_admins where company_id = target_company_id) <= 1 then
    raise exception 'last_company_admin';
  end if;

  -- Studios für die Kurskoordination prüfen (bei genau einem Studio automatisch).
  if p_to_role = 'coordinator' then
    if v_studio_ids is null or coalesce(array_length(v_studio_ids, 1), 0) = 0 then
      select count(*) into v_studio_count from studios where company_id = target_company_id;
      if v_studio_count = 1 then
        select array_agg(id) into v_studio_ids from studios where company_id = target_company_id;
      else
        raise exception 'studios_required';
      end if;
    end if;
    foreach v_sid in array v_studio_ids loop
      if not exists (select 1 from studios where id = v_sid and company_id = target_company_id) then
        raise exception 'studio_company_mismatch';
      end if;
    end loop;
  end if;

  -- Bisherige Rolle entfernen.
  if p_from_role = 'company_admin' then
    delete from company_admins where company_id = target_company_id and user_id = target_user_id;
  elsif p_from_role = 'coordinator' then
    delete from studio_coordinators sc
    using studios s
    where sc.studio_id = s.id and s.company_id = target_company_id and sc.user_id = target_user_id;
  elsif p_from_role = 'bookkeeper' then
    delete from company_bookkeepers where company_id = target_company_id and user_id = target_user_id;
    perform audit_write(target_company_id, 'team', 'delete',
      audit_person_label(target_user_id) || ' als Buchhaltung entfernt', target_user_id);
  end if;

  -- Neue Rolle eintragen.
  if p_to_role = 'company_admin' then
    insert into company_admins (user_id, company_id) values (target_user_id, target_company_id);
  elsif p_to_role = 'coordinator' then
    insert into studio_coordinators (user_id, studio_id)
    select target_user_id, unnest(v_studio_ids)
    on conflict do nothing;
  else
    insert into company_bookkeepers (user_id, company_id, created_by)
    values (target_user_id, target_company_id, auth.uid());
    perform audit_write(target_company_id, 'team', 'insert',
      audit_person_label(target_user_id) || ' als Buchhaltung hinzugefügt', target_user_id);
  end if;
end;
$$;

revoke execute on function change_team_member_role(uuid, uuid, text, text, uuid[]) from public, anon;
grant execute on function change_team_member_role(uuid, uuid, text, text, uuid[]) to authenticated;

-- ─────────────────────────────────────────────────────────────────
-- 2. VERLAUF: „Kurskoordination“ statt „Studio-Admin“
-- ─────────────────────────────────────────────────────────────────

-- Neueste Definition aus 20261129110000_audit_log.sql, nur die Texte geändert.
create or replace function audit_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_company uuid;
  v_studio text;
  v_summary text;
  v_area text;
  v_entity uuid;
  v_action text := lower(tg_op);
begin
  r := case when tg_op = 'DELETE' then old else new end;

  case tg_table_name
    when 'contracts' then
      v_entity := r.id;
      v_area := 'contract';
      v_company := r.company_id;
      v_summary := case
        when tg_op = 'INSERT' then
          'Vertragsangebot an ' || audit_person_label(r.trainer_id)
          || case when r.approval_status = 'pending_approval' then ' erstellt (wartet auf Bestätigung)' else ' erstellt' end
        when tg_op = 'UPDATE' and old.approval_status = 'pending_approval' and new.approval_status = 'approved' then
          'Vertragsangebot an ' || audit_person_label(r.trainer_id) || ' bestätigt'
        when tg_op = 'UPDATE' and old.status is distinct from new.status then
          'Vertrag von ' || audit_person_label(r.trainer_id) || ': Status ' || old.status || ' → ' || new.status
        when tg_op = 'DELETE' then 'Vertragsangebot an ' || audit_person_label(r.trainer_id) || ' gelöscht'
        else null
      end;
    when 'course_plans' then
      v_entity := r.id;
      v_area := 'plan';
      select s.company_id, s.name into v_company, v_studio from studios s where s.id = r.studio_id;
      v_summary := case
        when tg_op = 'INSERT' then 'Kursplan ' || v_studio || ' veröffentlicht, gilt ab ' || to_char(r.valid_from, 'DD.MM.YYYY')
        when tg_op = 'UPDATE' and old.status = 'active' and new.status = 'archived' then 'Kursplan ' || v_studio || ' archiviert'
        else null
      end;
    when 'course_types' then
      v_entity := r.id;
      v_area := 'course_type';
      v_company := r.company_id;
      v_summary := case
        when tg_op = 'INSERT' then 'Kurstyp „' || r.name || '“ angelegt'
          || case when r.approval_status = 'pending_approval' then ' (Vorschlag)' else '' end
        when tg_op = 'DELETE' then 'Kurstyp „' || r.name || '“ gelöscht'
        when old.approval_status = 'pending_approval' and new.approval_status = 'approved' then 'Kurstyp „' || r.name || '“ bestätigt'
        when old.name is distinct from new.name or old.default_duration_min is distinct from new.default_duration_min then
          'Kurstyp „' || old.name || '“ geändert'
        else null
      end;
    when 'studio_admin_permissions' then
      v_area := 'permissions';
      v_company := r.company_id;
      v_summary := case when tg_op = 'DELETE' then null else
        'Rechte der Kurskoordination: Kurstypen ' || r.course_types || ', Verträge ' || r.contracts || ', Abrechnung ' || r.billing end;
    when 'company_admins' then
      v_area := 'team';
      v_company := r.company_id;
      v_summary := audit_person_label(r.user_id)
        || case when tg_op = 'INSERT' then ' als Admin hinzugefügt' when tg_op = 'DELETE' then ' als Admin entfernt' else null end;
    when 'studio_coordinators' then
      v_area := 'team';
      select s.company_id, s.name into v_company, v_studio from studios s where s.id = r.studio_id;
      v_summary := audit_person_label(r.user_id)
        || case when tg_op = 'INSERT' then ' als Kurskoordination für ' || v_studio || ' eingetragen'
                when tg_op = 'DELETE' then ' als Kurskoordination für ' || v_studio || ' entfernt' else null end;
    when 'studios' then
      v_entity := r.id;
      v_area := 'studio';
      v_company := r.company_id;
      v_summary := case
        when tg_op = 'INSERT' then 'Studio „' || r.name || '“ angelegt'
        when tg_op = 'DELETE' then 'Studio „' || r.name || '“ gelöscht'
        else 'Studio „' || r.name || '“ geändert'
      end;
    when 'company_billing_settings' then
      v_area := 'billing';
      v_company := r.company_id;
      v_summary := case when tg_op = 'DELETE' then null else 'Abrechnungs-Einstellungen geändert' end;
    when 'billing_documents' then
      v_entity := r.id;
      v_area := 'billing';
      v_company := r.company_id;
      v_summary := case when tg_op = 'INSERT' then
        case r.kind when 'credit_note' then 'Gutschrift ' when 'cancellation' then 'Stornogutschrift ' else 'Tätigkeitsnachweis ' end
        || coalesce(r.number, '') || ' für ' || audit_person_label(r.trainer_id) || ' erstellt'
        else null end;
    else
      return null;
  end case;

  if v_summary is not null then
    perform audit_write(v_company, v_area, v_action, v_summary, v_entity);
  end if;
  return null;
end;
$$;

revoke execute on function audit_row() from public, anon, authenticated;
