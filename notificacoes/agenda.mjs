// Google Agenda → tarefas do app (parte do robô em enviar.mjs).
// Lê o "endereço secreto no formato iCal" de cada agenda e devolve as tarefas dos próximos dias.
// Este arquivo não fala com o Firebase: só baixa, lê e monta a lista (dá para testar sozinho).
//
// O endereço da agenda é um segredo da pessoa e os nomes dos eventos são dados dela:
// nada disso pode ir para o log (o log do GitHub é público).

import { createHash } from 'node:crypto';
import ical from 'node-ical';

export const DIAS = 60; // quantos dias para a frente entram no app
export const MAX_TAREFAS = 300;
export const MAX_AGENDAS = 8;
const MAX_BYTES = 4_000_000;
const ESPERA_MS = 15_000;

// Só o endereço do Google Agenda, no formato que o próprio Google entrega (o mesmo teste está no app).
export const URL_AGENDA = /^https:\/\/calendar\.google\.com\/calendar\/ical\/[A-Za-z0-9._%@-]{3,200}\/(?:private-[A-Za-z0-9]{8,80}|public)\/(?:basic|full)\.ics$/;
const ID_OK = /^[A-Za-z0-9_-]{1,40}$/;

const sha = (s) => createHash('sha1').update(s).digest('hex');
const texto = (v) => (typeof v === 'string' ? v : typeof v?.val === 'string' ? v.val : '');
const limpo = (s, max) =>
  String(s ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

// O nome do evento sem acento, sem maiúscula e sem espaço sobrando: é por ele que a regra é achada.
export const chave = (s) =>
  limpo(s, 200)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .slice(0, 80);

export function limpaAgendas(lista) {
  if (!Array.isArray(lista)) return [];
  const vistos = new Set();
  return lista
    .filter((a) => a && typeof a.id === 'string' && ID_OK.test(a.id) && typeof a.url === 'string' && URL_AGENDA.test(a.url))
    .filter((a) => !vistos.has(a.id) && vistos.add(a.id))
    .slice(0, MAX_AGENDAS)
    .map((a) => ({ id: a.id, url: a.url }));
}

// Regras da pessoa: { k (nome do evento), titulo (nome no app), cat, dur (min), off (não trazer) }.
export function limpaRegras(lista) {
  const mapa = new Map();
  if (!Array.isArray(lista)) return mapa;
  for (const r of lista.slice(0, 300)) {
    if (!r || typeof r.k !== 'string' || !r.k) continue;
    const dur = Math.trunc(Number(r.dur));
    mapa.set(chave(r.k), {
      titulo: limpo(r.titulo, 120),
      cat: typeof r.cat === 'string' && r.cat.length > 0 && r.cat.length <= 200 && !/["'`<>&\\\s]/.test(r.cat) ? r.cat : null,
      dur: dur >= 5 && dur <= 1440 ? dur : null,
      off: r.off === true,
    });
  }
  return mapa;
}

// Baixa a agenda. Devolve o texto, ou null se não deu (sem dizer o motivo: o erro pode trazer o endereço).
export async function baixar(url) {
  if (!URL_AGENDA.test(url)) return null;
  try {
    const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(ESPERA_MS), headers: { accept: 'text/calendar' } });
    if (!res.ok || !res.body) return null;
    const partes = [];
    let total = 0;
    for await (const p of res.body) {
      total += p.length;
      if (total > MAX_BYTES) return null;
      partes.push(p);
    }
    const txt = Buffer.concat(partes).toString('utf8');
    return txt.includes('BEGIN:VCALENDAR') ? txt : null;
  } catch {
    return null;
  }
}

const somaDias = (data, n) => {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

function noFuso(instante, fuso) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(instante)
      .map((x) => [x.type, x.value]),
  );
  return { data: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}

// Evento de dia inteiro: o dia é o que está escrito na agenda, sem conversão de fuso.
function diaInteiro(inicio) {
  const fuso = inicio.tz || Intl.DateTimeFormat().resolvedOptions().timeZone;
  try {
    return noFuso(inicio, fuso).data;
  } catch {
    return inicio.toISOString().slice(0, 10);
  }
}

// Texto da agenda → tarefas de hoje até DIAS para a frente, já com as regras da pessoa.
// Cada item: { id, h (resumo do conteúdo, para saber se mudou), doc (a tarefa como o app grava) }.
export function eventos(txt, fuso, hoje, agendaId, regras) {
  const fim = somaDias(hoje, DIAS);
  const de = new Date(new Date(`${hoje}T00:00:00Z`).getTime() - 14 * 3600_000);
  const ate = new Date(new Date(`${fim}T23:59:59Z`).getTime() + 14 * 3600_000);
  const dados = ical.sync.parseICS(txt);
  const saida = new Map();
  for (const ev of Object.values(dados)) {
    if (!ev || ev.type !== 'VEVENT' || !ev.start || ev.status === 'CANCELLED') continue;
    let vezes;
    try {
      vezes = ical.expandRecurringEvent(ev, { from: de, to: ate });
    } catch {
      continue; // repetição que a biblioteca não entende: fica de fora, o resto da agenda segue
    }
    for (const v of vezes) {
      if (v.event?.status === 'CANCELLED' || !(v.start instanceof Date) || Number.isNaN(v.start.getTime())) continue;
      const nome = limpo(texto(v.summary) || texto(ev.summary), 120) || 'Sem título';
      const k = chave(nome);
      const regra = regras.get(k);
      if (regra?.off) continue;
      const inteiro = v.isFullDay === true;
      const quando = inteiro ? { data: diaInteiro(v.start), hora: null } : noFuso(v.start, fuso);
      if (quando.data < hoje || quando.data > fim) continue;
      const min = inteiro || !(v.end instanceof Date) ? 0 : Math.round((v.end - v.start) / 60000);
      // O id sai da agenda + evento + ocorrência: a mesma ocorrência dá sempre a mesma tarefa (nunca duplica).
      const original = v.isOverride && v.event?.recurrenceid instanceof Date ? v.event.recurrenceid : v.start;
      const id = `g_${sha(`${agendaId}|${texto(ev.uid) || nome}|${v.isRecurring ? original.toISOString() : ''}`).slice(0, 24)}`;
      const doc = {
        titulo: regra?.titulo || nome,
        categoriaId: regra?.cat || null,
        clienteId: null,
        itemId: null,
        data: quando.data,
        horario: quando.hora,
        duracao: regra?.dur || (min >= 5 && min <= 1440 ? min : null),
        fimAberto: false,
        aviso: null,
        avisoAntes: null,
        concluido: false,
        origem: 'google',
        recurringTaskId: null,
        removido: false,
        gcal: { a: agendaId, k, t: nome },
      };
      saida.set(id, { id, h: sha(JSON.stringify([doc.titulo, doc.categoriaId, doc.data, doc.horario, doc.duracao, k])).slice(0, 12), doc });
    }
  }
  return [...saida.values()].sort((a, b) => (a.doc.data + (a.doc.horario || '')).localeCompare(b.doc.data + (b.doc.horario || ''))).slice(0, MAX_TAREFAS);
}

// Só o que muda numa tarefa que já existe (o que a pessoa fez nela fica).
export const camposDaAgenda = (doc) => ({ titulo: doc.titulo, categoriaId: doc.categoriaId, data: doc.data, horario: doc.horario, duracao: doc.duracao, gcal: doc.gcal });

// Tarefa em que a pessoa ainda não mexeu: só essas o robô muda ou tira.
export const intocada = (t) =>
  t?.origem === 'google' && !t.concluido && !t.naoFeito && !t.removido && !t.cronometroInicio && !(t.tempoGasto > 0) && !t.sessoes?.length && !String(t.notas || '').trim();
