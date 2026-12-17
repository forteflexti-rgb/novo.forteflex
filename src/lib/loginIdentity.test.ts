import assert from 'node:assert/strict';
import test from 'node:test';
import { loginAddresses, recoveryToken } from './loginIdentity';
test('O login corporativo é priorizado e a conta interna continua disponível', () => {
  assert.deepEqual(loginAddresses(' Pessoa.Silva '), [
    'pessoa.silva@forteflex.com.br',
    'pessoa.silva@login.invalid',
  ]);
  assert.deepEqual(loginAddresses(' Pessoa@Empresa.com '), ['pessoa@empresa.com']);
});
test('A troca por link exige o fluxo de recuperação e o token da sessão', () => {
  assert.equal(recoveryToken('#type=recovery&access_token=xyz'), 'xyz');
  assert.equal(recoveryToken('#type=signup&access_token=xyz'), null);
  assert.equal(recoveryToken('#type=recovery'), null);
});
import { originalRecoveryHash } from './loginIdentity';
test('A recuperação direta só aceita o endereço de verificação do projeto e ignora redirecionamentos', () => {
  const project = 'https://local.example.org';
  const hash = 'x'.repeat(64);
  const path = '/auth/v1/verify?token=' + hash + '&type=recovery&redirect_to=http://localhost:3000';
  assert.equal(originalRecoveryHash(project + path, project), hash);
  for (const raw of [
    project + '.other.org' + path,
    project + path.replace('recovery', 'invite'),
    'http://localhost:3000/#error=access_denied',
    'invalid',
  ])
    assert.equal(originalRecoveryHash(raw, project), null);
});

test('Outlook preserva a verificação do projeto e do tipo de link', () => {
  const project = 'https://local.example.org';
  const hash = 'x'.repeat(64);
  const wrap = (value: string) =>
    'https://nam01.safelinks.protection.outlook.com/?url=' + encodeURIComponent(value);
  const path = '/auth/v1/verify?type=recovery&token=' + hash;
  assert.equal(originalRecoveryHash(wrap(project + path), project), hash);
  assert.equal(originalRecoveryHash(wrap('https://other.example.org' + path), project), null);
  assert.equal(originalRecoveryHash(wrap('http://localhost:3000/#access_token=x'), project), null);
});
