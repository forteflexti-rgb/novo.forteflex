import test from 'node:test';
import assert from 'node:assert/strict';
import { changeScreens, restoreMenu, routeIds, type Viewer } from './navigation';

const operator: Viewer = {
  role: 'operator',
  permissions: {
    can_create_records: true,
    can_edit_own_records: true,
    can_view_own_records: true,
    can_view_sector_records: false,
    can_export_own_records: false,
  },
};
test('Perfil limita o menu e o administrador mantém a gestão de usuários', () => {
  const routes = new Set();
  for (const role of [
    'operator',
    'admin',
    'ti',
    'industrial_manager',
    'sector_manager',
    'director',
  ] as const) {
    const user = { ...operator, role };
    const ids = routeIds(user);
    assert.equal(new Set(ids).size, ids.length);
    ids.forEach((id) => routes.add(id));
    assert.equal(ids.includes('admin-users'), role === 'admin');
    const permissions = changeScreens(user, ids, false);
    assert.deepEqual(routeIds({ role, permissions }), role === 'admin' ? ['admin-users'] : []);
    assert.deepEqual(routeIds({ role, permissions: restoreMenu(permissions) }), ids);
  }
  assert.equal(routes.size, 43);
});
test('Uma tela marcada não libera módulos fora do perfil', () => {
  const permissions = changeScreens(operator, ['commercial', 'admin-users', 'irog-factory'], true);
  assert.deepEqual(routeIds({ ...operator, permissions }), routeIds(operator));
  permissions.can_view_irog_dashboards = true;
  const ids = routeIds({ ...operator, permissions });
  assert.ok(ids.includes('irog-factory'));
  assert.ok(!ids.includes('board'));
});
test('Seleção individual preserva as demais permissões e respeita comunicação desativada', () => {
  const permissions = changeScreens(operator, ['service-orders', 'mine'], false);
  assert.deepEqual(
    routeIds({ ...operator, permissions }),
    routeIds(operator).filter((id) => !['service-orders', 'mine'].includes(id)),
  );
  permissions.communication = false;
  assert.ok(!routeIds({ ...operator, permissions }).includes('communication'));
  assert.equal(restoreMenu(permissions).communication, false);
});

import {visibleGroups} from './navigation';
import {restoreCards,initialCards} from './personalDashboard';
test('Dashboard Personalizado aparece uma vez e respeita restrições individuais',()=>{
  const admin:Viewer={...operator,role:'admin'};
  const groups=visibleGroups(admin);
  assert.equal(groups.flatMap(g=>g.items).filter(i=>i.label==='Dashboard Personalizado').length,1);
  assert.ok(groups.find(g=>g.title==='IROG e eficiência')?.items.some(i=>i.id==='irog-history101'));
  assert.ok(!routeIds({...admin,permissions:changeScreens(admin,['dashboard-builder'],false)}).includes('dashboard-builder'));
});
test('Cartões preservam ordem, sem duplicações e com recuperação de configurações inválidas',()=>{
  assert.deepEqual(restoreCards('["KG","KG","TEEP","IROG"]'),['KG','IROG']);
  for(const input of [null,'[]','{','["x"]'])assert.deepEqual(restoreCards(input),initialCards);
});

test('Módulos por função preservam atalhos e restrições de perfil',()=>{
  const groups=visibleGroups({...operator,role:'admin'});
  assert.equal(groups.length,13);
  for(const [id,title] of [['service-orders','Central de TI'],['loss-analytics','Qualidade'],['maintenance-log','Manutenção'],['orders-analytics','PCP e APS'],['mes-session','MES · Chão de fábrica']]){
    assert.equal(groups.find(g=>g.items.some(i=>i.id===id))?.title,title);
  }
});
