-- =============================================================================
-- Fase 4D (09/12/2026, aprovado pelo administrador): CLIENTE da OP, para o cartão da máquina.
-- Caminho no Iniflex: OP (EXP_ORDEM_PRODUCAO_V1 → pedidos[].pedido) → pedido (EXP_PEDIDO_V1 →
-- codigo_cliente, nome_cliente). Do pedido guardamos SÓ número, código e nome do cliente
-- (o pedido traz preços, financeiro e vendedor, que não interessam aqui e não são gravados).
-- ADITIVA e idempotente: nada existente é apagado.
-- =============================================================================
begin;

alter table public.production_orders add column if not exists customer_code integer;
alter table public.production_orders add column if not exists customer_name text;

create table if not exists public.iniflex_order_customers (
  empresa integer not null,
  pedido integer not null,
  customer_code integer,
  customer_name text,
  updated_at timestamptz not null default now(),
  primary key (empresa, pedido)
);
-- só as funções do agente gravam/leem (o app lê o cliente pela OP)
alter table public.iniflex_order_customers enable row level security;

-- Copia o cliente do pedido para as OPs (o 1º pedido da OP no Iniflex).
create or replace function public.iniflex_refresh_order_customers()
returns integer language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  update production_orders o set customer_code = c.customer_code, customer_name = c.customer_name, updated_at = now()
  from iniflex_raw_records r
  join iniflex_order_customers c
    on c.empresa = r.empresa and c.pedido = nullif(r.payload -> 'pedidos' -> 0 ->> 'pedido', '')::int
  where r.command = 'EXP_ORDEM_PRODUCAO_V1' and o.order_number = r.record_key
    and (o.customer_code is distinct from c.customer_code or o.customer_name is distinct from c.customer_name);
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.iniflex_refresh_order_customers() from public, anon, authenticated;

-- Agente: recebe [{pedido, codigo_cliente, nome_cliente}] e atualiza o cliente das OPs.
create or replace function public.iniflex_ingest_customers(p_agent_id text, p_secret text, p_empresa integer, p_records jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  v_n integer := 0;
  v_ops integer;
begin
  perform iniflex_agent_auth(p_agent_id, p_secret);
  if jsonb_typeof(p_records) <> 'array' then
    raise exception 'p_records deve ser um array JSON';
  end if;
  for r in select value from jsonb_array_elements(p_records) loop
    continue when nullif(r ->> 'pedido', '') is null;
    insert into iniflex_order_customers (empresa, pedido, customer_code, customer_name, updated_at)
    values (p_empresa, (r ->> 'pedido')::int, nullif(r ->> 'codigo_cliente', '')::int, nullif(btrim(r ->> 'nome_cliente'), ''), now())
    on conflict (empresa, pedido) do update
      set customer_code = excluded.customer_code, customer_name = excluded.customer_name, updated_at = now();
    v_n := v_n + 1;
  end loop;
  v_ops := iniflex_refresh_order_customers();
  update integration_agents set last_seen_at = now() where id = p_agent_id;
  return jsonb_build_object('pedidos', v_n, 'ops_atualizadas', v_ops);
end $$;
revoke all on function public.iniflex_ingest_customers(text, text, integer, jsonb) from public;
grant execute on function public.iniflex_ingest_customers(text, text, integer, jsonb) to anon, authenticated;

-- Agente: quais pedidos das OPs ainda não têm cliente (para buscar só o que falta).
create or replace function public.iniflex_missing_order_customers(p_agent_id text, p_secret text, p_empresa integer)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform iniflex_agent_auth(p_agent_id, p_secret);
  return coalesce((
    select jsonb_agg(distinct jsonb_build_object('pedido', p.pedido, 'data_op', r.payload ->> 'data_criacao'))
    from iniflex_raw_records r
    cross join lateral (select nullif(r.payload -> 'pedidos' -> 0 ->> 'pedido', '')::int as pedido) p
    where r.command = 'EXP_ORDEM_PRODUCAO_V1' and r.empresa = p_empresa and p.pedido is not null
      and not exists (select 1 from iniflex_order_customers c where c.empresa = p_empresa and c.pedido = p.pedido)
  ), '[]'::jsonb);
end $$;
revoke all on function public.iniflex_missing_order_customers(text, text, integer) from public;
grant execute on function public.iniflex_missing_order_customers(text, text, integer) to anon, authenticated;

commit;

-- REVERSÃO (só se aprovada):
--   drop function if exists public.iniflex_missing_order_customers(text, text, integer);
--   drop function if exists public.iniflex_ingest_customers(text, text, integer, jsonb);
--   drop function if exists public.iniflex_refresh_order_customers();
--   drop table if exists public.iniflex_order_customers;
--   alter table public.production_orders drop column if exists customer_name, drop column if exists customer_code;
