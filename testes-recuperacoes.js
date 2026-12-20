const { calcularRecuperacao, calcularRecuperacaoFinal, validarInclusaoManual } = require('./recuperacoes.js');
let ok = 0; const t = (n, c) => { console.log((c ? 'OK  ' : 'FALHOU ') + n); if (c) ok++; };
t('maior que original', calcularRecuperacao({ notaOriginal: 10, notaRecuperacao: 18 }).considerada === 18);
t('menor que original mantém', calcularRecuperacao({ notaOriginal: 20, notaRecuperacao: 12 }).considerada === 20);
t('iguais', calcularRecuperacao({ notaOriginal: 15, notaRecuperacao: 15 }).considerada === 15);
t('sem original pendente', calcularRecuperacao({ notaOriginal: null, notaRecuperacao: 15 }).situacao === 'pendente');
t('cancelada volta original', calcularRecuperacao({ notaOriginal: 10, notaRecuperacao: 18, situacao: 'cancelada' }).considerada === 10);
t('sem nota válida pendente', calcularRecuperacao({ notaOriginal: 10, notaRecuperacao: null }).situacao === 'pendente');
let e = null; try { validarInclusaoManual({ origem: 'manual', justificativa: '' }); } catch (x) { e = x; }
t('manual exige justificativa', !!e);
t('final >=65 APV sem somar', calcularRecuperacaoFinal({ notaAnual: 50, notaRecuperacao: 70 }).resultado === 'APV');
t('final <65 REP', calcularRecuperacaoFinal({ notaAnual: 50, notaRecuperacao: 60 }).resultado === 'REP');
console.log(ok + '/9 testes OK'); process.exit(ok === 9 ? 0 : 1);
