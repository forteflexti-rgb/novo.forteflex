import React, { useState } from 'react';
import {
  changeScreens,
  profileGroups,
  restoreMenu,
  routeIds,
  visibleGroups,
  type Viewer,
} from '../../lib/navigation';
import type { UserPermissions } from '../../types';
export function ScreenPermissions({ user, change }: { user: Viewer; change: (p: UserPermissions) => void }) {
  const [preview, setPreview] = useState(false);
  const groups = profileGroups(user);
  const selected = routeIds(user);
  const ids = groups.flatMap((g) => g.items.map((i) => i.id));
  return (
    <section className="rounded-xl border border-teal-200 overflow-hidden text-sm">
      <div className="bg-teal-50 p-4 space-y-2 text-teal-950">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-bold">O que o usuário poderá visualizar</h4>
          <strong aria-live="polite">
            {selected.length} de {ids.length} telas
          </strong>
        </div>
        <p className="text-xs">
          {user.permissions.custom_menu
            ? 'Personalizado. Novas telas ficam ocultas até serem selecionadas.'
            : 'Padrão do perfil. Inclui novas telas compatíveis com as permissões acima.'}{' '}
          Esta seleção controla o menu e os atalhos. Os dados e ações nas telas liberadas seguem as permissões
          do perfil.
        </p>
        <div className="flex flex-wrap gap-3 text-xs font-semibold">
          <button
            type="button"
            className="bg-teal-800 text-white rounded-lg px-3 py-2"
            onClick={() => setPreview(!preview)}
          >
            {preview ? 'Editar seleção' : 'Prévia do menu'}
          </button>
          {!preview && (
            <>
              <button type="button" onClick={() => change(changeScreens(user, ids, false))}>
                Limpar seleção
              </button>
              <button type="button" onClick={() => change(restoreMenu(user.permissions))}>
                Restaurar padrão
              </button>
            </>
          )}
        </div>
      </div>
      {!selected.length && <p className="p-3 text-red-800">Selecione ao menos uma tela para salvar.</p>}
      {preview ? (
        <div className="bg-teal-950 text-white p-4 grid sm:grid-cols-2 gap-4">
          {visibleGroups(user).map((g) => (
            <div key={g.title}>
              <strong className="text-teal-200">{g.title}</strong>
              {g.items.map(({ id, label, icon: Icon }) => (
                <div className="flex items-center gap-2 py-1" key={id}>
                  <Icon className="w-4 h-4" />
                  {label}
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : (
        groups.map((g) => {
          const keys = g.items.map((i) => i.id);
          const n = keys.filter((k) => selected.includes(k)).length;
          return (
            <details key={g.title} className="border-t p-3">
              <summary className="cursor-pointer font-semibold">
                <span className="float-right text-xs text-teal-800">
                  {n} / {keys.length}
                </span>
                {g.title}
              </summary>
              <button
                type="button"
                className="my-2 text-blue-700 text-xs font-semibold"
                onClick={() => change(changeScreens(user, keys, n !== keys.length))}
              >
                {n === keys.length ? 'Desmarcar área' : 'Marcar área'}
              </button>
              <div className="grid sm:grid-cols-2 gap-2">
                {g.items.map(({ id, label }) => (
                  <label key={id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="accent-teal-700"
                      disabled={id === 'admin-users'}
                      checked={selected.includes(id)}
                      onChange={(e) => change(changeScreens(user, [id], e.target.checked))}
                    />
                    {label}
                    {id === 'admin-users' ? ' (obrigatório)' : id === 'communication' ? ' e chat' : ''}
                  </label>
                ))}
              </div>
            </details>
          );
        })
      )}
    </section>
  );
}
