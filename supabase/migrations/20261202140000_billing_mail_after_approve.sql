-- Mail „Neue Gutschrift“ nach „Jetzt freigeben“ (02.12.2026): Gibt ein Admin einen Beleg frei,
-- bevor die Mail „Neue Gutschrift – bitte prüfen“ verschickt wurde, soll die Trainer:in keine
-- Prüf-Aufforderung mit Frist mehr bekommen. billing_pending_notifications liefert dafür zusätzlich
-- den aktuellen Beleg-Status; die Edge Function verschickt bei status = 'approved' eine Mail
-- „Neue Gutschrift (bereits freigegeben)“ ohne Frist und ohne Prüf-Aufforderung.
-- Logik sonst unverändert gegenüber 20261201200000_trainer_mail_details; nur Spalte ergänzt.

drop function billing_pending_notifications(integer);
create function billing_pending_notifications(p_limit integer default 50)
returns table (
  id uuid,
  kind text,
  recipient_email text,
  recipient_name text,
  company_name text,
  document_kind text,
  document_number text,
  document_version integer,
  replaces_number text,
  month date,
  review_due date,
  comment_kind text,
  comment_body text,
  comment_author_name text,
  trainer_name text,
  message text,
  document_id uuid,
  period_from date,
  period_to date,
  course_count integer,
  studio_count integer,
  company_logo_path text,
  company_address text,
  document_status text
)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  update billing_notifications n
  set sent_at = now(), last_error = 'obsolete'
  from billing_documents d
  where d.id = n.document_id
    and n.sent_at is null
    and (
      d.status in ('cancelled', 'superseded')
      or (n.kind = 'review_reminder' and d.status <> 'open')
      or not billing_notify_recipient_ok(n.recipient_id, n.kind)
      or not exists (select 1 from auth.users u where u.id = n.recipient_id and u.email is not null)
    );

  return query
  with picked as (
    select n.id
    from billing_notifications n
    where n.sent_at is null
      and n.attempts < 5
      and n.created_at > now() - interval '7 days'
      and (n.claimed_at is null or n.claimed_at < now() - interval '15 minutes')
    order by n.created_at
    limit greatest(coalesce(p_limit, 50), 0)
    for update skip locked
  ),
  claimed as (
    update billing_notifications n
    set claimed_at = now()
    from picked
    where n.id = picked.id
    returning n.*
  )
  select c.id, c.kind, u.email::text, p.full_name, co.name,
         d.kind, d.number, d.version,
         d.snapshot -> 'replaces' ->> 'number',
         d.month, d.review_due,
         bc.kind, bc.body, ap.full_name,
         d.snapshot -> 'recipient' ->> 'name',
         c.message,
         d.id,
         coalesce((d.snapshot ->> 'period_from')::date, d.month),
         coalesce((d.snapshot ->> 'period_to')::date, (d.month + interval '1 month - 1 day')::date),
         case when d.snapshot ? 'course_count' then (d.snapshot ->> 'course_count')::integer end,
         (select count(distinct l ->> 'studio_id')::integer
            from jsonb_array_elements(coalesce(d.snapshot -> 'lines', '[]'::jsonb)) l
           where l ->> 'studio_id' is not null),
         co.logo_path,
         nullif(concat_ws(', ',
           nullif(trim(concat_ws(' ', d.snapshot -> 'issuer' ->> 'street', d.snapshot -> 'issuer' ->> 'house_number')), ''),
           nullif(trim(concat_ws(' ', d.snapshot -> 'issuer' ->> 'postal_code', d.snapshot -> 'issuer' ->> 'city')), '')
         ), ''),
         d.status::text
  from claimed c
  join billing_documents d on d.id = c.document_id
  join companies co on co.id = c.company_id
  join auth.users u on u.id = c.recipient_id
  left join profiles p on p.id = c.recipient_id
  left join billing_comments bc on bc.id = c.comment_id
  left join profiles ap on ap.id = bc.author_id
  order by c.created_at;
end;
$$;

revoke all on function billing_pending_notifications(integer) from public, anon, authenticated;
grant execute on function billing_pending_notifications(integer) to service_role;

notify pgrst, 'reload schema';
