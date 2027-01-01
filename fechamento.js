let ftResultados = [];
let ftTriAtivo = 1;
let ftDivisoesDisponiveis = []; // [{ordem, data_inicio, data_fim}], vem de parametro_divisoes
let ftDivisaoEscolhida = null;


// Turmas do fechamento: inclui o histórico do ano selecionado mesmo quando
// o vínculo já terminou (ex.: ano ativo 2026 aberto em 2027, vínculo até
// 31/12). A lista do dashboard só traz vínculo vigente, então ela vazia
// não significa "sem turmas" nem "sem períodos".
async function ftBuscarTurmaDisciplinas(profData) {
  if (typeof todasTurmaDisciplinas !== 'undefined' && todasTurmaDisciplinas.length) {
    return todasTurmaDisciplinas;
  }
  const escolaAtivaId = sessionStorage.getItem('escola_ativa_id') || '';
  const periodo = (typeof anoLetivoSelecionado !== 'undefined') ? anoLetivoSelecionado : null;
  const campos = 'id,disciplinas(id,nome),turmas!inner(id,nome,ano,turno,nivel,codigo,escola_id,periodo_letivo_id,escolas(nome,codigo_escola))';
  const doRecorte = td => td && td.turmas &&
    (!escolaAtivaId || String(td.turmas.escola_id) === String(escolaAtivaId)) &&
    (typeof turmaDoAnoSelecionado !== 'function' || turmaDoAnoSelecionado(td.turmas, periodo));
  let lista = [];
  try {
    lista = (await api(`turma_disciplinas?professor_id=eq.${profData.id}&select=${campos}&limit=1000`) || []).filter(doRecorte);
  } catch (e) { console.warn('[FT] leitura de turma_disciplinas falhou:', e.message); }
  if (lista.length) return lista;
  // Legado: professor_turmas aponta as turmas; reaproveita o
  // turma_disciplina real da turma (mesmo critério do ano encerrado).
  try {
    const pt = await api(`professor_turmas?professor_id=eq.${profData.id}&select=turma_id,disciplina,turmas!inner(id,nome,ano,turno,nivel,codigo,escola_id,periodo_letivo_id,escolas(nome,codigo_escola))`) || [];
    const turmasPt = pt.filter(r => doRecorte({ turmas: r.turmas }));
    if (turmasPt.length) {
      const ids = [...new Set(turmasPt.map(r => r.turma_id))];
      const tds = await api(`turma_disciplinas?turma_id=in.(${ids.join(',')})&select=${campos}&limit=1000`) || [];
      const escolhidas = new Map();
      turmasPt.forEach(r => {
        const daTurma = tds.filter(td => String(td.turmas?.id) === String(r.turma_id));
        const certa = daTurma.find(td =>
          typeof normalizarDisciplinaAno !== 'function' ||
          normalizarDisciplinaAno(td.disciplinas?.nome) === normalizarDisciplinaAno(r.disciplina || profData.disciplina));
        const td = certa || daTurma[0];
        if (td) escolhidas.set(String(td.id), td);
      });
      lista = [...escolhidas.values()].filter(doRecorte);
    }
  } catch (e) { console.warn('[FT] leitura do histórico falhou:', e.message); }
  return lista;
}
function ftRecorteTexto(profData) {
  const ano = (typeof anoLetivoSelecionado !== 'undefined' && anoLetivoSelecionado?.ano_administrativo)
    || sessionStorage.getItem('ano_letivo_ano') || '';
  const escola = profData.escolas?.nome || '';
  return [escola, ano ? `ano letivo ${ano}` : ''].filter(Boolean).join(', ');
}

// ── ETAPA 1: abrir modal e mostrar seleção de divisão ────────────────────────
async function abrirFecharTrimestre() {
  try {
    const el = document.getElementById('modal-fechar-tri');
    if (!el) { console.error('Elemento modal-fechar-tri não encontrado!'); mostrarErro('Não foi possível abrir o fechamento. Recarregue a página.'); return; }

    if (el.parentElement !== document.body) {
      document.body.appendChild(el);
    }

    el.style.cssText = 'display:block;position:fixed;top:0;left:0;right:0;bottom:0;width:100%;height:100%;z-index:99999;background:#F4F2FF;overflow-y:auto;';

    // Reseta para a etapa de seleção sempre que o modal é reaberto
    document.getElementById('ft-selecao-divisao').style.display = 'block';
    document.getElementById('ft-loading').style.display = 'none';
    document.getElementById('ft-secoes').style.display = 'none';
    document.getElementById('ft-sel-tri').style.display = 'none';
    ftDivisaoEscolhida = null;

    const profData = JSON.parse(sessionStorage.getItem('prof_data') || '{}');

    if (!profData.id) {
      document.getElementById('ft-selecao-divisao').style.display = 'none';
      document.getElementById('ft-loading').style.display = 'block';
      document.getElementById('ft-loading').innerHTML = '<div style="color:#E24B4A;text-align:center;padding:32px;">Sessão expirada. Faça login novamente.</div>';
      return;
    }

    document.getElementById('ft-escola-nome').textContent = profData.escolas?.nome || '—';
    const _ftNome = document.getElementById('ft-sidebar-nome');
    if (_ftNome) _ftNome.textContent = profData.nome || '—';
    const _btnContinuar = document.getElementById('ft-btn-continuar');
    if (_btnContinuar) { _btnContinuar.disabled = true; _btnContinuar.style.opacity = '0.5'; }

    await popularSeletorDivisoes(profData);
  } catch(e) {
    console.error('[FT] Erro em abrirFecharTrimestre:', e);
    mostrarErro('Erro: ' + e.message);
  }
}

// ── Busca as divisões reais (parametro_divisoes) e monta a lista de opções ──
// Reaproveita a mesma estrutura já usada dentro de carregarDadosFechamento
// (turma → periodo_letivo_id → matrizes_curriculares → parametro_divisoes).
// Não cria nenhuma tabela ou estrutura nova.
async function popularSeletorDivisoes(profData) {
  const lista = document.getElementById('ft-lista-divisoes');
  lista.innerHTML = skeletonHtml(3);

  try {
    const tdList = await ftBuscarTurmaDisciplinas(profData);

    // Divisões reais: carregadas pelo núcleo divisoes.js (parametro_divisoes +
    // divisoes), por contexto escola + periodo letivo. Nenhuma lista fixa de
    // trimestres: o que o SIREDE cadastrar é o que aparece aqui.
    const contextos = [...new Map(tdList.map(td => {
      const t = td.turmas || {};
      if (!t.escola_id || !t.periodo_letivo_id) return null;
      return [`${t.escola_id}::${t.periodo_letivo_id}`, { escolaId: t.escola_id, periodoId: t.periodo_letivo_id }];
    }).filter(Boolean)).values()];

    if (!contextos.length) {
      const escolaId = sessionStorage.getItem('escola_ativa_id') || profData.escola_id || profData.escolas?.id;
      const periodoId = (typeof anoLetivoSelecionado !== 'undefined' && anoLetivoSelecionado?.id)
        || sessionStorage.getItem('ano_letivo_id');
      if (escolaId && periodoId) contextos.push({ escolaId, periodoId });
    }
    for (const ctx of contextos) {
      await divisoesCarregarContexto(ctx.escolaId, ctx.periodoId);
    }

    // Deduplica por ordem_divisao (a mesma ordem pode existir em parâmetros de escolas diferentes)
    const porOrdem = new Map();
    contextos.forEach(ctx => {
      divisoesDoContexto(ctx.escolaId, ctx.periodoId).forEach(d => {
        if (d.ordem == null) return;
        if (!porOrdem.has(d.ordem)) porOrdem.set(d.ordem, d);
      });
    });
    ftDivisoesDisponiveis = [...porOrdem.values()].sort((a, b) => a.ordem - b.ordem);

    const selHeader = document.getElementById('ft-sel-tri');

    // Sem configuração não se inventam trimestres: informa o que falta no SIREDE.
    if (!ftDivisoesDisponiveis.length) {
      const recorte = ftRecorteTexto(profData);
      lista.innerHTML = `<div role="status" style="color:var(--text);background:var(--purple-light);border:1.5px solid var(--border);border-radius:12px;text-align:center;padding:20px;font-size:13px;line-height:1.5;">
        Nenhum período encontrado para este recorte${recorte ? ` (${recorte})` : ''}. Confira o ano letivo selecionado e tente de novo.
      </div>`;
      selHeader.innerHTML = '';
      return;
    }

    lista.innerHTML = ftDivisoesDisponiveis.map(d => {
      const label = divisaoRotulo(d, { prefixo: 'Período' });
      const periodo = divisaoVigenciaTexto(d);
      return `
        <div class="ft-divisao-opcao" data-ordem="${d.ordem}" onclick="selecionarDivisaoFechamento(${d.ordem}, this)"
          style="border:1.5px solid var(--border);border-radius:12px;padding:14px 16px;cursor:pointer;transition:all 0.15s;">
          <div style="font-size:14px;font-weight:700;color:var(--text);">${label}</div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">${periodo}</div>
        </div>`;
    }).join('');

    // Popula também o seletor do cabeçalho (usado depois de já estar dentro do fechamento)
    selHeader.innerHTML = ftDivisoesDisponiveis.map(d =>
      `<option value="${d.ordem}">${divisaoRotulo(d, { prefixo: 'Período' })}</option>`
    ).join('');

  } catch (e) {
    console.error('[FT] Erro ao popular períodos:', e);
    lista.innerHTML = `<div style="color:#E24B4A;text-align:center;padding:20px;">Erro ao carregar os períodos: ${e.message}</div>`;
  }
}

function selecionarDivisaoFechamento(ordem, el) {
  ftDivisaoEscolhida = ordem;
  document.querySelectorAll('.ft-divisao-opcao').forEach(o => {
    o.style.borderColor = 'var(--border)';
    o.style.background = 'var(--white)';
  });
  el.style.borderColor = 'var(--purple)';
  el.style.background = 'var(--purple-light)';
  const btn = document.getElementById('ft-btn-continuar');
  btn.disabled = false;
  btn.style.opacity = '1';
}

// ── ETAPA 2: usuário confirma a divisão escolhida → dispara o carregamento ──
async function continuarParaFechamento() {
  if (!ftDivisaoEscolhida) return;
  ftTriAtivo = ftDivisaoEscolhida;
  document.getElementById('ft-sel-tri').value = String(ftTriAtivo);
  document.getElementById('ft-sel-tri').style.display = 'inline-block';

  document.getElementById('ft-selecao-divisao').style.display = 'none';
  document.getElementById('ft-loading').style.display = 'block';

  const profData = JSON.parse(sessionStorage.getItem('prof_data') || '{}');
  await carregarDadosFechamento(profData, ftTriAtivo);
}

async function filtrarFechamentoTri(tri) {
  ftTriAtivo = parseInt(tri);
  const profData = JSON.parse(sessionStorage.getItem('prof_data') || '{}');
  document.getElementById('ft-loading').style.display = 'block';
  document.getElementById('ft-secoes').style.display = 'none';
  await carregarDadosFechamento(profData, ftTriAtivo);
}

async function carregarDadosFechamento(profData, tri) {
  try {
  // Usar todasTurmaDisciplinas já carregado no dashboard
  const tdList = await ftBuscarTurmaDisciplinas(profData);

  if (!tdList.length) {
    document.getElementById('ft-loading').innerHTML = '<div style="padding:32px;text-align:center;color:var(--text-muted);">Nenhuma turma associada.</div>';
    return;
  }

  const tdIds = tdList.map(td => td.id).join(',');
  const fechados = tdIds
    ? await api(`trimestres_fechados?turma_disciplina_id=in.(${tdIds})&trimestre=eq.${tri}&aberto_em=is.null&select=turma_disciplina_id,fechado_em`) || []
    : [];
  const fechadosSet = new Set(fechados.map(f => f.turma_disciplina_id));
  const fechadosMap = {};
  fechados.forEach(f => { fechadosMap[f.turma_disciplina_id] = f; });

  const resultados = (await Promise.all(tdList.map(async td => {
    const t = td.turmas;
    if (!t) return [];
    const discNome = td.disciplinas?.nome || null;

    if (fechadosSet.has(td.id)) {
      return [{ turma: t, td, status: 'fechada', p: null, fechadoEm: fechadosMap[td.id]?.fechado_em, disciplina: discNome }];
    }

    const alunos = await api(`alunos?turma_id=eq.${t.id}&select=id`) || [];
    const totalAlunos = alunos.length;

    // Datas da divisão vêm do núcleo divisoes.js (parametro_divisoes, via
    // turma → periodo_letivo_id → matriz → parametro_id), carregado uma vez
    // por contexto e reaproveitado por toda a tela.
    await divisoesGarantirDaTurma(t);
    const _divisaoAtual = divisaoDaTurmaPorOrdem(t, tri);
    const _triIni = _divisaoAtual?.dataIni || null;
    const _triFim = _divisaoAtual?.dataFim || null;
    // Fallback: se a turma ainda não tem período letivo vinculado, ou a
    // escola ainda não cadastrou as datas da divisão, não filtra por
    // data (evita usar data errada de outra escola/ano silenciosamente).
    const _aulasRaw = (_triIni && _triFim)
      ? (await api(`aulas?turma_disciplina_id=eq.${td.id}&data=gte.${_triIni}&data=lte.${_triFim}&select=id`)
         || await api(`aulas?turma_id=eq.${t.id}&professor_id=eq.${profData.id}&data=gte.${_triIni}&data=lte.${_triFim}&select=id`)
         || [])
      : (await api(`aulas?turma_disciplina_id=eq.${td.id}&select=id`)
         || await api(`aulas?turma_id=eq.${t.id}&professor_id=eq.${profData.id}&select=id`)
         || []);
    const aulas = Array.isArray(_aulasRaw) ? _aulasRaw : [];
    const totalAulasCriadas = aulas.length;
    // Antes: 1 query por aula (N+1). Depois: 1 única query buscando todas
    // as chamadas das aulas dessa turma de uma vez, em lotes de 100 ids
    // para não estourar limite de URL do Supabase.
    // IMPORTANTE: cada aula tem 1 linha de chamada POR ALUNO, então o
    // total de linhas (aulas x alunos) facilmente ultrapassa o limite
    // padrão de 1000 linhas do PostgREST/Supabase — por isso pagina-se
    // cada lote de ids com Range até esgotar os registros, em vez de
    // confiar numa única página.
    let aulasComChamada = 0;
    if (totalAulasCriadas > 0) {
      const aulaIds = aulas.map(a => a.id);
      const LOTE = 100;
      const PAGINA = 1000;
      const idsComChamada = new Set();
      for (let i = 0; i < aulaIds.length; i += LOTE) {
        const loteIds = aulaIds.slice(i, i + LOTE);
        let offset = 0;
        while (true) {
          const registros = await api(`chamadas?aula_id=in.(${loteIds.join(',')})&select=aula_id`, {
            headers: { Range: `${offset}-${offset + PAGINA - 1}` }
          }) || [];
          registros.forEach(r => idsComChamada.add(r.aula_id));
          if (registros.length < PAGINA) break;
          offset += PAGINA;
        }
      }
      aulasComChamada = idsComChamada.size;
    }
    const temPendAulas = aulasComChamada < totalAulasCriadas;

    // Pontuação da divisão vem de parametro_divisoes.valor_divisao. Sem valor
    // cadastrado, a pendência fica explícita — não se assume 30/40.
    const maxPontosTri = divisaoValor(_divisaoAtual);
    const avais = await api(`avaliacoes?turma_disciplina_id=eq.${td.id}&trimestre=eq.${tri}&tipo=eq.normal&select=id,nome,pontos`)
      || await api(`avaliacoes?turma_id=eq.${t.id}&professor_id=eq.${profData.id}&trimestre=eq.${tri}&tipo=eq.normal&select=id,nome,pontos`)
      || [];

    const avaisNormais = avais.filter(av => !av.nome?.startsWith('__NOTA_FINAL__'));
    let pontosLancados = 0;
    if (avaisNormais.length > 0 && totalAlunos > 0) {
      const ids = avaisNormais.map(a => a.id).join(',');
      const notas = await api(`notas?avaliacao_id=in.(${ids})&select=avaliacao_id,nota,nao_realizado`) || [];
      const contPorAval = {};
      notas.forEach(n => { if (n.nota !== null || n.nao_realizado) contPorAval[n.avaliacao_id] = (contPorAval[n.avaliacao_id]||0)+1; });
      avaisNormais.forEach(av => { if ((contPorAval[av.id]||0) >= totalAlunos) pontosLancados += Number(av.pontos); });
    }
    // Nota Final registrada para todos os alunos (valor final em recuperacao_paralela)
    // substitui a soma: a divisão conta como totalmente lançada, sem somar às normais.
    const avaisNotaFinal = avais.filter(av => av.nome?.startsWith('__NOTA_FINAL__'));
    if (avaisNotaFinal.length > 0 && totalAlunos > 0 && maxPontosTri != null) {
      const idsAlunos = new Set(alunos.map(a => a.id));
      const idsNF = avaisNotaFinal.map(a => a.id).join(',');
      const notasNF = await api(`notas?avaliacao_id=in.(${idsNF})&select=avaliacao_id,aluno_id,recuperacao_paralela`) || [];
      const contNF = {};
      notasNF.forEach(n => {
        if (idsAlunos.has(n.aluno_id) && n.recuperacao_paralela !== null && n.recuperacao_paralela !== undefined) {
          contNF[n.avaliacao_id] = (contNF[n.avaliacao_id] || 0) + 1;
        }
      });
      if (avaisNotaFinal.some(av => (contNF[av.id] || 0) >= totalAlunos)) pontosLancados = maxPontosTri;
    }
    // O contador nunca ultrapassa a pontuação da divisão.
    if (maxPontosTri != null && pontosLancados > maxPontosTri) pontosLancados = maxPontosTri;
    // Pendências conforme o TIPO DE LANÇAMENTO da divisão: tipos sem avaliação
    // (ex.: lançamento apenas de frequência) não exigem nota lançada.
    const tipoLancDiv = _divisaoAtual?.tipoLancamento || null;
    const exigeNota = !tipoLancDiv || /avalia|soma|nota|conceito/i.test(String(tipoLancDiv));
    const temPendNotas = !exigeNota ? false : (maxPontosTri == null ? true : pontosLancados < maxPontosTri);
    const status = (temPendAulas || temPendNotas) ? 'pendencia' : 'apta';
    return [{ turma: t, td, status, disciplina: discNome, p: {
      totalAulasCriadas, aulasLecionadas: aulasComChamada, temPendAulas,
      tipoLancamento: _divisaoAtual?.tipoLancamento || null,
      pontosLancados, maxPontosTri, temPendNotas, configDivisaoOk: maxPontosTri != null
    }}];
  }))).flat();

  ftResultados = resultados;

  document.getElementById('ft-loading').style.display = 'none';
  document.getElementById('ft-secoes').style.display = 'block';

  document.querySelectorAll('[data-ft]').forEach(c => resetChipFt(c));
  const defaultSection = ftResultados.some(r => r.status === 'pendencia')
    ? 'pendencias'
    : ftResultados.some(r => r.status === 'apta')
      ? 'aptas'
      : 'fechadas';
  const chipDefault = document.querySelector(`[data-ft="${defaultSection}"]`);
  if (chipDefault) ativarChipFt(chipDefault);
  renderFechamentoCategoria(defaultSection);
  } catch(e) {
    console.error('Erro em carregarDadosFechamento:', e);
    document.getElementById('ft-loading').innerHTML = `<div style="color:#E24B4A;text-align:center;padding:32px;">Erro ao carregar: ${e.message}</div>`;
    mostrarErro('Erro ao carregar dados do fechamento.');
  }
}

function resetChipFt(el) {
  el.style.background = 'var(--white)';
  el.style.borderColor = 'var(--border)';
  el.style.color = 'var(--text-muted)';
}

function ativarChipFt(el) {
  const cores = { pendencias: '#E24B4A', aptas: '#22C55E', fechadas: '#9A8FC0' };
  const cor = cores[el.dataset.ft] || 'var(--purple)';
  el.style.background = cor;
  el.style.borderColor = cor;
  el.style.color = '#fff';
}

function filtrarCategoria(el) {
  document.querySelectorAll('[data-ft]').forEach(c => resetChipFt(c));
  ativarChipFt(el);
  renderFechamentoCategoria(el.dataset.ft);
}

function renderFechamentoCategoria(categoria) {
  const aviso = document.getElementById('ft-aviso');
  const label = document.getElementById('ft-secao-label');
  const lista  = document.getElementById('ft-lista-turmas');

  aviso.style.display = 'none';
  lista.innerHTML = '';
  label.innerHTML = '';

  const cardBase = (r, extra) => {
    const discLabel = r.isFundI && r.disciplina
      ? `<div style="display:inline-block;margin-bottom:6px;background:var(--purple-light);color:var(--purple);font-size:11px;font-weight:700;padding:3px 10px;border-radius:20px;">${r.disciplina}</div>`
      : `<div style="font-size:12px;color:var(--text);margin-bottom:2px;">${r.turma.disciplina || '—'}</div>`;
    return `
    <div style="background:var(--white);border:1px solid var(--border);border-radius:14px;padding:16px 18px;margin-bottom:10px;">
      <div style="font-size:11px;font-weight:700;color:var(--purple);margin-bottom:4px;">${r.turma.ano}</div>
      <div style="font-size:13px;font-weight:700;color:var(--text);margin-bottom:2px;">${r.turma.codigo} — ${r.turma.nome}</div>
      <div style="font-size:12px;color:var(--text-muted);margin-bottom:4px;">${r.turma.escolas?.nome || ''}</div>
      ${discLabel}
      <div style="font-size:12px;font-weight:700;color:var(--text);text-transform:uppercase;">${r.turma.turno || ''}</div>
      ${extra}
    </div>`;
  };

  if (categoria === 'pendencias') {
    const itens = ftResultados.filter(r => r.status === 'pendencia');
    label.innerHTML = `<strong>Turmas com pendências</strong>`;
    if (itens.length) {
      aviso.style.display = 'flex';
      document.getElementById('ft-aviso-txt').textContent = 'Para o fechamento do período é necessário resolver as pendências de cada turma antes de prosseguir.';
    }
    lista.innerHTML = itens.length ? itens.map(r => cardBase(r, `
      <div style="margin-top:12px;">
        <div style="display:flex;gap:16px;font-size:12px;margin-bottom:10px;flex-wrap:wrap;justify-content:flex-end;">
          <span style="color:${r.p.temPendAulas?'#E24B4A':'var(--text-muted)'};">Aulas lecionadas: <strong>${r.p.aulasLecionadas}/${r.p.totalAulasCriadas}</strong></span>
          <span style="color:${r.p.temPendNotas?'#E24B4A':'var(--text-muted)'};">Notas registradas: <strong>${r.p.pontosLancados}/${r.p.maxPontosTri ?? '—'}</strong></span>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">
          <button onclick="irParaTurma('${r.turma.id}','aulas')" style="padding:7px 14px;border-radius:8px;border:none;background:${r.p.temPendAulas?'#E24B4A':'#9CA3AF'};color:#fff;font-family:'Sora',sans-serif;font-size:12px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:5px;">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
            Ajustar Aulas
          </button>
          <button onclick="irParaTurma('${r.turma.id}','avaliacoes')" style="padding:7px 14px;border-radius:8px;border:none;background:${r.p.temPendNotas?'#E24B4A':'#9CA3AF'};color:#fff;font-family:'Sora',sans-serif;font-size:12px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:5px;">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
            Ajustar Avaliações
          </button>
        </div>
      </div>`)).join('')
    : '<div style="text-align:center;padding:32px;color:var(--text-muted);font-size:13px;">Nenhuma turma com pendências</div>';

  } else if (categoria === 'aptas') {
    const itens = ftResultados.filter(r => r.status === 'apta');
    label.innerHTML = `<strong>Turmas aptas</strong>`;
    if (itens.length) {
      aviso.style.display = 'flex';
      document.getElementById('ft-aviso-txt').textContent = 'Todas as avaliações estão lançadas. Pronta para fechar!';
    }
    lista.innerHTML = itens.length ? itens.map(r => cardBase(r, `
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:12px;">
        <div style="display:flex;gap:12px;font-size:12px;color:var(--text-muted);">
          <span>Aulas lecionadas: <strong>${r.p.aulasLecionadas}/${r.p.totalAulasCriadas}</strong></span>
          <span>Notas: <strong>${r.p.pontosLancados}/${r.p.maxPontosTri ?? '—'}</strong></span>
        </div>
        <button onclick="confirmarFecharTrimestre('${r.td.id}', '${r.disciplina||''}', this)"
          style="padding:9px 20px;border-radius:10px;border:none;background:#22C55E;color:#fff;font-family:'Sora',sans-serif;font-size:13px;font-weight:700;cursor:pointer;"
          onmouseover="this.style.opacity=0.85" onmouseout="this.style.opacity=1">
          Fechar período
        </button>
      </div>`)).join('')
    : '<div style="text-align:center;padding:32px;color:var(--text-muted);font-size:13px;">Nenhuma turma apta no momento</div>';

  } else if (categoria === 'fechadas') {
    const itens = ftResultados.filter(r => r.status === 'fechada');
    label.innerHTML = `<strong>Turmas fechadas</strong>`;
    lista.innerHTML = itens.length ? itens.map(r => {
      const data = r.fechadoEm ? new Date(r.fechadoEm).toLocaleDateString('pt-BR') : '—';
      return cardBase(r, `
        <div style="display:flex;justify-content:flex-end;margin-top:10px;">
          <div style="display:flex;align-items:center;gap:6px;background:var(--purple-light);padding:5px 12px;border-radius:20px;">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--purple)" stroke-width="2.5" stroke-linecap="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>
            <span style="font-size:11px;font-weight:700;color:var(--purple);">Fechado em ${data}</span>
          </div>
        </div>`);
    }).join('')
    : '<div style="text-align:center;padding:32px;color:var(--text-muted);font-size:13px;">Nenhuma turma fechada ainda</div>';
  }
}

async function confirmarFecharTrimestre(tdId, disciplina, btn) {
  if (disciplina && typeof disciplina === 'object') { btn = disciplina; disciplina = ''; }
  const discMsg = disciplina ? ` (${disciplina})` : '';
  const executar = async () => {
  btn.disabled = true;
  btn.textContent = 'Fechando...';
  const profData = JSON.parse(sessionStorage.getItem('prof_data') || '{}');
  // Buscar turma_id a partir do td
  const tdObj = ftResultados.find(r => r.td?.id === tdId || String(r.td?.id) === String(tdId));
  const turmaId = tdObj?.turma?.id;
  try {
    const tdObjDiv = ftResultados.find(r => r.td?.id === tdId || String(r.td?.id) === String(tdId));
    // A divisão vem da turma que está sendo fechada (o fechamento percorre várias
    // turmas/escolas), nunca da turma aberta na tela.
    await divisoesGarantirDaTurma(tdObjDiv?.turma);
    const divisaoFechada = divisaoDaTurmaPorOrdem(tdObjDiv?.turma, ftTriAtivo) || tdObjDiv?.p?.divisao || null;
    if (divisaoFechada && divisaoFormulaNaoSuportada(divisaoFechada)) {
      btn.disabled = false;
      btn.textContent = 'Fechar período';
      mostrarErro(divisaoFormulaMensagem(divisaoFechada) + ' O fechamento foi bloqueado até a regra ser definida.');
      return;
    }
    const body = {
      turma_disciplina_id: tdId,
      turma_id: turmaId || null,
      trimestre: ftTriAtivo, // compatibilidade: a ordem da divisão
      fechado_em: new Date().toISOString()
    };
    // `divisao_id` só é gravado depois de confirmar que a coluna existe.
    const bodyFinal = await divisoesComDivisaoId('trimestres_fechados', body, divisaoFechada);
    await api('trimestres_fechados', { method: 'POST', body: JSON.stringify(bodyFinal) });
    btn.textContent = 'Fechado!';
    btn.style.background = '#22C55E';
    if (typeof invalidarCacheBloqueio === 'function') invalidarCacheBloqueio(ftTriAtivo);
    else if (typeof _bloqueioCache !== 'undefined' && _bloqueioCache) {
      Object.keys(_bloqueioCache).forEach(k => { if (k.endsWith(`::${ftTriAtivo}`)) delete _bloqueioCache[k]; });
    }
    await new Promise(r => setTimeout(r, 900));
    await carregarDadosFechamento(profData, ftTriAtivo);
  } catch(e) {
    btn.disabled = false;
    btn.textContent = 'Fechar período';
    mostrarErro('Erro ao fechar. Tente novamente.');
    throw e;
  }
  };
  if (typeof window !== 'undefined' && window.confirmarSalvarPacote) {
    return window.confirmarSalvarPacote(
      `fechar o período${discMsg}. Após fechar, nenhum dado poderá ser editado. Somente o Administrador poderá reabrir`,
      executar);
  }
  if (!confirm(`Tem certeza? Após fechar${discMsg}, nenhum dado poderá ser editado. Somente o Administrador poderá reabrir.`)) return;
  return executar();
}

async function irParaTurmaDisc(turmaId, pagina, disciplina) {
  await irParaTurma(turmaId, pagina);
  if (disciplina) {
    setTimeout(() => {
      const sel = document.querySelector('#modal-nova-aula select[name="disciplina"], #sel-disciplina-aula, select.disciplina-aula');
      if (sel) {
        for (let i = 0; i < sel.options.length; i++) {
          if (sel.options[i].value === disciplina || sel.options[i].text === disciplina) {
            sel.selectedIndex = i;
            sel.dispatchEvent(new Event('change'));
            break;
          }
        }
      }
    }, 800);
  }
}

async function irParaTurma(turmaId, pagina) {
  document.getElementById('modal-fechar-tri').style.display = 'none';
  ftDivisaoEscolhida = null;
  if (!todasTurmas.find(t => t.id === turmaId)) {
    const profData = JSON.parse(sessionStorage.getItem('prof_data') || '{}');
    await carregarTurmas(profData.id);
  }
  await abrirTurma(turmaId);
  await abrirPagina(pagina);
}

function fecharModalFechamento() {
  document.getElementById('modal-fechar-tri').style.display = 'none';
  ftDivisaoEscolhida = null;
}
