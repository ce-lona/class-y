-- Abrechnungsseite: „Gutschriften/Nachweise erstellen“ (Karte „Neu zu erstellen“) und
-- „Korrekturen erstellen“ (Karte „Geändert → Korrekturen“) erstellen getrennt.
--
--   - billing_issue_internal und issue_billing_documents bekommen p_change ('new' | 'changed').
--     Ohne p_change wie bisher alles Offene des Monats (neue und Korrekturen).
--   - Der automatische Lauf am Stichtag ruft billing_issue_internal weiter mit vier Argumenten
--     auf und erstellt damit unverändert beides.
--   - Sonst ist die Erstell-Logik unverändert (Kopie aus 20261130220000_billing_page_redesign).

drop function issue_billing_documents(uuid, date, uuid, text);
drop function billing_issue_internal(uuid, date, uuid, uuid, text);

create function billing_issue_internal(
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
  target_company_id uuid, p_month date, p_studio_id uuid default null, p_kind text default null,
  p_change text default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not billing_can_issue(target_company_id, p_studio_id) then
    raise exception 'not_authorized';
  end if;
  if p_kind is not null and p_kind not in ('credit_note', 'statement') then
    raise exception 'invalid_kind';
  end if;
  if p_change is not null and p_change not in ('new', 'changed') then
    raise exception 'invalid_change';
  end if;
  return billing_issue_internal(target_company_id, p_month, p_studio_id, auth.uid(), p_kind, p_change);
end;
$$;

revoke all on function billing_issue_internal(uuid, date, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function issue_billing_documents(uuid, date, uuid, text, text) from public, anon;
grant execute on function issue_billing_documents(uuid, date, uuid, text, text) to authenticated, service_role;
