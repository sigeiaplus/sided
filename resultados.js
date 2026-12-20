// resultados.js — Etapa 5 (SIDED): D (APV/REC/REP) e SL (ATIVA/ENCERRADA).
// Média obrigatoriamente configurada pelo parâmetro da escola. Sem nota oficial não
// há resultado definitivo; abaixo da média sem recuperação prevista fica
// pendente de decisão pedagógica, nunca REP automático.
function classificarD({ notaOficial, mediaMinima, recuperacao }) {
  if (mediaMinima === null || mediaMinima === undefined || !Number.isFinite(Number(mediaMinima))) {
    return { d: null, situacao: 'pendente', motivo: 'média mínima não configurada' };
  }
  mediaMinima = Number(mediaMinima);
  if (notaOficial === null || notaOficial === undefined || !Number.isFinite(Number(notaOficial))) {
    return { d: null, situacao: 'pendente', motivo: 'sem nota oficial consolidada' };
  }
  const nota = Number(notaOficial);
  if (nota >= mediaMinima) return { d: 'APV', notaConsiderada: nota };
  if (!recuperacao) return { d: null, situacao: 'pendente', motivo: 'abaixo da média sem recuperação prevista: decisão pedagógica pendente' };
  if (recuperacao.situacao === 'pendente' || recuperacao.situacao === 'em_andamento') return { d: 'REC', notaConsiderada: nota };
  if (recuperacao.situacao === 'cancelada') return { d: null, situacao: 'pendente', motivo: 'recuperação cancelada: retornar ao estado anterior' };
  if (recuperacao.situacao === 'concluida') {
    const rec = recuperacao.nota_recuperacao;
    if (rec === null || rec === undefined || !Number.isFinite(Number(rec))) {
      return { d: null, situacao: 'pendente', motivo: 'recuperação concluída sem nota válida' };
    }
    const considerada = Math.max(nota, Number(rec));
    return { d: considerada >= mediaMinima ? 'APV' : 'REP', notaConsiderada: considerada };
  }
  return { d: null, situacao: 'pendente', motivo: 'situação de recuperação desconhecida' };
}
// SL pertence ao vínculo anual (matrícula), nunca derivado de APV/REP.
function situacaoSL(matricula) {
  const s = String(matricula?.situacao || '').toLowerCase();
  return (s.includes('encerr') || s.includes('conclu') || s.includes('transfer')) ? 'ENCERRADA' : 'ATIVA';
}
if (typeof module !== 'undefined') module.exports = { classificarD, situacaoSL };
