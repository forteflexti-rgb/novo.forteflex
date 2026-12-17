import { ScreenPermissions } from './ScreenPermissions';
import { routeIds } from '../../lib/navigation';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Mail,
  Trash2,
  UserPlus,
  Shield,
  ShieldOff,
  Pencil,
  X,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import type { CatalogData, UserPermissions, UserProfile, UserRole } from '../../types';

interface AdminUsersViewProps {
  catalog: CatalogData;
  onCatalogUpdated: () => void;
}

const DEFAULT_PERMISSIONS: UserPermissions = {
  can_create_records: true,
  can_edit_own_records: true,
  can_view_own_records: true,
  can_view_sector_records: false,
  can_export_own_records: false,
};

/** Nomes dos perfis aceitos pelo Supabase (profiles_role_check). */
const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrador',
  industrial_manager: 'Gestor Industrial',
  sector_manager: 'Gestor de Setor',
  director: 'Diretoria',
  operator: 'Operador de Produção',
  ti: 'TI',
};

export function AdminUsersView({ catalog, onCatalogUpdated }: AdminUsersViewProps) {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [tab, setTab] = useState(0);
  const dialog = React.useRef<HTMLDialogElement>(null);
  const [modalOpen, setModalOpen] = useState(false);
  useEffect(() => {
    if (!modalOpen) return;
    const node = dialog.current!;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    node.showModal();
    return () => {
      node.close();
      document.body.style.overflow = previous;
    };
  }, [modalOpen]);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [filter, setFilter] = useState('');
  const [contact, setContact] = useState('');
  const [invite, setInvite] = useState(false);
  const [draft, setDraft] = useState<{ to: string; subject: string; text: string } | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const draftRef = React.useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!draft) return;
    const node = draftRef.current!;
    node.showModal();
    return () => node.close();
  }, [draft]);
  const [rotate, setRotate] = useState(true);
  const [reauth, askAuth] = useState(false);
  const [confirmation, confirm] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('operator');
  const [sectorId, setSectorId] = useState('');
  const [permissions, setPermissions] = useState<UserPermissions>(DEFAULT_PERMISSIONS);
  const [newSector, showSector] = useState(false);
  const [creating, setCreating] = useState(false);
  const [code, C] = useState('');
  const [name, N] = useState('');
  const [added, add] = useState<{ id: string; name: string; code: string }[]>([]);
  const sectors = [...catalog.sectors, ...added.filter((a) => !catalog.sectors.some((s) => s.id === a.id))];
  function resetSector() {
    showSector(false);
    C('');
    N('');
  }
  async function createSector() {
    const data = { code: code.trim().toUpperCase(), name: name.trim() };
    if (!data.code || !data.name) return setError('Informe o código e o nome do setor.');
    if (
      sectors.some(
        (s) =>
          s.code.trim().toUpperCase() === data.code ||
          s.name.trim().toUpperCase() === data.name.toUpperCase(),
      )
    )
      return setError('Código ou nome já cadastrado. Selecione o setor existente.');
    setCreating(true);
    setError(null);
    try {
      const { id } = await api.createSector(data);
      add((prev) => [...prev, { id, ...data }]);
      setSectorId(id);
      resetSector();
      onCatalogUpdated();
    } catch {
      setError('Não foi possível cadastrar o setor. Confira o código e tente novamente.');
    } finally {
      setCreating(false);
    }
  }
  const [saving, setSaving] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getUsers();
      setUsers(res.users);
    } catch (err: any) {
      setError(err.message || 'Erro ao carregar usuários.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  type Template = { name: string; role: UserRole; permissions: UserPermissions };
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateInfo, setTemplateInfo] = useState('');
  useEffect(() => {
    if (!modalOpen) return;
    setTemplateInfo('');
    supabase?.from('portal_templates').select('*').order('name').then(({ data, error }) => {
      if (error) setTemplateInfo('Não foi possível carregar os perfis salvos.');
      else setTemplates(data || []);
    });
  }, [modalOpen]);
  async function saveTemplate() {
    const name = window.prompt('Nome do perfil para reutilizar com outros usuários')?.trim();
    if (!name || !supabase) return;
    if (name.length > 60) return setTemplateInfo('Use até 60 caracteres.');
    const item = { name, role, permissions };
    const { error } = await supabase.from('portal_templates').insert(item);
    if (error) return setTemplateInfo(error.code === '23505' ? 'Já existe um perfil com esse nome.' : 'Não foi possível salvar o perfil.');
    setTemplates(prev => [...prev, item]);
    setTemplateInfo('Perfil salvo. Salve o usuário para aplicar as permissões.');
  }

  const openCreateModal = () => {
    setRotate(true);
    askAuth(false);
    confirm('');
    setContact('');
    setInvite(true);
    setEditingUser(null);
    setFullName('');
    setUsername('');

    setPassword('');
    setRole('operator');
    setSectorId('');
    setPermissions(DEFAULT_PERMISSIONS);
    setError(null);
    resetSector();
    setTab(0);
    setModalOpen(true);
  };

  const openEditModal = (u: UserProfile) => {
    setRotate(!!u.password_required_at);
    askAuth(false);
    confirm('');
    setContact(u.contact_email || '');
    setInvite(false);
    setEditingUser(u);
    setFullName(u.full_name);
    setUsername(u.username);

    setPassword('');
    setRole(u.role);
    setSectorId(u.sector_id || '');
    setPermissions({ ...DEFAULT_PERMISSIONS, ...u.permissions });
    setError(null);
    resetSector();
    setTab(0);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newSector || creating || !routeIds({ role, permissions }).length) return;
    setError(null);
    setFeedback(null);
    setSaving(true);
    try {
      if (reauth) {
        await api.confirmAdmin(currentUser!, confirmation);
        askAuth(false);
        confirm('');
      }
      if (editingUser) {
        await api.updateUser(editingUser.id, {
          full_name: fullName,
          contact_email: contact.trim(),
          username,

          role,
          sector_id: sectorId || null,
          permissions,
          require_password_change: rotate,
          ...(password.length > 0 ? { password } : {}),
        });
        setFeedback(`Usuário ${fullName} atualizado com sucesso.`);
      } else {
        const created = await api.createUser({
          send_invite: invite,
          full_name: fullName,
          contact_email: contact.trim(),
          username,

          password: invite ? crypto.randomUUID().replaceAll('-', '').slice(0, 20) + '!Aa9' : password,
          role,
          sector_id: sectorId || null,
          permissions,
          require_password_change: rotate,
        });
        if (invite && created?.draft) {
          setCopyStatus(
            created.delivery === 'unconfirmed'
              ? created.reason || 'O provedor não confirmou o envio. Confira antes de enviar novamente.'
              : 'Envio automático indisponível. Configure RESEND_API_KEY e PORTAL_MAIL_FROM no Supabase. Por enquanto, envie o rascunho manualmente.',
          );
          setDraft(created.draft);
        }
        setFeedback(
          `Usuário ${fullName} cadastrado.` +
            (invite
              ? created?.delivery === 'accepted'
                ? ' Convite aceito pelo serviço de e-mail.'
                : ' Envio automático não confirmado.'
              : ''),
        );
      }
      setModalOpen(false);
      setPassword('');
      confirm('');
      await loadUsers();
      onCatalogUpdated();
    } catch (err: any) {
      if (err.code === 'SESSION_EXPIRED') {
        askAuth(true);
        confirm('');
      }
      setError(err.message || 'Erro ao salvar usuário.');
    } finally {
      setSaving(false);
    }
  };

  const [removing, selectRemoval] = useState<UserProfile | null>(null);
  const [typed, setTyped] = useState('');
  const [removalError, setRemovalError] = useState('');
  const removeDialog = React.useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!removing) return;
    const node = removeDialog.current!;
    node.showModal();
    return () => node.close();
  }, [removing]);
  async function removeAccount(e: React.FormEvent) {
    e.preventDefault();
    if (
      !removing ||
      saving ||
      typed !== removing.username ||
      removing.is_master ||
      removing.id === currentUser?.id
    )
      return;
    setSaving(true);
    setRemovalError('');
    setFeedback(null);
    setError(null);
    try {
      await api.deleteUser(removing.id, typed);
      selectRemoval(null);
      setUsers((prev) => prev.filter((u) => u.id !== removing.id));
      setFeedback('Conta de ' + removing.full_name + ' excluída. Histórico preservado.');
      onCatalogUpdated();
    } catch (err: any) {
      setRemovalError(err.message || 'Falha ao excluir a conta.');
    } finally {
      setSaving(false);
    }
  }
  const handleToggleActive = async (u: UserProfile) => {
    setError(null);
    setFeedback(null);
    try {
      await api.updateUser(u.id, { is_active: !u.is_active });
      setFeedback(u.is_active ? `Usuário ${u.full_name} bloqueado.` : `Usuário ${u.full_name} desbloqueado.`);
      await loadUsers();
      onCatalogUpdated();
    } catch (err: any) {
      setError(err.message || 'Erro ao alterar status do usuário.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-display font-bold text-[#0f2544]">Gestão de Usuários e Permissões</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Cadastre funcionários da produção e administradores, defina acessos e controle bloqueios.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="min-h-[42px] px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
        >
          <UserPlus className="w-4 h-4" />
          <span>Cadastrar usuário</span>
        </button>
      </div>

      <input
        type="search"
        aria-label="Buscar usuários"
        className="bg-white border rounded-lg p-3 w-full text-sm"
        placeholder="Buscar por nome, usuário, setor ou perfil"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-sm text-emerald-800">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && !modalOpen && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-center gap-2 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left max-md:[&_tr]:grid max-md:[&_tr]:grid-cols-2 max-md:[&_td]:py-1.5 max-md:[&_td:first-child]:col-span-2 max-md:[&_td:last-child]:col-span-2 max-md:[&_td]:break-words max-md:[&_tr]:py-2">
              <thead className="max-md:hidden bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Nome / Login</th>
                  <th className="px-4 py-3">Perfil</th>
                  <th className="px-4 py-3">Setor</th>
                  <th className="px-4 py-3">Permissões</th>
                  <th className="px-4 py-3">Situação</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users
                  .filter((u) =>
                    [
                      u.username,
                      u.full_name,
                      u.sector_name,
                      u.is_master ? 'Admin Master' : ROLE_LABELS[u.role],
                    ]
                      .join(' ')
                      .toLowerCase()
                      .includes(filter.trim().toLowerCase()),
                  )
                  .map((u) => {
                    const isSelf = u.id === currentUser?.id;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{u.full_name}</div>
                          <div className="text-xs font-mono text-slate-500">
                            {u.username}
                            {u.contact_email
                              ? ' · ' + u.contact_email
                              : u.email && !u.email.endsWith('@login.invalid')
                                ? ' · ' + u.email
                                : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-800 font-medium">
                          {u.is_master ? (
                            <strong className="text-teal-800">Admin Master</strong>
                          ) : (
                            (ROLE_LABELS[u.role] ?? u.role)
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600">{u.sector_name || 'Geral'}</td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          <strong>{routeIds(u).length} telas</strong> ·{' '}
                          {u.password_required_at && (
                            <span className="block text-amber-800">Troca de senha pendente</span>
                          )}
                          {u.permissions.custom_menu ? 'Personalizado' : 'Padrão do perfil'}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                              u.is_active ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {u.is_active ? (
                              <Shield className="w-3.5 h-3.5" />
                            ) : (
                              <ShieldOff className="w-3.5 h-3.5" />
                            )}
                            <span>{u.is_active ? 'Ativo' : 'Bloqueado'}</span>
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {u.is_master && !isSelf ? (
                            <span className="text-xs text-slate-500">Conta protegida</span>
                          ) : (
                            <>
                              {' '}
                              <button
                                type="button"
                                onClick={() => openEditModal(u)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-md cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>{u.is_master ? 'Editar dados e senha' : 'Editar usuário'}</span>
                              </button>
                              {!isSelf && (
                                <button
                                  type="button"
                                  onClick={() => handleToggleActive(u)}
                                  className={`ml-1 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                                    u.is_active
                                      ? 'text-red-700 hover:bg-red-50'
                                      : 'text-emerald-700 hover:bg-emerald-50'
                                  }`}
                                >
                                  {u.is_active ? 'Bloquear' : 'Desbloquear'}
                                </button>
                              )}
                              {!isSelf && !u.is_master && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTyped('');
                                    setRemovalError('');
                                    selectRemoval(u);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md px-2.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                                >
                                  <Trash2 className="h-4 w-4" />
                                  Excluir
                                </button>
                              )}
                            </>
                          )}{' '}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {removing && (
        <dialog
          ref={removeDialog}
          aria-labelledby="delete-title"
          className="m-auto w-[min(92vw,28rem)] rounded-2xl bg-white p-5 text-slate-900 backdrop:bg-slate-950/60"
          onCancel={(e) => {
            e.preventDefault();
            if (!saving) selectRemoval(null);
          }}
        >
          <form className="space-y-4 text-sm" onSubmit={removeAccount}>
            <h3 id="delete-title" className="text-lg font-bold">
              Excluir usuário?
            </h3>
            <p className="break-words">
              <strong>{removing.full_name}</strong> perderá o acesso e sairá da lista. O histórico será
              preservado e o login ficará reservado. Esta ação não pode ser desfeita no portal.
            </p>
            <p>Para suspender temporariamente, use Bloquear.</p>
            <label className="block">
              Digite <strong className="break-all">{removing.username}</strong> para confirmar
              <input
                autoComplete="off"
                required
                disabled={saving}
                className="mt-2 w-full rounded-lg border p-3"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
            </label>
            {removalError && (
              <p role="alert" className="text-red-800">
                {removalError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="rounded-lg bg-slate-100 p-3"
                disabled={saving}
                onClick={() => selectRemoval(null)}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-red-700 p-3 font-semibold text-white disabled:opacity-40"
                disabled={saving || typed !== removing.username}
              >
                {saving ? 'Excluindo…' : 'Excluir usuário'}
              </button>
            </div>
          </form>
        </dialog>
      )}
      {draft && (
        <dialog
          ref={draftRef}
          onCancel={() => setDraft(null)}
          className="m-auto w-[min(94vw,30rem)] p-5 rounded-2xl backdrop:bg-slate-950/60 text-sm space-y-4"
        >
          <h3 className="font-bold text-lg">Convite de primeiro acesso</h3>
          <p className="break-all">
            Para <b>{draft.to}</b>
          </p>
          <p role="status">{copyStatus}</p>
          <p className="text-xs text-slate-600">
            O rascunho contém uma senha temporária. Ao fechar esta janela, ela não poderá ser consultada
            novamente. Apague o arquivo após o envio.
          </p>
          <button
            type="button"
            className="bg-teal-800 text-white p-3 rounded-lg w-full"
            onClick={() => {
              const message = [
                'X-Unsent: 1',
                'To: ' + draft.to,
                'Subject: ' + draft.subject,
                'MIME-Version: 1.0',
                'Content-Type: text/plain; charset=UTF-8',
                'Content-Transfer-Encoding: 8bit',
                '',
                draft.text,
              ].join('\r\n');
              const url = URL.createObjectURL(new Blob([message], { type: 'message/rfc822' }));
              const a = document.createElement('a');
              a.href = url;
              a.download = 'convite-forteflex.eml';
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 30000);
            }}
          >
            Baixar rascunho para enviar (.eml)
          </button>
          <div className="flex justify-between">
            <button
              type="button"
              className="text-blue-700"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(draft.text);
                  setCopyStatus('Mensagem copiada. Cole no e-mail e envie ao destinatário acima.');
                } catch {
                  setCopyStatus('Use o rascunho para enviar.');
                }
              }}
            >
              Copiar mensagem
            </button>
            <button type="button" onClick={() => setDraft(null)}>
              Fechar
            </button>
          </div>
        </dialog>
      )}
      {/* Create / Edit Modal */}
      {modalOpen && (
        <dialog
          ref={dialog}
          aria-labelledby="account-heading"
          onCancel={(e) => {
            e.preventDefault();
            if (!saving && !creating) setModalOpen(false);
          }}
          className="m-auto w-full max-w-3xl max-h-none h-dvh sm:h-[min(720px,94dvh)] sm:rounded-2xl bg-white text-slate-900 shadow-xl backdrop:bg-slate-950/60 overflow-hidden p-0"
        >
          <div className="flex flex-col h-full">
            <div className="flex shrink-0 items-center justify-between px-4 py-2 sm:px-6 sm:py-3">
              <h3 id="account-heading" className="truncate text-base font-display font-bold text-[#0f2544]">
                {editingUser ? `Editar usuário: ${editingUser.full_name}` : 'Novo usuário'}
              </h3>
              <button
                type="button"
                aria-label="Fechar"
                disabled={creating || saving}
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="shrink-0 flex border-b border-slate-200 px-2 sm:px-5">
              {(editingUser?.is_master ? ['Dados'] : ['Dados', 'Permissões', 'Telas']).map((label, i) => (
                <button
                  type="button"
                  key={label}
                  aria-pressed={tab === i}
                  disabled={creating}
                  onClick={() => setTab(i)}
                  className={
                    'flex-1 sm:flex-none px-2 sm:px-5 py-2 text-sm font-semibold border-b-2 ' +
                    (tab === i
                      ? 'border-teal-700 text-teal-800 bg-teal-50'
                      : 'border-transparent text-slate-600')
                  }
                >
                  {label}
                </button>
              ))}
            </div>
            {error && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                {error}
              </div>
            )}

            <form
              className="flex flex-col flex-1 min-h-0"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                if (!form.checkValidity()) {
                  setTab(0);
                  requestAnimationFrame(() => form.reportValidity());
                  return;
                }
                if (!saving) void handleSave(e);
              }}
            >
              {reauth && (
                <label className="p-3 bg-amber-50 text-sm">
                  Senha atual do administrador ({currentUser?.username})
                  <input
                    type="password"
                    required
                    value={confirmation}
                    onChange={(e) => confirm(e.target.value)}
                    autoComplete="current-password"
                    className="block w-full bg-white border p-2 rounded"
                  />
                </label>
              )}
              <div
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6"
                hidden={tab !== 0}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Nome completo *</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Usuário (login) *</label>
                    <input
                      type="text"
                      required
                      disabled={!!editingUser}
                      autoComplete="off"
                      placeholder="Ex. ana.silva"
                      minLength={3}
                      maxLength={40}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Perfil de acesso *
                    </label>
                    <select
                      disabled={editingUser?.id === currentUser?.id}
                      value={(() => {
                        const match = templates.find(t => t.role === role &&
                          JSON.stringify(Object.entries(t.permissions).sort()) === JSON.stringify(Object.entries(permissions).sort()));
                        return match ? 'template:' + match.name : role;
                      })()}
                      onChange={(e) => {
                        const template = templates.find(t => 'template:' + t.name === e.target.value);
                        if (template) {
                          setRole(template.role);
                          setPermissions(template.permissions);
                          setTemplateInfo('Perfil aplicado — ' + template.name);
                        } else {
                          setRole(e.target.value as UserRole);
                          setPermissions(DEFAULT_PERMISSIONS);
                          setTemplateInfo('');
                        }
                      }}
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {!!templates.length && <optgroup label="Perfis salvos">
                        {templates.map(t => <option key={t.name} value={'template:' + t.name}>{t.name} · {ROLE_LABELS[t.role]}</option>)}
                      </optgroup>}
                      <option value="operator">Operador de Produção</option>
                      <option value="sector_manager">Gestor de Setor</option>
                      <option value="industrial_manager">Gestor Industrial</option>
                      <option value="director">Diretoria</option>
                      <option value="ti">TI</option>
                      <option value="admin">Administrador da Empresa</option>
                    </select>
                    <button type="button" onClick={saveTemplate} disabled={saving || !routeIds({role,permissions}).length}
                      className="text-teal-800 font-semibold text-xs py-2">Salvar permissões atuais como novo perfil</button>
                    <p className="text-xs text-slate-600">Ajuste permissões e telas antes de salvar. Cada usuário recebe uma cópia independente.</p>
                    <p role="status" className="text-xs text-teal-800">{templateInfo}</p>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Setor principal</label>
                    <select
                      required={role === 'sector_manager'}
                      value={sectorId}
                      onChange={(e) => setSectorId(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Geral / Sem setor fixo</option>
                      {sectors.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    {!newSector ? (
                      <button
                        type="button"
                        className="text-blue-700 text-sm font-semibold mt-2"
                        onClick={() => {
                          setError(null);
                          showSector(true);
                        }}
                      >
                        + Cadastrar setor
                      </button>
                    ) : (
                      <fieldset
                        disabled={creating}
                        className="mt-2 grid gap-2 text-sm bg-blue-50 rounded-lg p-3"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (!creating) void createSector();
                          }
                        }}
                      >
                        <label>
                          Código
                          <input
                            className="bg-white border rounded p-2 w-full uppercase"
                            value={code}
                            onChange={(e) => C(e.target.value)}
                          />
                        </label>
                        <label>
                          Nome do setor
                          <input
                            className="bg-white border rounded p-2 w-full"
                            value={name}
                            onChange={(e) => N(e.target.value)}
                          />
                        </label>
                        <p className="text-xs">
                          O setor ficará disponível no sistema mesmo se você cancelar o cadastro do usuário.
                        </p>
                        <button
                          type="button"
                          className="bg-blue-700 rounded p-2 text-white"
                          onClick={createSector}
                        >
                          {creating ? 'Salvando…' : 'Salvar e selecionar setor'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            resetSector();
                            setError(null);
                          }}
                        >
                          Cancelar setor
                        </button>
                      </fieldset>
                    )}
                  </div>
                  <label className="sm:col-span-2 text-xs font-medium text-slate-700">
                    E-mail de contato {invite ? '*' : '(opcional)'}
                    <input
                      className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm"
                      type="email"
                      autoComplete="off"
                      maxLength={254}
                      placeholder="nome@empresa.com"
                      value={contact}
                      required={invite}
                      onChange={(e) => setContact(e.target.value)}
                    />
                  </label>
                  {!editingUser && (
                    <button
                      type="button"
                      aria-pressed={invite}
                      disabled={saving}
                      onClick={() => {
                        setInvite(!invite);
                        if (!invite) {
                          setPassword('');
                          setRotate(true);
                        }
                      }}
                      className="sm:col-span-2 flex items-center justify-center gap-2 rounded-lg border border-teal-700 text-teal-800 p-2.5 text-sm font-semibold"
                    >
                      <Mail size={17} />
                      {invite ? 'Cancelar convite e definir senha manualmente' : 'Enviar acesso por e-mail'}
                    </button>
                  )}
                  {invite ? (
                    <p className="sm:col-span-2 text-xs rounded-lg bg-teal-50 p-3">
                      Confirme o endereço antes de cadastrar. O convite contém o site, o login e uma senha
                      temporária gerada pelo sistema. Se o envio automático estiver indisponível, abra o
                      rascunho e envie pelo seu aplicativo.
                    </p>
                  ) : (
                    <>
                      {' '}
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          {editingUser
                            ? 'Nova senha (deixe em branco para manter a atual)'
                            : 'Senha inicial (mín. 10 caracteres) *'}
                        </label>
                        <input
                          type="password"
                          required={!editingUser}
                          minLength={10}
                          maxLength={72}
                          autoComplete="new-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={editingUser ? 'Opcional' : 'Digite a senha inicial'}
                          className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                    </>
                  )}
                </div>

                <label className="my-3 flex cursor-pointer gap-3 items-start bg-teal-50 rounded-xl p-3 text-sm text-teal-950">
                  <input
                    type="checkbox"
                    checked={rotate}
                    disabled={invite}
                    onChange={(e) => setRotate(e.target.checked)}
                    className="mt-1 accent-teal-700"
                  />
                  <span>
                    <strong>Exigir troca de senha no próximo acesso</strong>
                    <small className="block">
                      O usuário deverá escolher uma senha pessoal antes de abrir o painel.
                    </small>
                  </span>
                </label>
                <p className="text-xs text-slate-600">
                  O login é permanente e dispensa e-mail. Só administradores gerenciam contas. TI tem acesso à
                  fila de chamados e às áreas técnicas.
                </p>
              </div>
              <div
                hidden={tab !== 1}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4"
              >
                {(
                  [
                    [
                      'Produção e contingência',
                      [
                        ['can_create_records', 'Registrar produção'],
                        ['can_view_own_records', 'Consultar próprios registros'],
                        ['can_edit_own_records', 'Editar próprios registros'],
                        ['can_view_sector_records', 'Consultar setor'],
                        ...(role === 'operator'
                          ? [
                              ['can_register_downtime', 'Registrar parada', true],
                              ['can_register_losses', 'Registrar perda', true],
                            ]
                          : []),
                      ],
                    ],
                    [
                      'Indicadores e relatórios',
                      [
                        ['can_view_irog_dashboards', 'Painéis IROG', false, role !== 'operator'],
                        [
                          'can_use_ai_reports',
                          'Relatórios com IA',
                          false,
                          ['admin', 'ti', 'director'].includes(role),
                        ],
                      ],
                    ],
                    [
                      'Comunicação interna',
                      [
                        ['communication', 'Acessar e receber', true],
                        ['direct', 'Enviar mensagens privadas', true],
                        ['announce_sector', 'Publicar no próprio setor', false, role === 'admin'],
                      ],
                    ],
                  ] as [string, [keyof UserPermissions, string, boolean?, boolean?][]][]
                ).map(([title, rows]) => (
                  <fieldset key={title} className="border rounded-xl p-3 grid sm:grid-cols-2 gap-3 text-sm">
                    <legend className="font-semibold px-2">{title}</legend>
                    {rows.map(([key, label, initial = false, fixed = false]) => {
                      const off =
                        title === 'Comunicação interna' &&
                        key !== 'communication' &&
                        permissions.communication === false;
                      return (
                        <label key={key} className="flex gap-2 items-center">
                          <input
                            type="checkbox"
                            disabled={fixed || off}
                            checked={!off && (fixed || (permissions[key] ?? initial))}
                            onChange={(e) => setPermissions({ ...permissions, [key]: e.target.checked })}
                          />
                          {label}
                          {fixed ? ' (perfil)' : ''}
                        </label>
                      );
                    })}
                  </fieldset>
                ))}
              </div>
              <div
                hidden={tab !== 2}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6"
              >
                <ScreenPermissions user={{ role, permissions }} change={setPermissions} />
              </div>
              {newSector && tab !== 0 && (
                <button type="button" className="text-blue-800 text-sm" onClick={() => setTab(0)}>
                  Conclua o setor em Dados
                </button>
              )}
              {!routeIds({ role, permissions }).length && tab !== 2 && (
                <button type="button" className="text-red-800 text-sm" onClick={() => setTab(2)}>
                  Selecione uma tela em Telas
                </button>
              )}
              <div className="flex shrink-0 justify-end gap-2 border-t border-slate-200 p-3 sm:px-6 bg-slate-50">
                <button
                  type="button"
                  disabled={creating || saving}
                  onClick={() => setModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || creating || newSector || !routeIds({ role, permissions }).length}
                  className="min-h-[42px] px-5 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                >
                  {saving
                    ? 'Salvando...'
                    : editingUser
                      ? 'Salvar alterações'
                      : invite
                        ? 'Cadastrar e enviar'
                        : 'Cadastrar usuário'}
                </button>
              </div>
            </form>
          </div>
        </dialog>
      )}
    </div>
  );
}
