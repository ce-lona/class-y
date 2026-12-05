-- Trainer-App: Hinweis „davon N Nachmeldungen aus {Monate} (+Betrag)“ an der Gutschrift.
-- get_my_billing_documents liefert in extras.late zusätzlich amount: Summe der Kurs-Honorare
-- (und Provisionen) der nachgemeldeten Zeilen. Sonst unverändert; effective_user_id() bleibt
-- („Als Person ansehen“, siehe platform_view_as_person.test.sql).

create or replace function get_my_billing_documents()
returns table (
  id uuid,
  company_id uuid,
  company_name text,
  studio_name text,
  month date,
  kind text,
  purpose text,
  number text,
  version integer,
  issue_date date,
  status text,
  review_due date,
  net numeric,
  gross numeric,
  vat numeric,
  course_count integer,
  replaces_number text,
  last_comment text,
  paid_at timestamptz,
  extras jsonb
)
language sql stable security definer set search_path = public as $$
  select d.id, d.company_id, d.snapshot -> 'issuer' ->> 'name', d.snapshot ->> 'studio_name',
         d.month, d.kind, d.purpose, d.number, d.version, d.issue_date, d.status, d.review_due,
         d.net, d.gross, d.vat, jsonb_array_length(d.snapshot -> 'lines'),
         coalesce(d.snapshot -> 'replaces' ->> 'number', d.snapshot -> 'cancels' ->> 'number'),
         (select c.body from billing_comments c where c.document_id = d.id
          order by c.created_at desc limit 1),
         d.paid_at,
         case
           when d.snapshot -> 'extras' ? 'late' then
             jsonb_set(
               d.snapshot -> 'extras', '{late,amount}',
               to_jsonb(coalesce((
                 select sum(coalesce((l ->> 'fee')::numeric, 0) + coalesce((l ->> 'provision')::numeric, 0))
                 from jsonb_array_elements(coalesce(d.snapshot -> 'lines', '[]'::jsonb)) l
                 where coalesce((l ->> 'late')::boolean, false)
               ), 0))
             )
           else coalesce(d.snapshot -> 'extras', '{}'::jsonb)
         end
  from billing_documents d
  where d.trainer_id = effective_user_id()
  order by d.month desc, d.created_at desc;
$$;

revoke all on function get_my_billing_documents() from public, anon;
grant execute on function get_my_billing_documents() to authenticated;
