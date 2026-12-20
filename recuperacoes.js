// recuperacoes.js — Etapa 4 (SIDED): recuperação por divisão e final.
// Estrutura própria (tabela recuperacoes, migration documentada à parte).
// Não usa recuperacao_paralela, não altera histórico, não sobrescreve a
// nota original: considerada = maior(original, recuperação).

function _notaValida(v) { return v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0; }

function calcularRecuperacao({ notaOriginal, notaRecuperacao, situacao }) {
  if (situacao === 'cancelada') return { considerada: _notaValida(notaOriginal) ? Number(notaOriginal) : null, situacao: 'cancelada' };
  if (!_notaValida(notaOriginal)) return { considerada: null, situacao: 'pendente', motivo: 'sem nota original' };
  if (!_notaValida(notaRecuperacao)) return { considerada: Number(notaOriginal), situacao: 'pendente', motivo: 'sem nota válida de recuperação' };
  return { considerada: Math.max(Number(notaOriginal), Number(notaRecuperacao)), situacao: 'concluida' };
}

// Final: compara anual consolidada com a recuperação, uma única vez,
// sem somar às divisões. A média é obrigatoriamente a configurada
// (parametros.media_minima_anual / media_minima da divisão final);
// sem média configurada o resultado fica pendente, sem regra inventada.
function calcularRecuperacaoFinal({ notaAnual, notaRecuperacao, mediaMinima, situacao }) {
  const r = calcularRecuperacao({ notaOriginal: notaAnual, notaRecuperacao, situacao });
  if (r.situacao !== 'concluida') return { ...r, resultado: null };
  if (!_notaValida(mediaMinima)) return { ...r, resultado: null, motivo: 'média mínima não configurada' };
  return { ...r, resultado: r.considerada >= Number(mediaMinima) ? 'APV' : 'REP' };
}

function validarInclusaoManual({ origem, justificativa }) {
  if (origem === 'manual' && (!justificativa || String(justificativa).trim().length < 5)) {
    throw new Error('Inclusão manual exige justificativa (mínimo 5 caracteres).');
  }
}

// Registra na tabela própria e integra com a consolidação central da
// Etapa 2 (_gravarNotasConfirmadas) somente para recuperação por divisão
// concluída, preservando soma_original = nota original.
async function registrarRecuperacao(reg) {
  validarInclusaoManual(reg);
  const calc = reg.tipo === 'anual'
    ? calcularRecuperacaoFinal({ notaAnual: reg.nota_original, notaRecuperacao: reg.nota_recuperacao, mediaMinima: reg.media_minima, situacao: reg.situacao })
    : calcularRecuperacao({ notaOriginal: reg.nota_original, notaRecuperacao: reg.nota_recuperacao, situacao: reg.situacao });
  const payload = { ...reg, nota_considerada: calc.considerada, situacao: calc.situacao, atualizado_em: new Date().toISOString() };
  delete payload.media_minima;
  const gravado = await api('recuperacoes', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(payload) });
  if (reg.tipo === 'divisao' && calc.situacao === 'concluida' && typeof _gravarNotasConfirmadas === 'function') {
    await _gravarNotasConfirmadas({
      aluno_id: reg.aluno_id, turma_id: reg.turma_id, turma_disciplina_id: reg.turma_disciplina_id,
      professor_id: reg.responsavel_id || null, trimestre: reg.trimestre, divisao_id: reg.divisao_id,
      nota_final: calc.considerada, soma_original: Number(reg.nota_original),
      justificativa: reg.justificativa || 'Recuperação por divisão', updated_at: new Date().toISOString(),
    });
  }
  return { gravado, ...calc };
}

async function historicoRecuperacoes(alunoId, turmaDisciplinaId) {
  return await api(`recuperacoes?aluno_id=eq.${encodeURIComponent(alunoId)}&turma_disciplina_id=eq.${encodeURIComponent(turmaDisciplinaId)}&order=criado_em.asc`) || [];
}
if (typeof module !== 'undefined') module.exports = { calcularRecuperacao, calcularRecuperacaoFinal, validarInclusaoManual };
