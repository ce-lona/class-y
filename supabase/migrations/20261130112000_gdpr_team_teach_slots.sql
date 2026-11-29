-- DSGVO und Team Teach im Kursplan: Wer als zweite Trainer:in (team_teach_trainer_id) in einem
-- Kursplan-Slot steht, wird überall wie die erste Trainer:in behandelt:
--   * export_user_data: Slots erscheinen auch bei der zweiten Person, mit Rolle
--     ('trainer' bzw. 'team_teach').
--   * gdpr_user_company_ids / gdpr_user_has_retained_records: Slot verknüpft auch die zweite
--     Person mit der Company bzw. zählt als aufzubewahrender Datensatz.
--   * export_company_data / gdpr_purge_company: zweite Personen gehören zu den Personen der Company.
--   * get_company_people / admin_delete_user: Wer als zweite Person in einem aktiven Plan steht,
--     ist „im aktiven Kursplan“ und kann nicht gelöscht werden (vorher wäre sie per
--     on delete set null still aus dem Slot verschwunden).
-- Alle Funktionen behalten Signatur und Rückgabetyp (create or replace, Rechte bleiben).

create or replace function export_user_data(target_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_all boolean := is_platform_admin();
  v_scope uuid[];
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authorized';
  end if;

  if not exists (select 1 from profiles where id = target_user_id) then
    raise exception 'user_not_found';
  end if;

  if not v_all then
    select array_agg(c) into v_scope
    from gdpr_user_company_ids(target_user_id) c
    where is_company_admin(c);

    if v_scope is null then
      raise exception 'not_authorized';
    end if;
  end if;

  select jsonb_build_object(
    'meta', jsonb_build_object(
      'type', 'user',
      'exported_at', now(),
      'exported_by', auth.uid(),
      'scope', case when v_all then 'all' else 'company' end,
      'company_ids', to_jsonb(v_scope)
    ),
    'account', (
      select jsonb_build_object(
        'id', p.id,
        'email', u.email,
        'account_created_at', u.created_at,
        'last_sign_in_at', u.last_sign_in_at,
        'deleted_at', p.deleted_at
      )
      from profiles p left join auth.users u on u.id = p.id
      where p.id = target_user_id
    ),
    'profile', (select to_jsonb(p) from profiles p where p.id = target_user_id),
    'company_admin_memberships', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'company_id', ca.company_id, 'company_name', co.name, 'created_at', ca.created_at
      ) order by ca.created_at), '[]'::jsonb)
      from company_admins ca join companies co on co.id = ca.company_id
      where ca.user_id = target_user_id
        and (v_all or ca.company_id = any(v_scope))
    ),
    'coordinator_memberships', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'company_id', s.company_id, 'studio_id', s.id, 'studio_name', s.name, 'created_at', sc.created_at
      ) order by sc.created_at), '[]'::jsonb)
      from studio_coordinators sc join studios s on s.id = sc.studio_id
      where sc.user_id = target_user_id
        and (v_all or s.company_id = any(v_scope))
    ),
    'contracts', (
      select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'company_name', co.name,
        'studio_ids', (select coalesce(jsonb_agg(cs.studio_id), '[]'::jsonb)
                       from contract_studios cs where cs.contract_id = c.id)
      ) order by c.valid_from), '[]'::jsonb)
      from contracts c join companies co on co.id = c.company_id
      where c.trainer_id = target_user_id
        and (v_all or c.company_id = any(v_scope))
    ),
    'course_plan_slots', (
      select coalesce(jsonb_agg(to_jsonb(sl) || jsonb_build_object(
        'studio_id', s.id, 'studio_name', s.name, 'company_id', s.company_id,
        'plan_status', cp.status, 'plan_valid_from', cp.valid_from, 'plan_valid_to', cp.valid_to,
        'course_type_name', ct.name,
        -- Rolle im Slot: erste Trainer:in oder zweite (Team Teach)
        'role', case when sl.trainer_id = target_user_id then 'trainer' else 'team_teach' end
      ) order by cp.valid_from, sl.weekday, sl.start_time), '[]'::jsonb)
      from course_plan_slots sl
      join course_plans cp on cp.id = sl.course_plan_id
      join studios s on s.id = cp.studio_id
      left join course_types ct on ct.id = sl.course_type_id
      where target_user_id in (sl.trainer_id, sl.team_teach_trainer_id)
        and (v_all or s.company_id = any(v_scope))
    ),
    'course_sessions', (
      select coalesce(jsonb_agg(to_jsonb(cs) || jsonb_build_object(
        'studio_name', s.name, 'company_id', s.company_id, 'course_type_name', ct.name
      ) order by cs.date, cs.start_time), '[]'::jsonb)
      from course_sessions cs
      join studios s on s.id = cs.studio_id
      left join course_types ct on ct.id = cs.course_type_id
      where cs.trainer_id = target_user_id
        and (v_all or s.company_id = any(v_scope))
    ),
    'substitute_assignments', (
      select coalesce(jsonb_agg(to_jsonb(sa) || jsonb_build_object(
        'studio_id', s.id, 'studio_name', s.name, 'company_id', s.company_id
      ) order by sa.date), '[]'::jsonb)
      from substitute_assignments sa
      join course_plan_slots sl on sl.id = sa.course_plan_slot_id
      join course_plans cp on cp.id = sl.course_plan_id
      join studios s on s.id = cp.studio_id
      where target_user_id in (sa.original_trainer_id, sa.substitute_trainer_id)
        and (v_all or s.company_id = any(v_scope))
    )
  ) into v_result;

  perform gdpr_log('user_exported', target_user_id,
    jsonb_build_object('scope', case when v_all then 'all' else 'company' end,
                       'company_ids', to_jsonb(v_scope)));

  return v_result;
end;
$$;

create or replace function gdpr_user_company_ids(p_user_id uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select company_id from company_admins where user_id = p_user_id
  union
  select s.company_id from studio_coordinators sc
    join studios s on s.id = sc.studio_id
    where sc.user_id = p_user_id
  union
  select company_id from contracts where trainer_id = p_user_id
  union
  select s.company_id from course_sessions cs
    join studios s on s.id = cs.studio_id
    where cs.trainer_id = p_user_id
  union
  select s.company_id from course_plan_slots sl
    join course_plans cp on cp.id = sl.course_plan_id
    join studios s on s.id = cp.studio_id
    where p_user_id in (sl.trainer_id, sl.team_teach_trainer_id)
  union
  select s.company_id from substitute_assignments sa
    join course_plan_slots sl on sl.id = sa.course_plan_slot_id
    join course_plans cp on cp.id = sl.course_plan_id
    join studios s on s.id = cp.studio_id
    where p_user_id in (sa.original_trainer_id, sa.substitute_trainer_id);
$$;

create or replace function gdpr_user_has_retained_records(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from contracts where trainer_id = p_user_id)
      or exists (select 1 from course_sessions where trainer_id = p_user_id)
      or exists (select 1 from course_plan_slots
                 where p_user_id in (trainer_id, team_teach_trainer_id))
      or exists (
        select 1 from substitute_assignments
        where p_user_id in (original_trainer_id, substitute_trainer_id)
      )
      or exists (select 1 from billing_documents where trainer_id = p_user_id);
$$;

create or replace function gdpr_purge_company(p_company_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_users uuid[];
  v_user uuid;
  v_deleted integer := 0;
begin
  select coalesce(array_agg(distinct u), '{}') into v_users from (
    select user_id from company_admins where company_id = p_company_id
    union
    select sc.user_id from studio_coordinators sc
      join studios s on s.id = sc.studio_id where s.company_id = p_company_id
    union
    select trainer_id from contracts where company_id = p_company_id
    union
    select cs.trainer_id from course_sessions cs
      join studios s on s.id = cs.studio_id where s.company_id = p_company_id
    union
    select unnest(array[sl.trainer_id, sl.team_teach_trainer_id]) from course_plan_slots sl
      join course_plans cp on cp.id = sl.course_plan_id
      join studios s on s.id = cp.studio_id where s.company_id = p_company_id
    union
    select unnest(array[sa.original_trainer_id, sa.substitute_trainer_id])
    from substitute_assignments sa
      join course_plan_slots sl on sl.id = sa.course_plan_slot_id
      join course_plans cp on cp.id = sl.course_plan_id
      join studios s on s.id = cp.studio_id where s.company_id = p_company_id
  ) x(u)
  where u is not null;

  -- Reihenfolge wegen ON DELETE RESTRICT (Slots → Kurstypen, Sessions/Slots → Profile).
  delete from course_sessions
  where studio_id in (select id from studios where company_id = p_company_id);
  delete from course_plans  -- kaskadiert Slots und Vertretungen
  where studio_id in (select id from studios where company_id = p_company_id);
  delete from contracts where company_id = p_company_id;
  delete from companies where id = p_company_id;  -- kaskadiert Studios, Kurstypen, Admins, Koordinatoren

  foreach v_user in array v_users loop
    if not exists (select 1 from gdpr_user_company_ids(v_user))
       and not exists (select 1 from platform_admins where user_id = v_user)
       and not gdpr_user_has_retained_records(v_user) then
      delete from auth.users where id = v_user;  -- Trigger löscht das Profil
      if not found then
        perform gdpr_scrub_profile(v_user);
      end if;
      v_deleted := v_deleted + 1;
    end if;
  end loop;

  return v_deleted;
end;
$$;

create or replace function get_company_people(target_company_id uuid)
returns table (
  user_id uuid,
  email text,
  full_name text,
  roles text[],
  delete_blocked_reason text
)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  return query
  with people as (
    select c.trainer_id as id from contracts c
      where c.company_id = target_company_id and c.status in ('pending', 'active', 'ended')
    union select cs.trainer_id from course_sessions cs
      join studios s on s.id = cs.studio_id where s.company_id = target_company_id
    union select ca.user_id from company_admins ca where ca.company_id = target_company_id
    union select sc.user_id from studio_coordinators sc
      join studios s on s.id = sc.studio_id where s.company_id = target_company_id
  )
  select
    p.id,
    u.email::text,
    p.full_name,
    array_remove(array[
      case when exists (select 1 from company_admins ca
                        where ca.user_id = p.id and ca.company_id = target_company_id)
           then 'company_admin' end,
      case when exists (select 1 from studio_coordinators sc join studios s on s.id = sc.studio_id
                        where sc.user_id = p.id and s.company_id = target_company_id)
           then 'coordinator' end,
      case when exists (select 1 from contracts c
                        where c.trainer_id = p.id and c.company_id = target_company_id)
             or exists (select 1 from course_sessions cs join studios s on s.id = cs.studio_id
                        where cs.trainer_id = p.id and s.company_id = target_company_id)
           then 'trainer' end
    ], null),
    case
      when p.id = auth.uid() then 'self'
      when not is_platform_admin() and (
        exists (select 1 from platform_admins pa where pa.user_id = p.id)
        or exists (select 1 from gdpr_user_company_ids(p.id) c where not is_company_admin(c))
      ) then 'other_company'
      when exists (
        select 1 from course_plan_slots sl
        join course_plans cp on cp.id = sl.course_plan_id
        where p.id in (sl.trainer_id, sl.team_teach_trainer_id) and cp.status = 'active'
          and (cp.valid_to is null or cp.valid_to >= current_date)
      ) then 'active_plan'
    end
  from people x
  join profiles p on p.id = x.id and p.deleted_at is null
  left join auth.users u on u.id = p.id
  order by coalesce(p.full_name, u.email::text);
end;
$$;

create or replace function admin_delete_user(target_user_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_companies uuid[];
  v_result text;
begin
  if auth.uid() is null or not (
    is_platform_admin() or exists (select 1 from company_admins where user_id = auth.uid())
  ) then
    raise exception 'not_authorized';
  end if;

  if target_user_id = auth.uid() then
    raise exception 'cannot_delete_self';
  end if;

  if not exists (select 1 from profiles where id = target_user_id and deleted_at is null)
     and not exists (select 1 from auth.users where id = target_user_id) then
    raise exception 'user_not_found';
  end if;

  select coalesce(array_agg(c), '{}') into v_companies from gdpr_user_company_ids(target_user_id) c;

  if not is_platform_admin() then
    if not exists (select 1 from unnest(v_companies) c where is_company_admin(c)) then
      raise exception 'not_authorized';
    end if;
    if exists (select 1 from platform_admins where user_id = target_user_id)
       or exists (select 1 from unnest(v_companies) c where not is_company_admin(c)) then
      raise exception 'user_belongs_to_other_company';
    end if;
  end if;

  if exists (
    select 1 from course_plan_slots sl
    join course_plans cp on cp.id = sl.course_plan_id
    where target_user_id in (sl.trainer_id, sl.team_teach_trainer_id)
      and cp.status = 'active'
      and (cp.valid_to is null or cp.valid_to >= current_date)
  ) then
    raise exception 'user_in_active_course_plan';
  end if;

  delete from auth.users where id = target_user_id;  -- Trigger räumt das Profil auf
  if not found then
    perform gdpr_scrub_profile(target_user_id);
  end if;

  v_result := case
    when exists (select 1 from profiles where id = target_user_id) then 'anonymized'
    else 'deleted'
  end;

  perform gdpr_log('user_deleted', target_user_id,
    jsonb_build_object('result', v_result, 'company_ids', to_jsonb(v_companies)));

  return v_result;
end;
$$;

create or replace function export_company_data(target_company_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  if not exists (select 1 from companies where id = target_company_id) then
    raise exception 'company_not_found';
  end if;

  with
  studio_ids as (select id from studios where company_id = target_company_id),
  plan_ids as (select id from course_plans where studio_id in (select id from studio_ids)),
  slot_ids as (select id from course_plan_slots where course_plan_id in (select id from plan_ids)),
  people as (
    select trainer_id as id from contracts where company_id = target_company_id
    union select trainer_id from course_sessions where studio_id in (select id from studio_ids)
    union select trainer_id from course_plan_slots where id in (select id from slot_ids)
    union select team_teach_trainer_id from course_plan_slots
          where id in (select id from slot_ids) and team_teach_trainer_id is not null
    union select user_id from company_admins where company_id = target_company_id
    union select user_id from studio_coordinators where studio_id in (select id from studio_ids)
  )
  select jsonb_build_object(
    'meta', jsonb_build_object(
      'type', 'company',
      'exported_at', now(),
      'exported_by', auth.uid()
    ),
    'company', (select to_jsonb(c) from companies c where c.id = target_company_id),
    'studios', (
      select coalesce(jsonb_agg(to_jsonb(s) order by s.name), '[]'::jsonb)
      from studios s where s.company_id = target_company_id
    ),
    'people', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id,
        'email', u.email,
        'full_name', p.full_name,
        'phone', p.phone,
        'street', p.street,
        'house_number', p.house_number,
        'postal_code', p.postal_code,
        'city', p.city,
        'country', p.country,
        'kleinunternehmer', p.kleinunternehmer,
        'deleted_at', p.deleted_at
      ) order by p.full_name), '[]'::jsonb)
      from people x join profiles p on p.id = x.id
      left join auth.users u on u.id = p.id
    ),
    'company_admins', (
      select coalesce(jsonb_agg(to_jsonb(ca) order by ca.created_at), '[]'::jsonb)
      from company_admins ca where ca.company_id = target_company_id
    ),
    'studio_coordinators', (
      select coalesce(jsonb_agg(to_jsonb(sc) order by sc.created_at), '[]'::jsonb)
      from studio_coordinators sc where sc.studio_id in (select id from studio_ids)
    ),
    'course_types', (
      select coalesce(jsonb_agg(to_jsonb(ct) order by ct.name), '[]'::jsonb)
      from course_types ct where ct.company_id = target_company_id
    ),
    'course_type_studios', (
      select coalesce(jsonb_agg(to_jsonb(cts)), '[]'::jsonb)
      from course_type_studios cts where cts.studio_id in (select id from studio_ids)
    ),
    'contracts', (
      select coalesce(jsonb_agg(to_jsonb(c) order by c.valid_from), '[]'::jsonb)
      from contracts c where c.company_id = target_company_id
    ),
    'contract_studios', (
      select coalesce(jsonb_agg(to_jsonb(cs)), '[]'::jsonb)
      from contract_studios cs where cs.studio_id in (select id from studio_ids)
    ),
    'course_plans', (
      select coalesce(jsonb_agg(to_jsonb(cp) order by cp.valid_from), '[]'::jsonb)
      from course_plans cp where cp.id in (select id from plan_ids)
    ),
    'course_plan_slots', (
      select coalesce(jsonb_agg(to_jsonb(sl) order by sl.weekday, sl.start_time), '[]'::jsonb)
      from course_plan_slots sl where sl.id in (select id from slot_ids)
    ),
    'course_sessions', (
      select coalesce(jsonb_agg(to_jsonb(cs) order by cs.date, cs.start_time), '[]'::jsonb)
      from course_sessions cs where cs.studio_id in (select id from studio_ids)
    ),
    'substitute_assignments', (
      select coalesce(jsonb_agg(to_jsonb(sa) order by sa.date), '[]'::jsonb)
      from substitute_assignments sa where sa.course_plan_slot_id in (select id from slot_ids)
    )
  ) into v_result;

  perform gdpr_log('company_exported', target_company_id);

  return v_result;
end;
$$;

notify pgrst, 'reload schema';
