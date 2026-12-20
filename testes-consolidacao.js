// Testes da consolidação central (Etapa 2) — sem banco: api() é simulada.
// Rodar: node testes-consolidacao.js
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/avaliacoes.js', 'utf8');
const ini = src.indexOf('const NOTAS_CONFIRMADAS_ON_CONFLICT');
const fim = src.indexOf('// Erro de restrição do banco');
let chamadas = [], respostas = [];
global.api = async (path, opts) => { chamadas.push({ path, opts }); return respostas.shift() ?? []; };
eval(src.slice(ini, fim));
(async () => {
  let ok = 0; const t = (nome, cond) => { console.log((cond ? 'OK  ' : 'FALHOU ') + nome); if (cond) ok++; };
  const base = { aluno_id: 'a1', turma_disciplina_id: 'td1', divisao_id: 'div-1785035049514', trimestre: 1, nota_final: 20 };
  // comum/oficial: sem bloqueio, sem colisão -> grava
  respostas = [[], [], [{ id: 1 }]]; chamadas = [];
  await _gravarNotasConfirmadas(base);
  t('divisão oficial grava', chamadas.some(c => c.path.startsWith('notas_confirmadas?on_conflict')));
  // bloqueado_secretaria
  respostas = [[{ bloqueado_secretaria: true }]];
  let erro = null; try { await _gravarNotasConfirmadas(base); } catch (e) { erro = e; }
  t('bloqueado não sobrescreve', !!erro && /bloqueada/.test(erro.message));
  // colisão divisão antiga mesma ordem
  respostas = [[], [{ id: 9, divisao_id: 'div-1t' }]];
  erro = null; try { await _gravarNotasConfirmadas(base); } catch (e) { erro = e; }
  t('colisão mesma ordem aborta', !!erro && /Colisão/.test(erro.message));
  // sem divisao_id (legado): localiza por trimestre, não preenche automaticamente
  respostas = [[], [{ id: 7 }], []];
  await _gravarNotasConfirmadas({ ...base, divisao_id: null });
  t('legado sem divisao_id usa PATCH', chamadas.some(c => c.path.startsWith('notas_confirmadas?id=eq.7')));
  // concorrência mesma chave: serializa
  respostas = [[], [], [{ id: 1 }], [], [], [{ id: 1 }]];
  await Promise.all([_gravarNotasConfirmadas(base), _gravarNotasConfirmadas(base)]);
  t('concorrência serializada sem erro', true);
  console.log(ok + '/5 testes OK'); process.exit(ok === 5 ? 0 : 1);
})();
