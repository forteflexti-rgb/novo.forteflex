# PLANO MESTRE DE IMPLEMENTAÇÃO (`MASTER_PLAN.md`)

**Plataforma:** ForteFlex Intelligence Platform (`novo.forteflex`)  
**Estratégia:** Evolução incremental sobre a arquitetura React/Vite + Supabase existente (monólito modular), preservando todas as funcionalidades em operação e o agente `fabrica-01`.

## Fases de Execução

| Fase | Escopo | Status |
| :--- | :--- | :--- |
| **FASE 00** | Auditoria integral somente leitura (`docs/audit/*`) | **CONCLUÍDA** (2026-12-14) |
| **FASE 01** | Matriz de cobertura Autoflex, Iniflex BI, APS e API Projedata (`docs/reference/*`) | **CONCLUÍDA** (2026-12-14) |
| **FASE 02** | Arquitetura definitiva, plano de preservação e governança (`CLAUDE.md`, `docs/implementation/*`) | **CONCLUÍDA** (2026-12-14) |
| **FASE 03** | Design system unificado (tema claro/escuro, componentes base, code-splitting, navegação modular) | Pendente |
| **FASE 04** | Central de Integração & Qualidade dos Dados (painel de saúde do agente, quarentena lógica, reconciliação) | Pendente |
| **FASE 05** | Motor Central de Cálculos & Dicionário de Indicadores (catálogo único versionado + IROG/OEE/TEEP/IEO) | Pendente |
| **FASE 06** | Homologação oficial da Extrusora Carnevalli 101 (padrões de engenharia, metas, comparação manual/ERP) | Pendente |
| **FASE 07** | MES Operacional completo (máquina de estados, setups SMED, consumo/lotes, pesagem, qualidade, manutenção) | Pendente |
| **FASE 08** | Dashboards Industriais & Detalhamento por Máquina (timeline, desvios, comparação entre turnos/produtos) | Pendente |
| **FASE 09** | Expansão para recursos `201`, `301`, `501`, `502` (turnos dedicados, calendários e padrões oficiais) | Pendente |
| **FASE 10** | Data Warehouse (Camadas Bronze / Silver / Gold) e Camada Semântica | Pendente |
| **FASE 11** | BI Departamental (Executivo, Comercial, Financeiro, Custos, Estoque, Compras, Logística, Pessoas) | Pendente (dependente de novos endpoints Projedata) |
| **FASE 12** | Construtor Visual de Dashboards (grid drag-and-drop + linguagem segura por AST) | Pendente |
| **FASE 13** | Construtor de Relatórios & Agendamentos server-side | Pendente |
| **FASE 14** | PCP e APS Analytics (Gantt por recurso, carga máquina, gargalos, simulações isoladas) | Pendente |
| **FASE 15** | Custos & Inteligência Econômica (custo por kg/OP/parada/perda, margem de contribuição) | Pendente |
| **FASE 16** | TV Industrial & Gestão Visual (painéis dedicados por setor, rotação, status de conexão) | Pendente |
| **FASE 17** | Preparação para Automação Industrial / IoT (adaptadores somente leitura, heartbeat, buffer local) | Pendente (bloqueada por infraestrutura física) |
| **FASE 18** | ForteFlex IA Avançada (anomalias, previsões validadas, explicabilidade, controle de custos) | Pendente |
| **FASE 19** | Segurança (RBAC granular, RLS estendido), Performance e Observabilidade | Pendente |
| **FASE 20** | Homologação Integral | Pendente |
| **FASE 21** | Preparação de Publicação em Produção | Pendente |
