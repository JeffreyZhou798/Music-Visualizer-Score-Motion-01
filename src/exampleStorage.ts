import type {ScoreProject, ViewSettings} from './types';

export type ExampleSnapshot = {
  project: ScoreProject;
  settings: ViewSettings;
  scoreFile: File | null;
  midiFile: File | null;
  audioFile: File | null;
};

export type SavedExample = ExampleSnapshot & {id: string; savedAt: number};

const DATABASE = 'black-white-gallery';
const STORE = 'examples';

async function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, {keyPath: 'id'});
    request.onerror = () => reject(request.error || new Error('无法打开示例库。'));
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });
}

async function transact<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    try {
      const transaction = db.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => { db.close(); resolve(request.result); };
      transaction.onabort = () => {
        db.close();
        reject(transaction.error || request.error || new Error('示例未保存，请检查浏览器的存储空间。'));
      };
    } catch (error) {
      db.close();
      reject(error);
    }
  });
}

export async function listExamples() {
  const entries = await transact<SavedExample[]>('readonly', store => store.getAll());
  return entries.sort((a, b) => b.savedAt - a.savedAt);
}

export async function saveExample(snapshot: ExampleSnapshot) {
  const example: SavedExample = {...snapshot, id: crypto.randomUUID(), savedAt: Date.now()};
  await transact('readwrite', store => store.put(example));
  return example;
}

export async function deleteExample(id: string) {
  await transact('readwrite', store => store.delete(id));
}
