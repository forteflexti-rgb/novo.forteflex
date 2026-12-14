# AUDITORIA GERAL DO PROJETO (`PROJECT_AUDIT.md`)

**Data da Auditoria:** 2026-12-14  
**Repositório:** `c:\Desenvolvimento\novo.forteflex`  
**Branch Atual:** `fase-4b-ieo` (11 commits à frente de `origin/fase-4b-ieo`)  
**Alterações Locais Pendentes:**
- `M supabase/migrations/20261202_fase4a_ieo_extrusora.sql`
- `A supabase/migrations/20261203_fase4b_uniao_tempo_production_records.sql`

## 1. Stack Tecnológica Real (Verificada em `package.json`)
- **Frontend:** React `19.0.1` + Vite `8.3.0` + TypeScript `7.0.2` + Tailwind CSS `4.3.3` (**SPA Vite**, não Next.js).
- **Roteamento:** Estado controlado em `src/App.tsx` e `src/components/LayoutShell.tsx` (`AppRoute` com 27 rotas), sem `react-router` ou Next App Router.
- **Hospedagem:** Vercel (`vercel.json` com rewrite SPA `"/(.*)" -> "/index.html"`).
- **Backend Primário (Produção):** Supabase (`@supabase/supabase-js ^2.119.2`) + Edge Function `supabase/functions/relatorio-ia/index.ts` (Deno + `@google/genai@2`).
- **Backend Secundário (Local/Legado):** Express `^4.21.2` (`server.ts`) + SQLite (`better-sqlite3 ^13.2.0` em `data/forteflex.db`).
- **Gráficos & Exportação:** `recharts ^3.11.0`, `lucide-react ^0.546.0`, `jspdf ^4.2.1`, `jspdf-autotable ^5.0.9`, `xlsx ^0.18.5`.

## 2. Baseline de Qualidade Executado (2026-12-14)
- **`npm test`:** **90/90 testes aprovados** (`347.5ms`) cobrindo 13 arquivos `.test.ts`.
- **`npm run lint` (`tsc --noEmit`):** **0 erros**.
- **`npm run build` (`vite build`):** **Aprovado em 2.17s** (aviso de chunk principal > 500 kB: `2,462.51 kB`, necessita code-splitting futuro).

## 3. Variáveis de Ambiente Necessárias (Nomes Apenas)
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `GEMINI_API_KEY` (usada na Edge Function `relatorio-ia`)
- `APP_URL`
- `JWT_SECRET` (usada apenas no `server.ts` local)

## 4. Débitos Técnicos Identificados
1. **Bundle monolítico:** `dist/assets/index-*.js` com `2.46 MB` sem lazy loading por rota (`React.lazy`).
2. **Arquitetura dual (Supabase vs Express/SQLite):** `server.ts` e `data/forteflex.db` possuem apenas 10 tabelas legadas e não refletem as 26 migrations IROG/IEO/IA do Supabase.
3. **Agente `fabrica-01` externo ao repositório:** O código-fonte do agente local que consulta o Iniflex não está versionado neste repositório.
4. **Credenciais fallback em código:** `src/lib/supabase.ts` mantém `DEFAULT_SUPABASE_URL` e `DEFAULT_SUPABASE_ANON_KEY` hardcoded como fallback.
5. **Módulos corporativos ainda não iniciados:** BI Comercial, Financeiro, Custos, Estoque, Compras, Logística, PCP/APS (Gantt/simulação), Qualidade (CEP/inspeções), Manutenção (MTBF/MTTR), Energia e IoT/Automação.
