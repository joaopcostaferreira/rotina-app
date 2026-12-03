// Funções utilitárias: datas, horários, texto.

const pad = (n) => String(n).padStart(2, '0');

export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const parseYmd = (s) => {
  const [y, m, d] = String(s ?? '').split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const addDays = (s, n) => {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};

export const addMonths = (yyyyMm, n) => {
  const [y, m] = String(yyyyMm ?? '').split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};

export const todayStr = () => ymd(new Date());

export const weekdayOf = (s) => parseYmd(s).getDay();

export const DIAS_CURTO = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const DIAS_LETRA = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
// Ordem de exibição da semana: segunda a domingo.
export const ORDEM_SEMANA = [1, 2, 3, 4, 5, 6, 0];

export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const fmtLongo = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtMesAno = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });

// Data fora do formato (registro estragado, importação sem data): mostra "Sem data" em vez de derrubar a tela.
const fmtData = (fmt, s, semPonto) => {
  const d = parseYmd(s);
  if (Number.isNaN(d.getTime())) return 'Sem data';
  const t = fmt.format(d);
  return cap(semPonto ? t.replace(/\./g, '') : t);
};

export const fmtDiaLongo = (s) => fmtData(fmtLongo, s);
const fmtCurto = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
export const fmtDiaCurto = (s) => fmtData(fmtCurto, s, true);
// "Qua, 2 de dez": o dia bem curto, para o alto das telas no celular.
const fmtMini = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' });
export const fmtDiaMini = (s) => fmtData(fmtMini, s, true);
export const fmtMes = (yyyyMm) => fmtData(fmtMesAno, `${yyyyMm}-01`);

export const relativo = (s) => {
  const diff = Math.round((parseYmd(s) - parseYmd(todayStr())) / 86400000);
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Amanhã';
  if (diff === -1) return 'Ontem';
  return diff > 0 ? `Daqui a ${diff} dias` : `Há ${-diff} dias`;
};

export const toMin = (hhmm) => {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

export const fromMin = (min) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;

// Hora de Brasília ("14:32"), mesmo com o aparelho em outro fuso.
const fmtHoraBR = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
export const horaBR = () => fmtHoraBR.format(new Date());

export const nowMin = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};

// Tempo parado: "45 min", "1h 05min". Cronômetro rodando: "12:34" ou "1:02:03".
export const fmtDur = (seg) => {
  const m = Math.floor(seg / 60);
  if (m < 1) return seg > 0 ? '< 1 min' : '0 min';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${pad(m % 60)}min`;
};

export const fmtRelogio = (seg) => {
  const s = Math.floor(seg);
  const h = Math.floor(s / 3600);
  const mm = pad(Math.floor((s % 3600) / 60));
  const ss = pad(s % 60);
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const newId = () => {
  if (crypto.randomUUID) return crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
};

export const byHorarioTitulo = (a, b) =>
  String(a.horario || '99:99').localeCompare(String(b.horario || '99:99')) || String(a.titulo || '').localeCompare(String(b.titulo || ''), 'pt-BR');

export const byNome = (a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR');
