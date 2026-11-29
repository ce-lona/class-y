-- Tätigkeitsnachweise bekommen dieselbe Prüffrist wie Gutschriften:
--
--   - Neue Nachweise starten als „offen“ mit review_due (statt direkt „ausgestellt“).
--   - Die Person gibt frei oder fordert eine Korrektur an (Status correction_requested),
--     ohne Rückmeldung gilt der Nachweis nach Ablauf der Frist als automatisch freigegeben.
--   - Korrekturen ersetzen den Nachweis wie bisher durch eine neue Version (superseded).
--   - Bereits ausgestellte Nachweise (Status issued) bleiben, wie sie sind; dort geht weiterhin
--     ein Kommentar.
--   - Automatische Erstellung (Modus scheduled) erstellt Nachweise schon immer mit, wenn sie
--     eingeschaltet sind; das bleibt so.
--   - Erinnerungsmail am letzten Prüftag auch für Nachweise (gleiche Schalter und Opt-outs).
--   - Erstellen lässt sich auf eine Belegart beschränken (p_kind = 'credit_note' | 'statement'),
--     damit die Abrechnungsseite Gutschriften (Tab Freelancer) und Nachweise (Tab Angestellte)
--     getrennt erstellt. Ohne p_kind (automatische Erstellung) wie bisher beides.

drop function issue_billing_documents(uuid, date, uuid);

-- Snapshot eines Belegs (Aussteller, Empfänger:in, Zeilen …), gemeinsam für das Erstellen und den
-- PDF-Entwurf auf der Abrechnungsseite.
create function billing_document_snapshot(
  p_company_id uuid, p_month date, p_studio_id uuid, p_trainer_id uuid, p_kind text, p_purpose text,
  p_employment_type text, p_kleinunternehmer boolean, p_lines jsonb, p_fixed_amount numeric,
  p_course_count integer, p_minutes integer, p_extras jsonb
)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_settings company_billing_settings := billing_settings_for(p_company_id);
  v_company companies%rowtype;
  v_studio_name text;
  v_profile profiles%rowtype;
  v_details trainer_billing_details%rowtype;
  v_contract contracts%rowtype;
  v_snapshot jsonb;
  r record;
begin
  select * into v_company from companies where id = p_company_id;
  select name into v_studio_name from studios where id = p_studio_id;
  select * into v_profile from profiles where id = p_trainer_id;
  select * into v_details from trainer_billing_details where user_id = p_trainer_id;
  v_contract := billing_month_contract(p_company_id, p_trainer_id, p_kind, v_month);
  select p_employment_type as employment_type, p_kleinunternehmer as kleinunternehmer,
         p_lines as lines, p_fixed_amount as fixed_amount, p_course_count as course_count,
         p_minutes as minutes, p_extras as extras, p_purpose as purpose
  into r;

    v_snapshot := jsonb_build_object(
      'issuer', jsonb_build_object(
        'name', v_company.name, 'street', v_company.street, 'house_number', v_company.house_number,
        'postal_code', v_company.postal_code, 'city', v_company.city, 'country', v_company.country),
      'recipient', jsonb_build_object(
        'name', v_profile.full_name, 'street', v_profile.street,
        'house_number', v_profile.house_number, 'postal_code', v_profile.postal_code,
        'city', v_profile.city, 'country', v_profile.country,
        'tax_number', v_details.tax_number, 'vat_id', v_details.vat_id, 'iban', v_details.iban,
        'kleinunternehmer', r.kleinunternehmer),
      'studio_name', v_studio_name,
      'employment_type', coalesce(r.employment_type, v_contract.employment_type),
      'rate_model', v_contract.rate_model,
      'rate_amount', v_contract.rate_amount,
      'consent_at', v_contract.credit_note_consent_at,
      'period_from', v_month,
      'period_to', (v_month + interval '1 month' - interval '1 day')::date,
      'payment_due', current_date + v_settings.payment_days,
      'payment_days', v_settings.payment_days,
      'lines', r.lines,
      'fixed_amount', r.fixed_amount,
      'course_count', r.course_count,
      'minutes', r.minutes
    );
    if r.extras <> '{}'::jsonb then
      v_snapshot := v_snapshot || jsonb_build_object('extras', r.extras);
    end if;
    if r.purpose <> 'courses' then
      v_snapshot := v_snapshot || jsonb_build_object('purpose', r.purpose);
    end if;

  return v_snapshot;
end;
$$;

revoke all on function
  billing_document_snapshot(uuid, date, uuid, uuid, text, text, text, boolean, jsonb, numeric, integer, integer, jsonb)
from public, anon, authenticated;

drop function billing_issue_internal(uuid, date, uuid, uuid);

create function billing_issue_internal(
  p_company_id uuid, p_month date, p_studio_id uuid, p_actor uuid, p_kind text default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_settings company_billing_settings := billing_settings_for(p_company_id);
  v_company companies%rowtype;
  v_studio_name text;
  r record;
  v_cur billing_documents;
  v_profile profiles%rowtype;
  v_details trainer_billing_details%rowtype;
  v_contract contracts%rowtype;
  v_vat_rate numeric;
  v_vat numeric;
  v_number text;
  v_storno_number text;
  v_snapshot jsonb;
  v_created integer := 0;
  v_cancelled integer := 0;
  v_statements integer := 0;
  v_skipped integer := 0;
  v_new_id uuid;
begin
  if v_month >= date_trunc('month', current_date)::date then
    raise exception 'month_not_finished';
  end if;

  if not billing_address_complete(p_company_id) then
    raise exception 'company_billing_address_missing';
  end if;

  select * into v_company from companies where id = p_company_id;
  select name into v_studio_name from studios where id = p_studio_id;

  for r in select * from billing_preview_rows(p_company_id, v_month, p_studio_id) loop
    if r.change = 'unchanged' or (p_kind is not null and r.kind <> p_kind) then
      continue;
    end if;
    if cardinality(r.skip_reasons) > 0 then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    v_cur := billing_current_document(p_company_id, v_month, p_studio_id, r.trainer_id, r.kind, r.purpose);

    select * into v_profile from profiles where id = r.trainer_id;
    select * into v_details from trainer_billing_details where user_id = r.trainer_id;
    v_contract := billing_month_contract(p_company_id, r.trainer_id, r.kind, v_month);

    -- Bestehende Gutschrift stornieren (auch wenn die Person keine Kurse mehr hat). Die Kopie
    -- enthält alle Zeilen inkl. Abzug, Provision und Pauschale.
    v_storno_number := null;
    if v_cur.id is not null and r.kind = 'credit_note' then
      v_storno_number := next_credit_note_number(p_company_id, current_date);
      update billing_documents set status = 'cancelled' where id = v_cur.id;
      insert into billing_documents (
        company_id, studio_id, trainer_id, month, kind, purpose, number, status, cancels_id,
        net, vat_rate, vat, gross, snapshot, created_by
      ) values (
        p_company_id, p_studio_id, r.trainer_id, v_month, 'cancellation', v_cur.purpose, v_storno_number,
        'issued', v_cur.id, -v_cur.net, v_cur.vat_rate, -v_cur.vat, -v_cur.gross,
        v_cur.snapshot || jsonb_build_object(
          'cancels', jsonb_build_object('number', v_cur.number, 'issue_date', v_cur.issue_date),
          'correction_request', (
            select bc.body from billing_comments bc
            where bc.document_id = v_cur.id and bc.kind = 'correction_request'
            order by bc.created_at desc limit 1)
        ),
        p_actor
      );
      v_cancelled := v_cancelled + 1;
    elsif v_cur.id is not null and r.kind = 'statement' then
      update billing_documents set status = 'superseded' where id = v_cur.id;
    end if;

    -- Keine Kurse/Pauschalen mehr → nur Storno, kein neuer Beleg.
    if not r.has_content then
      continue;
    end if;

    v_vat_rate := case when r.kind = 'credit_note' and not r.kleinunternehmer then 0.19 else 0 end;
    v_vat := round(r.net * v_vat_rate, 2);

    v_snapshot := billing_document_snapshot(
      p_company_id, v_month, p_studio_id, r.trainer_id, r.kind, r.purpose, r.employment_type,
      r.kleinunternehmer, r.lines, r.fixed_amount, r.course_count, r.minutes, r.extras);

    if r.kind = 'credit_note' then
      v_number := next_credit_note_number(p_company_id, current_date);
      if v_cur.id is not null then
        v_snapshot := v_snapshot || jsonb_build_object('replaces', jsonb_build_object(
          'number', v_cur.number, 'issue_date', v_cur.issue_date, 'gross', v_cur.gross,
          'cancellation_number', v_storno_number, 'cancellation_date', current_date));
      end if;
      insert into billing_documents (
        company_id, studio_id, trainer_id, month, kind, purpose, number, status, review_due,
        replaces_id, net, vat_rate, vat, gross, snapshot, created_by
      ) values (
        p_company_id, p_studio_id, r.trainer_id, v_month, 'credit_note', r.purpose, v_number, 'open',
        current_date + v_settings.review_days, v_cur.id,
        round(r.net, 2), v_vat_rate, v_vat, round(r.net, 2) + v_vat, v_snapshot, p_actor
      ) returning id into v_new_id;
      v_created := v_created + 1;
    else
      insert into billing_documents (
        company_id, studio_id, trainer_id, month, kind, purpose, version, status, review_due,
        replaces_id, net, vat_rate, vat, gross, snapshot, created_by
      ) values (
        p_company_id, p_studio_id, r.trainer_id, v_month, 'statement', r.purpose,
        coalesce(v_cur.version + 1, 1), 'open', current_date + v_settings.review_days, v_cur.id,
        round(r.net, 2), 0, 0, round(r.net, 2), v_snapshot, p_actor
      );
      v_statements := v_statements + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'created', v_created, 'cancelled', v_cancelled,
    'statements', v_statements, 'skipped', v_skipped);
end;
$$;

create function issue_billing_documents(
  target_company_id uuid, p_month date, p_studio_id uuid default null, p_kind text default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not billing_can_issue(target_company_id, p_studio_id) then
    raise exception 'not_authorized';
  end if;
  if p_kind is not null and p_kind not in ('credit_note', 'statement') then
    raise exception 'invalid_kind';
  end if;
  return billing_issue_internal(target_company_id, p_month, p_studio_id, auth.uid(), p_kind);
end;
$$;

revoke all on function billing_issue_internal(uuid, date, uuid, uuid, text) from public, anon, authenticated;
revoke all on function issue_billing_documents(uuid, date, uuid, text) from public, anon;
grant execute on function issue_billing_documents(uuid, date, uuid, text) to authenticated, service_role;

create or replace function approve_billing_document(target_document_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update billing_documents
  set status = 'approved'
  where id = target_document_id
    and trainer_id = auth.uid()
    and kind in ('credit_note', 'statement')
    and status = 'open';

  if not found then
    raise exception 'document_not_found_or_not_open';
  end if;
end;
$$;

-- Gutschrift und Nachweis mit Prüffrist: Korrektur anfordern (Status → correction_requested).
-- Alter Nachweis ohne Prüffrist (issued): Kommentar, Status bleibt.
create or replace function comment_billing_document(target_document_id uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_doc billing_documents%rowtype;
begin
  select * into v_doc from billing_documents
  where id = target_document_id and trainer_id = auth.uid()
  for update;

  if not found then
    raise exception 'document_not_found';
  end if;
  if coalesce(trim(p_body), '') = '' then
    raise exception 'comment_required';
  end if;

  if v_doc.kind in ('credit_note', 'statement')
     and v_doc.status in ('open', 'approved', 'auto_approved', 'correction_requested') then
    insert into billing_comments (document_id, author_id, kind, body)
    values (v_doc.id, auth.uid(), 'correction_request', trim(p_body));
    update billing_documents set status = 'correction_requested'
    where id = v_doc.id and status <> 'correction_requested';
  elsif v_doc.kind = 'statement' and v_doc.status = 'issued' then
    insert into billing_comments (document_id, author_id, kind, body)
    values (v_doc.id, auth.uid(), 'comment', trim(p_body));
  else
    raise exception 'document_not_correctable';
  end if;
end;
$$;

create or replace function billing_run_daily(p_today date default current_date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_auto integer;
  v_runs integer := 0;
  v_failed integer := 0;
  v_reminders integer;
  r record;
  v_month date := (date_trunc('month', p_today) - interval '1 month')::date;
begin
  update billing_documents
  set status = 'auto_approved'
  where kind in ('credit_note', 'statement') and status = 'open' and review_due < p_today;
  get diagnostics v_auto = row_count;

  insert into billing_notifications (company_id, document_id, recipient_id, kind)
  select d.company_id, d.id, d.trainer_id, 'review_reminder'
  from billing_documents d
  where d.kind in ('credit_note', 'statement')
    and d.status = 'open'
    and d.review_due = p_today
    and (billing_settings_for(d.company_id)).notify_review_reminder
    and billing_notify_recipient_ok(d.trainer_id, 'review_reminder')
  on conflict do nothing;
  get diagnostics v_reminders = row_count;

  for r in
    select s.company_id
    from company_billing_settings s
    where s.mode = 'scheduled'
      and s.run_day = extract(day from p_today)::integer
  loop
    begin
      perform billing_issue_internal(r.company_id, v_month, null, null);
      v_runs := v_runs + 1;
    exception when others then
      -- z. B. fehlende Rechnungsanschrift: die Company sieht den Fehler im Tab.
      v_failed := v_failed + 1;
    end;
  end loop;

  return jsonb_build_object('auto_approved', v_auto, 'runs', v_runs, 'failed', v_failed,
                            'reminders', v_reminders);
end;
$$;

-- PDF-Entwurf für eine Zeile der Vorschau (noch nicht erstellt): dieselben Daten, die beim
-- Erstellen in den Beleg kämen. Nur für Personen, die erstellen dürfen.
create function get_billing_draft(
  target_company_id uuid, p_month date, p_trainer_id uuid, p_kind text, p_purpose text default 'courses'
)
returns table (kind text, net numeric, vat_rate numeric, vat numeric, gross numeric, snapshot jsonb)
language plpgsql stable security definer set search_path = public as $$
declare
  r record;
  v_cur billing_documents;
  v_rate numeric;
  v_snapshot jsonb;
begin
  if not billing_can_issue(target_company_id, null) then
    raise exception 'not_authorized';
  end if;

  select * into r
  from billing_preview_rows(target_company_id, p_month, null) p
  where p.trainer_id = p_trainer_id and p.kind = p_kind and p.purpose = p_purpose;
  if not found or not r.has_content then
    raise exception 'draft_not_found';
  end if;

  v_rate := case when r.kind = 'credit_note' and not r.kleinunternehmer then 0.19 else 0 end;
  v_snapshot := billing_document_snapshot(
    target_company_id, p_month, null, r.trainer_id, r.kind, r.purpose, r.employment_type,
    r.kleinunternehmer, r.lines, r.fixed_amount, r.course_count, r.minutes, r.extras);
  v_cur := billing_current_document(target_company_id, date_trunc('month', p_month)::date, null,
                                    r.trainer_id, r.kind, r.purpose);
  if v_cur.id is not null and r.kind = 'credit_note' then
    v_snapshot := v_snapshot || jsonb_build_object('replaces', jsonb_build_object(
      'number', v_cur.number, 'issue_date', v_cur.issue_date, 'gross', v_cur.gross));
  end if;

  return query select r.kind, round(r.net, 2), v_rate, round(r.net * v_rate, 2),
                      round(r.net, 2) + round(r.net * v_rate, 2), v_snapshot;
end;
$$;

revoke all on function get_billing_draft(uuid, date, uuid, text, text) from public, anon;
grant execute on function get_billing_draft(uuid, date, uuid, text, text) to authenticated, service_role;

-- Abrechnung › Nutzungsgebühren: voraussichtliche class-y-Rechnung für den laufenden Monat
-- (Stand heute). Für Company-Admins und Buchhaltung.
create function get_company_platform_invoice_estimate(p_company_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not can_read_company_billing(p_company_id) then
    raise exception 'not_authorized';
  end if;
  return platform_invoice_compute(p_company_id, date_trunc('month', current_date)::date);
end;
$$;

revoke all on function get_company_platform_invoice_estimate(uuid) from public, anon;
grant execute on function get_company_platform_invoice_estimate(uuid) to authenticated, service_role;
