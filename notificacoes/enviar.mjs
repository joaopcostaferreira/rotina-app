// Envia os avisos do app Segundo Cérebro (antigo Rotina) para os aparelhos de cada pessoa.
// Roda no GitHub Actions a cada ~5 minutos (.github/workflows/notificacoes.yml).
//
// Para cada usuário com aparelhos cadastrados (users/{uid}/devices):
//   - calcula as tarefas de hoje no fuso horário da pessoa (rotina fixa + tarefas do dia);
//   - manda "Em X min: tarefa" para tarefas com horário e aviso ligado;
//   - manda o lembrete de pendências no horário escolhido, se estiver ligado.
// Cada aviso vira um documento em users/{uid}/notifLog, para nunca ser enviado duas vezes
// (nem pelo servidor, nem pelo app aberto).
//
// Antes dos avisos, traz o Google Agenda de quem ligou (agenda.mjs): os eventos viram tarefas do dia.

import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { limpaAgendas, limpaRegras, baixar, eventos, camposDaAgenda, intocada } from './agenda.mjs';

// O GitHub pode atrasar a execução; avisos atrasados até este limite ainda são enviados.
const TOLERANCIA_MIN = 30;
// De quanto em quanto tempo a agenda do Google é lida de novo (o app pode pedir antes: campo gcalPedir).
const AGENDA_MIN = 10;

const PADRAO = {
  notifTarefas: true,
  avisoAntes: 10,
  notifPendentes: false,
  notifPendentesHora: '21:00',
  fuso: 'America/Sao_Paulo',
};

const credencial = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!credencial) {
  console.log('Secret FIREBASE_SERVICE_ACCOUNT não configurado. Nada a fazer.');
  process.exit(0);
}

try {
  initializeApp({ credential: cert(JSON.parse(credencial)) });
} catch {
  // Sem o texto do erro: ele pode trazer um pedaço da chave, e o log do GitHub é público.
  console.error('Secret FIREBASE_SERVICE_ACCOUNT inválido.');
  process.exit(1);
}
const db = getFirestore();
const fcm = getMessaging();

const toMin = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
};

function agoraNoFuso(fuso) {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: fuso,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  const data = `${partes.year}-${partes.month}-${partes.day}`;
  return {
    data,
    min: Number(partes.hour) * 60 + Number(partes.minute),
    diaSemana: new Date(`${data}T12:00:00Z`).getUTCDay(),
  };
}

function diasAtras(data, n) {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

const fusoValido = (fuso) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: fuso });
    return true;
  } catch {
    return false;
  }
};

// Rotina semanal (dias da semana) ou mensal (todo dia N; em mês mais curto, no último dia).
function repeteNoDia(r, data, diaSemana) {
  if (r.repete === 'mes') {
    const [y, m, d] = data.split('-').map(Number);
    const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return d === Math.min(r.diaDoMes || 1, ultimo);
  }
  return (r.diasDaSemana || []).includes(diaSemana);
}

// Mesma regra do app (js/app.js): tarefas já geradas do dia + as da rotina que ainda não foram geradas.
function tarefasDoDia(recorrentes, doDia, data, diaSemana) {
  const jaGeradas = new Set(doDia.map((t) => t.recurringTaskId).filter(Boolean));
  const virtuais = recorrentes
    .filter(
      (r) =>
        r.ativo !== false &&
        repeteNoDia(r, data, diaSemana) &&
        (!r.inicio || data >= r.inicio) &&
        !jaGeradas.has(r.id),
    )
    .map((r) => ({
      id: `${r.id}_${data}`,
      titulo: r.titulo,
      categoriaId: r.categoriaId,
      clienteId: r.clienteId || null,
      horario: r.horario || null,
      aviso: r.aviso ?? null,
      avisoAntes: r.avisoAntes ?? null,
      concluido: false,
      removido: false,
    }));
  return [...doDia, ...virtuais].filter((t) => !t.removido);
}

// Google Agenda → tarefas. O estado (users/{uid}/agendaSync/estado) guarda o que já foi trazido,
// para cada rodada ler um documento só e gravar apenas o que mudou.
// Nunca apaga nem muda uma tarefa em que a pessoa já mexeu, e não tira nada quando a agenda não pôde ser lida.
async function sincronizarAgenda(ref, p, fuso, hoje) {
  const agendas = limpaAgendas(p.gcal);
  if (!agendas.length && !p.gcalPedir) return; // nunca ligou agenda: nenhuma leitura
  const estRef = ref.collection('agendaSync').doc('estado');
  const est = (await estRef.get()).data() || {};
  const em = Number(est.em) || 0;
  const agora = Date.now();
  if (!(Number(p.gcalPedir) > em) && agora - em < AGENDA_MIN * 60000) return;
  const feitos = est.feitos && typeof est.feitos === 'object' ? est.feitos : {};
  if (!agendas.length && !Object.keys(feitos).length) return;

  const regras = limpaRegras(p.gcalRegras);
  const quer = new Map();
  const lidas = new Set();
  const erro = {};
  for (const a of agendas) {
    const txt = await baixar(a.url);
    let lista = null;
    try {
      if (txt) lista = eventos(txt, fuso, hoje, a.id, regras);
    } catch {
      lista = null;
    }
    if (!lista) {
      erro[a.id] = true;
      continue;
    }
    lidas.add(a.id);
    for (const e of lista) quer.set(e.id, e);
  }

  const ligadas = new Set(agendas.map((a) => a.id));
  const novo = {};
  const mexer = [];
  const sair = [];
  for (const e of quer.values()) {
    if (feitos[e.id]?.h !== e.h) mexer.push(e);
    novo[e.id] = { h: e.h, a: e.doc.gcal.a, d: e.doc.data };
  }
  for (const [id, f] of Object.entries(feitos)) {
    if (quer.has(id) || !f || !(f.d >= hoje)) continue; // dia que já passou: sai só do estado, a tarefa fica
    if (ligadas.has(f.a) && !lidas.has(f.a)) novo[id] = f; // agenda fora do ar: não mexe
    else sair.push(id);
  }

  const col = ref.collection('dailyTasks');
  const ids = [...mexer.map((e) => e.id), ...sair];
  const atuais = new Map();
  for (let i = 0; i < ids.length; i += 250) {
    const snaps = await db.getAll(...ids.slice(i, i + 250).map((id) => col.doc(id)));
    for (const s of snaps) atuais.set(s.id, s.exists ? s.data() : null);
  }
  const ops = [];
  for (const e of mexer) {
    const t = atuais.get(e.id);
    if (!t) ops.push((b) => b.set(col.doc(e.id), e.doc));
    else if (intocada(t)) ops.push((b) => b.update(col.doc(e.id), camposDaAgenda(e.doc)));
  }
  for (const id of sair) if (intocada(atuais.get(id))) ops.push((b) => b.delete(col.doc(id)));
  for (let i = 0; i < ops.length; i += 400) {
    const b = db.batch();
    ops.slice(i, i + 400).forEach((op) => op(b));
    await b.commit();
  }
  await estRef.set({ feitos: novo, em: agora, erro });
}

async function processarUsuario(userDoc) {
  const ref = userDoc.ref;
  const p = { ...PADRAO, ...userDoc.data() };
  const fuso = fusoValido(p.fuso) ? p.fuso : PADRAO.fuso;
  const { data, min, diaSemana } = agoraNoFuso(fuso);

  // A agenda vem antes dos avisos (o evento que acabou de chegar já pode avisar). Se falhar, os avisos saem do mesmo jeito.
  await sincronizarAgenda(ref, p, fuso, data).catch(() => {
    console.error('Agenda: não foi possível atualizar uma conta.'); // sem o texto do erro: pode trazer o endereço da agenda
  });

  const aparelhos = (await ref.collection('devices').get()).docs.filter((d) => d.get('token'));
  if (!aparelhos.length) return 0;

  const lista = (snap) => snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  const [recorrentes, doDia] = await Promise.all([
    ref.collection('recurringTasks').get().then(lista),
    ref.collection('dailyTasks').where('data', '==', data).get().then(lista),
  ]);
  const tarefas = tarefasDoDia(recorrentes, doDia, data, diaSemana);

  const avisos = [];
  if (p.notifTarefas) {
    for (const t of tarefas) {
      if (t.concluido || t.naoFeito || !t.horario || t.aviso === false) continue;
      const antes = Number.isFinite(t.avisoAntes) ? t.avisoAntes : Number(p.avisoAntes) || 0;
      const disparo = toMin(t.horario) - antes;
      if (min >= disparo && min - disparo <= TOLERANCIA_MIN) {
        avisos.push({ chave: `${data}_${t.id}_tarefa`, tipo: 'tarefa', tarefa: t, antes });
      }
    }
  }
  const pendentes = tarefas.filter((t) => !t.concluido && !t.naoFeito);
  if (p.notifPendentes && p.notifPendentesHora && pendentes.length) {
    const disparo = toMin(p.notifPendentesHora);
    if (min >= disparo && min - disparo <= TOLERANCIA_MIN) {
      const n = pendentes.length;
      avisos.push({
        chave: `${data}_pendentes`,
        tipo: 'pendentes',
        title: n === 1 ? 'Ainda falta 1 tarefa hoje' : `Ainda faltam ${n} tarefas hoje`,
        body: pendentes.slice(0, 3).map((t) => t.titulo).join(', ') + (n > 3 ? ` e mais ${n - 3}` : ''),
      });
    }
  }

  // Limpa o histórico de avisos com mais de 2 dias.
  const antigos = await ref.collection('notifLog').where('data', '<', diasAtras(data, 2)).limit(400).get();
  if (!antigos.empty) {
    const b = db.batch();
    antigos.docs.forEach((d) => b.delete(d.ref));
    await b.commit();
  }

  if (!avisos.length) return 0;

  // Nomes de categoria e cliente para o texto do aviso.
  const [cats, clis] = await Promise.all([
    ref.collection('categories').get().then(lista),
    ref.collection('clients').get().then(lista),
  ]);
  const nome = (arr, id) => arr.find((x) => x.id === id)?.nome;

  let enviados = 0;
  for (const a of avisos) {
    // create() falha se o documento já existe: garante que cada aviso só sai uma vez.
    const logRef = ref.collection('notifLog').doc(a.chave);
    let alvo = aparelhos;
    try {
      await logRef.create({ data, tipo: a.tipo, origem: 'servidor', criadoEm: FieldValue.serverTimestamp() });
    } catch (err) {
      if (err.code !== 6) throw err;
      // Já existe. Se foi um aparelho com o app aberto que avisou, os outros (com o app fechado) ainda não receberam:
      // o servidor manda só para eles, uma vez. Cada aparelho que já mostrou o aviso deixa a marca "v_<id>".
      const log = (await logRef.get()).data() || {};
      if (log.origem !== 'app' || log.servidor) continue;
      await logRef.update({ servidor: true });
      alvo = aparelhos.filter((d) => !log[`v_${d.id}`]);
      if (!alvo.length) continue;
    }

    let { title, body } = a;
    if (a.tipo === 'tarefa') {
      const t = a.tarefa;
      title = a.antes > 0 ? `Em ${a.antes} min: ${t.titulo}` : `Agora: ${t.titulo}`;
      body = [t.horario, nome(cats, t.categoriaId), nome(clis, t.clienteId)].filter(Boolean).join(' · ');
    }

    const res = await fcm.sendEachForMulticast({
      tokens: alvo.map((d) => d.get('token')),
      data: { title, body, tag: a.chave, url: './#/hoje' },
      webpush: { headers: { Urgency: 'high', TTL: String(TOLERANCIA_MIN * 60) } },
    });

    // Aparelhos que desinstalaram o app ou bloquearam os avisos saem da lista.
    await Promise.all(
      res.responses.map((r, i) =>
        !r.success &&
        ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'].includes(r.error?.code)
          ? alvo[i].ref.delete()
          : null,
      ),
    );
    enviados += res.successCount;
  }
  return enviados;
}

const usuarios = await db.collection('users').get();
let total = 0;
let falhas = 0;
for (const u of usuarios.docs) {
  try {
    total += await processarUsuario(u);
  } catch (err) {
    falhas++;
    console.error('Erro ao processar uma conta:', typeof err?.code === 'string' || typeof err?.code === 'number' ? err.code : 'erro'); // o log do GitHub é público: só o código, sem id nem texto
  }
}
console.log('Verificação concluída.'); // sem números: o log do GitHub é público e mostraria quantas contas existem e a hora dos avisos
if (falhas && falhas === usuarios.size) process.exit(1);
