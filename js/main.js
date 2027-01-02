// Long-press drag reorder across all 5 tabs
let dragCtx = null;
function setupGlobalCardLongPressDrag() {
  document.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, input, select, textarea, a')) return;
    const handle = e.target.closest('.drag-handle, .section-card-head');
    if (!handle) return;
    const card = handle.closest('.section-card');
    if (!card) return;
    const tab = card.dataset.tab;
    const cardId = card.dataset.cardId;

    const timer = setTimeout(() => {
      card.classList.add('drag-armed');
      dragCtx = { tab, cardId, card, active: true };
      showToast('카드 순서 이동 모드 활성화 — 원하는 위치로 드래그하세요.');
    }, 320);

    const cancelTimer = () => { clearTimeout(timer); };
    document.addEventListener('pointerup', cancelTimer, { once: true });
    document.addEventListener('pointercancel', cancelTimer, { once: true });
  });

  document.addEventListener('pointermove', (e) => {
    if (!dragCtx || !dragCtx.active) return;
    document.querySelectorAll('.section-card.drag-over').forEach(el => el.classList.remove('drag-over'));
    const elUnder = document.elementFromPoint(e.clientX, e.clientY);
    const overCard = elUnder ? elUnder.closest(`.section-card[data-tab="${dragCtx.tab}"]`) : null;
    if (overCard && overCard !== dragCtx.card) {
      overCard.classList.add('drag-over');
      dragCtx.targetId = overCard.dataset.cardId;
    }
  });

  document.addEventListener('pointerup', () => {
    if (!dragCtx) return;
    document.querySelectorAll('.section-card').forEach(el => {
      el.classList.remove('drag-armed');
      el.classList.remove('drag-over');
    });
    if (dragCtx.active && dragCtx.targetId && dragCtx.targetId !== dragCtx.cardId) {
      const order = state.cardOrder[dragCtx.tab];
      const fromIdx = order.indexOf(dragCtx.cardId);
      const toIdx = order.indexOf(dragCtx.targetId);
      if (fromIdx !== -1 && toIdx !== -1) {
        const [moved] = order.splice(fromIdx, 1);
        order.splice(toIdx, 0, moved);
        persistState();
        renderAll();
        showToast('카드 순서를 변경해 저장했습니다.');
      }
    }
    dragCtx = null;
  });
}


let poolDragCtx = null;
let justDraggedPool = false;
function setupDashboardPoolLongPressDrag() {
  document.addEventListener('pointerdown', (e) => {
    if (typeof isAdmin === 'function' && !isAdmin()) return;
    if (typeof dashPoolEditId !== 'undefined' && dashPoolEditId) return;
    if (e.target.closest('button, input, select, textarea, a, .inline-chip-editor')) return;
    const poolEl = e.target.closest('#stack-dashboard [data-pool-id]');
    if (!poolEl) return;
    const poolId = poolEl.dataset.poolId;
    const group = poolEl.dataset.poolGroup;
    if (!poolId || !group) return;

    const timer = setTimeout(() => {
      poolEl.classList.add('pool-drag-armed');
      poolDragCtx = { poolId, group, el: poolEl, targetId: null, active: true };
      showToast('풀 순서 이동 모드 — 원하는 위치로 드래그하세요.');
    }, 320);

    const cancelTimer = () => { clearTimeout(timer); };
    document.addEventListener('pointerup', cancelTimer, { once: true });
    document.addEventListener('pointercancel', cancelTimer, { once: true });
  });

  document.addEventListener('pointermove', (e) => {
    if (!poolDragCtx || !poolDragCtx.active) return;
    e.preventDefault();
    document.querySelectorAll('#stack-dashboard .pool-drag-over').forEach(el => el.classList.remove('pool-drag-over'));
    const elUnder = document.elementFromPoint(e.clientX, e.clientY);
    const overEl = elUnder ? elUnder.closest(`#stack-dashboard [data-pool-group="${poolDragCtx.group}"]`) : null;
    if (overEl && overEl !== poolDragCtx.el) {
      overEl.classList.add('pool-drag-over');
      poolDragCtx.targetId = overEl.dataset.poolId;
    }
  }, { passive: false });

  document.addEventListener('pointerup', () => {
    if (!poolDragCtx) return;
    document.querySelectorAll('#stack-dashboard [data-pool-id]').forEach(el => {
      el.classList.remove('pool-drag-armed');
      el.classList.remove('pool-drag-over');
    });
    if (poolDragCtx.active) {
      justDraggedPool = true;
      setTimeout(() => { justDraggedPool = false; }, 250);
      if (poolDragCtx.targetId && poolDragCtx.targetId !== poolDragCtx.poolId) {
        const fromIdx = state.pools.findIndex(p => p.id === poolDragCtx.poolId);
        const toIdx = state.pools.findIndex(p => p.id === poolDragCtx.targetId);
        if (fromIdx !== -1 && toIdx !== -1) {
          const [moved] = state.pools.splice(fromIdx, 1);
          state.pools.splice(toIdx, 0, moved);
          persistState();
          renderAll();
          showToast('풀 순서를 변경해 저장했습니다.');
        }
      }
    }
    poolDragCtx = null;
  });
}

let _authUnsubscribe = null;

function bindAuthModuleSubscription() {
  if (_authUnsubscribe) return;
  if (typeof window !== 'undefined' && window.UnifiedAuth && typeof window.UnifiedAuth.onAuthChange === 'function') {
    _authUnsubscribe = window.UnifiedAuth.onAuthChange((snapshot) => {
      if (typeof applyAuthSessionToStore === 'function') {
        applyAuthSessionToStore(snapshot);
      }
    });
  }
}

async function initApp() {
  // 인증 확인 전 초기 부팅 시에는 안전한 목업 샌드박스 모드로 즉시 시작 (실제 로컬 데이터 노출/덮어쓰기 방지)
  isRealDataMode = false;
  state = typeof createMockSandboxState === 'function'
    ? createMockSandboxState()
    : normalizeState(createDefaultState());
  state.role = 'admin';

  if (typeof syncCrdReservations === 'function') syncCrdReservations();
  if (typeof syncRecurringReservations === 'function') syncRecurringReservations();

  applyTheme();
  setupGlobalCardLongPressDrag();
  setupDashboardPoolLongPressDrag();
  setupOutsideClickCancel();
  renderAll();
  startRealtimeClock();

  // ESM 인증 모듈(js/auth.js) 구독 연결 (모듈 로드 순서와 무관하게 안전 연결)
  bindAuthModuleSubscription();
  window.addEventListener('unified-auth-module-loaded', bindAuthModuleSubscription, { once: true });

  if (window.notebookAppApi && typeof window.notebookAppApi.notifyAppReady === 'function') {
    window.notebookAppApi.notifyAppReady();
  }
}

window.addEventListener('DOMContentLoaded', initApp);

let _clockLastMin = '';
let _clockLastYmd = '';
let _clockTimerId = null;

function startRealtimeClock() {
  if (_clockTimerId) clearInterval(_clockTimerId);
  _clockLastMin = getCurrentTimestampMin();
  _clockLastYmd = getCurrentYmd();
  if (typeof updateTimeStatusBanner === 'function') updateTimeStatusBanner();
  _clockTimerId = setInterval(() => {
    const nowMin = getCurrentTimestampMin();
    const nowYmd = getCurrentYmd();
    if (nowYmd !== _clockLastYmd) {
      _clockLastYmd = nowYmd;
      _clockLastMin = nowMin;
      let changed = false;
      if (typeof syncCrdReservations === 'function' && syncCrdReservations()) changed = true;
      if (typeof syncRecurringReservations === 'function' && syncRecurringReservations()) changed = true;
      if (changed) persistState();
      renderAll();
    } else if (nowMin !== _clockLastMin) {
      _clockLastMin = nowMin;
      if (typeof updateTimeStatusBanner === 'function') updateTimeStatusBanner();
    }
  }, 1000);
}
