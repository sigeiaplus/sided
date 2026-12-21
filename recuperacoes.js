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
// notas_confirmadas na divisão final (flag recuperacao_final), sem duplicar.
// A gravação é feita no servidor pela Edge Function
// registrar-recuperacao-final: ela valida a sessão do SIGEIA-AUTH, o
// papel (professor/secretaria) e a escola do aluno, recalcula a anual
// oficial e a média anual configurada e só então grava e consolida.
// A tabela continua com RLS sem policy para o cliente. O responsável
// gravado é quem lançou, identificado pela sessão no servidor.
async function _tokenSessaoRecuperacao() {
  if (!window.supabase || typeof SUPABASE_URL === 'undefined') return null;
  if (!window._recSupabaseClient) {
    window._recSupabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  }
  const { data } = await window._recSupabaseClient.auth.getSession();
  return data?.session?.access_token || null;
}

async function registrarRecuperacaoFinal(reg) {
  validarInclusaoManual(reg);
  if (!_notaValida(reg.media_minima_anual)) throw new Error('Média mínima anual não configurada: recuperação final não registrada.');
  if (reg.origem !== 'manual' && !elegivelRecuperacaoFinal(reg.nota_original, reg.media_minima_anual)) {
    throw new Error('Aluno não elegível automaticamente à recuperação final (nota anual não está abaixo da média anual configurada). Use inclusão manual com justificativa.');
  }
  if (!reg.divisao_final_id || reg.trimestre_final == null) throw new Error('Divisão de recuperação final não identificada pela flag recuperacao_final.');
  const token = await _tokenSessaoRecuperacao();
  if (!token) {
    throw new Error('Sessão do SIGEIA-AUTH não encontrada: a nota foi salva na avaliação, mas o registro oficial da recuperação final não foi gravado. Entre novamente pelo SIGEIA-AUTH e salve de novo.');
  }
  let res, data;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/registrar-recuperacao-final`, {
      method: 'POST',
      headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        aluno_id: reg.aluno_id,
        turma_disciplina_id: reg.turma_disciplina_id,
        avaliacao_origem_id: reg.avaliacao_origem_id,
        divisao_final_id: reg.divisao_final_id,
        origem: reg.origem || 'automatica',
        justificativa: reg.justificativa || null,
      }),
    });
    data = await res.json().catch(() => ({}));
  } catch (e) { throw _erroRecuperacaoLimpo(e); }
  if (!res.ok) throw new Error(data?.erro || 'Erro ao registrar recuperação final.');
  return {
    gravado: data.recuperacao,
    considerada: data.nota_considerada,
    situacao: 'concluida',
    resultado: data.resultado,
  };
}
if (typeof module !== 'undefined') module.exports = { calcularRecuperacao, calcularRecuperacaoFinal, validarInclusaoManual, elegivelRecuperacaoFinal };
