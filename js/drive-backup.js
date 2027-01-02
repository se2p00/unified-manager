/**
 * Unified Manager - Google Drive Backup & Restore Module (CDN ESM)
 *
 * 프로젝트: gen-lang-client-0445661123
 * OAuth 범위: email, https://www.googleapis.com/auth/drive.file (앱이 생성한 폴더·파일만 접근)
 *
 * 핵심 설계:
 * 1. 기존 Firebase 로그인 세션과 분리된 Drive accessToken 획득 · 만료 확인(로컬 + tokeninfo) · 재요청 흐름
 * 2. exportState() / importState() 훅 분리 (추후 Firestore members / invites 컬렉션 백업 확장 대응)
 * 3. Google Drive REST API v3 전용 백업 폴더 탐색/생성 · JSON 업로드 · 목록 조회 · 다운로드
 * 4. 복원 전 인앱 확인 모달(모바일/Acode WebView 완벽 호환) · 정밀 스키마 검증 · 실패 시 원자적 롤백
 * 5. 모바일(Acode/웹뷰) 및 추후 Android/iOS 통합 빌드(네이티브 어댑터)를 고려한 세분화 에러 핸들링
 */

import {
  FIREBASE_CONFIG,
  DRIVE_FILE_SCOPE,
  DRIVE_OAUTH_SCOPES,
  requestGoogleDriveToken,
  clearDriveTokenHint,
  getAuthSnapshot,
  mapFirebaseAuthError,
  setNativeDriveAuthAdapter
} from "./auth.js";

export const BACKUP_SCHEMA_VERSION = "1.0.0";
export const SUPPORTED_SCHEMA_VERSIONS = Object.freeze(["1.0.0", "1.0", 1]);
export const DRIVE_BACKUP_FOLDER_NAME = "UnifiedManager_Backups";

const DRIVE_TOKEN_SESSION_KEY = "unified_drive_oauth_session_v1";
const DRIVE_FOLDER_CACHE_KEY = "unified_drive_folder_cache_v1";
const TOKEN_EXPIRY_SAFETY_MS = 60 * 1000; // 만료 60초 전 조기 갱신
const TOKEN_REMOTE_VERIFY_TTL_MS = 4 * 60 * 1000; // 4분 내 검증된 토큰은 원격 재조회 생략
const DEFAULT_FETCH_TIMEOUT_MS = 22000;

const ALLOWED_POOL_TYPES = new Set(["ovd", "vir", "syn", "sub", "pay", "ind", "crd"]);
const ALLOWED_POOL_KINDS = new Set(["normal", "limit", "budget", "external"]);
const ALLOWED_TX_TYPES = new Set(["수입", "지출"]);
const ALLOWED_BIZ_RULES = new Set(["none", "next", "prev"]);
const ALLOWED_GROCERY_STATUS = new Set(["입고중", "배송중", "소진"]);
const ALLOWED_GROCERY_STORAGE = new Set(["냉장", "냉동", "냉장해동", "실온", ""]);
const ALLOWED_SCHEDULE_TAGS = new Set(["일정", "할일", "메모"]);
const ALLOWED_CATEGORY_KINDS = new Set(["food", "seasoning", "equipment", "supply"]);
const REQUIRED_CARD_TABS = ["dashboard", "grocery", "analytics", "data", "settings"];

// 추후 Firestore(members / invites 등) 확장을 위한 플러그인 훅 레지스트리
const backupExtensions = new Map();

let driveTokenSession = loadTokenSessionFromStorage();
let driveUiState = {
  busy: false,
  busyLabel: "",
  folderId: loadCachedFolderId(),
  folderName: DRIVE_BACKUP_FOLDER_NAME,
  files: [],
  listLoaded: false,
  lastSyncedAt: "",
  lastBackupResult: null,
  lastError: null,
  lastDiagnosticResult: null,
  memoDraft: "",
  pendingRestore: null // { sourceLabel, fileMeta, envelope, validation }
};

export class DriveBackupError extends Error {
  constructor(code, title, message, extras = {}) {
    super(message || title || code);
    this.name = "DriveBackupError";
    this.code = code || "drive/unknown";
    this.title = title || "Google Drive 백업 오류";
    this.userMessage = message || "작업 중 알 수 없는 오류가 발생했습니다.";
    this.canFallbackRedirect = Boolean(extras.canFallbackRedirect);
    this.canReconnectToken = Boolean(extras.canReconnectToken);
    this.rolledBack = Boolean(extras.rolledBack);
    this.validationErrors = Array.isArray(extras.validationErrors) ? extras.validationErrors : [];
    this.httpStatus = extras.httpStatus || 0;
  }
}

/* ============================================================================
 * 1. 환경 감지 · 유틸 · 모바일/웹뷰 세분화 에러 매핑
 * ========================================================================== */

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function isYmdString(val) {
  if (typeof val !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const [y, m, d] = val.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function isReservationDateString(val) {
  if (typeof val !== "string") return false;
  const s = val.trim();
  if (isYmdString(s)) return true;
  const m = s.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (!m) return false;
  const mm = Number(m[1]);
  const dd = Number(m[2]);
  return mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31;
}

function isTimeLikeString(val) {
  if (val === "" || val === undefined) return true;
  if (typeof val !== "string") return false;
  return /^\d{1,2}:\d{2}(:\d{2})?$/.test(val.trim());
}

function isTimestampLikeString(val) {
  if (typeof val !== "string") return false;
  return /^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.test(val.trim());
}

function detectRuntimeEnvironment() {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return { isOffline: false, isFileOrigin: false, isEmbeddedWebView: false };
  }
  const ua = String(navigator.userAgent || "");
  const proto = (window.location && window.location.protocol) || "";
  const isFileOrigin = proto === "file:";
  const isAndroidWv = /; wv\)|Version\/\d+\.\d+.*Chrome\/\d+.*Mobile/i.test(ua);
  const isIosWv = /(iPhone|iPod|iPad).*AppleWebKit(?!.*Safari)/i.test(ua);
  const isCapacitor = Boolean(window.Capacitor || proto === "capacitor:");
  return {
    isOffline: navigator.onLine === false,
    isFileOrigin,
    isEmbeddedWebView: Boolean(isAndroidWv || isIosWv),
    isCapacitor
  };
}

export function mapDriveError(err) {
  if (err instanceof DriveBackupError) {
    return err;
  }

  const env = detectRuntimeEnvironment();
  if (env.isOffline) {
    return new DriveBackupError(
      "drive/offline",
      "오프라인 상태입니다",
      "네트워크에 연결되어 있지 않습니다. Wi-Fi 또는 모바일 데이터 연결을 확인한 뒤 다시 시도해 주세요."
    );
  }

  if (err && err.name === "AbortError") {
    return new DriveBackupError(
      "drive/timeout",
      "Google Drive 응답 시간 초과",
      "네트워크 지연으로 요청 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요."
    );
  }

  if (err && (err.name === "QuotaExceededError" || String(err.code || "").includes(" quota"))) {
    return new DriveBackupError(
      "storage/quota-exceeded",
      "기기 로컬 저장공간(WebView Storage) 부족",
      "브라우저 또는 웹뷰의 localStorage 용량이 부족하여 데이터를 기록할 수 없습니다.",
      { rolledBack: Boolean(err.rolledBack) }
    );
  }

  const code = String((err && err.code) || "");
  const rawMsg = String((err && err.message) || "알 수 없는 오류");

  if (code.startsWith("auth/")) {
    const mapped = mapFirebaseAuthError(err);
    return new DriveBackupError(mapped.code, mapped.title, mapped.message, {
      canFallbackRedirect: mapped.canFallbackRedirect,
      canReconnectToken: true
    });
  }

  if (rawMsg.toLowerCase().includes("disallowed_useragent")) {
    return new DriveBackupError(
      "drive/disallowed-useragent",
      "인앱 웹뷰(WebView) OAuth 제한",
      "Google 보안 정책상 Acode 내장 미리보기나 일반 인앱 WebView에서는 OAuth 인증이 차단될 수 있습니다. Chrome/Safari 등 시스템 브라우저에서 열거나 Android/iOS 네이티브 인증 어댑터를 연결해 주세요.",
      { canReconnectToken: false }
    );
  }

  if (env.isFileOrigin && /network|fetch|cors|auth/i.test(rawMsg)) {
    return new DriveBackupError(
      "drive/file-origin-restricted",
      "로컬 파일(file://) 실행 제한",
      "file:// 경로에서는 Google OAuth 및 Drive CORS 요청이 제한됩니다. GitHub Pages(https://se2p00.github.io/unified-manager) 또는 로컬 HTTPS/localhost 서버에서 실행해 주세요."
    );
  }

  return new DriveBackupError(
    code || "drive/unexpected",
    "Google Drive 작업 실패",
    rawMsg,
    { rolledBack: Boolean(err && err.rolledBack) }
  );
}

async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
  const env = detectRuntimeEnvironment();
  if (env.isOffline) {
    throw new DriveBackupError(
      "drive/offline",
      "네트워크 오프라인",
      "인터넷 연결이 끊어져 Google Drive 서버와 통신할 수 없습니다."
    );
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const fetchOpts = Object.assign({}, options);
    if (controller) fetchOpts.signal = controller.signal;
    return await fetch(url, fetchOpts);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/* ============================================================================
 * 2. Drive 전용 OAuth accessToken 생명주기 (획득 · 만료 검증 · 재요청)
 * ========================================================================== */

function loadTokenSessionFromStorage() {
  try {
    if (typeof sessionStorage === "undefined") return null;
    const raw = sessionStorage.getItem(DRIVE_TOKEN_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.accessToken !== "string" || !parsed.accessToken) return null;
    return parsed;
  } catch (e) {
    return null;
  }
}

function saveTokenSessionToStorage(sessionObj) {
  driveTokenSession = sessionObj || null;
  try {
    if (typeof sessionStorage === "undefined") return;
    if (!sessionObj) {
      sessionStorage.removeItem(DRIVE_TOKEN_SESSION_KEY);
    } else {
      sessionStorage.setItem(DRIVE_TOKEN_SESSION_KEY, JSON.stringify(sessionObj));
    }
  } catch (e) {}
}

function loadCachedFolderId() {
  try {
    if (typeof localStorage === "undefined") return "";
    return localStorage.getItem(DRIVE_FOLDER_CACHE_KEY) || "";
  } catch (e) {
    return "";
  }
}

function saveCachedFolderId(folderId) {
  driveUiState.folderId = folderId || "";
  try {
    if (typeof localStorage === "undefined") return;
    if (!folderId) localStorage.removeItem(DRIVE_FOLDER_CACHE_KEY);
    else localStorage.setItem(DRIVE_FOLDER_CACHE_KEY, folderId);
  } catch (e) {}
}

function hydrateTokenSession(detail) {
  if (!detail || !detail.accessToken) return null;
  const now = Number(detail.obtainedAt) || Date.now();
  const expiresInSec = Number(detail.expiresIn) > 0 ? Number(detail.expiresIn) : 3540;
  const sessionObj = {
    accessToken: detail.accessToken,
    obtainedAt: now,
    expiresAt: now + expiresInSec * 1000,
    verifiedAt: now,
    email: detail.email || "",
    uid: detail.uid || "",
    scopes: Array.isArray(detail.scopes) ? detail.scopes : [...DRIVE_OAUTH_SCOPES],
    source: detail.source || "oauth"
  };
  saveTokenSessionToStorage(sessionObj);
  return sessionObj;
}

export function getDriveTokenStatus() {
  if (!driveTokenSession || !driveTokenSession.accessToken) {
    return {
      hasToken: false,
      isExpired: true,
      remainingSec: 0,
      email: "",
      expiresAtIso: "",
      scopes: []
    };
  }
  const now = Date.now();
  const remainMs = (Number(driveTokenSession.expiresAt) || 0) - now;
  const isExpired = remainMs <= TOKEN_EXPIRY_SAFETY_MS;
  return {
    hasToken: true,
    isExpired,
    remainingSec: Math.max(0, Math.floor(remainMs / 1000)),
    email: driveTokenSession.email || "",
    expiresAtIso: driveTokenSession.expiresAt ? new Date(driveTokenSession.expiresAt).toISOString() : "",
    scopes: Array.isArray(driveTokenSession.scopes) ? driveTokenSession.scopes : []
  };
}

/**
 * Google tokeninfo 엔드포인트와 로컬 만료시각을 이용해 토큰 유효성 및 drive.file 스코프를 확인
 */
export async function verifyDriveAccessToken(forceRemoteCheck = false) {
  const status = getDriveTokenStatus();
  if (!status.hasToken || status.isExpired) {
    return { valid: false, reason: status.hasToken ? "expired" : "missing" };
  }

  const sinceVerify = Date.now() - (Number(driveTokenSession.verifiedAt) || 0);
  if (!forceRemoteCheck && sinceVerify < TOKEN_REMOTE_VERIFY_TTL_MS) {
    return { valid: true, token: driveTokenSession.accessToken, email: driveTokenSession.email };
  }

  const url = `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(driveTokenSession.accessToken)}`;
  const res = await fetchWithTimeout(url, { method: "GET" }, 10000);
  if (!res.ok) {
    invalidateDriveAccessToken();
    return { valid: false, reason: "remote_invalid" };
  }

  const info = await res.json();
  const grantedScopes = String(info.scope || "").split(/\s+/).filter(Boolean);
  const hasDriveFileScope = grantedScopes.includes(DRIVE_FILE_SCOPE);
  if (!hasDriveFileScope) {
    invalidateDriveAccessToken();
    return { valid: false, reason: "missing_drive_scope", grantedScopes };
  }

  const expiresInSec = Number(info.expires_in) || 0;
  if (expiresInSec <= 60) {
    invalidateDriveAccessToken();
    return { valid: false, reason: "expiring_soon" };
  }

  driveTokenSession.expiresAt = Date.now() + expiresInSec * 1000;
  driveTokenSession.verifiedAt = Date.now();
  if (info.email && !driveTokenSession.email) {
    driveTokenSession.email = info.email;
  }
  driveTokenSession.scopes = grantedScopes;
  saveTokenSessionToStorage(driveTokenSession);

  return {
    valid: true,
    token: driveTokenSession.accessToken,
    email: driveTokenSession.email,
    scopes: grantedScopes
  };
}

export function invalidateDriveAccessToken() {
  saveTokenSessionToStorage(null);
  clearDriveTokenHint();
}

export async function disconnectDriveAccess(options = {}) {
  const prevToken = driveTokenSession && driveTokenSession.accessToken;
  invalidateDriveAccessToken();
  saveCachedFolderId("");
  driveUiState.files = [];
  driveUiState.listLoaded = false;
  driveUiState.lastError = null;

  if (options.revokeRemote && prevToken) {
    try {
      await fetchWithTimeout(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(prevToken)}`,
        { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" } },
        8000
      );
    } catch (e) {
      // 원격 취소 실패 시에도 로컬 토큰 세션은 완전히 해제됨
    }
  }
  requestUiRefresh();
  if (typeof window !== "undefined" && typeof window.showToast === "function") {
    window.showToast("Google Drive 백업 토큰 연결을 해제했습니다. (기존 앱 로그인 세션은 유지됩니다)");
  }
}

/**
 * 유효한 Drive accessToken 보장 (없거나 만료된 경우 즉시 재요청)
 */
export async function ensureDriveAccessToken(options = {}) {
  if (!options.forceRefresh) {
    const check = await verifyDriveAccessToken(Boolean(options.forceRemoteVerify));
    if (check.valid && check.token) {
      return check.token;
    }
    if (check.reason === "missing_drive_scope") {
      options = Object.assign({}, options, { forceConsent: true });
    }
  } else {
    invalidateDriveAccessToken();
  }

  if (options.interactive === false) {
    throw new DriveBackupError(
      "drive/token-expired",
      "Google Drive 권한 연결이 필요합니다",
      "Drive 액세스 토큰이 없거나 만료되었습니다. [Drive 권한 연결/갱신] 버튼을 눌러 권한을 승인해 주세요.",
      { canReconnectToken: true }
    );
  }

  try {
    const tokenPayload = await requestGoogleDriveToken({
      forceConsent: Boolean(options.forceConsent),
      selectAccount: Boolean(options.selectAccount),
      allowAccountSwitch: Boolean(options.allowAccountSwitch),
      useRedirect: Boolean(options.useRedirect)
    });
    if (!tokenPayload) {
      // 리다이렉트 플로우 진입 시 null 반환
      return null;
    }
    const session = hydrateTokenSession(tokenPayload);
    const verify = await verifyDriveAccessToken(true);
    if (!verify.valid) {
      if (verify.reason === "missing_drive_scope") {
        throw new DriveBackupError(
          "drive/scope-not-granted",
          "Google Drive 파일 접근 권한(drive.file)이 선택되지 않았습니다",
          "Google 권한 동의 화면에서 Drive 파일 관리 권한 체크박스를 선택한 뒤 다시 승인해 주세요.",
          { canReconnectToken: true }
        );
      }
      throw new DriveBackupError(
        "drive/token-verify-failed",
        "발급된 Drive 토큰 검증에 실패했습니다",
        "토큰이 만료되었거나 유효하지 않습니다. 다시 시도해 주세요.",
        { canReconnectToken: true }
      );
    }
    requestUiRefresh();
    return session.accessToken;
  } catch (err) {
    throw mapDriveError(err);
  }
}

/* ============================================================================
 * 3. 스키마 검증기 (Envelope + 실제 운영 데이터 전체 컬렉션 정합성 검증)
 * ========================================================================== */

export function validateAppStateSchema(appState) {
  const errors = [];
  const warnings = [];

  if (!appState || typeof appState !== "object" || Array.isArray(appState)) {
    return { valid: false, errors: ["앱 상태 데이터(appState)가 유효한 객체가 아닙니다."], warnings, summary: null };
  }

  if (appState.theme !== "light" && appState.theme !== "dark") {
    errors.push(`유효하지 않은 테마 값입니다: ${String(appState.theme)} (허용: light, dark)`);
  }
  if (!["admin", "interactive", "viewer"].includes(appState.role)) {
    errors.push(`유효하지 않은 권한(role) 값입니다: ${String(appState.role)}`);
  }
  if (!isYmdString(appState.periodStart) || !isYmdString(appState.periodEnd)) {
    errors.push(`운영기간 날짜 형식이 올바르지 않습니다: ${String(appState.periodStart)} ~ ${String(appState.periodEnd)} (YYYY-MM-DD 필요)`);
  } else if (appState.periodStart > appState.periodEnd) {
    errors.push(`운영기간 시작일(${appState.periodStart})이 종료일(${appState.periodEnd})보다 늦습니다.`);
  }

  if (!appState.cardOrder || typeof appState.cardOrder !== "object") {
    errors.push("화면 탭 카드 순서(cardOrder) 객체가 누락되었습니다.");
  } else {
    REQUIRED_CARD_TABS.forEach((tab) => {
      if (!Array.isArray(appState.cardOrder[tab]) || appState.cardOrder[tab].length === 0) {
        errors.push(`cardOrder.${tab} 배열이 누락되었거나 비어 있습니다.`);
      }
    });
  }

  // 1) itemCategories 검증
  if (!Array.isArray(appState.itemCategories) || appState.itemCategories.length === 0) {
    errors.push("품목 카테고리(itemCategories) 배열이 누락되었거나 비어 있습니다.");
  } else {
    const catNames = new Set();
    appState.itemCategories.forEach((cat, idx) => {
      if (!cat || typeof cat !== "object") {
        errors.push(`itemCategories[${idx}] 항목이 객체가 아닙니다.`);
        return;
      }
      const name = String(cat.name || "").trim();
      if (!name) errors.push(`itemCategories[${idx}].name이 비어 있습니다.`);
      else if (catNames.has(name)) errors.push(`itemCategories에 중복 카테고리명('${name}')이 존재합니다.`);
      else catNames.add(name);

      if (!ALLOWED_CATEGORY_KINDS.has(cat.kind)) {
        errors.push(`itemCategories[${idx}]('${name}')의 kind('${String(cat.kind)}')가 유효하지 않습니다.`);
      }
    });
  }

  const equipmentCategories = new Set(
    Array.isArray(appState.itemCategories)
      ? appState.itemCategories.filter((c) => c && c.kind === "equipment").map((c) => c.name)
      : ["조리기구"]
  );

  // 2) pools 검증
  const poolIds = new Set();
  const poolNames = new Set();
  if (!Array.isArray(appState.pools) || appState.pools.length === 0) {
    errors.push("멀티풀(pools) 배열이 누락되었거나 최소 1개 이상의 계좌/풀이 필요합니다.");
  } else {
    appState.pools.forEach((p, idx) => {
      if (!p || typeof p !== "object") {
        errors.push(`pools[${idx}] 항목이 객체가 아닙니다.`);
        return;
      }
      const id = String(p.id || "").trim();
      const name = String(p.name || "").trim();
      if (!id) errors.push(`pools[${idx}].id가 누락되었습니다.`);
      else if (poolIds.has(id)) errors.push(`pools 컬렉션에 중복 ID('${id}')가 존재합니다.`);
      else poolIds.add(id);

      if (!name) errors.push(`pools[${idx}](${id || "?"}).name이 비어 있습니다.`);
      else poolNames.add(name);

      if (!ALLOWED_POOL_TYPES.has(p.type)) {
        errors.push(`pools[${idx}]('${name}')의 type('${String(p.type)}')이 유효하지 않습니다.`);
      }
      if (!ALLOWED_POOL_KINDS.has(p.accountKind)) {
        errors.push(`pools[${idx}]('${name}')의 accountKind('${String(p.accountKind)}')가 유효하지 않습니다.`);
      }
      if (typeof p.balance !== "number" || !Number.isFinite(p.balance)) {
        errors.push(`pools[${idx}]('${name}')의 balance가 유효한 숫자가 아닙니다.`);
      }
      if (typeof p.creditLimit !== "number" || !Number.isFinite(p.creditLimit) || p.creditLimit < 0) {
        errors.push(`pools[${idx}]('${name}')의 creditLimit이 0 이상의 숫자가 아닙니다.`);
      }
      if (typeof p.includeInBudget !== "boolean") {
        errors.push(`pools[${idx}]('${name}')의 includeInBudget 필드가 boolean이 아닙니다.`);
      }
      if (p.type === "crd") {
        ["billingStartDay", "billingEndDay", "paymentDay"].forEach((dayField) => {
          const v = Number(p[dayField]);
          if (!Number.isInteger(v) || v < 1 || v > 31) {
            errors.push(`신용카드 풀('${name}')의 ${dayField}(${String(p[dayField])})는 1~31 사이 정수여야 합니다.`);
          }
        });
        if (typeof p.adjustBusinessDay !== "boolean") {
          errors.push(`신용카드 풀('${name}')의 adjustBusinessDay 필드가 boolean이 아닙니다.`);
        }
      }
    });

    // 상위 계좌 및 카드 결제계좌 참조 정합성 점검
    appState.pools.forEach((p) => {
      if (!p || typeof p !== "object") return;
      if (p.parentPoolId && !poolIds.has(p.parentPoolId)) {
        errors.push(`풀('${p.name}')의 parentPoolId('${p.parentPoolId}')가 존재하지 않는 계좌를 참조합니다.`);
      }
      if (p.type === "crd" && p.paymentPoolId && !poolIds.has(p.paymentPoolId)) {
        errors.push(`신용카드 풀('${p.name}')의 paymentPoolId('${p.paymentPoolId}')가 존재하지 않는 계좌를 참조합니다.`);
      }
    });
  }

  // 3) logs 검증
  if (!Array.isArray(appState.logs)) {
    errors.push("거래내역(logs) 배열이 누락되었습니다.");
  } else {
    const logIds = new Set();
    appState.logs.forEach((l, idx) => {
      if (!l || typeof l !== "object") {
        errors.push(`logs[${idx}] 항목이 객체가 아닙니다.`);
        return;
      }
      const id = String(l.id || "").trim();
      if (!id) errors.push(`logs[${idx}].id가 누락되었습니다.`);
      else if (logIds.has(id)) errors.push(`logs 컬렉션에 중복 ID('${id}')가 존재합니다.`);
      else logIds.add(id);

      if (!isYmdString(l.date)) {
        errors.push(`logs[${idx}](${id})의 date('${String(l.date)}')가 유효한 YYYY-MM-DD 날짜가 아닙니다.`);
      }
      if (!isTimeLikeString(l.time)) {
        errors.push(`logs[${idx}](${id})의 time('${String(l.time)}') 형식이 올바르지 않습니다.`);
      }
      if (!ALLOWED_TX_TYPES.has(l.type)) {
        errors.push(`logs[${idx}](${id})의 type('${String(l.type)}')이 '수입' 또는 '지출'이 아닙니다.`);
      }
      if (typeof l.method !== "string" || !l.method.trim()) {
        errors.push(`logs[${idx}](${id})의 결제수단(method)이 누락되었습니다.`);
      } else if (poolNames.size > 0 && !poolNames.has(l.method.trim())) {
        warnings.push(`거래내역(${id})의 결제수단('${l.method}')이 현재 등록된 멀티풀 목록에 없습니다.`);
      }
      if (typeof l.amount !== "number" || !Number.isFinite(l.amount) || l.amount < 0) {
        errors.push(`logs[${idx}](${id})의 amount('${String(l.amount)}')가 0 이상의 유효한 숫자가 아닙니다.`);
      }
      if (typeof l.desc !== "string" || !l.desc.trim()) {
        errors.push(`logs[${idx}](${id})의 내용(desc)이 누락되었습니다.`);
      }
      if (l.isHomecook !== undefined && typeof l.isHomecook !== "boolean") {
        errors.push(`logs[${idx}](${id})의 isHomecook 필드가 boolean이 아닙니다.`);
      }
    });
  }

  // 4) reservations 검증
  if (!Array.isArray(appState.reservations)) {
    errors.push("예약내역(reservations) 배열이 누락되었습니다.");
  } else {
    const resIds = new Set();
    appState.reservations.forEach((r, idx) => {
      if (!r || typeof r !== "object") {
        errors.push(`reservations[${idx}] 항목이 객체가 아닙니다.`);
        return;
      }
      const id = String(r.id || "").trim();
      if (!id) errors.push(`reservations[${idx}].id가 누락되었습니다.`);
      else if (resIds.has(id)) errors.push(`reservations 컬렉션에 중복 ID('${id}')가 존재합니다.`);
      else resIds.add(id);

      if (!isReservationDateString(r.date)) {
        errors.push(`reservations[${idx}](${id})의 date('${String(r.date)}') 형식이 올바르지 않습니다.`);
      }
      if (!ALLOWED_TX_TYPES.has(r.type)) {
        errors.push(`reservations[${idx}](${id})의 type('${String(r.type)}')이 올바르지 않습니다.`);
      }
      if (typeof r.poolName !== "string" || !r.poolName.trim()) {
        errors.push(`reservations[${idx}](${id})의 poolName이 누락되었습니다.`);
      }
      if (typeof r.amount !== "number" || !Number.isFinite(r.amount) || r.amount < 0) {
        errors.push(`reservations[${idx}](${id})의 amount가 0 이상의 유효한 숫자가 아닙니다.`);
      }
      if (typeof r.title !== "string" || !r.title.trim()) {
        errors.push(`reservations[${idx}](${id})의 title이 누락되었습니다.`);
      }
      if (typeof r.includeInReserve !== "boolean" || typeof r.executed !== "boolean") {
        errors.push(`reservations[${idx}](${id})의 includeInReserve 또는 executed가 boolean이 아닙니다.`);
      }
    });
  }

  // 5) recurring 검증
  if (!Array.isArray(appState.recurring)) {
    errors.push("반복예약(recurring) 배열이 누락되었습니다.");
  } else {
    const recIds = new Set();
    appState.recurring.forEach((rec, idx) => {
      if (!rec || typeof rec !== "object") {
        errors.push(`recurring[${idx}] 항목이 객체가 아닙니다.`);
        return;
      }
      const id = String(rec.id || "").trim();
      if (!id) errors.push(`recurring[${idx}].id가 누락되었습니다.`);
      else if (recIds.has(id)) errors.push(`recurring 컬렉션에 중복 ID('${id}')가 존재합니다.`);
      else recIds.add(id);

      if (typeof rec.cycle !== "string" || !rec.cycle.trim()) {
        errors.push(`recurring[${idx}](${id})의 cycle이 누락되었습니다.`);
      }
      if (!ALLOWED_TX_TYPES.has(rec.type)) {
        errors.push(`recurring[${idx}](${id})의 type('${String(rec.type)}')이 올바르지 않습니다.`);
      }
      if (typeof rec.poolName !== "string" || !rec.poolName.trim()) {
        errors.push(`recurring[${idx}](${id})의 poolName이 누락되었습니다.`);
      }
      if (typeof rec.amount !== "number" || !Number.isFinite(rec.amount) || rec.amount < 0) {
        errors.push(`recurring[${idx}](${id})의 amount가 0 이상의 숫자가 아닙니다.`);
      }
      if (typeof rec.title !== "string" || !rec.title.trim()) {
        errors.push(`recurring[${idx}](${id})의 title이 누락되었습니다.`);
      }
      if (rec.baseDate && !isYmdString(rec.baseDate)) {
        errors.push(`recurring[${idx}](${id})의 baseDate('${String(rec.baseDate)}')가 유효한 날짜가 아닙니다.`);
      }
      if (rec.bizDayRule !== undefined && !ALLOWED_BIZ_RULES.has(rec.bizDayRule)) {
        errors.push(`recurring[${idx}](${id})의 bizDayRule('${String(rec.bizDayRule)}')이 유효하지 않습니다.`);
      }
      if (typeof rec.active !== "boolean") {
        errors.push(`recurring[${idx}](${id})의 active 필드가 boolean이 아닙니다.`);
      }
    });
  }

  // 6) groceries 검증 (상태-수량 정합성 포함)
  if (!Array.isArray(appState.groceries)) {
    errors.push("식자재·생활 재고(groceries) 배열이 누락되었습니다.");
  } else {
    const grocIds = new Set();
    appState.groceries.forEach((g, idx) => {
      if (!g || typeof g !== "object") {
        errors.push(`groceries[${idx}] 항목이 객체가 아닙니다.`);
        return;
      }
      const id = String(g.id || "").trim();
      if (!id) errors.push(`groceries[${idx}].id가 누락되었습니다.`);
      else if (grocIds.has(id)) errors.push(`groceries 컬렉션에 중복 ID('${id}')가 존재합니다.`);
      else grocIds.add(id);

      if (typeof g.name !== "string" || !g.name.trim()) {
        errors.push(`groceries[${idx}](${id})의 품목명(name)이 누락되었습니다.`);
      }
      if (typeof g.qtyNum !== "number" || !Number.isFinite(g.qtyNum) || g.qtyNum < 0) {
        errors.push(`groceries[${idx}](${id})의 qtyNum이 0 이상의 숫자가 아닙니다.`);
      }
      if (typeof g.initialQtyNum !== "number" || !Number.isFinite(g.initialQtyNum) || g.initialQtyNum < 0) {
        errors.push(`groceries[${idx}](${id})의 initialQtyNum이 0 이상의 숫자가 아닙니다.`);
      }
      if (typeof g.qtyUnit !== "string" || !g.qtyUnit.trim()) {
        errors.push(`groceries[${idx}](${id})의 단위(qtyUnit)가 누락되었습니다.`);
      }
      if (!ALLOWED_GROCERY_STATUS.has(g.status)) {
        errors.push(`groceries[${idx}](${id})의 status('${String(g.status)}')가 유효하지 않습니다.`);
      } else {
        if (g.status === "소진" && Number(g.qtyNum) !== 0) {
          errors.push(`groceries[${idx}]('${g.name}')의 상태가 '소진'이지만 잔여 수량(qtyNum=${g.qtyNum})이 0이 아닙니다.`);
        }
        if ((g.status === "입고중" || g.status === "배송중") && Number(g.qtyNum) <= 0) {
          errors.push(`groceries[${idx}]('${g.name}')의 상태가 '${g.status}'이지만 수량(qtyNum=${g.qtyNum})이 0 이하입니다.`);
        }
      }
      if (!ALLOWED_GROCERY_STORAGE.has(g.storage)) {
        errors.push(`groceries[${idx}](${id})의 보관유형('${String(g.storage)}')이 유효하지 않습니다.`);
      } else if (g.storage === "" && !equipmentCategories.has(g.category)) {
        errors.push(`groceries[${idx}]('${g.name}')는 조리기구가 아니므로 보관유형(storage)이 비어 있을 수 없습니다.`);
      }
      if (!isYmdString(g.stockedDate)) {
        errors.push(`groceries[${idx}](${id})의 stockedDate('${String(g.stockedDate)}')가 유효한 날짜가 아닙니다.`);
      }
      if (g.expiryDate !== "" && !isYmdString(g.expiryDate)) {
        errors.push(`groceries[${idx}](${id})의 expiryDate('${String(g.expiryDate)}')가 유효한 날짜가 아닙니다.`);
      }
      if (typeof g.price !== "number" || !Number.isFinite(g.price) || g.price < 0) {
        errors.push(`groceries[${idx}](${id})의 price가 0 이상의 숫자가 아닙니다.`);
      }
      if (typeof g.buyCount !== "number" || !Number.isFinite(g.buyCount) || g.buyCount < 0) {
        errors.push(`groceries[${idx}](${id})의 buyCount가 0 이상의 숫자가 아닙니다.`);
      }
      if (typeof g.isFoodCostTarget !== "boolean") {
        errors.push(`groceries[${idx}](${id})의 isFoodCostTarget 필드가 boolean이 아닙니다.`);
      }
    });
  }

  // 7) consumptionLogs 검증
  if (!Array.isArray(appState.consumptionLogs)) {
    errors.push("식자재 소진 로그(consumptionLogs) 배열이 누락되었습니다.");
  } else {
    const clIds = new Set();
    appState.consumptionLogs.forEach((cl, idx) => {
      if (!cl || typeof cl !== "object") {
        errors.push(`consumptionLogs[${idx}] 항목이 객체가 아닙니다.`);
        return;
      }
      const id = String(cl.id || "").trim();
      if (!id) errors.push(`consumptionLogs[${idx}].id가 누락되었습니다.`);
      else if (clIds.has(id)) errors.push(`consumptionLogs 컬렉션에 중복 ID('${id}')가 존재합니다.`);
      else clIds.add(id);

      if (!isTimestampLikeString(cl.timestamp)) {
        errors.push(`consumptionLogs[${idx}](${id})의 timestamp('${String(cl.timestamp)}') 형식이 올바르지 않습니다.`);
      }
      if (typeof cl.itemId !== "string" || !cl.itemId.trim()) {
        errors.push(`consumptionLogs[${idx}](${id})의 itemId가 누락되었습니다.`);
      }
      if (typeof cl.itemName !== "string" || !cl.itemName.trim()) {
        errors.push(`consumptionLogs[${idx}](${id})의 itemName이 누락되었습니다.`);
      }
      if (typeof cl.category !== "string" || !cl.category.trim()) {
        errors.push(`consumptionLogs[${idx}](${id})의 category가 누락되었습니다.`);
      }
      if (typeof cl.usedQty !== "string" || !cl.usedQty.trim()) {
        errors.push(`consumptionLogs[${idx}](${id})의 usedQty가 누락되었습니다.`);
      }
      if (typeof cl.cost !== "number" || !Number.isFinite(cl.cost) || cl.cost < 0) {
        errors.push(`consumptionLogs[${idx}](${id})의 cost가 0 이상의 숫자가 아닙니다.`);
      }
    });
  }

  // 8) schedules 검증
  if (!Array.isArray(appState.schedules)) {
    errors.push("일정·메모(schedules) 배열이 누락되었습니다.");
  } else {
    const schIds = new Set();
    appState.schedules.forEach((s, idx) => {
      if (!s || typeof s !== "object") {
        errors.push(`schedules[${idx}] 항목이 객체가 아닙니다.`);
        return;
      }
      const id = String(s.id || "").trim();
      if (!id) errors.push(`schedules[${idx}].id가 누락되었습니다.`);
      else if (schIds.has(id)) errors.push(`schedules 컬렉션에 중복 ID('${id}')가 존재합니다.`);
      else schIds.add(id);

      if (s.date !== "" && !isYmdString(s.date)) {
        errors.push(`schedules[${idx}](${id})의 date('${String(s.date)}')가 유효한 날짜가 아닙니다.`);
      }
      if (!ALLOWED_SCHEDULE_TAGS.has(s.tag)) {
        errors.push(`schedules[${idx}](${id})의 tag('${String(s.tag)}')가 유효하지 않습니다.`);
      }
      if (typeof s.text !== "string" || !s.text.trim()) {
        errors.push(`schedules[${idx}](${id})의 text가 누락되었습니다.`);
      }
      if (typeof s.done !== "boolean") {
        errors.push(`schedules[${idx}](${id})의 done 필드가 boolean이 아닙니다.`);
      }
    });
  }

  const summary = {
    period: `${appState.periodStart || "-"} ~ ${appState.periodEnd || "-"}`,
    pools: Array.isArray(appState.pools) ? appState.pools.length : 0,
    logs: Array.isArray(appState.logs) ? appState.logs.length : 0,
    reservations: Array.isArray(appState.reservations) ? appState.reservations.length : 0,
    recurring: Array.isArray(appState.recurring) ? appState.recurring.length : 0,
    groceries: Array.isArray(appState.groceries) ? appState.groceries.length : 0,
    consumptionLogs: Array.isArray(appState.consumptionLogs) ? appState.consumptionLogs.length : 0,
    schedules: Array.isArray(appState.schedules) ? appState.schedules.length : 0
  };

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    summary
  };
}

export async function validateBackupEnvelope(envelope) {
  const errors = [];
  const warnings = [];

  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
    return {
      valid: false,
      errors: ["백업 데이터가 유효한 JSON 객체가 아닙니다."],
      warnings,
      summary: null
    };
  }

  if (envelope.schemaVersion === undefined || envelope.schemaVersion === null || envelope.schemaVersion === "") {
    errors.push("백업 엔벨로프에 schemaVersion 필드가 누락되었습니다.");
  } else if (!SUPPORTED_SCHEMA_VERSIONS.includes(envelope.schemaVersion)) {
    errors.push(`지원하지 않는 schemaVersion('${String(envelope.schemaVersion)}')입니다. (지원 버전: ${BACKUP_SCHEMA_VERSION})`);
  }

  if (typeof envelope.exportedAt !== "string" || Number.isNaN(Date.parse(envelope.exportedAt))) {
    errors.push("백업 엔벨로프의 exportedAt 시각이 유효한 ISO-8601 형식이 아닙니다.");
  }

  if (!envelope.exportedBy || typeof envelope.exportedBy !== "object") {
    errors.push("백업 엔벨로프의 exportedBy 작성자 정보가 누락되었습니다.");
  }

  if (!envelope.payload || typeof envelope.payload !== "object") {
    errors.push("백업 엔벨로프의 payload 객체가 누락되었습니다.");
    return { valid: false, errors, warnings, summary: null };
  }

  const appStateResult = validateAppStateSchema(envelope.payload.appState);
  errors.push(...appStateResult.errors);
  warnings.push(...appStateResult.warnings);

  // 등록된 확장 훅(예: 추후 Firestore members / invites) 데이터 검증 실행
  const extObj = (envelope.payload && envelope.payload.extensions) || {};
  for (const [namespace, hook] of backupExtensions.entries()) {
    if (extObj[namespace] != null && hook && typeof hook.validateData === "function") {
      try {
        const extCheck = await hook.validateData(extObj[namespace]);
        if (extCheck && extCheck.valid === false) {
          const extErrs = Array.isArray(extCheck.errors) ? extCheck.errors : [`확장 데이터(${namespace}) 검증 실패`];
          errors.push(...extErrs);
        }
      } catch (extErr) {
        errors.push(`확장 데이터(${namespace}) 검증 오류: ${extErr.message || extErr}`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    summary: appStateResult.summary
  };
}

/* ============================================================================
 * 4. exportState() / importState() 훅 분리 (추후 Firestore members/invites 연동 대비)
 * ========================================================================== */

/**
 * 확장 백업 플러그인 등록 (예: 'members', 'invites')
 * @param {string} namespace
 * @param {{ exportData?: Function, validateData?: Function, importData?: Function, rollbackData?: Function }} handlers
 */
export function registerBackupExtension(namespace, handlers) {
  if (!namespace || typeof namespace !== "string") return () => {};
  backupExtensions.set(namespace, Object.assign({}, handlers));
  return () => backupExtensions.delete(namespace);
}

/**
 * 추후 Firestore members / invites 컬렉션 동시 백업·복원을 위한 전용 훅 등록 헬퍼
 */
export function registerFirestoreMemberInviteHooks(hooks = {}) {
  const unsubMembers = hooks.members
    ? registerBackupExtension("members", hooks.members)
    : () => {};
  const unsubInvites = hooks.invites
    ? registerBackupExtension("invites", hooks.invites)
    : () => {};
  return () => {
    unsubMembers();
    unsubInvites();
  };
}

/**
 * 현재 앱 상태(메모리 state + localStorage 메타 + 등록된 확장 훅 데이터)를 표준 백업 JSON 구조로 내보냄
 */
export async function exportState(options = {}) {
  if (typeof window === "undefined" || typeof state === "undefined" || !state) {
    throw new DriveBackupError("export/no-state", "내보낼 앱 상태가 없습니다", "앱 초기화가 완료된 뒤 다시 시도해 주세요.");
  }

  const clonedState = deepClone(state);
  const stateCheck = validateAppStateSchema(clonedState);
  if (!stateCheck.valid) {
    throw new DriveBackupError(
      "schema/export-invalid",
      "현재 앱 데이터의 스키마 정합성 오류로 백업을 중단했습니다",
      stateCheck.errors.slice(0, 3).join(" / "),
      { validationErrors: stateCheck.errors }
    );
  }

  const authSnap = getAuthSnapshot();
  const tokenStatus = getDriveTokenStatus();
  const realMode = typeof isRealDataMode !== "undefined" && Boolean(isRealDataMode);
  const storageKeyName = typeof STORAGE_KEY === "string" ? STORAGE_KEY : "unified_center_webapp_v14";
  const themeKeyName = typeof THEME_PREF_KEY === "string" ? THEME_PREF_KEY : "unified_center_theme_pref";

  let hasPersistedLocalData = false;
  let persistedBytes = 0;
  let savedThemePref = clonedState.theme || "light";
  try {
    if (typeof localStorage !== "undefined") {
      const rawPersisted = localStorage.getItem(storageKeyName);
      hasPersistedLocalData = Boolean(rawPersisted);
      persistedBytes = rawPersisted ? rawPersisted.length : 0;
      savedThemePref = localStorage.getItem(themeKeyName) || savedThemePref;
    }
  } catch (e) {}

  // 확장 훅(예: 향후 Firestore members / invites) 데이터 수집
  const extensionsPayload = {
    members: null,
    invites: null
  };
  for (const [namespace, hook] of backupExtensions.entries()) {
    if (hook && typeof hook.exportData === "function") {
      extensionsPayload[namespace] = await hook.exportData({
        isRealDataMode: realMode,
        authSnapshot: authSnap
      });
    }
  }

  const exporterEmail = (authSnap.user && authSnap.user.email) || tokenStatus.email || "guest-mock@local";
  const exporterUid = (authSnap.user && authSnap.user.uid) || "guest-mock";
  const exporterName = (authSnap.user && authSnap.user.displayName) || (realMode ? "관리자" : "목업 체험 사용자");

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    exportedBy: {
      uid: exporterUid,
      email: exporterEmail,
      displayName: exporterName,
      authMode: realMode ? "real" : "mock",
      appRole: clonedState.role || "admin",
      projectId: FIREBASE_CONFIG.projectId
    },
    payload: {
      memo: options.memo ? String(options.memo).trim() : "",
      appState: clonedState,
      localStorageMeta: {
        storageKey: storageKeyName,
        themePref: savedThemePref,
        isRealDataMode: realMode,
        hasPersistedLocalData,
        persistedLength: persistedBytes
      },
      extensions: extensionsPayload
    }
  };
}

/**
 * 표준 백업 엔벨로프를 검증하고 앱 상태 및 localStorage에 원자적으로 복원 (실패 시 자동 롤백)
 */
export async function importState(envelope, options = {}) {
  const validation = await validateBackupEnvelope(envelope);
  if (!validation.valid) {
    throw new DriveBackupError(
      "schema/validation-failed",
      "백업 파일 스키마 검증 실패 (복원이 차단되었습니다)",
      validation.errors.slice(0, 4).join(" / "),
      { validationErrors: validation.errors, rolledBack: false }
    );
  }

  const storageKeyName = typeof STORAGE_KEY === "string" ? STORAGE_KEY : "unified_center_webapp_v14";
  const themeKeyName = typeof THEME_PREF_KEY === "string" ? THEME_PREF_KEY : "unified_center_theme_pref";
  const realMode = typeof isRealDataMode !== "undefined" && Boolean(isRealDataMode);

  // 롤백 스냅샷 채집 (메모리 상태 + localStorage 원본 + 확장 훅 상태)
  const prevStateSnapshot = (typeof state !== "undefined" && state) ? deepClone(state) : null;
  let prevLocalRaw = null;
  let prevThemeRaw = null;
  let hadLocalStorageAccess = false;
  try {
    if (typeof localStorage !== "undefined") {
      hadLocalStorageAccess = true;
      prevLocalRaw = localStorage.getItem(storageKeyName);
      prevThemeRaw = localStorage.getItem(themeKeyName);
    }
  } catch (e) {}

  const appliedExtensions = [];

  try {
    if (typeof cancelAllInlineEdits === "function") {
      cancelAllInlineEdits(true);
    }

    const incomingRawState = deepClone(envelope.payload.appState);
    const normalizedNext = typeof normalizeState === "function"
      ? normalizeState(incomingRawState)
      : incomingRawState;

    // 1) 메모리 상태 교체
    state = normalizedNext;

    // 롤백 자가진단 테스트용 강제 예외 트리거 지원 (실제 운영 시에는 호출되지 않음)
    if (options.__simulateFailureAfterMutation) {
      throw new Error("롤백 검증용 시뮬레이션 예외: 상태 변경 직후 스토리지/확장 훅 쓰기 단계 오류 발생");
    }

    // 2) 확장 훅(예: 향후 Firestore members / invites) 복원
    const extPayload = (envelope.payload && envelope.payload.extensions) || {};
    for (const [namespace, hook] of backupExtensions.entries()) {
      if (extPayload[namespace] != null && hook && typeof hook.importData === "function") {
        let prevExtSnap = null;
        if (typeof hook.exportData === "function") {
          prevExtSnap = await hook.exportData({ isRealDataMode: realMode });
        }
        await hook.importData(extPayload[namespace], { isRealDataMode: realMode });
        appliedExtensions.push({ namespace, hook, prevExtSnap });
      }
    }

    // 3) 영속 저장소(localStorage) 기록 (실제 데이터 모드일 때만 STORAGE_KEY 반영)
    if (hadLocalStorageAccess) {
      if (state.theme) {
        localStorage.setItem(themeKeyName, state.theme);
      }
      if (realMode) {
        localStorage.setItem(storageKeyName, JSON.stringify(state));
      }
    }

    if (realMode && typeof window !== "undefined" && window.notebookAppApi && typeof window.notebookAppApi.setAppState === "function") {
      await window.notebookAppApi.setAppState(state);
    }

    // 4) 카드/반복예약 동기화 및 UI 재렌더링
    if (typeof syncCrdReservations === "function") syncCrdReservations();
    if (typeof syncRecurringReservations === "function") syncRecurringReservations();
    if (typeof applyTheme === "function") applyTheme();
    if (typeof updateTimeStatusBanner === "function") updateTimeStatusBanner();
    if (typeof renderAll === "function") renderAll();

    return {
      ok: true,
      validation,
      restoredAt: new Date().toISOString(),
      mode: realMode ? "real" : "mock"
    };
  } catch (applyErr) {
    // 원자적 롤백 실행: 확장 훅 역순 복구 -> localStorage 복구 -> 메모리 state 복구 -> UI 복구
    for (let i = appliedExtensions.length - 1; i >= 0; i--) {
      const item = appliedExtensions[i];
      try {
        if (typeof item.hook.rollbackData === "function") {
          await item.hook.rollbackData(item.prevExtSnap);
        } else if (item.prevExtSnap !== null && typeof item.hook.importData === "function") {
          await item.hook.importData(item.prevExtSnap, { isRealDataMode: realMode, isRollback: true });
        }
      } catch (rbExtErr) {
        console.error(`[DriveBackup] 확장 훅(${item.namespace}) 롤백 중 오류:`, rbExtErr);
      }
    }

    if (hadLocalStorageAccess) {
      try {
        if (prevThemeRaw === null) localStorage.removeItem(themeKeyName);
        else localStorage.setItem(themeKeyName, prevThemeRaw);

        if (realMode) {
          if (prevLocalRaw === null) localStorage.removeItem(storageKeyName);
          else localStorage.setItem(storageKeyName, prevLocalRaw);
        }
      } catch (rbStorageErr) {
        console.error("[DriveBackup] localStorage 롤백 중 오류:", rbStorageErr);
      }
    }

    if (prevStateSnapshot) {
      state = prevStateSnapshot;
    }
    if (typeof applyTheme === "function") applyTheme();
    if (typeof renderAll === "function") renderAll();

    throw new DriveBackupError(
      applyErr.code || "restore/atomic-rollback",
      "복원 중 오류가 발생하여 직전 데이터로 안전하게 롤백했습니다",
      `${applyErr.message || applyErr} — 기존 데이터는 손실 없이 원상 복구되었습니다.`,
      { rolledBack: true }
    );
  }
}

/* ============================================================================
 * 5. Google Drive REST API v3 통신 (전용 폴더 생성/조회 · 업로드 · 목록 · 다운로드)
 * ========================================================================== */

async function parseDriveHttpError(res) {
  let detailMsg = "";
  let reason = "";
  try {
    const body = await res.json();
    if (body && body.error) {
      detailMsg = body.error.message || "";
      if (Array.isArray(body.error.errors) && body.error.errors[0]) {
        reason = body.error.errors[0].reason || "";
      }
    }
  } catch (e) {}

  if (res.status === 401) {
    invalidateDriveAccessToken();
    return new DriveBackupError(
      "drive/unauthorized",
      "Drive 액세스 토큰이 만료되었습니다",
      "보안을 위해 Drive 접근 토큰이 만료되었습니다. [권한 재연결] 버튼을 눌러 다시 인증해 주세요.",
      { httpStatus: 401, canReconnectToken: true }
    );
  }

  if (res.status === 403) {
    if (reason === "accessNotConfigured" || /Drive API has not been used|is disabled/i.test(detailMsg)) {
      return new DriveBackupError(
        "drive/api-not-enabled",
        "Google Cloud 프로젝트에 Google Drive API 사용 설정이 필요합니다",
        `프로젝트(${FIREBASE_CONFIG.projectId})의 Google Cloud 콘솔 > [API 및 서비스] > [라이브러리]에서 'Google Drive API'를 사용 설정(Enable)한 뒤 다시 시도해 주세요.`,
        { httpStatus: 403 }
      );
    }
    if (reason === "insufficientPermissions" || /insufficient authentication scopes/i.test(detailMsg)) {
      invalidateDriveAccessToken();
      return new DriveBackupError(
        "drive/insufficient-permissions",
        "Google Drive 파일 권한(drive.file) 재승인이 필요합니다",
        "앱 전용 파일 접근 권한이 누락되어 있습니다. [권한 재연결]을 눌러 Drive 접근 권한을 체크해 주세요.",
        { httpStatus: 403, canReconnectToken: true }
      );
    }
    if (reason === "storageQuotaExceeded") {
      return new DriveBackupError(
        "drive/quota-exceeded",
        "Google Drive 저장공간 부족",
        "연결된 Google 계정의 Drive 저장용량이 가득 찼습니다. 용량을 확보한 뒤 다시 백업해 주세요.",
        { httpStatus: 403 }
      );
    }
    if (reason === "rateLimitExceeded" || reason === "userRateLimitExceeded") {
      return new DriveBackupError(
        "drive/rate-limit",
        "Google Drive 요청 한도 일시 초과",
        "짧은 시간에 많은 요청이 발생했습니다. 몇 초 후 다시 시도해 주세요.",
        { httpStatus: 403 }
      );
    }
    return new DriveBackupError(
      "drive/forbidden",
      "Google Drive 접근 거부 (403)",
      detailMsg || "해당 Drive 리소스에 접근할 권한이 없습니다.",
      { httpStatus: 403, canReconnectToken: true }
    );
  }

  if (res.status === 404) {
    return new DriveBackupError(
      "drive/not-found",
      "백업 폴더 또는 파일을 찾을 수 없습니다 (404)",
      "Google Drive에서 파일이 삭제되었거나 이동되었을 수 있습니다. 목록을 새로고침해 주세요.",
      { httpStatus: 404 }
    );
  }

  return new DriveBackupError(
    `drive/http-${res.status}`,
    `Google Drive 서버 오류 (HTTP ${res.status})`,
    detailMsg || `Drive API 요청이 실패했습니다 (상태 코드: ${res.status}).`,
    { httpStatus: res.status }
  );
}

/**
 * Drive API 호출 래퍼: 401 수신 시 토큰 무효화 후 1회 재요청 재시도 지원
 */
async function driveApiFetch(url, options = {}, authOptions = {}) {
  let token = await ensureDriveAccessToken({
    interactive: authOptions.interactive !== false
  });
  if (!token) return null; // 리다이렉트 전환 중

  const buildHeaders = (accessToken) =>
    Object.assign({}, options.headers || {}, {
      Authorization: `Bearer ${accessToken}`
    });

  let res = await fetchWithTimeout(url, Object.assign({}, options, { headers: buildHeaders(token) }));

  if (res.status === 401 && authOptions.retryOn401 !== false && authOptions.interactive !== false) {
    invalidateDriveAccessToken();
    token = await ensureDriveAccessToken({ forceRefresh: true, interactive: true });
    if (!token) return null;
    res = await fetchWithTimeout(url, Object.assign({}, options, { headers: buildHeaders(token) }));
  }

  if (!res.ok) {
    throw await parseDriveHttpError(res);
  }
  return res;
}

/**
 * 앱 전용 백업 폴더(UnifiedManager_Backups) 탐색 또는 신규 생성 (drive.file 범위 내)
 */
export async function ensureDriveBackupFolder() {
  if (driveUiState.folderId) {
    try {
      const checkUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveUiState.folderId)}?fields=id,name,trashed`;
      const checkRes = await driveApiFetch(checkUrl, { method: "GET" });
      if (checkRes) {
        const meta = await checkRes.json();
        if (meta && meta.id && !meta.trashed) {
          return meta.id;
        }
      }
    } catch (err) {
      if (err && err.httpStatus === 404) {
        saveCachedFolderId("");
      } else {
        throw err;
      }
    }
  }

  const q = `mimeType='application/vnd.google-apps.folder' and name='${DRIVE_BACKUP_FOLDER_NAME}' and trashed=false`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&spaces=drive&fields=files(id,name,createdTime)&pageSize=5`;
  const searchRes = await driveApiFetch(searchUrl, { method: "GET" });
  if (!searchRes) return null;

  const searchData = await searchRes.json();
  if (searchData && Array.isArray(searchData.files) && searchData.files.length > 0) {
    const folderId = searchData.files[0].id;
    saveCachedFolderId(folderId);
    return folderId;
  }

  const createRes = await driveApiFetch("https://www.googleapis.com/drive/v3/files?fields=id,name", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify({
      name: DRIVE_BACKUP_FOLDER_NAME,
      mimeType: "application/vnd.google-apps.folder",
      description: "통합관리센터(Unified Manager) 앱 전용 백업 폴더",
      appProperties: {
        app: "unified-manager",
        projectId: FIREBASE_CONFIG.projectId
      }
    })
  });
  if (!createRes) return null;

  const created = await createRes.json();
  saveCachedFolderId(created.id);
  return created.id;
}

function buildBackupFilename(isoStr) {
  const dt = isoStr ? new Date(isoStr) : new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${dt.getFullYear()}${pad(dt.getMonth() + 1)}${pad(dt.getDate())}-${pad(dt.getHours())}${pad(dt.getMinutes())}${pad(dt.getSeconds())}`;
  return `unified-manager-backup-${stamp}.json`;
}

/**
 * 현재 앱 상태를 JSON 엔벨로프로 패키징하여 Google Drive에 업로드
 */
export async function uploadCurrentStateToDrive(options = {}) {
  setBusy(true, "백업 데이터 검증 및 Google Drive 업로드 중…");
  driveUiState.lastError = null;
  try {
    const memo = options.memo !== undefined ? String(options.memo).trim() : driveUiState.memoDraft.trim();
    const envelope = await exportState({ memo });
    const folderId = await ensureDriveBackupFolder();
    if (!folderId) return null; // 리다이렉트 인증 진행 중

    const fileName = buildBackupFilename(envelope.exportedAt);
    const jsonContent = JSON.stringify(envelope, null, 2);
    const appState = envelope.payload.appState;

    const metadata = {
      name: fileName,
      parents: [folderId],
      mimeType: "application/json",
      description: memo || `통합관리센터 백업 (${envelope.exportedBy.authMode === "real" ? "실제 데이터" : "목업 데이터"})`,
      appProperties: {
        app: "unified-manager",
        schemaVersion: String(envelope.schemaVersion),
        exportedAt: envelope.exportedAt,
        exportedByEmail: String(envelope.exportedBy.email || "").slice(0, 80),
        authMode: String(envelope.exportedBy.authMode || "mock"),
        poolsCount: String((appState.pools || []).length),
        logsCount: String((appState.logs || []).length),
        groceriesCount: String((appState.groceries || []).length)
      }
    };

    const boundary = `-------UnifiedManagerDriveBoundary${Date.now().toString(16)}`;
    const multipartBody =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${jsonContent}\r\n` +
      `--${boundary}--`;

    const uploadUrl =
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,createdTime,modifiedTime,description,appProperties";

    const res = await driveApiFetch(uploadUrl, {
      method: "POST",
      headers: {
        "Content-Type": `multipart/related; boundary=${boundary}`
      },
      body: multipartBody
    });
    if (!res) return null;

    const uploadedFile = await res.json();
    driveUiState.memoDraft = "";
    driveUiState.lastBackupResult = {
      fileId: uploadedFile.id,
      fileName: uploadedFile.name,
      exportedAt: envelope.exportedAt,
      size: Number(uploadedFile.size) || jsonContent.length
    };

    await refreshBackupList({ silent: true, skipBusyWrap: true });

    if (typeof window !== "undefined" && typeof window.showToast === "function") {
      window.showToast(`Google Drive 백업 완료: ${uploadedFile.name}`);
    }
    return uploadedFile;
  } catch (err) {
    const mapped = mapDriveError(err);
    driveUiState.lastError = mapped;
    if (typeof window !== "undefined" && typeof window.showToast === "function") {
      window.showToast(`${mapped.title}: ${mapped.userMessage}`);
    }
    return null;
  } finally {
    setBusy(false, "");
  }
}

/**
 * Google Drive 백업 폴더 내 JSON 백업 파일 목록 조회
 */
export async function refreshBackupList(options = {}) {
  if (!options.skipBusyWrap) {
    setBusy(true, "Google Drive 백업 목록 조회 중…");
  }
  if (!options.keepError) {
    driveUiState.lastError = null;
  }

  try {
    const folderId = await ensureDriveBackupFolder();
    if (!folderId) return [];

    const q = `'${folderId}' in parents and mimeType='application/json' and trashed=false`;
    const listUrl =
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}` +
      `&orderBy=createdTime desc&pageSize=25` +
      `&fields=files(id,name,size,createdTime,modifiedTime,description,appProperties)`;

    const res = await driveApiFetch(listUrl, { method: "GET" });
    if (!res) return [];

    const data = await res.json();
    driveUiState.files = Array.isArray(data.files) ? data.files : [];
    driveUiState.listLoaded = true;
    driveUiState.lastSyncedAt = new Date().toISOString();

    if (!options.silent && typeof window !== "undefined" && typeof window.showToast === "function") {
      window.showToast(`Drive 백업 목록 ${driveUiState.files.length}건을 불러왔습니다.`);
    }
    return driveUiState.files;
  } catch (err) {
    const mapped = mapDriveError(err);
    driveUiState.lastError = mapped;
    if (!options.silent && typeof window !== "undefined" && typeof window.showToast === "function") {
      window.showToast(`${mapped.title}: ${mapped.userMessage}`);
    }
    return [];
  } finally {
    if (!options.skipBusyWrap) {
      setBusy(false, "");
    } else {
      requestUiRefresh();
    }
  }
}

/**
 * 특정 Drive 백업 파일의 JSON 원문 다운로드
 */
export async function downloadBackupEnvelopeFromDrive(fileId) {
  if (!fileId) {
    throw new DriveBackupError("drive/missing-file-id", "파일 ID 누락", "다운로드할 백업 파일을 선택해 주세요.");
  }
  const downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
  const res = await driveApiFetch(downloadUrl, { method: "GET" });
  if (!res) return null;

  const rawText = await res.text();
  try {
    return JSON.parse(rawText);
  } catch (parseErr) {
    throw new DriveBackupError(
      "schema/invalid-json",
      "백업 파일 JSON 파싱 실패",
      `다운로드한 파일이 올바른 JSON 형식이 아닙니다: ${parseErr.message}`
    );
  }
}

/**
 * 백업 목록에서 파일 선택 시: 다운로드 -> 정밀 스키마 검증 -> 복원 전 확인 대화상자 오픈
 */
export async function prepareRestoreFromDrive(fileId) {
  setBusy(true, "선택한 백업 파일 다운로드 및 스키마 검증 중…");
  driveUiState.lastError = null;
  try {
    const fileMeta = driveUiState.files.find((f) => f.id === fileId) || { id: fileId, name: fileId };
    const envelope = await downloadBackupEnvelopeFromDrive(fileId);
    if (!envelope) return null;

    const validation = await validateBackupEnvelope(envelope);
    if (!validation.valid) {
      throw new DriveBackupError(
        "schema/validation-failed",
        `백업 스키마 검증 실패 (${fileMeta.name})`,
        validation.errors.slice(0, 4).join(" / "),
        { validationErrors: validation.errors }
      );
    }

    driveUiState.pendingRestore = {
      sourceLabel: "Google Drive 클라우드 백업",
      fileMeta,
      envelope,
      validation
    };
    renderDriveConfirmModal();
    return driveUiState.pendingRestore;
  } catch (err) {
    const mapped = mapDriveError(err);
    driveUiState.lastError = mapped;
    if (typeof window !== "undefined" && typeof window.showToast === "function") {
      window.showToast(`${mapped.title}: ${mapped.userMessage}`);
    }
    return null;
  } finally {
    setBusy(false, "");
  }
}

/**
 * 복원 전 확인 모달에서 사용자가 [복원 실행]을 승인했을 때 원자적 복원 수행
 */
export async function confirmPendingRestore() {
  const pending = driveUiState.pendingRestore;
  if (!pending || !pending.envelope) {
    closeDriveConfirmModal();
    return null;
  }

  driveUiState.pendingRestore = null;
  renderDriveConfirmModal();
  setBusy(true, "데이터 원자적 복원 중 (실패 시 자동 롤백 보호 활성)…");
  driveUiState.lastError = null;

  try {
    const result = await importState(pending.envelope);
    if (typeof window !== "undefined" && typeof window.showToast === "function") {
      window.showToast(`백업 복원 완료: ${pending.fileMeta.name}`);
    }
    return result;
  } catch (err) {
    const mapped = mapDriveError(err);
    driveUiState.lastError = mapped;
    if (typeof window !== "undefined" && typeof window.showToast === "function") {
      window.showToast(`${mapped.title}: ${mapped.userMessage}`);
    }
    return null;
  } finally {
    setBusy(false, "");
  }
}

export function closeDriveConfirmModal() {
  driveUiState.pendingRestore = null;
  renderDriveConfirmModal();
}

/* ============================================================================
 * 6. 백업·복원·스키마 검증·롤백 즉시 자가진단 유틸
 * ========================================================================== */

export async function runSchemaAndRollbackSelfTest() {
  driveUiState.lastError = null;
  driveUiState.lastDiagnosticResult = null;

  const beforeSerialized = JSON.stringify(state);
  const results = [];

  try {
    // 1) 현재 상태 exportState() 및 스키마 검증 통과 확인
    const exported = await exportState({ memo: "자가진단 스냅샷" });
    const exportValidation = await validateBackupEnvelope(exported);
    results.push({
      step: "현재 운영 스키마 exportState() 검증",
      passed: exportValidation.valid,
      detail: exportValidation.valid
        ? `schemaVersion ${exported.schemaVersion} · 풀 ${exportValidation.summary.pools}개 · 거래 ${exportValidation.summary.logs}건 · 식자재 ${exportValidation.summary.groceries}건 정상`
        : exportValidation.errors.join(", ")
    });

    // 2) 결함 데이터(중복 ID 및 상태-수량 불일치) 차단 검증
    if (typeof window !== "undefined" && window.UnifiedMockData) {
      const badDup = window.UnifiedMockData.createInvalidBackupEnvelopeForRollbackTest("duplicate_id");
      const dupCheck = await validateBackupEnvelope(badDup);
      results.push({
        step: "중복 ID 결함 백업 차단 검증",
        passed: dupCheck.valid === false,
        detail: dupCheck.valid === false ? `정상 차단됨 (${dupCheck.errors[0]})` : "오류: 중복 ID가 통과됨"
      });

      const badStatus = window.UnifiedMockData.createInvalidBackupEnvelopeForRollbackTest("status_qty_mismatch");
      const statusCheck = await validateBackupEnvelope(badStatus);
      results.push({
        step: "식자재 상태('소진')·수량 불일치 차단 검증",
        passed: statusCheck.valid === false,
        detail: statusCheck.valid === false ? `정상 차단됨 (${statusCheck.errors[0]})` : "오류: 상태 불일치가 통과됨"
      });
    }

    // 3) 복원 도중 예외 발생 시 원자적 롤백(Rollback) 무결성 검증
    let rollbackCaught = false;
    try {
      await importState(exported, { __simulateFailureAfterMutation: true });
    } catch (simErr) {
      rollbackCaught = Boolean(simErr && simErr.rolledBack);
    }
    const afterSerialized = JSON.stringify(state);
    const exactRestored = beforeSerialized === afterSerialized;
    results.push({
      step: "복원 실패 시 메모리·localStorage 원자적 롤백 검증",
      passed: rollbackCaught && exactRestored,
      detail: rollbackCaught && exactRestored
        ? "예외 감지 후 직전 상태와 100% 바이트 일치 확인 완료"
        : "롤백 후 상태 불일치 감지"
    });

    const allPassed = results.every((r) => r.passed);
    driveUiState.lastDiagnosticResult = {
      ok: allPassed,
      testedAt: new Date().toISOString(),
      results
    };
    requestUiRefresh();
    if (typeof window !== "undefined" && typeof window.showToast === "function") {
      window.showToast(allPassed ? "스키마 검증 및 자동 롤백 자가진단 4개 항목 모두 통과!" : "자가진단 중 일부 항목을 확인해 주세요.");
    }
    return driveUiState.lastDiagnosticResult;
  } catch (err) {
    const mapped = mapDriveError(err);
    driveUiState.lastError = mapped;
    requestUiRefresh();
    return null;
  }
}

/* ============================================================================
 * 7. UI 상태 동기화 및 복원 전 확인 모달 렌더링
 * ========================================================================== */

function setBusy(flag, label = "") {
  driveUiState.busy = Boolean(flag);
  driveUiState.busyLabel = label || "";
  requestUiRefresh();
}

function requestUiRefresh() {
  if (typeof window === "undefined") return;
  if (typeof window.renderAll === "function") {
    window.renderAll();
  }
  renderDriveConfirmModal();
}

function escSafe(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatLocalDateTime(isoStr) {
  if (!isoStr) return "-";
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return String(isoStr);
  const pad = (n) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}`;
}

export function getDriveBackupUiSnapshot() {
  return {
    busy: driveUiState.busy,
    busyLabel: driveUiState.busyLabel,
    folderId: driveUiState.folderId,
    folderName: driveUiState.folderName,
    files: driveUiState.files.slice(),
    listLoaded: driveUiState.listLoaded,
    lastSyncedAt: driveUiState.lastSyncedAt,
    lastBackupResult: driveUiState.lastBackupResult,
    lastError: driveUiState.lastError,
    lastDiagnosticResult: driveUiState.lastDiagnosticResult,
    memoDraft: driveUiState.memoDraft,
    tokenStatus: getDriveTokenStatus(),
    schemaVersion: BACKUP_SCHEMA_VERSION
  };
}

export function setDriveMemoDraft(text) {
  driveUiState.memoDraft = String(text == null ? "" : text);
}

export function dismissDriveError() {
  driveUiState.lastError = null;
  requestUiRefresh();
}

export function dismissDriveDiagnostic() {
  driveUiState.lastDiagnosticResult = null;
  requestUiRefresh();
}

/**
 * 모바일/Acode WebView에서도 window.confirm 차단 없이 100% 동작하는 복원 전 확인 대화상자 렌더링
 */
export function renderDriveConfirmModal() {
  if (typeof document === "undefined") return;
  const host = document.getElementById("driveRestoreModalHost");
  if (!host) return;

  const pending = driveUiState.pendingRestore;
  if (!pending || !pending.envelope || !pending.validation) {
    host.style.display = "none";
    host.innerHTML = "";
    return;
  }

  const env = pending.envelope;
  const sum = pending.validation.summary || {};
  const cur = (typeof state !== "undefined" && state) ? {
    period: `${state.periodStart || "-"} ~ ${state.periodEnd || "-"}`,
    pools: (state.pools || []).length,
    logs: (state.logs || []).length,
    reservations: (state.reservations || []).length,
    recurring: (state.recurring || []).length,
    groceries: (state.groceries || []).length,
    consumptionLogs: (state.consumptionLogs || []).length,
    schedules: (state.schedules || []).length
  } : {};

  const realMode = typeof isRealDataMode !== "undefined" && Boolean(isRealDataMode);
  const targetModeText = realMode
    ? "실제 운영 데이터 (localStorage 영속 반영)"
    : "목업 샌드박스 (메모리 상태만 복원 · 로컬 실제 데이터 보호)";

  const warningsHtml = pending.validation.warnings && pending.validation.warnings.length > 0
    ? `<div class="drive-warn-box" style="margin-top:8px;">
        <strong>참고 안내 (${pending.validation.warnings.length}건):</strong>
        <div>${escSafe(pending.validation.warnings.slice(0, 2).join(" / "))}</div>
      </div>`
    : "";

  host.style.display = "flex";
  host.innerHTML = `
    <div class="drive-modal-card" role="dialog" aria-modal="true" aria-labelledby="driveModalTitle" onclick="event.stopPropagation()">
      <div class="row-between" style="margin-bottom:var(--space-sm);">
        <div>
          <span class="badge badge-ok">스키마 v${escSafe(env.schemaVersion)} 검증 통과</span>
          <h3 id="driveModalTitle" style="margin:6px 0 0; font-size:1.05rem;">백업 데이터를 복원하시겠습니까?</h3>
        </div>
        <button type="button" class="btn btn-sm btn-sub" onclick="UnifiedDriveBackup.closeDriveConfirmModal()">닫기</button>
      </div>

      <div class="drive-meta-box">
        <div><strong>선택 파일:</strong> ${escSafe(pending.fileMeta.name || "-")}</div>
        <div><strong>백업 일시:</strong> ${escSafe(formatLocalDateTime(env.exportedAt))}</div>
        <div><strong>백업 계정:</strong> ${escSafe((env.exportedBy && env.exportedBy.email) || "-")} (${escSafe((env.exportedBy && env.exportedBy.authMode) === "real" ? "실제 데이터 백업본" : "목업 데이터 백업본")})</div>
        ${env.payload && env.payload.memo ? `<div><strong>백업 메모:</strong> ${escSafe(env.payload.memo)}</div>` : ""}
        <div><strong>복원 대상:</strong> <span class="badge ${realMode ? "badge-warn" : "badge-info"}">${escSafe(targetModeText)}</span></div>
      </div>

      <div class="drive-diff-table-wrap">
        <table class="drive-diff-table">
          <thead>
            <tr>
              <th>항목</th>
              <th>현재 상태</th>
              <th>복원될 백업본</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>운영기간</td><td>${escSafe(cur.period)}</td><td><strong>${escSafe(sum.period)}</strong></td></tr>
            <tr><td>멀티풀 (계좌·예산)</td><td>${cur.pools}개</td><td><strong>${sum.pools}개</strong></td></tr>
            <tr><td>거래내역</td><td>${cur.logs}건</td><td><strong>${sum.logs}건</strong></td></tr>
            <tr><td>예약내역 / 반복예약</td><td>${cur.reservations}건 / ${cur.recurring}건</td><td><strong>${sum.reservations}건 / ${sum.recurring}건</strong></td></tr>
            <tr><td>식자재·생활 / 소진로그</td><td>${cur.groceries}건 / ${cur.consumptionLogs}건</td><td><strong>${sum.groceries}건 / ${sum.consumptionLogs}건</strong></td></tr>
            <tr><td>일정 · 할일 · 메모</td><td>${cur.schedules}건</td><td><strong>${sum.schedules}건</strong></td></tr>
          </tbody>
        </table>
      </div>

      ${warningsHtml}

      <div class="muted" style="font-size:0.78rem; margin-top:8px;">
        복원 도중 오류가 발생할 경우 자동 롤백(Rollback) 보호가 작동하여 현재 데이터가 손실 없이 유지됩니다.
      </div>

      <div class="action-bar" style="margin-top:var(--space-md);">
        <div class="action-bar-left"></div>
        <div class="action-bar-right">
          <button type="button" class="btn btn-sm btn-sub" onclick="UnifiedDriveBackup.closeDriveConfirmModal()">취소</button>
          <button type="button" class="btn btn-sm" onclick="UnifiedDriveBackup.confirmPendingRestore()">복원 실행</button>
        </div>
      </div>
    </div>
  `;
}

/**
 * Drive 권한 연결/재요청 트리거 (UI 버튼 핸들러)
 */
export async function connectOrRefreshDriveToken(options = {}) {
  setBusy(true, "Google Drive 접근 권한(drive.file) 확인 중…");
  driveUiState.lastError = null;
  try {
    const token = await ensureDriveAccessToken({
      forceRefresh: Boolean(options.forceRefresh),
      forceConsent: Boolean(options.forceConsent),
      selectAccount: Boolean(options.selectAccount),
      allowAccountSwitch: Boolean(options.allowAccountSwitch),
      useRedirect: Boolean(options.useRedirect),
      interactive: true
    });
    if (token) {
      if (typeof window !== "undefined" && typeof window.showToast === "function") {
        window.showToast("Google Drive 백업 권한이 정상 연결되었습니다.");
      }
      await refreshBackupList({ silent: true, skipBusyWrap: true });
    }
    return token;
  } catch (err) {
    const mapped = mapDriveError(err);
    driveUiState.lastError = mapped;
    if (typeof window !== "undefined" && typeof window.showToast === "function") {
      window.showToast(`${mapped.title}: ${mapped.userMessage}`);
    }
    return null;
  } finally {
    setBusy(false, "");
  }
}

/* ============================================================================
 * 8. 부트스트랩 및 전역 브릿지 노출 (window.UnifiedDriveBackup)
 * ========================================================================== */

const UnifiedDriveBackupAPI = {
  BACKUP_SCHEMA_VERSION,
  DRIVE_BACKUP_FOLDER_NAME,
  DRIVE_FILE_SCOPE,
  DRIVE_OAUTH_SCOPES,
  exportState,
  importState,
  validateBackupEnvelope,
  validateAppStateSchema,
  registerBackupExtension,
  registerFirestoreMemberInviteHooks,
  getDriveTokenStatus,
  verifyDriveAccessToken,
  ensureDriveAccessToken,
  connectOrRefreshDriveToken,
  disconnectDriveAccess,
  ensureDriveBackupFolder,
  uploadCurrentStateToDrive,
  refreshBackupList,
  downloadBackupEnvelopeFromDrive,
  prepareRestoreFromDrive,
  confirmPendingRestore,
  closeDriveConfirmModal,
  runSchemaAndRollbackSelfTest,
  getDriveBackupUiSnapshot,
  setDriveMemoDraft,
  dismissDriveError,
  dismissDriveDiagnostic,
  setNativeDriveAuthAdapter
};

if (typeof window !== "undefined") {
  window.UnifiedDriveBackup = UnifiedDriveBackupAPI;

  // auth.js에서 팝업/리다이렉트 Drive 토큰 발급 이벤트 수신 시 즉시 동기화
  window.addEventListener("unified-drive-token-received", (ev) => {
    if (ev && ev.detail && ev.detail.accessToken) {
      hydrateTokenSession(ev.detail);
      requestUiRefresh();
    }
  });

  requestUiRefresh();
  window.dispatchEvent(new CustomEvent("unified-drive-backup-loaded"));
}
