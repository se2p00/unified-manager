/**
 * Unified Manager - Firebase Authentication Module (CDN ESM)
 *
 * 확장 고려 설계:
 * 1. Firestore 기반 사용자 초대 및 권한 차등 부여 (setCustomRoleResolver 훅)
 * 2. Google Drive 백업 연동 (DRIVE_FILE_SCOPE 및 requestGoogleDriveToken 헬퍼)
 * 3. Android / iOS 통합 빌드 (Capacitor 등 네이티브 인증 어댑터 setNativeAuthAdapter 및 Redirect 폴백)
 */

import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  reauthenticateWithPopup,
  reauthenticateWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getAnalytics,
  isSupported as isAnalyticsSupported
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-analytics.js";

export const FIREBASE_CONFIG = Object.freeze({
  apiKey: "AIzaSyCEypw1SU4PM2JEDq0pAd97-lTs62xQ6uk",
  authDomain: "gen-lang-client-0445661123.firebaseapp.com",
  projectId: "gen-lang-client-0445661123",
  storageBucket: "gen-lang-client-0445661123.firebasestorage.app",
  messagingSenderId: "65769781016",
  appId: "1:65769781016:web:1fb5395726e2a6eb2ed06d",
  measurementId: "G-7Z4TPQ16D4"
});

export const ADMIN_EMAILS = Object.freeze([
  "se2p00@gmail.com",
  "beeeean499@gmail.com"
]);

export const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
export const DRIVE_OAUTH_SCOPES = Object.freeze([
  "email",
  DRIVE_FILE_SCOPE
]);

const DRIVE_REDIRECT_PENDING_KEY = "unified_drive_redirect_pending_v1";

let firebaseApp = null;
let firebaseAuth = null;
let firebaseAnalytics = null;

let currentUser = null;
let currentAccess = {
  isAuthenticated: false,
  isAuthorizedRealData: false,
  role: "admin",
  modeLabel: "체험 모드 (목업)",
  source: "default-mock"
};
let lastAuthError = null;
let authReady = false;
let lastOAuthAccessToken = null;

// 확장용 플러그인 훅 (추후 Firestore 권한 조회 / 모바일 네이티브 브릿지 주입용)
let customRoleResolver = null;
let nativeAuthAdapter = null;
let nativeDriveAuthAdapter = null;
const authSubscribers = new Set();

/**
 * Firebase App, Auth 및 지원 환경에서의 안전한 Analytics 초기화
 */
function ensureFirebaseInitialized() {
  if (firebaseApp && firebaseAuth) {
    return { app: firebaseApp, auth: firebaseAuth };
  }
  firebaseApp = getApps().length > 0 ? getApp() : initializeApp(FIREBASE_CONFIG);
  firebaseAuth = getAuth(firebaseApp);
  firebaseAuth.languageCode = "ko";

  initAnalyticsSafely(firebaseApp);
  return { app: firebaseApp, auth: firebaseAuth };
}

/**
 * Analytics는 HTTPS(또는 localhost) 브라우저 지원 환경에서만 예외 없이 초기화
 */
async function initAnalyticsSafely(app) {
  if (!FIREBASE_CONFIG.measurementId || firebaseAnalytics) return null;
  try {
    if (typeof window === "undefined" || typeof document === "undefined") return null;
    const proto = window.location && window.location.protocol;
    const host = window.location && window.location.hostname;
    const isAllowedOrigin =
      proto === "https:" || host === "localhost" || host === "127.0.0.1";
    if (!isAllowedOrigin) return null;

    const supported = await isAnalyticsSupported();
    if (supported) {
      firebaseAnalytics = getAnalytics(app);
      return firebaseAnalytics;
    }
  } catch (err) {
    // 광고 차단기, 서드파티 쿠키 제한, WebView 미지원 환경에서도 앱 동작에 영향을 주지 않음
    console.info("[Auth] Firebase Analytics 초기화 건너뜀:", err && err.message ? err.message : err);
  }
  return null;
}

/**
 * Firebase Auth 에러 코드를 사용자 친화적인 한국어 안내 메시지로 변환
 */
export function mapFirebaseAuthError(error) {
  const code = (error && error.code) ? String(error.code) : "auth/unknown";
  const rawMessage = (error && error.message) ? String(error.message) : "알 수 없는 인증 오류가 발생했습니다.";
  const currentDomain = (typeof window !== "undefined" && window.location && window.location.hostname)
    ? window.location.hostname
    : "se2p00.github.io";

  switch (code) {
    case "auth/popup-blocked":
      return {
        code,
        title: "로그인 팝업이 차단되었습니다",
        message: "브라우저 설정에서 팝업 차단을 해제하거나, 아래 [리다이렉트 로그인] 버튼을 눌러 로그인해 주세요.",
        canFallbackRedirect: true
      };
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return {
        code,
        title: "로그인이 취소되었습니다",
        message: "Google 계정 선택 창이 닫혀 로그인이 완료되지 않았습니다. 다시 시도하려면 Google 로그인 버튼을 눌러 주세요.",
        canFallbackRedirect: false
      };
    case "auth/unauthorized-domain":
      return {
        code,
        title: "승인되지 않은 도메인입니다",
        message: `현재 도메인(${currentDomain})이 Firebase에 등록되어 있지 않습니다. Firebase 콘솔 > Authentication > 설정 > 승인된 도메인에 '${currentDomain}'을(를) 추가해 주세요.`,
        canFallbackRedirect: false
      };
    case "auth/operation-not-allowed":
      return {
        code,
        title: "Google 로그인이 비활성화되어 있습니다",
        message: "Firebase 콘솔 > Authentication > Sign-in method 메뉴에서 'Google' 제공업체를 사용 설정(Enable)해 주세요.",
        canFallbackRedirect: false
      };
    case "auth/network-request-failed":
      return {
        code,
        title: "네트워크 연결 오류",
        message: "인증 서버와 통신할 수 없습니다. 인터넷 연결 상태 또는 브라우저의 추적/광고 차단 설정을 확인해 주세요.",
        canFallbackRedirect: false
      };
    case "auth/user-disabled":
      return {
        code,
        title: "비활성화된 계정입니다",
        message: "해당 계정은 관리자에 의해 비활성화되었습니다.",
        canFallbackRedirect: false
      };
    case "auth/operation-not-supported-in-this-environment":
      return {
        code,
        title: "현재 웹뷰/환경에서 팝업·스토리지 인증이 제한됩니다",
        message: "Acode 미리보기 또는 로컬(file://) 웹뷰에서는 Google OAuth 팝업이 차단될 수 있습니다. HTTPS 주소(GitHub Pages)를 Chrome/Safari 브라우저에서 열거나 네이티브 인증 브릿지를 사용해 주세요.",
        canFallbackRedirect: false
      };
    case "auth/web-storage-unsupported":
      return {
        code,
        title: "브라우저 웹 스토리지(쿠키)가 비활성화되어 있습니다",
        message: "웹뷰 또는 브라우저 설정에서 쿠키 및 사이트 데이터(DOM Storage) 허용을 켜 주세요.",
        canFallbackRedirect: false
      };
    case "auth/user-mismatch":
      return {
        code,
        title: "선택한 Google 계정이 현재 로그인 계정과 다릅니다",
        message: "현재 로그인된 계정과 동일한 계정을 선택하거나 [다른 계정으로 Drive 연결]을 이용해 주세요.",
        canFallbackRedirect: false
      };
    case "auth/api-key-not-valid":
    case "auth/invalid-api-key":
      return {
        code,
        title: "Firebase API 키 확인 필요",
        message: "Firebase 웹 API 키가 유효하지 않거나 도메인/API 제한(Identity Toolkit API)에 의해 차단되었습니다.",
        canFallbackRedirect: false
      };
    default:
      if (rawMessage.toLowerCase().includes("disallowed_useragent")) {
        return {
          code: "auth/disallowed-useragent",
          title: "인앱 웹뷰(WebView) Google OAuth 보안 제한",
          message: "Google 보안 정책상 임베디드 웹뷰에서는 OAuth 로그인이 제한됩니다. 시스템 브라우저(Chrome/Safari)에서 열거나 Android/iOS 네이티브 인증 어댑터를 사용해 주세요.",
          canFallbackRedirect: false
        };
      }
      if (code.includes("api-key-not-valid")) {
        return {
          code,
          title: "Firebase API 키 확인 필요",
          message: "Firebase 웹 API 키가 유효하지 않거나 Google Cloud 콘솔의 API 키 제한 설정에 막혀 있습니다.",
          canFallbackRedirect: false
        };
      }
      return {
        code,
        title: "Google 로그인 실패",
        message: `${rawMessage} (${code})`,
        canFallbackRedirect: false
      };
  }
}

/**
 * 사용자 권한 판별 (기본 관리자 이메일 체크 + 추후 Firestore Role Resolver 확장 지원)
 */
export async function resolveUserAccess(user) {
  if (!user) {
    return {
      isAuthenticated: false,
      isAuthorizedRealData: false,
      role: "admin",
      modeLabel: "체험 모드 (목업)",
      source: "guest-mock"
    };
  }

  // 추후 Firestore(users/{uid} 또는 초대 목록) 권한 리졸버가 등록된 경우 우선 위임
  if (typeof customRoleResolver === "function") {
    try {
      const resolved = await customRoleResolver(user);
      if (resolved && typeof resolved === "object") {
        return resolved;
      }
    } catch (err) {
      console.warn("[Auth] Custom role resolver 실패, 기본 이메일 검증으로 폴백:", err);
    }
  }

  const email = String(user.email || "").toLowerCase().trim();
  const isOwnerAdmin = ADMIN_EMAILS.includes(email);

  if (isOwnerAdmin) {
    return {
      isAuthenticated: true,
      isAuthorizedRealData: true,
      role: "admin",
      modeLabel: "관리자 (실제 데이터)",
      source: "admin-whitelist"
    };
  }

  return {
    isAuthenticated: true,
    isAuthorizedRealData: false,
    role: "admin",
    modeLabel: "게스트 (목업 체험)",
    source: "non-admin-mock"
  };
}

function buildGoogleProvider(options = {}) {
  const provider = new GoogleAuthProvider();
  const scopes = Array.isArray(options.scopes) ? options.scopes : [];
  scopes.forEach((scope) => {
    if (scope) provider.addScope(scope);
  });
  const customParams = {
    prompt: options.prompt || "select_account"
  };
  if (options.loginHint) {
    customParams.login_hint = options.loginHint;
  }
  if (options.includeGrantedScopes) {
    customParams.include_granted_scopes = "true";
  }
  provider.setCustomParameters(customParams);
  return provider;
}

/**
 * Google 로그인 실행 (기본 Popup, 모바일/네이티브 어댑터 또는 Redirect 옵션 지원)
 */
export async function loginWithGoogle(options = {}) {
  clearAuthError(true);
  try {
    if (nativeAuthAdapter && typeof nativeAuthAdapter.signInWithGoogle === "function") {
      return await nativeAuthAdapter.signInWithGoogle(options);
    }

    const { auth } = ensureFirebaseInitialized();
    const provider = buildGoogleProvider(options);

    if (options.useRedirect) {
      await signInWithRedirect(auth, provider);
      return null;
    }

    const result = await signInWithPopup(auth, provider);
    if (typeof window.showToast === "function" && result.user) {
      window.showToast(`환영합니다, ${result.user.displayName || result.user.email}님!`);
    }
    return result.user;
  } catch (err) {
    console.error("[Auth] Google sign-in error:", err);
    const mapped = mapFirebaseAuthError(err);
    lastAuthError = mapped;
    renderAuthUI();
    if (typeof window.showToast === "function") {
      window.showToast(`${mapped.title}: ${mapped.message}`);
    }
    return null;
  }
}

export function loginWithGoogleRedirect(options = {}) {
  return loginWithGoogle(Object.assign({}, options, { useRedirect: true }));
}

/**
 * 기존 Google 앱 로그인 세션과 분리된 Google Drive 전용 OAuth accessToken 획득 헬퍼
 * - 범위: email 및 https://www.googleapis.com/auth/drive.file
 * - 이미 앱에 로그인된 사용자가 있으면 reauthenticateWithPopup을 우선 사용하여 기존 세션을 교체하지 않음
 * - 모바일/네이티브 빌드에서는 setNativeDriveAuthAdapter로 주입된 어댑터 우선 호출
 */
export async function requestGoogleDriveToken(options = {}) {
  const scopes = [...DRIVE_OAUTH_SCOPES];

  if (nativeDriveAuthAdapter && typeof nativeDriveAuthAdapter.requestDriveToken === "function") {
    const nativeRes = await nativeDriveAuthAdapter.requestDriveToken({
      scopes,
      forceConsent: Boolean(options.forceConsent)
    });
    if (nativeRes && nativeRes.accessToken) {
      lastOAuthAccessToken = nativeRes.accessToken;
      const payload = {
        accessToken: nativeRes.accessToken,
        expiresIn: Number(nativeRes.expiresIn) > 0 ? Number(nativeRes.expiresIn) : 3540,
        obtainedAt: Date.now(),
        email: nativeRes.email || (currentUser && currentUser.email) || "",
        uid: (currentUser && currentUser.uid) || "",
        scopes: Array.isArray(nativeRes.scopes) ? nativeRes.scopes : scopes,
        source: "native-adapter"
      };
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("unified-drive-token-received", { detail: payload }));
      }
      return payload;
    }
    throw new Error("네이티브 Drive 인증 어댑터에서 유효한 accessToken을 반환하지 않았습니다.");
  }

  const { auth } = ensureFirebaseInitialized();
  const activeUser = auth.currentUser;
  const preferSameUser = Boolean(activeUser && activeUser.email && !options.selectAccount);
  const provider = buildGoogleProvider({
    scopes,
    prompt: options.prompt || (options.forceConsent ? "consent" : (preferSameUser ? "consent" : "select_account")),
    loginHint: preferSameUser ? activeUser.email : undefined,
    includeGrantedScopes: true
  });

  if (options.useRedirect) {
    try {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.setItem(DRIVE_REDIRECT_PENDING_KEY, "1");
      }
    } catch (e) {}
    if (activeUser && preferSameUser) {
      await reauthenticateWithRedirect(activeUser, provider);
    } else {
      if (typeof window !== "undefined" && !activeUser) {
        window.__unifiedPreserveMockStateOnce = true;
      }
      await signInWithRedirect(auth, provider);
    }
    return null;
  }

  let result;
  if (activeUser && preferSameUser) {
    try {
      result = await reauthenticateWithPopup(activeUser, provider);
    } catch (reauthErr) {
      if (reauthErr && reauthErr.code === "auth/user-mismatch" && options.allowAccountSwitch) {
        result = await signInWithPopup(auth, provider);
      } else {
        throw reauthErr;
      }
    }
  } else {
    if (typeof window !== "undefined" && !activeUser) {
      window.__unifiedPreserveMockStateOnce = true;
    }
    try {
      result = await signInWithPopup(auth, provider);
    } catch (popupErr) {
      if (typeof window !== "undefined") {
        window.__unifiedPreserveMockStateOnce = false;
      }
      throw popupErr;
    }
  }

  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = (credential && credential.accessToken) || null;
  if (!token) {
    const noTokenErr = new Error("Google OAuth 응답에서 Drive accessToken을 획득하지 못했습니다.");
    noTokenErr.code = "drive/empty-access-token";
    throw noTokenErr;
  }

  lastOAuthAccessToken = token;
  const payload = {
    accessToken: token,
    expiresIn: 3540,
    obtainedAt: Date.now(),
    email: (result.user && result.user.email) || (activeUser && activeUser.email) || "",
    uid: (result.user && result.user.uid) || (activeUser && activeUser.uid) || "",
    scopes,
    source: activeUser && preferSameUser ? "firebase-reauth-popup" : "firebase-popup"
  };

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("unified-drive-token-received", { detail: payload }));
  }
  return payload;
}

export function clearDriveTokenHint() {
  lastOAuthAccessToken = null;
}

export function setNativeDriveAuthAdapter(adapter) {
  nativeDriveAuthAdapter = adapter;
}

/**
 * 로그아웃 실행
 */
export async function logoutGoogle() {
  clearAuthError(true);
  try {
    if (nativeAuthAdapter && typeof nativeAuthAdapter.signOut === "function") {
      await nativeAuthAdapter.signOut();
    } else {
      const { auth } = ensureFirebaseInitialized();
      await signOut(auth);
    }
    lastOAuthAccessToken = null;
    if (typeof window.showToast === "function") {
      window.showToast("로그아웃되었습니다. 안전한 체험용 목업 모드로 전환합니다.");
    }
  } catch (err) {
    console.error("[Auth] Sign-out error:", err);
    const mapped = mapFirebaseAuthError(err);
    lastAuthError = mapped;
    renderAuthUI();
    if (typeof window.showToast === "function") {
      window.showToast(`로그아웃 오류: ${mapped.message}`);
    }
  }
}

export function clearAuthError(skipRender = false) {
  lastAuthError = null;
  if (!skipRender) renderAuthUI();
}

export function copyCurrentUserUid() {
  if (!currentUser || !currentUser.uid) return;
  if (typeof window.copyTextSafe === "function") {
    window.copyTextSafe(currentUser.uid, "사용자 UID");
  } else if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(currentUser.uid);
  }
}

function escapeSafe(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function shortenUid(uid) {
  const s = String(uid || "");
  if (s.length <= 12) return s;
  return `${s.slice(0, 6)}…${s.slice(-4)}`;
}

/**
 * 상단 헤더 버튼, 권한 배지, 계정 정보(이름·이메일·UID) 상태 바 및 오류 배너 렌더링
 */
export function renderAuthUI() {
  if (typeof document === "undefined") return;

  const authBtnContainer = document.getElementById("authActionContainer");
  const roleBadge = document.getElementById("headerRoleBadge");
  const statusBar = document.getElementById("authStatusBar");
  const errorBanner = document.getElementById("authErrorBanner");

  // 1) 상단 헤더 버튼 & 권한 배지
  if (authBtnContainer) {
    if (!authReady) {
      authBtnContainer.innerHTML = `<span class="muted" style="font-size:0.78rem;">인증 확인 중…</span>`;
    } else if (currentUser) {
      const switchBtn = !currentAccess.isAuthorizedRealData
        ? `<button type="button" class="btn btn-sm" onclick="loginWithGoogle({ prompt: 'select_account' })">계정 전환</button>`
        : "";
      authBtnContainer.innerHTML = `
        ${switchBtn}
        <button type="button" class="btn btn-sm btn-outline" onclick="logoutGoogle()">로그아웃</button>
      `;
    } else {
      authBtnContainer.innerHTML = `
        <button type="button" class="btn btn-sm" onclick="loginWithGoogle()">Google 로그인</button>
      `;
    }
  }

  if (roleBadge) {
    const appRoleLabels = {
      admin: "어드민",
      interactive: "인터랙티브",
      viewer: "뷰어"
    };
    const currentAppRole = (typeof state !== "undefined" && state && state.role)
      ? appRoleLabels[state.role] || state.role
      : "어드민";

    if (currentAccess.isAuthorizedRealData) {
      roleBadge.textContent = `실제 데이터 · ${currentAppRole}`;
      roleBadge.dataset.authMode = "real";
    } else {
      roleBadge.textContent = `체험 목업 · ${currentAppRole}`;
      roleBadge.dataset.authMode = "mock";
    }
  }

  // 2) 이름 · 이메일 · UID 표시 상태 바
  if (statusBar) {
    if (!authReady) {
      statusBar.innerHTML = `
        <div class="auth-status-inner is-guest">
          <span class="auth-dot"></span>
          <span>Firebase 인증 세션을 확인하고 있습니다…</span>
        </div>
      `;
    } else if (currentUser) {
      const name = currentUser.displayName || "이름 미설정";
      const email = currentUser.email || "이메일 없음";
      const uid = currentUser.uid || "-";
      const avatarHtml = currentUser.photoURL
        ? `<img class="auth-avatar" src="${escapeSafe(currentUser.photoURL)}" alt="" referrerpolicy="no-referrer">`
        : `<span class="auth-avatar-fallback">${escapeSafe(name.slice(0, 1).toUpperCase())}</span>`;
      const modePillHtml = currentAccess.isAuthorizedRealData
        ? `<span class="badge badge-ok">실제 데이터 연동됨</span>`
        : `<span class="badge badge-warn">목업 체험 모드 (로컬 실제 데이터 보호됨)</span>`;

      statusBar.innerHTML = `
        <div class="auth-status-inner ${currentAccess.isAuthorizedRealData ? "is-admin" : "is-guest-auth"}">
          <div class="auth-user-meta">
            ${avatarHtml}
            <span class="auth-meta-item"><strong>${escapeSafe(name)}</strong></span>
            <span class="auth-sep">·</span>
            <span class="auth-meta-item">${escapeSafe(email)}</span>
            <span class="auth-sep">·</span>
            <button type="button" class="auth-uid-chip" onclick="copyAuthUid()" title="클릭하여 전체 UID 복사: ${escapeSafe(uid)}">
              UID: ${escapeSafe(shortenUid(uid))} 📋
            </button>
          </div>
          <div class="auth-mode-meta">
            ${modePillHtml}
          </div>
        </div>
      `;
    } else {
      statusBar.innerHTML = `
        <div class="auth-status-inner is-guest">
          <div class="auth-user-meta">
            <span class="auth-dot"></span>
            <span><strong>비로그인 상태</strong> · 샘플 목업 데이터로 자유롭게 체험할 수 있으며, 관리자 Google 로그인 시 실제 데이터가 로드됩니다.</span>
          </div>
          <div class="auth-mode-meta">
            <span class="badge badge-neutral">목업 샌드박스</span>
          </div>
        </div>
      `;
    }
  }

  // 3) 로그인 오류 배너
  if (errorBanner) {
    if (!lastAuthError) {
      errorBanner.style.display = "none";
      errorBanner.innerHTML = "";
    } else {
      const redirectBtnHtml = lastAuthError.canFallbackRedirect
        ? `<button type="button" class="btn btn-sm" onclick="loginWithGoogleRedirect()">리다이렉트로 로그인</button>`
        : "";
      errorBanner.style.display = "block";
      errorBanner.innerHTML = `
        <div class="auth-error-inner" role="alert">
          <div class="auth-error-text">
            <strong>⚠️ ${escapeSafe(lastAuthError.title)}</strong>
            <span>${escapeSafe(lastAuthError.message)}</span>
          </div>
          <div class="row" style="gap:6px;">
            ${redirectBtnHtml}
            <button type="button" class="btn btn-sm btn-sub" onclick="dismissAuthError()">닫기</button>
          </div>
        </div>
      `;
    }
  }
}

function notifySubscribers() {
  const snapshot = getAuthSnapshot();
  authSubscribers.forEach((cb) => {
    try {
      cb(snapshot);
    } catch (e) {
      console.error("[Auth] Subscriber callback error:", e);
    }
  });
}

export function getAuthSnapshot() {
  return {
    ready: authReady,
    user: currentUser
      ? {
          uid: currentUser.uid,
          displayName: currentUser.displayName || "",
          email: currentUser.email || "",
          photoURL: currentUser.photoURL || "",
          emailVerified: Boolean(currentUser.emailVerified)
        }
      : null,
    access: Object.assign({}, currentAccess),
    error: lastAuthError ? Object.assign({}, lastAuthError) : null,
    projectId: FIREBASE_CONFIG.projectId,
    authDomain: FIREBASE_CONFIG.authDomain,
    hasDriveToken: Boolean(lastOAuthAccessToken)
  };
}

export function onAuthChange(callback) {
  if (typeof callback !== "function") return () => {};
  authSubscribers.add(callback);
  if (authReady) {
    callback(getAuthSnapshot());
  }
  return () => authSubscribers.delete(callback);
}

export function setCustomRoleResolver(resolverFn) {
  customRoleResolver = resolverFn;
}

export function setNativeAuthAdapter(adapter) {
  nativeAuthAdapter = adapter;
}

/**
 * 모듈 부트스트랩: 리다이렉트 결과 회수 및 실시간 세션 리스너 시작
 */
async function bootstrapAuth() {
  try {
    const { auth } = ensureFirebaseInitialized();

    // 리다이렉트 로그인 및 Drive 권한 리다이렉트 복귀 시 결과 및 에러 처리
    getRedirectResult(auth)
      .then((result) => {
        let wasDriveRedirect = false;
        try {
          if (typeof sessionStorage !== "undefined") {
            wasDriveRedirect = sessionStorage.getItem(DRIVE_REDIRECT_PENDING_KEY) === "1";
            sessionStorage.removeItem(DRIVE_REDIRECT_PENDING_KEY);
          }
        } catch (e) {}

        if (result && result.user) {
          const cred = GoogleAuthProvider.credentialFromResult(result);
          if (wasDriveRedirect && cred && cred.accessToken) {
            lastOAuthAccessToken = cred.accessToken;
            const payload = {
              accessToken: cred.accessToken,
              expiresIn: 3540,
              obtainedAt: Date.now(),
              email: result.user.email || "",
              uid: result.user.uid || "",
              scopes: [...DRIVE_OAUTH_SCOPES],
              source: "firebase-redirect"
            };
            if (typeof window !== "undefined") {
              window.dispatchEvent(new CustomEvent("unified-drive-token-received", { detail: payload }));
            }
            if (typeof window.showToast === "function") {
              window.showToast("Google Drive 백업 권한이 연결되었습니다.");
            }
          } else if (typeof window.showToast === "function") {
            window.showToast(`환영합니다, ${result.user.displayName || result.user.email}님!`);
          }
        }
      })
      .catch((err) => {
        try {
          if (typeof sessionStorage !== "undefined") {
            sessionStorage.removeItem(DRIVE_REDIRECT_PENDING_KEY);
          }
        } catch (e) {}
        console.error("[Auth] Redirect sign-in error:", err);
        lastAuthError = mapFirebaseAuthError(err);
        renderAuthUI();
      });

    onAuthStateChanged(auth, async (user) => {
      currentUser = user || null;
      currentAccess = await resolveUserAccess(currentUser);
      authReady = true;
      renderAuthUI();
      notifySubscribers();
    });
  } catch (err) {
    console.error("[Auth] Bootstrap failed:", err);
    authReady = true;
    lastAuthError = mapFirebaseAuthError(err);
    renderAuthUI();
    notifySubscribers();
  }
}

// 기존 일반 스크립트(non-module)와의 호환을 위한 전역 브릿지 노출
const UnifiedAuthAPI = {
  FIREBASE_CONFIG,
  ADMIN_EMAILS,
  DRIVE_FILE_SCOPE,
  DRIVE_OAUTH_SCOPES,
  loginWithGoogle,
  loginWithGoogleRedirect,
  logoutGoogle,
  requestGoogleDriveToken,
  clearDriveTokenHint,
  getAuthSnapshot,
  onAuthChange,
  renderAuthUI,
  clearAuthError,
  copyCurrentUserUid,
  setCustomRoleResolver,
  setNativeAuthAdapter,
  setNativeDriveAuthAdapter,
  mapFirebaseAuthError,
  isRealDataAuthorized: () => Boolean(currentAccess && currentAccess.isAuthorizedRealData)
};

if (typeof window !== "undefined") {
  window.UnifiedAuth = UnifiedAuthAPI;
  window.loginWithGoogle = loginWithGoogle;
  window.loginWithGoogleRedirect = loginWithGoogleRedirect;
  window.logoutGoogle = logoutGoogle;
  window.copyAuthUid = copyCurrentUserUid;
  window.dismissAuthError = () => clearAuthError(false);

  bootstrapAuth();
  window.dispatchEvent(new CustomEvent("unified-auth-module-loaded"));
}
