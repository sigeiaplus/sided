// ── Botão Salvar só habilitado com alteração (SalvarDirty) ──────────────────
// Regra única das telas principais (notas/avaliações, chamada, aulas):
//   • ao abrir/carregar, tira um snapshot dos campos (+ estado fora dos
//     campos, via opcoes.extra) e o botão nasce DESABILITADO;
//   • alterou qualquer coisa → habilita;
//   • voltou exatamente ao valor original (digitou e apagou, desmarcou,
//     trocou e destroçou) → desabilita de novo;
//   • registro ainda não salvo que já nasce com dado (ex.: chamada nova,
//     todos presentes) → opcoes.novo + opcoes.temDados mantêm habilitado
//     mesmo sem alteração, para não quebrar o primeiro salvamento. Formulário
//     novo vazio não precisa disso: digitar já é alteração, apagar volta ao
//     snapshot e desabilita.
//   • depois de salvar com sucesso, a tela chama rearmar() (novo snapshot =
//     o que foi salvo) e o botão volta a desabilitar.
//
// Uso:
//   SalvarDirty.observar('chave', 'id-da-raiz-ou-elemento', 'id-do-botao', {
//     extra:    () => 'estado fora de inputs (presença, chips BNCC, datas…)',
//     novo:     true,                 // ainda não existe registro salvo
//     temDados: () => true,           // …e já há dado para salvar
//     valido:   () => true,           // trava extra de validação da tela
//     ignorar:  '#busca, #navegacao', // campos que não são dado salvo
//   });
//   SalvarDirty.rearmar('chave', { novo: false }); // após salvar / recarregar
//   SalvarDirty.aplicar('chave');                  // no lugar de btn.disabled=false
//
// Performance: um único listener delegado (input/change/click/keydown) com
// debounce; a comparação para na primeira diferença e só roda nas telas
// visíveis. Grade de notas (~4 campos × alunos) compara em bem menos de 1ms.
(function () {
  'use strict';

  var estados = {};       // chave -> estado
  var timer = null;
  var DEBOUNCE_MS = 80;

  function _el(ref) {
    if (!ref) return null;
    return typeof ref === 'string' ? document.getElementById(ref) : ref;
  }

  function _botoes(ref) {
    var lista = Array.isArray(ref) ? ref : [ref];
    return lista.map(_el).filter(Boolean);
  }

  function _injetarCss() {
    if (document.getElementById('salvar-dirty-css')) return;
    var st = document.createElement('style');
    st.id = 'salvar-dirty-css';
    st.textContent =
      '[data-salvar-dirty-btn]:disabled{opacity:.5!important;cursor:not-allowed!important;}';
    (document.head || document.documentElement).appendChild(st);
  }

  // Raiz visível? (modal fechado, página trocada, painel recolhido…)
  function _visivel(el) {
    if (!el || !el.getClientRects || !el.getClientRects().length) return false;
    var cs = window.getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden';
  }

  // Campo dentro de bloco escondido (ex.: formulário "individual" recolhido,
  // checklist de grupo fechado, campo de data de grupo) não é dado da tela
  // atual. Só os ANCESTRAIS contam: select oculto (plano, tipo, status) com
  // pai visível continua valendo, pois é ele que guarda o valor salvo.
  function _ocultoPorAncestral(campo, raiz, cache) {
    var no = campo.parentElement;
    while (no && no !== raiz) {
      if (cache.has(no)) {
        if (cache.get(no)) return true;
      } else {
        var oculto = window.getComputedStyle(no).display === 'none';
        cache.set(no, oculto);
        if (oculto) return true;
      }
      no = no.parentElement;
    }
    return false;
  }

  function _valor(campo) {
    var tipo = (campo.type || '').toLowerCase();
    if (tipo === 'checkbox' || tipo === 'radio') return campo.checked ? '1' : '0';
    if (campo.tagName === 'SELECT' && campo.multiple) {
      return Array.prototype.map.call(campo.selectedOptions, function (o) { return o.value; }).join(',');
    }
    if (tipo === 'file') {
      return campo.files && campo.files.length ? campo.files[0].name + ':' + campo.files[0].size : '';
    }
    var v = campo.value == null ? '' : String(campo.value).trim();
    // Nota 8 → 8.0 → 8,0 é o mesmo valor: não conta como alteração.
    if (tipo === 'number' && v !== '') {
      var n = parseFloat(v.replace(',', '.'));
      if (!isNaN(n)) return String(n);
    }
    return v;
  }

  // Campos que contam como dado salvo na raiz.
  function _campos(estado) {
    var raiz = estado.raiz;
    if (!raiz || !raiz.querySelectorAll) return [];
    var ignorar = '.bms-input, .pv-busca' + (estado.opcoes.ignorar ? ', ' + estado.opcoes.ignorar : '');
    var cache = new Map();
    return Array.prototype.filter.call(
      raiz.querySelectorAll('input, select, textarea'),
      function (campo) {
        var tipo = (campo.type || '').toLowerCase();
        if (['button', 'submit', 'reset', 'image', 'search'].indexOf(tipo) !== -1) return false;
        if (campo.readOnly) return false; // calculado/exibido, não editável
        if (campo.hasAttribute('data-salvar-dirty-ignorar')) return false;
        try { if (campo.matches(ignorar)) return false; } catch (e) { /* seletor inválido não trava a tela */ }
        return !_ocultoPorAncestral(campo, raiz, cache);
      }
    );
  }

  function _chaveCampo(campo, indice) {
    if (campo.id) return '#' + campo.id;
    if (campo.name) return campo.tagName + '[name=' + campo.name + ']:' + indice;
    return campo.tagName + ':' + indice;
  }

  function _extra(estado) {
    if (typeof estado.opcoes.extra !== 'function') return '';
    try {
      var v = estado.opcoes.extra();
      return v == null ? '' : String(v);
    } catch (e) { return ''; }
  }

  function _snapshot(estado) {
    var mapa = new Map();
    _campos(estado).forEach(function (campo, i) {
      mapa.set(_chaveCampo(campo, i), _valor(campo));
    });
    return { campos: mapa, extra: _extra(estado) };
  }

  function _alterado(estado) {
    if (!estado.base) return false;
    if (_extra(estado) !== estado.base.extra) return true;
    var campos = _campos(estado);
    if (campos.length !== estado.base.campos.size) return true;
    for (var i = 0; i < campos.length; i++) {
      var chave = _chaveCampo(campos[i], i);
      if (!estado.base.campos.has(chave)) return true;
      if (estado.base.campos.get(chave) !== _valor(campos[i])) return true; // para na 1ª diferença
    }
    return false;
  }

  function _habilitado(estado) {
    if (typeof estado.opcoes.valido === 'function') {
      try { if (!estado.opcoes.valido()) return false; } catch (e) { /* validação quebrada não trava */ }
    }
    if (_alterado(estado)) return true;
    // Sem registro salvo e já com dado: pode salvar sem "alterar" nada.
    if (estado.opcoes.novo && typeof estado.opcoes.temDados === 'function') {
      try { return !!estado.opcoes.temDados(); } catch (e) { return false; }
    }
    return false;
  }

  function _ocupado(estado) {
    return estado.botoes.some(function (btn) {
      return btn.getAttribute('aria-busy') === 'true' ||
        /^(salvando|criando)/i.test((btn.textContent || '').trim());
    });
  }

  function _aplicar(estado, forcar) {
    if (!estado) return;
    if (!forcar && _ocupado(estado)) return; // salvando: não reabilita no meio
    var habilitado = (forcar || _visivel(estado.raiz)) ? _habilitado(estado) : false;
    estado.botoes.forEach(function (btn) {
      btn.setAttribute('data-salvar-dirty-btn', '1');
      btn.disabled = !habilitado;
      btn.style.opacity = ''; // opacidade de desabilitado vem do CSS acima
      btn.setAttribute('aria-disabled', habilitado ? 'false' : 'true');
      if (!habilitado) {
        if (btn.dataset.salvarDirtyTitulo == null) btn.dataset.salvarDirtyTitulo = btn.title || '';
        btn.title = 'Sem alterações para salvar';
      } else if (btn.dataset.salvarDirtyTitulo != null) {
        btn.title = btn.dataset.salvarDirtyTitulo;
      }
    });
  }

  function _verificarTodos() {
    Object.keys(estados).forEach(function (chave) {
      var estado = estados[chave];
      if (_visivel(estado.raiz)) _aplicar(estado, false);
    });
  }

  function _agendar() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () { timer = null; _verificarTodos(); }, DEBOUNCE_MS);
  }

  // Qualquer interação pode mudar campo ou estado fora de campo (presença,
  // chips, datas do calendário, justificar falta em outro modal…). O clique
  // chega aqui depois do onclick da tela, já com o estado atualizado.
  ['input', 'change', 'click', 'keydown'].forEach(function (evento) {
    document.addEventListener(evento, function (e) {
      Object.keys(estados).forEach(function (chave) {
        var estado = estados[chave];
        if (estado.raiz && estado.raiz.contains(e.target)) estado.tocado = true;
      });
      _agendar();
    }, false);
  });

  window.SalvarDirty = {
    // Começa a observar a tela e tira o snapshot inicial (botão desabilitado,
    // salvo novo-com-dado). Chamar DEPOIS de preencher/renderizar a tela.
    observar: function (chave, raiz, botoes, opcoes) {
      _injetarCss();
      var estado = {
        chave: chave,
        raiz: _el(raiz),
        botoes: _botoes(botoes),
        opcoes: opcoes || {},
        tocado: false,
        base: null
      };
      estados[chave] = estado;
      estado.base = _snapshot(estado);
      _aplicar(estado, true); // mesmo se o modal ainda vai abrir
      return estado;
    },

    // Novo snapshot com o estado atual (após salvar ou recarregar a tela).
    rearmar: function (chave, opcoes) {
      var estado = estados[chave];
      if (!estado) return;
      if (opcoes) Object.assign(estado.opcoes, opcoes);
      estado.tocado = false;
      estado.base = _snapshot(estado);
      _aplicar(estado, true);
    },

    // Recarrega assíncrona terminou de preencher (ex.: habilidades BNCC da
    // aula em edição): vira a nova base SÓ se o usuário ainda não mexeu,
    // senão o preenchimento tardio contaria como alteração dele.
    atualizarBaseSeIntocado: function (chave) {
      var estado = estados[chave];
      if (!estado || estado.tocado) return;
      estado.base = _snapshot(estado);
      _aplicar(estado, true);
    },

    // Substitui o "btn.disabled = false" dos finally/validações: reabilita só
    // se ainda houver alteração (ou novo com dado) e a tela estiver visível.
    aplicar: function (chave) {
      var estado = estados[chave];
      if (!estado) return;
      estado.botoes.forEach(function (btn) { btn.removeAttribute('aria-busy'); });
      _aplicar(estado, false);
    },

    // Força a conferência agora (sem esperar o debounce).
    verificar: function (chave) {
      if (chave && estados[chave]) _aplicar(estados[chave], false);
      else _verificarTodos();
    },

    estaAlterado: function (chave) {
      return estados[chave] ? _alterado(estados[chave]) : false;
    },

    // Um campo foi salvo por outra tela (ex.: nota salva no modal do aluno
    // refletida na grade): atualiza só a base dele, sem apagar as demais
    // alterações ainda não salvas da grade.
    atualizarCampo: function (chave, campo) {
      var estado = estados[chave];
      if (!estado || !estado.base || !campo) return;
      var campos = _campos(estado);
      var indice = campos.indexOf(campo);
      if (indice === -1) return;
      estado.base.campos.set(_chaveCampo(campo, indice), _valor(campo));
      _aplicar(estado, false);
    }
  };
})();
