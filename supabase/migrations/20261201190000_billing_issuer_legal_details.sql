-- Pflichtangaben der ausstellenden Firma im Fuß von Gutschrift, Stornogutschrift und
-- Tätigkeitsnachweis (§ 35a GmbHG / § 80 AktG / § 37a HGB): Firmierung, Sitz, Registergericht,
-- Registernummer, Geschäftsführung, USt-IdNr. Bewusst ohne Bankverbindung der Firma.
--
--   - companies.registered_office (Sitz laut Handelsregister, optional). Leer → der Fuß nimmt den
--     Ort der Anschrift, sobald eine Registernummer gepflegt ist (der Normalfall).
--   - billing_issuer_snapshot(company): Absenderblock des Belegs (Anschrift + Pflichtangaben).
--   - billing_document_snapshot: issuer kommt aus billing_issuer_snapshot (Kopie aus
--     20261201161000_freelancer_company_name, sonst unverändert).
--   - billing_issue_internal: die Stornogutschrift ist ein neuer Beleg und bekommt den aktuellen
--     Absender statt der Kopie aus der stornierten Gutschrift (Kopie aus
--     20261201011000_billing_issue_split_change, sonst unverändert).
--
-- Bereits erstellte Belege bleiben unverändert (Snapshot, guard_billing_documents).

alter table companies add column registered_office text;

comment on column companies.registered_office is
  'Sitz der Gesellschaft laut Register, z. B. Hamburg. Leer = Ort der Anschrift.';

create or replace function normalize_company_master_data()
returns trigger language plpgsql set search_path = public as $$
begin
  new.legal_name := nullif(btrim(new.legal_name), '');
  new.legal_form := nullif(btrim(new.legal_form), '');
  new.registered_office := nullif(btrim(new.registered_office), '');
  new.register_court := nullif(btrim(new.register_court), '');
  new.register_number := nullif(btrim(new.register_number), '');
  new.managing_directors := nullif(btrim(new.managing_directors), '');
  new.vat_id := nullif(upper(replace(coalesce(new.vat_id, ''), ' ', '')), '');
  new.tax_number := nullif(btrim(new.tax_number), '');
  new.invoice_email := nullif(lower(btrim(new.invoice_email)), '');
  new.phone := nullif(btrim(new.phone), '');
  new.iban := nullif(upper(replace(coalesce(new.iban, ''), ' ', '')), '');
  new.bic := nullif(upper(replace(coalesce(new.bic, ''), ' ', '')), '');
  new.bank_name := nullif(btrim(new.bank_name), '');
  new.studio_code := nullif(upper(btrim(new.studio_code)), '');
  return new;
end;
$$;

revoke all on function normalize_company_master_data() from public, anon, authenticated;

alter table companies
  add constraint companies_registered_office_length check (char_length(registered_office) <= 100);

-- Absender eines Belegs. Keine Bankdaten der Firma (die Firma zahlt, sie bekommt nichts).
create or replace function billing_issuer_snapshot(p_company_id uuid)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'name', c.name, 'street', c.street, 'house_number', c.house_number,
    'postal_code', c.postal_code, 'city', c.city, 'country', c.country,
    'legal_name', c.legal_name, 'legal_form', c.legal_form,
    'registered_office', c.registered_office,
    'register_court', c.register_court, 'register_number', c.register_number,
    'managing_directors', c.managing_directors, 'vat_id', c.vat_id)
  from companies c
  where c.id = p_company_id;
$$;

revoke all on function billing_issuer_snapshot(uuid) from public, anon, authenticated;

-- Beleg-Snapshot: Absender mit Pflichtangaben.
create or replace function billing_document_snapshot(
  p_company_id uuid, p_month date, p_studio_id uuid, p_trainer_id uuid, p_kind text, p_purpose text,
  p_employment_type text, p_kleinunternehmer boolean, p_lines jsonb, p_fixed_amount numeric,
  p_course_count integer, p_minutes integer, p_extras jsonb
)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_settings company_billing_settings := billing_settings_for(p_company_id);
  v_studio_name text;
  v_profile profiles%rowtype;
  v_details trainer_billing_details%rowtype;
  v_contract contracts%rowtype;
  v_snapshot jsonb;
  r record;
begin
  select name into v_studio_name from studios where id = p_studio_id;
  select * into v_profile from profiles where id = p_trainer_id;
  select * into v_details from trainer_billing_details where user_id = p_trainer_id;
  v_contract := billing_month_contract(p_company_id, p_trainer_id, p_kind, v_month);
  select p_employment_type as employment_type, p_kleinunternehmer as kleinunternehmer,
         p_lines as lines, p_fixed_amount as fixed_amount, p_course_count as course_count,
         p_minutes as minutes, p_extras as extras, p_purpose as purpose
  into r;

    v_snapshot := jsonb_build_object(
      'issuer', billing_issuer_snapshot(p_company_id),
      'recipient', jsonb_build_object(
        'name', v_profile.full_name, 'street', v_profile.street,
        'house_number', v_profile.house_number, 'postal_code', v_profile.postal_code,
        'city', v_profile.city, 'country', v_profile.country,
        'tax_number', v_details.tax_number, 'vat_id', v_details.vat_id, 'iban', v_details.iban,
        'kleinunternehmer', r.kleinunternehmer,
        'company_name', case when p_kind = 'credit_note' then v_details.company_name end),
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

-- Erstellen: Storno mit aktuellem Absender.
create or replace function billing_issue_internal(
  p_company_id uuid, p_month date, p_studio_id uuid, p_actor uuid, p_kind text default null,
  p_change text default null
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
    if r.change = 'unchanged' or (p_kind is not null and r.kind <> p_kind)
       or (p_change is not null and r.change <> p_change) then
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
    -- enthält alle Zeilen inkl. Abzug, Provision und Pauschale; der Absender ist der aktuelle.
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
          'issuer', billing_issuer_snapshot(p_company_id),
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

revoke all on function billing_issue_internal(uuid, date, uuid, uuid, text, text) from public, anon, authenticated;

notify pgrst, 'reload schema';
