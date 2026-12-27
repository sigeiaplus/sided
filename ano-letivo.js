// Ano letivo selecionado no SIDEGE.
// Regra aprovada por Henrique em 2026-12-27:
// - o professor vê só as turmas do ano letivo selecionado;
// - no ano ativo, só vínculo vigente hoje (antes do início e depois
//   do término a turma some, sem apagar o histórico);
// - no ano encerrado, o histórico aparece somente para consulta;
// - remover vínculo continua pedindo justificativa no SIREDE.

let anosLetivosDisponiveis = [];
let anoLetivoSelecionado = null;

function hojeSaoPauloISO() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' })
    .format(new Date());
}

function anoLetivoEhEncerrado(periodo) {
  return String(periodo?.situacao || '').trim().toLowerCase() === 'encerrado';
}

function anoLetivoEncerradoSelecionado() {
  if (anoLetivoSelecionado) return anoLetivoEhEncerrado(anoLetivoSelecionado);
  try {
    return String(sessionStorage.getItem('ano_letivo_situacao') || '')
      .trim().toLowerCase() === 'encerrado';
  } catch (e) { return false; }
}

function mensagemAnoLetivoEncerrado() {
  const ano = anoLetivoSelecionado?.ano_administrativo
    || (() => { try { return sessionStorage.getItem('ano_letivo_ano'); } catch (e) { return null; } })();
  return `Ano letivo${ano ? ` ${ano}` : ''} encerrado: somente consulta. Não é possível salvar alterações neste ano.`;
}

function vinculoVigenteEm(dataInicio, dataFim, dia) {
  const inicio = String(dataInicio || '').slice(0, 10);
  const fim = String(dataFim || '').slice(0, 10);
  // Vínculo legado sem datas continua valendo pelo espelho atual;
  // com data, fora do intervalo não opera no ano ativo.
  if (inicio && inicio > dia) return false;
  if (fim && fim < dia) return false;
  return true;
}

function escolherAnoLetivoPadrao(periodos, dia, idSalvo) {
  const lista = [...(periodos || [])].sort((a, b) =>
    Number(b.ano_administrativo || 0) - Number(a.ano_administrativo || 0));
  if (!lista.length) return null;
  const salvo = lista.find(p => String(p.id) === String(idSalvo || ''));
  if (salvo) return salvo;
  const ativos = lista.filter(p => !anoLetivoEhEncerrado(p));
  const vigente = ativos.find(p =>
    (!p.data_inicial || String(p.data_inicial).slice(0, 10) <= dia) &&
    (!p.data_final || String(p.data_final).slice(0, 10) >= dia));
  if (vigente) return vigente;
  const jaComecou = ativos
    .filter(p => !p.data_inicial || String(p.data_inicial).slice(0, 10) <= dia)
    .sort((a, b) => Number(b.ano_administrativo || 0) - Number(a.ano_administrativo || 0));
  if (jaComecou.length) return jaComecou[0];
  if (ativos.length) {
    return [...ativos].sort((a, b) =>
      Number(a.ano_administrativo || 0) - Number(b.ano_administrativo || 0))[0];
  }
  return lista[0];
}

function turmaDoAnoSelecionado(turma, periodo) {
  if (!periodo) return true;
  if (!turma?.periodo_letivo_id) {
    // Turma legada sem ano gravado não pode virar histórico de ano
    // encerrado por chute; ela só aparece no ano ativo selecionado.
    return !anoLetivoEhEncerrado(periodo);
  }
  return String(turma.periodo_letivo_id) === String(periodo.id);
}

function normalizarDisciplinaAno(nome) {
  let n = String(nome || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
  const sinonimos = {
    'ARTES': 'ARTE',
    'LINGUA PORTUGUESA': 'PORTUGUES',
    'LINGUA INGLESA': 'INGLES',
    'EDUCACAO FISICA': 'ED FISICA',
    'ENSINO RELIGIOSO': 'ENS RELIGIOSO',
  };
  return sinonimos[n] || n;
}

function aplicarAnoLetivoUI() {
  const sel = document.getElementById('sel-ano-letivo');
  const aviso = document.getElementById('ano-letivo-aviso');
  const encerrado = anoLetivoEncerradoSelecionado();
  document.body?.classList.toggle('ano-letivo-encerrado', encerrado);
  if (sel) {
    sel.innerHTML = anosLetivosDisponiveis.length
      ? anosLetivosDisponiveis.map(p => {
          const ano = p.ano_administrativo || p.nome || '—';
          const situacao = anoLetivoEhEncerrado(p) ? 'Encerrado' : 'Ativo';
          return `<option value="${String(p.id).replace(/"/g, '&quot;')}">Ano Letivo: ${ano} (${situacao})</option>`;
        }).join('')
      : '<option value="">Ano Letivo: —</option>';
    sel.value = anoLetivoSelecionado ? String(anoLetivoSelecionado.id) : '';
    sel.disabled = anosLetivosDisponiveis.length <= 1;
  }
  if (aviso) {
    aviso.style.display = encerrado ? 'block' : 'none';
    aviso.textContent = encerrado
      ? `${mensagemAnoLetivoEncerrado()} As turmas abaixo são o histórico deste ano.`
      : '';
  }
}

async function carregarAnosLetivos(escolaId) {
  let periodos = [];
  try {
    periodos = await api(
      `periodos_letivos?or=(escola_id.eq.${encodeURIComponent(escolaId)},escola_id.is.null)` +
      '&select=id,escola_id,nome,ano_administrativo,data_inicial,data_final,situacao' +
      '&order=ano_administrativo.desc'
    ) || [];
  } catch (e) {
    console.warn('[Ano letivo] Não foi possível carregar os anos:', e.message);
    periodos = [];
  }
  // Se a escola tem ano próprio, ano genérico de outra origem não entra.
  const proprios = periodos.filter(p => String(p.escola_id || '') === String(escolaId));
  anosLetivosDisponiveis = (proprios.length ? proprios : periodos)
    .sort((a, b) => Number(b.ano_administrativo || 0) - Number(a.ano_administrativo || 0));
  const idSalvo = sessionStorage.getItem('ano_letivo_id');
  anoLetivoSelecionado = escolherAnoLetivoPadrao(
    anosLetivosDisponiveis, hojeSaoPauloISO(), idSalvo);
  if (anoLetivoSelecionado) {
    sessionStorage.setItem('ano_letivo_id', String(anoLetivoSelecionado.id));
    sessionStorage.setItem('ano_letivo_ano', String(anoLetivoSelecionado.ano_administrativo || ''));
    sessionStorage.setItem('ano_letivo_situacao', anoLetivoSelecionado.situacao || 'Ativo');
  } else {
    sessionStorage.removeItem('ano_letivo_id');
    sessionStorage.removeItem('ano_letivo_ano');
    sessionStorage.removeItem('ano_letivo_situacao');
  }
  aplicarAnoLetivoUI();
  return anoLetivoSelecionado;
}

async function selecionarAnoLetivo(periodoId) {
  const periodo = anosLetivosDisponiveis.find(p => String(p.id) === String(periodoId));
  if (!periodo || String(periodo.id) === String(anoLetivoSelecionado?.id || '')) {
    aplicarAnoLetivoUI();
    return;
  }
  anoLetivoSelecionado = periodo;
  sessionStorage.setItem('ano_letivo_id', String(periodo.id));
  sessionStorage.setItem('ano_letivo_ano', String(periodo.ano_administrativo || ''));
  sessionStorage.setItem('ano_letivo_situacao', periodo.situacao || 'Ativo');
  aplicarAnoLetivoUI();

  // Trocar de ano limpa a turma aberta: ela pertencia ao ano anterior.
  turmaAtiva = null;
  turmaDisciplinaAtiva = null;
  alunosTurma = [];
  aulasTurma = [];
  avaliacoesTurma = [];
  sessionStorage.removeItem('td_ativa');
  sessionStorage.removeItem('sided_turma_ativa_id');
  if (typeof _cache === 'object') Object.keys(_cache).forEach(k => delete _cache[k]);
  window.history.replaceState({}, '', '/dashboard');
  if (typeof _executarVoltarDashboard === 'function') _executarVoltarDashboard();

  const profData = JSON.parse(sessionStorage.getItem('prof_data') || '{}');
  if (profData.id && typeof carregarTurmas === 'function') {
    await carregarTurmas(profData.id);
  }
  if (typeof mostrarToast === 'function') {
    mostrarToast(anoLetivoEhEncerrado(periodo)
      ? `Ano Letivo ${periodo.ano_administrativo}: histórico somente consulta.`
      : `Ano Letivo ${periodo.ano_administrativo} selecionado.`);
  }
}

if (typeof module !== 'undefined') {
  module.exports = {
    anoLetivoEhEncerrado, vinculoVigenteEm, escolherAnoLetivoPadrao,
    turmaDoAnoSelecionado, normalizarDisciplinaAno,
  };
}
