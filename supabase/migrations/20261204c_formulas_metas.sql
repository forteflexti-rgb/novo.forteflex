-- Fórmulas e Metas (pedido do dono, 04/12/2026)
--
-- O dono descreve um cálculo; a IA (Edge Function relatorio-ia, tipo "formula") monta uma
-- consulta SQL, testa com os dados reais e propõe a fórmula. Salva, ela vira um indicador
-- com meta, recalculado a cada abertura da tela SEM chamar a IA.
--
-- Contrato da consulta de uma fórmula:
--   * SELECT somente leitura que devolve a coluna "valor" (número) e, se for por item
--     (máquina, operador, produto...), também "rotulo" (texto) — uma linha por item;
--   * datas do período escolhido na tela entram como {{inicio}} e {{fim}} (tipo date).

alter table public.ai_reports add column if not exists kind text not null default 'relatorio';
alter table public.ai_reports drop constraint if exists ai_reports_kind_check;
alter table public.ai_reports add constraint ai_reports_kind_check check (kind in ('relatorio', 'formula'));

create table if not exists public.custom_formulas (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  request text,
  explanation text not null,
  sql text not null,
  unit text not null default '',
  decimals smallint not null default 1 check (decimals between 0 and 4),
  goal_value numeric,
  goal_direction text not null default 'maior' check (goal_direction in ('maior', 'menor')),
  path_to_goal jsonb not null default '[]'::jsonb,
  notes jsonb not null default '[]'::jsonb,
  sort_order integer not null default 0,
  active boolean not null default true,
  ai_report_id text references public.ai_reports(id) on delete set null,
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.custom_formulas enable row level security;

-- Indicadores da empresa: todos que usam a IA veem todos; altera quem criou ou administração.
drop policy if exists "custom_formulas_select" on public.custom_formulas;
create policy "custom_formulas_select" on public.custom_formulas for select using (public.can_use_ai_reports());

drop policy if exists "custom_formulas_insert" on public.custom_formulas;
create policy "custom_formulas_insert" on public.custom_formulas for insert
  with check (public.can_use_ai_reports() and created_by = auth.uid());

drop policy if exists "custom_formulas_update" on public.custom_formulas;
create policy "custom_formulas_update" on public.custom_formulas for update
  using (public.can_use_ai_reports() and (created_by = auth.uid() or public.current_app_role() in ('admin', 'ti', 'director')));

drop policy if exists "custom_formulas_delete" on public.custom_formulas;
create policy "custom_formulas_delete" on public.custom_formulas for delete
  using (public.can_use_ai_reports() and (created_by = auth.uid() or public.current_app_role() in ('admin', 'ti', 'director')));

grant select, insert, update, delete on public.custom_formulas to authenticated;

-- Calcula uma fórmula no período. Mesmas travas de ia_consulta: STABLE (transação somente
-- leitura pela API), permissões de quem pediu (RLS), só um SELECT, 8 s, até 100 linhas.
create or replace function public.formula_calcular(p_sql text, p_inicio date, p_fim date)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
set statement_timeout = '8s'
as $$
declare
  v_sql text := regexp_replace(btrim(coalesce(p_sql, '')), ';\s*$', '');
  v_result jsonb;
begin
  if not public.can_use_ai_reports() then
    raise exception 'Sem permissão para calcular fórmulas.';
  end if;
  if p_inicio is null or p_fim is null or p_fim < p_inicio then
    raise exception 'Período inválido.';
  end if;
  if v_sql !~* '^\s*(select|with)\s' then
    raise exception 'A fórmula precisa ser uma consulta SELECT (ou WITH ... SELECT).';
  end if;
  if position(';' in v_sql) > 0 then
    raise exception 'A fórmula deve ter uma única consulta, sem ponto e vírgula no meio.';
  end if;
  -- aceita {{inicio}} com ou sem aspas e com ou sem ::date
  v_sql := regexp_replace(v_sql, '''?\{\{inicio\}\}''?(::date)?', '(' || quote_literal(p_inicio::text) || '::date)', 'g');
  v_sql := regexp_replace(v_sql, '''?\{\{fim\}\}''?(::date)?', '(' || quote_literal(p_fim::text) || '::date)', 'g');
  execute format('select coalesce(jsonb_agg(t), ''[]''::jsonb) from (select * from (%s) q limit 100) t', v_sql)
    into v_result;
  return v_result;
end;
$$;

revoke all on function public.formula_calcular(text, date, date) from public, anon;
grant execute on function public.formula_calcular(text, date, date) to authenticated;
