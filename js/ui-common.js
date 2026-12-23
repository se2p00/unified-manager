function showToast(msg) {
  const box = document.getElementById('toastBox');
  if (!box) return;
  box.textContent = msg;
  box.classList.add('show');
  clearTimeout(box._timer);
  box._timer = setTimeout(() => box.classList.remove('show'), 2800);
}

function fmtWon(n) {
  const num = Math.round(Number(n) || 0);
  return num.toLocaleString('ko-KR') + '원';
}

function escHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeHtml(str) {
  return escHtml(str);
}


function isAdmin() {
  return state.role === 'admin';
}
function isViewer() {
  return state.role === 'viewer';
}


function toggleTheme() {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  persistState();
}

function applyTheme() {
  if (state.theme === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
  const btn = document.getElementById('themeToggleBtn');
  if (btn) btn.textContent = state.theme === 'dark' ? '라이트모드' : '다크모드';
}

function switchTab(tabName) {
  cancelAllInlineEdits(true);
  currentTab = tabName;
  document.querySelectorAll('.tab-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach(p => {
    p.classList.toggle('active', p.id === `tab-${tabName}`);
  });
  renderAll();
}


function copyTextSafe(txt, label) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(() => showToast(`${label} 클립보드에 복사했습니다.`)).catch(() => showToast(`${label} 텍스트가 화면에 생성되었습니다.`));
  } else {
    showToast(`${label} 텍스트가 생성되었습니다. 아래 상자에서 복사해 주세요.`);
  }
}


function toggleCardCollapse(cardId) {
  if (!state.collapsedCards || typeof state.collapsedCards !== 'object') {
    state.collapsedCards = {};
  }
  state.collapsedCards[cardId] = !state.collapsedCards[cardId];
  persistState();
  renderAll();
}

function wrapCard(tabKey, cardId, title, sub, bodyHtml, rightControlsHtml = '') {
  const isCollapsed = Boolean(state && state.collapsedCards && state.collapsedCards[cardId]);
  const adminDrag = `<span class="drag-handle" title="길게 눌러 드래그로 카드 순서 변경" data-tab="${tabKey}" data-card-id="${cardId}">⋮⋮</span>`;
  const collapseBtn = `<button type="button" class="btn btn-sm btn-sub card-collapse-btn" onclick="toggleCardCollapse('${cardId}')" aria-expanded="${!isCollapsed}" title="${isCollapsed ? '카드 펼치기' : '카드 접어두기'}">${isCollapsed ? '▸ 펼치기' : '▾ 접기'}</button>`;
  return `
    <article class="section-card ${isCollapsed ? 'is-collapsed' : ''}" data-tab="${tabKey}" data-card-id="${cardId}">
      <div class="card-header">
        <div class="card-title-group">
          ${adminDrag}
          <div>
            <h2 class="card-title">${escHtml(title)}</h2>
            ${sub ? `<div class="card-sub">${escHtml(sub)}</div>` : ''}
          </div>
        </div>
        <div class="row">
          ${rightControlsHtml || ''}
          ${collapseBtn}
        </div>
      </div>
      <div class="card-body">
        ${bodyHtml}
      </div>
    </article>
  `;
}


const POOL_TYPES = ['ovd', 'vir', 'syn', 'sub', 'pay', 'ind', 'crd'];
const POOL_TYPE_LABELS = {
  ovd: '기준계좌(ovd)',
  vir: '세부예산(vir)',
  syn: '여력동기화(syn)',
  sub: '보조계좌(sub)',
  pay: '페이머니(pay)',
  ind: '개별풀(ind)',
  crd: '신용카드(crd)'
};
const POOL_KINDS = ['normal', 'limit', 'budget', 'external'];
const POOL_KIND_LABELS = {
  normal: '일반계좌',
  limit: '한도계좌',
  budget: '예산풀',
  external: '외부/카드'
};

function cycleArrayValue(arr, currentVal) {
  if (!Array.isArray(arr) || arr.length === 0) return currentVal;
  const idx = arr.indexOf(currentVal);
  return arr[(idx + 1) % arr.length];
}

let periodEditMode = false;

function cancelAllInlineEdits(skipRender) {
  const hadEdit = Boolean(periodEditMode || dashPoolEditId || dataEditTarget || dataNewForm || logToRecurringDraft || groceryEditingId || (groceryInputMode && groceryInputMode !== 'none'));
  periodEditMode = false;
  dashPoolEditId = null;
  dashPoolDraft = null;
  dataNewForm = null;
  dataEditTarget = null;
  dataDraft = null;
  dataBulkEditPanel = null;
  logToRecurringDraft = null;
  logEditGroceryDrawer = null;
  groceryEditingId = null;
  groceryDraft = null;
  if (groceryInputMode === 'chip') groceryInputMode = 'none';
  if (!skipRender && hadEdit) renderAll();
}

function setupOutsideClickCancel() {
  document.addEventListener('click', (e) => {
    const hasOpen = Boolean(periodEditMode || dashPoolEditId || dataEditTarget || dataNewForm || logToRecurringDraft || groceryEditingId || groceryInputMode === 'chip');
    if (!hasOpen) return;
    if (e.target.closest('#periodBanner, .chip-field, .chip, .chip-cycle, .chip-input-wrap, button, input, select, textarea, label, a, .action-bar')) {
      return;
    }
    cancelAllInlineEdits(false);
  });
}
