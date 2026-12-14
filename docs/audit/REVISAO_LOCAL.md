# ForteFlex | Revisão local de 14/12/2026

## Escopo e evidência
Arquivo de 7.669.929 bytes. Leitura seletiva do código, documentos e SQL. Cópia de ensaio sem .env, histórico Git, logs ou exportações do agente. Não foi validado o estado do Git, da instalação publicada ou do ambiente industrial. Os seis documentos anteriores em docs/audit e as matrizes em docs/reference são insumos históricos. As declarações de conclusão não equivalem a homologação. Não foram confrontados manuais oficiais atuais nem todas as telas com dados reais.

## Arquitetura e preservação
React, Vite e TypeScript. vercel.json redireciona a SPA para index.html. O servidor local em server.ts não comprova execução na Vercel. Preservar contratos, controles de acesso e IDs de rotas. Manter captura no agente, persistência e permissões no Supabase, transformação em funções puras, apresentação nos componentes. Evitar migração de framework. Há 27 chamadas lazy em App.tsx. O pacote principal ainda excede 500 kB. Medir carregamento em rede da fábrica antes de dividir bibliotecas. Validar contraste nos dois temas, navegação por teclado, celular e TV em homologação.

## Cobertura verificada no código
|Referência|Evidência|Pendência e teste|
|---|---|---|
|Autoflex MES|ProductionForm, DowntimeModule, LossesModule e ResourcePanelView|Conferir ciclo completo de OP com pausa e retomada, sem duplicação. Dados periódicos não comprovam tempo real.|
|Autoflex eficiência|engine, overview, extrusion, operators|Conciliar tempos de máquina e rateio entre operadores em turno compartilhado. Separar IROG e IEO.|
|Iniflex BI|BoardView, ParetoChart, DashboardBuilderView|Comparar totais por OP com origem e testar visibilidade por perfil. Estimativa econômica não substitui custo contábil.|
|BI corporativo|EXP_PEDIDO_V1 no agente|Identificação do cliente não comprova receita. Faltam contratos de itens, notas, finanças, saldos e compras.|
|APS|ApsPlanningView e aps.ts|Testar restrições de calendário e carga sem alterar programação do ERP. Gantt e sequenciamento oficial não confirmados.|
|IA e IoT|relatorio-ia e PlatformHubView|Validar autorização e minimização de dados antes de IA externa. Hub não comprova telemetria de campo.|

## Riscos e controles
- sync.mjs pertence ao pacote, apesar da descrição como externo. Sete identificadores EXP para produção, parada, perda, motivos, produtos, OPs e pedidos. Conferir última carga, duplicidade por chave e reconciliação por período antes de reprocessar. Não executar o agente nesta revisão.
- Há 28 arquivos em supabase/migrations. Comparar versões efetivamente aplicadas e permissões por perfil em base isolada. Não aplicar em lote. A presença de SQL não garante RLS efetiva. Verificar negação de acesso cruzado entre perfis, inclusive nas RPCs e Edge Function.
- src/lib/supabase.ts tem destino padrão mesmo sem .env. Usar projeto de teste explicitamente isolado antes de abrir o aplicativo com login. Chave anônima não é chave administrativa. O RAR inclui arquivos de ambiente. Restringir circulação e revisar segredos se houve compartilhamento indevido.
- DataQualityView consome production_records e usa produced_quantity como peso. Confirmar unidade e granularidade por fonte antes de interpretar esse diagnóstico como auditoria de eventos. Paradas sem data ficam fora do filtro temporal. Padrões são do catálogo geral. Classificação por texto não certifica aprovação. Conferir também o tratamento de espaços no motor de IROG antes de qualquer mudança de fórmula.
- Testes automatizados locais em Node 24, instalação pelo lockfile com scripts desabilitados. Antes 95/95, depois 97/97. TypeScript e build passaram. Sem ensaio de autenticação, RLS, integração, deploy ou operação real. Nenhuma migration ou fórmula industrial alterada.

## Piloto 101 e sequência
Abrir Conferencia101.html offline. Testados no Chromium os estados pendente, dentro da tolerância e divergente com referência zero. Comparar período fechado no horário de São Paulo e mesma regra de turno. Validar recurso, calendário, intervalos, pesos, tempos, unidades, perdas, paradas, OP, operadores, rateio e metas. Confrontar referência manual e relatórios disponíveis. Registrar divergências e aprovação da Engenharia. P90 continua provisório. A meta da OP para IEO não equivale a um padrão nominal da máquina.

Prioridade imediata nas fases 04 a 06. Após aceite da 101, expandir MES e painéis por recurso (07 a 09). Contratar internamente definições de fatos, dimensões e permissões antes de BI departamental (10 a 13). Verificar APS, custos, TV e IA existentes por cenário (14 a 18). Segurança, desempenho e aceite por perfil precedem publicação (19 a 21). A lista antiga NEXT_ACTIONS repetia etapas presentes. O roteiro completo permanece como especificação, sem alegação de conclusão integral.
