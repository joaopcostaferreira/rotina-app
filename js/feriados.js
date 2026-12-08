// Feriados: nacionais e pontos facultativos (calculados aqui, sem internet) e os da cidade do usuário
// (estaduais e municipais), que vêm de uma base aberta quando ele escolhe a cidade em Ajustes > Agenda.
//
// Fontes da internet (só vai o estado ou o ano no endereço; nenhum dado do usuário):
// - lista de cidades: API de localidades do IBGE;
// - feriados estaduais e municipais: github.com/joaopbini/feriados-brasil (licença MIT).
// O que vem de fora é tratado como dado: data, tipo e tamanho do nome são conferidos antes de guardar.

export const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
export const TIPOS = { nacional: 'Feriado nacional', estadual: 'Feriado estadual', municipal: 'Feriado municipal', facultativo: 'Ponto facultativo' };
const ORDEM = ['nacional', 'estadual', 'municipal', 'facultativo'];
const BASE = 'https://raw.githubusercontent.com/joaopbini/feriados-brasil/master/dados/feriados';
const IBGE = 'https://servicodados.ibge.gov.br/api/v1/localidades/estados';

const z = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;

// Domingo de Páscoa (calendário gregoriano).
function pascoa(ano) {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(ano, mes - 1, dia, 12);
}
const daPascoa = (ano, n) => {
  const d = pascoa(ano);
  d.setDate(d.getDate() + n);
  return ymd(d);
};

const FIXOS = [
  ['01-01', 'Confraternização Universal'],
  ['04-21', 'Tiradentes'],
  ['05-01', 'Dia do Trabalho'],
  ['09-07', 'Independência do Brasil'],
  ['10-12', 'Nossa Senhora Aparecida'],
  ['11-02', 'Finados'],
  ['11-15', 'Proclamação da República'],
  ['11-20', 'Consciência Negra'],
  ['12-25', 'Natal'],
];
// Dias que mudam com a Páscoa: [dias a partir da Páscoa, nome, tipo].
const MOVEIS = [
  [-48, 'Carnaval (segunda)', 'facultativo'],
  [-47, 'Carnaval (terça)', 'facultativo'],
  [-46, 'Quarta-feira de Cinzas (até 14h)', 'facultativo'],
  [-2, 'Sexta-feira Santa', 'nacional'],
  [60, 'Corpus Christi', 'facultativo'],
];

const tipoOk = (t) => (Object.hasOwn(TIPOS, t) ? t : null);
const nomeOk = (n) => (typeof n === 'string' ? n.replace(/\s+/g, ' ').trim().slice(0, 80) : '');
const mdOk = (v) => typeof v === 'string' && /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v);
const movOk = (v) => Number.isInteger(v) && v >= -60 && v <= 70;

// Feriado da cidade guardado no perfil: { md: '01-25' } (todo ano no mesmo dia) ou { mov: 60 } (dias a partir da Páscoa).
export function limpaLocais(lista) {
  if (!Array.isArray(lista)) return [];
  const out = [];
  for (const f of lista.slice(0, 80)) {
    if (!f || typeof f !== 'object') continue;
    const t = tipoOk(f.t);
    const n = nomeOk(f.n);
    if (!t || t === 'nacional') continue;
    if (mdOk(f.md)) out.push({ md: f.md, n, t });
    else if (movOk(f.mov)) out.push({ mov: f.mov, n, t });
  }
  return out;
}

export const cidadeOk = (c) =>
  c && typeof c === 'object' && UFS.includes(c.uf) && Number.isInteger(c.id) && c.id > 1000000 && c.id < 9999999 && nomeOk(c.nome) ? { uf: c.uf, id: c.id, nome: nomeOk(c.nome) } : null;

const memo = new Map();
// Mapa do ano: 'AAAA-MM-DD' -> [{ n, t }], do mais forte (nacional) para o mais fraco (facultativo).
export function doAno(ano, locais) {
  const chave = `${ano}|${JSON.stringify(locais || [])}`;
  if (memo.has(chave)) return memo.get(chave);
  const mapa = new Map();
  const poe = (d, n, t) => {
    const l = mapa.get(d) || [];
    // Mesmo dia: fica um de cada tipo, e o ponto facultativo some quando o dia já é feriado.
    if (l.some((x) => x.t === t)) return;
    l.push({ n, t });
    l.sort((a, b) => ORDEM.indexOf(a.t) - ORDEM.indexOf(b.t));
    mapa.set(d, l);
  };
  for (const [md, n] of FIXOS) if (md !== '11-20' || ano >= 2024) poe(`${ano}-${md}`, n, 'nacional');
  for (const [off, n, t] of MOVEIS) poe(daPascoa(ano, off), n, t);
  for (const f of limpaLocais(locais)) {
    if (f.md === '02-29' && new Date(ano, 1, 29).getMonth() !== 1) continue;
    poe(f.md ? `${ano}-${f.md}` : daPascoa(ano, f.mov), f.n, f.t);
  }
  for (const [d, l] of mapa) {
    const feriado = l.filter((x) => x.t !== 'facultativo');
    if (feriado.length && feriado.length < l.length) mapa.set(d, feriado);
  }
  if (memo.size > 12) memo.clear();
  memo.set(chave, mapa);
  return mapa;
}

// Dia do feriado num ano: 'AAAA-MM-DD'.
export const dataDe = (f, ano) => (f.md ? `${ano}-${f.md}` : daPascoa(ano, f.mov));
export const doDia = (data, locais) => doAno(Number(String(data).slice(0, 4)), locais).get(data) || [];
// "Feriado municipal · Aniversário da cidade" (nome genérico da base não se repete).
export const rotulo = (f) => (!f.n || /^feriado (municipal|estadual)$/i.test(f.n) ? TIPOS[f.t] : `${TIPOS[f.t]} · ${f.n}`);

async function pega(url, ms = 20000) {
  const ac = new AbortController();
  const tm = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { signal: ac.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(tm);
  }
}

// Cidades do estado, pelo IBGE: [{ id, nome }].
export async function cidadesDe(uf) {
  if (!UFS.includes(uf)) return null;
  const j = await pega(`${IBGE}/${uf}/municipios?orderBy=nome`);
  if (!Array.isArray(j)) return null;
  return j
    .map((m) => ({ id: Number(m?.id), nome: nomeOk(m?.nome) }))
    .filter((m) => Number.isInteger(m.id) && m.id > 1000000 && m.id < 9999999 && m.nome)
    .slice(0, 1000);
}

// Feriados do estado e da cidade no ano, já no formato do perfil. null = a base não respondeu (ou não tem o ano).
export async function buscaLocais(cidade, ano) {
  const c = cidadeOk(cidade);
  if (!c || !(ano >= 2010 && ano <= 2100)) return null;
  const [mun, est] = await Promise.all([pega(`${BASE}/municipal/json/${ano}.json`, 30000), pega(`${BASE}/estadual/json/${ano}.json`)]);
  if (!Array.isArray(mun) && !Array.isArray(est)) return null;
  const moveis = new Map(MOVEIS.map(([off]) => [daPascoa(ano, off), off]));
  const nac = new Set(FIXOS.map(([md]) => md));
  const out = [];
  const visto = new Set();
  const poe = (x, t) => {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(x?.data || ''));
    if (!m || Number(m[3]) !== ano) return;
    const md = `${m[2]}-${m[1]}`;
    if (!mdOk(md)) return;
    const d = `${ano}-${md}`;
    const mov = moveis.get(d);
    // Feriado nacional repetido na base (Natal, Sexta-feira Santa...) não entra de novo.
    if (nac.has(md) || mov === -2) return;
    const chave = `${t}|${mov ?? md}`;
    if (visto.has(chave)) return;
    visto.add(chave);
    out.push(mov != null ? { mov, n: nomeOk(x.nome), t } : { md, n: nomeOk(x.nome), t });
  };
  for (const x of Array.isArray(est) ? est : []) if (x?.uf === c.uf) poe(x, 'estadual');
  for (const x of Array.isArray(mun) ? mun : []) if (Number(x?.codigo_ibge) === c.id) poe(x, 'municipal');
  return limpaLocais(out);
}
