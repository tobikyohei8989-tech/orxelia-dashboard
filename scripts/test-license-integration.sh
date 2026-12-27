#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${PHASE3_ROOT:?Set absolute path to orxelia-sales-phase3}"
test "$(git -C "$PHASE3_ROOT" rev-parse HEAD)" = 360039f2566847dfc58fa243c9225f34bf152cad
test -z "$(git -C "$PHASE3_ROOT" status --porcelain)"
export LICENSE_SOCKET
LICENSE_SOCKET=$(mktemp -d)
echo "Disposable cluster: $LICENSE_SOCKET"
pg_ctl --version
initdb -D "$LICENSE_SOCKET/db" -U reviewer -A trust --locale=C -E UTF8 >"$LICENSE_SOCKET/init.log"
pg_ctl -D "$LICENSE_SOCKET/db" -o "-h '' -p 55774 -k $LICENSE_SOCKET" -l "$LICENSE_SOCKET/server.log" start
trap 'pg_ctl -D "$LICENSE_SOCKET/db" stop -m fast' EXIT
node -e 'const db=new(require("pg").Client)({host:process.env.LICENSE_SOCKET,port:55774,user:"reviewer",database:"postgres"});(async()=>{await db.connect();await db.query("create database license_lab");await db.end()})()'
node scripts/license-integration.mjs
