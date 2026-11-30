-- Verlauf seitenweise laden: Cursor (vor Zeitpunkt/ID), Filter nach Person, Zeitraum und Suche.
-- Dazu Zähler pro Bereich und die Personen, die im Verlauf vorkommen (für die Filter).

drop function if exists get_audit_log(uuid, text, int);

-- p_actor: NULL = alle, 'system' = automatische Einträge, sonst die User-ID.
-- p_to ist exklusiv. Cursor: Einträge strikt älter als (p_before_created_at, p_before_id).
create or replace function get_audit_log(
  target_company_id uuid,
  p_area text default null,
  p_limit int default 500,
  p_before_created_at timestamptz default null,
  p_before_id bigint default null,
  p_actor text default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_search text default null
)
returns table (
  id bigint,
  created_at timestamptz,
  actor_id uuid,
  actor_name text,
  area text,
  action text,
  summary text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_search text := nullif(trim(coalesce(p_search, '')), '');
begin
  if not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  return query
    select q.id, q.created_at, q.actor_id, q.actor_name, q.area, q.action, q.summary
    from (
      select a.id, a.created_at, a.actor_id,
        case when a.actor_id is null then null else audit_person_label(a.actor_id) end as actor_name,
        a.area, a.action, a.summary
      from audit_log a
      where a.company_id = target_company_id
        and (p_area is null or a.area = p_area)
        and (p_actor is null
             or (p_actor = 'system' and a.actor_id is null)
             or (p_actor <> 'system' and a.actor_id::text = p_actor))
        and (p_from is null or a.created_at >= p_from)
        and (p_to is null or a.created_at < p_to)
        and (p_before_created_at is null
             or (a.created_at, a.id) < (p_before_created_at, coalesce(p_before_id, 9223372036854775807)))
    ) q
    where v_search is null
       or strpos(lower(q.summary), lower(v_search)) > 0
       or strpos(lower(coalesce(q.actor_name, '')), lower(v_search)) > 0
    order by q.created_at desc, q.id desc
    limit greatest(1, least(coalesce(p_limit, 500), 5000));
end;
$$;

-- Anzahl Einträge pro Bereich unter denselben Filtern (ohne Bereich und Cursor).
create or replace function get_audit_log_area_counts(
  target_company_id uuid,
  p_actor text default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_search text default null
)
returns table (area text, n int)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_search text := nullif(trim(coalesce(p_search, '')), '');
begin
  if not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  return query
    select a.area, count(*)::int
    from audit_log a
    where a.company_id = target_company_id
      and (p_actor is null
           or (p_actor = 'system' and a.actor_id is null)
           or (p_actor <> 'system' and a.actor_id::text = p_actor))
      and (p_from is null or a.created_at >= p_from)
      and (p_to is null or a.created_at < p_to)
      and (v_search is null
           or strpos(lower(a.summary), lower(v_search)) > 0
           or (a.actor_id is not null and strpos(lower(audit_person_label(a.actor_id)), lower(v_search)) > 0))
    group by a.area;
end;
$$;

-- Personen, die im Verlauf der Company vorkommen (actor_id NULL = System).
create or replace function get_audit_log_actors(target_company_id uuid)
returns table (actor_id uuid, actor_name text, n int)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (is_platform_admin() or is_company_admin(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  return query
    select g.actor_id,
      case when g.actor_id is null then null else audit_person_label(g.actor_id) end,
      g.n
    from (
      select a.actor_id, count(*)::int as n
      from audit_log a
      where a.company_id = target_company_id
      group by a.actor_id
    ) g
    order by 2 nulls last;
end;
$$;

-- Cursor-Abfrage über (company_id, created_at desc, id desc)
create index if not exists audit_log_company_created_id_idx on audit_log (company_id, created_at desc, id desc);

revoke execute on function get_audit_log(uuid, text, int, timestamptz, bigint, text, timestamptz, timestamptz, text) from public, anon;
grant execute on function get_audit_log(uuid, text, int, timestamptz, bigint, text, timestamptz, timestamptz, text) to authenticated;
revoke execute on function get_audit_log_area_counts(uuid, text, timestamptz, timestamptz, text) from public, anon;
grant execute on function get_audit_log_area_counts(uuid, text, timestamptz, timestamptz, text) to authenticated;
revoke execute on function get_audit_log_actors(uuid) from public, anon;
grant execute on function get_audit_log_actors(uuid) to authenticated;
