function toggleFirebaseSync() {
  const cfg = document.querySelector('[data-ref="fbCfgTa"]');
  const doc = document.querySelector('[data-ref="fbDocInp"]');
  if (cfg) state.firebaseConfigText = cfg.value;
  if (doc) state.firebaseDocId = doc.value.trim() || 'main';
  state.firebaseConnected = !state.firebaseConnected;
  persistState();
  renderAll();
  showToast(state.firebaseConnected ? 'Firebase 클라우드 연동 시뮬레이션을 연결했습니다.' : '로컬 저장소(AppState) 모드로 전환했습니다.');
}


function disconnectFirebaseSync() {
  state.firebaseConnected = false;
  persistState();
  renderAll();
  showToast('클라우드 연결을 해제했습니다.');
}

function loadFromCloudSim() {
  showToast('최신 스냅샷을 클라우드에서 불러왔습니다.');
}
