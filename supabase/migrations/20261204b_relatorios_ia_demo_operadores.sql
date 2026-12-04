-- Demonstração (04/12/2026, pedido do André): libera Relatórios com IA para os operadores
-- carlos.silva, joao.santos e mariana.costa.
--
-- Para a IA ter dados, eles também precisam LER os indicadores da fábrica. Por isso:
-- * has_industrial_access() passa a aceitar a permissão can_view_irog_dashboards (o site já
--   mostrava os painéis IROG para quem tem essa permissão, mas o banco não liberava a leitura);
--   a função só é usada em políticas de LEITURA (conferido: nenhuma política de escrita a usa);
-- * can_use_ai_reports() passa a aceitar a permissão can_use_ai_reports.
-- Os três ficam marcados com "demo_acesso_ia": true.
--
-- DESFAZER depois da demonstração:
--   update public.profiles
--      set permissions = permissions - 'can_view_irog_dashboards' - 'can_use_ai_reports' - 'demo_acesso_ia'
--    where permissions ? 'demo_acesso_ia';

create or replace function public.has_industrial_access()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select p.role in ('admin', 'industrial_manager', 'director', 'ti')
            or coalesce((p.permissions ->> 'can_view_irog_dashboards')::boolean, false)
       from public.profiles p
      where p.id = auth.uid() and p.is_active = true),
    false);
$$;

create or replace function public.can_use_ai_reports()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select p.role in ('admin', 'ti', 'director')
            or coalesce((p.permissions ->> 'can_use_ai_reports')::boolean, false)
       from public.profiles p
      where p.id = auth.uid() and p.is_active = true),
    false);
$$;

update public.profiles
   set permissions = coalesce(permissions, '{}'::jsonb)
       || '{"can_view_irog_dashboards": true, "can_use_ai_reports": true, "demo_acesso_ia": true}'::jsonb
 where username in ('carlos.silva', 'joao.santos', 'mariana.costa');
