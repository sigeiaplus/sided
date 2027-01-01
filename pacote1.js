// SIDEGE 32 itens (2027-01-01): padronização, navegação, aulas,
// avaliações, relatórios, ocorrências, ficha, versão e tela inicial.
// Sem dado inventado; resultados externos só da fonte real filtrada.
(function () {
  'use strict';
  var VERSAO = 'v0.0';
  window.SIDEGE_VERSAO = VERSAO;
  var paginaAtual = 'inicio';
  var moduloPendente = null;

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(msg, tipo) {
    if (typeof mostrarToast === 'function') mostrarToast(msg, tipo || 'sucesso');
  }

  // 1, 6 e 30: fonte, campos, seletores, seleção múltipla, azul e cards.
  var style = document.createElement('style');
  style.id = 'pacote1-sidege-style';
  style.textContent = [
    ':root{--purple:#0C326F;--purple-dark:#0C326F;--purple-light:#EAF1FF;--blue:#0C326F;--accent:#2563EB}',
    'body,input,select,textarea,button{font-family:Sora,sans-serif!important}',
    'input:not([type=checkbox]):not([type=radio]),select,textarea{border:1.5px solid #BFDBFE!important;border-radius:10px!important;background:#fff;color:#172554;min-height:42px;box-sizing:border-box;max-width:100%}',
    'input:focus,select:focus,textarea:focus{outline:2px solid #93C5FD!important;outline-offset:1px;border-color:#2563EB!important}',
    'select[multiple]{min-height:112px;padding:8px}',
    'input[type=checkbox],input[type=radio]{width:20px;height:20px;accent-color:#0C326F;flex-shrink:0}',
    '.turma-card,.aval-card,.atalho-card,.filtros-card,.modal{border:1.5px solid #BFDBFE!important;border-radius:14px!important;box-shadow:0 2px 10px rgba(12,50,111,.07)!important;background:#fff}',
    '.btn-new,.btn-save{background:#0C326F!important;color:#fff!important;border-radius:10px!important}',
    '.stb{border-radius:10px!important;color:#0C326F!important}',
    '.stb-icon{background:#EAF1FF!important}',
    '.icone-circulo{background:#EAF1FF!important;color:#0C326F!important}',
    '#cabecalho-principal,.sidebar-logo{background:#0C326F!important}',
    '.pacote1-card{background:#fff;border:1.5px solid #BFDBFE;border-radius:14px;padding:16px;box-shadow:0 2px 10px rgba(12,50,111,.07);min-width:0}',
    '.pacote1-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}',
    '.pacote1-btn{border:1.5px solid #BFDBFE;background:#EAF1FF;color:#0C326F;border-radius:10px;padding:11px 14px;font-weight:700;cursor:pointer;min-height:44px}',
    '.pacote1-btn:hover{background:#DBEAFE}',
    '.pacote1-modal{position:fixed;inset:0;background:rgba(12,50,111,.45);z-index:100000;display:none;align-items:center;justify-content:center;padding:16px;box-sizing:border-box}',
    '.pacote1-modal.open{display:flex}',
    '.pacote1-modal-box{background:#fff;border-radius:16px;max-width:560px;width:100%;max-height:88vh;overflow:auto;padding:20px;box-sizing:border-box}',
    '@media(max-width:640px){.pacote1-grid{grid-template-columns:1fr}.pacote1-modal-box{padding:16px}}'
  ].join('\n');
  document.head.appendChild(style);

  function modal(id, html) {
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.className = 'pacote1-modal';
      document.body.appendChild(el);
    }
    el.innerHTML = '<div class="pacote1-modal-box" role="dialog" aria-modal="true">' + html + '</div>';
    el.classList.add('open');
    return el;
  }
  function fecharModalPacote(id) {
    var el = document.getElementById(id);
    if (el) el.classList.remove('open');
  }
  window.fecharModalPacote = fecharModalPacote;

  // 8: Atenção -> Processando -> Sucesso/Erro nos salvamentos principais.
  function confirmarSalvar(titulo, executar) {
    return new Promise(function (resolve) {
      var el = modal('pacote1-confirmar',
        '<h3 style="margin:0 0 10px;color:#0C326F">Atenção</h3>' +
        '<p style="font-size:14px;line-height:1.5">Confirmar: ' + esc(titulo) + '?</p>' +
        '<div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap">' +
        '<button class="pacote1-btn" id="pacote1-cancelar">Cancelar</button>' +
        '<button class="pacote1-btn" id="pacote1-confirmar-btn" style="background:#0C326F;color:#fff">Confirmar</button></div>');
      el.querySelector('#pacote1-cancelar').onclick = function () { fecharModalPacote('pacote1-confirmar'); resolve(false); };
      el.querySelector('#pacote1-confirmar-btn').onclick = async function () {
        fecharModalPacote('pacote1-confirmar');
        toast('Processando...', 'processando');
        try {
          var r = await executar();
          toast('Salvo com sucesso!', 'sucesso');
          resolve(r);
        } catch (e) {
          toast('Erro ao salvar. Tente novamente.', 'erro');
          resolve(false);
        }
      };
    });
  }
  ['salvarChamada', 'salvarAvaliacao', 'salvarNotas', 'salvarTodasNotas', 'salvarNovaAulaCal', 'salvarEdicaoAulaCal'].forEach(function (nome) {
    var original = window[nome];
    if (typeof original !== 'function' || original._pacote1) return;
    var wrapped = function () {
      var args = arguments, self = this;
      return confirmarSalvar('salvar as alterações', function () { return original.apply(self, args); });
    };
    wrapped._pacote1 = true;
    window[nome] = wrapped;
  });

  // 3 e 31: remover da interface abono/justificativa e criação de habilidade.
  function limparInterface() {
    document.querySelectorAll('#btn-justificar-falta,[id^="btn-just-"],#modal-justificar-falta').forEach(function (el) {
      el.style.display = 'none';
    });
    document.querySelectorAll('button').forEach(function (btn) {
      var texto = (btn.textContent || '').trim();
      if (/^(Nova habilidade|Editar habilidade|Excluir habilidade)$/i.test(texto)) btn.style.display = 'none';
      if (texto === 'Relatório geral') btn.childNodes.forEach(function (n) {
        if (n.nodeType === 3 && n.textContent.includes('Relatório geral')) n.textContent = n.textContent.replace('Relatório geral', 'Visão Geral');
      });
    });
  }
  ['abrirJustificarFalta', 'salvarJustificativaFalta', 'abrirModalHabilidadePlanejamento', 'salvarHabilidadePlanejamento'].forEach(function (nome) {
    window[nome] = function () {
      toast(nome.includes('Habilidade')
        ? 'A criação de habilidades fica com a secretaria. Aqui você consulta e insere.'
        : 'Abono e justificativa de falta foram removidos.', 'atencao');
      return false;
    };
  });

  // 5 e 23: Visão Geral e Relatórios nas barras laterais.
  function adicionarBotoesSidebar() {
    [['sidebar-turma-menu', false], ['mob-turma-menu', true]].forEach(function (par) {
      var menu = document.getElementById(par[0]);
      if (!menu || menu.querySelector('[data-pacote1-relatorios]')) return;
      var visao = document.createElement('button');
      visao.className = 'stb';
      visao.dataset.pacote1Visao = '1';
      visao.textContent = 'Visão Geral';
      visao.onclick = function () { if (par[1] && typeof fecharSidebar === 'function') fecharSidebar(); abrirPaginaPacote('relatorio-geral'); };
      var rel = document.createElement('button');
      rel.className = 'stb';
      rel.dataset.pacote1Relatorios = '1';
      rel.textContent = 'Relatórios';
      rel.onclick = function () { if (par[1] && typeof fecharSidebar === 'function') fecharSidebar(); abrirRelatoriosPacote(); };
      var inicio = document.createElement('button');
      inicio.className = 'stb';
      inicio.dataset.pacote1Inicio = '1';
      inicio.textContent = 'Início da turma';
      inicio.onclick = function () { if (par[1] && typeof fecharSidebar === 'function') fecharSidebar(); abrirInicioTurma(); };
      menu.prepend(rel); menu.prepend(visao); menu.prepend(inicio);
    });
  }
  function abrirRelatoriosPacote() {
    modal('pacote1-relatorios',
      '<h3 style="margin:0 0 12px;color:#0C326F">Relatórios</h3>' +
      '<div style="display:grid;gap:10px">' +
      '<button class="pacote1-btn" onclick="fecharModalPacote(\'pacote1-relatorios\');abrirPaginaPacote(\'relatorio-geral\')">Visão Geral</button>' +
       '<button class="pacote1-btn" onclick="fecharModalPacote(\'pacote1-relatorios\');abrirRelatorioDisciplinasPacote()">Relatório por disciplina e geral</button>' +
      '<button class="pacote1-btn" onclick="fecharModalPacote(\'pacote1-relatorios\');abrirPaginaPacote(\'ocorrencias\')">Ocorrências</button>' +
      '<button class="pacote1-btn" onclick="fecharModalPacote(\'pacote1-relatorios\');abrirInicioTurma()">Início da turma</button>' +
      '<button class="pacote1-btn" onclick="fecharModalPacote(\'pacote1-relatorios\')">Fechar</button></div>');
  }
  window.abrirRelatoriosPacote = abrirRelatoriosPacote;

  // 7: versão no rodapé lateral e card de atualização.
  function adicionarVersao() {
    ['col-sidebar', 'sidebar'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el || el.querySelector('[data-pacote1-versao]')) return;
      var rodape = document.createElement('div');
      rodape.dataset.pacote1Versao = '1';
      rodape.textContent = 'Versão ' + VERSAO;
      rodape.style.cssText = 'font-size:11px;font-weight:700;color:#0C326F;text-align:center;padding:10px 4px;margin-top:auto';
      el.appendChild(rodape);
    });
  }
  async function verificarAtualizacao() {
    try {
      var r = await fetch('/versao.json?ts=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      var dados = await r.json();
      var nova = dados.versao || dados.version;
      if (!nova || nova === VERSAO) return;
      var adiadoAte = Number(localStorage.getItem('sidege_update_adiado_' + nova) || 0);
      if (Date.now() < adiadoAte) return;
      var el = modal('pacote1-atualizacao',
        '<h3 style="margin:0 0 10px;color:#0C326F">Nova versão disponível</h3>' +
        '<p style="font-size:14px">Versão ' + esc(nova) + ' do SIDEGE.</p>' +
        '<div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap">' +
        '<button class="pacote1-btn" id="pacote1-mais-tarde">Mais tarde</button>' +
        '<button class="pacote1-btn" id="pacote1-atualizar" style="background:#0C326F;color:#fff">Atualizar</button></div>');
      el.querySelector('#pacote1-mais-tarde').onclick = function () {
        localStorage.setItem('sidege_update_adiado_' + nova, String(Date.now() + 6 * 60 * 60 * 1000));
        fecharModalPacote('pacote1-atualizacao');
      };
      el.querySelector('#pacote1-atualizar').onclick = function () {
        var sujo = document.querySelector('button[id^="btn-salvar"]:not([disabled])');
        if (sujo && !confirm('Há alteração não salva. Atualizar mesmo assim?')) return;
        location.reload();
      };
    } catch (_) {}
  }

  // 20 e 21: escolher módulo ao clicar na turma e trocar de turma no cabeçalho.
  var modulos = [
    ['inicio', 'Início da turma'], ['relatorio-geral', 'Visão Geral'],
    ['aulas', 'Aulas'], ['avaliacoes', 'Avaliações'], ['chamada', 'Chamada'],
    ['planejamento', 'Planejamento'], ['ocorrencias', 'Ocorrências'], ['relatorios', 'Relatórios'], ['mapeamento-sala', 'Mapeamento de sala'],
    ['calendario-escolar', 'Calendário escolar']
  ];
  function escolherModulo(callback) {
    var el = modal('pacote1-modulo',
      '<h3 style="margin:0 0 12px;color:#0C326F">Abrir qual módulo?</h3>' +
      '<div class="pacote1-grid">' + modulos.map(function (m) {
        return '<button class="pacote1-btn" data-modulo="' + m[0] + '">' + m[1] + '</button>';
      }).join('') + '</div>' +
      '<div style="text-align:right;margin-top:12px"><button class="pacote1-btn" id="pacote1-modulo-cancelar">Cancelar</button></div>');
    el.querySelectorAll('[data-modulo]').forEach(function (btn) {
      btn.onclick = function () { fecharModalPacote('pacote1-modulo'); callback(btn.dataset.modulo); };
    });
    el.querySelector('#pacote1-modulo-cancelar').onclick = function () { fecharModalPacote('pacote1-modulo'); };
  }
  var abrirTurmaDisciplinaOriginal = window.abrirTurmaDisciplina;
  if (typeof abrirTurmaDisciplinaOriginal === 'function') {
    window.abrirTurmaDisciplina = function (tdId) {
      escolherModulo(async function (modulo) {
        moduloPendente = modulo;
        var td = (window.todasTurmaDisciplinas || []).find(function (x) { return String(x.id) === String(tdId); });
        if (td && typeof abrirTurmaViaDisciplina === 'function') await abrirTurmaViaDisciplina(td, modulo);
        else await abrirTurmaDisciplinaOriginal(tdId);
        await depoisAbrirTurma(modulo);
      });
    };
  }
  var abrirTurmaOriginal = window.abrirTurma;
  if (typeof abrirTurmaOriginal === 'function') {
    window.abrirTurma = function (id) {
      escolherModulo(async function (modulo) {
        moduloPendente = modulo;
        await abrirTurmaOriginal(id);
        await depoisAbrirTurma(modulo);
      });
    };
  }
  async function depoisAbrirTurma(modulo) {
    paginaAtual = modulo || 'inicio';
    if (modulo === 'inicio') await abrirInicioTurma();
    else if (modulo && modulo !== 'relatorio-geral') await abrirPaginaPacote(modulo);
    limparInterface(); adicionarBotaoTroca();
  }
  var abrirPaginaOriginal = window.abrirPagina;
  async function abrirPaginaPacote(pagina, opts) {
    paginaAtual = pagina;
    var inicio = document.getElementById('pagina-inicio-turma');
    if (inicio) inicio.style.display = 'none';
    if (pagina === 'relatorios') { await abrirRelatorioDisciplinasPacote(); return; }
    if (typeof abrirPaginaOriginal === 'function') await abrirPaginaOriginal(pagina, opts || {});
    if (pagina === 'ocorrencias' && typeof iniciarOcorrencias === 'function') await iniciarOcorrencias();
    if (pagina === 'avaliacoes') garantirComponenteAvaliacoes(true);
    if (pagina === 'aulas') { garantirFiltroDisciplinaAulas(); garantirTipoAula(); }
    limparInterface(); adicionarBotaoTroca();
  }
  window.abrirPaginaPacote = abrirPaginaPacote;
  if (typeof abrirPaginaOriginal === 'function') window.abrirPagina = abrirPaginaPacote;

  function adicionarBotaoTroca() {
    var nome = document.getElementById('escola-bar-nome');
    if (!nome || document.getElementById('pacote1-trocar-turma')) return;
    var btn = document.createElement('button');
    btn.id = 'pacote1-trocar-turma';
    btn.type = 'button';
    btn.textContent = 'Trocar turma';
    btn.className = 'pacote1-btn';
    btn.style.cssText = 'margin-left:10px;padding:6px 10px;min-height:36px;font-size:12px';
    btn.onclick = abrirTrocaTurma;
    nome.after(btn);
  }
  function abrirTrocaTurma() {
    var lista = window.todasTurmaDisciplinas || [];
    var el = modal('pacote1-trocar',
      '<h3 style="margin:0 0 12px;color:#0C326F">Trocar de turma</h3>' +
      '<div style="display:grid;gap:10px">' + (lista.length ? lista.map(function (td) {
        var t = td.turmas || {};
        return '<button class="pacote1-btn" data-td="' + esc(td.id) + '">' +
          esc(t.nome_simples || t.codigo || t.nome || 'Turma') + ' · ' + esc(td.disciplinas && td.disciplinas.nome || '') + '</button>';
      }).join('') : '<p>Nenhuma turma encontrada.</p>') + '</div>' +
      '<div style="text-align:right;margin-top:12px"><button class="pacote1-btn" id="pacote1-trocar-cancelar">Cancelar</button></div>');
    el.querySelectorAll('[data-td]').forEach(function (btn) {
      btn.onclick = async function () {
        fecharModalPacote('pacote1-trocar');
        var td = lista.find(function (x) { return String(x.id) === String(btn.dataset.td); });
        if (!td) return;
        await abrirTurmaViaDisciplina(td, paginaAtual);
        await depoisAbrirTurma(paginaAtual);
      };
    });
    el.querySelector('#pacote1-trocar-cancelar').onclick = function () { fecharModalPacote('pacote1-trocar'); };
  }
  window.abrirTrocaTurma = abrirTrocaTurma;

  // 26: tela inicial da turma com dados já carregados.
  function garantirPaginaInicio() {
    var el = document.getElementById('pagina-inicio-turma');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'pagina-inicio-turma';
    el.style.display = 'none';
    var col = document.getElementById('col-main');
    if (col) col.appendChild(el);
    return el;
  }
  async function abrirInicioTurma() {
    paginaAtual = 'inicio';
    if (typeof esconderTudo === 'function') esconderTudo();
    var el = garantirPaginaInicio();
    el.style.display = 'block';
    var turma = window.turmaAtiva || {};
    var divisao = typeof divisaoPadraoValor === 'function' ? divisaoPadraoValor() : null;
    var rotuloDivisao = typeof divisaoRotuloValor === 'function' ? divisaoRotuloValor(divisao) : '—';
    var aulas = window.aulasTurma || [];
    var aulasPendentes = aulas.filter(function (a) { return a.status !== 'lecionada'; }).length;
    var avals = window.avaliacoesTurma || [];
    var cont = window._contPorAval || {};
    var totalAlunos = (window.alunosTurma || []).length;
    var avalPendentes = avals.filter(function (a) { return (cont[a.id] || 0) < totalAlunos; }).length;
    var recPendentes = avals.filter(function (a) {
      return a.tipo === 'recuperacao' && (cont[a.id] || 0) < totalAlunos;
    }).length;
    var divisoes = typeof divisoesTurmaAtiva === 'function' ? divisoesTurmaAtiva() : [];
    var barras = divisoes.map(function (d) {
      var daDivisao = avals.filter(function (a) { return String(a.trimestre) === String(d.ordem); });
      var preenchidas = daDivisao.reduce(function (s, a) { return s + Math.min(cont[a.id] || 0, totalAlunos); }, 0);
      var total = daDivisao.length * totalAlunos;
      var pct = total ? Math.round(preenchidas / total * 100) : 0;
      var nome = typeof divisaoRotulo === 'function' ? divisaoRotulo(d) : String(d.ordem || '');
      return '<div style="margin:10px 0"><div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700"><span>' +
        esc(nome) + '</span><span>' + pct + '%</span></div>' +
        '<div style="height:12px;background:#DBEAFE;border-radius:99px;overflow:hidden"><div style="height:100%;width:' + pct + '%;background:#0C326F"></div></div></div>';
    }).join('') || '<p style="font-size:13px">Sem divisões cadastradas.</p>';
    el.innerHTML =
      '<h2 style="color:#0C326F;margin:0 0 4px">Início da turma</h2>' +
      '<p style="margin:0 0 16px;color:#475569">' + esc(turma.nome || '') + ' · Divisão atual: <strong>' + esc(rotuloDivisao || '—') + '</strong></p>' +
      '<div class="pacote1-grid">' +
      '<section class="pacote1-card"><h3>Pendências</h3><p>Aulas pendentes: <strong>' + aulasPendentes + '</strong></p>' +
      '<p>Avaliações pendentes: <strong>' + avalPendentes + '</strong></p>' +
      '<p>Recuperação pendente: <strong>' + recPendentes + '</strong></p></section>' +
      '<section class="pacote1-card"><h3>Desenvolvimento geral</h3>' + barras + '</section>' +
       '<section class="pacote1-card" id="pacote1-sigeia-avaliacoes"><h3>SIGEIA Avaliações</h3>' +
      '<p style="font-size:13px;line-height:1.5">Carregando resultados...</p></section>' +
      '</div>';
    if (typeof atualizarCabecalho === 'function') {
      atualizarCabecalho({ info: 'Início da turma', titulo: turma.nome || '', detalhe: 'Voltar às turmas', voltarFn: 'voltarDashboard', cor: '#0C326F' });
    }
    limparInterface(); adicionarBotaoTroca();
    carregarResultadosSigeiaAvaliacoes();
  }
  window.abrirInicioTurma = abrirInicioTurma;

  // 4: dados básicos reais na ficha, sem preencher vazio.
  function valorAluno(aluno, chaves) {
    for (var i = 0; i < chaves.length; i++) {
      var v = aluno && aluno[chaves[i]];
      if (v !== null && v !== undefined && String(v).trim()) return String(v).trim();
    }
    return '';
  }
  function formatarData(v) {
    var m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[3] + '/' + m[2] + '/' + m[1] : v;
  }
  var abrirFichaOriginal = window.abrirFichaAluno;
  if (typeof abrirFichaOriginal === 'function') {
    window.abrirFichaAluno = async function (alunoId) {
      var r = await abrirFichaOriginal(alunoId);
      var aluno = (window.alunosTurma || []).find(function (a) { return String(a.id) === String(alunoId); }) || {};
      var modalFicha = document.getElementById('modal-ficha-aluno');
      if (!modalFicha) return r;
      var box = document.getElementById('pacote1-ficha-dados');
      if (!box) {
        box = document.createElement('section');
        box.id = 'pacote1-ficha-dados';
        box.className = 'pacote1-card';
        box.style.margin = '16px';
        var painel = document.getElementById('ficha-painel-notas');
        if (painel) painel.before(box); else modalFicha.appendChild(box);
      }
      var endereco = [
        valorAluno(aluno, ['endereco', 'logradouro', 'rua']),
        valorAluno(aluno, ['numero_endereco', 'numero']),
        valorAluno(aluno, ['bairro']),
        valorAluno(aluno, ['cidade', 'municipio']),
        valorAluno(aluno, ['uf', 'estado']),
        valorAluno(aluno, ['cep'])
      ].filter(Boolean).join(', ');
      var linhas = [
        ['Nome completo', valorAluno(aluno, ['nome_completo', 'nome'])],
        ['Filiação 1', valorAluno(aluno, ['filiacao_1', 'filiacao1', 'nome_mae', 'mae'])],
        ['Filiação 2', valorAluno(aluno, ['filiacao_2', 'filiacao2', 'nome_pai', 'pai'])],
        ['Data de nascimento', formatarData(valorAluno(aluno, ['data_nascimento', 'nascimento']))],
        ['Endereço', endereco]
      ];
      box.innerHTML = '<h3 style="margin:0 0 10px;color:#0C326F">Dados básicos</h3>' + linhas.map(function (l) {
        return '<p style="margin:6px 0;font-size:13px"><strong>' + l[0] + ':</strong> ' + esc(l[1] || 'Não informado') + '</p>';
      }).join('');
      return r;
    };
  }

  // 25: seletor abre direto; clique no card confirma sem depender da Visão Geral.
  var selecionarOriginal = window.selecionarAlunoCard;
  if (typeof selecionarOriginal === 'function') {
    window.selecionarAlunoCard = function (alunoId) {
      selecionarOriginal(alunoId);
      setTimeout(function () {
        if (typeof confirmarSeletorAluno === 'function') confirmarSeletorAluno();
      }, 0);
    };
  }

  // 13, 14 e 17: contador criado, vermelho, trava e filtro de pendentes.
  function garantirContadorCriadas() {
    var notas = document.getElementById('counter-notas');
    if (!notas || document.getElementById('counter-avaliacoes-criadas')) return;
    var bloco = notas.closest('div');
    var novo = document.createElement('div');
    novo.id = 'pacote1-contador-criadas';
    novo.style.cssText = 'background:#EAF1FF;border:1.5px solid #BFDBFE;border-radius:12px;padding:14px 20px;display:flex;align-items:center;justify-content:space-between;margin:-12px 0 24px';
    novo.innerHTML = '<span style="font-size:13px;color:#0C326F">Total de <strong>avaliações criadas</strong></span>' +
      '<span style="font-size:18px;font-weight:700;color:#0C326F" id="counter-avaliacoes-criadas">0 de —</span>';
    if (bloco) bloco.after(novo);
    var ordenar = document.getElementById('sel-aval-ordenar');
    if (ordenar && !document.getElementById('sel-aval-pendencia')) {
      var sel = document.createElement('select');
      sel.id = 'sel-aval-pendencia';
      sel.setAttribute('aria-label', 'Classificar avaliações por pendência');
      sel.innerHTML = '<option value="todas">Todas</option><option value="pendentes">Pendentes</option>' +
        '<option value="preenchidas">Preenchidas</option><option value="vazias">Sem lançamento</option>';
      sel.onchange = aplicarFiltroPendencia;
      ordenar.after(sel);
    }
  }
  function aplicarFiltroPendencia() {
    var valor = document.getElementById('sel-aval-pendencia')?.value || 'todas';
    document.querySelectorAll('.aval-card').forEach(function (card) {
      var status = card.dataset.pendencia || '';
      card.style.display = valor === 'todas' || status === valor ? '' : 'none';
    });
  }
  window.aplicarFiltroPendencia = aplicarFiltroPendencia;
  function atualizarContadorCriadas() {
    garantirContadorCriadas();
    var tri = document.getElementById('sel-aval-tri')?.value || '';
    var lista = (window.avaliacoesTurma || []).filter(function (a) {
      return a.tipo !== 'recuperacao' && String(a.trimestre) === String(tri) &&
        !(typeof _isNotaFinal === 'function' && _isNotaFinal(a)) &&
        (!window.isFundamentalI || !isFundamentalI() || !window.avalDiscFiltro || a.disciplina === avalDiscFiltro);
    });
    var criadas = lista.reduce(function (s, a) { return s + Number(a.pontos || 0); }, 0);
    var limite = typeof divisaoValorDe === 'function' ? divisaoValorDe(Number(tri)) : null;
    var el = document.getElementById('counter-avaliacoes-criadas');
    var bloco = document.getElementById('pacote1-contador-criadas');
    if (el) el.textContent = criadas + ' de ' + (limite == null ? '—' : limite) + ' pontos';
    var passou = limite != null && criadas > limite;
    if (bloco) {
      bloco.style.background = passou ? '#FEE2E2' : '#EAF1FF';
      bloco.style.borderColor = passou ? '#DC2626' : '#BFDBFE';
    }
    if (el) el.style.color = passou ? '#B91C1C' : '#0C326F';
    window._pontosCriadosPacote1 = { tri: tri, criadas: criadas, limite: limite, passou: passou };
    return window._pontosCriadosPacote1;
  }
  var renderOriginal = window.renderAvaliacoes;
  if (typeof renderOriginal === 'function') {
    window.renderAvaliacoes = function (lista, contPorAval, totalAlunos) {
      var r = renderOriginal(lista, contPorAval, totalAlunos);
      atualizarContadorCriadas();
      var total = totalAlunos || (window.alunosTurma || []).length;
      document.querySelectorAll('.aval-card').forEach(function (card, i) {
        var onclick = card.getAttribute('onclick') || '';
        var m = onclick.match(/abrirNotas\('([^']+)'\)/);
        var id = m && m[1];
        var preenchidos = id ? (contPorAval && contPorAval[id] || 0) : 0;
        var restam = Math.max(0, total - preenchidos);
        card.dataset.pendencia = preenchidos === 0 ? 'vazias' : preenchidos < total ? 'pendentes' : 'preenchidas';
        if (!card.querySelector('[data-pacote1-preenchidos]')) {
          var p = document.createElement('p');
          p.dataset.pacote1Preenchidos = '1';
          p.style.cssText = 'font-size:13px;font-weight:700;color:#0C326F;margin:10px 0 0';
          p.textContent = preenchidos + ' de ' + total + ' alunos preenchidos, restam ' + restam;
          card.appendChild(p);
        }
      });
      aplicarFiltroPendencia();
      garantirCabecalhoComponente();
      mostrarTotaisNosCards();
      garantirRecuperacaoAutomatica();
      limparInterface();
      return r;
    };
  }
  var fecharOriginal = window.abrirFecharTrimestre;
  if (typeof fecharOriginal === 'function') {
    window.abrirFecharTrimestre = function () {
      var estado = atualizarContadorCriadas();
      if (estado && estado.passou) {
        toast('Abaixe os pontos das avaliações criadas antes de fechar a divisão: ' +
          estado.criadas + ' de ' + estado.limite + ' pontos.', 'atencao');
        return false;
      }
      return fecharOriginal.apply(this, arguments);
    };
  }


  // ===== Pacotes 2 e 3 (itens 9-11, 15-16, 19, 22, 24, 26-29) =====
  function num(v) { var n = Number(v); return Number.isFinite(n) ? n : 0; }
  function fmt(v, casas) {
    return num(v).toLocaleString('pt-BR', { minimumFractionDigits: casas == null ? 1 : casas, maximumFractionDigits: casas == null ? 1 : casas });
  }
  function sessaoJson(chave) { try { return JSON.parse(sessionStorage.getItem(chave) || '{}'); } catch (_) { return {}; } }
  function disciplinasDaTurma() {
    var turma = window.turmaAtiva || {};
    var mapa = {};
    (window.todasTurmaDisciplinas || []).filter(function (td) {
      return String(td.turmas && td.turmas.id || td.turma_id || '') === String(turma.id || '');
    }).forEach(function (td) {
      var nome = td.disciplinas && td.disciplinas.nome || td.disciplina || '';
      if (nome) mapa[nome] = { nome: nome, tdId: td.id };
    });
    (window.avaliacoesTurma || []).forEach(function (a) { if (a.disciplina && !mapa[a.disciplina]) mapa[a.disciplina] = { nome: a.disciplina, tdId: a.turma_disciplina_id || null }; });
    (window.aulasTurma || []).forEach(function (a) { if (a.disciplina && !mapa[a.disciplina]) mapa[a.disciplina] = { nome: a.disciplina, tdId: a.turma_disciplina_id || null }; });
    var prof = sessaoJson('prof_data');
    if (!Object.keys(mapa).length && prof.disciplina) mapa[prof.disciplina] = { nome: prof.disciplina, tdId: window.turmaDisciplinaAtiva && turmaDisciplinaAtiva.id || null };
    return Object.keys(mapa).sort(function (a,b) { return a.localeCompare(b, 'pt-BR'); }).map(function (k) { return mapa[k]; });
  }
  function componenteSelecionado() {
    if (window.avalDiscFiltro) return avalDiscFiltro;
    var td = window.turmaDisciplinaAtiva || {};
    return td.disciplinas && td.disciplinas.nome || td.disciplina || sessaoJson('prof_data').disciplina || '';
  }
  function pontosComponente(nome) {
    var tri = document.getElementById('sel-aval-tri') && document.getElementById('sel-aval-tri').value || '';
    var totalAlunos = (window.alunosTurma || []).length;
    var cont = window._contPorAval || {};
    var lancados = 0;
    (window.avaliacoesTurma || []).forEach(function (a) {
      if (a.disciplina !== nome || a.tipo === 'recuperacao' || String(a.trimestre) !== String(tri)) return;
      if (typeof _isNotaFinal === 'function' && _isNotaFinal(a)) return;
      if (totalAlunos && (cont[a.id] || 0) >= totalAlunos) lancados += num(a.pontos);
    });
    var limite = typeof divisaoValorDe === 'function' ? divisaoValorDe(Number(tri)) : null;
    return { x: lancados, y: limite };
  }
  function abrirEscolhaComponente(obrigatorio) {
    var lista = disciplinasDaTurma();
    if (!lista.length) { toast('Nenhum componente encontrado para esta turma.', 'atencao'); return; }
    var el = modal('pacote1-componente',
      '<h3 style="margin:0 0 6px;color:#0C326F">Escolha o componente</h3>' +
      '<p style="font-size:13px;color:#475569;margin:0 0 14px">Pontos lançados de pontos da divisão.</p>' +
      '<div class="pacote1-grid">' + lista.map(function (d) {
        var p = pontosComponente(d.nome);
        return '<button class="pacote1-btn" data-componente="' + esc(d.nome) + '" style="text-align:left">' +
          '<strong>' + esc(d.nome) + '</strong><br><span>' + fmt(p.x, Number.isInteger(p.x) ? 0 : 1) + ' de ' + (p.y == null ? '—' : fmt(p.y, Number.isInteger(p.y) ? 0 : 1)) + ' pontos</span></button>';
      }).join('') + '</div>' +
      (obrigatorio ? '' : '<div style="text-align:right;margin-top:12px"><button class="pacote1-btn" id="pacote1-componente-cancelar">Cancelar</button></div>'));
    el.querySelectorAll('[data-componente]').forEach(function (btn) {
      btn.onclick = async function () {
        window.avalDiscFiltro = btn.dataset.componente;
        fecharModalPacote('pacote1-componente');
        garantirCabecalhoComponente();
        if (typeof carregarAvaliacoes === 'function') await carregarAvaliacoes();
        garantirCabecalhoComponente();
      };
    });
    var cancelar = el.querySelector('#pacote1-componente-cancelar');
    if (cancelar) cancelar.onclick = function () { fecharModalPacote('pacote1-componente'); };
  }
  window.abrirEscolhaComponente = abrirEscolhaComponente;
  function garantirCabecalhoComponente() {
    var tabs = document.getElementById('aval-disciplina-tabs');
    if (tabs) tabs.style.display = 'none';
    var filtro = document.getElementById('aval-disciplina-filtro');
    if (filtro && typeof isFundamentalI === 'function' && isFundamentalI()) filtro.style.display = 'none';
    var lista = document.getElementById('avaliacoes-list');
    if (!lista) return;
    var barra = document.getElementById('pacote1-componente-barra');
    if (!barra) {
      barra = document.createElement('section');
      barra.id = 'pacote1-componente-barra';
      barra.className = 'pacote1-card';
      barra.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:0 0 16px';
      lista.before(barra);
    }
    var nome = componenteSelecionado();
    var p = nome ? pontosComponente(nome) : { x: 0, y: null };
    barra.innerHTML = '<div><div style="font-size:12px;color:#475569;font-weight:700">Componente selecionado</div>' +
      '<div style="font-size:18px;color:#0C326F;font-weight:800">' + esc(nome || 'Não selecionado') + '</div>' +
      '<div style="font-size:13px">' + fmt(p.x, Number.isInteger(p.x) ? 0 : 1) + ' de ' + (p.y == null ? '—' : fmt(p.y, Number.isInteger(p.y) ? 0 : 1)) + ' pontos lançados</div></div>' +
      (typeof isFundamentalI === 'function' && isFundamentalI()
        ? '<button class="pacote1-btn" onclick="abrirEscolhaComponente(false)">Alterar componente</button>' : '');
  }
  function garantirComponenteAvaliacoes(aoEntrar) {
    garantirCabecalhoComponente();
    if (typeof isFundamentalI === 'function' && isFundamentalI() && !window.avalDiscFiltro && aoEntrar) {
      setTimeout(function () { if (!window.avalDiscFiltro) abrirEscolhaComponente(true); }, 50);
    }
  }
  // 15/16: criar avaliação mostra componente, sem pedir disciplina de novo.
  var abrirModalAvaliacaoOriginal = window.abrirModalAvaliacao;
  if (typeof abrirModalAvaliacaoOriginal === 'function' && !abrirModalAvaliacaoOriginal._pacote) {
    var abrirModalAvaliacaoNovo = async function () {
      var r = await abrirModalAvaliacaoOriginal.apply(this, arguments);
      var nome = componenteSelecionado();
      var campo = document.getElementById('aval-field-disciplina');
      var sel = document.getElementById('aval-disciplina');
      if (campo && sel && nome) {
        if (![...sel.options].some(function (o) { return o.value === nome; })) {
          var opt = document.createElement('option'); opt.value = nome; opt.textContent = nome; sel.appendChild(opt);
        }
        sel.value = nome;
        campo.style.display = 'block';
        sel.style.display = 'none';
        var aviso = document.getElementById('pacote1-aval-componente');
        if (!aviso) {
          aviso = document.createElement('div');
          aviso.id = 'pacote1-aval-componente';
          aviso.className = 'pacote1-card';
          aviso.style.padding = '10px 12px';
          sel.after(aviso);
        }
        aviso.innerHTML = '<strong style="color:#0C326F">Componente:</strong> ' + esc(nome);
      }
      return r;
    };
    abrirModalAvaliacaoNovo._pacote = true;
    window.abrirModalAvaliacao = abrirModalAvaliacaoNovo;
  }

  // 19: filtro de aulas por disciplina para qualquer turma com disciplinas reais.
  function garantirFiltroDisciplinaAulas() {
    var box = document.getElementById('aulas-disciplina-filtro');
    var chips = document.getElementById('aulas-disciplina-chips');
    if (!box || !chips) return;
    var lista = disciplinasDaTurma().map(function (d) { return d.nome; });
    if (!lista.length) { box.style.display = 'none'; return; }
    window._disciplinasAulasFundI = lista;
    box.style.display = 'block';
    chips.innerHTML = '';
    [null].concat(lista).forEach(function (nome) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = nome || 'Todas';
      btn.className = 'pacote1-btn';
      btn.style.cssText = 'padding:7px 13px;min-height:38px;border-radius:99px;' +
        ((window.aulasDiscFiltro || null) === nome ? 'background:#0C326F;color:#fff' : '');
      btn.onclick = function () {
        window.aulasDiscFiltro = nome;
        if (typeof filtrarAulasDisc === 'function') filtrarAulasDisc(nome, btn);
        else if (typeof renderListaAulas === 'function') renderListaAulas();
        garantirFiltroDisciplinaAulas();
      };
      chips.appendChild(btn);
    });
  }
  window.garantirFiltroDisciplinaAulas = garantirFiltroDisciplinaAulas;
  var inicializarFiltroAulasOriginal = window._inicializarFiltroDiscAulas;
  window._inicializarFiltroDiscAulas = async function () {
    garantirFiltroDisciplinaAulas();
    if (typeof inicializarFiltroAulasOriginal === 'function' && typeof isFundamentalI === 'function' && isFundamentalI()) {
      await inicializarFiltroAulasOriginal();
      garantirFiltroDisciplinaAulas();
    }
  };

  // 9: Aula Avulsa livre; Aula Planejada exige plano vinculado.
  function tipoAulaSelecionado(prefixo) {
    var el = document.querySelector('[data-tipo-aula="' + prefixo + '"].ativo');
    return el ? el.dataset.valor : 'avulsa';
  }
  function montarTipoAula(container, prefixo, planoSelect) {
    if (!container || container.querySelector('[data-tipo-aula="' + prefixo + '"]')) return;
    var box = document.createElement('div');
    box.className = 'field';
    box.innerHTML = '<label>Tipo de aula</label><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
      '<button type="button" class="pacote1-btn ativo" data-tipo-aula="' + prefixo + '" data-valor="avulsa">Aula Avulsa</button>' +
      '<button type="button" class="pacote1-btn" data-tipo-aula="' + prefixo + '" data-valor="planejada">Aula Planejada</button></div>' +
      '<div style="font-size:11px;color:#64748B;margin-top:5px">Avulsa: preencha livremente. Planejada: escolha o plano de aula.</div>';
    container.prepend(box);
    var botoes = box.querySelectorAll('[data-tipo-aula]');
    function aplicar(valor) {
      botoes.forEach(function (b) {
        var ativo = b.dataset.valor === valor;
        b.classList.toggle('ativo', ativo);
        b.style.background = ativo ? '#0C326F' : '#EAF1FF';
        b.style.color = ativo ? '#fff' : '#0C326F';
      });
      var campoPlano = planoSelect && planoSelect.closest('.field');
      if (campoPlano) campoPlano.style.display = valor === 'planejada' ? '' : 'none';
      if (valor === 'avulsa' && planoSelect) planoSelect.value = '';
    }
    botoes.forEach(function (b) { b.onclick = function () { aplicar(b.dataset.valor); }; });
    aplicar(planoSelect && planoSelect.value ? 'planejada' : 'avulsa');
  }
  function garantirTipoAula() {
    var modalAula = document.querySelector('#modal-aula .modal-body');
    montarTipoAula(modalAula, 'modal', document.getElementById('aula-plano'));
    var painel = document.getElementById('painel-nova-aula-cal');
    montarTipoAula(painel, 'calendario', document.getElementById('nac-plano'));
  }
  window.garantirTipoAula = garantirTipoAula;
  function validarTipoAula(prefixo, planoId) {
    if (tipoAulaSelecionado(prefixo) === 'planejada' && !document.getElementById(planoId)?.value) {
      toast('Escolha o plano de aula para salvar a Aula Planejada.', 'atencao');
      return false;
    }
    return true;
  }
  ['salvarAula', 'salvarNovaAulaCal', 'salvarEdicaoAulaCal'].forEach(function (nome) {
    var original = window[nome];
    if (typeof original !== 'function' || original._tipoAula) return;
    var novo = function () {
      var ok = nome === 'salvarAula' ? validarTipoAula('modal', 'aula-plano') : validarTipoAula('calendario', 'nac-plano');
      if (!ok) return false;
      return original.apply(this, arguments);
    };
    novo._tipoAula = true;
    window[nome] = novo;
  });
  var abrirModalAulaOriginal = window.abrirModalAula;
  if (typeof abrirModalAulaOriginal === 'function' && !abrirModalAulaOriginal._pacote) {
    var abrirModalAulaNovo = function () {
      var r = abrirModalAulaOriginal.apply(this, arguments);
      setTimeout(garantirTipoAula, 0);
      return r;
    };
    abrirModalAulaNovo._pacote = true;
    window.abrirModalAula = abrirModalAulaNovo;
  }

  // 22: carregamento único com identidade azul e logo limpa.
  function garantirIdentidadeCarregamento() {
    var overlay = document.getElementById('global-loading-overlay');
    if (overlay) {
      overlay.style.background = 'rgba(234,241,255,.94)';
      var img = overlay.querySelector('img');
      if (img) { img.src = '/sided_logo.png?v=logo-limpa-20270101'; img.alt = ''; img.style.objectFit = 'contain'; }
      overlay.querySelectorAll('.gl-bar span').forEach(function (el) { el.style.background = '#0C326F'; });
    }
    document.querySelectorAll('img[src*="sided_logo.png"]').forEach(function (img) {
      img.src = '/sided_logo.png?v=logo-limpa-20270101';
      img.style.objectFit = 'contain';
    });
  }

  // 26: fonte real SIGEIA Avaliações, filtrada por professor, turma, escola e estudantes.
  async function carregarResultadosSigeiaAvaliacoes() {
    var card = document.getElementById('pacote1-sigeia-avaliacoes');
    if (!card) return;
    var turma = window.turmaAtiva || {};
    var usuario = sessaoJson('ded_user');
    var escolaAtiva = sessionStorage.getItem('escola_ativa_id') || '';
    var alunos = window.alunosTurma || [];
    if (!turma.id || !usuario.id || (escolaAtiva && turma.escola_id && String(escolaAtiva) !== String(turma.escola_id))) {
      card.innerHTML = '<h3>SIGEIA Avaliações</h3><p style="font-size:13px;line-height:1.5">Sem resultados registrados para esta turma.</p>';
      return;
    }
    try {
      var avals = await api('sicep_avaliacoes?professor_id=eq.' + encodeURIComponent(usuario.id) +
        '&turmas_ids=cs.{' + encodeURIComponent(turma.id) + '}&select=id,titulo,disciplina,valor_total,trimestre,data_aplicacao,created_at&order=created_at.desc') || [];
      if (!avals.length || !alunos.length) throw { vazio: true };
      var idsAval = avals.map(function (a) { return a.id; }).join(',');
      var idsAlunos = alunos.map(function (a) { return a.id; }).join(',');
      var resultados = await api('sicep_resultados?avaliacao_id=in.(' + idsAval + ')&turma_id=eq.' + encodeURIComponent(turma.id) +
        '&aluno_id=in.(' + idsAlunos + ')&status=eq.confirmado&situacao=eq.normal&select=avaliacao_id,aluno_id,nota,updated_at,atualizado_em,created_at&order=created_at.desc') || [];
      resultados = resultados.filter(function (r) { return r.nota !== null && r.nota !== undefined && Number.isFinite(Number(r.nota)); });
      if (!resultados.length) throw { vazio: true };
      var porAval = {};
      avals.forEach(function (a) { porAval[a.id] = a; });
      var somaNota = 0, somaPct = 0, contagem = { avancado: 0, intermediario: 0, defasagem: 0 };
      resultados.forEach(function (r) {
        var valor = num(porAval[r.avaliacao_id] && porAval[r.avaliacao_id].valor_total);
        var pct = valor > 0 ? Math.round(num(r.nota) / valor * 1000) / 10 : 0;
        somaNota += num(r.nota); somaPct += pct;
        if (pct >= 75) contagem.avancado++;
        else if (pct > 50) contagem.intermediario++;
        else contagem.defasagem++;
      });
      var ultima = avals.find(function (a) { return resultados.some(function (r) { return r.avaliacao_id === a.id; }); }) || avals[0];
      var total = resultados.length;
      function linha(rotulo, qtd, cor) {
        var pct = total ? Math.round(qtd / total * 1000) / 10 : 0;
        return '<div style="display:flex;justify-content:space-between;gap:10px;font-size:13px;margin:7px 0"><span><span style="display:inline-block;width:10px;height:10px;border-radius:99px;background:' + cor + ';margin-right:6px"></span>' + rotulo + '</span><strong>' + qtd + ' · ' + fmt(pct) + '%</strong></div>';
      }
      card.innerHTML = '<h3>SIGEIA Avaliações</h3>' +
        '<p style="font-size:13px;line-height:1.5;margin:0 0 10px"><strong>' + esc(ultima.titulo || 'Avaliação') + '</strong>' +
        (ultima.disciplina ? ' · ' + esc(ultima.disciplina) : '') + '</p>' +
        '<p style="font-size:13px;margin:0 0 10px">Nota média: <strong>' + fmt(somaNota / total, 2) + '</strong> · Média: <strong>' + fmt(somaPct / total) + '%</strong><br>' +
        total + ' resultado(s) confirmado(s) desta turma.</p>' +
        linha('Avançado', contagem.avancado, '#15803D') +
        linha('Intermediário', contagem.intermediario, '#D97706') +
        linha('Defasagem', contagem.defasagem, '#DC2626');
    } catch (e) {
      card.innerHTML = '<h3>SIGEIA Avaliações</h3><p style="font-size:13px;line-height:1.5">' +
        (e && e.vazio ? 'Sem resultados registrados para esta turma.' : 'Não foi possível carregar os resultados agora.') + '</p>';
    }
  }
  window.carregarResultadosSigeiaAvaliacoes = carregarResultadosSigeiaAvaliacoes;

  // 27: nota total da tabela/view do Supabase, por estudante/disciplina/divisão.
  var _totaisCache = {};
  async function carregarTotaisEstudantes(tri) {
    var turma = window.turmaAtiva || {};
    var alunos = window.alunosTurma || [];
    if (!turma.id || !alunos.length) return [];
    var chave = turma.id + '|' + tri;
    if (_totaisCache[chave]) return _totaisCache[chave];
    var ids = alunos.map(function (a) { return a.id; }).join(',');
    var linhas = [];
    try {
      linhas = await api('nota_total_estudante_divisao?turma_id=eq.' + encodeURIComponent(turma.id) +
        '&aluno_id=in.(' + ids + ')&trimestre=eq.' + encodeURIComponent(tri) +
        '&select=aluno_id,turma_disciplina_id,disciplina,trimestre,total_notas') || [];
    } catch (_) {
      var tds = disciplinasDaTurma().map(function (d) { return d.tdId; }).filter(Boolean);
      if (tds.length) {
        var brutas = await api('totais_disciplina_trimestre?turma_disciplina_id=in.(' + tds.join(',') + ')&aluno_id=in.(' + ids + ')&trimestre=eq.' + encodeURIComponent(tri) +
          '&select=aluno_id,turma_disciplina_id,trimestre,total') || [];
        var nomePorTd = {};
        disciplinasDaTurma().forEach(function (d) { if (d.tdId) nomePorTd[d.tdId] = d.nome; });
        linhas = brutas.map(function (r) { return { aluno_id: r.aluno_id, turma_disciplina_id: r.turma_disciplina_id, disciplina: nomePorTd[r.turma_disciplina_id] || componenteSelecionado(), trimestre: r.trimestre, total_notas: r.total }; });
      }
    }
    _totaisCache[chave] = linhas;
    return linhas;
  }
  async function mostrarTotaisNosCards() {
    var tri = document.getElementById('sel-aval-tri') && document.getElementById('sel-aval-tri').value;
    if (!tri) return;
    try {
      var linhas = await carregarTotaisEstudantes(tri);
      var nome = componenteSelecionado();
      var daDisciplina = linhas.filter(function (r) { return !nome || r.disciplina === nome; });
      if (!daDisciplina.length) return;
      var media = daDisciplina.reduce(function (s,r) { return s + num(r.total_notas); }, 0) / daDisciplina.length;
      var barra = document.getElementById('pacote1-componente-barra');
      if (barra && !barra.querySelector('[data-total-estudantes]')) {
        var p = document.createElement('div');
        p.dataset.totalEstudantes = '1';
        p.style.cssText = 'font-size:13px;color:#0C326F;font-weight:700;width:100%';
        p.textContent = 'Nota total dos estudantes em ' + (nome || 'componente') + ': média ' + fmt(media, 2) + ' pontos (' + daDisciplina.length + ' estudante(s)).';
        barra.appendChild(p);
      }
    } catch (_) {}
  }

  // 11/24/27: relatório por disciplina e geral, sem somar disciplinas.
  async function abrirRelatorioDisciplinasPacote() {
    paginaAtual = 'relatorios';
    if (typeof esconderTudo === 'function') esconderTudo();
    var el = garantirPaginaInicio();
    el.style.display = 'block';
    el.innerHTML = '<h2 style="color:#0C326F;margin:0 0 8px">Relatórios</h2><p>Carregando...</p>';
    try {
      if (typeof garantirAlunosTurma === 'function') await garantirAlunosTurma();
      if (!(window.avaliacoesTurma || []).length && typeof carregarAvaliacoes === 'function') await carregarAvaliacoes();
      var tri = document.getElementById('sel-aval-tri')?.value || document.getElementById('sel-rel-tri')?.value || (typeof divisaoPadraoValor === 'function' ? divisaoPadraoValor() : '');
      var linhas = await carregarTotaisEstudantes(tri);
      var disciplinas = disciplinasDaTurma();
      var alunos = window.alunosTurma || [];
      var cards = disciplinas.map(function (d) {
        var daDisc = linhas.filter(function (r) { return r.disciplina === d.nome || (d.tdId && String(r.turma_disciplina_id) === String(d.tdId)); });
        var porAluno = {};
        daDisc.forEach(function (r) { porAluno[r.aluno_id] = num(r.total_notas); });
        var valores = Object.values(porAluno);
        var media = valores.length ? valores.reduce(function (a,b) { return a+b; }, 0) / valores.length : null;
        var lista = alunos.map(function (a) {
          var total = Object.prototype.hasOwnProperty.call(porAluno, a.id) ? fmt(porAluno[a.id], 2) : '—';
          return '<div style="display:flex;justify-content:space-between;gap:12px;padding:7px 0;border-top:1px solid #E2E8F0;font-size:13px"><span>' + esc(a.nome_completo || a.nome || '') + '</span><strong>' + total + '</strong></div>';
        }).join('');
        return '<section class="pacote1-card"><h3 style="margin-top:0;color:#0C326F">' + esc(d.nome) + '</h3>' +
          '<p style="font-size:13px">Total por estudante · média da turma: <strong>' + (media == null ? '—' : fmt(media, 2)) + '</strong></p>' + lista + '</section>';
      }).join('');
      el.innerHTML = '<h2 style="color:#0C326F;margin:0 0 4px">Relatórios</h2>' +
        '<p style="color:#475569;margin:0 0 16px">Relatório por disciplina e geral. As disciplinas ficam separadas e não são somadas entre si.</p>' +
        '<div class="pacote1-grid">' + (cards || '<section class="pacote1-card">Sem disciplinas encontradas.</section>') + '</div>';
      if (typeof atualizarCabecalho === 'function') atualizarCabecalho({ info: 'Relatórios', titulo: window.turmaAtiva && turmaAtiva.nome || '', detalhe: 'Voltar às turmas', voltarFn: 'voltarDashboard', cor: '#0C326F' });
    } catch (e) {
      el.innerHTML = '<h2 style="color:#0C326F">Relatórios</h2><section class="pacote1-card">Não foi possível carregar o relatório agora.</section>';
    }
    limparInterface(); adicionarBotaoTroca();
  }
  window.abrirRelatorioDisciplinasPacote = abrirRelatorioDisciplinasPacote;

  // 28: cria recuperação da divisão quando todas as notas normais foram lançadas,
  // há estudante abaixo da média configurada e ainda não existe recuperação.
  var _recAutoTentadas = {};
  async function garantirRecuperacaoAutomatica() {
    try {
      var turma = window.turmaAtiva || {};
      var alunos = window.alunosTurma || [];
      var avals = window.avaliacoesTurma || [];
      if (!turma.id || !alunos.length || !avals.length || typeof api !== 'function') return;
      if (typeof anoLetivoEncerradoSelecionado === 'function' && anoLetivoEncerradoSelecionado()) return;
      var grupos = {};
      avals.filter(function (a) { return a.tipo !== 'recuperacao' && !(typeof _isNotaFinal === 'function' && _isNotaFinal(a)); }).forEach(function (a) {
        var chave = [a.trimestre, a.turma_disciplina_id || '', a.disciplina || componenteSelecionado()].join('|');
        if (!grupos[chave]) grupos[chave] = [];
        grupos[chave].push(a);
      });
      for (var chave in grupos) {
        if (_recAutoTentadas[chave]) continue;
        var lista = grupos[chave];
        var primeira = lista[0];
        var existe = avals.some(function (a) {
          return a.tipo === 'recuperacao' && String(a.trimestre) === String(primeira.trimestre) &&
            String(a.turma_disciplina_id || '') === String(primeira.turma_disciplina_id || '') &&
            String(a.disciplina || '') === String(primeira.disciplina || '');
        });
        if (existe) { _recAutoTentadas[chave] = true; continue; }
        var limite = typeof divisaoValorDe === 'function' ? divisaoValorDe(Number(primeira.trimestre)) : null;
        var criadas = lista.reduce(function (s,a) { return s + num(a.pontos); }, 0);
        if (limite != null && criadas > limite) continue;
        var ids = lista.map(function (a) { return a.id; }).join(',');
        var notas = await api('notas?avaliacao_id=in.(' + ids + ')&select=avaliacao_id,aluno_id,nota,nao_realizado,recuperacao_paralela,ausente,excluido_rec') || [];
        var porAlunoAval = {};
        notas.forEach(function (n) { porAlunoAval[n.aluno_id + '|' + n.avaliacao_id] = n; });
        var completa = alunos.every(function (aluno) {
          return lista.every(function (a) {
            var n = porAlunoAval[aluno.id + '|' + a.id];
            return n && (n.nota !== null && n.nota !== undefined || n.nao_realizado || n.ausente);
          });
        });
        if (!completa) continue;
        var divisao = typeof divisaoPorValor === 'function' ? divisaoPorValor(primeira.trimestre) : null;
        var media = typeof divisaoMediaMinima === 'function' ? divisaoMediaMinima(divisao) : null;
        if (media == null) continue;
        var abaixo = alunos.some(function (aluno) {
          var total = lista.reduce(function (s,a) {
            var n = porAlunoAval[aluno.id + '|' + a.id];
            if (!n || n.ausente || n.excluido_rec) return s;
            return s + (n.nao_realizado ? 0 : num(n.nota)) + num(n.recuperacao_paralela);
          }, 0);
          return total < num(media);
        });
        if (!abaixo) { _recAutoTentadas[chave] = true; continue; }
        var prof = sessaoJson('prof_data');
        var nomeDivisao = typeof divisaoRotuloValor === 'function' ? divisaoRotuloValor(primeira.trimestre) : primeira.trimestre;
        var corpo = {
          nome: 'Recuperação - ' + nomeDivisao,
          pontos: limite == null ? criadas : limite,
          trimestre: primeira.trimestre,
          tipo: 'recuperacao',
          turma_id: turma.id,
          turma_disciplina_id: primeira.turma_disciplina_id || (window.turmaDisciplinaAtiva && turmaDisciplinaAtiva.id) || null,
          disciplina: primeira.disciplina || componenteSelecionado() || null,
          professor_id: prof.id || primeira.professor_id || null,
          data: new Date().toISOString().slice(0,10),
          observacoes: 'Criada automaticamente após o lançamento de todas as notas da divisão.'
        };
        if (primeira.divisao_id) corpo.divisao_id = primeira.divisao_id;
        var criada = await api('avaliacoes', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(corpo) });
        _recAutoTentadas[chave] = true;
        if (criada && criada[0]) {
          window.avaliacoesTurma.push(criada[0]);
          toast('Recuperação da divisão criada automaticamente.', 'sucesso');
          if (typeof renderAvaliacoes === 'function') renderAvaliacoes(window.avaliacoesTurma, window._contPorAval || {}, alunos.length);
        }
      }
    } catch (_) {}
  }
  window.garantirRecuperacaoAutomatica = garantirRecuperacaoAutomatica;

  // 29: lançamento de notas mais legível, sem mudar regra de nota.
  function melhorarLancamentoNotas() {
    var modalNotas = document.getElementById('modal-notas');
    if (modalNotas) {
      modalNotas.querySelectorAll('.modal').forEach(function (m) { m.style.maxWidth = '980px'; });
      modalNotas.querySelectorAll('input[type=number],input.nota-input,.nota-input').forEach(function (inp) {
        inp.style.cssText += ';min-height:46px;text-align:center;font-size:16px;font-weight:700';
        inp.setAttribute('inputmode', 'decimal');
      });
      modalNotas.querySelectorAll('table').forEach(function (t) {
        t.style.width = '100%';
        if (!t.parentElement.classList.contains('pacote1-scroll')) {
          var wrap = document.createElement('div');
          wrap.className = 'pacote1-scroll';
          wrap.style.cssText = 'overflow:auto;max-width:100%';
          t.before(wrap); wrap.appendChild(t);
        }
      });
    }
  }
  var abrirNotasOriginal = window.abrirNotas;
  if (typeof abrirNotasOriginal === 'function' && !abrirNotasOriginal._pacote) {
    var abrirNotasNovo = async function () {
      var r = await abrirNotasOriginal.apply(this, arguments);
      melhorarLancamentoNotas();
      return r;
    };
    abrirNotasNovo._pacote = true;
    window.abrirNotas = abrirNotasNovo;
  }

  function iniciar() {
    limparInterface();
    adicionarBotoesSidebar();
    adicionarVersao();
    adicionarBotaoTroca();
    garantirContadorCriadas();
    garantirCabecalhoComponente();
    garantirFiltroDisciplinaAulas();
    garantirTipoAula();
    garantirIdentidadeCarregamento();
    verificarAtualizacao();
    new MutationObserver(function () {
      limparInterface(); adicionarBotoesSidebar(); adicionarVersao(); adicionarBotaoTroca(); garantirIdentidadeCarregamento(); garantirTipoAula();
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
