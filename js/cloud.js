const ADMIN_EMAILS = ['se2p00@gmail.com', 'beeeean499@gmail.com'];

function parseConfigText(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let text = raw.trim();
  try {
    return JSON.parse(text);
  } catch (e1) {
    try {
      // 1. Strip all JS comments (// ... and /* ... */)
      text = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      
      // 2. Extract content between first { and last }
      const firstBrace = text.indexOf('{');
      const lastBrace = text.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
        const objLiteral = text.substring(firstBrace, lastBrace + 1);
        const fn = new Function('return (' + objLiteral + ');');
        const obj = fn();
        if (obj && typeof obj === 'object') return obj;
      }
    } catch (e2) {
      console.error("Failed to parse config text:", e2);
    }
  }
  return null;
}

function getFirebaseConfig() {
  try {
    const cfgTa = document.querySelector('[data-ref="fbCfgTa"]');
    if (cfgTa && cfgTa.value && cfgTa.value.trim()) {
      const parsed = parseConfigText(cfgTa.value);
      if (parsed && parsed.apiKey && parsed.apiKey !== "[REDACTED_API_KEY]" && parsed.apiKey.length > 10) {
        state.firebaseConfigText = cfgTa.value;
        return parsed;
      }
    }
    if (state && state.firebaseConfigText) {
      const parsed = parseConfigText(state.firebaseConfigText);
      if (parsed && parsed.apiKey && parsed.apiKey !== "[REDACTED_API_KEY]" && parsed.apiKey.length > 10) {
        return parsed;
      }
    }
  } catch (e) {
    console.error("Config parse error:", e);
  }
  return null;
}

function getActiveFirebaseApp() {
  if (typeof firebase === 'undefined') return null;
  const cfg = getFirebaseConfig();
  if (!cfg) return null;

  try {
    const targetName = `app_${cfg.appId || cfg.projectId || 'default'}`;
    const existing = firebase.apps.find(a => a.name === targetName);
    if (existing) {
      if (existing.options && existing.options.apiKey === cfg.apiKey) {
        return existing;
      }
      const altName = `${targetName}_${cfg.apiKey.slice(-6)}`;
      const altExisting = firebase.apps.find(a => a.name === altName);
      return altExisting || firebase.initializeApp(cfg, altName);
    }
    if (!firebase.apps.length) {
      return firebase.initializeApp(cfg);
    }
    const defApp = firebase.apps[0];
    if (defApp.options && defApp.options.apiKey === cfg.apiKey && defApp.options.appId === cfg.appId) {
      return defApp;
    }
    return firebase.initializeApp(cfg, targetName);
  } catch (e) {
    console.error("Firebase init error:", e);
    return firebase.apps.length ? firebase.apps[0] : null;
  }
}

function initFirebaseApp() {
  return Boolean(getActiveFirebaseApp());
}

let currentAuthUser = null;

function initGoogleAuthListener(callback) {
  if (typeof firebase === 'undefined' || !firebase.auth) {
    if (typeof callback === 'function') callback(null);
    return;
  }
  const app = getActiveFirebaseApp();
  if (!app) {
    if (typeof callback === 'function') callback(null);
    updateHeaderAuthUI(null);
    return;
  }
  try {
    firebase.auth(app).onAuthStateChanged((user) => {
      currentAuthUser = user;
      if (typeof callback === 'function') callback(user);
      updateHeaderAuthUI(user);
    });
  } catch (e) {
    if (typeof callback === 'function') callback(null);
    updateHeaderAuthUI(null);
  }
}

function loginWithGoogle() {
  if (typeof firebase === 'undefined' || !firebase.auth) {
    showToast('Firebase Auth SDK가 로드되지 않았습니다.');
    return;
  }
  const app = getActiveFirebaseApp();
  if (!app) {
    showToast('설정 탭의 [Firebase Config JSON] 입력란에 파이어베이스 설정을 확인해 주세요.');
    switchTab('settings');
    return;
  }
  const provider = new firebase.auth.GoogleAuthProvider();
  firebase.auth(app).signInWithPopup(provider)
    .then((result) => {
      const user = result.user;
      showToast(`환영합니다, ${user.displayName || user.email}님!`);
      checkAndReloadStateForUser(user);
    })
    .catch((error) => {
      console.error("Google login error:", error);
      showToast(`로그인 실패 [${error.code}]: ${error.message}`);
    });
}

function logoutGoogle() {
  const app = getActiveFirebaseApp();
  if (!app || typeof firebase.auth !== 'function') {
    showToast('로그아웃되었습니다.');
    checkAndReloadStateForUser(null);
    return;
  }
  firebase.auth(app).signOut()
    .then(() => {
      currentAuthUser = null;
      updateHeaderAuthUI(null);
      checkAndReloadStateForUser(null);
      showToast('로그아웃되었습니다. 체험용 목업 모드로 전환합니다.');
    })
    .catch((error) => {
      showToast('로그아웃 실패: ' + error.message);
    });
}

function isAdminUser(user) {
  if (!user || !user.email) return false;
  return ADMIN_EMAILS.includes(user.email.toLowerCase().trim());
}

function checkAndReloadStateForUser(user) {
  const isAdmin = isAdminUser(user);
  if (isAdmin) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        state = normalizeState(JSON.parse(raw));
      } else {
        state = normalizeState(createDefaultState());
      }
    } catch (e) {
      state = normalizeState(createDefaultState());
    }
    state.role = 'admin';
    showToast(`관리자 계정(${user.email})으로 인증되었습니다. 실제 데이터를 로드합니다.`);
  } else {
    state = normalizeState(createMockStateForGuest(user ? user.email : null));
    state.role = 'viewer';
    if (user) {
      showToast(`등록되지 않은 계정(${user.email})입니다. 체험용 목업 모드로 동작합니다.`);
    } else {
      showToast('로그인되지 않았습니다. 체험용 목업 모드로 동작합니다.');
    }
  }
  renderAll();
  updateHeaderAuthUI(user);
}

function createMockStateForGuest(email) {
  const st = createDefaultState();
  st.theme = state ? state.theme : 'light';
  st.logs = st.logs.map(l => Object.assign({}, l, { desc: '[체험용 목업] ' + l.desc }));
  return st;
}

function updateHeaderAuthUI(user) {
  const badge = document.getElementById('headerRoleBadge');
  const authBtnContainer = document.getElementById('authActionContainer');
  
  const isAdmin = isAdminUser(user);
  if (user) {
    if (isAdmin) {
      if (badge) { badge.textContent = `관리자: ${user.email}`; badge.style.background = 'var(--primary-container)'; }
      if (authBtnContainer) authBtnContainer.innerHTML = `<button type="button" class="btn btn-sm btn-outline" onclick="logoutGoogle()">로그아웃</button>`;
    } else {
      if (badge) { badge.textContent = `게스트: ${user.email} (체험)`; badge.style.background = 'var(--surface-variant)'; }
      if (authBtnContainer) authBtnContainer.innerHTML = `<button type="button" class="btn btn-sm" onclick="loginWithGoogle()">관리자 계정 전환</button><button type="button" class="btn btn-sm btn-outline" onclick="logoutGoogle()">로그아웃</button>`;
    }
  } else {
    if (badge) { badge.textContent = `체험 모드 (목업)`; badge.style.background = 'var(--surface-variant)'; }
    if (authBtnContainer) authBtnContainer.innerHTML = `<button type="button" class="btn btn-sm" onclick="loginWithGoogle()">Google 로그인</button>`;
  }
}

function toggleFirebaseSync() {
  const cfg = document.querySelector('[data-ref="fbCfgTa"]');
  const doc = document.querySelector('[data-ref="fbDocInp"]');
  if (cfg) state.firebaseConfigText = cfg.value;
  if (doc) state.firebaseDocId = doc.value.trim() || 'main';
  state.firebaseConnected = !state.firebaseConnected;
  persistState();
  try {
    initFirebaseApp();
  } catch (e) {}
  renderAll();
  showToast(state.firebaseConnected ? 'Firebase 설정 저장 및 클라우드 연동을 연결했습니다.' : '로컬 저장소 모드로 전환했습니다.');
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
