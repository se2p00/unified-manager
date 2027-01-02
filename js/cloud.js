/**
 * Unified Manager - Cloud Sync & Auth-Store Bridge
 * (인증 핵심 로직은 js/auth.js ESM 모듈로 분리되어 있습니다.)
 */

let _lastAppliedAuthKey = null;

/**
 * js/auth.js의 인증 상태 변경을 수신하여 실제 데이터(localStorage) 또는 목업 샌드박스로 전환
 */
async function applyAuthSessionToStore(authSnapshot) {
  const isAuthorized = Boolean(
    authSnapshot &&
    authSnapshot.access &&
    authSnapshot.access.isAuthorizedRealData
  );
  const uid = (authSnapshot && authSnapshot.user && authSnapshot.user.uid) || 'guest';
  const nextKey = `${isAuthorized ? 'real' : 'mock'}:${uid}`;

  // 동일 세션 중복 리로드 방지
  if (_lastAppliedAuthKey === nextKey) {
    if (typeof window.UnifiedAuth !== 'undefined' && typeof window.UnifiedAuth.renderAuthUI === 'function') {
      window.UnifiedAuth.renderAuthUI();
    }
    return;
  }
  _lastAppliedAuthKey = nextKey;

  if (typeof cancelAllInlineEdits === 'function') {
    cancelAllInlineEdits(true);
  }

  if (isAuthorized) {
    isRealDataMode = true;
    let loaded = null;
    try {
      const rawLocal = localStorage.getItem(STORAGE_KEY);
      if (rawLocal) loaded = JSON.parse(rawLocal);
    } catch (e) {}
    if (!loaded) {
      try {
        if (window.notebookAppApi && typeof window.notebookAppApi.getAppState === 'function') {
          loaded = await window.notebookAppApi.getAppState();
        }
      } catch (e) {}
    }
    state = normalizeState(loaded);
    state.role = 'admin';

    let syncChanged = false;
    if (typeof syncCrdReservations === 'function' && syncCrdReservations()) syncChanged = true;
    if (typeof syncRecurringReservations === 'function' && syncRecurringReservations()) syncChanged = true;
    if (syncChanged) {
      await persistState();
    }
  } else {
    const preserveOnce = typeof window !== 'undefined' && Boolean(window.__unifiedPreserveMockStateOnce);
    if (typeof window !== 'undefined') {
      window.__unifiedPreserveMockStateOnce = false;
    }
    const wasAlreadyMock = _lastAppliedAuthKey === null || !isRealDataMode;
    isRealDataMode = false;
    if (!(preserveOnce && wasAlreadyMock && state && typeof state === 'object')) {
      state = createMockSandboxState();
      state.role = 'admin'; // 목업 데이터를 바탕으로 모든 조작 체험 가능 (실제 저장소에는 기록되지 않음)
    }
    if (typeof syncCrdReservations === 'function') syncCrdReservations();
    if (typeof syncRecurringReservations === 'function') syncRecurringReservations();
  }

  if (typeof applyTheme === 'function') applyTheme();
  if (typeof renderAll === 'function') renderAll();
  if (typeof window.UnifiedAuth !== 'undefined' && typeof window.UnifiedAuth.renderAuthUI === 'function') {
    window.UnifiedAuth.renderAuthUI();
  }
}

function toggleFirebaseSync() {
  const cfg = document.querySelector('[data-ref="fbCfgTa"]');
  const doc = document.querySelector('[data-ref="fbDocInp"]');
  if (cfg) state.firebaseConfigText = cfg.value;
  if (doc) state.firebaseDocId = doc.value.trim() || 'main';
  state.firebaseConnected = !state.firebaseConnected;
  persistState();
  renderAll();
  showToast(
    state.firebaseConnected
      ? '클라우드 동기화 설정을 저장했습니다. (추후 Firestore 백업 확장 대비)'
      : '로컬 저장소 모드로 전환했습니다.'
  );
}

function disconnectFirebaseSync() {
  state.firebaseConnected = false;
  persistState();
  renderAll();
  showToast('클라우드 연결 설정을 해제했습니다.');
}

function loadFromCloudSim() {
  if (typeof switchTab === 'function') {
    switchTab('data');
  }
  if (typeof window !== 'undefined' && window.UnifiedDriveBackup && typeof window.UnifiedDriveBackup.refreshBackupList === 'function') {
    window.UnifiedDriveBackup.refreshBackupList();
    return;
  }
  showToast('데이터관리 탭의 Google Drive 백업·복원 카드에서 클라우드 백업을 불러올 수 있습니다.');
}
