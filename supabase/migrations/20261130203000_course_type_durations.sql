-- Mehrere Zeitformate je Kurstyp (z. B. 45 und 60 Min.). default_duration_min bleibt der
-- Standard und ist immer in durations enthalten. Beim Anlegen im Kursplan und bei „Kurs
-- eintragen“ wählt man eins der Formate, die Endzeit ergibt sich daraus.

alter table course_types
  add column durations integer[] not null default '{}';

alter table course_types
  add constraint course_types_durations_positive check (0 < all (durations));

-- Hält durations sortiert, ohne Doppelte und immer mit dem Standard. So bleiben auch ältere
-- Schreibwege korrekt, die nur default_duration_min setzen.
create or replace function course_types_normalize_durations()
returns trigger language plpgsql set search_path = public as $$
begin
  new.durations := array(
    select distinct d
    from unnest(coalesce(new.durations, '{}') || new.default_duration_min) d
    where d is not null and d > 0
    order by d
  );
  return new;
end;
$$;

revoke all on function course_types_normalize_durations() from public, anon, authenticated;

create trigger course_types_normalize_durations
  before insert or update of durations, default_duration_min on course_types
  for each row execute function course_types_normalize_durations();

update course_types set durations = array[default_duration_min];

-- Studio-Admins (Kurskoordination): Formate mitgeben. Ersetzt die Fassung ohne p_durations
-- aus 20261128150000_studio_admin_permissions.sql; sonst unverändert.
drop function if exists studio_admin_save_course_type(uuid, uuid, text, integer, uuid[]);

create function studio_admin_save_course_type(
  target_company_id uuid,
  p_course_type_id uuid,
  p_name text,
  p_default_duration_min integer,
  p_studio_ids uuid[],
  p_durations integer[] default null
)
returns table (id uuid, approval_status text, pending boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_permission text;
  v_ct course_types%rowtype;
  v_current_studios uuid[];
  v_id uuid;
  v_sid uuid;
  v_durations integer[] := coalesce(p_durations, '{}');
begin
  if not is_company_coordinator(target_company_id) then
    raise exception 'not_authorized';
  end if;

  v_permission := studio_admin_permission(target_company_id, 'course_types');
  if v_permission = 'denied' then
    raise exception 'not_authorized';
  end if;

  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'name_required';
  end if;
  if p_default_duration_min is null or p_default_duration_min <= 0 then
    raise exception 'invalid_duration';
  end if;
  if exists (select 1 from unnest(v_durations) d where d is null or d <= 0) then
    raise exception 'invalid_duration';
  end if;

  if not studio_admin_owns_studios(p_studio_ids) then
    raise exception 'course_type_studios_not_managed';
  end if;
  foreach v_sid in array p_studio_ids loop
    if not exists (select 1 from studios where studios.id = v_sid and company_id = target_company_id) then
      raise exception 'course_type_studio_company_mismatch';
    end if;
  end loop;

  if p_course_type_id is not null then
    select * into v_ct from course_types where course_types.id = p_course_type_id for update;
    if not found or v_ct.company_id <> target_company_id then
      raise exception 'course_type_not_found';
    end if;
    select array_agg(studio_id) into v_current_studios
    from course_type_studios where course_type_id = p_course_type_id;
    if not studio_admin_owns_studios(v_current_studios) then
      raise exception 'course_type_studios_not_managed';
    end if;
    -- Ohne Angabe bleiben die bisherigen Formate erhalten.
    if p_durations is null then
      v_durations := v_ct.durations;
    end if;
  end if;

  -- Direkt speichern: Recht „darf“ oder ein eigener, noch unbestätigter Vorschlag.
  if v_permission = 'allowed' or (p_course_type_id is not null and v_ct.approval_status = 'pending_approval') then
    if p_course_type_id is null then
      insert into course_types (company_id, name, default_duration_min, durations)
      values (target_company_id, trim(p_name), p_default_duration_min, v_durations)
      returning course_types.id into v_id;
    else
      v_id := p_course_type_id;
      update course_types
      set name = trim(p_name),
          default_duration_min = p_default_duration_min,
          durations = v_durations,
          pending_change = null,
          requested_by = case when course_types.approval_status = 'pending_approval' then auth.uid() else null end,
          requested_at = case when course_types.approval_status = 'pending_approval' then now() else null end
      where course_types.id = v_id;
    end if;

    delete from course_type_studios where course_type_id = v_id;
    insert into course_type_studios (course_type_id, studio_id)
    select v_id, sid from unnest(p_studio_ids) sid on conflict do nothing;

    return query select v_id, ct.approval_status, ct.approval_status <> 'approved'
                 from course_types ct where ct.id = v_id;
    return;
  end if;

  -- Recht „mit Bestätigung“
  if p_course_type_id is null then
    insert into course_types (company_id, name, default_duration_min, durations, approval_status, requested_by, requested_at)
    values (target_company_id, trim(p_name), p_default_duration_min, v_durations, 'pending_approval', auth.uid(), now())
    returning course_types.id into v_id;

    insert into course_type_studios (course_type_id, studio_id)
    select v_id, sid from unnest(p_studio_ids) sid on conflict do nothing;

    return query select v_id, 'pending_approval'::text, true;
    return;
  end if;

  update course_types
  set pending_change = jsonb_build_object(
        'name', trim(p_name),
        'default_duration_min', p_default_duration_min,
        'durations', to_jsonb(v_durations),
        'studio_ids', to_jsonb(p_studio_ids)
      ),
      requested_by = auth.uid(),
      requested_at = now()
  where course_types.id = p_course_type_id;

  return query select p_course_type_id, 'approved'::text, true;
end;
$$;

revoke all on function studio_admin_save_course_type(uuid, uuid, text, integer, uuid[], integer[]) from public, anon;
grant execute on function studio_admin_save_course_type(uuid, uuid, text, integer, uuid[], integer[]) to authenticated;

-- Bestätigung durch den Company-Admin übernimmt auch die Formate. Neueste Fassung aus
-- 20261128150000_studio_admin_permissions.sql; neu ist nur durations.
create or replace function review_course_type(p_course_type_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ct course_types%rowtype;
  v_studios uuid[];
begin
  select * into v_ct from course_types where id = p_course_type_id for update;
  if not found then
    raise exception 'course_type_not_found';
  end if;

  if not (is_platform_admin() or is_company_admin(v_ct.company_id)) then
    raise exception 'not_authorized';
  end if;

  if v_ct.approval_status = 'pending_approval' then
    if p_approve then
      update course_types
      set approval_status = 'approved', requested_by = null, requested_at = null, pending_change = null
      where id = p_course_type_id;
    else
      delete from course_types where id = p_course_type_id;
    end if;
    return;
  end if;

  if v_ct.pending_change is null then
    raise exception 'course_type_not_awaiting_approval';
  end if;

  if not p_approve then
    update course_types
    set pending_change = null, requested_by = null, requested_at = null
    where id = p_course_type_id;
    return;
  end if;

  if coalesce((v_ct.pending_change ->> 'delete')::boolean, false) then
    delete from course_types where id = p_course_type_id;
    return;
  end if;

  update course_types
  set name = v_ct.pending_change ->> 'name',
      default_duration_min = (v_ct.pending_change ->> 'default_duration_min')::integer,
      durations = case
        when v_ct.pending_change ? 'durations'
          then array(select value::integer from jsonb_array_elements_text(v_ct.pending_change -> 'durations'))
        else course_types.durations
      end,
      pending_change = null, requested_by = null, requested_at = null
  where id = p_course_type_id;

  select array_agg(value::uuid) into v_studios
  from jsonb_array_elements_text(v_ct.pending_change -> 'studio_ids');

  delete from course_type_studios where course_type_id = p_course_type_id;
  if v_studios is not null then
    insert into course_type_studios (course_type_id, studio_id)
    select p_course_type_id, sid from unnest(v_studios) sid on conflict do nothing;
  end if;
end;
$$;
