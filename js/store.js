// Camada de dados. Usa Firebase (Auth + Firestore) quando configurado,
// ou o localStorage do navegador no modo demonstração.
//
// Todos os dados de um usuário ficam em users/{uid}/<coleção>/{id},
// e cada documento também guarda o campo uid.

import { firebaseConfig } from './firebase-config.js';

// Ao trocar a versão, troque também na trava (CSP) do index.html: ela só libera esta pasta do gstatic.
const SDK = 'https://www.gstatic.com/firebasejs/12.19.0';

export const isDemo = !firebaseConfig?.apiKey;
// Avisos com o app fechado precisam da chave "vapidKey" do Firebase Cloud Messaging.
export const pushConfigured = !isDemo && !!firebaseConfig?.vapidKey;

let backend;

export async function initBackend(onUser) {
  backend = isDemo ? createLocal() : await createFirebase();
  backend.watchAuth(onUser);
}

export const signIn = () => backend.signIn();
// Sair também apaga a cópia offline dos dados neste aparelho.
export const signOut = () => backend.signOut();
// true quando tudo o que foi alterado já chegou ao servidor (false se passar de `ms` sem confirmar, ex.: sem internet).
export const tudoEnviado = (ms = 4000) => backend.synced(ms);

// Token deste aparelho para receber avisos pelo Firebase Cloud Messaging (null se não suportado).
export const getPushToken = (swRegistration) => backend.pushToken(swRegistration);
export const deletePushToken = () => backend.pushDelete();

// Lista de e-mails liberados (coleção "permitidos", fora dos dados de cada usuário).
export const access = {
  get: (email) => backend.access.get(email),
  list: () => backend.access.list(),
  set: (email, data) => backend.access.set(email, data),
  remove: (email) => backend.access.remove(email),
};

export const db = {
  get: (col, id) => backend.get(col, id),
  list: (col) => backend.where(col, []),
  where: (col, field, op, value) => backend.where(col, [[field, op, value]]),
  range: (col, field, from, to) => backend.where(col, [[field, '>=', from], [field, '<=', to]]),
  set: (col, id, data) => backend.batch([{ type: 'set', col, id, data }]),
  update: (col, id, data) => backend.batch([{ type: 'update', col, id, data }]),
  remove: (col, id) => backend.batch([{ type: 'delete', col, id }]),
  // ops: [{ type: 'set' | 'update' | 'delete', col, id, data }]
  batch: (ops) => (ops.length ? backend.batch(ops) : Promise.resolve()),
  getProfile: () => backend.getProfile(),
  setProfile: (patch) => backend.setProfile(patch),
};

// Arquivos anexados às anotações (documentos, fotos, PDFs).
// O Firestore aceita no máximo 1 MiB por documento, então cada arquivo é cortado em partes
// e fica em users/{uid}/arquivos/{id}/partes/{n}, protegido pelas mesmas regras dos outros dados.
// As partes vão e voltam direto pela API, sem passar pelo cache offline: um documento pessoal
// não fica copiado no aparelho.
export const FILE_PART = 900 * 1024;
const FILE_ID = /^[A-Za-z0-9_-]{6,40}$/;
const filePath = (id, n) => {
  if (!FILE_ID.test(String(id)) || !Number.isInteger(n) || n < 0 || n > 9999) throw new Error('Arquivo inválido.');
  return `${id}/partes/${n}`;
};
export const files = {
  // blob: uma parte do arquivo (até FILE_PART bytes)
  put: (id, n, blob, signal) => backend.filePut(filePath(id, n), blob, signal),
  // devolve os bytes da parte (Uint8Array)
  get: (id, n, signal) => backend.fileGet(filePath(id, n), signal),
  // apaga todas as partes do arquivo
  remove: (id, partes) => backend.fileRemove(Array.from({ length: Math.max(0, Math.min(Number(partes) || 0, 9999)) }, (_, n) => filePath(id, n))),
};

const b64DeBlob = (blob) =>
  new Promise((ok, err) => {
    const rd = new FileReader();
    rd.onload = () => ok(String(rd.result).split(',')[1] || '');
    rd.onerror = () => err(rd.error);
    rd.readAsDataURL(blob);
  });
const bytesDeB64 = (s) => {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s);
  const bin = atob(s);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
};

// Os ids que o app cria são só letras, números, "_" e "-". Um documento com aspas, sinal de menor/maior
// ou espaço no id não foi criado pelo app: fica de fora, para nunca entrar no HTML da tela.
export const idOk = (id) => typeof id === 'string' && id.length > 0 && id.length <= 200 && !/["'`<>&\\\s]/.test(id);

// Marca de "ainda falta apagar a cópia offline" (ver signOut).
const LIMPAR_KEY = 'rotina:limpar-offline';
const limparPendente = () => {
  try {
    return localStorage.getItem(LIMPAR_KEY) === '1';
  } catch {
    return false;
  }
};
const marcaLimpar = (on) => {
  try {
    if (on) localStorage.setItem(LIMPAR_KEY, '1');
    else localStorage.removeItem(LIMPAR_KEY);
  } catch {}
};

// Firestore não aceita undefined; o id vai no caminho, não no documento.
const clean = (obj) => {
  const o = { ...obj };
  delete o.id;
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
};

async function createFirebase() {
  const [appMod, authMod, fs] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-auth.js`),
    import(`${SDK}/firebase-firestore.js`),
  ]);
  const { vapidKey, ...appOptions } = firebaseConfig;
  const app = appMod.initializeApp(appOptions);
  const auth = authMod.getAuth(app);
  auth.languageCode = 'pt-BR';

  let fdb;
  try {
    // Cache offline: o app abre e funciona mesmo sem internet, e sincroniza depois.
    fdb = fs.initializeFirestore(app, {
      localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
    });
  } catch {
    fdb = fs.getFirestore(app);
  }

  // A saída anterior não conseguiu apagar a cópia dos dados deste aparelho (app aberto em outra aba, por exemplo):
  // apaga agora, antes de qualquer leitura. Com alguém logado a cópia está em uso; a próxima saída tenta de novo.
  if (limparPendente()) {
    try {
      await auth.authStateReady();
      if (!auth.currentUser) {
        await fs.clearIndexedDbPersistence(fdb);
        marcaLimpar(false);
      }
    } catch {}
  }

  let uid = null;
  const colRef = (c) => fs.collection(fdb, 'users', uid, c);
  const docRef = (c, id) => fs.doc(fdb, 'users', uid, c, id);
  const rows = (snap) => snap.docs.filter((d) => idOk(d.id)).map((d) => ({ ...d.data(), id: d.id }));
  const accRef = (email) => fs.doc(fdb, 'permitidos', email);

  // Recado para o robô dos avisos (campo roboPedir do perfil, com a hora do servidor). O robô só olha uma conta
  // quando ela deixa recado: tarefa nova, mudança de horário ou de aviso, rotina, aparelho novo, ajustes de aviso e agenda.
  const ROBO_TAREFA = ['horario', 'aviso', 'avisoAntes', 'data', 'removido', 'ativo', 'diasDaSemana', 'repete', 'diaDoMes', 'inicio', 'cicloDias', 'cicloInicio', 'sobre', 'duracao'];
  const ROBO_PERFIL = ['notifTarefas', 'avisoAntes', 'notifPendentes', 'notifPendentesHora', 'fuso', 'gcal', 'gcalRegras', 'gcalPedir'];
  const pedeRobo = (op) =>
    op.type === 'set' || op.type === 'merge'
      ? ['dailyTasks', 'recurringTasks', 'devices'].includes(op.col)
      : op.type === 'update' && ['dailyTasks', 'recurringTasks'].includes(op.col) && ROBO_TAREFA.some((k) => k in (op.data || {}));
  const recado = () => ({ roboPedir: fs.serverTimestamp() });

  // Partes dos arquivos: direto pela API do Firestore, com o login da pessoa (as regras valem igual).
  const REST = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents`;
  const arqBase = () => `users/${uid}/arquivos`;
  async function rest(path, { method = 'GET', body, signal } = {}) {
    const user = auth.currentUser;
    if (!user || !uid) throw Object.assign(new Error('Sem login.'), { code: 'permission-denied' });
    const token = await user.getIdToken();
    let res;
    try {
      res = await fetch(`${REST}${path}`, {
        method,
        body,
        signal,
        cache: 'no-store',
        credentials: 'omit',
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      });
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      throw Object.assign(new Error('Sem conexão.'), { code: 'auth/network-request-failed', rede: true });
    }
    if (!res.ok) {
      const code = res.status === 401 || res.status === 403 ? 'permission-denied' : res.status === 404 ? 'not-found' : 'unavailable';
      throw Object.assign(new Error(`O servidor respondeu ${res.status}.`), { code, status: res.status });
    }
    return res.json();
  }

  return {
    access: {
      async get(email) {
        const snap = await fs.getDoc(accRef(email));
        return snap.exists() ? { ...snap.data(), email: snap.id } : null;
      },
      async list() {
        const snap = await fs.getDocs(fs.collection(fdb, 'permitidos'));
        return snap.docs.map((d) => ({ ...d.data(), email: d.id }));
      },
      set: (email, data) => fs.setDoc(accRef(email), clean(data), { merge: true }),
      remove: (email) => fs.deleteDoc(accRef(email)),
    },
    watchAuth(cb) {
      authMod.onAuthStateChanged(auth, (u) => {
        uid = u?.uid ?? null;
        cb(u ? { uid: u.uid, nome: u.displayName || '', email: u.email || '', foto: u.photoURL || '' } : null);
      });
    },
    async signIn() {
      const provider = new authMod.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      try {
        await authMod.signInWithPopup(auth, provider);
      } catch (err) {
        // Alguns navegadores de celular bloqueiam popup: cai para redirecionamento.
        if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(err.code)) {
          await authMod.signInWithRedirect(auth, provider);
        } else {
          throw err;
        }
      }
    },
    async signOut() {
      await authMod.signOut(auth);
      // Não deixa os dados desta conta guardados no aparelho depois de sair.
      let limpou = false;
      try {
        await fs.terminate(fdb);
        await fs.clearIndexedDbPersistence(fdb);
        limpou = true;
      } catch {}
      // Não deu para apagar agora: fica marcado e o app apaga na próxima vez que abrir.
      marcaLimpar(!limpou);
      location.reload();
    },
    synced: (ms) =>
      Promise.race([fs.waitForPendingWrites(fdb).then(() => true), new Promise((ok) => setTimeout(() => ok(false), ms))]).catch(() => true),
    async filePut(path, blob, signal) {
      const b = await b64DeBlob(blob);
      await rest(`/${arqBase()}/${path}`, {
        method: 'PATCH',
        signal,
        body: JSON.stringify({ fields: { b: { bytesValue: b }, uid: { stringValue: uid } } }),
      });
    },
    async fileGet(path, signal) {
      const r = await rest(`/${arqBase()}/${path}`, { signal });
      return bytesDeB64(r.fields?.b?.bytesValue || '');
    },
    async fileRemove(paths) {
      const base = `projects/${firebaseConfig.projectId}/databases/(default)/documents/${arqBase()}`;
      for (let i = 0; i < paths.length; i += 400) {
        await rest(':commit', { method: 'POST', body: JSON.stringify({ writes: paths.slice(i, i + 400).map((p) => ({ delete: `${base}/${p}` })) }) });
      }
    },
    async pushToken(swRegistration) {
      const m = await import(`${SDK}/firebase-messaging.js`);
      if (!(await m.isSupported())) return null;
      return m.getToken(m.getMessaging(app), { vapidKey: firebaseConfig.vapidKey, serviceWorkerRegistration: swRegistration });
    },
    async pushDelete() {
      const m = await import(`${SDK}/firebase-messaging.js`);
      if (await m.isSupported()) await m.deleteToken(m.getMessaging(app));
    },
    async get(c, id) {
      const snap = await fs.getDoc(docRef(c, id));
      return snap.exists() ? { ...snap.data(), id: snap.id } : null;
    },
    async where(c, conds) {
      const q = conds.length ? fs.query(colRef(c), ...conds.map(([f, o, v]) => fs.where(f, o, v))) : colRef(c);
      return rows(await fs.getDocs(q));
    },
    async batch(ops) {
      const avisa = ops.some(pedeRobo);
      for (let i = 0; i < ops.length; i += 450) {
        const b = fs.writeBatch(fdb);
        // O recado vai junto com a última leva, na mesma gravação (vale sem internet e não custa outra ida ao servidor).
        if (avisa && i + 450 >= ops.length) b.set(fs.doc(fdb, 'users', uid), { ...recado(), uid }, { merge: true });
        for (const op of ops.slice(i, i + 450)) {
          const ref = docRef(op.col, op.id);
          if (op.type === 'set') b.set(ref, clean({ ...op.data, uid }));
          // merge: junta com o que já existe (não apaga o que outro aparelho gravou).
          else if (op.type === 'merge') b.set(ref, clean({ ...op.data, uid }), { merge: true });
          else if (op.type === 'update') b.update(ref, clean(op.data));
          else b.delete(ref);
        }
        await b.commit();
      }
    },
    async getProfile() {
      const snap = await fs.getDoc(fs.doc(fdb, 'users', uid));
      return snap.exists() ? snap.data() : null;
    },
    setProfile: (patch) =>
      fs.setDoc(fs.doc(fdb, 'users', uid), clean({ ...patch, uid, ...(ROBO_PERFIL.some((k) => k in patch) ? recado() : {}) }), { merge: true }),
  };
}

const DEMO_KEY = 'rotina-demo:';

export function resetDemo() {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(DEMO_KEY) && k !== DEMO_KEY + 'session')
      .forEach((k) => localStorage.removeItem(k));
    indexedDB.deleteDatabase('rotina-demo-arquivos');
  } catch {}
}

// Banco do navegador para os arquivos do modo demonstração.
function demoArq(modo, fn) {
  return new Promise((ok, err) => {
    const abrir = indexedDB.open('rotina-demo-arquivos', 1);
    abrir.onupgradeneeded = () => abrir.result.createObjectStore('partes');
    abrir.onerror = () => err(abrir.error);
    abrir.onsuccess = () => {
      const idb = abrir.result;
      const tx = idb.transaction('partes', modo);
      const req = fn(tx.objectStore('partes'));
      tx.oncomplete = () => {
        idb.close();
        ok(req.result);
      };
      tx.onerror = tx.onabort = () => {
        idb.close();
        err(tx.error);
      };
    };
  });
}

function createLocal() {
  const read = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(DEMO_KEY + key)) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const write = (key, value) => {
    try {
      localStorage.setItem(DEMO_KEY + key, JSON.stringify(value));
    } catch {}
  };
  const test = (row, [f, o, v]) => (o === '==' ? row[f] === v : o === '>=' ? row[f] >= v : o === '<=' ? row[f] <= v : true);
  const user = { uid: 'demo', nome: 'Visitante', email: 'Modo demonstração', foto: '' };
  let notify = () => {};

  return {
    // No modo demonstração o visitante é administrador, para poder conhecer a tela Acessos.
    access: {
      get: async (email) => (email === user.email ? { email, admin: true } : read('permitidos', {})[email] ?? null),
      list: async () => [
        { email: user.email, admin: true },
        ...Object.entries(read('permitidos', {})).map(([email, d]) => ({ ...d, email })),
      ],
      async set(email, data) {
        write('permitidos', { ...read('permitidos', {}), [email]: { ...read('permitidos', {})[email], ...data } });
      },
      async remove(email) {
        const m = read('permitidos', {});
        delete m[email];
        write('permitidos', m);
      },
    },
    watchAuth(cb) {
      notify = cb;
      cb(read('session', false) ? user : null);
    },
    async signIn() {
      write('session', true);
      notify(user);
    },
    async signOut() {
      write('session', false);
      notify(null);
    },
    pushToken: async () => null,
    pushDelete: async () => {},
    synced: async () => true,
    // Demonstração: as partes dos arquivos ficam no próprio navegador.
    filePut: async (path, blob) => demoArq('readwrite', (st) => st.put(blob, path)),
    async fileGet(path) {
      const blob = await demoArq('readonly', (st) => st.get(path));
      if (!blob) throw Object.assign(new Error('Arquivo não encontrado.'), { code: 'not-found', status: 404 });
      return new Uint8Array(await blob.arrayBuffer());
    },
    async fileRemove(paths) {
      for (const p of paths) await demoArq('readwrite', (st) => st.delete(p));
    },
    async get(c, id) {
      const row = read(c, {})[id];
      return row ? { ...row, id } : null;
    },
    async where(c, conds) {
      const all = read(c, {});
      return Object.entries(all)
        .filter(([id]) => idOk(id))
        .map(([id, data]) => ({ ...data, id }))
        .filter((row) => conds.every((cond) => test(row, cond)));
    },
    async batch(ops) {
      const touched = {};
      for (const op of ops) {
        const m = (touched[op.col] ??= read(op.col, {}));
        if (op.type === 'set') m[op.id] = clean({ ...op.data, uid: user.uid });
        else if (op.type === 'merge') m[op.id] = { ...m[op.id], ...clean({ ...op.data, uid: user.uid }) };
        else if (op.type === 'update') m[op.id] = { ...m[op.id], ...clean(op.data) };
        else delete m[op.id];
      }
      for (const [c, m] of Object.entries(touched)) write(c, m);
    },
    async getProfile() {
      return read('profile', null);
    },
    async setProfile(patch) {
      write('profile', { ...read('profile', {}), ...clean(patch) });
    },
  };
}
