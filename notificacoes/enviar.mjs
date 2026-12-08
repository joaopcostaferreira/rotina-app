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
//
// Para gastar quase nada do Firebase, o robô guarda um plano só (documento robo/plano, que o app não enxerga) com,
// para cada conta, os horários dos próximos avisos do dia. Rodada comum: 2 leituras no total (o plano e a busca por
// contas que mudaram). Uma conta só é lida quando chega a hora de um aviso dela, quando o app deixa um recado
// (campo roboPedir do perfil: tarefa nova, horário, aviso, aparelho, agenda), quando o dia vira ou na varredura.

import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { limpaAgendas, limpaRegras, baixar, eventos, camposDaAgenda, intocada } from './agenda.mjs';

// O GitHub pode atrasar a execução; avisos atrasados até este limite ainda são enviados.
const TOLERANCIA_MIN = 30;
// De quanto em quanto tempo a agenda do Google é lida de novo (o app pode pedir antes: campo gcalPedir).
const AGENDA_MIN = 15;
// De quanto em quanto tempo o robô olha todas as contas, mesmo sem recado do app (segurança).
const VARRE_MIN = 180;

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
// Devolve null quando não era hora de ler, ou { ag: hora da última leitura, mudou: gravou alguma tarefa }.
async function sincronizarAgenda(ref, p, fuso, hoje, lidaEm) {
  const agendas = limpaAgendas(p.gcal);
  if (!agendas.length && !p.gcalPedir) return null; // nunca ligou agenda: nenhuma leitura
  const agora = Date.now();
  const naHora = (em) => Number(p.gcalPedir) > em || agora - em >= AGENDA_MIN * 60000;
  if (!naHora(lidaEm)) return null; // o plano já diz que a leitura é recente: nem lê o estado
  const estRef = ref.collection('agendaSync').doc('estado');
  const est = (await estRef.get()).data() || {};
  const em = Number(est.em) || 0;
  if (!naHora(em)) return { ag: em, mudou: false };
  const feitos = est.feitos && typeof est.feitos === 'object' ? est.feitos : {};
  if (!agendas.length && !Object.keys(feitos).length) return { ag: agora, mudou: false };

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
  return { ag: agora, mudou: ops.length > 0 };
}

// Processa uma conta. `c` é a linha dela no plano e `tudo` manda refazer a conta dos horários.
// Devolve [linha nova do plano, avisos enviados].
async function processarUsuario(userDoc, c, tudo) {
  const ref = userDoc.ref;
  const p = { ...PADRAO, ...userDoc.data() };
  const fuso = fusoValido(p.fuso) ? p.fuso : PADRAO.fuso;
  const { data, min, diaSemana } = agoraNoFuso(fuso);

  // A agenda vem antes dos avisos (o evento que acabou de chegar já pode avisar). Se falhar, os avisos saem do mesmo jeito.
  const ag = await sincronizarAgenda(ref, p, fuso, data, Number(c.ag) || 0).catch(() => {
    console.error('Agenda: não foi possível atualizar uma conta.'); // sem o texto do erro: pode trazer o endereço da agenda
    return { ag: Date.now(), mudou: false }; // tenta de novo só na próxima leitura da agenda, não a cada rodada
  });
  const linha = {
    fuso,
    dia: data,
    lista: Array.isArray(c.lista) ? c.lista.filter(Number.isFinite) : [],
    gc: limpaAgendas(p.gcal).length > 0,
    ag: ag ? ag.ag : Number(c.ag) || 0,
    ap: c.ap !== false,
  };
  // Acordou só para ler a agenda e nada mudou: não lê as tarefas.
  if (!tudo && !ag?.mudou && c.dia === data && c.fuso === fuso && !linha.lista.some((d) => d <= min)) return [linha, 0];

  const futuros = new Set();
  const fecha = (n, ap) => [{ ...linha, ap, lista: [...futuros].sort((a, b) => a - b).slice(0, 200) }, n];

  const aparelhos = (await ref.collection('devices').get()).docs.filter((d) => d.get('token'));
  if (!aparelhos.length) return fecha(0, false);

  const lista = (snap) => snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  const [recorrentes, doDia] = await Promise.all([
    ref.collection('recurringTasks').get().then(lista),
    ref.collection('dailyTasks').where('data', '==', data).get().then(lista),
  ]);
  const tarefas = tarefasDoDia(recorrentes, doDia, data, diaSemana);

  const avisos = [];
  if (p.notifTarefas) {
    for (const t of tarefas) {
      if (!t.horario || t.aviso === false) continue;
      const antes = Number.isFinite(t.avisoAntes) ? t.avisoAntes : Number(p.avisoAntes) || 0;
      const disparo = toMin(t.horario) - antes;
      // Entra no plano mesmo concluída: se a pessoa desmarcar depois, o aviso ainda sai (na hora, a conta é refeita).
      if (disparo > min) futuros.add(disparo);
      if (t.concluido || t.naoFeito) continue;
      if (min >= disparo && min - disparo <= TOLERANCIA_MIN) {
        avisos.push({ chave: `${data}_${t.id}_tarefa`, tipo: 'tarefa', tarefa: t, antes });
      }
    }
  }
  const pendentes = tarefas.filter((t) => !t.concluido && !t.naoFeito);
  if (p.notifPendentes && p.notifPendentesHora && toMin(p.notifPendentesHora) > min) futuros.add(toMin(p.notifPendentesHora));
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

  // Limpa o histórico de avisos com mais de 2 dias (uma vez por dia, quando o dia vira).
  if (c.dia !== data) {
    const antigos = await ref.collection('notifLog').where('data', '<', diasAtras(data, 2)).limit(400).get();
    if (!antigos.empty) {
      const b = db.batch();
      antigos.docs.forEach((d) => b.delete(d.ref));
      await b.commit();
    }
  }

  if (!avisos.length) return fecha(0, true);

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
  // A linha nova só vale depois de tudo enviado: se algo falhar no meio, a próxima rodada tenta de novo
  // (o notifLog não deixa o aviso repetir).
  return fecha(enviados, true);
}

// A conta precisa ser olhada agora? Só com o que está no plano, sem ler nada dela.
function devida(c, agora) {
  if (!c || typeof c !== 'object') return true;
  const { data, min } = agoraNoFuso(fusoValido(c.fuso) ? c.fuso : PADRAO.fuso);
  if (c.dia !== data && c.ap !== false) return true; // o dia virou: refaz os horários (sem aparelho, não há o que avisar)
  if (c.dia === data && Array.isArray(c.lista) && c.lista.some((d) => d <= min)) return true; // chegou a hora de um aviso
  return !!c.gc && agora - (Number(c.ag) || 0) >= AGENDA_MIN * 60000; // hora de ler a agenda do Google
}
const depois = (a, b) => !b || a.seconds > b.seconds || (a.seconds === b.seconds && a.nanoseconds > b.nanoseconds);

const planoRef = db.collection('robo').doc('plano');
const plano = (await planoRef.get()).data() || {};
const contas = plano.u && typeof plano.u === 'object' ? { ...plano.u } : {};
const antes = JSON.stringify(contas);
const agora = Date.now();
const varridoEm = Number(plano.varredura) || 0;
const varrer = !(agora >= varridoEm && agora - varridoEm < VARRE_MIN * 60000);
const vistoAntes = plano.visto instanceof Timestamp ? plano.visto : null;
let visto = vistoAntes;

// Varredura: todas as contas. Rodada comum: só as que deixaram recado depois do último visto (em geral, nenhuma).
const users = db.collection('users');
const snap = varrer ? await users.get() : await users.where('roboPedir', '>', visto || new Timestamp(0, 0)).get();
const mudaram = new Map(snap.docs.map((d) => [d.id, d]));
for (const d of snap.docs) {
  const t = d.get('roboPedir');
  if (t instanceof Timestamp && depois(t, visto)) visto = t;
}
if (varrer) for (const uid of Object.keys(contas)) if (!mudaram.has(uid)) delete contas[uid]; // conta que não existe mais

let total = 0;
let falhas = 0;
let olhadas = 0;
for (const uid of new Set([...mudaram.keys(), ...Object.keys(contas)])) {
  const c = contas[uid] && typeof contas[uid] === 'object' ? contas[uid] : null;
  const tudo = mudaram.has(uid);
  if (!tudo && !devida(c, agora)) continue;
  olhadas++;
  try {
    const doc = mudaram.get(uid) || (await users.doc(uid).get());
    if (!doc.exists) {
      delete contas[uid];
      continue;
    }
    const [linha, n] = await processarUsuario(doc, c || {}, tudo);
    contas[uid] = linha;
    total += n;
  } catch (err) {
    falhas++;
    contas[uid] = { ...(c || {}), dia: '', ap: true }; // fica marcada para a próxima rodada tentar de novo
    console.error('Erro ao processar uma conta:', typeof err?.code === 'string' || typeof err?.code === 'number' ? err.code : 'erro'); // o log do GitHub é público: só o código, sem id nem texto
  }
}
if (varrer || visto !== vistoAntes || JSON.stringify(contas) !== antes) {
  await planoRef.set({ u: contas, varredura: varrer ? agora : varridoEm, ...(visto ? { visto } : {}) });
}
console.log('Verificação concluída.'); // sem números: o log do GitHub é público e mostraria quantas contas existem e a hora dos avisos
if (falhas && falhas === olhadas) process.exit(1);
