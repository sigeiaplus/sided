// Teste do indicador "Notas registradas X/Y" do fechamento de divisão (card da turma).
// Executa a função REAL carregarDadosFechamento (fechamento.js), carregando state.js, helpers.js,
// divisoes.js e fechamento.js no mesmo contexto, e lê ftResultados[i].p. api/DOM são stubs; NÃO toca o banco.
// Uso: node tests/fechamento.test.js
const vm = require('vm'), fs = require('fs'), path = require('path');
const assert = require('assert');

let falhas = 0, total = 0;
const teste = async (nome, fn) => { total++; try { await fn(); console.log('  ok   ' + nome); } catch (e) { falhas++; console.log('  FALHA ' + nome + '\n       ' + e.message); } };

const RAIZ = path.join(__dirname, '..');
const vinculos = [
  { parametro_id: 7, divisao_id: 5, ordem_divisao: 1, valor_divisao: 30, formula_calculo: 'soma', data_inicio: '2026-02-02', data_fim: '2026-06-30', divisoes: { id: 5, nome: '1º TRIMESTRE' } },
];
const turma = { id: 100, nome: '8 ANO', ano: '8º Ano', turno: 'NOITE', nivel: 'Fundamental II', codigo: '1', escola_id: 1, periodo_letivo_id: 2026 };

function montar({ avaliacoes, notas }) {
  const el = {};
  const elem = id => el[id] || (el[id] = { style: {}, innerHTML: '', textContent: '', classList: { add() {}, remove() {} } });
  const api = async p => {
    if (p.startsWith('matrizes_curriculares')) return [{ parametro_id: 7 }];
    if (p.startsWith('parametro_divisoes')) return vinculos;
    if (p.startsWith('trimestres_fechados')) return [];
    if (p.startsWith('alunos?turma_id')) return [{ id: 1 }, { id: 2 }];
    if (p.startsWith('aulas?')) return [{ id: 1 }];
    if (p.startsWith('chamadas?')) return [{ aula_id: 1 }];
    if (p.startsWith('avaliacoes?')) {
      // a consulta real filtra tipo=eq.normal (recuperação não vem)
      return avaliacoes.filter(a => !/tipo=eq\.normal/.test(p) || a.tipo === 'normal');
    }
    if (p.startsWith('notas?avaliacao_id=in.(')) {
      const ids = p.match(/in\.\(([^)]*)\)/)[1].split(',').map(Number);
      return notas.filter(n => ids.includes(n.avaliacao_id));
    }
    throw new Error('api não esperada: ' + p);
  };
  const ctx = vm.createContext({
    console: { warn() {}, error: (...a) => { throw new Error('erro na app: ' + a.join(' ')); }, log() {} },
    api, document: { getElementById: elem, querySelectorAll: () => [], querySelector: () => null },
    window: {}, sessionStorage: { getItem: () => null }, localStorage: { getItem: () => null, setItem() {} },
    mostrarErro() {}, mostrarToast() {},
    Map, Set, Promise, Number, String, Array, Date, Math, Object, RegExp, JSON, parseInt, encodeURIComponent
  });
  for (const f of ['state.js', 'helpers.js', 'divisoes.js', 'fechamento.js']) {
    vm.runInContext(fs.readFileSync(path.join(RAIZ, f), 'utf8'), ctx, { filename: f });
  }
  const run = c => vm.runInContext(c, ctx);
  run('renderFechamentoCategoria = () => {}; resetChipFt = () => {}; ativarChipFt = () => {};');
  ctx.__td = [{ id: 55, disciplinas: { id: 3, nome: 'CIENCIAS' }, turmas: turma }];
  run('var todasTurmaDisciplinas = __td;');
  return {
    // chama a função real e devolve o resumo "p" da turma
    resumo: async () => { await run("carregarDadosFechamento({ id: 9 }, 1)"); const r = run('ftResultados')[0]; return { ...r.p, status: r.status }; }
  };
}

const aval = (id, pontos, extra = {}) => ({ id, nome: 'Av ' + id, tipo: 'normal', pontos, ...extra });
const nota = (avaliacao_id, aluno_id, n = 5, extra = {}) => ({ avaliacao_id, aluno_id, nota: n, recuperacao_paralela: null, nao_realizado: false, ...extra });
const completa = id => [nota(id, 1), nota(id, 2)];
const nfLinhas = (id, final = 30) => [nota(id, 1, 30, { recuperacao_paralela: final }), nota(id, 2, 30, { recuperacao_paralela: final })];
const NF = id => aval(id, 1, { nome: '__NOTA_FINAL__Nota Final' });

(async () => {
  console.log('fechamento "Notas registradas X/Y" (carregarDadosFechamento)');

  await teste('normais completas somam; pendente (1 de 2 alunos) não soma', async () => {
    const t = montar({ avaliacoes: [aval(1, 10), aval(2, 10)], notas: [...completa(1), nota(2, 1)] });
    const p = await t.resumo();
    assert.strictEqual(p.pontosLancados, 10); assert.strictEqual(p.maxPontosTri, 30); assert.strictEqual(p.temPendNotas, true);
  });

  await teste('Nota Final registrada CONTA sem ultrapassar o limite (25 + 5 + NF = 30/30, não 60)', async () => {
    const t = montar({ avaliacoes: [aval(1, 25), aval(2, 5), NF(3)], notas: [...completa(1), ...completa(2), ...nfLinhas(3)] });
    const p = await t.resumo();
    assert.strictEqual(p.pontosLancados, 30); assert.strictEqual(p.temPendNotas, false);
  });

  await teste('Nota Final registrada sozinha conta: 30/30 e divisão sem pendência de notas', async () => {
    const t = montar({ avaliacoes: [NF(1)], notas: nfLinhas(1, 27) });
    const p = await t.resumo();
    assert.strictEqual(p.pontosLancados, 30); assert.strictEqual(p.temPendNotas, false); assert.strictEqual(p.status, 'apta');
  });

  await teste('Nota Final sem valor final lançado NÃO conta (0/30, pendência)', async () => {
    const t = montar({ avaliacoes: [NF(1)], notas: [nota(1, 1, 10), nota(1, 2, 10)] });
    const p = await t.resumo();
    assert.strictEqual(p.pontosLancados, 0); assert.strictEqual(p.temPendNotas, true); assert.strictEqual(p.status, 'pendencia');
  });

  await teste('Nota Final lançada só para parte dos alunos, ou de aluno fora da turma, NÃO conta', async () => {
    const t = montar({ avaliacoes: [NF(1)], notas: [nota(1, 1, 30, { recuperacao_paralela: 28 }), nota(1, 99, 30, { recuperacao_paralela: 28 })] });
    assert.strictEqual((await t.resumo()).pontosLancados, 0);
  });

  await teste('teto: normais registradas além do total ficam em 30/30', async () => {
    const t = montar({ avaliacoes: [aval(1, 20), aval(2, 20)], notas: [...completa(1), ...completa(2)] });
    const p = await t.resumo();
    assert.strictEqual(p.pontosLancados, 30); assert.strictEqual(p.temPendNotas, false);
  });

  await teste('recuperação registrada NÃO conta', async () => {
    const t = montar({ avaliacoes: [aval(1, 10), aval(2, 10, { tipo: 'recuperacao' })], notas: [...completa(1), ...completa(2)] });
    assert.strictEqual((await t.resumo()).pontosLancados, 10);
  });

  console.log(`\n${total - falhas}/${total} testes passaram`);
  process.exit(falhas ? 1 : 0);
})();
