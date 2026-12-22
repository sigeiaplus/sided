// ═════════════════════════════════════════════════════════════════════════════
// SIDEGE — Núcleo de Divisões (divisoes.js)
//
// FONTE ÚNICA de leitura da estrutura de períodos letivos (divisões) do SIDEGE.
//
// O SIDEGE não define regras pedagógicas. Quantidade de divisões, nomes, ordem,
// pontuação, vigência, tipo de lançamento, fórmula de cálculo e identificação de
// recuperação final vêm do SIREDE, nas tabelas já existentes:
//
//   turma.escola_id + turma.periodo_letivo_id
//     → matrizes_curriculares.parametro_id
//       → parametro_divisoes (vínculo do parâmetro: ordem, valor, tipo, fórmula, vigência)
//         → divisoes (cadastro da divisão: nome, tipo, flags de recuperação/conceito)
//
// `divisao_id` é a chave canônica. `ordem_divisao` serve para ordenação e
// apresentação e para compatibilidade com a coluna legada `trimestre`.
//
// Regras deste módulo:
//  • nada é gravado aqui (somente leitura);
//  • nenhuma lista fixa de divisões: 3, 4 ou 5 divisões funcionam igual;
//  • nenhum nome/valor/data fixo: tudo vem de parametro_divisoes + divisoes;
//  • cache por contexto (escola + período letivo) para que as funções
//    síncronas das telas continuem síncronas.
//
// Etapa 1: fundação compartilhada. Os carregadores antigos de aulas.js,
// avaliacoes.js e fechamento.js delegam para cá (mesmos nomes, mesmo formato
// de cache), sem alterar o comportamento das divisões já existentes.
// ═════════════════════════════════════════════════════════════════════════════

// ── CONFIGURAÇÃO DO NÚCLEO ───────────────────────────────────────────────────
// Nenhuma regra pedagógica fica no código. Média mínima, critério de
// recuperação e fórmula de cálculo vêm do SIREDE; quando a configuração não
// existe, o SIDEGE informa o que falta (divisoesAvisarUsuario) em vez de
// assumir um valor. Não há percentual de aprovação, pontuação ou fórmula padrão.

// Aviso visível ao usuário, uma vez por chave por sessão. Complementa o
// console: configuração pedagógica ausente não pode passar despercebida.
const _divisoesAvisosUsuario = new Set();
function divisoesAvisarUsuario(chave, mensagem) {
  _divisoesAviso('usuario-' + chave, mensagem);
  if (_divisoesAvisosUsuario.has(chave)) return;
  _divisoesAvisosUsuario.add(chave);
  try {
    if (typeof mostrarErro === 'function') mostrarErro(mensagem);
  } catch (_) { /* interface ainda não montada */ }
}

// ── ESTADO / CACHE ───────────────────────────────────────────────────────────
// Caches legados (mesmo formato de antes, ainda lidos por aulas.js,
// avaliacoes.js, relatorios.js e planejamento.js):
let _divisoesCache = null;        // [{ id, ordem, valor, dataIni, dataFim }] — divisões com vigência
let _divisoesCacheTurmaId = null; // turma_id do cache acima
let _valoresDivisaoCache = null;  // { [ordem]: { max, mediaMin } }
let _valoresDivisaoCacheTurmaId = null;
// Lista completa (nome, tipo, fórmula, flags) da turma ativa — é o que as
// consultas por id/ordem/data devolvem. `_divisoesCache` continua sendo o
// recorte legado (id/ordem/valor/vigência) lido pelas telas antigas.
let _divisoesCompletasTurma = null;
let _divisoesCompletasTurmaId = null;

// Cache novo, por contexto (escola + período letivo): guarda o registro
// completo da divisão, inclusive as que ainda não têm datas cadastradas.
const _divisoesContextos = new Map(); // chave -> { parametroId, divisoes: [] }
const _divisoesEmVoo = new Map();     // chave -> Promise (dedupe de cargas simultâneas)
const _divisoesAvisos = new Set();    // avisos já emitidos (evita repetição no console)

// ── HELPERS INTERNOS ─────────────────────────────────────────────────────────
function _divisoesChave(escolaId, periodoLetivoId) {
  return `${escolaId || 'sem-escola'}::${periodoLetivoId || 'sem-periodo'}`;
}

function _divisoesAviso(chave, mensagem) {
  if (_divisoesAvisos.has(chave)) return;
  _divisoesAvisos.add(chave);
  console.warn('[divisoes] ' + mensagem);
}

function _divisoesIsoData(valor) {
  if (valor == null || valor === '') return null;
  const s = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const br = s.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

// Vigência: parametro_divisoes é a fonte correta (o cadastro em `divisoes`
// pode estar com datas invertidas). O cadastro só é usado como reserva, e
// apenas se o intervalo fizer sentido.
function _divisoesVigenciaPD(vinculo, cadastro) {
  const pdIni = _divisoesIsoData(vinculo.data_inicio);
  const pdFim = _divisoesIsoData(vinculo.data_fim);
  if (pdIni && pdFim && pdIni <= pdFim) return { dataIni: pdIni, dataFim: pdFim, origemVigencia: 'parametro_divisoes' };

  const divIni = _divisoesIsoData(cadastro?.data_inicio);
  const divFim = _divisoesIsoData(cadastro?.data_fim);
  if (divIni && divFim && divIni <= divFim) {
    _divisoesAviso('vigencia-divisoes-' + vinculo.divisao_id,
      `divisão ${vinculo.divisao_id} sem vigência válida em parametro_divisoes; usando as datas do cadastro em divisoes.`);
    return { dataIni: divIni, dataFim: divFim, origemVigencia: 'divisoes' };
  }

  if ((pdIni && pdFim) || (divIni && divFim)) {
    _divisoesAviso('vigencia-invertida-' + vinculo.divisao_id,
      `divisão ${vinculo.divisao_id} está com data de início posterior à de término; vigência ignorada até corrigir no SIREDE.`);
  }
  return { dataIni: null, dataFim: null, origemVigencia: null };
}

function _divisoesNumero(valor) {
  if (valor == null || valor === '') return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

function _divisoesNormalizar(vinculo) {
  const cadastro = vinculo.divisoes || {};
  const vigencia = _divisoesVigenciaPD(vinculo, cadastro);
  return {
    id: vinculo.divisao_id ?? cadastro.id ?? null,
    ordem: _divisoesNumero(vinculo.ordem_divisao),
    nome: cadastro.nome || null,
    tipo: cadastro.tipo || null,
    valor: _divisoesNumero(vinculo.valor_divisao),
    mediaMinima: _divisoesNumero(vinculo.media_minima),
    tipoLancamento: vinculo.tipo_lancamento || null,
    formula: vinculo.formula_calculo || null,
    dataIni: vigencia.dataIni,
    dataFim: vigencia.dataFim,
    origemVigencia: vigencia.origemVigencia,
    recuperacaoFinal: cadastro.recuperacao_final === true,
    conceitoFinal: cadastro.conceito_final === true,
    considerarMaiorNota: cadastro.considerar_maior_nota === true,
    situacao: cadastro.situacao || null,
    parametroId: vinculo.parametro_id ?? null
  };
}

function _divisoesOrdenar(lista) {
  return [...lista].sort((a, b) => {
    if (a.ordem == null && b.ordem == null) return 0;
    if (a.ordem == null) return 1;
    if (b.ordem == null) return -1;
    if (a.ordem !== b.ordem) return a.ordem - b.ordem;
    return String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR');
  });
}

async function _divisoesLerVinculos(parametroId) {
  const CAMPOS = 'parametro_id,divisao_id,ordem_divisao,valor_divisao,media_minima,tipo_lancamento,formula_calculo,data_inicio,data_fim';

  // Uma única leitura: o vínculo já traz o cadastro da divisão (nome, tipo, flags).
  try {
    const comCadastro = await api(
      `parametro_divisoes?parametro_id=eq.${parametroId}&select=${CAMPOS},divisoes(id,nome,tipo,recuperacao_final,conceito_final,considerar_maior_nota,situacao)&order=ordem_divisao.asc`
    );
    if (Array.isArray(comCadastro)) return comCadastro;
  } catch (e) {
    _divisoesAviso('embed-' + parametroId,
      `leitura de parametro_divisoes junto com divisoes falhou (${e.message}); tentando leitura separada.`);
  }

  // Reserva: leitura separada (funciona mesmo se a relação não estiver exposta).
  const vinculos = await api(
    `parametro_divisoes?parametro_id=eq.${parametroId}&select=${CAMPOS}&order=ordem_divisao.asc`
  ) || [];
  const ids = [...new Set(vinculos.map(v => v.divisao_id).filter(Boolean))];
  if (!ids.length) return vinculos;

  const cadastros = await api(
    `divisoes?id=in.(${ids.map(id => encodeURIComponent(id)).join(',')})&select=id,nome,tipo,recuperacao_final,conceito_final,considerar_maior_nota,situacao`
  ) || [];
  const porId = new Map(cadastros.map(d => [String(d.id), d]));
  return vinculos.map(v => ({ ...v, divisoes: porId.get(String(v.divisao_id)) || null }));
}

// ── CARGA ────────────────────────────────────────────────────────────────────

// Carrega (uma vez por contexto) as divisões de uma escola em um período letivo.
async function divisoesCarregarContexto(escolaId, periodoLetivoId, opts = {}) {
  const chave = _divisoesChave(escolaId, periodoLetivoId);

  if (!escolaId || !periodoLetivoId) {
    _divisoesAviso('contexto-' + chave,
      'turma sem escola_id ou periodo_letivo_id: não é possível carregar as divisões. Vincule a turma ao período letivo no SIREDE.');
    if (!_divisoesContextos.has(chave)) _divisoesContextos.set(chave, { parametroId: null, divisoes: [] });
    return [];
  }

  if (!opts.forcar && _divisoesContextos.has(chave)) return _divisoesContextos.get(chave).divisoes;
  if (_divisoesEmVoo.has(chave)) return _divisoesEmVoo.get(chave);

  const promessa = (async () => {
    let parametroId = null;
    try {
      const matrizes = await api(
        `matrizes_curriculares?escola_id=eq.${escolaId}&periodo_letivo_id=eq.${periodoLetivoId}&select=parametro_id&limit=1`
      ) || [];
      parametroId = matrizes[0]?.parametro_id || null;
    } catch (e) {
      _divisoesAviso('matriz-' + chave, `não foi possível ler matrizes_curriculares (${e.message}).`);
    }

    if (!parametroId) {
      _divisoesAviso('parametro-' + chave,
        'escola sem matriz curricular/parâmetro para este período letivo: nenhuma divisão disponível até o cadastro no SIREDE.');
      _divisoesContextos.set(chave, { parametroId: null, divisoes: [] });
      return [];
    }

    let mediaMinimaAnual = null;
    try {
      const parametros = await api(`parametros?id=eq.${parametroId}&select=media_minima_anual&limit=1`) || [];
      mediaMinimaAnual = _divisoesNumero(parametros[0]?.media_minima_anual);
    } catch (e) {
      _divisoesAviso('media-anual-' + chave, `não foi possível ler parametros.media_minima_anual (${e.message}); média anual indisponível, nenhum valor inventado.`);
    }
    let divisoes = [];
    try {
      const vinculos = await _divisoesLerVinculos(parametroId);
      divisoes = _divisoesOrdenar(vinculos.map(_divisoesNormalizar).filter(d => d.id || d.ordem != null));
    } catch (e) {
      _divisoesAviso('vinculos-' + chave, `não foi possível ler as divisões do parâmetro ${parametroId} (${e.message}).`);
    }

    if (!divisoes.length) {
      _divisoesAviso('vazio-' + chave,
        `o parâmetro ${parametroId} não possui divisões cadastradas em parametro_divisoes.`);
    }

    _divisoesContextos.set(chave, { parametroId, divisoes, mediaMinimaAnual });
    return divisoes;
  })().finally(() => _divisoesEmVoo.delete(chave));

  _divisoesEmVoo.set(chave, promessa);
  return promessa;
}

// Garante a carga das divisões de uma turma e devolve a lista completa.
async function divisoesGarantirDaTurma(turma) {
  if (!turma) return [];
  const lista = await divisoesCarregarContexto(turma.escola_id, turma.periodo_letivo_id);
  _divisoesAplicarCachesLegado(turma, lista);
  // Mantém a interface alinhada com o que o SIREDE tem cadastrado: filtros,
  // seletores e rótulos das telas passam a refletir a quantidade real de
  // divisões (3, 4, 5...) sem nenhuma lista fixa no HTML.
  try { divisoesPopularSelects(); } catch (_) { /* telas ainda não montadas */ }
  divisoesValidarConfiguracao(lista);
  return lista;
}

// ── VALIDAÇÃO DE CONFIGURAÇÃO ────────────────────────────────────────────────
// Configuração obrigatória ausente é informada no console (uma vez por divisão)
// em vez de ser substituída por um valor inventado. Nada é gravado no banco.
// Únicas fórmulas que o SIDEGE sabe executar. Qualquer outro valor (ou
// ausência) é configuração não suportada e bloqueia o cálculo com erro claro.
const _DIVISOES_FORMULAS_SUPORTADAS = new Set(['soma', 'somatorio', 'somatório']);

// Situação da fórmula da divisão. Divisão de recuperação não usa formula_calculo
// (o resultado dela vem do critério de recuperação), portanto não é exigida.
function divisaoFormulaStatus(div) {
  if (!div) return { ok: false, motivo: 'divisão não identificada; não é possível determinar a fórmula de cálculo.' };
  if (divisaoEhRecuperacao(div)) return { ok: true, formula: null };
  const formula = String(div.formula || '').trim().toLowerCase();
  if (!formula) {
    return { ok: false, motivo: 'formula_calculo ausente em parametro_divisoes; o total não é calculado até a configuração no SIREDE.' };
  }
  if (!_DIVISOES_FORMULAS_SUPORTADAS.has(formula)) {
    return { ok: false, motivo: `formula_calculo "${div.formula}" não é suportada pelo SIDEGE; o total não é calculado até o SIREDE usar uma fórmula suportada.` };
  }
  return { ok: true, formula };
}

// Atalhos sobre divisaoFormulaStatus (usados pelo fechamento).
function divisaoFormulaNaoSuportada(div) {
  return !divisaoFormulaStatus(div).ok;
}
function divisaoFormulaMensagem(div) {
  const st = divisaoFormulaStatus(div);
  return st.ok ? '' : `Divisão "${div ? divisaoRotulo(div) : '?'}": ${st.motivo}`;
}

function divisoesValidarConfiguracao(divisoes) {
  (divisoes || []).forEach(d => {
    const rotulo = divisaoRotulo(d);
    if (divisaoValor(d) == null) {
      _divisoesAviso('sem-valor-div-' + d.id,
        `divisão "${rotulo}" sem valor_divisao em parametro_divisoes: as telas mostram "—" e não há limite/pontuação até o cadastro no SIREDE.`);
    }
    if (!divisaoTemVigencia(d)) {
      _divisoesAviso('sem-vigencia-div-' + d.id,
        `divisão "${rotulo}" sem data_inicio/data_fim em parametro_divisoes: ela não entra no calendário até o cadastro no SIREDE.`);
    }
    const fst = divisaoFormulaStatus(d);
    if (!fst.ok) {
      _divisoesAviso('formula-div-' + d.id, `divisão "${rotulo}": ${fst.motivo}`);
    }
  });
}

// ── CACHES LEGADOS (compatibilidade com as telas atuais) ─────────────────────
function _divisoesAplicarCachesLegado(turma, lista) {
  if (!turma?.id) return;

  if (_divisoesCompletasTurmaId !== turma.id || !_divisoesCompletasTurma) {
    _divisoesCompletasTurmaId = turma.id;
    _divisoesCompletasTurma = lista;
  }

  if (_divisoesCacheTurmaId !== turma.id || !_divisoesCache) {
    _divisoesCacheTurmaId = turma.id;
    _divisoesCache = lista
      .filter(d => d.dataIni && d.dataFim) // mesma regra de antes: sem datas, não participa do calendário
      .map(d => ({ id: d.id, ordem: d.ordem, valor: d.valor, dataIni: d.dataIni, dataFim: d.dataFim }));
  }

  if (_valoresDivisaoCacheTurmaId !== turma.id || !_valoresDivisaoCache) {
    _valoresDivisaoCacheTurmaId = turma.id;
    _valoresDivisaoCache = {};
    lista.forEach(d => {
      if (d.ordem != null && d.valor != null) {
        _valoresDivisaoCache[d.ordem] = { max: d.valor, mediaMin: divisaoMediaMinima(d) };
      }
    });
  }
}

// Nome usado por aulas.js/avaliacoes.js/relatorios.js — mesmo contrato de antes.
async function carregarDivisoesDaTurma(turma) {
  if (!turma?.id) { _divisoesCache = null; _divisoesCacheTurmaId = null; return; }
  if (_divisoesCacheTurmaId === turma.id && _divisoesCache) return; // já carregado
  await divisoesGarantirDaTurma(turma);
}

// Nome usado por avaliacoes.js/relatorios.js — mesmo contrato de antes.
async function carregarValoresDivisaoDaTurma(turma) {
  if (!turma?.id) { _valoresDivisaoCache = null; _valoresDivisaoCacheTurmaId = null; return; }
  if (_valoresDivisaoCacheTurmaId === turma.id && _valoresDivisaoCache) return; // já carregado
  await divisoesGarantirDaTurma(turma);
}

// ── CONSULTAS SÍNCRONAS (cache já carregado) ─────────────────────────────────

// Divisões completas de um contexto (escola + período letivo).
function divisoesDoContexto(escolaId, periodoLetivoId) {
  return _divisoesContextos.get(_divisoesChave(escolaId, periodoLetivoId))?.divisoes || [];
}

function divisoesDaTurma(turma) {
  if (!turma) return [];
  return divisoesDoContexto(turma.escola_id, turma.periodo_letivo_id);
}

// Busca por `divisao_id` (chave canônica) ou por `ordem_divisao` dentro de uma turma.
function divisaoDaTurma(turma, divisaoOuOrdem) {
  if (divisaoOuOrdem == null) return null;
  const lista = divisoesDaTurma(turma);
  const chave = String(divisaoOuOrdem);
  return lista.find(d => String(d.id) === chave) || lista.find(d => String(d.ordem) === chave) || null;
}

// Busca para valores da coluna legada `trimestre`, que o SIDEGE grava com a
// `ordem_divisao`. A ORDEM tem prioridade: `divisao_id` e `ordem` são números
// de universos diferentes e podem coincidir (ex.: divisão id 3 com ordem 1 e
// outra de ordem 3), então preferir o id trocaria a divisão em silêncio.
function divisaoDaTurmaPorOrdem(turma, valor) {
  if (valor == null || valor === '') return null;
  const lista = divisoesDaTurma(turma);
  const chave = String(valor);
  return lista.find(d => String(d.ordem) === chave) || lista.find(d => String(d.id) === chave) || null;
}

// Divisões completas da turma ativa (nome, tipo, valor, fórmula, vigência, flags).
function divisoesTurmaAtiva() {
  return _divisoesCompletasTurma || [];
}

function divisaoPorId(divisaoId) {
  if (divisaoId == null) return null;
  const alvo = String(divisaoId);
  return divisoesTurmaAtiva().find(d => String(d.id) === alvo) || null;
}

function divisaoPorOrdem(ordem) {
  if (ordem == null || ordem === '') return null;
  const alvo = String(ordem);
  return divisoesTurmaAtiva().find(d => String(d.ordem) === alvo) || null;
}

// Divisão cuja vigência cobre a data informada (YYYY-MM-DD).
function divisaoDoDia(dataISO) {
  if (!dataISO) return null;
  const iso = _divisoesIsoData(dataISO);
  if (!iso) return null;
  return divisoesTurmaAtiva().find(d => d.dataIni && d.dataFim && iso >= d.dataIni && iso <= d.dataFim) || null;
}

// ── APRESENTAÇÃO ─────────────────────────────────────────────────────────────
function divisaoNome(div) {
  return div?.nome || null;
}

const _DIVISOES_CONECTIVOS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'a', 'o', 'para', 'por']);

// O cadastro do SIREDE costuma vir em caixa alta ("1º TRIMESTRE"). O rótulo
// apenas ajusta a caixa para leitura; o texto é sempre o nome configurado.
function _divisoesTitulo(texto) {
  const bruto = String(texto || '').trim();
  if (!bruto) return '';
  if (/[a-zà-ÿ]/.test(bruto)) return bruto; // já tem minúsculas: respeita o cadastro
  return bruto
    .split(/\s+/)
    .map((palavra, i) => {
      const minuscula = palavra.toLowerCase();
      if (i > 0 && _DIVISOES_CONECTIVOS.has(minuscula)) return minuscula;
      return minuscula.charAt(0).toUpperCase() + minuscula.slice(1);
    })
    .join(' ');
}

// Rótulo de exibição da divisão. Nunca inventa número: sem nome cadastrado,
// informa a ordem real vinda do SIREDE.
function divisaoRotulo(div, opts = {}) {
  if (!div) return opts.fallback ?? '';
  const nome = divisaoNome(div);
  if (nome) return _divisoesTitulo(nome);
  return div.ordem != null ? `${opts.prefixo || 'Divisão'} ${div.ordem}` : (opts.prefixo || 'Divisão sem cadastro');
}

// Rótulo curto para badges (mesmo texto, com abreviações de período).
function divisaoRotuloCurto(divisaoOuOrdem) {
  const div = (divisaoOuOrdem && typeof divisaoOuOrdem === 'object')
    ? divisaoOuOrdem
    : (divisaoPorOrdem(divisaoOuOrdem) || divisaoPorId(divisaoOuOrdem));
  if (!div) return '';
  return divisaoRotulo(div)
    .replace(/\bTrimestre\b/gi, 'Tri')
    .replace(/\bBimestre\b/gi, 'Bim')
    .replace(/\bSemestre\b/gi, 'Sem');
}

// Nome visível da recuperação DA DIVISÃO: acompanha o tipo da divisão da
// escola (bimestral, trimestral, semestral etc.), lido do cadastro no SIREDE
// (`tipo` ou `nome` da divisão, ex.: "1º BIMESTRE" -> "Recuperação bimestral").
// Sem tipo identificável devolve só "Recuperação" — nunca um tipo fixo.
// A divisão de recuperação final (flag) continua "Recuperação final".
// Só apresentação: nenhum cálculo, elegibilidade ou identificador muda.
function _divisoesTextoSimples(texto) {
  return String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
function _divisaoAdjetivoPeriodo(texto) {
  const t = _divisoesTextoSimples(texto);
  if (/quadrimestr/.test(t)) return 'quadrimestral';
  if (/bimestr/.test(t)) return 'bimestral';
  if (/trimestr/.test(t)) return 'trimestral';
  if (/semestr/.test(t)) return 'semestral';
  if (/\bmensal\b|\bmes\b/.test(t)) return 'mensal';
  if (/\banual\b|\bano\b/.test(t)) return 'anual';
  return null;
}
function divisaoAdjetivoRecuperacao(div) {
  if (div && !divisaoEhRecuperacao(div)) {
    const direto = _divisaoAdjetivoPeriodo(div.tipo) || _divisaoAdjetivoPeriodo(div.nome);
    if (direto) return direto;
  }
  const normais = divisoesTurmaAtiva().filter(d => !divisaoEhRecuperacao(d));
  for (const d of normais) {
    const adjetivo = _divisaoAdjetivoPeriodo(d.tipo) || _divisaoAdjetivoPeriodo(d.nome);
    if (adjetivo) return adjetivo;
  }
  // Sem nome nem tipo em nenhuma divisão normal, a quantidade de divisões
  // indica o regime (2 semestres, 3 trimestres, 4 bimestres).
  if (normais.length && normais.every(d => !d.nome && !d.tipo)) {
    return { 2: 'semestral', 3: 'trimestral', 4: 'bimestral' }[normais.length] || null;
  }
  return null;
}
function divisaoNomeRecuperacao(div) {
  if (divisaoEhRecuperacao(div)) return 'Recuperação final';
  const adjetivo = divisaoAdjetivoRecuperacao(div);
  return adjetivo ? `Recuperação ${adjetivo}` : 'Recuperação';
}
// Atualiza os rótulos estáticos do HTML (card de tipo e opções) conforme a
// divisão selecionada no modal de avaliação / divisões da turma ativa.
function divisoesAtualizarNomeRecuperacao() {
  try {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    const sel = document.getElementById ? document.getElementById('aval-tri') : null;
    const div = (sel && sel.value !== '') ? divisaoPorValor(sel.value) : null;
    const nome = divisaoNomeRecuperacao(div);
    document.querySelectorAll('[data-nome-recuperacao]').forEach(el => { el.textContent = nome; });
    const adjetivo = divisaoAdjetivoRecuperacao(div);
    document.querySelectorAll('[data-nome-nota-divisao]').forEach(el => {
      el.textContent = adjetivo ? `Nota ${adjetivo}` : 'Nota da divisão';
    });
    document.querySelectorAll('[data-nome-confirmar-nota-divisao]').forEach(el => {
      el.textContent = adjetivo ? `Confirmar Nota ${adjetivo}` : 'Confirmar Nota da Divisão';
    });
    document.querySelectorAll('[data-nome-evolucao-divisao]').forEach(el => {
      el.textContent = adjetivo ? `Evolução ${adjetivo}` : 'Evolução por Divisão';
    });
  } catch (_) { /* telas ainda não montadas */ }
}

function divisaoVigenciaTexto(div) {
  const fmt = iso => _divisoesIsoData(iso)
    ? new Date(_divisoesIsoData(iso) + 'T12:00:00').toLocaleDateString('pt-BR')
    : null;
  const ini = fmt(div?.dataIni);
  const fim = fmt(div?.dataFim);
  return (ini && fim) ? `${ini} — ${fim}` : 'Período não cadastrado';
}

// ── REGRAS DA DIVISÃO (somente o que está parametrizado) ─────────────────────
function divisaoValor(div) {
  return div?.valor ?? null;
}

// Média mínima vem exclusivamente de parametro_divisoes.media_minima,
// lida pela cadeia matriz -> parâmetro -> parametro_divisoes. Sem
// configuração devolve null; nenhum percentual/valor é derivado.
function divisaoMediaMinima(div) {
  if (!div) return null;
  const v = div.mediaMinima;
  return (v == null || v === '' || !Number.isFinite(Number(v))) ? null : Number(v);
}

// Média mínima anual de parametros.media_minima_anual do parâmetro da
// escola/período. Sem configuração devolve null, sem fallback.
function mediaMinimaAnualDoContexto(escolaId, periodoLetivoId) {
  const v = _divisoesContextos.get(_divisoesChave(escolaId, periodoLetivoId))?.mediaMinimaAnual;
  return (v == null || !Number.isFinite(Number(v))) ? null : Number(v);
}
function mediaMinimaAnualTurmaAtiva() {
  const turma = (typeof turmaAtiva !== 'undefined') ? turmaAtiva : null;
  return turma ? mediaMinimaAnualDoContexto(turma.escola_id, turma.periodo_letivo_id) : null;
}
// Divisão de recuperação final pela flag, com valor/média configurados.
function divisaoRecuperacaoFinal(divisoes) {
  const lista = (divisoes && divisoes.length) ? divisoes : divisoesTurmaAtiva();
  return lista.find(d => divisaoEhRecuperacao(d)) || null;
}

// Mensagem padrão quando uma tela precisa da média mínima e ela não existe.
function divisaoMediaMinimaAusenteMsg(div) {
  const rotulo = div ? divisaoRotulo(div) : 'esta divisão';
  return `Média mínima não configurada para "${rotulo}". Cadastre o critério no SIREDE para habilitar a recuperação e a sinalização de notas abaixo da média.`;
}

// Recuperação vem da flag cadastrada (`divisoes.recuperacao_final`), nunca da
// posição/número da divisão.
function divisaoEhRecuperacao(div) {
  return div?.recuperacaoFinal === true;
}

function divisaoTemVigencia(div) {
  return !!(div?.dataIni && div?.dataFim);
}

// Compatibilidade: mesma assinatura e mesmo formato de antes ({ max, mediaMin }).
function valoresDaDivisao(tri) {
  const ordem = parseInt(tri, 10);
  const cached = _valoresDivisaoCache?.[ordem];
  if (cached) return cached;

  if (_valoresDivisaoCache) {
    _divisoesAviso('sem-valor-' + ordem,
      `a divisão de ordem ${ordem} não tem valor_divisao cadastrado em parametro_divisoes.`);
  } else {
    _divisoesAviso('valores-nao-carregados',
      'os valores das divisões ainda não foram carregados; sem pontuação até a carga concluir.');
  }
  // Sem configuração não há pontuação nem média: nenhum valor é inventado.
  return { max: null, mediaMin: null };
}

// ── INVALIDAÇÃO ──────────────────────────────────────────────────────────────
// Limpa o cache quando o SIREDE altera parâmetros ou o professor troca de escola.
function divisoesInvalidar(escolaId, periodoLetivoId) {
  if (escolaId || periodoLetivoId) {
    const chave = _divisoesChave(escolaId, periodoLetivoId);
    _divisoesContextos.delete(chave);
    _divisoesEmVoo.delete(chave);
  } else {
    _divisoesContextos.clear();
    _divisoesEmVoo.clear();
  }
  _divisoesCache = null;
  _divisoesCacheTurmaId = null;
  _valoresDivisaoCache = null;
  _valoresDivisaoCacheTurmaId = null;
  _divisoesCompletasTurma = null;
  _divisoesCompletasTurmaId = null;
}

// ── RESOLUÇÃO POR VALOR LEGADO (`trimestre`) ─────────────────────────────────
// A coluna `trimestre` das tabelas históricas guarda a `ordem_divisao` (ou, em
// bases novas, o próprio `divisao_id`). Estas funções resolvem qualquer um dos
// dois sem presumir quantas divisões existem.
// A coluna legada `trimestre` é gravada com a ORDEM da divisão. A ordem tem
// prioridade; só se nenhuma divisão tiver essa ordem o valor é tratado como
// divisao_id. Isso evita casar a divisão errada quando um id coincide com a
// ordem de outra divisão.
function divisaoPorValor(valor) {
  if (valor == null || valor === '') return null;
  const turma = turmaAtivaRef();
  const lista = divisoesDaTurma(turma);
  const chave = String(valor);
  const porOrdem = lista.find(d => String(d.ordem) === chave);
  const porId = lista.find(d => String(d.id) === chave);
  if (porOrdem && porId && porOrdem !== porId) {
    _divisoesAviso('valor-ambiguo-' + chave,
      `o valor ${chave} é a ordem de "${divisaoRotulo(porOrdem)}" e o id de "${divisaoRotulo(porId)}"; usando a ordem (contrato da coluna trimestre).`);
  }
  return porOrdem || porId || null;
}

// Divisão de um registro (avaliação, nota confirmada, fechamento...): usa
// `divisao_id` quando o registro o traz; senão a coluna legada `trimestre`.
function divisaoDoRegistro(reg) {
  if (!reg) return null;
  if (reg.divisao_id != null && reg.divisao_id !== '') {
    const d = divisaoPorId(reg.divisao_id);
    if (d) return d;
  }
  return divisaoPorValor(reg.trimestre);
}

function turmaAtivaRef() {
  try {
    if (typeof turmaAtiva !== 'undefined' && turmaAtiva) return turmaAtiva;
  } catch (_) { /* contexto sem turmaAtiva */ }
  return null;
}

// Rótulo da divisão a partir do valor gravado em `trimestre`.
// Nunca devolve "4º Trimestre" para uma recuperação: devolve o nome real.
function divisaoRotuloValor(valor, opts = {}) {
  const div = divisaoPorValor(valor);
  if (div) return divisaoRotulo(div, opts);
  return opts.fallback ?? (valor == null || valor === '' ? '' : `${opts.prefixo || 'Divisão'} ${valor}`);
}

function divisaoValorDe(valor) {
  return divisaoValor(divisaoPorValor(valor));
}

function divisaoMediaMinimaDe(valor) {
  return divisaoMediaMinima(divisaoPorValor(valor));
}

// Divisão que deve vir selecionada nas telas: a vigente hoje; se a data não
// estiver em nenhuma vigência, a primeira cadastrada (com aviso explícito —
// não é uma escolha silenciosa).
function divisaoPadraoValor(dataISO) {
  const divs = divisoesTurmaAtiva();
  if (!divs.length) return null;
  const iso = _divisoesIsoData(dataISO) || new Date().toISOString().slice(0, 10);
  const hoje = divisaoDoDia(iso);
  if (hoje && hoje.ordem != null) return hoje.ordem;
  _divisoesAviso('padrao-fora-vigencia',
    `nenhuma divisão tem vigência em ${iso}; as telas mostram a primeira divisão cadastrada (${divisaoRotulo(divs[0])}).`);
  return divs[0].ordem ?? null;
}

// ── INTERFACE: SELETORES E FILTROS DINÂMICOS ─────────────────────────────────
// Preenche os seletores de divisão das telas com os nomes reais do SIREDE.
// Os elementos são localizados por id; se a tela não estiver montada, ignora.
const DIVISOES_SELECTS = ['sel-aval-tri', 'sel-rel-tri', 'aval-tri', 'cnt-tri', 'ft-sel-tri'];

function divisoesPopularSelects() {
  const divs = divisoesTurmaAtiva();
  if (!divs.length) return;
  const padrao = divisaoPadraoValor();
  DIVISOES_SELECTS.forEach(id => {
    const sel = document.getElementById(id);
    if (!sel || sel.tagName !== 'SELECT') return;
    const anterior = sel.value;
    sel.innerHTML = divs
      .filter(d => d.ordem != null)
      .map(d => `<option value="${d.ordem}">${divisaoRotulo(d)}</option>`)
      .join('');
    const valores = divs.map(d => String(d.ordem));
    sel.value = valores.includes(String(anterior)) ? anterior : String(padrao ?? valores[0]);
  });
  divisoesRenderChipsAulas();
  divisoesAtualizarNomeRecuperacao();
}

// Chips de filtro da tela de aulas: um chip por divisão cadastrada no SIREDE.
function divisoesRenderChipsAulas() {
  const wrap = document.getElementById('aulas-divisoes-chips');
  if (!wrap) return;
  const divs = divisoesTurmaAtiva().filter(d => d.ordem != null);
  if (!divs.length) { wrap.innerHTML = ''; return; }
  const atual = (typeof aulasTriFiltro !== 'undefined' && aulasTriFiltro) ? String(aulasTriFiltro) : 'todos';
  const chip = (valor, label) =>
    `<button class="chip orange${String(valor) === atual ? ' active' : ''}" id="aulas-chip-${valor}" data-tri="${valor}" onclick="filtrarAulasTri(this)" style="font-size:11px;padding:4px 10px;">${label}</button>`;
  wrap.innerHTML = chip('todos', 'Todos') + divs.map(d => chip(d.ordem, divisaoRotuloCurto(d))).join('');
}

// ── CAPACIDADE DO BANCO (coluna divisao_id) ──────────────────────────────────
// Nada é inventado: só gravamos `divisao_id` depois de confirmar que a coluna
// existe. Enquanto não existir, o campo legado `trimestre` continua sendo
// gravado (compatibilidade total com as telas atuais).
const _divisoesColunas = new Map();

async function divisoesColunaExiste(tabela, coluna = 'divisao_id') {
  if (!tabela) return false;
  const k = `${tabela}::${coluna}`;
  if (_divisoesColunas.has(k)) return _divisoesColunas.get(k);
  let existe = false;
  try {
    const r = await api(`${tabela}?select=${coluna}&limit=1`);
    existe = Array.isArray(r);
  } catch (e) {
    const msg = String(e?.message || '');
    // Só decide "a coluna não existe" quando o banco disse isso. Falha de rede,
    // sessão ou permissão NÃO pode virar "sem coluna" para o resto da sessão
    // (os lançamentos seguintes perderiam o divisao_id sem aviso).
    if (/does not exist|schema cache|42703|PGRST204/i.test(msg)) {
      _divisoesAviso('coluna-' + k,
        `${tabela}.${coluna} ainda não existe; gravando apenas a coluna legada (trimestre).`);
    } else {
      _divisoesAviso('coluna-incerta-' + k,
        `não foi possível confirmar ${tabela}.${coluna} (${msg}); gravando só a coluna legada desta vez e tentando de novo na próxima gravação.`);
      return false; // sem cache: a próxima gravação refaz a verificação
    }
  }
  _divisoesColunas.set(k, existe);
  return existe;
}

// Acrescenta `divisao_id` ao corpo de um lançamento quando a coluna existe.
async function divisoesComDivisaoId(tabela, body, divisao) {
  if (!divisao || !divisao.id) return body;
  if (!(await divisoesColunaExiste(tabela))) return body;
  return { ...body, divisao_id: divisao.id };
}

// ── REGRA DA RECUPERAÇÃO (aprovada) ──────────────────────────────────────────
// A recuperação substitui o resultado anterior SOMENTE quando for maior. As
// duas notas continuam armazenadas separadamente; nada é sobrescrito.
// PONTO ÚNICO do critério "maior nota". ATENÇÃO: a semântica oficial de
// divisoes.considerar_maior_nota AINDA NÃO foi confirmada; o comportamento
// existente (maior entre base e recuperação) foi mantido, sem usar a flag.
function divisaoConsideraMaiorNota(notaBase, notaRecuperacao) {
  const base = (notaBase == null || notaBase === '' || Number.isNaN(Number(notaBase))) ? null : Number(notaBase);
  const rec = (notaRecuperacao == null || notaRecuperacao === '' || Number.isNaN(Number(notaRecuperacao))) ? null : Number(notaRecuperacao);
  if (rec == null) return base;
  if (base == null) return rec;
  return Math.max(base, rec);
}

// Resultado da divisão com recuperação, no MESMO critério da tela de lançamento
// (avaliacoes.js): a nota da recuperação substitui o resultado somente quando
// for maior, e a recuperação paralela da avaliação de recuperação é um ajuste
// somado DEPOIS. Relatório, ficha e gráfico usam esta função para não
// divergirem do lançamento.
function divisaoResultadoComRecuperacao(base, notaRecuperacao, paralelaRecuperacao) {
  const par = Number(paralelaRecuperacao || 0);
  const r = divisaoConsideraMaiorNota(base, notaRecuperacao);
  return (r == null ? null : r + par);
}

// Resumo anual: soma das divisões normais + recuperação aplicada pela regra
// da maior nota. A recuperação NÃO é somada à pontuação anual e não entra na
// pontuação esperada.
function divisoesResumoAnual(divisoes, somasPorOrdem) {
  const lista = (divisoes && divisoes.length) ? divisoes : divisoesTurmaAtiva();
  let total = 0;
  let esperado = 0;
  const recuperacoes = [];
  lista.forEach(d => {
    const soma = somasPorOrdem ? somasPorOrdem[d.ordem] : null;
    if (divisaoEhRecuperacao(d)) {
      recuperacoes.push({ divisao: d, valor: (soma == null ? null : Number(soma)) });
      return;
    }
    total += Number(soma || 0);
    esperado += Number(divisaoValor(d) || 0);
  });
  recuperacoes.forEach(r => { total = divisaoConsideraMaiorNota(total, r.valor) ?? total; });
  return { total, esperado, recuperacoes };
}
