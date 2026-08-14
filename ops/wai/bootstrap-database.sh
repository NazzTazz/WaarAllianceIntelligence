#!/bin/sh
set -eu

postgres_password=$(cat /run/secrets/postgres_password)
app_password=$(cat /run/secrets/app_password)
export PGPASSWORD=$postgres_password

psql -X -v ON_ERROR_STOP=1 --set=app_password="$app_password" <<'SQL'
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'wai_app') then
    create role wai_app nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'wai_api') then
    create role wai_api login nosuperuser nocreatedb nocreaterole inherit nobypassrls;
  end if;
end
$$;
grant wai_app to wai_api;
select format('alter role wai_api password %L', :'app_password') \gexec
SQL

unset app_password postgres_password
exec sh /workspace/postgres/migrate.sh
