import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saveForReload, takeReloadSession } from './reloadSession';

test('only a fresh, same-tab reload may reuse a session once', () => {
  let value: string | null = null;
  let type = 'reload';
  const credentials = { access_token: 'access', refresh_token: 'refresh' };
  const storage = {
    setItem(_key: string, data: string) { value = data; },
    getItem() { return value; },
    removeItem() { value = null; },
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  try {
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: storage });
    Object.defineProperty(globalThis, 'performance', { configurable: true, value: { getEntriesByType: () => [{ type }] } });
    saveForReload(credentials);
    assert.deepEqual(takeReloadSession(), credentials);
    assert.equal(takeReloadSession(), null);
    for (type of ['navigate', 'back_forward']) {
      saveForReload(credentials);
      assert.equal(takeReloadSession(), null);
      assert.equal(value, null);
    }
    type = 'reload';
    saveForReload(credentials);
    saveForReload(null);
    assert.equal(takeReloadSession(), null);
    value = JSON.stringify({ ...credentials, saved: Date.now() - 61000 });
    assert.equal(takeReloadSession(), null);
  } finally {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
    if (nav) Object.defineProperty(globalThis, 'performance', nav);
  }
});
