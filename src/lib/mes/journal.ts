import { restoreSession, type Session } from './session';

// Um registro por operador. Leitura e gravação na mesma transação para serializar abas.
export function journal(operator: string, change?: (history: Session[]) => Session[]): Promise<Session[]> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('forteflex-mes-piloto', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('sessions');
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Feche outras abas do piloto e tente novamente.'));
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('sessions', change ? 'readwrite' : 'readonly');
      const store = tx.objectStore('sessions');
      const read = store.get(operator);
      let result: Session[] = [];
      tx.oncomplete = () => {
        db.close();
        resolve(result);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
      read.onsuccess = () => {
        try {
          result = (read.result ?? []).map((s: Session) => restoreSession(s, operator));
          if (change) {
            result = change(result);
            store.put(result, operator);
          }
        } catch (error) {
          reject(error);
          tx.abort();
        }
      };
    };
  });
}
