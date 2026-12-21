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
// sem somar às divisões. Limiar decidido pelo Henrique (2026-12-20):
// parametros.media_minima_anual configurada. Sem ela, pendente.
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
  if (reg.tipo === 'anual') return registrarRecuperacaoFinal(reg);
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
// Elegibilidade final: automática abaixo da média anual configurada.
// Inclusão manual de outros alunos continua pela tela (justificativa).
function elegivelRecuperacaoFinal(notaAnual, mediaMinimaAnual) {
  return _notaValida(notaAnual) && _notaValida(mediaMinimaAnual) && Number(notaAnual) < Number(mediaMinimaAnual);
}

function _erroRecuperacaoLimpo(e) {
  const msg = String(e?.message || e || '');
  if (/row-level security|permission denied|42501|401|403/i.test(msg)) {
    return new Error('Registro da recuperação final bloqueado pelas permissões atuais do banco (Etapa 11). A nota foi salva na avaliação, mas o registro oficial em recuperacoes e a consolidação não foram gravados.');
  }
  return e instanceof Error ? e : new Error(msg || 'Erro ao registrar recuperação final.');
}

// Destino oficial decidido (opção A): tabela recuperacoes (tipo anual,
// divisao_id nulo por constraint do banco) + consolidação em
// notas_confirmadas na divisão final (flag recuperacao_final), sem duplicar:
// unicidade anual ativa no banco e upsert oficial pela chave existente.
// Se recuperacoes falhar (ex.: RLS sem policy), nada é consolidado.
async function registrarRecuperacaoFinal(reg) {
  validarInclusaoManual(reg);
  if (!_notaValida(reg.media_minima_anual)) throw new Error('Média mínima anual não configurada: recuperação final não registrada.');
  if (reg.origem !== 'manual' && !elegivelRecuperacaoFinal(reg.nota_original, reg.media_minima_anual)) {
    throw new Error('Aluno não elegível automaticamente à recuperação final (nota anual não está abaixo da média anual configurada). Use inclusão manual com justificativa.');
  }
  if (!reg.divisao_final_id || reg.trimestre_final == null) throw new Error('Divisão de recuperação final não identificada pela flag recuperacao_final.');
  const calc = calcularRecuperacaoFinal({ notaAnual: reg.nota_original, notaRecuperacao: reg.nota_recuperacao, mediaMinima: reg.media_minima_anual, situacao: reg.situacao });
  const payload = {
    aluno_id: reg.aluno_id, turma_id: reg.turma_id || null,
    turma_disciplina_id: reg.turma_disciplina_id || null,
    disciplina_id: reg.disciplina_id || null, escola_id: reg.escola_id || null,
    ano_letivo: reg.ano_letivo, divisao_id: null, tipo: 'anual', trimestre: null,
    nota_original: _notaValida(reg.nota_original) ? Number(reg.nota_original) : null,
    nota_recuperacao: _notaValida(reg.nota_recuperacao) ? Number(reg.nota_recuperacao) : null,
    nota_considerada: calc.considerada, origem: reg.origem || 'automatica',
    justificativa: reg.justificativa || null, responsavel_id: reg.responsavel_id || null,
    situacao: calc.situacao, avaliacao_origem_id: reg.avaliacao_origem_id || null,
    atualizado_em: new Date().toISOString(),
  };
  let gravado;
  try {
    const existentes = await api(`recuperacoes?aluno_id=eq.${encodeURIComponent(reg.aluno_id)}&turma_disciplina_id=eq.${encodeURIComponent(reg.turma_disciplina_id)}&ano_letivo=eq.${encodeURIComponent(reg.ano_letivo)}&tipo=eq.anual&situacao=neq.cancelada&select=id&limit=1`) || [];
    gravado = existentes[0]?.id
      ? await api(`recuperacoes?id=eq.${existentes[0].id}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(payload) })
      : await api('recuperacoes', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(payload) });
  } catch (e) { throw _erroRecuperacaoLimpo(e); }
  if (calc.situacao === 'concluida' && typeof _gravarNotasConfirmadas === 'function') {
    await _gravarNotasConfirmadas({
      aluno_id: reg.aluno_id, turma_id: reg.turma_id,
      turma_disciplina_id: reg.turma_disciplina_id,
      professor_id: reg.responsavel_id || null,
      trimestre: Number(reg.trimestre_final), divisao_id: reg.divisao_final_id,
      nota_final: calc.considerada, soma_original: Number(reg.nota_original),
      justificativa: reg.justificativa || 'Recuperação final (maior nota)',
      updated_at: new Date().toISOString(),
    });
  }
  return { gravado, ...calc };
}
if (typeof module !== 'undefined') module.exports = { calcularRecuperacao, calcularRecuperacaoFinal, validarInclusaoManual, elegivelRecuperacaoFinal };
