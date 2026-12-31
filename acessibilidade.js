// Acessibilidade do SIDEGE: textos alternativos, rótulos ligados aos
// campos e nomes acessíveis em botões só de ícone (inclusive telas
// montadas depois, via MutationObserver). Não altera dados nem fluxos.
(function () {
  'use strict';
  var contador = 0;

  function texto(el) {
    return (el.textContent || '').replace(/\s+/g, ' ').trim();
  }
  function nomeIcone(botao) {
    var titulo = (botao.getAttribute('title') || '').trim();
    if (titulo) return titulo;
    var t = texto(botao);
    var mapa = {
      '×': 'Fechar', '✕': 'Fechar', '✖': 'Fechar', 'x': 'Fechar',
      '‹': 'Voltar', '←': 'Voltar', '›': 'Avançar', '→': 'Avançar',
      '+': 'Adicionar', '−': 'Remover', '-': 'Remover',
      '☰': 'Abrir menu', '⋮': 'Mais opções', '⋯': 'Mais opções',
      '🗑': 'Excluir', '✏️': 'Editar', '✏': 'Editar', '👁': 'Ver',
      '🔍': 'Buscar', '⬇': 'Baixar', '⬆': 'Enviar', '📷': 'Foto'
    };
    if (mapa[t]) return mapa[t];
    var acao = botao.getAttribute('onclick') || '';
    if (/fechar|close/i.test(acao)) return 'Fechar';
    if (/excluir|remover|apagar|delete/i.test(acao)) return 'Excluir';
    if (/editar|edit/i.test(acao)) return 'Editar';
    if (/voltar/i.test(acao)) return 'Voltar';
    if (/salvar/i.test(acao)) return 'Salvar';
    if (/buscar|pesquisar/i.test(acao)) return 'Buscar';
    return 'Botão';
  }
  function ajustarImagens(raiz) {
    raiz.querySelectorAll('img').forEach(function (img) {
      var alt = img.getAttribute('alt');
      if (alt !== null && alt.trim() !== '') return;
      var src = (img.getAttribute('src') || '') + ' ' + (img.id || '') + ' ' + (img.className || '');
      if (/logo|sided_logo/i.test(src)) img.setAttribute('alt', 'Logotipo do SIDEGE');
      else if (/perfil|foto/i.test(src)) img.setAttribute('alt', 'Foto de perfil do professor');
      else if (alt === null) img.setAttribute('alt', '');
    });
  }
  function ligarRotulos(raiz) {
    raiz.querySelectorAll('label:not([for])').forEach(function (rotulo) {
      if (rotulo.querySelector('input, select, textarea')) return; // já envolve o campo
      var campo = null;
      var irmao = rotulo.nextElementSibling;
      if (irmao) {
        if (/^(INPUT|SELECT|TEXTAREA)$/.test(irmao.tagName)) campo = irmao;
        else campo = irmao.querySelector && irmao.querySelector('input, select, textarea');
      }
      if (!campo && rotulo.parentElement) {
        campo = rotulo.parentElement.querySelector('input, select, textarea');
      }
      if (!campo) return;
      if (!campo.id) campo.id = 'campo-acessivel-' + (++contador);
      rotulo.setAttribute('for', campo.id);
    });
    // Campos sem rótulo visível ganham nome pelo placeholder/título.
    raiz.querySelectorAll('input, select, textarea').forEach(function (campo) {
      if (campo.getAttribute('aria-label') || campo.getAttribute('aria-labelledby')) return;
      if (campo.id && document.querySelector('label[for="' + campo.id + '"]')) return;
      var nome = campo.getAttribute('placeholder') || campo.getAttribute('title') || campo.name;
      if (nome) campo.setAttribute('aria-label', nome);
    });
  }
  function nomearBotoes(raiz) {
    raiz.querySelectorAll('button, [role="button"]').forEach(function (botao) {
      if (botao.getAttribute('aria-label') || botao.getAttribute('aria-labelledby')) return;
      var t = texto(botao);
      // Botão com texto de verdade já tem nome acessível.
      if (/[A-Za-zÀ-ÿ]{2,}/.test(t)) return;
      botao.setAttribute('aria-label', nomeIcone(botao));
    });
  }
  function ajustar() {
    ajustarImagens(document);
    ligarRotulos(document);
    nomearBotoes(document);
  }
  var agendado = false;
  function agendar() {
    if (agendado) return;
    agendado = true;
    setTimeout(function () { agendado = false; ajustar(); }, 150);
  }
  function iniciar() {
    ajustar();
    if (window.MutationObserver && document.body) {
      new MutationObserver(agendar).observe(document.body, { childList: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
