-- Abrechnung › Belege: wer hat einen Beleg erstellt, storniert bzw. ersetzt und wann.
--   created_at/created_by_name: Ersteller:in des Belegs (null = automatisch, z. B. Monatslauf)
--   is_replacement: neue Version eines früheren Belegs
--   changed_at/changed_by_name: bei storniert/ersetzt, wer das Storno bzw. die neue Version erstellt hat

drop function if exists get_billing_documents(uuid, date);
create function get_billing_documents(target_company_id uuid, p_month date)
returns table (
  id uuid,
  studio_id uuid,
  studio_name text,
  trainer_id uuid,
  trainer_name text,
  kind text,
  purpose text,
  number text,
  version integer,
  issue_date date,
  status text,
  review_due date,
  net numeric,
  vat numeric,
  gross numeric,
  course_count integer,
  open_comments integer,
  can_view_amounts boolean,
  paid_at timestamptz,
  created_at timestamptz,
  created_by_name text,
  changed_at timestamptz,
  changed_by_name text,
  is_replacement boolean
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (can_read_company_billing(target_company_id)
          or is_company_coordinator(target_company_id)) then
    raise exception 'not_authorized';
  end if;

  return query
    select d.id, d.studio_id, s.name, d.trainer_id, d.snapshot -> 'recipient' ->> 'name',
           d.kind, d.purpose, d.number, d.version, d.issue_date, d.status, d.review_due,
           case when a.lvl in ('full', 'read') then d.net end,
           case when a.lvl in ('full', 'read') then d.vat end,
           case when a.lvl in ('full', 'read') then d.gross end,
           jsonb_array_length(d.snapshot -> 'lines'),
           (select count(*)::integer from billing_comments c
            where c.document_id = d.id and c.resolved_at is null),
           a.lvl in ('full', 'read'),
           d.paid_at,
           d.created_at,
           audit_person_label(d.created_by),
           nx.created_at,
           audit_person_label(nx.created_by),
           d.replaces_id is not null
    from billing_documents d
    left join studios s on s.id = d.studio_id
    -- Storno bzw. neue Version, die diesen Beleg abgelöst hat (wer/wann).
    left join lateral (
      select n.created_at, n.created_by
      from billing_documents n
      where (n.cancels_id = d.id or n.replaces_id = d.id)
      order by n.created_at
      limit 1
    ) nx on d.status in ('cancelled', 'superseded')
    cross join lateral (select billing_document_access(d.id) as lvl) a
    where d.company_id = target_company_id
      and d.month = date_trunc('month', p_month)::date
      and a.lvl in ('full', 'status', 'read')
    order by d.snapshot -> 'recipient' ->> 'name', d.created_at;
end;
$$;

revoke all on function get_billing_documents(uuid, date) from public, anon;
grant execute on function get_billing_documents(uuid, date) to authenticated, service_role;
