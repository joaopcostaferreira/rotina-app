// Finanças: contas, cartões, entradas, saídas, transferências, fluxo de caixa e estimativa de gastos.
// Os dados ficam em users/{uid}/fin* e só carregam quando a aba é aberta.
//
// Regras (iguais às do Notion de onde o histórico veio):
// - Saldo de uma conta = lançamentos realizados dela + transferências realizadas.
// - Compra no cartão entra na data de vencimento da fatura e fica "prevista" até a fatura ser paga.
//   Limite usado = compras do cartão ainda não pagas.

const COLS = {
  contas: 'finContas',
  cartoes: 'finCartoes',
  cats: 'finCats',
  tx: 'finTx',
  transf: 'finTransf',
  estim: 'finEstim',
  emp: 'finEmp',
};
const GRUPOS = [
  ['entrada', 'Entrada'],
  ['fixo', 'Custo fixo'],
  ['variavel', 'Custo variável'],
  ['aporte', 'Aporte'],
];
const CORES = ['#8b5cf6', '#0ea5e9', '#14b8a6', '#22c55e', '#eab308', '#f97316', '#ef4444', '#ec4899', '#06b6d4', '#64748b'];
// Bancos: selo com o ícone atual do app do banco (icons/bancos/<id>.webp, fundo na cor da marca). Sem ícone, o selo é desenhado com a cor e a sigla.
// [id, nome, sigla, cor de fundo, cor da sigla, como reconhecer pelo nome da conta (minúsculo, sem acento), grupo]
// Grupos: br (Brasil), int (outros países) e geral. Banco novo de um país: acrescentar aqui com o grupo dele.
const BANCOS = [
  ['nubank', 'Nubank', 'Nu', '#820ad1', '#ffffff', /nubank|\bnu\b|roxinho/, 'br'],
  ['itau', 'Itaú', 'itaú', '#ec7000', '#ffffff', /itau/, 'br'],
  ['bradesco', 'Bradesco', 'bra', '#cc092f', '#ffffff', /bradesco/, 'br'],
  ['bb', 'Banco do Brasil', 'BB', '#fbe100', '#0038a8', /banco do brasil|\bbb\b/, 'br'],
  ['caixa', 'Caixa', 'CX', '#005ca9', '#ffffff', /caixa(?!inha)|\bcef\b/, 'br'],
  ['santander', 'Santander', 'San', '#ec0000', '#ffffff', /santander/, 'br'],
  ['inter', 'Inter', 'inter', '#ff7a00', '#ffffff', /\binter\b/, 'br'],
  ['c6', 'C6 Bank', 'C6', '#242424', '#ffffff', /\bc6\b/, 'br'],
  ['picpay', 'PicPay', 'Pic', '#11c76f', '#ffffff', /pic ?pay/, 'br'],
  ['mpcofrinho', 'Cofrinho Mercado Pago', 'MP', '#00b1ea', '#ffffff', /cofrinho.*(mercado ?pago|\bmp\b)|(mercado ?pago|\bmp\b).*cofrinho/, 'br'],
  ['mercadopago', 'Mercado Pago', 'MP', '#00b1ea', '#ffffff', /mercado ?pago|\bmp\b/, 'br'],
  ['pagbank', 'PagBank', 'Pag', '#00a859', '#ffffff', /pagbank|pagseguro/, 'br'],
  ['neon', 'Neon', 'neon', '#00d4d8', '#06262b', /\bneon\b/, 'br'],
  ['next', 'Next', 'next', '#00e676', '#06210f', /\bnext\b/, 'br'],
  ['original', 'Original', 'Or', '#3aaa35', '#ffffff', /\boriginal\b/, 'br'],
  ['safra', 'Safra', 'Sa', '#1c2a4d', '#e3c16f', /safra/, 'br'],
  ['btg', 'BTG Pactual', 'BTG', '#0b2a5b', '#ffffff', /\bbtg\b/, 'br'],
  ['xp', 'XP', 'XP', '#000000', '#ffffff', /\bxp\b/, 'br'],
  ['rico', 'Rico', 'rico', '#ff5500', '#ffffff', /\brico\b/, 'br'],
  ['sicoob', 'Sicoob', 'Sc', '#003641', '#c9d200', /sicoob/, 'br'],
  ['sicredi', 'Sicredi', 'Si', '#3fa110', '#ffffff', /sicredi/, 'br'],
  ['banrisul', 'Banrisul', 'Bz', '#0a5cab', '#ffffff', /banrisul/, 'br'],
  ['will', 'Will Bank', 'will', '#ffd900', '#1a1a1a', /\bwill\b/, 'br'],
  ['pan', 'Banco Pan', 'PAN', '#0093d0', '#ffffff', /\bpan\b/, 'br'],
  ['bmg', 'BMG', 'BMG', '#f58220', '#ffffff', /\bbmg\b/, 'br'],
  ['bv', 'Banco BV', 'BV', '#0b2f8a', '#ffffff', /\bbv\b/, 'br'],
  ['brb', 'BRB', 'BRB', '#0067b1', '#ffffff', /\bbrb\b/, 'br'],
  ['daycoval', 'Daycoval', 'Day', '#003a70', '#ffffff', /daycoval/, 'br'],
  ['bs2', 'BS2', 'BS2', '#1a1a5e', '#ffffff', /\bbs2\b/, 'br'],
  ['bnb', 'Banco do Nordeste', 'BNB', '#a6193c', '#ffffff', /banco do nordeste|\bbnb\b/, 'br'],
  ['mercantil', 'Mercantil', 'Me', '#003b7a', '#ffffff', /mercantil/, 'br'],
  ['unicred', 'Unicred', 'Uni', '#00573d', '#ffffff', /unicred/, 'br'],
  ['cresol', 'Cresol', 'Cre', '#00a651', '#ffffff', /cresol/, 'br'],
  ['ailos', 'Ailos', 'Ai', '#00a3a6', '#ffffff', /ailos|viacredi/, 'br'],
  ['digio', 'Digio', 'Di', '#002d72', '#ffffff', /digio/, 'br'],
  ['iti', 'Iti', 'iti', '#ff3d7f', '#ffffff', /\biti\b/, 'br'],
  ['99pay', '99Pay', '99', '#ffdd00', '#1a1a1a', /99 ?pay/, 'br'],
  ['recargapay', 'RecargaPay', 'RP', '#1b6cf2', '#ffffff', /recarga ?pay/, 'br'],
  ['stone', 'Stone', 'St', '#00a868', '#ffffff', /\bstone\b/, 'br'],
  ['infinitepay', 'InfinitePay', 'IP', '#16181d', '#c8ff3d', /infinite ?pay/, 'br'],
  ['cora', 'Cora', 'Co', '#fe3e6d', '#ffffff', /\bcora\b/, 'br'],
  ['asaas', 'Asaas', 'As', '#0030b9', '#ffffff', /asaas/, 'br'],
  ['efi', 'Efí', 'Efí', '#f37021', '#ffffff', /\befi\b|gerencianet/, 'br'],
  ['wise', 'Wise', 'W', '#9fe870', '#163300', /\bwise\b/, 'int'],
  ['paypal', 'PayPal', 'PP', '#003087', '#ffffff', /paypal/, 'int'],
  ['nomad', 'Nomad', 'No', '#ffd400', '#1a1a1a', /\bnomad\b/, 'int'],
  ['revolut', 'Revolut', 'R', '#191c1f', '#ffffff', /revolut/, 'int'],
  ['n26', 'N26', 'N26', '#36a18b', '#ffffff', /\bn26\b/, 'int'],
  ['payoneer', 'Payoneer', 'Pay', '#ff4800', '#ffffff', /payoneer/, 'int'],
  ['monzo', 'Monzo', 'Mz', '#14233c', '#ffffff', /monzo/, 'int'],
  ['chase', 'Chase', 'Ch', '#117aca', '#ffffff', /\bchase\b/, 'int'],
  ['bofa', 'Bank of America', 'BoA', '#012169', '#ffffff', /bank of america|\bbofa\b/, 'int'],
  ['stripe', 'Stripe', 'St', '#635bff', '#ffffff', /stripe/, 'int'],
  ['binance', 'Binance', 'Bn', '#1e2026', '#f0b90b', /binance/, 'int'],
  ['dinheiro', 'Dinheiro', 'R$', '#2f9e44', '#ffffff', /dinheiro|carteira|especie/, 'geral'],
  ['reserva', 'Reserva / caixinha', 'Res', '#0ea5e9', '#ffffff', /reserva|caixinha|poupanca|cofrinho/, 'geral'],
  ['vale', 'Vale (VR / VA)', 'VR', '#f59e0b', '#231503', /\bvale\b|\bvr\b|\bva\b|alelo|sodexo|pluxee/, 'geral'],
  ['invest', 'Investimentos', 'Inv', '#6d28d9', '#ffffff', /invest|corretora|tesouro/, 'geral'],
];
const BK_GRUPOS = [
  ['br', 'Brasil'],
  ['int', 'Outros países'],
  ['geral', 'Geral'],
];
// Quem tem logotipo em icons/bancos (os outros continuam com o selo desenhado).
const LOGOS = new Set(
  'nubank itau bradesco bb caixa santander inter c6 picpay mercadopago mpcofrinho pagbank neon next original safra btg rico sicoob sicredi banrisul pan bmg recargapay stone infinitepay cora bv brb daycoval bs2 bnb unicred cresol ailos digio 99pay asaas efi mercantil wise paypal nomad revolut n26 payoneer monzo chase bofa binance stripe'.split(' '),
);
// Moedas de conta: o saldo aparece na moeda da conta; os totais do app continuam em reais, pela cotação do perfil.
const MOEDAS = [
  ['BRL', 'Real', 'R$'],
  ['USD', 'Dólar', 'US$'],
  ['EUR', 'Euro', '€'],
  ['GBP', 'Libra', '£'],
];
const BANCO = new Map(BANCOS.map((b) => [b[0], b]));
const bancoOk = (v) => (v === 'outro' || BANCO.has(v) ? v : null);
const TABS = [
  ['resumo', 'Resumo'],
  ['extrato', 'Extrato'],
  ['contas', 'Contas'],
  ['estimativa', 'Estimativa'],
  ['hora', 'Por hora'],
];
// Dentro do Extrato: os últimos lançados, as receitas, as despesas e as transferências (rótulo curto para o celular).
const EXT = [
  ['extrato', 'Últimos', ''],
  ['receitas', 'Receitas', ''],
  ['despesas', 'Despesas', ''],
  ['transf', 'Transferências', 'Transf.'],
];
const ehExt = (tab) => EXT.some((x) => x[0] === tab);
const OLHO_KEY = 'rotina:fin-oculto';

export function createFin(ctx) {
  const { S, db, U, esc, icon, openModal, closeModal, toast, persist, render, ask, modalHead, modalFoot, isAtivo, norm } = ctx;
  const { workCatId, ensureRange, elapsed, visible, partilha } = ctx;

  // -------------------------------------------------------------------------
  // Estado e dados
  // -------------------------------------------------------------------------

  S.fin = null;
  S.finMes = U.todayStr().slice(0, 7);
  S.finTab = 'resumo';
  S.finExtTab = 'extrato'; // parte do Extrato aberta por último
  // "Olho": esconde os valores na tela (para abrir o app perto de outras pessoas). Fica guardado só neste aparelho.
  S.finOculto = (() => {
    try {
      return localStorage.getItem(OLHO_KEY) === '1';
    } catch {
      return false;
    }
  })();
  S.finSemana = null; // segunda-feira da semana aberta no calendário de gastos
  S.finDia = null;
  S.finHoraPer = 'mes';
  S.finExt = { tipo: '', fonte: 'c', onde: '', n: 60 }; // Extrato: filtros (contas ou cartões, qual) e quantos itens mostrar
  const filtro0 = () => ({ per: 'mes', de: '', ate: '', cli: '', cat: '', onde: '', conta: '', q: '', multi: false, sel: {} });
  S.finF = { receitas: filtro0(), despesas: filtro0(), transf: filtro0() };
  let carregando = null;

  function load(force = false) {
    if (carregando && !force) return carregando;
    carregando = Promise.all(Object.values(COLS).map((c) => db.list(c)))
      .then(([contas, cartoes, cats, tx, transf, estim, emp]) => {
        const porNome = (a, b) => (a.ordem ?? 0) - (b.ordem ?? 0) || String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR');
        // Cor, dias e mês entram direto no HTML: só passam no formato que o app grava (na memória; o banco não muda).
        for (const c of [...contas, ...cartoes]) c.cor = corOk(c.cor);
        // Registro fora do formato (gravado por fora do app): acerta só na memória, para um documento estragado
        // não impedir Finanças de abrir. O banco não muda.
        const txt = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
        const objs = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
        for (const x of [...contas, ...cartoes, ...cats, ...tx, ...transf]) x.nome = txt(x.nome);
        for (const t of [...tx, ...transf]) {
          t.valor = Number.isFinite(Number(t.valor)) ? Number(t.valor) : 0;
          for (const k of ['venc', 'dataCompra']) if (t[k] != null && typeof t[k] !== 'string') t[k] = null;
          if (t.itens != null) t.itens = objs(t.itens);
        }
        for (const e of emp) {
          e.data = txt(e.data);
          if (e.abat != null) e.abat = objs(e.abat);
        }
        for (const c of cats) c.limite = Number(c.limite) > 0 ? Number(c.limite) : null;
        // Meta de saldo da conta: valor e mês final ("AAAA-MM"), os dois opcionais.
        for (const c of contas) {
          c.meta = Number(c.meta) > 0 ? Number(c.meta) : null;
          c.metaAte = c.meta && mesOk(c.metaAte) ? c.metaAte : null;
          c.banco = bancoOk(c.banco);
          c.img = imgOk(c.img);
          c.moeda = moedaOk(c.moeda);
        }
        for (const t of transf) t.valorPara = Number(t.valorPara) > 0 ? Number(t.valorPara) : null;
        for (const k of cartoes) {
          k.banco = bancoOk(k.banco);
          k.img = imgOk(k.img);
          k.fecha = Number(k.fecha) || 0;
          k.venc = Number(k.venc) || 0;
        }
        for (const e of estim) {
          e.motivo = txt(e.motivo);
          if (!(typeof e.geradoAte === 'string' && /^\d{4}-\d{2}$/.test(e.geradoAte))) e.geradoAte = null;
          e.dia = Number(e.dia) || null;
          if (!(typeof e.ultParcela === 'string' && /^\d{4}-\d{2}(-\d{2})?$/.test(e.ultParcela))) e.ultParcela = null;
        }
        S.fin = {
          contas: contas.sort(porNome),
          cartoes: cartoes.sort(porNome),
          cats: cats.sort(porNome),
          tx,
          transf,
          estim: estim.sort((a, b) => (a.dia || 99) - (b.dia || 99) || (a.motivo || '').localeCompare(b.motivo || '', 'pt-BR')),
          emp: emp.sort((a, b) => (b.data || '').localeCompare(a.data || '')),
        };
        // Lançamento sem data (ex.: veio assim do Notion): só na memória, vira texto vazio para a tela não quebrar.
        for (const t of [...tx, ...transf]) if (typeof t.data !== 'string') t.data = t.venc || t.dataCompra || '';
        geraAssinaturas();
      })
      .then(render, (err) => {
        carregando = null;
        console.error(err);
        toast('Não foi possível carregar as finanças.');
      });
    return carregando;
  }

  const F = () => S.fin;
  const contaById = (id) => F().contas.find((c) => c.id === id);
  const cartaoById = (id) => F().cartoes.find((c) => c.id === id);
  const catFin = (id) => F().cats.find((c) => c.id === id);
  const cliById = (id) => S.clients.find((c) => c.id === id);
  const cliNome = (id) => cliById(id)?.nome || '';
  const sinal = (t) => (t.tipo === 'entrada' ? 1 : -1);
  const r2 = (v) => Math.round(v * 100) / 100;

  // -------------------------------------------------------------------------
  // Dinheiro e datas
  // -------------------------------------------------------------------------

  const fmtBRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const fmtBRL0 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
  // brlReal: sempre o número (avisos e perguntas). brl e brlCurto: o que vai para a tela; com o "olho" fechado viram bolinhas.
  const brlReal = (v) => fmtBRL.format(r2(v) || 0).replace(/ /g, ' ');
  const OCULTO = 'R$ ••••';
  const brl = (v) => (S.finOculto ? OCULTO : brlReal(v));
  const brlCurto = (v) => (S.finOculto ? OCULTO : fmtBRL0.format(Math.round(v) || 0).replace(/ /g, ' '));
  const comSinal = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + brl(Math.abs(v));

  // Outras moedas. A conta guarda a moeda dela (vazio = real) e o lançamento fica no valor da moeda da conta.
  // Os totais (saldo total, mês, balanço, gráficos) somam em reais pela cotação guardada no perfil (finCambio).
  const fmtMoeda = Object.fromEntries(MOEDAS.slice(1).map((m) => [m[0], new Intl.NumberFormat('pt-BR', { style: 'currency', currency: m[0] })]));
  const moedaOk = (v) => (typeof v === 'string' && Object.hasOwn(fmtMoeda, v) ? v : null);
  const cambio = (m) => {
    if (!m) return 1;
    const v = Number(S.profile?.finCambio?.[m]);
    return v > 0 && v < 1e6 ? v : 1;
  };
  const temCambio = (m) => Number(S.profile?.finCambio?.[m]) > 0;
  const moedaConta = (id) => (id && contaById(id)?.moeda) || null;
  const simbolo = (m) => (MOEDAS.find((x) => x[0] === (m || 'BRL')) || MOEDAS[0])[2];
  // Valor do lançamento em reais. Compra no cartão fica na moeda da conta que paga a fatura (contaId).
  const vr = (t) => (t.contaId ? t.valor * cambio(moedaConta(t.contaId)) : t.valor);
  const dinReal = (v, m) => (m ? fmtMoeda[m].format(r2(v) || 0).replace(/\u00a0/g, ' ') : brlReal(v));
  const din = (v, m) => (S.finOculto ? OCULTO : dinReal(v, m));
  const temMoeda = () => F().contas.some((c) => c.moeda && !c.arquivada);
  const emReais = (sal) => r2(F().contas.reduce((s, c) => s + (sal[c.id] || 0) * cambio(c.moeda), 0));
  // Cartão: os gastos, a fatura e o limite ficam na moeda da conta que paga a fatura.
  const moedaK = (k) => moedaConta(k?.contaId);
  const somaK = (k, arr) => (moedaK(k) ? r2(soma(arr) / cambio(moedaK(k))) : soma(arr));
  const dinK = (k, v) => din(v, moedaK(k));
  // Saldo total em outra moeda (escolha do usuário; sem cotação, volta para o real).
  const moedaTotal = () => {
    const m = moedaOk(S.profile?.finMoedaTotal);
    return m && temCambio(m) ? m : null;
  };
  // Cotação digitada: "5,6383", "5.6383" ou "R$ 5,64" (sem arredondar para centavos).
  const cotDe = (txt) => {
    let t = String(txt ?? '').replace(/[R$\s ]/g, '');
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    return t ? Number(t) : NaN;
  };
  const fmtCot = (v) => String(Math.round(v * 10000) / 10000).replace('.', ',');

  // "1.234,56", "1234,56", "1234.56" e "R$ 50" viram número.
  function valorDe(txt) {
    let s = String(txt ?? '').replace(/[R$\s ]/g, '');
    if (!s) return NaN;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if ((s.match(/\./g) || []).length > 1 || /\.\d{3}$/.test(s)) s = s.replace(/\./g, '');
    return r2(Math.abs(Number(s)));
  }
  const valorInput = (v) => (v ? String(r2(v).toFixed(2)).replace('.', ',') : '');
  // Botão que abre a calculadora dentro do próprio formulário, ao lado do valor (o teclado fica no extras.js).
  const calcBtn = `<button type="button" class="fin-calc-in" data-action="calc-in" aria-label="Abrir a calculadora" title="Fazer a conta na calculadora">${icon('calc')}</button>`;

  const corOk = (c) => (typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c.trim()) ? c.trim() : null);
  // Preferências de visualização (Ajustes › Finanças: o que aparece).
  const pref = (k, padrao) => (S.profile && typeof S.profile[k] === 'boolean' ? S.profile[k] : padrao);
  // Banco de uma conta ou cartão: o escolhido ou, se ainda não escolheu, o que o nome indica.
  function bancoDe(x) {
    if (!x || x.banco === 'outro') return null;
    if (BANCO.has(x.banco)) return BANCO.get(x.banco);
    const n = norm(x.nome || '');
    return (n && BANCOS.find((b) => b[5].test(n))) || null;
  }
  // Cor de letra que dá leitura em cima de uma cor qualquer.
  const tinta = (hex) => {
    const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return '#ffffff';
    const n = parseInt(m[1], 16);
    return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 160 ? '#16181d' : '#ffffff';
  };
  const iniciais = (nome) => {
    const p = String(nome || '').trim().split(/\s+/).filter(Boolean);
    return ((p[0]?.[0] || '?') + (p[1]?.[0] || p[0]?.[1] || '')).toUpperCase();
  };
  // Imagem escolhida pelo usuário para a conta ou o cartão: só entra na tela neste formato (reduzida ao salvar).
  const imgOk = (v) => (typeof v === 'string' && v.length <= 90000 && /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(v) ? v : null);
  // Selo: a imagem do usuário, o logotipo do banco ou, sem banco, a cor da conta e as iniciais do nome.
  function selo(x, cls = '') {
    const c = cls ? ` ${cls}` : '';
    const foto = imgOk(x?.img);
    if (foto) return `<span class="bk im${c}" aria-hidden="true"><img src="${foto}" alt="" decoding="async"></span>`;
    const b = bancoDe(x);
    if (b && LOGOS.has(b[0])) return `<span class="bk im${c}" style="--bk:${b[3]}" aria-hidden="true"><img src="icons/bancos/${b[0]}.webp" alt="" width="64" height="64" loading="lazy" decoding="async"></span>`;
    const cor = b ? b[3] : corOk(x?.cor) || '#64748b';
    const sig = b ? b[2] : iniciais(x?.nome);
    return `<span class="bk${c}${sig.length > 2 ? ` n${Math.min(sig.length, 5)}` : ''}" style="--bk:${cor};--bi:${b ? b[4] : tinta(cor)}" aria-hidden="true">${esc(sig)}</span>`;
  }
  const mesOk = (v) => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const mesCurto = (ym) => `${MESES[Number(ym.slice(5, 7)) - 1]}/${ym.slice(2, 4)}`;
  // O que sai daqui vai direto para a tela: só dígitos e a barra.
  const diaMes = (d) => `${String(d ?? '').slice(8, 10)}/${String(d ?? '').slice(5, 7)}`.replace(/[^\d/]/g, '');
  const anoDe = (d) => String(d ?? '').slice(0, 4).replace(/\D/g, '');
  const fimDoMes = (ym) => U.addDays(`${U.addMonths(ym, 1)}-01`, -1);
  const diaNoMes = (ym, dia) => {
    const ult = Number(fimDoMes(ym).slice(8));
    return `${ym}-${String(Math.min(Math.max(1, dia || 1), ult)).padStart(2, '0')}`;
  };
  const segundaDe = (d) => U.addDays(d, -((U.weekdayOf(d) + 6) % 7));

  // Fatura em que cai uma compra feita hoje (fecha no dia "fecha", vence no dia "venc").
  function faturaPadrao(k, hoje = U.todayStr()) {
    const ym = hoje.slice(0, 7);
    const fecha = k.fecha || 3;
    const venc = k.venc || 10;
    let mesFecha = Number(hoje.slice(8)) <= fecha ? ym : U.addMonths(ym, 1);
    let r = venc > fecha ? mesFecha : U.addMonths(mesFecha, 1);
    // Fatura já paga não recebe compra nova: vai para a seguinte.
    for (let i = 0; i < 3 && fatPaga(k, r); i++) r = U.addMonths(r, 1);
    return r;
  }

  // -------------------------------------------------------------------------
  // Contas
  // -------------------------------------------------------------------------

  function saldos() {
    const m = {};
    for (const c of F().contas) m[c.id] = 0;
    for (const t of F().tx) if (t.realizado && t.contaId in m) m[t.contaId] += sinal(t) * t.valor;
    for (const t of F().transf) {
      if (!t.realizado) continue;
      if (t.paraId in m) m[t.paraId] += t.valorPara > 0 ? t.valorPara : t.valor; // conversão: chega o valor na moeda da conta
      if (t.deId in m) m[t.deId] -= t.valor;
    }
    for (const e of F().emp) {
      if (e.contaId in m) m[e.contaId] -= e.valor;
      for (const a of e.abat || []) if (a.contaId in m) m[a.contaId] += a.valor;
    }
    for (const k in m) m[k] = r2(m[k]) || 0; // sem "-0,00" de arredondamento
    return m;
  }
  // Soma em reais (conta em outra moeda entra pela cotação).
  const soma = (arr) => r2(arr.reduce((s, t) => s + vr(t), 0));
  // "Saldo inicial" de uma conta: entra no saldo, mas não é ganho nem gasto do mês.
  const ehSaldoIni = (t) => t.saldoInicial === true || (t.nome === 'Saldo inicial' && !t.catId && !t.clienteId && !t.cartaoId);
  const doMes = (ym) => F().tx.filter((t) => t.data?.startsWith(ym));
  const doCartao = (id) => F().tx.filter((t) => t.cartaoId === id);
  const usado = (k) => soma(doCartao(k.id).filter((t) => !t.realizado && t.tipo === 'saida'));
  const usadoK = (k) => somaK(k, doCartao(k.id).filter((t) => !t.realizado && t.tipo === 'saida'));
  const fatura = (k, ym) => doCartao(k.id).filter((t) => t.data?.startsWith(ym) && t.tipo === 'saida');
  const fatPaga = (k, ym) => {
    const f = fatura(k, ym);
    return f.length > 0 && f.every((t) => t.realizado);
  };
  // ---------- Assinaturas: cobrança fixa no cartão, lançada sozinha todo mês ----------
  // Ficam em finEstim com onde: 'cartao'. "geradoAte" = última fatura em que já foi lançada.
  const ehAssin = (e) => (e.onde || 'conta') === 'cartao';
  // Dia da compra de uma cobrança que cai na fatura "ym".
  function compraNaFatura(k, ym, dia) {
    const fecha = k.fecha || 3;
    const venc = k.venc || 10;
    const mesFecha = venc > fecha ? ym : U.addMonths(ym, -1);
    return diaNoMes((dia || 1) <= fecha ? mesFecha : U.addMonths(mesFecha, -1), dia || 1);
  }
  function novaCobranca(e, k, ym) {
    // Id fixo por assinatura, cartão e mês: dois aparelhos abertos não lançam em dobro,
    // e trocar a assinatura de cartão não sobrescreve a cobrança que ficou no cartão antigo.
    return {
      id: `a_${e.id}_${k.id}_${ym}`, nome: e.motivo, tipo: 'saida', valor: e.valor, data: diaNoMes(ym, k.venc || 10), dataCompra: compraNaFatura(k, ym, e.dia),
      contaId: k.contaId || null, cartaoId: k.id, catId: e.catId || null, clienteId: null, realizado: false, obs: null, assinaturaId: e.id, criadoEm: Date.now(),
    };
  }
  // Põe cada assinatura ativa em todas as faturas até a que está em uso. Não repete e não recria o que você apagou.
  function geraAssinaturas() {
    const ops = [];
    for (const e of F().estim) {
      const k = ehAssin(e) && e.cartaoId && cartaoById(e.cartaoId);
      if (!k || !(e.valor > 0)) continue;
      const alvo = faturaPadrao(k);
      const fim = e.ultParcela && e.ultParcela < alvo ? e.ultParcela : alvo;
      let ult = null;
      for (let ym = e.geradoAte ? U.addMonths(e.geradoAte, 1) : alvo, i = 0; ym <= fim && i < 24; ym = U.addMonths(ym, 1), i++) {
        const fat = fatura(k, ym);
        ult = ym;
        // Fatura já paga sem ela: o valor já foi pago junto, não reabre a fatura.
        if (fat.some((t) => t.assinaturaId === e.id) || fatPaga(k, ym)) continue;
        // Já lançada à mão com o mesmo nome: só liga à assinatura.
        const igual = fat.find((t) => !t.assinaturaId && norm(t.nome) === norm(e.motivo));
        if (igual) {
          igual.assinaturaId = e.id;
          ops.push({ type: 'update', col: COLS.tx, id: igual.id, data: { assinaturaId: e.id } });
        } else {
          const t = novaCobranca(e, k, ym);
          F().tx.push(t);
          ops.push({ type: 'set', col: COLS.tx, id: t.id, data: t });
        }
      }
      if (ult && ult !== e.geradoAte) {
        e.geradoAte = ult;
        ops.push({ type: 'update', col: COLS.estim, id: e.id, data: { geradoAte: ult } });
      }
    }
    if (ops.length) persist(db.batch(ops));
    return ops.length;
  }

  // No mês de hoje, se a fatura do mês já foi paga, o cartão mostra a do mês que vem (a que está em uso).
  const mesFatura = (k) => (S.finMes === U.todayStr().slice(0, 7) && fatPaga(k, S.finMes) ? U.addMonths(S.finMes, 1) : S.finMes);
  const ondeTxt = (t) => {
    const k = t.cartaoId && cartaoById(t.cartaoId);
    return k ? k.nome : contaById(t.contaId)?.nome || 'Sem conta';
  };
  const corDe = (t) => (t.cartaoId && cartaoById(t.cartaoId)?.cor) || contaById(t.contaId)?.cor || '#94a3b8';

  // -------------------------------------------------------------------------
  // Tela
  // -------------------------------------------------------------------------

  // App aberto de um mês para o outro (ex.: deixado aberto no celular): quem estava no mês atual passa para o mês novo.
  let mesHojeVisto = S.finMes;
  function viraMes() {
    const mesHoje = U.todayStr().slice(0, 7);
    if (mesHoje === mesHojeVisto) return;
    if (S.finMes === mesHojeVisto) {
      S.finMes = mesHoje;
      S.finSemana = null;
      S.finDia = null;
    }
    mesHojeVisto = mesHoje;
  }

  function view() {
    viraMes();
    cotacaoDoDia();
    if (!S.fin) {
      load();
      return `<header class="page-head"><div><p class="eyebrow">Dinheiro · ${ctx.agora()}</p><h1>Finanças</h1></div></header>
        <div class="loading"><span></span><span></span><span></span></div>`;
    }
    // No celular as abas rolam para o lado: deixa a aba aberta à vista depois de desenhar.
    setTimeout(() => {
      const nav = document.querySelector('.fin-tabs');
      const on = nav?.querySelector('.fin-tab.on');
      if (!on) return;
      const n = nav.getBoundingClientRect();
      const o = on.getBoundingClientRect();
      if (o.right > n.right || o.left < n.left) nav.scrollLeft += o.left - n.left - (n.width - o.width) / 2;
    });
    const corpo = { resumo: resumoHTML, receitas: () => listaPage('receitas'), despesas: () => listaPage('despesas'), contas: contasHTML, estimativa: estimHTML, hora: horaHTML, extrato: extratoHTML, transf: transfHTML }[S.finTab] || resumoHTML;
    const noExt = ehExt(S.finTab);
    if (noExt) S.finExtTab = S.finTab;
    const abaOn = (id) => (id === 'extrato' ? noExt : S.finTab === id);
    const olho = S.finOculto ? 'Mostrar os valores' : 'Esconder os valores';
    return `
    <header class="page-head fin-head">
      <div class="fin-tit"><p class="eyebrow">Dinheiro · ${ctx.agora()}</p><h1>Finanças</h1></div>
      <div class="fin-acts">
        <button type="button" class="icon-btn fin-olho${S.finOculto ? ' on' : ''}" data-action="fin-olho" aria-pressed="${S.finOculto}" aria-label="${olho}" title="${olho}">${icon(S.finOculto ? 'olhoOff' : 'olho')}</button>
        <button type="button" class="icon-btn fin-calc-btn" data-action="calc-open" aria-label="Abrir calculadora" title="Calculadora">${icon('calc')}</button>
      </div>
      <div class="fin-mes">
        <button type="button" class="icon-btn" data-action="fin-mes" data-n="-1" aria-label="Mês anterior">${icon('left')}</button>
        <button type="button" class="fin-mes-nome" data-action="fin-mes" data-n="0" title="Voltar para este mês">${esc(U.fmtMes(S.finMes))}</button>
        <button type="button" class="icon-btn" data-action="fin-mes" data-n="1" aria-label="Próximo mês">${icon('right')}</button>
      </div>
    </header>
    <div class="fin-bar">
    <nav class="fin-tabs" aria-label="Partes das finanças">
      ${TABS.map(([id, l]) => `<button type="button" class="fin-tab${abaOn(id) ? ' on' : ''}" data-action="fin-tab" data-tab="${id === 'extrato' ? S.finExtTab : id}" ${abaOn(id) ? 'aria-current="page"' : ''}>${l}</button>`).join('')}
    </nav>
    <div class="fin-quick">
      <button type="button" class="fin-q in" data-action="fin-new-tx" data-tipo="entrada">${icon('plus')}<span>Entrada</span></button>
      <button type="button" class="fin-q out" data-action="fin-new-tx" data-tipo="saida">${icon('menos')}<span>Saída</span></button>
      <button type="button" class="fin-q tr" data-action="fin-new-transf">${icon('transferir')}<span>Transferir</span></button>
    </div>
    </div>
    ${
      noExt
        ? `<div class="fin-sub" role="group" aria-label="O que ver no extrato">${EXT.map(
            ([id, l, curto]) =>
              `<button type="button" class="fin-sub-b${S.finTab === id ? ' on' : ''}" data-action="fin-tab" data-tab="${id}" aria-pressed="${S.finTab === id}">${curto ? `<span class="so-largo">${l}</span><span class="so-curto">${curto}</span>` : l}</button>`,
          ).join('')}</div>`
        : ''
    }
    ${F().contas.length || F().tx.length ? corpo() : vazioHTML()}`;
  }

  function vazioHTML() {
    return `<section class="card fin-vazio">
      <h2 class="card-title">${icon('financas')}Comece pelas contas</h2>
      <p class="muted">Cadastre seus bancos e cartões, ou importe o histórico do Notion (o arquivo que o Claude monta).</p>
      <div class="btn-row">
        <button type="button" class="btn primary" data-action="fin-new-conta">${icon('plus')}Conta</button>
        <button type="button" class="btn ghost" data-action="fin-new-cartao">${icon('plus')}Cartão</button>
        <label class="btn ghost">${icon('download')}Importar arquivo<input type="file" accept=".json,application/json" data-import-file hidden></label>
      </div>
    </section>`;
  }

  // Linha de um lançamento, no estilo de lista do Notion.
  const horaDe = (ms) => {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  function txRow(t, { data = true, lancado = 0 } = {}) {
    // No cartão a "data" é o vencimento da fatura; o dia da compra aparece à parte.
    // Custo com vários gastos (ex.: Uber): mostra ao lado do nome até que dia já foi lançado.
    const ultItem = t.itens?.length ? t.itens.reduce((m, x) => (x.data > m ? x.data : m), '') : '';
    const quando = ultItem && t.cartaoId ? '' : t.cartaoId ? (t.dataCompra ? `compra ${diaMes(t.dataCompra)}` : '') : data ? diaMes(t.data) : '';
    const fat = t.cartaoId && data ? `fatura ${mesCurto(t.data.slice(0, 7))}` : '';
    const nItens = t.itens?.length > 1 ? `${t.itens.length} gastos` : '';
    const meta = [lancado ? horaDe(lancado) : '', quando, fat, catFin(t.catId)?.nome, nItens, ondeTxt(t), cliNome(t.clienteId), t.parcela ? `${t.parcela}/${t.parcelas}` : '']
      .filter(Boolean)
      .map(esc)
      .join(' · ');
    const rotulo = t.tipo === 'entrada' ? (t.realizado ? 'Recebido' : 'Marcar como recebido') : t.realizado ? 'Pago' : 'Marcar como pago';
    return `<li class="tx${t.realizado ? '' : ' prev'}" style="--c:${corDe(t)}">
      <button type="button" class="tx-check${t.realizado ? ' on' : ''}" data-action="fin-toggle" data-id="${t.id}" aria-label="${rotulo}" title="${rotulo}">${icon('check')}</button>
      <span class="tx-dir ${t.tipo === 'entrada' ? 'in' : 'out'}" title="${t.tipo === 'entrada' ? 'Entrada' : 'Saída'}">${icon(t.tipo === 'entrada' ? 'entra' : 'sai')}</span>
      <button type="button" class="tx-main" data-action="fin-edit-tx" data-id="${t.id}">
        <span class="tx-nome">${esc(t.nome)}${ultItem ? ` <small class="tx-ate" title="Último gasto lançado">até ${diaMes(ultItem)}</small>` : ''}${t.realizado ? '' : ' <small class="chip tx-prev">previsto</small>'}</span>
        <span class="tx-meta">${meta}</span>
      </button>
      <span class="tx-val ${t.tipo === 'entrada' ? 'in' : 'out'}">${t.tipo === 'entrada' ? '+' : '−'}${din(t.valor, moedaConta(t.contaId))}</span>
    </li>`;
  }
  const ordemTx = (a, b) => b.data.localeCompare(a.data) || (a.nome || '').localeCompare(b.nome || '', 'pt-BR');

  // ---------- Resumo ----------

  function resumoHTML() {
    const sal = saldos();
    const total = emReais(sal);
    const mt = moedaTotal();
    const ym = S.finMes;
    const mes = doMes(ym).filter((t) => (t.contaId || t.cartaoId) && !ehSaldoIni(t));
    const ent = mes.filter((t) => t.tipo === 'entrada');
    const sai = mes.filter((t) => t.tipo === 'saida');
    const fim = fimDoMes(ym);
    // Previsto até o fim do mês aberto: saldo de hoje + o que ainda não aconteceu até lá.
    const pendentes = F().tx.filter((t) => !t.realizado && t.contaId && t.data <= fim);
    const previsto = r2(total + pendentes.reduce((s, t) => s + sinal(t) * vr(t), 0));
    const contas = F().contas.filter((c) => !c.arquivada || Math.abs(sal[c.id]) > 0.004);
    const devem = F().emp.filter((e) => falta(e) > 0.004);
    const aReceber = r2(devem.reduce((s, e) => s + falta(e) * cambio(moedaConta(e.contaId)), 0));
    const verFalta = pref('finVerFalta', false);
    const verPrev = pref('finVerPrev', true);
    const m = esc(mesCurto(ym));

    // Resultado do mês até agora (só o que já aconteceu) e o previsto, quando é diferente.
    const res = r2(soma(ent.filter((t) => t.realizado)) - soma(sai.filter((t) => t.realizado)));
    const resPrev = r2(soma(ent) - soma(sai));

    // Entradas e saídas do mês, dentro do cartão do saldo: tocar abre a lista no Extrato.
    const io = (cls, tab, rot, lista, faltaTxt) => {
      const tot = soma(lista);
      const pend = r2(tot - soma(lista.filter((t) => t.realizado)));
      return `<button type="button" class="fin-io ${cls}" data-action="fin-tab" data-tab="${tab}" title="Ver as ${rot.toLowerCase()} de ${m}">
        <small>${icon(cls === 'in' ? 'entra' : 'sai')}${rot}</small><strong>${brl(tot)}</strong>
        ${verFalta && pend > 0.004 ? `<em>${faltaTxt} ${brl(pend)}</em>` : ''}</button>`;
    };
    const graf = S.finGraf === 'ganhos' ? 'ganhos' : 'gastos';
    const segB = (id, rot) =>
      `<button type="button" class="fin-seg-b${graf === id ? ' on' : ''}" data-action="fin-graf" data-tipo="${id}" aria-pressed="${graf === id}">${rot}</button>`;
    const linhaConta = (c) => `<li><button type="button" data-action="fin-edit-conta" data-id="${esc(c.id)}">
      ${selo(c)}<span class="grow">${esc(c.nome)}</span>
      <strong class="${sal[c.id] < 0 ? 'neg' : ''}">${din(sal[c.id], c.moeda)}${c.moeda ? `<small>≈ ${brl(sal[c.id] * cambio(c.moeda))}</small>` : ''}</strong></button></li>`;
    // Contas: sempre na coluna da esquerda (Vencimentos e Metas, sempre na direita). Nada troca de lado no computador.
    const contasBox =
      pref('finVerContas', true) && contas.length
        ? `<section class="card fin-contasbox">
          <header class="fin-sec-head"><h2 class="card-title">${icon('banco')}Contas</h2>
            <span class="fin-sec-btns"><button type="button" class="btn soft sm" data-action="fin-converter" title="Passar dinheiro de uma moeda para outra">${icon('cambio')}Converter</button>
            <button type="button" class="icon-btn sm" data-action="fin-tab" data-tab="contas" aria-label="Gerenciar contas e cartões" title="Gerenciar contas e cartões">${icon('edit')}</button></span></header>
          <ul class="fin-contas">${contas.map(linhaConta).join('')}</ul>
        </section>`
        : '';

    // Ordem (no celular, de cima para baixo): saldo, avisos curtos, cartões, vencimentos, o mês, contas, metas e o ano.
    return `<div class="fin-grid fin-r">
      <div class="fin-col">
        <section class="fin-hero">
          <div class="fin-hero-top"><p class="fin-hero-l">Saldo total</p>
            <button type="button" class="fin-hero-moeda" data-action="fin-moeda-total" aria-label="Escolher a moeda do saldo total" title="Mostrar o saldo em outra moeda">${icon('cambio')}<span>${esc(simbolo(mt))}</span></button></div>
          <p class="fin-hero-v${mt ? ' com-c' : ''}">${mt ? din(total / cambio(mt), mt) : brl(total)}</p>
          ${mt ? `<p class="fin-hero-c">≈ ${brl(total)}</p>` : ''}
          <div class="fin-hero-io">${io('in', 'receitas', 'Entradas', ent, 'falta receber')}${io('out', 'despesas', 'Saídas', sai, 'falta pagar')}</div>
        </section>
        <div class="fin-pills">
          ${
            verPrev
              ? `<div class="fin-pill" title="Saldo de hoje mais o que ainda vai entrar e sair até o fim do mês"><span class="fin-pill-i">${icon('tendencia')}</span>
            <span class="fin-pill-t"><small>No fim de ${MESES[Number(ym.slice(5, 7)) - 1]}</small><strong class="${previsto < 0 ? 'neg' : ''}">${brl(previsto)}</strong></span></div>`
              : ''
          }
          <button type="button" class="fin-pill" data-action="fin-emps" title="Dinheiro emprestado: ver quem deve"><span class="fin-pill-i">${icon('maos')}</span>
            <span class="fin-pill-t"><small>${devem.length ? `A receber (${devem.length})` : 'Emprestado'}</small><strong>${devem.length ? brl(aReceber) : 'Ninguém deve'}</strong></span></button>
        </div>
        ${cartoesHTML()}
        ${contasBox}
      </div>

      <div class="fin-col">
        <section class="card fin-mesbox">
          <h2 class="card-title">${icon('calendario')}${esc(U.fmtMes(ym))}</h2>
          <div class="fin-resrow"><span>Resultado até agora</span><strong class="${res < 0 ? 'neg' : 'pos'}">${comSinal(res)}</strong></div>
          ${verPrev && Math.abs(resPrev - res) > 0.004 ? `<div class="fin-resrow sm"><span>Previsto até o fim do mês</span><strong>${comSinal(resPrev)}</strong></div>` : ''}
          ${
            pref('finVerGraf', true)
              ? `<div class="fin-seg" role="group" aria-label="Qual gráfico ver">${segB('gastos', 'Gastos')}${segB('ganhos', 'Ganhos')}</div>
          ${pizzaHTML(graf, graf === 'ganhos' ? ent : sai)}`
              : ''
          }
        </section>
        ${vencHTML()}
        ${metasHTML(sal)}
      </div>

      ${pref('finVerBalanco', true) ? fluxoHTML() : ''}
    </div>`;
  }

  // ---------- Metas: quanto falta para uma conta chegar ao valor escolhido ----------
  // Computador: as duas colunas do Resumo terminam na mesma altura, sem trocar nada de lugar
  // (Contas fica sempre na esquerda e Metas sempre na direita). O último bloco da coluna mais curta
  // estica o que faltar; no celular a ordem é fixa (CSS).
  const LARGO = window.matchMedia('(min-width: 900px)');
  function arrumar(raiz = document) {
    const g = raiz.querySelector('.fin-r');
    if (!g) return;
    const [esq, dir] = g.querySelectorAll(':scope > .fin-col');
    if (!esq || !dir) return;
    g.classList.remove('fin-eq');
    g.querySelectorAll('.fin-estica').forEach((x) => x.classList.remove('fin-estica', 'fin-folga'));
    if (!LARGO.matches) return;
    const falta = esq.offsetHeight - dir.offsetHeight;
    const alvo = (falta > 0 ? dir : esq).lastElementChild;
    if (!alvo || Math.abs(falta) < 1) return;
    alvo.classList.add('fin-estica');
    // Quando falta muito (160 px ou mais), o bloco esticado ganha o desenho alto (fin-folga), para não ficar um vazio dentro dele.
    if (Math.abs(falta) >= 160) alvo.classList.add('fin-folga');
    g.classList.add('fin-eq');
  }
  LARGO.addEventListener('change', () => arrumar());

  // A meta fica na própria conta (campos meta e metaAte); o progresso é o saldo de hoje dela, sem lançar nada a mais.
  function metasHTML(sal) {
    const lista = F().contas.filter((c) => c.meta && !c.arquivada);
    const mesHoje = U.todayStr().slice(0, 7);
    const linha = (c) => {
      const d = (v) => din(v, c.moeda);
      const tem = sal[c.id] || 0;
      const falta = r2(c.meta - tem);
      const pct = Math.max(0, Math.min(100, Math.floor((tem * 100) / c.meta)));
      let nota;
      if (falta <= 0.004) nota = '<span class="pos">Meta batida.</span>';
      else if (!c.metaAte) nota = `Faltam ${d(falta)}.`;
      else if (c.metaAte < mesHoje) nota = `Faltam ${d(falta)}. O prazo era ${esc(mesCurto(c.metaAte))}.`;
      else {
        // Meses que restam, contando o atual.
        const n = (Number(c.metaAte.slice(0, 4)) - Number(mesHoje.slice(0, 4))) * 12 + Number(c.metaAte.slice(5)) - Number(mesHoje.slice(5)) + 1;
        nota = `Faltam ${d(falta)}: ${d(r2(falta / n))} por mês até ${esc(mesCurto(c.metaAte))}.`;
      }
      return `<li><button type="button" class="fin-meta" data-action="fin-edit-conta" data-id="${esc(c.id)}" style="--c:${c.cor || '#64748b'}" title="Editar a conta e a meta">
        <span class="fin-meta-top">${selo(c, 'sm')}<span class="grow">${esc(c.nome)}</span><strong>${pct}%</strong></span>
        <span class="bar" role="img" aria-label="${pct}% da meta"><span style="width:${pct}%"></span></span>
        <small class="muted">${d(tem)} de ${d(c.meta)}</small>
        <small class="muted">${nota}</small></button></li>`;
    };
    return `<section class="card fin-metas">
      <header class="fin-sec-head"><h2 class="card-title">${icon('alvo')}Metas</h2>
        <button type="button" class="icon-btn sm" data-action="fin-meta-nova" aria-label="Nova meta" title="Nova meta">${icon('plus')}</button></header>
      ${
        lista.length
          ? `<ul>${lista.map(linha).join('')}</ul>`
          : `<div class="fin-metas-vazio"><span class="fin-metas-ico">${icon('porco')}</span>
          <p><strong>Nenhuma meta ainda</strong><span class="muted sm">Escolha uma conta e diga quanto quer juntar: reserva, viagem, uma compra grande.</span></p>
          <button type="button" class="btn primary sm" data-action="fin-meta-nova">${icon('plus')}Criar meta</button></div>`
      }
    </section>`;
  }
  // Nova meta: escolhe em qual conta o dinheiro vai ser juntado (a meta fica na conta).
  function openMetaNova() {
    const cs = F().contas.filter((c) => !c.arquivada);
    openModal(`<div class="modal-body fin-form">
      ${modalHead('Meta em qual conta?')}
      <p class="muted sm">A meta acompanha o saldo da conta escolhida. Pode ser uma conta só para isso, como uma reserva.</p>
      <ul class="fin-contas fin-meta-pick">${cs
        .map(
          (c) => `<li><button type="button" data-action="fin-meta-conta" data-id="${esc(c.id)}">${selo(c, 'sm')}<span class="grow">${esc(c.nome)}</span>
          <small class="muted">${c.meta ? 'já tem meta' : ''}</small></button></li>`,
        )
        .join('')}</ul>
      <div class="btn-row"><button type="button" class="btn ghost" data-action="fin-new-conta">${icon('plus')}Nova conta para a meta</button></div>
    </div>`);
  }

  // ---------- Vencimentos: o que está atrasado e o que vence nos próximos dias ----------
  // Só no mês atual. Lançamento de conta ainda não pago/recebido (a fatura de cartão aparece no próprio cartão).
  // Na tela: os atrasados mais recentes (até VENC_ATRAS) e os próximos (até VENC_MAX); o resto fica no Extrato.
  const VENC_DIAS = 7;
  const VENC_MAX = 8;
  const VENC_ATRAS = 4;
  function vencHTML() {
    const hoje = U.todayStr();
    if (S.finMes !== hoje.slice(0, 7)) return '';
    const ate = U.addDays(hoje, VENC_DIAS);
    const itens = [];
    for (const t of F().tx) {
      if (t.realizado || t.cartaoId || !t.contaId || !t.data || t.data > ate || ehSaldoIni(t)) continue;
      itens.push({ data: t.data, valor: sinal(t) * vr(t), html: txRow(t) });
    }
    if (!itens.length) return '';
    itens.sort((a, b) => a.data.localeCompare(b.data));
    const total = (l) => r2(l.reduce((s, x) => s + x.valor, 0));
    const atras = itens.filter((x) => x.data < hoje);
    const visAtras = atras.slice(-VENC_ATRAS);
    const vis = itens.filter((x) => x.data >= hoje).slice(0, VENC_MAX);
    const resto = itens.length - visAtras.length - vis.length;
    const bloco = (rot, l, cls = '', todos = l) =>
      l.length ? `<li class="tx-dia${cls}"><span>${rot}</span><span>${comSinal(total(todos))}</span></li>${l.map((x) => x.html).join('')}` : '';
    return `<section class="card fin-venc">
      <header class="fin-sec-head"><h2 class="card-title">${icon('sino')}Vencimentos</h2><span class="muted sm">até ${diaMes(ate)}</span></header>
      <ul class="tx-list">
        ${bloco('Atrasados', visAtras, ' atras', atras)}
        ${bloco('Hoje', vis.filter((x) => x.data === hoje))}
        ${bloco(`Próximos ${VENC_DIAS} dias`, vis.filter((x) => x.data > hoje))}
      </ul>
      ${resto > 0 ? `<p class="muted sm fin-venc-mais">E mais ${resto} no Extrato.</p>` : ''}
    </section>`;
  }

  // ---------- Ganhos e gastos do mês (pizzas) ----------
  // Ganhos: por cliente (sem cliente, pela descrição), em tons de verde e azul.
  // Gastos: por descrição (categoria), em tons de vermelho, laranja e amarelo.
  // 8 cores fixas por pizza (validadas para daltonismo); da 9ª em diante, tons calculados na mesma família.
  // Passar o mouse (ou o dedo) numa fatia ou num nome apaga as outras e mostra o valor no meio da pizza.
  // Clicar abre uma janela com os lançamentos daquele cliente ou descrição no mês (data e valor).
  const chavePizza = (tipo, t) => (tipo === 'ganhos' && t.clienteId && cliById(t.clienteId) ? `cli:${t.clienteId}` : `cat:${chaveTx.cat(t)}`);
  function nomePizza(tipo, k) {
    if (k.startsWith('cli:')) return cliById(k.slice(4))?.nome || 'Sem cliente';
    const c = k.slice(4);
    return (c !== '-' && catFin(c)?.nome) || (tipo === 'ganhos' ? 'Sem cliente' : 'Sem descrição');
  }
  const txDaPizza = (tipo, ym) =>
    doMes(ym).filter((t) => (t.contaId || t.cartaoId) && !ehSaldoIni(t) && t.tipo === (tipo === 'ganhos' ? 'entrada' : 'saida'));
  const PIZZA = {
    ganhos: { tit: 'Ganhos do mês', aria: 'Ganhos do mês por cliente', vazio: 'Nenhum ganho neste mês.', falta: 'a receber', hue: [125, 235], v: 'gg' },
    gastos: { tit: 'Gastos do mês', aria: 'Gastos do mês por descrição', vazio: 'Nenhum gasto neste mês.', falta: 'a pagar', hue: [0, 48], v: 'gs' },
  };
  // Limite por descrição: barra com o quanto do limite do mês já foi usado (verde, amarela perto do fim, vermelha se passou).
  const limHTML = (g) => {
    if (!g.lim) return '';
    const over = g.valor > g.lim + 0.004;
    const pct = Math.min(100, Math.round((g.valor * 100) / g.lim));
    return `<span class="fin-g-lim${over ? ' over' : pct >= 90 ? ' perto' : ''}"><span class="fin-g-bar"><i style="width:${pct}%"></i></span>
      <small>${over ? `passou ${brl(r2(g.valor - g.lim))} do limite de ${brl(g.lim)}` : `restam ${brl(r2(g.lim - g.valor))} do limite de ${brl(g.lim)}`}</small></span>`;
  };
  // Texto do aviso quando um gasto novo leva a descrição para perto (90%) ou além do limite do mês.
  function avisoLimite(catId, ym) {
    const c = catId && catFin(catId);
    if (!c?.limite) return '';
    const gasto = soma(doMes(ym).filter((t) => t.tipo === 'saida' && t.catId === catId && (t.contaId || t.cartaoId)));
    if (gasto > c.limite + 0.004) return `${c.nome} passou do limite de ${mesCurto(ym)}: ${brlReal(gasto)} de ${brlReal(c.limite)}.`;
    if (gasto >= c.limite * 0.9) return `${c.nome} já usou ${Math.round((gasto * 100) / c.limite)}% do limite de ${mesCurto(ym)}.`;
    return '';
  }
  function pizzaHTML(tipo, lista) {
    const P = PIZZA[tipo];
    const verFalta = pref('finVerFalta', false);
    if (!lista.length) return `<div class="fin-ganhos fin-${tipo}"><p class="muted sm">${P.vazio}</p></div>`;
    const por = new Map();
    for (const t of lista) {
      const k = chavePizza(tipo, t);
      const g = por.get(k) || { k, nome: nomePizza(tipo, k), valor: 0, falta: 0 };
      g.valor = r2(g.valor + vr(t));
      if (!t.realizado) g.falta = r2(g.falta + vr(t));
      por.set(k, g);
    }
    const grupos = [...por.values()].sort((a, b) => b.valor - a.valor);
    if (tipo === 'gastos') for (const g of grupos) g.lim = (g.k.startsWith('cat:') && catFin(g.k.slice(4))?.limite) || 0;
    const [h0, h1] = P.hue;
    const cor = (i) => (i < 8 ? `var(--${P.v}${i + 1})` : `hsl(${Math.round(h0 + ((i * 37) % (h1 - h0)))} 70% ${i % 2 ? 40 : 55}%)`);
    const total = soma(grupos);
    const falta = r2(grupos.reduce((s, g) => s + g.falta, 0));
    const R = 48;
    const C = 2 * Math.PI * R;
    const gap = grupos.length > 1 ? 2 : 0;
    const centro = (v) => (v >= 10000 ? `R$ ${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : brlCurto(v));
    let ini = 0;
    const arcos = grupos.map((g, i) => {
      const len = total ? (g.valor / total) * C : 0;
      const a = `<circle class="fin-g-fatia" data-g="${i}" data-action="fin-pizza-ver" data-tipo="${tipo}" data-k="${esc(g.k)}" data-v="${esc(centro(g.valor))}" data-p="${pctDe(g.valor, total)}" r="${R}" cx="60" cy="60" stroke="${cor(i)}" stroke-dasharray="${Math.max(0, len - gap).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-ini).toFixed(2)}"><title>${esc(g.nome)}: ${brl(g.valor)} (${pctDe(g.valor, total)})</title></circle>`;
      ini += len;
      return a;
    });
    return `<div class="fin-ganhos fin-${tipo}">
      <div class="fin-ganhos-corpo" data-pizza>
        <svg class="fin-pizza" viewBox="0 0 120 120" role="img" aria-label="${P.aria}">
          <g transform="rotate(-90 60 60)">${arcos.join('')}</g>
          <text x="60" y="57" class="fin-pizza-v" data-total="${esc(centro(total))}">${esc(centro(total))}</text>
          <text x="60" y="73" class="fin-pizza-l" data-total="no mês">no mês</text>
        </svg>
        <ul class="fin-ganhos-lista">${grupos
          .map(
            (g, i) => `<li data-g="${i}" data-action="fin-pizza-ver" data-tipo="${tipo}" data-k="${esc(g.k)}" title="Ver os lançamentos do mês"><span class="fin-g-cor" style="background:${cor(i)}"></span>
            <button type="button" class="fin-g-nome">${esc(g.nome)}${verFalta && g.falta ? ` <small class="muted">${g.falta === g.valor ? P.falta : `${brl(g.falta)} ${P.falta}`}</small>` : ''}</button>
            <strong>${brl(g.valor)}</strong><small class="muted fin-g-pct">${pctDe(g.valor, total)}</small>${limHTML(g)}</li>`,
          )
          .join('')}</ul>
      </div>
      ${verFalta && falta ? `<p class="muted sm">Inclui ${brl(falta)} ainda ${P.falta}.</p>` : ''}
    </div>`;
  }
  // Janela com os lançamentos de um cliente (ganhos) ou de uma descrição (gastos) no mês aberto, por dia.
  function openPizza(tipo, k) {
    const ym = S.finMes;
    const doTipo = txDaPizza(tipo, ym);
    const ts = doTipo.filter((t) => chavePizza(tipo, t) === k).sort(ordemTx);
    if (!ts.length) return closeModal();
    const ent = tipo === 'ganhos';
    const tot = soma(ts);
    const real = soma(ts.filter((t) => t.realizado));
    const grupos = new Map();
    for (const t of ts) grupos.set(t.data, [...(grupos.get(t.data) || []), t]);
    const blocos = [...grupos].map(
      ([d, arr]) => `<li class="tx-dia"><span>${esc(U.fmtDiaCurto(d))}</span><span>${brl(soma(arr))}</span></li>${arr.map((t) => txRow(t, { data: false })).join('')}`,
    );
    openModal(`<div class="modal-body fin-form fin-pizza-pop" data-pizza-pop="${tipo}" data-k="${esc(k)}">
      ${modalHead(esc(nomePizza(tipo, k)))}
      <p class="muted sm fin-pop-sub">${esc(U.fmtMes(ym))} · ${ent ? 'Ganhos' : 'Gastos'} · ${k.startsWith('cli:') ? 'cliente' : 'descrição'}</p>
      <div class="fin-total"><div><span class="muted sm">${ts.length} ${ent ? 'entrada' : 'saída'}${ts.length === 1 ? '' : 's'} · ${pctDe(tot, soma(doTipo))} do mês</span>
        <strong class="${ent ? 'pos' : 'neg'}">${brl(tot)}</strong>
        ${Math.abs(tot - real) > 0.004 ? `<small class="muted">${ent ? 'recebido' : 'pago'} ${brl(real)} · ${PIZZA[tipo].falta} ${brl(tot - real)}</small>` : ''}</div></div>
      <ul class="tx-list card">${blocos.join('')}</ul>
    </div>`);
  }
  const pctDe = (v, total) => `${total ? Math.round((v * 100) / total) : 0}%`;
  // Destaque da fatia: as outras apagam e o meio mostra o valor e a porcentagem dela.
  function destacaPizza(corpo, i) {
    corpo.querySelectorAll('.fin-g-fatia').forEach((f) => f.classList.toggle('apaga', i != null && f.dataset.g !== i));
    corpo.querySelectorAll('.fin-ganhos-lista li').forEach((li) => li.classList.toggle('on', i != null && li.dataset.g === i));
    const f = i != null && corpo.querySelector(`.fin-g-fatia[data-g="${i}"]`);
    const [v, l] = corpo.querySelectorAll('.fin-pizza text');
    v.textContent = f ? f.dataset.v : v.dataset.total;
    l.textContent = f ? `${f.dataset.p} do mês` : l.dataset.total;
  }
  for (const ev of ['pointerover', 'pointerdown']) {
    document.addEventListener(ev, (e) => {
      const corpo = e.target.closest?.('[data-pizza]');
      document.querySelectorAll('[data-pizza]').forEach((c) => c !== corpo && destacaPizza(c, null));
      if (!corpo) return;
      const alvo = e.target.closest('[data-g]');
      destacaPizza(corpo, alvo ? alvo.dataset.g : null);
    });
  }
  document.addEventListener('pointerout', (e) => {
    const corpo = e.target.closest?.('[data-pizza]');
    if (corpo && e.pointerType === 'mouse' && !corpo.contains(e.relatedTarget)) destacaPizza(corpo, null);
  });

  // ---------- Dinheiro emprestado ----------
  // Sai da conta quando você empresta e volta quando abate. Não conta como saída nem como entrada.
  const recebido = (e) => r2((e.abat || []).reduce((s, a) => s + a.valor, 0));
  const falta = (e) => Math.max(0, r2(e.valor - recebido(e)));
  function openEmps(soQuitados = false) {
    const ativos = F().emp.filter((e) => falta(e) > 0.004);
    const quitados = F().emp.filter((e) => falta(e) <= 0.004).sort((a, b) => (b.data || '').localeCompare(a.data || ''));
    // Data com o ano quando não é deste ano; valores sem quebrar no meio ("R$" de um lado e o número do outro).
    const quando = (d) => (d ? (anoDe(d) === U.todayStr().slice(0, 4) ? diaMes(d) : `${diaMes(d)}/${anoDe(d)}`) : '—');
    const v = (x) => `<span class="nw">${brl(x)}</span>`;
    const linha = (e) => {
      const pago = falta(e) <= 0.004;
      const ultimo = (e.abat || []).map((a) => a.data).filter(Boolean).sort().pop();
      const det = pago
        ? `emprestou ${v(e.valor)} em ${quando(e.data)}${ultimo ? ` · quitou em ${quando(ultimo)}` : ''}`
        : `${quando(e.data)} · emprestou ${v(e.valor)}${recebido(e) ? ` · recebeu ${v(recebido(e))}` : ''}`;
      return `<li class="fin-emp${pago ? ' pago' : ''}">
      <button type="button" class="grow" data-action="fin-emp-edit" data-id="${e.id}">
        <span class="fin-emp-nome">${esc(e.nome)}</span>
        <small class="muted">${esc(contaById(e.contaId)?.nome || 'Sem conta')} · ${det}</small>
      </button>
      ${pago ? `<span class="fin-emp-ok">${icon('check')}Quitado</span>` : `<strong>${brl(falta(e))}</strong>
      <button type="button" class="btn soft sm" data-action="fin-abater" data-id="${e.id}">Abater</button>`}
    </li>`;
    };
    if (soQuitados) {
      return openModal(`<div class="modal-body fin-form">
      ${modalHead(`Quitados (${quitados.length})`)}
      <p class="hint">Quem já te pagou tudo. Toque no nome para ver os detalhes.</p>
      ${quitados.length ? `<ul class="fin-emps">${quitados.map(linha).join('')}</ul>` : '<p class="muted sm">Ninguém quitou ainda.</p>'}
    </div>`);
    }
    openModal(`<div class="modal-body fin-form">
      ${modalHead('Dinheiro emprestado')}
      <p class="muted sm">A receber</p>
      <p class="fin-big sm">${brl(soma(ativos.map((e) => ({ valor: falta(e) }))))}</p>
      <div class="btn-row fin-fat-topo"><button type="button" class="btn primary sm" data-action="fin-emp-novo">${icon('plus')}Emprestar dinheiro</button></div>
      <p class="hint">Sai da conta, mas não conta como saída. Quando a pessoa pagar, toque em Abater: volta para a conta sem contar como entrada.</p>
      ${ativos.length ? `<ul class="fin-emps">${ativos.map(linha).join('')}</ul>` : '<p class="muted sm">Nada emprestado agora.</p>'}
      ${quitados.length ? `<details class="fin-fim"><summary>Quitados (${quitados.length})</summary><ul class="fin-emps">${quitados.map(linha).join('')}</ul></details>` : ''}
    </div>`);
  }
  function contaOptions(sel) {
    const contas = F().contas.filter((c) => !c.arquivada || c.id === sel);
    // Sem conta (ou a conta não existe mais): pede para escolher, em vez de cair na primeira sem avisar.
    return `${contas.some((c) => c.id === sel) ? '' : '<option value="">Escolha…</option>'}${contas.map((c) => opt(c.id, c.nome, sel)).join('')}`;
  }
  function openEmp(e) {
    const editing = !!e.id;
    const abat = e.abat || [];
    openModal(`<form class="modal-body fin-form" data-form="fin-emp" data-id="${e.id || ''}">
      ${modalHead(editing ? 'Editar empréstimo' : 'Emprestar dinheiro')}
      <label class="field"><span>Para quem</span><input name="nome" required maxlength="80" autocomplete="off" value="${esc(e.nome || '')}" placeholder="Ex.: Nenêzinha" autofocus></label>
      <div class="row2">
        <label class="field"><span>Valor emprestado</span><div class="fin-valor-in"><input name="valor" required inputmode="decimal" autocomplete="off" value="${valorInput(e.valor)}" placeholder="0,00">${calcBtn}</div></label>
        <label class="field"><span>Saiu de</span><select name="contaId" required>${contaOptions(e.contaId || '')}</select></label>
      </div>
      <div class="row2">
        <label class="field"><span>Data</span><input type="date" name="data" value="${esc(e.data || U.todayStr())}"></label>
        <span></span>
      </div>
      <label class="field"><span>Observação <em>opcional</em></span><input name="obs" maxlength="300" autocomplete="off" value="${esc(e.obs || '')}"></label>
      ${
        abat.length
          ? `<p class="fin-grupo">Já recebido: ${brl(recebido(e))} · falta ${brl(falta(e))}</p>
        <ul class="fin-itens-lista">${abat
          .map(
            (a, i) => `<li><span>${diaMes(a.data)}</span><span class="grow muted sm">${esc(contaById(a.contaId)?.nome || '')}</span><strong>${brl(a.valor)}</strong>
          <button type="button" class="icon-btn sm" data-action="fin-abat-del" data-id="${e.id}" data-i="${i}" aria-label="Desfazer este abatimento">${icon('x')}</button></li>`,
          )
          .join('')}</ul>`
          : ''
      }
      ${modalFoot(editing ? 'fin-del' : '', e.id)}
    </form>`);
    if (editing) modalDel('emp');
  }
  function saveEmp(form) {
    const f = Object.fromEntries(new FormData(form));
    const valor = valorDe(f.valor);
    if (!f.nome.trim() || !(valor > 0)) return toast('Preencha para quem e o valor.');
    if (!f.contaId) return toast('Escolha de qual conta saiu o dinheiro.');
    const data = { nome: f.nome.trim(), valor, contaId: f.contaId, data: f.data || U.todayStr(), obs: f.obs?.trim() || null };
    if (!form.dataset.id) Object.assign(data, { abat: [], criadoEm: Date.now() });
    F().emp.sort((a, b) => (b.data || '').localeCompare(a.data || ''));
    salvaDoc('emp', form.dataset.id, data);
  }
  // Abater: abre com o que falta; mude o valor se recebeu só uma parte.
  function openAbater(e) {
    openModal(`<form class="modal-body fin-form" data-form="fin-abater" data-id="${e.id}">
      ${modalHead(`Abater · ${esc(e.nome)}`)}
      <p class="muted sm">Falta receber <strong>${brl(falta(e))}</strong> de ${brl(e.valor)}.</p>
      <div class="row2">
        <label class="field"><span>Valor recebido ${icon('edit')}</span><div class="fin-valor-in"><input name="valor" required inputmode="decimal" autocomplete="off" value="${valorInput(falta(e))}">${calcBtn}</div></label>
        <label class="field"><span>Entrou em</span><select name="contaId" required>${contaOptions(e.contaId || '')}</select></label>
      </div>
      <label class="field"><span>Data</span><input type="date" name="data" value="${U.todayStr()}"></label>
      <p class="hint">Volta para a conta sem contar como entrada.</p>
      <footer class="modal-actions"><span class="grow"></span>
        <button type="button" class="btn ghost" data-action="close-modal">Cancelar</button>
        <button type="submit" class="btn primary">Abater</button></footer>
    </form>`);
  }
  function saveAbater(form) {
    const e = F().emp.find((x) => x.id === form.dataset.id);
    if (!e) return closeModal();
    const f = Object.fromEntries(new FormData(form));
    const valor = valorDe(f.valor);
    if (!(valor > 0)) return toast('Digite o valor recebido.');
    if (valor > falta(e) + 0.004) return toast(`Falta só ${brlReal(falta(e))}.`);
    e.abat = [...(e.abat || []), { data: f.data || U.todayStr(), valor, contaId: f.contaId || e.contaId }];
    persist(db.update(COLS.emp, e.id, { abat: e.abat }));
    toast(falta(e) > 0.004 ? `Abatido ${brlReal(valor)}. Falta ${brlReal(falta(e))}.` : `${e.nome} quitou tudo.`);
    closeModal();
    render();
  }

  function openCatsMes() {
    const mes = doMes(S.finMes).filter((t) => t.contaId || t.cartaoId);
    const por = new Map();
    for (const t of mes) {
      const k = (t.catId && catFin(t.catId)?.nome) || 'Sem descrição';
      por.set(k, r2((por.get(k) || 0) + sinal(t) * vr(t)));
    }
    const linhas = [...por.entries()].sort((a, b) => b[1] - a[1]);
    const lista = (arr) => arr.map(([n, v]) => `<li><span>${esc(n)}</span><strong class="${v < 0 ? 'neg' : 'pos'}">${comSinal(v)}</strong></li>`).join('');
    const ganhos = linhas.filter(([, v]) => v > 0);
    const gastos = linhas.filter(([, v]) => v <= 0).reverse();
    openModal(`<div class="modal-body fin-form">
      ${modalHead(`Por categoria · ${esc(mesCurto(S.finMes))}`)}
      ${ganhos.length ? `<p class="fin-grupo pos">Ganhos</p><ul class="fin-cats-lista">${lista(ganhos)}</ul>` : ''}
      ${gastos.length ? `<p class="fin-grupo neg">Gastos</p><ul class="fin-cats-lista">${lista(gastos)}</ul>` : ''}
      ${linhas.length ? '' : '<p class="muted">Nada neste mês.</p>'}
    </div>`);
  }

  // Cartão no Resumo: só o essencial numa linha (selo, nome, valor da fatura e o check de pagar). Tocar abre o cartão.
  function cartaoLinha(k, ym, atrasada = false) {
    const fat = fatura(k, ym);
    const aberta = fat.filter((t) => !t.realizado);
    const u = usadoK(k);
    const pct = k.limite ? Math.min(100, Math.round((u * 100) / k.limite)) : 0;
    const venc = diaNoMes(ym, k.venc || 10);
    // Texto curto embaixo do nome; o mês só aparece quando a fatura não é a do mês aberto.
    const mes3 = MESES[Number(ym.slice(5, 7)) - 1];
    const Mes3 = mes3[0].toUpperCase() + mes3.slice(1);
    const estado = atrasada ? `venceu ${diaMes(venc)}` : !fat.length ? 'sem compras' : !aberta.length ? 'paga' : pref('finVerVenc', true) ? `vence ${diaMes(venc)}` : '';
    const sub = atrasada || ym !== S.finMes ? [Mes3, estado].filter(Boolean).join(' · ') : estado ? estado[0].toUpperCase() + estado.slice(1) : `Fatura de ${mes3}`;
    const mesTxt = esc(mesCurto(ym));
    const check = aberta.length
      ? `<button type="button" class="tx-check" data-action="fin-pagar" data-id="${esc(k.id)}" data-mes="${ym}" aria-label="Pagar a fatura de ${mesTxt}" title="Pagar a fatura">${icon('check')}</button>`
      : fat.length
        ? `<span class="tx-check on" role="img" aria-label="Fatura paga" title="Fatura paga">${icon('check')}</span>`
        : '';
    return `<li class="fin-kl${atrasada ? ' atras' : ''}">
      <button type="button" class="fin-kl-main" data-action="fin-fatura" data-id="${esc(k.id)}" data-mes="${ym}" title="Abrir ${esc(k.nome)}">
        ${selo(k)}
        <span class="fin-kl-t"><strong>${esc(k.nome)}</strong><small>${sub}</small></span>
        <span class="fin-kl-v">${dinK(k, somaK(k, atrasada ? aberta : fat))}</span>
      </button>
      ${check}
      ${
        !atrasada && pref('finVerLimite', false) && k.limite
          ? `<div class="fin-kl-lim"><span class="bar${u > k.limite ? ' over' : ''}" role="img" aria-label="${pct}% do limite usado"><span style="width:${pct}%"></span></span>
        <small class="muted">${dinK(k, u)} de ${dinK(k, k.limite)}</small></div>`
          : ''
      }
    </li>`;
  }
  function cartoesHTML() {
    if (!F().cartoes.length) return '';
    const mesHoje = U.todayStr().slice(0, 7);
    const linhas = [];
    for (const k of F().cartoes) {
      const ym = mesFatura(k);
      // No mês de hoje, fatura antiga que ficou sem pagar aparece junto do cartão, antes da atual.
      if (S.finMes === mesHoje) {
        const velhas = new Set();
        for (const t of doCartao(k.id)) {
          if (!t.realizado && t.tipo === 'saida' && /^\d{4}-\d{2}/.test(t.data || '') && t.data.slice(0, 7) < ym) velhas.add(t.data.slice(0, 7));
        }
        for (const v of [...velhas].sort()) linhas.push(cartaoLinha(k, v, true));
      }
      linhas.push(cartaoLinha(k, ym));
    }
    return `<section class="card fin-cartoes"><h2 class="card-title">${icon('cartao')}Cartões</h2><ul class="fin-kls">${linhas.join('')}</ul></section>`;
  }

  // Calendário semanal de gastos.
  function semanaHTML() {
    const hoje = U.todayStr();
    if (!S.finSemana) S.finSemana = segundaDe(S.finMes === hoje.slice(0, 7) ? hoje : `${S.finMes}-01`);
    const dias = Array.from({ length: 7 }, (_, i) => U.addDays(S.finSemana, i));
    const gastos = (d) => F().tx.filter((t) => t.data === d && t.tipo === 'saida');
    const totais = dias.map((d) => soma(gastos(d)));
    const max = Math.max(...totais, 1);
    const sel = S.finDia && dias.includes(S.finDia) ? S.finDia : null;
    const lista = sel ? F().tx.filter((t) => t.data === sel).sort(ordemTx) : [];
    return `<section class="card fin-semana">
      <header class="fin-sec-head">
        <h2 class="card-title">${icon('relatorios')}Gastos da semana</h2>
        <div class="fin-mes sm">
          <button type="button" class="icon-btn sm" data-action="fin-semana" data-n="-7" aria-label="Semana anterior">${icon('left')}</button>
          <span class="muted sm">${diaMes(dias[0])} a ${diaMes(dias[6])}</span>
          <button type="button" class="icon-btn sm" data-action="fin-semana" data-n="7" aria-label="Próxima semana">${icon('right')}</button>
        </div>
      </header>
      <div class="fin-week">
        ${dias
          .map(
            (d, i) => `<button type="button" class="fin-day${d === hoje ? ' today' : ''}${d === sel ? ' on' : ''}" data-action="fin-dia" data-date="${d}">
            <span class="fin-day-n">${U.DIAS_CURTO[U.weekdayOf(d)]} ${d.slice(8)}</span>
            <span class="fin-day-bar"><span style="height:${Math.round((totais[i] * 100) / max)}%"></span></span>
            <span class="fin-day-v">${totais[i] ? brlCurto(totais[i]) : '–'}</span></button>`,
          )
          .join('')}
      </div>
      <p class="muted sm">Total da semana: <strong>${brl(totais.reduce((s, v) => s + v, 0))}</strong>${sel ? '' : ' · toque num dia para ver os lançamentos'}</p>
      ${sel ? (lista.length ? `<ul class="tx-list">${lista.map((t) => txRow(t, { data: false })).join('')}</ul>` : '<p class="muted sm">Nada neste dia.</p>') : ''}
    </section>`;
  }

  // Balanço mensal: janeiro a dezembro do ano do mês aberto, com o saldo no fim de cada mês.
  function fluxoHTML() {
    const ano = S.finMes.slice(0, 4);
    const mm = S.finMes.slice(5);
    const meses = Array.from({ length: 12 }, (_, i) => `${ano}-${String(i + 1).padStart(2, '0')}`);
    const comConta = F().tx.filter((t) => t.contaId);
    const sal = saldos();
    const hojeTotal = emReais(sal);
    const hoje = U.todayStr();
    const mesHoje = hoje.slice(0, 7);
    // Saldo no fim do mês = saldo de hoje ± o que ainda vai acontecer (ou já aconteceu) até lá.
    const saldoFim = (ym) => {
      const fim = fimDoMes(ym);
      let v = hojeTotal;
      for (const t of comConta) {
        if (!t.realizado && t.data <= fim) v += sinal(t) * vr(t);
        if (t.realizado && t.data > fim && fim < hoje) v -= sinal(t) * vr(t);
      }
      // Meses que já passaram: desfaz também os empréstimos e abatimentos feitos depois do fim do mês.
      if (fim < hoje) {
        for (const e of F().emp) {
          if (e.contaId in sal && (e.data || '') > fim) v += e.valor * cambio(moedaConta(e.contaId));
          for (const a of e.abat || []) if (a.contaId in sal && (a.data || '') > fim) v -= a.valor * cambio(moedaConta(a.contaId));
        }
      }
      return r2(v);
    };
    const linhas = meses.map((ym) => {
      const ts = comConta.filter((t) => t.data.startsWith(ym) && !ehSaldoIni(t));
      const e = soma(ts.filter((t) => t.tipo === 'entrada'));
      const s = soma(ts.filter((t) => t.tipo === 'saida'));
      return { ym, e, s, r: r2(e - s), fim: saldoFim(ym) };
    });
    const max = Math.max(...linhas.map((l) => Math.max(l.e, l.s)), 1);
    // Na tabela, os meses do começo do ano sem nenhum movimento (antes de o app começar a ser usado) não aparecem.
    const prim = linhas.findIndex((l) => l.e || l.s);
    const sel = linhas.findIndex((l) => l.ym === S.finMes);
    const visiveis = prim > 0 ? linhas.slice(Math.min(prim, sel < 0 ? prim : sel)) : linhas;
    const totE = r2(linhas.reduce((s, l) => s + l.e, 0));
    const totS = r2(linhas.reduce((s, l) => s + l.s, 0));
    const totR = r2(totE - totS);
    // Números da tabela: sem "R$" (o rodapé avisa), para caberem no celular.
    const n0 = (v) => (S.finOculto ? '••••' : `${v < -0.5 ? '−' : ''}${Math.round(Math.abs(v)).toLocaleString('pt-BR')}`);
    const res0 = (v) => (S.finOculto ? '••••' : `${v > 0.5 ? '+' : ''}${n0(v)}`);
    // Na tabela, a saída leva o sinal de menos (e a entrada o de mais), para não confundir as colunas.
    const sai0 = (v) => (S.finOculto ? '••••' : v > 0.5 ? `−${n0(v)}` : v < -0.5 ? `+${n0(-v)}` : '0');
    const h = (v) => (v / max).toFixed(3);
    const cls = (l) => `${l.ym === S.finMes ? ' on' : ''}${l.ym > mesHoje ? ' futuro' : ''}`;
    const nome = (l) => MESES[Number(l.ym.slice(5)) - 1];
    const seta = (d, ic) => {
      const a = Number(ano) + d;
      return `<button type="button" class="icon-btn sm" data-action="fin-ir-mes" data-mes="${a}-${mm}" aria-label="Ver ${a}" title="Ver ${a}">${icon(ic)}</button>`;
    };
    return `<section class="card fin-fluxo">
      <header class="fin-sec-head"><h2 class="card-title">${icon('relatorios')}Balanço do ano</h2>
        <div class="bg-ano" role="group" aria-label="Ano do balanço">${seta(-1, 'left')}<strong>${ano}</strong>${seta(1, 'right')}</div></header>
      <div class="bg-kpis">
        <span class="in"><small><em>Entrou<i class="bg-na"> no ano</i></em></small><strong>${brlCurto(totE)}</strong></span>
        <span class="out"><small><em>Saiu<i class="bg-na"> no ano</i></em></small><strong>${brlCurto(totS)}</strong></span>
        <span class="${totR < 0 ? 'neg' : 'pos'}"><small><em>${totR < 0 ? 'Faltou' : 'Sobrou'}<i class="bg-na"> no ano</i></em></small><strong>${brlCurto(Math.abs(totR))}</strong></span>
      </div>
      <div class="bg" role="group" aria-label="Entradas e saídas de cada mês de ${ano}">
        ${linhas
          .map(
            (l) => `<button type="button" class="bg-col${cls(l)}" data-action="fin-ir-mes" data-mes="${l.ym}" title="${esc(`${U.fmtMes(l.ym)}: entrou ${brl(l.e)}, saiu ${brl(l.s)}`)}">
            <span class="bg-bars"><i class="in" style="--h:${h(l.e)}"></i><i class="out" style="--h:${h(l.s)}"></i></span>
            <span class="bg-mes">${nome(l)}</span></button>`,
          )
          .join('')}
      </div>
      <p class="bm-leg bg-leg"><i class="in"></i>Entradas<i class="out"></i>Saídas</p>
      <div class="bt" role="table" aria-label="Balanço de ${ano}, mês a mês">
        <div class="bt-row bt-head" role="row"><span>Mês</span><span class="bt-e">Entradas</span><span class="bt-s">Saídas</span><span class="bt-r">Resultado</span><span class="bt-f">Saldo<i class="bt-nf">&nbsp;no fim</i></span></div>
        ${visiveis
          .map(
            (l) => `<button type="button" role="row" class="bt-row${cls(l)}" data-action="fin-ir-mes" data-mes="${l.ym}" title="Abrir ${esc(U.fmtMes(l.ym))}">
            <span class="bt-mes">${nome(l)}</span><span class="bt-e">${res0(l.e)}</span><span class="bt-s">${sai0(l.s)}</span>
            <strong class="bt-r ${l.r < 0 ? 'neg' : 'pos'}">${res0(l.r)}</strong><strong class="bt-f${l.fim < 0 ? ' neg' : ''}">${n0(l.fim)}</strong></button>`,
          )
          .join('')}
        <div class="bt-row bt-tot" role="row"><span class="bt-mes">Ano</span><span class="bt-e">${res0(totE)}</span><span class="bt-s">${sai0(totS)}</span><strong class="bt-r ${totR < 0 ? 'neg' : 'pos'}">${res0(totR)}</strong><strong class="bt-f"></strong></div>
      </div>
      <p class="muted sm bm-nota">Valores em reais. <b>Resultado</b> é o que entrou menos o que saiu no mês. <b>Saldo no fim</b> é quanto havia (ou vai haver) nas contas no último dia do mês; os meses que ainda não chegaram contam o que já está lançado.</p>
    </section>`;
  }

  // ---------- Extrato: o que foi lançado, do último para o primeiro ----------
  // Serve para conferir com o app do banco/cartão o que já foi lançado e o que falta.

  function extratoHTML() {
    const f = S.finExt;
    // O histórico importado tem o mesmo "criadoEm" para tudo: vai num bloco só, no fim, por data.
    const lote = new Map();
    for (const t of F().tx) lote.set(t.criadoEm || 0, (lote.get(t.criadoEm || 0) || 0) + 1);
    const veioDoNotion = (t) => !t.mexidoEm && (!!t.importado || !t.criadoEm || lote.get(t.criadoEm) >= 20);
    const quandoLancou = (t) => t.mexidoEm || t.criadoEm || 0;
    const dataOrd = (t) => t.dataCompra || t.data || '';
    const hoje = U.todayStr();
    const ontem = U.addDays(hoje, -1);
    // Futuras: o que vence depois deste mês (histórico do Notion) e as parcelas 2, 3… do que foi lançado aqui.
    // Ficam fora da lista normal e aparecem só no botão "Futuras".
    const limite = fimDoMes(hoje.slice(0, 7));
    // Parcela 2, 3… só fica em "Futuras" enquanto vence depois deste mês; quando chega a vez, volta para a lista.
    const nivel = (t) => (!veioDoNotion(t) ? (t.parcela > 1 && (t.data || '') > limite ? 2 : 0) : (t.data || '') <= limite ? 1 : 2);
    const futuras = f.tipo === 'futuras';
    // Assinatura de fatura futura não aparece aqui: fica só na fatura e em Assinaturas.
    // Contas ou cartões (um de cada vez) e, se escolhido, qual.
    const daOnde = (t) =>
      !(t.assinaturaId && (t.data || '') > limite) &&
      (t.cartaoId ? 'k' : 'c') === f.fonte &&
      (!f.onde || f.onde === (t.cartaoId || t.contaId));
    const nFut = F().tx.filter((t) => nivel(t) === 2 && daOnde(t)).length;
    const ts = F()
      .tx.filter((t) => daOnde(t) && (futuras ? nivel(t) === 2 : nivel(t) !== 2 && (!f.tipo || t.tipo === f.tipo)))
      .sort((a, b) => {
        const na = nivel(a);
        const nb = nivel(b);
        if (na !== nb) return na - nb;
        if (!na && quandoLancou(b) !== quandoLancou(a)) return quandoLancou(b) - quandoLancou(a);
        const d = na === 2 ? (a.data || '').localeCompare(b.data || '') : dataOrd(b).localeCompare(dataOrd(a));
        return d || (a.nome || '').localeCompare(b.nome || '', 'pt-BR');
      });
    const grupoDe = (t) => {
      const n = nivel(t);
      if (n === 2) return `Vence em ${U.fmtMes(t.data.slice(0, 7))}`;
      if (n === 1) return 'Histórico do Notion (por data)';
      const d = U.ymd(new Date(quandoLancou(t)));
      return d === hoje ? 'Lançado hoje' : d === ontem ? 'Lançado ontem' : `Lançado ${U.fmtDiaCurto(d)}`;
    };
    const mostra = ts.slice(0, f.n);
    let atual = '';
    const linhas = [];
    for (const t of mostra) {
      const g = grupoDe(t);
      if (g !== atual) {
        atual = g;
        linhas.push(`<li class="tx-dia"><span>${esc(g)}</span><span></span></li>`);
      }
      linhas.push(txRow(t, { lancado: nivel(t) === 0 ? quandoLancou(t) : 0 }));
    }
    const chip = (v, l, cls = '') => `<button type="button" class="tab-chip${cls}${f.tipo === v ? ' on' : ''}" data-action="fin-ext" data-v="${v}">${l}</button>`;
    const novosHoje = ts.filter((t) => !veioDoNotion(t) && U.ymd(new Date(quandoLancou(t))) === hoje);
    return `<section class="card fin-filtros">
      <div class="fin-f-row fin-ext-f">
        <div class="tab-chips">${chip('', 'Tudo')}${chip('saida', 'Saídas')}${chip('entrada', 'Entradas')}${chip('futuras', `Futuras${nFut ? ` (${nFut})` : ''}`, ' fut')}</div>
        <label class="field"><span>Ver</span><select data-fin-ext="fonte">${opt('c', 'Contas', f.fonte)}${opt('k', 'Cartões', f.fonte)}</select></label>
        <label class="field"><span>${f.fonte === 'k' ? 'Cartão' : 'Conta'}</span><select data-fin-ext="onde">${
          f.fonte === 'k'
            ? opt('', 'Todos', f.onde) + F().cartoes.map((k) => opt(k.id, k.nome, f.onde)).join('')
            : opt('', 'Todas', f.onde) + F().contas.map((c) => opt(c.id, c.nome, f.onde)).join('')
        }</select></label>
      </div>
      <p class="muted sm">${
        futuras
          ? 'Parcelas e contas que vencem nos próximos meses, da mais próxima à mais distante.'
          : `O último lançado fica em cima, para conferir com o app do banco ou do cartão.${
              novosHoje.length ? ` Hoje: <strong>${novosHoje.length}</strong> lançamento${novosHoje.length === 1 ? '' : 's'}.` : ''
            }`
      }</p>
    </section>
    ${ts.length ? `<ul class="tx-list card">${linhas.join('')}</ul>` : `<p class="muted fin-nada">${futuras ? 'Nada para os próximos meses.' : 'Nada lançado ainda.'}</p>`}
    ${ts.length > mostra.length ? `<div class="btn-row fin-mais"><button type="button" class="btn ghost" data-action="fin-ext-mais">Mostrar mais (${ts.length - mostra.length})</button></div>` : ''}`;
  }

  // ---------- Transferências do mês: de qual conta para qual, data e valor ----------

  function transfFiltradas() {
    const f = S.finF.transf;
    const q = norm(f.q || '');
    return F()
      .transf.filter((t) => {
        if (!t.data) return false;
        if (f.per === 'mes' && !t.data.startsWith(S.finMes)) return false;
        if (f.per === 'intervalo' && ((f.de && t.data < f.de) || (f.ate && t.data > f.ate))) return false;
        if (!passa(f, 'conta', t.deId, t.paraId)) return false;
        if (q && !norm(`${t.nome} ${t.obs || ''} ${contaById(t.deId)?.nome || ''} ${contaById(t.paraId)?.nome || ''}`).includes(q)) return false;
        return true;
      })
      .sort((a, b) => b.data.localeCompare(a.data) || (b.criadoEm || 0) - (a.criadoEm || 0));
  }

  function transfLista() {
    const ts = transfFiltradas();
    const f = S.finF.transf;
    const limpo = !f.q && !filtroAtivo(f, 'conta') && f.per === 'mes';
    const linhas = [];
    let dia = '';
    for (const t of ts.slice(0, 300)) {
      if (t.data !== dia) {
        dia = t.data;
        linhas.push(`<li class="tx-dia"><span>${esc(U.fmtDiaCurto(t.data))}</span><span></span></li>`);
      }
      linhas.push(`<li class="tx${t.realizado ? '' : ' prev'}">
        <span class="tx-check on" aria-hidden="true">${icon('transferir')}</span>
        <button type="button" class="tx-main" data-action="fin-edit-transf" data-id="${t.id}">
          <span class="tx-nome">${esc(t.nome)}${t.realizado ? '' : ' <small class="chip tx-prev">previsto</small>'}</span>
          <span class="tx-meta">${diaMes(t.data)} · ${esc(contaById(t.deId)?.nome || '?')} → ${esc(contaById(t.paraId)?.nome || '?')}</span>
        </button>
        <span class="tx-val">${din(t.valor, moedaConta(t.deId))}${t.valorPara ? `<small>→ ${din(t.valorPara, moedaConta(t.paraId))}</small>` : ''}</span></li>`);
    }
    return `<div class="fin-total">
        <div><span class="muted sm">${ts.length} transferência${ts.length === 1 ? '' : 's'}</span>
        <strong>${brl(r2(ts.reduce((s, t) => s + t.valor * cambio(moedaConta(t.deId)), 0)))}</strong></div>
        ${limpo ? '' : `<button type="button" class="btn ghost sm" data-action="fin-limpa" data-kind="transf">${icon('x')}Limpar filtros</button>`}
      </div>
      ${ts.length ? `<ul class="tx-list card">${linhas.join('')}</ul>${ts.length > 300 ? `<p class="muted sm">Mostrando 300 de ${ts.length}. Use os filtros para achar o resto.</p>` : ''}` : `<p class="muted fin-nada">${limpo ? 'Nenhuma transferência neste mês.' : 'Nada encontrado.'}</p>`}`;
  }

  // Mesmo filtro de Receitas e Despesas: busca, período e conta (de onde saiu ou para onde foi).
  function transfHTML() {
    const f = S.finF.transf;
    const opt = (v, l, sel) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`;
    return `<section class="card fin-filtros" data-fin-kind="transf">
      <div class="fin-f-row fin-f-top">
        <label class="field fin-busca">${icon('busca')}<input type="search" placeholder="Buscar nome ou conta" value="${esc(f.q)}" data-fin-f="q" autocomplete="off"></label>
        ${multiBtn('transf')}
      </div>
      <div class="fin-f-row fin-transf-f">
        <label class="field"><span>Período</span><select data-fin-f="per">
          ${opt('mes', U.fmtMes(S.finMes), f.per)}${opt('tudo', 'Todo o período', f.per)}${opt('intervalo', 'Escolher datas', f.per)}</select></label>
        ${
          f.per === 'intervalo'
            ? `<label class="field"><span>De</span><input type="date" value="${esc(f.de)}" data-fin-f="de"></label>
               <label class="field"><span>Até</span><input type="date" value="${esc(f.ate)}" data-fin-f="ate"></label>`
            : ''
        }
        ${campoFiltro('transf', 'conta')}
      </div>
    </section>
    <div data-fin-lista>${transfLista()}</div>`;
  }

  // ---------- Filtro com caixinhas ("Marcar vários") ----------
  // Ligado, cada filtro (descrição, cliente, conta ou cartão) vira uma lista de caixinhas.
  // sel[campo] = null quer dizer tudo marcado (sem filtro).
  const CAMPOS = { receitas: ['cat', 'cli'], despesas: ['cat', 'onde'], transf: ['conta'] };
  const ROTULO = { cat: ['Descrição', 'Todas'], cli: ['Cliente', 'Todos'], onde: ['Conta ou cartão', 'Todos'], conta: ['Conta', 'Todas'] };
  function opcoesFiltro(kind, campo) {
    const rec = kind === 'receitas';
    if (campo === 'cat') {
      const usadas = new Set(F().tx.filter((t) => t.tipo === (rec ? 'entrada' : 'saida')).map((t) => t.catId));
      return [['-', 'Sem descrição'], ...F().cats.filter((c) => usadas.has(c.id) || (!c.arquivada && (rec ? c.grupo === 'entrada' : c.grupo !== 'entrada'))).map((c) => [c.id, c.nome])];
    }
    if (campo === 'cli') {
      const clis = [...new Set(F().tx.filter((t) => t.tipo === 'entrada' && t.clienteId).map((t) => t.clienteId))]
        .map(cliById)
        .filter(Boolean)
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
      return [['-', 'Sem cliente'], ...clis.map((c) => [c.id, c.nome])];
    }
    if (campo === 'onde') return [...F().contas.map((c) => [`c:${c.id}`, c.nome]), ...F().cartoes.map((k) => [`k:${k.id}`, k.nome])];
    return F().contas.map((c) => [c.id, c.nome]);
  }
  const chaveTx = {
    cat: (t) => (t.catId && catFin(t.catId) ? t.catId : '-'),
    cli: (t) => t.clienteId || '-',
    onde: (t) => (t.cartaoId ? `k:${t.cartaoId}` : `c:${t.contaId}`),
  };
  const filtroAtivo = (f, campo) => (f.multi ? Array.isArray(f.sel?.[campo]) : !!f[campo]);
  function passa(f, campo, ...vals) {
    if (f.multi) {
      const s = f.sel?.[campo];
      return !s || vals.some((v) => s.includes(v));
    }
    return !f[campo] || vals.includes(f[campo]);
  }
  const multiBtn = (kind) => {
    const on = !!S.finF[kind].multi;
    return `<button type="button" class="btn ghost sm fin-multi-btn${on ? ' on' : ''}" data-action="fin-multi" data-kind="${kind}" aria-pressed="${on}" title="Filtrar por mais de um">${icon('check')}<span>Marcar vários</span></button>`;
  };
  function resumoMs(ops, s, todos) {
    if (!s) return todos;
    if (!s.length) return 'Nenhum';
    if (s.length === 1) return esc(ops.find((o) => o[0] === s[0])?.[1] || '1 marcado');
    return `${s.length} de ${ops.length}`;
  }
  function campoFiltro(kind, campo) {
    const f = S.finF[kind];
    const [rot, todos] = ROTULO[campo];
    const ops = opcoesFiltro(kind, campo);
    if (!f.multi) {
      const o = (v, l) => `<option value="${esc(v)}" ${v === f[campo] ? 'selected' : ''}>${esc(l)}</option>`;
      return `<label class="field"><span>${rot}</span><select data-fin-f="${campo}">${o('', todos)}${ops.map(([v, l]) => o(v, l)).join('')}</select></label>`;
    }
    return `<div class="field fin-ms-field"><span>${rot}</span>
      <button type="button" class="fin-ms-btn" data-action="fin-ms-abrir" data-kind="${kind}" data-campo="${campo}" aria-haspopup="dialog">${resumoMs(ops, f.sel?.[campo], todos)}</button></div>`;
  }
  // Janela do "Marcar vários": cada marca já filtra a lista de trás.
  function openMs(kind, campo) {
    const s = S.finF[kind].sel?.[campo];
    const ops = opcoesFiltro(kind, campo);
    const bt = (on, txt) => `<button type="button" class="btn ghost sm" data-action="fin-ms-todos" data-kind="${kind}" data-campo="${campo}" data-on="${on}">${txt}</button>`;
    openModal(`<div class="modal-body fin-form" data-fin-kind="${kind}">
      ${modalHead(ROTULO[campo][0])}
      <div class="fin-ms-janela" data-fin-ms="${campo}">
        ${ops.length > 8 ? `<label class="field fin-busca">${icon('busca')}<input type="search" placeholder="Buscar" data-fin-ms-busca autocomplete="off"></label>` : ''}
        <div class="fin-ms-acts">${bt(1, 'Marcar todos')}${bt(0, 'Desmarcar todos')}</div>
        <div class="fin-ms-ops">${ops.map(([v, l]) => `<label class="fin-ms-op"><input type="checkbox" data-fin-m="${campo}" value="${esc(v)}" ${!s || s.includes(v) ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>
      </div>
      <footer class="modal-actions"><span class="grow"></span><button type="button" class="btn primary" data-action="close-modal">Pronto</button></footer>
    </div>`);
  }
  // Liga/desliga: tudo que estava em "Todas" vem marcado; um só escolhido vem só ele marcado.
  function trocaMulti(kind) {
    const f = S.finF[kind];
    if (!f.multi) {
      f.sel = {};
      for (const c of CAMPOS[kind]) f.sel[c] = f[c] ? [f[c]] : null;
      f.multi = true;
    } else {
      for (const c of CAMPOS[kind]) {
        const sel = f.sel?.[c];
        f[c] = sel && sel.length === 1 ? sel[0] : '';
      }
      f.multi = false;
      f.sel = {};
    }
    render();
  }
  function atualizaLista(kind) {
    const lista = document.querySelector('[data-fin-lista]');
    if (lista) lista.innerHTML = kind === 'transf' ? transfLista() : listaHTML(kind);
  }
  function marcaMs(kind, campo) {
    const f = S.finF[kind];
    const box = document.querySelector(`[data-fin-kind="${kind}"] [data-fin-ms="${campo}"]`);
    if (!f || !box) return;
    const cks = [...box.querySelectorAll('[data-fin-m]')];
    const on = cks.filter((c) => c.checked).map((c) => c.value);
    f.sel = { ...f.sel, [campo]: on.length === cks.length ? null : on };
    const btn = document.querySelector(`[data-action="fin-ms-abrir"][data-kind="${kind}"][data-campo="${campo}"]`);
    if (btn) btn.innerHTML = resumoMs(opcoesFiltro(kind, campo), f.sel[campo], ROTULO[campo][1]);
    atualizaLista(kind);
  }

  // ---------- Receitas e despesas ----------

  function filtrados(kind) {
    const f = S.finF[kind];
    const tipo = kind === 'receitas' ? 'entrada' : 'saida';
    const q = norm(f.q || '');
    return F()
      .tx.filter((t) => {
        if (t.tipo !== tipo) return false;
        if (f.per === 'mes' && !t.data.startsWith(S.finMes)) return false;
        if (f.per === 'intervalo' && ((f.de && t.data < f.de) || (f.ate && t.data > f.ate))) return false;
        if (tipo === 'entrada' && !passa(f, 'cli', chaveTx.cli(t))) return false;
        if (!passa(f, 'cat', chaveTx.cat(t))) return false;
        if (tipo === 'saida' && !passa(f, 'onde', chaveTx.onde(t))) return false;
        if (q && !norm(`${t.nome} ${t.obs || ''} ${catFin(t.catId)?.nome || ''} ${cliNome(t.clienteId)}`).includes(q)) return false;
        return true;
      })
      .sort(ordemTx);
  }

  function listaPage(kind) {
    const f = S.finF[kind];
    const rec = kind === 'receitas';
    const opt = (v, l, sel) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`;
    return `<section class="card fin-filtros" data-fin-kind="${kind}">
      <div class="fin-f-row fin-f-top">
        <label class="field fin-busca">${icon('busca')}<input type="search" placeholder="${rec ? 'Buscar nome, descrição, cliente' : 'Buscar nome ou descrição'}" value="${esc(f.q)}" data-fin-f="q" autocomplete="off"></label>
        ${multiBtn(kind)}
      </div>
      <div class="fin-f-row">
        <label class="field"><span>Período</span><select data-fin-f="per">
          ${opt('mes', U.fmtMes(S.finMes), f.per)}${opt('tudo', 'Todo o período', f.per)}${opt('intervalo', 'Escolher datas', f.per)}</select></label>
        ${
          f.per === 'intervalo'
            ? `<label class="field"><span>De</span><input type="date" value="${esc(f.de)}" data-fin-f="de"></label>
               <label class="field"><span>Até</span><input type="date" value="${esc(f.ate)}" data-fin-f="ate"></label>`
            : ''
        }
        ${campoFiltro(kind, 'cat')}
        ${campoFiltro(kind, rec ? 'cli' : 'onde')}
      </div>
    </section>
    <div data-fin-lista>${listaHTML(kind)}</div>`;
  }

  function listaHTML(kind) {
    const ts = filtrados(kind);
    const rec = kind === 'receitas';
    const real = soma(ts.filter((t) => t.realizado));
    const tot = soma(ts);
    const f = S.finF[kind];
    const limpo = !f.q && !filtroAtivo(f, 'cat') && !filtroAtivo(f, 'cli') && !filtroAtivo(f, 'onde') && f.per === 'mes';
    // Agrupado por dia, como uma lista do Notion.
    const grupos = new Map();
    for (const t of ts) grupos.set(t.data, [...(grupos.get(t.data) || []), t]);
    const MAX = 300;
    let n = 0;
    const blocos = [];
    for (const [d, arr] of grupos) {
      if (n >= MAX) break;
      n += arr.length;
      blocos.push(`<li class="tx-dia"><span>${esc(U.fmtDiaCurto(d))}</span><span>${brl(soma(arr))}</span></li>${arr.map((t) => txRow(t, { data: false })).join('')}`);
    }
    return `<div class="fin-total">
        <div><span class="muted sm">${ts.length} ${rec ? 'entrada' : 'saída'}${ts.length === 1 ? '' : 's'}</span>
        <strong class="${rec ? 'pos' : 'neg'}">${brl(tot)}</strong>
        ${Math.abs(tot - real) > 0.004 ? `<small class="muted">${rec ? 'recebido' : 'pago'} ${brl(real)} · previsto ${brl(tot - real)}</small>` : ''}</div>
        ${limpo ? '' : `<div class="btn-row">${ts.length ? `<button type="button" class="btn ghost sm" data-action="fin-mover" data-kind="${kind}">${icon('categorias')}Mudar descrição</button>` : ''}<button type="button" class="btn ghost sm" data-action="fin-limpa" data-kind="${kind}">${icon('x')}Limpar filtros</button></div>`}
      </div>
      ${ts.length ? `<ul class="tx-list card">${blocos.join('')}</ul>${n < ts.length ? `<p class="muted sm">Mostrando ${n} de ${ts.length}. Use os filtros para achar o resto.</p>` : ''}` : `<p class="muted fin-nada">Nada encontrado.</p>`}`;
  }

  // ---------- Contas, cartões, clientes e descrições ----------

  function contasHTML() {
    const sal = saldos();
    const grupoNome = (g) => GRUPOS.find((x) => x[0] === g)?.[1] || 'Outro';
    // Esquerda: Contas, Clientes e Notion. Direita: Cartões e Descrições. No celular, um embaixo do outro.
    return `<div class="fin-grid">
      <div class="fin-col">
      <section class="card">
        <header class="fin-sec-head"><h2 class="card-title">${icon('banco')}Contas</h2>
          <button type="button" class="btn ghost sm" data-action="fin-new-conta">${icon('plus')}Conta</button></header>
        <ul class="fin-contas">${F()
          .contas.map(
            (c) => `<li><button type="button" data-action="fin-edit-conta" data-id="${c.id}">${selo(c)}
            <span class="grow">${esc(c.nome)}${c.arquivada ? ' <small class="muted">(arquivada)</small>' : ''}</span>
            ${c.meta ? `<small class="muted fin-lim-t">meta ${din(c.meta, c.moeda)}</small>` : ''}<strong class="${sal[c.id] < 0 ? 'neg' : ''}">${din(sal[c.id], c.moeda)}${c.moeda ? `<small>≈ ${brl(sal[c.id] * cambio(c.moeda))}</small>` : ''}</strong></button></li>`,
          )
          .join('')}</ul>
        ${moedasHTML()}
      </section>
      ${clientesHTML()}
      <section class="card">
        <h2 class="card-title">${icon('download')}Notion</h2>
        <p class="muted sm">Baixe os lançamentos novos em planilha (CSV) para juntar ao Notion com “Merge with CSV”.</p>
        <div class="btn-row">
          <button type="button" class="btn primary sm" data-action="fin-export">${icon('download')}Exportar para o Notion</button>
          <label class="btn ghost sm">${icon('plus')}Importar arquivo<input type="file" accept=".json,application/json" data-import-file hidden></label>
        </div>
      </section>
      </div>
      <div class="fin-col">
      <section class="card">
        <header class="fin-sec-head"><h2 class="card-title">${icon('cartao')}Cartões</h2>
          <button type="button" class="btn ghost sm" data-action="fin-new-cartao">${icon('plus')}Cartão</button></header>
        ${
          F().cartoes.length
            ? `<ul class="fin-contas fin-edit-l">${F()
                .cartoes.map(
                  (k) => `<li><button type="button" data-action="fin-edit-cartao" data-id="${esc(k.id)}" title="Editar o cartão (nome, limite, datas)">${selo(k, 'sm')}
              <span class="grow">${esc(k.nome)}</span>${icon('edit')}</button></li>`,
                )
                .join('')}</ul>
          <p class="muted sm">A fatura, os gastos e o pagamento ficam no Resumo: toque no cartão.</p>`
            : '<p class="muted sm">Nenhum cartão.</p>'
        }
      </section>
      <section class="card">
        <header class="fin-sec-head"><h2 class="card-title">${icon('categorias')}Descrições</h2>
          <button type="button" class="btn ghost sm" data-action="fin-new-cat">${icon('plus')}Descrição</button></header>
        ${descricoesHTML(grupoNome)}
      </section>
      </div>
    </div>`;
  }

  // Moedas: a cotação de cada uma (fica em Ajustes > Finanças) e o botão de converter. Sempre à vista.
  function moedasHTML() {
    return `<div class="fin-moedas">
      <ul>${MOEDAS.slice(1).map((m) => `<li><span class="fin-moeda-s">${esc(m[2])}</span><span class="grow">1 ${esc(m[1].toLowerCase())} vale</span><strong>${temCambio(m[0]) ? brlReal(cambio(m[0])) : 'sem cotação'}</strong></li>`).join('')}</ul>
      <div class="btn-row"><button type="button" class="btn primary sm" data-action="fin-converter">${icon('cambio')}Converter</button>
        <a href="#/ajustes" class="btn ghost sm" data-action="aj-aba" data-aba="fin">${icon('edit')}Cotação</a></div>
    </div>`;
  }
  // Grava a cotação no perfil (um campo só; o resto do perfil não muda).
  function gravaCambio(novo, extra = { finCambioEm: Date.now(), finCambioMao: true }) {
    const atual = S.profile.finCambio && typeof S.profile.finCambio === 'object' ? S.profile.finCambio : {};
    const fc = {};
    for (const m of MOEDAS.slice(1)) {
      const v = Number(novo[m[0]] ?? atual[m[0]]);
      if (v > 0 && v < 1e6) fc[m[0]] = Math.round(v * 10000) / 10000;
    }
    Object.assign(S.profile, { finCambio: fc }, extra);
    persist(db.setProfile({ finCambio: fc, ...extra }));
  }

  // Cotação automática (pedido do usuário em 03-12-2026): todo dia, a partir das 8h, busca a cotação do dia.
  // AwesomeAPI e, se falhar, Frankfurter (BCE). Só vai o nome das moedas: nenhum dado do usuário sai do app.
  // Ele pode mudar à mão em Ajustes > Finanças; no dia seguinte, às 8h, volta a cotação do dia.
  const COT_FONTES = [
    ['https://economia.awesomeapi.com.br/json/last/USD-BRL,EUR-BRL,GBP-BRL', (j, m) => Number(j?.[m + 'BRL']?.bid)],
    ['https://api.frankfurter.dev/v1/latest?base=BRL&symbols=USD,EUR,GBP', (j, m) => 1 / Number(j?.rates?.[m])],
  ];
  let cotBusca = null;
  let cotFalhou = 0;
  const cotAlvo = () => (new Date().getHours() >= 8 ? U.todayStr() : U.addDays(U.todayStr(), -1));
  async function buscaCotacao() {
    for (const [url, ler] of COT_FONTES) {
      try {
        const ac = new AbortController();
        const tm = setTimeout(() => ac.abort(), 8000);
        const r = await fetch(url, { signal: ac.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
        clearTimeout(tm);
        if (!r.ok) continue;
        const j = await r.json();
        const v = {};
        for (const m of MOEDAS.slice(1)) {
          const x = ler(j, m[0]);
          if (Number.isFinite(x) && x > 0 && x < 1e6) v[m[0]] = x;
        }
        if (Object.keys(v).length === MOEDAS.length - 1) return v;
      } catch {
        // tenta a próxima fonte
      }
    }
    return null;
  }
  // Chamada a cada minuto pelo app e ao abrir Finanças: só busca uma vez por dia (depois das 8h).
  function cotacaoDoDia(forcar = false) {
    if (cotBusca) return cotBusca;
    if (!S.profile || !navigator.onLine) return Promise.resolve(false);
    const alvo = cotAlvo();
    if (!forcar && (S.profile.finCambioAuto === false || (S.profile.finCambioDia || '') >= alvo || Date.now() - cotFalhou < 30 * 60_000)) return Promise.resolve(false);
    cotBusca = buscaCotacao().then((v) => {
      cotBusca = null;
      if (!v) {
        cotFalhou = Date.now();
        return false;
      }
      gravaCambio(v, { finCambioDia: alvo, finCambioEm: Date.now(), finCambioMao: false });
      // Redesenha a tela só se nada estiver aberto ou sendo digitado.
      if (!document.querySelector('#modal[open]') && !document.activeElement?.matches?.('input, select, textarea')) render();
      return true;
    });
    return cotBusca;
  }
  const cotQuando = () => {
    const em = Number(S.profile?.finCambioEm) || 0;
    if (!em) return 'Ainda sem cotação';
    const d = new Date(em);
    const z = (n) => String(n).padStart(2, '0');
    return `${S.profile.finCambioMao ? 'Mudada por você' : 'Atualizada'} em ${z(d.getDate())}/${z(d.getMonth() + 1)} às ${z(d.getHours())}:${z(d.getMinutes())}`;
  };
  // Ajustes > Finanças: a cotação de cada moeda (vale para todas as contas nessa moeda e para o saldo total).
  function cotacaoCard() {
    const p = S.profile || {};
    return `<section class="card set-fin set-cot">
      <h2 class="card-title">${icon('cambio')}Cotação das moedas</h2>
      <p class="hint">Quanto vale cada moeda em reais, para todas as contas.</p>
      <div class="cot-lista">${MOEDAS.slice(1)
        .map(
          (m) => `<label class="cot-l"><span class="fin-moeda-s">${esc(m[2])}</span><span class="grow">1 ${esc(m[1].toLowerCase())}</span>
          <span class="cot-in"><small>R$</small><input data-fin-cot="${m[0]}" inputmode="decimal" autocomplete="off" placeholder="0,00" maxlength="12" value="${temCambio(m[0]) ? esc(fmtCot(cambio(m[0]))) : ''}" aria-label="1 ${esc(m[1].toLowerCase())} em reais"></span></label>`,
        )
        .join('')}</div>
      <label class="switch-row"><input type="checkbox" data-fin-cot-auto ${p.finCambioAuto !== false ? 'checked' : ''}><span class="switch" aria-hidden="true"></span>
        <span>Atualizar sozinha<small class="muted">todo dia às 8h, pela cotação do dia</small></span></label>
      <div class="cot-pe"><small class="muted" data-cot-quando>${esc(cotQuando())}</small><button type="button" class="btn ghost sm" data-action="fin-cot-agora">Atualizar agora</button></div>
    </section>`;
  }
  // Descrições: ganhos em cima (verde), gastos embaixo (vermelho).
  function descricoesHTML(grupoNome) {
    const ganho = (c) => c.grupo === 'entrada' || c.grupo === 'aporte';
    const linha = (c) => `<li><button type="button" data-action="fin-edit-cat" data-id="${c.id}"><span class="grow">${esc(c.nome)}</span>
            ${c.limite && !ganho(c) ? `<small class="muted fin-lim-t">limite ${brl(c.limite)}</small>` : ''}<small class="chip">${grupoNome(c.grupo)}</small></button></li>`;
    const ordem = (a, b) => GRUPOS.findIndex((g) => g[0] === a.grupo) - GRUPOS.findIndex((g) => g[0] === b.grupo) || a.nome.localeCompare(b.nome, 'pt-BR');
    const ativas = F().cats.filter((c) => !c.arquivada);
    const ganhos = ativas.filter(ganho).sort(ordem);
    const gastos = ativas.filter((c) => !ganho(c)).sort(ordem);
    // Excluídas: o que já foi lançado continua com elas; dá para trazer de volta.
    const exc = F().cats.filter((c) => c.arquivada).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const excHTML = exc.length
      ? `<details class="fin-excluidas"><summary>Excluídas (${exc.length})</summary>
        <p class="muted sm">O que já foi lançado continua com elas. Daqui para frente não aparecem nas opções.</p>
        <ul class="fin-contas">${exc.map((c) => `<li><span class="grow">${esc(c.nome)}</span><button type="button" class="btn ghost sm" data-action="fin-restaura-cat" data-id="${c.id}">Restaurar</button></li>`).join('')}</ul></details>`
      : '';
    if (!ativas.length) return `<p class="muted sm">Nenhuma descrição.</p>${excHTML}`;
    return `${ganhos.length ? `<p class="fin-grupo pos">Ganhos</p><ul class="fin-contas fin-desc pos">${ganhos.map(linha).join('')}</ul>` : ''}
      ${gastos.length ? `<p class="fin-grupo neg">Gastos</p><ul class="fin-contas fin-desc neg">${gastos.map(linha).join('')}</ul>` : ''}${excHTML}`;
  }

  // Clientes: criar e editar daqui mesmo, com o que entrou de cada um no mês.
  function clientesHTML() {
    const rec = new Map();
    for (const t of doMes(S.finMes)) if (t.tipo === 'entrada' && t.clienteId) rec.set(t.clienteId, r2((rec.get(t.clienteId) || 0) + vr(t)));
    const nome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR');
    const ativos = S.clients.filter(isAtivo).sort((a, b) => (rec.get(b.id) || 0) - (rec.get(a.id) || 0) || nome(a, b));
    const fim = S.clients.filter((c) => !isAtivo(c)).sort(nome);
    const linha = (c) => `<li><button type="button" data-action="edit-client" data-id="${c.id}"><span class="grow">${esc(c.nome)}${
      c.soFinanceiro ? ' <small class="chip">Só financeiro</small>' : ''
    }</span>${rec.get(c.id) ? `<strong class="pos">${brl(rec.get(c.id))}</strong>` : '<small class="muted">—</small>'}</button></li>`;
    return `<section class="card">
        <header class="fin-sec-head"><h2 class="card-title">${icon('clientes')}Clientes</h2>
          <button type="button" class="btn ghost sm" data-action="new-client">${icon('plus')}Cliente</button></header>
        <p class="muted sm">Valor recebido em ${esc(mesCurto(S.finMes))}. Toque para editar.</p>
        ${ativos.length ? `<ul class="fin-contas">${ativos.map(linha).join('')}</ul>` : '<p class="muted sm">Nenhum cliente ativo.</p>'}
        ${fim.length ? `<details class="fin-fim"><summary>Finalizados (${fim.length})</summary><ul class="fin-contas">${fim.map(linha).join('')}</ul></details>` : ''}
      </section>`;
  }

  // ---------- Estimativa de gastos ----------

  function linhaEstim(e) {
    const k = ehAssin(e) && e.cartaoId && cartaoById(e.cartaoId);
    const extra = ehAssin(e) ? (k ? ` <small class="muted">${esc(k.nome)}</small>` : ' <small class="fin-sem-k">escolha o cartão</small>') : '';
    const fim = e.ultParcela ? ` <small class="muted">${ehAssin(e) ? 'última' : 'até'} ${esc(mesCurto(e.ultParcela))}</small>` : '';
    return `<li><button type="button" data-action="fin-edit-estim" data-id="${e.id}"><span class="fin-estim-dia">${Number(e.dia) ? `dia ${Number(e.dia)}` : '—'}</span>
      <span class="grow">${esc(e.motivo)}${extra}${fim}</span><strong>${brl(e.valor)}</strong></button></li>`;
  }
  // Assinaturas do cartão: só para saber o que cai todo mês. Não somam na estimativa.
  function assinaturasCard() {
    const ym = S.finMes;
    const lista = F().estim.filter((e) => ehAssin(e) && (!e.ultParcela || e.ultParcela >= ym));
    return `<section class="card">
        <header class="fin-sec-head"><h2 class="card-title">${icon('cartao')}Assinaturas</h2><strong>${brl(soma(lista))}</strong></header>
        <p class="muted sm">Cobradas todo mês no cartão e lançadas sozinhas na fatura. Só para você ver: não somam na estimativa, porque já estão dentro do gasto do cartão.</p>
        ${lista.length ? `<ul class="fin-contas">${lista.map(linhaEstim).join('')}</ul>` : '<p class="muted sm">Nenhuma assinatura.</p>'}
        <div class="btn-row"><button type="button" class="btn ghost sm" data-action="fin-new-assin">${icon('plus')}Assinatura</button></div>
      </section>`;
  }

  function estimHTML() {
    const ym = S.finMes;
    const contas = F().estim.filter((e) => !ehAssin(e) && (!e.ultParcela || e.ultParcela >= ym));
    const total = soma(contas);
    const real = soma(doMes(ym).filter((t) => t.tipo === 'saida' && (t.contaId || t.cartaoId)));
    const pct = total ? Math.round((real * 100) / total) : 0;
    return `<div class="fin-grid">
      <div class="fin-col">
      <section class="card fin-saldo">
        <p class="muted sm">Gasto estimado por mês</p>
        <p class="fin-big">${brl(total)}</p>
        <p class="muted sm">Saídas lançadas em ${esc(mesCurto(ym))}: <strong>${brl(real)}</strong> (${pct}% da estimativa)</p>
        <div class="bar${pct > 100 ? ' over' : ''}"><span style="width:${Math.min(pct, 100)}%"></span></div>
        <div class="btn-row"><button type="button" class="btn primary sm" data-action="fin-new-estim">${icon('plus')}Gasto estimado</button></div>
      </section>
      ${assinaturasCard()}
      </div>
      <section class="card">
        <header class="fin-sec-head"><h2 class="card-title">Contas do mês</h2><strong>${brl(total)}</strong></header>
        <p class="muted sm">É o que soma na estimativa. O gasto do cartão entra aqui como uma linha só.</p>
        ${contas.length ? `<ul class="fin-contas">${contas.map(linhaEstim).join('')}</ul>` : '<p class="muted sm">Nada aqui.</p>'}
      </section>
    </div>`;
  }

  // ---------- Valor da hora por cliente ----------
  // Receita do cliente no período ÷ horas do cronômetro nas tarefas dele no mesmo período.

  const PER_HORA = [
    ['mes', 'Mês', 1],
    ['3m', '3 meses', 3],
    ['12m', '12 meses', 12],
    ['ant', 'Mês passado', 1],
    ['pers', 'Personalizado', 1],
  ];
  const diaOk = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const MIN_HORAS = 0.25; // menos de 15 min não dá um valor confiável

  // Período da tela "Por hora": o mês da tela, ou os 3/12 meses até ele (o tempo só até hoje).
  function periodoHora() {
    const [per, , n] = PER_HORA.find((p) => p[0] === S.finHoraPer) || PER_HORA[0];
    let de = `${U.addMonths(S.finMes, 1 - n)}-01`;
    let ate = fimDoMes(S.finMes);
    let nomePer = n === 1 ? U.fmtMes(S.finMes) : `${mesCurto(de.slice(0, 7))} a ${mesCurto(S.finMes)}`;
    if (per === 'ant') {
      const m = U.addMonths(S.finMes, -1);
      de = `${m}-01`;
      ate = fimDoMes(m);
      nomePer = U.fmtMes(m);
    } else if (per === 'pers') {
      // Datas escolhidas (no máximo 2 anos de cada vez, para não pesar); sem datas válidas, vale o mês da tela.
      const d = S.finHoraDe;
      const a = S.finHoraAte;
      if (diaOk(d) && diaOk(a) && d <= a) {
        ate = a;
        de = d < U.addDays(a, -731) ? U.addDays(a, -731) : d;
      }
      S.finHoraDe = de;
      S.finHoraAte = ate;
      nomePer = `${diaMes(de)}/${anoDe(de)} a ${diaMes(ate)}/${anoDe(ate)}`;
    }
    const hoje = U.todayStr();
    const ateTempo = ate < hoje ? ate : hoje;
    return { per, n, de, ate, ateTempo, nomePer };
  }

  function horaHTML() {
    const { per, de, ate, ateTempo, nomePer } = periodoHora();
    const chips = `<div class="tab-chips fin-hora-chips">${PER_HORA.map(
      ([id, l]) => `<button type="button" class="tab-chip${id === per ? ' on' : ''}" data-action="fin-hora-per" data-per="${id}">${l}</button>`,
    ).join('')}</div>${
      per === 'pers'
        ? `<div class="fin-hora-datas"><label class="field"><span>De</span><input type="date" value="${esc(de)}" max="${esc(ate)}" data-fin-hora="de"></label>
        <label class="field"><span>Até</span><input type="date" value="${esc(ate)}" min="${esc(de)}" data-fin-hora="ate"></label></div>`
        : ''
    }`;

    // Tempo: só dá para somar até hoje (o futuro ainda não foi trabalhado).
    if (de <= ateTempo && !ensureRange(de, ateTempo)) {
      return `${chips}<div class="loading"><span></span><span></span><span></span></div>`;
    }
    const wid = workCatId();
    const linhas = new Map();
    const linha = (id) => {
      if (!linhas.has(id)) linhas.set(id, { id, seg: 0, comp: 0, rec: 0, aRec: 0 });
      return linhas.get(id);
    };
    // Tarefa conjunta (vários clientes rodando juntos): no total a hora conta uma vez só;
    // em cada cliente ela conta cheia, para saber quanto vale a hora dele.
    const PT = partilha();
    let segTrabalho = 0;
    let segComp = 0;
    for (let d = de; d <= ateTempo; d = U.addDays(d, 1)) {
      for (const t of visible(S.days[d] || [])) {
        const seg = elapsed(t);
        if (seg < 1 || !(t.clienteId || (wid && t.categoriaId === wid))) continue;
        const pt = PT.get(t);
        segTrabalho += Math.max(0, seg - (pt?.menos || 0));
        segComp += pt?.seg || 0;
        const x = linha(t.clienteId || '_sem');
        x.seg += seg;
        x.comp += pt?.seg || 0;
      }
    }
    for (const t of F().tx) {
      if (t.tipo !== 'entrada' || !t.clienteId || t.data < de || t.data > ate) continue;
      const x = linha(t.clienteId);
      if (t.realizado) x.rec += vr(t);
      else x.aRec += vr(t);
    }
    const lista = [...linhas.values()].map((x) => {
      const h = x.seg / 3600;
      const total = r2(x.rec + x.aRec);
      return { ...x, h, total, vh: h >= MIN_HORAS && x.id !== '_sem' ? total / h : null };
    });
    // A média só usa a receita de quem teve tempo marcado; o resto fica de fora e aparece no aviso.
    const recTotal = r2(lista.filter((x) => x.seg >= 60).reduce((s, x) => s + x.total, 0));
    const semTempo = r2(lista.filter((x) => x.seg < 60).reduce((s, x) => s + x.total, 0));
    const hTotal = segTrabalho / 3600;
    const media = hTotal >= MIN_HORAS ? recTotal / hTotal : null;
    const maxVh = Math.max(...lista.map((x) => x.vh || 0), 1);
    lista.sort((a, b) => (b.vh ?? -1) - (a.vh ?? -1) || b.total - a.total || b.seg - a.seg);
    const comHoras = lista.filter((x) => x.seg >= 60);
    const semHoras = lista.filter((x) => x.seg < 60 && x.total);

    const nomeCli = (id) => (id === '_sem' ? 'Sem cliente' : cliNome(id) || 'Cliente apagado');
    const row = (x) => {
      const sub = [
        x.seg >= 60 ? U.fmtDur(x.seg) : 'sem tempo marcado',
        x.total ? `${brl(x.total)}${x.aRec ? ` (${brl(x.aRec)} a receber)` : ''}` : x.id === '_sem' ? '' : 'nada recebido',
      ].filter(Boolean);
      const val = x.vh != null ? `${brlCurto(x.vh)}<small>/h</small>` : '—';
      const corpo = `<span class="fin-hora-top"><span class="grow">${esc(nomeCli(x.id))}</span><strong class="${x.vh === 0 ? 'neg' : ''}">${val}</strong></span>
        <span class="bar"><span style="width:${x.vh ? Math.max(2, Math.round((x.vh * 100) / maxVh)) : 0}%"></span></span>
        <span class="muted sm">${esc(sub.join(' · '))}</span>`;
      // Bolinha amarela com a correntinha: parte das horas foi em tarefa conjunta. Toque: com quem e quando.
      const dica = `${U.fmtDur(x.comp)} compartilhada · total ${U.fmtDur(x.seg)}`;
      const cj = x.comp >= 60
        ? `<button type="button" class="cj-bola" data-action="fin-hora-cj" data-cli="${esc(x.id)}" title="${esc(dica)}" aria-label="${esc(`${dica}. Ver as horas compartilhadas`)}">${icon('corrente')}</button>`
        : '';
      const el = x.id === '_sem'
        ? `<div class="fin-hora-row">${corpo}</div>`
        : `<button type="button" class="fin-hora-row" data-action="fin-hora-cli" data-cli="${esc(x.id)}" title="Ver as receitas deste cliente">${corpo}</button>`;
      return `<li${cj ? ' class="tem-cj"' : ''}>${el}${cj}</li>`;
    };

    return `${chips}
    <div class="fin-grid">
      <section class="card fin-saldo">
        <p class="muted sm">Sua hora em ${esc(nomePer)}</p>
        <p class="fin-big">${media != null ? `${brl(media)}<small class="muted">/h</small>` : '—'}</p>
        <p class="muted sm">${brl(recTotal)} de clientes em <strong>${U.fmtDur(segTrabalho)}</strong> de trabalho no cronômetro.${semTempo ? ` Fora da conta: ${brl(semTempo)} de clientes sem tempo marcado.` : ''}</p>
        ${segComp >= 60 ? `<p class="muted sm fin-cj-nota">${icon('corrente')}Tarefa conjunta: aqui a hora em que vários clientes rodaram juntos conta uma vez; em cada cliente abaixo ela conta cheia.</p>` : ''}
      </section>
      <section class="card">
        <h2 class="card-title">${icon('clientes')}Por cliente</h2>
        ${comHoras.length ? `<ul class="fin-hora">${comHoras.map(row).join('')}</ul>` : `<p class="muted sm">Nenhum tempo de trabalho no cronômetro neste período.</p>`}
        ${
          semHoras.length
            ? `<details class="fin-cats"><summary>Sem tempo marcado (${semHoras.length}) · ${brl(semTempo)}</summary><ul class="fin-hora">${semHoras.map(row).join('')}</ul></details>`
            : ''
        }
        <p class="muted sm">Conta as entradas do cliente com data no período (recebidas e a receber) divididas pelas horas do cronômetro nas tarefas dele. Quando o pagamento cai num mês e o trabalho foi em outro, o mês sozinho distorce: veja em 3 meses.</p>
      </section>
    </div>`;
  }

  // Horas de um cliente em tarefa conjunta no período da tela "Por hora": quando, quanto e com quem.
  function openCompart(cliId) {
    const { de, ateTempo, nomePer } = periodoHora();
    const PT = partilha();
    const hh = (ms) => {
      const d = new Date(ms);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };
    const nomeDe = (o) => cliNome(o.clienteId) || o.servico || o.titulo || '';
    const rows = [];
    let comp = 0;
    let total = 0;
    for (let d = de; d <= ateTempo; d = U.addDays(d, 1)) {
      for (const t of visible(S.days[d] || [])) {
        if (t.clienteId !== cliId) continue;
        total += elapsed(t);
        for (const tr of PT.get(t)?.trechos.values() || []) {
          rows.push({ t, ...tr });
          comp += tr.seg;
        }
      }
    }
    rows.sort((a, b) => b.i - a.i);
    openModal(`<div class="modal-body rel-dias cj-pop">
      ${modalHead(`${icon('corrente')}${esc(cliNome(cliId) || 'Cliente')}`)}
      <p class="muted sm">${esc(nomePer)} · <strong>${U.fmtDur(comp)}</strong> compartilhada de ${U.fmtDur(total)} no total (${U.fmtDur(Math.max(0, total - comp))} sozinho).</p>
      ${
        rows.length
          ? `<ul class="rd-lista">${rows
              .map(
                (r) => `<li><div class="rd-txt"><strong>${esc(U.fmtDiaCurto(r.t.data))} · ${hh(r.i)}–${hh(r.f)}</strong>
                <small class="muted">${esc([r.t.servico || r.t.titulo, `junto com ${[...r.com].map(nomeDe).filter(Boolean).join(', ') || 'outras'}`].filter(Boolean).join(' · '))}</small></div>
                <span class="rd-h">${U.fmtDur(r.seg)}</span></li>`,
              )
              .join('')}</ul>`
          : '<p class="muted">Nenhuma hora compartilhada neste período.</p>'
      }
      <p class="muted sm">Aqui no "Por hora" a hora do cliente conta cheia. No relatório e na sua hora geral ela entra dividida entre os que rodaram juntos.</p>
    </div>`);
  }

  // -------------------------------------------------------------------------
  // Formulários
  // -------------------------------------------------------------------------

  const opt = (v, l, sel) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`;
  const corField = (cor) =>
    `<fieldset class="field"><legend>Cor</legend><div class="swatches">${CORES.map(
      (p) => `<label class="sw" style="--c:${p}"><input type="radio" name="cor" value="${p}" ${p === cor ? 'checked' : ''} aria-label="${p}"><span></span></label>`,
    ).join('')}</div></fieldset>`;

  function faturaOptions(k, sel) {
    const base = U.todayStr().slice(0, 7);
    const meses = new Set(Array.from({ length: 16 }, (_, i) => U.addMonths(base, i - 3)));
    if (sel) meses.add(sel);
    return [...meses].sort().map((m) => opt(m, `${U.fmtMes(m)} (vence dia ${Number(diaNoMes(m, k?.venc || 10).slice(8))})`, sel)).join('');
  }

  function catOptions(sel, tipo) {
    const lista = F().cats.filter((c) => c.id === sel || (!c.arquivada && (tipo === 'entrada' ? c.grupo === 'entrada' || c.grupo === 'aporte' : c.grupo !== 'entrada')));
    return `<option value="">Sem descrição</option>${GRUPOS.map(([g, l]) => {
      const arr = lista.filter((c) => (c.grupo || 'variavel') === g);
      return arr.length ? `<optgroup label="${l}">${arr.map((c) => opt(c.id, c.arquivada ? `${c.nome} (excluída)` : c.nome, sel)).join('')}</optgroup>` : '';
    }).join('')}`;
  }

  function clienteOptions(sel) {
    const cs = [...S.clients].sort((a, b) => Number(!isAtivo(a)) - Number(!isAtivo(b)) || a.nome.localeCompare(b.nome, 'pt-BR'));
    return `<option value="">Nenhum</option>${cs.map((c) => opt(c.id, `${c.nome}${isAtivo(c) ? '' : ' (finalizado)'}`, sel)).join('')}`;
  }

  function ondeOptions(t, tipo) {
    const sel = t.cartaoId ? `k:${t.cartaoId}` : t.contaId ? `c:${t.contaId}` : '';
    const contas = F().contas.filter((c) => !c.arquivada || c.id === t.contaId);
    return `${sel ? '' : '<option value="">Escolha…</option>'}<optgroup label="Contas">${contas.map((c) => opt(`c:${c.id}`, c.nome, sel)).join('')}</optgroup>${
      F().cartoes.length ? `<optgroup label="Cartões" data-cartoes ${tipo === 'entrada' ? 'disabled' : ''}>${F().cartoes.map((k) => opt(`k:${k.id}`, k.nome, sel)).join('')}</optgroup>` : ''
    }`;
  }

  // Custo variável (ex.: Uber): vários gastos somados num lançamento só.
  const ehVariavel = (t) => catFin(t.catId)?.grupo === 'variavel';
  const itensDe = (t) => (t.itens?.length ? t.itens : [{ data: t.dataCompra || t.data, valor: t.valor, nota: '' }]);
  function itensHTML(t) {
    const itens = itensDe(t)
      .map((x, i) => ({ ...x, i }))
      .sort((a, b) => (b.data || '').localeCompare(a.data || ''));
    return `<p class="fin-itens-tit">Gastos dentro deste lançamento <small class="muted">(${itens.length} · ${brl(t.valor)})</small></p>
      <ul class="fin-itens-lista">${itens
        .map(
          (x) => `<li><span class="muted">${x.data ? diaMes(x.data) : '—'}</span><span class="grow">${esc(x.nota || '')}</span><strong>${brl(x.valor)}</strong>${
            itens.length > 1 ? `<button type="button" class="icon-btn sm" data-action="fin-item-del" data-i="${x.i}" aria-label="Tirar este gasto">${icon('x')}</button>` : ''
          }</li>`,
        )
        .join('')}</ul>
      <div class="fin-itens-add">
        <input type="date" name="itemData" value="${U.todayStr()}" aria-label="Data do gasto">
        <input name="itemValor" inputmode="decimal" autocomplete="off" placeholder="0,00" aria-label="Valor do gasto">
        <input name="itemNota" maxlength="80" autocomplete="off" placeholder="Nota (opcional)" aria-label="Nota do gasto">
        <button type="button" class="btn soft sm" data-action="fin-item-add">${icon('plus')}Adicionar custo</button>
      </div>`;
  }
  // Põe o gasto digitado no lançamento aberto e salva na hora. Devolve false se o valor for inválido.
  function addItem(form, avisa = true) {
    const t = F().tx.find((x) => x.id === form.dataset.id);
    const el = form.elements.itemValor;
    if (!t || !el) return false;
    const valor = valorDe(el.value);
    if (!(valor > 0)) {
      if (avisa) {
        el.focus();
        toast('Digite o valor do gasto, ex.: 23,90');
      }
      return false;
    }
    const itens = [...itensDe(t), { data: form.elements.itemData.value || U.todayStr(), valor, nota: form.elements.itemNota.value.trim() }];
    salvaItens(t, itens, form);
    toast(`Custo de ${brlReal(valor)} somado. Total: ${brlReal(t.valor)}.`);
    return true;
  }
  function salvaItens(t, itens, form) {
    t.itens = itens;
    t.valor = r2(itens.reduce((s, x) => s + x.valor, 0));
    t.mexidoEm = Date.now();
    persist(db.update(COLS.tx, t.id, { itens: t.itens, valor: t.valor, mexidoEm: t.mexidoEm }));
    if (form) {
      form.elements.valor.value = valorInput(t.valor);
      form.elements.valor.readOnly = true;
      const box = form.querySelector('[data-itens-box]');
      if (box) box.innerHTML = itensHTML(t);
    }
    render();
  }

  function openTx(t) {
    const editing = !!t.id;
    const tipo = t.tipo || 'saida';
    const k = t.cartaoId && cartaoById(t.cartaoId);
    const nomes = [...new Set(F().tx.filter((x) => x.tipo === tipo).sort(ordemTx).map((x) => x.nome.replace(/\s*\(\d+(\/\d+)?\)$/, '')))].slice(0, 150);
    const recentes = F().tx.filter((x) => x.tipo === tipo).sort(ordemTx).slice(0, 40);
    // Sugestão de "onde" e descrição: o último lançamento do mesmo tipo.
    const ult = recentes[0];
    const base = editing ? t : { ...t, contaId: t.contaId || (!t.cartaoId && ult?.contaId) || F().contas[0]?.id };
    openModal(`<form class="modal-body fin-form" data-form="fin-tx" data-id="${t.id || ''}">
      ${modalHead(editing ? 'Editar lançamento' : tipo === 'entrada' ? 'Nova entrada' : 'Nova saída')}
      <div class="seg fin-seg">
        <label class="seg-opt in"><input type="radio" name="tipo" value="entrada" data-fin-tipo ${tipo === 'entrada' ? 'checked' : ''}><span>Entrada</span></label>
        <label class="seg-opt out"><input type="radio" name="tipo" value="saida" data-fin-tipo ${tipo === 'saida' ? 'checked' : ''}><span>Saída</span></label>
      </div>
      <label class="field"><span>Nome</span><input name="nome" required maxlength="120" autocomplete="off" list="fin-nomes" value="${esc(t.nome || '')}" autofocus>
        <datalist id="fin-nomes">${nomes.map((n) => `<option value="${esc(n)}">`).join('')}</datalist></label>
      <div class="row2">
        <label class="field"><span data-valor-label>${t.parcelas > 1 && !editing ? 'Valor de cada parcela' : 'Valor'}</span>
          <div class="fin-valor-in"><input name="valor" required inputmode="decimal" autocomplete="off" placeholder="0,00" value="${valorInput(t.valor)}" ${t.itens?.length ? 'readonly title="Soma dos gastos abaixo"' : ''}>${calcBtn}</div></label>
        <label class="field"><span>${tipo === 'entrada' ? 'Entrou em' : 'Saiu de'}</span><select name="onde" required data-fin-onde>${ondeOptions(base, tipo)}</select></label>
      </div>
      <div class="row2" data-sem-cartao ${k ? 'hidden' : ''}>
        <label class="field"><span>Data</span><input type="date" name="data" value="${esc(t.data || U.todayStr())}"></label>
        <span></span>
      </div>
      <div data-com-cartao ${k ? '' : 'hidden'}>
        <div class="row2">
          <label class="field"><span>Dia da compra</span><input type="date" name="compra" value="${esc(t.dataCompra || (editing ? '' : U.todayStr()))}" data-fin-compra></label>
          <label class="field"><span>Fatura</span><select name="fatura">${(() => {
            const kk = k || F().cartoes[0];
            return kk ? faturaOptions(kk, (editing && t.data?.slice(0, 7)) || faturaPadrao(kk, t.dataCompra || U.todayStr())) : '';
          })()}</select></label>
        </div>
        ${
          editing
            ? t.assinaturaId
              ? '<p class="hint">Cobrança de assinatura. Para mudar o valor dos próximos meses ou dizer que acabou, use Ver fatura › Assinaturas.</p>'
              : ''
            : `<label class="switch-row"><input type="checkbox" name="assinatura" data-fin-assin><span class="switch" aria-hidden="true"></span>
          <span>É assinatura fixa (cobrada todo mês)</span></label>
        <div class="row2" data-parcelas-row><label class="field"><span>Parcelas</span><input type="number" name="parcelas" min="1" max="48" step="1" inputmode="numeric" value="1" data-fin-parcelas></label><span></span></div>`
        }
      </div>
      <div class="row2">
        <label class="field"><span>Descrição</span><select name="catId" data-fin-cat>${catOptions(t.catId || (!editing && ult?.catId) || '', tipo)}</select></label>
        <label class="field"><span>Cliente <em>opcional</em></span><select name="clienteId">${clienteOptions(t.clienteId || '')}</select></label>
      </div>
      <label class="switch-row"><input type="checkbox" name="realizado" ${(editing ? t.realizado : !k && (t.data || U.todayStr()) <= U.todayStr()) ? 'checked' : ''}><span class="switch" aria-hidden="true"></span>
        <span data-real-label>${k ? 'Fatura já paga' : tipo === 'entrada' ? 'Já recebi' : 'Já paguei'}</span></label>
      <label class="field"><span>Observação <em>opcional</em></span><input name="obs" maxlength="300" autocomplete="off" value="${esc(t.obs || '')}"></label>
      ${editing && tipo === 'saida' && ehVariavel(t) ? `<div class="fin-itens" data-itens-box>${itensHTML(t)}</div>` : ''}
      ${t.grupo && editing ? `<p class="hint">Parcela ${Number(t.parcela) || 1} de ${Number(t.parcelas) || 1}. Mudanças valem só para esta parcela.</p>` : ''}
      ${modalFoot(editing ? 'fin-del' : '', t.id)}
    </form>`);
    if (editing) modalDel('tx');
  }

  // O botão Excluir do rodapé sabe qual coleção apagar.
  function modalDel(col) {
    const b = document.querySelector('#modal [data-action="fin-del"]');
    if (b) b.dataset.col = col;
  }

  // Muda o formulário de lançamento quando troca entrada/saída ou conta/cartão.
  function syncTxForm(form) {
    const tipo = form.elements.tipo.value;
    const onde = form.elements.onde;
    const grp = onde.querySelector('[data-cartoes]');
    if (grp) grp.disabled = tipo === 'entrada';
    if (tipo === 'entrada' && onde.value.startsWith('k:')) onde.value = onde.querySelector('option[value^="c:"]')?.value || '';
    const k = onde.value.startsWith('k:') && cartaoById(onde.value.slice(2));
    form.querySelector('[data-sem-cartao]').hidden = !!k;
    form.querySelector('[data-com-cartao]').hidden = !k;
    if (k) {
      const fat = form.elements.fatura;
      const compra = form.elements.compra?.value || U.todayStr();
      const atual = fat.value || faturaPadrao(k, compra);
      fat.innerHTML = faturaOptions(k, form.dataset.id ? atual : faturaPadrao(k, compra));
      if (!form.dataset.id) form.elements.realizado.checked = false;
    }
    const pr = form.querySelector('[data-parcelas-row]');
    if (pr) pr.hidden = !!form.elements.assinatura?.checked;
    const n = pr?.hidden ? 1 : Number(form.elements.parcelas?.value) || 1;
    const mo = k ? moedaK(k) : onde.value.startsWith('c:') ? moedaConta(onde.value.slice(2)) : null;
    const sm = mo ? ` (${simbolo(mo)})` : '';
    form.querySelector('[data-valor-label]').textContent = k && n > 1 ? `Valor de cada parcela${sm}` : `Valor${sm}`;
    form.querySelector('[data-real-label]').textContent = k ? 'Fatura já paga' : tipo === 'entrada' ? 'Já recebi' : 'Já paguei';
    const ondeLbl = onde.closest('label').querySelector('span');
    ondeLbl.textContent = tipo === 'entrada' ? 'Entrou em' : 'Saiu de';
    const cat = form.elements.catId;
    const v = cat.value;
    cat.innerHTML = catOptions(v, tipo);
    const h = form.querySelector('.modal-head h2');
    if (!form.dataset.id) h.textContent = tipo === 'entrada' ? 'Nova entrada' : 'Nova saída';
  }

  function saveTx(form) {
    if (form.elements.itemValor?.value.trim() && !addItem(form)) return;
    const f = Object.fromEntries(new FormData(form));
    const id = form.dataset.id;
    const comItens = id && F().tx.find((x) => x.id === id)?.itens?.length;
    const valor = comItens ? F().tx.find((x) => x.id === id).valor : valorDe(f.valor);
    if (!(valor > 0)) {
      form.elements.valor.focus();
      return toast('Digite um valor, ex.: 150,00');
    }
    if (!f.onde) return toast(f.tipo === 'entrada' ? 'Escolha a conta em que entrou.' : 'Escolha de onde saiu.');
    const k = f.onde.startsWith('k:') ? cartaoById(f.onde.slice(2)) : null;
    const contaId = k ? k.contaId || null : f.onde.slice(2);
    const data = k ? diaNoMes(f.fatura || faturaPadrao(k), k.venc || 10) : f.data || U.todayStr();
    const base = {
      nome: f.nome.trim(),
      tipo: f.tipo === 'entrada' ? 'entrada' : 'saida',
      valor,
      data,
      contaId,
      cartaoId: k?.id || null,
      catId: f.catId || null,
      clienteId: f.clienteId || null,
      realizado: f.realizado === 'on',
      obs: f.obs?.trim() || null,
    };
    if (k) base.dataCompra = f.compra || (id ? null : U.todayStr());
    else if (id) base.dataCompra = null;
    if (!base.nome) return;
    const ops = [];
    if (id) {
      const t = F().tx.find((x) => x.id === id);
      Object.assign(t, base);
      ops.push({ type: 'update', col: COLS.tx, id, data: base });
    } else {
      const assin = k && base.tipo === 'saida' && f.assinatura === 'on';
      const n = k && !assin ? Math.min(48, Math.max(1, Math.round(Number(f.parcelas) || 1))) : 1;
      if (assin) {
        // Vira assinatura: lança nesta fatura e as próximas entram sozinhas todo mês.
        const e = {
          id: U.newId(), motivo: base.nome, valor, dia: Number((base.dataCompra || U.todayStr()).slice(8)), onde: 'cartao',
          cartaoId: k.id, catId: base.catId, ultParcela: null, geradoAte: data.slice(0, 7),
        };
        F().estim.push(e);
        F().estim.sort((a, b) => (a.dia || 99) - (b.dia || 99));
        ops.push({ type: 'set', col: COLS.estim, id: e.id, data: e });
        base.assinaturaId = e.id;
        toast(`${base.nome} virou assinatura: entra sozinha na fatura todo mês.`);
      }
      const grupo = n > 1 ? U.newId() : null;
      for (let i = 0; i < n; i++) {
        const t = {
          id: U.newId(),
          ...base,
          nome: n > 1 ? `${base.nome} (${i + 1}/${n})` : base.nome,
          data: k ? diaNoMes(U.addMonths(data.slice(0, 7), i), k.venc || 10) : data,
          realizado: i === 0 ? base.realizado : false,
          grupo,
          parcela: n > 1 ? i + 1 : null,
          parcelas: n > 1 ? n : null,
          criadoEm: Date.now(),
        };
        F().tx.push(t);
        ops.push({ type: 'set', col: COLS.tx, id: t.id, data: t });
      }
      if (assin) geraAssinaturas();
      const lim = base.tipo === 'saida' && !assin ? avisoLimite(base.catId, data.slice(0, 7)) : '';
      if (lim) toast(lim);
      else if (n > 1) toast(`${n} parcelas lançadas, de ${mesCurto(data.slice(0, 7))} a ${mesCurto(U.addMonths(data.slice(0, 7), n - 1))}.`);
      else if (!assin && fora()) toast(`${base.tipo === 'entrada' ? 'Entrada' : 'Saída'} de ${brlReal(valor)} salva em Finanças.`);
    }
    persist(db.batch(ops));
    closeModal();
    render();
  }

  function openTransf(t) {
    const editing = !!t.id;
    const contas = F().contas.filter((c) => !c.arquivada || c.id === t.deId || c.id === t.paraId);
    const sel = (name, v) => `<select name="${name}" required data-fin-transf>${v ? '' : '<option value="">Escolha…</option>'}${contas.map((c) => opt(c.id, c.moeda ? `${c.nome} (${simbolo(c.moeda)})` : c.nome, v)).join('')}</select>`;
    openModal(`<form class="modal-body fin-form" data-form="fin-transf" data-id="${t.id || ''}">
      ${modalHead(editing ? 'Editar transferência' : 'Transferir entre contas')}
      <label class="field"><span>Nome</span><input name="nome" maxlength="120" autocomplete="off" value="${esc(t.nome || 'Guardar dinheiro')}" autofocus></label>
      <div class="row2">
        <label class="field"><span>De</span>${sel('deId', t.deId)}</label>
        <label class="field"><span>Para</span>${sel('paraId', t.paraId)}</label>
      </div>
      <div class="row2">
        <label class="field"><span data-valor-label>Valor</span><div class="fin-valor-in"><input name="valor" required inputmode="decimal" autocomplete="off" placeholder="0,00" value="${valorInput(t.valor)}" data-fin-transf="valor">${calcBtn}</div></label>
        <label class="field"><span>Data</span><input type="date" name="data" value="${esc(t.data || U.todayStr())}"></label>
      </div>
      <div class="fin-conv" data-conv hidden>
        <label class="field"><span data-conv-label>Chega na outra conta</span><input name="valorPara" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${valorInput(t.valorPara)}" data-fin-transf="valorPara" ${t.valorPara ? 'data-manual="1"' : ''}></label>
        <p class="hint" data-conv-nota></p>
      </div>
      <label class="switch-row"><input type="checkbox" name="realizado" ${t.realizado ?? true ? 'checked' : ''}><span class="switch" aria-hidden="true"></span><span>Já foi feita</span></label>
      ${modalFoot(editing ? 'fin-del' : '', t.id)}
    </form>`);
    if (editing) modalDel('transf');
    const form = document.querySelector('#modal form[data-form="fin-transf"]');
    if (form) syncTransf(form);
  }

  // Contas de moedas diferentes: aparece o segundo valor (o que chega), já calculado pela cotação guardada.
  function syncTransf(form, mexeu = '') {
    const de = contaById(form.elements.deId.value);
    const para = contaById(form.elements.paraId.value);
    const conv = !!de && !!para && (de.moeda || null) !== (para.moeda || null);
    form.querySelector('[data-conv]').hidden = !conv;
    form.querySelector('[data-valor-label]').textContent = conv ? `Sai (${simbolo(de.moeda)})` : 'Valor';
    const h = form.querySelector('.modal-head h2');
    if (!form.dataset.id) h.textContent = conv ? 'Converter moeda' : 'Transferir entre contas';
    if (!conv) return;
    form.querySelector('[data-conv-label]').textContent = `Chega (${simbolo(para.moeda)})`;
    const vp = form.elements.valorPara;
    if (mexeu === 'valorPara') vp.dataset.manual = '1';
    const v = valorDe(form.elements.valor.value);
    const sabe = (!de.moeda || temCambio(de.moeda)) && (!para.moeda || temCambio(para.moeda));
    if (!vp.dataset.manual && v > 0 && sabe) vp.value = valorInput(r2((v * cambio(de.moeda)) / cambio(para.moeda)));
    const c = valorDe(vp.value);
    const nota = form.querySelector('[data-conv-nota]');
    if (!(v > 0 && c > 0)) nota.textContent = sabe ? 'O segundo valor vem da cotação guardada; mude se o banco cobrou outro valor.' : 'Digite quanto sai e quanto chega: a cotação fica guardada.';
    else {
      // Mostra sempre "1 moeda de fora = tantos reais" (ou, entre duas de fora, uma pela outra).
      const fora = de.moeda && !para.moeda ? [de.moeda, c / v, null] : !de.moeda ? [para.moeda, v / c, null] : [de.moeda, c / v, para.moeda];
      nota.textContent = `Cotação desta conversão: ${simbolo(fora[0])} 1 = ${dinReal(fora[1], fora[2])}`;
    }
  }

  function saveTransf(form) {
    const f = Object.fromEntries(new FormData(form));
    const valor = valorDe(f.valor);
    if (!(valor > 0)) return toast('Digite um valor, ex.: 150,00');
    if (!f.deId || !f.paraId || f.deId === f.paraId) return toast('Escolha duas contas diferentes.');
    const de = contaById(f.deId);
    const para = contaById(f.paraId);
    const conv = (de?.moeda || null) !== (para?.moeda || null);
    const valorPara = conv ? valorDe(f.valorPara) : null;
    if (conv && !(valorPara > 0)) return toast(`Digite quanto chega em ${simbolo(para?.moeda)}.`);
    const nomePadrao = conv ? 'Conversão' : 'Transferência';
    const data = { nome: f.nome.trim() || nomePadrao, valor, valorPara, data: f.data || U.todayStr(), deId: f.deId, paraId: f.paraId, realizado: f.realizado === 'on' };
    if (!form.dataset.id) data.criadoEm = Date.now();
    // Conversão nova entre real e outra moeda: a cotação dela passa a valer nos totais.
    if (conv && !form.dataset.id && (!de.moeda || !para.moeda)) gravaCambio({ [de.moeda || para.moeda]: de.moeda ? valorPara / valor : valor / valorPara });
    if (!form.dataset.id && fora()) toast(`${nomePadrao} de ${dinReal(valor, de?.moeda)} salva em Finanças.`);
    salvaDoc('transf', form.dataset.id, data);
  }

  function salvaDoc(chave, id, data) {
    const lista = F()[chave];
    if (id) {
      Object.assign(lista.find((x) => x.id === id) || {}, data);
      persist(db.update(COLS[chave], id, data));
    } else {
      const d = { id: U.newId(), ...data };
      lista.push(d);
      persist(db.set(COLS[chave], d.id, d));
    }
    closeModal();
    render();
  }

  // Escolha do banco: uma grade com os selos; depois abre o formulário já com o nome preenchido.
  let bancoPick = null;
  function openBancos(tipo, dados) {
    bancoPick = { tipo, dados };
    const op = (id, nome, s) => `<button type="button" class="bk-op" data-action="fin-banco-set" data-id="${id}">${s}<span>${esc(nome)}</span></button>`;
    const outro = op('outro', 'Outro', `<span class="bk lg bk-outro" aria-hidden="true">${icon('plus')}</span>`);
    openModal(`<div class="modal-body fin-form fin-bancos">
      ${modalHead(tipo === 'cartao' ? 'De qual banco é o cartão?' : 'Qual é o banco?')}
      <input type="search" data-fin-banco-busca placeholder="Buscar banco…" autocomplete="off" aria-label="Buscar banco">
      <div class="bk-lista">${BK_GRUPOS.map(
        ([g, tit]) => `<section class="bk-sec"><h3>${tit}</h3><div class="bk-grade">${BANCOS.filter((b) => b[6] === g)
          .map((b) => op(b[0], b[1], selo({ banco: b[0] }, 'lg')))
          .join('')}${g === 'geral' ? outro : ''}</div></section>`,
      ).join('')}</div>
    </div>`);
  }
  // Imagem do usuário: vira um quadrado de 128 px (corta a sobra) e fica guardada na conta ou no cartão.
  async function fotoDoArquivo(file) {
    if (!file) return null;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 15e6) return toast('Escolha uma imagem PNG, JPG ou WebP.'), null;
    try {
      const bmp = await createImageBitmap(file);
      const L = 128;
      const cv = document.createElement('canvas');
      cv.width = cv.height = L;
      const g = cv.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, L, L);
      const e = Math.max(L / bmp.width, L / bmp.height);
      g.imageSmoothingQuality = 'high';
      g.drawImage(bmp, (L - bmp.width * e) / 2, (L - bmp.height * e) / 2, bmp.width * e, bmp.height * e);
      bmp.close?.();
      let url = cv.toDataURL('image/webp', 0.86);
      if (!url.startsWith('data:image/webp')) url = cv.toDataURL('image/jpeg', 0.86);
      if (imgOk(url)) return url;
    } catch {}
    toast('Não deu para usar essa imagem.');
    return null;
  }
  // Banco no formulário: tocar no selo troca a imagem (a do usuário vale mais que o logotipo); "Trocar" volta para a grade.
  const bancoCampo = (x, tipo) => {
    const b = bancoDe(x);
    const foto = imgOk(x.img);
    return `<div class="bk-campo"><input type="hidden" name="banco" value="${esc(x.banco || '')}"><input type="hidden" name="img" value="${foto || ''}">
      <label class="bk-foto" title="Trocar a imagem (o logotipo ou a foto do cartão)"><input type="file" accept="image/png,image/jpeg,image/webp" data-fin-banco-img aria-label="Trocar a imagem" hidden>${selo(x, 'lg')}<i aria-hidden="true">${icon('camera')}</i></label>
      <span class="grow"><small class="muted">${b || foto ? 'Banco' : 'Toque na imagem para pôr a sua'}</small><strong>${esc(b ? b[1] : foto ? 'Sua imagem' : x.banco === 'outro' ? 'Outro' : 'Não escolhido')}</strong></span>
      <button type="button" class="btn ghost sm" data-action="fin-banco-trocar" data-tipo="${tipo}">${b || x.banco ? 'Trocar' : 'Escolher'}</button></div>`;
  };

  function openConta(c) {
    const editing = !!c.id;
    openModal(`<form class="modal-body fin-form" data-form="fin-conta" data-id="${c.id || ''}">
      ${modalHead(editing ? 'Editar conta' : 'Nova conta')}
      ${bancoCampo(c, 'conta')}
      <label class="field"><span>Nome</span><input name="nome" required maxlength="60" autocomplete="off" value="${esc(c.nome || '')}" placeholder="Ex.: Nubank, Dinheiro" autofocus></label>
      ${editing ? '' : `<label class="field"><span>Saldo de hoje <em>opcional</em></span><input name="saldo" inputmode="decimal" autocomplete="off" value="${esc(c.saldoDigitado || '')}" placeholder="0,00"><small class="hint">Entra como um lançamento “Saldo inicial”.</small></label>`}
      ${corField(c.cor || CORES[F().contas.length % CORES.length])}
      <label class="field"><span>Moeda</span><select name="moeda" data-fin-moeda>${MOEDAS.map((m) => opt(m[0], `${m[1]} (${m[2]})`, c.moeda || 'BRL')).join('')}</select></label>
      <p class="hint" data-cot ${c.moeda ? '' : 'hidden'}>Os valores desta conta ficam nessa moeda. A cotação fica em Ajustes > Finanças.</p>
      <div class="row2">
        <label class="field"><span>Meta de saldo <em>opcional</em></span><input name="meta" inputmode="decimal" autocomplete="off" value="${valorInput(c.meta)}" placeholder="0,00"></label>
        <label class="field"><span>Até quando <em>opcional</em></span><input type="month" name="metaAte" value="${c.metaAte || ''}" placeholder="AAAA-MM"></label>
      </div>
      <p class="hint">Para juntar um valor nesta conta (reserva, viagem). O Resumo mostra quanto falta e quanto guardar por mês.</p>
      ${editing ? `<label class="switch-row"><input type="checkbox" name="arquivada" ${c.arquivada ? 'checked' : ''}><span class="switch" aria-hidden="true"></span><span>Arquivada <small class="muted">(some das escolhas; o histórico fica)</small></span></label>` : ''}
      ${modalFoot(editing ? 'fin-del' : '', c.id)}
    </form>`);
    if (editing) modalDel('contas');
  }

  function saveConta(form) {
    const f = Object.fromEntries(new FormData(form));
    const meta = valorDe(f.meta);
    const data = { nome: f.nome.trim(), cor: f.cor || CORES[0], arquivada: f.arquivada === 'on', meta: meta > 0 && meta <= 1e12 ? r2(meta) : null, metaAte: null, banco: bancoOk(f.banco), img: imgOk(f.img), moeda: moedaOk(f.moeda) };
    if (data.meta && mesOk(f.metaAte)) data.metaAte = f.metaAte;
    if (!data.nome) return;
    // Moeda sem cotação ainda: busca a do dia (dá para mudar em Ajustes > Finanças).
    if (data.moeda && !temCambio(data.moeda)) cotacaoDoDia(true);
    const id = form.dataset.id;
    if (id) return salvaDoc('contas', id, data);
    const c = { id: U.newId(), ...data, ordem: F().contas.length };
    F().contas.push(c);
    const ops = [{ type: 'set', col: COLS.contas, id: c.id, data: c }];
    // Mesmo leitor de valor dos outros campos ("1.500,50", "1500.50" ou "1500,5"); "-" na frente é saldo negativo.
    const saldo = f.saldo ? (/^\s*-/.test(f.saldo) ? -1 : 1) * (valorDe(f.saldo) || 0) : 0;
    if (saldo) {
      const t = { id: U.newId(), nome: 'Saldo inicial', tipo: saldo > 0 ? 'entrada' : 'saida', valor: r2(Math.abs(saldo)), data: U.todayStr(), contaId: c.id, cartaoId: null, catId: null, clienteId: null, realizado: true, saldoInicial: true, criadoEm: Date.now() };
      F().tx.push(t);
      ops.push({ type: 'set', col: COLS.tx, id: t.id, data: t });
    }
    persist(db.batch(ops));
    closeModal();
    render();
  }

  function kMoedaHint(contaId) {
    const m = MOEDAS.find((x) => x[0] === moedaConta(contaId));
    return `<p class="hint" data-k-moeda ${m ? '' : 'hidden'}>${m ? `Gastos e limite em ${esc(m[1].toLowerCase())} (${esc(m[2])}), a moeda da conta que paga.` : ''}</p>`;
  }
  function openCartao(k) {
    const editing = !!k.id;
    openModal(`<form class="modal-body fin-form" data-form="fin-cartao" data-id="${k.id || ''}">
      ${modalHead(editing ? 'Editar cartão' : 'Novo cartão')}
      ${bancoCampo(k, 'cartao')}
      <label class="field"><span>Nome</span><input name="nome" required maxlength="60" autocomplete="off" value="${esc(k.nome || '')}" placeholder="Ex.: Cartão Nubank" autofocus></label>
      <div class="row2">
        <label class="field"><span>Limite</span><input name="limite" inputmode="decimal" autocomplete="off" value="${valorInput(k.limite)}" placeholder="0,00"></label>
        <label class="field"><span>A fatura sai de</span><select name="contaId" data-k-conta>${F().contas.map((c) => opt(c.id, c.moeda ? `${c.nome} (${simbolo(c.moeda)})` : c.nome, k.contaId)).join('')}</select></label>
      </div>
      ${kMoedaHint(k.contaId || F().contas[0]?.id)}
      <div class="row2">
        <label class="field"><span>Fecha no dia</span><input type="number" name="fecha" min="1" max="31" inputmode="numeric" value="${Number(k.fecha) || 3}"></label>
        <label class="field"><span>Vence no dia</span><input type="number" name="venc" min="1" max="31" inputmode="numeric" value="${Number(k.venc) || 10}"></label>
      </div>
      <p class="hint">Compra feita depois do fechamento cai na fatura seguinte.</p>
      ${corField(k.cor || CORES[0])}
      ${modalFoot(editing ? 'fin-del' : '', k.id)}
    </form>`);
    if (editing) modalDel('cartoes');
  }

  function saveCartao(form) {
    const f = Object.fromEntries(new FormData(form));
    const dia = (v, d) => Math.min(31, Math.max(1, Math.round(Number(v) || d)));
    const data = { nome: f.nome.trim(), limite: valorDe(f.limite) || 0, contaId: f.contaId || null, fecha: dia(f.fecha, 3), venc: dia(f.venc, 10), cor: f.cor || CORES[0], banco: bancoOk(f.banco), img: imgOk(f.img) };
    if (!data.nome) return;
    salvaDoc('cartoes', form.dataset.id, data);
  }

  function openCat(c) {
    const editing = !!c.id;
    openModal(`<form class="modal-body fin-form" data-form="fin-cat" data-id="${c.id || ''}">
      ${modalHead(editing ? 'Editar descrição' : 'Nova descrição')}
      <label class="field"><span>Nome</span><input name="nome" required maxlength="60" autocomplete="off" value="${esc(c.nome || '')}" placeholder="Ex.: Mercado" autofocus></label>
      <fieldset class="field fin-tipo"><legend>Tipo</legend>
        ${[['pos', 'Ganhos', ['entrada', 'aporte']], ['neg', 'Gastos', ['fixo', 'variavel']]]
          .map(
            ([cls, tit, gs]) => `<div class="fin-tipo-g ${cls}"><small>${icon(cls === 'pos' ? 'entra' : 'sai')}${tit}</small><div>${gs
              .map((g) => `<label class="fin-tipo-op"><input type="radio" name="grupo" value="${g}" ${(c.grupo || 'variavel') === g ? 'checked' : ''}><span>${esc(GRUPOS.find((x) => x[0] === g)[1])}</span></label>`)
              .join('')}</div></div>`,
          )
          .join('')}
      </fieldset>
      <label class="field"><span>Limite por mês <em>opcional</em></span><input name="limite" inputmode="decimal" autocomplete="off" value="${valorInput(c.limite)}" placeholder="0,00">
        <small class="hint">Só para gastos. No Resumo aparece quanto do limite já foi usado no mês, e o app avisa quando passar.</small></label>
      ${editing ? juntarCampo(c) : ''}
      ${modalFoot(editing ? 'fin-del' : '', c.id)}
    </form>`);
    if (editing) modalDel('cats');
  }

  // Quantos lançamentos e gastos estimados usam esta descrição.
  const usoCat = (id) => ({ tx: F().tx.filter((t) => t.catId === id), estim: F().estim.filter((e) => e.catId === id) });
  function juntarCampo(c) {
    const u = usoCat(c.id);
    const outras = F().cats.filter((x) => x.id !== c.id && !x.arquivada).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    if (!outras.length) return '';
    return `<label class="field"><span>Juntar com outra descrição <em>opcional</em></span><select name="junta">
        <option value="">Não juntar</option>${outras.map((x) => opt(x.id, x.nome, '')).join('')}</select></label>
      <p class="hint">${u.tx.length} lançamento${u.tx.length === 1 ? '' : 's'}${u.estim.length ? ` e ${u.estim.length} gasto${u.estim.length === 1 ? '' : 's'} estimado${u.estim.length === 1 ? '' : 's'}` : ''} usa${u.tx.length + u.estim.length === 1 ? '' : 'm'} esta descrição. Ao juntar, tudo passa para a escolhida (histórico incluído) e esta é apagada.</p>`;
  }

  // Passa lançamentos (e gastos estimados) para outra descrição.
  function moverCat(txs, estims, para) {
    const ops = [];
    for (const t of txs) if (t.catId !== para) (t.catId = para), ops.push({ type: 'update', col: COLS.tx, id: t.id, data: { catId: para } });
    for (const e of estims) if (e.catId !== para) (e.catId = para), ops.push({ type: 'update', col: COLS.estim, id: e.id, data: { catId: para } });
    return ops;
  }

  async function juntarCat(id, para) {
    const de = achar('cats', id);
    const alvo = achar('cats', para);
    if (!de || !alvo) return;
    const u = usoCat(id);
    if (!(await ask(`Passar ${u.tx.length + u.estim.length} item(ns) de “${de.nome}” para “${alvo.nome}” e apagar “${de.nome}”?`, 'Juntar', false))) return openCat(de);
    const ops = moverCat(u.tx, u.estim, para);
    ops.push({ type: 'delete', col: COLS.cats, id });
    F().cats = F().cats.filter((x) => x !== de);
    persist(db.batch(ops));
    closeModal();
    toast(`“${de.nome}” foi juntada em “${alvo.nome}”.`);
    render();
  }

  // Mudar a descrição de tudo o que está filtrado em Receitas ou Despesas.
  function openMover(kind) {
    const ts = filtrados(kind);
    if (!ts.length) return toast('Nada filtrado.');
    const rec = kind === 'receitas';
    const cats = F().cats.filter((c) => !c.arquivada).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const mesmas = new Set(ts.map((t) => t.catId || ''));
    const atual = mesmas.size === 1 ? [...mesmas][0] : '';
    openModal(`<form class="modal-body fin-form" data-form="fin-mover" data-kind="${kind}">
      ${modalHead('Mudar descrição')}
      <p class="muted sm">${ts.length} ${rec ? 'entrada' : 'saída'}${ts.length === 1 ? '' : 's'} filtrada${ts.length === 1 ? '' : 's'} · ${brl(soma(ts))}</p>
      <label class="field"><span>Nova descrição</span><select name="catId" required>
        <option value="" disabled ${atual ? '' : 'selected'}>Escolha…</option>${cats.map((c) => opt(c.id, c.nome, atual)).join('')}</select></label>
      <p class="hint">Vale para todos os lançamentos da lista, de todos os meses do filtro.</p>
      ${modalFoot()}
    </form>`);
  }

  function openEstim(e) {
    const editing = !!e.id;
    openModal(`<form class="modal-body fin-form" data-form="fin-estim" data-id="${e.id || ''}">
      ${modalHead(editing ? 'Editar gasto estimado' : 'Novo gasto estimado')}
      <label class="field"><span>Motivo</span><input name="motivo" required maxlength="80" autocomplete="off" value="${esc(e.motivo || '')}" placeholder="Ex.: Conta de luz" autofocus></label>
      <div class="row2">
        <label class="field"><span>Valor</span><div class="fin-valor-in"><input name="valor" required inputmode="decimal" autocomplete="off" value="${valorInput(e.valor)}" placeholder="0,00">${calcBtn}</div></label>
        <label class="field"><span>Dia <em>opcional</em></span><input type="number" name="dia" min="1" max="31" inputmode="numeric" value="${Number(e.dia) || ''}"></label>
      </div>
      <div class="row2">
        <label class="field"><span>Última parcela <em>opcional</em></span><input type="month" name="ultParcela" value="${esc(String(e.ultParcela || '').slice(0, 7))}"></label>
        <span></span>
      </div>
      ${modalFoot(editing ? 'fin-del' : '', e.id)}
    </form>`);
    if (editing) modalDel('estim');
  }

  // "volta": id do cartão quando veio da lista de assinaturas da fatura (mostra a seta para voltar).
  function openAssin(e, volta = '') {
    const editing = !!e.id;
    const seta = volta
      ? `<button type="button" class="icon-btn sm fin-voltar" data-action="fin-assins" data-id="${esc(volta)}" aria-label="Voltar para as assinaturas" title="Voltar">${icon('left')}</button>`
      : '';
    openModal(`<form class="modal-body fin-form" data-form="fin-assin" data-id="${esc(e.id || '')}" data-volta="${esc(volta)}">
      ${modalHead(`${seta}${editing ? 'Editar assinatura' : 'Nova assinatura'}`)}
      <label class="field"><span>Nome</span><input name="motivo" required maxlength="80" autocomplete="off" value="${esc(e.motivo || '')}" placeholder="Ex.: Vivo, Google Drive" autofocus></label>
      <div class="row2">
        <label class="field"><span>Valor por mês</span><div class="fin-valor-in"><input name="valor" required inputmode="decimal" autocomplete="off" value="${valorInput(e.valor)}" placeholder="0,00">${calcBtn}</div></label>
        <label class="field"><span>Dia da cobrança</span><input type="number" name="dia" min="1" max="31" inputmode="numeric" value="${Number(e.dia) || ''}"></label>
      </div>
      <div class="row2">
        <label class="field"><span>Cartão</span><select name="cartaoId" required>${e.cartaoId ? '' : '<option value="">Escolha…</option>'}${F()
          .cartoes.map((c) => opt(c.id, c.nome, e.cartaoId))
          .join('')}</select></label>
        <label class="field"><span>Descrição</span><select name="catId">${catOptions(e.catId || '', 'saida')}</select></label>
      </div>
      <label class="field"><span>Última cobrança <em>opcional</em></span><input type="month" name="ultParcela" value="${esc(String(e.ultParcela || '').slice(0, 7))}"></label>
      <p class="hint">Entra sozinha em cada fatura, até a que está em uso. Mudar o valor vale para as próximas.</p>
      ${
        editing
          ? `<div class="btn-row">${
              e.ultParcela
                ? `<button type="button" class="btn ghost sm" data-action="fin-assin-volta" data-id="${e.id}">${icon('check')}Voltou a cobrar</button>`
                : `<button type="button" class="btn ghost sm" data-action="fin-assin-fim" data-id="${e.id}">${icon('x')}Acabou (cancelei)</button>`
            }</div>`
          : ''
      }
      ${modalFoot(editing ? 'fin-del' : '', e.id)}
    </form>`);
    if (editing) modalDel('estim');
  }
  // Tira as cobranças em aberto lançadas depois da última (só as que o app lançou sozinho).
  function limpaDepois(e, ops) {
    if (!e.ultParcela) return;
    const sobra = F().tx.filter((t) => t.assinaturaId === e.id && t.id.startsWith('a_') && !t.realizado && t.data.slice(0, 7) > e.ultParcela);
    F().tx = F().tx.filter((t) => !sobra.includes(t));
    for (const t of sobra) ops.push({ type: 'delete', col: COLS.tx, id: t.id });
  }
  function saveAssin(form) {
    const f = Object.fromEntries(new FormData(form));
    const valor = valorDe(f.valor);
    if (!f.motivo.trim() || !(valor > 0)) return toast('Preencha o nome e o valor.');
    if (!f.cartaoId) return toast('Escolha o cartão em que ela é cobrada.');
    const id = form.dataset.id;
    const antes = id && F().estim.find((x) => x.id === id);
    const data = { motivo: f.motivo.trim(), valor, dia: Number(f.dia) || null, onde: 'cartao', cartaoId: f.cartaoId, catId: f.catId || null, ultParcela: f.ultParcela || null };
    // Novo, ou trocou de cartão: começa a lançar a partir da fatura em uso.
    if (!antes || antes.cartaoId !== f.cartaoId) data.geradoAte = null;
    else if (antes.ultParcela && !data.ultParcela && antes.geradoAte) {
      // Tirou a última cobrança: volta a lançar só a partir da fatura em uso.
      const ant = U.addMonths(faturaPadrao(cartaoById(f.cartaoId)), -1);
      if (antes.geradoAte < ant) data.geradoAte = ant;
    }
    salvaDoc('estim', id, data);
    F().estim.sort((a, b) => (a.dia || 99) - (b.dia || 99));
    const e = id ? antes : F().estim.find((x) => x.motivo === data.motivo && x.cartaoId === data.cartaoId && !x.geradoAte);
    const ops = [];
    if (e) limpaDepois(e, ops);
    // Trocou de cartão: as cobranças automáticas do cartão antigo que ainda nem aconteceram saem (o novo cartão lança as dele).
    if (antes && antes.cartaoId !== f.cartaoId) {
      const hoje = U.todayStr();
      const velhas = F().tx.filter((t) => t.assinaturaId === antes.id && t.id.startsWith('a_') && t.cartaoId === antes.cartaoId && !t.realizado && (t.dataCompra || t.data || '') > hoje);
      F().tx = F().tx.filter((t) => !velhas.includes(t));
      for (const t of velhas) ops.push({ type: 'delete', col: COLS.tx, id: t.id });
    }
    if (ops.length) persist(db.batch(ops));
    if (geraAssinaturas() || ops.length) render();
    const volta = form.dataset.volta && cartaoById(form.dataset.volta);
    if (volta) openAssinCartao(volta);
  }
  // Assinaturas de um cartão (aberta pela fatura).
  function openAssinCartao(k) {
    const doK = F().estim.filter((e) => ehAssin(e) && e.cartaoId === k.id);
    const alvo = faturaPadrao(k);
    const ativas = doK.filter((e) => !e.ultParcela || e.ultParcela >= alvo);
    const fim = doK.filter((e) => e.ultParcela && e.ultParcela < alvo);
    const semCartao = F().estim.filter((e) => ehAssin(e) && !e.cartaoId);
    const lista = (arr) => `<ul class="fin-contas">${arr.map(linhaEstim).join('')}</ul>`;
    openModal(`<div class="modal-body fin-form">
      ${modalHead(`<button type="button" class="icon-btn sm fin-voltar" data-action="fin-fat-volta" data-id="${k.id}" aria-label="Voltar para a fatura" title="Voltar para a fatura">${icon('left')}</button>Assinaturas · ${esc(k.nome)}`)}
      <span hidden data-assin-k="${k.id}"></span>
      <div class="btn-row fin-fat-topo"><button type="button" class="btn primary sm" data-action="fin-new-assin" data-id="${k.id}">${icon('plus')}Nova assinatura</button></div>
      <p class="muted sm">Por mês: <strong>${brl(soma(ativas))}</strong>. Toque numa para mudar o valor ou marcar que acabou.</p>
      ${ativas.length ? lista(ativas) : '<p class="muted sm">Nenhuma assinatura ativa neste cartão.</p>'}
      ${semCartao.length ? `<p class="fin-grupo neg">Sem cartão definido</p>${lista(semCartao)}` : ''}
      ${fim.length ? `<details class="fin-fim"><summary>Encerradas (${fim.length})</summary>${lista(fim)}</details>` : ''}
    </div>`);
  }

  // Fatura de um cartão no mês aberto.
  // Filtro por descrição guardado enquanto a fatura do mesmo cartão estiver aberta.
  let fatFiltro = { id: '', cat: '', ym: '' };
  const catDaTx = (t) => t.catId || '-';
  // Ordem da fatura (como no app do Nubank): o que você lançou aqui vem em cima, do último lançado para o primeiro.
  // Embaixo, pela data da compra, o que é meio fixo: assinaturas, parcelas 2, 3… e o histórico importado do Notion.
  function ordemFatura() {
    const lote = new Map();
    for (const t of F().tx) lote.set(t.criadoEm || 0, (lote.get(t.criadoEm || 0) || 0) + 1);
    const quando = (t) => t.mexidoEm || t.criadoEm || 0;
    const lancado = (t) =>
      !t.assinaturaId && !(t.parcela > 1) && (!!t.mexidoEm || (!!t.criadoEm && !t.importado && lote.get(t.criadoEm) < 20));
    const porData = (a, b) => (b.dataCompra || '').localeCompare(a.dataCompra || '') || b.valor - a.valor;
    return (a, b) => {
      const la = lancado(a);
      const lb = lancado(b);
      if (la !== lb) return la ? -1 : 1;
      return la ? quando(b) - quando(a) || porData(a, b) : porData(a, b);
    };
  }
  function faturaLista(k) {
    const todas = fatura(k, fatFiltro.ym || S.finMes);
    const fat = (fatFiltro.cat ? todas.filter((t) => catDaTx(t) === fatFiltro.cat) : todas).sort(ordemFatura());
    return `${fatFiltro.cat ? `<p class="muted sm fin-kw-filtro">Nesta descrição: <strong>${dinK(k, somaK(k, fat))}</strong> de ${dinK(k, somaK(k, todas))}</p>` : ''}
      ${fat.length ? `<ul class="tx-list">${fat.map((t) => txRow(t, { data: false })).join('')}</ul>` : '<p class="muted sm fin-kw-vazio">Nenhuma compra nesta fatura.</p>'}`;
  }
  // Janela do cartão: em cima a fatura (valor, vencimento e limite), no meio os botões e embaixo as compras.
  function openFatura(k, mes) {
    if (fatFiltro.id !== k.id) fatFiltro = { id: k.id, cat: '', ym: mes || mesFatura(k) };
    else if (mes) fatFiltro.ym = mes;
    const ym = fatFiltro.ym || S.finMes;
    const todas = fatura(k, ym);
    const por = new Map();
    for (const t of todas) por.set(catDaTx(t), r2((por.get(catDaTx(t)) || 0) + t.valor));
    if (fatFiltro.cat && !por.has(fatFiltro.cat)) fatFiltro.cat = '';
    const cats = [...por.entries()].sort((a, b) => b[1] - a[1]);
    const nomeCat = (c) => (c === '-' ? 'Sem descrição' : catFin(c)?.nome || 'Sem descrição');
    const aberta = todas.filter((t) => !t.realizado);
    const u = usadoK(k);
    const lim = k.limite || 0;
    const pct = lim ? Math.min(100, Math.round((u * 100) / lim)) : 0;
    const venc = diaNoMes(ym, k.venc || 10);
    const atrasou = aberta.length > 0 && venc < U.todayStr();
    const paga = todas.length > 0 && !aberta.length;
    const estado = !todas.length ? 'Sem compras' : paga ? 'Paga' : `${atrasou ? 'Venceu' : 'Vence'} ${diaMes(venc)} · fecha dia ${Number(k.fecha) || 3}`;
    const id = esc(k.id);
    openModal(`<div class="modal-body fin-form fin-kw">
      ${modalHead(`${selo(k, 'sm')}<span>${esc(k.nome)}</span>`)}
      <section class="fin-kw-hero">
        <div class="fin-kw-mes">
          <button type="button" class="icon-btn sm" data-action="fin-fatura" data-id="${id}" data-mes="${U.addMonths(ym, -1)}" aria-label="Fatura anterior">${icon('left')}</button>
          <span>Fatura de ${esc(U.fmtMes(ym))}</span>
          <button type="button" class="icon-btn sm" data-action="fin-fatura" data-id="${id}" data-mes="${U.addMonths(ym, 1)}" aria-label="Próxima fatura">${icon('right')}</button>
        </div>
        <p class="fin-kw-v">${dinK(k, somaK(k, todas))}</p>
        <p class="fin-kw-e${atrasou ? ' neg' : paga ? ' pos' : ''}">${estado}</p>
        ${
          lim
            ? `<div class="bar${u > lim ? ' over' : ''}" role="img" aria-label="${pct}% do limite usado"><span style="width:${pct}%"></span></div>
        <div class="fin-kw-lim"><span><small>Usado</small><strong>${dinK(k, u)}</strong></span><span><small>Disponível</small><strong>${dinK(k, r2(lim - u))}</strong></span><span><small>Limite</small><strong>${dinK(k, lim)}</strong></span></div>`
            : ''
        }
      </section>
      <div class="fin-kw-acts">
        <button type="button" class="btn primary sm" data-action="fin-gasto-cartao" data-id="${id}">${icon('plus')}Gasto</button>
        ${aberta.length ? `<button type="button" class="btn soft sm" data-action="fin-pagar" data-id="${id}" data-mes="${ym}">${icon('check')}Pagar</button>` : ''}
        <button type="button" class="btn ghost sm" data-action="fin-assins" data-id="${id}">${icon('cartao')}Assinaturas</button>
      </div>
      ${
        cats.length > 1
          ? `<label class="field"><span>Descrição</span><select data-fin-fat-cat="${k.id}"><option value="">Todas (${todas.length})</option>${cats
              .map(([c, v]) => `<option value="${esc(c)}" ${c === fatFiltro.cat ? 'selected' : ''}>${esc(nomeCat(c))} · ${dinK(k, v)}</option>`)
              .join('')}</select></label>`
          : ''
      }
      <div data-fat-lista>${faturaLista(k)}</div>
    </div>`);
  }

  // -------------------------------------------------------------------------
  // Exportar para o Notion (CSV com as colunas do banco "Transação")
  // -------------------------------------------------------------------------

  // Texto que começa com = + - @ viraria fórmula ao abrir o arquivo numa planilha: ganha um apóstrofo na frente (número fica como está).
  const csvCel = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = `'${s}`;
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = (linhas) => '﻿' + linhas.map((l) => l.map(csvCel).join(',')).join('\n');
  function baixar(nome, conteudo) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([conteudo], { type: 'text/csv;charset=utf-8' }));
    a.download = nome;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  function openExport() {
    const novos = F().tx.filter((t) => !t.noNotion).length + F().transf.filter((t) => !t.noNotion).length;
    openModal(`<form class="modal-body fin-form" data-form="fin-export">
      ${modalHead('Exportar para o Notion')}
      <p class="muted sm">Baixa duas planilhas (lançamentos e transferências) com as mesmas colunas do seu Notion. No Notion, abra o banco, clique em ••• › <strong>Merge with CSV</strong> e escolha o arquivo.</p>
      <label class="switch-row"><input type="checkbox" name="soNovos" checked><span class="switch" aria-hidden="true"></span>
        <span>Só o que ainda não está no Notion <small class="muted">(${novos} itens)</small></span></label>
      <label class="switch-row"><input type="checkbox" name="marcar" checked><span class="switch" aria-hidden="true"></span>
        <span>Depois de baixar, marcar como já enviados</span></label>
      <footer class="modal-actions"><span class="grow"></span>
        <button type="button" class="btn ghost" data-action="close-modal">Cancelar</button>
        <button type="submit" class="btn primary">${icon('download')}Baixar</button></footer>
    </form>`);
  }

  function doExport(form) {
    const soNovos = form.elements.soNovos.checked;
    const marcar = form.elements.marcar.checked;
    const tx = F().tx.filter((t) => !soNovos || !t.noNotion).sort((a, b) => a.data.localeCompare(b.data));
    const tr = F().transf.filter((t) => !soNovos || !t.noNotion).sort((a, b) => a.data.localeCompare(b.data));
    if (!tx.length && !tr.length) return toast('Nada novo para exportar.');
    const cliN = (id) => cliById(id)?.notionNome || cliNome(id);
    const num = (v) => r2(v).toFixed(2);
    if (tx.length) {
      baixar(
        `notion-transacoes-${U.todayStr()}.csv`,
        csv([
          ['Nome', 'Tipo', 'Valor', 'Data Pagamento', 'Data Vencimento', 'Realizado', 'Banco', 'Cartão de Crédito', 'Descrição', 'Cliente'],
          ...tx.map((t) => [t.nome, t.tipo === 'entrada' ? 'Entrada' : 'Saída', num(t.valor), t.data, t.venc || t.data, t.realizado ? 'Yes' : 'No', contaById(t.contaId)?.nome || '', cartaoById(t.cartaoId)?.nome || '', catFin(t.catId)?.nome || '', cliN(t.clienteId)]),
        ]),
      );
    }
    if (tr.length) {
      setTimeout(
        () =>
          baixar(
            `notion-transferencias-${U.todayStr()}.csv`,
            csv([['Transferência', 'Banco Saída', 'Banco Entrada', 'Data', 'Realizado', 'Valor'], ...tr.map((t) => [t.nome, contaById(t.deId)?.nome || '', contaById(t.paraId)?.nome || '', t.data, t.realizado ? 'Yes' : 'No', num(t.valor)])]),
          ),
        400,
      );
    }
    if (marcar) {
      const ops = [];
      for (const t of tx) if (!t.noNotion) (t.noNotion = true), ops.push({ type: 'update', col: COLS.tx, id: t.id, data: { noNotion: true } });
      for (const t of tr) if (!t.noNotion) (t.noNotion = true), ops.push({ type: 'update', col: COLS.transf, id: t.id, data: { noNotion: true } });
      persist(db.batch(ops));
    }
    closeModal();
    toast(`${tx.length} lançamento(s) e ${tr.length} transferência(s) baixados.`);
    render();
  }

  // -------------------------------------------------------------------------
  // Importar (arquivo "financas-import" montado a partir do Notion)
  // -------------------------------------------------------------------------

  let planoImport = null;

  // Confere o arquivo campo a campo antes de mostrar ou gravar qualquer coisa:
  // só passa texto, número, data e cor no formato certo. O resto é descartado.
  function limpaImport(d) {
    const lista = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) : []);
    const txt = (v, max = 300) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
    const num = (v) => (Number.isFinite(Number(v)) ? Math.max(-1e12, Math.min(1e12, Number(v))) : 0);
    const dia = (v, padrao) => (Math.round(Number(v)) >= 1 && Math.round(Number(v)) <= 31 ? Math.round(Number(v)) : padrao);
    // Mês de 01 a 12 e dia de 01 a 31 (v60): data impossível no arquivo fica sem data.
    const dataOk = (v) => (typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v) ? v : null);
    const mesOk = (v) => (typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : null);
    const saldo = d.conferir && typeof d.conferir === 'object' ? d.conferir.saldoTotal : null;
    return {
      origem: txt(d.origem, 80),
      conferir: saldo != null && Number.isFinite(Number(saldo)) ? { saldoTotal: Number(saldo) } : null,
      contas: lista(d.contas)
        .map((c) => ({ nome: txt(c.nome), cor: corOk(c.cor), arquivada: !!c.arquivada, meta: num(c.meta) > 0 ? r2(num(c.meta)) : null, metaAte: mesOk(c.metaAte) ? c.metaAte : null, banco: bancoOk(c.banco), img: imgOk(c.img), moeda: moedaOk(c.moeda) }))
        .filter((c) => c.nome),
      cartoes: lista(d.cartoes)
        .map((k) => ({ nome: txt(k.nome), limite: Math.max(0, num(k.limite)), conta: txt(k.conta), fecha: dia(k.fecha, 3), venc: dia(k.venc, 10), cor: corOk(k.cor), banco: bancoOk(k.banco), img: imgOk(k.img) }))
        .filter((k) => k.nome),
      categorias: lista(d.categorias)
        .map((c) => ({ nome: txt(c.nome), grupo: GRUPOS.some(([g]) => g === c.grupo) ? c.grupo : 'variavel', limite: num(c.limite) > 0 ? r2(num(c.limite)) : null }))
        .filter((c) => c.nome),
      clientes: lista(d.clientes).map((c) => ({ nome: txt(c.nome), notion: txt(c.notion) })).filter((c) => c.nome),
      transacoes: lista(d.transacoes).map((t) => ({
        nome: txt(t.nome), tipo: t.tipo === 'entrada' ? 'entrada' : 'saida', valor: num(t.valor), data: dataOk(t.data), venc: dataOk(t.venc),
        conta: txt(t.conta), cartao: txt(t.cartao), categoria: txt(t.categoria), cliente: txt(t.cliente), realizado: !!t.realizado, obs: txt(t.obs, 2000),
      })),
      transferencias: lista(d.transferencias).map((t) => ({ nome: txt(t.nome), valor: num(t.valor), data: dataOk(t.data), de: txt(t.de), para: txt(t.para), realizado: !!t.realizado })),
      estimativas: lista(d.estimativas)
        .map((e) => ({ motivo: txt(e.motivo), valor: num(e.valor), dia: dia(e.dia, null), onde: e.onde === 'cartao' ? 'cartao' : 'conta', ultParcela: mesOk(e.ultParcela) }))
        .filter((e) => e.motivo),
    };
  }

  async function importar(data) {
    if (!S.fin) await load();
    const req = ['contas', 'transacoes'];
    if (!data || typeof data !== 'object' || req.some((k) => !Array.isArray(data[k]))) throw new Error('Arquivo de finanças incompleto.');
    data = limpaImport(data);
    if (!data.contas.length) throw new Error('Arquivo de finanças incompleto.');
    // Teto de quantidade: um arquivo gigante gastaria a cota do banco e pararia no meio.
    const totalImp = ['contas', 'cartoes', 'categorias', 'transacoes', 'transferencias', 'estimativas'].reduce((n, k) => n + (data[k]?.length || 0), 0);
    if (totalImp > 20000) throw new Error(`Arquivo grande demais: ${totalImp} registros (o limite é 20000 por vez). Divida em partes.`);
    // Conferência do saldo antes de gravar.
    const sal = Object.create(null);
    for (const t of data.transacoes) if (t.realizado && t.conta) sal[t.conta] = (sal[t.conta] || 0) + (t.tipo === 'entrada' ? 1 : -1) * t.valor;
    for (const t of data.transferencias || []) {
      if (!t.realizado) continue;
      sal[t.para] = (sal[t.para] || 0) + t.valor;
      sal[t.de] = (sal[t.de] || 0) - t.valor;
    }
    const total = r2(Object.values(sal).reduce((s, v) => s + v, 0));
    const achaCli = (nome) => S.clients.find((c) => norm(c.nome) === norm(nome));
    const clientes = (data.clientes || []).map((c) => ({ ...c, existe: !!achaCli(c.nome) }));
    const jaTem = F().tx.length + F().contas.length;
    planoImport = { data, total, clientes };
    const novos = clientes.filter((c) => !c.existe);
    const datas = data.transacoes.map((t) => t.data).filter(Boolean).sort();
    openModal(`<div class="modal-body fin-form">
      ${modalHead('Importar finanças')}
      <p class="muted sm">Origem: ${esc(data.origem || 'arquivo')}. Lançamentos de ${datas.length ? `${diaMes(datas[0])}/${anoDe(datas[0])} a ${diaMes(datas.at(-1))}/${anoDe(datas.at(-1))}` : '—'}.</p>
      <ul class="fin-contas imp-fin">
        <li><span class="grow">Lançamentos</span><strong>${data.transacoes.length}</strong></li>
        <li><span class="grow">Transferências</span><strong>${(data.transferencias || []).length}</strong></li>
        <li><span class="grow">Contas</span><strong>${data.contas.length}</strong></li>
        <li><span class="grow">Cartões</span><strong>${(data.cartoes || []).length}</strong></li>
        <li><span class="grow">Descrições</span><strong>${(data.categorias || []).length}</strong></li>
        <li><span class="grow">Gastos estimados</span><strong>${(data.estimativas || []).length}</strong></li>
        <li><span class="grow">Saldo total</span><strong>${brl(total)}</strong></li>
      </ul>
      ${data.conferir?.saldoTotal != null ? `<p class="note">${Math.abs(data.conferir.saldoTotal - total) < 0.01 ? '✓ O saldo bate com o de origem' : '⚠ O saldo não bate com o de origem'} (${brl(data.conferir.saldoTotal)}).</p>` : ''}
      <p class="muted sm">Clientes ligados: ${clientes.filter((c) => c.existe).length}.${novos.length ? ` Novos (entram como finalizados, só para o histórico): ${novos.map((c) => esc(c.nome)).join(', ')}.` : ''}</p>
      ${jaTem ? `<p class="note">Você já tem dados nas finanças. Importar vai <strong>substituir</strong> todas as contas, cartões e lançamentos atuais.</p>` : ''}
      <footer class="modal-actions"><span class="grow"></span>
        <button type="button" class="btn ghost" data-action="close-modal">Cancelar</button>
        <button type="button" class="btn ${jaTem ? 'danger' : 'primary'}" data-action="fin-import-ok">${jaTem ? 'Substituir e importar' : 'Importar'}</button></footer>
    </div>`);
  }

  async function aplicarImport() {
    const p = planoImport;
    if (!p) return;
    planoImport = null;
    const { data } = p;
    const ops = [];
    // Nome de cada conta de antes: os empréstimos (que ficam) passam para a conta nova de mesmo nome.
    const nomeConta = Object.fromEntries(F().contas.map((c) => [c.id, c.nome]));
    // O que existe sai (substituir), mas só depois de o novo estar gravado: se cair no meio, nada se perde.
    const apagar = [];
    for (const [k, col] of Object.entries(COLS)) if (k !== 'emp') for (const d of F()[k]) apagar.push({ type: 'delete', col, id: d.id });
    const id = {};
    const novo = (k, nome) => (id[`${k}:${nome}`] = U.newId());
    const ref = (k, nome) => (nome ? id[`${k}:${nome}`] || null : null);
    const fin = { contas: [], cartoes: [], cats: [], tx: [], transf: [], estim: [] };
    const add = (k, d) => {
      fin[k].push(d);
      ops.push({ type: 'set', col: COLS[k], id: d.id, data: d });
    };
    data.contas.forEach((c, ordem) =>
      add('contas', { id: novo('conta', c.nome), nome: c.nome, cor: c.cor || CORES[ordem % CORES.length], ordem, arquivada: !!c.arquivada, meta: c.meta || null, metaAte: (c.meta && c.metaAte) || null, banco: c.banco || null, img: c.img || null, moeda: c.moeda || null }),
    );
    (data.cartoes || []).forEach((k, ordem) =>
      add('cartoes', { id: novo('cartao', k.nome), nome: k.nome, limite: k.limite || 0, contaId: ref('conta', k.conta), fecha: k.fecha || 3, venc: k.venc || 10, cor: k.cor || CORES[0], banco: k.banco || null, img: k.img || null, ordem }),
    );
    (data.categorias || []).forEach((c, ordem) =>
      add('cats', { id: novo('cat', c.nome), nome: c.nome, grupo: c.grupo || 'variavel', ordem, limite: (c.grupo === 'fixo' || c.grupo === 'variavel') && c.limite ? c.limite : null }),
    );
    // Clientes: liga aos que já existem (pelo nome) e cria os que faltam como finalizados.
    const cliId = new Map();
    for (const c of p.clientes) {
      let cli = S.clients.find((x) => norm(x.nome) === norm(c.nome));
      if (!cli) {
        cli = { id: U.newId(), nome: c.nome, categoriaId: ctx.workCatId(), observacoes: 'Veio do financeiro do Notion.', status: 'finalizado', servicos: [], notionNome: c.notion || c.nome };
        S.clients.push(cli);
        ops.push({ type: 'set', col: 'clients', id: cli.id, data: cli });
      } else if (c.notion && cli.notionNome !== c.notion) {
        cli.notionNome = c.notion;
        ops.push({ type: 'update', col: 'clients', id: cli.id, data: { notionNome: c.notion } });
      }
      cliId.set(c.nome, cli.id);
    }
    const agora = Date.now();
    for (const t of data.transacoes) {
      add('tx', {
        id: U.newId(), nome: t.nome, tipo: t.tipo === 'entrada' ? 'entrada' : 'saida', valor: r2(t.valor), data: t.data, venc: t.venc || null,
        contaId: ref('conta', t.conta), cartaoId: ref('cartao', t.cartao), catId: ref('cat', t.categoria), clienteId: (t.cliente && cliId.get(t.cliente)) || null,
        realizado: !!t.realizado, obs: t.obs || null, noNotion: true, importado: true, criadoEm: agora,
      });
    }
    for (const t of data.transferencias || []) {
      add('transf', { id: U.newId(), nome: t.nome, valor: r2(t.valor), data: t.data, deId: ref('conta', t.de), paraId: ref('conta', t.para), realizado: !!t.realizado, noNotion: true });
    }
    for (const e of data.estimativas || []) add('estim', { id: U.newId(), motivo: e.motivo, valor: r2(e.valor), dia: e.dia || null, onde: e.onde || 'conta', ultParcela: e.ultParcela || null });
    // Empréstimos: a conta de cada um (e de cada abatimento) vira a conta nova com o mesmo nome.
    const novaConta = (cid) => ref('conta', nomeConta[cid]) || cid;
    for (const e of F().emp) {
      const contaId = novaConta(e.contaId);
      const abat = (e.abat || []).map((a) => ({ ...a, contaId: novaConta(a.contaId) }));
      if (contaId !== e.contaId || abat.some((a, i) => a.contaId !== e.abat[i].contaId)) ops.push({ type: 'update', col: COLS.emp, id: e.id, data: { contaId, abat } });
    }

    closeModal();
    toast('Importando… não feche o app.');
    try {
      await db.batch([...ops, ...apagar]);
    } catch (err) {
      console.error(err);
      toast('A importação falhou no meio. Abra Finanças de novo e importe outra vez.');
      S.fin = null;
      carregando = null;
      return render();
    }
    S.fin = null;
    carregando = null;
    await load(true);
    S.finTab = 'resumo';
    location.hash = '#/financas';
    toast(`Pronto: ${fin.tx.length} lançamentos importados. Saldo ${brlReal(r2(Object.values(saldos()).reduce((s, v) => s + v, 0)))}.`);
  }

  // Backup geral (JSON) inclui as finanças.
  async function backup() {
    if (!S.fin) await load();
    const { contas, cartoes, cats, tx, transf, estim, emp } = F();
    return { contas, cartoes, descricoes: cats, lancamentos: tx, transferencias: transf, estimativas: estim, emprestimos: emp };
  }

  // -------------------------------------------------------------------------
  // Ações e eventos
  // -------------------------------------------------------------------------

  const abreMeta = (c) => {
    openConta(c);
    setTimeout(() => document.querySelector('#modal [name="meta"]')?.focus(), 80);
  };
  const novoDoc = { tx: openTx, transf: openTransf, contas: openConta, cartoes: openCartao, cats: openCat, estim: openEstim, emp: openEmp };
  const achar = (k, id) => F()[k].find((x) => x.id === id);

  // O "+" abre o lançamento de qualquer tela: as finanças carregam antes, se ainda não tinham sido abertas.
  // Lançou pelo "+" estando em outra tela: sem a lista na frente, o aviso confirma que salvou.
  const fora = () => !location.hash.startsWith('#/financas');

  async function pronto() {
    if (!S.fin) await load();
    if (!S.fin) return false;
    if (F().contas.length) return true;
    closeModal();
    toast('Cadastre primeiro uma conta em Finanças.');
    if (!location.hash.startsWith('#/financas')) location.hash = '#/financas';
    return false;
  }

  const ACTIONS = {
    'fin-tab': ({ tab }) => {
      S.finTab = tab;
      render();
    },
    'fin-olho': () => {
      S.finOculto = !S.finOculto;
      try {
        if (S.finOculto) localStorage.setItem(OLHO_KEY, '1');
        else localStorage.removeItem(OLHO_KEY);
      } catch {}
      render();
    },
    'fin-mes': ({ n }) => {
      S.finMes = Number(n) ? U.addMonths(S.finMes, Number(n)) : U.todayStr().slice(0, 7);
      S.finSemana = null;
      S.finDia = null;
      render();
    },
    'fin-ir-mes': ({ mes }) => {
      if (!/^\d{4}-\d{2}$/.test(mes || '')) return;
      S.finMes = mes;
      S.finSemana = null;
      S.finDia = null;
      render();
    },
    'fin-semana': ({ n }) => {
      S.finSemana = U.addDays(S.finSemana, Number(n));
      S.finDia = null;
      render();
    },
    'fin-dia': ({ date }) => {
      S.finDia = S.finDia === date ? null : date;
      render();
    },
    'fin-hora-per': ({ per }) => {
      if (!PER_HORA.some((p) => p[0] === per)) return;
      S.finHoraPer = per;
      render();
    },
    'fin-hora-cj': ({ cli }) => openCompart(cli),
    // Abre as receitas do cliente no mesmo período da tela "Por hora".
    'fin-hora-cli': ({ cli }) => {
      const p = periodoHora();
      S.finF.receitas = {
        ...S.finF.receitas, cli, q: '', cat: '', multi: false, sel: {},
        ...(p.per === 'mes' ? { per: 'mes' } : { per: 'intervalo', de: p.de, ate: p.ate }),
      };
      S.finTab = 'receitas';
      render();
      scrollTo(0, 0);
    },
    'fin-mover': ({ kind }) => openMover(kind),
    'fin-multi': ({ kind }) => trocaMulti(kind),
    'fin-ms-abrir': ({ kind, campo }) => openMs(kind, campo),
    'fin-pizza-ver': ({ tipo, k }) => openPizza(tipo, k),
    'fin-ms-todos': ({ kind, campo, on }, el) => {
      // Com a busca preenchida, marca ou desmarca só os que aparecem.
      el.closest('[data-fin-ms]').querySelectorAll('.fin-ms-op:not([hidden]) [data-fin-m]').forEach((c) => (c.checked = on === '1'));
      marcaMs(kind, campo);
    },
    'fin-limpa': ({ kind }) => {
      S.finF[kind] = filtro0();
      render();
    },
    // Lançamento novo sempre começa com a data de hoje (mesmo olhando outro mês); para outra data, é só trocar no campo.
    'fin-new-tx': async ({ tipo }) => {
      if (!(await pronto())) return;
      viraMes();
      openTx({ tipo, data: U.todayStr() });
    },
    'fin-edit-tx': ({ id }) => {
      const t = achar('tx', id);
      if (t) openTx(t);
    },
    'fin-toggle': ({ id }) => {
      const t = achar('tx', id);
      if (!t) return;
      t.realizado = !t.realizado;
      persist(db.update(COLS.tx, id, { realizado: t.realizado }));
      render();
      const pop = document.querySelector('#modal[open] [data-pizza-pop]');
      if (pop) return openPizza(pop.dataset.pizzaPop, pop.dataset.k);
      if (document.querySelector('#modal[open]')) {
        const k = t.cartaoId && cartaoById(t.cartaoId);
        if (k) openFatura(k);
      }
    },
    'fin-new-transf': async () => {
      if (await pronto()) openTransf({ data: U.todayStr() });
    },
    'fin-edit-transf': ({ id }) => openTransf(achar('transf', id) || {}),
    'fin-new-conta': () => openBancos('conta', {}),
    // Metas: escolhe a conta (ou cria uma) e abre o formulário dela já no campo da meta.
    'fin-meta-nova': async () => {
      if (!(await pronto())) return;
      const cs = F().contas.filter((c) => !c.arquivada);
      if (!cs.length) return openBancos('conta', {});
      if (cs.length === 1) return abreMeta(cs[0]);
      openMetaNova();
    },
    'fin-meta-conta': ({ id }) => {
      const c = achar('contas', id);
      if (c) abreMeta(c);
    },
    // Converter: transferência entre uma conta em real e uma em outra moeda (o formulário pede os dois valores).
    'fin-converter': async () => {
      if (!(await pronto())) return;
      const cs = F().contas.filter((c) => !c.arquivada);
      if (!cs.some((c) => c.moeda)) return toast('Para converter, crie uma conta em dólar, euro ou libra.');
      openTransf({ nome: 'Conversão', data: U.todayStr(), deId: cs.find((c) => !c.moeda)?.id, paraId: cs.find((c) => c.moeda)?.id });
    },
    // A cotação fica em Ajustes > Finanças.
    'fin-cambio': () => {
      S.ajAba = 'fin';
      location.hash = '#/ajustes';
    },
    'fin-cot-agora': async () => {
      if (!navigator.onLine) return toast('Sem internet agora.');
      toast('Buscando a cotação…');
      const ok = await cotacaoDoDia(true);
      toast(ok ? 'Cotação atualizada.' : 'Não deu para buscar a cotação agora. Tente mais tarde.');
    },
    // Saldo total: escolher a moeda em que ele aparece.
    'fin-moeda-total': async () => {
      if (!(await pronto())) return;
      const total = emReais(saldos());
      const atual = moedaTotal() || 'BRL';
      openModal(`<div class="modal-body fin-form">
        ${modalHead('Mostrar o saldo em')}
        <div class="fin-mt">${MOEDAS.map((m) => {
          const ok = m[0] === 'BRL' || temCambio(m[0]);
          const on = m[0] === atual;
          return `<button type="button" class="fin-mt-b${on ? ' on' : ''}" data-action="fin-moeda-set" data-m="${m[0]}" aria-pressed="${on}" ${ok ? '' : 'disabled'}>
            <span class="fin-moeda-s">${esc(m[2])}</span><span class="grow">${esc(m[1])}</span>
            <strong>${!ok ? 'sem cotação' : m[0] === 'BRL' ? brl(total) : din(total / cambio(m[0]), m[0])}</strong></button>`;
        }).join('')}</div>
        <a href="#/ajustes" class="fin-mt-aj" data-action="aj-aba" data-aba="fin">${icon('edit')}Mudar a cotação</a>
      </div>`);
    },
    'fin-moeda-set': ({ m }) => {
      const v = m === 'BRL' ? 'BRL' : moedaOk(m);
      if (!v) return;
      S.profile.finMoedaTotal = v;
      persist(db.setProfile({ finMoedaTotal: v }));
      closeModal();
      render();
    },
    // Escolheu o banco na grade: abre o formulário (o nome já vem do banco quando está vazio ou era o do banco anterior).
    'fin-banco-set': ({ id }) => {
      const p = bancoPick;
      bancoPick = null;
      if (!p) return closeModal();
      const b = BANCO.get(id);
      const antes = bancoDe(p.dados);
      const d = { ...p.dados, banco: bancoOk(id) || 'outro', img: null };
      const nomeDe = (x) => (p.tipo === 'cartao' ? `Cartão ${x[1]}` : x[1]);
      if (b && (!String(d.nome || '').trim() || (antes && d.nome.trim() === nomeDe(antes)))) d.nome = nomeDe(b);
      (p.tipo === 'cartao' ? openCartao : openConta)(d);
    },
    // "Trocar" dentro do formulário: guarda o que já foi digitado e volta para a grade.
    'fin-banco-trocar': ({ tipo }, el) => {
      const form = el.closest('form');
      if (!form) return;
      const f = Object.fromEntries(new FormData(form));
      const cartao = tipo === 'cartao';
      const base = (form.dataset.id && achar(cartao ? 'cartoes' : 'contas', form.dataset.id)) || {};
      openBancos(
        cartao ? 'cartao' : 'conta',
        cartao
          ? { ...base, nome: f.nome || '', banco: f.banco || null, img: imgOk(f.img), limite: valorDe(f.limite) || 0, contaId: f.contaId || base.contaId, fecha: f.fecha, venc: f.venc, cor: f.cor || base.cor }
          : { ...base, nome: f.nome || '', banco: f.banco || null, img: imgOk(f.img), moeda: moedaOk(f.moeda), cor: f.cor || base.cor, meta: valorDe(f.meta) || null, metaAte: f.metaAte || null, arquivada: f.arquivada === 'on', saldoDigitado: f.saldo || '' },
      );
    },
    'fin-graf': ({ tipo }) => {
      S.finGraf = tipo === 'ganhos' ? 'ganhos' : 'gastos';
      render();
    },
    'fin-edit-conta': ({ id }) => openConta(achar('contas', id) || {}),
    'fin-new-cartao': () => (F().contas.length ? openBancos('cartao', { contaId: F().contas[0].id }) : toast('Cadastre antes a conta que paga a fatura.')),
    'fin-edit-cartao': ({ id }) => openCartao(achar('cartoes', id) || {}),
    'fin-new-cat': () => openCat({}),
    'fin-edit-cat': ({ id }) => openCat(achar('cats', id) || {}),
    'fin-new-estim': () => openEstim({}),
    'fin-edit-estim': ({ id }) => {
      const e = achar('estim', id) || {};
      return ehAssin(e) ? openAssin(e, deListaAssin()) : openEstim(e);
    },
    'fin-new-assin': ({ id }) => openAssin({ onde: 'cartao', cartaoId: (id && cartaoById(id) ? id : F().cartoes[0]?.id) || '' }, deListaAssin()),
    'fin-fat-volta': ({ id }) => {
      const k = cartaoById(id);
      if (k) openFatura(k);
    },
    'fin-assins': ({ id }) => {
      const k = cartaoById(id);
      if (k) openAssinCartao(k);
    },
    'fin-assin-fim': async ({ id }) => {
      const e = achar('estim', id);
      const k = e && cartaoById(e.cartaoId);
      if (!e) return;
      const ult = e.geradoAte || (k ? faturaPadrao(k) : U.todayStr().slice(0, 7));
      if (!(await ask(`Encerrar “${e.motivo}”? A última cobrança fica na fatura de ${mesCurto(ult)} e ela não entra mais nas próximas.`, 'Acabou', false))) return openAssin(e);
      e.ultParcela = ult;
      const ops = [{ type: 'update', col: COLS.estim, id, data: { ultParcela: ult } }];
      limpaDepois(e, ops);
      persist(db.batch(ops));
      toast(`${e.motivo} encerrada.`);
      if (k) openAssinCartao(k);
      else closeModal();
      render();
    },
    'fin-assin-volta': ({ id }) => {
      const e = achar('estim', id);
      if (!e) return;
      e.ultParcela = null;
      // Volta a lançar só a partir da fatura em uso, sem cobrar os meses em que ficou parada.
      const k = cartaoById(e.cartaoId);
      const antes = k && U.addMonths(faturaPadrao(k), -1);
      if (antes && e.geradoAte && e.geradoAte < antes) e.geradoAte = antes;
      persist(db.update(COLS.estim, id, { ultParcela: null, geradoAte: e.geradoAte || null }));
      geraAssinaturas();
      toast(`${e.motivo} voltou: entra de novo nas faturas.`);
      openAssin(e);
      render();
    },
    'fin-fatura': ({ id, mes }) => {
      const k = cartaoById(id);
      fatFiltro = { id: '', cat: '', ym: '' };
      if (k) openFatura(k, mes);
    },
    'fin-gasto-cartao': ({ id }) => {
      if (cartaoById(id)) openTx({ tipo: 'saida', cartaoId: id });
    },
    'fin-cats-mes': () => openCatsMes(),
    'fin-emps': () => openEmps(),
    'fin-quitados': () => openEmps(true),
    'fin-emp-novo': () => (F().contas.length ? openEmp({ contaId: F().contas.find((c) => !c.arquivada)?.id }) : toast('Cadastre antes uma conta.')),
    'fin-emp-edit': ({ id }) => openEmp(achar('emp', id) || {}),
    'fin-abater': ({ id }) => {
      const e = achar('emp', id);
      if (e) openAbater(e);
    },
    'fin-abat-del': async ({ id, i }) => {
      const e = achar('emp', id);
      const a = e?.abat?.[Number(i)];
      if (!a) return;
      if (!(await ask(`Desfazer o abatimento de ${brlReal(a.valor)} de ${diaMes(a.data)}?`, 'Desfazer', false))) return openEmp(e);
      e.abat = e.abat.filter((_, j) => j !== Number(i));
      persist(db.update(COLS.emp, e.id, { abat: e.abat }));
      render();
      openEmp(e);
    },
    'fin-item-add': () => {
      const form = document.querySelector('#modal form[data-form="fin-tx"]');
      if (form) addItem(form);
    },
    'fin-item-del': async ({ i }) => {
      const form = document.querySelector('#modal form[data-form="fin-tx"]');
      const t = form && F().tx.find((x) => x.id === form.dataset.id);
      if (!t?.itens?.length) return;
      const x = t.itens[Number(i)];
      if (!x) return;
      salvaItens(t, t.itens.filter((_, j) => j !== Number(i)), form);
      toast(`Gasto de ${brlReal(x.valor)} tirado. Total: ${brlReal(t.valor)}.`);
    },
    'fin-ext': ({ v }) => {
      S.finExt.tipo = v || '';
      S.finExt.n = 60;
      render();
    },
    'fin-ext-mais': () => {
      S.finExt.n += 100;
      render();
    },
    'fin-pagar': async ({ id, mes }) => {
      const k = cartaoById(id);
      if (!k) return;
      const ym = mes || S.finMes;
      const abertas = fatura(k, ym).filter((t) => !t.realizado);
      if (!abertas.length) return;
      // Pago de dentro da janela do cartão: a janela volta depois da confirmação.
      const volta = document.querySelector('#modal[open] [data-fat-lista]') ? () => openFatura(k, ym) : () => {};
      const conta = contaById(k.contaId)?.nome || 'a conta';
      if (!(await ask(`Pagar a fatura de ${mesCurto(ym)} do ${k.nome}? ${dinReal(somaK(k, abertas), moedaK(k))} saem de ${conta}.`, 'Pagar fatura', false))) return volta();
      // O dinheiro sai da conta que paga o cartão hoje (a das compras pode ser uma antiga).
      const pagaCom = k.contaId && contaById(k.contaId) ? k.contaId : null;
      for (const t of abertas) Object.assign(t, { realizado: true }, pagaCom ? { contaId: pagaCom } : {});
      persist(db.batch(abertas.map((t) => ({ type: 'update', col: COLS.tx, id: t.id, data: pagaCom ? { realizado: true, contaId: pagaCom } : { realizado: true } }))));
      toast('Fatura paga.');
      render();
      volta();
    },
    'fin-del': async ({ id, col }) => {
      const k = col || 'tx';
      const doc = achar(k, id);
      if (!doc) return closeModal();
      if (k === 'contas' && (F().tx.some((t) => t.contaId === id) || F().transf.some((t) => t.deId === id || t.paraId === id) || F().cartoes.some((c) => c.contaId === id) || F().emp.some((e) => e.contaId === id || (e.abat || []).some((a) => a.contaId === id)))) {
        return toast('Esta conta tem lançamentos. Marque “Arquivada” em vez de excluir.');
      }
      if (k === 'cartoes' && F().tx.some((t) => t.cartaoId === id)) return toast('Este cartão tem lançamentos e não pode ser excluído.');
      const nome = doc.nome || doc.motivo || 'este item';
      if (k === 'cats') {
        // Excluir não apaga: a descrição fica arquivada. O que já foi lançado continua com ela;
        // os lançamentos de depois de hoje e as contas fixas/assinaturas ficam sem descrição.
        if (!(await ask(`Excluir “${nome}”? O que já foi lançado até hoje continua com ela. Daqui para frente ela some das opções, e os lançamentos de depois de hoje e as contas fixas e assinaturas ficam sem descrição.`, 'Excluir'))) return openCat(doc);
        const hoje = U.todayStr();
        Object.assign(doc, { arquivada: true, arquivadaEm: hoje });
        const ops = [{ type: 'update', col: COLS.cats, id, data: { arquivada: true, arquivadaEm: hoje } }];
        for (const t of F().tx) {
          if (t.catId !== id || (t.dataCompra || t.data || '') <= hoje) continue;
          t.catId = null;
          ops.push({ type: 'update', col: COLS.tx, id: t.id, data: { catId: null } });
        }
        for (const e of F().estim) {
          if (e.catId !== id) continue;
          e.catId = null;
          ops.push({ type: 'update', col: COLS.estim, id: e.id, data: { catId: null } });
        }
        persist(db.batch(ops));
        toast(`“${nome}” excluída. O histórico continua com ela.`);
        return render();
      }
      if (k === 'emp' && recebido(doc) && !(await ask(`“${doc.nome}” já tem ${brlReal(recebido(doc))} abatido. Excluir apaga também esses recebimentos.`, 'Continuar'))) return openEmp(doc);
      if (!(await ask(`Excluir “${nome}”?`))) return openAgain(k, doc);
      F()[k] = F()[k].filter((x) => x !== doc);
      const ops = [{ type: 'delete', col: COLS[k], id }];
      // Descrição excluída: os lançamentos e estimativas que a usavam ficam "sem descrição" também no banco.
      if (k === 'cats') {
        for (const [lista, col] of [[F().tx, COLS.tx], [F().estim, COLS.estim]]) {
          for (const t of lista) {
            if (t.catId !== id) continue;
            t.catId = null;
            ops.push({ type: 'update', col, id: t.id, data: { catId: null } });
          }
        }
      }
      persist(db.batch(ops));
      render();
    },
    'fin-restaura-cat': ({ id }) => {
      const c = achar('cats', id);
      if (!c) return;
      Object.assign(c, { arquivada: false, arquivadaEm: null });
      persist(db.update(COLS.cats, id, { arquivada: false, arquivadaEm: null }));
      toast(`“${c.nome}” voltou para as opções.`);
      render();
    },
    'fin-export': () => openExport(),
    'fin-import-ok': () => aplicarImport(),
  };
  // Cartão da lista de assinaturas aberta agora (vazio se não veio de lá).
  const deListaAssin = () => document.querySelector('#modal [data-assin-k]')?.dataset.assinK || '';
  const openAgain = (k, doc) => (k === 'estim' && ehAssin(doc) ? openAssin(doc) : novoDoc[k]?.(doc));

  const FORMS = {
    'fin-tx': saveTx,
    'fin-transf': saveTransf,
    'fin-conta': saveConta,
    'fin-cartao': saveCartao,
    'fin-cat'(form) {
      const f = Object.fromEntries(new FormData(form));
      if (!f.nome.trim()) return;
      if (form.dataset.id && f.junta) return juntarCat(form.dataset.id, f.junta);
      const grupo = GRUPOS.some(([g]) => g === f.grupo) ? f.grupo : 'variavel';
      // O limite só vale para gasto (custo fixo ou variável).
      const limite = grupo === 'fixo' || grupo === 'variavel' ? valorDe(f.limite) : 0;
      salvaDoc('cats', form.dataset.id, { nome: f.nome.trim(), grupo, limite: limite > 0 && limite <= 1e12 ? r2(limite) : null });
    },
    async 'fin-mover'(form) {
      const para = form.elements.catId.value;
      const alvo = achar('cats', para);
      if (!alvo) return toast('Escolha a descrição.');
      const ts = filtrados(form.dataset.kind);
      const ops = moverCat(ts, [], para);
      if (ops.length) persist(db.batch(ops));
      closeModal();
      toast(ops.length ? `${ops.length} lançamento${ops.length === 1 ? '' : 's'} agora em “${alvo.nome}”.` : `Já estava tudo em “${alvo.nome}”.`);
      render();
    },
    'fin-estim'(form) {
      const f = Object.fromEntries(new FormData(form));
      const valor = valorDe(f.valor);
      if (!f.motivo.trim() || !(valor > 0)) return toast('Preencha o motivo e o valor.');
      salvaDoc('estim', form.dataset.id, { motivo: f.motivo.trim(), valor, dia: Number(f.dia) || null, onde: 'conta', ultParcela: f.ultParcela || null });
      F().estim.sort((a, b) => (a.dia || 99) - (b.dia || 99));
    },
    'fin-assin': saveAssin,
    'fin-emp': saveEmp,
    'fin-abater': saveAbater,
    'fin-export': doExport,
  };

  // Filtros: atualiza só a lista, para não perder o foco do campo de busca.
  let filtroTimer;
  function onFiltro(el) {
    const box = el.closest('[data-fin-kind]');
    if (!box) return false;
    const kind = box.dataset.finKind;
    if (!Object.hasOwn(S.finF, kind) || !Object.hasOwn(S.finF[kind], el.dataset.finF)) return false;
    S.finF[kind][el.dataset.finF] = el.value;
    if (el.dataset.finF === 'per') return render(), true;
    clearTimeout(filtroTimer);
    filtroTimer = setTimeout(() => atualizaLista(kind), el.type === 'search' ? 200 : 0);
    return true;
  }

  function onChange(el) {
    if (el.matches('[data-fin-f]')) return el.type !== 'search' && onFiltro(el);
    if (el.matches('[data-fin-m]')) return marcaMs(el.closest('[data-fin-kind]')?.dataset.finKind, el.dataset.finM), true;
    if (el.matches('[data-fin-tipo], [data-fin-onde], [data-fin-parcelas], [data-fin-assin]')) {
      syncTxForm(el.form);
      return true;
    }
    // Mudou o dia da compra: a fatura sugerida acompanha (só em lançamento novo).
    if (el.matches('[data-fin-compra]')) {
      const form = el.form;
      const k = form.elements.onde.value.startsWith('k:') && cartaoById(form.elements.onde.value.slice(2));
      if (k && !form.dataset.id && el.value) form.elements.fatura.innerHTML = faturaOptions(k, faturaPadrao(k, el.value));
      return true;
    }
    if (el.matches('[data-fin-fat-cat]')) {
      const k = cartaoById(el.dataset.finFatCat);
      fatFiltro = { ...fatFiltro, id: k?.id || '', cat: el.value };
      const box = document.querySelector('[data-fat-lista]');
      if (k && box) box.innerHTML = faturaLista(k);
      return true;
    }
    if (el.matches('[data-fin-transf]')) return syncTransf(el.form, el.dataset.finTransf), true;
    if (el.matches('[data-fin-moeda]')) {
      const m = moedaOk(el.value);
      el.form.querySelectorAll('[data-cot]').forEach((x) => (x.hidden = !m));
      return true;
    }
    // Cartão: trocou a conta que paga, o aviso da moeda acompanha.
    if (el.matches('[data-k-conta]')) {
      const h = el.form.querySelector('[data-k-moeda]');
      if (h) h.outerHTML = kMoedaHint(el.value);
      return true;
    }
    // Ajustes > Finanças: cotação digitada à mão.
    if (el.matches('[data-fin-cot]')) {
      const m = moedaOk(el.dataset.finCot);
      if (!m) return true;
      const v = cotDe(el.value);
      if (!el.value.trim()) {
        el.value = temCambio(m) ? fmtCot(cambio(m)) : '';
        return true;
      }
      if (!(v > 0 && v < 1e6)) {
        el.value = temCambio(m) ? fmtCot(cambio(m)) : '';
        toast('Digite um valor, ex.: 5,40');
        return true;
      }
      gravaCambio({ [m]: v });
      el.value = fmtCot(cambio(m));
      const q = document.querySelector('[data-cot-quando]');
      if (q) q.textContent = cotQuando();
      toast('Cotação salva.');
      return true;
    }
    if (el.matches('[data-fin-cot-auto]')) {
      S.profile.finCambioAuto = el.checked;
      persist(db.setProfile({ finCambioAuto: el.checked }));
      if (el.checked) cotacaoDoDia();
      return true;
    }
    // Tocou no selo dentro do formulário e escolheu uma imagem: troca só o campo do banco, sem perder o que já foi digitado.
    if (el.matches('[data-fin-banco-img]')) {
      const campo = el.closest('.bk-campo');
      const form = el.closest('form');
      fotoDoArquivo(el.files?.[0]).then((url) => {
        if (!url || !form || !campo?.isConnected) return;
        const e = form.elements;
        const tipo = campo.querySelector('[data-action="fin-banco-trocar"]')?.dataset.tipo === 'cartao' ? 'cartao' : 'conta';
        campo.outerHTML = bancoCampo({ banco: bancoOk(e.banco?.value) || 'outro', img: url, nome: e.nome?.value || '', cor: e.cor?.value }, tipo);
      });
      return true;
    }
    if (el.matches('[data-fin-hora]')) {
      if (diaOk(el.value)) S[el.dataset.finHora === 'ate' ? 'finHoraAte' : 'finHoraDe'] = el.value;
      // Trocou o começo para depois do fim (ou o contrário): o outro lado acompanha.
      if (diaOk(S.finHoraDe) && diaOk(S.finHoraAte) && S.finHoraDe > S.finHoraAte) S[el.dataset.finHora === 'ate' ? 'finHoraDe' : 'finHoraAte'] = el.value;
      render();
      return true;
    }
    if (el.matches('[data-fin-ext]')) {
      if (!['fonte', 'onde'].includes(el.dataset.finExt)) return true;
      S.finExt[el.dataset.finExt] = el.value;
      if (el.dataset.finExt === 'fonte') S.finExt.onde = '';
      S.finExt.n = 60;
      render();
      return true;
    }
    return false;
  }
  function onInput(el) {
    if (el.matches('[data-fin-f]') && el.type === 'search') return onFiltro(el);
    if (el.matches('[data-fin-ms-busca]')) {
      const q = norm(el.value.trim());
      el.closest('[data-fin-ms]').querySelectorAll('.fin-ms-op').forEach((o) => (o.hidden = !!q && !norm(o.textContent).includes(q)));
      return true;
    }
    if (el.matches('[data-fin-parcelas]')) return syncTxForm(el.form), true;
    if (el.matches('input[data-fin-transf]')) return syncTransf(el.form, el.dataset.finTransf), true;
    if (el.matches('[data-fin-banco-busca]')) {
      const q = norm(el.value.trim());
      const box = el.closest('.fin-bancos');
      box.querySelectorAll('.bk-op').forEach((o) => (o.hidden = !!q && !norm(o.textContent).includes(q)));
      box.querySelectorAll('.bk-sec').forEach((s) => (s.hidden = ![...s.querySelectorAll('.bk-op')].some((o) => !o.hidden)));
      return true;
    }
    return false;
  }

  return { view, depois: arrumar, ACTIONS, FORMS, onChange, onInput, importar, backup, cotacaoCard, cotacaoDoDia, reset: () => ((S.fin = null), (carregando = null)) };
}
