import {
  initBackend,
  signIn,
  signOut,
  tudoEnviado,
  db,
  files,
  FILE_PART,
  idOk,
  access,
  isDemo,
  resetDemo,
  pushConfigured,
  getPushToken,
  deletePushToken,
} from './store.js';
import * as U from './utils.js';
import { icon, LOGO, GOOGLE } from './icons.js';
import { createFin } from './financas.js';
import { createExtras } from './extras.js';
import { createNotas } from './notas.js';
import * as FER from './feriados.js';

const { esc } = U;

// O app nunca roda dentro de outra página: assim nenhum site consegue colocá-lo "por baixo" para enganar os cliques.
if (window.top !== window.self) {
  document.documentElement.hidden = true;
  throw new Error('O app não abre dentro de outra página.');
}

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------

const DEFAULT_PROFILE = {
  tema: 'auto',
  agendaInicio: 6,
  agendaFim: 23,
  duracaoPadrao: 30,
  apelido: '',
  notifTarefas: true, // avisar antes das tarefas com horário
  avisoAntes: 10, // minutos (padrão para tarefas novas)
  notifPendentes: false, // lembrete de pendências no fim do dia
  notifPendentesHora: '21:00',
  // Relatório "Seu dia": o sono não conta; do acordar até a 1ª tarefa é "Acordou → 1ª tarefa".
  acordar: '07:00',
  comecoAte: '08:00',
  dormir: '23:30',
  abrirEm: 'painel', // tela que abre quando o app começa
  navOrdem: [], // ordem das áreas no menu (vazio = padrão)
  // Finanças: o que aparece no Resumo (Ajustes › Finanças: o que aparece).
  finVerPrev: true, // previsão do fim do mês
  finVerFalta: false, // "falta pagar" e "a receber" nas entradas, saídas e gráfico
  finVerVenc: true, // vencimento na linha do cartão
  finVerLimite: false, // barra do limite usado na linha do cartão
  finVerContas: true, // lista de contas
  finVerGraf: true, // gráfico de gastos e ganhos
  finVerBalanco: true, // balanço do ano
  finCambio: {}, // cotação das moedas das contas, em reais (ex.: { USD: 5.4 })
  finCambioAuto: true, // busca a cotação do dia sozinha, às 8h
  finCambioDia: '', // dia da última busca automática
  finCambioEm: 0, // quando a cotação mudou pela última vez (ms)
  finCambioMao: false, // a última mudança foi à mão
  finMoedaTotal: 'BRL', // moeda em que o saldo total aparece
  cidade: null, // { uf, id, nome }: a cidade dos feriados (Ajustes › Agenda)
  feriados: [], // feriados do estado e da cidade (formato em js/feriados.js)
  feriadosAno: 0, // ano da base de onde vieram
  gcal: [], // agendas do Google ligadas: { id, nome, url } (Ajustes › Agenda). Quem lê é o robô
  gcalRegras: [], // como cada evento da agenda entra no app: { k, n, titulo, cat, dur, off, sobre, aviso, antes } (Rotina › Agenda)
  gcalPedir: 0, // pedido para o robô ler as agendas de novo (ms)
};
// Google Agenda (v57). Na v61 o endereço secreto saiu: o robô lê a agenda com o login do dono, pelo ID dela.
// O ID fica guardado dentro de um endereço sem segredo, no formato de sempre (as versões antigas do app entendem).
// v63: nas outras contas liberadas quem lê a agenda é um script do Google que roda na conta de cada pessoa, depois
// que ela permite neste endereço. Ele grava `conta` (hora da última leitura) em agendaSync/estado.
const GCAL_APP = 'https://script.google.com/macros/s/AKfycbxr2tdMRZGUhebzd50vCMxE8aZNr2OHTAamUVQQp7oocntsjTKtMF8YGrU6q5s6ElvTEA/exec';
const gcalOutra = () => !S.isAdmin && !isDemo;
const gcalViva = (conta, min) => Number(conta) > 0 && Date.now() - Number(conta) < min * 60000;
const GCAL_CAL = /^[A-Za-z0-9._@#-]{3,190}$/;
const gcalUrl = (cal) => `https://calendar.google.com/calendar/ical/${encodeURIComponent(cal)}/public/basic.ics`;
// O ID da agenda a partir do que foi escolhido, digitado ou colado (do endereço antigo, só o ID é aproveitado).
const gcalCal = (v) => {
  let c = String(v ?? '').trim();
  const m = /^https:\/\/calendar\.google\.com\/calendar\/ical\/([^/]{3,400})\//.exec(c);
  if (m) {
    try {
      c = decodeURIComponent(m[1]);
    } catch {
      return '';
    }
  }
  return GCAL_CAL.test(c) ? c : '';
};
// As agendas que o robô enxerga (ele deixa a lista junto do estado da leitura): { c: ID, n: nome }.
const gcalListaLimpa = (l) =>
  (Array.isArray(l) ? l : [])
    .filter((a) => a && typeof a.c === 'string' && GCAL_CAL.test(a.c))
    .slice(0, 40)
    .map((a) => ({ c: a.c, n: String(a.n ?? '').slice(0, 60) || 'Agenda' }));
const GCAL_URL = /^https:\/\/calendar\.google\.com\/calendar\/ical\/[A-Za-z0-9._%@-]{3,200}\/(?:private-[A-Za-z0-9]{8,80}|public)\/(?:basic|full)\.ics$/;
const GCAL_MAX = 8;
const GCAL_DIAS = 60;
// O nome do evento sem acento, sem maiúscula e sem espaço sobrando: é por ele que a regra é achada (igual no robô).
const gcalChave = (v) =>
  String(v ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .slice(0, 80);
const gcalLimpa = (l) =>
  (Array.isArray(l) ? l : [])
    .filter((a) => a && typeof a.id === 'string' && /^[A-Za-z0-9]{6,40}$/.test(a.id) && typeof a.url === 'string' && GCAL_URL.test(a.url))
    .slice(0, GCAL_MAX)
    .map((a) => ({ id: a.id, nome: String(a.nome ?? '').slice(0, 40), url: gcalCal(a.url) ? gcalUrl(gcalCal(a.url)) : a.url }));
const gcalRegrasLimpa = (l) =>
  (Array.isArray(l) ? l : [])
    .filter((r) => r && typeof r.k === 'string' && gcalChave(r.k))
    .slice(0, 300)
    .map((r) => {
      const dur = Math.trunc(Number(r.dur));
      // sobre: abre espaço nas outras tarefas do dia. aviso: null (o do app), false (sem aviso) ou true, com `antes` (min).
      const antes = r.antes == null ? NaN : Math.trunc(Number(r.antes));
      const comAviso = r.aviso === true && AVISOS.some(([m]) => m === antes);
      return {
        k: gcalChave(r.k), n: String(r.n ?? '').slice(0, 120), titulo: String(r.titulo ?? '').slice(0, 120), cat: idOk(r.cat) ? r.cat : null,
        dur: dur >= 5 && dur <= 1440 ? dur : null, off: r.off === true, sobre: r.sobre === true,
        aviso: comAviso ? true : r.aviso === false ? false : null, antes: comAviso ? antes : null,
      };
    });
// A regra do evento de uma tarefa que veio da agenda (ou null).
const gcalRegraDe = (t) => (t?.origem === 'google' && t.gcal ? S.profile.gcalRegras.find((r) => r.k === t.gcal.k) : null) || null;
// Data de verdade no formato AAAA-MM-DD (v60): "2026-99-99" não passa (antes virava outro dia ao importar).
const dataReal = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && U.ymd(U.parseYmd(s)) === s;
const PALETA = ['#6366f1', '#8b5cf6', '#ec4899', '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#0ea5e9', '#64748b'];
const DURACOES = [15, 30, 45, 60, 90, 120, 180, 240];
const AVISOS = [
  [0, 'Na hora'],
  [5, '5 min antes'],
  [10, '10 min antes'],
  [15, '15 min antes'],
  [30, '30 min antes'],
  [60, '1 hora antes'],
];

const S = {
  user: null,
  profile: { ...DEFAULT_PROFILE },
  categories: [],
  clients: [],
  recurring: [],
  days: {}, // 'YYYY-MM-DD' -> dailyTasks[]
  ensured: new Set(), // dias em que a rotina fixa já foi gerada
  ranges: new Set(), // intervalos já buscados (para calendário e semana)
  date: U.todayStr(), // dia aberto em Hoje / Horários
  calMonth: U.todayStr().slice(0, 7),
  calSel: U.todayStr(),
  rotinaDia: new Date().getDay(),
  relPeriodo: 'semana', // Relatórios: 'ontem' | 'hoje' | 'semana' | 'mes' | 'custom'
  relMes: U.todayStr().slice(0, 7),
  relDe: U.addDays(U.todayStr(), -6), // Personalizado: de… até… (a mesma data nos dois = um dia só)
  relAte: U.todayStr(),
  pedirConclusao: null, // tarefa pausada em Hoje: mostra o ✓ "Finalizou?" ao lado do cronômetro
  lastToday: U.todayStr(),
  installEvt: null,
  ready: false,
  blocked: false, // e-mail não está na lista de permitidos
  isAdmin: false, // pode liberar outros e-mails (tela Acessos)
  acessos: null, // lista carregada na tela Acessos
};
const pending = { days: {}, ranges: {} };

const NAV = [
  { id: 'financas', label: 'Finanças', fin: true },
  { id: 'painel', label: 'Painel' },
  { id: 'calendario', label: 'Calendário' },
  { id: 'diario', label: 'Anotações' },
  { id: 'rotina', label: 'Rotina' },
  { id: 'clientes', label: 'Clientes' },
  { id: 'relatorios', label: 'Relatórios' },
  { id: 'aniversarios', label: 'Datas importantes', curto: 'Datas' },
  { id: 'categorias', label: 'Categorias' },
  { id: 'ajustes', label: 'Ajustes' },
  { id: 'acessos', label: 'Acessos', admin: true },
];
// Finanças: para todo mundo que tem acesso (cada pessoa com as próprias contas, começando do zero).
const finOK = () => true;
const TABS_BASE = ['calendario', 'painel', 'diario'];
let TABS = TABS_BASE;
// Na ordem escolhida em Ajustes (as que não estão na lista vão para o fim, na ordem padrão).
const navItems = () => {
  const ord = Array.isArray(S.profile.navOrdem) ? S.profile.navOrdem : [];
  const pos = (id) => (ord.includes(id) ? ord.indexOf(id) : 100 + NAV.findIndex((n) => n.id === id));
  return NAV.filter((n) => (!n.admin || S.isAdmin) && (!n.fin || finOK())).sort((x, y) => pos(x.id) - pos(y.id));
};
const navLabel = (id) => NAV.find((n) => n.id === id)?.label || '';
const inicioRoute = () => (VIEWS[S.profile.abrirEm] && navItems().some((n) => n.id === S.profile.abrirEm) ? S.profile.abrirEm : 'painel');

// ---------------------------------------------------------------------------
// Utilidades de interface
// ---------------------------------------------------------------------------

const $ = (sel, root = document) => root.querySelector(sel);
const root = document.getElementById('root');
const modal = document.getElementById('modal');

const catById = (id) => S.categories.find((c) => c.id === id);
// Categoria excluída fica guardada como "arquivada": o passado continua com ela, mas ela some das opções.
const ativas = () => S.categories.filter((c) => !c.arquivada);
const cliById = (id) => S.clients.find((c) => c.id === id);
const colorOf = (t) => catById(t.categoriaId)?.cor || '#94a3b8';
// Clientes são só do Trabalho: a categoria com "trabalho" no nome (ou, se ela foi renomeada, a que tiver clientes).
const workCatId = () => {
  const acha = (cs) => cs.find((c) => /trabalho/i.test(c.nome))?.id || cs.find((c) => S.clients.some((x) => x.categoriaId === c.id))?.id;
  return acha(ativas()) || acha(S.categories) || null;
};
const isWork = (catId) => !!catId && catId === workCatId();
const workColor = () => catById(workCatId())?.cor || '#0ea5e9';
const clientsOf = (catId) => (isWork(catId) ? [...S.clients].sort(U.byNome) : []);
// Cliente ativo ou finalizado. "Só financeiro" (ex.: sociedade) não aparece no ▶, porque não gasta horas.
// "Pede o nome" (ex.: Fotografia): ao iniciar, pergunta o nome da pessoa atendida.
const isAtivo = (c) => (c?.status || 'ativo') !== 'finalizado';
const startClients = () => S.clients.filter((c) => isAtivo(c) && !c.soFinanceiro).sort(U.byNome);
const servicosOf = (c) => (c?.servicos || []).filter(Boolean);
// Categorias com lista própria (ex.: Cursos → Inglês, Fotografia) e tarefas opcionais ao iniciar (ex.: Estudar, Praticar).
const allItens = (cat) => (cat && !isWork(cat.id) ? (cat.itens || []).filter((i) => i?.nome) : []);
const itensOf = (cat) => allItens(cat).filter((i) => !i.oculto);
// "Outra coisa" ao iniciar entra na Lista da categoria (aparece em Editar categoria). Nome que já existe é reaproveitado.
function itemNaLista(k, nome, ops = null) {
  nome = String(nome || '').trim().slice(0, 60);
  if (!k || isWork(k.id) || !nome) return null;
  const velho = allItens(k).find((x) => norm(x.nome) === norm(nome));
  if (velho && !velho.oculto) return velho;
  const it = velho ? { ...velho, oculto: false } : { id: U.newId(), nome };
  const lista = (k.itens || []).filter((x) => x && x.id !== it.id);
  const pos = lista.findIndex((x) => x.oculto);
  if (pos < 0) lista.push(it);
  else lista.splice(pos, 0, it);
  k.itens = lista;
  const op = db.update('categories', k.id, { itens: k.itens });
  if (ops) ops.push(op);
  else persist(op);
  return it;
}
const listCats = () => ativas().filter((c) => itensOf(c).length);
const itemOf = (t) => (t?.itemId ? allItens(catById(t.categoriaId)).find((i) => i.id === t.itemId) : null);
const subsOf = (cat) => (cat?.subtarefas || []).filter(Boolean);
const visible = (tasks) => (tasks || []).filter((t) => !t.removido);
// Tarefa resolvida: concluída ou marcada com X (não feita). Nenhuma das duas fica como pendente.
const fechada = (t) => !!(t.concluido || t.naoFeito);
// Já tem algo feito nela (terminada, rodando, tempo, sessões ou notas): mudar a rotina não pode apagar isso.
const temRegistro = (t) => fechada(t) || !!t.cronometroInicio || t.tempoGasto > 0 || !!t.sessoes?.length || !!String(t.notas || '').trim();
const duracao = (t) => t.duracao || (t.fimAberto ? 90 : S.profile.duracaoPadrao || 30); // sem hora de fim: só para desenhar a agenda
const firstName = () => S.profile.apelido || (S.user?.nome || '').split(' ')[0] || 'você';
const sortCats = () =>
  S.categories.sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0) || U.byNome(a, b));

function progress(tasks) {
  const v = visible(tasks);
  const done = v.filter((t) => t.concluido).length;
  const nao = v.filter((t) => t.naoFeito).length;
  return { done, nao, total: v.length, pct: v.length ? Math.round((done * 100) / v.length) : 0 };
}

let toastTimer;
function toast(msg, ms = 4000) {
  if (!msg) return;
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

const ERROS = {
  'permission-denied': 'Sem permissão no banco de dados. Publique as regras do arquivo firestore.rules no Firebase.',
  'auth/unauthorized-domain':
    'Este endereço não está autorizado no Firebase. Adicione-o em Authentication › Configurações › Domínios autorizados.',
  'auth/operation-not-allowed': 'O login com Google não está ativado no Firebase (Authentication › Método de login).',
  'auth/popup-closed-by-user': '',
  'auth/cancelled-popup-request': '',
  'auth/network-request-failed': 'Sem conexão com a internet.',
  unavailable: 'Sem conexão. As alterações serão enviadas quando a internet voltar.',
};
const errMsg = (err) => (err?.code in ERROS ? ERROS[err.code] : `Algo deu errado: ${err?.message || err}`);

// Salva em segundo plano; a tela já foi atualizada antes (atualização otimista).
function persist(promise, onFail) {
  Promise.resolve(promise).catch((err) => {
    console.error(err);
    toast(errMsg(err));
    if (onFail) {
      onFail();
      render();
    }
  });
}

// Salvamento automático de textos (notas e diário): espera a pessoa parar de digitar.
const pendingSaves = new Map();
function debounceSave(key, fn, ms = 700) {
  const p = pendingSaves.get(key);
  if (p) clearTimeout(p.timer);
  pendingSaves.set(key, {
    fn,
    timer: setTimeout(() => {
      pendingSaves.delete(key);
      fn();
    }, ms),
  });
}
function flushSaves() {
  for (const p of pendingSaves.values()) {
    clearTimeout(p.timer);
    p.fn();
  }
  pendingSaves.clear();
}
const setStatus = (sel, text) => document.querySelectorAll(sel).forEach((el) => (el.textContent = text));

let askResolver = null;
function openModal(html) {
  flushSaves();
  delete modal.dataset.detail;
  modal.innerHTML = html;
  if (!modal.open) modal.showModal();
  const focus = modal.querySelector('[autofocus]');
  if (focus && matchMedia('(hover: hover)').matches) focus.focus();
}
function closeModal() {
  if (modal.open) modal.close();
}
modal.addEventListener('close', () => {
  // Fechou e já abriu outra janela (ex.: concluiu e veio a pergunta de sobrescrever): o aviso atrasado não vale para a nova.
  if (modal.open) return;
  flushSaves();
  delete modal.dataset.detail;
  if (askResolver) {
    const r = askResolver;
    askResolver = null;
    r(false);
  }
  // Voltou ao app com a janela aberta: agora que fechou, busca os dias de novo (depois do que estava em andamento).
  if (recarregarDias) setTimeout(() => !modal.open && recarregarDias && recarregaDias(), 300);
});
// Busca os dias de novo (ex.: o app ficou escondido e outro aparelho pode ter mudado algo).
let recarregarDias = false;
function recarregaDias() {
  recarregarDias = false;
  S.days = {};
  S.ensured = new Set();
  S.ranges = new Set();
  render();
}
let fundoDown = false;
modal.addEventListener('pointerdown', (e) => {
  fundoDown = e.target === modal;
});
modal.addEventListener('click', (e) => {
  if (e.target === modal && fundoDown) closeModal();
  fundoDown = false;
});

function ask(msg, okLabel = 'Excluir', danger = true) {
  return new Promise((resolve) => {
    openModal(`<div class="modal-body confirm">
      <p>${esc(msg)}</p>
      <footer class="modal-actions"><span class="grow"></span>
        <button type="button" class="btn ghost" data-action="ask-no">Cancelar</button>
        <button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-action="ask-yes" autofocus>${esc(okLabel)}</button>
      </footer></div>`);
    askResolver = resolve;
  });
}

function applyTheme() {
  const t = S.profile.tema;
  if (t === 'claro') document.documentElement.dataset.theme = 'light';
  else if (t === 'escuro') document.documentElement.dataset.theme = 'dark';
  else delete document.documentElement.dataset.theme;
}

// ---------------------------------------------------------------------------
// Lógica da rotina: geração das tarefas do dia
// ---------------------------------------------------------------------------

// Repete toda semana (dias da semana) ou todo mês (um dia do mês; em mês curto, cai no último dia).
const lastDayOf = (date) => Number(U.addDays(`${U.addMonths(date.slice(0, 7), 1)}-01`, -1).slice(8));
// v65: escala, a cada N dias contando do primeiro dia (ex.: 12x36 = a cada 2 dias, dia sim, dia não).
const DATA_YMD = /^\d{4}-\d{2}-\d{2}$/;
const cicloOk = (r) => Number.isInteger(r.cicloDias) && r.cicloDias >= 1 && r.cicloDias <= 60 && DATA_YMD.test(r.cicloInicio || '');
function repeatsOn(r, date) {
  if (r.repete === 'mes') return Number(date.slice(8)) === Math.min(r.diaDoMes || 1, lastDayOf(date));
  if (r.repete === 'ciclo') {
    if (!cicloOk(r)) return false;
    const n = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${r.cicloInicio}T12:00:00Z`)) / 864e5);
    return n >= 0 && n % r.cicloDias === 0;
  }
  return (r.diasDaSemana || []).includes(U.weekdayOf(date));
}
const recurringApplies = (r, date) => r.ativo !== false && repeatsOn(r, date) && (!r.inicio || date >= r.inicio);
const isMensal = (r) => r.repete === 'mes';
const isCiclo = (r) => r.repete === 'ciclo';
const cicloTxt = (r) => (r.cicloDias === 1 ? 'todo dia' : r.cicloDias === 2 ? 'dia sim, dia não' : `a cada ${Number(r.cicloDias) || 0} dias`);
// Etiqueta de quando repete (lista da rotina, cliente, importar).
const quandoHTML = (r, cls = 'chip month-chip') =>
  isMensal(r) ? `<span class="${cls}">todo dia ${Number(r.diaDoMes) || 1}</span>` : isCiclo(r) ? `<span class="${cls}">${cicloTxt(r)}</span>` : dayDots(r.diasDaSemana || [], 'sm');

// O id é fixo (rotina + data): gerar duas vezes nunca duplica a tarefa.
const instanceFrom = (r, date) => ({
  id: `${r.id}_${date}`,
  titulo: r.titulo,
  categoriaId: r.categoriaId,
  clienteId: r.clienteId || null,
  itemId: r.itemId || null,
  data: date,
  horario: r.horario || null,
  duracao: r.duracao || null,
  fimAberto: !!r.fimAberto,
  aviso: r.aviso ?? null,
  avisoAntes: r.avisoAntes ?? null,
  sobre: !!r.sobre,
  concluido: false,
  origem: 'fixa',
  recurringTaskId: r.id,
  removido: false,
});

// Ao abrir um dia: garante que as tarefas da rotina daquele dia da semana existam.
function ensureDay(date) {
  if (S.ensured.has(date)) return Promise.resolve(S.days[date]);
  if (pending.days[date]) return pending.days[date];
  pending.days[date] = (async () => {
    const existing = (await db.where('dailyTasks', 'data', '==', date)).map(normTarefa);
    const have = new Set(existing.map((t) => t.recurringTaskId).filter(Boolean));
    const created = S.recurring.filter((r) => recurringApplies(r, date) && !have.has(r.id)).map((r) => instanceFrom(r, date));
    const muda = cobertura(date, [...existing, ...created]);
    const novos = new Set(created);
    // Grava juntando (merge) e sem "concluido/removido": se outro aparelho já criou e mexeu nessa tarefa
    // (sem internet aqui, por exemplo), o que foi feito lá não é apagado. A exceção é a tarefa coberta pela escala (v65).
    persist(
      db.batch([
        ...created.map(({ concluido, removido, cobertoPor, ...data }) => ({ type: 'merge', col: 'dailyTasks', id: data.id, data: cobertoPor ? { ...data, removido, cobertoPor } : data })),
        ...muda.filter((t) => !novos.has(t)).map((t) => ({ type: 'merge', col: 'dailyTasks', id: t.id, data: { removido: t.removido, cobertoPor: t.cobertoPor } })),
      ]),
    );
    S.days[date] = [...existing, ...created];
    S.ensured.add(date);
    return S.days[date];
  })().finally(() => delete pending.days[date]);
  return pending.days[date];
}

// Tarefas de um dia para a tela; dispara o carregamento se ainda não houver.
function dayTasks(date) {
  if (S.ensured.has(date)) return S.days[date];
  ensureDay(date).then(render, (err) => toast(errMsg(err)));
  return null;
}

// Busca as tarefas já salvas de um intervalo (para indicadores no calendário/semana).
function ensureRange(from, to) {
  const key = `${from}|${to}`;
  if (S.ranges.has(key)) return true;
  if (!pending.ranges[key]) {
    pending.ranges[key] = db
      .range('dailyTasks', 'data', from, to)
      .then((rows) => {
        const by = {};
        rows.forEach((t) => (by[t.data] ||= []).push(normTarefa(t)));
        for (let d = from; d <= to; d = U.addDays(d, 1)) if (!S.ensured.has(d)) S.days[d] = by[d] || [];
        S.ranges.add(key);
        render();
      })
      .catch((err) => toast(errMsg(err)))
      .finally(() => delete pending.ranges[key]);
  }
  return false;
}

// O que o dia terá depois de gerar a rotina (sem gravar nada).
function projBruto(date) {
  const existing = S.days[date] || [];
  const have = new Set(existing.map((t) => t.recurringTaskId).filter(Boolean));
  const virt = S.recurring.filter((r) => recurringApplies(r, date) && !have.has(r.id)).map((r) => instanceFrom(r, date));
  return [...existing, ...virt];
}
function projected(date) {
  const lista = projBruto(date);
  const fx = faixasSobre(date, lista);
  if (!fx.length) return lista;
  const salvas = new Set(S.days[date] || []);
  return lista.filter((t) => salvas.has(t) || !cobre(fx, t));
}

// v65: tarefa fixa que sobrescreve (ex.: turno de trabalho). No dia dela, as outras tarefas da rotina que caem inteiras
// dentro do horário dela saem do dia (removido + cobertoPor), sem mexer na rotina; se a escala mudar, elas voltam.
// Só vale para a tarefa que ninguém tocou (sem tempo, notas, conclusão, horário ajustado ou "manter").
// O que cruza só em parte fica cortado no desenho do dia (viewHoje), como no evento da agenda que sobrescreve.
function faixasSobre(date, lista) {
  const fx = [];
  const add = (t, off) => {
    if (!t.sobre || t.removido || !t.horario || t.fimAberto) return;
    const s = U.toMin(t.horario) - off;
    if (s + duracao(t) > 0) fx.push([s, s + duracao(t)]);
  };
  for (const t of lista) add(t, 0);
  const ontem = U.addDays(date, -1);
  for (const t of projBruto(ontem)) add(t, 1440); // o turno da véspera que passa da meia-noite
  return fx;
}
const cobre = (fx, t) => {
  if (t.sobre || !t.horario || !t.recurringTaskId) return false;
  const s = U.toMin(t.horario);
  return fx.some(([a, b]) => s >= a && s + duracao(t) <= b);
};
function cobertura(date, lista) {
  const fx = faixasSobre(date, lista);
  const muda = [];
  for (const t of lista) {
    if (!t.recurringTaskId || t.sobre || t.manter || t.ajustado || temRegistro(t)) continue;
    const coberta = cobre(fx, t);
    if (coberta && !t.removido) Object.assign(t, { removido: true, cobertoPor: true });
    else if (!coberta && t.removido && t.cobertoPor) Object.assign(t, { removido: false, cobertoPor: false });
    else continue;
    muda.push(t);
  }
  return muda;
}
const statsTasks = (date) => (S.ensured.has(date) ? S.days[date] : projected(date));

// Depois de mudar a rotina, os dias de hoje em diante são recalculados.
function invalidateFrom(date) {
  for (const d of Object.keys(S.days)) {
    if (d >= date) {
      delete S.days[d];
      S.ensured.delete(d);
    }
  }
  S.ranges.clear();
}

function findTask(id, date) {
  return S.days[date]?.find((t) => t.id === id);
}

// ---------------------------------------------------------------------------
// Carregamento inicial
// ---------------------------------------------------------------------------

function resetState() {
  FIN.reset();
  NOTAS.reset();
  Object.assign(S, {
    profile: { ...DEFAULT_PROFILE },
    categories: [],
    clients: [],
    recurring: [],
    days: {},
    ensured: new Set(),
    ranges: new Set(),
    date: U.todayStr(),
    calMonth: U.todayStr().slice(0, 7),
    calSel: U.todayStr(),
    ready: false,
    blocked: false,
    isAdmin: false,
    acessos: null,
    // Ao trocar de conta nada da anterior pode ficar na memória (datas importantes, avisos da tela).
    anivs: null,
    datasCats: null,
    gcalFut: null,
    anivBusca: '',
    anivCat: 'todas',
    pedirConclusao: null,
    diaPop: null,
  });
}

// Confere se o e-mail está liberado (coleção "permitidos" no Firebase).
async function checkAccess() {
  try {
    const acc = await access.get(S.user.email);
    S.blocked = !acc;
    S.isAdmin = !!acc?.admin;
    // v61: o robô lê o Google Agenda com o login do dono. O elo e-mail → conta fica aqui, onde só administrador grava.
    if (acc?.admin && !isDemo && S.user.uid && acc.uid !== S.user.uid) access.set(S.user.email, { uid: S.user.uid }).catch(() => {});
  } catch (err) {
    if (err?.code === 'permission-denied') {
      S.blocked = true;
    } else {
      // Sem internet, por exemplo: segue com o que estiver no cache. As regras do Firebase continuam protegendo os dados.
      console.warn('acesso', err);
    }
  }
}

// Tarefa vinda do banco: título como texto, horário como texto ou nada, sessões como lista (só na memória).
function normTarefa(t) {
  if (typeof t.titulo !== 'string') t.titulo = t.titulo == null ? '' : String(t.titulo);
  if (t.horario != null && typeof t.horario !== 'string') t.horario = null;
  if (t.sessoes != null && !Array.isArray(t.sessoes)) t.sessoes = [];
  return t;
}

async function loadAll() {
  const [profile, cats, clients, recurring] = await Promise.all([
    db.getProfile(),
    db.list('categories'),
    db.list('clients'),
    db.list('recurringTasks'),
  ]);
  S.profile = { ...DEFAULT_PROFILE, ...(profile || {}) };
  // Cor, números e ids de itens entram direto no HTML: só passam no formato que o app grava.
  for (const k of ['agendaInicio', 'agendaFim', 'duracaoPadrao', 'avisoAntes']) {
    S.profile[k] = Number.isFinite(Number(S.profile[k])) ? Number(S.profile[k]) : DEFAULT_PROFILE[k];
  }
  S.profile.cidade = FER.cidadeOk(S.profile.cidade);
  S.profile.feriados = FER.limpaLocais(S.profile.feriados);
  S.profile.feriadosAno = Number.isInteger(S.profile.feriadosAno) ? S.profile.feriadosAno : 0;
  const gcalAntes = JSON.stringify(S.profile.gcal ?? []);
  S.profile.gcal = gcalLimpa(S.profile.gcal);
  // v61: o endereço secreto guardado pelas versões antigas sai do banco (o robô só usa o ID da agenda).
  if (gcalAntes.includes('/private-') && !JSON.stringify(S.profile.gcal).includes('/private-')) persist(db.setProfile({ gcal: S.profile.gcal }));
  S.profile.gcalRegras = gcalRegrasLimpa(S.profile.gcalRegras);
  S.profile.gcalPedir = Number(S.profile.gcalPedir) || 0;
  cats.forEach((c) => {
    c.cor = isCor(c.cor) ? c.cor.trim() : '#94a3b8';
    if (Array.isArray(c.itens)) c.itens = c.itens.filter((i) => i && idOk(i.id));
  });
  // Texto, horário e listas no formato que o app grava (só na memória): um cadastro estragado não derruba as telas.
  const txt = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
  cats.forEach((c) => {
    c.nome = txt(c.nome);
    if (!(typeof c.arquivadaEm === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.arquivadaEm))) c.arquivadaEm = null;
  });
  clients.forEach((c) => {
    c.nome = txt(c.nome);
  });
  recurring.forEach((r) => {
    normTarefa(r);
    if (r.diasDaSemana != null && !Array.isArray(r.diasDaSemana)) r.diasDaSemana = [];
  });
  S.categories = cats;
  S.clients = clients;
  S.recurring = recurring;
  sortCats();
  for (const k of S.categories) {
    const sug = Array.isArray(k.sugestoes) ? k.sugestoes.filter((x) => typeof x === 'string' && x.trim()) : [];
    if (!k.sugestoes || isWork(k.id)) continue;
    const ops = [];
    [...sug].reverse().forEach((nome) => itemNaLista(k, nome, ops));
    k.sugestoes = null;
    persist(db.update('categories', k.id, { itens: k.itens || [], sugestoes: null }));
  }
  applyTheme();

  const u = S.user;
  // O fuso horário é usado pelo envio de avisos (o robô) para saber a hora local da pessoa.
  const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';
  if (!profile || profile.nome !== u.nome || profile.foto !== u.foto || profile.email !== u.email || profile.fuso !== fuso) {
    persist(db.setProfile({ nome: u.nome, email: u.email, foto: u.foto, fuso }));
  }
  if (!S.profile.seeded) seed();
  S.ready = true;
  if (deviceNotifOn()) registerPush().catch((err) => console.warn('push', err));
  setTimeout(notifTick, 1500);
}

// Primeiro acesso: cria categorias iniciais (e exemplos no modo demonstração).
function seed() {
  const ops = [];
  if (!S.categories.length) {
    const base = [
      ['Religião', '#8b5cf6'],
      ['Relacionamento', '#ec4899'],
      ['Trabalho', '#0ea5e9'],
      ['Saúde', '#22c55e'],
    ];
    S.categories = base.map(([nome, cor], ordem) => ({ id: U.newId(), nome, cor, ordem }));
    S.categories.forEach((c) => ops.push({ type: 'set', col: 'categories', id: c.id, data: c }));

    if (isDemo) {
      const [rel, relac, trab, saude] = S.categories.map((c) => c.id);
      const hoje = U.todayStr();
      S.clients = [
        { id: U.newId(), nome: 'Padaria Sol', categoriaId: trab, observacoes: 'Redes sociais e campanhas mensais.' },
        { id: U.newId(), nome: 'Studio Lima', categoriaId: trab, observacoes: 'Site e relatórios.' },
      ];
      const [padaria, studio] = S.clients.map((c) => c.id);
      const r = (titulo, categoriaId, dias, horario, dur, clienteId = null) => ({
        id: U.newId(), titulo, categoriaId, clienteId, diasDaSemana: dias, horario, duracao: dur, ativo: true, inicio: hoje,
      });
      const todos = [0, 1, 2, 3, 4, 5, 6];
      const uteis = [1, 2, 3, 4, 5];
      S.recurring = [
        r('Oração da manhã', rel, todos, '06:30', 15),
        r('Leitura da Bíblia', rel, todos, '06:45', 20),
        r('Treino', saude, [1, 3, 5], '07:15', 60),
        r('Beber 2L de água', saude, todos, '08:00', 15),
        r('Responder e-mails', trab, uteis, '09:00', 30),
        r('Posts da semana', trab, [1, 4], '10:00', 90, padaria),
        r('Responder comentários', trab, uteis, '14:00', 30, padaria),
        r('Reunião de alinhamento', trab, [2], '15:00', 60, studio),
        r('Relatório semanal', trab, [5], '16:00', 60, studio),
        r('Jantar sem celular', relac, uteis, '20:00', 60),
        r('Mensagem para a família', relac, todos, '19:00', 15),
      ];
      S.clients.forEach((c) => ops.push({ type: 'set', col: 'clients', id: c.id, data: c }));
      S.recurring.forEach((x) => ops.push({ type: 'set', col: 'recurringTasks', id: x.id, data: x }));
    }
  }
  persist(db.batch(ops));
  S.profile.seeded = true;
  persist(db.setProfile({ seeded: true }));
}

// ---------------------------------------------------------------------------
// Roteamento e renderização
// ---------------------------------------------------------------------------

const isWide = () => matchMedia('(min-width: 900px)').matches;

function currentRoute() {
  const r = location.hash.replace(/^#\/?/, '');
  if (VIEWS[r] && navItems().some((n) => n.id === r)) return r;
  return inicioRoute();
}

let lastRoute = null;
function render() {
  if (!S.user) {
    root.innerHTML = loginHTML();
    lastRoute = null;
    return;
  }
  if (S.blocked) {
    root.innerHTML = blockedHTML();
    return;
  }
  if (!S.ready) {
    root.innerHTML = '<div class="splash">' + LOGO + '</div>';
    return;
  }
  if (!$('.app', root)) {
    TABS = finOK() ? ['financas', 'painel', 'calendario', 'diario'] : TABS_BASE;
    root.innerHTML = shellHTML();
    $('.tabbar')?.addEventListener('scroll', tabDots, { passive: true });
  }

  // Link antigo da tela Hoje (ou de um aviso): abre a agenda do dia como pop-up por cima.
  if (/^#\/?(hoje|horarios)$/.test(location.hash)) {
    S.diaPop = true;
    history.replaceState(null, '', `#/${lastRoute || inicioRoute()}`);
  }
  const r = currentRoute();
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const on = a.dataset.nav === r;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  // Celular: a barra de baixo arrasta de 4 em 4; deixa à vista a página da tela aberta.
  const bar = $('.tabbar');
  const pg = bar?.querySelector('.nav-link.active')?.closest('.tab-pg');
  if (pg && r !== lastRoute && bar.clientWidth) bar.scrollLeft = pg.offsetLeft;
  tabDots();

  if (r === 'diario' && lastRoute !== 'diario') NOTAS.entrar();
  else if (lastRoute === 'diario' && r !== 'diario') NOTAS.sair();
  const view = $('#view');
  try {
    view.innerHTML = VIEWS[r]();
    if (r === 'financas') FIN.depois(view);
  } catch (err) {
    // Um registro fora do formato não pode deixar a tela em branco nem travar o resto do app.
    console.error(err);
    view.innerHTML = `<div class="empty">${icon('hoje')}<h3>Não deu para abrir esta tela</h3><p>Algum dado dela veio fora do formato. As outras telas continuam funcionando.</p><button type="button" class="btn primary" data-action="reload">Recarregar</button></div>`;
  }
  document.title = `${navLabel(r)} · Segundo Cérebro`;

  if (r !== lastRoute) {
    window.scrollTo(0, 0);
    S.scrolledNow = false;
  }
  lastRoute = r;
  afterRender(r);
  renderDiaPop();
}

// Bolinhas embaixo do "+": em qual página da barra de baixo você está.
function tabDots() {
  const bar = $('.tabbar');
  const dots = document.querySelectorAll('.tab-dots i');
  if (!bar || !dots.length || !bar.clientWidth) return;
  const n = Math.round(bar.scrollLeft / bar.clientWidth);
  dots.forEach((d, i) => d.classList.toggle('on', i === n));
}

// "+" da barra de baixo (celular) e botão "Novo" do menu (computador): tudo o que dá para lançar, num lugar só.
function openNovo() {
  const op = (cls, action, attrs, ic, rot) =>
    `<button type="button" class="novo-op ${cls}" data-action="${action}" ${attrs}><span class="novo-ic">${icon(ic)}</span><span>${rot}</span></button>`;
  openModal(`<div class="modal-body novo">
    ${modalHead('Novo')}
    ${
      finOK()
        ? `<p class="novo-tit">Finanças</p>
    <div class="novo-ops">
      ${op('in', 'fin-new-tx', 'data-tipo="entrada"', 'plus', 'Entrada')}
      ${op('out', 'fin-new-tx', 'data-tipo="saida"', 'menos', 'Saída')}
      ${op('tr', 'fin-new-transf', '', 'transferir', 'Transferência')}
    </div>`
        : ''
    }
    <p class="novo-tit">Rotina</p>
    <div class="novo-ops">
      ${op('', 'new-daily', `data-date="${U.todayStr()}"`, 'check', 'Tarefa')}
      ${op('', 'start-pick', '', 'play', 'Iniciar')}
      ${op('', 'novo-nota', '', 'nota', 'Anotação')}
    </div>
  </div>`);
}

// "Abrir o dia": a agenda do dia (o antigo Hoje) num pop-up por cima da tela, sem trocar de página.
function renderDiaPop() {
  const pop = $('#daypop');
  if (!pop) return;
  if (!S.diaPop) {
    if (!pop.hidden) {
      pop.hidden = true;
      pop.innerHTML = '';
      document.body.classList.remove('pop-aberto');
    }
    return;
  }
  if (pop.hidden || !pop.firstElementChild) {
    pop.innerHTML = `<div class="daypop-card" role="dialog" aria-modal="true" aria-label="Agenda do dia">
      <button type="button" class="icon-btn daypop-x" data-action="dia-fechar" aria-label="Fechar" title="Fechar">${icon('x')}</button>
      <div class="daypop-body"></div></div>`;
    pop.hidden = false;
    document.body.classList.add('pop-aberto');
    S.scrolledNow = false;
  }
  pop.querySelector('.daypop-body').innerHTML = viewHoje();
  if (!S.scrolledNow) {
    const line = pop.querySelector('.now-line');
    if (line) {
      line.scrollIntoView({ block: 'center' });
      S.scrolledNow = true;
    }
  }
}

function afterRender(r) {
  if (r === 'hoje' && !S.scrolledNow) {
    const line = $('.now-line');
    if (line) {
      line.scrollIntoView({ block: 'center' });
      S.scrolledNow = true;
    }
  }
}

function shellHTML() {
  const u = S.user;
  const avatar = u.foto
    ? `<img class="avatar" src="${esc(u.foto)}" alt="" referrerpolicy="no-referrer">`
    : `<span class="avatar">${esc((u.nome || '?')[0])}</span>`;
  const link = (n, curto) =>
    `<a href="#/${n.id}" class="nav-link" data-nav="${n.id}">${icon(n.id)}<span>${(curto && n.curto) || n.label}</span></a>`;
  // Celular: a barra de baixo mostra 4 telas por vez (arrasta para o lado para ver as outras), com o "+" fixo no meio.
  const itens = navItems();
  const pgs = [];
  for (let i = 0; i < itens.length; i += 4) pgs.push(itens.slice(i, i + 4));
  const pagina = (p) =>
    `<div class="tab-pg">${p.slice(0, 2).map((n) => link(n, true)).join('')}${p.length < 2 ? '<span></span>' : ''}<span class="tab-vao" aria-hidden="true"></span>${p.slice(2).map((n) => link(n, true)).join('')}</div>`;
  return `
  <div class="app">
    <aside class="sidebar">
      <a class="brand" href="#/painel">${LOGO}<span>Segundo Cérebro</span></a>
      <button type="button" class="btn primary side-novo" data-action="novo">${icon('plus')}<span>Novo</span></button>
      <nav class="nav" aria-label="Principal">${itens.map((n) => link(n)).join('')}</nav>
      <div class="side-user">${avatar}<div><strong>${esc(u.nome || 'Você')}</strong><small>${esc(u.email)}</small></div></div>
    </aside>
    <main class="main">
      ${isDemo ? `<div class="demo-banner">${icon('sparkle')}<span>Modo demonstração: os dados ficam só neste navegador.</span><a href="#/ajustes" data-action="aj-aba" data-aba="dados">Ativar login Google</a></div>` : ''}
      <div id="view" class="view"></div>
    </main>
    <div class="tabbar-box">
      <nav class="tabbar" aria-label="Principal">${pgs.map(pagina).join('')}</nav>
      <button type="button" class="tab-plus" data-action="novo" aria-label="Novo: entrada, saída, transferência, tarefa…" title="Novo">${icon('plus')}</button>
      ${pgs.length > 1 ? `<div class="tab-dots" aria-hidden="true">${pgs.map(() => '<i></i>').join('')}</div>` : ''}
    </div>
    <div id="daypop" class="daypop" hidden></div>
  </div>`;
}

function loginHTML() {
  return `
  <div class="login">
    <div class="login-card">
      ${LOGO}
      <h1>Segundo Cérebro</h1>
      <p class="lead">Sua to-do list diária por categorias, com clientes, rotina semanal e a agenda do dia com horários.</p>
      <button type="button" class="btn google" data-action="login">${isDemo ? icon('sparkle') : GOOGLE}<span>${isDemo ? 'Entrar no modo demonstração' : 'Entrar com Google'}</span></button>
      ${
        isDemo
          ? `<p class="hint">O login Google ainda não foi configurado (arquivo <code>js/firebase-config.js</code>). No modo demonstração, tudo fica salvo apenas neste navegador.</p>`
          : `<p class="hint">Cada conta tem suas próprias categorias, clientes, rotina e configurações.</p>`
      }
    </div>
  </div>`;
}

function blockedHTML() {
  return `
  <div class="login">
    <div class="login-card">
      ${LOGO}
      <h1>Acesso não liberado</h1>
      <p class="lead">O e-mail <strong>${esc(S.user.email)}</strong> ainda não tem acesso a este app. Peça ao administrador para liberar e depois entre de novo.</p>
      <button type="button" class="btn ghost" data-action="logout-now">${icon('logout')}Entrar com outra conta</button>
    </div>
  </div>`;
}

const loading = () => `<div class="loading"><span></span><span></span><span></span></div>`;

// ---------------------------------------------------------------------------
// Componentes
// ---------------------------------------------------------------------------

function dayNav(date) {
  const isToday = date === U.todayStr();
  return `<div class="daynav">
    <button type="button" class="icon-btn" data-action="day-shift" data-n="-1" aria-label="Dia anterior">${icon('left')}</button>
    <div class="daynav-title">
      <span class="eyebrow">${esc(U.relativo(date))}${isToday ? ` · ${clockHTML()}` : ` · hoje é ${agoraHTML()}`}</span>
      <h1>${esc(U.fmtDiaLongo(date))}</h1>
    </div>
    <button type="button" class="icon-btn" data-action="day-shift" data-n="1" aria-label="Próximo dia">${icon('right')}</button>
    ${isToday ? '' : '<button type="button" class="btn ghost sm" data-action="day-today">Ir para hoje</button>'}
  </div>`;
}

// Passou do horário (ou o dia já passou) e ainda não foi concluída: continua pendente, marcada como atrasada.
function isLate(t) {
  if (fechada(t) || isRunning(t)) return false;
  const today = U.todayStr();
  if (t.data < today) return true;
  return t.data === today && !!t.horario && U.toMin(t.horario) + duracao(t) <= U.nowMin();
}

const avisoAtivo = (t) => !!t.horario && S.profile.notifTarefas && t.aviso !== false;
const avisoMin = (t) => (Number.isFinite(t.avisoAntes) ? t.avisoAntes : Number(S.profile.avisoAntes) || 0);

// Cronômetro opcional: tempoGasto (segundos já acumulados) + cronometroInicio (momento do play, quando está rodando).
const isRunning = (t) => !!t.cronometroInicio;
const elapsed = (t) => (t.tempoGasto || 0) + (isRunning(t) ? Math.max(0, (Date.now() - t.cronometroInicio) / 1000) : 0);
const sumTime = (list) => list.reduce((a, t) => a + elapsed(t), 0);
// Marcada com X: o tempo planejado que ficou sem fazer vira tempo desperdiçado (segundos).
// Só conta tarefa com horário e fim; o que chegou a ser cronometrado sai da conta.
const desperdicio = (t) => (t.naoFeito && t.horario && !t.fimAberto ? Math.max(0, duracao(t) * 60 - elapsed(t)) : 0);
const sumDesperdicio = (list) => list.reduce((a, t) => a + desperdicio(t), 0);

// Cada play → pausa vira uma sessão { i: início, f: fim, obs: o que fez } em t.sessoes (horários em ms).
// Pausa: soma o tempo corrido ao acumulado e fecha a sessão aberta.
// fim: quando parou (padrão agora; "Comecei às…" em outra tarefa para esta no horário dito).
function stopTimer(t, ops, fim = Date.now()) {
  const ini = t.cronometroInicio;
  if (ini) fim = Math.max(fim, ini);
  t.tempoGasto = Math.round((t.tempoGasto || 0) + (ini ? (fim - ini) / 1000 : 0));
  t.cronometroInicio = null;
  const last = t.sessoes?.[t.sessoes.length - 1];
  if (last && !last.f) last.f = fim;
  const data = { tempoGasto: t.tempoGasto, cronometroInicio: null };
  if (t.sessoes) data.sessoes = t.sessoes;
  ops.push({ type: 'update', col: 'dailyTasks', id: t.id, data });
}

// Play: uma coisa de cada vez, então pausa o que estiver rodando e abre uma sessão nova.
// inicio: "Comecei às…" (padrão agora). Nunca antes do fim da sessão anterior desta tarefa.
// Se já está rodando, só acerta o começo da sessão aberta.
// gid: tarefa conjunta. As do mesmo grupo rodam juntas (uma não pausa a outra) e a sessão leva { cj: gid }.
// Play numa tarefa de uma conjunta que ainda está rodando: ela volta para o grupo.
function startTimer(t, ops, inicio = Date.now(), gid = null) {
  if (!gid && t.conjunta && runningTasks().some((o) => o !== t && o.conjunta === t.conjunta)) gid = t.conjunta;
  const ss = t.sessoes || [];
  const aberta = isRunning(t) && ss.length && !ss[ss.length - 1].f ? ss[ss.length - 1] : null;
  const anterior = aberta ? ss[ss.length - 2] : ss[ss.length - 1];
  let ini = Math.min(inicio, Date.now());
  if (anterior?.f) ini = Math.max(ini, anterior.f);
  // A que estava rodando para no horário em que esta começou (se começou depois dela); senão, agora.
  for (const list of Object.values(S.days))
    for (const o of list || []) if (o !== t && isRunning(o) && !(gid && o.conjunta === gid)) stopTimer(o, ops, ini > o.cronometroInicio ? ini : Date.now());
  t.cronometroInicio = ini;
  const data = { cronometroInicio: ini };
  if (aberta) aberta.i = ini;
  else {
    t.sessoes = [...ss, gid ? { i: ini, cj: gid } : { i: ini }];
    if (gid || t.conjunta) data.conjunta = t.conjunta = gid || null;
  }
  data.sessoes = t.sessoes;
  ops.push({ type: 'update', col: 'dailyTasks', id: t.id, data });
}

// Muda a hora em que uma tarefa (rodando) começou para `novo` (ms), sem parar o cronômetro.
// Mais cedo: a 1ª sessão começa antes. Mais tarde: as sessões que acabaram antes de `novo` saem
// (o que foi anotado nelas passa para a seguinte) e a próxima começa em `novo`.
function mudaInicio(t, novo) {
  const ss = (t.sessoes || []).filter((x) => x.i).sort((a, b) => a.i - b.i);
  if (!ss.length || novo > Date.now()) return false;
  let gasto = t.tempoGasto || 0; // segundos das sessões fechadas (a aberta conta pelo cronometroInicio)
  const notas = [];
  const ficam = ss.filter((x) => {
    if (!x.f || x.f > novo) return true;
    gasto -= (x.f - x.i) / 1000;
    if (x.obs) notas.push(x.obs);
    return false;
  });
  const first = ficam[0];
  if (!first) return false;
  const dif = first.i - novo;
  first.i = novo;
  if (first.f) gasto += dif / 1000;
  else t.cronometroInicio = novo;
  if (notas.length) first.obs = [...notas, first.obs].filter(Boolean).join(' · ');
  t.sessoes = ficam;
  t.tempoGasto = Math.max(0, Math.round(gasto));
  return true;
}

// Cronômetro ligado em outro dia: " de ontem" ou " do dia 23/11" (hoje: nada).
const desdeDia = (ms) => {
  const d = U.ymd(new Date(ms));
  if (d === U.todayStr()) return '';
  return d === U.addDays(U.todayStr(), -1) ? ' de ontem' : ` do dia ${d.slice(8, 10)}/${d.slice(5, 7)}`;
};
const hhmm = (ms) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
// Momento (ms) de um horário num dia: "2026-11-04" + 570 min → 04/11 09:30.
const tsOf = (date, min) => U.parseYmd(date).getTime() + min * 60_000;
// Primeiro horário (min do dia) em que algo foi feito: começo da 1ª sessão; sem sessões, o horário da tarefa.
function startMinOf(t) {
  const s = (t.sessoes || []).find((x) => x.i);
  if (s) return Math.round((s.i - U.parseYmd(t.data).getTime()) / 60_000);
  return elapsed(t) >= 60 && t.horario ? U.toMin(t.horario) : null;
}

// Horário real de uma tarefa, em minutos desde a meia-noite do dia dela (passa de 1440 quando atravessa a meia-noite).
// Com sessões: do começo da 1ª ao fim da última (rodando = agora). Sem sessões: o horário planejado.
// vis = para desenhar na tela: tarefa ainda não concluída cujo fim planejado vem depois do que já rodou
// vai até o fim planejado (ex.: era até 10h30, mudou para 11h30 → o bloco cresce).
function spanOf(t, vis = false) {
  const ss = (t.sessoes || []).filter((x) => x.i);
  if (ss.length) {
    const base = U.parseYmd(t.data).getTime();
    const run = isRunning(t);
    const i = Math.min(...ss.map((x) => x.i));
    const f = Math.max(...ss.map((x) => x.f || (run ? Date.now() : x.i)));
    const s = Math.floor((i - base) / 60_000);
    let e = Math.max(s + 1, Math.round((f - base) / 60_000));
    let aberto = run;
    if (vis && !t.concluido && t.horario && !t.fimAberto) {
      const ps = U.toMin(t.horario);
      const pe = ps + duracao(t);
      if (ps <= e && pe > e) (e = pe), (aberto = false);
    }
    return { s, e, real: true, aberto };
  }
  if (!t.horario) return null;
  const s = U.toMin(t.horario);
  return { s, e: s + duracao(t), real: false, aberto: !!t.fimAberto };
}
const minTxt = (m) => U.fromMin(((Math.round(m) % 1440) + 1440) % 1440);
// "09:00–10:30", "20:00–02:00 (+1 dia)", "14:00–agora", "19:00 · sem hora de fim".
function spanTxt(sp) {
  if (!sp) return '';
  if (sp.aberto) return sp.real ? `${minTxt(sp.s)}–agora` : `${minTxt(sp.s)} · sem hora de fim`;
  const dias = Math.floor((sp.e - 1) / 1440) - Math.floor(sp.s / 1440);
  return `${minTxt(sp.s)}–${minTxt(sp.e)}${dias > 0 ? ` (+${dias} dia${dias > 1 ? 's' : ''})` : ''}`;
}
// Cronômetros rodando em qualquer dia já carregado (ex.: começou ontem às 20h e ainda não parou).
const runningTasks = () => Object.values(S.days).flatMap((l) => (l || []).filter((t) => !t.removido && isRunning(t)));

// Tarefa conjunta: as sessões com o mesmo `cj` rodaram juntas (ex.: 1 h em 5 clientes).
// Cada trecho em que 2 ou mais rodavam juntas é dividido em partes iguais entre elas (5 → 12 min cada).
// O relatório e o total do "Por hora" usam a parte dividida (a hora conta uma vez só); o cliente no "Por hora" fica com a hora cheia.
// Devolve um Map tarefa → { menos (segundos a tirar dela), seg (segundos compartilhados), trechos (por grupo: i, f, seg, com quem) }.
function partilha() {
  const grupos = new Map();
  const agora = Date.now();
  for (const list of Object.values(S.days))
    for (const t of list || []) {
      if (t.removido || !Array.isArray(t.sessoes)) continue;
      for (const s of t.sessoes) {
        if (!s?.cj || !s.i) continue;
        const f = s.f || (isRunning(t) ? agora : 0);
        if (f <= s.i) continue;
        if (!grupos.has(s.cj)) grupos.set(s.cj, []);
        grupos.get(s.cj).push({ t, i: s.i, f });
      }
    }
  const out = new Map();
  for (const [cj, segs] of grupos) {
    const pts = [...new Set(segs.flatMap((x) => [x.i, x.f]))].sort((a, b) => a - b);
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k];
      const b = pts[k + 1];
      const on = [...new Set(segs.filter((x) => x.i <= a && x.f >= b).map((x) => x.t))];
      if (on.length < 2) continue;
      const dt = (b - a) / 1000;
      for (const t of on) {
        const x = out.get(t) || { menos: 0, seg: 0, trechos: new Map() };
        x.menos += dt - dt / on.length;
        x.seg += dt;
        const tr = x.trechos.get(cj) || { cj, i: a, f: b, seg: 0, com: new Set() };
        tr.i = Math.min(tr.i, a);
        tr.f = Math.max(tr.f, b);
        tr.seg += dt;
        for (const o of on) if (o !== t) tr.com.add(o);
        x.trechos.set(cj, tr);
        out.set(t, x);
      }
    }
  }
  return out;
}
// Tempo da tarefa no relatório: o trecho compartilhado entra dividido.
const tempoReal = (t, P) => Math.max(0, elapsed(t) - (P.get(t)?.menos || 0));
const sumReal = (list, P) => list.reduce((a, t) => a + tempoReal(t, P), 0);
// Nome curto de quem rodou junto: o cliente, o item da lista ou o nome da tarefa.
const nomeCurto = (t) => cliById(t.clienteId)?.nome || itemOf(t)?.nome || t.servico || t.titulo || '';
// Tarefas de até 3 dias antes que atravessaram a meia-noite e ainda tomam parte de `date`.
function carryOver(date) {
  const out = [];
  for (let k = 1; k <= 3; k++) {
    for (const t of visible(S.days[U.addDays(date, -k)])) {
      const sp = spanOf(t);
      if (sp?.real && sp.e > k * 1440) out.push({ t, off: k * 1440 });
    }
  }
  return out;
}
const pararBtn = (t, cls = '') =>
  `<button type="button" class="btn primary parar ${cls}" data-action="parar" data-id="${t.id}" data-date="${t.data}" title="Parar: ${esc(t.titulo)}">${icon('stop')}<span>Parar</span></button>`;
// Botão do topo: uma tarefa rodando → "Parar" dela; tarefa conjunta (várias rodando) → "Parar (3)", que cuida de todas.
const pararTopo = (rod, cls = '') =>
  rod.length > 1
    ? `<button type="button" class="btn primary parar ${cls}" data-action="parar-conj" title="Parar as ${rod.length} tarefas que estão rodando juntas">${icon('stop')}<span>Parar (${rod.length})</span></button>`
    : pararBtn(rod[0], cls);

// Nome na tela: sempre a categoria na frente, uma bolinha e o que é.
// Ex.: "Cursos • Aula de inglês", "Cursos • Fotografia", "Trabalho • Cliente A - Edição de vídeo", "Religião • Igreja".
function nomePartes(t) {
  const cat = catById(t.categoriaId);
  const cli = cliById(t.clienteId);
  const tit = (t.titulo || '').trim();
  const n = norm(tit);
  const gen = !n || n === norm(cat?.nome || '') || n === 'trabalho';
  let resto;
  if (cli) {
    const serv = (t.servico || (gen || n === norm(cli.nome) ? '' : tit)).trim();
    resto = [cli.nome, serv && norm(serv) !== norm(cli.nome) ? serv : ''].filter(Boolean).join(' - ');
    if (t.pessoa && !norm(resto).includes(norm(t.pessoa))) resto += ` · ${t.pessoa}`;
  } else resto = gen ? itemOf(t)?.nome || '' : tit;
  if (!cat) return { cat: '', resto: resto || tit };
  return { cat: cat.nome, resto };
}
const nomeTxt = (t) => {
  const { cat, resto } = nomePartes(t);
  return [cat, resto].filter(Boolean).join(' • ') || t.titulo || '';
};
const nomeHTML = (t) => {
  const { cat, resto } = nomePartes(t);
  if (cat && resto) return `<span class="t-cat">${esc(cat)}</span><i class="t-dot" aria-hidden="true"></i>${esc(resto)}`;
  return esc(cat || resto || t.titulo || '');
};

// Subtítulo de uma tarefa: categoria · cliente/curso · pessoa.
const taskSub = (t) => [catById(t.categoriaId)?.nome, cliById(t.clienteId)?.nome, itemOf(t)?.nome].filter(Boolean).join(' · ');

// Texto que se atualiza a cada segundo enquanto o cronômetro roda.
const liveAttrs = (t) => `data-live data-base="${Number(t.tempoGasto) || 0}" data-start="${Number(t.cronometroInicio) || 0}"`;

function timerHTML(t) {
  const run = isRunning(t);
  const sec = elapsed(t);
  if (t.naoFeito) return '';
  if (t.concluido) return sec >= 60 ? `<span class="timer-chip" title="Tempo gasto">${icon('cronometro')}${U.fmtDur(sec)}</span>` : '';
  const label = run ? `<span ${liveAttrs(t)}>${U.fmtRelogio(sec)}</span>` : sec ? `<span>${U.fmtDur(sec)}</span>` : '';
  return `<button type="button" class="timer${run ? ' running' : ''}" data-action="timer" data-id="${t.id}" data-date="${t.data}"
    aria-label="${run ? 'Pausar' : sec ? 'Continuar' : 'Iniciar'} cronômetro" title="${run ? 'Pausar' : 'Iniciar'} cronômetro">${icon(run ? 'pause' : 'play')}${label}</button>`;
}

// X ao lado do play e da nota: marca que não foi feita (tocar de novo desfaz).
const xBtn = (t) =>
  t.concluido
    ? ''
    : `<button type="button" class="icon-btn xs nf-btn${t.naoFeito ? ' on' : ''}" data-action="nao-feito" data-id="${t.id}" data-date="${t.data}"
      aria-pressed="${!!t.naoFeito}" aria-label="${t.naoFeito ? 'Desfazer não feito' : 'Marcar como não feito'}: ${esc(t.titulo)}" title="${t.naoFeito ? 'Desfazer não feito' : 'Não fiz'}">${icon('x')}</button>`;

const timeTotal = (list) => {
  const s = sumReal(list, partilha()); // tarefa conjunta conta uma vez
  return s >= 60 ? `<span class="time-total" title="Tempo registrado">${icon('cronometro')}${U.fmtDur(s)}</span>` : '';
};

function taskRow(t, { showCat = false } = {}) {
  const cat = catById(t.categoriaId);
  const cli = cliById(t.clienteId);
  const late = isLate(t);
  const meta = [
    late ? `<span class="chip late">Atrasada</span>` : '',
    spanOf(t, true) ? `<span class="chip">${icon('horarios')}${spanTxt(spanOf(t, true))}</span>` : '',
    t.horario && avisoAtivo(t) && !fechada(t)
      ? `<span class="chip muted" title="Aviso ${avisoMin(t) ? `${avisoMin(t)} min antes` : 'na hora'}">${icon('sino')}${avisoMin(t) ? `${avisoMin(t)} min` : 'na hora'}</span>`
      : '',
    t.origem === 'fixa' ? `<span class="chip muted" title="Vem da rotina">${icon('rotina')}Rotina</span>` : '',
    t.origem === 'google' ? `<span class="chip muted" title="Vem do Google Agenda">${icon('calendario')}Agenda</span>` : '',
    t.notas?.trim() ? `<span class="chip muted" title="Tem notas">${icon('nota')}Notas</span>` : '',
  ].join('');
  return `<li class="task${t.concluido ? ' done' : ''}${t.naoFeito ? ' nf' : ''}${late ? ' late' : ''}${isRunning(t) ? ' running' : ''}" style="--c:${colorOf(t)}">
    <button type="button" class="check" role="checkbox" aria-checked="${!!t.concluido}" aria-label="Concluir ${esc(t.titulo)}"
      data-action="toggle" data-id="${t.id}" data-date="${t.data}">${icon('check')}</button>
    <div class="task-main" data-action="open-task" data-id="${t.id}" data-date="${t.data}" title="Abrir notas e cronômetro">
      <span class="task-title">${nomeHTML(t)}</span>
      ${meta ? `<span class="task-meta">${meta}</span>` : ''}
    </div>
    ${S.pedirConclusao === t.id && !t.concluido ? `<button type="button" class="b-done" data-action="toggle" data-id="${t.id}" data-date="${t.data}">${icon('check')}<span>Finalizou?</span></button>` : ''}
    ${timerHTML(t)}
    ${xBtn(t)}
    <div class="task-actions">
      <button type="button" class="icon-btn sm" data-action="edit-daily" data-id="${t.id}" data-date="${t.data}" aria-label="Editar">${icon('edit')}</button>
      <button type="button" class="icon-btn sm" data-action="remove-daily" data-id="${t.id}" data-date="${t.data}" aria-label="Remover deste dia">${icon('trash')}</button>
    </div>
  </li>`;
}

function emptyState(title, text) {
  return `<div class="empty">${icon('hoje')}<h3>${title}</h3><p>${text}</p></div>`;
}

function dayDots(dias, cls = '') {
  return `<span class="day-dots ${cls}" aria-label="${U.ORDEM_SEMANA.filter((d) => dias.includes(d)).map((d) => U.DIAS_CURTO[d]).join(', ')}">${U.ORDEM_SEMANA.map(
    (d) => `<i class="${dias.includes(d) ? 'on' : ''}">${U.DIAS_LETRA[d]}</i>`,
  ).join('')}</span>`;
}

function ringDia(p, atras) {
  const c = 2 * Math.PI * 42;
  const segs = [
    ['ok', p.done],
    ['nf', p.nao],
    ['late', atras],
    ['fut', Math.max(0, p.total - p.done - p.nao - atras)],
  ].filter(([, n]) => n > 0);
  let off = 0;
  const arcs = segs
    .map(([cls, n]) => {
      const len = (n / p.total) * c;
      const gap = segs.length > 1 ? Math.min(3, len / 3) : 0;
      const arc = `<circle cx="50" cy="50" r="42" class="ring-seg ${cls}" stroke-dasharray="${(len - gap).toFixed(2)} ${c.toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"/>`;
      off += len;
      return arc;
    })
    .join('');
  return `<svg class="ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" class="ring-track"/>${arcs}</svg>`;
}

function ring(pct) {
  const c = 2 * Math.PI * 42;
  return `<svg class="ring" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="42" class="ring-track"/>
    <circle cx="50" cy="50" r="42" class="ring-fill" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct / 100)}"/>
  </svg>`;
}

// ---------------------------------------------------------------------------
// Telas
// ---------------------------------------------------------------------------

function viewPainel() {
  const today = U.todayStr();
  const tasks = dayTasks(today);
  if (!tasks) return loading();
  const v = visible(tasks);
  const p = progress(tasks);
  const now = U.nowMin();
  const timed = v.filter((t) => t.horario).sort(U.byHorarioTitulo);
  const aberta = (t) => !fechada(t) && !isRunning(t);
  const agora = timed.filter((t) => aberta(t) && U.toMin(t.horario) <= now && now < U.toMin(t.horario) + duracao(t));
  // A que acabou de ser pausada continua à vista (com o ▶ para continuar).
  const pausada = S.pedirConclusao ? v.find((t) => t.id === S.pedirConclusao && aberta(t)) : null;
  if (pausada && !agora.includes(pausada)) agora.unshift(pausada);
  const prox = timed.find((t) => aberta(t) && !agora.includes(t) && U.toMin(t.horario) > now);
  const pend = v.filter((t) => !fechada(t)).sort(U.byHorarioTitulo);
  const atras = v.filter(isLate).length;
  const porVir = Math.max(0, p.total - p.done - p.nao - atras);
  const h = new Date().getHours();
  const saud = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';

  const from = U.addDays(today, -6);
  const weekOk = ensureRange(from, today);
  const week = Array.from({ length: 7 }, (_, i) => U.addDays(from, i));
  const weekStats = week.map((d) => (weekOk ? progress(statsTasks(d)) : null));
  const withTasks = weekStats.filter((s) => s && s.total);
  const media = withTasks.length ? Math.round(withTasks.reduce((a, s) => a + s.pct, 0) / withTasks.length) : null;

  // "Faltam" conta só o que ainda está por vir; as atrasadas aparecem à parte (em amarelo no anel).
  const msg =
    p.total === 0
      ? 'Nenhuma tarefa para hoje.'
      : p.done === p.total
        ? 'Tudo feito hoje. 🎉'
        : `${porVir ? `${porVir > 1 ? 'Faltam' : 'Falta'} ${porVir}.` : 'Nada mais por vir hoje.'}${atras ? ` <span class="late-txt">${atras} atrasada${atras > 1 ? 's' : ''}.</span>` : ''}`;
  const leg = [
    ['ok', p.done, 'feita', 'feitas'],
    ['nf', p.nao, 'não feita', 'não feitas'],
    ['late', atras, 'atrasada', 'atrasadas'],
    ['fut', porVir, 'por vir', 'por vir'],
  ]
    .filter(([, n]) => n)
    .map(([c, n, um, varios]) => `<span class="rl ${c}"><i></i>${n} ${n === 1 ? um : varios}</span>`)
    .join('');

  // Cada linha: abre o dia (pop-up) e tem ▶ (iniciar/continuar), ✕ (não fiz) e ✏️ (editar).
  const blockLine = (t) =>
    `<div class="now-item${isLate(t) ? ' late' : ''}" style="--c:${colorOf(t)}">
      <button type="button" class="now-open" data-action="dia-abrir" data-date="${today}" title="Abrir o dia">
        <span class="now-time">${esc(t.horario)}–${U.fromMin(U.toMin(t.horario) + duracao(t))}${isLate(t) ? ' · atrasada' : ''}</span>
        <span class="now-title${t.concluido ? ' done' : ''}">${nomeHTML(t)}</span>
      </button>
      <span class="now-tools">
        <button type="button" class="icon-btn sm" data-action="timer" data-id="${t.id}" data-date="${t.data}" aria-label="${elapsed(t) ? 'Continuar' : 'Iniciar'} ${esc(t.titulo)}" title="${elapsed(t) ? 'Continuar' : 'Iniciar'}">${icon('play')}</button>
        ${xBtn(t)}
        <button type="button" class="icon-btn xs" data-action="edit-daily" data-id="${t.id}" data-date="${t.data}" aria-label="Editar ${esc(t.titulo)}" title="Editar">${icon('edit')}</button>
      </span>
    </div>`;

  const catRows = S.categories
    .map((c) => {
      const cp = progress(v.filter((t) => t.categoriaId === c.id));
      if (!cp.total) return '';
      return `<li style="--c:${c.cor}"><i class="dot"></i><span class="name">${esc(c.nome)}</span>
        <span class="bar"><i style="width:${cp.pct}%"></i></span><span class="count">${cp.done}/${cp.total}</span></li>`;
    })
    .join('');

  const rodando = runningTasks();
  const tempoHoje = sumReal(v, partilha());
  return `
  <header class="page-head">
    <div><p class="eyebrow">${agoraHTML()}</p><h1>${saud}, ${esc(firstName())}</h1></div>
    <div class="head-btns">
      <button type="button" class="btn soft" data-action="new-daily" data-date="${today}">${icon('plus')}<span>Tarefa</span></button>
      ${rodando.length ? pararTopo(rodando) : `<button type="button" class="btn primary" data-action="start-pick">${icon('play')}<span>Iniciar</span></button>`}
    </div>
  </header>
  <div class="dash">
    <section class="card hero hero-g pn-hero">
      <div class="ring-wrap">${ringDia(p, atras)}<span class="ring-label">${p.pct}%</span></div>
      <div class="pn-hero-b">
        <span class="pn-hero-l">Hoje</span>
        <h2>${p.done}<small> de ${p.total} concluída${p.total === 1 ? '' : 's'}</small></h2>
        <p class="pn-hero-m">${msg}</p>
        ${leg ? `<p class="ring-leg">${leg}</p>` : ''}
      </div>
      <div class="pn-hero-f">
        ${tempoHoje >= 60 ? `<a class="pn-hero-t" href="#/relatorios" title="Ver relatórios">${icon('cronometro')}${U.fmtDur(tempoHoje)} hoje</a>` : '<span></span>'}
        <button type="button" class="pn-hero-btn" data-action="dia-abrir" data-date="${today}">Abrir o dia${icon('right')}</button>
      </div>
    </section>
    <section class="card now">
      <h2 class="card-title">${icon('horarios')}Agora</h2>
      ${rodando
        .map(
          (t) => `<div class="running-now" style="--c:${colorOf(t)}">
            <span class="running-icon">${icon('cronometro')}</span>
            <div><span class="now-title">${nomeHTML(t)}</span><span class="now-sub">desde ${hhmm(t.cronometroInicio)}${desdeDia(t.cronometroInicio)} · <strong ${liveAttrs(t)}>${U.fmtRelogio(elapsed(t))}</strong></span></div>
            <button type="button" class="icon-btn sm" data-action="timer" data-id="${t.id}" data-date="${t.data}" aria-label="Pausar cronômetro" title="Pausar">${icon('pause')}</button>
            <button type="button" class="icon-btn sm stop-btn" data-action="parar" data-id="${t.id}" data-date="${t.data}" aria-label="Parar e concluir" title="Parar">${icon('stop')}</button>
            ${xBtn(t)}
          </div>`,
        )
        .join('')}
      ${agora.length ? agora.map(blockLine).join('') : rodando.length ? '' : '<p class="muted">Nada planejado para este horário.</p>'}
      <h2 class="card-title sub">Próximo</h2>
      ${prox ? blockLine(prox) : '<p class="muted">Nada mais com horário hoje.</p>'}
    </section>
    <section class="card week">
      <header class="week-head"><h2 class="card-title">${icon('calendario')}Últimos 7 dias</h2>
        ${media === null ? '' : `<span class="week-media" title="Média das tarefas concluídas nos dias com tarefa"><strong>${media}%</strong><small>média</small></span>`}</header>
      <div class="week-bars">${week
        .map((d, i) => {
          const s = weekStats[i];
          return `<button type="button" class="wb${d === today ? ' today' : ''}" data-action="cal-open" data-date="${d}"
            title="${esc(U.fmtDiaLongo(d))}${s ? `: ${s.done}/${s.total}` : ''}">
            <span class="wb-n">${s && s.total ? `${s.done}/${s.total}` : '–'}</span>
            <span class="wb-track"><i style="height:${s ? s.pct : 0}%"></i></span>
            <span class="wb-label">${U.DIAS_CURTO[U.weekdayOf(d)]}</span></button>`;
        })
        .join('')}</div>
      <p class="muted sm">Em cima de cada barra: tarefas feitas e o total do dia.</p>
    </section>
    <div class="dash-start">${turnoCards()}${vemAiCard(today)}</div>
    <section class="card pend">
      <h2 class="card-title">${icon('hoje')}Pendentes hoje <span class="count">${pend.length}</span></h2>
      ${pend.length ? `<ul class="tasks">${pend.slice(0, 8).map((t) => taskRow(t, { showCat: true })).join('')}</ul>` : '<p class="muted">Nenhuma pendência. 👏</p>'}
      ${pend.length > 8 ? `<button type="button" class="more-link" data-action="dia-abrir" data-date="${today}">Ver todas (${pend.length})</button>` : ''}
    </section>
    <div class="dash-side">
      <section class="card">
        <h2 class="card-title">${icon('categorias')}Categorias</h2>
        ${catRows ? `<ul class="meters">${catRows}</ul>` : '<p class="muted">Sem tarefas hoje.</p>'}
      </section>
    </div>
  </div>`;
}

// Painel › turno de trabalho (v65): tarefa fixa com "Mostrar no Painel". Mostra o próximo turno e quanto falta;
// faltando menos de 12 h (ou durante o turno), o cartão fica vermelho.
function proxTurno(r, agora) {
  const hoje = U.todayStr();
  for (let i = -1; i <= 62; i++) {
    const d = U.addDays(hoje, i);
    const t = visible(statsTasks(d)).find((x) => x.recurringTaskId === r.id && x.horario && !fechada(x));
    if (!t) continue;
    const ini = new Date(`${d}T${t.horario}:00`).getTime();
    const fim = ini + duracao(t) * 60000;
    if (fim > agora) return { t, ini, fim };
  }
  return null;
}
function faltaTxt(ms) {
  const min = Math.max(1, Math.round(ms / 60000));
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  // Espaço que não quebra entre o número e a unidade ("7 h" fica junto na linha).
  if (d) return `${d}\u00a0dia${d > 1 ? 's' : ''}${h ? ` e ${h}\u00a0h` : ''}`;
  if (h) return `${h}\u00a0h${m ? ` ${m}\u00a0min` : ''}`;
  return `${m}\u00a0min`;
}
function turnoCards() {
  const agora = Date.now();
  return S.recurring
    .filter((r) => r.painel && r.ativo !== false)
    .map((r) => [r, proxTurno(r, agora)])
    .filter(([, p]) => p)
    .map(([r, { t, ini, fim }]) => {
      const nele = ini <= agora;
      const alerta = nele || ini - agora < 12 * 3600000;
      const hhmmDe = (ms) => new Date(ms).toTimeString().slice(0, 5);
      const dif = difDias(t.data, U.todayStr());
      const dia = dif === 0 ? 'Hoje' : dif === 1 ? 'Amanhã' : dif === -1 ? 'Desde ontem' : U.fmtDiaMini(t.data);
      return `<button type="button" class="card turno${alerta ? ' alerta' : ''}" style="--c:${colorOf(t)}" data-action="dia-abrir" data-date="${t.data}">
        <span class="turno-ic">${icon('clientes')}</span>
        <span class="turno-b"><small>${esc(r.titulo)}</small><strong>${nele ? 'Trabalhando agora' : `Começa em ${faltaTxt(ini - agora)}`}</strong>
          <em>${nele ? `Até ${hhmmDe(fim)}` : `${dia} · ${hhmmDe(ini)} às ${hhmmDe(fim)}`}</em></span>
      </button>`;
    })
    .join('');
}

// Painel › "Vem aí" (v57): a próxima data importante em destaque e, embaixo, o que está chegando
// (amanhã, compromissos da agenda, outras datas e o próximo feriado). Cada linha abre o lugar dela.
const difDias = (a, b) => Math.round((new Date(`${a}T12:00:00Z`) - new Date(`${b}T12:00:00Z`)) / 86400000);
const emDias = (n) => (n === 0 ? 'Hoje' : n === 1 ? 'Amanhã' : `${n} dias`);
function proxFeriado(hoje) {
  const ano = Number(hoje.slice(0, 4));
  for (const y of [ano, ano + 1]) {
    const dias = [...FER.doAno(y, S.profile.feriados).entries()].filter(([d, l]) => d > hoje && l.some((f) => f.t !== 'facultativo')).sort((x, z) => x[0].localeCompare(z[0]));
    if (dias.length) return { data: dias[0][0], f: dias[0][1].find((f) => f.t !== 'facultativo') };
  }
  return null;
}
function vemAiCard(today) {
  const datas = EXTRAS.proximas(3);
  const amanha = U.addDays(today, 1);
  const ate = U.addDays(today, 7);
  const semana = ensureRange(amanha, ate);
  const linhas = [];
  const linha = (o) =>
    `<li><${o.href ? `a href="${o.href}"` : `button type="button" data-action="cal-open" data-date="${o.data}"`} class="vem-row" style="--c:${o.cor}">
      <span class="vem-ic">${icon(o.icone)}</span>
      <span class="vem-b"><strong>${esc(o.tit)}</strong><small>${esc(o.sub)}</small></span>
      <span class="vem-q">${esc(o.q)}</span></${o.href ? 'a' : 'button'}></li>`;
  if (semana) {
    // Amanhã: o que já está marcado + a rotina do dia.
    const am = visible(projected(amanha));
    if (am.length) {
      const pri = am.filter((t) => t.horario).sort(U.byHorarioTitulo)[0];
      linhas.push({ ord: amanha + '!', data: amanha, cor: 'var(--accent)', icone: 'hoje', tit: `${am.length} tarefa${am.length > 1 ? 's' : ''} amanhã`, sub: pri ? `A primeira às ${pri.horario}` : 'Sem horário marcado', q: '' });
    }
    // Compromissos que vieram do Google Agenda, nos próximos 7 dias.
    const ag = [];
    for (let d = amanha; d <= ate; d = U.addDays(d, 1)) for (const t of visible(S.days[d])) if (t.origem === 'google' && !fechada(t)) ag.push(t);
    for (const t of ag.sort((x, z) => x.data.localeCompare(z.data) || U.byHorarioTitulo(x, z)).slice(0, 3)) {
      linhas.push({ ord: t.data + (t.horario || ''), data: t.data, cor: colorOf(t), icone: 'calendario', tit: t.titulo, sub: `${U.fmtDiaMini(t.data)}${t.horario ? ` · ${t.horario}` : ''}`, q: emDias(difDias(t.data, today)) });
    }
  }
  for (const d of (datas || []).slice(1)) linhas.push({ ord: d.data + '~', href: '#/aniversarios', cor: d.cor, icone: d.icone, tit: d.tit, sub: U.fmtDiaMini(d.data), q: emDias(d.dias) });
  const fer = proxFeriado(today);
  if (fer) linhas.push({ ord: fer.data + '~~', data: fer.data, cor: '#f59e0b', icone: 'bandeira', tit: fer.f.n || FER.TIPOS[fer.f.t], sub: `${FER.TIPOS[fer.f.t]} · ${U.fmtDiaMini(fer.data)}`, q: emDias(difDias(fer.data, today)) });
  linhas.sort((x, z) => x.ord.localeCompare(z.ord));
  const d0 = datas?.[0];
  const topo = d0
    ? `<a class="vem-top" href="#/aniversarios" style="--c:${d0.cor}">
        <span class="vem-top-ic">${icon(d0.icone)}</span>
        <span class="vem-top-b"><small>Próxima data</small><strong>${esc(d0.tit)}</strong><em>${esc(U.fmtDiaMini(d0.data))}${d0.anos ? ` · ${esc(d0.anos)}` : ''}</em></span>
        <span class="vem-top-n">${d0.dias > 1 ? `<b>${d0.dias}</b><small>dias</small>` : `<b class="txt">${d0.dias === 0 ? 'Hoje' : 'Amanhã'}</b>`}</span>
      </a>`
    : datas
      ? `<a class="vem-top vazio" href="#/aniversarios"><span class="vem-top-ic">${icon('aniversarios')}</span>
          <span class="vem-top-b"><strong>Nenhuma data importante</strong><em>Toque para guardar a primeira</em></span></a>`
      : '';
  return `<section class="card vem">
    <h2 class="card-title">${icon('estrela')}Vem aí</h2>
    ${topo}
    ${linhas.length ? `<ul class="vem-list">${linhas.slice(0, 5).map(linha).join('')}</ul>` : topo ? '' : '<p class="muted">Nada marcado para os próximos dias.</p>'}
  </section>`;
}

// Relógio no horário de Brasília (atualizado a cada segundo pelo mesmo intervalo dos cronômetros).
const clockHTML = () => `<span class="clock" data-clock>${U.horaBR()}</span>`;
// "Quarta-feira, 11 de novembro · 14:32": o dia e a hora no alto de todas as telas.
// No celular o dia vai curto ("Qua, 2 de dez"), para caber numa linha só.
const agoraHTML = () =>
  `<span data-hoje class="so-largo">${esc(U.fmtDiaLongo(U.todayStr()))}</span><span data-hoje-c class="so-curto">${esc(U.fmtDiaMini(U.todayStr()))}</span> · ${clockHTML()}`;

// Hoje: a agenda do dia com os horários. Em cada bloco: ✓ concluir, cronômetro (play/pausa) e notas.
// As horas com tarefa ficam altas (cabem os botões) e as horas vazias ficam baixinhas.
const ALTURA_HORA_CHEIA = 150; // px por hora com tarefa (15 min = 37 px)
const ALTURA_HORA_VAZIA = 34; // px por hora sem nada
// Nenhum bloco fica mais baixo que isso. No celular o nome ocupa a largura toda, em até 2 linhas, e os botões vão para baixo.
const alturaMinBloco = () => (window.innerWidth <= 560 ? 78 : 64);

function blockTools(t, { compact = false } = {}) {
  const pedir = S.pedirConclusao === t.id && !t.concluido;
  return `<div class="b-tools">
    ${pedir ? `<button type="button" class="b-done" data-action="toggle" data-id="${t.id}" data-date="${t.data}" title="Marcar como concluída">${icon('check')}${compact ? '' : '<span>Finalizou?</span>'}</button>` : ''}
    ${timerHTML(t)}
    <button type="button" class="icon-btn xs${t.notas?.trim() ? ' has-notes' : ''}" data-action="open-task" data-id="${t.id}" data-date="${t.data}"
      aria-label="Notas de ${esc(t.titulo)}" title="${t.notas?.trim() ? 'Ver notas' : 'Escrever uma nota'}">${icon('nota')}</button>
    ${xBtn(t)}
  </div>`;
}

// Resumo do dia (ao lado da agenda): cada tarefa com o horário, a situação e o tempo gasto.
function resumoRow({ t, vinda }) {
  const sp = spanOf(t, true);
  const sec = elapsed(t);
  const run = isRunning(t);
  const estado = t.concluido ? 'Feita' : t.naoFeito ? 'Não feita' : run ? 'Rodando' : isLate(t) ? 'Atrasada' : 'Pendente';
  const meta = [sp ? spanTxt(sp) : 'Sem horário', vinda ? `começou ${U.relativo(t.data).toLowerCase()}` : ''].filter(Boolean).join(' · ');
  return `<li class="rs${t.concluido ? ' done' : ''}${t.naoFeito ? ' nf' : ''}${run ? ' running' : ''}" style="--c:${colorOf(t)}">
    <button type="button" class="check" role="checkbox" aria-checked="${!!t.concluido}" aria-label="Concluir ${esc(t.titulo)}"
      data-action="toggle" data-id="${t.id}" data-date="${t.data}">${icon('check')}</button>
    <button type="button" class="rs-main" data-action="open-task" data-id="${t.id}" data-date="${t.data}" title="Abrir">
      <span class="rs-title">${nomeHTML(t)}</span>
      <span class="rs-meta">${esc(meta)} · <b class="rs-st">${estado}</b></span>
    </button>
    <span class="rs-time${run ? ' on' : sec >= 60 ? '' : ' none'}" ${run ? liveAttrs(t) : ''} title="Tempo gasto">${run ? U.fmtRelogio(sec) : sec >= 60 ? U.fmtDur(sec) : '—'}</span>
  </li>`;
}

function viewHoje() {
  const tasks = dayTasks(S.date);
  const today = U.todayStr();
  const rodando = runningTasks();
  const head = `<header class="page-head">${dayNav(S.date)}
    <div class="head-btns">
      <button type="button" class="btn ${S.date === today ? 'soft' : 'primary'}" data-action="new-daily" data-date="${S.date}">${icon('plus')}<span>Tarefa</span></button>
      ${S.date === today ? (rodando.length ? pararTopo(rodando) : `<button type="button" class="btn primary" data-action="start-pick">${icon('play')}<span>Iniciar</span></button>`) : ''}
    </div></header>`;
  if (!tasks) return head + loading();
  // Os dias de antes: uma tarefa que começou ontem e passou da meia-noite aparece aqui também.
  if (S.date <= today) ensureRange(U.addDays(S.date, -3), U.addDays(S.date, -1));
  const v = visible(tasks);
  const vindas = carryOver(S.date);
  if (!v.length && !vindas.length) {
    return head + emptyState('Nada para este dia', 'Monte sua <a href="#/rotina">rotina semanal</a> ou adicione uma tarefa só para este dia.');
  }
  const p = progress(tasks);
  const isToday = S.date === today;
  const now = U.nowMin();

  // Cada tarefa no horário em que foi feita (sessões do cronômetro) ou, se ainda não foi, no planejado.
  const items = [];
  for (const t of v) {
    const sp = spanOf(t, true);
    if (!sp) continue;
    const s = Math.max(0, sp.s);
    const e = Math.min(1440, sp.e);
    if (e > s) items.push({ t, s, e, sp });
  }
  for (const { t, off } of vindas) {
    const sp = spanOf(t, true);
    const s = Math.max(0, sp.s - off);
    const e = Math.min(1440, sp.e - off);
    if (e > s) items.push({ t, s, e, sp, vinda: true, off });
  }
  // Rodando há pouco: o card ganha uma altura mínima (30 min, ou até o próximo bloco) para o nome aparecer inteiro.
  // Só no desenho: o horário escrito continua o real ("14:11–agora").
  for (const it of items) {
    if (!isRunning(it.t)) continue;
    const prox = Math.min(1440, ...items.filter((x) => x !== it && x.s >= it.e).map((x) => x.s));
    it.e = Math.max(it.e, Math.min(it.s + 30, prox));
  }
  // Iniciou outra coisa no horário de um bloco planejado (ex.: era Curso, iniciou Trabalho):
  // o tempo que a outra rodou sai do bloco planejado. Se sobrar nada, o bloco sai da agenda.
  // Conta só o tempo que de fato rodou (até agora), não o fim planejado da outra tarefa.
  const reais = items.filter((x) => x.sp.real).map((x) => {
    const r = spanOf(x.t);
    const off = x.off || 0;
    // Rodando: usa a altura mínima do desenho, para não sobrar um pedaço do bloco planejado logo abaixo.
    return { t: x.t, s: Math.max(0, r.s - off), e: isRunning(x.t) ? x.e : Math.min(1440, r.e - off) };
  });
  for (const x of items.filter((y) => !y.sp.real && !y.t.manter)) {
    let partes = [[x.s, x.e]];
    for (const r of reais) {
      if (r.t === x.t) continue;
      partes = partes.flatMap(([a, b]) => (r.e <= a || r.s >= b ? [[a, b]] : [[a, r.s], [r.e, b]]).filter(([c, d]) => d - c >= 5));
    }
    if (partes.length === 1 && partes[0][0] === x.s && partes[0][1] === x.e) continue;
    items.splice(items.indexOf(x), 1, ...partes.map(([a, b]) => ({ ...x, s: a, e: b, cortado: true })));
  }
  // Evento da agenda marcado para sobrescrever (v60): as outras tarefas planejadas abrem espaço para ele, só no desenho
  // deste dia (nada muda na tarefa nem na rotina). Se não sobrar nada da outra, as duas ficam lado a lado.
  const abrem = items.filter((x) => !x.sp.real && !x.t.naoFeito && (x.t.sobre || gcalRegraDe(x.t)?.sobre));
  if (abrem.length) {
    for (const x of items.filter((y) => !y.sp.real && !y.t.manter && !y.t.sobre && !gcalRegraDe(y.t)?.sobre)) {
      let partes = [[x.s, x.e]];
      for (const r of abrem) partes = partes.flatMap(([a, b]) => (r.e <= a || r.s >= b ? [[a, b]] : [[a, r.s], [r.e, b]]).filter(([c, d]) => d - c >= 5));
      if (!partes.length || (partes.length === 1 && partes[0][0] === x.s && partes[0][1] === x.e)) continue;
      items.splice(items.indexOf(x), 1, ...partes.map(([a, b]) => ({ ...x, s: a, e: b, cortado: true })));
    }
  }
  items.sort((a, b) => a.s - b.s || a.e - b.e || (a.t.titulo || '').localeCompare(b.t.titulo || '', 'pt-BR'));
  const naAgenda = new Set(items.map((x) => x.t));

  let start = (S.profile.agendaInicio ?? 6) * 60;
  let end = Math.max((S.profile.agendaFim ?? 23) * 60, start + 60);
  for (const x of items) {
    start = Math.min(start, Math.floor(x.s / 60) * 60);
    end = Math.max(end, Math.min(24 * 60, Math.ceil(x.e / 60) * 60));
  }

  // A agenda é cortada em trechos (as horas cheias e o começo e o fim de cada bloco), cada um com a sua altura.
  // Tarefa curta (15 min, ou cortada pela meia-noite) ficaria um risco: os trechos dela esticam até caber o nome.
  const horaCheia = (h) => items.some((x) => x.s < h + 60 && x.e > h);
  const cortes = [...new Set([...Array.from({ length: (end - start) / 60 + 1 }, (_, i) => start + i * 60), ...items.flatMap((x) => [x.s, x.e])])]
    .filter((m) => m >= start && m <= end)
    .sort((a, b) => a - b);
  const trechos = [];
  for (let i = 0; i < cortes.length - 1; i++) {
    const a = cortes[i];
    const b = cortes[i + 1];
    trechos.push({ a, b, alt: ((b - a) / 60) * (horaCheia(Math.floor(a / 60) * 60) ? ALTURA_HORA_CHEIA : ALTURA_HORA_VAZIA) });
  }
  const minBloco = alturaMinBloco();
  for (const x of items) {
    const meus = trechos.filter((t) => t.a >= x.s && t.b <= x.e);
    const soma = meus.reduce((n, t) => n + t.alt, 0);
    if (soma > 0 && soma < minBloco) meus.forEach((t) => (t.alt *= minBloco / soma));
  }
  let top = 0;
  for (const t of trechos) {
    t.top = top;
    top += t.alt;
  }
  const total = top;
  const y = (min) => {
    if (min >= end) return total;
    if (min <= start) return 0;
    const t = trechos.find((x) => min < x.b);
    return t.top + ((min - t.a) / (t.b - t.a)) * t.alt;
  };
  const hours = [];
  for (let h = start; h < end; h += 60) hours.push({ h, top: y(h), free: !horaCheia(h) });

  // Distribui em colunas os blocos que se sobrepõem.
  let cluster = [];
  let clusterEnd = -1;
  const flush = () => {
    const cols = Math.max(...cluster.map((x) => x.col)) + 1;
    cluster.forEach((x) => (x.cols = cols));
    cluster = [];
  };
  for (const it of items) {
    if (it.s >= clusterEnd && cluster.length) flush();
    const used = new Set(cluster.filter((x) => x.e > it.s).map((x) => x.col));
    let col = 0;
    while (used.has(col)) col++;
    it.col = col;
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.e);
  }
  if (cluster.length) flush();

  const blocks = items
    .map(({ t, s, e, sp, vinda, cortado, col, cols }) => {
      const cli = cliById(t.clienteId);
      const isNow = isToday && s <= now && now < e;
      const altura = y(e) - y(s);
      const short = altura < 60; // com a altura mínima, só acontece por arredondamento
      const late = isLate(t);
      const sub = [vinda ? `começou ${U.relativo(t.data).toLowerCase()}` : '', late ? 'Atrasada' : '', t.naoFeito ? 'Não feito' : ''].filter(Boolean).join(' · ');
      const quando = vinda ? `${U.fromMin(s)}–${sp.aberto ? 'agora' : minTxt(e)}` : cortado ? `${minTxt(s)}–${minTxt(e)}` : spanTxt(sp);
      return `<div class="block${t.concluido ? ' done' : ''}${t.naoFeito ? ' nf' : ''}${isNow ? ' is-now' : ''}${short ? ' short' : ''}${late ? ' late' : ''}${isRunning(t) ? ' running' : ''}${cols > 1 ? ' narrow' : ''}${cols > 1 && altura < 104 ? ' baixo' : ''}"
        style="--c:${colorOf(t)};top:${y(s)}px;height:${altura}px;left:calc(${col} / ${cols} * 100%);width:calc(100% / ${cols})">
        <button type="button" class="check b-check" role="checkbox" aria-checked="${!!t.concluido}" aria-label="Concluir ${esc(t.titulo)}"
          data-action="toggle" data-id="${t.id}" data-date="${t.data}">${icon('check')}</button>
        <div class="b-text" data-action="open-task" data-id="${t.id}" data-date="${t.data}" title="Abrir cronômetro e notas">
          <span class="block-time">${quando}</span>
          <span class="block-title">${nomeHTML(t)}</span>
          ${sub ? `<span class="block-sub">${esc(sub)}</span>` : ''}
        </div>
        ${blockTools(t, { compact: short || cols > 1 })}
      </div>`;
    })
    .join('');

  const hourLines = hours
    .map(({ h, top: tp, free }) => `<div class="hour${free ? ' free' : ''}" style="top:${tp}px"><span>${U.fromMin(h)}</span></div>`)
    .join('') + `<div class="hour" style="top:${total}px"><span>${U.fromMin(end)}</span></div>`;
  const nowLine =
    isToday && now >= start && now <= end
      ? `<div class="now-line" style="top:${y(now)}px"><span>${U.fromMin(now)}</span></div>`
      : '';
  const tempo = sumReal(v, partilha()); // tarefa conjunta conta uma vez
  const perdido = sumDesperdicio(v);
  const resumo = [...vindas.map(({ t }) => ({ t, vinda: true })), ...v.map((t) => ({ t }))].sort((a, b) => {
    const x = spanOf(a.t, true);
    const z = spanOf(b.t, true);
    const sa = x ? x.s - (a.vinda ? 99_999 : 0) : 99_999;
    const sb = z ? z.s - (b.vinda ? 99_999 : 0) : 99_999;
    return sa - sb || (a.t.titulo || '').localeCompare(b.t.titulo || '', 'pt-BR');
  });
  const pend = v.filter((t) => !fechada(t)).length;

  return `${head}
  <div class="progress-line"><span class="bar"><i style="width:${p.pct}%"></i></span>
    <span>${p.done} de ${p.total} concluídas${p.nao ? ` · <span class="nf-txt">${p.nao} não feita${p.nao > 1 ? 's' : ''}</span>` : ''}${tempo >= 60 ? ` · ${icon('cronometro')}${U.fmtDur(tempo)}` : ''}</span></div>
  ${perdido >= 60 ? `<p class="nf-aviso">${icon('x')}<span>Tempo desperdiçado ${isToday ? 'hoje' : 'neste dia'}: <strong>${U.fmtDur(perdido)}</strong> · ${p.nao} tarefa${p.nao > 1 ? 's' : ''} não feita${p.nao > 1 ? 's' : ''}. Entra nos <a href="#/relatorios">relatórios</a>.</span></p>` : ''}
  <div class="agenda-wrap">
    <div class="card timeline-card">
      ${
        items.length
          ? `<div class="timeline" style="height:${total}px">${hourLines}<div class="blocks">${blocks}</div>${nowLine}</div>`
          : '<p class="muted">Nenhuma tarefa com horário neste dia.</p>'
      }
    </div>
    <aside class="card untimed resumo">
      <h2 class="card-title">${icon('hoje')}Resumo do dia <span class="count">${resumo.length}</span></h2>
      <p class="rs-tot"><span class="ok">${icon('check')}${p.done} feita${p.done === 1 ? '' : 's'}</span>${p.nao ? `<span class="nf">${icon('x')}${p.nao} não feita${p.nao === 1 ? '' : 's'}</span>` : ''}${pend ? `<span>${pend} pendente${pend === 1 ? '' : 's'}</span>` : ''}${tempo >= 60 ? `<span>${icon('cronometro')}${U.fmtDur(tempo)}</span>` : ''}</p>
      <ul class="rs-list">${resumo.map(resumoRow).join('')}</ul>
      ${v.some((t) => !naAgenda.has(t)) ? '<p class="muted sm">Sem horário: toque no ▶ ou no ✓ e diga a hora para ela entrar na agenda.</p>' : ''}
    </aside>
  </div>`;
}

function viewCalendario() {
  const first = `${S.calMonth}-01`;
  const start = U.addDays(first, -U.weekdayOf(first));
  const end = U.addDays(start, 41);
  const ok = ensureRange(start, end);
  const today = U.todayStr();

  let cells = '';
  // Resumo do mês (só os dias que já chegaram): quanto foi feito e quantos dias fecharam completos.
  const m = { done: 0, tot: 0, full: 0, dias: 0 };
  for (let i = 0, d = start; i < 42; i++, d = U.addDays(d, 1)) {
    const inMonth = d.slice(0, 7) === S.calMonth;
    const p = ok ? progress(statsTasks(d)) : null;
    if (inMonth && d <= today && p && p.total) {
      m.done += p.done;
      m.tot += p.total;
      m.dias++;
      if (p.done === p.total) m.full++;
    }
    const fer = FER.doDia(d, S.profile.feriados).map(FER.rotulo);
    const cls = [
      'cal-cell',
      fer.length ? 'fer' : '',
      inMonth ? '' : 'out',
      d === today ? 'today' : '',
      d === S.calSel ? 'sel' : '',
      p && p.total && p.done === p.total ? 'full' : '',
      p && p.total && p.done + p.nao === p.total ? 'marcado' : '',
      d < today ? 'past' : '',
    ].join(' ');
    cells += `<button type="button" class="${cls}" data-action="cal-pick" data-date="${d}"${fer.length ? ` title="${esc(fer.join(' · '))}"` : ''}
      aria-label="${esc(U.fmtDiaLongo(d))}${fer.length ? `, ${esc(fer.join(', '))}` : ''}${p && p.total ? `, ${p.done} de ${p.total} concluídas${p.nao ? `, ${p.nao} não feitas` : ''}` : ''}">
      ${fer.length ? '<span class="cal-fer" aria-hidden="true">✱</span>' : ''}<span class="cal-num">${Number(d.slice(8))}</span>
      ${p && p.total ? `<span class="cal-meter"><i class="ok" style="width:${(p.done * 100) / p.total}%"></i><i class="nf" style="width:${(p.nao * 100) / p.total}%"></i></span><span class="cal-count">${p.done}/${p.total}</span>` : ''}
    </button>`;
  }

  const tasks = dayTasks(S.calSel);
  let panel = loading();
  if (tasks) {
    const v = visible(tasks).sort((a, b) => (spanOf(a, true)?.s ?? 99_999) - (spanOf(b, true)?.s ?? 99_999) || U.byHorarioTitulo(a, b));
    const removed = tasks.filter((t) => t.removido);
    const pp = progress(tasks);
    const tt = sumReal(v, partilha());
    panel = `
      ${v.length ? `<p class="rs-tot"><span class="ok">${icon('check')}${pp.done} de ${pp.total} feita${pp.done === 1 ? '' : 's'}</span>${pp.nao ? `<span class="nf">${icon('x')}${pp.nao} não feita${pp.nao === 1 ? '' : 's'}</span>` : ''}${tt >= 60 ? `<span>${icon('cronometro')}${U.fmtDur(tt)}</span>` : ''}</p>` : ''}
      ${v.length ? `<ul class="tasks">${v.map((t) => taskRow(t, { showCat: true })).join('')}</ul>` : '<p class="muted day-empty">Nenhuma tarefa neste dia.</p>'}
      ${
        removed.length
          ? `<details class="removed"><summary>${removed.length} tarefa${removed.length > 1 ? 's' : ''} removida${removed.length > 1 ? 's' : ''} deste dia</summary>
             <ul>${removed
               .map(
                 (t) => `<li><span>${esc(t.titulo)}</span>
                 <button type="button" class="btn ghost sm" data-action="restore" data-id="${t.id}" data-date="${t.data}">${icon('undo')}Restaurar</button></li>`,
               )
               .join('')}</ul></details>`
          : ''
      }`;
  }

  return `
  <header class="page-head">
    <div class="daynav">
      <button type="button" class="icon-btn" data-action="cal-shift" data-n="-1" aria-label="Mês anterior">${icon('left')}</button>
      <div class="daynav-title"><span class="eyebrow">Calendário · ${agoraHTML()}</span><h1>${esc(U.fmtMes(S.calMonth))}</h1></div>
      <button type="button" class="icon-btn" data-action="cal-shift" data-n="1" aria-label="Próximo mês">${icon('right')}</button>
      ${S.calMonth !== today.slice(0, 7) || S.calSel !== today ? '<button type="button" class="btn ghost sm" data-action="cal-today">Hoje</button>' : ''}
    </div>
  </header>
  <div class="cal-layout">
    <div class="cal-col">
    <section class="card cal">
      <div class="cal-week">${[0, 1, 2, 3, 4, 5, 6].map((d) => `<span>${U.DIAS_CURTO[d]}</span>`).join('')}</div>
      <div class="cal-grid">${cells}</div>
    </section>
    ${
      m.tot
        ? `<div class="cli-stats cal-stats">
        <span><strong>${Math.round((m.done * 100) / m.tot)}%</strong>feito no mês</span>
        <span><strong>${m.full}<small> de ${m.dias}</small></strong>dia${m.full === 1 ? '' : 's'} completo${m.full === 1 ? '' : 's'}</span>
        <span><strong>${m.done}</strong>tarefa${m.done === 1 ? '' : 's'} feita${m.done === 1 ? '' : 's'}</span>
      </div>`
        : ''
    }
    </div>
    <section class="card day-panel" id="day-panel">
      <header class="panel-head">
        <div><p class="eyebrow">${esc(U.relativo(S.calSel))}</p><h2>${esc(U.fmtDiaLongo(S.calSel))}</h2></div>
      </header>
      ${FER.doDia(S.calSel, S.profile.feriados)
        .map((f) => `<p class="fer-chip"><b aria-hidden="true">✱</b>${esc(FER.rotulo(f))}</p>`)
        .join('')}
      <div class="day-acts">
        <button type="button" class="btn soft sm" data-action="dia-abrir" data-date="${S.calSel}" title="Abrir a agenda do dia (ou dois cliques no dia)">${icon('horarios')}<span>Abrir o dia</span></button>
        <button type="button" class="btn soft sm" data-action="new-daily" data-date="${S.calSel}">${icon('plus')}<span>Tarefa</span></button>
        ${
          S.calSel === today
            ? runningTasks().length
              ? pararTopo(runningTasks(), 'sm')
              : `<button type="button" class="btn primary sm" data-action="start-pick">${icon('play')}<span>Iniciar</span></button>`
            : ''
        }
      </div>
      ${panel}
      <p class="muted sm">O que mudar aqui vale só para este dia.</p>
    </section>
  </div>`;
}

// Rotina: os 7 dias em cima (abre no dia de hoje) e a lista do dia na ordem do relógio.
const ROT_TODO = ['Todo domingo', 'Toda segunda', 'Toda terça', 'Toda quarta', 'Toda quinta', 'Toda sexta', 'Todo sábado'];
function viewRotina() {
  const sel = S.rotinaDia;
  const hojeD = U.weekdayOf(U.todayStr());
  const porDia = typeof sel === 'number';
  const semanais = S.recurring.filter((r) => !isMensal(r) && !isCiclo(r));
  const mensais = S.recurring.filter(isMensal);
  const ciclos = S.recurring.filter(isCiclo);
  const doDia = (d) => semanais.filter((r) => (r.diasDaSemana || []).includes(d));
  const list = (sel === 'all' ? [...S.recurring] : sel === 'mes' ? mensais : sel === 'ciclo' ? ciclos : doDia(sel)).sort(
    (a, b) => (isMensal(a) && isMensal(b) ? a.diaDoMes - b.diaDoMes : 0) || U.byHorarioTitulo(a, b),
  );
  const groups = [...S.categories, { id: '_sem', nome: 'Sem categoria', cor: '#94a3b8' }];
  const keyOf = (r) => (catById(r.categoriaId) ? r.categoriaId : '_sem');
  const minDe = (rs) => rs.reduce((a, r) => a + (r.fimAberto ? 0 : Number(r.duracao) || 0), 0);
  const durTxt = (min) => (min >= 60 ? `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, '0') : ''}` : `${min} min`);

  const linha = (r) => {
    const cat = catById(r.categoriaId);
    const sub = [porDia ? cat?.nome : '', cliById(r.clienteId)?.nome, itemOf(r)?.nome].filter(Boolean).map(esc).join(' · ');
    const dur = r.fimAberto ? 'sem fim' : Number(r.duracao) ? durTxt(Number(r.duracao)) : '';
    return `<li class="rt-row" style="--c:${cat?.cor || '#94a3b8'}">
      <button type="button" class="rt-main" data-action="edit-rec" data-id="${r.id}">
        <span class="rt-h">${r.horario ? `<strong>${esc(r.horario)}</strong>${dur ? `<small>${dur}</small>` : ''}` : '<small>sem hora</small>'}</span>
        <span class="rt-b"><strong>${esc(r.titulo)}</strong>${sub ? `<small>${sub}</small>` : ''}${
          porDia ? '' : `<span class="rt-q">${quandoHTML(r)}</span>`
        }</span>
      </button>
    </li>`;
  };
  const dia = (d) =>
    `<button type="button" class="rt-d${sel === d ? ' on' : ''}${d === hojeD ? ' hoje' : ''}" data-action="rotina-dia" data-d="${d}" aria-pressed="${sel === d}" title="${ROT_TODO[d]}">
      <small>${U.DIAS_CURTO[d]}</small><strong>${doDia(d).length}</strong></button>`;
  const pill = (d, txt, n) =>
    `<button type="button" class="rt-pill${sel === d ? ' on' : ''}" data-action="rotina-dia" data-d="${d}" aria-pressed="${sel === d}">${txt}${n === '' ? '' : `<span>${n}</span>`}</button>`;

  let corpo;
  if (sel === 'agenda') {
    corpo = rotinaAgenda();
  } else if (!list.length) {
    corpo = emptyState(
      sel === 'all' ? 'Sua rotina está vazia' : sel === 'mes' ? 'Nenhuma tarefa mensal' : sel === 'ciclo' ? 'Nenhuma escala' : `Nada fixo ${ROT_TODO[sel].toLowerCase()}`,
      sel === 'ciclo' ? 'Escala é o que repete a cada tantos dias, como o trabalho 12x36 (dia sim, dia não).' : 'Crie tarefas que se repetem, como “Oração da manhã” todos os dias ou “Relatório” às sextas.',
    );
  } else if (porDia) {
    const min = minDe(list);
    corpo = `<section class="card rt-card">
      <header class="rt-head"><h2>${ROT_TODO[sel]}${sel === hojeD ? '<em>hoje</em>' : ''}</h2><span>${list.length} tarefa${list.length > 1 ? 's' : ''}${min ? ` · ${durTxt(min)}` : ''}</span></header>
      <ul class="rt-list">${list.map(linha).join('')}</ul>
    </section>`;
  } else {
    corpo = groups
      .map((cat) => {
        const rs = list.filter((r) => keyOf(r) === cat.id);
        if (!rs.length) return '';
        return `<section class="card rt-card" style="--c:${cat.cor}">
          <header class="rt-head"><h2><i class="dot"></i>${esc(cat.nome)}</h2><span>${rs.length}</span></header>
          <ul class="rt-list">${rs.map(linha).join('')}</ul></section>`;
      })
      .join('');
  }

  return `
  <header class="page-head">
    <div><p class="eyebrow">Tarefas fixas · ${agoraHTML()}</p><h1>Rotina</h1></div>
    <button type="button" class="btn primary" data-action="new-rec">${icon('plus')}<span>Tarefa fixa</span></button>
  </header>
  <div class="rt-week" role="group" aria-label="Dia da semana">${U.ORDEM_SEMANA.map(dia).join('')}</div>
  <div class="rt-pills">${pill('all', 'Todas', S.recurring.length)}${pill('mes', 'Todo mês', mensais.length)}${pill('ciclo', 'Escala', ciclos.length)}${pill('agenda', `${icon('calendario')}Agenda`, '')}</div>
  ${corpo}
  ${sel === 'agenda' ? '' : '<p class="muted sm rt-dica">Para mudar só um dia específico, use o <a href="#/calendario">calendário</a>.</p>'}`;
}

// Rotina › Agenda (v57): o que vem do Google Agenda e como cada evento entra no app.
// O robô traz os eventos como tarefas (origem "google"). Aqui a pessoa diz, uma vez só, o nome, a categoria
// e a duração de cada evento; a regra fica no perfil (gcalRegras) e vale para todas as próximas vezes.
let gcalBusy = false;
function gcalCarrega() {
  if (gcalBusy) return;
  gcalBusy = true;
  const hoje = U.todayStr();
  const pronto = (f) => {
    S.gcalFut = { em: Date.now(), ...f };
    if (['rotina', 'ajustes'].includes(currentRoute()) && !modal.open) render();
  };
  Promise.all([db.range('dailyTasks', 'data', hoje, U.addDays(hoje, GCAL_DIAS)), db.get('agendaSync', 'estado').catch(() => null)])
    .then(([rows, est]) =>
      pronto({
        tarefas: rows.map(normTarefa).filter((t) => t.origem === 'google' && !t.removido && t.gcal && typeof t.gcal.k === 'string'),
        lida: Number(est?.em) || 0,
        erro: est?.erro && typeof est.erro === 'object' ? est.erro : {},
        conta: Number(est?.conta) || 0,
      }),
    )
    .catch((err) => {
      pronto({ tarefas: [], lida: 0, erro: {}, conta: 0 });
      toast(errMsg(err));
    })
    .finally(() => (gcalBusy = false));
}
// Lista para a tela: null enquanto carrega. Relê sozinha depois de 1 minuto.
function gcalFut() {
  if (!S.gcalFut || Date.now() - S.gcalFut.em > 60000) gcalCarrega();
  return S.gcalFut;
}
const haQuanto = (ms) => {
  const min = Math.max(0, Math.round((Date.now() - ms) / 60000));
  return min < 1 ? 'agora' : min < 60 ? `há ${min} min` : min < 1440 ? `há ${Math.round(min / 60)} h` : `há ${Math.round(min / 1440)} dia${min >= 2160 ? 's' : ''}`;
};
const gcalLidaTxt = (f) => (f.lida ? `Lida ${haQuanto(f.lida)}.` : 'Ainda não foi lida: a primeira vez leva alguns minutos.');
// Enquanto o robô não respondeu a um pedido: o aviso de "buscando" no lugar da hora da última leitura (v62).
const gcalBuscaTxt = () => `<span class="ga-busca"><i class="ga-gira"></i>Buscando… até ${gcalOutra() ? 15 : 5} min</span>`;
// Outra conta: a leitura parou (a pessoa tirou a permissão no Google ou ficou muito tempo sem agenda ligada).
const gcalParou = (f) => gcalOutra() && !!f && S.profile.gcal.length > 0 && !gcalBusca && !gcalViva(f.conta, 120);
const gcalParouTxt = () => `A leitura da agenda parou. <a class="ga-permitir" href="${GCAL_APP}" target="_blank" rel="noopener">Permitir de novo</a>`;
const gcalErros = (f) => S.profile.gcal.filter((a) => f.erro[a.id]).map((a) => a.nome || 'Agenda');

function rotinaAgenda() {
  if (!S.profile.gcal.length) {
    return `<section class="card ga-vazio">
      <span class="ga-vazio-ic">${icon('calendario')}</span>
      <h2>Nenhuma agenda ligada</h2>
      <p class="muted">Ligue o Google Agenda e os compromissos viram tarefas do dia.</p>
      <button type="button" class="btn primary" data-action="aj-aba" data-aba="dia">Ligar agenda</button>
    </section>`;
  }
  const f = gcalFut();
  if (!f) return loading();
  const grupos = new Map();
  for (const t of [...f.tarefas].sort((a, b) => a.data.localeCompare(b.data) || U.byHorarioTitulo(a, b))) {
    const g = grupos.get(t.gcal.k) || { k: t.gcal.k, nome: String(t.gcal.t || t.titulo), n: 0, prox: t };
    g.n++;
    grupos.set(g.k, g);
  }
  const regras = new Map(S.profile.gcalRegras.map((r) => [r.k, r]));
  for (const r of S.profile.gcalRegras) if (!grupos.has(r.k)) grupos.set(r.k, { k: r.k, nome: r.n || r.k, n: 0, prox: null });
  const todos = [...grupos.values()];
  const linha = (g) => {
    const r = regras.get(g.k);
    const cat = catById(r?.cat);
    const nome = r?.titulo || g.nome;
    const sub = [r?.titulo && gcalChave(r.titulo) !== g.k ? `Na agenda: ${g.nome}` : '', cat?.nome, r?.dur ? durLabel(r.dur) : '', r?.sobre ? 'Sobrescreve' : '', g.n > 1 ? `${g.n} vezes` : ''].filter(Boolean).map(esc).join(' · ');
    return `<li class="rt-row${r?.off ? ' off' : ''}" style="--c:${cat?.cor || '#94a3b8'}">
      <button type="button" class="rt-main" data-action="gcal-regra" data-k="${esc(g.k)}">
        <span class="rt-h">${g.prox ? `<strong>${g.prox.data.slice(8)}/${g.prox.data.slice(5, 7)}</strong><small>${g.prox.horario ? esc(g.prox.horario) : 'dia todo'}</small>` : '<small>sem data</small>'}</span>
        <span class="rt-b"><strong>${esc(nome)}</strong>${sub ? `<small>${sub}</small>` : ''}</span>
      </button>
    </li>`;
  };
  const bloco = (tit, lista, cor) =>
    lista.length
      ? `<section class="card rt-card" style="--c:${cor}">
          <header class="rt-head"><h2><i class="dot"></i>${tit}</h2><span>${lista.length}</span></header>
          <ul class="rt-list ga-list">${lista.map(linha).join('')}</ul></section>`
      : '';
  const novos = todos.filter((g) => !regras.has(g.k));
  const marcados = todos.filter((g) => regras.has(g.k) && !regras.get(g.k).off);
  const fora = todos.filter((g) => regras.get(g.k)?.off);
  const erros = gcalErros(f);
  return `<div class="ga-topo">
      <p class="muted sm">${gcalBusca ? gcalBuscaTxt() : gcalLidaTxt(f)}</p>
      <button type="button" class="btn ghost sm" data-action="gcal-pedir"${gcalBusca ? ' disabled' : ''}>Buscar agora</button>
    </div>
    ${gcalParou(f) ? `<p class="ga-erro">${gcalParouTxt()}</p>` : ''}
    ${erros.length ? `<p class="ga-erro">Não consegui ler: ${erros.map(esc).join(', ')}. Confira em <a href="#/ajustes" data-action="aj-aba" data-aba="dia">Ajustes</a>.</p>` : ''}
    ${
      todos.length
        ? `${novos.length ? '<p class="muted sm ga-dica">Toque num evento para dar nome, categoria e duração. Vale para as próximas vezes.</p>' : ''}
          ${bloco('Sem marcação', novos, '#94a3b8')}${bloco('Marcados', marcados, 'var(--accent)')}${bloco('Não vêm para o app', fora, '#94a3b8')}`
        : emptyState('Nada vindo da agenda', `Os compromissos dos próximos ${GCAL_DIAS} dias aparecem aqui.`)
    }`;
}
function openGcalRegra(k) {
  const r = S.profile.gcalRegras.find((x) => x.k === k);
  const nome = r?.n || S.gcalFut?.tarefas.find((t) => t.gcal.k === k)?.gcal.t || k;
  openModal(`<form class="modal-body" data-form="gcal-regra" data-k="${esc(k)}">
    ${modalHead('Evento da agenda')}
    <p class="ga-orig">${icon('calendario')}<span>Na agenda: <strong>${esc(nome)}</strong></span></p>
    <label class="field"><span>Nome no app</span><input name="titulo" maxlength="120" value="${esc(r?.titulo || '')}" placeholder="${esc(nome)}"></label>
    <label class="field"><span>Categoria</span>
      <select name="cat"><option value="">Sem categoria</option>${ativas().map((c) => `<option value="${c.id}" ${c.id === r?.cat ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
    <div class="row2">
      <label class="field"><span>Duração</span>
        <select name="dur"><option value="">Igual à do evento</option>${[...new Set([...DURACOES, ...(r?.dur ? [r.dur] : [])])].sort((a, b) => a - b).map((d) => `<option value="${d}" ${d === r?.dur ? 'selected' : ''}>${durLabel(d)}</option>`).join('')}</select></label>
      <label class="field"><span>Aviso</span>
        <select name="aviso"><option value="">Padrão do app</option><option value="off" ${r?.aviso === false ? 'selected' : ''}>Sem aviso</option>${AVISOS.map(([m, l]) => `<option value="${m}" ${r?.aviso === true && m === r.antes ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    ${gcalSobreField(!!r?.sobre)}
    <label class="switch-row"><input type="checkbox" name="off" ${r?.off ? 'checked' : ''}><span class="switch" aria-hidden="true"></span><span>Não trazer para o app</span></label>
    ${modalFoot('', '')}
  </form>`);
}
// O que o evento faz quando cai no horário de outra tarefa (na janela do evento e na tarefa que veio da agenda).
const gcalSobreField = (sobre) => `<label class="field"><span>Tarefa no mesmo horário</span>
  <select name="sobre"><option value="">Manter as duas</option><option value="1" ${sobre ? 'selected' : ''}>Sobrescrever</option></select></label>`;
// Guarda a regra de um evento (tudo em branco = sem regra), pede a leitura ao robô e já acerta as próximas tarefas
// desse evento em que a pessoa ainda não mexeu. `menos`: a tarefa que acabou de ser salva no formulário.
// Devolve null se não coube, ou { vazia }.
async function gcalGuardaRegra(regra, menos = '') {
  const k = regra.k;
  const resto = S.profile.gcalRegras.filter((r) => r.k !== k);
  const vazia = !regra.titulo && !regra.cat && !regra.dur && !regra.off && !regra.sobre && regra.aviso == null;
  if (!vazia && resto.length >= 300) {
    toast('Chegou ao limite de 300 eventos marcados.');
    return null;
  }
  S.profile.gcalRegras = gcalRegrasLimpa(vazia ? resto : [...resto, regra]);
  const r = S.profile.gcalRegras.find((x) => x.k === k) || { titulo: '', cat: null, dur: null, off: false, aviso: null, antes: null };
  gcalPede({ gcalRegras: S.profile.gcalRegras });
  // As próximas tarefas desse evento mudam já; o robô repete o mesmo na leitura seguinte.
  const fut = (await gcalIntocadas((t) => t.gcal.k === k)).filter((t) => t.id !== menos);
  if (fut.length) {
    await db.batch(
      fut.map((t) =>
        r.off
          ? { type: 'delete', col: 'dailyTasks', id: t.id }
          : { type: 'update', col: 'dailyTasks', id: t.id, data: { titulo: r.titulo || String(t.gcal.t || t.titulo), categoriaId: r.cat, ...(r.dur ? { duracao: r.dur } : {}), aviso: r.aviso, avisoAntes: r.antes } },
      ),
    );
  }
  gcalRele(fut);
  return { vazia };
}
// Tarefa da agenda editada no formulário (v60): o que mudou vira a regra do evento. Devolve a regra nova ou null.
// `era`: como a tarefa estava; `comHora`: o formulário mostrava o planejado (duração e aviso só contam aí).
function gcalRegraMudada(t, era, patch, comHora, sobre) {
  const k = gcalChave(t.gcal.k);
  if (!k) return null;
  const r0 = S.profile.gcalRegras.find((r) => r.k === k);
  const r = { k, n: r0?.n || String(t.gcal.t || era.titulo), titulo: r0?.titulo || '', cat: r0?.cat || null, dur: r0?.dur || null, off: false, sobre: !!r0?.sobre, aviso: r0?.aviso ?? null, antes: r0?.antes ?? null };
  let mudou = false;
  if (patch.titulo !== era.titulo) {
    r.titulo = gcalChave(patch.titulo) === k ? '' : patch.titulo;
    mudou = true;
  }
  if ((patch.categoriaId || null) !== era.categoriaId) {
    r.cat = patch.categoriaId || null;
    mudou = true;
  }
  if (comHora && patch.horario) {
    if (patch.duracao >= 5 && patch.duracao <= 1440 && patch.duracao !== era.duracao && patch.horario === era.horario) {
      r.dur = patch.duracao;
      mudou = true;
    }
    if (patch.aviso !== era.aviso || (patch.aviso && patch.avisoAntes !== era.avisoAntes)) {
      r.aviso = patch.aviso;
      r.antes = patch.aviso ? patch.avisoAntes : null;
      mudou = true;
    }
  }
  if (sobre != null && sobre !== r.sobre) {
    r.sobre = sobre;
    mudou = true;
  }
  return mudou ? r : null;
}
// Pede ao robô uma leitura nova das agendas (ele passa a cada poucos minutos).
function gcalPede(extra = {}) {
  S.profile.gcalPedir = Date.now();
  persist(db.setProfile({ ...extra, gcalPedir: S.profile.gcalPedir }));
  gcalEspera();
}
// Depois de um pedido ao robô: olha o estado da leitura (1 leitura do banco a cada 20 s, por até 8 min) e,
// quando a agenda foi lida, mostra o que chegou sem a pessoa precisar tocar em nada.
// Enquanto espera, `gcalBusca` guarda a hora do pedido: a tela mostra "Buscando…" e, no fim, sai um aviso (v62).
let gcalTimer = 0;
let gcalBusca = 0;
function gcalEspera() {
  clearInterval(gcalTimer);
  const pedido = S.profile.gcalPedir;
  gcalBusca = S.profile.gcal.length ? pedido : 0; // sem agenda ligada não há o que esperar
  if (!gcalBusca) return;
  let n = 0;
  const outra = gcalOutra(); // lida a cada 15 min: olha 1 vez por minuto, por até 17 min
  const fim = (msg) => {
    clearInterval(gcalTimer);
    if (gcalBusca !== pedido) return false;
    gcalBusca = 0;
    if (msg) toast(msg);
    return true;
  };
  gcalTimer = setInterval(async () => {
    if (!S.user || S.profile.gcalPedir !== pedido) return fim('');
    if (document.hidden) return;
    if (++n > (outra ? 17 : 24)) return fim('A agenda ainda não respondeu. Tente de novo daqui a pouco.') && !modal.open && render();
    const est = await db.get('agendaSync', 'estado').catch(() => null);
    if (!(Number(est?.em) > pedido - 5000) || S.profile.gcalPedir !== pedido) return;
    if (!fim('Agenda atualizada.')) return;
    S.gcalFut = null;
    if (modal.open) recarregarDias = true;
    else recarregaDias();
  }, outra ? 60000 : 20000);
}
// As tarefas da agenda daqui para a frente em que a pessoa ainda não mexeu: só essas uma regra muda ou tira.
async function gcalIntocadas(filtro) {
  const rows = await db.range('dailyTasks', 'data', U.todayStr(), '9999-12-31');
  return rows.map(normTarefa).filter((t) => t.origem === 'google' && t.gcal && !t.removido && !temRegistro(t) && filtro(t));
}
// Depois de mudar tarefas direto no banco: os dias mexidos são lidos de novo.
function gcalRele(tarefas) {
  for (const t of tarefas) {
    S.ensured.delete(t.data);
    delete S.days[t.data];
  }
  S.ranges.clear();
  S.gcalFut = null;
}
function gcalCard() {
  const ags = S.profile.gcal;
  const f = ags.length ? gcalFut() : null;
  return `<section class="card">
    <h2 class="card-title">${icon('calendario')}Google Agenda</h2>
    ${
      ags.length
        ? `<ul class="fer-list">${ags
            .map(
              (a, i) => `<li><button type="button" class="fer-row" data-action="gcal-edit" data-i="${i}" title="Mudar">
            <span class="fer-n">${esc(a.nome || 'Agenda')}</span><small>${f?.erro[a.id] ? 'não consegui ler' : ''}</small></button></li>`,
            )
            .join('')}</ul>`
        : '<p class="muted sm ga-intro">Os compromissos das suas agendas viram tarefas do dia.</p>'
    }
    <div class="ga-btns">
      <button type="button" class="btn soft" data-action="gcal-nova">${icon('plus')}Agenda</button>
      ${ags.length ? '<button type="button" class="btn ghost" data-action="rotina-agenda">Ver o que vem</button>' : ''}
    </div>
    ${ags.length && (gcalBusca || f) ? `<p class="hint">${gcalBusca ? gcalBuscaTxt() : gcalParou(f) ? gcalParouTxt() : gcalLidaTxt(f)}</p>` : ''}
  </section>`;
}
function openGcal(i) {
  const a = S.profile.gcal[i];
  if (!a) return;
  openModal(`<form class="modal-body" data-form="gcal" data-i="${i}">
    ${modalHead('Agenda')}
    <label class="field"><span>Nome</span><input name="nome" maxlength="40" required placeholder="Ex.: Família" value="${esc(a.nome || '')}"></label>
    <p class="hint">Para trocar a agenda, exclua e ligue de novo.</p>
    ${modalFoot('gcal-del', i)}
  </form>`);
}
// Ligar agenda (v61): a pessoa escolhe na lista das agendas dela, que o robô deixa pronta. Sem a lista (primeira vez),
// vale o e-mail do Google, que é o ID da agenda principal.
let gcalAbrindo = false;
let gcalVolta = 0; // a pessoa foi ao Google permitir: na volta, abre a lista de agendas (2) ou só atualiza a tela (1)
async function openGcalNova() {
  if (gcalAbrindo) return;
  gcalAbrindo = true;
  const est = await db.get('agendaSync', 'estado').catch(() => null);
  gcalAbrindo = false;
  // Outra conta: antes de escolher a agenda, a pessoa permite a leitura no Google (uma vez só).
  if (gcalOutra() && !gcalViva(est?.conta, 40)) {
    return openModal(`<div class="modal-body ga-perm">
      ${modalHead('Ligar agenda')}
      <p class="muted">O Google vai pedir a sua permissão para ler a agenda. Entre com a mesma conta deste app.</p>
      <a class="btn primary ga-permitir" href="${GCAL_APP}" target="_blank" rel="noopener">Permitir no Google</a>
      <p class="hint">Se o Google avisar que não verificou o app, toque em “Avançado” e continue.</p>
    </div>`);
  }
  const ligadas = new Set(S.profile.gcal.map((a) => gcalCal(a.url).toLowerCase()));
  const todas = gcalListaLimpa(est?.lista);
  const lista = todas.filter((a) => !ligadas.has(a.c.toLowerCase()));
  if (todas.length && !lista.length) return toast('Todas as suas agendas já estão ligadas.');
  if (gcalOutra() && !lista.length) return toast('Não achei agendas nessa conta do Google.');
  const email = gcalCal(String(S.user?.email || '').toLowerCase());
  openModal(`<form class="modal-body" data-form="gcal" data-i="">
    ${modalHead('Ligar agenda')}
    ${
      lista.length
        ? `<label class="field"><span>Agenda</span>
          <select name="cal" required>${lista.map((a) => `<option value="${esc(a.c)}">${esc(a.n)}</option>`).join('')}</select></label>`
        : `<label class="field"><span>Agenda (e-mail do Google ou ID)</span>
          <input name="cal" required autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="400" value="${esc(ligadas.has(email) ? '' : email)}"></label>`
    }
    <label class="field"><span>Nome no app</span><input name="nome" maxlength="40" placeholder="${lista.length ? 'Igual ao da agenda' : 'Ex.: Família'}"></label>
    ${modalFoot('', '')}
  </form>`);
}

// Cor e iniciais de cada cliente, para diferenciar um do outro (saem do nome: sempre as mesmas).
const CLI_CORES = ['#8b5cf6', '#0ea5e9', '#14b8a6', '#22c55e', '#eab308', '#f97316', '#ef4444', '#ec4899', '#6366f1', '#06b6d4'];
const cliCor = (c) => {
  let h = 0;
  for (const ch of String(c?.nome || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return CLI_CORES[h % CLI_CORES.length];
};
const iniciaisDe = (nome) => {
  const p = String(nome || '').trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] || '?') + (p.length > 1 ? p[p.length - 1][0] : p[0]?.[1] || '')).toUpperCase();
};
const cliAvatar = (c, cls = '') => `<span class="cli-av${cls ? ` ${cls}` : ''}" style="--c:${cliCor(c)}" aria-hidden="true">${esc(iniciaisDe(c.nome))}</span>`;

// Clientes em três prateleiras: Ativos (cartão completo, com o dia), Só financeiro e Finalizados (linhas simples).
function viewClientes() {
  const todayTasks = visible(dayTasks(U.todayStr()) || []);
  const rodando = new Set(runningTasks().map((t) => t.clienteId));
  const cs = [...S.clients].sort(U.byNome);
  const grupos = {
    ativos: cs.filter((c) => isAtivo(c) && !c.soFinanceiro),
    fin: cs.filter((c) => isAtivo(c) && c.soFinanceiro),
    off: cs.filter((c) => !isAtivo(c)),
  };
  const ABAS = [
    ['ativos', 'Ativos'],
    ['fin', 'Só financeiro'],
    ['off', 'Finalizados'],
  ];
  const aba = grupos[S.cliAba] ? S.cliAba : 'ativos';

  const card = (cli) => {
    const recs = S.recurring.filter((r) => r.clienteId === cli.id).sort(U.byHorarioTitulo);
    const tt = todayTasks.filter((t) => t.clienteId === cli.id);
    const sec = sumTime(tt);
    const servs = servicosOf(cli);
    const pend = tt.filter((t) => !fechada(t)).length;
    const on = rodando.has(cli.id);
    const status = on ? 'Rodando agora' : pend ? `${pend} pendente${pend > 1 ? 's' : ''} hoje` : tt.length ? 'Tudo feito hoje' : 'Nada para hoje';
    const tom = on ? 'run' : pend ? 'pend' : tt.length ? 'ok' : '';
    return `<article class="card cl-card${on ? ' run' : ''}" style="--c:${cliCor(cli)}">
      <header class="cli-top">
        ${cliAvatar(cli)}
        <div class="cli-id"><h3>${esc(cli.nome)}</h3>
          <p class="cli-st ${tom}"><i></i>${status}${sec >= 60 ? ` · ${U.fmtDur(sec)}` : ''}</p></div>
        <button type="button" class="icon-btn sm" data-action="edit-client" data-id="${cli.id}" aria-label="Editar cliente">${icon('edit')}</button>
      </header>
      ${cli.observacoes ? `<p class="obs">${esc(cli.observacoes)}</p>` : ''}
      ${
        servs.length || cli.pedeNome
          ? `<div class="serv-chips">${servs.map((s) => `<span class="chip">${esc(s)}</span>`).join('')}${cli.pedeNome ? '<span class="chip muted">Pede o nome</span>' : ''}</div>`
          : ''
      }
      ${
        recs.length
          ? `<details class="cli-fixas"><summary>${icon('rotina')}${recs.length} tarefa${recs.length > 1 ? 's' : ''} fixa${recs.length > 1 ? 's' : ''}</summary><ul class="mini">${recs
              .map(
                (r) => `<li><button type="button" data-action="edit-rec" data-id="${r.id}">
                <span>${esc(r.titulo)}${r.horario ? ` <small>${esc(r.horario)}</small>` : ''}</span>${quandoHTML(r, 'muted sm')}</button></li>`,
              )
              .join('')}</ul></details>`
          : ''
      }
      <footer class="cli-acts">
        <button type="button" class="btn primary sm" data-action="start-pick" data-cli="${cli.id}">${icon('play')}Iniciar</button>
        <button type="button" class="btn ghost sm" data-action="new-daily" data-date="${U.todayStr()}" data-cat="${workCatId() || ''}" data-cli="${cli.id}">${icon('plus')}Tarefa</button>
        <button type="button" class="btn ghost sm" data-action="client-history" data-id="${cli.id}">${icon('nota')}Histórico</button>
      </footer>
    </article>`;
  };
  const linha = (cli) => `<li class="cli-row${isAtivo(cli) ? '' : ' off'}">
      ${cliAvatar(cli, 'sm')}
      <button type="button" class="cli-row-main" data-action="edit-client" data-id="${cli.id}" title="Editar cliente">
        <strong>${esc(cli.nome)}</strong>${cli.observacoes ? `<small>${esc(cli.observacoes)}</small>` : ''}</button>
      <button type="button" class="icon-btn sm" data-action="client-history" data-id="${cli.id}" aria-label="Histórico" title="Histórico">${icon('nota')}</button>
    </li>`;

  const comHoje = grupos.ativos.filter((c) => todayTasks.some((t) => t.clienteId === c.id && !fechada(t))).length;
  const secHoje = sumTime(todayTasks.filter((t) => t.clienteId));
  const corpo = () => {
    const lista = grupos[aba];
    if (aba === 'ativos') {
      if (!lista.length) return '<p class="muted cli-vazio">Nenhum cliente ativo.</p>';
      return `<div class="cli-stats">
          <span><strong>${lista.length}</strong>ativo${lista.length > 1 ? 's' : ''}</span>
          <span><strong>${comHoje}</strong>com tarefa hoje</span>
          <span><strong>${secHoje >= 60 ? U.fmtDur(secHoje) : '0min'}</strong>trabalhado hoje</span>
        </div>
        <div class="client-grid">${lista.map(card).join('')}</div>`;
    }
    if (!lista.length) return `<p class="muted cli-vazio">${aba === 'fin' ? 'Nenhum cliente só financeiro.' : 'Nenhum cliente finalizado.'}</p>`;
    return `<section class="card cli-lista">
        <p class="hint">${aba === 'fin' ? 'Só entram nas Finanças: não aparecem no ▶ nem nas tarefas.' : 'Trabalhos encerrados. O histórico continua guardado.'}</p>
        <ul>${lista.map(linha).join('')}</ul>
      </section>`;
  };

  return `
  <header class="page-head">
    <div><p class="eyebrow">Trabalho · ${agoraHTML()}</p><h1>Clientes</h1></div>
    <button type="button" class="btn primary" data-action="new-client">${icon('plus')}<span>Cliente</span></button>
  </header>
  ${
    cs.length
      ? `<nav class="seg-tabs" aria-label="Tipo de cliente">${ABAS.map(
          ([id, l]) =>
            `<button type="button" class="seg-tab${aba === id ? ' on' : ''}" data-action="cli-aba" data-aba="${id}" aria-pressed="${aba === id}">${l}<span>${grupos[id].length}</span></button>`,
        ).join('')}</nav>
        ${corpo()}`
      : emptyState('Nenhum cliente ainda', 'Cadastre seus clientes e os serviços que você faz para cada um. Depois é só dar ▶ no Painel.')
  }`;
}

// Ícone da categoria: o escolhido no formulário ou, sem escolha, um palpite pelo nome.
const CAT_ICONES = [
  ['clientes', 'Trabalho'], ['formatura', 'Estudos'], ['livro', 'Leitura'], ['cruz', 'Religião'], ['maos', 'Ajuda'], ['coracao', 'Coração'],
  ['halter', 'Treino'], ['casa', 'Casa'], ['pessoas', 'Pessoas'], ['garfo', 'Comida'], ['carrinho', 'Compras'], ['carro', 'Carro'],
  ['aviao', 'Viagem'], ['financas', 'Dinheiro'], ['codigo', 'Código'], ['camera', 'Foto'], ['video', 'Vídeo'], ['paleta', 'Arte'],
  ['musica', 'Música'], ['jogo', 'Jogo'], ['pata', 'Pet'], ['planta', 'Planta'], ['sol', 'Sol'], ['lua', 'Sono'],
  ['lampada', 'Ideia'], ['globo', 'Mundo'], ['telefone', 'Celular'], ['estrela', 'Estrela'], ['sorriso', 'Pessoal'], ['bandeira', 'Meta'],
  ['presente', 'Presente'], ['alvo', 'Foco'], ['nota', 'Nota'], ['calendario', 'Agenda'], ['cronometro', 'Tempo'], ['sparkle', 'Brilho'],
];
const CAT_PALPITE = [
  [/trabalh|client|servic|freela|emprego/, 'clientes'],
  [/relig|igreja|deus|oracao|biblia|espirit/, 'cruz'],
  [/estud|curso|faculdade|escola|aula/, 'formatura'],
  [/leitura|livro/, 'livro'],
  [/saude|treino|academia|exercicio|esporte|corrida/, 'halter'],
  [/relacion|namor|amor|casal/, 'coracao'],
  [/famil|amig|pessoas/, 'pessoas'],
  [/casa|lar|domest|limpeza/, 'casa'],
  [/comida|cozinh|aliment|refeic/, 'garfo'],
  [/financ|dinheiro/, 'financas'],
  [/lazer|jogo|game|divers/, 'jogo'],
  [/music/, 'musica'],
  [/viag/, 'aviao'],
  [/sono|dormir|descans/, 'lua'],
  [/projeto|ideia/, 'lampada'],
  [/pessoal/, 'sorriso'],
];
const catIcone = (c) => {
  if (c && CAT_ICONES.some((x) => x[0] === c.icone)) return c.icone;
  const n = norm(c?.nome || '');
  return CAT_PALPITE.find(([re]) => re.test(n))?.[1] || 'categorias';
};

function viewCategorias() {
  const lista = ativas();
  const rows = lista
    .map((c, i) => {
      const nCli = S.clients.length;
      const nRec = S.recurring.filter((x) => x.categoriaId === c.id).length;
      return `<li class="cat-row" style="--c:${c.cor}">
        <span class="swatch ic">${icon(catIcone(c))}</span>
        <div class="cat-info"><strong>${esc(c.nome)}</strong>
          <small class="muted">${nRec} tarefa${nRec === 1 ? '' : 's'} fixa${nRec === 1 ? '' : 's'}${isWork(c.id) ? ` · ${nCli} cliente${nCli === 1 ? '' : 's'}` : ''}</small>
          ${itensOf(c).length ? `<span class="serv-chips cat-itens">${itensOf(c).map((i) => `<span class="chip">${esc(i.nome)}</span>`).join('')}</span>` : ''}</div>
        <div class="row-actions">
          <button type="button" class="icon-btn sm" data-action="cat-move" data-id="${c.id}" data-n="-1" aria-label="Mover para cima" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
          <button type="button" class="icon-btn sm" data-action="cat-move" data-id="${c.id}" data-n="1" aria-label="Mover para baixo" ${i === lista.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
          <button type="button" class="icon-btn sm" data-action="edit-cat" data-id="${c.id}" aria-label="Editar">${icon('edit')}</button>
        </div>
      </li>`;
    })
    .join('');
  return `
  <header class="page-head">
    <div><p class="eyebrow">Cadastros · ${agoraHTML()}</p><h1>Categorias</h1></div>
    <button type="button" class="btn primary" data-action="new-cat">${icon('plus')}<span>Categoria</span></button>
  </header>
  <p class="muted sm intro">A ordem daqui é a ordem da lista do dia.</p>
  ${rows ? `<ul class="card cat-list">${rows}</ul>` : emptyState('Nenhuma categoria', 'Crie categorias como Religião, Relacionamento, Trabalho e Saúde.')}
  ${catsExcluidasHTML()}`;
}

// Categorias excluídas: o histórico continua com elas; dá para trazer de volta.
function catsExcluidasHTML() {
  const exc = S.categories.filter((c) => c.arquivada);
  if (!exc.length) return '';
  return `<details class="card cat-excluidas">
    <summary>Excluídas (${exc.length})</summary>
    <p class="muted sm">O que já passou continua com elas. Daqui para frente não aparecem nas opções.</p>
    <ul class="cat-list">${exc
      .map(
        (c) => `<li class="cat-row" style="--c:${c.cor}"><span class="swatch"></span>
        <div class="cat-info"><strong>${esc(c.nome)}</strong>${c.arquivadaEm ? `<small class="muted">excluída em ${esc(`${c.arquivadaEm.slice(8, 10)}/${c.arquivadaEm.slice(5, 7)}/${c.arquivadaEm.slice(0, 4)}`)}</small>` : ''}</div>
        <div class="row-actions"><button type="button" class="btn ghost sm" data-action="cat-restaurar" data-id="${c.id}">Restaurar</button></div>
      </li>`,
      )
      .join('')}</ul>
  </details>`;
}

// Ajustes › Finanças: o que aparece no Resumo. Menos coisa marcada, tela mais limpa (nada é apagado).
const FIN_VER = [
  ['finVerPrev', 'Previsão do fim do mês', 'quanto deve sobrar, ao lado do saldo'],
  ['finVerFalta', 'Quanto falta pagar e receber', 'o aviso nas entradas, saídas e no gráfico'],
  ['finVerVenc', 'Vencimento do cartão', 'a data na linha de cada cartão'],
  ['finVerLimite', 'Limite usado do cartão', 'a barra com o quanto já foi usado'],
  ['finVerContas', 'Lista de contas', 'o saldo de cada conta'],
  ['finVerGraf', 'Gráfico de gastos e ganhos', 'por descrição e por cliente'],
  ['finVerBalanco', 'Balanço do ano', 'entradas, saídas e saldo de cada mês'],
];
function finVerCard() {
  const p = S.profile;
  return `<section class="card set-fin">
      <h2 class="card-title">${icon('financas')}Finanças: o que aparece</h2>
      <p class="hint">Desmarque o que não quer ver no Resumo. Nada é apagado, só sai da tela.</p>
      <div class="setting-rows">${FIN_VER.map(
        ([k, t, d]) => `<label class="switch-row"><input type="checkbox" name="${k}" ${p[k] ? 'checked' : ''}><span class="switch" aria-hidden="true"></span>
        <span>${t}<small class="muted">${d}</small></span></label>`,
      ).join('')}</div>
    </section>`;
}

const AJ_ABAS = [
  ['geral', 'Geral'],
  ['dia', 'Agenda'],
  ['fin', 'Finanças'],
  ['avisos', 'Avisos'],
  ['dados', 'Dados'],
];
function viewAjustes() {
  const p = S.profile;
  const u = S.user;
  const hourOpts = (from, to, sel) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i)
      .map((h) => `<option value="${h}" ${h === sel ? 'selected' : ''}>${String(h).padStart(2, '0')}:00</option>`)
      .join('');
  const tema = (val, label) =>
    `<label class="seg-opt"><input type="radio" name="tema" value="${val}" ${p.tema === val ? 'checked' : ''}><span>${label}</span></label>`;

  // Em abas, para não virar uma página comprida: cada aba mostra só os seus cartões.
  const aba = AJ_ABAS.some(([k]) => k === S.ajAba) ? S.ajAba : 'geral';
  const grupos = {
    geral: () => `
    <section class="card">
      <h2 class="card-title">Perfil</h2>
      <div class="profile">
        ${u.foto ? `<img class="avatar lg" src="${esc(u.foto)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar lg">${esc((u.nome || '?')[0])}</span>`}
        <div><strong>${esc(u.nome || 'Você')}</strong><small class="muted">${esc(u.email)}</small></div>
      </div>
      <label class="field"><span>Como quer ser chamado</span>
        <input name="apelido" value="${esc(p.apelido || '')}" placeholder="${esc((u.nome || '').split(' ')[0])}" maxlength="40"></label>
    </section>

    <section class="card">
      <h2 class="card-title">${icon('painel')}Telas</h2>
      <label class="field"><span>Abrir o app em</span>
        <select name="abrirEm">${navItems()
          .filter((n) => n.id !== 'acessos')
          .map((n) => `<option value="${n.id}" ${n.id === inicioRoute() ? 'selected' : ''}>${esc(n.label)}</option>`)
          .join('')}</select></label>
      <button type="button" class="btn soft" data-action="nav-ordem">${icon('filtro')}Ordem das áreas</button>
    </section>

    <section class="card">
      <h2 class="card-title">Aparência</h2>
      <div class="seg">${tema('auto', 'Automático')}${tema('claro', 'Claro')}${tema('escuro', 'Escuro')}</div>
    </section>

`,
    dia: () => `
    <section class="card">
      <h2 class="card-title">${icon('calendario')}Agenda do dia</h2>
      <div class="row2">
        <label class="field"><span>Dia começa às</span><select name="agendaInicio">${hourOpts(0, 22, p.agendaInicio)}</select></label>
        <label class="field"><span>Dia termina às</span><select name="agendaFim">${hourOpts(1, 24, p.agendaFim)}</select></label>
      </div>
      <label class="field"><span>Duração padrão de um bloco</span>
        <select name="duracaoPadrao">${DURACOES.map((d) => `<option value="${d}" ${d === p.duracaoPadrao ? 'selected' : ''}>${d} min</option>`).join('')}</select></label>
    </section>

    <section class="card">
      <h2 class="card-title">${icon('horarios')}Seu dia</h2>
      <div class="row2">
        <label class="field"><span>Acordo às</span><input type="time" name="acordar" value="${esc(p.acordar)}"></label>
        <label class="field"><span>Durmo às</span><input type="time" name="dormir" value="${esc(p.dormir)}"></label>
      </div>
      <p class="hint">Usado no cartão “Seu dia” dos Relatórios. O sono não entra na conta.</p>
    </section>

${gcalCard()}
${agendaCard()}`,
    fin: () => FIN.cotacaoCard() + finVerCard(),
    avisos: () => notifCard(),
    dados: () => `
    ${importCard()}

    <section class="card">
      <h2 class="card-title">${icon('download')}Instalar no celular</h2>
      ${S.installEvt ? `<button type="button" class="btn primary" data-action="install">Instalar app</button>` : ''}
      <p class="muted sm"><strong>Android (Chrome):</strong> menu ⋮ › <em>Instalar app</em> ou <em>Adicionar à tela inicial</em>.</p>
      <p class="muted sm"><strong>iPhone (Safari):</strong> botão Compartilhar › <em>Adicionar à Tela de Início</em>.</p>
    </section>

    ${
      isDemo
        ? `<section class="card demo-info">
      <h2 class="card-title">${icon('sparkle')}Modo demonstração</h2>
      <p class="muted sm">Para ativar o login Google e salvar tudo na nuvem, crie um projeto no Firebase e cole o <code>firebaseConfig</code> no arquivo <code>js/firebase-config.js</code>. O passo a passo está no README.</p>
      <button type="button" class="btn ghost sm" data-action="reset-demo">${icon('trash')}Apagar dados de demonstração</button>
    </section>`
        : ''
    }

    <section class="card">
      <button type="button" class="btn ghost danger-text" data-action="logout">${icon('logout')}Sair da conta</button>
    </section>`,
  };

  return `
  <header class="page-head"><div><p class="eyebrow">Sua conta · ${agoraHTML()}</p><h1>Ajustes</h1></div></header>
  <nav class="seg-tabs aj-tabs" aria-label="Seções dos ajustes">${AJ_ABAS.map(
    ([k, t]) => `<button type="button" class="seg-tab${k === aba ? ' on' : ''}" data-action="aj-aba" data-aba="${k}">${t}</button>`,
  ).join('')}</nav>
  <div class="settings" data-settings>${grupos[aba]()}</div>`;
}

// ---------------------------------------------------------------------------
// Bloco de notas de cada tarefa (com o cronômetro)
// ---------------------------------------------------------------------------

const NOTAS_MODELO = '✅ O que foi feito:\n\n\n⚠️ Onde errei / o que travou:\n\n\n💡 O que melhorar na próxima vez:\n';

function openTaskDetail(t) {
  const cat = catById(t.categoriaId);
  const cli = cliById(t.clienteId);
  const run = isRunning(t);
  const sec = elapsed(t);
  openModal(`<div class="modal-body detail" style="--c:${colorOf(t)}">
    <header class="modal-head">
      <div class="detail-title">
        <p class="eyebrow">${esc([U.fmtDiaLongo(t.data), spanTxt(spanOf(t, true))].filter(Boolean).join(' · '))}</p>
        <h2>${nomeHTML(t)}</h2>
      </div>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="Fechar">${icon('x')}</button>
    </header>
    <section class="detail-timer${run ? ' running' : ''}">
      <div>
        <span class="eyebrow">${icon('cronometro')}Tempo gasto</span>
        <strong class="detail-clock" ${run ? liveAttrs(t) : ''}>${U.fmtRelogio(sec)}</strong>
      </div>
      ${
        t.concluido || t.naoFeito
          ? `<span class="muted sm">${t.concluido ? 'Tarefa concluída' : 'Marcada como não feita'}</span>`
          : `<span class="detail-btns"><button type="button" class="btn soft" data-action="timer" data-id="${t.id}" data-date="${t.data}">
              ${icon(run ? 'pause' : 'play')}${run ? 'Pausar' : sec ? 'Continuar' : 'Iniciar'}</button>${run ? pararBtn(t, 'sm-btn') : ''}</span>`
      }
    </section>
    ${sessionsHTML(t)}
    <label class="field notes-field"><span>${icon('nota')}Notas <em>só você vê</em></span>
      <textarea rows="9" data-notes data-id="${t.id}" data-date="${t.data}"
        placeholder="O que foi feito, onde errei, o que funcionou, próximos passos…">${esc(t.notas || '')}</textarea></label>
    <div class="notes-bar">
      ${t.notas?.trim() ? '' : `<button type="button" class="link" data-action="notes-template">Usar modelo</button>`}
      <span class="muted sm" data-notes-status></span>
    </div>
    <footer class="modal-actions">
      <button type="button" class="btn ghost sm" data-action="edit-daily" data-id="${t.id}" data-date="${t.data}">${icon('edit')}Editar</button>
      ${!run && (t.concluido || t.sessoes?.length) ? `<button type="button" class="btn ghost sm" data-action="ajustar-hora" data-id="${t.id}" data-date="${t.data}">${icon('horarios')}Ajustar horário</button>` : ''}
      <span class="grow"></span>
      ${t.concluido ? '' : `<button type="button" class="btn ghost${t.naoFeito ? ' nf-on' : ''}" data-action="nao-feito" data-id="${t.id}" data-date="${t.data}">${icon(t.naoFeito ? 'undo' : 'x')}${t.naoFeito ? 'Desfazer não feito' : 'Não fiz'}</button>`}
      <button type="button" class="btn ${t.concluido ? 'ghost' : 'primary'}" data-action="toggle" data-id="${t.id}" data-date="${t.data}">
        ${icon(t.concluido ? 'undo' : 'check')}${t.concluido ? 'Reabrir' : 'Concluir'}</button>
    </footer>
  </div>`);
  modal.dataset.detail = t.id;
}

// Cada vez que o cronômetro rodou: horário, duração e o que foi feito (dá para escrever ou corrigir depois).
function sessionsHTML(t) {
  const ss = t.sessoes || [];
  if (!ss.length) return '';
  const rows = ss
    .map((s, k) => {
      const fim = s.f || null;
      const dur = ((fim || Date.now()) - s.i) / 1000;
      return `<li class="sess${fim ? '' : ' on'}">
        <span class="sess-time">${hhmm(s.i)}–${fim ? hhmm(fim) : 'agora'}</span>
        <span class="sess-dur">${fim ? U.fmtDur(dur) : 'rodando'}</span>
        <input class="sess-obs" data-sess-obs data-id="${t.id}" data-date="${t.data}" data-k="${k}" value="${esc(s.obs || '')}"
          placeholder="O que fez? (ex.: 5 vídeos)" maxlength="300" aria-label="O que fez das ${hhmm(s.i)}">
      </li>`;
    })
    .join('');
  return `<section class="sessions"><h3 class="eyebrow">${icon('nota')}Sessões</h3><ul>${rows}</ul></section>`;
}

// Ao pausar: pergunta o que foi feito naquele pedaço de tempo (opcional).
// "Terminei:" em branco = a hora em que pausou; com hora (ex.: 17:00), a sessão termina ali (esqueceu de pausar).
function openObsPrompt(t, { concluiu = false } = {}) {
  const s = t.sessoes?.[t.sessoes.length - 1];
  if (!s?.f) return;
  openModal(`<form class="modal-body obs-prompt" data-form="obs" data-id="${t.id}" data-date="${t.data}" style="--c:${colorOf(t)}">
    ${modalHead(`${concluiu ? 'Concluída' : 'Pausado'} · ${esc(t.titulo)}`)}
    <p class="muted sm">${esc(taskSub(t))}${taskSub(t) ? ' · ' : ''}${hhmm(s.i)}–${hhmm(s.f)} · ${U.fmtDur((s.f - s.i) / 1000)}</p>
    <label class="comecei-campo"><span>Terminei:</span><input type="time" name="fim" data-terminei aria-label="Horário em que terminou"></label>
    <p class="muted sm terminei-dica">Em branco: ${hhmm(s.f)}, quando você ${concluiu ? 'concluiu' : 'pausou'}. Esqueceu de pausar? Coloque a hora em que parou.</p>
    <label class="field"><span>O que você fez? <em>opcional</em></span>
      <textarea name="obs" rows="3" maxlength="300" placeholder="Ex.: 5 vídeos editados">${esc(s.obs || '')}</textarea></label>
    <footer class="modal-actions">
      <button type="button" class="btn ghost" data-action="close-modal">Pular</button>
      <span class="grow"></span>
      ${concluiu ? '' : `<button type="button" class="btn soft" data-action="obs-concluir">${icon('check')}Salvar e concluir</button>`}
      <button type="submit" class="btn primary">Salvar</button>
    </footer>
  </form>`);
}

// Devolve false quando a hora de "Terminei" não serve (a janela fica aberta).
function saveObs(form) {
  const t = findTask(form.dataset.id, form.dataset.date);
  const s = t?.sessoes?.[t.sessoes.length - 1];
  if (!s) return null;
  const data = {};
  const v = form.elements.fim?.value;
  if (v && s.f) {
    let f = tsOf(t.data, U.toMin(v));
    if (f <= s.i && f + 86_400_000 <= s.f) f += 86_400_000; // passou da meia-noite
    if (f <= s.i) {
      toast(`Essa hora é antes do começo (${hhmm(s.i)}).`);
      return false;
    }
    if (f > s.f + 60_000) {
      toast(`Essa hora é depois de ${hhmm(s.f)}. Para contar mais tempo, edite a tarefa.`);
      return false;
    }
    if (f < s.f) {
      t.tempoGasto = Math.max(0, Math.round((t.tempoGasto || 0) - (s.f - f) / 1000));
      s.f = f;
      data.tempoGasto = t.tempoGasto;
    }
  }
  const obs = form.elements.obs.value.trim();
  if (obs) s.obs = obs;
  else delete s.obs;
  persist(db.update('dailyTasks', t.id, { sessoes: t.sessoes, ...data }));
  if (data.tempoGasto != null) {
    render();
    toast(`Terminou às ${hhmm(s.f)} · ${U.fmtDur(elapsed(t))} no total.`);
  }
  return t;
}

// Ao concluir (✓): Trabalho pede o cliente e o serviço (e o nome da pessoa, se o cliente pede);
// categoria com lista (ex.: Cursos) pede qual. Obrigatório: sem responder, a tarefa não é concluída.
const nomeGenerico = (t, c) => {
  const n = norm(t.titulo || '');
  return !n || n === 'trabalho' || n === norm(catById(t.categoriaId)?.nome || '') || (!!c && n === norm(c.nome));
};
function identFalta(t) {
  if (!t || t.concluido) return false;
  if (isWork(t.categoriaId)) {
    const c = cliById(t.clienteId);
    if (!c) return startClients().length > 0;
    return (!t.servico && nomeGenerico(t, c)) || (!!c.pedeNome && !t.pessoa);
  }
  return !t.itemId && itensOf(catById(t.categoriaId)).length > 0;
}
const servOptions = (c, sel) =>
  `<option value="">Escolha o serviço</option>${servicosOf(c)
    .map((x) => `<option value="${esc(x)}" ${norm(x) === norm(sel) ? 'selected' : ''}>${esc(x)}</option>`)
    .join('')}<option value="__outro" ${sel && !servicosOf(c).some((x) => norm(x) === norm(sel)) ? 'selected' : ''}>Outro serviço…</option>`;
let identNext = null;
function openIdent(t, next) {
  identNext = next;
  const work = isWork(t.categoriaId);
  const c = cliById(t.clienteId);
  const k = catById(t.categoriaId);
  // Nome que já diz o serviço (ex.: "Edição") vem escolhido; nome genérico ("Trabalho") pede para escolher.
  const servAtual = t.servico || (nomeGenerico(t, c) ? '' : t.titulo.trim());
  const campos = work
    ? `${
        c
          ? `<p class="muted sm">Cliente: <strong>${esc(c.nome)}</strong></p>`
          : `<label class="field"><span>Qual cliente?</span><select name="cli" data-ident-cli>
          <option value="">Escolha o cliente</option>${startClients().map((x) => `<option value="${x.id}">${esc(x.nome)}</option>`).join('')}</select></label>`
      }
      <label class="field" data-ident-serv-sel><span>O que você fez?</span><select name="servSel" data-ident-serv>${servOptions(c, servAtual)}</select></label>
      <label class="field" data-ident-serv-novo><span>Qual serviço?</span><input name="servNovo" maxlength="60" autocomplete="off" placeholder="Ex.: Edição de vídeo" value="${esc(servicosOf(c).some((x) => norm(x) === norm(servAtual)) ? '' : servAtual)}"></label>
      <label class="field" data-ident-pessoa hidden><span>Nome da pessoa</span>
        <input name="pessoa" maxlength="80" autocomplete="off" list="dl-ident-pessoas" value="${esc(t.pessoa || '')}" placeholder="Ex.: Maria">
        <datalist id="dl-ident-pessoas"></datalist></label>`
    : `<label class="field"><span>${/curso/i.test(k?.nome || '') ? 'Qual curso?' : `Qual de ${esc(k?.nome || '')}?`}</span><select name="itemId">
        <option value="">Escolha</option>${itensOf(k).map((i) => `<option value="${i.id}">${esc(i.nome)}</option>`).join('')}</select></label>`;
  openModal(`<form class="modal-body" data-form="ident" data-id="${t.id}" data-date="${t.data}" style="--c:${colorOf(t)}">
    ${modalHead(`Concluir · ${esc(t.titulo)}`)}
    ${campos}
    <footer class="modal-actions">
      <button type="button" class="btn ghost" data-action="close-modal">Cancelar</button>
      <span class="grow"></span>
      <button type="submit" class="btn primary">Continuar</button>
    </footer>
  </form>`);
  identSync(modal.querySelector('form'));
}
// Troca de cliente: atualiza a lista de serviços e mostra o nome da pessoa quando o cliente pede.
function identSync(form) {
  const t = findTask(form.dataset.id, form.dataset.date);
  const c = cliById(form.elements.cli ? form.elements.cli.value : t?.clienteId);
  const sel = form.elements.servSel;
  if (!sel) return;
  if (form.elements.cli && sel.dataset.para !== (c?.id || '')) {
    const atual = sel.value === '__outro' ? form.elements.servNovo.value : sel.value;
    sel.innerHTML = servOptions(c, atual);
    sel.dataset.para = c?.id || '';
  }
  const temLista = servicosOf(c).length > 0;
  form.querySelector('[data-ident-serv-sel]').hidden = !temLista;
  form.querySelector('[data-ident-serv-novo]').hidden = temLista && sel.value !== '__outro';
  const pf = form.querySelector('[data-ident-pessoa]');
  pf.hidden = !c?.pedeNome;
  form.querySelector('#dl-ident-pessoas').innerHTML = (c?.pessoas || []).map((x) => `<option value="${esc(x)}">`).join('');
}

// Concluir (ou ajustar depois): Início, Tempo gasto e Término.
// Mudar o tempo gasto muda o término; mudar o término (ou o início) muda o tempo gasto. Só OK: conclui com as horas marcadas.
// modo: 'concluir' | 'parar' (botão Parar, com "Só pausar") | 'ajustar' (tarefa já feita: só salva as horas).
function openFinish(t, { modo = 'concluir' } = {}) {
  const ss = (t.sessoes || []).filter((x) => x.i);
  const run = isRunning(t);
  const nowRel = Math.floor((Date.now() - U.parseYmd(t.data).getTime()) / 60_000);
  const isToday = t.data === U.todayStr();
  let ini = null; // minutos desde a meia-noite do dia da tarefa
  let fim = null;
  let gasto = null; // minutos
  if (ss.length) {
    const sp = spanOf(t);
    ini = sp.s;
    fim = run ? nowRel : sp.e;
    gasto = Math.max(1, Math.round(elapsed(t) / 60));
  } else if (t.horario) {
    ini = U.toMin(t.horario);
    fim = t.fimAberto ? null : ini + duracao(t);
    // Hoje, no meio do horário (ou sem hora de fim): terminou agora.
    if (isToday && nowRel > ini && (fim == null || fim > nowRel)) fim = nowRel;
    gasto = fim == null ? null : fim - ini;
  } else if (isToday) {
    fim = nowRel;
    ini = Math.max(0, fim - duracao(t));
    gasto = fim - ini;
  }
  const pausas = ss.length > 1 && fim - ini - gasto > 1;
  const lastObs = ss[ss.length - 1]?.obs || '';
  const titulo = modo === 'ajustar' ? 'Ajustar horário' : modo === 'parar' ? 'Parar' : 'Concluir';
  openModal(`<form class="modal-body finish" data-form="finish" data-id="${t.id}" data-date="${t.data}" data-modo="${modo}"
      data-off="${ini == null ? 0 : Math.floor(ini / 1440)}" style="--c:${colorOf(t)}">
    ${modalHead(`${titulo} · ${esc(t.titulo)}`)}
    ${taskSub(t) ? `<p class="muted sm"><i class="dot"></i>${esc(taskSub(t))}</p>` : ''}
    <div class="fin3">
      <label class="field"><span>Início</span><input type="time" name="ini" required data-fin="ini" value="${ini == null ? '' : minTxt(ini)}"></label>
      <div class="field"><span>Tempo gasto</span>
        <div class="dur-in">
          <input type="number" name="gh" min="0" max="9999" step="1" inputmode="numeric" data-fin="g" aria-label="Horas" value="${gasto == null ? '' : Math.floor(gasto / 60)}"><b>h</b>
          <input type="number" name="gm" min="0" max="59" step="1" inputmode="numeric" data-fin="g" aria-label="Minutos" value="${gasto == null ? '' : gasto % 60}"><b>min</b>
        </div></div>
      <label class="field"><span>Término</span><input type="time" name="fim" required data-fin="fim" value="${fim == null ? '' : minTxt(fim)}" ${fim == null ? 'autofocus' : ''}></label>
    </div>
    <p class="muted sm fin-dica" data-fin-dica>${pausas ? `Com pausas: ${U.fmtDur((fim - ini) * 60)} do começo ao fim, ${U.fmtDur(gasto * 60)} de trabalho. ` : ''}</p>
    <label class="field"><span>O que você fez? <em>opcional</em></span>
      <textarea name="obs" rows="2" maxlength="300" placeholder="Ex.: 5 vídeos editados">${esc(lastObs)}</textarea></label>
    ${
      modo === 'ajustar'
        ? ''
        : `<label class="field notes-field"><span>${icon('nota')}Notas <em>opcional, só você vê</em></span>
      <textarea rows="4" data-notes data-id="${t.id}" data-date="${t.data}" placeholder="O que foi feito, onde errei, o que funcionou, próximos passos…">${esc(t.notas || '')}</textarea></label>
    <div class="notes-bar">
      ${t.notas?.trim() ? '' : `<button type="button" class="link" data-action="notes-template">Usar modelo</button>`}
      <span class="muted sm" data-notes-status></span>
    </div>`
    }
    <footer class="modal-actions">
      ${modo === 'parar' ? `<button type="button" class="btn ghost" data-action="so-pausar" data-id="${t.id}" data-date="${t.data}">${icon('pause')}Só pausar</button>` : ''}
      ${modo === 'concluir' && !ss.length ? `<button type="button" class="btn ghost" data-action="check-semtempo" data-id="${t.id}" data-date="${t.data}">Concluir sem tempo</button>` : ''}
      ${modo === 'ajustar' ? '<button type="button" class="btn ghost" data-action="close-modal">Cancelar</button>' : ''}
      <span class="grow"></span>
      <button type="submit" class="btn primary">${icon('check')}${modo === 'ajustar' ? 'Salvar' : 'Concluir'}</button>
    </footer>
  </form>`);
  finDica(modal.querySelector('form'));
}
const finGasto = (el) => (el.gh.value === '' && el.gm.value === '' ? null : (Number(el.gh.value) || 0) * 60 + (Number(el.gm.value) || 0));
function finDica(form) {
  const el = form.elements;
  const ini = U.toMin(el.ini.value);
  const g = finGasto(el);
  const box = form.querySelector('[data-fin-dica]');
  if (!box || ini == null || g == null) return;
  const pausa = box.dataset.pausa ?? (box.dataset.pausa = box.textContent);
  const avisos = [];
  if (!form.dataset.mexeu && pausa) avisos.push(pausa.trim());
  if (form.dataset.mexeu) avisos.push(`${U.fmtDur(g * 60)} no total.`);
  const diasDepois = Math.floor((ini + g) / 1440);
  if (diasDepois === 1) avisos.push('Termina no dia seguinte.');
  else if (diasDepois > 1) avisos.push(`Termina ${diasDepois} dias depois.`);
  if (g > 16 * 60) avisos.push('Confira: mais de 16 horas.');
  box.textContent = avisos.join(' ');
}
// Mexeu num dos três campos: acerta o outro.
function finSync(form, campo) {
  const el = form.elements;
  form.dataset.mexeu = '1';
  const ini = U.toMin(el.ini.value);
  const fim = U.toMin(el.fim.value);
  const g = finGasto(el);
  if (campo === 'g') {
    if (ini != null && g != null) el.fim.value = minTxt(ini + g);
    else if (fim != null && g != null) el.ini.value = minTxt(fim - g);
  } else if (ini != null && fim != null) {
    let d = fim - ini;
    if (d <= 0) d += 1440; // passou da meia-noite
    el.gh.value = Math.floor(d / 60);
    el.gm.value = d % 60;
  } else if (campo === 'ini' && ini != null && g != null) el.fim.value = minTxt(ini + g);
  finDica(form);
}

// Marca como concluída (ou reabre). Concluir para o cronômetro.
function setDone(t, done, extra = {}, ops = []) {
  if (done && isRunning(t)) stopTimer(t, ops);
  if (done && t.naoFeito) extra = { ...extra, naoFeito: false };
  t.concluido = done;
  Object.assign(t, extra);
  if (S.pedirConclusao === t.id) S.pedirConclusao = null;
  ops.push({ type: 'update', col: 'dailyTasks', id: t.id, data: { concluido: done, ...extra } });
  render();
  refreshDetail(t.id, t.data);
  persist(db.batch(ops), () => (t.concluido = !done));
}

// ---------------------------------------------------------------------------
// Iniciar tarefa: cliente → serviço (obrigatório) ou lista → tarefa opcional (ex.: Inglês → Estudar).
// Cria (ou continua) a tarefa de hoje e liga o cronômetro.
// ---------------------------------------------------------------------------

function openStart({ cli, cat, item, bloco, dia } = {}) {
  dia = dia && dia !== U.todayStr() ? dia : '';
  const c = cliById(cli);
  const k = catById(cat);
  const it = itensOf(k).find((x) => x.id === item);
  const voltarPara = (attrs = '') => `<button type="button" class="icon-btn" data-action="start-pick" ${attrs} data-bloco="${bloco || ''}" data-dia="${dia}" aria-label="Voltar">${icon('left')}</button>`;
  const back = voltarPara();
  const grid = (btns) => `<div class="pick-grid">${btns}</div>`;
  const fechar = `<button type="button" class="icon-btn" data-action="close-modal" aria-label="Fechar">${icon('x')}</button>`;

  if (c) {
    const servs = servicosOf(c);
    openModal(`<div class="modal-body start" data-start-cli="${c.id}" data-start-bloco="${bloco || ''}" data-start-dia="${dia}">
      <header class="modal-head">${voltarPara(`data-cat="${workCatId() || ''}"`)}<h2>${esc(c.nome)}</h2>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="Fechar">${icon('x')}</button></header>
      ${
        c.pedeNome
          ? `<label class="field"><span>Nome da pessoa</span>
          <input data-start-pessoa list="dl-pessoas" maxlength="80" autocomplete="off" placeholder="Ex.: Maria" autofocus>
          <datalist id="dl-pessoas">${(c.pessoas || []).map((p) => `<option value="${esc(p)}">`).join('')}</datalist></label>`
          : ''
      }
      <h3 class="pick-title">O que você vai fazer?</h3>
      ${servs.length ? grid(servs.map((s) => `<button type="button" class="pick" data-action="start-go" data-serv="${esc(s)}">${icon('play')}${esc(s)}</button>`).join('')) : ''}
      <form class="pick-new" data-form="start-novo">
        <input name="servico" maxlength="60" autocomplete="off" placeholder="${servs.length ? 'Outro serviço' : 'Qual serviço? (ex.: Edição de vídeo)'}" ${servs.length || c.pedeNome ? '' : 'autofocus'}>
        <button type="submit" class="btn soft">${icon('plus')}Adicionar e iniciar</button>
      </form>
    </div>`);
    return;
  }
  if (k && it) {
    const subs = subsOf(k);
    if (!subs.length) return askComecei({ catId: k.id, itemId: it.id, bloco, dia });
    openModal(`<div class="modal-body start" data-start-cat="${k.id}" data-start-item="${it.id}" data-start-bloco="${bloco || ''}" data-start-dia="${dia}">
      <header class="modal-head">${voltarPara(`data-cat="${k.id}"`)}<h2>${esc(it.nome)}</h2>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="Fechar">${icon('x')}</button></header>
      <h3 class="pick-title">O que vai fazer? <em>opcional</em></h3>
      ${grid(
        subs.map((s) => `<button type="button" class="pick" data-action="start-go" data-serv="${esc(s)}">${icon('play')}${esc(s)}</button>`).join('') +
          `<button type="button" class="pick soft" data-action="start-go" data-serv="">${icon('play')}Só iniciar</button>`,
      )}
    </div>`);
    return;
  }
  if (k) {
    // Trabalho: os clientes.
    if (isWork(k.id)) {
      const btns = startClients()
        .map((x) => `<button type="button" class="pick" data-action="start-pick" data-cli="${x.id}" data-bloco="${bloco || ''}" data-dia="${dia}"><i class="dot" style="--c:${k.cor}"></i>${esc(x.nome)}</button>`)
        .join('');
      openModal(`<div class="modal-body start">
        <header class="modal-head">${back}<h2>${esc(k.nome)}</h2>${conjBtn(k, bloco, dia)}${fechar}</header>
        <h3 class="pick-title">Qual cliente?</h3>
        ${btns ? grid(btns) : '<p class="muted">Nenhum cliente ativo. Cadastre em Clientes.</p>'}
      </div>`);
      return;
    }
    // Outras categorias: os itens da Lista viram botões; "Outra coisa" cria um item novo na Lista.
    const its = itensOf(k);
    openModal(`<div class="modal-body start" data-start-cat="${k.id}" data-start-bloco="${bloco || ''}" data-start-dia="${dia}">
      <header class="modal-head">${back}<h2>${esc(k.nome)}</h2>${conjBtn(k, bloco, dia)}${fechar}</header>
      <h3 class="pick-title">O que você vai fazer?</h3>
      ${its.length ? grid(its.map((x) => `<button type="button" class="pick" data-action="start-pick" data-cat="${k.id}" data-item="${x.id}" data-bloco="${bloco || ''}" data-dia="${dia}">${icon('play')}${esc(x.nome)}</button>`).join('')) : ''}
      <form class="pick-new" data-form="start-livre">
        <input name="nome" maxlength="60" autocomplete="off" placeholder="${its.length ? 'Outra coisa' : 'Ex.: Igreja'}" ${its.length ? '' : 'autofocus'}>
        <button type="submit" class="btn soft">${icon('plus')}Criar e iniciar</button>
      </form>
      <button type="button" class="pick soft start-so" data-action="start-go" data-serv="">${icon('play')}Não, só iniciar ${esc(k.nome)}</button>
    </div>`);
    return;
  }
  // Escolha inicial: todas as categorias.
  const cats = ativas().filter((cc) => !isWork(cc.id) || startClients().length);
  openModal(`<div class="modal-body start">
    ${modalHead('Iniciar tarefa')}
    <h3 class="pick-title">O que você vai fazer?</h3>
    ${
      cats.length
        ? grid(cats.map((cc) => `<button type="button" class="pick" data-action="start-pick" data-cat="${cc.id}" data-bloco="${bloco || ''}" data-dia="${dia}"><i class="dot" style="--c:${cc.cor}"></i>${esc(cc.nome)}</button>`).join(''))
        : '<p class="muted">Crie uma categoria para iniciar por aqui.</p>'
    }
  </div>`);
}

// Último passo antes do play: "Comecei:" com a hora em branco e o botão "Comecei agora" (vira "OK" com a hora preenchida).
function askComecei(p) {
  const t = p.taskId ? findTask(p.taskId, p.date) : null;
  const c = cliById(t ? t.clienteId : p.cliId);
  const k = catById(p.catId);
  const it = itensOf(k).find((x) => x.id === p.itemId);
  const conj = Array.isArray(p.conj) && p.conj.length ? p.conj : null;
  const nome = conj ? `Tarefa conjunta · ${conj.length}` : t ? t.titulo : c ? [p.servico || c.nome, p.pessoa].filter(Boolean).join(' · ') : [it?.nome, p.servico].filter(Boolean).join(' · ') || k?.nome || '';
  const sub = conj ? conjNomes(conj) : t ? taskSub(t) : c && p.servico ? c.nome : !it && p.servico ? k?.nome || '' : '';
  // Voltar: item sem "tarefas da lista" não tem tela própria (abriria este "Comecei" de novo), então volta para a lista da categoria.
  const voltaItem = it && subsOf(k).length ? it.id : '';
  const voltar = t ? '' : `${c ? `data-cli="${c.id}"` : `data-cat="${p.catId || ''}" data-item="${voltaItem}"`} data-dia="${esc(p.dia || '')}"`;
  // Dia em que a tarefa fica (o da tarefa ou do bloco; sem nada, hoje). Dia passado: a hora não vem com a de agora.
  const dia = t?.data || p.dia || U.todayStr();
  const passado = dia < U.todayStr();
  // Tarefa marcada para um horário que já passou: um toque coloca esse horário.
  const tb = t || (p.bloco ? findTask(p.bloco, dia) : null);
  const marcado = tb?.horario && (passado || (tb.data === U.todayStr() && U.toMin(tb.horario) < U.nowMin())) ? tb.horario : '';
  const agora = passado ? marcado : U.fromMin(U.nowMin());
  openModal(`<form class="modal-body start comecei" data-form="comecei" data-p="${esc(JSON.stringify(p))}">
    <header class="modal-head">
      ${
        conj
          ? `<button type="button" class="icon-btn" data-action="conj-voltar" data-passo="${isWork(k?.id) || (itensOf(k).length && subsOf(k).length) ? 'serv' : 'sel'}" aria-label="Voltar">${icon('left')}</button>`
          : t
            ? ''
            : `<button type="button" class="icon-btn" data-action="start-pick" ${voltar} data-bloco="${esc(p.bloco || '')}" aria-label="Voltar">${icon('left')}</button>`
      }
      <h2>${esc(nome)}</h2>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="Fechar">${icon('x')}</button></header>
    ${sub ? `<p class="muted sm comecei-sub">${esc(sub)}</p>` : ''}
    ${passado ? `<p class="comecei-dia">${icon('calendario')}Começou em <b>${esc(U.fmtDiaLongo(dia))}</b></p>` : ''}
    <label class="comecei-campo"><span>Comecei:</span><input type="time" name="ini" data-comecei value="${esc(agora)}" aria-label="Horário em que começou"></label>
    ${marcado ? `<button type="button" class="btn ghost sm comecei-marcado" data-action="comecei-hora" data-hora="${esc(marcado)}">Comecei às ${esc(marcado)} (horário da tarefa)</button>` : ''}
    <p class="muted sm">${passado ? 'Coloque a hora em que começou nesse dia.' : 'Já vem com a hora de agora. Se começou antes, mude.'} O fim fica em aberto: ${conj ? 'os cronômetros vão rodando juntos.' : 'o cronômetro vai rodando.'}</p>
    <footer class="modal-actions">
      <button type="submit" class="btn primary comecei-btn" data-comecei-btn>${icon('play')}<span>Iniciar</span></button>
    </footer>
  </form>`);
}

async function startTask(p) {
  if (Array.isArray(p.conj) && p.conj.length) return startConjunta(p);
  const { inicio = null, fim = null } = p;
  const ops = [];
  const t = await preparaTarefa(p, ops);
  if (fim && inicio) return feitoEntre(t, inicio, fim, ops);
  if (!isRunning(t) || inicio) startTimer(t, ops, inicio || Date.now());
  closeModal();
  render();
  persist(db.batch(ops));
  toast(`Cronômetro ligado${inicio ? ` desde ${hhmm(t.cronometroInicio)}` : ''}: ${nomeTxt(t)}`);
}

// Acha (ou cria) a tarefa do dia para o cliente/curso/categoria e o serviço. As mudanças vão em ops.
async function preparaTarefa({ cliId, catId, itemId, servico = '', pessoa = '', bloco = '', inicio = null, fim = null, dia = '' }, ops) {
  const today = dia && inicio ? dia : U.todayStr(); // dia da tarefa (outro dia só com a hora de início dita)
  const list = await ensureDay(today);
  const c = cliById(cliId);
  const categoriaId = c ? workCatId() || c.categoriaId || null : catId;
  const it = itensOf(catById(categoriaId)).find((x) => x.id === itemId);
  servico = servico.trim();
  pessoa = pessoa.trim();
  const titulo = c
    ? [servico || c.nome, pessoa].filter(Boolean).join(' · ')
    : [it?.nome, servico].filter(Boolean).join(' · ') || catById(categoriaId)?.nome || 'Tarefa';
  const livre = !c && !it; // categoria sem lista (ex.: Religião → Igreja)
  // Mesmo cliente/curso + mesmo serviço já aberto hoje: continua a mesma tarefa.
  let t = visible(list).find(
    (x) =>
      !fechada(x) &&
      !(fim && inicio && isRunning(x)) && // "Já terminei" de um bloco passado não entra na tarefa que está rodando
      x.categoriaId === categoriaId &&
      (x.clienteId || null) === (c?.id || null) &&
      (x.itemId || null) === (it?.id || null) &&
      (c
        ? norm(x.servico || x.titulo) === norm(servico) && norm(x.pessoa) === norm(pessoa)
        : livre
          ? norm(x.titulo) === norm(titulo)
          : norm(x.servico) === norm(servico) && !x.horario),
  );
  // ▶ no próprio bloco (ex.: "Cursos 10h30–12h") ou bloco da mesma categoria marcado para agora, ainda sem nada escolhido:
  // o bloco vira a tarefa (não cria outro card nem conclui o bloco).
  const minIni = Math.floor(((inicio || Date.now()) - U.parseYmd(today).getTime()) / 60_000);
  const livreDoBloco = (x) =>
    x && !x.removido && !fechada(x) && !isRunning(x) && x.categoriaId === categoriaId &&
    (!x.clienteId || x.clienteId === c?.id) && (!x.itemId || x.itemId === it?.id);
  let b = bloco ? list.find((x) => x.id === bloco) : null;
  if (!livreDoBloco(b)) b = null;
  if (!b && !t) {
    b = visible(list)
      .filter((x) => livreDoBloco(x) && !x.clienteId && !x.itemId && !elapsed(x) && x.horario &&
        U.toMin(x.horario) - 60 <= minIni && minIni < U.toMin(x.horario) + duracao(x))
      .sort((x, y) => Math.abs(U.toMin(x.horario) - minIni) - Math.abs(U.toMin(y.horario) - minIni))[0];
  }
  if (b) {
    const patch = { clienteId: c?.id || null, itemId: it?.id || null, servico: servico || null, pessoa: pessoa || null };
    if (nomeGenerico(b, c)) patch.titulo = titulo;
    Object.assign(b, patch);
    ops.push({ type: 'update', col: 'dailyTasks', id: b.id, data: patch });
    t = b;
  }
  if (!t) {
    t = {
      id: U.newId(), titulo, categoriaId, clienteId: c?.id || null, itemId: it?.id || null, servico: servico || null, pessoa: pessoa || null,
      data: today, horario: null, duracao: null, aviso: false, concluido: false, origem: 'avulsa', recurringTaskId: null, removido: false,
    };
    list.push(t);
    ops.push({ type: 'set', col: 'dailyTasks', id: t.id, data: t });
  }
  if (c) {
    // Serviço novo e nome novo ficam guardados no cliente para a próxima vez.
    const patch = {};
    if (servico && !servicosOf(c).some((s) => norm(s) === norm(servico))) patch.servicos = c.servicos = [...servicosOf(c), servico];
    if (pessoa && !(c.pessoas || []).some((p) => norm(p) === norm(pessoa))) patch.pessoas = c.pessoas = [pessoa, ...(c.pessoas || [])].slice(0, 60);
    if (Object.keys(patch).length) ops.push({ type: 'update', col: 'clients', id: c.id, data: patch });
  }
  return t;
}

// ---------------------------------------------------------------------------
// Tarefa conjunta: mais de um cliente (ou item, ou coisa da categoria) ao mesmo tempo.
// Escolhe os vários → o que vai fazer em cada um → "Comecei:" → todos os cronômetros ligam juntos.
// O estado das escolhas fica em S.conj enquanto a janela está aberta.
// ---------------------------------------------------------------------------

const conjBtn = (k, bloco, dia, on = false) =>
  `<button type="button" class="btn ${on ? 'primary' : 'soft'} sm conj-btn" data-action="${on ? 'start-pick' : 'conj-abrir'}" data-cat="${k.id}" data-bloco="${esc(bloco || '')}" data-dia="${esc(dia || '')}" aria-pressed="${on}" title="${on ? 'Voltar a escolher um só' : 'Mais de um ao mesmo tempo'}">${icon('corrente')}<span><span class="so-largo">Tarefa conjunta</span><span class="so-curto">Conjunta</span></span></button>`;

// "Cliente A (Edição) · Cliente B (Design)"
const conjNomes = (conj) =>
  conj
    .map((e) => {
      const c = cliById(e.cliId);
      const it = itensOf(catById(e.catId)).find((x) => x.id === e.itemId);
      const n = c ? c.nome : it ? it.nome : '';
      const serv = [e.servico, e.pessoa].filter(Boolean).join(' · ');
      return n ? (serv ? `${n} (${serv})` : n) : serv;
    })
    .filter(Boolean)
    .join(' · ');

// As opções da categoria: clientes (Trabalho) ou os itens da Lista.
function conjOpcoes(k) {
  if (isWork(k.id)) return startClients().map((c) => ({ id: c.id, nome: c.nome }));
  return itensOf(k).map((x) => ({ id: x.id, nome: x.nome }));
}
// Sem o 2º passo (serviço de cada um): categoria sem "Tarefas da lista".
const conjLivre = (k) => !isWork(k.id) && !subsOf(k).length;
const conjSeguirTxt = (k, n) => (n < 2 ? 'Marque 2 ou mais' : conjLivre(k) ? `Iniciar ${n} juntos` : `Continuar com ${n}`);

// 1º passo: marcar os vários.
function openConj() {
  const C = S.conj;
  const k = catById(C?.cat);
  if (!k) return openStart();
  const opts = conjOpcoes(k);
  C.sel = C.sel.filter((id) => opts.some((o) => o.id === id));
  const sel = new Set(C.sel);
  const livre = conjLivre(k);
  openModal(`<div class="modal-body start conj" data-conj-cat="${k.id}">
    <header class="modal-head"><button type="button" class="icon-btn" data-action="start-pick" data-bloco="${esc(C.bloco)}" data-dia="${esc(C.dia)}" aria-label="Voltar">${icon('left')}</button>
      <h2>${esc(k.nome)}</h2>${conjBtn(k, C.bloco, C.dia, true)}
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="Fechar">${icon('x')}</button></header>
    <h3 class="pick-title">${isWork(k.id) ? 'Quais clientes?' : 'Quais?'} <em>marque 2 ou mais · rodam juntos</em></h3>
    ${
      opts.length
        ? `<div class="pick-grid">${opts
            .map(
              (o) => `<button type="button" class="pick conj-pick${sel.has(o.id) ? ' on' : ''}" data-action="conj-tog" data-id="${esc(o.id)}" aria-pressed="${sel.has(o.id)}"><i class="caixa">${icon('check')}</i>${esc(o.nome)}</button>`,
            )
            .join('')}</div>`
        : `<p class="muted sm">${isWork(k.id) ? 'Nenhum cliente ativo.' : 'Escreva abaixo o que vai fazer.'}</p>`
    }
    ${
      !isWork(k.id)
        ? `<form class="pick-new" data-form="conj-livre">
        <input name="nome" maxlength="60" autocomplete="off" placeholder="Outra coisa">
        <button type="submit" class="btn soft">${icon('plus')}Adicionar</button>
      </form>`
        : ''
    }
    <footer class="modal-actions">
      <button type="button" class="btn primary full" data-action="conj-seguir" data-conj-n ${C.sel.length < 2 ? 'disabled' : ''}>${icon(livre ? 'play' : 'right')}<span>${conjSeguirTxt(k, C.sel.length)}</span></button>
    </footer>
  </div>`);
}

// 2º passo: o que vai fazer em cada um (lista com o nome de cada e o serviço dele).
function openConjServ() {
  const C = S.conj;
  const k = catById(C?.cat);
  if (!k) return openStart();
  const work = isWork(k.id);
  const linhas = C.sel.map((id) => (work ? cliById(id) : itensOf(k).find((x) => x.id === id))).filter(Boolean);
  if (linhas.length < 2) return openConj();
  const servsDe = (x) => (work ? servicosOf(x) : subsOf(k));
  // "Para todos": os serviços dos escolhidos, os que mais se repetem primeiro.
  const cont = new Map();
  linhas.forEach((x) => servsDe(x).forEach((s) => cont.set(s, (cont.get(s) || 0) + 1)));
  const todos = [...cont.keys()].sort((a, b) => cont.get(b) - cont.get(a)).slice(0, 12);
  const opt = (v, txt, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(txt)}</option>`;
  const row = (x) => {
    const atual = C.serv[x.id] || '';
    const lista = servsDe(x);
    const extra = atual && !lista.includes(atual) ? opt(atual, atual, true) : '';
    return `<li data-conj-li="${esc(x.id)}"><i class="dot" style="--c:${k.cor}"></i>
      <span class="conj-nome">${esc(x.nome)}</span>
      <select data-conj-sel="${esc(x.id)}" aria-label="O que vai fazer em ${esc(x.nome)}">
        ${opt('', work ? 'Escolher…' : 'Só iniciar', !atual)}${lista.map((s) => opt(s, s, s === atual)).join('')}${extra}${work ? opt('__novo', 'Outro…', false) : ''}
      </select>
      ${work ? `<input data-conj-novo maxlength="60" autocomplete="off" placeholder="Qual serviço?" hidden aria-label="Outro serviço para ${esc(x.nome)}">` : ''}
      ${work && x.pedeNome ? `<input data-conj-pessoa maxlength="80" autocomplete="off" placeholder="Nome da pessoa" value="${esc(C.pes[x.id] || '')}" aria-label="Nome da pessoa em ${esc(x.nome)}">` : ''}
    </li>`;
  };
  openModal(`<div class="modal-body start conj" data-conj-serv>
    <header class="modal-head"><button type="button" class="icon-btn" data-action="conj-voltar" data-passo="sel" aria-label="Voltar">${icon('left')}</button>
      <h2>${icon('corrente')}Tarefa conjunta</h2>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="Fechar">${icon('x')}</button></header>
    <p class="muted sm">${linhas.length} ${work ? 'clientes' : 'itens'} ao mesmo tempo. Marque o que vai fazer em cada um.</p>
    ${
      todos.length || work
        ? `<div class="conj-todos"><h3 class="pick-title">Para todos ${work ? '' : '<em>opcional</em>'}</h3>
      ${todos.length ? `<div class="conj-chips">${todos.map((s) => `<button type="button" class="conj-chip" data-action="conj-todos" data-serv="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : ''}
      ${
        work
          ? `<form class="pick-new" data-form="conj-todos">
        <input name="servico" maxlength="60" autocomplete="off" placeholder="${todos.length ? 'Outro serviço para todos' : 'Serviço para todos (ex.: Edição de vídeo)'}">
        <button type="submit" class="btn soft">Usar em todos</button>
      </form>`
          : ''
      }
    </div>`
        : ''
    }
    <h3 class="pick-title">Em cada um</h3>
    <ul class="conj-lista">${linhas.map(row).join('')}</ul>
    <footer class="modal-actions">
      <button type="button" class="btn primary full" data-action="conj-ir">${icon('right')}<span>Continuar com ${linhas.length}</span></button>
    </footer>
  </div>`);
}

// Lê a lista do 2º passo para S.conj. Com conferir, avisa o que falta e devolve as escolhas (ou null).
function leConjServ(conferir) {
  const C = S.conj;
  const k = catById(C?.cat);
  if (!k) return null;
  const work = isWork(k.id);
  const out = [];
  for (const li of modal.querySelectorAll('[data-conj-li]')) {
    const id = li.dataset.conjLi;
    const sel = li.querySelector('[data-conj-sel]');
    const novo = li.querySelector('[data-conj-novo]');
    const pes = li.querySelector('[data-conj-pessoa]');
    const v = (sel.value === '__novo' ? novo?.value || '' : sel.value).trim();
    C.serv[id] = v;
    if (pes) C.pes[id] = pes.value.trim();
    if (!conferir) continue;
    const nome = li.querySelector('.conj-nome')?.textContent || '';
    if (work && !v) {
      (sel.value === '__novo' ? novo : sel).focus();
      toast(`Escolha o que vai fazer em ${nome}.`);
      return null;
    }
    if (pes && !pes.value.trim()) {
      pes.focus();
      toast(`Escreva o nome da pessoa em ${nome}.`);
      return null;
    }
    out.push(work ? { cliId: id, servico: v, pessoa: pes?.value.trim() || '' } : { catId: k.id, itemId: id, servico: v });
  }
  return out;
}

// Põe o mesmo serviço em todos (o que o cliente ainda não tinha entra na lista dele).
function conjTodos(serv) {
  serv = serv.trim();
  if (!serv) return;
  for (const sel of modal.querySelectorAll('[data-conj-sel]')) {
    let o = [...sel.options].find((x) => x.value === serv);
    if (!o) {
      o = new Option(serv, serv);
      const novo = [...sel.options].find((x) => x.value === '__novo');
      sel.insertBefore(o, novo || null);
    }
    sel.value = serv;
    const inp = sel.closest('li')?.querySelector('[data-conj-novo]');
    if (inp) inp.hidden = true;
  }
}

function conjParaComecei() {
  const C = S.conj;
  const k = catById(C?.cat);
  if (!k) return openStart();
  if (!isWork(k.id) && !subsOf(k).length) return askComecei({ conj: C.sel.map((id) => ({ catId: k.id, itemId: id, servico: '' })), catId: k.id, bloco: C.bloco, dia: C.dia });
  return openConjServ();
}

// Cria (ou continua) uma tarefa para cada escolhido e liga os cronômetros juntos (ou registra o que já terminou).
async function startConjunta({ conj, inicio = null, fim = null, dia = '', bloco = '' }) {
  const ops = [];
  const ts = [];
  for (const [n, e] of conj.entries()) {
    if (!e || typeof e !== 'object') continue;
    const t = await preparaTarefa({ cliId: e.cliId, catId: e.catId, itemId: e.itemId, servico: String(e.servico || ''), pessoa: String(e.pessoa || ''), dia, inicio, fim, bloco: n ? '' : bloco }, ops);
    if (t && !ts.includes(t)) ts.push(t);
  }
  if (!ts.length) return closeModal();
  const gid = U.newId();
  S.conj = null;
  if (fim && inicio) {
    ts.forEach((t, n) => feitoEntre(t, inicio, fim, n ? [] : ops, gid));
    return toast(`Concluídas juntas: ${ts.length} tarefas · ${U.fmtDur((fim - inicio) / 1000)}.`);
  }
  const ini = Math.min(inicio || Date.now(), Date.now());
  for (const t of ts) {
    if (isRunning(t) && t.conjunta !== gid) stopTimer(t, ops, ini > t.cronometroInicio ? ini : Date.now());
    startTimer(t, ops, ini, gid);
  }
  closeModal();
  render();
  persist(db.batch(ops));
  toast(`Tarefa conjunta: ${ts.length} cronômetros ligados juntos${inicio ? ` desde ${hhmm(ini)}` : ''}.`);
}

// "Parar (3)" no topo: pausa todas ou conclui todas de uma vez.
function openPararConj() {
  const rod = runningTasks();
  if (rod.length < 2) return rod[0] ? ACTIONS.parar({ id: rod[0].id, date: rod[0].data }) : render();
  openModal(`<div class="modal-body parar-conj">
    ${modalHead(`${icon('corrente')}${rod.length} tarefas rodando juntas`)}
    <ul class="conj-rod">${rod
      .map(
        (t) => `<li style="--c:${colorOf(t)}"><i class="dot"></i><span class="grow"><strong>${esc(nomeCurto(t))}</strong>${t.servico && t.servico !== nomeCurto(t) ? ` <span class="muted">· ${esc(t.servico)}</span>` : ''}</span>
        <span class="st-time on" ${liveAttrs(t)}>${U.fmtRelogio(elapsed(t))}</span></li>`,
      )
      .join('')}</ul>
    <p class="muted sm">Para parar só uma, use o botão de pausa dela na lista do dia.</p>
    <footer class="modal-actions">
      <button type="button" class="btn soft" data-action="conj-pausar">${icon('pause')}Só pausar todas</button>
      <button type="button" class="btn primary" data-action="conj-concluir">${icon('check')}Concluir todas</button>
    </footer>
  </div>`);
}

// Depois de play/pausa/concluir, atualiza o painel da tarefa se ele estiver aberto.
function refreshDetail(id, date) {
  if (modal.open && modal.dataset.detail === id) {
    const t = findTask(id, date);
    if (t) openTaskDetail(t);
  }
}

function saveNotes(t) {
  persist(db.update('dailyTasks', t.id, { notas: t.notas || '' }));
  setStatus('[data-notes-status]', 'Salvo ✓');
}

// O que foi anotado em cada sessão (ao pausar).
const sessObsHTML = (t) => {
  const ss = (t.sessoes || []).filter((s) => s.obs);
  return ss.length
    ? `<ul class="hist-sess">${ss.map((s) => `<li><span class="muted">${hhmm(s.i)}${s.f ? `–${hhmm(s.f)}` : ''}</span> ${esc(s.obs)}</li>`).join('')}</ul>`
    : '';
};

// Histórico de um cliente: tudo que foi feito, quanto tempo levou e as notas.
async function openClientHistory(cli) {
  openModal(`<div class="modal-body">${modalHead(`Histórico · ${esc(cli.nome)}`)}${loading()}</div>`);
  let rows;
  try {
    rows = await db.where('dailyTasks', 'clienteId', '==', cli.id);
  } catch (err) {
    closeModal();
    return toast(errMsg(err));
  }
  // Usa a versão em memória quando o dia já está aberto (pode ter mudanças ainda sendo salvas).
  rows = rows.map((r) => findTask(r.id, r.data) || r);
  const items = rows
    .filter((t) => !t.removido && (t.notas?.trim() || elapsed(t) >= 60 || t.concluido || t.sessoes?.some((s) => s.obs)))
    .sort((a, b) => b.data.localeCompare(a.data) || U.byHorarioTitulo(a, b))
    .slice(0, 150);
  const total = sumTime(items);
  const feitas = items.filter((t) => t.concluido).length;
  const list = items
    .map(
      (t) => `<li class="hist-item">
        <div class="hist-head">
          <span class="hist-date">${esc(U.fmtDiaCurto(t.data))}</span>
          <strong>${t.concluido ? `<span class="hist-ok">${icon('check')}</span>` : ''}${esc(t.titulo)}</strong>
          ${elapsed(t) >= 60 ? `<span class="timer-chip">${icon('cronometro')}${U.fmtDur(elapsed(t))}</span>` : ''}
        </div>
        ${sessObsHTML(t)}
        ${t.notas?.trim() ? `<p class="hist-notes">${esc(t.notas.trim())}</p>` : ''}
      </li>`,
    )
    .join('');
  if (!modal.open) return;
  openModal(`<div class="modal-body history">
    ${modalHead(`Histórico · ${esc(cli.nome)}`)}
    <div class="hist-summary">
      <div><strong>${feitas}</strong><span>${feitas === 1 ? 'tarefa concluída' : 'tarefas concluídas'}</span></div>
      <div><strong>${U.fmtDur(total)}</strong><span>tempo registrado</span></div>
      <div><strong>${items.filter((t) => t.notas?.trim()).length}</strong><span>com notas</span></div>
    </div>
    ${list ? `<ul class="hist-list">${list}</ul>` : '<p class="muted">Ainda não há tarefas concluídas, tempo ou notas para este cliente.</p>'}
  </div>`);
}

// ---------------------------------------------------------------------------
// Relatórios: quanto tempo (do cronômetro) foi para cada categoria, cliente e tarefa
// ---------------------------------------------------------------------------

const SEM_COR = '#94a3b8';
const MAX_FATIAS = 6; // acima disso a pizza fica ilegível: o resto vira "Outros"
const MAX_CORES_CLI = 8;

// Cor de cada cliente: posição fixa na lista (por nome) de todos os clientes, nunca pelo tempo do período.
const cliColor = (id) => {
  const i = [...S.clients].sort(U.byNome).findIndex((c) => c.id === id);
  return i >= 0 && i < MAX_CORES_CLI ? `var(--serie-${i + 1})` : SEM_COR;
};

// Para contar nos relatórios: tarefa fora da lista que leva o nome de um item dela junto de "aula", "curso"
// ou "estudo" (ex.: "Aula de inglês") conta como aquele item (Cursos → Inglês). Na lista do dia ela continua separada.
function contaComo(t) {
  const k = catById(t.categoriaId);
  if (allItens(k).length || isWork(t.categoriaId) || t.clienteId) return { cat: k, item: itemOf(t) };
  const txt = ` ${norm(`${t.titulo || ''} ${k?.nome || ''}`).replace(/[^a-z0-9]+/g, ' ')} `;
  if (!/ (aula|aulas|curso|cursos|estudo|estudar|estudos|licao|licoes) /.test(txt)) return { cat: k, item: null };
  for (const lk of S.categories) {
    const it = allItens(lk).find((i) => {
      const n = norm(i.nome).replace(/[^a-z0-9]+/g, ' ').trim();
      return n.length >= 3 && txt.includes(` ${n} `);
    });
    if (it) return { cat: lk, item: it };
  }
  return { cat: k, item: null };
}

function relRange() {
  const today = U.todayStr();
  if (S.relPeriodo === 'hoje') return { from: today, to: today, label: 'Hoje' };
  if (S.relPeriodo === 'ontem') {
    const d = U.addDays(today, -1);
    return { from: d, to: d, label: 'Ontem' };
  }
  if (S.relPeriodo === 'custom') {
    let [from, to] = [S.relDe || today, S.relAte || S.relDe || today];
    if (to < from) [from, to] = [to, from];
    if (U.addDays(from, 366) < to) to = U.addDays(from, 366); // até 1 ano por vez
    const dm = (d) => `${d.slice(8)}/${d.slice(5, 7)}${d.slice(0, 4) === today.slice(0, 4) ? '' : `/${d.slice(0, 4)}`}`;
    return { from, to, label: from === to ? U.fmtDiaCurto(from) : `${dm(from)} a ${dm(to)}` };
  }
  if (S.relPeriodo === 'mes') {
    const from = `${S.relMes}-01`;
    const to = U.addDays(`${U.addMonths(S.relMes, 1)}-01`, -1);
    return { from, to, label: U.fmtMes(S.relMes) };
  }
  return { from: U.addDays(today, -6), to: today, label: 'Últimos 7 dias' };
}

// Junta o que é pequeno demais em "Outros" e calcula a %.
function slices(map, total) {
  const all = [...map.values()].filter((x) => x.sec >= 1).sort((a, b) => b.sec - a.sec);
  let list = all;
  if (all.length > MAX_FATIAS) {
    const rest = all.slice(MAX_FATIAS - 1);
    list = [
      ...all.slice(0, MAX_FATIAS - 1),
      { key: '_outros', label: `Outros (${rest.length})`, cor: SEM_COR, sec: rest.reduce((a, x) => a + x.sec, 0) },
    ];
  }
  return list.map((x) => ({ ...x, pct: total ? (x.sec * 100) / total : 0 }));
}

const pctTxt = (p) => (p >= 10 || p === 0 ? `${Math.round(p)}%` : `${p.toFixed(1).replace('.', ',')}%`);
const tipOf = (x) => `${x.label}: ${U.fmtDur(x.sec)} (${pctTxt(x.pct)})`;

// Pizza em anel (SVG), com o total no meio. Passar o mouse numa fatia ou na legenda mostra o valor dela.
function donutHTML(id, items, total, clica = false) {
  const R = 80;
  const r = 57;
  const C = 100;
  const pt = (rad, a) => `${(C + rad * Math.sin(a)).toFixed(2)} ${(C - rad * Math.cos(a)).toFixed(2)}`;
  let a0 = 0;
  // A fatia também abre os dias, igual ao nome na legenda (a legenda é que fica no Tab do teclado).
  const abreFatia = (x) => (clica && x.key !== '_outros' ? ` data-action="rel-dias" data-ch="${id}" data-key="${esc(x.key)}"` : '');
  const paths = items
    .map((x) => {
      const attrs = `data-rk="${esc(`${id}:${x.key}`)}" fill="${esc(x.cor)}"${abreFatia(x)}`;
      if (items.length === 1) {
        return `<path ${attrs} fill-rule="evenodd" d="M ${pt(R, 0)} A ${R} ${R} 0 1 1 ${pt(R, Math.PI)} A ${R} ${R} 0 1 1 ${pt(R, 0)} Z M ${pt(r, 0)} A ${r} ${r} 0 1 0 ${pt(r, Math.PI)} A ${r} ${r} 0 1 0 ${pt(r, 0)} Z"><title>${esc(tipOf(x))}</title></path>`;
      }
      const a1 = a0 + (x.sec / total) * Math.PI * 2;
      const big = a1 - a0 > Math.PI ? 1 : 0;
      const d = `M ${pt(R, a0)} A ${R} ${R} 0 ${big} 1 ${pt(R, a1)} L ${pt(r, a1)} A ${r} ${r} 0 ${big} 0 ${pt(r, a0)} Z`;
      a0 = a1;
      return `<path ${attrs} d="${d}"><title>${esc(tipOf(x))}</title></path>`;
    })
    .join('');
  const abre = (x) => (clica && x.key !== '_outros' ? ` data-action="rel-dias" data-ch="${id}" data-key="${esc(x.key)}" role="button" tabindex="0" title="Ver os dias"` : '');
  const legend = items
    .map(
      (x) => `<li data-rk="${esc(`${id}:${x.key}`)}"${abre(x)}>
        <span class="sw" style="background:${esc(x.cor)}"></span>
        <span class="name">${esc(x.label)}</span>
        <span class="val">${U.fmtDur(x.sec)}</span>
        <span class="pct">${pctTxt(x.pct)}</span>${clica ? `<span class="go">${x.key !== '_outros' ? icon('right') : ''}</span>` : ''}
        <i class="lg-bar" style="--w:${(Math.max(0, Math.min(100, Number(x.pct) || 0)) / 100).toFixed(3)};--c:${esc(x.cor)}"></i>
      </li>`,
    )
    .join('');
  return `<div class="donut-wrap${clica ? ' clica' : ''}" data-chart="${id}">
    <div class="donut">
      <svg viewBox="0 0 200 200" role="img" aria-label="Gráfico de pizza">${paths}</svg>
      <div class="donut-center" data-total="${esc(U.fmtDur(total))}"><strong>${U.fmtDur(total)}</strong><span>total</span></div>
    </div>
    <ul class="legend">${legend}</ul>
  </div>`;
}

function viewRelatorios() {
  const today = U.todayStr();
  const { from, to, label } = relRange();
  const mes = S.relPeriodo === 'mes';
  const chip = (p, txt) =>
    `<button type="button" class="seg-tab${S.relPeriodo === p ? ' on' : ''}" data-action="rel-periodo" data-p="${p}">${txt}</button>`;
  const head = `
  <header class="page-head">
    <div class="daynav">
      ${mes ? `<button type="button" class="icon-btn" data-action="rel-mes" data-n="-1" aria-label="Mês anterior">${icon('left')}</button>` : ''}
      <div class="daynav-title"><span class="eyebrow">Relatórios · ${agoraHTML()}</span><h1>${esc(label)}</h1></div>
      ${mes && S.relMes < today.slice(0, 7) ? `<button type="button" class="icon-btn" data-action="rel-mes" data-n="1" aria-label="Próximo mês">${icon('right')}</button>` : ''}
    </div>
  </header>
  <nav class="seg-tabs rel-per" aria-label="Período">${chip('ontem', 'Ontem')}${chip('hoje', 'Hoje')}${chip('semana', '7 dias')}${chip('mes', 'Mês')}${chip('custom', 'Outro')}</nav>
  ${
    S.relPeriodo === 'custom'
      ? `<div class="card rel-datas">
      <label class="field"><span>De</span><input type="date" value="${from}" data-rel-data="relDe"></label>
      <label class="field"><span>Até</span><input type="date" value="${to}" data-rel-data="relAte"></label>
      <p class="muted sm">Para ver um dia só, coloque a mesma data nos dois.</p>
    </div>`
      : ''
  }`;

  if (!ensureRange(from, to)) return head + loading();

  // Tarefa conjunta: a hora em que vários rodaram juntos conta uma vez, dividida entre eles.
  const P = partilha();
  const tasks = [];
  const porDia = [];
  for (let d = from; d <= to; d = U.addDays(d, 1)) {
    const v = visible(S.days[d] || []);
    tasks.push(...v);
    porDia.push({ d, sec: sumReal(v, P) });
  }
  const timed = tasks.filter((t) => elapsed(t) >= 1);
  const total = sumReal(timed, P);
  const naoFeitas = tasks.filter((t) => t.naoFeito);
  const perdido = sumDesperdicio(naoFeitas);
  const nfCard = naoFeitoCard(naoFeitas, perdido);

  if (total < 60) {
    return `${head}${
      naoFeitas.length
        ? `<div class="rel-grid">${nfCard}</div>`
        : emptyState(
            'Ainda não há tempo registrado neste período',
            'Aperte o play nas tarefas da tela Hoje para cronometrar. O tempo de cada tarefa entra aqui, separado por categoria e por cliente.',
          )
    }`;
  }

  // Por categoria
  const cats = new Map();
  for (const t of timed) {
    const c = contaComo(t).cat;
    const key = c ? c.id : '_sem';
    const x = cats.get(key) || { key, label: c ? c.nome : 'Sem categoria', cor: c ? c.cor : SEM_COR, sec: 0 };
    x.sec += tempoReal(t, P);
    cats.set(key, x);
  }

  // Por cliente (só Trabalho)
  const wid = workCatId();
  const wnome = esc(catById(wid)?.nome || 'Trabalho');
  const work = timed.filter((t) => wid && t.categoriaId === wid);
  const workTotal = sumReal(work, P);
  const temConj = work.some((t) => P.has(t));
  const clis = new Map();
  for (const t of work) {
    const c = cliById(t.clienteId);
    const key = c ? c.id : '_sem';
    const x = clis.get(key) || { key, label: c ? c.nome : 'Sem cliente', cor: c ? cliColor(c.id) : SEM_COR, sec: 0 };
    x.sec += tempoReal(t, P);
    clis.set(key, x);
  }

  const dias = porDia.filter((x) => x.d <= today).length || 1;
  const comTempo = porDia.filter((x) => x.sec >= 60).length;
  const feitas = timed.filter((t) => t.concluido).length;
  // Barras por dia (7 dias ou mês)
  let barras = '';
  if (from !== to) {
    const longo = porDia.length > 7;
    const max = Math.max(...porDia.map((x) => x.sec), 1);
    barras = `<div class="day-bars${longo ? ' mes' : ''}">
        ${porDia
          .map((x) => {
            const dnum = Number(x.d.slice(8));
            const lbl = longo ? (dnum === 1 || dnum % 5 === 0 ? dnum : '') : U.DIAS_CURTO[U.weekdayOf(x.d)];
            const tip = `${U.fmtDiaCurto(x.d)}: ${U.fmtDur(x.sec)}`;
            return `<button type="button" class="day-bar${x.d === today ? ' today' : ''}" data-action="cal-open" data-date="${x.d}" title="${esc(tip)}" aria-label="${esc(tip)}">
              <span class="bar-area"><i style="height:${x.sec >= 60 ? Math.max(3, (x.sec * 100) / max) : 0}%">${x.sec >= 60 ? `<b class="bar-val">${barTxt(x.sec, longo)}</b>` : ''}</i></span>
              <small>${lbl}</small>
            </button>`;
          })
          .join('')}
      </div>
      <p class="rel-hero-d">Maior dia: <strong>${U.fmtDur(max)}</strong> · toque numa barra para abrir o dia</p>`;
  }

  // Em cima: um número grande (o tempo do período) com as barras dos dias; embaixo, três números pequenos.
  const hero = `<section class="hero-g rel-hero">
      <span class="rel-hero-l">Tempo registrado</span>
      <strong class="rel-hero-v">${U.fmtDur(total)}</strong>
      ${from === to ? '' : `<p class="rel-hero-s">Média de <strong>${U.fmtDur(total / dias)}</strong> por dia · ${comTempo} de ${dias} dia${dias === 1 ? '' : 's'} com tempo</p>`}
      ${barras}
    </section>`;
  const kpi = (v, l, w, cls = '') =>
    `<div class="rel-kpi${cls}"><strong>${v}</strong><span>${l}</span>${w == null ? '' : `<i class="rel-kpi-bar"><b style="--w:${Math.max(0, Math.min(1, w || 0)).toFixed(3)}"></b></i>`}</div>`;
  const kpis = [
    kpi(`${feitas}<small> de ${timed.length}</small>`, `concluída${feitas === 1 ? '' : 's'}`, timed.length ? feitas / timed.length : 0),
    wid ? kpi(pctTxt((workTotal * 100) / total), `em ${wnome}`, workTotal / total) : '',
    naoFeitas.length ? kpi(perdido >= 60 ? U.fmtDur(perdido) : naoFeitas.length, perdido >= 60 ? 'desperdiçado' : `não feita${naoFeitas.length > 1 ? 's' : ''}`, null, ' nf') : '',
  ].join('');

  const cliCard = !wid
    ? ''
    : `<section class="card rel-card">
      <h2 class="card-title">${icon('clientes')}Por cliente<small class="muted">${wnome}</small></h2>
      ${
        workTotal >= 60
          ? donutHTML('cli', slices(clis, workTotal), workTotal, true) +
            (temConj ? `<p class="muted sm rel-cj">${icon('corrente')}Tarefa conjunta: o tempo em que vários clientes rodaram juntos entra dividido entre eles.</p>` : '')
          : `<p class="muted sm">Nenhum tempo em ${wnome} neste período. Ligue o cronômetro nas tarefas com cliente para ver a divisão aqui.</p>`
      }
    </section>`;

  // Por item de cada lista (ex.: Cursos → Inglês, Fotografia…)
  const listaCards = S.categories
    .filter((k) => allItens(k).length)
    .map((k) => {
      const its = timed.filter((t) => contaComo(t).cat?.id === k.id);
      const tot = sumReal(its, P);
      if (tot < 60) return '';
      const m = new Map();
      its.forEach((t) => {
        const it = contaComo(t).item;
        const key = it ? it.id : '_sem';
        const x = m.get(key) || { key, label: it ? it.nome : 'Sem escolher', cor: it ? `var(--serie-${(allItens(k).indexOf(it) % MAX_CORES_CLI) + 1})` : SEM_COR, sec: 0 };
        x.sec += tempoReal(t, P);
        m.set(key, x);
      });
      return `<section class="card rel-card">
        <h2 class="card-title"><i class="dot" style="--c:${k.cor}"></i>${esc(k.nome)}</h2>
        ${donutHTML(`it${k.id}`, slices(m, tot), tot, true)}
      </section>`;
    })
    .join('');

  return `${head}
  ${hero}
  <div class="rel-kpis">${kpis}</div>
  <div class="rel-grid">
    <section class="card rel-card">
      <h2 class="card-title">${icon('categorias')}Por categoria</h2>
      ${donutHTML('cat', slices(cats, total), total)}
    </section>
    ${cliCard}
    ${listaCards}
    ${nfCard}
    ${seuDiaCard(from, to)}
  </div>`;
}

// Número em cima da barra: "4h30" (7 dias) ou "4,5" horas (mês, barras finas).
function barTxt(sec, longo) {
  const min = Math.round(sec / 60);
  if (longo) {
    const h = min / 60;
    return h >= 10 ? `${Math.round(h)}` : h.toFixed(1).replace('.', ',').replace(',0', '');
  }
  return min < 60 ? `${min}min` : `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, '0') : ''}`;
}

// Pop-up de um cliente, item ou parte do "Seu dia": cada dia do período (mais recente em cima), com as horas.
function openRelDias(ch, key) {
  const { from, to, label } = relRange();
  const today = U.todayStr();
  const ult = to < today ? to : today;
  const linhas = [];
  let titulo = '';
  let cor = SEM_COR;
  const unicos = (l) => [...new Set(l.filter(Boolean))].join(' · ');
  const P = partilha();
  const porTarefa = (pred, det) => {
    for (let d = ult; d >= from; d = U.addDays(d, -1)) {
      const ts = visible(S.days[d] || []).filter((t) => elapsed(t) >= 1 && pred(t));
      const sec = sumReal(ts, P);
      if (sec < 60) continue;
      // Tarefa conjunta: quanto foi junto e com quem (aqui entra só a parte dividida).
      const cj = ts.reduce((a, t) => a + (P.get(t)?.seg || 0), 0);
      const com = new Set(ts.flatMap((t) => [...(P.get(t)?.trechos.values() || [])].flatMap((tr) => [...tr.com].map(nomeCurto))));
      linhas.push({ d, sec, det: unicos(ts.map(det)), cj: cj >= 60 ? { seg: cj, com: [...com].filter(Boolean) } : null });
    }
  };
  if (ch === 'cli') {
    const wid = workCatId();
    const c = cliById(key);
    titulo = c ? c.nome : 'Sem cliente';
    cor = c ? cliColor(c.id) : SEM_COR;
    porTarefa((t) => t.categoriaId === wid && (cliById(t.clienteId)?.id || '_sem') === key, (t) => t.servico || t.titulo);
  } else if (ch.startsWith('it')) {
    const k = catById(ch.slice(2));
    const it = allItens(k).find((i) => i.id === key);
    titulo = `${k?.nome || ''} • ${it ? it.nome : 'Sem escolher'}`;
    cor = k?.cor || SEM_COR;
    porTarefa((t) => contaComo(t).cat?.id === k?.id && (contaComo(t).item?.id || '_sem') === key, (t) => t.servico || (norm(t.titulo) === norm(it?.nome || '') ? '' : t.titulo));
  } else if (ch === 'dia') {
    const parte = SEU_DIA.find(([k]) => k === key);
    const c = key.startsWith('c') ? catById(key.slice(1)) : null;
    titulo = parte ? parte[1] : c ? c.nome : 'Sem categoria';
    cor = parte ? parte[2] : c ? c.cor : SEM_COR;
    for (let d = ult; d >= from; d = U.addDays(d, -1)) {
      const r = seuDiaDoDia(d);
      if (!r || r.vazio) continue;
      const min = parte ? r.g[key] : r.cat.get(key.slice(1)) || 0;
      if (min < 1) continue;
      let det = '';
      if (key === 'desperdicado') det = r.nf.map((t) => `${nomeTxt(t)}${t.horario ? ` (${t.horario})` : ''}`).join(' · ');
      else if (key === 'acordou') det = r.first != null ? `1ª tarefa às ${minTxt(r.first)}` : 'Nada cronometrado';
      else if (key === 'entre') {
        const ps = r.pausas.filter(([x, y]) => y - x >= 1);
        det = ps.slice(0, 6).map(([x, y]) => `${minTxt(x)}–${minTxt(y)}`).join(' · ') + (ps.length > 6 ? ` +${ps.length - 6}` : '');
      } else if (key === 'lazer' && r.last != null) det = `Última tarefa até ${minTxt(r.last)}`;
      // Por que deu menos que a conta de cabeça: o que foi marcado com X e o tempo sem horário saem daqui.
      const tr = r.tirou?.[key];
      if (tr) {
        const extra = [
          tr.x >= 1 && `menos ${U.fmtDur(tr.x * 60)} de tarefa com X (foi para Desperdiçado)`,
          tr.solto >= 1 && `menos ${U.fmtDur(tr.solto * 60)} de tarefa feita sem horário`,
        ].filter(Boolean);
        if (extra.length) det = [det, ...extra].filter(Boolean).join(' · ');
      }
      linhas.push({ d, sec: min * 60, det });
    }
  }
  const total = linhas.reduce((s, x) => s + x.sec, 0);
  openModal(`<div class="modal-body rel-dias" style="--c:${cor}">
    ${modalHead(`<i class="dot"></i>${esc(titulo)}`)}
    <p class="muted sm">${esc(label)} · ${linhas.length} dia${linhas.length === 1 ? '' : 's'}${total >= 60 ? ` · <strong>${U.fmtDur(total)}</strong> no total` : ''}</p>
    ${
      linhas.length
        ? `<ul class="rd-lista">${linhas
            .map(
              (x) => `<li><div class="rd-txt"><strong>${esc(U.fmtDiaCurto(x.d))}</strong>${x.det ? `<small class="muted">${esc(x.det)}</small>` : ''}${
                x.cj ? `<small class="rd-cj">${icon('corrente')}${U.fmtDur(x.cj.seg)} junto com ${esc(x.cj.com.join(', ') || 'outras')} (entra dividido)</small>` : ''
              }</div>
              <span class="rd-h">${U.fmtDur(x.sec)}</span>
              <button type="button" class="btn ghost sm" data-action="dia-abrir" data-date="${x.d}">Ir para o dia</button></li>`,
            )
            .join('')}</ul>`
        : '<p class="muted">Nada neste período.</p>'
    }
  </div>`);
}

// Não feito (X): quanto tempo planejado ficou sem fazer, por categoria, e quais tarefas.
function naoFeitoCard(lista, perdido) {
  if (!lista.length) return '';
  const m = new Map();
  for (const t of lista) {
    const c = catById(t.categoriaId);
    const key = c ? c.id : '_sem';
    const x = m.get(key) || { nome: c ? c.nome : 'Sem categoria', cor: c ? c.cor : SEM_COR, sec: 0, n: 0 };
    x.sec += desperdicio(t);
    x.n += 1;
    m.set(key, x);
  }
  const cats = [...m.values()].sort((a, b) => b.sec - a.sec || b.n - a.n);
  const max = cats[0]?.sec || 1;
  const tarefas = [...lista].sort((a, b) => (b.data + (b.horario || '')).localeCompare(a.data + (a.horario || ''))).slice(0, 8);
  return `<section class="card rel-card nf-card">
    <h2 class="card-title">${icon('x')}Não feito <small class="muted">(tempo desperdiçado)</small></h2>
    <p class="nf-total"><strong>${perdido >= 60 ? U.fmtDur(perdido) : '—'}</strong><span>${lista.length} tarefa${lista.length > 1 ? 's' : ''} marcada${lista.length > 1 ? 's' : ''} com X</span></p>
    <ul class="task-bars">${cats
      .map(
        (x) => `<li>
        <div class="tb-head"><span class="name"><i class="dot" style="--c:${x.cor}"></i>${esc(x.nome)} <small class="muted">· ${x.n}x</small></span>
        <span class="val">${x.sec >= 60 ? U.fmtDur(x.sec) : '—'}</span></div>
        <span class="tb-track"><i style="width:${x.sec >= 60 ? Math.max(1.5, (x.sec * 100) / max) : 0}%;background:var(--danger)"></i></span>
      </li>`,
      )
      .join('')}</ul>
    <ul class="nf-lista">${tarefas
      .map((t) => `<li><span>${esc(t.titulo)}</span><small class="muted">${esc(U.fmtDiaCurto(t.data))}${t.horario ? ` · ${esc(t.horario)}` : ''}${desperdicio(t) >= 60 ? ` · ${U.fmtDur(desperdicio(t))}` : ''}</small></li>`)
      .join('')}</ul>
    <p class="muted sm">Conta o horário planejado de cada tarefa marcada com X (menos o que chegou a ser cronometrado).</p>
  </section>`;
}

// "Seu dia": do acordar ao dormir (o sono não conta), quanto foi marcado e onde ficou sem marcação.
// Do acordar até a 1ª tarefa: "Acordou → 1ª tarefa". Buracos entre tarefas: pausa.
// Depois da última tarefa: sem marcação, provavelmente lazer.
// O tempo com cronômetro aparece dividido por categoria (Trabalho, Cursos, Religião...), na cor de cada uma.
// As faixas sem marcação ficam em tons de cinza, para não confundir com as categorias.
const SEU_DIA = [
  ['desperdicado', 'Tempo desperdiçado (marcado com X)', '#ef4444'],
  ['acordou', 'Acordou → 1ª tarefa', '#64748b'],
  ['entre', 'Pausa entre tarefas', '#94a3b8'],
  ['lazer', 'Depois da última tarefa (provavelmente lazer)', '#cbd5e1'],
];

// A conta de um dia (minutos): marcado, desperdiçado, acordou → 1ª tarefa, pausas e depois da última.
// null = dia que não entra (ainda não chegou); { vazio: true } = nada marcado.
function seuDiaDoDia(d) {
  const p = S.profile;
  const W0 = U.toMin(p.acordar || '07:00');
  let W1 = U.toMin(p.dormir || '23:30');
  if (W1 <= W0) W1 += 1440;
  const today = U.todayStr();
  if (d > today) return null;
  const end = d === today ? Math.min(U.nowMin(), W1) : W1;
  if (end <= W0) return null;
  const base = U.parseYmd(d).getTime();
  const iv = [];
  let solto = 0; // tempo sem horário (cronômetro antigo, sem sessões)
  const brutoCat = new Map(); // minutos de cada categoria no dia, para dividir o marcado
  const somaCat = (t, m) => {
    const k = contaComo(t).cat?.id || '_sem';
    brutoCat.set(k, (brutoCat.get(k) || 0) + m);
  };
  for (const t of visible(S.days[d] || [])) {
    const ss = (t.sessoes || []).filter((s) => s.i);
    if (!ss.length) {
      solto += elapsed(t) / 60;
      somaCat(t, elapsed(t) / 60);
      continue;
    }
    for (const s of ss) {
      const a = Math.max(W0, (s.i - base) / 60_000);
      const b = Math.min(end, ((s.f || Date.now()) - base) / 60_000);
      if (b > a) {
        iv.push([a, b]);
        somaCat(t, b - a);
      }
    }
  }
  iv.sort((x, y) => x[0] - y[0]);
  const merged = [];
  for (const x of iv) {
    const last = merged[merged.length - 1];
    if (last && x[0] <= last[1]) last[1] = Math.max(last[1], x[1]);
    else merged.push([...x]);
  }
  // Blocos marcados com X: o horário planejado deles vira tempo desperdiçado.
  const xs = [];
  const nf = [];
  for (const t of visible(S.days[d] || [])) {
    if (!t.naoFeito) continue;
    nf.push(t);
    if (!t.horario || t.fimAberto) continue;
    const a = Math.max(W0, U.toMin(t.horario));
    const b = Math.min(end, U.toMin(t.horario) + duracao(t));
    if (b > a) xs.push([a, b]);
  }
  // Dia sem nada marcado não entra (senão o dia inteiro vira "sem marcação").
  if (!merged.length && solto < 1 && !xs.length) return { vazio: true };
  const marcado = merged.reduce((a, [s, e]) => a + e - s, 0);
  const first = merged.length ? merged[0][0] : end;
  const lastEnd = merged.length ? merged[merged.length - 1][1] : end;
  const g = {
    marcado,
    acordou: Math.max(0, Math.min(first, end) - W0),
    entre: merged.slice(1).reduce((a, x, k) => a + x[0] - merged[k][1], 0),
    lazer: Math.max(0, end - lastEnd),
    desperdicado: 0,
  };
  // O X tira tempo de onde ele caiu (manhã, entre tarefas, depois da última...), nunca do que foi cronometrado.
  const sobrep = (a, b) => (b > a ? xs.reduce((s, [x, y]) => s + Math.max(0, Math.min(y, b) - Math.max(x, a)), 0) : 0);
  const xu = [];
  for (const x of xs.sort((p1, q) => p1[0] - q[0])) {
    const l = xu[xu.length - 1];
    if (l && x[0] <= l[1]) l[1] = Math.max(l[1], x[1]);
    else xu.push([...x]);
  }
  xs.splice(0, xs.length, ...xu);
  const pausas = merged.slice(1).map((x, k) => [merged[k][1], x[0]]);
  const regioes = {
    acordou: [[W0, Math.min(first, end)]],
    entre: pausas,
    lazer: [[lastEnd, end]],
  };
  // Quanto saiu de cada parte e por quê (aparece no detalhe de cada dia, para a conta fazer sentido).
  const tirou = { acordou: { x: 0, solto: 0 }, entre: { x: 0, solto: 0 }, lazer: { x: 0, solto: 0 } };
  for (const [k, lista] of Object.entries(regioes)) {
    const tira = Math.min(g[k], lista.reduce((s, [a, b]) => s + sobrep(a, b), 0));
    g[k] -= tira;
    g.desperdicado += tira;
    tirou[k].x = tira;
  }
  // Tempo sem horário: entra como marcado e sai do que estava sem marcação.
  for (const k of ['lazer', 'entre', 'acordou']) {
    const tira = Math.min(solto, g[k]);
    g[k] -= tira;
    g.marcado += tira;
    solto -= tira;
    tirou[k].solto = tira;
  }
  // O marcado do dia, dividido entre as categorias na proporção do cronômetro de cada uma.
  const cat = new Map();
  const bruto = [...brutoCat.values()].reduce((a, b) => a + b, 0);
  if (bruto > 0) for (const [k, m] of brutoCat) cat.set(k, (g.marcado * m) / bruto);
  return { g, cat, first: merged.length ? merged[0][0] : null, last: merged.length ? lastEnd : null, pausas, nf, tirou };
}

function seuDiaCard(from, to) {
  const p = S.profile;
  const tot = Object.fromEntries([['marcado'], ...SEU_DIA].map(([k]) => [k, 0]));
  const porCat = new Map(); // id da categoria → segundos com cronômetro
  let dias = 0;
  let vazios = 0;
  for (let d = from; d <= to; d = U.addDays(d, 1)) {
    const r = seuDiaDoDia(d);
    if (!r) continue;
    if (r.vazio) {
      vazios++;
      continue;
    }
    dias++;
    for (const k in r.g) tot[k] += r.g[k] * 60;
    for (const [k, m] of r.cat) porCat.set(k, (porCat.get(k) || 0) + m * 60);
  }
  const soma = Object.values(tot).reduce((a, b) => a + b, 0);
  if (!dias || soma < 60) return '';
  const cats = [...porCat.entries()]
    .map(([id, sec]) => {
      const c = catById(id);
      return { key: `c${id}`, label: c ? c.nome : 'Sem categoria', cor: c ? c.cor : '#78716c', sec };
    })
    .sort((a, b) => b.sec - a.sec);
  const resto = SEU_DIA.map(([key, label, cor]) => ({ key, label, cor, sec: tot[key] }));
  const items = [...cats, ...resto].filter((x) => x.sec >= 1).map((x) => ({ ...x, pct: (x.sec * 100) / soma }));
  return `<section class="card rel-card">
    <h2 class="card-title">${icon('horarios')}Seu dia <small class="muted">(acordado${dias > 1 ? `, ${dias} dias` : ''} · toque para ver os dias)</small></h2>
    ${donutHTML('dia', items, soma, true)}
    <p class="muted sm">Das ${esc(p.acordar || '07:00')} às ${esc(p.dormir || '23:30')}; o sono não entra.${dias > 1 ? ` Com cronômetro, por dia: <strong>${U.fmtDur(tot.marcado / dias)}</strong>.` : ''}${vazios ? ` ${vazios} dia${vazios > 1 ? 's' : ''} sem nada marcado ${vazios > 1 ? 'ficaram' : 'ficou'} de fora.` : ''} Mude os horários nos <a href="#/ajustes">Ajustes</a>.</p>
  </section>`;
}

// Destaca a fatia (e a linha da legenda) sob o mouse e mostra o valor dela no meio da pizza.
function relHover(e) {
  const el = e.target.closest?.('[data-rk]');
  document.querySelectorAll('.donut-wrap.hl').forEach((w) => {
    if (el && w.contains(el)) return;
    w.classList.remove('hl');
    w.querySelectorAll('.on').forEach((x) => x.classList.remove('on'));
    const c = w.querySelector('.donut-center');
    c.innerHTML = `<strong>${c.dataset.total}</strong><span>total</span>`;
  });
  if (!el) return;
  const wrap = el.closest('.donut-wrap');
  const key = el.dataset.rk;
  wrap.classList.add('hl');
  wrap.querySelectorAll('[data-rk]').forEach((x) => x.classList.toggle('on', x.dataset.rk === key));
  const li = wrap.querySelector(`li[data-rk="${CSS.escape(key)}"]`);
  if (li) {
    wrap.querySelector('.donut-center').innerHTML = `<strong>${li.querySelector('.val').textContent}</strong><span>${esc(
      li.querySelector('.name').textContent,
    )} · ${li.querySelector('.pct').textContent}</span>`;
  }
}
document.addEventListener('pointerover', relHover);

// ---------------------------------------------------------------------------
// Importar e exportar (arquivo .json no formato "rotina-import"; o formato está no README)
// ---------------------------------------------------------------------------

const norm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();

const DIA_CODIGO = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
const DIA_NOMES = {
  dom: 0, domingo: 0,
  seg: 1, segunda: 1, 'segunda-feira': 1,
  ter: 2, terca: 2, 'terca-feira': 2,
  qua: 3, quarta: 3, 'quarta-feira': 3,
  qui: 4, quinta: 4, 'quinta-feira': 4,
  sex: 5, sexta: 5, 'sexta-feira': 5,
  sab: 6, sabado: 6,
};

// Aceita [1,3,5], ["seg","qua"], "seg, qua, sex", "todos", "uteis", "fds". Retorna null se não entender.
function parseDias(v) {
  const list = Array.isArray(v) ? v : String(v ?? '').split(/[,;]+/);
  const out = new Set();
  for (const raw of list) {
    if (typeof raw === 'number') {
      if (raw >= 0 && raw <= 6) out.add(raw);
      else return null;
      continue;
    }
    const k = norm(raw);
    if (!k) continue;
    if (['todos', 'todos os dias', 'diario', 'diariamente'].includes(k)) [0, 1, 2, 3, 4, 5, 6].forEach((d) => out.add(d));
    else if (['uteis', 'dias uteis', 'seg-sex', 'seg a sex'].includes(k)) [1, 2, 3, 4, 5].forEach((d) => out.add(d));
    else if (['fds', 'fim de semana', 'fins de semana'].includes(k)) [0, 6].forEach((d) => out.add(d));
    else if (Object.hasOwn(DIA_NOMES, k)) out.add(DIA_NOMES[k]);
    else if (/^[0-6]$/.test(k)) out.add(Number(k));
    else return null;
  }
  return out.size ? [...out].sort() : null;
}

// "6:30", "06:30", "6h30", "18h" -> "06:30" / "18:00". Retorna null se não for um horário.
function parseHora(v) {
  if (v == null || v === '') return null;
  const m = String(v).trim().toLowerCase().match(/^(\d{1,2})\s*(?::|h)\s*(\d{2})?\s*$/) || String(v).trim().match(/^(\d{1,2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

const isCor = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c.trim());
const numOuNull = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.round(Number(v))));
const hashId = (s) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

// Lê o arquivo e monta o plano do que vai entrar, sem gravar nada ainda.
// Limites do arquivo de importação: quantidade de itens e tamanho de cada texto.
// Um arquivo enorme ou com textos gigantes gastaria a cota do banco e poderia parar no meio.
const IMP_MAX = 20000;
const IMP_TEXTO = { notas: 100000, texto: 300000, observacoes: 5000, itens: 5000, lista: 5000, subtarefas: 5000, servicos: 5000, dias: 500, diasDaSemana: 500 };
function podaImport(data) {
  const LISTAS = ['categorias', 'clientes', 'rotina', 'tarefas', 'diario'];
  const total = LISTAS.reduce((n, k) => n + (Array.isArray(data[k]) ? data[k].length : 0), 0);
  if (total > IMP_MAX) throw new Error(`Arquivo grande demais: ${total} itens (o limite é ${IMP_MAX} por vez). Divida em partes.`);
  const out = { ...data };
  for (const k of LISTAS) {
    if (!Array.isArray(data[k])) continue;
    out[k] = data[k].map((it) => {
      if (typeof it === 'string') return it.slice(0, 300);
      if (!it || typeof it !== 'object' || Array.isArray(it)) return it;
      const o = Object.create(null);
      for (const [c, v] of Object.entries(it)) {
        if (typeof v === 'string') o[c] = v.slice(0, IMP_TEXTO[c] || 300);
        else if (Array.isArray(v)) o[c] = v.slice(0, 300).map((x) => (typeof x === 'string' ? x.slice(0, 200) : x));
        else o[c] = v;
      }
      return o;
    });
  }
  return out;
}

async function planImport(data) {
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data.trim().replace(/^```(?:json)?\s*|```\s*$/g, ''));
    } catch {
      throw new Error('O conteúdo não é um arquivo de importação válido (JSON).');
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Arquivo de importação inválido.');
  data = podaImport(data);

  const plan = { cats: [], clis: [], upd: [], recs: [], tasks: [], diario: [], grupos: [], avisos: [], erros: [] };
  const catMap = new Map(ativas().map((c) => [norm(c.nome), c]));
  const cliMap = new Map(S.clients.map((c) => [norm(c.nome), c]));
  let ordem = S.categories.length ? Math.max(...S.categories.map((c) => c.ordem ?? 0)) + 1 : 0;

  const getCat = (nome, cor) => {
    if (!String(nome ?? '').trim()) return null;
    let c = catMap.get(norm(nome));
    if (!c) {
      c = { id: U.newId(), nome: String(nome).trim(), cor: isCor(cor) ? cor.trim() : PALETA[(S.categories.length + plan.cats.length) % PALETA.length], ordem: ordem++ };
      catMap.set(norm(nome), c);
      plan.cats.push(c);
    }
    return c;
  };
  const getCli = (nome, catNome, obs) => {
    if (!String(nome ?? '').trim()) return null;
    let c = cliMap.get(norm(nome));
    if (!c) {
      const cat = getCat(catNome || 'Trabalho');
      c = { id: U.newId(), nome: String(nome).trim(), categoriaId: cat.id, observacoes: String(obs ?? '').trim() };
      cliMap.set(norm(nome), c);
      plan.clis.push(c);
    }
    return c;
  };
  const aviso = (it) => ({
    aviso: it.aviso === false || norm(it.aviso) === 'nao' ? false : true,
    avisoAntes: numOuNull(it.avisoAntes ?? it.avisarAntes),
  });

  // Mudança num cadastro que já existe (lista, serviços, situação): vira um "update".
  const upd = (col, x, data, rotulo) => {
    const novo = plan.cats.includes(x) || plan.clis.includes(x);
    const mudou = Object.entries(data).filter(([k, v]) => JSON.stringify(x[k] ?? null) !== JSON.stringify(v));
    if (!mudou.length) return;
    const patch = Object.fromEntries(mudou);
    if (novo) return Object.assign(x, patch);
    const u = plan.upd.find((y) => y.id === x.id);
    if (u) Object.assign(u.data, patch);
    else plan.upd.push({ col, id: x.id, nome: x.nome, rotulo, data: patch });
  };
  const listaTxt = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,;\n]+/) : []).map((x) => String(x).trim()).filter(Boolean);
  // Estado do cadastro já com o que está para mudar.
  const atual = (x) => ({ ...x, ...(plan.upd.find((y) => y.id === x.id)?.data || {}) });

  for (const c of Array.isArray(data.categorias) ? data.categorias : []) {
    const nome = typeof c === 'string' ? c : c?.nome;
    const cat = getCat(nome, c?.cor);
    if (!cat) { plan.erros.push('Categoria sem nome ignorada.'); continue; }
    // Ícone: só vale um da lista do app, e só entra em categoria criada por esta importação.
    if (plan.cats.includes(cat) && CAT_ICONES.some(([id]) => id === c?.icone)) cat.icone = c.icone;
    const itens = listaTxt(c?.itens ?? c?.lista);
    const subs = listaTxt(c?.subtarefas);
    if (itens.length || subs.length) {
      const old = allItens(atual(cat));
      const novos = itens.filter((n) => !old.some((o) => norm(o.nome) === norm(n))).map((n) => ({ id: U.newId(), nome: n }));
      // Item que estava oculto e voltou na lista: aparece de novo.
      const lista = old.map((o) => (o.oculto && itens.some((n) => norm(n) === norm(o.nome)) ? { id: o.id, nome: o.nome } : o));
      const sub2 = [...subsOf(atual(cat))];
      subs.forEach((x) => sub2.some((y) => norm(y) === norm(x)) || sub2.push(x));
      upd('categories', cat, { itens: [...lista, ...novos], subtarefas: sub2 }, 'lista');
    }
  }
  for (const c of Array.isArray(data.clientes) ? data.clientes : []) {
    const nome = typeof c === 'string' ? c : c?.nome;
    const cli = getCli(nome, c?.categoria, c?.observacoes);
    if (!cli) { plan.erros.push('Cliente sem nome ignorado.'); continue; }
    if (typeof c !== 'object') continue;
    const d = {};
    const servs = listaTxt(c.servicos);
    if (servs.length) {
      const all = [...servicosOf(atual(cli))];
      servs.forEach((x) => all.some((y) => norm(y) === norm(x)) || all.push(x));
      d.servicos = all;
    }
    if (c.status != null) d.status = norm(c.status).startsWith('final') ? 'finalizado' : 'ativo';
    if (c.soFinanceiro != null) d.soFinanceiro = !!c.soFinanceiro;
    if (c.pedeNome != null) d.pedeNome = !!c.pedeNome;
    upd('clients', cli, d, 'cadastro');
  }
  // Itens das listas como vão ficar (para achar "item" na rotina e nas tarefas).
  const itensDe = (cat) => allItens(atual(cat));

  const recKeys = new Set();
  const recKey = (r) => [norm(r.titulo), r.categoriaId, r.clienteId || '', r.horario, r.repete === 'mes' ? `m${r.diaDoMes}` : r.repete === 'ciclo' ? `c${r.cicloDias}@${r.cicloInicio}` : (r.diasDaSemana || []).join(',')].join('|');
  S.recurring.forEach((r) => recKeys.add(recKey(r)));
  for (const it of Array.isArray(data.rotina) ? data.rotina : []) {
    const titulo = String(it?.titulo ?? '').trim();
    const rotulo = titulo || '(sem título)';
    if (!titulo) { plan.erros.push('Tarefa fixa sem título ignorada.'); continue; }
    const ciclo = norm(it.repete) === 'ciclo';
    const mensal = !ciclo && (norm(it.repete) === 'mes' || it.diaDoMes != null);
    const diaDoMes = Math.round(Number(it.diaDoMes));
    if (mensal && !(diaDoMes >= 1 && diaDoMes <= 31)) { plan.erros.push(`“${rotulo}”: dia do mês inválido.`); continue; }
    const cicloDias = Math.round(Number(it.cicloDias));
    const cicloInicio = String(it.cicloInicio ?? '');
    if (ciclo && !(cicloDias >= 1 && cicloDias <= 60 && DATA_YMD.test(cicloInicio) && !Number.isNaN(Date.parse(`${cicloInicio}T12:00:00Z`)))) { plan.erros.push(`“${rotulo}”: escala inválida.`); continue; }
    const dias = mensal || ciclo ? [] : parseDias(it.dias ?? it.diasDaSemana);
    if (!dias) { plan.erros.push(`“${rotulo}”: dias da semana não entendidos (${JSON.stringify(it.dias ?? '')}).`); continue; }
    const horario = parseHora(it.horario);
    if (!horario) { plan.erros.push(`“${rotulo}”: na rotina o horário é obrigatório.`); continue; }
    if (!it.categoria) plan.avisos.push(`“${rotulo}”: sem categoria, ficou em “Geral”.`);
    const cat = getCat(it.categoria || 'Geral');
    const cli = getCli(it.cliente, it.categoria);
    const item = it.item ? itensDe(cat).find((x) => norm(x.nome) === norm(it.item)) : null;
    if (it.item && !item) plan.avisos.push(`“${rotulo}”: “${it.item}” não está na lista de ${cat.nome}.`);
    const aberto = !!(it.semFim ?? it.fimAberto);
    const r = {
      id: U.newId(), titulo, categoriaId: cat.id, clienteId: cli?.id || null, itemId: item?.id || null,
      repete: mensal ? 'mes' : ciclo ? 'ciclo' : 'semana', diaDoMes: mensal ? diaDoMes : null, diasDaSemana: dias,
      cicloDias: ciclo ? cicloDias : null, cicloInicio: ciclo ? cicloInicio : null, sobre: it.sobre === true, painel: it.painel === true,
      horario, duracao: aberto ? null : numOuNull(it.duracao), fimAberto: aberto, ...aviso(it), ativo: true, inicio: U.todayStr(),
    };
    const k = recKey(r);
    r._duplicada = recKeys.has(k);
    recKeys.add(k);
    plan.recs.push(r);
  }

  // Tarefas avulsas que já estão no app (criadas à mão, não por uma importação anterior): restaurar um backup
  // por cima dos mesmos dados não pode criar a mesma tarefa duas vezes.
  const avulsas = Array.isArray(data.tarefas) ? data.tarefas : [];
  const jaTem = new Set(
    (avulsas.length ? await db.list('dailyTasks') : [])
      .filter((t) => !t.removido && t.origem !== 'fixa' && !String(t.id).startsWith('imp_'))
      .map((t) => `${t.data}|${norm(t.titulo || '')}|${t.clienteId || ''}`),
  );
  for (const it of avulsas) {
    const titulo = String(it?.titulo ?? '').trim();
    if (!titulo) { plan.erros.push('Tarefa avulsa sem título ignorada.'); continue; }
    if (!dataReal(it.data)) { plan.erros.push(`“${titulo}”: data inválida (use AAAA-MM-DD).`); continue; }
    if (it.horario && !parseHora(it.horario)) plan.avisos.push(`“${titulo}”: horário não entendido, ficou sem horário.`);
    const cat = getCat(it.categoria || 'Geral');
    const cli = getCli(it.cliente, it.categoria);
    if (jaTem.has(`${it.data}|${norm(titulo)}|${cli?.id || ''}`)) continue;
    // id fixo: importar o mesmo arquivo de novo atualiza a tarefa em vez de duplicar.
    // Duas com o mesmo nome no mesmo dia (horários diferentes) ganham ids diferentes, para nenhuma sumir.
    let id = `imp_${hashId(`${it.data}|${norm(titulo)}|${cli?.id || ''}`)}`;
    if (plan.tasks.some((x) => x.id === id)) id = `imp_${hashId(`${it.data}|${norm(titulo)}|${cli?.id || ''}|${it.horario || ''}|${plan.tasks.length}`)}`;
    plan.tasks.push({
      id,
      titulo, data: it.data, categoriaId: cat.id, clienteId: cli?.id || null,
      itemId: (it.item && itensDe(cat).find((x) => norm(x.nome) === norm(it.item))?.id) || null,
      servico: cli ? String(it.servico ?? titulo).trim() : null,
      horario: parseHora(it.horario), duracao: numOuNull(it.duracao), ...aviso(it),
      notas: String(it.notas ?? ''), concluido: !!it.concluido, origem: 'avulsa', recurringTaskId: null, removido: false,
    });
  }

  // Anotações (no arquivo a chave continua "diario"). Cada entrada vira uma anotação; a que já existe igual é pulada.
  const diario = Array.isArray(data.diario) ? data.diario : [];
  if (diario.length) {
    const [atuais, grupos] = await Promise.all([db.list('journal'), db.list('journalGroups')]);
    const usados = new Set(atuais.map((j) => j.id));
    const grupoMap = new Map(grupos.filter((g) => g.nome).map((g) => [norm(g.nome), g.id]));
    const txt = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').slice(0, max);
    for (const it of diario) {
      const dia = dataReal(it?.data) ? it.data : '';
      const texto = txt(it?.texto, 300000).trim();
      const titulo = txt(it?.titulo, 120).replace(/\s+/g, ' ').trim();
      const grupo = txt(it?.grupo, 60).replace(/\s+/g, ' ').trim();
      if (!dia || (!texto && !titulo)) { plan.erros.push('Anotação sem data ou sem texto ignorada.'); continue; }
      const igual = (j) => NOTAS.dataDe(j) === dia && (j.titulo || '').trim() === titulo && (j.texto || '').includes(texto);
      if (atuais.some(igual) || plan.diario.some(igual)) continue;
      let grupoId = null;
      if (grupo) {
        grupoId = grupoMap.get(norm(grupo)) || null;
        if (!grupoId) {
          grupoId = U.newId();
          grupoMap.set(norm(grupo), grupoId);
          plan.grupos.push({ id: grupoId, nome: grupo, cor: NOTAS.corDoBackup(it) });
        }
      }
      // Sem título e sem grupo, a primeira do dia fica com o id do dia (como as anotações antigas).
      const id = !titulo && !grupoId && !usados.has(dia) ? dia : U.newId();
      usados.add(id);
      plan.diario.push({ id, data: dia, titulo, texto, grupoId, ...NOTAS.docDoBackup(it) });
    }
  }
  return plan;
}

let pendingImport = null;

function openImportPreview(plan) {
  pendingImport = plan;
  const novas = plan.recs.filter((r) => !r._duplicada);
  const dup = plan.recs.length - novas.length;
  const lista = (arr, fmt) => `<ul class="imp-list">${arr.map((x) => `<li>${fmt(x)}</li>`).join('')}</ul>`;
  const catNome = (id) => esc((catById(id) || plan.cats.find((c) => c.id === id))?.nome || '');
  const cliNome = (id) => esc((cliById(id) || plan.clis.find((c) => c.id === id))?.nome || '');
  const nada = !plan.cats.length && !plan.clis.length && !plan.upd.length && !plan.recs.length && !plan.tasks.length && !plan.diario.length;
  const porDia = U.ORDEM_SEMANA.map((d) => `${U.DIAS_CURTO[d]} ${plan.recs.filter((r) => r.diasDaSemana.includes(d)).length}`).join(' · ') +
    (plan.recs.some(isMensal) ? ` · Mensal ${plan.recs.filter(isMensal).length}` : '');
  const cliInfo = (c) => [c.status === 'finalizado' && 'finalizado', c.soFinanceiro && 'só financeiro', c.pedeNome && 'pede nome', servicosOf(c).join(', ')].filter(Boolean).join(' · ');

  openModal(`<div class="modal-body import-preview">
    ${modalHead('Importar')}
    ${nada ? '<p class="note">Não encontrei nada para importar neste arquivo.</p>' : ''}
    ${plan.cats.length ? `<section><h3>${plan.cats.length} categoria${plan.cats.length > 1 ? 's' : ''} nova${plan.cats.length > 1 ? 's' : ''}</h3>${lista(plan.cats, (c) => `<i class="dot" style="--c:${esc(c.cor)}"></i>${esc(c.nome)}`)}</section>` : ''}
    ${plan.clis.length ? `<section><h3>${plan.clis.length} cliente${plan.clis.length > 1 ? 's' : ''} novo${plan.clis.length > 1 ? 's' : ''}</h3>${lista(plan.clis, (c) => `${esc(c.nome)} <small class="muted">${esc(cliInfo(c)) || catNome(c.categoriaId)}</small>`)}</section>` : ''}
    ${plan.upd.length ? `<section><h3>${plan.upd.length} cadastro${plan.upd.length > 1 ? 's' : ''} atualizado${plan.upd.length > 1 ? 's' : ''}</h3>${lista(plan.upd, (u) => `${esc(u.nome)} <small class="muted">${esc(u.col === 'clients' ? cliInfo({ ...cliById(u.id), ...u.data }) : itensOf({ ...catById(u.id), ...u.data }).map((i) => i.nome).join(', '))}</small>`)}</section>` : ''}
    ${
      plan.recs.length
        ? `<section><h3>${plan.recs.length} tarefa${plan.recs.length > 1 ? 's' : ''} da rotina</h3>
        <p class="muted sm">${porDia}</p>
        ${lista(
          [...plan.recs].sort(U.byHorarioTitulo),
          (r) => `<span class="imp-time">${esc(r.horario)}</span>${esc(r.titulo)} <small class="muted">${catNome(r.categoriaId)}${r.clienteId ? ` · ${cliNome(r.clienteId)}` : ''}${r.fimAberto ? ' · sem hora de fim' : ''}</small> ${quandoHTML(r)}${r._duplicada ? ' <small class="muted">(já existe)</small>' : ''}`,
        )}</section>`
        : ''
    }
    ${plan.tasks.length ? `<section><h3>${plan.tasks.length} tarefa${plan.tasks.length > 1 ? 's' : ''} avulsa${plan.tasks.length > 1 ? 's' : ''}</h3>${lista([...plan.tasks].sort((a, b) => a.data.localeCompare(b.data)), (t) => `<span class="imp-time">${esc(U.fmtDiaCurto(t.data))}</span>${esc(t.titulo)}`)}</section>` : ''}
    ${plan.diario.length ? `<section><h3>${plan.diario.length} anotaç${plan.diario.length > 1 ? 'ões' : 'ão'}</h3>${plan.grupos.length ? `<p class="muted sm">Grupo${plan.grupos.length > 1 ? 's novos' : ' novo'}: ${esc(plan.grupos.map((g) => g.nome).join(', '))}</p>` : ''}</section>` : ''}
    ${plan.avisos.length ? `<section class="imp-warn"><h3>Observações</h3>${lista(plan.avisos, esc)}</section>` : ''}
    ${plan.erros.length ? `<section class="imp-err"><h3>Ignorados</h3>${lista(plan.erros, esc)}</section>` : ''}
    ${
      plan.recs.length && S.recurring.length
        ? `<label class="switch-row imp-replace"><input type="checkbox" data-import-replace><span class="switch" aria-hidden="true"></span>
        <span>Substituir minha rotina semanal atual <small class="muted">(remove as ${S.recurring.length} tarefas fixas de hoje em diante; o histórico fica)</small></span></label>
        ${dup ? `<p class="hint">${dup} tarefa${dup > 1 ? 's' : ''} igua${dup > 1 ? 'is' : 'l'} às que você já tem ${dup > 1 ? 'serão puladas' : 'será pulada'}, a não ser que você substitua a rotina.</p>` : ''}`
        : ''
    }
    <footer class="modal-actions"><span class="grow"></span>
      <button type="button" class="btn ghost" data-action="close-modal">Cancelar</button>
      ${nada ? '' : `<button type="button" class="btn primary" data-action="import-confirm">${icon('check')}Importar</button>`}
    </footer>
  </div>`);
}

async function applyImport(plan, substituir) {
  const today = U.todayStr();
  const ops = [];
  const apagar = []; // as exclusões vão por último: se a gravação parar no meio, o que já existia continua lá
  const set = (col, x) => {
    const { _duplicada, ...data } = x;
    ops.push({ type: 'set', col, id: x.id, data });
  };

  if (substituir) {
    // Mesma regra de excluir uma tarefa fixa: some dos próximos dias, o passado e o concluído ficam.
    const futuras = await db.range('dailyTasks', 'data', today, '9999-12-31');
    futuras.filter((t) => t.origem === 'fixa' && !temRegistro(t)).forEach((t) => apagar.push({ type: 'delete', col: 'dailyTasks', id: t.id }));
    S.recurring.forEach((r) => apagar.push({ type: 'delete', col: 'recurringTasks', id: r.id }));
  }
  const recs = plan.recs.filter((r) => substituir || !r._duplicada);

  plan.cats.forEach((c) => set('categories', c));
  plan.clis.forEach((c) => set('clients', c));
  plan.upd.forEach((u) => ops.push({ type: 'update', col: u.col, id: u.id, data: u.data }));
  recs.forEach((r) => set('recurringTasks', r));
  // Junta (merge) com a tarefa que já existir: o tempo, as sessões e o que já foi concluído no app não se perdem.
  plan.tasks.forEach(({ concluido, removido, notas, ...t }) =>
    ops.push({ type: 'merge', col: 'dailyTasks', id: t.id, data: { ...t, ...(concluido ? { concluido } : {}), ...(notas ? { notas } : {}) } }));
  const agora = Date.now();
  plan.grupos.forEach((g) => ops.push({ type: 'set', col: 'journalGroups', id: g.id, data: { nome: g.nome, criadoEm: agora, ...(g.cor ? { cor: g.cor } : {}) } }));
  plan.diario.forEach((j) =>
    ops.push({ type: 'set', col: 'journal', id: j.id, data: { data: j.data, titulo: j.titulo, texto: j.texto, grupoId: j.grupoId, anexos: [], criadoEm: agora, atualizadoEm: agora, ...(j.doc ? { doc: j.doc, num: j.num, validade: j.validade } : {}) } }));

  // Grava primeiro e só depois diz que importou. Sem internet a gravação fica na fila do aparelho:
  // depois de alguns segundos o app segue, e o envio termina sozinho quando a conexão voltar.
  closeModal();
  toast('Importando… não feche o app.');
  let falha = null;
  let gravou = false;
  const gravacao = db.batch([...ops, ...apagar]).then(
    () => (gravou = true),
    (err) => {
      console.error(err);
      if (falha === null) return (falha = err);
      toast('Parte da importação não foi gravada. Confira a internet e importe o arquivo de novo.', 8000);
    },
  );
  await Promise.race([gravacao, new Promise((ok) => setTimeout(ok, 8000))]);
  const recarrega = () => {
    S.days = {};
    S.ensured = new Set();
    S.ranges = new Set();
    NOTAS.reset();
  };
  if (falha) {
    recarrega();
    await loadAll().catch(() => {});
    render();
    return toast('A importação parou no meio. O que já existia continua lá: confira a internet e importe o arquivo de novo.', 8000);
  }
  falha = false; // daqui em diante, erro de gravação vira aviso (acima)

  plan.upd.forEach((u) => Object.assign((u.col === 'clients' ? cliById : catById)(u.id) || {}, u.data));
  S.categories.push(...plan.cats);
  sortCats();
  S.clients.push(...plan.clis);
  if (substituir) S.recurring = [];
  S.recurring.push(...recs.map(({ _duplicada, ...r }) => r));
  recarrega();

  const partes = [
    plan.cats.length && `${plan.cats.length} categoria(s)`,
    plan.clis.length && `${plan.clis.length} cliente(s)`,
    plan.upd.length && `${plan.upd.length} cadastro(s) atualizado(s)`,
    recs.length && `${recs.length} tarefa(s) da rotina`,
    plan.tasks.length && `${plan.tasks.length} tarefa(s) avulsa(s)`,
    plan.diario.length && `${plan.diario.length} anotação(ões)`,
  ].filter(Boolean);
  closeModal();
  toast(partes.length ? `Importado: ${partes.join(', ')}.${gravou ? '' : ' Vai para a nuvem quando a internet voltar.'}` : 'Nada novo para importar.');
  location.hash = recs.length ? '#/rotina' : '#/calendario';
  render();
}

// Backup de tudo, no mesmo formato da importação (mais o histórico, que serve só para guardar).
async function exportData() {
  const [tarefas, diario] = await Promise.all([db.list('dailyTasks'), NOTAS.exportar()]);
  const catNome = (id) => catById(id)?.nome || null;
  const cliNome = (id) => cliById(id)?.nome || null;
  const limpa = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ''));
  const data = {
    formato: 'rotina-import',
    versao: 1,
    exportadoEm: new Date().toISOString(),
    categorias: S.categories.map((c) =>
      limpa({ nome: c.nome, cor: c.cor, icone: c.icone || null, itens: itensOf(c).length ? itensOf(c).map((i) => i.nome) : null, subtarefas: subsOf(c).length ? subsOf(c) : null }),
    ),
    clientes: S.clients.map((c) =>
      limpa({
        nome: c.nome, categoria: catNome(c.categoriaId), observacoes: c.observacoes, servicos: servicosOf(c).length ? servicosOf(c) : null,
        status: isAtivo(c) ? null : 'finalizado', soFinanceiro: c.soFinanceiro || null, pedeNome: c.pedeNome || null,
      }),
    ),
    rotina: [...S.recurring].sort(U.byHorarioTitulo).map((r) =>
      limpa({
        titulo: r.titulo, categoria: catNome(r.categoriaId), cliente: cliNome(r.clienteId), item: itemOf(r)?.nome,
        dias: isMensal(r) || isCiclo(r) ? null : (r.diasDaSemana || []).map((d) => DIA_CODIGO[d]),
        repete: isMensal(r) ? 'mes' : isCiclo(r) ? 'ciclo' : null, diaDoMes: isMensal(r) ? r.diaDoMes : null,
        cicloDias: isCiclo(r) ? r.cicloDias : null, cicloInicio: isCiclo(r) ? r.cicloInicio : null, sobre: r.sobre || null, painel: r.painel || null,
        horario: r.horario, duracao: r.duracao, semFim: r.fimAberto || null,
        aviso: r.aviso === false ? false : undefined, avisoAntes: r.avisoAntes,
      }),
    ),
    tarefas: tarefas
      .filter((t) => t.origem !== 'fixa' && !t.removido && (t.origem !== 'google' || temRegistro(t)))
      .sort((a, b) => a.data.localeCompare(b.data))
      .map((t) => limpa({ titulo: t.titulo, data: t.data, categoria: catNome(t.categoriaId), cliente: cliNome(t.clienteId), item: itemOf(t)?.nome, servico: t.servico, horario: t.horario, duracao: t.duracao, notas: t.notas, concluido: t.concluido || undefined })),
    financas: finOK() ? await FIN.backup() : undefined,
    // Anotações. Os arquivos anexados não cabem no backup: aqui vai só o nome de cada um.
    diario,
    historico: tarefas
      .filter((t) => !t.removido && (t.concluido || t.tempoGasto || t.notas?.trim() || t.sessoes?.length))
      .sort((a, b) => a.data.localeCompare(b.data))
      .map((t) =>
        limpa({
          data: t.data, titulo: t.titulo, categoria: catNome(t.categoriaId), cliente: cliNome(t.clienteId), item: itemOf(t)?.nome, servico: t.servico, pessoa: t.pessoa,
          concluido: t.concluido || undefined, minutos: t.tempoGasto ? Math.round(t.tempoGasto / 60) : undefined, notas: t.notas,
          sessoes: t.sessoes?.length ? t.sessoes.map((x) => limpa({ inicio: x.i ? new Date(x.i).toISOString() : null, fim: x.f ? new Date(x.f).toISOString() : null, obs: x.obs })) : undefined,
        }),
      ),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `rotina-backup-${U.todayStr()}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('Backup baixado.');
}

function importCard() {
  return `<section class="card">
    <h2 class="card-title">${icon('download')}Importar e exportar</h2>
    <p class="muted sm">Importe uma rotina pronta (o arquivo que o Claude monta para você) ou baixe um backup de tudo.</p>
    <div class="btn-row">
      <label class="btn primary">${icon('plus')}Importar arquivo<input type="file" accept=".json,.txt,application/json,text/plain" data-import-file hidden></label>
      <button type="button" class="btn ghost" data-action="export">${icon('download')}Baixar backup</button>
    </div>
    <details class="imp-paste">
      <summary>Ou cole o conteúdo aqui</summary>
      <textarea rows="6" data-import-text placeholder='{ "formato": "rotina-import", ... }' spellcheck="false"></textarea>
      <button type="button" class="btn soft sm" data-action="import-text">Ver o que será importado</button>
    </details>
  </section>`;
}

async function startImport(content) {
  try {
    // Arquivo de finanças (histórico do Notion): vai para a aba Finanças.
    let json = null;
    try {
      json = typeof content === 'string' ? JSON.parse(content) : content;
    } catch {}
    if (json?.formato === 'financas-import') {
      if (!finOK()) return toast('As finanças não estão liberadas nesta conta.');
      return await FIN.importar(json);
    }
    openImportPreview(await planImport(content));
  } catch (err) {
    console.error(err);
    toast(err.message || errMsg(err));
  }
}

// Tela Acessos (só administradores): quais e-mails podem entrar no app.
function viewAcessos() {
  if (!S.acessos) {
    access
      .list()
      .then((list) => {
        S.acessos = list.sort((a, b) => a.email.localeCompare(b.email));
        render();
      })
      .catch((err) => toast(errMsg(err)));
    return loading();
  }
  const me = S.user.email;
  const rows = S.acessos
    .map(
      (a) => `<li class="acc-row">
        <span class="avatar">${esc(a.email[0].toUpperCase())}</span>
        <div class="cat-info"><strong>${esc(a.email)}</strong>
          <small class="muted">${a.admin ? 'Administrador' : 'Usuário'}${a.email === me ? ' · você' : ''}</small></div>
        ${
          a.email === me
            ? ''
            : `<div class="row-actions">
          <button type="button" class="btn ghost sm" data-action="acesso-admin" data-email="${esc(a.email)}">${a.admin ? 'Tirar admin' : 'Tornar admin'}</button>
          <button type="button" class="icon-btn sm" data-action="acesso-remover" data-email="${esc(a.email)}" aria-label="Remover acesso">${icon('trash')}</button>
        </div>`
        }
      </li>`,
    )
    .join('');
  return `
  <header class="page-head"><div><p class="eyebrow">Administração · ${agoraHTML()}</p><h1>Acessos</h1></div></header>
  <p class="muted sm intro">Só os e-mails desta lista entram no app. Cada pessoa vê apenas os próprios dados.</p>
  <form class="card acc-form" data-form="acesso">
    <label class="field"><span>Liberar novo e-mail (conta Google)</span>
      <input type="email" name="email" required placeholder="nome@gmail.com" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
    <label class="switch-row"><input type="checkbox" name="admin"><span class="switch" aria-hidden="true"></span><span>Também pode liberar outras pessoas (administrador)</span></label>
    <button type="submit" class="btn primary">${icon('plus')}Liberar acesso</button>
  </form>
  <ul class="card cat-list">${rows}</ul>`;
}

// ---------------------------------------------------------------------------
// Notificações
//
// Duas formas de chegar:
// 1) Com o app aberto: este código confere a cada 30 s e mostra o aviso na hora certa.
// 2) Com o app fechado: o robô (um script na conta do dono, sem chave guardada) envia pelo Firebase Cloud
//    Messaging para os aparelhos salvos em users/{uid}/devices.
// Os dois gravam users/{uid}/notifLog/{chave}, para o mesmo aviso não chegar duas vezes.
// ---------------------------------------------------------------------------

const NOTIF_KEY = 'rotina-notif:';
const lsGet = (k) => {
  try {
    return localStorage.getItem(NOTIF_KEY + k);
  } catch {
    return null;
  }
};
const lsSet = (k, v) => {
  try {
    if (v == null) localStorage.removeItem(NOTIF_KEY + k);
    else localStorage.setItem(NOTIF_KEY + k, v);
  } catch {}
};

const notifSupported = () => 'Notification' in window;
const deviceNotifOn = () => notifSupported() && Notification.permission === 'granted' && lsGet('on') === '1';
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const tokenKey = () => `token:${S.user?.uid}`;

function deviceId() {
  let id = lsGet('device');
  if (!id) {
    id = U.newId();
    lsSet('device', id);
  }
  return id;
}

function deviceName() {
  const ua = navigator.userAgent;
  const os = /android/i.test(ua) ? 'Android' : isIOS() ? 'iPhone/iPad' : /windows/i.test(ua) ? 'Windows' : /mac/i.test(ua) ? 'Mac' : 'Computador';
  const br = /edg\//i.test(ua) ? 'Edge' : /firefox|fxios/i.test(ua) ? 'Firefox' : /chrome|crios/i.test(ua) ? 'Chrome' : /safari/i.test(ua) ? 'Safari' : 'Navegador';
  return `${os} · ${br}`;
}

// Registra este aparelho para receber avisos com o app fechado.
async function registerPush() {
  if (!pushConfigured || !('serviceWorker' in navigator)) return false;
  const reg = await navigator.serviceWorker.ready;
  const token = await getPushToken(reg);
  if (!token) return false;
  if (token !== lsGet(tokenKey())) {
    await db.set('devices', deviceId(), { token, nome: deviceName(), atualizadoEm: Date.now() });
    lsSet(tokenKey(), token);
  }
  return true;
}

async function unregisterPush() {
  if (!lsGet(tokenKey())) return;
  lsSet(tokenKey(), null);
  const timeout = new Promise((r) => setTimeout(r, 3000));
  await Promise.race([Promise.allSettled([db.remove('devices', deviceId()), deletePushToken()]), timeout]);
}

// Sair não deixa rastro desta conta no aparelho: avisos já mostrados, marcas de aviso e preferências locais.
async function limpaAparelho() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    (await reg?.getNotifications?.())?.forEach((n) => n.close());
  } catch {}
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(NOTIF_KEY) || k === 'rotina:fin-oculto')
      .forEach((k) => localStorage.removeItem(k));
  } catch {}
}

async function showLocal(title, opts) {
  const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
  const options = { icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: './#/hoje' }, ...opts };
  if (reg) return reg.showNotification(title, options);
  new Notification(title, options);
}

function textoTarefa(t, antes) {
  return {
    title: antes > 0 ? `Em ${antes} min: ${t.titulo}` : `Agora: ${t.titulo}`,
    body: [t.horario, catById(t.categoriaId)?.nome, cliById(t.clienteId)?.nome].filter(Boolean).join(' · '),
  };
}

function textoPendentes(pend) {
  const n = pend.length;
  return {
    title: n === 1 ? 'Ainda falta 1 tarefa hoje' : `Ainda faltam ${n} tarefas hoje`,
    body: pend.slice(0, 3).map((t) => t.titulo).join(', ') + (n > 3 ? ` e mais ${n - 3}` : ''),
  };
}

let notifBusy = false;
async function notifTick() {
  if (notifBusy || !S.user || !S.ready || !deviceNotifOn()) return;
  notifBusy = true;
  try {
    const today = U.todayStr();
    const tasks = visible(await ensureDay(today));
    const now = U.nowMin();
    const due = [];
    if (S.profile.notifTarefas) {
      for (const t of tasks) {
        if (fechada(t) || !avisoAtivo(t)) continue;
        const antes = avisoMin(t);
        const ini = U.toMin(t.horario);
        // Vale do momento do aviso até 10 min depois do começo: se o app estava dormindo na hora, avisa ao voltar.
        if (now >= ini - antes && now <= ini + 10) due.push({ key: `${today}_${t.id}_tarefa`, tipo: 'tarefa', ...textoTarefa(t, Math.max(0, ini - now)) });
      }
    }
    const pend = tasks.filter((t) => !fechada(t));
    if (S.profile.notifPendentes && S.profile.notifPendentesHora && pend.length) {
      const fire = U.toMin(S.profile.notifPendentesHora);
      if (now >= fire && now - fire <= 30) due.push({ key: `${today}_pendentes`, tipo: 'pendentes', ...textoPendentes(pend) });
    }
    for (const n of due) {
      if (lsGet('fired:' + n.key)) continue;
      lsSet('fired:' + n.key, today);
      // Só o aviso do servidor chega em todos os aparelhos: se foi outro aparelho com o app aberto, este avisa também.
      // Cada aparelho que mostra o aviso deixa a marca "v_<aparelho>": o robô manda para os que ficaram sem (app fechado).
      const log = await db.get('notifLog', n.key).catch(() => null);
      if (log && (log.origem !== 'app' || log.servidor)) continue;
      const visto = 'v_' + deviceId();
      if (!log) persist(db.set('notifLog', n.key, { data: today, tipo: n.tipo, origem: 'app', [visto]: true }));
      else if (!log[visto]) persist(db.update('notifLog', n.key, { [visto]: true }));
      await showLocal(n.title, { body: n.body, tag: n.key });
    }
    // Limpa marcas de dias anteriores.
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith(NOTIF_KEY + 'fired:') && localStorage.getItem(k) < today)
        .forEach((k) => localStorage.removeItem(k));
    } catch {}
  } catch (err) {
    console.warn('notificações', err);
  } finally {
    notifBusy = false;
  }
}

// Muda o tempo do aviso de várias tarefas de uma vez (Ajustes › Avisos).
function openAvisoVarias() {
  const rot = S.recurring.filter((r) => r.ativo !== false && r.horario).sort(U.byHorarioTitulo);
  const padrao = Number(S.profile.avisoAntes) || 0;
  const txt = (r) => (r.aviso === false ? 'desligado' : avisoMin(r) ? `${avisoMin(r)} min` : 'na hora');
  openModal(`<form class="modal-body av-form" data-form="aviso-varias">
    ${modalHead('Aviso de várias tarefas')}
    <label class="field"><span>Avisar</span>
      <select name="min">${AVISOS.map(([m, l]) => `<option value="${m}" ${m === padrao ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    ${
      rot.length
        ? `<div class="av-head"><strong>Rotina</strong><button type="button" class="more-link" data-action="av-todas">Desmarcar todas</button></div>
    <ul class="av-list">${rot
      .map((r) => `<li><label><input type="checkbox" name="r" value="${esc(r.id)}" checked><span class="av-n">${esc(r.titulo)}</span><small>${esc(r.horario)} · ${txt(r)}</small></label></li>`)
      .join('')}</ul>`
        : ''
    }
    <label class="switch-row"><input type="checkbox" name="soltas" checked><span class="switch" aria-hidden="true"></span>
      <span>Tarefas avulsas de hoje em diante</span></label>
    <p class="hint">Aviso desligado continua desligado.</p>
    <footer class="modal-actions"><span class="grow"></span>
      <button type="button" class="btn ghost" data-action="close-modal">Cancelar</button>
      <button type="submit" class="btn primary">Aplicar</button></footer>
  </form>`);
}

// ---------------------------------------------------------------------------
// Ajustes › Agenda (aba 'dia'): a cidade e os feriados dela (do estado e do município)
// ---------------------------------------------------------------------------
const FER_CURTO = { estadual: 'Estadual', municipal: 'Municipal', facultativo: 'Facultativo' };
function ferCids(uf) {
  if (!FER.UFS.includes(uf) || S.ferPend === uf) return;
  S.ferPend = uf;
  S.ferErro = false;
  FER.cidadesDe(uf).then((lista) => {
    if (S.ferPend !== uf) return;
    S.ferPend = '';
    if (lista && lista.length) S.ferCids = { uf, lista };
    else S.ferErro = true;
    if (currentRoute() === 'ajustes' && S.ajAba === 'dia' && !modal.open) render();
  });
}
function ferSalva(lista) {
  S.profile.feriados = FER.limpaLocais(lista);
  persist(db.setProfile({ feriados: S.profile.feriados }));
  render();
}
async function ferEscolhe(id) {
  const m = S.ferCids?.lista.find((x) => x.id === id);
  const cidade = m ? FER.cidadeOk({ uf: S.ferCids.uf, id: m.id, nome: m.nome }) : null;
  const antes = S.profile.cidade;
  if (!cidade || S.ferBusca) return render();
  if (antes && antes.id !== cidade.id && S.profile.feriados.length && !(await ask(`Trocar para ${cidade.nome}? Os feriados de ${antes.nome} saem da lista.`, 'Trocar', false))) return render();
  S.ferBusca = true;
  S.profile.cidade = cidade;
  render();
  // A base vai até o ano em que foi atualizada: sem o ano atual, vale o anterior (as datas se repetem).
  let ano = new Date().getFullYear();
  let lista = await FER.buscaLocais(cidade, ano);
  if (!lista) lista = await FER.buscaLocais(cidade, --ano);
  S.ferBusca = false;
  if (!lista) {
    // Não trocou nada: a cidade e os feriados de antes continuam.
    S.profile.cidade = antes;
    render();
    return toast('Não deu para buscar os feriados agora. Tente de novo mais tarde.');
  }
  S.profile.feriados = lista;
  S.profile.feriadosAno = ano;
  persist(db.setProfile({ cidade, feriados: lista, feriadosAno: ano }));
  render();
  toast(lista.length ? `${lista.length} feriado${lista.length > 1 ? 's' : ''} de ${cidade.nome} no Calendário.` : `Nenhum feriado de ${cidade.nome} na base. Dá para adicionar à mão.`);
}
function agendaCard() {
  const p = S.profile;
  const c = p.cidade;
  const uf = S.ferUf || c?.uf || '';
  const cids = S.ferCids?.uf === uf ? S.ferCids.lista : null;
  if (uf && !cids && !S.ferErro) ferCids(uf);
  const ano = new Date().getFullYear();
  const lista = p.feriados.map((f, i) => ({ f, i, d: FER.dataDe(f, ano) })).sort((a, b) => a.d.localeCompare(b.d));
  const cidOpts = cids
    ? `<option value="">Escolha</option>${cids.map((m) => `<option value="${m.id}" ${c?.id === m.id ? 'selected' : ''}>${esc(m.nome)}</option>`).join('')}`
    : c && c.uf === uf
      ? `<option value="${c.id}" selected>${esc(c.nome)}</option>`
      : `<option value="">${!uf ? 'Escolha o estado' : S.ferErro ? 'Sem internet' : 'Carregando…'}</option>`;
  return `<section class="card">
    <h2 class="card-title">${icon('calendario')}Cidade e feriados</h2>
    <div class="row2 fer-onde">
      <label class="field"><span>Estado</span>
        <select data-fer-uf aria-label="Estado"><option value="">UF</option>${FER.UFS.map((u) => `<option ${u === uf ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
      <label class="field"><span>Cidade</span>
        <select data-fer-cid aria-label="Cidade" ${cids && !S.ferBusca ? '' : 'disabled'}>${cidOpts}</select></label>
    </div>
    ${S.ferErro && uf ? `<button type="button" class="btn ghost sm" data-action="fer-cids" data-uf="${uf}">Tentar de novo</button>` : ''}
    ${S.ferBusca ? '<p class="muted sm">Buscando os feriados…</p>' : ''}
    ${
      lista.length
        ? `<ul class="fer-list">${lista
            .map(
              ({ f, i, d }) => `<li><button type="button" class="fer-row" data-action="fer-edit" data-i="${i}" title="Mudar">
            <span class="fer-d">${d.slice(8)}/${d.slice(5, 7)}</span><span class="fer-n">${esc(f.n || FER.TIPOS[f.t])}</span><small>${FER_CURTO[f.t] || ''}</small></button></li>`,
            )
            .join('')}</ul>`
        : c && !S.ferBusca
          ? '<p class="muted sm">Nenhum feriado da cidade na lista.</p>'
          : ''
    }
    <button type="button" class="btn soft" data-action="fer-novo">${icon('plus')}Feriado</button>
    <p class="hint">Os nacionais e os pontos facultativos já vêm no Calendário, marcados com ✱.</p>
  </section>`;
}
function openFeriado(i) {
  const f = Number.isInteger(i) ? S.profile.feriados[i] : null;
  const ano = new Date().getFullYear();
  const movel = !!f && f.md == null;
  openModal(`<form class="modal-body" data-form="feriado" data-i="${f ? i : ''}">
    ${modalHead(f ? 'Feriado' : 'Novo feriado')}
    <label class="field"><span>Nome</span><input name="n" maxlength="80" required value="${esc(f?.n || '')}" ${f ? '' : 'autofocus'}></label>
    <div class="row2">
      <label class="field"><span>Dia</span>${
        movel ? `<input value="${esc(U.fmtDiaCurto(FER.dataDe(f, ano)))}" disabled>` : `<input type="date" name="d" required value="${f ? `${ano}-${f.md}` : ''}">`
      }</label>
      <label class="field"><span>Tipo</span>
        <select name="t">${Object.entries(FER_CURTO).map(([k, l]) => `<option value="${k}" ${(f?.t || 'municipal') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    <p class="hint">${movel ? 'Muda de dia todo ano, junto com a Páscoa.' : 'Repete todo ano no mesmo dia.'}</p>
    ${modalFoot(f ? 'fer-del' : '', f ? i : '')}
  </form>`);
}

function notifCard() {
  const p = S.profile;
  let status;
  if (!notifSupported()) {
    status = `<p class="note">Este navegador não suporta notificações.${
      isIOS() && !isStandalone() ? ' No iPhone, primeiro adicione o app à Tela de Início (veja abaixo) e abra por lá.' : ''
    }</p>`;
  } else if (Notification.permission === 'denied') {
    status = `<p class="note">As notificações estão bloqueadas neste aparelho. Libere nas configurações do navegador (no computador, pelo ícone ao lado do endereço do site) e recarregue a página.</p>`;
  } else if (deviceNotifOn()) {
    const sub = !pushConfigured
      ? isDemo
        ? 'Modo demonstração: avisos só com o app aberto.'
        : 'Avisa com o app aberto neste aparelho.'
      : lsGet(tokenKey())
        ? 'Os avisos chegam mesmo com o app fechado.'
        : 'Com o app aberto. Conectando para avisar também com ele fechado…';
    status = `<div class="notif-status">${icon('sino')}<div><strong>Ativadas neste aparelho</strong><small class="muted">${sub}</small></div></div>
      <div class="btn-row">
        <button type="button" class="btn ghost sm" data-action="notif-test">Enviar teste</button>
        <button type="button" class="btn ghost sm" data-action="notif-off">Desativar neste aparelho</button>
      </div>`;
  } else {
    status = `<p class="muted sm">Ative uma vez em cada aparelho (celular, computador). O navegador vai pedir sua permissão.${
      isIOS() && !isStandalone() ? ' No iPhone, adicione o app à Tela de Início antes e abra por lá.' : ''
    }</p>
      <button type="button" class="btn primary" data-action="notif-on">${icon('sino')}Ativar neste aparelho</button>`;
  }
  return `<section class="card">
    <h2 class="card-title">${icon('sino')}Notificações</h2>
    ${status}
    <div class="setting-rows">
      <label class="switch-row"><input type="checkbox" name="notifTarefas" ${p.notifTarefas ? 'checked' : ''}><span class="switch" aria-hidden="true"></span>
        <span>Avisar antes das tarefas com horário</span></label>
      ${
        p.notifTarefas
          ? `<label class="field"><span>Tempo padrão para tarefas novas</span>
        <select name="avisoAntes">${AVISOS.map(([m, l]) => `<option value="${m}" ${m === p.avisoAntes ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <button type="button" class="btn soft" data-action="aviso-varias">${icon('sino')}Mudar o aviso de várias</button>`
          : ''
      }
      <label class="switch-row"><input type="checkbox" name="notifPendentes" ${p.notifPendentes ? 'checked' : ''}><span class="switch" aria-hidden="true"></span>
        <span>Lembrar das tarefas pendentes no fim do dia</span></label>
      ${
        p.notifPendentes
          ? `<label class="field"><span>Horário do lembrete</span><input type="time" name="notifPendentesHora" value="${esc(p.notifPendentesHora)}"></label>`
          : ''
      }
    </div>
    ${pushConfigured ? '<p class="hint">Com o app fechado, os avisos podem chegar alguns minutos atrasados.</p>' : ''}
  </section>`;
}

const VIEWS = {
  painel: viewPainel,
  hoje: viewHoje,
  calendario: viewCalendario,
  rotina: viewRotina,
  clientes: viewClientes,
  relatorios: viewRelatorios,
  categorias: viewCategorias,
  ajustes: viewAjustes,
  acessos: viewAcessos,
  diario: () => NOTAS.view(),
  financas: () => FIN.view(),
  aniversarios: () => EXTRAS.view(),
};

// ---------------------------------------------------------------------------
// Formulários
// ---------------------------------------------------------------------------

const modalHead = (title) => `<header class="modal-head"><h2>${title}</h2>
  <button type="button" class="icon-btn" data-action="close-modal" aria-label="Fechar">${icon('x')}</button></header>`;

const modalFoot = (deleteAction, id) => `<footer class="modal-actions">
  ${deleteAction ? `<button type="button" class="btn ghost danger-text" data-action="${deleteAction}" data-id="${esc(id)}">${icon('trash')}Excluir</button>` : ''}
  <span class="grow"></span>
  <button type="button" class="btn ghost" data-action="close-modal">Cancelar</button>
  <button type="submit" class="btn primary">Salvar</button></footer>`;

// Clientes finalizados e "só financeiro" ficam fora da lista (a não ser o que já está escolhido).
const clientOptions = (catId, sel, obrig = false) =>
  `<option value="">${obrig ? 'Escolha o cliente' : 'Nenhum'}</option>` +
  clientsOf(catId)
    .filter((c) => c.id === sel || (isAtivo(c) && !c.soFinanceiro))
    .map((c) => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.nome)}${isAtivo(c) ? '' : ' (finalizado)'}</option>`)
    .join('');

const itemOptions = (catId, sel, obrig = false) => {
  const k = catById(catId);
  const list = allItens(k).filter((i) => !i.oculto || i.id === sel);
  return `<option value="">${obrig ? 'Escolha' : 'Escolher na hora'}</option>${list.map((i) => `<option value="${i.id}" ${i.id === sel ? 'selected' : ''}>${esc(i.nome)}</option>`).join('')}`;
};

// obrig: cliente e "qual" obrigatórios. Desde a v64 ninguém usa: a tarefa do dia salva sem eles e o app pergunta ao iniciar ou concluir.
function catClientFields(catId, cliId, itemId, obrig = false, semCat = false) {
  const temLista = itensOf(catById(catId)).length > 0;
  const itemField = `<label class="field" data-item-field ${temLista ? '' : 'hidden'}><span>Qual${obrig ? '' : ' <em>opcional</em>'}</span>
      <select name="itemId">${itemOptions(catId, itemId, obrig)}</select></label>`;
  return catClientFieldsBase(catId, cliId, obrig, semCat) + itemField;
}

// semCat: tarefa que veio da agenda pode ficar sem categoria (antes ganhava a primeira da lista sem a pessoa escolher).
function catClientFieldsBase(catId, cliId, obrig = false, semCat = false) {
  // A categoria excluída só aparece na tarefa que já era dela (para não trocar sem querer ao editar).
  const opcoes = S.categories.filter((c) => !c.arquivada || c.id === catId);
  if (!opcoes.length) return `<p class="note">Crie uma <a href="#/categorias">categoria</a> primeiro.</p>`;
  return `<div class="row2">
    <label class="field"><span>Categoria</span>
      <select name="categoriaId" data-cat-select ${semCat ? '' : 'required'}>${semCat ? '<option value="">Sem categoria</option>' : ''}${opcoes
        .map((c) => `<option value="${c.id}" ${c.id === catId ? 'selected' : ''}>${esc(c.nome)}${c.arquivada ? ' (excluída)' : ''}</option>`)
        .join('')}</select></label>
    <label class="field" data-client-field ${isWork(catId) ? '' : 'hidden'}><span>Cliente${obrig ? '' : ' <em>opcional</em>'}</span>
      <select name="clienteId">${clientOptions(catId, cliId, obrig)}</select>
      ${S.clients.length ? '' : '<small class="hint">Nenhum cliente ainda. Cadastre em <a href="#/clientes">Clientes</a>.</small>'}</label>
  </div>`;
}

const durLabel = (d) => (d < 60 ? `${d} min` : `${Math.floor(d / 60)}h${d % 60 ? ` ${d % 60}min` : ''}`);

// Hora que termina (no lugar de escolher a duração). A duração aparece embaixo, calculada.
const fimDe = (t) => (t.horario && !t.fimAberto ? U.fromMin(U.toMin(t.horario) + (t.duracao || S.profile.duracaoPadrao || 30)) : '');
const fimField = (t) =>
  `<label class="field"><span>Termina</span><input type="time" name="fim" value="${fimDe(t)}" data-fim ${t.fimAberto ? 'disabled' : ''}></label>`;
const durInfo = (t) =>
  `<p class="hint dur-info" data-dur-info>${durTexto(t.fimAberto ? null : t.duracao || (t.horario ? S.profile.duracaoPadrao || 30 : null), t.fimAberto)}</p>`;
function durTexto(min, aberto) {
  if (aberto) return 'Sem hora de fim: termina quando terminar.';
  return min ? `Duração: <b>${durLabel(min)}</b>` : 'Coloque a hora que começa e a que termina.';
}
// Minutos entre o começo e o fim do formulário (passa da meia-noite se o fim for menor).
function durDoForm(form) {
  const ini = U.toMin(form.elements.horario?.value);
  let fim = U.toMin(form.elements.fim?.value);
  if (ini == null || fim == null) return null;
  if (fim <= ini) fim += 1440;
  return fim - ini;
}
function atualizaDur(form) {
  const info = form.querySelector('[data-dur-info]');
  const aberto = !!form.elements.semFim?.checked;
  if (info) info.innerHTML = durTexto(aberto ? null : durDoForm(form), aberto);
}

// "Avisar antes" de uma tarefa. Só faz sentido com horário (na lista do dia ele é opcional).
function avisoFields(t) {
  const on = t.aviso ?? true;
  const min = Number.isFinite(t.avisoAntes) ? t.avisoAntes : S.profile.avisoAntes;
  return `<div class="aviso-field">
    <label class="switch-row"><input type="checkbox" name="aviso" ${on ? 'checked' : ''}><span class="switch" aria-hidden="true"></span>
      <span>${icon('sino')}Avisar</span></label>
    <select name="avisoAntes" aria-label="Quando avisar">${AVISOS.map(([m, l]) => `<option value="${m}" ${m === min ? 'selected' : ''}>${l}</option>`).join('')}</select>
    ${S.profile.notifTarefas ? '' : '<p class="hint">Os avisos de tarefas estão desligados nos <a href="#/ajustes" data-action="aj-aba" data-aba="avisos">Ajustes</a>.</p>'}
  </div>`;
}

const defaultCat = (preferWork) =>
  (preferWork && ativas().find((c) => /trabalho/i.test(c.nome))?.id) || ativas()[0]?.id || '';

function openDailyForm(t) {
  // Tarefa já feita ou com cronômetro: o formulário mostra o horário em que ela foi feita (ou começou), não o planejado.
  // Aí mudar o Início não arrasta o fim junto: o fim continua sendo quando terminou.
  const sp = t.id && (t.concluido || (t.sessoes || []).some((x) => x.i)) ? spanOf(t, true) : null;
  const real = !!(sp?.real && sp.s >= 0 && sp.s < 1440);
  const run = isRunning(t);
  if (real) t = { ...t, horario: U.fromMin(sp.s), duracao: Math.max(1, sp.e - sp.s), fimAberto: false };
  const editing = !!t.id;
  const fixa = editing && t.origem === 'fixa';
  // Veio da agenda: o que mudar aqui vira a regra do evento (v60).
  const daAgenda = editing && t.origem === 'google' && !!t.gcal?.k;
  const catId = t.categoriaId || (daAgenda ? '' : (t.clienteId ? workCatId() : '') || defaultCat(false));
  // Rodando: Tempo gasto e Término ficam em branco (ainda não acabou). Preencher um deles para o cronômetro nessa hora.
  const fim0 = real && !run ? fimDe(t) : '';
  const gasto = run ? '' : Math.round(elapsed(t) / 60);
  const pausas = real && !run && t.duracao - gasto > 1;
  const camposHora = real
    ? `<label class="field"><span>Dia</span><input type="date" name="data" required value="${esc(t.data)}" ${fixa ? 'disabled' : ''}></label>
    <div class="fin3">
      <label class="field"><span>Início</span><input type="time" name="horario" required value="${t.horario}" data-horario></label>
      <label class="field"><span>Tempo gasto <em>min</em></span><input type="number" name="tempoMin" min="0" max="1440" step="1" inputmode="numeric" value="${gasto}" data-orig="${gasto}" ${run ? 'placeholder="rodando"' : ''} data-tempo></label>
      <label class="field"><span>Término</span><input type="time" name="fim" value="${fim0}" data-fim></label>
    </div>
    <p class="hint">${
      run
        ? 'Rodando agora: o tempo gasto e o término ficam em branco. Mudar o Início muda só a hora em que começou, e o cronômetro continua. Para parar numa hora que já passou, preencha o Término.'
        : `${pausas ? `Com pausas: ${U.fmtDur(t.duracao * 60)} do começo ao fim, ${U.fmtDur(gasto * 60)} de tempo gasto. ` : ''}Mudar o tempo gasto muda o término, e o contrário também. Ao salvar, fica um registro só: do início ao término.`
    }</p>
    <div hidden>${avisoFields(t)}</div>`
    : `<div class="row2">
      <label class="field"><span>Dia</span><input type="date" name="data" required value="${esc(t.data)}" ${fixa ? 'disabled' : ''}></label>
      <label class="field"><span>Horário <em>opcional</em></span><input type="time" name="horario" value="${esc(t.horario || '')}" data-horario></label>
    </div>
    <div data-aviso-group ${t.horario ? '' : 'hidden'}>
      ${fimField(t)}
      ${durInfo(t)}
      ${avisoFields(t)}
      ${daAgenda ? gcalSobreField(!!gcalRegraDe(t)?.sobre) : ''}
    </div>
    ${
      editing
        ? `<label class="field"><span>${icon('cronometro')}Tempo gasto <em>(minutos, para corrigir o cronômetro)</em></span>
      <input type="number" name="tempoMin" min="0" max="1440" step="1" inputmode="numeric" value="${gasto}" data-orig="${gasto}"></label>`
        : ''
    }`;
  openModal(`<form class="modal-body" data-form="daily" data-id="${esc(t.id || '')}" data-old-date="${esc(t.data)}" data-dur="${Number(t.duracao) || ''}"${real ? ` data-real="1" data-ini0="${esc(t.horario)}" data-dur0="${esc(t.duracao)}" data-fim0="${esc(fim0)}"${run ? ' data-run="1"' : ''}` : ''}>
    ${modalHead(editing ? 'Editar tarefa' : 'Nova tarefa')}
    ${fixa ? '<p class="note">Esta tarefa veio da rotina. Mudanças aqui valem só para este dia.</p>' : ''}
    ${daAgenda ? '<p class="note">Veio da agenda. O que mudar aqui vale para as próximas vezes.</p>' : ''}
    <label class="field"><span data-titulo-lbl>${isWork(catId) ? 'Serviço' : 'Título'}</span>
      <input name="titulo" required maxlength="120" autocomplete="off" value="${esc(t.titulo || '')}" list="dl-serv" autofocus>
      <datalist id="dl-serv"></datalist></label>
    ${catClientFields(catId, t.clienteId, t.itemId, false, daAgenda)}
    <label class="field" data-pessoa-field hidden><span>Nome da pessoa</span>
      <input name="pessoa" maxlength="80" autocomplete="off" value="${esc(t.pessoa || '')}" list="dl-pessoas2">
      <datalist id="dl-pessoas2"></datalist></label>
    ${camposHora}
    ${modalFoot(editing ? 'remove-daily' : '', t.id)}
  </form>`);
  if (editing) modal.querySelector('[data-action="remove-daily"]').dataset.date = t.data;
  servicosList(modal.querySelector('form'));
}

// Título da tarefa sugere os serviços do cliente escolhido (ou as tarefas da lista); cliente que pede nome mostra o campo.
function servicosList(form) {
  const dl = form?.querySelector('#dl-serv');
  if (!dl) return;
  const cat = catById(form.elements.categoriaId?.value);
  const c = isWork(cat?.id) ? cliById(form.elements.clienteId?.value) : null;
  const sugest = c ? servicosOf(c) : subsOf(cat);
  dl.innerHTML = sugest.map((x) => `<option value="${esc(x)}">`).join('');
  const pf = form.querySelector('[data-pessoa-field]');
  if (pf) {
    pf.hidden = !c?.pedeNome;
    pf.querySelector('datalist').innerHTML = (c?.pessoas || []).map((x) => `<option value="${esc(x)}">`).join('');
  }
}

function openRecForm(r) {
  const editing = !!r.id;
  const dias = r.diasDaSemana || [1, 2, 3, 4, 5];
  const catId = r.categoriaId || defaultCat(!!r.clienteId);
  const modo = isMensal(r) ? 'mes' : isCiclo(r) ? 'ciclo' : 'semana';
  const mensal = modo === 'mes';
  openModal(`<form class="modal-body" data-form="rec" data-id="${esc(r.id || '')}" data-dur="${Number(r.duracao) || ''}">
    ${modalHead(editing ? 'Editar tarefa fixa' : 'Nova tarefa fixa')}
    <label class="field"><span>Título</span>
      <input name="titulo" required maxlength="120" autocomplete="off" value="${esc(r.titulo || '')}" autofocus></label>
    ${catClientFields(catId, r.clienteId, r.itemId)}
    <fieldset class="field">
      <legend>Repete</legend>
      <div class="seg">
        <label class="seg-opt"><input type="radio" name="repete" value="semana" data-repete ${modo === 'semana' ? 'checked' : ''}><span>Semana</span></label>
        <label class="seg-opt"><input type="radio" name="repete" value="mes" data-repete ${mensal ? 'checked' : ''}><span>Mês</span></label>
        <label class="seg-opt"><input type="radio" name="repete" value="ciclo" data-repete ${modo === 'ciclo' ? 'checked' : ''}><span>Escala</span></label>
      </div>
    </fieldset>
    <div class="row2" data-rep-ciclo ${modo === 'ciclo' ? '' : 'hidden'}>
      <label class="field"><span>A cada quantos dias</span>
        <input type="number" name="cicloDias" min="1" max="60" inputmode="numeric" value="${Number(r.cicloDias) || 2}"></label>
      <label class="field"><span>Primeiro dia</span><input type="date" name="cicloInicio" value="${esc(DATA_YMD.test(r.cicloInicio || '') ? r.cicloInicio : U.todayStr())}"></label>
    </div>
    <p class="hint rec-ciclo-dica" data-rep-ciclo ${modo === 'ciclo' ? '' : 'hidden'}>2 = dia sim, dia não (12x36).</p>
    <label class="field" data-rep-mes ${mensal ? '' : 'hidden'}><span>Dia do mês</span>
      <input type="number" name="diaDoMes" min="1" max="31" inputmode="numeric" value="${Number(r.diaDoMes) || Number(U.todayStr().slice(8))}">
      <small class="hint">Em mês mais curto (ex.: dia 31 em abril), cai no último dia.</small></label>
    <fieldset class="field" data-rep-semana ${modo === 'semana' ? '' : 'hidden'}>
      <legend>Repete em</legend>
      <div class="day-picks">${U.ORDEM_SEMANA.map(
        (d) => `<label class="day-pick"><input type="checkbox" name="dias" value="${d}" ${dias.includes(d) ? 'checked' : ''}><span>${U.DIAS_CURTO[d]}</span></label>`,
      ).join('')}</div>
      <div class="presets">
        <button type="button" class="link" data-action="days-preset" data-preset="1,2,3,4,5">Dias úteis</button>
        <button type="button" class="link" data-action="days-preset" data-preset="0,1,2,3,4,5,6">Todos os dias</button>
        <button type="button" class="link" data-action="days-preset" data-preset="0,6">Fim de semana</button>
      </div>
    </fieldset>
    <div class="row2">
      <label class="field"><span>Começa</span><input type="time" name="horario" required value="${esc(r.horario || '')}" data-horario></label>
      ${fimField(r)}
    </div>
    ${durInfo(r)}
    <label class="switch-row sem-fim"><input type="checkbox" name="semFim" data-sem-fim ${r.fimAberto ? 'checked' : ''}><span class="switch" aria-hidden="true"></span>
      <span>Sem hora de fim <small class="muted">(ex.: igreja, termina quando termina)</small></span></label>
    <label class="switch-row"><input type="checkbox" name="sobre" ${r.sobre ? 'checked' : ''}><span class="switch" aria-hidden="true"></span>
      <span>Sobrescrever o mesmo horário</span></label>
    <label class="switch-row"><input type="checkbox" name="painel" ${r.painel ? 'checked' : ''}><span class="switch" aria-hidden="true"></span>
      <span>Mostrar no Painel</span></label>
    ${avisoFields(r)}
    <p class="hint">O horário organiza a agenda do dia e os avisos. Você pode concluir a tarefa a qualquer hora do dia.</p>
    ${modalFoot(editing ? 'delete-rec' : '', r.id)}
  </form>`);
}

function openClientForm(c) {
  const editing = !!c.id;
  openModal(`<form class="modal-body" data-form="client" data-id="${c.id || ''}">
    ${modalHead(editing ? 'Editar cliente' : 'Novo cliente')}
    <label class="field"><span>Nome</span><input name="nome" required maxlength="80" autocomplete="off" value="${esc(c.nome || '')}" autofocus></label>
    <fieldset class="field"><legend>Situação</legend>
      <div class="seg">
        <label class="seg-opt"><input type="radio" name="status" value="ativo" ${isAtivo(c) ? 'checked' : ''}><span>Ativo</span></label>
        <label class="seg-opt"><input type="radio" name="status" value="finalizado" ${isAtivo(c) ? '' : 'checked'}><span>Finalizado</span></label>
      </div>
      <small class="hint">Finalizado sai das listas, mas continua no histórico e pode voltar.</small>
    </fieldset>
    <label class="field"><span>Serviços <em>um por linha</em></span>
      <textarea name="servicos" rows="3" maxlength="800" placeholder="Edição de vídeo&#10;Contas">${esc(servicosOf(c).join('\n'))}</textarea>
      <small class="hint">Aparecem ao apertar ▶ neste cliente. Dá para criar outro na hora.</small></label>
    <div class="setting-rows">
      <label class="switch-row"><input type="checkbox" name="soFinanceiro" ${c.soFinanceiro ? 'checked' : ''}><span class="switch" aria-hidden="true"></span>
        <span>Só financeiro <small class="muted">(não aparece no ▶, só no dinheiro)</small></span></label>
      <label class="switch-row"><input type="checkbox" name="pedeNome" ${c.pedeNome ? 'checked' : ''}><span class="switch" aria-hidden="true"></span>
        <span>Pedir o nome da pessoa ao iniciar <small class="muted">(ex.: Fotografia)</small></span></label>
    </div>
    <label class="field"><span>Observações <em>opcional</em></span><textarea name="observacoes" rows="2" maxlength="500">${esc(c.observacoes || '')}</textarea></label>
    ${modalFoot(editing ? 'delete-client' : '', c.id)}
  </form>`);
}

function openCatForm(c) {
  const editing = !!c.id;
  const cor = c.cor || PALETA[S.categories.length % PALETA.length];
  const custom = !PALETA.includes(cor);
  openModal(`<form class="modal-body" data-form="cat" data-id="${c.id || ''}">
    ${modalHead(editing ? 'Editar categoria' : 'Nova categoria')}
    <label class="field"><span>Nome</span><input name="nome" required maxlength="40" autocomplete="off" value="${esc(c.nome || '')}" autofocus></label>
    <fieldset class="field"><legend>Cor</legend>
      <div class="swatches">
        ${PALETA.map((p) => `<label class="sw" style="--c:${p}"><input type="radio" name="cor" value="${p}" ${p === cor ? 'checked' : ''} aria-label="${p}"><span></span></label>`).join('')}
        <label class="sw custom" style="--c:${custom ? cor : '#888888'}"><input type="radio" name="cor" value="custom" ${custom ? 'checked' : ''} aria-label="Outra cor"><span></span>
          <input type="color" name="corLivre" value="${custom ? cor : '#888888'}" aria-label="Escolher outra cor"></label>
      </div>
    </fieldset>
    <fieldset class="field"><legend>Ícone</legend>
      <div class="ic-pick">
        ${CAT_ICONES.map(([n, l]) => `<label class="ic-op" title="${l}"><input type="radio" name="icone" value="${n}" ${n === catIcone(c) ? 'checked' : ''} aria-label="${l}"><span>${icon(n)}</span></label>`).join('')}
      </div>
    </fieldset>
    ${
      editing && isWork(c.id)
        ? '<p class="hint">Esta é a categoria dos clientes: os serviços ficam em cada cliente.</p>'
        : `<label class="field"><span>Lista <em>opcional, um por linha</em></span>
      <textarea name="itens" rows="3" maxlength="800" placeholder="Inglês&#10;Fotografia&#10;Instagram">${esc(itensOf(c).map((i) => i.nome).join('\n'))}</textarea>
      <small class="hint">Ex.: em Cursos, cada curso. Ao apertar ▶ você escolhe qual, e os relatórios mostram o tempo de cada um.</small></label>
    <label class="field"><span>Tarefas da lista <em>opcional, um por linha</em></span>
      <textarea name="subtarefas" rows="2" maxlength="400" placeholder="Estudar&#10;Praticar">${esc(subsOf(c).join('\n'))}</textarea>
      <small class="hint">Perguntadas ao iniciar (dá para pular com “Só iniciar”).</small></label>`
    }
    ${modalFoot(editing ? 'delete-cat' : '', c.id)}
  </form>`);
}

// ---------------------------------------------------------------------------
// Encaixe: tarefa nova num horário já ocupado (ex.: cortar o cabelo no meio do Trabalho).
// As outras tarefas daquele dia se ajustam; a rotina dos outros dias fica igual.
// ---------------------------------------------------------------------------

const faixa = (ini, fim) => `${U.fromMin(ini)}–${U.fromMin(fim)}`;

function planoEncaixe(nova, dia) {
  const s = U.toMin(nova.horario);
  if (s == null || !nova.duracao) return [];
  const e = s + nova.duracao;
  const plano = [];
  for (const o of visible(dia)) {
    // Concluída, rodando, com cronômetro, sem hora de fim (igreja) ou já mantida lado a lado não se mexe.
    if (o.id === nova.id || o.concluido || !o.horario || o.fimAberto || isRunning(o) || o.manter || (o.sessoes || []).some((x) => x.i)) continue;
    const os = U.toMin(o.horario);
    const oe = os + duracao(o);
    if (oe <= s || os >= e) continue;
    if (s <= os && e >= oe) plano.push({ o, tipo: 'tira', txt: `${nomeTxt(o)} (${faixa(os, oe)}) some deste dia` });
    else if (s <= os) plano.push({ o, tipo: 'muda', ini: e, fim: oe, txt: `${nomeTxt(o)} fica só ${faixa(e, oe)}` });
    else if (e >= oe) plano.push({ o, tipo: 'muda', ini: os, fim: s, txt: `${nomeTxt(o)} fica só ${faixa(os, s)}` });
    else plano.push({ o, tipo: 'divide', ini: os, fim: s, ini2: e, fim2: oe, txt: `${nomeTxt(o)} fica ${faixa(os, s)} e ${faixa(e, oe)}` });
  }
  return plano;
}

// Resposta: 'sob' (sobrescrever), 'manter' (as duas lado a lado) ou null (fechou sem escolher).
function perguntaEncaixe(nova, plano) {
  const s = U.toMin(nova.horario);
  return new Promise((resolve) => {
    openModal(`<div class="modal-body confirm">
      <p><b>${esc(nova.nome || nomeTxt(nova))}</b> (${faixa(s, s + nova.duracao)}) cai no horário de outra tarefa. O que fazer?</p>
      <p class="muted sm">Se sobrescrever:</p>
      <ul class="encaixe-lista">${plano.map((p) => `<li>${esc(p.txt)}</li>`).join('')}</ul>
      <p class="hint">Sobrescrever: a outra some nesse horário e não conta como não feita. Manter as duas: ficam lado a lado. Vale só para este dia.</p>
      <footer class="modal-actions"><span class="grow"></span>
        <button type="button" class="btn ghost" data-action="ask-manter">Manter as duas</button>
        <button type="button" class="btn primary" data-action="ask-yes" autofocus>Sobrescrever</button>
      </footer></div>`);
    askResolver = (v) => resolve(v === true ? 'sob' : v === 'manter' ? 'manter' : null);
  });
}

// Confere o dia e, se a tarefa cair em cima de outra, pergunta. Devolve true se perguntou.
async function resolveEncaixe(nova, date, antes = null) {
  const dia = await ensureDay(date).catch(() => null);
  if (!dia) return false;
  if (nova.data && !dia.some((x) => x.id === nova.id)) dia.push(nova);
  // Evento da agenda marcado para sobrescrever (v60): não pergunta, e vale também para o que já se cruzava com ele.
  const sobre = !!(nova.sobre || gcalRegraDe(nova)?.sobre);
  // O que já se cruzava com o horário planejado continua como estava (não pergunta de novo).
  const plano = planoEncaixe(nova, dia).filter((p) => {
    if (!antes || sobre) return true;
    const os = U.toMin(p.o.horario);
    return !(os < antes.e && os + duracao(p.o) > antes.s);
  });
  if (!plano.length) return false;
  if (sobre) {
    // Corta ou divide as outras sem perguntar. A que sumiria inteira não some: fica lado a lado.
    const corta = plano.filter((p) => p.tipo !== 'tira');
    const fica = plano.filter((p) => p.tipo === 'tira');
    if (corta.length) aplicaEncaixe(corta, date);
    if (fica.length) {
      persist(
        db.batch(
          fica.map((p) => {
            p.o.manter = true;
            return { type: 'update', col: 'dailyTasks', id: p.o.id, data: { manter: true } };
          }),
        ),
      );
    }
    render();
    return false;
  }
  const r = await perguntaEncaixe(nova, plano);
  if (r === 'sob') {
    aplicaEncaixe(plano, date);
    toast('Sobrescrito: a outra tarefa saiu desse horário.');
  } else if (r === 'manter') {
    const ops = plano.map((p) => {
      p.o.manter = true;
      return { type: 'update', col: 'dailyTasks', id: p.o.id, data: { manter: true } };
    });
    persist(db.batch(ops));
  }
  render();
  return true;
}

// Bloco da rotina ainda intocado, da mesma categoria e sem cliente/curso (ou com o mesmo) da tarefa t.
const blocoLivre = (b, t) =>
  b !== t && !b.removido && !fechada(b) && !isRunning(b) && !elapsed(b) && !(b.sessoes || []).some((x) => x.i) &&
  b.origem === 'fixa' && b.horario && !b.fimAberto && b.categoriaId === t.categoriaId &&
  (!b.clienteId || b.clienteId === t.clienteId) && (!b.itemId || b.itemId === t.itemId) && tituloGenerico(b);
// Bloco "genérico": sem título próprio (vazio, o nome da categoria, do cliente ou do item). "Responder e-mails" não é.
function tituloGenerico(b) {
  const n = norm((b.titulo || '').trim());
  return !n || n === 'trabalho' || [catById(b.categoriaId)?.nome, cliById(b.clienteId)?.nome, itemOf(b)?.nome].some((x) => x && norm(x) === n);
}

// Depois de concluir com horário: o bloco da rotina da mesma categoria que cai no horário feito some
// (ex.: trabalhou 7h30–15h, o bloco "Trabalho 13h–17h30" não fica sobrando 15h–17h30; vira pausa).
// Depois, se cair em cima de outra tarefa, pergunta: sobrescrever ou manter as duas.
// Horário planejado da tarefa (antes de virar o horário feito).
const planoDe = (t) => {
  const s = t.horario && !t.fimAberto ? U.toMin(t.horario) : null;
  return s == null ? null : { s, e: s + duracao(t) };
};
async function depoisDeFeito(t, antes = null) {
  const sp = spanOf(t);
  const dia = S.days[t.data];
  if (!sp?.real || sp.s < 0 || sp.s >= 1440 || !dia) return;
  const ops = [];
  for (const b of visible(dia)) {
    if (!blocoLivre(b, t)) continue;
    const bs = U.toMin(b.horario);
    if (bs + duracao(b) <= sp.s || bs >= sp.e) continue;
    b.removido = true;
    b.absorvidoPor = t.id;
    ops.push({ type: 'update', col: 'dailyTasks', id: b.id, data: { removido: true, absorvidoPor: t.id } });
  }
  if (ops.length) {
    persist(db.batch(ops));
    render();
  }
  const nome = nomeTxt(t);
  const sobre = !!(t.sobre || gcalRegraDe(t)?.sobre);
  await resolveEncaixe({ id: t.id, nome, titulo: t.titulo, categoriaId: t.categoriaId, sobre, horario: U.fromMin(sp.s), duracao: Math.min(1440, sp.e) - sp.s }, t.data, antes);
  // Virou a madrugada: o pedaço depois da meia-noite também confere as tarefas dos dias seguintes.
  for (let k = 1; k <= 3 && sp.e > 1440 * k; k++) {
    await resolveEncaixe({ id: t.id, nome, titulo: t.titulo, categoriaId: t.categoriaId, sobre, horario: '00:00', duracao: Math.min(1440, sp.e - 1440 * k) }, U.addDays(t.data, k));
  }
}

// Registra que a tarefa foi feita de i até f (ms) e conclui.
function feitoEntre(t, i, f, ops = [], cj = null) {
  const antes = t.cronometroInicio || (t.sessoes || []).some((x) => x.i) ? null : planoDe(t);
  if (isRunning(t)) stopTimer(t, ops);
  t.sessoes = [...(t.sessoes || []).filter((x) => x.i), { i, f, manual: true, ...(cj ? { cj } : {}) }];
  t.tempoGasto = Math.round((t.tempoGasto || 0) + (f - i) / 1000);
  const extra = { sessoes: t.sessoes, tempoGasto: t.tempoGasto, cronometroInicio: null };
  const sp = spanOf(t);
  if (sp && sp.s >= 0 && sp.s < 1440) {
    Object.assign(extra, { horario: U.fromMin(sp.s), duracao: Math.max(1, sp.e - sp.s), fimAberto: false });
    if (t.origem === 'fixa') extra.ajustado = true;
  }
  closeModal();
  setDone(t, true, extra, ops);
  toast(`Concluída: ${spanTxt(spanOf(t))} · ${U.fmtDur(elapsed(t))}.`);
  depoisDeFeito(t, antes);
}

function aplicaEncaixe(plano, date) {
  const ops = [];
  for (const p of plano) {
    const o = p.o;
    if (p.tipo === 'tira') {
      // Some do dia (dá para restaurar no Calendário). Não conta como não feita.
      o.removido = true;
      ops.push({ type: 'update', col: 'dailyTasks', id: o.id, data: { removido: true } });
      continue;
    }
    // "ajustado": se a rotina for editada depois, o horário deste dia não volta ao da rotina.
    const patch = { horario: U.fromMin(p.ini), duracao: p.fim - p.ini, ajustado: true };
    Object.assign(o, patch);
    ops.push({ type: 'update', col: 'dailyTasks', id: o.id, data: patch });
    if (p.tipo === 'divide') {
      const c = {
        id: U.newId(), titulo: o.titulo, categoriaId: o.categoriaId || null, clienteId: o.clienteId || null, itemId: o.itemId || null,
        servico: o.servico || null, pessoa: o.pessoa || null, aviso: o.aviso ?? null, avisoAntes: o.avisoAntes ?? null,
        data: date, horario: U.fromMin(p.ini2), duracao: p.fim2 - p.ini2, fimAberto: false,
        concluido: false, origem: 'avulsa', recurringTaskId: null, removido: false, ajustado: true,
      };
      S.days[date].push(c);
      ops.push({ type: 'set', col: 'dailyTasks', id: c.id, data: c });
    }
  }
  persist(db.batch(ops));
}

const formData = (form) => Object.fromEntries(new FormData(form));
// Texto "um por linha" → lista sem vazios nem repetidos.
const linhas = (txt) => {
  const out = [];
  for (const l of String(txt || '').split('\n')) {
    const v = l.trim().slice(0, 60);
    if (v && !out.some((o) => norm(o) === norm(v))) out.push(v);
  }
  return out.slice(0, 40);
};
const avisoData = (f) => ({ aviso: f.aviso === 'on', avisoAntes: Number(f.avisoAntes) || 0 });

// Liga o cronômetro (da tarefa ou de uma nova) a partir de ini (ms; null = agora).
function iniciaDe(p, ini) {
  const t = p.taskId ? findTask(p.taskId, p.date) : null;
  if (p.taskId) {
    if (!t) return closeModal();
    const ops = [];
    if (S.pedirConclusao === t.id) S.pedirConclusao = null;
    startTimer(t, ops, ini || Date.now());
    closeModal();
    render();
    persist(db.batch(ops));
    return toast(`Cronômetro ligado${ini ? ` desde ${hhmm(t.cronometroInicio)}` : ''}: ${t.titulo}`);
  }
  if (ini) p.inicio = ini;
  return startTask(p);
}

// Começou no passado e o horário da tarefa já acabou (ou faz mais de 3 h): ainda está fazendo ou já terminou?
function perguntaTerminou(p, ini, tb, fimPl) {
  const desde = U.fmtDur((Date.now() - ini) / 1000);
  // Começou em outro dia: escolhe também em que dia terminou (do dia do início até hoje).
  const dIni = U.ymd(new Date(ini));
  const dias = [];
  for (let d = dIni; d <= U.todayStr() && dias.length < 8; d = U.addDays(d, 1)) dias.push(d);
  const dFim = fimPl && fimPl <= Date.now() ? U.ymd(new Date(fimPl)) : dIni;
  const diaSel =
    dias.length > 1
      ? `<label class="comecei-campo"><span>No dia:</span><select name="fimDia" aria-label="Dia em que terminou">${dias
          .map((d) => `<option value="${d}" ${d === dFim ? 'selected' : ''}>${esc(U.fmtDiaCurto(d))}</option>`)
          .join('')}</select></label>`
      : '';
  const pl = tb?.horario ? faixa(U.toMin(tb.horario), U.toMin(tb.horario) + duracao(tb)) : '';
  openModal(`<form class="modal-body start comecei terminou" data-form="terminou" data-p="${esc(JSON.stringify({ ...p, inicio: ini }))}">
    <header class="modal-head"><h2>Ainda está fazendo?</h2>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="Fechar">${icon('x')}</button></header>
    <p>${
      fimPl && tb
        ? `<b>${esc(nomeTxt(tb))}</b> estava marcada para ${pl}, e esse horário já passou.`
        : `Você começou às ${hhmm(ini)}, faz ${desde}.`
    }</p>
    <button type="button" class="btn soft full" data-action="comecei-seguindo">${icon('play')}Ainda estou fazendo <small class="muted">(desde ${hhmm(ini)})</small></button>
    <div class="terminou-fim">
      ${diaSel}
      <label class="comecei-campo"><span>Terminei às:</span><input type="time" name="fim" required value="${fimPl ? hhmm(fimPl) : ''}" aria-label="Horário em que terminou" ${fimPl ? '' : 'autofocus'}></label>
      <button type="submit" class="btn primary">${icon('check')}Já terminei</button>
    </div>
  </form>`);
}

const FORMS = {
  gcal: async (form) => {
    const fd = new FormData(form);
    const nome = String(fd.get('nome') || '').trim().slice(0, 40);
    const i = form.dataset.i === '' ? -1 : Number(form.dataset.i);
    let lista;
    if (i >= 0) {
      if (!nome) return toast('Dê um nome para a agenda.');
      if (!S.profile.gcal[i]) return closeModal();
      lista = S.profile.gcal.map((a, k) => (k === i ? { ...a, nome } : a));
    } else {
      const campo = form.elements.cal;
      const daLista = campo?.tagName === 'SELECT';
      const cru = String(fd.get('cal') || '');
      const cal = gcalCal(daLista ? cru : cru.toLowerCase());
      if (!cal) return toast(daLista ? 'Escolha a agenda.' : 'Digite o e-mail ou o ID da agenda.');
      if (S.profile.gcal.some((a) => gcalCal(a.url).toLowerCase() === cal.toLowerCase())) return toast('Essa agenda já está ligada.');
      if (S.profile.gcal.length >= GCAL_MAX) return toast(`Dá para ligar até ${GCAL_MAX} agendas.`);
      const daAgenda = daLista ? String(campo.selectedOptions?.[0]?.textContent || '').trim().slice(0, 40) : '';
      lista = [...S.profile.gcal, { id: U.newId(), nome: nome || daAgenda || 'Agenda', url: gcalUrl(cal) }];
    }
    S.profile.gcal = gcalLimpa(lista);
    gcalPede({ gcal: S.profile.gcal });
    S.gcalFut = null;
    closeModal();
    render();
    toast(i >= 0 ? 'Agenda salva.' : 'Agenda ligada.');
  },
  'gcal-regra': async (form) => {
    const k = gcalChave(form.dataset.k);
    if (!k) return closeModal();
    if (form.dataset.salvando) return;
    const fd = new FormData(form);
    const titulo = String(fd.get('titulo') || '').trim().slice(0, 120);
    const cat = catById(fd.get('cat')) ? String(fd.get('cat')) : null;
    const durN = Math.trunc(Number(fd.get('dur')));
    const dur = durN >= 5 && durN <= 1440 ? durN : null;
    const off = fd.get('off') === 'on';
    const av = String(fd.get('aviso') ?? '');
    const comAviso = av !== '' && av !== 'off' && AVISOS.some(([m]) => m === Number(av));
    const antiga = S.profile.gcalRegras.find((r) => r.k === k);
    const n = antiga?.n || S.gcalFut?.tarefas.find((t) => t.gcal.k === k)?.gcal.t || k;
    form.dataset.salvando = '1';
    const ok = await gcalGuardaRegra({ k, n, titulo, cat, dur, off, sobre: fd.get('sobre') === '1', aviso: comAviso ? true : av === 'off' ? false : null, antes: comAviso ? Number(av) : null }).catch((err) => (toast(errMsg(err)), null));
    delete form.dataset.salvando;
    if (!ok) return;
    closeModal();
    render();
    toast(off ? 'Esse evento não vem mais para o app.' : ok.vazia ? 'Voltou a vir como está na agenda.' : 'Marcado. Vale para as próximas vezes.');
  },
  async 'aviso-varias'(form) {
    const min = Number(form.elements.min.value);
    if (!AVISOS.some(([m]) => m === min)) return;
    const ids = new Set([...form.querySelectorAll('input[name="r"]:checked')].map((x) => x.value));
    const soltas = form.elements.soltas.checked;
    if (!ids.size && !soltas) return toast('Marque pelo menos uma.');
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    try {
      const today = U.todayStr();
      const ops = [];
      let nr = 0;
      let nt = 0;
      for (const r of S.recurring) {
        if (!ids.has(r.id)) continue;
        nr++;
        if (r.avisoAntes === min) continue;
        r.avisoAntes = min;
        ops.push({ type: 'update', col: 'recurringTasks', id: r.id, data: { avisoAntes: min } });
      }
      // As tarefas já criadas de hoje em diante: as da rotina marcada e, se pedido, as avulsas.
      for (const t of (await db.range('dailyTasks', 'data', today, '9999-12-31')).map(normTarefa)) {
        if (t.removido || !t.horario || fechada(t)) continue;
        if (t.recurringTaskId ? !ids.has(t.recurringTaskId) : !soltas) continue;
        if (!t.recurringTaskId) nt++;
        if (t.avisoAntes === min) continue;
        ops.push({ type: 'update', col: 'dailyTasks', id: t.id, data: { avisoAntes: min } });
        const mem = (S.days[t.data] || []).find((x) => x.id === t.id);
        if (mem) mem.avisoAntes = min;
      }
      await db.batch(ops);
      closeModal();
      render();
      const partes = [nr ? `${nr} da rotina` : '', nt ? `${nt} avulsa${nt > 1 ? 's' : ''}` : ''].filter(Boolean);
      toast(partes.length ? `Aviso mudado: ${partes.join(' e ')}.` : 'Nenhuma tarefa com horário para mudar.');
    } finally {
      btn.disabled = false;
    }
  },
  feriado(form) {
    const el = form.elements;
    const lista = [...S.profile.feriados];
    const i = form.dataset.i === '' ? -1 : Number(form.dataset.i);
    const velho = lista[i];
    const novo = { n: el.n.value, t: el.t.value };
    if (velho && velho.md == null) novo.mov = velho.mov;
    else if (/^\d{4}-\d{2}-\d{2}$/.test(el.d.value)) novo.md = el.d.value.slice(5);
    else return toast('Escolha o dia.');
    if (!novo.n.trim()) return toast('Escreva o nome.');
    if (velho) lista[i] = novo;
    else lista.push(novo);
    if (FER.limpaLocais(lista).length !== lista.length) return toast(lista.length > 80 ? 'A lista chegou ao limite de 80 feriados.' : 'Confira o dia e o tipo.');
    closeModal();
    ferSalva(lista);
  },
  obs(form) {
    if (saveObs(form) === false) return;
    closeModal();
  },

  ident(form) {
    const t = findTask(form.dataset.id, form.dataset.date);
    if (!t) return closeModal();
    const el = form.elements;
    const data = {};
    const ops = [];
    if (el.itemId) {
      if (!el.itemId.value) return toast('Escolha qual foi.'), el.itemId.focus();
      data.itemId = el.itemId.value;
    }
    if (isWork(t.categoriaId)) {
      const c = cliById(el.cli ? el.cli.value : t.clienteId);
      if (el.cli && !c) return toast('Escolha o cliente.'), el.cli.focus();
      const usaLista = !form.querySelector('[data-ident-serv-sel]').hidden && el.servSel.value !== '__outro';
      const servico = (usaLista ? el.servSel.value : el.servNovo.value).trim();
      if (!servico) return toast('Diga o que você fez.'), (usaLista ? el.servSel : el.servNovo).focus();
      const pedePessoa = !form.querySelector('[data-ident-pessoa]').hidden;
      const pessoa = pedePessoa ? el.pessoa.value.trim() : t.pessoa || '';
      if (pedePessoa && !pessoa) return toast('Escreva o nome da pessoa.'), el.pessoa.focus();
      Object.assign(data, { clienteId: c?.id || null, servico, pessoa: pessoa || null, titulo: [servico, pessoa].filter(Boolean).join(' · ') });
      if (c) {
        // Serviço novo e nome novo ficam guardados no cliente para a próxima vez.
        const patch = {};
        if (!servicosOf(c).some((x) => norm(x) === norm(servico))) patch.servicos = c.servicos = [...servicosOf(c), servico];
        if (pessoa && !(c.pessoas || []).some((x) => norm(x) === norm(pessoa))) patch.pessoas = c.pessoas = [pessoa, ...(c.pessoas || [])].slice(0, 60);
        if (Object.keys(patch).length) ops.push({ type: 'update', col: 'clients', id: c.id, data: patch });
      }
    }
    Object.assign(t, data);
    ops.push({ type: 'update', col: 'dailyTasks', id: t.id, data });
    persist(db.batch(ops));
    const next = identNext;
    identNext = null;
    closeModal();
    render();
    next?.(t);
  },

  finish(form) {
    const t = findTask(form.dataset.id, form.dataset.date);
    if (!t) return closeModal();
    const modo = form.dataset.modo;
    const el = form.elements;
    const obs = el.obs.value.trim();
    const temSess = (t.sessoes || []).some((x) => x.i);
    const refazer = !!form.dataset.mexeu || !temSess;
    let i = null;
    let g = null;
    if (refazer) {
      const ini = U.toMin(el.ini.value);
      g = finGasto(el);
      if (ini == null || g == null || el.fim.value === '') return toast('Preencha o início e o término.');
      if (g <= 0) return toast('O tempo gasto precisa ser maior que zero.'), el.gh.focus();
      i = tsOf(t.data, (Number(form.dataset.off) || 0) * 1440 + ini);
    }
    const ops = [];
    if (isRunning(t)) stopTimer(t, ops);
    const extra = {};
    if (refazer) {
      // As horas ditas aqui passam a ser o registro do que foi feito.
      const antes = (t.sessoes || []).map((x) => x.obs).filter(Boolean).join(' · ');
      const nota = obs || antes;
      t.sessoes = [{ i, f: i + g * 60_000, ...(nota ? { obs: nota } : {}), manual: true }];
      t.tempoGasto = g * 60;
      Object.assign(extra, { sessoes: t.sessoes, tempoGasto: t.tempoGasto, cronometroInicio: null });
    } else {
      const last = t.sessoes[t.sessoes.length - 1];
      if (obs !== (last.obs || '')) {
        if (obs) last.obs = obs;
        else delete last.obs;
      }
      extra.sessoes = t.sessoes;
    }
    // A tarefa passa a ficar no horário em que foi feita (na agenda e no calendário).
    const antes = planoDe(t);
    const sp = spanOf(t);
    if (sp && sp.s >= 0 && sp.s < 1440) {
      Object.assign(extra, { horario: U.fromMin(sp.s), duracao: Math.max(1, sp.e - sp.s), fimAberto: false });
      if (t.origem === 'fixa') extra.ajustado = true;
    }
    closeModal();
    if (modo === 'ajustar') {
      Object.assign(t, extra);
      ops.push({ type: 'update', col: 'dailyTasks', id: t.id, data: extra });
      render();
      persist(db.batch(ops));
      toast(`Horário ajustado: ${spanTxt(spanOf(t))} · ${U.fmtDur(elapsed(t))}.`);
      return depoisDeFeito(t, antes);
    }
    setDone(t, true, extra, ops);
    toast(`Concluída: ${spanTxt(spanOf(t))} · ${U.fmtDur(elapsed(t))}.`);
    depoisDeFeito(t, antes);
  },

  'start-novo'(form) {
    const servico = form.elements.servico.value.trim();
    if (!servico) return form.elements.servico.focus();
    const box = form.closest('.modal-body');
    const pessoa = box.querySelector('[data-start-pessoa]');
    if (pessoa && !pessoa.value.trim()) {
      pessoa.focus();
      return toast('Escreva o nome da pessoa.');
    }
    return askComecei({ cliId: box.dataset.startCli, servico, pessoa: pessoa?.value || '', bloco: box.dataset.startBloco, dia: box.dataset.startDia });
  },

  comecei(form) {
    let p = {};
    try {
      p = JSON.parse(form.dataset.p || '{}');
    } catch {}
    const t = p.taskId ? findTask(p.taskId, p.date) : null;
    const v = form.elements.ini.value;
    const dia = t?.data || p.dia || U.todayStr();
    if (!v && dia < U.todayStr()) return form.elements.ini.focus(), toast('Coloque a hora em que começou.');
    let ini = null;
    if (v) {
      ini = tsOf(dia, U.toMin(v));
      if (ini > Date.now() + 60_000) {
        form.elements.ini.focus();
        return toast('Esse horário ainda não chegou.');
      }
      // Hora de agora (sem mudar): começa no segundo exato, não no minuto cheio.
      if (Date.now() - ini < 60_000) ini = null;
    }
    if (ini && !p.seguindo) {
      const tb = t || (p.bloco ? findTask(p.bloco, dia) : null);
      const fimPl = tb?.horario && !tb.fimAberto ? tsOf(tb.data, U.toMin(tb.horario) + duracao(tb)) : null;
      if ((fimPl && fimPl <= Date.now()) || Date.now() - ini >= 3 * 3600_000) return perguntaTerminou(p, ini, tb, fimPl);
    }
    return iniciaDe(p, ini);
  },

  terminou(form) {
    let p = {};
    try {
      p = JSON.parse(form.dataset.p || '{}');
    } catch {}
    const t = p.taskId ? findTask(p.taskId, p.date) : null;
    const ini = Number(p.inicio);
    const v = form.elements.fim.value;
    if (!v || !ini) return form.elements.fim.focus();
    const fimDia = form.elements.fimDia?.value;
    let fim = tsOf(fimDia || t?.data || p.dia || U.todayStr(), U.toMin(v));
    if (fim <= ini && !fimDia) fim += 86_400_000; // passou da meia-noite
    if (fim <= ini) return toast('O fim tem que ser depois do início.'), form.elements.fim.focus();
    if (fim > Date.now() + 60_000) return toast('Esse horário ainda não chegou.'), form.elements.fim.focus();
    if (p.taskId) {
      if (!t) return closeModal();
      return feitoEntre(t, ini, fim);
    }
    return startTask({ ...p, inicio: ini, fim });
  },

  // Tarefa conjunta: o nome novo entra na Lista da categoria e já fica marcado.
  'conj-livre'(form) {
    const k = catById(S.conj?.cat);
    const nome = form.elements.nome.value.trim();
    if (!k) return closeModal();
    if (!nome) return form.elements.nome.focus();
    const it = itemNaLista(k, nome);
    if (it && !S.conj.sel.includes(it.id)) S.conj.sel.push(it.id);
    openConj();
  },

  'conj-todos'(form) {
    conjTodos(form.elements.servico.value);
    form.elements.servico.value = '';
  },

  'start-livre'(form) {
    const box = form.closest('.modal-body');
    const k = catById(box.dataset.startCat);
    const nome = form.elements.nome.value.trim();
    if (!nome) return form.elements.nome.focus();
    const it = itemNaLista(k, nome);
    if (!it) return askComecei({ catId: box.dataset.startCat, servico: nome, bloco: box.dataset.startBloco, dia: box.dataset.startDia });
    // Com "Tarefas da lista", pergunta a tarefa como nos outros itens.
    if (subsOf(k).length) return openStart({ cat: k.id, item: it.id, bloco: box.dataset.startBloco, dia: box.dataset.startDia });
    return askComecei({ catId: k.id, itemId: it.id, bloco: box.dataset.startBloco, dia: box.dataset.startDia });
  },

  async daily(form) {
    const f = formData(form);
    const id = form.dataset.id;
    let salva = null; // a tarefa como ficou, para conferir o encaixe
    let mudouHora = !id;
    let regraNova = null; // tarefa da agenda: a regra do evento, se algo mudou
    if (form.dataset.salvando) return; // evita salvar duas vezes enquanto confere o dia
    const cli = isWork(f.categoriaId) ? cliById(f.clienteId) : null;
    // v64: cliente e "qual" são opcionais ao salvar (mudar horário, nome...). Quem pede é o Iniciar/Concluir (identFalta).
    form.dataset.salvando = '1';
    const patch = {
      titulo: f.titulo.trim(),
      categoriaId: f.categoriaId || null,
      clienteId: cli?.id || null,
      itemId: (itensOf(catById(f.categoriaId)).length && f.itemId) || null,
      servico: cli ? f.titulo.trim() : null,
      pessoa: (cli?.pedeNome && f.pessoa?.trim()) || null,
      horario: f.horario || null,
      duracao: (f.horario && durDoForm(form)) || null,
      ...avisoData(f),
    };
    // Nome só com espaços: avisa e libera o Salvar de novo (antes o botão ficava travado).
    if (!patch.titulo) {
      delete form.dataset.salvando;
      return toast('Dê um nome para a tarefa.'), form.elements.titulo?.focus();
    }
    // Serviço novo fica guardado no cliente para a próxima vez.
    if (cli && !servicosOf(cli).some((x) => norm(x) === norm(patch.titulo))) {
      cli.servicos = [...servicosOf(cli), patch.titulo];
      persist(db.update('clients', cli.id, { servicos: cli.servicos }));
    }
    // Nome novo (ex.: Fotografia) fica guardado no cliente para a próxima vez.
    if (patch.pessoa && !(cli.pessoas || []).some((x) => norm(x) === norm(patch.pessoa))) {
      cli.pessoas = [patch.pessoa, ...(cli.pessoas || [])].slice(0, 60);
      persist(db.update('clients', cli.id, { pessoas: cli.pessoas }));
    }
    if (id) {
      const oldDate = form.dataset.oldDate;
      const newDate = f.data || oldDate;
      const t = findTask(id, oldDate);
      patch.data = newDate;
      const tempo = form.elements.tempoMin;
      let refeito = false;
      if (form.dataset.real && t && newDate === oldDate) {
        // Com cronômetro ou já feita: Início, Tempo gasto e Término andam juntos.
        const ini = U.toMin(patch.horario);
        const g = tempo.value === '' ? null : Math.max(0, Math.round(Number(tempo.value)));
        const mexeuIni = patch.horario !== form.dataset.ini0;
        const mexeuFim = (f.fim || '') !== (form.dataset.fim0 || '');
        const mexeuG = tempo.value !== tempo.dataset.orig;
        const nowRel = Math.floor((Date.now() - U.parseYmd(oldDate).getTime()) / 60_000);
        let fa = U.toMin(f.fim);
        if (fa != null && ini != null && fa <= ini) fa += 1440;
        if (!mexeuIni && !mexeuFim && !mexeuG) {
          // Nada mudou nas horas: o planejado da tarefa fica como estava.
          Object.assign(patch, { horario: t.horario, duracao: t.duracao || null });
        } else if (isRunning(t) && !mexeuG && (!mexeuFim || fa == null || fa > nowRel)) {
          // Continua rodando. Mudar o Início muda quando ele começou (ex.: "comecei 10h30"); o planejado fica como estava,
          // a não ser que tenha colocado um Término depois de agora (até quando vai o bloco).
          if (!mexeuFim || fa == null) Object.assign(patch, { horario: t.horario, duracao: t.duracao || null });
          if (mexeuIni && ini != null) {
            const novo = tsOf(newDate, ini);
            const atual = Math.min(...(t.sessoes || []).filter((x) => x.i).map((x) => x.i));
            if (novo > Date.now()) {
              delete form.dataset.salvando;
              form.elements.horario.focus();
              return toast('Esse horário ainda não chegou.');
            }
            // Bem mais cedo (ex.: digitou 02:11 querendo 14:11): confirma com um segundo Salvar.
            if (atual - novo > 3 * 3600_000 && form.dataset.confirmaIni !== f.horario) {
              form.dataset.confirmaIni = f.horario;
              delete form.dataset.salvando;
              form.elements.horario.focus();
              return toast(`Começou às ${f.horario}? Fica rodando há ${U.fmtDur(Math.round((Date.now() - novo) / 1000))}. Toque em Salvar de novo para confirmar.`, 6000);
            }
            if (mudaInicio(t, novo)) Object.assign(patch, { sessoes: t.sessoes, tempoGasto: t.tempoGasto, cronometroInicio: t.cronometroInicio });
          }
        } else if (ini != null && g) {
          // Um registro só: do início até início + tempo gasto (para o cronômetro, se estiver rodando).
          const i = tsOf(newDate, ini);
          const nota = (t.sessoes || []).map((x) => x.obs).filter(Boolean).join(' · ');
          Object.assign(patch, {
            sessoes: [{ i, f: i + g * 60_000, ...(nota ? { obs: nota } : {}), manual: true }],
            tempoGasto: g * 60, cronometroInicio: null, duracao: g, fimAberto: false,
          });
          if (S.pedirConclusao === t.id) S.pedirConclusao = null;
          refeito = true;
        }
      } else if (tempo && tempo.value !== '' && tempo.value !== tempo.dataset.orig) {
        // Tempo corrigido à mão: substitui o acumulado (e reinicia a contagem se estiver rodando).
        patch.tempoGasto = Math.max(0, Math.round(Number(tempo.value) * 60));
        if (t && isRunning(t)) patch.cronometroInicio = Date.now();
      }
      if (t && t.origem === 'google' && t.gcal?.k) {
        const era = { titulo: t.titulo, categoriaId: t.categoriaId || null, horario: t.horario || null, duracao: t.duracao || (t.horario ? S.profile.duracaoPadrao || 30 : null), aviso: t.aviso ?? true, avisoAntes: Number.isFinite(t.avisoAntes) ? t.avisoAntes : S.profile.avisoAntes };
        regraNova = gcalRegraMudada(t, era, patch, !form.dataset.real && newDate === oldDate, 'sobre' in f ? f.sobre === '1' : null);
      }
      if (t) {
        mudouHora = t.horario !== patch.horario || (t.duracao || null) !== patch.duracao || newDate !== oldDate;
        if (mudouHora && t.origem === 'fixa') patch.ajustado = true;
        // Tarefa já feita: mudar o horário, o fim ou o tempo gasto muda também o registro (agenda, calendário e relatórios).
        const mexeuTempo = patch.tempoGasto != null;
        if (!refeito && !(form.dataset.real && newDate === oldDate) && t.concluido && !isRunning(t) && patch.horario && (mudouHora || mexeuTempo)) {
          const mudouPlano = t.horario !== patch.horario || (t.duracao || null) !== patch.duracao;
          const g = Math.max(1, mexeuTempo ? Math.round(patch.tempoGasto / 60) : mudouPlano && patch.duracao ? patch.duracao : Math.round(elapsed(t) / 60));
          const i = tsOf(newDate, U.toMin(patch.horario));
          const nota = (t.sessoes || []).map((x) => x.obs).filter(Boolean).join(' · ');
          Object.assign(patch, { sessoes: [{ i, f: i + g * 60_000, ...(nota ? { obs: nota } : {}), manual: true }], tempoGasto: g * 60, duracao: g, fimAberto: false });
        }
        Object.assign(t, patch);
        if (newDate !== oldDate) {
          S.days[oldDate] = S.days[oldDate].filter((x) => x !== t);
          S.days[newDate]?.push(t);
        }
      }
      persist(db.update('dailyTasks', id, patch));
      salva = t ? t : { ...patch, id };
    } else {
      const t = { id: U.newId(), ...patch, data: f.data, concluido: false, origem: 'avulsa', recurringTaskId: null, removido: false };
      S.days[t.data]?.push(t);
      persist(db.set('dailyTasks', t.id, t));
      salva = t;
    }
    if (regraNova) {
      const ok = await gcalGuardaRegra(regraNova, id).catch(() => null);
      if (ok) toast('Salvo. Vale para as próximas vezes deste evento.');
    }
    render();
    // Caiu em cima de outra tarefa? Pergunta: sobrescrever ou manter as duas.
    // Evento da agenda que sobrescreve e ainda não foi feito: a agenda do dia já abre o espaço sozinha, sem mexer nas outras.
    const soDesenho = !!(salva.sobre || gcalRegraDe(salva)?.sobre) && !temRegistro(salva);
    if (mudouHora && salva.horario && salva.duracao && !soDesenho) {
      if (!(await resolveEncaixe(salva, salva.data))) closeModal();
      render();
      return;
    }
    closeModal();
  },

  async rec(form) {
    const f = formData(form);
    const mensal = f.repete === 'mes';
    const ciclo = f.repete === 'ciclo';
    const dias = new FormData(form).getAll('dias').map(Number).sort();
    const diaDoMes = Math.min(31, Math.max(1, Math.round(Number(f.diaDoMes) || 0)));
    const cicloDias = Math.round(Number(f.cicloDias));
    if (mensal && !Number(f.diaDoMes)) return toast('Escolha o dia do mês.');
    if (ciclo && !(cicloDias >= 1 && cicloDias <= 60)) return toast('Escolha de quantos em quantos dias (1 a 60).');
    if (ciclo && !(DATA_YMD.test(f.cicloInicio || '') && !Number.isNaN(Date.parse(`${f.cicloInicio}T12:00:00Z`)))) return toast('Escolha o primeiro dia.');
    if (!mensal && !ciclo && !dias.length) return toast('Escolha pelo menos um dia da semana.');
    const aberto = f.semFim === 'on';
    const data = {
      titulo: f.titulo.trim(),
      categoriaId: f.categoriaId || null,
      clienteId: (isWork(f.categoriaId) && f.clienteId) || null,
      itemId: (itensOf(catById(f.categoriaId)).length && f.itemId) || null,
      horario: f.horario || null,
      duracao: aberto ? null : durDoForm(form),
      fimAberto: aberto,
      ...avisoData(f),
      repete: mensal ? 'mes' : ciclo ? 'ciclo' : 'semana',
      diaDoMes: mensal ? diaDoMes : null,
      diasDaSemana: mensal || ciclo ? [] : dias,
      cicloDias: ciclo ? cicloDias : null,
      cicloInicio: ciclo ? f.cicloInicio : null,
      sobre: f.sobre === 'on',
      painel: f.painel === 'on',
      ativo: true,
    };
    if (!data.titulo) return;
    if (!data.horario) return toast('Na rotina o horário é obrigatório.');
    const id = form.dataset.id;
    const today = U.todayStr();
    closeModal();
    if (id) {
      Object.assign(S.recurring.find((r) => r.id === id) || {}, data);
      // Atualiza as tarefas já geradas de hoje em diante que ainda não foram concluídas.
      const inst = await db.where('dailyTasks', 'recurringTaskId', '==', id);
      const { diasDaSemana, ativo, repete, diaDoMes: _d, cicloDias: _c, cicloInicio: _ci, painel: _p, ...fields } = data;
      const ops = [{ type: 'update', col: 'recurringTasks', id, data }];
      for (const t of inst) {
        if (t.data < today || fechada(t)) continue;
        // Com algo feito (tempo, sessões, notas): nunca apaga; só leva o nome/categoria novos, mantendo o horário do dia.
        if (!repeatsOn(data, t.data) && !temRegistro(t)) ops.push({ type: 'delete', col: 'dailyTasks', id: t.id });
        else if (!repeatsOn(data, t.data)) continue;
        else if (t.ajustado || temRegistro(t)) {
          // Dia com horário ajustado à mão (encaixe): mantém o horário daquele dia.
          const { horario, duracao: _dur, fimAberto, ...resto } = fields;
          ops.push({ type: 'update', col: 'dailyTasks', id: t.id, data: resto });
        } else ops.push({ type: 'update', col: 'dailyTasks', id: t.id, data: fields });
      }
      persist(db.batch(ops));
    } else {
      const r = { id: U.newId(), ...data, inicio: today };
      S.recurring.push(r);
      persist(db.set('recurringTasks', r.id, r));
    }
    invalidateFrom(today);
    render();
  },

  client(form) {
    const f = formData(form);
    const data = {
      nome: f.nome.trim(),
      categoriaId: workCatId(),
      observacoes: f.observacoes.trim(),
      status: f.status === 'finalizado' ? 'finalizado' : 'ativo',
      servicos: linhas(f.servicos),
      soFinanceiro: f.soFinanceiro === 'on',
      pedeNome: f.pedeNome === 'on',
    };
    if (!data.nome) return;
    const id = form.dataset.id;
    if (id) {
      Object.assign(S.clients.find((c) => c.id === id) || {}, data);
      persist(db.update('clients', id, data));
    } else {
      const c = { id: U.newId(), ...data };
      S.clients.push(c);
      persist(db.set('clients', c.id, c));
    }
    closeModal();
    render();
  },

  acesso(form) {
    const f = formData(form);
    const email = f.email.trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@/\\"'<>]+@[^\s@/\\"'<>]+\.[^\s@/\\"'<>]+$/.test(email)) return toast('Digite um e-mail válido.');
    const data = { admin: f.admin === 'on', liberadoPor: S.user.email, liberadoEm: Date.now() };
    const existing = S.acessos.find((a) => a.email === email);
    if (existing) Object.assign(existing, data);
    else S.acessos.push({ email, ...data });
    S.acessos.sort((a, b) => a.email.localeCompare(b.email));
    persist(access.set(email, data), () => (S.acessos = null));
    toast(`${email} liberado.`);
    render();
  },

  cat(form) {
    const f = formData(form);
    const data = { nome: f.nome.trim(), cor: f.cor === 'custom' ? f.corLivre : f.cor, icone: CAT_ICONES.some((x) => x[0] === f.icone) ? f.icone : null };
    if (!isCor(data.cor)) data.cor = PALETA[0];
    if (!data.nome) return;
    const id = form.dataset.id;
    if ('itens' in f) {
      // Mantém o id de cada item pelo nome, para o histórico continuar ligado.
      // Item tirado da lista fica guardado como oculto (o histórico dele continua com nome).
      const old = allItens(catById(id));
      const novos = linhas(f.itens).map((nome) => ({ id: old.find((o) => norm(o.nome) === norm(nome))?.id || U.newId(), nome }));
      data.itens = [...novos, ...old.filter((o) => !novos.some((n) => n.id === o.id)).map((o) => ({ ...o, oculto: true }))];
      data.subtarefas = linhas(f.subtarefas);
    }
    if (id) {
      Object.assign(catById(id) || {}, data);
      persist(db.update('categories', id, data));
    } else {
      const c = { id: U.newId(), ...data, ordem: S.categories.length ? Math.max(...S.categories.map((x) => x.ordem ?? 0)) + 1 : 0 };
      S.categories.push(c);
      persist(db.set('categories', c.id, c));
    }
    sortCats();
    closeModal();
    render();
  },
};

// Ordem das áreas: lista com a alça (duas linhas) para arrastar, ou as setas.
function openNavOrdem() {
  openModal(`<div class="modal-body nav-ordem">
    ${modalHead('Ordem das áreas')}
    <p class="muted sm">Arraste pela alça (as duas linhas) para mudar a ordem do menu e da barra de baixo.</p>
    <ul class="ordem-lista" data-ordem>${navItems()
      .map(
        (n) => `<li data-id="${n.id}"><span class="ordem-alca" title="Arrastar" aria-hidden="true"><i></i><i></i></span>${icon(n.id)}<span class="grow">${esc(n.label)}</span>
        <button type="button" class="icon-btn xs" data-action="ordem-mover" data-n="-1" aria-label="Subir ${esc(n.label)}">${icon('up')}</button>
        <button type="button" class="icon-btn xs" data-action="ordem-mover" data-n="1" aria-label="Descer ${esc(n.label)}">${icon('down')}</button></li>`,
      )
      .join('')}</ul>
    <footer class="modal-actions">
      <button type="button" class="btn ghost" data-action="nav-ordem-padrao">Voltar ao padrão</button>
      <span class="grow"></span>
      <button type="button" class="btn primary" data-action="nav-ordem-salvar">${icon('check')}Salvar</button>
    </footer>
  </div>`);
}
function salvaOrdem(ids) {
  S.profile.navOrdem = ids;
  persist(db.setProfile({ navOrdem: ids }));
  closeModal();
  root.innerHTML = ''; // refaz o menu na ordem nova
  render();
}
let arrasto = null;
document.addEventListener('pointerdown', (e) => {
  const alca = e.target.closest?.('.ordem-alca');
  if (!alca) return;
  e.preventDefault();
  arrasto = alca.closest('li');
  arrasto.classList.add('arrastando');
  alca.setPointerCapture?.(e.pointerId);
});
document.addEventListener('pointermove', (e) => {
  if (!arrasto) return;
  const ul = arrasto.parentElement;
  const depois = [...ul.children].find((x) => x !== arrasto && e.clientY < x.getBoundingClientRect().top + x.offsetHeight / 2);
  if (depois) {
    if (arrasto.nextElementSibling !== depois) ul.insertBefore(arrasto, depois);
  } else if (ul.lastElementChild !== arrasto) ul.appendChild(arrasto);
});
document.addEventListener('pointerup', () => {
  arrasto?.classList.remove('arrastando');
  arrasto = null;
});

// Pop-up do dia: fecha no X, no Esc ou tocando fora (apertou e soltou fora).
let popDown = false;
document.addEventListener('pointerdown', (e) => {
  popDown = e.target.id === 'daypop';
});
document.addEventListener('click', (e) => {
  if (e.target.id === 'daypop' && popDown && S.diaPop) ACTIONS['dia-fechar']();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && S.diaPop && !modal.open) ACTIONS['dia-fechar']();
});
// Dois cliques num dia do calendário abrem a agenda dele (ver 'cal-pick'). O "dblclick" do navegador
// não servia: o 1º clique redesenha o calendário e o 2º cai num botão novo.
let calUltimo = { d: '', t: 0 };

function saveSetting(el) {
  const name = el.name;
  if (!Object.hasOwn(DEFAULT_PROFILE, name)) return;
  let val = el.type === 'checkbox' ? el.checked : el.value;
  if (['agendaInicio', 'agendaFim', 'duracaoPadrao', 'avisoAntes'].includes(name)) val = Number(val);
  if (name === 'apelido') val = val.trim();
  if (['notifPendentesHora', 'acordar', 'comecoAte', 'dormir'].includes(name) && !val) return;
  S.profile[name] = val;
  if (name === 'agendaInicio' && S.profile.agendaFim <= val) S.profile.agendaFim = Math.min(24, val + 1);
  if (name === 'agendaFim' && S.profile.agendaInicio >= val) S.profile.agendaInicio = Math.max(0, val - 1);
  persist(
    db.setProfile({
      [name]: val,
      agendaInicio: S.profile.agendaInicio,
      agendaFim: S.profile.agendaFim,
    }),
  );
  if (name === 'tema') applyTheme();
  if (name.startsWith('agenda') || el.type === 'checkbox') render();
  toast('Ajuste salvo.');
}

// ---------------------------------------------------------------------------
// Ações (cliques)
// ---------------------------------------------------------------------------

const ACTIONS = {
  login: async () => {
    try {
      await signIn();
    } catch (err) {
      toast(errMsg(err));
    }
  },
  logout: async () => {
    if (!(await ask('Sair da sua conta neste dispositivo?', 'Sair', false))) return;
    flushSaves();
    // Sair apaga a cópia dos dados guardada neste aparelho. Antes, confere se tudo já chegou ao servidor.
    if (!(await tudoEnviado()) && !(await ask('Algumas alterações ainda não foram enviadas (sem internet?). Se sair agora, elas se perdem. Sair mesmo assim?', 'Sair mesmo assim'))) return;
    await unregisterPush(); // este aparelho para de receber os avisos desta conta
    await limpaAparelho();
    await signOut();
  },

  'logout-now': async () => {
    await limpaAparelho();
    return signOut();
  },
  reload: () => location.reload(),

  'acesso-admin': ({ email }) => {
    const a = S.acessos?.find((x) => x.email === email);
    if (!a) return;
    a.admin = !a.admin;
    persist(access.set(email, { admin: a.admin }), () => (a.admin = !a.admin));
    render();
  },
  'acesso-remover': async ({ email }) => {
    if (!(await ask(`Remover o acesso de ${email}? A pessoa não consegue mais entrar (os dados dela ficam guardados).`, 'Remover'))) return;
    S.acessos = S.acessos.filter((x) => x.email !== email);
    persist(access.remove(email), () => (S.acessos = null));
    render();
  },

  'notif-on': async () => {
    if (!notifSupported()) return toast('Este navegador não suporta notificações.');
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      render();
      return toast('Permissão não concedida.');
    }
    lsSet('on', '1');
    render();
    try {
      const ok = await registerPush();
      toast(ok ? 'Pronto! Os avisos chegam mesmo com o app fechado.' : 'Pronto! Avisos ativados com o app aberto.');
    } catch (err) {
      console.error(err);
      toast(`Avisos ativados com o app aberto. Não foi possível ativar com ele fechado: ${err.message || err}`);
    }
    render();
    notifTick();
  },
  'notif-off': async () => {
    lsSet('on', null);
    await unregisterPush();
    render();
    toast('Notificações desativadas neste aparelho.');
  },
  'notif-test': () =>
    showLocal('Teste de notificação', { body: 'Tudo certo! É assim que os avisos vão aparecer.', tag: 'teste' }).catch((err) =>
      toast(errMsg(err)),
    ),

  more: () => $('#more').classList.toggle('open'),

  'dia-abrir': ({ date }) => {
    S.date = date || U.todayStr();
    S.diaPop = true;
    closeModal();
    render();
  },
  'dia-fechar': () => {
    S.diaPop = null;
    render();
  },
  'nav-ordem': () => openNavOrdem(),
  'ordem-mover': ({ n }, el) => {
    const li = el.closest('li');
    if (Number(n) < 0 && li.previousElementSibling) li.parentElement.insertBefore(li, li.previousElementSibling);
    else if (Number(n) > 0 && li.nextElementSibling) li.parentElement.insertBefore(li.nextElementSibling, li);
    el.focus();
  },
  'nav-ordem-salvar': () => {
    const ids = [...modal.querySelectorAll('[data-ordem] li')].map((li) => li.dataset.id);
    salvaOrdem(ids);
    toast('Ordem das áreas salva.');
  },
  'nav-ordem-padrao': () => {
    salvaOrdem([]);
    toast('Ordem padrão de volta.');
  },
  go: ({ route, date }) => {
    if (route === 'hoje') return ACTIONS['dia-abrir']({ date });
    if (date) S.date = date;
    if (location.hash === `#/${route}`) render();
    else location.hash = `#/${route}`;
  },
  'day-shift': ({ n }) => {
    S.date = U.addDays(S.date, Number(n));
    render();
  },
  'day-today': () => {
    S.date = U.todayStr();
    render();
  },

  toggle: ({ id, date }) => {
    const t = findTask(id, date);
    if (!t) return;
    if (t.concluido) return setDone(t, false);
    // 1º: Trabalho sem cliente/serviço ou curso sem qual → pergunta (obrigatório) e depois segue daqui.
    if (identFalta(t)) return openIdent(t, () => ACTIONS.toggle({ id, date }));
    // 2º: Início, Tempo gasto e Término (já preenchidos). Só não pergunta em tarefa simples sem horário e sem tempo.
    const pedeTempo = !!t.horario || isWork(t.categoriaId) || itensOf(catById(t.categoriaId)).length > 0;
    if (isRunning(t) || elapsed(t) >= 60 || t.sessoes?.length || pedeTempo) return openFinish(t);
    setDone(t, true);
  },
  parar: ({ id, date }) => {
    const t = findTask(id, date) || runningTasks()[0];
    if (!t) return render();
    if (identFalta(t)) return openIdent(t, (x) => openFinish(x, { modo: 'parar' }));
    openFinish(t, { modo: 'parar' });
  },
  'so-pausar': ({ id, date }) => {
    closeModal();
    const t = findTask(id, date);
    if (t && isRunning(t)) ACTIONS.timer({ id, date });
  },
  'ajustar-hora': ({ id, date }) => {
    const t = findTask(id, date);
    if (t) openFinish(t, { modo: 'ajustar' });
  },
  'nao-feito': ({ id, date }) => {
    const t = findTask(id, date);
    if (!t) return;
    const ops = [];
    const marcar = !t.naoFeito;
    if (marcar && isRunning(t)) stopTimer(t, ops);
    t.naoFeito = marcar;
    if (marcar) t.concluido = false;
    if (S.pedirConclusao === t.id) S.pedirConclusao = null;
    ops.push({ type: 'update', col: 'dailyTasks', id: t.id, data: marcar ? { naoFeito: true, concluido: false } : { naoFeito: false } });
    render();
    refreshDetail(id, date);
    persist(db.batch(ops), () => (t.naoFeito = !marcar));
    const w = desperdicio(t);
    toast(marcar ? `Não feito${w >= 60 ? ` · ${U.fmtDur(w)} de tempo desperdiçado` : ''}.` : 'Voltou a ficar pendente.');
  },
  'check-semtempo': ({ id, date }) => {
    const t = findTask(id, date);
    closeModal();
    if (t) setDone(t, true);
  },
  'obs-concluir': (_, el) => {
    const t = saveObs(el.closest('form'));
    if (t === false) return;
    closeModal();
    if (t && identFalta(t)) return openIdent(t, (x) => openFinish(x));
    if (t) openFinish(t);
  },
  'start-pick': ({ cli, cat, item, bloco, dia }) => openStart({ cli, cat, item, bloco, dia }),
  novo: () => openNovo(),
  // Anotação nova a partir do "+": vai para a tela de Anotações e já abre a nota em branco.
  'novo-nota': () => {
    closeModal();
    if (currentRoute() === 'diario') return NOTAS.nova();
    window.addEventListener('hashchange', () => setTimeout(() => NOTAS.nova(), 0), { once: true });
    location.hash = '#/diario';
  },
  'conj-abrir': ({ cat, bloco, dia }) => {
    if (!catById(cat)) return;
    if (S.conj?.cat !== cat) S.conj = { cat, sel: [], serv: {}, pes: {} };
    Object.assign(S.conj, { bloco: bloco || '', dia: dia || '' });
    openConj();
  },
  'conj-tog': ({ id }, el) => {
    const C = S.conj;
    const k = catById(C?.cat);
    if (!k) return;
    const on = !C.sel.includes(id);
    C.sel = on ? [...C.sel, id] : C.sel.filter((x) => x !== id);
    el.classList.toggle('on', on);
    el.setAttribute('aria-pressed', String(on));
    const b = modal.querySelector('[data-conj-n]');
    if (b) {
      b.disabled = C.sel.length < 2;
      b.querySelector('span').textContent = conjSeguirTxt(k, C.sel.length);
    }
  },
  'conj-seguir': () => {
    if (!S.conj || S.conj.sel.length < 2) return toast('Marque 2 ou mais.');
    return conjParaComecei();
  },
  'conj-todos': ({ serv }) => conjTodos(serv || ''),
  'conj-ir': () => {
    const C = S.conj;
    const k = catById(C?.cat);
    if (!k) return closeModal();
    const conj = leConjServ(true);
    if (!conj) return;
    return askComecei({ conj, catId: k.id, bloco: C.bloco, dia: C.dia });
  },
  'conj-voltar': ({ passo }) => {
    if (!S.conj) return openStart();
    if (modal.querySelector('[data-conj-serv]')) leConjServ(false);
    return passo === 'serv' ? openConjServ() : openConj();
  },
  'parar-conj': () => openPararConj(),
  'conj-pausar': () => {
    const rod = runningTasks();
    const ops = [];
    rod.forEach((t) => stopTimer(t, ops));
    closeModal();
    render();
    persist(db.batch(ops));
    toast(`Pausadas: ${rod.length} tarefa${rod.length === 1 ? '' : 's'}.`);
  },
  'conj-concluir': () => {
    const rod = runningTasks();
    const ops = [];
    for (const t of rod) {
      stopTimer(t, ops);
      const extra = { concluido: true };
      if (t.naoFeito) extra.naoFeito = false;
      const sp = spanOf(t);
      if (sp && sp.s >= 0 && sp.s < 1440) {
        Object.assign(extra, { horario: U.fromMin(sp.s), duracao: Math.max(1, sp.e - sp.s), fimAberto: false });
        if (t.origem === 'fixa') extra.ajustado = true;
      }
      Object.assign(t, extra);
      if (S.pedirConclusao === t.id) S.pedirConclusao = null;
      ops.push({ type: 'update', col: 'dailyTasks', id: t.id, data: extra });
    }
    closeModal();
    render();
    persist(db.batch(ops));
    toast(`Concluídas: ${rod.length} tarefa${rod.length === 1 ? '' : 's'}.`);
  },
  'comecei-seguindo': (_, el) => {
    let p = {};
    try {
      p = JSON.parse(el.closest('form').dataset.p || '{}');
    } catch {}
    const ini = Number(p.inicio) || null;
    delete p.inicio;
    return iniciaDe({ ...p, seguindo: true }, ini);
  },
  'comecei-hora': ({ hora }) => {
    const inp = modal.querySelector('[data-comecei]');
    if (!inp) return;
    inp.value = hora;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  },
  'start-go': ({ serv }, el) => {
    const box = el.closest('.modal-body');
    const pessoa = box.querySelector('[data-start-pessoa]');
    if (box.dataset.startCli) {
      if (pessoa && !pessoa.value.trim()) {
        pessoa.focus();
        return toast('Escreva o nome da pessoa.');
      }
      return askComecei({ cliId: box.dataset.startCli, servico: serv, pessoa: pessoa?.value || '', bloco: box.dataset.startBloco, dia: box.dataset.startDia });
    }
    return askComecei({ catId: box.dataset.startCat, itemId: box.dataset.startItem, servico: serv, bloco: box.dataset.startBloco, dia: box.dataset.startDia });
  },
  'open-task': ({ id, date }) => {
    const t = findTask(id, date);
    if (t) openTaskDetail(t);
  },
  'notes-template': (_, el) => {
    const ta = modal.querySelector('[data-notes]');
    if (!ta) return;
    ta.value = ta.value.trim() ? `${ta.value.trimEnd()}\n\n${NOTAS_MODELO}` : NOTAS_MODELO;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    el.remove();
    ta.focus();
    ta.setSelectionRange(NOTAS_MODELO.indexOf('\n') + 1, NOTAS_MODELO.indexOf('\n') + 1);
  },
  'rel-dias': ({ ch, key }) => openRelDias(ch, key),
  'client-history': ({ id }) => {
    const cli = cliById(id);
    if (cli) openClientHistory(cli);
  },
  timer: ({ id, date }) => {
    const t = findTask(id, date);
    if (!t) return;
    const ops = [];
    const run = isRunning(t);
    // Bloco da rotina de Cursos (lista) ou de Trabalho sem cliente: primeiro escolhe o curso ou o cliente.
    const escolher = itensOf(catById(t.categoriaId)).length || (isWork(t.categoriaId) && !t.clienteId && startClients().length);
    if (!run && !t.itemId && !elapsed(t) && escolher) return openStart({ cat: t.categoriaId, bloco: t.id, dia: t.data });
    if (!run && !elapsed(t)) return askComecei({ taskId: t.id, date: t.data });
    const detailOpen = modal.open && modal.dataset.detail === id;
    if (run) {
      stopTimer(t, ops);
      S.pedirConclusao = id; // aparece o ✓ "Finalizou?" ao lado do cronômetro
    } else {
      if (S.pedirConclusao === id) S.pedirConclusao = null;
      startTimer(t, ops); // uma coisa de cada vez: pausa o que estiver rodando
    }
    render();
    refreshDetail(id, date);
    persist(db.batch(ops));
    if (run) {
      // Pausou: pergunta o que foi feito. Com a tarefa aberta, o campo da sessão já fica ali.
      if (detailOpen) modal.querySelector('.sess:last-child .sess-obs')?.focus();
      else openObsPrompt(t);
    }
  },
  'new-daily': ({ date, cat, cli }) => openDailyForm({ data: date || S.date, categoriaId: cat, clienteId: cli }),
  'edit-daily': ({ id, date }) => {
    const t = findTask(id, date);
    if (t) openDailyForm(t);
  },
  'remove-daily': async ({ id, date }) => {
    const t = findTask(id, date);
    if (!t) return;
    const msg =
      t.origem === 'fixa'
        ? `Remover “${t.titulo}” só deste dia? A rotina semanal continua igual.`
        : `Remover “${t.titulo}” deste dia?`;
    if (!(await ask(msg, 'Remover'))) return;
    if (t.origem === 'fixa' || t.origem === 'google') {
      t.removido = true;
      persist(db.update('dailyTasks', id, { removido: true }));
    } else {
      S.days[date] = S.days[date].filter((x) => x !== t);
      persist(db.remove('dailyTasks', id));
    }
    render();
  },
  restore: ({ id, date }) => {
    const t = findTask(id, date);
    if (!t) return;
    t.removido = false;
    if (t.cobertoPor) {
      // Tirada pela escala (v65) e trazida de volta à mão: fica no dia, lado a lado com o turno.
      Object.assign(t, { cobertoPor: false, manter: true });
      persist(db.update('dailyTasks', id, { removido: false, cobertoPor: false, manter: true }));
    } else persist(db.update('dailyTasks', id, { removido: false }));
    render();
  },

  'cal-shift': ({ n }) => {
    S.calMonth = U.addMonths(S.calMonth, Number(n));
    render();
  },
  'cal-today': () => {
    S.calSel = U.todayStr();
    S.calMonth = S.calSel.slice(0, 7);
    render();
  },
  'cal-pick': ({ date }) => {
    // Segundo clique no mesmo dia, logo em seguida: abre o dia.
    const agoraMs = Date.now();
    if (calUltimo.d === date && agoraMs - calUltimo.t < 500) {
      calUltimo = { d: '', t: 0 };
      return ACTIONS['dia-abrir']({ date });
    }
    calUltimo = { d: date, t: agoraMs };
    S.calSel = date;
    if (date.slice(0, 7) !== S.calMonth) S.calMonth = date.slice(0, 7);
    render();
    if (!isWide()) $('#day-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
  'cal-open': ({ date }) => {
    S.calSel = date;
    S.calMonth = date.slice(0, 7);
    location.hash = '#/calendario';
  },

  'rel-periodo': ({ p }) => {
    S.relPeriodo = p;
    if (p === 'mes') S.relMes = U.todayStr().slice(0, 7);
    render();
  },
  'rel-mes': ({ n }) => {
    S.relMes = U.addMonths(S.relMes, Number(n));
    render();
  },

  'rotina-dia': ({ d }) => {
    S.rotinaDia = d === 'all' || d === 'mes' || d === 'ciclo' || d === 'agenda' ? d : Number(d);
    render();
  },
  'rotina-agenda': () => {
    S.rotinaDia = 'agenda';
    location.hash = '#/rotina';
  },
  'gcal-regra': ({ k }) => openGcalRegra(String(k || '')),
  'gcal-pedir': () => {
    if (gcalBusca) return;
    gcalPede();
    render();
  },
  'gcal-nova': () => (S.profile.gcal.length >= GCAL_MAX ? toast(`Dá para ligar até ${GCAL_MAX} agendas.`) : openGcalNova()),
  'gcal-edit': ({ i }) => openGcal(Number(i)),
  'gcal-del': async ({ id }) => {
    const a = S.profile.gcal[Number(id)];
    if (!a) return closeModal();
    if (!(await ask(`Desligar a agenda “${a.nome || 'Agenda'}”? As tarefas dela em que você ainda não mexeu saem do app.`, 'Desligar'))) return;
    closeModal();
    S.profile.gcal = S.profile.gcal.filter((x) => x.id !== a.id);
    gcalPede({ gcal: S.profile.gcal });
    const fut = await gcalIntocadas((t) => t.gcal.a === a.id);
    if (fut.length) await db.batch(fut.map((t) => ({ type: 'delete', col: 'dailyTasks', id: t.id })));
    gcalRele(fut);
    render();
    toast('Agenda desligada.');
  },
  'new-rec': ({ cat, cli }) =>
    openRecForm({
      categoriaId: cat,
      clienteId: cli,
      repete: S.rotinaDia === 'mes' || S.rotinaDia === 'ciclo' ? S.rotinaDia : 'semana',
      diasDaSemana: typeof S.rotinaDia === 'number' ? [S.rotinaDia] : [1, 2, 3, 4, 5],
    }),
  'edit-rec': ({ id }) => {
    const r = S.recurring.find((x) => x.id === id);
    if (r) openRecForm(r);
  },
  'delete-rec': async ({ id }) => {
    const r = S.recurring.find((x) => x.id === id);
    if (!r || !(await ask(`Excluir “${r.titulo}” da rotina? Ela sai dos próximos dias; o histórico dos dias passados fica.`))) return;
    const today = U.todayStr();
    S.recurring = S.recurring.filter((x) => x !== r);
    const inst = await db.where('dailyTasks', 'recurringTaskId', '==', id);
    persist(
      db.batch([
        { type: 'delete', col: 'recurringTasks', id },
        ...inst.filter((t) => t.data >= today && !temRegistro(t)).map((t) => ({ type: 'delete', col: 'dailyTasks', id: t.id })),
      ]),
    );
    invalidateFrom(today);
    render();
  },
  'days-preset': ({ preset }, el) => {
    const set = preset.split(',').map(Number);
    el.closest('form')
      .querySelectorAll('input[name="dias"]')
      .forEach((i) => (i.checked = set.includes(Number(i.value))));
  },

  'new-client': () => openClientForm({}),
  'aviso-varias': () => openAvisoVarias(),
  'av-todas': (_, el) => {
    const cs = [...el.closest('form').querySelectorAll('input[name="r"]')];
    const marcar = cs.some((c) => !c.checked);
    cs.forEach((c) => (c.checked = marcar));
    el.textContent = marcar ? 'Desmarcar todas' : 'Marcar todas';
  },
  'fer-cids': ({ uf }) => {
    S.ferErro = false;
    ferCids(uf);
    render();
  },
  'fer-novo': () => openFeriado(null),
  'fer-edit': ({ i }) => openFeriado(Number(i)),
  'fer-del': async ({ id }) => {
    const i = Number(id);
    if (!S.profile.feriados[i]) return closeModal();
    if (!(await ask('Tirar este feriado do Calendário?', 'Tirar'))) return;
    closeModal();
    ferSalva(S.profile.feriados.filter((_, k) => k !== i));
  },
  'aj-aba': ({ aba }) => {
    S.ajAba = AJ_ABAS.some(([k]) => k === aba) ? aba : 'geral';
    // Link de outra tela (cotação, aviso, banner): o clique não segue o href, então vai para os Ajustes aqui.
    if (currentRoute() === 'ajustes') render();
    else location.hash = '#/ajustes';
  },
  'cli-aba': ({ aba }) => {
    S.cliAba = ['ativos', 'fin', 'off'].includes(aba) ? aba : 'ativos';
    render();
  },
  'edit-client': ({ id }) => openClientForm(cliById(id) || {}),
  'delete-client': async ({ id }) => {
    const c = cliById(id);
    if (!c || !(await ask(`Excluir o cliente “${c.nome}”? As tarefas dele continuam, mas sem cliente.`))) return;
    S.clients = S.clients.filter((x) => x !== c);
    persist(db.remove('clients', id));
    render();
  },

  'new-cat': () => openCatForm({}),
  'edit-cat': ({ id }) => openCatForm(catById(id) || {}),
  // Excluir não apaga: a categoria fica arquivada. O passado continua com ela; daqui para frente ela some.
  'delete-cat': async ({ id }) => {
    const c = catById(id);
    if (!c || !(await ask(`Excluir a categoria “${c.nome}”? O que já passou continua com ela. Daqui para frente ela some das opções, e as tarefas que ainda não foram feitas (de hoje em diante e as da rotina) ficam sem categoria.`))) return;
    const today = U.todayStr();
    Object.assign(c, { arquivada: true, arquivadaEm: today });
    const ops = [{ type: 'update', col: 'categories', id, data: { arquivada: true, arquivadaEm: today } }];
    for (const r of S.recurring) {
      if (r.categoriaId !== id) continue;
      r.categoriaId = null;
      ops.push({ type: 'update', col: 'recurringTasks', id: r.id, data: { categoriaId: null } });
    }
    closeModal();
    const futuras = await db.range('dailyTasks', 'data', today, '9999-12-31');
    for (const t of futuras) {
      if (t.categoriaId !== id || temRegistro(t)) continue;
      ops.push({ type: 'update', col: 'dailyTasks', id: t.id, data: { categoriaId: null } });
    }
    persist(db.batch(ops));
    invalidateFrom(today);
    render();
    toast(`“${c.nome}” excluída. O histórico continua com ela.`);
  },
  'cat-restaurar': ({ id }) => {
    const c = catById(id);
    if (!c) return;
    Object.assign(c, { arquivada: false, arquivadaEm: null });
    persist(db.update('categories', id, { arquivada: false, arquivadaEm: null }));
    render();
    toast(`“${c.nome}” voltou para as opções.`);
  },
  'cat-move': ({ id, n }) => {
    const lista = ativas();
    const i = lista.findIndex((c) => c.id === id);
    const j = i + Number(n);
    if (i < 0 || j < 0 || j >= lista.length) return;
    [lista[i], lista[j]] = [lista[j], lista[i]];
    lista.forEach((c, k) => (c.ordem = k));
    sortCats();
    persist(db.batch(lista.map((c) => ({ type: 'update', col: 'categories', id: c.id, data: { ordem: c.ordem } }))));
    render();
  },

  'close-modal': () => closeModal(),
  'ask-yes': () => {
    const r = askResolver;
    askResolver = null;
    closeModal();
    r?.(true);
  },
  'ask-no': () => closeModal(),
  'ask-manter': () => {
    const r = askResolver;
    askResolver = null;
    closeModal();
    r?.('manter');
  },

  install: async () => {
    if (!S.installEvt) return;
    S.installEvt.prompt();
    await S.installEvt.userChoice;
    S.installEvt = null;
    render();
  },
  'import-text': () => {
    const txt = $('[data-import-text]')?.value || '';
    if (!txt.trim()) return toast('Cole o conteúdo do arquivo primeiro.');
    if (txt.length > 5_000_000) return toast('Texto grande demais para importar.');
    startImport(txt);
  },
  'import-confirm': () => {
    if (!pendingImport) return;
    const plan = pendingImport;
    pendingImport = null;
    return applyImport(plan, !!modal.querySelector('[data-import-replace]')?.checked);
  },
  export: () => exportData(),
  'reset-demo': async () => {
    if (!(await ask('Apagar todos os dados de demonstração deste navegador?', 'Apagar'))) return;
    resetDemo();
    location.reload();
  },
};

// Finanças (js/financas.js): ações e formulários próprios.
const FIN = createFin({
  S, db, U, esc, icon, openModal, closeModal, toast, persist, render, ask, modalHead, modalFoot, isAtivo, norm, workCatId,
  ensureRange, elapsed, visible, partilha, agora: agoraHTML,
});
Object.assign(ACTIONS, FIN.ACTIONS);
Object.assign(FORMS, FIN.FORMS);
const EXTRAS = createExtras({
  S, db, U, esc, icon, openModal, closeModal, toast, persist, render, ask, modalHead, modalFoot, norm, errMsg, loading, agora: agoraHTML,
});
Object.assign(ACTIONS, EXTRAS.ACTIONS);
Object.assign(FORMS, EXTRAS.FORMS);
// Anotações (js/notas.js): notas com título, arquivos anexados e grupos.
const NOTAS = createNotas({
  S, db, files, PARTE: FILE_PART, U, esc, icon, openModal, closeModal, toast, persist, render, ask, modalHead, modalFoot, norm,
  loading, agora: agoraHTML, clock: clockHTML, isWide, debounceSave, flushSaves, setStatus, errMsg,
});
Object.assign(ACTIONS, NOTAS.ACTIONS);
Object.assign(FORMS, NOTAS.FORMS);

// ---------------------------------------------------------------------------
// Eventos globais
// ---------------------------------------------------------------------------

document.addEventListener('click', async (e) => {
  const sheet = $('#more');
  if (sheet?.classList.contains('open') && !e.target.closest('[data-action="more"]') && !e.target.closest('.sheet-panel')) {
    sheet.classList.remove('open');
  }
  if (e.target.closest('.ga-permitir')) {
    gcalVolta = e.target.closest('.ga-perm') ? 2 : 1;
    setTimeout(closeModal, 400); // depois do clique: fechar antes cancelaria a abertura do endereço
    return;
  }
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = Object.hasOwn(ACTIONS, el.dataset.action) ? ACTIONS[el.dataset.action] : null;
  if (!fn) return;
  e.preventDefault();
  try {
    await fn(el.dataset, el, e);
  } catch (err) {
    console.error(err);
    toast(errMsg(err));
  }
});

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  if (!Object.hasOwn(FORMS, form.dataset.form)) return;
  try {
    await FORMS[form.dataset.form](form);
  } catch (err) {
    console.error(err);
    toast(errMsg(err));
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (FIN.onChange(t)) return;
  if (NOTAS.onChange(t)) return;
  if (t.matches('[data-fer-uf]')) {
    S.ferUf = FER.UFS.includes(t.value) ? t.value : '';
    S.ferErro = false;
    if (S.ferUf) ferCids(S.ferUf);
    return render();
  }
  if (t.matches('[data-fer-cid]')) return void ferEscolhe(Number(t.value));
  if (t.matches('[data-conj-sel]')) {
    const novo = t.closest('li')?.querySelector('[data-conj-novo]');
    if (novo) {
      novo.hidden = t.value !== '__novo';
      if (!novo.hidden) novo.focus();
    }
    return;
  }
  if (t.matches('[data-comecei]')) {
    const b = t.form.querySelector('[data-comecei-btn] span');
    if (b) b.textContent = t.value ? 'Iniciar' : 'Comecei agora';
    return;
  }
  if (t.matches('[data-import-file]')) {
    const file = t.files?.[0];
    t.value = '';
    if (!file) return;
    if (file.size > 5_000_000) return toast('Arquivo grande demais para importar.');
    file.text().then(startImport, (err) => toast(errMsg(err)));
  } else if (t.matches('[data-rel-data]')) {
    if (!['relDe', 'relAte'].includes(t.dataset.relData) || !/^\d{4}-\d{2}-\d{2}$/.test(t.value)) return;
    S[t.dataset.relData] = t.value;
    render();
  } else if (t.matches('[data-ident-cli], [data-ident-serv]')) {
    identSync(t.form);
  } else if (t.matches('[data-cat-select]')) {
    const obrig = false; // v64: cliente e "qual" opcionais também na tarefa do dia
    const field = t.form.querySelector('[data-client-field]');
    field.hidden = !isWork(t.value);
    field.querySelector('select').innerHTML = clientOptions(t.value, '', obrig);
    const item = t.form.querySelector('[data-item-field]');
    if (item) {
      item.hidden = !itensOf(catById(t.value)).length;
      item.querySelector('select').innerHTML = itemOptions(t.value, '', obrig);
    }
    const lbl = t.form.querySelector('[data-titulo-lbl]');
    if (lbl) lbl.textContent = isWork(t.value) ? 'Serviço' : 'Título';
    servicosList(t.form);
  } else if (t.matches('select[name="clienteId"]')) {
    servicosList(t.form);
  } else if (t.matches('[data-sem-fim]')) {
    t.form.elements.fim.disabled = t.checked;
    atualizaDur(t.form);
  } else if (t.matches('[data-repete]')) {
    t.form.querySelector('[data-rep-mes]').hidden = t.value !== 'mes';
    t.form.querySelector('[data-rep-semana]').hidden = t.value !== 'semana';
    t.form.querySelectorAll('[data-rep-ciclo]').forEach((x) => (x.hidden = t.value !== 'ciclo'));
  } else if (t.name === 'corLivre') {
    const radio = t.form.querySelector('input[name="cor"][value="custom"]');
    radio.checked = true;
    radio.closest('.sw').style.setProperty('--c', t.value);
  } else if (t.closest('[data-settings]')) {
    saveSetting(t);
  }
});

// Editar tarefa com cronômetro: mexeu no Início, no Tempo gasto ou no Término, acerta o outro.
// Rodando, o tempo vai só até agora (o Término depois de agora é até quando vai o bloco).
function realSync(form, campo) {
  const el = form.elements;
  const ini = U.toMin(el.horario.value);
  const fim = U.toMin(el.fim.value);
  const g = el.tempoMin.value === '' ? null : Number(el.tempoMin.value);
  if (campo === 'g') {
    if (ini != null && g != null) el.fim.value = minTxt(ini + g);
  } else if (ini != null && fim != null) {
    let fa = fim;
    if (fa <= ini) fa += 1440;
    const nowRel = Math.floor((Date.now() - U.parseYmd(form.dataset.oldDate).getTime()) / 60_000);
    const ate = form.dataset.run ? Math.min(fa, nowRel) : fa;
    el.tempoMin.value = Math.max(0, ate - ini);
  }
  form.dataset.dur = durDoForm(form) || '';
}

// Na lista do dia, duração e aviso só aparecem quando a tarefa tem horário.
document.addEventListener('input', (e) => {
  const el = e.target;
  if (FIN.onInput(el)) return;
  if (NOTAS.onInput(el)) return;
  if (el.matches('[data-comecei]')) {
    const b = el.form.querySelector('[data-comecei-btn] span');
    if (b) b.textContent = el.value ? 'Iniciar' : 'Comecei agora';
  } else if (el.matches('[data-fin]')) {
    // Minuto vai até 59 (o que passar disso trava no 59). Hora é livre.
    if (el.name === 'gm' && Number(el.value) > 59) el.value = 59;
    if ((el.name === 'gm' || el.name === 'gh') && Number(el.value) < 0) el.value = 0;
    finSync(el.form, el.dataset.fin);
  } else if (el.matches('[data-tempo]')) {
    realSync(el.form, 'g');
  } else if (el.matches('[data-horario]') && el.form.dataset.real) {
    realSync(el.form, 'ini');
  } else if (el.matches('[data-fim]') && el.form.dataset.real) {
    realSync(el.form, 'fim');
  } else if (el.matches('[data-horario]')) {
    const form = el.form;
    const group = form.querySelector('[data-aviso-group]');
    if (group) group.hidden = !el.value;
    // Mudou o começo: o fim anda junto, mantendo a duração que já estava.
    const fim = form.elements.fim;
    const dur = Number(form.dataset.dur) || (fim?.value ? null : S.profile.duracaoPadrao || 30);
    if (fim && el.value && dur && !form.dataset.real) fim.value = U.fromMin(U.toMin(el.value) + dur);
    atualizaDur(form);
  } else if (el.matches('[data-fim]')) {
    el.form.dataset.dur = durDoForm(el.form) || '';
    atualizaDur(el.form);
  } else if (el.matches('[data-notes]')) {
    // Notas da tarefa: guarda na memória na hora e salva quando a pessoa para de digitar.
    const t = findTask(el.dataset.id, el.dataset.date);
    if (!t) return;
    t.notas = el.value;
    setStatus('[data-notes-status]', 'Salvando…');
    debounceSave(`notas:${t.id}`, () => saveNotes(t));
  } else if (el.matches('[data-sess-obs]')) {
    const t = findTask(el.dataset.id, el.dataset.date);
    const s = t?.sessoes?.[Number(el.dataset.k)];
    if (!s) return;
    const v = el.value.trim();
    if (v) s.obs = v;
    else delete s.obs;
    setStatus('[data-notes-status]', 'Salvando…');
    debounceSave(`sess:${t.id}`, () => {
      persist(db.update('dailyTasks', t.id, { sessoes: t.sessoes }));
      setStatus('[data-notes-status]', 'Salvo ✓');
    });
  }
});

document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('li[data-action="rel-dias"]')) {
    e.preventDefault();
    e.target.click();
  }
});

// Ao sair da página ou do app, salva o que ainda estiver sendo digitado.
window.addEventListener('pagehide', flushSaves);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return flushSaves();
  if (!gcalVolta || !S.user) return;
  const veio = gcalVolta;
  gcalVolta = 0;
  S.gcalFut = null;
  if (modal.open) return;
  if (veio === 2) openGcalNova().catch(() => {});
  else render();
});

window.addEventListener('hashchange', () => {
  if (!/^#\/?(hoje|horarios)$/.test(location.hash)) S.diaPop = null;
  flushSaves();
  $('#more')?.classList.remove('open');
  closeModal();
  render();
});

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  S.installEvt = e;
});

// A cada minuto: atualiza a linha do "agora" e vira o dia à meia-noite.
setInterval(() => {
  const t = U.todayStr();
  if (t !== S.lastToday) {
    if (S.date === S.lastToday) S.date = t;
    S.lastToday = t;
  }
  // Cotação das moedas: uma vez por dia, a partir das 8h.
  if (S.user && S.ready && !document.hidden) FIN.cotacaoDoDia();
  const typing = document.activeElement?.closest?.('#view') && document.activeElement.matches('input, select, textarea');
  if (S.user && S.ready && !modal.open && !document.hidden && !typing && (S.diaPop || ['painel', 'calendario', 'relatorios'].includes(currentRoute()))) {
    render();
  }
}, 60_000);

setInterval(notifTick, 30_000);

// Cronômetros rodando e o relógio: atualiza só o número na tela, a cada segundo.
setInterval(() => {
  document.querySelectorAll('[data-live]').forEach((el) => {
    el.textContent = U.fmtRelogio(Number(el.dataset.base) + (Date.now() - Number(el.dataset.start)) / 1000);
  });
  const hora = U.horaBR();
  document.querySelectorAll('[data-clock]').forEach((el) => {
    if (el.textContent !== hora) el.textContent = hora;
  });
  const dia = U.fmtDiaLongo(U.todayStr());
  document.querySelectorAll('[data-hoje]').forEach((el) => {
    if (el.textContent !== dia) el.textContent = dia;
  });
  const mini = U.fmtDiaMini(U.todayStr());
  document.querySelectorAll('[data-hoje-c]').forEach((el) => {
    if (el.textContent !== mini) el.textContent = mini;
  });
}, 1000);

// Voltando ao app depois de um tempo: recarrega os dias (pode ter mudado em outro aparelho).
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) setTimeout(notifTick, 1500);
  if (document.hidden) {
    hiddenAt = Date.now();
  } else if (S.user && S.ready && Date.now() - hiddenAt > 5 * 60_000) {
    // Com uma janela aberta (notas, Concluir…), recarrega só quando ela fechar: senão a janela perde a tarefa.
    if (modal.open) recarregarDias = true;
    else recarregaDias();
  }
});

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// ---------------------------------------------------------------------------
// Início
// ---------------------------------------------------------------------------

initBackend(async (user) => {
  closeModal();
  resetState();
  S.user = user;
  if (user) {
    render();
    try {
      await checkAccess();
      if (S.blocked) return render();
      await loadAll();
    } catch (err) {
      console.error(err);
      root.innerHTML = `<div class="login"><div class="login-card">${LOGO}<h1>Não foi possível carregar</h1>
        <p class="lead">${esc(errMsg(err))}</p><button type="button" class="btn primary" data-action="reload">Tentar de novo</button></div></div>`;
      return;
    }
  }
  render();
}).catch((err) => {
  console.error(err);
  root.innerHTML = `<div class="login"><div class="login-card">${LOGO}<h1>Erro ao iniciar</h1><p class="lead">${esc(err.message || err)}</p></div></div>`;
});
