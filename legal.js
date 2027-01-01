// SIGEIA+ - Termos, coleta de dados e cookies (banner + rodapé).
// Medição (Google Analytics) somente após o aceite no banner e somente
// nas páginas públicas: nunca no diário/área do professor conectado.
(function () {
  'use strict';
  var CHAVE = 'sigeia_cookies_escolha';
  var GA_ID = 'G-ZVSKPD01N1';

  function areaLogada() {
    var caminho = location.pathname || '';
    return caminho.indexOf('professor_dashboard') !== -1 ||
      caminho === '/dashboard' || caminho.indexOf('/dashboard/') === 0 ||
      caminho.indexOf('/turma/') === 0 || caminho === '/fechar-periodo';
  }
  function escolha() {
    try { return localStorage.getItem(CHAVE); } catch (e) { return null; }
  }
  function salvar(valor) {
    try { localStorage.setItem(CHAVE, valor); } catch (e) {}
  }
  function desligarMedicao() {
    window['ga-disable-' + GA_ID] = true;
    document.cookie.split(';').forEach(function (parte) {
      var nome = parte.split('=')[0].trim();
      if (nome.indexOf('_ga') === 0 || nome === '_gid') {
        var host = location.hostname;
        [host, '.' + host].forEach(function (dominio) {
          document.cookie = nome + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=' + dominio;
        });
        document.cookie = nome + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
      }
    });
  }
  var medicaoCarregada = false;
  function carregarMedicao() {
    if (medicaoCarregada || areaLogada() || escolha() !== 'aceitos') return;
    medicaoCarregada = true;
    window['ga-disable-' + GA_ID] = false;
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', GA_ID);
    var script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(script);
  }
  if (escolha() === 'recusados' || areaLogada()) desligarMedicao();

  function fecharBanner() {
    var b = document.getElementById('sigeia-cookies-banner');
    if (b) b.remove();
  }
  function mostrarBanner() {
    if (areaLogada()) return;
    fecharBanner();
    var banner = document.createElement('div');
    banner.id = 'sigeia-cookies-banner';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', 'Aviso de cookies');
    banner.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:9990;max-width:720px;margin:0 auto;background:#fff;color:#17233b;border:1px solid #cbd6e6;border-radius:14px;box-shadow:0 10px 32px rgba(12,50,111,.22);padding:16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5';
    banner.innerHTML =
      '<strong style="color:#0C326F">Cookies</strong>' +
      '<p style="margin:6px 0 12px">Usamos cookies necessários para o sistema funcionar e, com a sua permissão, cookies de medição para contar visitas nas páginas públicas. ' +
      '<a href="/cookies.html" style="color:#0C326F;font-weight:700">Saiba mais</a></p>' +
      '<div style="display:flex;flex-wrap:wrap;gap:10px">' +
      '<button type="button" id="sigeia-cookies-aceitar" style="flex:1;min-width:130px;min-height:44px;border:0;border-radius:10px;background:#12A437;color:#fff;font-weight:700;font-size:15px;cursor:pointer">Aceitar</button>' +
      '<button type="button" id="sigeia-cookies-recusar" style="flex:1;min-width:130px;min-height:44px;border:1px solid #0C326F;border-radius:10px;background:#fff;color:#0C326F;font-weight:700;font-size:15px;cursor:pointer">Recusar</button>' +
      '</div>';
    document.body.appendChild(banner);
    document.getElementById('sigeia-cookies-aceitar').addEventListener('click', function () {
      salvar('aceitos'); fecharBanner(); carregarMedicao();
    });
    document.getElementById('sigeia-cookies-recusar').addEventListener('click', function () {
      salvar('recusados'); desligarMedicao(); fecharBanner();
    });
  }

  function rodape() {
    // Termos/Coleta/Cookies so na landing e paginas publicas, nunca na area logada.
    if (areaLogada()) {
      var existente = document.getElementById('sigeia-rodape-legal');
      if (existente) existente.remove();
      return;
    }
    if (document.getElementById('sigeia-rodape-legal')) return;
    var footer = document.createElement('footer');
    footer.id = 'sigeia-rodape-legal';
    footer.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px 18px;justify-content:center;align-items:center;padding:16px;font-family:Arial,Helvetica,sans-serif;font-size:14px';
    footer.innerHTML =
      '<a href="/termos.html" style="color:inherit;font-weight:600">Termos de Serviço e Uso</a>' +
      '<a href="/coleta-de-dados.html" style="color:inherit;font-weight:600">Declaração de Coleta de Dados</a>' +
      '<button type="button" id="sigeia-cookies-reabrir" style="border:0;background:none;padding:0;color:inherit;font:inherit;font-weight:600;text-decoration:underline;cursor:pointer">Cookies</button>';
    document.body.appendChild(footer);
    document.getElementById('sigeia-cookies-reabrir').addEventListener('click', mostrarBanner);
  }

  function iniciar() {
    rodape();
    carregarMedicao();
    if (!escolha()) mostrarBanner();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
