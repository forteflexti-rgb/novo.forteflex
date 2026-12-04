-- Relatórios com IA (pedido da diretoria, 04/12/2026)
--
-- * ai_reports: histórico dos pedidos e dos relatórios gerados pela Edge Function relatorio-ia.
-- * can_use_ai_reports(): quem pode usar a aba (admin, TI e diretoria).
-- * ia_consulta(sql): consulta SOMENTE LEITURA que a IA usa para buscar detalhes no banco.
--   - roda com as permissões de quem pediu (security invoker → RLS vale normalmente);
--   - a função é STABLE: o Postgres recusa INSERT/UPDATE/DELETE feitos por ela, e a API do
--     Supabase (PostgREST) executa funções STABLE numa transação SOMENTE LEITURA, o que barra
--     também a escrita de outra função chamada pelo SELECT;
--   - o texto entra como subconsulta, então só passa um SELECT/WITH sem comandos de escrita
--     (testado em 04/12: WITH ... DELETE e "select 1; delete ..." são recusados);
--   - limite de 8 s e de 300 linhas por consulta.

create or replace function public.can_use_ai_reports()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_app_role() in ('admin', 'ti', 'director'), false);
$$;

create table if not exists public.ai_reports (
  id text primary key default gen_random_uuid()::text,
  created_by uuid not null default auth.uid() references public.profiles(id),
  question text not null,
  period_start date,
  period_end date,
  scope_label text,
  status text not null default 'gerando' check (status in ('gerando', 'pronto', 'erro')),
  report jsonb,
  error_message text,
  model text,
  queries jsonb not null default '[]'::jsonb,
  input_tokens integer,
  output_tokens integer,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists ai_reports_created_by_idx on public.ai_reports (created_by, created_at desc);

alter table public.ai_reports enable row level security;

drop policy if exists "ai_reports_select" on public.ai_reports;
create policy "ai_reports_select" on public.ai_reports for select
  using (public.can_use_ai_reports() and (created_by = auth.uid() or public.current_app_role() in ('admin', 'ti')));

drop policy if exists "ai_reports_insert" on public.ai_reports;
create policy "ai_reports_insert" on public.ai_reports for insert
  with check (public.can_use_ai_reports() and created_by = auth.uid());

drop policy if exists "ai_reports_update" on public.ai_reports;
create policy "ai_reports_update" on public.ai_reports for update
  using (public.can_use_ai_reports() and created_by = auth.uid())
  with check (created_by = auth.uid());

drop policy if exists "ai_reports_delete" on public.ai_reports;
create policy "ai_reports_delete" on public.ai_reports for delete
  using (public.can_use_ai_reports() and created_by = auth.uid());

grant select, insert, update, delete on public.ai_reports to authenticated;

create or replace function public.ia_consulta(p_sql text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
set statement_timeout = '8s'
as $$
declare
  v_sql text := btrim(coalesce(p_sql, ''));
  v_result jsonb;
begin
  if not public.can_use_ai_reports() then
    raise exception 'Sem permissão para consultas de relatório com IA.';
  end if;
  v_sql := regexp_replace(v_sql, ';\s*$', '');
  if v_sql !~* '^\s*(select|with)\s' then
    raise exception 'Só consultas SELECT (ou WITH ... SELECT) são aceitas.';
  end if;
  if position(';' in v_sql) > 0 then
    raise exception 'Envie uma única consulta, sem ponto e vírgula no meio.';
  end if;
  execute format('select coalesce(jsonb_agg(t), ''[]''::jsonb) from (select * from (%s) q limit 300) t', v_sql)
    into v_result;
  return v_result;
end;
$$;

revoke all on function public.ia_consulta(text) from public, anon;
grant execute on function public.ia_consulta(text) to authenticated;
revoke all on function public.can_use_ai_reports() from anon;
grant execute on function public.can_use_ai_reports() to authenticated;
