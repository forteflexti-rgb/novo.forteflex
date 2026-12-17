import { createClient } from 'npm:@supabase/supabase-js@2';
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, apikey, x-client-info, content-type',
};
Deno.serve(async (req) => {
  const reply = (problem?: string) => Response.json({ problem }, { headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply('Método inválido');
  try {
    const client = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const {
      data: { user },
    } = await client.auth.getUser(
      req.headers.get('authorization')?.replace(/^Bearer /i, '') || '',
    );
    if (!user) return reply('Entre novamente');
    const { data: actor } = await client
      .from('profiles')
      .select('role,is_active')
      .eq('id', user.id)
      .single();
    if (actor?.role !== 'admin' || !actor.is_active)
      return reply('Somente administradores ativos');
    const {
      id,
      username,
      full_name,
      role,
      sector_id,
      permissions,
      password,
      is_active,
    } = await req.json();
    if (id === user.id && (role !== 'admin' || is_active !== undefined))
      return reply('Você não pode remover seu próprio acesso');
    if (id && typeof is_active === 'boolean') {
      const { error } = await client.auth.admin.updateUserById(id, {
        ban_duration: is_active ? 'none' : '876000h',
      });
      if (error) return reply('Falha ao atualizar o bloqueio');
      const result = await client
        .from('profiles')
        .update({ is_active })
        .eq('id', id)
        .select('id')
        .single();
      return reply(
        result.error
          ? 'Confira o status do perfil e tente novamente'
          : undefined,
      );
    }
    if (
      ![
        'admin',
        'operator',
        'director',
        'industrial_manager',
        'sector_manager',
        'ti',
      ].includes(role) ||
      !full_name?.trim() ||
      !permissions ||
      Object.values(permissions).some((v) => typeof v !== 'boolean') ||
      (role === 'sector_manager' && !sector_id)
    )
      return reply('Confira nome, perfil, setor e permissões');
    if (
      (!id || password !== undefined) &&
      (typeof password !== 'string' ||
        password.length < 10 ||
        password.length > 72)
    )
      return reply('Use uma senha de 10 a 72 caracteres');
    const fields = {
      full_name: full_name.trim(),
      role,
      permissions,
      sector_id: sector_id || null,
    };
    if (!id) {
      const login = username.trim().toLowerCase();
      if (
        !/^[a-z0-9][a-z0-9._-]{1,38}[a-z0-9]$/.test(login) ||
        login.includes('..')
      )
        return reply(
          'Use de 3 a 40 caracteres com letras sem acento, números, ponto, hífen ou sublinhado. Comece e termine com letra ou número.',
        );
      const { error } = await client.auth.admin.createUser({
        email: login + '@login.invalid',
        email_confirm: true,
        password,
        app_metadata: { portal: { ...fields, username: login } },
      });
      return reply(
        error
          ? 'Cadastro recusado. Confira se o login está disponível, a senha e o setor.'
          : undefined,
      );
    }
    const result = await client
      .from('profiles')
      .update(fields)
      .eq('id', id)
      .select('id')
      .single();
    if (result.error) return reply('Não foi possível atualizar o perfil');
    if (password) {
      const { error } = await client.auth.admin.updateUserById(id, {
        password,
      });
      if (error)
        return reply('Perfil salvo. Senha recusada, escolha outra senha.');
    }
    return reply();
  } catch {
    return reply('Não foi possível concluir a solicitação');
  }
});
