-- Histórico permanente da IA (pedido do André, 04/12/2026): todo relatório e todo cálculo
-- pedido fica salvo para verificação.
--
-- * ai_reports: ninguém apaga pelo sistema; depois de concluído (pronto/erro) o registro não
--   muda mais (a Edge Function só atualiza enquanto está "gerando").
-- * Administração, TI e diretoria veem os pedidos de todos; os demais, só os próprios.
-- * custom_formulas: "excluir" vira ARQUIVAR (active = false, com quem e quando); a fórmula
--   continua no banco.

drop policy if exists "ai_reports_delete" on public.ai_reports;
revoke delete on public.ai_reports from authenticated;

drop policy if exists "ai_reports_update" on public.ai_reports;
create policy "ai_reports_update" on public.ai_reports for update
  using (public.can_use_ai_reports() and created_by = auth.uid() and status = 'gerando')
  with check (created_by = auth.uid());

drop policy if exists "ai_reports_select" on public.ai_reports;
create policy "ai_reports_select" on public.ai_reports for select
  using (public.can_use_ai_reports() and (created_by = auth.uid() or public.current_app_role() in ('admin', 'ti', 'director')));

alter table public.custom_formulas add column if not exists archived_at timestamptz;
alter table public.custom_formulas add column if not exists archived_by uuid references public.profiles(id);

drop policy if exists "custom_formulas_delete" on public.custom_formulas;
revoke delete on public.custom_formulas from authenticated;
