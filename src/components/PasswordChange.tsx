import { supabase } from '../lib/supabase';
import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { manageAccount } from '../lib/api';
export default function PasswordChange() {
  const { user, logout, refreshUser } = useAuth();
  const [password, P] = useState(''),
    [confirm, C] = useState(''),
    [error, E] = useState(''),
    [busy, B] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) return E('As senhas não coincidem.');
    if (password.trim().length < 10 || new TextEncoder().encode(password).length > 72)
      return E('Use pelo menos 10 caracteres e até 72 bytes.');
    B(true);
    E('');
    try {
      if (user?.password_required_at) {
        await manageAccount({ action: 'rotate', password });
      } else {
        const { data } = await supabase!.auth.getSession();
        if (data.session?.user.id !== user?.id) throw new Error('Sessão inválida. Solicite um novo link.');
        const { error } = await supabase!.auth.updateUser({ password });
        if (error)
          throw new Error(
            error.code === 'same_password'
              ? 'Escolha uma senha diferente da atual.'
              : 'Não foi possível salvar a senha. Verifique o link e tente novamente.',
          );
      }
      await refreshUser();
    } catch (e: any) {
      E(e.code === 'SESSION_EXPIRED' ? 'Sessão expirada. Saia e entre novamente.' : e.message);
    } finally {
      B(false);
    }
  }
  return (
    <main className="min-h-dvh grid place-items-center bg-slate-100 p-4">
      <form
        onSubmit={save}
        className="w-full max-w-md bg-white rounded-2xl shadow-lg p-6 space-y-4 text-slate-900"
      >
        <h1 className="text-xl font-bold">Crie sua senha pessoal</h1>
        <p className="text-sm">
          Para entrar como <b>{user?.username}</b>, escolha uma senha diferente da atual com pelo menos 10
          caracteres.
        </p>
        {error && (
          <p role="alert" className="text-red-800">
            {error}
          </p>
        )}
        <label className="block">
          Nova senha
          <input
            className="block w-full border p-3 rounded-lg"
            required
            type="password"
            autoComplete="new-password"
            minLength={10}
            maxLength={72}
            value={password}
            onChange={(e) => P(e.target.value)}
          />
        </label>
        <label className="block">
          Confirme a nova senha
          <input
            className="block w-full border p-3 rounded-lg"
            required
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => C(e.target.value)}
          />
        </label>
        <button className="w-full p-3 bg-teal-800 rounded-lg text-white" disabled={busy}>
          {busy ? 'Salvando…' : 'Salvar senha e entrar'}
        </button>
        <button type="button" className="w-full text-sm" disabled={busy} onClick={logout}>
          Sair
        </button>
      </form>
    </main>
  );
}
