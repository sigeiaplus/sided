// ═════════════════════════════════════════════════════════════════════════════
// SIDED+ — Utilitários Puros (utils.js)
// Funções sem DOM, sem estado global, sem chamadas API
// ═════════════════════════════════════════════════════════════════════════════

// Formata data ISO (YYYY-MM-DD ou ISO completo) para DD/MM/YYYY
function formatarData(iso) {
  if (!iso) return '';
  const only = dataAulaOnly(iso);
  const parts = only.split('-');
  if (parts.length < 3) return only;
  const [y, m, d] = parts;
  return `${d}/${m}/${y}`;
}

// Converte string DD/MM/YYYY para YYYY-MM-DD
function parseDateBR(str) { const m = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); if (!m) return null; return `${m[3]}-${m[2]}-${m[1]}`; }

// ── DIVISÃO ATUAL (dinâmica) ────────────────────────────────────────────────
// Nenhuma data pedagógica fixa: a divisão é a que o SIREDE cadastrou com
// vigência cobrindo a data consultada (parametro_divisoes.data_inicio/data_fim,
// lidos pelo núcleo divisoes.js).
//
// `tri` continua sendo devolvido com o mesmo nome (compatibilidade com as
// chamadas antigas) e contém a `ordem_divisao` da divisão vigente. Quando
// nenhuma vigência cobre a data — ou nenhuma divisão foi cadastrada — `tri`
// vem null e `mensagem` explica o que falta no SIREDE. Não existe fallback
// silencioso para "1º/3º trimestre".
function detectarTrimestreAtual(dataRef) {
  const iso = typeof dataRef === 'string' && dataRef
    ? (typeof dataAulaOnly === 'function' ? dataAulaOnly(dataRef) : dataRef.slice(0, 10))
    : new Date().toISOString().slice(0, 10);
  const ano = iso.slice(0, 4);
  const divs = (typeof divisoesTurmaAtiva === 'function') ? divisoesTurmaAtiva() : [];
  const div = (typeof divisaoDoDia === 'function') ? divisaoDoDia(iso) : null;

  if (div) {
    return {
      tri: div.ordem,
      divisao: div,
      divisaoId: div.id,
      recuperacao: typeof divisaoEhRecuperacao === 'function' ? divisaoEhRecuperacao(div) : false,
      vigente: true,
      inicio: div.dataIni || null,
      fim: div.dataFim || null,
      label: `${(typeof divisaoRotulo === 'function' ? divisaoRotulo(div) : 'Divisão')} — ${ano}`,
      mensagem: ''
    };
  }

  const mensagem = !divs.length
    ? 'Nenhuma divisão cadastrada para esta turma no SIREDE.'
    : `A data ${iso.split('-').reverse().join('/')} não está na vigência de nenhuma divisão cadastrada.`;
  return { tri: null, divisao: null, divisaoId: null, recuperacao: false, vigente: false, inicio: null, fim: null, label: 'Divisão não identificada', mensagem };
}

// Versão assíncrona: garante a carga das divisões da turma ativa antes de
// identificar a divisão da data (usada ao abrir telas e ao salvar lançamentos).
async function detectarDivisaoAtual(dataRef) {
  if (typeof turmaAtiva !== 'undefined' && turmaAtiva && typeof divisoesGarantirDaTurma === 'function') {
    await divisoesGarantirDaTurma(turmaAtiva);
  }
  return detectarTrimestreAtual(dataRef);
}

// Ordem alfabética única: turmas e alunos sempre A-Z, ignorando
// acentos/maiúsculas e com ordem natural nos números (801..805).
function compararTextoAlfabetico(a, b) {
  return String(a ?? '').trim().localeCompare(String(b ?? '').trim(), 'pt-BR', {
    sensitivity: 'base', numeric: true,
  });
}
function ordenarAlunosAlfabetico(lista) {
  return (lista || []).sort((a, b) =>
    compararTextoAlfabetico(a?.nome_completo ?? a?.nomeCompleto ?? a?.alunoNome ?? a?.nome, b?.nome_completo ?? b?.nomeCompleto ?? b?.alunoNome ?? b?.nome) ||
    compararTextoAlfabetico(a?.codigo_simade ?? a?.id, b?.codigo_simade ?? b?.id));
}
function ordenarTurmasAlfabetico(lista) {
  const chave = t => t?.nome_simples ?? t?.nomeSimples ?? t?.nome_curto ?? t?.nomeCurto ?? t?.nome ?? t?.turmaNome;
  return (lista || []).sort((a, b) =>
    compararTextoAlfabetico(chave(a), chave(b)) ||
    compararTextoAlfabetico(a?.nome ?? a?.turmaNome, b?.nome ?? b?.turmaNome) ||
    compararTextoAlfabetico(a?.codigo ?? a?.id, b?.codigo ?? b?.id));
}
