# Operação industrial em 16/12/2026

O Iniflex continua responsável pelas quantidades oficiais. A tela Diário de execução registra atividade por usuário e operação aberta. Início, pausa com motivo, retomada e encerramento usam horário do banco. Encerrar não altera o ERP. O diário não alimenta o OEE nem registra perdas ou quilos. A equipe administrativa vê os últimos 40 eventos e cada operador vê os seus. O histórico local de treinamento não é importado.

## Histórico
Em outubro de 2026 a API alimenta os dias 1 e 2. A partir do dia 3 foram reativadas as linhas do relatório real. A correção pontual está em recupera_outubro_sem_sobreposicao.sql e já foi executada. Não reaplicar. Antes de reimportar outubro, conciliar as chaves, horários e pesos por máquina e dia numa área separada. O importador pode ignorar dias com relatório ativo. Preparar a troca em transação e conferir as quatro tabelas antes de remover qualquer cobertura. Os totais ativos de produção em kg são 35.713,05 na 101, 21.255,80 na 201, 2.695,20 na 301, 7.718,20 na 501 e 24.081,95 na 502. Os relatórios diários não entram no ranking individual.

## Homologação pendente
Na próxima execução real, conferir perfil, etapa, pausa, retomada e encerramento em dois dispositivos. Verificar que não houve duplicação no Iniflex e que o histórico de outro operador é restrito. Conferir o comando EXP_AP_PARADA_V1 na origem com a equipe da fábrica. Não interpretar consultas vazias como disponibilidade integral. Resolver vínculos de perdas mediante horário e OP confirmados. A OP 11560 segue sem tempo planejado válido. As demais máquinas exigem turnos e metas próprios para liberar ranking.

## Reversão
Para retirar o diário, reverter a interface e revogar EXECUTE da função mes_log_transition(text,text,bigint,text) de authenticated, preservando a tabela. Não reabilitar treinamento em operação. A correção histórica é independente do diário.
