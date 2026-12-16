create or replace function public.componentes_op(p_op text)
returns table (etapa text, sequencia text, item text, versao text, deposito text, quantidade text, total text)
language plpgsql stable security definer set search_path = '' as $$
begin
 if not exists(select 1 from public.profiles where id=auth.uid() and is_active and role in ('admin','director')) then
   raise exception 'Acesso restrito' using errcode='42501';
 end if;
 if p_op is null or p_op !~ '^[0-9]{1,20}$' then raise exception 'OP inválida'; end if;
 if (select count(*) from public.iniflex_raw_records r where r.command='EXP_ORDEM_PRODUCAO_V1' and r.empresa=1 and r.payload->>'ordem_producao'=p_op)>1 then
    raise exception 'Mais de uma versão da OP. Confira no Iniflex.';
 end if;
 return query select c->>'etapa_aplicacao', c->>'seq_componente', c->>'componente', c->>'versao',
 c->>'deposito_baixa', c->>'quantidade_aplicada', c->>'total_aplicado'
 from public.iniflex_raw_records r
 cross join lateral jsonb_path_query(r.payload,'strict $.**.componentes[*]'::jsonpath,'{}',true) with ordinality as t(c,pos)
 where r.command='EXP_ORDEM_PRODUCAO_V1' and r.empresa=1 and r.payload->>'ordem_producao'=p_op
 order by pos;
end $$;
revoke all on function public.componentes_op(text) from public, anon;
grant execute on function public.componentes_op(text) to authenticated;
