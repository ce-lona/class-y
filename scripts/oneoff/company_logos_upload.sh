#!/usr/bin/env bash
# Einmalig nach Migration 20261130121000_company_logos (supabase db push --linked):
# hinterlegt Firmenlogos für die Gutschriften.
#   - beneFit-Logo → „bene System GmbH“ und „beneFit MS1“ (feste IDs)
#   - Test-Logo „dennchen“ (Katze) → die Company, deren Name „test“ enthält (muss eindeutig sein)
#
# Aufruf (aus dem Repo):
#   bash scripts/oneoff/company_logos_upload.sh
#
# Die Bilder liegen fertig als JPEG (max. 800 × 300 px, weißer Hintergrund) in scripts/oneoff/logos/,
# so wie die App sie beim Upload auch erzeugt. Wiederholbar: Jeder Lauf lädt eine neue Datei hoch
# und setzt companies.logo_path darauf; die vorherige Datei bleibt liegen (stört nicht).
# Alternative ohne Skript: als Plattform-Admin unter Plattform → Firmen → Firma → „Firmenlogo“.
set -euo pipefail
cd "$(dirname "$0")/../.."

DIR=scripts/oneoff/logos
BENE_SYSTEM=5f5873e4-9e1f-4c15-9cf5-a67c28405872
BENEFIT_MS1=23463d1a-4ad1-4e4a-aa3e-777a713f1a9a
UUID_RE='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

query() { supabase db query --linked "$1"; }

# ── Companies prüfen, bevor irgendetwas hochgeladen wird ──
for id in "$BENE_SYSTEM" "$BENEFIT_MS1"; do
  if ! query "select 'found:' || id from companies where id = '$id'" | grep -q "found:$id"; then
    echo "Company $id nicht gefunden – Abbruch." >&2
    exit 1
  fi
done

TEST_IDS=$(query "select 'found:' || id from companies where name ilike '%test%'" | grep -oE "found:$UUID_RE" | cut -d: -f2 | sort -u || true)
TEST_COUNT=$(printf '%s' "$TEST_IDS" | grep -c . || true)
if [ "$TEST_COUNT" != "1" ]; then
  echo "TEST-Company nicht eindeutig ($TEST_COUNT Treffer) – Abbruch. Kandidaten:" >&2
  query "select id, name from companies where name ilike '%test%'" >&2 || true
  exit 1
fi
TEST_ID=$TEST_IDS

if ! query "select 'found:' || id from storage.buckets where id = 'company-logos'" | grep -q "found:company-logos"; then
  echo "Bucket company-logos fehlt – erst die Migration einspielen (supabase db push --linked)." >&2
  exit 1
fi

upload() {
  local company_id=$1 file=$2
  local path="$company_id/logo-$(date +%s)000.jpg"
  echo "→ $file → $path"
  supabase storage cp --linked --experimental --content-type image/jpeg \
    "$DIR/$file" "ss:///company-logos/$path"
  query "update companies set logo_path = '$path' where id = '$company_id'" >/dev/null
  sleep 1 # eindeutige Zeitstempel im Dateinamen
}

upload "$BENE_SYSTEM" benefit.jpg
upload "$BENEFIT_MS1" benefit.jpg
upload "$TEST_ID" dennchen.jpg

echo
query "select name, logo_path from companies where logo_path is not null order by name"
echo "Fertig."
