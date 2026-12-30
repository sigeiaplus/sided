// Padronizacao SIDEGE (regras do SIREDE onde fazem sentido, 2026-12-29):
// - Maiusculas salvando/exibindo em campos de texto livre, fora login, CPF,
//   e-mail, senha, busca/filtro e campos tecnicos (codigo, link, numero).
// - Seletores com aparencia propria e alvo de toque confortavel no mobile.
// - Sem corte lateral no mobile.
// Nao mexe em notas, faltas, recuperacao, vinculo nem ano letivo.
// A flag app_metadata.trocar_senha_primeiro_acesso (SIGEIA-AUTH) e apenas
// ignorada aqui: quem trata a troca e o SIGEIA-AUTH antes do handoff.
(function () {
  var EXCLUIR = /(cpf|e-?mail|senha|password|login|usuario|busca|buscar|search|filtro|pesquisa|codigo|code|url|link|token|chave|key)/i;
  function campoMaiusculas(el) {
    if (!el || el.disabled || el.readOnly) return false;
    if (el.dataset && el.dataset.maiusculas === 'nao') return false;
    if (el.classList && el.classList.contains('sem-maiusculas')) return false;
    var tag = (el.tagName || '').toLowerCase();
    if (tag !== 'input' && tag !== 'textarea') return false;
    var tipo = (el.getAttribute('type') || 'text').toLowerCase();
    if (tag === 'input' && tipo !== 'text') return false;
    var modo = (el.getAttribute('inputmode') || '').toLowerCase();
    if (modo && modo !== 'text') return false;
    var auto = (el.getAttribute('autocomplete') || '').toLowerCase();
    if (/email|username|password|one-time/.test(auto)) return false;
    var ref = [el.id, el.name, el.getAttribute('placeholder') || ''].join(' ');
    return !EXCLUIR.test(ref);
  }
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!campoMaiusculas(el)) return;
    var maiusculas = el.value.toLocaleUpperCase('pt-BR');
    if (maiusculas === el.value) return;
    var ini = el.selectionStart, fim = el.selectionEnd;
    el.value = maiusculas;
    try { if (ini != null) el.setSelectionRange(ini, fim); } catch (_) {}
  }, true);

  if (!document.getElementById('padronizacao-sidege-style')) {
    var style = document.createElement('style');
    style.id = 'padronizacao-sidege-style';
    style.textContent = [
      'body { overflow-x: clip; }',
      'img, video { max-width: 100%; }',
      'input[type="text"], textarea { text-transform: uppercase; }',
      'input[type="text"].sem-maiusculas, textarea.sem-maiusculas { text-transform: none; }',
      'select { appearance: none; -webkit-appearance: none; max-width: 100%;',
      '  background-image: url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2712%27 height=%2712%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%230C326F%27 stroke-width=%272.5%27 stroke-linecap=%27round%27%3E%3Cpolyline points=%276 9 12 15 18 9%27/%3E%3C/svg%3E");',
      '  background-repeat: no-repeat; background-position: right 10px center; padding-right: 30px; }',
      '@media (max-width: 768px) {',
      '  select { min-height: 44px; }',
      '  input, select, textarea { font-size: 16px !important; }',
      '}'
    ].join('\n');
    document.head.appendChild(style);
  }
  window.campoMaiusculasSidege = campoMaiusculas;
})();
