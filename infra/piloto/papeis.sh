#!/bin/sh
# Roda uma vez, na criação do volume. O acesso às tabelas é dado pela migração.
psql -v ON_ERROR_STOP=1 -v senha="$APP_SENHA" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
create role rebanho_app login password :'senha';
SQL
