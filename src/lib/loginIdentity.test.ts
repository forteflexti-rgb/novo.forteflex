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
