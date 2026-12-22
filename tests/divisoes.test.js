// Testes do núcleo de divisões (simulados: api e DOM são stubs; NÃO tocam o banco).
// Uso: node tests/divisoes.test.js
const vm = require('vm'), fs = require('fs'), path = require('path');
const assert = require('assert');

let falhas = 0, total = 0;
const teste = async (nome, fn) => { total++; try { await fn(); console.log('  ok   ' + nome); } catch (e) { falhas++; console.log('  FALHA ' + nome + '\n       ' + e.message); } };

function novoContexto(apiImpl) {
  const avisos = [], erros = [];
  const ctx = vm.createContext({
    console: { warn: m => avisos.push(String(m)), error() {}, log() {} },
    api: apiImpl || (async () => { throw new Error('api não esperada'); }),
    document: { getElementById: () => null },
    mostrarErro: m => erros.push(m),
    Map, Set, Promise, Number, String, Array, Date, Math, Object, RegExp, encodeURIComponent
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'divisoes.js'), 'utf8'), ctx, { filename: 'divisoes.js' });
  return { ctx, avisos, erros, run: c => vm.runInContext(c, ctx) };
}

// Cenário: ids de divisão (3,1,2,9) NÃO coincidem com as ordens (1,2,3,4) — o caso de colisão.
const vinculos = [
  { parametro_id: 7, divisao_id: 3, ordem_divisao: 1, valor_divisao: 30, formula_calculo: 'soma', data_inicio: '2026-02-02', data_fim: '2026-05-08', divisoes: { id: 3, nome: '1º TRIMESTRE' } },
  { parametro_id: 7, divisao_id: 1, ordem_divisao: 2, valor_divisao: 30, formula_calculo: null,   data_inicio: '2026-05-11', data_fim: '2026-08-14', divisoes: { id: 1, nome: '2º TRIMESTRE' } },
  { parametro_id: 7, divisao_id: 2, ordem_divisao: 3, valor_divisao: 40, formula_calculo: 'media ponderada', data_inicio: '2026-08-17', data_fim: '2026-12-18', divisoes: { id: 2, nome: '3º TRIMESTRE' } },
  { parametro_id: 7, divisao_id: 9, ordem_divisao: 4, valor_divisao: null, formula_calculo: 'maior nota', data_inicio: null, data_fim: null, divisoes: { id: 9, nome: 'RECUPERAÇÃO FINAL', recuperacao_final: true } },
];
const apiMock = async p => {
  if (p.startsWith('matrizes_curriculares')) return [{ parametro_id: 7 }];
  if (p.startsWith('parametro_divisoes')) return vinculos;
  throw new Error('inesperado ' + p);
};
const turma = { id: 100, escola_id: 1, periodo_letivo_id: 2026 };

(async () => {
  console.log('divisoes.js');

  await teste('fórmula desconhecida OU ausente bloqueia o cálculo; soma e recuperação não bloqueiam', async () => {
    const t = novoContexto(apiMock);
    await t.run('divisoesGarantirDaTurma(' + JSON.stringify(turma) + ')');
    const st = i => t.run('divisaoFormulaStatus(divisoesTurmaAtiva()[' + i + ']).ok');
    assert.strictEqual(st(0), true);   // 'soma'
    assert.strictEqual(st(1), false);  // vazia: não configurada -> bloqueia
    assert.strictEqual(st(2), false);  // 'media ponderada' -> não suportada
    assert.strictEqual(st(3), true);   // recuperação não usa formula_calculo
    assert.strictEqual(t.run('divisaoFormulaNaoSuportada(divisoesTurmaAtiva()[2])'), true);
    assert.ok(/media ponderada/.test(t.run('divisaoFormulaMensagem(divisoesTurmaAtiva()[2])')));
    assert.ok(t.avisos.some(a => /media ponderada/.test(a)), 'fórmula desconhecida deve ir ao console');
    assert.ok(t.avisos.some(a => /ausente/.test(a)), 'fórmula ausente deve ir ao console');
  });
  await teste('colisão id×ordem: trimestre=3 resolve a divisão de ORDEM 3 (id 2), não a de id 3', async () => {
    const t = novoContexto(apiMock);
    await t.run('divisoesGarantirDaTurma(' + JSON.stringify(turma) + ')');
    t.run('var turmaAtiva = ' + JSON.stringify(turma));
    assert.strictEqual(t.run('divisaoPorValor(3).id'), 2);
    assert.strictEqual(t.run('divisaoPorValor(1).id'), 3);
    assert.strictEqual(t.run('divisaoPorValor(4).id'), 9);
    assert.strictEqual(t.run('divisaoDaTurmaPorOrdem(' + JSON.stringify(turma) + ', 2).id'), 1);
    // resolve por id quando não existe ordem igual
    assert.strictEqual(t.run('divisaoDaTurmaPorOrdem(' + JSON.stringify(turma) + ', 9).id'), 9);
  });
  await teste('probe de coluna: falha de rede NÃO é cacheada como "coluna inexistente"', async () => {
    let chamadas = 0, modo = 'rede';
    const t = novoContexto(async p => {
      chamadas++;
      if (modo === 'rede') throw new Error('Failed to fetch');
      return [];
    });
    assert.strictEqual(await t.run("divisoesColunaExiste('aulas')"), false);
    modo = 'ok';
    assert.strictEqual(await t.run("divisoesColunaExiste('aulas')"), true); // refez a verificação
    assert.strictEqual(await t.run("divisoesColunaExiste('aulas')"), true);
    assert.strictEqual(chamadas, 2, 'o resultado positivo deve ser cacheado');
  });
  await teste('probe de coluna: "does not exist" é cacheado como ausente (sem nova consulta)', async () => {
    let chamadas = 0;
    const t = novoContexto(async () => { chamadas++; throw new Error('Supabase erro 400: column aulas.divisao_id does not exist'); });
    assert.strictEqual(await t.run("divisoesColunaExiste('aulas')"), false);
    assert.strictEqual(await t.run("divisoesColunaExiste('aulas')"), false);
    assert.strictEqual(chamadas, 1);
  });
  await teste('divisoesComDivisaoId: só inclui divisao_id se a coluna existir', async () => {
    const com = novoContexto(async () => []);
    const r1 = await com.run("divisoesComDivisaoId('avaliacoes', {a:1}, {id:3})");
    assert.deepStrictEqual(JSON.parse(JSON.stringify(r1)), { a: 1, divisao_id: 3 });
    const sem = novoContexto(async () => { throw new Error('column avaliacoes.divisao_id does not exist'); });
    const r2 = await sem.run("divisoesComDivisaoId('avaliacoes', {a:1}, {id:3})");
    assert.deepStrictEqual(JSON.parse(JSON.stringify(r2)), { a: 1 });
  });
  await teste('recuperação: maior nota (55+75→75; 80+65→80; nulos)', async () => {
    const t = novoContexto();
    const f = (a, b) => t.run(`divisaoConsideraMaiorNota(${a}, ${b})`);
    assert.strictEqual(f(55, 75), 75); assert.strictEqual(f(80, 65), 80);
    assert.strictEqual(f(null, 70), 70); assert.strictEqual(f(60, null), 60);
    assert.strictEqual(f(null, null), null); assert.strictEqual(f(0, 0), 0);
  });
  await teste('resultado com recuperação = max(base, rec) + paralela da rec (igual ao lançamento)', async () => {
    const t = novoContexto();
    const f = (a, b, c) => t.run(`divisaoResultadoComRecuperacao(${a}, ${b}, ${c})`);
    assert.strictEqual(f(50, 40, 15), 65);   // base vence; paralela soma depois
    assert.strictEqual(f(55, 75, 0), 75);
    assert.strictEqual(f(80, 65, 0), 80);
    assert.strictEqual(f(50, 0, 0), 50);     // sem recuperação lançada
    assert.strictEqual(f(50, 0, 5), 55);
  });
  await teste('resumo anual: recuperação final não soma; substitui só se maior; não entra no esperado', async () => {
    const t = novoContexto(apiMock);
    await t.run('divisoesGarantirDaTurma(' + JSON.stringify(turma) + ')');
    const r = t.run('divisoesResumoAnual(null, {1:20, 2:25, 3:30, 4:null})');
    assert.strictEqual(r.total, 75); assert.strictEqual(r.esperado, 100);
    const r2 = t.run('divisoesResumoAnual(null, {1:20, 2:25, 3:30, 4:90})');
    assert.strictEqual(r2.total, 90); assert.strictEqual(r2.esperado, 100);
    const r3 = t.run('divisoesResumoAnual(null, {1:20, 2:25, 3:30, 4:60})');
    assert.strictEqual(r3.total, 75);
  });
  await teste('divisão sem vigência não entra no calendário nem como "divisão do dia"', async () => {
    const t = novoContexto(apiMock);
    await t.run('divisoesGarantirDaTurma(' + JSON.stringify(turma) + ')');
    t.run('var turmaAtiva = ' + JSON.stringify(turma));
    assert.strictEqual(t.run("divisaoDoDia('2026-06-01').id"), 1);
    assert.strictEqual(t.run("divisaoDoDia('2027-01-10')"), null);
  });

  await teste('nome da recuperação acompanha o tipo da divisão (sem paralela/trimestral fixo)', async () => {
    const t = novoContexto(apiMock);
    await t.run('divisoesGarantirDaTurma(' + JSON.stringify(turma) + ')');
    assert.strictEqual(t.run('divisaoNomeRecuperacao(divisoesTurmaAtiva()[0])'), 'Recuperação trimestral');
    assert.strictEqual(t.run('divisaoNomeRecuperacao(divisoesTurmaAtiva()[3])'), 'Recuperação final');
    assert.strictEqual(t.run("divisaoNomeRecuperacao({ nome: '1º BIMESTRE' })"), 'Recuperação bimestral');
    assert.strictEqual(t.run("divisaoNomeRecuperacao({ nome: '2º Semestre' })"), 'Recuperação semestral');
    assert.strictEqual(t.run("divisaoNomeRecuperacao({ tipo: 'bimestral', nome: '1ª Etapa' })"), 'Recuperação bimestral');
    const sem = novoContexto();
    assert.strictEqual(sem.run("divisaoNomeRecuperacao({ nome: '1ª Unidade' })"), 'Recuperação');
    assert.strictEqual(sem.run('divisaoNomeRecuperacao(null)'), 'Recuperação');
  });

  console.log(`\n${total - falhas}/${total} testes passaram`);
  process.exit(falhas ? 1 : 0);
})();
