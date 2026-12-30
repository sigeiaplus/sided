// ------------------------------------------------------------
// VALORES POR DIVISÃO (pontuação máxima e média mínima) —
// agora vêm do núcleo divisoes.js (parametro_divisoes.valor_divisao).
// `carregarValoresDivisaoDaTurma()` e `valoresDaDivisao()` mantêm
// as assinaturas antigas para as chamadas síncronas deste arquivo
// (cnt_validar, abrirNotasAluno, etc.) e de relatorios.js.
// ------------------------------------------------------------

// ------------------------------------------------------------
// REGRAS ÚNICAS DE CÁLCULO (compartilhadas por sincronização, telas e
// relatórios). Nenhuma delas define regra pedagógica: apenas aplicam a
// configuração da divisão (divisoes.js).
// ------------------------------------------------------------

// Contribuição de UMA nota lançada ao total da divisão (soma de componentes):
//  • ausente            → não conta nada;
//  • não realizado      → zera a nota; a recuperação paralela continua contando;
//  • demais             → nota + recuperação paralela.
// Mesma regra de relatorios.js e de sincronizarTotalTrimestre.
function _notaContribuicao(n) {
  if (!n || n.ausente) return 0;
  let total = 0;
  if (!n.nao_realizado && n.nota !== null && n.nota !== undefined) total += Number(n.nota);
  if (n.recuperacao_paralela !== null && n.recuperacao_paralela !== undefined) total += Number(n.recuperacao_paralela);
  return total;
}

// ── RECUPERAÇÃO NO RESULTADO DO ALUNO (regra única) ─────────────────────────
// Reúne as linhas de `notas` das avaliações de RECUPERAÇÃO de um aluno e aplica
// a regra já aprovada (divisaoResultadoComRecuperacao): a nota da recuperação
// substitui o resultado base só quando for maior, e a recuperação paralela da
// própria recuperação é um ajuste somado depois. Nada é gravado aqui: as notas
// continuam armazenadas separadamente em `notas`, então não há soma em dobro.
//  • linha removida DESTA recuperação (_recExcluido) → não entra;
//  • "não realizado" / "ausente" na recuperação      → a recuperação não vale;
//  • linha sem nota e sem paralela                    → não altera o resultado.
function _recResumoAluno(linhas) {
  let nota = 0, paralela = 0, aplicada = false;
  (linhas || []).forEach(n => {
    if (!n || _recExcluido(n) || n.nao_realizado || n.ausente) return;
    const temNota = n.nota !== null && n.nota !== undefined && n.nota !== '' && !Number.isNaN(Number(n.nota));
    const temPar  = n.recuperacao_paralela !== null && n.recuperacao_paralela !== undefined && n.recuperacao_paralela !== '' && !Number.isNaN(Number(n.recuperacao_paralela));
    if (!temNota && !temPar) return;
    if (temNota) nota += Number(n.nota);
    if (temPar) paralela += Number(n.recuperacao_paralela);
    aplicada = true;
  });
  return { aplicada, nota, paralela };
}

// Resultado final = base (avaliações normais) com a recuperação aplicada.
// Sem recuperação válida devolve a base, exatamente como antes.
function _resultadoComRecuperacao(base, linhasRecuperacao) {
  const r = _recResumoAluno(linhasRecuperacao);
  if (!r.aplicada) return base;
  return divisaoResultadoComRecuperacao(base, r.nota, r.paralela) ?? base;
}

// Média mínima da RECUPERAÇÃO: exclusivamente a configurada em
// parametro_divisoes.media_minima (divisaoMediaMinima). Sem configuração
// devolve null e nenhum corte é inventado; inclusão manual continua.
function _mediaMinimaRecuperacao(divisao) {
  return divisaoMediaMinima(divisao);
}

// Alunos elegíveis à recuperação: dependem da média mínima configurada.
// Sem configuração, nenhum corte é inventado: avisa o
// usuário e não lista ninguém automaticamente (inclusão manual continua
// disponível).
function _alunosElegiveisRecuperacao(divisao, somaTri, limiteOverride) {
  // Recuperação final: limiar é media_minima_anual (decisão Henrique),
  // passado pela tela; paralela usa media_minima da divisão.
  const limite = limiteOverride !== undefined ? limiteOverride : _mediaMinimaRecuperacao(divisao);
  if (limite == null) {
    divisoesAvisarUsuario('media-minima-' + (divisao?.id ?? 'sem-divisao'), divisaoMediaMinimaAusenteMsg(divisao));
    return [];
  }
  return alunosTurma.filter(a => (somaTri[a.id] || 0) < limite);
}

// Grava notas_confirmadas sem duplicar. A chave lógica da integração é
// (aluno_id, turma_disciplina_id, divisao_id), mas o ON CONFLICT precisa
// apontar para a restrição UNIQUE que existe de fato no banco:
// notas_confirmadas_aluno_trimestre_disc_key = (aluno_id, trimestre,
// turma_disciplina_id). Como trimestre = divisoes.ordem (1:1 com divisao_id
// dentro da escola), as duas chaves identificam o mesmo registro.
// Registros legados sem divisao_id/turma_disciplina_id são localizados antes
// de gravar (PostgreSQL não considera NULL igual a NULL em índice único).
const NOTAS_CONFIRMADAS_ON_CONFLICT = 'aluno_id,trimestre,turma_disciplina_id';
// Consolidação central (Etapa 2): único caminho de gravação oficial.
// Serializa operações da mesma chave, bloqueia colisão entre divisões com
// a mesma ordem e respeita bloqueado_secretaria sem sobrescrever.
const _consolidacaoFilas = new Map();
function _chaveConsolidacao(r) {
  return [r.aluno_id, r.turma_disciplina_id, r.divisao_id || ('tri:' + r.trimestre)].join('|');
}
async function _validarConsolidacao(reg) {
  if (reg.turma_disciplina_id != null && reg.trimestre != null) {
    const totais = await api(
      `totais_disciplina_trimestre?aluno_id=eq.${encodeURIComponent(reg.aluno_id)}&turma_disciplina_id=eq.${encodeURIComponent(reg.turma_disciplina_id)}&trimestre=eq.${encodeURIComponent(reg.trimestre)}&select=divisao_id,bloqueado_secretaria`
    ) || [];
    if (totais.some(t => t.bloqueado_secretaria === true)) {
      throw new Error('Nota bloqueada pela secretaria: consolidação não sobrescreve registro bloqueado.');
    }
  }
  if (reg.divisao_id != null && reg.turma_disciplina_id != null && reg.trimestre != null) {
    const existentes = await api(
      `notas_confirmadas?aluno_id=eq.${encodeURIComponent(reg.aluno_id)}&turma_disciplina_id=eq.${encodeURIComponent(reg.turma_disciplina_id)}&trimestre=eq.${encodeURIComponent(reg.trimestre)}&select=id,divisao_id`
    ) || [];
    const colisao = existentes.find(e => e.divisao_id != null && String(e.divisao_id) !== String(reg.divisao_id));
    if (colisao) {
      throw new Error('Colisão de divisões com a mesma ordem: já existe nota oficial de outra divisão neste trimestre. Nada foi gravado.');
    }
  }
}
async function _gravarNotasConfirmadas(registros) {
  const lista0 = Array.isArray(registros) ? registros : [registros];
  const chaves = [...new Set(lista0.map(_chaveConsolidacao))].sort();
  const executar = async () => {
    for (const reg of lista0) await _validarConsolidacao(reg);
    return _gravarNotasConfirmadasInterno(lista0);
  };
  let anterior = Promise.resolve();
  chaves.forEach(c => { anterior = Promise.all([anterior, _consolidacaoFilas.get(c) || Promise.resolve()]); });
  const atual = anterior.then(executar, executar);
  chaves.forEach(c => _consolidacaoFilas.set(c, atual.catch(() => {})));
  return atual;
}
async function _gravarNotasConfirmadasInterno(registros) {
  const lista = Array.isArray(registros) ? registros : [registros];
  const comChave = lista.filter(r => r.turma_disciplina_id != null && r.divisao_id != null);
  const semChave = lista.filter(r => r.turma_disciplina_id == null || r.divisao_id == null);
  const resultados = [];
  if (comChave.length) {
    resultados.push(await api(`notas_confirmadas?on_conflict=${NOTAS_CONFIRMADAS_ON_CONFLICT}`, {
      method : 'POST',
      headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
      body   : JSON.stringify(comChave)
    }));
  }
  for (const reg of semChave) {
    const filtroTd = reg.turma_disciplina_id
      ? `&turma_disciplina_id=eq.${encodeURIComponent(reg.turma_disciplina_id)}`
      : `&turma_disciplina_id=is.null`;
    const filtroDiv = reg.divisao_id
      ? `&divisao_id=eq.${encodeURIComponent(reg.divisao_id)}`
      : `&trimestre=eq.${reg.trimestre}`;
    const ja = await api(
      `notas_confirmadas?aluno_id=eq.${encodeURIComponent(reg.aluno_id)}${filtroTd}${filtroDiv}&select=id&limit=1`
    ) || [];
    if (ja[0]?.id != null) {
      resultados.push(await api(`notas_confirmadas?id=eq.${ja[0].id}`, { method: 'PATCH', body: JSON.stringify(reg) }));
    } else {
      resultados.push(await api('notas_confirmadas', { method: 'POST', body: JSON.stringify(reg) }));
    }
  }
  return resultados;
}

// Erro de restrição do banco (ex.: avaliacoes_trimestre_check) em linguagem clara.
// Nunca troca a divisão por outra para "passar" na restrição.
function _erroRestricaoDivisao(e, divisao, tabela) {
  const msg = String(e?.message || '');
  if (!/check constraint|violates check|23514|_trimestre_check/i.test(msg)) return null;
  const rotulo = divisao ? divisaoRotulo(divisao) : 'selecionada';
  return `O banco não aceita lançamentos em "${tabela}" para a divisão "${rotulo}" (restrição de trimestre no banco). Nada foi gravado e a divisão não foi alterada. É necessário ajustar a restrição no banco/SIREDE.`;
}

// ------------------------------------------------------------
// SINCRONIZAÇÃO DE totais_disciplina_trimestre
// ------------------------------------------------------------
// O SIDEGE é a fonte de verdade do total (calcula em tempo real
// a partir das notas). O trigger de banco que recalculava esse
// total sozinho foi desativado por gerar valores acumulados
// incorretos. A partir de agora, toda vez que uma nota é salva
// ou editada, o SIDEGE recalcula o total do trimestre a partir
// das notas reais (query fresca, sem depender de cache/estado
// local) e faz upsert em totais_disciplina_trimestre.
//
// Respeita bloqueado_secretaria: se a secretaria travou o total,
// o SIDEGE não sobrescreve — só loga e segue.
// ------------------------------------------------------------
async function sincronizarTotalTrimestre(alunoId, turmaDisciplinaId, trimestre) {
  if (!alunoId || !turmaDisciplinaId || trimestre == null) return;

  // O total da divisão é a SOMA DE COMPONENTES configurada no SIREDE. Sem
  // fórmula suportada não se grava total (nada de soma por padrão), e a
  // divisão de recuperação não tem total de componentes: o resultado dela é o
  // critério de recuperação aplicado sobre a nota base.
  const divisaoSync = divisaoPorValor(trimestre);
  if (!divisaoSync) {
    divisoesAvisarUsuario('sync-sem-divisao-' + trimestre,
      `Divisão ${trimestre} não encontrada na configuração do SIREDE: o total não foi atualizado.`);
    return;
  }
  if (divisaoEhRecuperacao(divisaoSync)) {
    console.log('[sincronizarTotalTrimestre] Divisão de recuperação não gera total de componentes.', { trimestre });
    return;
  }
  const formulaSt = divisaoFormulaStatus(divisaoSync);
  if (!formulaSt.ok) {
    divisoesAvisarUsuario('sync-formula-' + divisaoSync.id,
      `Divisão "${divisaoRotulo(divisaoSync)}": ${formulaSt.motivo}`);
    return;
  }

  try {
    // Busca disciplina_id direto de turma_disciplinas — não depende do shape
    // de turmaDisciplinaAtiva (que varia entre módulos/arquivos).
    const tdRows = await api(`turma_disciplinas?id=eq.${turmaDisciplinaId}&select=disciplina_id`) || [];
    const disciplinaId = tdRows[0]?.disciplina_id;
    if (!disciplinaId) {
      console.error('[sincronizarTotalTrimestre] disciplina_id não encontrado para turma_disciplina_id:', turmaDisciplinaId);
      return;
    }

    // bloqueado_secretaria é respeitado: total travado não é sobrescrito.
    const totalAtual = await api(
      `totais_disciplina_trimestre?aluno_id=eq.${encodeURIComponent(alunoId)}&turma_disciplina_id=eq.${encodeURIComponent(turmaDisciplinaId)}&trimestre=eq.${encodeURIComponent(trimestre)}&select=bloqueado_secretaria`
    ) || [];
    if (totalAtual.some(t => t.bloqueado_secretaria === true)) {
      console.warn('[sincronizarTotalTrimestre] Total bloqueado pela secretaria; não sobrescrito.');
      return;
    }

    // Avaliações NORMAIS desse turma_disciplina_id/divisão. A avaliação de
    // recuperação e a "nota final" consolidada não entram na soma de
    // componentes: seguem o critério de recuperação / nota confirmada.
    const avaisTodas = await api(
      `avaliacoes?turma_disciplina_id=eq.${turmaDisciplinaId}&trimestre=eq.${trimestre}&select=id,nome,tipo`
    ) || [];
    const avais = avaisTodas.filter(a => a.tipo !== 'recuperacao' && !_isNotaFinal(a));
    const avaisRec = avaisTodas.filter(a => a.tipo === 'recuperacao');

    let total = 0;
    if (avais.length) {
      const ids = avais.map(a => a.id);
      const todasNotas = await api(
        `notas?avaliacao_id=in.(${ids.join(',')})&aluno_id=eq.${alunoId}&select=nota,recuperacao_paralela,nao_realizado,ausente`
      ) || [];
      todasNotas.forEach(n => { total += _notaContribuicao(n); });
    }
    // Recuperação da divisão aplicada pela regra única (maior nota + paralela).
    // Lê só as notas já gravadas; não altera nenhuma nota nem o histórico.
    if (avaisRec.length) {
      const idsRec = avaisRec.map(a => a.id);
      const notasRec = await api(
        `notas?avaliacao_id=in.(${idsRec.join(',')})&aluno_id=eq.${alunoId}&select=*`
      ) || [];
      total = _resultadoComRecuperacao(total, notasRec);
    }

    await api('totais_disciplina_trimestre?on_conflict=aluno_id,turma_disciplina_id,disciplina_id,trimestre', {
      method: 'POST',
      headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({
        aluno_id: alunoId,
        turma_disciplina_id: turmaDisciplinaId,
        disciplina_id: disciplinaId,
        divisao_id: divisaoSync.id,
        trimestre: trimestre,
        total: total,
        origem: 'automatico',
        atualizado_em: new Date().toISOString()
      })
    });
  } catch (e) {
    console.error('[sincronizarTotalTrimestre] Erro ao sincronizar total:', e);
    // Não interrompe o fluxo de salvar nota, mas o erro de restrição do banco
    // é informado com clareza (a nota foi salva; o total não).
    const claro = _erroRestricaoDivisao(e, divisaoSync, 'totais_disciplina_trimestre');
    if (claro) divisoesAvisarUsuario('sync-restricao-' + divisaoSync.id, claro);
  }
}

// Sincroniza o total de vários alunos em paralelo (usado após salvar em lote).
async function sincronizarTotalTrimestreLote(alunoIds, turmaDisciplinaId, trimestre) {
  const idsUnicos = [...new Set(alunoIds)];
  await Promise.all(
    idsUnicos.map(id => sincronizarTotalTrimestre(id, turmaDisciplinaId, trimestre))
  );
}

// ── INTEGRAÇÃO OFICIAL: notas_confirmadas.nota_final ─────────────────────────
// Chave lógica: (aluno_id, turma_disciplina_id, divisao_id).
// O SIDEGE calcula a nota final (avaliações normais + recuperação pela regra
// única) e atualiza notas_confirmadas. O SIPRO apenas consulta esta tabela.

function _divisaoParaNotaFinal(tri) {
  if (typeof divisaoPorValor === 'function') {
    const d = divisaoPorValor(tri);
    if (d) return d;
  }
  if (turmaAtiva && typeof divisaoDaTurmaPorOrdem === 'function') {
    return divisaoDaTurmaPorOrdem(turmaAtiva, tri);
  }
  return null;
}

function _calcularNotaFinalDivisao(avaliacoesDiv, notasAluno) {
  const avNorm = (avaliacoesDiv || []).filter(a => a.tipo !== 'recuperacao' && !_isNotaFinal(a));
  const avRec = (avaliacoesDiv || []).filter(a => a.tipo === 'recuperacao');
  const porAval = {};
  (notasAluno || []).forEach(n => { porAval[n.avaliacao_id] = n; });
  let base = 0;
  avNorm.forEach(a => { base += _notaContribuicao(porAval[a.id]); });
  const linhasRec = avRec.map(a => porAval[a.id]).filter(Boolean);
  return { base, final: _resultadoComRecuperacao(base, linhasRec) };
}

async function sincronizarNotasConfirmadasLote(alunoIds, turmaDisciplinaId, tri) {
  const ids = [...new Set((alunoIds || []).filter(Boolean).map(String))];
  if (!ids.length || !turmaDisciplinaId || tri == null) return;
  const divisao = _divisaoParaNotaFinal(tri);
  if (!divisao || !divisao.id) {
    console.warn('[notas_confirmadas] Divisão não encontrada para sincronizar:', tri);
    return;
  }
  try {
    const tdRows = await api(`turma_disciplinas?id=eq.${turmaDisciplinaId}&select=id,turma_id,professor_id`) || [];
    const td = tdRows[0];
    if (!td) return;
    const avais = await api(`avaliacoes?turma_disciplina_id=eq.${turmaDisciplinaId}&trimestre=eq.${tri}&select=id,nome,tipo`) || [];
    if (!avais.length) return;
    const idsAvais = avais.map(a => a.id);
    const todasNotas = await api(
      `notas?avaliacao_id=in.(${idsAvais.join(',')})&select=avaliacao_id,aluno_id,nota,recuperacao_paralela,nao_realizado,ausente,excluido_rec,motivos`
    ) || [];
    const notasPorAluno = {};
    todasNotas.forEach(n => {
      const k = String(n.aluno_id);
      (notasPorAluno[k] = notasPorAluno[k] || []).push(n);
    });
    const existentes = await api(
      `notas_confirmadas?turma_disciplina_id=eq.${turmaDisciplinaId}&divisao_id=eq.${encodeURIComponent(divisao.id)}&aluno_id=in.(${ids.join(',')})&select=aluno_id,justificativa,nota_final`
    ) || [];
    const existentesPorAluno = {};
    existentes.forEach(r => { existentesPorAluno[String(r.aluno_id)] = r; });
    const profData = JSON.parse(sessionStorage.getItem('prof_data') || '{}');
    const professorId = td.professor_id || profData.id || null;
    const agora = new Date().toISOString();
    const registros = [];
    const alterados = [];
    ids.forEach(alunoId => {
      const notasAluno = notasPorAluno[alunoId] || [];
      const existente = existentesPorAluno[alunoId];
      if (!notasAluno.length && !existente) return;
      const calc = _calcularNotaFinalDivisao(avais, notasAluno);
      // Alteração de nota oficial EXISTENTE de divisão normal: depois de
      // gravar, a recuperação final registrada é excluída. Primeiro
      // lançamento (sem registro anterior) e divisão de recuperação
      // final não excluem.
      if (existente && !divisaoEhRecuperacao(divisao) &&
          existente.nota_final !== null && existente.nota_final !== undefined &&
          Math.abs(Number(existente.nota_final) - Number(calc.final.toFixed(2))) > 0.005) {
        alterados.push({
          aluno_id: alunoId,
          nota_anterior: Number(existente.nota_final),
          nota_nova: Number(calc.final.toFixed(2)),
        });
      }
      registros.push({
        turma_id: td.turma_id || turmaAtiva?.id || null,
        turma_disciplina_id: turmaDisciplinaId,
        aluno_id: alunoId,
        professor_id: professorId,
        trimestre: Number(tri),
        divisao_id: divisao.id,
        nota_final: Number(calc.final.toFixed(2)),
        soma_original: Number(calc.base.toFixed(2)),
        justificativa: existente?.justificativa && !/^Lançado via Nota Final$/i.test(existente.justificativa)
          ? existente.justificativa
          : 'Recalculado pelo SIDEGE',
        updated_at: agora
      });
    });
    if (!registros.length) return;
    await _gravarNotasConfirmadas(registros);
    // Nota nova já gravada: exclui a recuperação final que ficou
    // desatualizada e avisa o usuário (sucesso ou erro).
    await _excluirRecuperacaoFinalAposAlteracao(alterados, turmaDisciplinaId, divisao.id);
  } catch (e) {
    console.error('[notas_confirmadas] Erro ao sincronizar:', e);
  }
}

// Recalcula o total interno (se necessário) e a nota final oficial da divisão.
async function sincronizarIntegracaoDivisao(alunoIds, turmaDisciplinaId, tri) {
  await sincronizarTotalTrimestreLote(alunoIds, turmaDisciplinaId, tri);
  await sincronizarNotasConfirmadasLote(alunoIds, turmaDisciplinaId, tri);
}

// Nota oficial de divisão normal alterada => a recuperação final já
// registrada do aluno/disciplina é excluída automaticamente (servidor,
// ação "excluir-por-alteracao-nota") e o usuário é avisado. Só entram
// alunos cuja nota EXISTENTE mudou (quem chama compara anterior/nova);
// falha num aluno não para os seguintes e vira aviso de erro, porque a
// nota já foi salva e a recuperação pode ter ficado desatualizada.
async function _excluirRecuperacaoFinalAposAlteracao(alterados, turmaDisciplinaId, divisaoId) {
  const lista = (alterados || []).filter(a => a && a.aluno_id != null);
  if (!lista.length || !turmaDisciplinaId) return;
  if (typeof excluirRecuperacaoFinalPorAlteracaoDeNota !== 'function') return;
  let excluidas = 0;
  const falhas = [];
  for (const a of lista) {
    try {
      const r = await excluirRecuperacaoFinalPorAlteracaoDeNota({
        aluno_id: a.aluno_id,
        turma_disciplina_id: turmaDisciplinaId,
        divisao_id: divisaoId || null,
        nota_anterior: a.nota_anterior,
        nota_nova: a.nota_nova,
      });
      excluidas += Number(r?.excluidas || 0);
    } catch (e) {
      const aluno = (typeof alunosTurma !== 'undefined' ? alunosTurma : [])
        .find(x => String(x.id) === String(a.aluno_id));
      falhas.push(`${aluno?.nome_completo || aluno?.nome || a.aluno_id}: ${e.message || e}`);
    }
  }
  // O aviso espera o toast de "salvo" de quem chamou terminar (toast é
  // único na tela; mostrar já apagaria um dos dois).
  const avisar = () => {
    if (typeof mostrarToast !== 'function') return;
    if (falhas.length) {
      mostrarToast(`A nota foi salva, mas a recuperação final registrada não foi excluída para ${falhas.length} aluno(s) e pode estar desatualizada: ${falhas.join(' | ')}`, 'erro');
    } else if (excluidas > 0) {
      mostrarToast(`Nota alterada: a recuperação final registrada de ${excluidas} aluno(s) foi excluída automaticamente. Lance a recuperação de novo se ainda for necessária.`);
    }
  };
  if (excluidas > 0 || falhas.length) setTimeout(avisar, 2600);
  return { excluidas, falhas };
}

async function _inicializarFiltroDiscAval() {
  const box = document.getElementById('aval-disciplina-filtro');
  const tabsContainer = document.getElementById('aval-disciplina-tabs');
  if (!box || !tabsContainer) return;

  if (!isFundamentalI()) {
    box.style.display = 'none';
    avalDiscFiltro = null;
    return;
  }

  box.style.display = 'block';
  tabsContainer.innerHTML = '<span style="font-size:12px;color:var(--text-muted);padding:10px;">Carregando...</span>';

  try {
    const profData = JSON.parse(sessionStorage.getItem('prof_data') || '{}');
    const td = (typeof todasTurmaDisciplinas !== 'undefined' ? todasTurmaDisciplinas : []).filter(x => String(x.turmas?.id) === String(turmaAtiva.id));
    let discs = (td || []).map(r => r.disciplinas?.nome).filter(Boolean);
    if (!discs.length && profData.disciplina) discs = [profData.disciplina];
    if (!discs.length) { box.style.display = 'none'; return; }

    if (!avalDiscFiltro || !discs.includes(avalDiscFiltro)) avalDiscFiltro = discs[0];

    _renderTabsDisc(discs);
  } catch(e) {
    box.style.display = 'none';
  }
}

function _renderTabsDisc(discs) {
  const tabsContainer = document.getElementById('aval-disciplina-tabs');
  if (!tabsContainer) return;
  tabsContainer.innerHTML = discs.map(d => {
    const ativo = d === avalDiscFiltro;
    return `<button onclick="selecionarDiscAval('${d}')"
      style="padding:10px 20px;border:none;border-bottom:3px solid ${ativo ? 'var(--purple)' : 'transparent'};
        background:none;font-family:'Sora',sans-serif;font-size:13px;font-weight:${ativo ? '700' : '500'};
        color:${ativo ? 'var(--purple)' : 'var(--text-muted)'};cursor:pointer;white-space:nowrap;
        transition:all 0.15s;" id="tab-disc-${d.replace(/\s+/g,'_')}">
      ${d}
    </button>`;
  }).join('');
}

function selecionarDiscAval(disc) {
  avalDiscFiltro = disc;
  // Atualizar visual das abas
  document.querySelectorAll('[id^="tab-disc-"]').forEach(btn => {
    const ativo = btn.id === `tab-disc-${disc.replace(/\s+/g,'_')}`;
    btn.style.borderBottom = ativo ? '3px solid var(--purple)' : '3px solid transparent';
    btn.style.color = ativo ? 'var(--purple)' : 'var(--text-muted)';
    btn.style.fontWeight = ativo ? '700' : '500';
  });
  if (typeof showLoading === 'function') showLoading('Carregando avaliações...');
  Promise.resolve(carregarAvaliacoes()).finally(() => { if (typeof hideLoading === 'function') hideLoading(); });
}
// Estado global carregado via state.js

// Soma do aluno na divisão para a Nota Final: avaliações normais (nota +
// paralela, regra única) com a recuperação aplicada pela regra única.
async function _cntCalcularSoma(tri, alunoId) {
  const triNum = parseInt(tri);
  const daDivisao = avaliacoesTurma.filter(a => a.trimestre === triNum);
  const avNorm = daDivisao.filter(a => a.tipo !== 'recuperacao' && !_isNotaFinal(a));
  const avRec  = daDivisao.filter(a => a.tipo === 'recuperacao');
  let soma = 0;
  if (avNorm.length) {
    const notas = await api(`notas?avaliacao_id=in.(${avNorm.map(a => a.id).join(',')})&aluno_id=eq.${alunoId}&select=*`) || [];
    notas.forEach(n => { soma += _notaContribuicao(n); });
  }
  if (avRec.length) {
    const notasRec = await api(`notas?avaliacao_id=in.(${avRec.map(a => a.id).join(',')})&aluno_id=eq.${alunoId}&select=*`) || [];
    soma = _resultadoComRecuperacao(soma, notasRec);
  }
  return soma;
}

let _cntSomaAtual = 0;

async function abrirConfirmarNotaTrimestral() {
  // Divisões reais do SIREDE: popula o seletor e seleciona a divisão vigente.
  if (turmaAtiva) await divisoesGarantirDaTurma(turmaAtiva);
  divisoesPopularSelects();
  const triAtual = divisaoPadraoValor();
  const selTri = document.getElementById('cnt-tri');
  if (selTri && triAtual != null) selTri.value = String(triAtual);

  // Popular select alunos
  const selAluno = document.getElementById('cnt-aluno');
  if (selAluno) {
    selAluno.innerHTML = '<option value="">Selecione o(a) aluno(a)...</option>' +
      alunosAtivos(alunosTurma || []).map(a => `<option value="${a.id}">${a.nome_completo}</option>`).join('');
  }

  // Limpar campos
  document.getElementById('cnt-nota').value = '';
  document.getElementById('cnt-justificativa').value = '';
  document.getElementById('cnt-soma-wrap').style.display = 'none';
  document.getElementById('cnt-diff-wrap').style.display = 'none';
  document.getElementById('cnt-alert').style.display = 'none';
  document.getElementById('cnt-btn-salvar').disabled = true;
  document.getElementById('cnt-btn-salvar').style.opacity = '0.5';
  document.getElementById('cnt-btn-remover').style.display = 'none';

  document.getElementById('modal-confirmar-nota-tri').classList.add('open');
  // Salvar só com alteração E válido (nota + justificativa + aluno).
  // Aluno/divisão são contexto de navegação, não dado salvo: fora do snapshot.
  SalvarDirty.observar('confirmar-nota', 'modal-confirmar-nota-tri', 'cnt-btn-salvar', {
    ignorar: '#cnt-aluno, #cnt-tri',
    valido: () => {
      const nota = parseFloat(document.getElementById('cnt-nota').value);
      const just = document.getElementById('cnt-justificativa').value.trim();
      return !isNaN(nota) && nota >= 0 && just.length >= 5 &&
        !!document.getElementById('cnt-aluno')?.value;
    }
  });
}

function cntSelecionarAluno(alunoId, nomeAluno) {
  // Atualiza o select oculto para compatibilidade com cnt_atualizarSoma()
  const sel = document.getElementById('cnt-aluno');
  if (sel) {
    let opt = sel.querySelector(`option[value="${alunoId}"]`);
    if (!opt) {
      opt = document.createElement('option');
      opt.value = alunoId;
      opt.textContent = nomeAluno;
      sel.appendChild(opt);
    }
    sel.value = alunoId;
    sel.dispatchEvent(new Event('change'));
  }
  // Atualiza label visual
  const lbl = document.getElementById('cnt-aluno-nome-label');
  if (lbl) { lbl.textContent = nomeAluno; lbl.style.color = 'var(--text)'; lbl.style.fontWeight = '700'; }
  const disp = document.getElementById('cnt-aluno-display');
  if (disp) { disp.style.borderColor = 'var(--purple)'; disp.style.background = 'var(--purple-light)'; }
}

async function cnt_carregarDados() {
  const tri = document.getElementById('cnt-tri')?.value;
  const alunoId = document.getElementById('cnt-aluno')?.value;
  document.getElementById('cnt-nota').value = '';
  document.getElementById('cnt-justificativa').value = '';
  document.getElementById('cnt-soma-wrap').style.display = 'none';
  document.getElementById('cnt-diff-wrap').style.display = 'none';
  document.getElementById('cnt-btn-remover').style.display = 'none';
  document.getElementById('cnt-btn-salvar').disabled = true;
  document.getElementById('cnt-btn-salvar').style.opacity = '0.5';
  if (alunoId) await cnt_atualizarSoma();
}

async function cnt_atualizarSoma() {
  const tri = document.getElementById('cnt-tri')?.value;
  const alunoId = document.getElementById('cnt-aluno')?.value;
  if (!tri || !alunoId || !turmaAtiva) return;

  const somaTxt = document.getElementById('cnt-soma-valor');
  const somaDetalhe = document.getElementById('cnt-soma-detalhe');
  const somaWrap = document.getElementById('cnt-soma-wrap');
  const notaConfAtual = document.getElementById('cnt-nota-confirmada-atual');
  const btnRemover = document.getElementById('cnt-btn-remover');

  somaTxt.textContent = '...';
  somaWrap.style.display = 'block';

  const soma = await _cntCalcularSoma(tri, alunoId);
  _cntSomaAtual = soma;
  const max = divisaoValorDe(tri);
  somaDetalhe.textContent = max == null ? 'pontuação da divisão não cadastrada' : `de ${max} pts`;

  // Verificar se já tem nota confirmada no Supabase
  const _tdFilter = turmaDisciplinaAtiva?.id ? `&turma_disciplina_id=eq.${turmaDisciplinaAtiva.id}` : '';
  const _divAtual = _divisaoParaNotaFinal(tri);
  const _divFilter = _divAtual?.id
    ? `&divisao_id=eq.${encodeURIComponent(_divAtual.id)}`
    : `&trimestre=eq.${tri}`;
  const ja = await api(
    `notas_confirmadas?aluno_id=eq.${encodeURIComponent(alunoId)}${_tdFilter}${_divFilter}&select=*&limit=1`
  );

  if (ja && ja[0]) {
    const reg = ja[0];
    notaConfAtual.style.display = 'block';
    notaConfAtual.textContent = `✓ Nota confirmada atual: ${Number(reg.nota_final).toFixed(2).replace('.',',')} pts — "${reg.justificativa}"`;
    btnRemover.style.display = 'inline-flex';
    document.getElementById('cnt-nota').value = reg.nota_final;
    document.getElementById('cnt-justificativa').value = reg.justificativa;
    SalvarDirty.rearmar('confirmar-nota'); // nota já salva = base, sem alteração
    cnt_validar();
  } else {
    notaConfAtual.style.display = 'none';
    btnRemover.style.display = 'none';
    SalvarDirty.rearmar('confirmar-nota');
    cnt_validar();
  }
}

function cnt_validar() {
  const nota = parseFloat(document.getElementById('cnt-nota').value);
  const just = document.getElementById('cnt-justificativa').value.trim();
  const tri = document.getElementById('cnt-tri')?.value;
  const alunoId = document.getElementById('cnt-aluno')?.value;
  const btnSalvar = document.getElementById('cnt-btn-salvar');
  const diffWrap = document.getElementById('cnt-diff-wrap');

  const valido = !isNaN(nota) && nota >= 0 && just.length >= 5 && alunoId;

  // Válido não basta: precisa ter alterado em relação ao que foi carregado.
  SalvarDirty.verificar('confirmar-nota');

  if (!isNaN(nota) && alunoId && document.getElementById('cnt-soma-wrap').style.display !== 'none') {
    const max = divisaoValorDe(tri);
    const diff = nota - Number(_cntSomaAtual || 0);
    if (Math.abs(diff) > 0.01) {
      const pos = diff > 0;
      diffWrap.style.display = 'block';
      diffWrap.style.background = pos ? '#F0FDF4' : '#FFF4F4';
      diffWrap.style.border = `1px solid ${pos ? '#BBF7D0' : '#FBBFBF'}`;
      diffWrap.style.color = pos ? '#166534' : '#B91C1C';
      diffWrap.innerHTML = `<strong>${pos ? '▲' : '▼'} ${Math.abs(diff).toFixed(2).replace('.',',')} pts</strong> em relação à soma calculada (${_cntSomaAtual.toFixed(2).replace('.',',')} → ${nota.toFixed(2).replace('.',',')} / ${max ?? '—'} pts)`;
    } else {
      diffWrap.style.display = 'none';
    }
  } else {
    diffWrap.style.display = 'none';
  }
}

async function cnt_salvar() {
  const nota = parseFloat(document.getElementById('cnt-nota').value);
  const just = document.getElementById('cnt-justificativa').value.trim();
  const tri = document.getElementById('cnt-tri')?.value;
  const alunoId = document.getElementById('cnt-aluno')?.value;
  const alertEl = document.getElementById('cnt-alert');
  alertEl.style.display = 'none';

  console.log('[CNT] Iniciando salvar:', { nota, just, tri, alunoId, turmaAtiva: turmaAtiva?.id, profData: typeof profData !== 'undefined' ? profData?.id : 'UNDEFINED', turmaDisciplinaAtiva: turmaDisciplinaAtiva?.id });

  if (isNaN(nota) || nota < 0) { alertEl.textContent = 'Digite uma nota válida.'; alertEl.style.display = 'block'; return; }
  if (!just || just.length < 5) { alertEl.textContent = 'A justificativa deve ter ao menos 5 caracteres.'; alertEl.style.display = 'block'; return; }
  if (!alunoId) { alertEl.textContent = 'Selecione um(a) aluno(a).'; alertEl.style.display = 'block'; return; }
  if (!turmaAtiva) { alertEl.textContent = 'Nenhuma turma ativa.'; alertEl.style.display = 'block'; return; }

  // Divisão obrigatória e cadastrada; fechamento da divisão bloqueia a gravação.
  const triNum = parseInt(tri);
  const divisaoCnt = Number.isNaN(triNum) ? null : divisaoPorValor(triNum);
  if (!divisaoCnt) { alertEl.textContent = 'Selecione uma divisão cadastrada no SIREDE.'; alertEl.style.display = 'block'; return; }
  if (await verificarBloqueio(triNum)) return;

  const aluno = (alunosTurma || []).find(a => String(a.id) === String(alunoId));
  const tipo = document.getElementById('cnt-tipo')?.value || 'trimestral';

  const payload = {
    turma_id             : turmaAtiva.id,
    turma_disciplina_id  : turmaDisciplinaAtiva?.id || null,
    aluno_id             : alunoId,
    professor_id         : profData.id,
    trimestre            : triNum,
    divisao_id           : divisaoCnt.id,
    nota_final           : nota,
    soma_original        : _cntSomaAtual,
    justificativa        : just,
    updated_at           : new Date().toISOString()
  };

  const btnCnt = document.getElementById('cnt-btn-salvar');
  if (btnCnt) { btnCnt.disabled = true; btnCnt.setAttribute('aria-busy', 'true'); }
  try {
    // Nota oficial anterior desta divisão, para saber se houve alteração
    // (primeiro lançamento não exclui a recuperação final registrada).
    let notaAnteriorCnt = null;
    if (payload.turma_disciplina_id && !divisaoEhRecuperacao(divisaoCnt)) {
      const jaCnt = await api(
        `notas_confirmadas?aluno_id=eq.${encodeURIComponent(alunoId)}&turma_disciplina_id=eq.${encodeURIComponent(payload.turma_disciplina_id)}&divisao_id=eq.${encodeURIComponent(divisaoCnt.id)}&select=nota_final&limit=1`
      ) || [];
      notaAnteriorCnt = jaCnt[0]?.nota_final ?? null;
    }
    const payloadFinal = await divisoesComDivisaoId('notas_confirmadas', payload, divisaoCnt);
    const res = await _gravarNotasConfirmadas(payloadFinal);
    console.log('[CNT] Salvo:', res);
    if (notaAnteriorCnt !== null && Math.abs(Number(notaAnteriorCnt) - nota) > 0.005) {
      await _excluirRecuperacaoFinalAposAlteracao(
        [{ aluno_id: alunoId, nota_anterior: Number(notaAnteriorCnt), nota_nova: nota }],
        payload.turma_disciplina_id, divisaoCnt.id);
    }
    const rotuloDiv = divisaoRotuloValor(tri);
    mostrarToast(`✓ Nota ${nota} confirmada para ${aluno?.nome_completo?.split(' ')[0] || 'aluno(a)'} em ${rotuloDiv || 'divisão ' + tri}.`);
    fecharModal('modal-confirmar-nota-tri');
    _atualizarTelasAposNotaFinal();
  } catch (e) {
    console.error('[CNT] Erro completo:', e, JSON.stringify(payload));
    alertEl.textContent = _erroRestricaoDivisao(e, divisaoCnt, 'notas_confirmadas')
      || ('Erro: ' + (e?.message || JSON.stringify(e) || 'Tente novamente.'));
    alertEl.style.display = 'block';
  } finally {
    SalvarDirty.aplicar('confirmar-nota');
  }
}

async function cnt_remover() {
  const tri = document.getElementById('cnt-tri')?.value;
  const alunoId = document.getElementById('cnt-aluno')?.value;
  if (!alunoId || !turmaAtiva) return;
  if (tri !== '' && tri != null && await verificarBloqueio(tri)) return;
  if (!confirm('Remover a nota confirmada? A soma calculada voltará a ser exibida.')) return;

  try {
    // Não apaga o registro oficial (preserva histórico e evita exposição de
    // DELETE no banco): remove a correção manual e regrava o valor calculado
    // pelo SIDEGE na mesma chave lógica.
    if (!turmaDisciplinaAtiva?.id) {
      mostrarToast('Selecione uma turma/disciplina para recalcular a nota final.');
      return;
    }
    await sincronizarNotasConfirmadasLote([alunoId], turmaDisciplinaAtiva.id, parseInt(tri));
    mostrarToast('Nota manual substituída pelo valor recalculado pelo SIDEGE.');
    fecharModal('modal-confirmar-nota-tri');
    _atualizarTelasAposNotaFinal();
  } catch (e) {
    mostrarToast('Erro ao remover. Tente novamente.');
    console.error('[CNT] Erro ao remover:', e);
  }
}

// Depois de salvar/remover a nota final: limpa o cache da turma e recarrega o
// relatório e a tela de notas que estiverem abertos, para não mostrar valor velho.
function _atualizarTelasAposNotaFinal() {
  try { if (turmaAtiva?.id) cacheInvalidar(turmaAtiva.id); } catch (e) {}
  try {
    const rel = document.getElementById('pagina-relatorio-geral');
    if (rel && rel.style.display !== 'none' && typeof carregarRelatorio === 'function') {
      carregarRelatorio(document.getElementById('sel-rel-tri')?.value || '1');
    }
  } catch (e) { console.warn('[CNT] Falha ao atualizar relatório:', e); }
  try {
    if (avaliacaoAtiva?.id && _isNotaFinal(avaliacaoAtiva) && typeof abrirNotas === 'function') abrirNotas(avaliacaoAtiva.id);
  } catch (e) { console.warn('[CNT] Falha ao atualizar notas:', e); }
}

// Expõe a nota confirmada para uso no relatório/ficha do aluno (async — Supabase)
async function cntObterNotaFinal(turmaId, tri, alunoId) {
  const _tdFilter = turmaDisciplinaAtiva?.id ? `&turma_disciplina_id=eq.${turmaDisciplinaAtiva.id}` : '';
  const _div = _divisaoParaNotaFinal(tri);
  const _divFilter = _div?.id ? `&divisao_id=eq.${encodeURIComponent(_div.id)}` : `&trimestre=eq.${tri}`;
  const res = await api(
    `notas_confirmadas?aluno_id=eq.${encodeURIComponent(alunoId)}${_tdFilter}${_divFilter}&select=nota_final&limit=1`
  );
  return res && res[0] ? res[0].nota_final : null;
}

function _configGrupoKey(id) { return `${turmaAtiva?.id || 'turma'}:${id}`; }
function _salvarConfigsGrupo() { localStorage.setItem('sided_grupos_avaliacoes', JSON.stringify(gruposAvaliacaoConfig)); }
function _obterConfigGrupo(id) {
  const cfg = gruposAvaliacaoConfig[_configGrupoKey(id)] || {};
  return { children: cfg.children || [], mode: cfg.mode || null };
}
function _setConfigGrupo(id, cfg) {
  gruposAvaliacaoConfig[_configGrupoKey(id)] = { children: cfg.children || [], mode: cfg.mode || null };
  _salvarConfigsGrupo();
}
function _mapaFilhosGrupos() {
  const ownerByChild = {};
  avaliacoesTurma.forEach(av => {
    const cfg = _obterConfigGrupo(av.id);
    if (!_isGrupoTipo(cfg.mode)) return;
    (cfg.children || []).forEach(childId => {
      ownerByChild[childId] = av.id;
    });
  });
  return ownerByChild;
}
function _isGrupoTipo(tipo) { return tipo === 'soma' || tipo === 'media'; }
function _isNotaFinal(aval) { return aval && typeof aval.nome === 'string' && aval.nome.startsWith('__NOTA_FINAL__'); }
// Formata "YYYY-MM-DD" (vindo do <input type="date">) como "DD/MM/AAAA", sem problemas de fuso horário
function _formatarDataAval(dataStr) {
  if (!dataStr) return '';
  const [ano, mes, dia] = dataStr.split('-');
  if (!ano || !mes || !dia) return dataStr;
  return `${dia}/${mes}/${ano}`;
}
function _nomeExibicaoAval(aval) { return _isNotaFinal(aval) ? aval.nome.replace('__NOTA_FINAL__', '') || 'Nota Final' : aval.nome; }
function _tipoExibicaoAval(aval) {
  if (!aval) return 'normal';
  const cfg = _obterConfigGrupo(aval.id);
  if (_isNotaFinal(aval)) return 'confirmar_nota';
  if (aval.tipo === 'normal' && _isGrupoTipo(cfg.mode)) return cfg.mode;
  return aval.tipo;
}
function _labelTipo(tipo, aval) {
  if (tipo === 'confirmar_nota') return 'Nota Final';
  if (tipo === 'soma') return 'Soma';
  if (tipo === 'media') return 'Média';
  if (tipo === 'recuperacao') return divisaoNomeRecuperacao(aval ? divisaoDoRegistro(aval) : null);
  return 'Normal';
}
function _recalcularPontosGrupo() {
  const tipo = document.getElementById('aval-tipo').value;
  const subAvals = avaliacoesTurma.filter(a => grupoComposicaoSelecionada.includes(a.id));
  const total = subAvals.reduce((acc, a) => acc + Number(a.pontos || 0), 0);
  const pontosCalculados = tipo === 'media' && subAvals.length ? (total / subAvals.length) : total;
  document.getElementById('grupo-pontos-total').textContent = pontosCalculados.toFixed(1).replace('.0', '');
  document.getElementById('aval-pontos').value = pontosCalculados ? pontosCalculados.toFixed(1).replace('.0', '') : '';
}
function _renderChecklistGrupo() {
  const tri = parseInt(document.getElementById('aval-tri').value);
  const listEl = document.getElementById('grupo-avaliacoes-list');
  const ownerByChild = _mapaFilhosGrupos();
  const candidates = avaliacoesTurma.filter(a =>
    !_isGrupoTipo(_tipoExibicaoAval(a)) &&
    a.tipo !== 'recuperacao' && !_isNotaFinal(a) &&
    parseInt(a.trimestre) === tri &&
    a.id !== editandoAvalId &&
    (!ownerByChild[a.id] || ownerByChild[a.id] === editandoAvalId)
  );
  if (!candidates.length) {
    listEl.innerHTML = '<div style="font-size:12px;color:var(--text-muted);">Nenhuma avaliação normal disponível neste trimestre.</div>';
    grupoComposicaoSelecionada = [];
    _recalcularPontosGrupo();
    return;
  }
  listEl.innerHTML = candidates.map(a => `
    <label class="grupo-avaliacoes-item">
      <input type="checkbox" ${grupoComposicaoSelecionada.includes(a.id) ? 'checked' : ''} onchange="toggleSubAvaliacaoGrupo('${a.id}', this.checked)">
      <span>${a.nome} (${Number(a.pontos || 0)} pts)</span>
    </label>
  `).join('');
  _recalcularPontosGrupo();
}
function selecionarTipoAvaliacao(btn) {
  document.querySelectorAll('.tipo-card').forEach(el => el.classList.remove('active'));
  btn.classList.add('active');
  const tipo = btn.dataset.tipo;
  document.getElementById('aval-tipo').value = tipo;
  const isGrupo = _isGrupoTipo(tipo);
  const isNotaFinal = tipo === 'confirmar_nota';
  document.getElementById('grupo-composicao').classList.toggle('open', isGrupo);
  document.getElementById('aval-pontos').readOnly = isGrupo;
  document.getElementById('aval-pontos').style.opacity = isGrupo ? '0.75' : '1';

  // Para NOTA FINAL: esconde nome e campo de pontos
  const nomeField = document.getElementById('aval-nome')?.closest('.field');
  const pontosRow = document.querySelector('.field-row');
  if (nomeField) nomeField.style.display = isNotaFinal ? 'none' : '';
  if (pontosRow) pontosRow.style.display = isNotaFinal ? 'none' : '';

  // Data: só faz sentido para avaliação normal/recuperação (prova/trabalho com data marcada).
  // Grupos (soma/média) e Nota Final não têm data própria.
  const dataField = document.getElementById('aval-field-data');
  if (dataField) dataField.style.display = (isGrupo || isNotaFinal) ? 'none' : '';

  if (isGrupo) _renderChecklistGrupo();
}
function toggleSubAvaliacaoGrupo(id, checked) {
  if (checked) {
    if (!grupoComposicaoSelecionada.includes(id)) grupoComposicaoSelecionada.push(id);
  } else {
    grupoComposicaoSelecionada = grupoComposicaoSelecionada.filter(v => v !== id);
  }
  _recalcularPontosGrupo();
}
function entrarNoGrupo(id) {
  abrirNotasGrupo(id);
}

async function carregarAvaliacoes() {
  await carregarValoresDivisaoDaTurma(turmaAtiva); // garante _valoresDivisaoCache pronto antes de qualquer valoresDaDivisao()
  const _tdId = turmaDisciplinaAtiva?.id;
  avaliacoesTurma = await apiCached(
    _tdId
      ? `avaliacoes?turma_disciplina_id=eq.${_tdId}&select=*&order=created_at`
      : `avaliacoes?turma_id=eq.${turmaAtiva.id}&professor_id=eq.${JSON.parse(sessionStorage.getItem('prof_data')||'{}').id}&select=*&order=created_at`,
    turmaAtiva.id, 'avaliacoes', 30000
  );
  
  // garantir que alunos estão carregados
  if (!alunosTurma.length) {
    alunosTurma = await marcarMatriculasEncerradas(await api(`alunos?turma_id=eq.${turmaAtiva.id}&select=*&order=nome_completo`) || []);
  }
  const totalAlunos = alunosTurma.length;

  let contPorAval = {};
  const contNotaFinalPorAval = {};
  if (avaliacoesTurma.length && totalAlunos) {
    const ids = avaliacoesTurma.map(a => a.id).join(',');
    const notas = await api(`notas?avaliacao_id=in.(${ids})&select=avaliacao_id,aluno_id,nota,nao_realizado,recuperacao_paralela`) || [];
    const alunosSet = new Set(alunosTurma.map(a => a.id));
    notas.forEach(n => {
      if (alunosSet.has(n.aluno_id) && (n.nota !== null || n.nao_realizado)) {
        contPorAval[n.avaliacao_id] = (contPorAval[n.avaliacao_id] || 0) + 1;
      }
      // Nota Final: só vale como registrada quando o valor final foi lançado
      // (fica em recuperacao_paralela; `nota` guarda apenas a soma de referência).
      if (alunosSet.has(n.aluno_id) && n.recuperacao_paralela !== null && n.recuperacao_paralela !== undefined) {
        contNotaFinalPorAval[n.avaliacao_id] = (contNotaFinalPorAval[n.avaliacao_id] || 0) + 1;
      }
    });
  }

  // Divisão ativa no seletor — usa a vigente se vazio.
  const triSelRaw = document.getElementById('sel-aval-tri')?.value || '';
  const triSel = triSelRaw ? parseInt(triSelRaw) : divisaoPadraoValor();

  // Pontuação máxima vem de parametro_divisoes.valor_divisao. Sem valor
  // cadastrado, a tela mostra "—" em vez de assumir 30/40.
  const maxEsperado = divisaoValorDe(triSel);

  // Pontos lançados = soma dos pontos das avaliações normais do trimestre
  // onde TODOS os alunos têm nota. Para Fundamental I, filtra pela disciplina ativa.
  let pontosLancados = 0;
  let notaFinalRegistrada = false;
  if (totalAlunos > 0) {
    avaliacoesTurma.forEach(aval => {
      if (aval.tipo === 'recuperacao') return;
      if (parseInt(aval.trimestre) !== parseInt(triSel)) return;
      if (isFundamentalI() && avalDiscFiltro && aval.disciplina !== avalDiscFiltro) return;
      if (_isNotaFinal(aval)) {
        // Nota Final nunca soma pontos: se registrada para todos os alunos, ela
        // substitui a soma e a divisão conta como totalmente lançada (abaixo).
        if ((contNotaFinalPorAval[aval.id] || 0) >= totalAlunos) notaFinalRegistrada = true;
        return;
      }
      const count = contPorAval[aval.id] || 0;
      if (count >= totalAlunos) {
        // Nenhum limite por série/trimestre no código: o teto é o valor da
        // divisão cadastrado no SIREDE (quando existir).
        if (maxEsperado != null && (pontosLancados + Number(aval.pontos || 0)) > maxEsperado) {
          return;
        }
        pontosLancados += Number(aval.pontos || 0);
      }
    });
  }

  // Nota Final registrada substitui a soma (nunca 60 de 30). Sem pontuação da
  // divisão cadastrada não há total a atingir, então a soma segue como está.
  if (notaFinalRegistrada && maxEsperado != null) pontosLancados = maxEsperado;

  document.getElementById('counter-notas').textContent = `${pontosLancados} de ${maxEsperado ?? '—'}`;

  // salvar globalmente para uso no fechar trimestre
  window._pontosLancadosPorTri = window._pontosLancadosPorTri || {};
  window._pontosLancadosPorTri[triSel] = { pontosLancados, maxEsperado, totalAlunos };
  window._contPorAval = contPorAval;

  renderAvaliacoes(avaliacoesTurma, contPorAval, totalAlunos);
}

function filtrarTriSelect(val) {
  triAtivo = val;
  // garantir que o select reflete o valor
  const sel = document.getElementById('sel-aval-tri');
  if (sel) sel.value = val;
  if (typeof showLoading === 'function') showLoading('Carregando avaliações...');
  Promise.resolve(carregarAvaliacoes()).finally(() => { if (typeof hideLoading === 'function') hideLoading(); });
}

// Ordenação é puramente de exibição — os dados já estão carregados em memória,
// então só re-renderiza (sem nova consulta ao banco).
function ordenarAvaliacoesSelect(val) {
  const sel = document.getElementById('sel-aval-ordenar');
  if (sel) sel.value = val;
  renderAvaliacoes(avaliacoesTurma, window._contPorAval || {}, alunosTurma.length);
}

function filtrarTri(el) {
  document.querySelectorAll('.chip[data-grupo="tri"]').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  triAtivo = el.dataset.val;
  filtrarTriSelect(triAtivo);
}

function renderAvaliacoes(lista, contPorAval, totalAlunos) {
  totalAlunos = totalAlunos || alunosTurma.length;
  const el = document.getElementById('avaliacoes-list');

  // filtrar pelo trimestre selecionado
  const triSel = document.getElementById('sel-aval-tri')?.value || '';
  let listaFiltrada = triSel ? lista.filter(a => String(a.trimestre) === triSel) : lista;

  // filtrar por disciplina se Fundamental I
  if (isFundamentalI() && avalDiscFiltro) {
    listaFiltrada = listaFiltrada.filter(a => a.disciplina === avalDiscFiltro);
  }

  // Sub-avaliações vinculadas a grupos não aparecem na listagem principal.
  // Elas ficam visíveis apenas dentro do card do grupo.
  const ownerByChild = _mapaFilhosGrupos();
  listaFiltrada = listaFiltrada.filter(a => {
    const ownerId = ownerByChild[a.id];
    if (!ownerId) return true;
    const tipoExibicao = _tipoExibicaoAval(a);
    return _isGrupoTipo(tipoExibicao);
  });

  if (!listaFiltrada.length) {
    el.innerHTML = '<div style="text-align:center;padding:32px;color:var(--text-muted);font-size:13px;">Nenhuma avaliação cadastrada</div>';
    return;
  }

  // Ordenação (dentro de cada trimestre, que continua sendo o agrupamento principal)
  const ordem = document.getElementById('sel-aval-ordenar')?.value || 'data_desc';
  const comparators = {
    data_desc:  (a, b) => (b.data || '').localeCompare(a.data || ''),
    data_asc:   (a, b) => (a.data || '').localeCompare(b.data || ''),
    az:         (a, b) => _nomeExibicaoAval(a).localeCompare(_nomeExibicaoAval(b), 'pt-BR', { sensitivity: 'base' }),
    za:         (a, b) => _nomeExibicaoAval(b).localeCompare(_nomeExibicaoAval(a), 'pt-BR', { sensitivity: 'base' }),
    modificacao:(a, b) => (b.updated_at || b.created_at || '').localeCompare(a.updated_at || a.created_at || ''),
    pendentes:  (a, b) => {
      const lancA = contPorAval[a.id] || 0, lancB = contPorAval[b.id] || 0;
      const statusA = lancA === 0 ? 0 : lancA < totalAlunos ? 1 : 2; // vazia/pendente antes de lançada
      const statusB = lancB === 0 ? 0 : lancB < totalAlunos ? 1 : 2;
      return statusA - statusB;
    },
  };
  listaFiltrada = [...listaFiltrada].sort(comparators[ordem] || comparators.data_desc);

  const grupos = {};
  listaFiltrada.forEach(a => {
    const t = a.trimestre == null ? '' : String(a.trimestre);
    if (!grupos[t]) grupos[t] = [];
    grupos[t].push(a);
  });

  el.innerHTML = Object.keys(grupos).sort((a, b) => Number(a) - Number(b)).map(tri => `
    <div style="margin-bottom:24px;">
      <div style="font-size:15px;font-weight:700;color:var(--text);margin-bottom:12px;display:flex;align-items:center;gap:12px;">
        ${divisaoRotuloValor(tri, { fallback: 'Divisão não cadastrada' })}
        <div style="flex:1;height:1px;background:var(--border);"></div>
      </div>
      ${grupos[tri].map(a => {
        const tipoExibicao = _tipoExibicaoAval(a);
        const isGrupo = _isGrupoTipo(tipoExibicao);
        const cfg = isGrupo ? _obterConfigGrupo(a.id) : { children: [] };
        const subs = cfg.children.map(id => lista.find(x => x.id === id)).filter(Boolean);
        const lancadas = contPorAval[a.id] || 0;
        const status = lancadas === 0 ? 'vazia' : lancadas < totalAlunos ? 'pendente' : 'lancada';
        const statusTxt = status === 'lancada' ? 'Nota registrada' : status === 'pendente' ? 'Nota pendente' : '';
        const statusBg = status === 'lancada' ? '#DCFCE7' : '#FEF3C7';
        const statusClr = status === 'lancada' ? '#166534' : '#92400E';
        return `
        <div class="aval-card ${tipoExibicao === 'soma' ? 'grupo-card-soma' : ''} ${tipoExibicao === 'media' ? 'grupo-card-media' : ''}" style="cursor:${isGrupo ? 'default' : 'pointer'};${_isNotaFinal(a) ? 'border-color:#C4B5FD;background:#FAF5FF;' : ''}" ${isGrupo ? '' : `onclick="abrirNotas('${a.id}')"`}>
          ${!isGrupo && status !== 'vazia' ? `<span class="aval-status-badge-inline" style="position:absolute;top:14px;right:14px;background:${statusBg};color:${statusClr};font-size:11px;font-weight:600;padding:4px 12px;border-radius:20px;">${statusTxt}</span>` : ''}
          <div class="aval-card-header" style="display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;margin-bottom:6px;padding-right:${isGrupo ? '0' : '130px'}">
            <span style="font-size:14px;font-weight:700;color:var(--purple);text-decoration:underline;min-width:0;overflow-wrap:anywhere;">${_nomeExibicaoAval(a)}</span>
            ${a.disciplina ? `<span style="font-size:10px;font-weight:700;background:var(--purple-light);color:var(--purple);padding:2px 8px;border-radius:20px;">${a.disciplina}</span>` : ''}
            <button onclick="event.stopPropagation();editarAvaliacao('${a.id}')" style="background:none;border:none;cursor:pointer;color:var(--purple);padding:2px;display:flex;align-items:center;" title="${isGrupo ? 'Editar grupo' : 'Editar'}">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            ${isGrupo ? '' : `
            <button onclick="event.stopPropagation();duplicarAvaliacao('${a.id}')" style="background:none;border:none;cursor:pointer;color:var(--purple);padding:2px;display:flex;align-items:center;" title="Clonar avaliação para outra(s) turma(s)">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>
            </button>`}
          </div>
          <div style="font-size:13px;color:var(--text);line-height:1.8;">
            ${_isNotaFinal(a) ? '' : `Valor Total: <strong>${a.pontos}</strong><br>`}
            Tipo: <strong>${_labelTipo(tipoExibicao, a)}</strong><br>
            Divisão: <strong>${divisaoRotuloValor(a.trimestre) || '—'}</strong>
            ${a.data ? `<br>Data: <strong>${_formatarDataAval(a.data)}</strong>` : ''}
          </div>
          ${a.observacoes ? `<div style="font-size:12px;color:var(--text-muted);margin-top:6px;padding-top:6px;border-top:1px dashed var(--border);white-space:pre-line;overflow-wrap:anywhere;">${a.observacoes}</div>` : ''}
          ${isGrupo ? `
            <div style="display:flex;gap:8px;margin-top:10px;">
              <button class="btn-entrar-grupo" onclick="event.stopPropagation();entrarNoGrupo('${a.id}')">→ Entrar</button>
              <button class="btn-editar-grupo" onclick="event.stopPropagation();editarAvaliacao('${a.id}')">Editar grupo</button>
            </div>
            <div class="grupo-sublista" style="${grupoEntrouId === a.id ? '' : 'opacity:0.95;'}">
              ${subs.length ? subs.map(s => `
                <div class="grupo-subitem">
                  <span>${s.nome} (${Number(s.pontos || 0)} pts)</span>
                  <span>
                    <button class="btn-editar-grupo" onclick="event.stopPropagation();editarAvaliacao('${s.id}')">Editar</button>
                    <button class="btn-entrar-grupo" onclick="event.stopPropagation();abrirNotas('${s.id}')">Lançar</button>
                  </span>
                </div>
              `).join('') : '<div style="font-size:12px;color:var(--text-muted);">Sem sub-avaliações selecionadas.</div>'}
            </div>
          ` : ''}
          <div style="display:flex;justify-content:flex-end;margin-top:10px;">
            <button onclick="event.stopPropagation();excluirAvaliacao('${a.id}')" style="background:none;border:none;cursor:pointer;display:flex;align-items:center;gap:5px;color:#E24B4A;font-family:'Sora',sans-serif;font-size:12px;font-weight:600;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#E24B4A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>
              Excluir
            </button>
          </div>
        </div>`;
      }).join('')}
    </div>`).join('');
}

async function abrirModalAvaliacao(data) {
  editandoAvalId = data?.id || null;
  const tipoAtual = data ? _tipoExibicaoAval(data) : 'normal';
  document.getElementById('modal-aval-title').textContent = editandoAvalId ? 'Editar avaliação' : 'Nova avaliação';
  document.getElementById('aval-nome').value = data?.nome || '';
  document.getElementById('aval-pontos').value = data?.pontos || '';
  // Seletor de divisão com os nomes reais do SIREDE.
  divisoesPopularSelects();
  const triModal = data?.trimestre != null ? String(data.trimestre) : String(divisaoPadraoValor() ?? '');
  const selAvalTri = document.getElementById('aval-tri');
  if (selAvalTri && triModal && ![...selAvalTri.options].some(o => o.value === triModal)) {
    // valor histórico sem divisão cadastrada: preserva o número gravado
    const opt = document.createElement('option');
    opt.value = triModal; opt.textContent = `Divisão ${triModal}`;
    selAvalTri.appendChild(opt);
  }
  if (selAvalTri) selAvalTri.value = triModal;
  document.getElementById('aval-tipo').value = tipoAtual;
  document.getElementById('aval-data').value = data?.data || '';
  document.getElementById('aval-observacoes').value = data?.observacoes || '';
  const _avalAlert = document.getElementById('aval-alert'); _avalAlert.style.display = 'none'; _avalAlert.textContent = '';
  grupoComposicaoSelecionada = editandoAvalId ? [..._obterConfigGrupo(editandoAvalId).children] : [];

  // Verificar se é Fundamental I
  const isFundI = isFundamentalI();
  const fieldDisc = document.getElementById('aval-field-disciplina');
  const selDisc = document.getElementById('aval-disciplina');

  if (isFundI) {
    fieldDisc.style.display = 'block';
    // Buscar disciplinas do professor para essa turma
    try {
      const profData = JSON.parse(sessionStorage.getItem('prof_data') || '{}');
      const td = (typeof todasTurmaDisciplinas !== 'undefined' ? todasTurmaDisciplinas : []).filter(x => String(x.turmas?.id) === String(turmaAtiva.id));
      // Mapa nome da disciplina -> id real de turma_disciplinas, usado em
      // salvarAvaliacao() para gravar o turma_disciplina_id correto
      // (não usar turmaDisciplinaAtiva?.id aqui, pois em turmas polivalentes
      // isso é sempre o mesmo valor, independente da disciplina escolhida).
      window._mapaDiscParaTurmaDisciplinaId = {};
      selDisc.innerHTML = '<option value="">Selecione a disciplina...</option>';
      (td || []).forEach(r => {
        if (r.disciplinas) {
          window._mapaDiscParaTurmaDisciplinaId[r.disciplinas.nome] = r.id;
          const opt = document.createElement('option');
          opt.value = r.disciplinas.nome;
          opt.textContent = r.disciplinas.nome;
          if (data?.disciplina === r.disciplinas.nome) opt.selected = true;
          selDisc.appendChild(opt);
        }
      });
      // Se não veio nada do turma_disciplinas, usa disciplina do profData
      // (fallback apenas para exibição do nome; sem id de turma_disciplinas
      // disponível, salvarAvaliacao() vai cair de volta em turmaDisciplinaAtiva)
      if (selDisc.options.length <= 1 && profData.disciplina) {
        const opt = document.createElement('option');
        opt.value = profData.disciplina;
        opt.textContent = profData.disciplina;
        opt.selected = true;
        selDisc.appendChild(opt);
      }
    } catch(e) { fieldDisc.style.display = 'none'; }
  } else {
    fieldDisc.style.display = 'none';
    selDisc.innerHTML = '';
  }

  document.querySelectorAll('.tipo-card').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tipo === tipoAtual);
  });
  selecionarTipoAvaliacao(document.querySelector(`.tipo-card[data-tipo="${tipoAtual}"]`));

  const isGrupo = _isGrupoTipo(tipoAtual);
  const triSelect = document.getElementById('aval-tri');
  triSelect.disabled = !!(isGrupo && editandoAvalId);
  if (isGrupo && editandoAvalId) triSelect.title = 'Trimestre do grupo não pode ser alterado.';
  else triSelect.title = '';

  document.getElementById('modal-avaliacao').classList.add('open');
  // Snapshot depois de preencher tudo (inclusive checklist do grupo):
  // nova vazia ou edição sem mexer = salvar desabilitado.
  SalvarDirty.observar('avaliacao', 'modal-avaliacao', 'btn-salvar-aval', {
    extra: () => _isGrupoTipo(document.getElementById('aval-tipo').value)
      ? grupoComposicaoSelecionada.slice().sort().join(',') : ''
  });
}

function editarAvaliacao(id) { abrirModalAvaliacao(avaliacoesTurma.find(a => a.id === id)); }

async function salvarAvaliacao() {
  const btn = document.getElementById('btn-salvar-aval');
  if (!btn || btn.disabled) return;
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  const alEl = document.getElementById('aval-alert');
  alEl.style.display = 'none';
  const nome = document.getElementById('aval-nome').value.trim();
  const pontos = parseFloat(document.getElementById('aval-pontos').value);
  const tipo = document.getElementById('aval-tipo').value;
  const dataAval = document.getElementById('aval-data').value || null;
  const observacoes = document.getElementById('aval-observacoes').value.trim() || null;
  if (tipo !== 'confirmar_nota' && (!nome || !pontos)) { alEl.textContent = 'Preencha nome e pontos.'; alEl.style.display = 'block'; SalvarDirty.aplicar('avaliacao'); return; }
  if (!_isGrupoTipo(tipo) && tipo !== 'confirmar_nota' && !dataAval) { alEl.textContent = 'Preencha a data da avaliação.'; alEl.style.display = 'block'; SalvarDirty.aplicar('avaliacao'); return; }
  if (_isGrupoTipo(tipo) && !grupoComposicaoSelecionada.length) {
    alEl.textContent = 'Selecione ao menos uma sub-avaliação para o grupo.';
    alEl.style.display = 'block';
    SalvarDirty.aplicar('avaliacao');
    return;
  }

  // Disciplina — obrigatória se campo visível (Fundamental I)
  const fieldDisc = document.getElementById('aval-field-disciplina');
  const isFundI = fieldDisc && fieldDisc.style.display !== 'none';
  const disciplina = isFundI ? document.getElementById('aval-disciplina').value : null;
  if (isFundI && !disciplina && tipo !== 'confirmar_nota') { alEl.textContent = 'Selecione a disciplina.'; alEl.style.display = 'block'; SalvarDirty.aplicar('avaliacao'); return; }

  // Validação: em Fundamental I o teto por disciplina é o valor da divisão
  // cadastrado no SIREDE (antes era um 30 fixo). Sem valor cadastrado, a
  // validação fica desativada e o SIREDE continua sendo a referência.
  if (isFundI && disciplina && !_isGrupoTipo(tipo)) {
    const triAtual = parseInt(document.getElementById('aval-tri').value);
    const limiteDivisao = divisaoValorDe(triAtual);
    let totalPontosDisc = 0;

    avaliacoesTurma.forEach(aval => {
      // Contar apenas avaliações normais (não recuperação) da mesma divisão e disciplina
      if (aval.tipo !== 'recuperacao' && !_isNotaFinal(aval) &&
          parseInt(aval.trimestre) === triAtual &&
          aval.disciplina === disciplina &&
          aval.id !== editandoAvalId) { // se editando, não contar a avaliação atual
        totalPontosDisc += Number(aval.pontos || 0);
      }
    });

    if (limiteDivisao != null && totalPontosDisc + pontos > limiteDivisao) {
      alEl.textContent = `Erro: a disciplina "${disciplina}" já tem ${totalPontosDisc} pts nesta divisão. O máximo configurado no SIREDE é ${limiteDivisao} pts.`;
      alEl.style.display = 'block';
      SalvarDirty.aplicar('avaliacao');
      return;
    }
  }

  // Divisão obrigatória e existente na configuração do SIREDE; nunca se
  // converte divisão desconhecida/EII em outra.
  const triSalvar = parseInt(document.getElementById('aval-tri').value);
  const divisaoSalvar = Number.isNaN(triSalvar) ? null : divisaoPorValor(triSalvar);
  if (!divisaoSalvar) {
    alEl.textContent = 'Selecione uma divisão cadastrada no SIREDE.';
    alEl.style.display = 'block';
    SalvarDirty.aplicar('avaliacao');
    return;
  }
  // Salvar/editar respeitam o fechamento da divisão (e a da origem, ao mover).
  if (await verificarBloqueio(triSalvar)) { SalvarDirty.aplicar('avaliacao'); return; }
  if (editandoAvalId) {
    const original = avaliacoesTurma.find(a => String(a.id) === String(editandoAvalId));
    if (original && String(original.trimestre) !== String(triSalvar) && await verificarBloqueio(original.trimestre)) {
      SalvarDirty.aplicar('avaliacao');
      return;
    }
  }

  const profData = JSON.parse(sessionStorage.getItem('prof_data') || '{}');
  const tipoPersistir = (_isGrupoTipo(tipo) || tipo === 'confirmar_nota') ? 'normal' : tipo;
  // Para confirmar_nota: nome com prefixo especial, pontos mínimo válido
  const nomeReal = tipo === 'confirmar_nota' ? '__NOTA_FINAL__' + (nome || 'Nota Final') : nome;
  const pontosReal = tipo === 'confirmar_nota' ? 1 : pontos;

  // Resolver o turma_disciplina_id CORRETO para a disciplina escolhida.
  // Em turmas polivalentes (Fundamental I), turmaDisciplinaAtiva?.id é o
  // vínculo genérico carregado ao abrir a turma — ele é o MESMO para
  // todas as disciplinas do professor ali, então NUNCA deve ser usado
  // diretamente quando uma disciplina específica foi selecionada no
  // formulário. Nesse caso, usamos o mapa (nome da disciplina -> id real
  // de turma_disciplinas) construído ao abrir o modal.
  let turmaDisciplinaIdParaSalvar = turmaDisciplinaAtiva?.id || null;
  if (isFundI && disciplina && window._mapaDiscParaTurmaDisciplinaId) {
    const idResolvido = window._mapaDiscParaTurmaDisciplinaId[disciplina];
    if (idResolvido) {
      turmaDisciplinaIdParaSalvar = idResolvido;
    }
    // Se não houver id resolvido para essa disciplina (ex: veio do
    // fallback de profData.disciplina, sem turma_disciplinas cadastrado),
    // mantém turmaDisciplinaAtiva?.id como último recurso — não bloqueia
    // o salvamento, mas o texto `disciplina` continua correto e pode ser
    // usado depois para uma correção de dados, se necessário.
  }

  const body = {
    nome: nomeReal, pontos: pontosReal,
    trimestre: parseInt(document.getElementById('aval-tri').value),
    tipo: tipoPersistir,
    turma_id: turmaAtiva.id,
    turma_disciplina_id: turmaDisciplinaIdParaSalvar,
    professor_id: profData.id,
    ...(disciplina ? { disciplina } : {}),
    ...((!_isGrupoTipo(tipo) && tipo !== 'confirmar_nota') ? { data: dataAval } : {}),
    observacoes
  };
  try {
    // Identificação principal quando a coluna existir; `trimestre` continua
    // sendo gravado para compatibilidade com as telas e dados históricos.
    const avalAntes = editandoAvalId
      ? avaliacoesTurma.find(a => String(a.id) === String(editandoAvalId))
      : null;
    const bodyFinal = await divisoesComDivisaoId('avaliacoes', body, divisaoPorValor(body.trimestre));
    if (editandoAvalId) {
      await api(`avaliacoes?id=eq.${editandoAvalId}`, { method: 'PATCH', body: JSON.stringify(bodyFinal) });
      const idx = avaliacoesTurma.findIndex(a => a.id === editandoAvalId);
      if (idx !== -1) avaliacoesTurma[idx] = { ...avaliacoesTurma[idx], ...bodyFinal };
      if (_isGrupoTipo(tipo)) _setConfigGrupo(editandoAvalId, { children: grupoComposicaoSelecionada, mode: tipo });
      else {
        delete gruposAvaliacaoConfig[_configGrupoKey(editandoAvalId)];
        _salvarConfigsGrupo();
      }
    } else {
      const res = await api('avaliacoes', { method: 'POST', body: JSON.stringify(bodyFinal) });
      // Garantir que disciplina está no objeto local (Supabase às vezes omite campos no retorno)
      const nova = (res && res[0]) ? { ...bodyFinal, ...res[0], disciplina: bodyFinal.disciplina || res[0].disciplina } : { ...bodyFinal, id: Date.now() };
      avaliacoesTurma.push(nova);
      if (_isGrupoTipo(tipo)) _setConfigGrupo(nova.id, { children: grupoComposicaoSelecionada, mode: tipo });
    }
    cacheSalvar(turmaAtiva.id, 'avaliacoes', avaliacoesTurma);
    fecharModal('modal-avaliacao');
    // Invalidar cache de avaliações para forçar rebusca com campo disciplina
    delete _cache[_cacheKey(turmaAtiva.id, 'avaliacoes')];
    // Recarregar com contagem real de notas
    await carregarAvaliacoes();
    // Alterar a avaliação (pontos, tipo, divisão) afeta a nota final.
    if (turmaDisciplinaIdParaSalvar && !Number.isNaN(parseInt(body.trimestre))) {
      await sincronizarIntegracaoDivisao(alunosTurma.map(a => a.id), turmaDisciplinaIdParaSalvar, parseInt(body.trimestre));
    }
    if (avalAntes && avalAntes.turma_disciplina_id && String(avalAntes.trimestre) !== String(body.trimestre)) {
      await sincronizarIntegracaoDivisao(alunosTurma.map(a => a.id), avalAntes.turma_disciplina_id, avalAntes.trimestre);
    }
    if (typeof mostrarToastAvaliacao === 'function') mostrarToastAvaliacao();
    else if (typeof mostrarToast === 'function') mostrarToast('Avaliação salva com sucesso!');
  } catch(e) {
    const claro = _erroRestricaoDivisao(e, divisaoSalvar, 'avaliacoes');
    alEl.textContent = claro || `Erro ao salvar. ${e?.message || ''}`.trim();
    alEl.style.display = 'block';
  }
  SalvarDirty.aplicar('avaliacao');
}

async function excluirAvaliacao(id) {
  // Excluir também respeita o fechamento da divisão da avaliação.
  const avalExcluir = avaliacoesTurma.find(a => String(a.id) === String(id));
  if (avalExcluir && await verificarBloqueio(avalExcluir.trimestre)) return;
  if (!confirm('Excluir esta avaliação?')) return;
  let alunosAfetados = [];
  try {
    const notasAv = await api(`notas?avaliacao_id=eq.${id}&select=aluno_id`) || [];
    alunosAfetados = notasAv.map(n => n.aluno_id).filter(Boolean);
  } catch (e) { /* segue sem lista */ }
  await api(`avaliacoes?id=eq.${id}`, { method: 'DELETE' });
  avaliacoesTurma = avaliacoesTurma.filter(a => a.id !== id);
  if (avalExcluir?.turma_disciplina_id && alunosAfetados.length) {
    await sincronizarIntegracaoDivisao(alunosAfetados, avalExcluir.turma_disciplina_id, avalExcluir.trimestre);
  }
  delete gruposAvaliacaoConfig[_configGrupoKey(id)];
  _salvarConfigsGrupo();
  cacheSalvar(turmaAtiva.id, 'avaliacoes', avaliacoesTurma);
  renderAvaliacoes(avaliacoesTurma, {}, alunosTurma.length);
}

// NOTAS
// IDs dos alunos incluídos manualmente na recuperação
let alunosRecuperacaoExtra = new Set();

// ── RECUPERAÇÃO: inclusão/remoção com motivo ─────────────────────────────────
// Cada recuperação é uma avaliação (tipo 'recuperacao') de UMA disciplina e UMA
// divisão; o registro do aluno nela é a linha de `notas` (avaliacao_id +
// aluno_id, único via on_conflict). Por isso `notas.excluido_rec` e
// `notas.motivos` valem só para aquela recuperação daquele aluno: não há
// nenhuma marca no aluno, na matrícula, na turma nem em outras avaliações.
//   notas.motivos      → texto multilinha, um registro por linha, só acrescenta
//   notas.excluido_rec → true = removido desta recuperação (nota preservada)

async function _recColunasOk() {
  const r = await Promise.all(['excluido_rec', 'motivos'].map(c => divisoesColunaExiste('notas', c)));
  return r.every(Boolean);
}

function _recEsc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Uma linha por registro; quebras dentro do texto livre viram espaço para não
// quebrar o histórico em várias linhas.
function _recRegistroMotivo(tipo, texto, quando) {
  const d = quando instanceof Date ? quando : new Date();
  const p2 = n => String(n).padStart(2, '0');
  const data = `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  const limpo = String(texto ?? '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
  return `[${data}] ${tipo}: ${limpo}`;
}

function _recAcrescentarMotivo(atual, registro) {
  const base = String(atual ?? '').replace(/\s+$/, '');
  return base ? `${base}\n${registro}` : registro;
}

// Removido DESTA recuperação: marca ligada E registro de remoção no histórico.
// Exigir os dois impede que valores antigos/padrão de `excluido_rec` (coluna que
// pode já existir no banco) escondam alunos que nunca foram removidos por aqui.
function _recExcluido(n) {
  return !!n && n.excluido_rec === true && /^\[[^\]\n]*\] Remoção:/m.test(String(n.motivos || ''));
}

// Incluído manualmente (e não removido depois): há registro de inclusão e a
// marca de exclusão não está ligada.
function _recTemInclusaoManual(n) {
  return !!n && !_recExcluido(n) && /^\[[^\]\n]*\] Inclusão:/m.test(String(n.motivos || ''));
}

// Quem aparece na lista da recuperação: os elegíveis pela regra única do
// projeto (_alunosElegiveisRecuperacao, média mínima da divisão) OU incluídos
// manualmente, sempre excluindo quem foi removido desta recuperação.
function _recListaVisivel(alunos, mapNotas, elegiveis, extras) {
  const ids = new Set((elegiveis || []).map(a => a.id));
  return alunos.filter(a => {
    const n = mapNotas[a.id] || {};
    if (_recExcluido(n)) return false;
    return ids.has(a.id) || _recTemInclusaoManual(n) || !!(extras && extras.has(a.id));
  });
}

// Valores digitados na tela (ainda não salvos) por cima do que já está no banco.
function _recCapturarTela() {
  const base = window._mapNotas || {};
  const mapa = { ...base };
  alunosTurma.forEach(a => {
    const notaEl = document.getElementById(`nota-${a.id}`);
    if (!notaEl) return;
    const recEl = document.getElementById(`rec-${a.id}`);
    mapa[a.id] = {
      ...(base[a.id] || {}),
      nota: notaEl.value !== '' ? parseFloat(notaEl.value) : null,
      recuperacao_paralela: recEl?.value !== '' && recEl?.value != null ? parseFloat(recEl.value) : null,
      nao_realizado: document.getElementById(`nr-${a.id}`)?.checked || false,
      ausente: document.getElementById(`aus-${a.id}`)?.checked || false
    };
  });
  return mapa;
}

function _recRerender(mapa) {
  const divisaoDaAval = divisaoPorValor(avaliacaoAtiva.trimestre);
  const maxTri = divisaoValor(divisaoDaAval);
  const isFinal = divisaoEhRecuperacao(divisaoDaAval);
  const mediaMin = isFinal ? mediaMinimaAnualTurmaAtiva() : _mediaMinimaRecuperacao(divisaoDaAval);
  const somaTri = window._somaTri || {};
  const lista = _recListaVisivel(alunosTurma, mapa, _alunosElegiveisRecuperacao(divisaoDaAval, somaTri, isFinal ? mediaMin : undefined), alunosRecuperacaoExtra);
  // Incluir/remover aluno já grava o motivo na hora: se não havia edição
  // pendente na grade, a nova lista vira a base (botão segue desabilitado);
  // se havia, mantém a base antiga e o botão continua habilitado.
  const _sdAlteradoAntes = SalvarDirty.estaAlterado('notas');
  renderNotasAlunos(lista, mapa, somaTri, mediaMin, true, 0, maxTri);
  if (!_sdAlteradoAntes) SalvarDirty.rearmar('notas');
  else SalvarDirty.verificar('notas');
}

// Acrescenta o registro em `notas.motivos` e liga/desliga `excluido_rec` sem
// duplicar a linha (upsert por avaliacao_id,aluno_id) e sem tocar na nota: em
// linha existente só vão as colunas da recuperação; linha nova nasce vazia.
async function _recGravarMotivo(alunoId, tipo, texto, excluido) {
  const existentes = await api(`notas?avaliacao_id=eq.${avaliacaoAtiva.id}&aluno_id=eq.${alunoId}&select=*`) || [];
  const linha = existentes[0] || null;
  const motivos = _recAcrescentarMotivo(linha?.motivos, _recRegistroMotivo(tipo, texto));
  const corpo = linha
    ? { avaliacao_id: avaliacaoAtiva.id, aluno_id: alunoId, motivos, excluido_rec: excluido }
    : { avaliacao_id: avaliacaoAtiva.id, aluno_id: alunoId, nota: null, recuperacao_paralela: null,
        nao_realizado: false, lancado_em: new Date().toISOString(), motivos, excluido_rec: excluido };
  const res = await api('notas?on_conflict=avaliacao_id,aluno_id', {
    method : 'POST',
    headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
    body   : JSON.stringify(corpo)
  });
  const salvo = Array.isArray(res) ? res[0] : null;
  return { ...(linha || {}), ...(salvo || { motivos, excluido_rec: excluido }) };
}

// Diálogo com motivo obrigatório. Resolve com o texto ou null (cancelado).
function _recPedirMotivo({ titulo, mensagem, botao, perigo }) {
  return new Promise(resolve => {
    const ov = document.createElement('div');
    ov.id = 'rec-motivo-overlay';
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px;';
    const cor = perigo ? '#DC2626' : 'var(--purple)';
    ov.innerHTML = `
      <div role="dialog" aria-modal="true" style="background:#fff;border-radius:14px;max-width:440px;width:100%;padding:20px;font-family:'Sora',sans-serif;box-shadow:0 20px 50px rgba(0,0,0,.25);">
        <div style="font-size:15px;font-weight:700;color:var(--text);margin-bottom:8px;">${_recEsc(titulo)}</div>
        <div style="font-size:13px;color:var(--text-muted);line-height:1.5;margin-bottom:12px;">${_recEsc(mensagem)}</div>
        <label for="rec-motivo-txt" style="font-size:12px;font-weight:600;color:var(--text);">Motivo (obrigatório)</label>
        <textarea id="rec-motivo-txt" rows="3" style="width:100%;box-sizing:border-box;margin-top:6px;padding:9px 12px;border:1.5px solid var(--border);border-radius:8px;font-family:'Sora',sans-serif;font-size:13px;resize:vertical;outline:none;"></textarea>
        <div id="rec-motivo-erro" style="display:none;color:#DC2626;font-size:12px;margin-top:6px;">Informe o motivo para continuar.</div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">
          <button type="button" id="rec-motivo-cancelar" style="padding:9px 16px;border-radius:8px;border:1px solid var(--border);background:#fff;font-family:'Sora',sans-serif;font-size:13px;font-weight:600;cursor:pointer;">Cancelar</button>
          <button type="button" id="rec-motivo-ok" style="padding:9px 16px;border-radius:8px;border:none;background:${cor};color:#fff;font-family:'Sora',sans-serif;font-size:13px;font-weight:600;cursor:pointer;">${_recEsc(botao)}</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    const txt = ov.querySelector('#rec-motivo-txt');
    const fechar = v => { document.removeEventListener('keydown', onKey); ov.remove(); resolve(v); };
    const onKey = e => { if (e.key === 'Escape') fechar(null); };
    document.addEventListener('keydown', onKey);
    ov.querySelector('#rec-motivo-cancelar').onclick = () => fechar(null);
    ov.querySelector('#rec-motivo-ok').onclick = () => {
      const v = txt.value.trim();
      if (!v) { ov.querySelector('#rec-motivo-erro').style.display = 'block'; txt.focus(); return; }
      fechar(v);
    };
    setTimeout(() => txt.focus(), 0);
  });
}

async function abrirNotas(avalId) {
  modoGrupoNotasAtivo = null;
  avaliacaoAtiva = avaliacoesTurma.find(a => String(a.id) === String(avalId));
  if (!avaliacaoAtiva) return;
  alunosRecuperacaoExtra = new Set();
  const isConfirmar = _isNotaFinal(avaliacaoAtiva);

  const notaPadraoWrap = document.getElementById('nota-padrao-wrap');
  if (notaPadraoWrap) notaPadraoWrap.style.display = isConfirmar ? 'none' : 'flex';

  // Garantir alunos carregados — sempre rebusca para nota final
  if (!alunosTurma.length || isConfirmar) {
    const fetchedAlunos = await api(`alunos?turma_id=eq.${turmaAtiva.id}&select=*&order=nome_completo`) || [];
    if (fetchedAlunos.length) alunosTurma = await marcarMatriculasEncerradas(fetchedAlunos);
  }
  // Se ainda vazio, tentar uma vez mais sem cache
  if (!alunosTurma.length) {
    alunosTurma = await marcarMatriculasEncerradas(await api(`alunos?turma_id=eq.${turmaAtiva.id}&select=*&order=nome_completo`) || []);
  }

  // trocar telas
  document.getElementById('pagina-avaliacoes').style.display = 'none';
  document.getElementById('notas-screen').style.display = 'block';

  atualizarCabecalho({ info: isConfirmar ? 'Avaliações — Nota Final' : 'Avaliações — Lançar Notas', titulo: _nomeExibicaoAval(avaliacaoAtiva), detalhe: 'Voltar às avaliações', voltarFn: 'voltarAvaliacoes', cor: '#12A437' });

  const rotuloDivisao = divisaoRotuloValor(avaliacaoAtiva.trimestre, { fallback: 'Divisão não cadastrada' });
  const totalTri = avaliacoesTurma
    .filter(a => a.trimestre === avaliacaoAtiva.trimestre && a.tipo !== 'recuperacao' && !_isNotaFinal(a))
    .reduce((s,a) => s + Number(a.pontos), 0);

  document.getElementById('notas-title').textContent = _nomeExibicaoAval(avaliacaoAtiva);
  document.getElementById('notas-pontos').textContent = isConfirmar ? '—' : `${avaliacaoAtiva.pontos} pts`;
  document.getElementById('notas-tri').textContent = rotuloDivisao;
  document.getElementById('notas-tipo').textContent = isConfirmar ? 'Nota Final' : (avaliacaoAtiva.tipo === 'normal' ? 'Normal' : divisaoNomeRecuperacao(divisaoPorValor(avaliacaoAtiva.trimestre)));
  document.getElementById('notas-total-tri').textContent = isConfirmar ? `${totalTri} pts na divisão` : `${totalTri} pts`;

  atualizarHeaderMobile(_nomeExibicaoAval(avaliacaoAtiva), isConfirmar ? `Nota Final · ${rotuloDivisao}` : `${avaliacaoAtiva.pontos}pts · ${rotuloDivisao}`, true, true);

  // Soma do trimestre por aluno — igual ao relatório geral
  let avaisNormais = avaliacoesTurma.filter(a => a.trimestre === avaliacaoAtiva.trimestre && a.tipo !== 'recuperacao' && !_isNotaFinal(a));
  const avaisRecup  = avaliacoesTurma.filter(a => a.trimestre === avaliacaoAtiva.trimestre && a.tipo === 'recuperacao');
  if (isFundamentalI() && avalDiscFiltro) {
    avaisNormais = avaisNormais.filter(a => a.disciplina === avalDiscFiltro);
  }
  // somaTri = soma de componentes das avaliações NORMAIS (mesma regra do
  // relatório e da sincronização). A recuperação NÃO entra aqui: ela é aplicada
  // depois, pela regra única divisaoResultadoComRecuperacao().
  let somaTri = {};
  const idsParaSoma = avaisNormais.map(a => a.id);
  if (idsParaSoma.length) {
    const todasNotas = await api(`notas?avaliacao_id=in.(${idsParaSoma.join(',')})&select=*`) || [];
    todasNotas.forEach(n => {
      somaTri[n.aluno_id] = (somaTri[n.aluno_id] || 0) + _notaContribuicao(n);
    });
  }

  // Para confirmar_nota: notas salvas na tabela 'notas' com recuperacao_paralela = nota final
  let mapNotas = {};
  if (isConfirmar) {
    const notasSalvas = await api(`notas?avaliacao_id=eq.${avalId}&select=*`) || [];
    notasSalvas.forEach(n => { mapNotas[n.aluno_id] = n; });
  } else {
    const notasSalvas = await api(`notas?avaliacao_id=eq.${avalId}&select=*`) || [];
    notasSalvas.forEach(n => { mapNotas[n.aluno_id] = n; });
  }

  // Pontuação e média mínima da divisão (parametro_divisoes), sem 30/18 fixos.
  const divisaoDaAval = divisaoPorValor(avaliacaoAtiva.trimestre);
  const maxTri = divisaoValor(divisaoDaAval);
  const isRecup = avaliacaoAtiva.tipo === 'recuperacao';
  const isRecupFinal = isRecup && divisaoEhRecuperacao(divisaoDaAval);
  let mediaMin = isRecup ? _mediaMinimaRecuperacao(divisaoDaAval) : divisaoMediaMinima(divisaoDaAval);
  if (isRecupFinal) {
    // Base anual oficial: soma das notas_confirmadas das divisões normais.
    mediaMin = mediaMinimaAnualTurmaAtiva();
    somaTri = {};
    if (avaliacaoAtiva.turma_disciplina_id) {
      const oficiais = await api(`notas_confirmadas?turma_disciplina_id=eq.${avaliacaoAtiva.turma_disciplina_id}&select=aluno_id,nota_final,divisao_id,trimestre`) || [];
      oficiais.filter(r => String(r.divisao_id) !== String(divisaoDaAval.id) && Number(r.trimestre) !== Number(avaliacaoAtiva.trimestre))
        .forEach(r => { somaTri[r.aluno_id] = (somaTri[r.aluno_id] || 0) + Number(r.nota_final || 0); });
    }
  }
  window._somaTri = somaTri;
  window._mapNotas = mapNotas;

  // Notas das OUTRAS avaliações de recuperação da divisão (a ativa, se for
  // recuperação, vem de mapNotas). Só leitura: serve para o resultado do aluno.
  let recOutras = {};
  let avRecOutras = avaisRecup.filter(a => String(a.id) !== String(avaliacaoAtiva.id));
  if (isFundamentalI() && avalDiscFiltro) avRecOutras = avRecOutras.filter(a => a.disciplina === avalDiscFiltro);
  if (avRecOutras.length) {
    const notasRec = await api(`notas?avaliacao_id=in.(${avRecOutras.map(a => a.id).join(',')})&select=*`) || [];
    notasRec.forEach(n => { (recOutras[n.aluno_id] = recOutras[n.aluno_id] || []).push(n); });
  }
  window._recOutras = recOutras;
  // Tela Nota Final: "Nota somada" = soma das avaliações com a recuperação já
  // aplicada (mesma conta do relatório). Nenhuma nota é alterada.
  if (isConfirmar) {
    Object.keys(recOutras).forEach(id => { somaTri[id] = _resultadoComRecuperacao(somaTri[id] || 0, recOutras[id]); });
  }

  const alunosVisiveis = alunosAtivos(isRecup
    ? _recListaVisivel(alunosTurma, mapNotas, _alunosElegiveisRecuperacao(divisaoDaAval, somaTri, isRecupFinal ? mediaMin : undefined), null)
    : [...alunosTurma]);

  renderNotasAlunos(alunosVisiveis, mapNotas, somaTri, mediaMin, isRecup, totalTri, maxTri, isConfirmar);
  // Snapshot da grade carregada: Salvar tudo só habilita com alteração.
  // Nota padrão e seletor de inclusão são ferramentas, não dado da grade.
  SalvarDirty.observar('notas', 'notas-screen', 'btn-salvar-todas-notas', {
    ignorar: '#nota-padrao, #sel-incluir-aluno'
  });

  setTimeout(() => configurarNavegacaoNotas(), 100);
}

async function abrirNotasGrupo(grupoId) {
  const grupo = avaliacoesTurma.find(a => a.id === grupoId);
  if (!grupo) return;
  const cfg = _obterConfigGrupo(grupoId);
  const tipoGrupo = _tipoExibicaoAval(grupo);
  const subAvals = (cfg.children || []).map(id => avaliacoesTurma.find(a => a.id === id)).filter(Boolean);
  if (!subAvals.length) {
    mostrarToast('Grupo sem sub-avaliações para editar.');
    return;
  }
  modoGrupoNotasAtivo = { grupoId, tipo: tipoGrupo, subAvals };
  avaliacaoAtiva = grupo;
  alunosRecuperacaoExtra = new Set();
  if (!alunosTurma.length) {
    alunosTurma = await marcarMatriculasEncerradas(await api(`alunos?turma_id=eq.${turmaAtiva.id}&select=*&order=nome_completo`) || []);
  }

  document.getElementById('pagina-avaliacoes').style.display = 'none';
  document.getElementById('notas-screen').style.display = 'block';
  const notaPadraoWrap = document.getElementById('nota-padrao-wrap');
  if (notaPadraoWrap) notaPadraoWrap.style.display = 'none';

  const rotuloDivGrupo = divisaoRotuloValor(grupo.trimestre, { fallback: 'Divisão não cadastrada' });
  atualizarCabecalho({ info: 'Avaliações — Grupo', titulo: grupo.nome, detalhe: 'Voltar às avaliações', voltarFn: 'voltarAvaliacoes', cor: '#12A437' });
  atualizarHeaderMobile(grupo.nome, `${_labelTipo(tipoGrupo)} · ${rotuloDivGrupo}`, true, true);

  document.getElementById('notas-title').textContent = `${grupo.nome} (Grupo)`;
  document.getElementById('notas-pontos').textContent = `${grupo.pontos} pts`;
  document.getElementById('notas-tri').textContent = rotuloDivGrupo;
  document.getElementById('notas-tipo').textContent = `${_labelTipo(tipoGrupo)} (editável)`;
  document.getElementById('notas-total-tri').textContent = `${subAvals.length} sub-avaliações`;

  const ids = subAvals.map(a => a.id).join(',');
  const notasTodas = await api(`notas?avaliacao_id=in.(${ids})&select=*`) || [];
  const notasPorAvalAluno = {};
  notasTodas.forEach(n => {
    notasPorAvalAluno[`${n.avaliacao_id}::${n.aluno_id}`] = n;
  });

  const headerCols = subAvals.map(sa => `<th style="white-space:nowrap;">${sa.nome}<br><span style="font-weight:400;color:var(--text-muted);font-size:10px;">${Number(sa.pontos || 0)} pts</span></th>`).join('');
  const rotuloFinal = tipoGrupo === 'media' ? 'Média do aluno' : 'Soma do aluno';
  document.getElementById('notas-list').innerHTML = `
    <div style="overflow:auto;border:1px solid var(--border);border-radius:12px;background:#fff;">
      <table class="relatorio-table" style="min-width:880px;">
        <thead><tr><th>Aluno</th>${headerCols}<th>${rotuloFinal}</th></tr></thead>
        <tbody>
          ${alunosAtivos(alunosTurma).map(al => `
            <tr>
              <td style="font-weight:600;">${al.nome_completo}${tagRemanejado(al)}</td>
              ${subAvals.map(sa => {
                const notaAtual = notasPorAvalAluno[`${sa.id}::${al.id}`]?.nota;
                return `<td><input id="gnota-${sa.id}-${al.id}" type="number" max="${Number(sa.pontos || 0)}" step="0.5"
                  value="${notaAtual !== null && notaAtual !== undefined ? Number(notaAtual) : ''}"
                  oninput="atualizarTotalGrupoAluno('${al.id}')"
                  style="width:86px;padding:6px 8px;border:1px solid var(--border);border-radius:8px;font-family:'Sora',sans-serif;font-size:12px;outline:none;" /></td>`;
              }).join('')}
              <td id="gtotal-${al.id}" style="font-weight:700;color:var(--purple);">0.0</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>`;

  alunosAtivos(alunosTurma).forEach(al => atualizarTotalGrupoAluno(al.id));
  SalvarDirty.observar('notas', 'notas-screen', 'btn-salvar-todas-notas', {
    ignorar: '#nota-padrao, #sel-incluir-aluno'
  });
}

function atualizarTotalGrupoAluno(alunoId) {
  if (!modoGrupoNotasAtivo || !modoGrupoNotasAtivo.subAvals?.length) return;
  const valores = modoGrupoNotasAtivo.subAvals.map(sa => Number(document.getElementById(`gnota-${sa.id}-${alunoId}`)?.value || 0));
  const soma = valores.reduce((acc, v) => acc + v, 0);
  const finalValorBruto = modoGrupoNotasAtivo.tipo === 'media' && valores.length ? (soma / valores.length) : soma;
  const finalValor = Math.max(0, finalValorBruto);
  const target = document.getElementById(`gtotal-${alunoId}`);
  if (target) target.textContent = finalValor.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

const renderNotasAlunos = (lista, mapNotas, somaTri, mediaMin, isRecup, totalTri, maxTri, isConfirmar = false) => {
  // adicionar extras manualmente incluídos
  alunosRecuperacaoExtra.forEach(id => {
    if (_recExcluido(mapNotas[id])) return;
    if (!lista.find(a => a.id === id)) {
      const aluno = alunosTurma.find(a => a.id === id);
      if (aluno) lista.push(aluno);
    }
  });

  if (!lista.length && !isRecup) {
    document.getElementById('notas-list').innerHTML = '<div style="text-align:center;padding:32px;color:var(--text-muted);font-size:14px;">Nenhum aluno encontrado para esta turma.</div>';
    return;
  }
  const nomeRecuperacao = divisaoNomeRecuperacao(divisaoPorValor(avaliacaoAtiva?.trimestre));
  const nomeRecuperacaoMinusculo = nomeRecuperacao.charAt(0).toLowerCase() + nomeRecuperacao.slice(1);
  // Recuperação sem ninguém na lista (todos acima da média mínima ou removidos):
  // mostra o motivo real e mantém o bloco "Incluir aluno" abaixo.
  const vazioRecup = (!lista.length && isRecup)
    ? `<div style="text-align:center;padding:32px;color:var(--text-muted);font-size:14px;">${alunosTurma.length
        ? `Nenhum aluno na ${nomeRecuperacaoMinusculo}: ${mediaMin == null ? 'a média mínima desta divisão não está configurada no SIREDE' : `ninguém está abaixo da média mínima (${Number(mediaMin).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} pts)`} ou todos foram removidos. Use "Incluir aluno" abaixo para adicionar manualmente.`
        : 'Nenhum aluno encontrado para esta turma.'}</div>`
    : '';
  document.getElementById('notas-list').innerHTML = vazioRecup + lista.map(a => {
    const n = mapNotas[a.id] || {};
    const totalNormal = somaTri[a.id] || 0;
    const recNota     = (n.nota !== null && n.nota !== undefined) ? Number(n.nota) : 0;
    const recParalela = (n.recuperacao_paralela !== null && n.recuperacao_paralela !== undefined) ? Number(n.recuperacao_paralela) : 0;

    // Regra aprovada da recuperação: a nota da recuperação SUBSTITUI o
    // resultado anterior somente quando for maior (55 + rec 75 = 75;
    // 80 + rec 65 = 80). A recuperação paralela continua sendo um ajuste
    // somado. As duas notas seguem armazenadas separadamente em `notas`.
    // Resultado nunca fica abaixo de 0.
    // Mesma composição do relatório: base (normais) x recuperação (nota +
    // recuperação paralela da própria avaliação), pelo critério único.
    // Recuperação própria (se esta tela for de recuperação) + as demais da divisão.
    const linhasRec = [...(isRecup ? [n] : []), ...((window._recOutras || {})[a.id] || [])];
    const notaFinal = Math.max(0, isConfirmar ? totalNormal : _resultadoComRecuperacao(totalNormal, linhasRec));

    // Sem média mínima configurada não há sinalização de "abaixo".
    const abaixo = mediaMin != null && notaFinal < mediaMin;

    // percentual atual (antes da recuperação)
    const pct = maxTri > 0 ? ((totalNormal / maxTri) * 100).toFixed(0) : '—';

    return `<div class="nota-aluno-card ${abaixo ? 'abaixo' : ''}" id="ncard-${a.id}">

      <!-- LINHA 1: avatar + matrícula + nome (+ badge recup se for recuperação) -->
      <div class="nota-aluno-header">
        <div class="nota-aluno-avatar">
          <svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
            <circle cx="12" cy="7" r="4"/>
          </svg>
        </div>
        <span class="nota-aluno-matricula">${a.codigo_simade || ''}</span>
        <span class="nota-aluno-nome" style="cursor:pointer;text-decoration:underline;text-decoration-style:dotted;text-underline-offset:3px;" onclick="abrirNotasAluno('${a.id}')" title="Ver todas as avaliações deste aluno">${a.nome_completo}${tagRemanejado(a)}</span>
        ${isRecup ? `<span style="margin-left:auto;font-size:11px;color:#92400E;background:#FEF3C7;padding:3px 10px;border-radius:20px;font-weight:600;flex-shrink:0;">Nota atual: ${totalNormal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${pct}%)</span>` : ''}
      </div>

      <!-- LINHA 2: Nota: [pill] ............. Recuperação da divisão / Nota Final: [pill] -->
      <div class="nota-row-inputs">
        <div class="nota-inline-group">
          <span class="nota-inline-label">${isConfirmar ? 'Nota somada:' : isRecup ? `Nota da ${nomeRecuperacaoMinusculo}:` : 'Nota:'}</span>
          <input class="nota-input-pill" id="nota-${a.id}" data-col="nota" type="number" inputmode="decimal" enterkeyhint="next" max="${avaliacaoAtiva.pontos}" step="0.5"
            value="${isConfirmar ? (somaTri[a.id] || 0).toFixed(2) : (n.nota !== undefined && n.nota !== null ? n.nota : '')}"
            placeholder="–"
            ${n.nao_realizado ? 'disabled' : ''}
            ${isConfirmar ? 'readonly tabindex="-1" style="opacity:0.65;cursor:not-allowed;background:#EEF2FF;border-color:#C7D2FE;"' : ''}
            oninput="atualizarTotal('${a.id}')"/>
        </div>
        <div class="nota-inline-group">
          <span class="nota-inline-label" style="${isConfirmar ? 'color:#7C3AED;font-weight:700;' : ''}">${isConfirmar ? 'Nota final:' : `${nomeRecuperacao}:`}</span>
          <input class="nota-input-pill" id="rec-${a.id}" data-col="rec" type="number" inputmode="decimal" enterkeyhint="next" step="0.5"
            value="${n.recuperacao_paralela !== undefined && n.recuperacao_paralela !== null ? n.recuperacao_paralela : ''}"
            placeholder="${isConfirmar ? 'Inserir nota final' : '–'}"
            style="${isConfirmar ? 'border-color:#7C3AED;font-weight:700;color:#7C3AED;' : ''}"
            oninput="atualizarTotal('${a.id}')"/>
        </div>
      </div>

      <!-- LINHA 3: Não realizada [checkbox] ............. Notas do Aluno: X -->
      <div class="nota-row-footer">
        <div class="nao-realizado-wrap" ${isConfirmar ? 'style="visibility:hidden;"' : ''} style="gap:16px;">
          <span style="display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="nr-${a.id}" ${n.nao_realizado ? 'checked' : ''} onchange="toggleNaoRealizado('${a.id}', 'nr')"/>
            <label for="nr-${a.id}" style="font-size:13px;color:var(--text);cursor:pointer;">Não realizado</label>
          </span>
          <span style="display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="aus-${a.id}" ${n.ausente ? 'checked' : ''} onchange="toggleNaoRealizado('${a.id}', 'aus')"/>
            <label for="aus-${a.id}" style="font-size:13px;color:var(--text);cursor:pointer;">Ausente</label>
          </span>
        </div>
        <div class="nota-total" id="total-${a.id}">
          ${isConfirmar
            ? (n.recuperacao_paralela !== null && n.recuperacao_paralela !== undefined
                ? `Nota final aplicada: <strong style="color:#7C3AED;">${Number(n.recuperacao_paralela).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong> <span style="font-size:11px;color:#7C3AED;">(substitui a soma)</span>`
                : `Nota somada: <strong>${(somaTri[a.id]||0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong> — <span style="font-size:11px;color:var(--text-muted);">sem nota final definida</span>`)
            : isRecup
              ? `Nota final: <strong>${notaFinal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>${(recNota > 0 || recParalela > 0) ? ` <span style="font-size:11px;color:#166534;">(${totalNormal.toFixed(1)} + ${(recNota+recParalela).toFixed(1)} rec.)</span>` : ''}`
              : `Notas do Aluno: <strong>${notaFinal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>${notaFinal !== totalNormal ? ` <span style="font-size:11px;color:#166534;">(base ${totalNormal.toFixed(1)} + recuperação)</span>` : ''}`}
        </div>
      </div>
      ${isRecup && !isConfirmar ? `
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-top:10px;flex-wrap:wrap;">
        <div style="flex:1;min-width:0;">
          ${n.motivos ? `<details style="font-size:12px;color:var(--text-muted);"><summary style="cursor:pointer;font-weight:600;">Motivos</summary><div style="white-space:pre-wrap;margin-top:6px;line-height:1.5;color:var(--text);">${_recEsc(n.motivos)}</div></details>` : ''}
        </div>
        <button type="button" onclick="removerAlunoRecuperacao('${a.id}')" style="padding:6px 12px;border-radius:8px;border:1px solid #FCA5A5;background:#FEF2F2;color:#B91C1C;font-family:'Sora',sans-serif;font-size:12px;font-weight:600;cursor:pointer;flex-shrink:0;">Remover da ${nomeRecuperacaoMinusculo}</button>
      </div>` : ''}

    </div>`;
  }).join('');

  // Botão incluir aluno (só na recuperação)
  if (isRecup) {
    const alunosNaoListados = alunosTurma.filter(a => !lista.find(l => l.id === a.id));
    if (alunosNaoListados.length) {
      document.getElementById('notas-list').insertAdjacentHTML('beforeend', `
        <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--border);">
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;">Incluir aluno manualmente na ${nomeRecuperacaoMinusculo}:</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <select id="sel-incluir-aluno" style="flex:1;padding:9px 12px;background:#F8F6FF;border:1.5px solid var(--border);border-radius:8px;font-family:'Sora',sans-serif;font-size:13px;color:var(--text);outline:none;">
              <option value="">Selecione um aluno...</option>
              ${alunosNaoListados.map(a => `<option value="${a.id}">${_recEsc(a.nome_completo)}${_recExcluido(mapNotas[a.id]) ? ' (excluído da recuperação)' : ''}</option>`).join('')}
            </select>
            <button onclick="incluirAlunoRecuperacao()" style="padding:9px 18px;border-radius:8px;border:none;background:var(--purple);color:#fff;font-family:'Sora',sans-serif;font-size:13px;font-weight:600;cursor:pointer;">
              Incluir aluno
            </button>
          </div>
        </div>`);
    }
  }
};

function configurarNavegacaoNotas() {
  // Regra igual em mobile e desktop: ao avançar pro próximo campo, mantém a
  // coluna. Nota → próxima Nota. Recuperação → próxima Recuperação.
  //
  // NÃO dá pra confiar em interceptar o Enter/"avançar" do teclado: em
  // muitos teclados virtuais (confirmado em teste real), apertar esse botão
  // não dispara keydown, beforeinput nem input nenhum — o navegador só move
  // o foco sozinho, na ordem física do DOM, sem gerar nenhum evento de
  // teclado que o JS consiga ver antes. Não tem o que interceptar.
  //
  // Por isso a estratégia é outra: observamos onde o foco POUSA (evento
  // "focusin"). Se o campo que acabou de ganhar foco é da coluna errada
  // (ex.: o professor estava em "Nota" e o navegador levou pra
  // "Recuperação" do mesmo aluno, por estarem lado a lado no DOM),
  // corrigimos na mesma hora, redirecionando pro próximo campo da coluna
  // certa. Isso funciona não importa como o navegador decidiu mover o foco.
  const cards = Array.from(document.querySelectorAll('.nota-aluno-card'));

  const listaNotas = [];
  const listaRec   = [];

  cards.forEach(card => {
    const alunoId = (card.id || '').replace('ncard-', '');
    if (!alunoId) return;
    const inputNota = card.querySelector('[data-col="nota"]') || document.getElementById(`nota-${alunoId}`);
    const inputRec  = card.querySelector('[data-col="rec"]')  || document.getElementById(`rec-${alunoId}`);
    if (inputNota) listaNotas.push(inputNota);
    if (inputRec)  listaRec.push(inputRec);
  });

  // Fallback (sem cards renderizados ainda)
  if (!listaNotas.length) {
    document.querySelectorAll('input[data-col="nota"], input[id^="nota-"]').forEach(inp => listaNotas.push(inp));
  }
  if (!listaRec.length) {
    document.querySelectorAll('input[data-col="rec"], input[id^="rec-"]').forEach(inp => listaRec.push(inp));
  }

  const proximoValido = (lista, indexAtual) => {
    for (let passo = 1; passo <= lista.length; passo++) {
      const idx = (indexAtual + passo) % lista.length;
      const candidato = lista[idx];
      if (!candidato.disabled && !candidato.readOnly) return candidato;
    }
    return null;
  };

  // _ultimaColunaFocada: qual coluna o professor estava digitando antes do
  // foco pousar no campo atual. Usado só quando o foco muda SEM toque
  // direto no destino — ou seja, quando foi o navegador que moveu sozinho.
  let ultimaColuna = null; // 'nota' | 'rec' | null

  const tratarChegadaFoco = (inp) => {
    const colunaDoInput = inp.dataset.col; // 'nota' ou 'rec'
    const foiToqueDireto = inp.dataset.tocadoAgora === '1';
    inp.dataset.tocadoAgora = '0'; // consome a marca de toque

    if (!colunaDoInput) { ultimaColuna = null; return; }

    // O professor tocou/clicou DIRETO nesse campo — é escolha dele, nunca
    // redireciona. Só atualiza o rastreador pra refletir onde ele está agora.
    // Isso é o que faltava: sem essa checagem, um clique manual proposital
    // do professor (ex.: pulando de "Recuperação" de um aluno pra "Nota" de
    // outro de propósito) era confundido com o navegador pulando sozinho, e
    // o campo era "puxado" de volta contra a vontade do professor.
    if (foiToqueDireto) {
      ultimaColuna = colunaDoInput;
      return;
    }

    // Se é a primeira vez ou o campo já é da coluna esperada, não mexe —
    // só atualiza o rastreador.
    if (ultimaColuna === null || ultimaColuna === colunaDoInput) {
      ultimaColuna = colunaDoInput;
      return;
    }

    // Chegou aqui sem toque direto E mudando de coluna: foi o navegador que
    // pousou o foco sozinho na coluna errada (ex.: estava em "nota" e caiu
    // em "rec" do mesmo aluno). Redireciona pro próximo campo da coluna em
    // que o professor estava digitando.
    const listaCorreta = ultimaColuna === 'nota' ? listaNotas : listaRec;
    const idxAtualNaListaErrada = (colunaDoInput === 'nota' ? listaNotas : listaRec).indexOf(inp);
    const idxReferencia = idxAtualNaListaErrada >= 0 ? idxAtualNaListaErrada : 0;
    const prox = proximoValido(listaCorreta, idxReferencia);
    if (prox) {
      setTimeout(() => { prox.focus(); prox.select(); }, 0);
    }
  };

  const registrar = (lista, coluna) => {
    lista.forEach((inp) => {
      inp.dataset.col = coluna;
      if (inp.dataset.navFocusOk === '1') return; // já tem listener, não duplica
      inp.dataset.navFocusOk = '1';

      // Marca quando o próprio campo recebeu um toque/clique direto do
      // usuário, ANTES do focusin correspondente disparar — assim
      // conseguimos diferenciar clique manual de navegação automática do
      // navegador (que nunca gera pointerdown/mousedown no destino).
      inp.addEventListener('pointerdown', function() { inp.dataset.tocadoAgora = '1'; });
      inp.addEventListener('mousedown', function() { inp.dataset.tocadoAgora = '1'; });
      inp.addEventListener('touchstart', function() { inp.dataset.tocadoAgora = '1'; });

      inp.addEventListener('focusin', function() {
        tratarChegadaFoco(inp);
      });

      // Continua funcionando normalmente para quem tem teclado físico
      // (dispara keydown de verdade) — caminho direto, sem depender do
      // redirecionamento por focusin.
      inp.addEventListener('keydown', function(e) {
        const ehEnter = e.key === 'Enter' || e.keyCode === 13 || e.which === 13;
        if (!ehEnter) return;
        e.preventDefault();
        const idxAtual = lista.indexOf(inp);
        const prox = proximoValido(lista, idxAtual);
        if (prox) { prox.focus(); prox.select(); }
      });
    });
  };

  registrar(listaNotas, 'nota');
  registrar(listaRec, 'rec');
}

// ── LANÇAMENTO DE NOTAS POR ALUNO (modal individual) ──────────────────────────
let _mnaAlunoIdx = 0;
let _mnaAlunoLista = [];

async function abrirNotasAluno(alunoId) {
  if (!avaliacaoAtiva || !alunosTurma.length) return;

  // Construir lista de alunos visíveis no notas-screen
  const isRecup = avaliacaoAtiva.tipo === 'recuperacao';
  const somaTri = window._somaTri || {};
  const divisaoDaAval = divisaoPorValor(avaliacaoAtiva.trimestre);
  const maxTri = divisaoValor(divisaoDaAval);
  _mnaAlunoLista = alunosAtivos(isRecup
    ? _recListaVisivel(alunosTurma, window._mapNotas || {}, _alunosElegiveisRecuperacao(divisaoDaAval, somaTri), alunosRecuperacaoExtra)
    : [...alunosTurma]);

  _mnaAlunoIdx = _mnaAlunoLista.findIndex(a => String(a.id) === String(alunoId));
  if (_mnaAlunoIdx < 0) _mnaAlunoIdx = 0;

  // Popular dropdown
  const sel = document.getElementById('mna-select-aluno');
  sel.innerHTML = _mnaAlunoLista.map((a, i) =>
    `<option value="${i}" ${i === _mnaAlunoIdx ? 'selected' : ''}>${a.nome_completo}</option>`
  ).join('');

  await renderModalNotasAluno();
  document.getElementById('modal-notas-aluno').classList.add('open');
}

function irParaAlunoModal(idx) {
  _mnaAlunoIdx = parseInt(idx, 10);
  renderModalNotasAluno();
}

function navNotasAluno(dir) {
  const total = _mnaAlunoLista.length;
  if (!total) return;
  _mnaAlunoIdx = (_mnaAlunoIdx + dir + total) % total;
  document.getElementById('mna-select-aluno').value = _mnaAlunoIdx;
  renderModalNotasAluno();
}

async function renderModalNotasAluno() {
  const aluno = _mnaAlunoLista[_mnaAlunoIdx];
  if (!aluno || !avaliacaoAtiva) return;

  document.getElementById('mna-nome').textContent = aluno.nome_completo;
  document.getElementById('mna-posicao').textContent =
    `${_mnaAlunoIdx + 1} de ${_mnaAlunoLista.length}`;

  const el = document.getElementById('mna-lista');
  el.innerHTML = '<div style="text-align:center;padding:24px;color:var(--text-muted);font-size:13px;">Carregando...</div>';

  try {
    const tri = avaliacaoAtiva.trimestre;
    let avalisTri = avaliacoesTurma.filter(a =>
      a.trimestre === tri && a.tipo !== 'recuperacao' && !_isNotaFinal(a)
    );
    if (isFundamentalI() && avalDiscFiltro)
      avalisTri = avalisTri.filter(a => a.disciplina === avalDiscFiltro);

    // Buscar notas existentes para este aluno no trimestre
    const ids = avalisTri.map(a => a.id);
    let mapNotas = {};
    if (ids.length) {
      const notasSalvas = await api(
        `notas?avaliacao_id=in.(${ids.join(',')})&aluno_id=eq.${aluno.id}&select=*`
      ) || [];
      notasSalvas.forEach(n => { mapNotas[n.avaliacao_id] = n; });
    }

    if (!avalisTri.length) {
      el.innerHTML = '<div style="text-align:center;padding:24px;color:var(--text-muted);">Nenhuma avaliação neste trimestre.</div>';
      SalvarDirty.observar('notas-aluno', 'modal-notas-aluno', 'mna-btn-salvar', { ignorar: '#mna-select-aluno' });
      return;
    }

    el.innerHTML = avalisTri.map(aval => {
      const n = mapNotas[aval.id] || {};
      const valNota = (n.nota !== undefined && n.nota !== null) ? n.nota : '';
      const isAtiva = String(aval.id) === String(avaliacaoAtiva.id);
      return `
      <div style="padding:12px 14px;border-radius:10px;border:1.5px solid ${isAtiva ? '#12A437' : 'var(--border)'};background:${isAtiva ? '#E9F9EE' : '#fff'};margin-bottom:8px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <div>
            <div style="font-size:13px;font-weight:700;color:${isAtiva ? '#12A437' : 'var(--text)'};">${_nomeExibicaoAval(aval)}${isAtiva ? ' <span style="font-size:10px;background:#12A437;color:#fff;padding:2px 6px;border-radius:10px;vertical-align:middle;">atual</span>' : ''}</div>
            <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">${aval.pontos} pts · ${aval.tipo === 'normal' ? 'Normal' : divisaoNomeRecuperacao(divisaoPorValor(aval.trimestre))}</div>
          </div>
          <input id="mna-nota-${aval.id}" type="number" max="${aval.pontos}" step="0.5"
            value="${valNota}" placeholder="–"
            style="width:80px;padding:8px 10px;border:1.5px solid ${isAtiva ? '#12A437' : 'var(--border)'};border-radius:8px;font-family:'Sora',sans-serif;font-size:15px;font-weight:700;color:${isAtiva ? '#12A437' : 'var(--text)'};text-align:center;outline:none;"
            onfocus="this.style.borderColor='#12A437'"
            onblur="this.style.borderColor='${isAtiva ? '#12A437' : 'var(--border)'}'">
        </div>
      </div>`;
    }).join('');

    // Snapshot das notas deste aluno: salvar/avançar só com alteração.
    // O seletor de aluno é navegação, não dado.
    SalvarDirty.observar('notas-aluno', 'modal-notas-aluno', 'mna-btn-salvar', { ignorar: '#mna-select-aluno' });

    // Focar no campo da avaliação ativa
    setTimeout(() => {
      const inp = document.getElementById(`mna-nota-${avaliacaoAtiva.id}`);
      if (inp) { inp.focus(); inp.select(); }
    }, 80);

  } catch(e) {
    el.innerHTML = `<div style="color:#DC2626;text-align:center;padding:24px;">Erro ao carregar notas.</div>`;
    SalvarDirty.observar('notas-aluno', 'modal-notas-aluno', 'mna-btn-salvar', { ignorar: '#mna-select-aluno' });
  }
}

async function salvarNotasAluno(avancar = false) {
  const aluno = _mnaAlunoLista[_mnaAlunoIdx];
  if (!aluno || !avaliacaoAtiva) return;

  const btn = document.getElementById('mna-btn-salvar');
  if (btn) { btn.disabled = true; btn.textContent = 'Salvando...'; }

  try {
    const tri = avaliacaoAtiva.trimestre;
    let avalisTri = avaliacoesTurma.filter(a =>
      a.trimestre === tri && a.tipo !== 'recuperacao' && !_isNotaFinal(a)
    );
    if (isFundamentalI() && avalDiscFiltro)
      avalisTri = avalisTri.filter(a => a.disciplina === avalDiscFiltro);

    const saves = avalisTri.map(async (aval) => {
      const inp = document.getElementById(`mna-nota-${aval.id}`);
      if (!inp) return;
      const val = inp.value !== '' ? parseFloat(inp.value) : null;
      const row = {
        avaliacao_id: aval.id,
        aluno_id: aluno.id,
        nota: val,
        nao_realizado: false,
        ausente: false
      };
      await api('notas?on_conflict=avaliacao_id,aluno_id', {
        method: 'POST',
        headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify(row)
      });
      // Sincronizar input na tela principal se existir
      const mainInp = document.getElementById(`nota-${aluno.id}`);
      if (mainInp && String(aval.id) === String(avaliacaoAtiva.id)) {
        mainInp.value = val !== null ? val : '';
        // Já foi salvo por aqui: atualiza a base só deste campo na grade,
        // sem apagar outras alterações pendentes dela.
        SalvarDirty.atualizarCampo('notas', mainInp);
      }
    });

    await Promise.all(saves);

    // Recalcula o total interno e a nota final oficial da divisão.
    if (avaliacaoAtiva?.turma_disciplina_id) {
      await sincronizarTotalTrimestre(aluno.id, avaliacaoAtiva.turma_disciplina_id, tri);
      if (!_isNotaFinal(avaliacaoAtiva)) {
        await sincronizarNotasConfirmadasLote([aluno.id], avaliacaoAtiva.turma_disciplina_id, tri);
      }
    }

    mostrarToast(`✓ Notas de ${aluno.nome_completo.split(' ')[0]} salvas!`);

    if (avancar && _mnaAlunoIdx < _mnaAlunoLista.length - 1) {
      _mnaAlunoIdx++;
      document.getElementById('mna-select-aluno').value = _mnaAlunoIdx;
      await renderModalNotasAluno(); // novo aluno = novo snapshot
    } else {
      SalvarDirty.rearmar('notas-aluno'); // último aluno: o salvo vira a base
    }
  } catch(e) {
    if (typeof mostrarErro === 'function') mostrarErro('Erro ao salvar notas: ' + e.message);
    else mostrarToast('Erro ao salvar notas: ' + e.message);
  } finally {
    if (btn) { btn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg> Salvar e avançar'; SalvarDirty.aplicar('notas-aluno'); }
  }
}

async function incluirAlunoRecuperacao() {
  const sel = document.getElementById('sel-incluir-aluno');
  const id = sel?.value;
  if (!id) return;
  if (avaliacaoAtiva && await verificarBloqueio(avaliacaoAtiva.trimestre)) return;

  const aluno = alunosTurma.find(a => String(a.id) === String(id));
  const colunasOk = await _recColunasOk();

  if (colunasOk) {
    const reinclusao = _recExcluido(window._mapNotas?.[id]);
    const motivo = await _recPedirMotivo({
      titulo: reinclusao ? 'Reincluir na recuperação' : 'Incluir na recuperação',
      mensagem: `${aluno?.nome_completo || 'Aluno'}${reinclusao ? ' — a nota anteriormente registrada será recuperada.' : ''}`,
      botao: reinclusao ? 'Reincluir aluno' : 'Incluir aluno'
    });
    if (motivo === null) return;
    try {
      const linha = await _recGravarMotivo(id, 'Inclusão', motivo, false);
      window._mapNotas = { ...(window._mapNotas || {}), [id]: linha };
    } catch (e) {
      mostrarErro('Não foi possível registrar a inclusão: ' + (e.message || 'tente novamente.'));
      return;
    }
  } else {
    // Sem as colunas no banco: mantém o comportamento anterior (inclusão só nesta tela).
    mostrarToast('Colunas notas.motivos/excluido_rec ainda não existem no banco: a inclusão vale só nesta tela e não foi registrada.', 'erro');
  }

  const mapa = _recCapturarTela();
  if (window._mapNotas?.[id]) mapa[id] = { ...window._mapNotas[id], ...(mapa[id] || {}), excluido_rec: window._mapNotas[id].excluido_rec, motivos: window._mapNotas[id].motivos };
  alunosRecuperacaoExtra.add(id);
  _recRerender(mapa);
  if (colunasOk && avaliacaoAtiva?.turma_disciplina_id) {
    await sincronizarIntegracaoDivisao([id], avaliacaoAtiva.turma_disciplina_id, avaliacaoAtiva.trimestre);
  }
}

async function removerAlunoRecuperacao(alunoId) {
  if (!avaliacaoAtiva || avaliacaoAtiva.tipo !== 'recuperacao') return;
  if (await verificarBloqueio(avaliacaoAtiva.trimestre)) return;
  if (!(await _recColunasOk())) {
    mostrarErro('Não é possível remover da recuperação: as colunas notas.motivos e notas.excluido_rec ainda não existem no banco.');
    return;
  }
  const aluno = alunosTurma.find(a => String(a.id) === String(alunoId));
  const motivo = await _recPedirMotivo({
    titulo: 'Remover da recuperação',
    mensagem: `Remover ${aluno?.nome_completo || 'o aluno'} desta recuperação? A nota e o histórico são preservados, e o aluno poderá ser reincluído depois.`,
    botao: 'Remover da recuperação',
    perigo: true
  });
  if (motivo === null) return;
  try {
    const linha = await _recGravarMotivo(alunoId, 'Remoção', motivo, true);
    window._mapNotas = { ...(window._mapNotas || {}), [alunoId]: linha };
  } catch (e) {
    mostrarErro('Não foi possível remover da recuperação: ' + (e.message || 'tente novamente.'));
    return;
  }
  alunosRecuperacaoExtra.delete(alunoId);
  const mapa = _recCapturarTela();
  mapa[alunoId] = window._mapNotas[alunoId];
  _recRerender(mapa);
  if (avaliacaoAtiva?.turma_disciplina_id) {
    await sincronizarIntegracaoDivisao([alunoId], avaliacaoAtiva.turma_disciplina_id, avaliacaoAtiva.trimestre);
  }
  mostrarToast('Aluno removido da recuperação.');
}

function editarAvaliacaoAtiva() {
  if (avaliacaoAtiva) editarAvaliacao(avaliacaoAtiva.id);
}

async function salvarTodasNotas() {
  if (avaliacaoAtiva && await verificarBloqueio(avaliacaoAtiva.trimestre)) return;
  const btn = document.getElementById('btn-salvar-todas-notas');
  const btnOriginalHTML = btn.innerHTML;
  btn.disabled = true;
  btn.textContent = 'Salvando...';

  const resetBtn = () => {
    btn.innerHTML = btnOriginalHTML;
    SalvarDirty.aplicar('notas'); // reabilita só se ainda houver alteração
  };

  try {
    if (modoGrupoNotasAtivo && modoGrupoNotasAtivo.subAvals?.length) {
      for (const sub of modoGrupoNotasAtivo.subAvals) {
        const rowsSub = alunosAtivos(alunosTurma).map(a => ({
          avaliacao_id: sub.id,
          aluno_id: a.id,
          nota: document.getElementById(`gnota-${sub.id}-${a.id}`)?.value !== '' && document.getElementById(`gnota-${sub.id}-${a.id}`)?.value != null ? parseFloat(document.getElementById(`gnota-${sub.id}-${a.id}`)?.value) : null,
          recuperacao_paralela: null,
          nao_realizado: false,
          lancado_em: new Date().toISOString()
        }));
        if (rowsSub.length) await api('notas?on_conflict=avaliacao_id,aluno_id', {
          method : 'POST',
          headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
          body   : JSON.stringify(rowsSub)
        });
      }
      const chaveAval = turmaAtiva.id + '::avaliacoes';
      Object.keys(_cache).forEach(k => { if (k === chaveAval) delete _cache[k]; });

      // Recalcula o total interno e a nota final oficial de todos os alunos do grupo.
      if (avaliacaoAtiva?.turma_disciplina_id) {
        await sincronizarIntegracaoDivisao(
          alunosTurma.map(a => a.id),
          avaliacaoAtiva.turma_disciplina_id,
          avaliacaoAtiva.trimestre
        );
      }

      mostrarToast('Grupo salvo com sucesso!');
      SalvarDirty.rearmar('notas'); // o que está na grade agora é o salvo
      setTimeout(() => { resetBtn(); voltarAvaliacoes(); }, 900);
      return;
    }

    // pegar apenas alunos que têm campos na tela
    const rows = alunosAtivos(alunosTurma)
      .filter(a => document.getElementById(`nota-${a.id}`) !== null)
      .map(a => ({
        avaliacao_id: avaliacaoAtiva.id,
        aluno_id: a.id,
        nota: document.getElementById(`nr-${a.id}`)?.checked ? null : (document.getElementById(`nota-${a.id}`)?.value !== '' && document.getElementById(`nota-${a.id}`)?.value != null ? parseFloat(document.getElementById(`nota-${a.id}`)?.value) : null),
        recuperacao_paralela: document.getElementById(`rec-${a.id}`)?.value !== '' && document.getElementById(`rec-${a.id}`)?.value != null ? parseFloat(document.getElementById(`rec-${a.id}`)?.value) : null,
        nao_realizado: document.getElementById(`nr-${a.id}`)?.checked || false,
        lancado_em: new Date().toISOString()
      }));

    if (_isNotaFinal(avaliacaoAtiva)) {
      // Nota Final: salva em 'notas' E em 'notas_confirmadas'
      const somaTri = window._somaTri || {};
      const profDataLocal = JSON.parse(sessionStorage.getItem('prof_data') || '{}');

      const upserts = alunosAtivos(alunosTurma).map(a => {
        const recEl = document.getElementById(`rec-${a.id}`);
        const notaFinalVal = recEl && recEl.value !== '' ? parseFloat(recEl.value) : null;
        return {
          avaliacao_id         : avaliacaoAtiva.id,
          aluno_id             : a.id,
          nota                 : somaTri[a.id] ?? 0,
          recuperacao_paralela : notaFinalVal,
          nao_realizado        : false
        };
      });

      // Salvar em notas (para exibição na tela de lançamento)
      await api('notas?on_conflict=avaliacao_id,aluno_id', {
        method : 'POST',
        headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
        body   : JSON.stringify(upserts)
      });

      // Salvar em notas_confirmadas (fonte oficial da integração) — usa o
      // turma_disciplina_id REAL da avaliação (corrige turmas polivalentes).
      const tdNotaFinal = avaliacaoAtiva.turma_disciplina_id || turmaDisciplinaAtiva?.id || null;
      const divAval = _divisaoParaNotaFinal(avaliacaoAtiva.trimestre);
      const confirmadas = alunosTurma
        .map(a => {
          const recEl = document.getElementById(`rec-${a.id}`);
          const notaFinalVal = recEl && recEl.value !== '' ? parseFloat(recEl.value) : null;
          if (notaFinalVal === null) return null;
          return {
            turma_id            : turmaAtiva.id,
            turma_disciplina_id : tdNotaFinal,
            aluno_id            : a.id,
            professor_id        : profDataLocal.id,
            trimestre           : avaliacaoAtiva.trimestre,
            divisao_id          : divAval?.id || null,
            nota_final          : notaFinalVal,
            soma_original       : somaTri[a.id] ?? 0,
            justificativa       : 'Lançado via Nota Final',
            updated_at          : new Date().toISOString()
          };
        })
        .filter(Boolean);

      if (confirmadas.length) {
        await _gravarNotasConfirmadas(confirmadas);
        // Nota Final de divisão normal alterada (anterior em
        // recuperacao_paralela da grade carregada): exclui a recuperação
        // final registrada e avisa. Primeiro lançamento não exclui.
        if (tdNotaFinal && divAval && !divisaoEhRecuperacao(divAval)) {
          const alteradosNF = confirmadas
            .map(c => ({
              aluno_id: c.aluno_id,
              nota_anterior: (window._mapNotas || {})[c.aluno_id]?.recuperacao_paralela ?? null,
              nota_nova: c.nota_final,
            }))
            .filter(a => a.nota_anterior !== null &&
              Math.abs(Number(a.nota_anterior) - Number(a.nota_nova)) > 0.005);
          await _excluirRecuperacaoFinalAposAlteracao(alteradosNF, tdNotaFinal, divAval.id);
        }
      }

      // Mantém o total interno coerente com as notas lançadas (sem depender
      // do bloqueio do SIPRO).
      if (tdNotaFinal) {
        await sincronizarTotalTrimestreLote(alunosTurma.map(a => a.id), tdNotaFinal, avaliacaoAtiva.trimestre);
      }
    } else {
      if (rows.length) await api('notas?on_conflict=avaliacao_id,aluno_id', {
        method : 'POST',
        headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
        body   : JSON.stringify(rows)
      });

      // Recalcula o total interno e a nota final oficial de todos os alunos afetados.
      if (rows.length && avaliacaoAtiva?.turma_disciplina_id) {
        await sincronizarIntegracaoDivisao(
          rows.map(r => r.aluno_id),
          avaliacaoAtiva.turma_disciplina_id,
          avaliacaoAtiva.trimestre
        );
      }
    }

    // Invalida só o cache de avaliações (notas mudaram, mas aulas/alunos permanecem válidos)
    const chaveAval = turmaAtiva.id + '::avaliacoes';
    Object.keys(_cache).forEach(k => { if (k === chaveAval) delete _cache[k]; });
    mostrarToastNotas();
    SalvarDirty.rearmar('notas'); // grade salva = nova base, botão desabilita
    resetBtn();
  } catch (e) {
    console.error('Erro ao salvar notas:', e);
    if (typeof mostrarErro === 'function') mostrarErro('Erro ao salvar: ' + (e.message || 'Tente novamente.'));
    else mostrarToast('Erro ao salvar: ' + (e.message || 'Tente novamente.'));
    resetBtn();
  }
}

function toggleNaoRealizado(alunoId, origem) {
  const nrEl  = document.getElementById(`nr-${alunoId}`);
  const ausEl = document.getElementById(`aus-${alunoId}`);
  // Cada um é independente — mas ambos desabilitam a nota
  const desabilitar = nrEl?.checked || ausEl?.checked;
  const notaEl = document.getElementById(`nota-${alunoId}`);
  if (notaEl) {
    notaEl.disabled = desabilitar;
    if (desabilitar) notaEl.value = '';
  }
  atualizarTotal(alunoId);
}

function atualizarTotal(alunoId) {
  const somaTri = window._somaTri || {};
  const mapNotas = window._mapNotas || {};
  const isConfirmar = _isNotaFinal(avaliacaoAtiva);

  if (isConfirmar) {
    // Para nota final: mostra a nota que vai substituir a soma
    const notaFinalVal = parseFloat(document.getElementById(`rec-${alunoId}`)?.value);
    const somaAtual = (somaTri[alunoId] || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const el = document.getElementById(`total-${alunoId}`);
    if (!el) return;
    if (!isNaN(notaFinalVal)) {
      el.innerHTML = `Nota final aplicada: <strong style="color:#7C3AED;">${notaFinalVal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong> <span style="font-size:11px;color:#7C3AED;">(substitui a soma)</span>`;
    } else {
      el.innerHTML = `Nota somada: <strong>${somaAtual}</strong> — <span style="font-size:11px;color:var(--text-muted);">sem nota final definida</span>`;
    }
    return;
  }

  const isRecupAtual = avaliacaoAtiva?.tipo === 'recuperacao';
  const somaTurma = (somaTri[alunoId] || 0);
  const nota = parseFloat(document.getElementById(`nota-${alunoId}`)?.value) || 0;
  const rec  = parseFloat(document.getElementById(`rec-${alunoId}`)?.value)  || 0;
  const el   = document.getElementById(`total-${alunoId}`);
  if (!el) return;

  if (isRecupAtual) {
    const nrChecked  = document.getElementById(`nr-${alunoId}`)?.checked || false;
    const ausChecked = document.getElementById(`aus-${alunoId}`)?.checked || false;
    const notaRecup  = (nrChecked || ausChecked) ? 0 : nota;
    // Mesmo critério do relatório e da tela de notas: a recuperação (nota +
    // paralela) é aplicada pelo critério único sobre a soma das avaliações
    // normais; nunca é somada. O resultado exibido nunca fica abaixo de 0.
    const propria = {
      ...(mapNotas[alunoId] || {}),
      nota: document.getElementById(`nota-${alunoId}`)?.value !== '' ? nota : null,
      recuperacao_paralela: document.getElementById(`rec-${alunoId}`)?.value !== '' ? rec : null,
      nao_realizado: nrChecked || ausChecked, ausente: false
    };
    const novaTotal = Math.max(0, _resultadoComRecuperacao(somaTurma, [propria, ...((window._recOutras || {})[alunoId] || [])]));
    const breakdown = (notaRecup > 0 || rec > 0) ? ` <span style="font-size:11px;color:#166534;">(base ${somaTurma.toFixed(1)} · rec. ${(notaRecup+rec).toFixed(1)})</span>` : '';
    el.innerHTML = `Nota final: <strong>${novaTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>${breakdown}`;
  } else {
    // Remove da soma a contribuição já salva desta avaliação (nota + paralela,
    // pela regra única) para não contá-la duas vezes ao editar.
    const totalSemAtual = somaTurma - _notaContribuicao(mapNotas[alunoId]);
    // valores negativos em nota/rec subtraem do total, mas o resultado exibido nunca fica abaixo de 0
    // Mesma composição da tela: base com as notas digitadas + recuperação da divisão.
    const totalComNova = Math.max(0, _resultadoComRecuperacao(totalSemAtual + nota + rec, (window._recOutras || {})[alunoId] || []));
    el.innerHTML = `Notas do Aluno: <strong>${totalComNova.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>`;
  }
}

function aplicarNotaPadrao() {
  const notaPadrao = parseFloat(document.getElementById('nota-padrao').value);
  if (!notaPadrao && notaPadrao !== 0) {
    mostrarAtencao('Digite uma nota válida.');
    return;
  }

  // Aplicar a nota padrão a todos os alunos
  alunosTurma.forEach(aluno => {
    const inputNota = document.getElementById(`nota-${aluno.id}`);
    if (inputNota && !inputNota.disabled) {
      inputNota.value = notaPadrao;
      // Dispara o evento oninput para atualizar o total
      const event = new Event('input', { bubbles: true });
      inputNota.dispatchEvent(event);
    }
  });
  
  // Limpar campo de nota padrão após aplicar
  document.getElementById('nota-padrao').value = '';
}

async function salvarNotas() {
  const rows = alunosTurma.map(a => ({
    avaliacao_id: avaliacaoAtiva.id,
    aluno_id: a.id,
    nota: document.getElementById(`nota-${a.id}`).value !== '' ? parseFloat(document.getElementById(`nota-${a.id}`).value) : null,
    recuperacao_paralela: document.getElementById(`rec-${a.id}`).value !== '' ? parseFloat(document.getElementById(`rec-${a.id}`).value) : null,
    nao_realizado: (document.getElementById(`nr-${a.id}`)?.checked || document.getElementById(`aus-${a.id}`)?.checked || false),
    lancado_em: new Date().toISOString()
  }));
  await api('notas?on_conflict=avaliacao_id,aluno_id', {
    method : 'POST',
    headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
    body   : JSON.stringify(rows)
  });

  // Recalcula e envia o total do trimestre de todos os alunos afetados
  if (avaliacaoAtiva?.turma_disciplina_id) {
    await sincronizarTotalTrimestreLote(
      rows.map(r => r.aluno_id),
      avaliacaoAtiva.turma_disciplina_id,
      avaliacaoAtiva.trimestre
    );
  }

  // Nota de divisão normal alterada: exclui a recuperação final
  // registrada e avisa (salvar a própria recuperação final, abaixo, não).
  const divisaoSalvar = divisaoPorValor(avaliacaoAtiva.trimestre);
  if (avaliacaoAtiva?.turma_disciplina_id && divisaoSalvar && !divisaoEhRecuperacao(divisaoSalvar)) {
    const alteradosSalvar = rows
      .map(r => ({
        aluno_id: r.aluno_id,
        nota_anterior: (window._mapNotas || {})[r.aluno_id]?.nota ?? null,
        nota_nova: r.nota,
      }))
      .filter(a => a.nota_anterior !== null &&
        (a.nota_nova === null || Math.abs(Number(a.nota_anterior) - Number(a.nota_nova)) > 0.005));
    await _excluirRecuperacaoFinalAposAlteracao(
      alteradosSalvar, avaliacaoAtiva.turma_disciplina_id, divisaoSalvar.id);
  }

  // Recuperação final: registra em recuperacoes + consolida oficial.
  if (avaliacaoAtiva.tipo === 'recuperacao' && divisaoEhRecuperacao(divisaoSalvar) && typeof registrarRecuperacaoFinal === 'function') {
    try {
      const mediaAnual = mediaMinimaAnualTurmaAtiva();
      const tdRows = avaliacaoAtiva.turma_disciplina_id
        ? await api(`turma_disciplinas?id=eq.${avaliacaoAtiva.turma_disciplina_id}&select=disciplina_id,professor_id`) || [] : [];
      const periodo = turmaAtiva?.periodo_letivo_id
        ? await api(`periodos_letivos?id=eq.${turmaAtiva.periodo_letivo_id}&select=ano_administrativo`) || [] : [];
      const anoLetivo = periodo[0]?.ano_administrativo ?? turmaAtiva?.ano ?? null;
      const somaAnual = window._somaTri || {};
      const falhasRecFinal = [];
      for (const row of rows) {
        if (row.nota == null || row.nao_realizado) continue;
        const linha = (window._mapNotas || {})[row.aluno_id] || {};
        if (_recExcluido(linha)) continue;
        const manual = _recTemInclusaoManual(linha) || !elegivelRecuperacaoFinal(somaAnual[row.aluno_id], mediaAnual);
        const justificativa = manual
          ? (String(linha.motivos || '').split('\n').filter(l => /Inclusão:/.test(l)).pop() || '').replace(/^\[[^\]]*\] Inclusão:\s*/, '')
          : null;
        try {
          await registrarRecuperacaoFinal({
            aluno_id: row.aluno_id, turma_id: turmaAtiva?.id || null,
            turma_disciplina_id: avaliacaoAtiva.turma_disciplina_id || null,
            disciplina_id: tdRows[0]?.disciplina_id || null,
            escola_id: turmaAtiva?.escola_id || null, ano_letivo: anoLetivo,
            nota_original: somaAnual[row.aluno_id] ?? null,
            nota_recuperacao: row.nota, media_minima_anual: mediaAnual,
            origem: manual ? 'manual' : 'automatica', justificativa,
            responsavel_id: (typeof session !== 'undefined' ? session?.id : null) || null,
            avaliacao_origem_id: avaliacaoAtiva.id,
            divisao_final_id: divisaoSalvar.id, trimestre_final: avaliacaoAtiva.trimestre,
          });
        } catch (e) {
          // Falha num aluno não para os seguintes; lista quem falhou.
          const aluno = alunosTurma.find(a => String(a.id) === String(row.aluno_id));
          falhasRecFinal.push(`${aluno?.nome_completo || aluno?.nome || row.aluno_id}: ${e.message || e}`);
        }
      }
      if (falhasRecFinal.length) {
        mostrarToast(`Recuperação final não registrada para ${falhasRecFinal.length} aluno(s): ${falhasRecFinal.join(' | ')}`, 'erro');
      }
    } catch (e) {
      mostrarToast(e.message || 'Erro ao registrar recuperação final.', 'erro');
    }
  }

  voltarAvaliacoes();
  await carregarAvaliacoes();
}

function voltarAvaliacoes() {
  modoGrupoNotasAtivo = null;
  document.getElementById('notas-screen').style.display = 'none';
  document.getElementById('pagina-avaliacoes').style.display = 'block';
  const notaPadraoWrap = document.getElementById('nota-padrao-wrap');
  if (notaPadraoWrap) notaPadraoWrap.style.display = 'flex';
  atualizarCabecalho({ info: 'Avaliações', titulo: turmaAtiva?.nome || '', detalhe: 'Voltar à turma', voltarFn: 'voltarTurma', cor: '#12A437' });
  atualizarHeaderMobile('Avaliações', turmaAtiva?.nome || '', true, true);
  // Só busca do banco se cache inválido; senão renderiza o que já está em memória
  const hit = cacheLer(turmaAtiva.id, 'avaliacoes', 30000);
  if (hit !== null) {
    renderAvaliacoes(avaliacoesTurma, {}, alunosTurma.length);
  } else {
    carregarAvaliacoes();
  }
}

let _layoutAvaliacoes = 'lista'; // 'lista' | 'grade'

function setLayoutAvaliacoes(modo) {
  _layoutAvaliacoes = modo;
  const btnLista = document.getElementById('btn-layout-lista-aval');
  const btnGrade = document.getElementById('btn-layout-grade-aval');
  if (btnLista) {
    btnLista.style.background = modo === 'lista' ? 'var(--purple)' : 'none';
    btnLista.style.color = modo === 'lista' ? '#fff' : 'var(--text-muted)';
  }
  if (btnGrade) {
    btnGrade.style.background = modo === 'grade' ? 'var(--purple)' : 'none';
    btnGrade.style.color = modo === 'grade' ? '#fff' : 'var(--text-muted)';
  }
  const el = document.getElementById('avaliacoes-list');
  if (!el) return;
  if (modo === 'grade') {
    el.querySelectorAll('[class^="aval-card"], .aval-card').forEach(card => {
      const parent = card.parentElement;
      if (parent && !parent.dataset.gradeAvalAplicada) {
        parent.style.display = 'grid';
        parent.style.gridTemplateColumns = 'repeat(auto-fill, minmax(230px, 1fr))';
        parent.style.gap = '12px';
        parent.dataset.gradeAvalAplicada = '1';
      }
    });
  } else {
    el.querySelectorAll('[data-grade-aval-aplicada]').forEach(p => {
      p.style.display = '';
      p.style.gridTemplateColumns = '';
      p.style.gap = '';
      delete p.dataset.gradeAvalAplicada;
    });
  }
}

// Re-aplicar layout grade após renderAvaliacoes
const _renderAvaliaCoes_orig = renderAvaliacoes;
renderAvaliacoes = function(lista, contPorAval, totalAlunos) {
  _renderAvaliaCoes_orig(lista, contPorAval, totalAlunos);
  if (_layoutAvaliacoes === 'grade') setLayoutAvaliacoes('grade');
};

// ═══════════════════════════════════════════════════════
// HEATMAP NO RELATÓRIO GERAL
