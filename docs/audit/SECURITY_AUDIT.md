# AUDITORIA DE SEGURANÇA (`SECURITY_AUDIT.md`)

**Data da Auditoria:** 2026-12-14

## 1. Pontos Positivos Confirmados
- **RLS habilitado** nas tabelas operacionais, de IROG, integração, auditoria e IA (`ai_reports`, `formula_goals`).
- **Ausência de `service_role` no frontend** e no repositório.
- **Autenticação de agente por hash SHA-256** (`iniflex_agent_auth`) sem expor `service_role` na máquina da fábrica.
- **Consultas dinâmicas da IA (`ia_consulta`):** executam com `SECURITY INVOKER` (respeitando RLS do usuário), em função `STABLE` (transação read-only no PostgREST), encapsulada como subconsulta com limite de `8s` e `300` linhas.
- **Audit Trail (`audit_log`):** triggers `trg_audit_*` registram `INSERT/UPDATE/DELETE` em cadastros, parâmetros e `profiles`.
- **Minimização de dados (LGPD / Fase 4D):** `EXP_PEDIDO_V1` descarta preços, dados financeiros e vendedor, gravando apenas `customer_code` e `customer_name`.

## 2. Riscos e Vulnerabilidades Encontradas

| Severidade | Achado | Localização | Recomendação |
| :--- | :--- | :--- | :--- |
| **MÉDIO** | `UPDATE` permissivo em `service_orders` (qualquer usuário autenticado pode atualizar qualquer OS) | `supabase/schema.sql` | Restringir `UPDATE` para `requester_id = auth.uid()` ou `is_admin()` (`admin` / `ti`). |
| **MÉDIO** | Fallback hardcoded de `DEFAULT_SUPABASE_URL` e `DEFAULT_SUPABASE_ANON_KEY` no bundle | `src/lib/supabase.ts` | Exigir `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` via ambiente em build de produção. |
| **MÉDIO** | `production_goals` e catálogos (`sectors`, `production_lines`, `shifts`, `products`) com `SELECT USING (true)` | `supabase/schema.sql` | Avaliar se `production_goals` e `products` devem exigir `auth.role() = 'authenticated'`. |
| **MÉDIO** | `JWT_SECRET` com fallback literal no servidor Express local | `server.ts` | Remover fallback fraco quando `NODE_ENV = 'production'`. |
| **BAIXO** | `Access-Control-Allow-Origin: *` na Edge Function `relatorio-ia` | `supabase/functions/relatorio-ia/index.ts` | Restringir origem CORS para o domínio oficial (`novoforteflex.vercel.app`) em produção. |
| **BAIXO** | RBAC atual possui apenas 6 roles (`admin`, `industrial_manager`, `sector_manager`, `director`, `operator`, `ti`) | `profiles_role_check` | Expandir gradualmente para PCP, Qualidade, Manutenção, Comercial, Financeiro, Analista BI, Auditor e TV. |
