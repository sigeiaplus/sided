// Regra de dois anos letivos no SIDEGE. Uso: node tests/ano-letivo.test.js
const assert = require('assert');
const {
  anoLetivoEhEncerrado, vinculoVigenteEm, escolherAnoLetivoPadrao,
  turmaDoAnoSelecionado, normalizarDisciplinaAno,
} = require('../ano-letivo.js');

const p2026 = { id: '2026', ano_administrativo: 2026, situacao: 'Encerrado', data_inicial: '2026-02-04', data_final: '2026-12-23' };
const p2027 = { id: '2027', ano_administrativo: 2027, situacao: 'Ativo', data_inicial: '2027-02-03', data_final: '2027-12-17' };

// Antes do início e depois do término, vínculo não opera no ano ativo.
assert.strictEqual(vinculoVigenteEm('2027-02-03', '2027-12-17', '2027-02-02'), false);
assert.strictEqual(vinculoVigenteEm('2027-02-03', '2027-12-17', '2027-02-03'), true);
assert.strictEqual(vinculoVigenteEm('2026-02-04', '2026-12-23', '2026-12-24'), false);
assert.strictEqual(vinculoVigenteEm(null, null, '2026-12-24'), true);

// Padrão: ano ativo já começado; salvo continua valendo para consultar histórico.
assert.strictEqual(escolherAnoLetivoPadrao([p2027, p2026], '2027-03-01', null).id, '2027');
assert.strictEqual(escolherAnoLetivoPadrao([p2027, p2026], '2027-03-01', '2026').id, '2026');
assert.strictEqual(anoLetivoEhEncerrado(p2026), true);

// Turma só no ano selecionado; legada sem ano não vira histórico encerrado.
assert.strictEqual(turmaDoAnoSelecionado({ periodo_letivo_id: '2026' }, p2027), false);
assert.strictEqual(turmaDoAnoSelecionado({ periodo_letivo_id: '2026' }, p2026), true);
assert.strictEqual(turmaDoAnoSelecionado({ periodo_letivo_id: null }, p2027), true);
assert.strictEqual(turmaDoAnoSelecionado({ periodo_letivo_id: null }, p2026), false);

assert.strictEqual(normalizarDisciplinaAno('Artes'), normalizarDisciplinaAno('ARTE'));
assert.strictEqual(normalizarDisciplinaAno('Língua Portuguesa'), 'PORTUGUES');

console.log('ano-letivo: ok');
