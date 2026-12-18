// Teste do indicador "X de Y" da tela de Avaliações (pontos lançados / pontuação da divisão).
// Executa a função REAL da aplicação — carregarAvaliacoes (avaliacoes.js) — carregando
// state.js, helpers.js, divisoes.js e avaliacoes.js no mesmo contexto, e lê o texto que ela
// grava em #counter-notas. api/DOM são stubs; NÃO toca o banco.
// Uso: node tests/contador.test.js
const vm = require('vm'), fs = require('fs'), path = require('path');
const assert = require('assert');

let falhas = 0, total = 0;
const teste = async (nome, fn) => { total++; try { await fn(); console.log('  ok   ' + nome); } catch (e) { falhas++; console.log('  FALHA ' + nome + '\n       ' + e.message); } };

const RAIZ = path.join(__dirname, '..');

// Divisões (ids ≠ ordens de propósito): 1º TRIMESTRE (ordem 1, 30 pts), 2º (ordem 2, 30 pts)
// e RECUPERAÇÃO FINAL / EII (ordem 3, sem pontuação própria).
const vinculos = [
  { parametro_id: 7, divisao_id: 5, ordem_divisao: 1, valor_divisao: 30, formula_calculo: 'soma', data_inicio: '2026-02-02', data_fim: '2026-06-30', divisoes: { id: 5, nome: '1º TRIMESTRE' } },
  { parametro_id: 7, divisao_id: 6, ordem_divisao: 2, valor_divisao: 30, formula_calculo: 'soma', data_inicio: '2026-07-01', data_fim: '2026-12-18', divisoes: { id: 6, nome: '2º TRIMESTRE' } },
  { parametro_id: 7, divisao_id: 9, ordem_divisao: 3, valor_divisao: null, formula_calculo: 'maior nota', data_inicio: null, data_fim: null, divisoes: { id: 9, nome: 'EII - ESTUDOS INDEPENDENTES', recuperacao_final: true } },
];

// Cenário: 2 alunos na turma. `avaliacoes` e `notas` definem o que a "API" devolve.
function montar({ avaliacoes, notas, nivel = 'Fundamental II', tri = '1', discFiltro = null }) {
  const el = { 'counter-notas': { textContent: '' }, 'sel-aval-tri': { value: String(tri) } };
  const consultasNotas = [];
  const api = async p => {
    if (p.startsWith('matrizes_curriculares')) return [{ parametro_id: 7 }];
    if (p.startsWith('parametro_divisoes')) return vinculos;
    if (p.startsWith('notas?avaliacao_id=in.(')) {
      consultasNotas.push(p);
      const ids = p.match(/in\.\(([^)]*)\)/)[1].split(',').map(Number);
      return notas.filter(n => ids.includes(n.avaliacao_id));
    }
    throw new Error('api não esperada: ' + p);
  };
  const renders = [];
  const ctx = vm.createContext({
    console: { warn() {}, error() {}, log() {} },
    api, apiCached: async () => avaliacoes,
    document: { getElementById: id => el[id] || null },
    window: {}, sessionStorage: { getItem: () => null }, localStorage: { getItem: () => null, setItem() {} },
    mostrarErro() {}, mostrarToast() {},
    Map, Set, Promise, Number, String, Array, Date, Math, Object, RegExp, JSON, parseInt, encodeURIComponent
  });
  for (const f of ['state.js', 'helpers.js', 'divisoes.js', 'avaliacoes.js']) {
    vm.runInContext(fs.readFileSync(path.join(RAIZ, f), 'utf8'), ctx, { filename: f });
  }
  const run = c => vm.runInContext(c, ctx);
  // Só a renderização da lista é substituída (não faz parte do contador).
  run('renderAvaliacoes = function (l, c, t) { __renders.push({ cont: c, total: t }); }');
  ctx.__renders = renders;
  run(`turmaAtiva = ${JSON.stringify({ id: 100, escola_id: 1, periodo_letivo_id: 2026, nivel })};
       turmaDisciplinaAtiva = { id: 55 };
       alunosTurma = [{ id: 1 }, { id: 2 }];
       avalDiscFiltro = ${JSON.stringify(discFiltro)};`);
  return {
    // chama a função real e devolve o texto do contador
    contador: async () => { await run('carregarAvaliacoes()'); return el['counter-notas'].textContent; },
    run, renders, consultasNotas
  };
}

const aval = (id, pontos, extra = {}) => ({ id, nome: 'Av ' + id, tipo: 'normal', trimestre: 1, pontos, disciplina: null, ...extra });
const nota = (avaliacao_id, aluno_id, n = 5, extra = {}) => ({ avaliacao_id, aluno_id, nota: n, recuperacao_paralela: null, nao_realizado: false, ...extra });
// Nota Final: `nota` guarda a soma de referência; o valor final lançado fica em recuperacao_paralela.
const nfLinhas = (id, final = 30, soma = 30) => [nota(id, 1, soma, { recuperacao_paralela: final }), nota(id, 2, soma, { recuperacao_paralela: final })];
const NF = (id, extra = {}) => aval(id, 1, { nome: '__NOTA_FINAL__Nota Final', ...extra });
const completa = (id, n = 5) => [nota(id, 1, n), nota(id, 2, n)];

(async () => {
  console.log('contador X de Y (carregarAvaliacoes)');

  await teste('avaliações normais registradas por todos os alunos somam; "não realizado" conta como registrado', async () => {
    const t = montar({
      avaliacoes: [aval(1, 10), aval(2, 5)],
      notas: [...completa(1), nota(2, 1, null, { nao_realizado: true }), nota(2, 2, null, { nao_realizado: true })]
    });
    assert.strictEqual(await t.contador(), '15 de 30');
  });

  await teste('avaliação pendente (nem todos os alunos registrados ou sem nota) não soma', async () => {
    const t = montar({
      avaliacoes: [aval(1, 10), aval(2, 10), aval(3, 10), aval(4, 10)],
      notas: [
        ...completa(1),
        nota(2, 1),                                   // só 1 de 2 alunos
        nota(3, 1, null), nota(3, 2, null),           // linhas existem, mas sem nota e sem N.R.
        // avaliação 4: nenhuma linha
      ]
    });
    assert.strictEqual(await t.contador(), '10 de 30');
  });

  await teste('Nota Final registrada CONTA, mas nunca ultrapassa o limite da divisão (25 + 5 + NF 30 = 30 de 30, não 60)', async () => {
    const t = montar({
      avaliacoes: [aval(1, 25), aval(2, 5), NF(3)],
      notas: [...completa(1), ...completa(2), ...nfLinhas(3, 30)]
    });
    assert.strictEqual(await t.contador(), '30 de 30');
    assert.strictEqual(t.run('window._pontosLancadosPorTri[1].pontosLancados'), 30);
  });

  await teste('Nota Final registrada sozinha conta (divisão lançada pela Nota Final)', async () => {
    const t = montar({ avaliacoes: [NF(1)], notas: nfLinhas(1, 27) });
    assert.strictEqual(await t.contador(), '30 de 30');
  });

  await teste('Nota Final + normais parciais: continua limitado ao total (10 + NF = 30 de 30)', async () => {
    const t = montar({ avaliacoes: [aval(1, 10), NF(2)], notas: [...completa(1), ...nfLinhas(2, 28)] });
    assert.strictEqual(await t.contador(), '30 de 30');
  });

  await teste('Nota Final sem valor final lançado (só a soma de referência) NÃO conta', async () => {
    const t = montar({
      avaliacoes: [aval(1, 10), NF(2)],
      notas: [...completa(1), nota(2, 1, 10), nota(2, 2, 10)]       // recuperacao_paralela null
    });
    assert.strictEqual(await t.contador(), '10 de 30');
  });

  await teste('Nota Final lançada só para parte dos alunos NÃO conta', async () => {
    const t = montar({
      avaliacoes: [aval(1, 10), NF(2)],
      notas: [...completa(1), nota(2, 1, 10, { recuperacao_paralela: 25 }), nota(2, 2, 10)]
    });
    assert.strictEqual(await t.contador(), '10 de 30');
  });

  await teste('Nota Final de outra divisão não conta na divisão selecionada', async () => {
    const t = montar({
      avaliacoes: [aval(1, 10), NF(2, { trimestre: 2 })],
      notas: [...completa(1), ...nfLinhas(2, 30)]
    });
    assert.strictEqual(await t.contador(), '10 de 30');
  });

  await teste('recuperação da divisão completa NÃO é contada', async () => {
    const t = montar({
      avaliacoes: [aval(1, 10), aval(2, 10, { tipo: 'recuperacao' })],
      notas: [...completa(1), ...completa(2, 9)]
    });
    assert.strictEqual(await t.contador(), '10 de 30');
  });

  await teste('EII: avaliações da divisão de recuperação final não entram no contador das outras divisões', async () => {
    const t = montar({
      avaliacoes: [aval(1, 10), aval(2, 30, { trimestre: 3, tipo: 'recuperacao' })],
      notas: [...completa(1), ...completa(2, 28)]
    });
    assert.strictEqual(await t.contador(), '10 de 30');
  });

  await teste('EII selecionada: nada é contado e a pontuação é "—" (divisão sem valor), sem dividir/duplicar', async () => {
    const t = montar({
      tri: 3,
      avaliacoes: [aval(1, 10), aval(2, 30, { trimestre: 3, tipo: 'recuperacao' })],
      notas: [...completa(1), ...completa(2, 28)]
    });
    assert.strictEqual(await t.contador(), '0 de —');
  });

  await teste('sem contagem duplicada: normal + recuperação + EII (Nota Final sem valor final) = só a normal, uma vez', async () => {
    const t = montar({
      avaliacoes: [
        aval(1, 10),
        NF(2),
        aval(3, 10, { tipo: 'recuperacao' }),
        aval(4, 30, { trimestre: 3, tipo: 'recuperacao' }),
        aval(5, 5),                                           // normal pendente (1 de 2)
      ],
      notas: [...completa(1), ...completa(2, 30), ...completa(3, 9), ...completa(4, 28), nota(5, 1)]   // NF: nota=soma, sem valor final
    });
    assert.strictEqual(await t.contador(), '10 de 30');
    // o valor também vai ao estado global usado por fechar divisão, sem duplicar
    assert.strictEqual(t.run('window._pontosLancadosPorTri[1].pontosLancados'), 10);
    assert.strictEqual(t.run('window._pontosLancadosPorTri[1].maxEsperado'), 30);
    // chamada repetida não acumula (idempotente)
    assert.strictEqual(await t.contador(), '10 de 30');
    assert.strictEqual(t.run('window._pontosLancadosPorTri[1].pontosLancados'), 10);
  });

  await teste('notas de alunos fora da turma não contam como registro', async () => {
    const t = montar({
      avaliacoes: [aval(1, 10)],
      notas: [nota(1, 1), nota(1, 99)]                       // aluno 99 não é da turma
    });
    assert.strictEqual(await t.contador(), '0 de 30');
  });

  await teste('divisão de outro trimestre não entra no contador da divisão selecionada', async () => {
    const t = montar({
      tri: 2,
      avaliacoes: [aval(1, 10), aval(2, 8, { trimestre: 2 })],
      notas: [...completa(1), ...completa(2)]
    });
    assert.strictEqual(await t.contador(), '8 de 30');
  });

  await teste('teto: soma não ultrapassa a pontuação da divisão', async () => {
    const t = montar({
      avaliacoes: [aval(1, 20), aval(2, 20)],
      notas: [...completa(1), ...completa(2)]
    });
    assert.strictEqual(await t.contador(), '20 de 30');
  });

  await teste('Fundamental I: filtro de disciplina conta só a disciplina ativa (recuperação fora; Nota Final só com valor final)', async () => {
    const t = montar({
      nivel: 'Fundamental I', discFiltro: 'PORTUGUES',
      avaliacoes: [
        aval(1, 10, { disciplina: 'PORTUGUES' }),
        aval(2, 10, { disciplina: 'MATEMATICA' }),
        aval(3, 10, { disciplina: 'PORTUGUES', tipo: 'recuperacao' }),
        NF(4, { disciplina: 'PORTUGUES' }),
      ],
      notas: [...completa(1), ...completa(2), ...completa(3), ...completa(4, 25)]
    });
    assert.strictEqual(await t.contador(), '10 de 30');
  });

  console.log(`\n${total - falhas}/${total} testes passaram`);
  process.exit(falhas ? 1 : 0);
})();
