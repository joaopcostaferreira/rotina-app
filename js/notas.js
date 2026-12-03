// Anotações: bloco de notas com título, arquivos anexados (documentos, fotos, PDFs) e grupos.
// Antes era o "Diário" (uma folha por dia). As anotações antigas continuam: o id delas é a própria data.
//
// Onde fica cada coisa (tudo dentro de users/{uid}, só a própria pessoa lê e grava):
//   journal/{id}                    data, titulo, texto, grupoId, anexos[], criadoEm, atualizadoEm
//   journalGroups/{id}              nome, criadoEm
//   arquivos/{id}/partes/{n}        os bytes de cada arquivo, em partes (js/store.js › files)

const MAX_ARQ = 50 * 1024 * 1024; // por arquivo
const MAX_TOTAL = 900 * 1024 * 1024; // soma de todos (o plano gratuito do Firebase guarda 1 GB ao todo)
const MAX_POR_NOTA = 30;
const DATA_OK = /^\d{4}-\d{2}-\d{2}$/;
// Só imagem comum e PDF abrem dentro do navegador: são os tipos que não rodam código. O resto só baixa.
const IMG_OK = /^image\/(png|jpeg|gif|webp|bmp|avif)$/;
const MINI_OK = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;

export function createNotas(ctx) {
  const {
    S, db, files, PARTE, U, esc, icon, openModal, closeModal, toast, persist, render, ask, modalHead, modalFoot, norm,
    loading, agora, clock, isWide, debounceSave, flushSaves, setStatus, errMsg,
  } = ctx;
  const modal = document.getElementById('modal');
  const $ = (sel, raiz = document) => raiz.querySelector(sel);

  let carregando = false;
  // Estado da tela. Também roda ao trocar de conta: nada da conta anterior fica na memória.
  function reset() {
    for (const u of subindo.values()) u.ctrl.abort();
    soltaAberto();
    S.journal = null; // id -> anotação
    S.grupos = null;
    S.journalBusca = '';
    S.notaId = null; // anotação aberta (null = lista)
    S.notaGrupo = null; // grupo aberto na lista
    S.notaSel = null; // Set de ids quando está no modo "Selecionar"
    carregando = false;
    geracao++;
  }

  // -------------------------------------------------------------------------
  // Utilidades
  // -------------------------------------------------------------------------

  const palavras = (s) => (s.trim() ? s.trim().split(/\s+/).length : 0);
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  // Grupos marcados no modo "Selecionar" (as anotações marcadas ficam em S.notaSel).
  const gSel = () => (S.grupoSel ||= new Set());
  const notas = () => Object.values(S.journal || {});
  const temAlgo = (e) => !!((e.titulo || '').trim() || (e.texto || '').trim() || e.anexos?.length);
  // A data vem do banco: confere o formato antes de usar (uma data torta derrubaria a tela).
  const dataDe = (e) => (DATA_OK.test(e.data || '') ? e.data : DATA_OK.test(e.id || '') ? e.id : U.todayStr());
  const ordena = (lista) => lista.sort((a, b) => dataDe(b).localeCompare(dataDe(a)) || (b.atualizadoEm || 0) - (a.atualizadoEm || 0));
  const grupoDe = (id) => (id && (S.grupos || []).find((g) => g.id === id)) || null;
  // Grupo que não existe mais (apagado em outro aparelho): a anotação conta como solta.
  const grupoIdDe = (e) => grupoDe(e.grupoId)?.id || null;
  const gruposOrdenados = () => [...(S.grupos || [])].filter((g) => g.nome).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  // O nome do arquivo vem do banco: passa de novo pela limpeza (barras, caracteres que disfarçam a extensão).
  const anexosDe = (e) =>
    Array.isArray(e?.anexos)
      ? e.anexos
          .filter((a) => a && a.id && typeof a.nome === 'string' && a.nome)
          .map((a) => (a.nome === nomeLimpo(a.nome) ? a : { ...a, nome: nomeLimpo(a.nome) }))
      : [];
  const usado = () => notas().reduce((s, e) => s + anexosDe(e).reduce((x, a) => x + (Number(a.tamanho) || 0), 0), 0);

  function tam(n) {
    n = Number(n) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1048576) return `${Math.round(n / 1024)} KB`;
    return `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0).replace('.', ',')} MB`;
  }

  // Nome da anotação: o título; sem título, a primeira linha do texto.
  function tituloDe(e) {
    const t = (e.titulo || '').trim();
    if (t) return t;
    const l = (e.texto || '').trim().split('\n')[0].trim();
    if (l) return l.length > 70 ? `${l.slice(0, 68).trimEnd()}…` : l;
    return anexosDe(e)[0]?.nome || 'Sem título';
  }

  // Nome de arquivo: sem barras, sem caracteres de controle nem os que invertem o texto (disfarçam a extensão).
  const nomeLimpo = (s) =>
    String(s || '')
      .replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '')
      .replace(/[\\/]/g, '-')
      .trim()
      .slice(0, 120) || 'arquivo';

  const mimeDe = (a) => String(a.mime || '').toLowerCase();
  const ehImagem = (a) => IMG_OK.test(mimeDe(a));
  const ehPdf = (a) => mimeDe(a) === 'application/pdf';
  const comecaPdf = (b) => !!b && b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d;

  function tipoArq(a) {
    const ext = (a.nome.includes('.') ? a.nome.split('.').pop() : '').toLowerCase();
    const m = mimeDe(a);
    const E = (ext || 'arq').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'ARQ';
    if (m === 'application/pdf' || ext === 'pdf') return ['pdf', 'PDF'];
    if (/^image\//.test(m)) return ['img', E];
    if (/^(video|audio)\//.test(m)) return ['vid', E];
    if (['doc', 'docx', 'odt', 'rtf', 'txt', 'md'].includes(ext)) return ['doc', E];
    if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return ['xls', E];
    if (['ppt', 'pptx', 'odp', 'key'].includes(ext)) return ['ppt', E];
    return ['out', E];
  }

  const erroArq = (err) =>
    err?.rede || err?.code === 'auth/network-request-failed'
      ? 'Sem internet. Os arquivos precisam de conexão.'
      : err?.code === 'permission-denied'
        ? 'O servidor recusou. Saia da conta e entre de novo.'
        : err?.code === 'not-found'
          ? 'Este arquivo não está mais no servidor.'
          : `Não deu certo: ${err?.message || err}`;

  // Roda fn(0..n-1) com no máximo `limite` ao mesmo tempo. No primeiro erro para de começar novas e espera as que já saíram.
  async function emFila(n, limite, fn) {
    let i = 0;
    let erro = null;
    const roda = async () => {
      while (i < n && !erro) {
        const k = i++;
        try {
          await fn(k);
        } catch (e) {
          erro = erro || e;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(limite, n) }, roda));
    if (erro) throw erro;
  }
  // Tenta de novo quando a falha é de rede ou do servidor (não quando foi cancelado ou recusado).
  async function tentar(fn, vezes = 4) {
    for (let i = 0; ; i++) {
      try {
        return await fn();
      } catch (e) {
        if (e?.name === 'AbortError' || i >= vezes - 1 || (e?.status && e.status < 500 && e.status !== 429)) throw e;
        await new Promise((r) => setTimeout(r, 900 * (i + 1)));
      }
    }
  }

  // -------------------------------------------------------------------------
  // Carregar e gravar
  // -------------------------------------------------------------------------

  const busca = () => Promise.all([db.list('journal'), db.list('journalGroups')]);
  const guarda = ([rows, gs]) => {
    // Registro fora do formato (gravado por fora do app): acerta só na memória, para não derrubar a tela.
    const txt = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
    for (const r of rows) {
      r.titulo = txt(r.titulo);
      r.texto = txt(r.texto);
    }
    for (const g of gs) g.nome = txt(g.nome);
    S.journal = Object.fromEntries(rows.map((r) => [r.id, r]));
    S.grupos = gs;
  };

  function carregar() {
    if (carregando) return;
    carregando = true;
    const g = geracao;
    busca()
      .then((r) => {
        if (g !== geracao) return; // trocou de conta no meio do caminho
        guarda(r);
        render();
        if (querNova) nova();
      })
      .catch((err) => g === geracao && toast(errMsg(err)))
      .finally(() => {
        if (g === geracao) carregando = false;
      });
  }

  // Veio do "+" (Novo → Anotação): abre a nota em branco assim que as anotações estiverem carregadas.
  let querNova = false;
  function nova() {
    querNova = !S.journal;
    if (S.journal) ACTIONS['nota-nova']();
  }

  // Abriu a tela de novo: confere em segundo plano se outro aparelho mudou algo.
  function entrar() {
    flushSaves();
    fecharNota();
    S.notaGrupo = null;
    S.notaSel = null;
    S.journalBusca = '';
    if (!S.journal || carregando || subindo.size) return;
    carregando = true;
    const g = geracao;
    busca()
      .then((r) => {
        if (g !== geracao || S.notaId || subindo.size) return; // trocou de conta, ou já está escrevendo: fica com o que está na tela
        guarda(r);
        const corpo = $('#notas-corpo');
        if (corpo) corpo.innerHTML = corpoHTML();
      })
      .catch(() => {})
      .finally(() => {
        if (g === geracao) carregando = false;
      });
  }
  function sair() {
    flushSaves();
    fecharNota();
    S.notaSel = null;
  }
  function fecharNota() {
    const e = S.notaId && S.journal?.[S.notaId];
    if (e && !temAlgo(e) && !subindoEm(e.id).length) delete S.journal[e.id]; // aberta e deixada em branco: não existe
    S.notaId = null;
    soltaAberto();
  }

  // Grava só os campos que mudaram (o resto pode ter sido alterado em outro aparelho).
  // Anotação nova vai inteira; anotação que ficou totalmente vazia some, como sempre foi.
  function gravar(id, campos) {
    const e = S.journal?.[id];
    if (!e) return;
    if (!temAlgo(e)) {
      if (!e.nova) persist(db.remove('journal', id));
      e.nova = true;
      return;
    }
    e.atualizadoEm = Date.now();
    const tudo = {
      data: dataDe(e), titulo: e.titulo || '', texto: e.texto || '', grupoId: grupoIdDe(e), anexos: anexosDe(e),
      criadoEm: e.criadoEm || e.atualizadoEm, atualizadoEm: e.atualizadoEm,
    };
    const data = e.nova ? tudo : { ...Object.fromEntries(campos.map((k) => [k, tudo[k]])), atualizadoEm: e.atualizadoEm };
    delete e.nova;
    persist(db.batch([{ type: 'merge', col: 'journal', id, data }]));
  }

  function salvarTexto(id) {
    gravar(id, ['data', 'titulo', 'texto']);
    setStatus('[data-journal-status]', 'Salvo ✓');
    const lado = $('#journal-list');
    if (lado) lado.innerHTML = listaHTML(ordena(notas().filter((e) => temAlgo(e) && bate(e, filtro()))), { grupo: true });
  }

  function mover(ids, gid) {
    const ops = [];
    for (const id of ids) {
      const e = S.journal?.[id];
      if (!e || grupoIdDe(e) === gid) continue;
      e.grupoId = gid;
      if (!e.nova) ops.push({ type: 'merge', col: 'journal', id, data: { grupoId: gid } });
    }
    if (ops.length) persist(db.batch(ops));
    return ops.length;
  }

  // -------------------------------------------------------------------------
  // Arquivos
  // -------------------------------------------------------------------------

  const subindo = new Map(); // id do arquivo -> { id, notaId, nome, tamanho, pct, ctrl }
  let geracao = 0; // muda a cada reset(): o que estava a caminho da conta anterior é descartado
  const subindoEm = (notaId) => [...subindo.values()].filter((u) => u.notaId === notaId);
  window.addEventListener('beforeunload', (ev) => {
    if (!subindo.size) return;
    ev.preventDefault();
    ev.returnValue = '';
  });

  // Miniatura pequena (JPEG) para a lista: fica junto da anotação, o arquivo inteiro não precisa descer para aparecer.
  async function miniatura(file) {
    if (!IMG_OK.test(file.type) || !window.createImageBitmap) return null;
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 176 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    const url = c.toDataURL('image/jpeg', 0.7);
    return MINI_OK.test(url) && url.length < 24000 ? url : null;
  }

  function pintaAnexos(notaId) {
    const el = $('#anexos');
    const e = S.journal?.[notaId];
    if (el && e && S.notaId === notaId) el.innerHTML = anexosHTML(e);
  }

  async function enviar(notaId, file, avisos) {
    const id = U.newId();
    const n = Math.max(1, Math.ceil(file.size / PARTE));
    const up = { id, notaId, nome: nomeLimpo(file.name), tamanho: file.size, pct: 0, ctrl: new AbortController() };
    subindo.set(id, up);
    pintaAnexos(notaId);
    let feitas = 0;
    try {
      const mini = await miniatura(file).catch(() => null);
      await emFila(n, 3, async (k) => {
        await tentar(() => files.put(id, k, file.slice(k * PARTE, (k + 1) * PARTE), up.ctrl.signal));
        up.pct = ++feitas / n;
        const barra = $(`[data-up="${id}"]`);
        if (barra) barra.style.width = `${Math.round(up.pct * 100)}%`;
        const txt = $(`[data-up-txt="${id}"]`);
        if (txt) txt.textContent = `Enviando… ${Math.round(up.pct * 100)}%`;
      });
      const e = S.journal?.[notaId];
      if (!e) throw new Error('a anotação foi excluída.');
      const a = { id, nome: up.nome, mime: String(file.type || '').slice(0, 100), tamanho: file.size, partes: n, criadoEm: Date.now() };
      if (mini) a.mini = mini;
      e.anexos = [...anexosDe(e), a];
      gravar(notaId, ['anexos']);
      return true;
    } catch (err) {
      up.ctrl.abort();
      files.remove(id, n).catch(() => {}); // não deixa pedaços soltos no servidor
      if (err?.name !== 'AbortError') {
        const msg = `“${up.nome}” não subiu. ${erroArq(err)}`;
        avisos?.push(msg);
        toast(msg, 7000);
      }
      return false;
    } finally {
      subindo.delete(id);
      pintaAnexos(notaId);
    }
  }

  async function enviarVarios(notaId, lista) {
    const e = S.journal?.[notaId];
    if (!e || !lista.length) return;
    if (!navigator.onLine) return toast('Sem internet. Os arquivos precisam de conexão para subir.');
    let total = usado() + [...subindo.values()].reduce((s, u) => s + u.tamanho, 0);
    let vagas = MAX_POR_NOTA - anexosDe(e).length - subindoEm(notaId).length;
    const fila = [];
    const avisos = []; // o aviso da tela mostra um texto por vez: os recusados vão juntos, para nenhum sumir
    for (const f of lista) {
      const nome = nomeLimpo(f.name);
      if (!f.size) avisos.push(`“${nome}” está vazio.`);
      else if (f.size > MAX_ARQ) avisos.push(`“${nome}” tem ${tam(f.size)}: o limite é 50 MB por arquivo.`);
      else if (vagas <= 0) avisos.push(`“${nome}” ficou de fora: cada anotação guarda até ${MAX_POR_NOTA} arquivos.`);
      else if (total + f.size > MAX_TOTAL) avisos.push(`“${nome}” ficou de fora: o espaço dos arquivos está cheio (900 MB).`);
      else {
        fila.push(f);
        total += f.size;
        vagas--;
      }
    }
    const resumo = () => (avisos.length > 3 ? [...avisos.slice(0, 3), `E mais ${avisos.length - 3}.`] : avisos).join(' ');
    if (avisos.length) toast(resumo(), 8000);
    let ok = 0;
    for (const f of fila) if (await enviar(notaId, f, avisos)) ok++; // um de cada vez: cada arquivo já sobe em 3 partes ao mesmo tempo
    const feito = ok ? (ok === 1 ? 'Arquivo guardado.' : `${ok} arquivos guardados.`) : '';
    if (feito) toast([feito, resumo()].filter(Boolean).join(' '), avisos.length ? 9000 : 4000);
  }

  // Último arquivo aberto: fica na memória para ver, baixar e compartilhar sem descer de novo.
  let aberto = null; // { id, blob, url }
  function soltaAberto() {
    if (aberto) URL.revokeObjectURL(aberto.url);
    aberto = null;
  }
  async function baixar(a, aoAndar, signal) {
    if (aberto?.id === a.id) return aberto;
    const n = Number(a.partes) || 0;
    if (n < 1) throw new Error('arquivo sem conteúdo.');
    const partes = new Array(n);
    let f = 0;
    await emFila(n, 4, async (k) => {
      partes[k] = await tentar(() => files.get(a.id, k, signal));
      aoAndar?.(++f / n);
    });
    if (partes.reduce((s, p) => s + p.length, 0) !== Number(a.tamanho)) throw new Error('o arquivo veio incompleto. Tente de novo.');
    // O tipo é decidido aqui, não pelo que está gravado: só imagem e PDF de verdade abrem no navegador.
    const type = ehImagem(a) ? mimeDe(a) : ehPdf(a) && comecaPdf(partes[0]) ? 'application/pdf' : 'application/octet-stream';
    const blob = new Blob(partes, { type });
    soltaAberto();
    aberto = { id: a.id, blob, url: URL.createObjectURL(blob) };
    return aberto;
  }
  function salvarNoAparelho(arq, a) {
    const link = document.createElement('a');
    link.href = arq.url;
    link.download = a.nome;
    document.body.append(link);
    link.click();
    link.remove();
  }
  const arquivoDe = (arq, a) => new File([arq.blob], a.nome, { type: /^[\w.+-]+\/[\w.+-]+$/.test(mimeDe(a)) ? mimeDe(a) : 'application/octet-stream' });
  function podeEnviar(arq, a) {
    try {
      return !!navigator.canShare?.({ files: [arquivoDe(arq, a)] });
    } catch {
      return false;
    }
  }

  const anexoDe = (id) => anexosDe(S.journal?.[S.notaId]).find((a) => a.id === id);

  let verCtrl = null;
  modal.addEventListener('close', () => verCtrl?.abort());
  async function verAnexo(a) {
    verCtrl?.abort();
    const ctrl = (verCtrl = new AbortController());
    const id = esc(a.id);
    const nome = esc(a.nome);
    const naTela = () => modal.open && $('[data-anexo-ver]', modal)?.dataset.anexoVer === a.id;
    openModal(`<div class="modal-body anexo-ver" data-anexo-ver="${id}">${modalHead(nome)}
      <div class="anexo-palco"><div class="anexo-carrega"><span>Abrindo…</span><div class="anexo-barra"><i data-ver-pct></i></div></div></div></div>`);
    let arq;
    try {
      arq = await baixar(a, (p) => {
        const el = $('[data-ver-pct]', modal);
        if (el) el.style.width = `${Math.round(p * 100)}%`;
      }, ctrl.signal);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (naTela()) closeModal();
      return toast(`Não deu para abrir. ${erroArq(err)}`, 6000);
    }
    if (ctrl.signal.aborted || !naTela()) return;
    const img = arq.blob.type.startsWith('image/');
    const pdf = arq.blob.type === 'application/pdf';
    const [cls, rot] = tipoArq(a);
    $('.anexo-palco', modal).innerHTML = img
      ? `<img class="anexo-img" src="${arq.url}" alt="${nome}">`
      : `<div class="anexo-doc"><span class="anexo-tipo grande ${cls}">${esc(rot)}</span><p class="muted sm">${tam(a.tamanho)}${pdf ? '' : ' · este tipo de arquivo abre depois de baixar'}</p></div>`;
    $('.anexo-ver', modal).insertAdjacentHTML(
      'beforeend',
      `<footer class="modal-actions">
        <button type="button" class="btn ghost danger-text" data-action="anexo-del" data-id="${id}" aria-label="Excluir arquivo">${icon('trash')}<span class="so-largo">Excluir</span></button>
        <span class="grow"></span>
        ${img || pdf ? `<a class="btn ghost" href="${arq.url}" target="_blank" rel="noopener">${icon('abrir')}Abrir</a>` : ''}
        ${podeEnviar(arq, a) ? `<button type="button" class="btn ghost" data-action="anexo-enviar" data-id="${id}">${icon('compartilhar')}Enviar</button>` : ''}
        <a class="btn primary" href="${arq.url}" download="${nome}">${icon('download')}Baixar</a>
      </footer>`,
    );
  }

  // -------------------------------------------------------------------------
  // Telas
  // -------------------------------------------------------------------------

  const filtro = () => norm(S.journalBusca || '');
  // A busca olha o título, o texto, o nome dos arquivos e o nome do grupo.
  const bate = (e, q) =>
    !q || norm([e.titulo, e.texto, grupoDe(e.grupoId)?.nome, ...anexosDe(e).map((a) => a.nome)].filter(Boolean).join('\n')).includes(q);

  const dataTxt = (ms) => {
    const d = new Date(Number(ms));
    return Number.isFinite(d.getTime()) ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : '';
  };
  const criadaTxt = (e) => (Number(e.criadoEm) > 0 ? dataTxt(e.criadoEm) : dataTxt(U.parseYmd(dataDe(e)).getTime()));

  // Cada grupo ganha uma cor (sai do nome: sempre a mesma), para as pastas não ficarem todas iguais.
  const CORES_GRUPO = ['#8b5cf6', '#0ea5e9', '#14b8a6', '#22c55e', '#eab308', '#f97316', '#ef4444', '#ec4899', '#6366f1', '#06b6d4'];
  const corGrupo = (nome) => {
    let h = 0;
    for (const ch of String(nome || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    return CORES_GRUPO[h % CORES_GRUPO.length];
  };

  function itemHTML(e, { grupo = false } = {}) {
    const q = (S.journalBusca || '').trim().toLowerCase();
    const txt = (e.texto || '').trim();
    // Trecho: o texto (sem a primeira linha, quando ela já é o nome) ou o pedaço em volta da palavra buscada.
    const resto = (e.titulo || '').trim() ? txt : txt.slice(txt.split('\n')[0].length).trim();
    const base = q && !resto.toLowerCase().includes(q) ? txt : resto;
    const i = q ? Math.max(0, base.toLowerCase().indexOf(q)) : 0;
    const de = Math.max(0, i - 40);
    const ate = de + 120;
    const trecho = base ? (de > 0 ? '…' : '') + base.slice(de, ate) + (ate < base.length ? '…' : '') : '';
    const d = dataDe(e);
    const rel = U.relativo(d);
    const anx = anexosDe(e);
    const n = anx.length;
    // Post-it: a cor vem do primeiro anexo (PDF vermelho, imagem azul...); só texto fica amarelo.
    const tp = n ? tipoArq(anx[0]) : null;
    const TP_ICONE = { pdf: 'arquivo', img: 'imagem', vid: 'video', doc: 'arquivo', xls: 'tabela', ppt: 'arquivo', out: 'clipe' };
    const selo = tp ? `<span class="pi-tipo">${icon(TP_ICONE[tp[0]] || 'clipe')}${esc(tp[1])}${n > 1 ? ` +${n - 1}` : ''}</span>` : '';
    const g = grupo ? grupoDe(e.grupoId) : null;
    const sel = S.notaSel;
    const marcada = !!sel?.has(e.id);
    return `<li><button type="button" class="journal-item tp-${tp ? tp[0] : 'txt'}${e.id === S.notaId ? ' on' : ''}${marcada ? ' sel' : ''}" data-id="${esc(e.id)}"
      ${sel ? `data-action="nota-marca" aria-pressed="${marcada}"` : 'data-action="nota-open" draggable="true"'}>
      ${sel ? `<span class="journal-check" aria-hidden="true">${marcada ? icon('check') : ''}</span>` : ''}
      <span class="journal-corpo">
        ${selo}
        <span class="journal-tit">${esc(tituloDe(e))}</span>
        ${trecho ? `<span class="journal-snippet">${esc(trecho)}</span>` : ''}
        <span class="journal-date"><span class="journal-criada" title="Data em que a anotação foi criada">${/^(Hoje|Ontem)$/.test(rel) ? rel : esc(criadaTxt(e))}</span>${n ? ` · ${icon('clipe')}${n}` : ''}${g ? ` · ${icon('pasta')}${esc(g.nome)}` : ''}</span>
      </span></button></li>`;
  }
  const listaHTML = (lista, opt) => lista.map((e) => itemHTML(e, opt)).join('');

  // Barra de cima da lista: "Selecionar" fica sempre ali. No modo de seleção ela vira Mover (só anotações), Excluir e Cancelar.
  function barraHTML(rotulo, tem) {
    if (S.notaSel) {
      const n = S.notaSel.size;
      const g = gSel().size;
      const txt = g && n ? plural(n + g, 'selecionado', 'selecionados') : g ? plural(g, 'grupo', 'grupos') : plural(n, 'selecionada', 'selecionadas');
      return `<div class="journal-barra sel"><strong>${txt}</strong><span class="grow"></span>
        ${n && !g ? `<button type="button" class="btn primary sm" data-action="nota-mover">${icon('pasta')}Mover<span class="so-largo"> para grupo</span></button>` : ''}
        <button type="button" class="btn danger sm" data-action="nota-sel-del" ${n || g ? '' : 'disabled'}>${icon('trash')}Excluir</button>
        <button type="button" class="btn ghost sm" data-action="nota-sel" aria-label="Cancelar a seleção">${icon('x')}<span class="so-largo">Cancelar</span></button></div>`;
    }
    return `<div class="journal-barra"><p class="muted sm journal-conta">${rotulo}</p><span class="grow"></span>
      ${tem ? `<button type="button" class="btn ghost sm" data-action="nota-sel">${icon('marcar')}Selecionar</button>` : ''}</div>`;
  }

  // Miolo da lista (grupos, contagem e anotações). É o que a busca redesenha.
  function corpoHTML() {
    const q = filtro();
    const todas = notas().filter(temAlgo);
    const g = grupoDe(S.notaGrupo);
    if (g) {
      const lista = ordena(todas.filter((e) => grupoIdDe(e) === g.id && bate(e, q)));
      const outros = gruposOrdenados().filter((x) => x.id !== g.id);
      return `
        <div class="grupo-soltar" aria-hidden="true">
          <span class="grupo-alvo" data-drop-grupo="">Solte aqui para tirar do grupo</span>
          ${outros.map((x) => `<span class="grupo-alvo" data-drop-grupo="${esc(x.id)}">${icon('pasta')}${esc(x.nome)}</span>`).join('')}
        </div>
        ${barraHTML(q ? plural(lista.length, 'encontrada', 'encontradas') : plural(lista.length, 'anotação neste grupo', 'anotações neste grupo'), lista.length > 0)}
        ${lista.length
          ? `<ul class="journal-list" id="journal-list">${listaHTML(lista)}</ul>`
          : `<p class="muted sm journal-vazio">${q ? 'Nada encontrado neste grupo.' : 'Este grupo está vazio. Toque em “Nova” para criar uma anotação aqui, ou mova para cá as que já existem.'}</p>`}`;
    }
    if (q) {
      const lista = ordena(todas.filter((e) => bate(e, q)));
      return `${barraHTML(plural(lista.length, 'encontrada', 'encontradas'), lista.length > 0)}
        ${lista.length ? `<ul class="journal-list" id="journal-list">${listaHTML(lista, { grupo: true })}</ul>` : '<p class="muted sm journal-vazio">Nada encontrado.</p>'}`;
    }
    const gs = gruposOrdenados();
    const soltas = ordena(todas.filter((e) => !grupoIdDe(e)));
    const emUso = usado();
    return `
      ${barraHTML(`${plural(todas.length, 'anotação', 'anotações')}${gs.length ? ` · ${plural(gs.length, 'grupo', 'grupos')}` : ''}`, todas.length > 0 || gs.length > 0)}
      ${gs.length ? `<h2 class="journal-sec">${icon('pasta')}Grupos</h2>` : ''}
      <ul class="grupos" aria-label="Grupos">
        ${gs
          .map((x) => {
            const n = todas.filter((e) => grupoIdDe(e) === x.id).length;
            const criado = Number(x.criadoEm) > 0 ? dataTxt(x.criadoEm) : '';
            const marc = !!S.notaSel && gSel().has(x.id);
            return `<li><button type="button" class="grupo${marc ? ' sel' : ''}" style="--c:${corGrupo(x.nome)}" data-id="${esc(x.id)}" ${S.notaSel ? `data-action="grupo-marca" aria-pressed="${marc}"` : `data-action="grupo-open" data-drop-grupo="${esc(x.id)}"`}${criado ? ` title="Criado em ${esc(criado)}"` : ''}>
              ${S.notaSel ? `<span class="journal-check" aria-hidden="true">${marc ? icon('check') : ''}</span>` : ''}
              <span class="grupo-ic">${icon('pasta')}</span>
              <span class="grupo-nome">${esc(x.nome)}</span>
              <span class="grupo-info">${n ? plural(n, 'anotação', 'anotações') : 'Vazio'}</span></button></li>`;
          })
          .join('')}
      </ul>
      ${gs.length && soltas.length ? `<h2 class="journal-sec">${icon('diario')}Fora de grupos</h2>` : ''}
      ${soltas.length
        ? `<ul class="journal-list" id="journal-list">${listaHTML(soltas)}</ul>`
        : `<p class="muted sm journal-vazio">${todas.length ? 'Todas as anotações estão em grupos.' : 'Suas anotações aparecem aqui. Toque em “Nova” para criar a primeira. Dá para anexar documentos e fotos em cada uma.'}</p>`}
      ${emUso ? `<p class="muted sm journal-uso">${icon('clipe')}Arquivos guardados: ${tam(emUso)} de ${tam(MAX_TOTAL)}</p>` : ''}`;
  }

  const buscaHTML = (onde) =>
    `<label class="journal-search">${icon('busca')}<input type="search" data-journal-search placeholder="Buscar ${onde}" value="${esc(S.journalBusca || '')}" aria-label="Buscar ${onde}"></label>`;
  const novaBtn = `<button type="button" class="btn primary" data-action="nota-nova">${icon('plus')}<span>Nova<span class="so-largo"> anotação</span></span></button>`;
  const grupoBtn = `<button type="button" class="btn soft" data-action="grupo-novo">${icon('pasta')}<span><span class="so-largo">Novo grupo</span><span class="so-curto">Grupo</span></span></button>`;

  function viewLista() {
    const g = grupoDe(S.notaGrupo);
    const head = g
      ? `<header class="page-head"><div class="daynav">
          <button type="button" class="icon-btn" data-action="grupo-sair" aria-label="Voltar para as anotações" title="Todas as anotações">${icon('left')}</button>
          <div class="daynav-title"><span class="eyebrow">Anotações · Grupo</span><h1>${esc(g.nome)}</h1></div>
          <button type="button" class="icon-btn" data-action="grupo-edit" data-id="${esc(g.id)}" aria-label="Renomear o grupo" title="Renomear o grupo">${icon('edit')}</button>
          <button type="button" class="icon-btn" data-action="grupo-del" data-id="${esc(g.id)}" aria-label="Excluir o grupo" title="Excluir o grupo">${icon('trash')}</button>
        </div><div class="head-btns">${novaBtn}</div></header>`
      : `<header class="page-head journal-head">
          <div><p class="eyebrow">Notas e documentos · ${agora()}</p><h1>Anotações</h1></div>
          <div class="head-btns">${grupoBtn}${novaBtn}</div></header>`;
    return `${head}
      <section class="card journal-index">
        ${buscaHTML(g ? 'neste grupo' : 'nas anotações')}
        <div id="notas-corpo">${corpoHTML()}</div>
      </section>`;
  }

  function anexosHTML(e) {
    const lista = anexosDe(e);
    const ups = subindoEm(e.id);
    const total = lista.reduce((s, a) => s + (Number(a.tamanho) || 0), 0);
    const linha = (a) => {
      const [cls, rot] = tipoArq(a);
      const mini = typeof a.mini === 'string' && a.mini.length < 24000 && MINI_OK.test(a.mini) ? a.mini : '';
      const id = esc(a.id);
      const nome = esc(a.nome);
      return `<li class="anexo">
        <button type="button" class="anexo-abrir" data-action="anexo-open" data-id="${id}" title="Abrir">
          ${mini ? `<img class="anexo-mini" src="${mini}" alt="">` : `<span class="anexo-tipo ${cls}">${esc(rot)}</span>`}
          <span class="anexo-txt"><span class="anexo-nome">${nome}</span><span class="anexo-info">${esc(rot)} · ${tam(a.tamanho)}</span></span>
        </button>
        <button type="button" class="icon-btn sm" data-action="anexo-baixar" data-id="${id}" aria-label="Baixar ${nome}" title="Baixar">${icon('download')}</button>
        <button type="button" class="icon-btn sm" data-action="anexo-del" data-id="${id}" aria-label="Excluir ${nome}" title="Excluir">${icon('trash')}</button>
      </li>`;
    };
    const subindoLinha = (u) => {
      const pct = Math.round(u.pct * 100);
      return `<li class="anexo subindo">
        <span class="anexo-abrir"><span class="anexo-tipo out">…</span>
          <span class="anexo-txt"><span class="anexo-nome">${esc(u.nome)}</span>
          <span class="anexo-info" data-up-txt="${u.id}">Enviando… ${pct}%</span>
          <span class="anexo-barra"><i data-up="${u.id}" style="width:${pct}%"></i></span></span></span>
        <button type="button" class="icon-btn sm" data-action="anexo-cancelar" data-id="${u.id}" aria-label="Cancelar o envio" title="Cancelar">${icon('x')}</button>
      </li>`;
    };
    return `<header class="anexos-head">
        <h2>${icon('clipe')}Arquivos${lista.length ? `<span class="muted"> · ${lista.length} · ${tam(total)}</span>` : ''}</h2>
        <label class="btn soft sm">${icon('plus')}Anexar<input type="file" multiple hidden data-anexo-file></label>
      </header>
      ${lista.length || ups.length
        ? `<ul class="anexos-list">${lista.map(linha).join('')}${ups.map(subindoLinha).join('')}</ul>`
        : '<p class="muted sm anexos-vazio">Documentos, fotos e PDFs, até 50 MB cada. Só a sua conta abre.</p>'}`;
  }

  function viewNota(e) {
    const d = dataDe(e);
    const hoje = d === U.todayStr();
    const texto = e.texto || '';
    const gid = grupoIdDe(e);
    const id = esc(e.id);
    return `
    <header class="page-head">
      <div class="daynav">
        <button type="button" class="icon-btn" data-action="nota-fechar" aria-label="Voltar para as anotações" title="Voltar">${icon('left')}</button>
        <div class="daynav-title"><span class="eyebrow">Anotações · ${esc(U.relativo(d))} · ${hoje ? clock() : `hoje é ${agora()}`}</span><h1>${esc(U.fmtDiaLongo(d))}</h1></div>
        <button type="button" class="btn ghost sm diario-todas" data-action="nota-todas" aria-label="Todas as anotações" title="Todas as anotações">${icon('diario')}<span>Todas as anotações</span></button>
        <button type="button" class="icon-btn" data-action="nota-del" aria-label="Excluir esta anotação" title="Excluir esta anotação">${icon('trash')}</button>
      </div>
    </header>
    <div class="journal-layout">
      <section class="card journal-page" data-nota="${id}">
        <input class="journal-titulo" data-nota-titulo maxlength="120" placeholder="Título" aria-label="Título da anotação" autocomplete="off" value="${esc(e.titulo || '')}">
        <div class="journal-meta">
          <label class="journal-grupo">${icon('pasta')}<select data-nota-grupo aria-label="Grupo desta anotação">
            <option value="">Sem grupo</option>
            ${gruposOrdenados().map((g) => `<option value="${esc(g.id)}"${g.id === gid ? ' selected' : ''}>${esc(g.nome)}</option>`).join('')}
            <option value="__novo">Novo grupo…</option>
          </select></label>
        </div>
        <textarea data-journal aria-label="Texto da anotação"
          placeholder="Escreva livremente: ideias, dados, lembretes…&#10;Sem título, a primeira linha vira o nome da anotação.">${esc(texto)}</textarea>
        <section class="anexos" id="anexos">${anexosHTML(e)}</section>
        <footer class="journal-foot"><span data-journal-count>${plural(palavras(texto), 'palavra', 'palavras')}</span><span data-journal-status></span></footer>
      </section>
      <aside class="card journal-side">
        ${buscaHTML('nas anotações')}
        <ul class="journal-list" id="journal-list">${listaHTML(ordena(notas().filter((x) => temAlgo(x) && bate(x, filtro()))), { grupo: true })}</ul>
      </aside>
    </div>`;
  }

  function view() {
    if (!S.journal || !S.grupos) {
      carregar();
      return loading();
    }
    const e = S.notaId ? S.journal[S.notaId] : null;
    if (e) return viewNota(e);
    S.notaId = null;
    if (!grupoDe(S.notaGrupo)) S.notaGrupo = null;
    return viewLista();
  }

  // -------------------------------------------------------------------------
  // Janelas
  // -------------------------------------------------------------------------

  function openGrupo(g, ids = []) {
    openModal(`<form class="modal-body" data-form="grupo" autocomplete="off">
      ${modalHead(g ? 'Grupo' : 'Novo grupo')}
      <input type="hidden" name="id" value="${esc(g?.id || '')}">
      <input type="hidden" name="notas" value="${esc(ids.join(','))}">
      <label class="field"><span>Nome do grupo</span>
        <input name="nome" required maxlength="60" placeholder="Ex.: Documentos João" value="${esc(g?.nome || '')}" autofocus></label>
      ${!g && ids.length ? `<p class="muted sm">${ids.length === 1 ? 'A anotação entra' : `As ${ids.length} anotações entram`} neste grupo.</p>` : ''}
      ${modalFoot(g ? 'grupo-del' : null, g?.id || '')}
    </form>`);
  }

  function saveGrupo(form) {
    const nome = form.elements.nome.value.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!nome) return;
    const id = form.elements.id.value;
    if ((S.grupos || []).some((g) => g.id !== id && norm(g.nome || '') === norm(nome))) return toast('Já existe um grupo com esse nome.');
    if (id) {
      const g = grupoDe(id);
      if (g) {
        g.nome = nome;
        persist(db.batch([{ type: 'merge', col: 'journalGroups', id, data: { nome } }]));
      }
    } else {
      const g = { id: U.newId(), nome, criadoEm: Date.now() };
      S.grupos.push(g);
      persist(db.set('journalGroups', g.id, { nome, criadoEm: g.criadoEm }));
      const ids = form.elements.notas.value.split(',').filter(Boolean);
      if (ids.length) {
        mover(ids, g.id);
        S.notaSel = null;
        toast(ids.length === 1 ? `Anotação movida para “${nome}”.` : `${ids.length} anotações movidas para “${nome}”.`);
      }
    }
    closeModal();
    render();
  }

  // Excluir o que está marcado: as anotações (com os arquivos delas) e os grupos (as anotações de dentro voltam a ficar soltas).
  async function excluirSel() {
    const ns = [...(S.notaSel || [])].map((id) => S.journal?.[id]).filter(Boolean);
    const gs = [...gSel()].map(grupoDe).filter(Boolean);
    if (!ns.length && !gs.length) return;
    flushSaves();
    const idsN = new Set(ns.map((e) => e.id));
    const idsG = new Set(gs.map((g) => g.id));
    const arqs = ns.reduce((t, e) => t + anexosDe(e).length, 0);
    const ficam = notas().filter((e) => idsG.has(e.grupoId) && !idsN.has(e.id)).length;
    const oque = [ns.length ? `${plural(ns.length, 'anotação', 'anotações')}${arqs ? ` (com ${plural(arqs, 'arquivo', 'arquivos')})` : ''}` : '', gs.length ? plural(gs.length, 'grupo', 'grupos') : '']
      .filter(Boolean)
      .join(' e ');
    const aviso = ficam ? ` ${ficam === 1 ? 'A anotação de dentro não é apagada: volta a ficar solta.' : `As ${ficam} anotações de dentro não são apagadas: voltam a ficar soltas.`}` : '';
    if (!(await ask(`Excluir ${oque}?${aviso}${ns.length ? ' Não dá para desfazer.' : ''}`))) return;
    const ops = [];
    let feitas = 0;
    let erro = null;
    for (const e of ns) {
      subindoEm(e.id).forEach((u) => u.ctrl.abort());
      try {
        for (const a of anexosDe(e)) await files.remove(a.id, a.partes); // primeiro os arquivos: se falhar, a anotação continua inteira
      } catch (err) {
        erro = err;
        break;
      }
      if (!e.nova) ops.push({ type: 'delete', col: 'journal', id: e.id });
      if (S.notaId === e.id) {
        S.notaId = null;
        soltaAberto();
      }
      delete S.journal[e.id];
      feitas++;
    }
    if (!erro) {
      for (const g of gs) {
        ops.push({ type: 'delete', col: 'journalGroups', id: g.id });
        for (const e of notas().filter((x) => x.grupoId === g.id)) {
          e.grupoId = null;
          if (!e.nova) ops.push({ type: 'merge', col: 'journal', id: e.id, data: { grupoId: null } });
        }
      }
      S.grupos = S.grupos.filter((x) => !idsG.has(x.id));
      if (idsG.has(S.notaGrupo)) S.notaGrupo = null;
    }
    persist(db.batch(ops));
    S.notaSel = null;
    S.grupoSel = new Set();
    render();
    if (erro) return toast(`Não deu para excluir tudo. ${erroArq(erro)}`, 6000);
    toast(`Excluído: ${[feitas ? plural(feitas, 'anotação', 'anotações') : '', gs.length ? plural(gs.length, 'grupo', 'grupos') : ''].filter(Boolean).join(' e ')}.`);
  }

  function openMover() {
    const ids = [...(S.notaSel || [])];
    if (!ids.length) return;
    const algumaEmGrupo = ids.some((id) => S.journal[id] && grupoIdDe(S.journal[id]));
    openModal(`<div class="modal-body">
      ${modalHead(`Mover ${plural(ids.length, 'anotação', 'anotações')}`)}
      <div class="mover-lista">
        ${gruposOrdenados().map((g) => `<button type="button" class="mover-op" data-action="nota-mover-para" data-id="${esc(g.id)}">${icon('pasta')}<span>${esc(g.nome)}</span></button>`).join('')}
        ${algumaEmGrupo ? `<button type="button" class="mover-op" data-action="nota-mover-para" data-id="">${icon('undo')}<span>Tirar do grupo (deixar solta)</span></button>` : ''}
        <button type="button" class="mover-op novo" data-action="grupo-novo" data-sel="1">${icon('plus')}<span>Novo grupo…</span></button>
      </div>
    </div>`);
  }

  // -------------------------------------------------------------------------
  // Ações
  // -------------------------------------------------------------------------

  const ACTIONS = {
    'nota-nova': () => {
      flushSaves();
      fecharNota();
      const id = U.newId();
      S.journal[id] = { id, data: U.todayStr(), titulo: '', texto: '', grupoId: grupoDe(S.notaGrupo)?.id || null, anexos: [], criadoEm: Date.now(), nova: true };
      S.notaId = id;
      S.notaSel = null;
      render();
      window.scrollTo(0, 0);
      $('[data-nota-titulo]')?.focus();
    },
    'nota-open': ({ id }) => {
      if (!S.journal?.[id]) return;
      flushSaves();
      fecharNota();
      S.notaId = id;
      render();
      if (!isWide()) window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    'nota-fechar': () => {
      flushSaves();
      fecharNota();
      render();
    },
    'nota-todas': () => {
      flushSaves();
      fecharNota();
      S.notaGrupo = null;
      render();
    },
    'nota-del': async () => {
      const e = S.journal?.[S.notaId];
      if (!e) return;
      flushSaves();
      const n = anexosDe(e).length;
      if (!temAlgo(e) && !subindoEm(e.id).length) {
        fecharNota();
        return render();
      }
      if (!(await ask(n ? `Excluir esta anotação e ${n === 1 ? 'o arquivo dela' : `os ${n} arquivos dela`}? Não dá para desfazer.` : 'Excluir esta anotação? Não dá para desfazer.'))) return;
      subindoEm(e.id).forEach((u) => u.ctrl.abort());
      try {
        for (const a of anexosDe(e)) await files.remove(a.id, a.partes); // primeiro os arquivos: se falhar, a anotação continua inteira
      } catch (err) {
        return toast(`Não deu para excluir. ${erroArq(err)}`, 6000);
      }
      if (!e.nova) persist(db.remove('journal', e.id));
      delete S.journal[e.id];
      S.notaId = null;
      soltaAberto();
      render();
      toast('Anotação excluída.');
    },
    'nota-sel': () => {
      S.notaSel = S.notaSel ? null : new Set();
      S.grupoSel = new Set();
      $('#notas-corpo').innerHTML = corpoHTML();
    },
    'grupo-marca': ({ id }) => {
      if (!S.notaSel || !grupoDe(id)) return;
      if (gSel().has(id)) gSel().delete(id);
      else gSel().add(id);
      const y = window.scrollY;
      $('#notas-corpo').innerHTML = corpoHTML();
      window.scrollTo(0, y);
    },
    'nota-sel-del': () => excluirSel(),
    'nota-marca': ({ id }) => {
      if (!S.notaSel) return;
      if (S.notaSel.has(id)) S.notaSel.delete(id);
      else S.notaSel.add(id);
      const y = window.scrollY;
      $('#notas-corpo').innerHTML = corpoHTML();
      window.scrollTo(0, y);
    },
    'nota-mover': () => openMover(),
    'nota-mover-para': ({ id }) => {
      const g = grupoDe(id);
      const n = mover([...(S.notaSel || [])], g?.id || null);
      S.notaSel = null;
      closeModal();
      render();
      if (n) toast(g ? `${plural(n, 'anotação movida', 'anotações movidas')} para “${g.nome}”.` : `${plural(n, 'anotação ficou solta', 'anotações ficaram soltas')}.`);
    },
    'grupo-novo': ({ sel, nota }) => openGrupo(null, sel ? [...(S.notaSel || [])] : nota ? [nota] : []),
    'grupo-edit': ({ id }) => {
      const g = grupoDe(id);
      if (g) openGrupo(g);
    },
    'grupo-open': ({ id }) => {
      if (!grupoDe(id)) return;
      S.notaGrupo = id;
      S.notaSel = null;
      S.journalBusca = '';
      render();
      window.scrollTo(0, 0);
    },
    'grupo-sair': () => {
      S.notaGrupo = null;
      S.notaSel = null;
      S.journalBusca = '';
      render();
    },
    'grupo-del': async ({ id }) => {
      const g = grupoDe(id);
      if (!g) return;
      const dentro = notas().filter((e) => e.grupoId === id);
      const aviso = dentro.length ? ` ${dentro.length === 1 ? 'A anotação dele não é apagada: volta a ficar solta.' : `As ${dentro.length} anotações dele não são apagadas: voltam a ficar soltas.`}` : '';
      if (!(await ask(`Excluir o grupo “${g.nome}”?${aviso}`))) return;
      const ops = [{ type: 'delete', col: 'journalGroups', id }];
      for (const e of dentro) {
        e.grupoId = null;
        if (!e.nova) ops.push({ type: 'merge', col: 'journal', id: e.id, data: { grupoId: null } });
      }
      persist(db.batch(ops));
      S.grupos = S.grupos.filter((x) => x.id !== id);
      if (S.notaGrupo === id) S.notaGrupo = null;
      render();
      toast('Grupo excluído.');
    },
    'anexo-open': ({ id }) => {
      const a = anexoDe(id);
      if (a) verAnexo(a);
    },
    'anexo-baixar': async ({ id }, el) => {
      const a = anexoDe(id);
      if (!a || el.dataset.ocupado) return;
      el.dataset.ocupado = '1';
      try {
        const arq = await baixar(a, (p) => toast(`Baixando “${a.nome}”… ${Math.round(p * 100)}%`, 60000));
        salvarNoAparelho(arq, a);
        toast(`“${a.nome}” baixado.`);
      } catch (err) {
        toast(`Não deu para baixar. ${erroArq(err)}`, 6000);
      } finally {
        delete el.dataset.ocupado;
      }
    },
    'anexo-enviar': async ({ id }) => {
      const a = anexoDe(id);
      if (!a || aberto?.id !== id) return;
      try {
        await navigator.share({ files: [arquivoDe(aberto, a)], title: a.nome });
      } catch (err) {
        if (err?.name !== 'AbortError') toast('Não deu para enviar por aqui. Use “Baixar”.');
      }
    },
    'anexo-cancelar': ({ id }) => subindo.get(id)?.ctrl.abort(),
    'anexo-del': async ({ id }) => {
      const notaId = S.notaId;
      const a = anexoDe(id);
      if (!a) return;
      if (!(await ask(`Excluir o arquivo “${a.nome}”? Não dá para desfazer.`))) return;
      try {
        await files.remove(a.id, a.partes);
      } catch (err) {
        return toast(`Não deu para excluir. ${erroArq(err)}`, 6000);
      }
      const e = S.journal?.[notaId];
      if (!e) return;
      e.anexos = anexosDe(e).filter((x) => x.id !== id);
      if (aberto?.id === id) soltaAberto();
      if (temAlgo(e)) gravar(notaId, ['anexos']);
      else {
        // Era só o arquivo: sem ele a anotação fica vazia e some.
        if (!e.nova) persist(db.remove('journal', notaId));
        e.nova = true;
      }
      pintaAnexos(notaId);
      toast('Arquivo excluído.');
    },
  };

  // -------------------------------------------------------------------------
  // Digitação, escolha de arquivo, arrastar e colar
  // -------------------------------------------------------------------------

  function onInput(el) {
    if (el.matches('[data-journal], [data-nota-titulo]')) {
      const e = S.journal?.[S.notaId];
      if (!e) return true;
      if (el.matches('[data-journal]')) {
        e.texto = el.value;
        setStatus('[data-journal-count]', plural(palavras(el.value), 'palavra', 'palavras'));
      } else e.titulo = el.value.slice(0, 120);
      setStatus('[data-journal-status]', 'Salvando…');
      const id = e.id;
      debounceSave(`nota:${id}`, () => salvarTexto(id), 900);
      return true;
    }
    if (el.matches('[data-journal-search]')) {
      S.journalBusca = el.value;
      const corpo = $('#notas-corpo');
      if (corpo) corpo.innerHTML = corpoHTML();
      else $('#journal-list').innerHTML = listaHTML(ordena(notas().filter((e) => temAlgo(e) && bate(e, filtro()))), { grupo: true });
      return true;
    }
    return false;
  }

  function onChange(el) {
    if (el.matches('[data-anexo-file]')) {
      const lista = [...(el.files || [])];
      el.value = '';
      enviarVarios(S.notaId, lista);
      return true;
    }
    if (el.matches('[data-nota-grupo]')) {
      const e = S.journal?.[S.notaId];
      if (!e) return true;
      if (el.value === '__novo') {
        el.value = grupoIdDe(e) || '';
        openGrupo(null, [e.id]);
      } else {
        const g = grupoDe(el.value);
        mover([e.id], g?.id || null);
        toast(g ? `Movida para “${g.nome}”.` : 'Anotação fora de grupos.');
      }
      return true;
    }
    return false;
  }

  // Enter no título desce para o texto.
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || !ev.target.matches?.('[data-nota-titulo]')) return;
    ev.preventDefault();
    $('[data-journal]')?.focus();
  });

  // Colar uma imagem (ex.: print) dentro da anotação anexa o arquivo.
  document.addEventListener('paste', (ev) => {
    if (!S.notaId || !ev.target.matches?.('[data-journal], [data-nota-titulo]')) return;
    const lista = [...(ev.clipboardData?.files || [])];
    if (!lista.length || ev.clipboardData.getData('text/plain')) return; // com texto junto, cola o texto normalmente
    ev.preventDefault();
    enviarVarios(S.notaId, lista);
  });

  // Arrastar: uma anotação para dentro de um grupo, ou arquivos do computador para a anotação aberta.
  let arrastando = null;
  const temArquivos = (ev) => [...(ev.dataTransfer?.types || [])].includes('Files');
  const limpaAlvo = () => document.querySelectorAll('.alvo-on').forEach((x) => x.classList.remove('alvo-on'));
  document.addEventListener('dragstart', (ev) => {
    const it = ev.target.closest?.('.journal-item[draggable="true"]');
    const e = it && S.journal?.[it.dataset.id];
    if (!e) return;
    arrastando = [e.id];
    ev.dataTransfer.effectAllowed = 'move';
    ev.dataTransfer.setData('text/plain', tituloDe(e));
    document.body.classList.add('arrastando-nota');
  });
  document.addEventListener('dragend', () => {
    arrastando = null;
    document.body.classList.remove('arrastando-nota');
    limpaAlvo();
  });
  document.addEventListener('dragover', (ev) => {
    const alvo = arrastando
      ? ev.target.closest?.('[data-drop-grupo]')
      : S.notaId && temArquivos(ev)
        ? ev.target.closest?.('.journal-page')
        : null;
    if (!alvo) return limpaAlvo();
    ev.preventDefault();
    ev.dataTransfer.dropEffect = arrastando ? 'move' : 'copy';
    if (!alvo.classList.contains('alvo-on')) {
      limpaAlvo();
      alvo.classList.add('alvo-on');
    }
  });
  document.addEventListener('drop', (ev) => {
    limpaAlvo();
    if (arrastando) {
      const alvo = ev.target.closest?.('[data-drop-grupo]');
      if (!alvo) return;
      ev.preventDefault();
      const g = grupoDe(alvo.dataset.dropGrupo);
      const n = mover(arrastando, g?.id || null);
      arrastando = null;
      document.body.classList.remove('arrastando-nota');
      render();
      if (n) toast(g ? `Anotação movida para “${g.nome}”.` : 'Anotação fora de grupos.');
    } else if (S.notaId && temArquivos(ev) && ev.target.closest?.('.journal-page')) {
      ev.preventDefault();
      enviarVarios(S.notaId, [...ev.dataTransfer.files]);
    }
  });

  // -------------------------------------------------------------------------
  // Backup e importação (usados em js/app.js)
  // -------------------------------------------------------------------------

  // Lista para o backup. Os arquivos anexados não entram (só o nome deles): ficam no servidor.
  async function exportar() {
    const [rows, gs] = await busca();
    const nomeGrupo = (id) => gs.find((g) => g.id === id)?.nome;
    return ordena(rows.filter(temAlgo))
      .reverse()
      .map((j) => {
        const o = { data: dataDe(j), texto: j.texto || '' };
        if ((j.titulo || '').trim()) o.titulo = j.titulo.trim();
        if (nomeGrupo(j.grupoId)) o.grupo = nomeGrupo(j.grupoId);
        if (anexosDe(j).length) o.arquivos = anexosDe(j).map((a) => a.nome);
        return o;
      });
  }

  reset();
  return { view, ACTIONS, FORMS: { grupo: saveGrupo }, onInput, onChange, entrar, sair, reset, exportar, temAlgo, dataDe, nova };
}
