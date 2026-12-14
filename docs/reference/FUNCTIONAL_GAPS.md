# LACUNAS FUNCIONAIS E DE CONHECIMENTO (`FUNCTIONAL_GAPS.md`)

**Data:** 2026-12-14

## 1. Lacunas de Documentação Externa (Autoflex / Projedata)
1. **Regra oficial de cálculo IROG/OEE da Projedata:** Necessário validar com manual interno do Autoflex se há diferenças específicas de arredondamento, tratamento de setup ou microparadas.
2. **Significado exato dos campos brutos da API Iniflex:**
   - `seq_apontamento_rateio`
   - `quant_pessoas`
   - Confirmar se existem outros campos em `EXP_AP_PRODUCAO_V1` para identificar apontamentos em paralelo (múltiplas saídas na extrusora).
3. **Endpoints Projedata para BI corporativo:** Necessário consultar `https://projedata-api.apidog.io/` e confirmar com o administrador quais chaves/comandos estão liberados no contrato da ForteFlex para Estoque, Compras, Vendas, Faturamento, Financeiro e Custos.

## 2. Lacunas Industriais Internas (ForteFlex)
1. **Reconciliação de turnos vs. `420 min`:** Extrusora 101 já foi atualizada na Fase 4C (`501/430/509` = `1.440 min/dia`), mas impressora (`201`), corte e solda (`501`, `502`) e rebobinadeira (`301`) ainda precisam de validação dos horários reais sem/com intervalo e turnos dedicados de IEO.
2. **Capacidades nominais da Engenharia (`resource_standards`):** Substituir padrões estatísticos provisórios (`P90`) por padrões homologados pela Engenharia.
3. **Metas (`production_goals`):** Cadastrar metas formais por fábrica, setor e máquina.
4. **Fatores de conversão técnica (`mt <-> kg`):** Cadastrar gramatura/espessura/largura na ficha técnica para conversões válidas sem estimativas.
5. **Infraestrutura IoT:** Máquinas ainda sem rede Ethernet/CLPs inventariados.
