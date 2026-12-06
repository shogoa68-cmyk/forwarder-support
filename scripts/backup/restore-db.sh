#!/usr/bin/env bash
# バックアップのデータベース（db/public.dump）を、Supabase のプロジェクトへ戻す。
#   使い方：TARGET_DB_URL='postgresql://…' bash scripts/backup/restore-db.sh <展開したフォルダ>/backup/db/public.dump
#   ・戻し先は「新しく作った空のプロジェクト」か練習用のプロジェクトにする（今のデータに上書きしない）。
#   ・Supabase のプロジェクトには最初から public があるため、「public を作る」手順だけ飛ばして戻す。
set -euo pipefail
DUMP="${1:?public.dump のパスを指定してください}"
: "${TARGET_DB_URL:?TARGET_DB_URL（戻し先の接続文字列）を設定してください}"
LIST="$(mktemp)"; trap 'rm -f "$LIST"' EXIT
pg_restore -l "$DUMP" | grep -v -E '^[0-9]+; [0-9]+ [0-9]+ SCHEMA - public ' > "$LIST"
pg_restore --no-owner --no-privileges --exit-on-error -L "$LIST" -d "$TARGET_DB_URL" "$DUMP"
echo "データベースを戻しました"
