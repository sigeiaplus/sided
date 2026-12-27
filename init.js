// init.js — Ponto de entrada da aplicação
let _inicioEmAndamento = false;

async function iniciarAplicacao() {
  // Sem sessão válida o auth.js já redirecionou para a landing: não inicializa nada
  // (init() leria session.login de uma sessão nula e a tela ficaria presa carregando).
  if (window.__handoffPromise && !(await window.__handoffPromise)) return;
  if (window.__semSessao) return;
  if (_inicioEmAndamento) return;
  _inicioEmAndamento = true;

  const gradeTurmas = document.getElementById('turmas-grid');
  if (gradeTurmas?.querySelector('[data-erro-inicializacao]')) {
    gradeTurmas.innerHTML = '<div class="turma-empty">Carregando turmas...</div>';
  }

  try {
    if (typeof init === 'function') await init();
  } catch (error) {
    console.error('[APP] Falha ao inicializar:', error);
    if (typeof forcarFecharLoading === 'function') forcarFecharLoading();

    const grade = document.getElementById('turmas-grid');
    if (grade) {
      grade.innerHTML = `<div data-erro-inicializacao role="alert" style="padding:20px;text-align:center;color:var(--text-muted);">
        <p style="margin-bottom:12px;">Não foi possível carregar suas turmas: ${String(error?.message||error).replace(/</g,'&lt;')}</p>
        <button class="btn-new" type="button" onclick="iniciarAplicacao()">Tentar novamente</button>
      </div>`;
    } else if (typeof mostrarErro === 'function') {
      mostrarErro('Não foi possível carregar o SIDEGE. Verifique sua conexão e tente novamente.');
    }
  } finally {
    _inicioEmAndamento = false;
  }
}

document.addEventListener('DOMContentLoaded', iniciarAplicacao, { once: true });
