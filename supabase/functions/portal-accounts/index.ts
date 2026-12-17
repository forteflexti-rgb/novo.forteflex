import { createClient } from 'npm:@supabase/supabase-js@2';
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
};
Deno.serve(async (req) => {
  const reply = (problem?: string) => Response.json({ problem }, { headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply('Método inválido');
  try {
    const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const {
      data: { user },
    } = await client.auth.getUser(req.headers.get('authorization')?.replace(/^Bearer /i, '') || '');
    if (!user) return reply('SESSION_EXPIRED');
    const { data: actor } = await client
      .from('profiles')
      .select('role,is_active,password_required_at')
      .eq('id', user.id)
      .single();
    if (!actor?.is_active) return reply('Conta indisponível');
    const input = await req.json();
    const valid = (value: unknown) =>
      typeof value === 'string' && value.trim().length >= 10 && new TextEncoder().encode(value).length <= 72;
    if (input.action === 'rotate') {
      if (!actor.password_required_at) return reply();
      if (!valid(input.password)) return reply('Use pelo menos 10 caracteres e até 72 bytes.');
      const response = await fetch(Deno.env.get('SUPABASE_URL') + '/auth/v1/user', {
        method: 'PUT',
        headers: {
          apikey: Deno.env.get('SUPABASE_ANON_KEY')!,
          Authorization: req.headers.get('authorization')!,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ password: input.password }),
      });
      if (!response.ok) {
        const result = await response.json();
        if (response.status === 401) return reply('SESSION_EXPIRED');
        return reply(
          result.code === 'same_password' || result.error_code === 'same_password'
            ? 'A nova senha precisa ser diferente da atual.'
            : 'Senha recusada. Use outra senha ou entre novamente.',
        );
      }
      const done = await client
        .from('profiles')
        .update({ password_required_at: null })
        .eq('id', user.id)
        .eq('password_required_at', actor.password_required_at)
        .select('id')
        .single();
      return reply(
        done.error
          ? 'Senha alterada. Entre novamente com a nova senha para conferir a pendência.'
          : undefined,
      );
    }
    if (actor.role !== 'admin' || actor.password_required_at)
      return reply('Apenas administradores ativos com senha atualizada');
    const { id, username, full_name, role, sector_id, permissions, password, is_active } = input;
    if (input.action === 'delete' && (!id || id === user.id))
      return reply('Você não pode excluir sua própria conta.');
    if (id !== undefined) {
      if (typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))
        return reply('Identificador inválido');
      const { data: target, error } = await client
        .from('profiles')
        .select('id,is_master,username,deleted_at')
        .eq('id', id)
        .single();
      if (error || !target || target.deleted_at) return reply('Conta não localizada ou já excluída.');
      if (input.action === 'delete') {
        if (target.is_master || target.id === user.id) return reply('Conta protegida.');
        if (input.confirmation !== target.username) return reply('Digite o login exato da conta.');
        const removed = await client.auth.admin.deleteUser(target.id, true);
        if (removed.error)
          return reply('Não foi possível excluir a conta. Verifique se existem arquivos vinculados.');
        const archived = await client
          .from('profiles')
          .select('deleted_at,is_active')
          .eq('id', target.id)
          .single();
        if (!archived.data?.deleted_at || archived.data.is_active)
          return reply('Confira o estado da conta antes de repetir a operação.');
        return reply();
      }
      if (
        target.is_master &&
        (target.id !== user.id ||
          role !== 'admin' ||
          is_active !== undefined ||
          permissions?.custom_menu ||
          permissions?.communication === false ||
          permissions?.direct === false ||
          !permissions?.can_create_records)
      )
        return reply('Conta Admin Master protegida.');
    }
    if (id === user.id && (role !== 'admin' || is_active !== undefined))
      return reply('Você não pode remover seu próprio acesso');
    if (id && typeof is_active === 'boolean') {
      const { error } = await client.auth.admin.updateUserById(id, {
        ban_duration: is_active ? 'none' : '876000h',
      });
      if (error) return reply('Falha ao atualizar o bloqueio');
      const result = await client.from('profiles').update({ is_active }).eq('id', id).select('id').single();
      return reply(result.error ? 'Confira o status do perfil e tente novamente' : undefined);
    }
    if (
      !['admin', 'operator', 'director', 'industrial_manager', 'sector_manager', 'ti'].includes(role) ||
      !full_name?.trim() ||
      !permissions ||
      Object.values(permissions).some((v) => typeof v !== 'boolean') ||
      (role === 'sector_manager' && !sector_id)
    )
      return reply('Confira nome, perfil, setor e permissões');
    if ((!id || password !== undefined) && !valid(password))
      return reply('Use pelo menos 10 caracteres e até 72 bytes.');
    const invite = input.send_invite === true;
    const contact = typeof input.contact_email === 'string' ? input.contact_email.trim().toLowerCase() : '';
    if (
      (invite && (!contact || id)) ||
      (contact &&
        (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(contact) ||
          contact.length > 254 ||
          contact.endsWith('.invalid')))
    )
      return reply('Confira o e-mail de contato.');
    const fields = {
      ...(invite || typeof input.require_password_change === 'boolean'
        ? { password_required_at: invite || input.require_password_change ? new Date().toISOString() : null }
        : {}),
      full_name: full_name.trim(),
      role,
      permissions,
      sector_id: sector_id || null,
    };
    if (!id) {
      const login = username.trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9._-]{1,38}[a-z0-9]$/.test(login) || login.includes('..'))
        return reply(
          'Use de 3 a 40 caracteres com letras sem acento, números, ponto, hífen ou sublinhado. Comece e termine com letra ou número.',
        );
      const existing = await client
        .from('profiles')
        .select('id')
        .ilike('username', login.replaceAll('_', '\\_'))
        .limit(1);
      if (existing.error) return reply('Falha ao verificar a disponibilidade do login.');
      if (existing.data.length) return reply('Este usuário já existe. Escolha outro login.');
      const uid = crypto.randomUUID();
      const staged = await client
        .from('portal_provisioning')
        .insert({ id: uid, payload: { ...fields, username: login, contact_email: contact } });
      if (staged.error) return reply('Não foi possível preparar o cadastro. Tente novamente.');
      try {
        const { data, error } = await client.auth.admin.createUser({
          id: uid,
          email: login + '@login.invalid',
          email_confirm: true,
          password,
        });
        if (error) {
          console.error('portal-create', error.status, error.code);
          if (error.code === 'email_exists' || error.code === 'user_already_exists')
            return reply('Este login já está cadastrado.');
          if (error.code === 'weak_password') return reply('Senha fraca. Escolha uma senha mais forte.');
          return reply('Falha ao criar o usuário. Código ' + (error.code || error.status));
        }
        if (data.user.id !== uid) return reply('Confira o cadastro antes de tentar novamente.');
        if (invite) {
          const subject = 'Primeiro acesso ao portal Forteflex';
          const text = [
            'Olá!',
            '',
            'Sua conta no portal Forteflex foi criada.',
            '',
            'Acesse https://novoforteflex.vercel.app/',
            'Usuário — ' + login,
            'Senha temporária — ' + password,
            '',
            'Ao entrar pela primeira vez, escolha uma nova senha pessoal com pelo menos 10 caracteres. A troca é obrigatória para acessar o painel.',
            '',
            'Não compartilhe esta mensagem. Se você não reconhece o cadastro, avise a equipe de TI.',
          ].join('\r\n');
          const key = Deno.env.get('RESEND_API_KEY')?.trim();
          const from = Deno.env.get('PORTAL_MAIL_FROM')?.trim();
          const response = (body: object) =>
            Response.json(body, { headers: { ...headers, 'Cache-Control': 'no-store' } });
          let reason = 'O provedor não confirmou o envio. Confira antes de reenviar.';
          if (key && from) {
            // Reuse the same idempotency key if the first response was lost.
            for (let attempt = 0; attempt < 2; attempt++) {
              if (attempt) await new Promise(resolve => setTimeout(resolve, 1000));
              try {
                const sent = await fetch('https://api.resend.com/emails', {
                  method: 'POST',
                  headers: {
                    Authorization: 'Bearer ' + key,
                    'Content-Type': 'application/json',
                    'Idempotency-Key': 'welcome-' + uid,
                  },
                  body: JSON.stringify({ from, to: [contact], subject, text }),
                  signal: AbortSignal.timeout(7000),
                });
                if (sent.ok) return response({ delivery: 'accepted' });
                if (sent.status === 429 || sent.status >= 500) continue;
                reason = sent.status === 401
                  ? 'O Resend recusou a chave de API. Confira RESEND_API_KEY.'
                  : 'O Resend recusou o envio (HTTP ' + sent.status + '). Confira o destinatário e o domínio verificado de PORTAL_MAIL_FROM.';
                break;
              } catch {
                // The provider may already have accepted the request.
              }
            }
          }
          return response({
            reason: key && from ? reason : undefined,
            delivery: key && from ? 'unconfirmed' : 'manual',
            draft: { to: contact, subject, text },
          });
        }
        return reply();
      } finally {
        await client.from('portal_provisioning').delete().eq('id', uid);
      }
    }
    const result = await client.from('profiles').update(fields).eq('id', id).select('id').single();
    if (result.error) return reply('Não foi possível atualizar o perfil');
    if (input.contact_email !== undefined) {
      const saved = contact
        ? await client.from('portal_contacts').upsert({ profile_id: id, email: contact })
        : await client.from('portal_contacts').delete().eq('profile_id', id);
      if (saved.error)
        return reply('Perfil salvo. O e-mail não foi atualizado. Confira o endereço e salve novamente.');
    }
    if (password) {
      const { error } = await client.auth.admin.updateUserById(id, {
        password,
      });
      if (error) return reply('Perfil salvo. Senha recusada, escolha outra senha.');
    }
    return reply();
  } catch {
    return reply('Não foi possível concluir a solicitação');
  }
});
