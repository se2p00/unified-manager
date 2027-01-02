function pad2(n) {
  return String(n).padStart(2, '0');
}

function getCurrentDateObj() {
  return new Date();
}

function getCurrentYmd(d) {
  const dt = d instanceof Date ? d : getCurrentDateObj();
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

function getCurrentTimeMin(d) {
  const dt = d instanceof Date ? d : getCurrentDateObj();
  return `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
}

function getCurrentTimeSec(d) {
  const dt = d instanceof Date ? d : getCurrentDateObj();
  return `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}:${pad2(dt.getSeconds())}`;
}

function getCurrentTimestampMin(d) {
  const dt = d instanceof Date ? d : getCurrentDateObj();
  return `${getCurrentYmd(dt)} ${getCurrentTimeMin(dt)}`;
}

function getCurrentTimestampSec(d) {
  const dt = d instanceof Date ? d : getCurrentDateObj();
  return `${getCurrentYmd(dt)} ${getCurrentTimeSec(dt)}`;
}

function formatTimestampToMin(ts) {
  const s = String(ts || '').trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2})/);
  if (m) return `${m[1]} ${m[2]}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return s || '-';
}

function formatTimeToMin(t) {
  const s = String(t || '').trim();
  const m = s.match(/^(\d{1,2}):(\d{2})/);
  if (m) return `${pad2(m[1])}:${m[2]}`;
  return s;
}

// TODAY는 항상 실시간 현재 날짜(YYYY-MM-DD)를 동적으로 반환
Object.defineProperty(globalThis, 'TODAY', {
  get() { return getCurrentYmd(); },
  configurable: true
});
let state = null;
let currentTab = 'dashboard';
let quickDrawer = null;
let groceryFilter = { status: 'active', storage: 'all', category: 'all', search: '' };
let groceryInputMode = 'none'; // 'none' | 'chip' | 'text' | 'json'
let groceryEditingId = null;
let groceryDraft = null;
let partialUseId = null;
let partialAmountInput = '';
let selectedGroceryIds = new Set();
let grocerySelectMode = false;
let showCatManager = false;
let editingCatIdx = null;
let aiExportVisible = false;
let aiExportText = '';

// Dashboard pool inline editor state
let dashPoolEditId = null;
let dashPoolDraft = null;

// Data tab UI state
let dataSectionExpanded = {};
let dataSearch = {};
let dataSelectMode = {};
let dataBulkSelected = { logs: new Set(), reservations: new Set(), recurring: new Set(), pools: new Set(), groceries: new Set(), schedules: new Set() };
let dataNewForm = null; // { type: 'logs'|... }
let dataEditTarget = null; // { type, id }
let dataDraft = null;
let dataExportPreview = { type: 'all', fmt: 'json', title: '', text: '', visible: false };
let logsSelectedExportPreview = { visible: false, count: 0, text: '' };
let logsSortOrder = 'desc';
let logsDupCheckPanel = { visible: false };
let logEditGroceryDrawer = null;
let dataRestoreModal = { visible: false, fmt: 'json', text: '' };
let dataBulkEditPanel = null; // { type, val }
let logToRecurringDraft = null; // { logId, title, category, type, poolName, amount, baseDate, time, cyclePreset, cycle, bizDayRule, active }

function createDefaultState() {
  return {
    theme: 'light',
    role: 'admin',
    lastUpdated: getCurrentTimestampSec(),
    periodStart: '2026-12-15',
    periodEnd: '2027-01-14',
    firebaseConfigText: `{\n  \"apiKey\": \"AIzaSyCEypw1SU4PM2JEDq0pAd97-lTs62xQ6uk\",\n  \"authDomain\": \"gen-lang-client-0445661123.firebaseapp.com\",\n  \"projectId\": \"gen-lang-client-0445661123\",\n  \"storageBucket\": \"gen-lang-client-0445661123.firebasestorage.app\",\n  \"messagingSenderId\": \"65769781016\",\n  \"appId\": \"1:65769781016:web:1fb5395726e2a6eb2ed06d\",\n  \"measurementId\": \"G-7Z4TPQ16D4\"\n}`,
    firebaseDocId: 'family-main-2026',
    firebaseConnected: false,
    collapsedCards: {},
    cardOrder: {
      dashboard: ['dash-kpi', 'dash-quick', 'dash-ovd', 'dash-reservations', 'dash-summaries', 'dash-expiry-groceries'],
      grocery: ['groc-overview', 'groc-reorder', 'groc-ai', 'groc-inventory'],
      analytics: ['ana-category-breakdown', 'ana-kpis', 'ana-cats', 'ana-consumption-logs'],
      data: ['data-drive-backup', 'data-backup', 'data-logs', 'data-reservations', 'data-recurring', 'data-pools', 'data-groceries', 'data-schedules'],
      settings: ['set-auth', 'set-role', 'set-firebase']
    },
    itemCategories: [
      { name: '신선', kind: 'food' },
      { name: '채소', kind: 'food' },
      { name: '과일', kind: 'food' },
      { name: '정육', kind: 'food' },
      { name: '수산', kind: 'food' },
      { name: '유제품', kind: 'food' },
      { name: '조미료', kind: 'seasoning' },
      { name: '조리기구', kind: 'equipment' },
      { name: '생활소모품', kind: 'supply' }
    ],
    pools: [
      { id: 'p_ovd_1', name: '국민주거래', type: 'ovd', accountKind: 'limit', balance: -1602158, creditLimit: 2300000, parentPoolId: '', includeInBudget: false, aliases: [] },
      { id: 'p_vir_1', name: '입출금', type: 'syn', accountKind: 'budget', balance: 697842, creditLimit: 0, parentPoolId: 'p_ovd_1', includeInBudget: true, aliases: [] },
      { id: 'p_ovd_2', name: '마통계좌', type: 'ovd', accountKind: 'limit', balance: 0, creditLimit: 3000000, parentPoolId: '', includeInBudget: false, aliases: [] },
      { id: 'p_vir_2', name: '마통', type: 'vir', accountKind: 'budget', balance: 2000000, creditLimit: 0, parentPoolId: 'p_ovd_2', includeInBudget: false, aliases: [] },
      { id: 'p_sub_1', name: '토스뱅크', type: 'sub', accountKind: 'normal', balance: 53276, creditLimit: 0, parentPoolId: '', includeInBudget: true, aliases: [] },
      { id: 'p_pay_1', name: '토스페이머니', type: 'pay', accountKind: 'budget', balance: 2498, creditLimit: 0, parentPoolId: '', includeInBudget: true, aliases: [] },
      { id: 'p_pay_2', name: '네이버페이머니', type: 'pay', accountKind: 'budget', balance: 28700, creditLimit: 0, parentPoolId: '', includeInBudget: true, aliases: [] },
      { id: 'p_ind_1', name: '문화누리', type: 'ind', accountKind: 'external', balance: 8952, creditLimit: 0, parentPoolId: '', includeInBudget: false, aliases: [] },
      { id: 'p_crd_1', name: 'KB굿데이카드', type: 'crd', accountKind: 'external', balance: -126000, creditLimit: 0, parentPoolId: '', includeInBudget: false, aliases: [], billingStartDay: 3, billingEndDay: 2, paymentDay: 16, adjustBusinessDay: true, paymentPoolId: 'p_vir_1' }
    ],
    logs: [
      { id: 'l1', date: '2026-12-19', time: '22:31', type: '지출', method: '토스페이머니', amount: 35900, desc: '배달의민족 · 다이어트 타코 샐러드 외 2개 (공동생활비-식사배달)', isHomecook: false },
      { id: 'l2', date: '2026-12-19', time: '14:54', type: '지출', method: '네이버페이머니', amount: 21300, desc: '사세 가라아게 1kg (공동생활비-장보기)', isHomecook: false },
      { id: 'l3', date: '2026-12-18', time: '23:59', type: '수입', method: '토스뱅크', amount: 1, desc: '통장 이자 (내 토스뱅크 통장)', isHomecook: false },
      { id: 'l4', date: '2026-12-18', time: '16:42', type: '수입', method: '입출금', amount: 50000, desc: '사빈이 공동생활비 보전', isHomecook: false },
      { id: 'l5', date: '2026-12-18', time: '10:27', type: '지출', method: '토스페이머니', amount: 5900, desc: '토스프라임 (공동생활비-고정비)', isHomecook: false },
      { id: 'l6', date: '2026-12-17', time: '19:23', type: '수입', method: '입출금', amount: 4, desc: '체크카드 복권 당첨', isHomecook: false },
      { id: 'l7', date: '2026-12-17', time: '18:49', type: '지출', method: 'KB굿데이카드', amount: 56000, desc: '우래옥 평양냉면 곱배기 2그릇 w 사빈 (공동생활비-식사배달)', isHomecook: false }
    ],
    consumptionLogs: [
      { id: 'cl1', timestamp: '2026-12-15 19:30', itemId: 'g5', itemName: '오아시스 제주청정우유(지난병)', category: '유제품', usedQty: '900ml (전량)', cost: 1920, note: '전량 소진' },
      { id: 'cl2', timestamp: '2026-12-14 20:15', itemId: 'g4', itemName: '한돈 뒷다리 찌개용', category: '정육', usedQty: '300g (부분)', cost: 3648, note: '김치찌개 조리' },
      { id: 'cl3', timestamp: '2026-12-13 13:10', itemId: 'g9', itemName: '우리밀 허니 카스테라', category: '신선', usedQty: '80g (전량)', cost: 1520, note: '간식 소진' }
    ],
    reservations: [
      { id: 'r1', date: '12/23', type: '지출', poolName: 'KB굿데이카드', amount: 70000, title: 'LH관리비 선차감 후 잔액 (대규-고정비)', includeInReserve: false, executed: false },
      { id: 'r2', date: '12/28', type: '지출', poolName: '입출금', amount: 180000, title: '천호주차장 월주차 (공동생활비-고정비)', includeInReserve: true, executed: false },
      { id: 'r3', date: '12/31', type: '지출', poolName: '입출금', amount: 163600, title: 'LH임대료 (대규-고정비)', includeInReserve: true, executed: false },
      { id: 'r4', date: '01/02', type: '지출', poolName: '마통', amount: 11000, title: '마통 이자', includeInReserve: false, executed: false },
      { id: 'res_crd_p_crd_1_20261203', date: '01/18', type: '지출', poolName: '입출금', amount: 126000, title: 'KB굿데이카드 대금결제 (당기 12-03~01-02 누계)', includeInReserve: false, executed: false, crdPoolId: 'p_crd_1', crdLinkRole: 'accum', crdCycleKind: 'current', crdPeriodStart: '2026-12-03', crdPeriodEnd: '2027-01-02', crdManualOffset: 0, crdLastAutoSum: 126000, crdLogSum: 56000, crdResSum: 70000 }
    ],
    recurring: [
      { id: 'rec1', cycle: '매월 28일', type: '지출', poolName: '입출금', amount: 180000, title: '천호주차장 월주차', category: '공동생활비-고정비', baseDate: '2026-12-28', time: '12:00', bizDayRule: 'none', active: true },
      { id: 'rec2', cycle: '매월 말일', type: '지출', poolName: '입출금', amount: 163600, title: 'LH임대료', category: '대규-고정비', baseDate: '2026-12-31', time: '12:00', bizDayRule: 'none', active: true },
      { id: 'rec3', cycle: '매월 18일', type: '지출', poolName: '토스페이머니', amount: 5900, title: '토스프라임', category: '공동생활비-고정비', baseDate: '2026-12-18', time: '10:27', bizDayRule: 'none', active: true }
    ],
    groceries: [
      { id: 'g1', name: '오아시스 제주청정우유', qtyNum: 900, qtyUnit: 'ml', initialQtyNum: 900, storage: '냉장', status: '입고중', category: '유제품', stockedDate: '2026-12-11', expiryDate: '2026-12-17', price: 3840, buyCount: 4, isFoodCostTarget: true, updatedAt: '2026-12-11 10:00' },
      { id: 'g2', name: '바르게 만든 순콩비지', qtyNum: 420, qtyUnit: 'g', initialQtyNum: 420, storage: '냉장해동', status: '입고중', category: '신선', stockedDate: '2026-12-12', expiryDate: '2026-12-18', price: 2064, buyCount: 2, isFoodCostTarget: true, updatedAt: '2026-12-12 14:20' },
      { id: 'g3', name: '국내산 양파', qtyNum: 4, qtyUnit: '개', initialQtyNum: 6, storage: '실온', status: '입고중', category: '채소', stockedDate: '2026-12-04', expiryDate: '2026-12-19', price: 2392, buyCount: 3, isFoodCostTarget: true, updatedAt: '2026-12-14 09:00' },
      { id: 'g4', name: '한돈 뒷다리 찌개용', qtyNum: 200, qtyUnit: 'g', initialQtyNum: 500, storage: '냉동', status: '입고중', category: '정육', stockedDate: '2026-12-04', expiryDate: '2027-06-04', price: 6080, buyCount: 3, isFoodCostTarget: true, updatedAt: '2026-12-14 20:15' },
      { id: 'g5', name: '오아시스 제주청정우유(지난병)', qtyNum: 0, qtyUnit: 'ml', initialQtyNum: 900, storage: '냉장', status: '소진', category: '유제품', stockedDate: '2026-12-04', expiryDate: '2026-12-11', price: 1920, buyCount: 4, isFoodCostTarget: true, updatedAt: '2026-12-15 19:30' },
      { id: 'g6', name: '닥터오트커 모짜렐라 피자', qtyNum: 1, qtyUnit: '판', initialQtyNum: 1, storage: '냉동', status: '배송중', category: '신선', stockedDate: '2026-12-17', expiryDate: '2027-06-17', price: 4384, buyCount: 2, isFoodCostTarget: true, updatedAt: '2026-12-16 09:30' },
      { id: 'g7', name: '소백산 못난이 사과 부사', qtyNum: 8, qtyUnit: '개', initialQtyNum: 8, storage: '냉장', status: '배송중', category: '과일', stockedDate: '2026-12-17', expiryDate: '2026-12-24', price: 7040, buyCount: 3, isFoodCostTarget: true, updatedAt: '2026-12-16 09:30' },
      { id: 'g8', name: '국산 무농약 계란', qtyNum: 0, qtyUnit: '구', initialQtyNum: 30, storage: '냉장', status: '소진', category: '유제품', stockedDate: '2026-12-01', expiryDate: '2026-12-15', price: 8900, buyCount: 5, isFoodCostTarget: true, updatedAt: '2026-12-15 08:20' },
      { id: 'g9', name: '우리밀 허니 카스테라', qtyNum: 0, qtyUnit: 'g', initialQtyNum: 80, storage: '실온', status: '소진', category: '신선', stockedDate: '2026-12-04', expiryDate: '2026-12-14', price: 1520, buyCount: 1, isFoodCostTarget: true, updatedAt: '2026-12-13 13:10' },
      { id: 'g10', name: '양조간장 & 참기름 세트', qtyNum: 1, qtyUnit: '세트', initialQtyNum: 1, storage: '실온', status: '입고중', category: '조미료', stockedDate: '2026-11-10', expiryDate: '', price: 12500, buyCount: 2, isFoodCostTarget: true, updatedAt: '2026-11-10 12:00' },
      { id: 'g11', name: '에어프라이어 5.5L / 26cm 무쇠팬', qtyNum: 2, qtyUnit: '개', initialQtyNum: 2, storage: '', status: '입고중', category: '조리기구', stockedDate: '2026-03-15', expiryDate: '', price: 0, buyCount: 1, isFoodCostTarget: false, updatedAt: '2026-03-15 10:00' },
      { id: 'g12', name: '도톰한 키친타올', qtyNum: 2, qtyUnit: '롤', initialQtyNum: 4, storage: '실온', status: '입고중', category: '생활소모품', stockedDate: '2026-12-12', expiryDate: '', price: 8900, buyCount: 4, isFoodCostTarget: false, updatedAt: '2026-12-12 16:15' }
    ],
    schedules: [
      { id: 's1', date: '2026-12-12', tag: '메모', text: '관리 : 주행거리 157,616km 주행가능 419km 평균연비 14.6 잔여량 3/4', done: false },
      { id: 's2', date: '2026-12-07', tag: '메모', text: '차량 주행거리 157,516km 잔여 538km 최근 주유 11/19', done: false },
      { id: 's3', date: '2026-12-04', tag: '메모', text: '차량 주행거리 157,510km 잔여 566km 최근 주유 11/19', done: false },
      { id: 's4', date: '2026-11-15', tag: '메모', text: '사빈 월 평균 순수입 158만원, 주거 및 의료비 -50만원, 공동생활비 -60만원, 잔여 48만원', done: false }
    ]
  };
}

function normalizeState(raw) {
  const def = createDefaultState();
  if (!raw || typeof raw !== 'object') return def;
  const merged = Object.assign({}, def, raw);
  if (
    !merged.firebaseConfigText ||
    merged.firebaseConfigText.includes('DemoKey') ||
    merged.firebaseConfigText.includes('REDACTED') ||
    merged.firebaseConfigText.includes('unified-manager-webapp-proto') ||
    merged.firebaseConfigText.includes('household-ledger') ||
    merged.firebaseConfigText.includes('AQ.') ||
    merged.firebaseConfigText.length < 50
  ) {
    merged.firebaseConfigText = def.firebaseConfigText;
  }
  if (!merged.collapsedCards || typeof merged.collapsedCards !== 'object') merged.collapsedCards = {};
  if (!merged.lastUpdated || typeof merged.lastUpdated !== 'string') merged.lastUpdated = getCurrentTimestampSec();
  if (!merged.cardOrder) merged.cardOrder = def.cardOrder;
  Object.keys(def.cardOrder).forEach(k => {
    if (!Array.isArray(merged.cardOrder[k]) || merged.cardOrder[k].length === 0) {
      merged.cardOrder[k] = def.cardOrder[k];
    }
  });
  if (!merged.cardOrder.settings.includes('set-auth')) {
    merged.cardOrder.settings = ['set-auth', ...merged.cardOrder.settings];
  }
  if (!merged.cardOrder.data.includes('data-drive-backup')) {
    const backupIdx = merged.cardOrder.data.indexOf('data-backup');
    if (backupIdx >= 0) merged.cardOrder.data.splice(backupIdx, 0, 'data-drive-backup');
    else merged.cardOrder.data.unshift('data-drive-backup');
  }
  if (!merged.cardOrder.analytics.includes('ana-category-breakdown')) {
    merged.cardOrder.analytics = ['ana-category-breakdown', ...merged.cardOrder.analytics];
  }
  if (!merged.cardOrder.dashboard.includes('dash-reservations')) {
    const sumIdx = merged.cardOrder.dashboard.indexOf('dash-summaries');
    if (sumIdx >= 0) merged.cardOrder.dashboard.splice(sumIdx, 0, 'dash-reservations');
    else merged.cardOrder.dashboard.push('dash-reservations');
  }
  if (!merged.cardOrder.dashboard.includes('dash-expiry-groceries')) {
    const sumIdx = merged.cardOrder.dashboard.indexOf('dash-summaries');
    if (sumIdx >= 0) merged.cardOrder.dashboard.splice(sumIdx + 1, 0, 'dash-expiry-groceries');
    else merged.cardOrder.dashboard.push('dash-expiry-groceries');
  }
  if (!Array.isArray(merged.itemCategories) || merged.itemCategories.length === 0) merged.itemCategories = def.itemCategories;
  if (!Array.isArray(merged.pools)) merged.pools = def.pools;
  if (Array.isArray(merged.pools)) {
    merged.pools = merged.pools.map(p => {
      const base = Object.assign({}, p, {
        aliases: Array.isArray(p.aliases) ? p.aliases : [],
        includeInBudget: p.includeInBudget !== undefined ? Boolean(p.includeInBudget) : (p.type === 'ovd' || p.type === 'pay')
      });
      return base.type === 'crd' ? Object.assign({
        billingStartDay: 3,
        billingEndDay: 2,
        paymentDay: 16,
        adjustBusinessDay: true,
        paymentPoolId: ''
      }, base) : base;
    });
  }
  if (!Array.isArray(merged.logs)) merged.logs = def.logs;
  if (!Array.isArray(merged.consumptionLogs)) merged.consumptionLogs = def.consumptionLogs;
  if (!Array.isArray(merged.reservations)) merged.reservations = def.reservations;
  if (!Array.isArray(merged.recurring)) merged.recurring = def.recurring;
  if (!Array.isArray(merged.groceries)) merged.groceries = def.groceries;
  if (!Array.isArray(merged.schedules)) merged.schedules = def.schedules;
  merged.groceries = merged.groceries.map(g => Object.assign({
    id: 'g_' + Math.random().toString(36).slice(2, 7),
    name: '미지정 품목',
    qtyNum: 1,
    qtyUnit: '개',
    initialQtyNum: 1,
    storage: '냉장',
    status: '입고중',
    category: '신선',
    stockedDate: TODAY,
    expiryDate: '',
    price: 0,
    buyCount: 1,
    isFoodCostTarget: true,
    updatedAt: getCurrentTimestampSec()
  }, g));
  return merged;
}

function touchLastUpdated() {
  if (state && typeof state === 'object') {
    state.lastUpdated = getCurrentTimestampSec();
  }
}

// 관리자 인증 완료 시에만 true — false(목업 체험 모드)일 때는 실제 STORAGE_KEY를 덮어쓰지 않음
let isRealDataMode = false;
const THEME_PREF_KEY = 'unified_center_theme_pref';

function createMockSandboxState() {
  const mock = createDefaultState();
  try {
    const savedTheme = typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_PREF_KEY) : null;
    if (savedTheme === 'dark' || savedTheme === 'light') {
      mock.theme = savedTheme;
    } else if (state && (state.theme === 'dark' || state.theme === 'light')) {
      mock.theme = state.theme;
    }
  } catch (e) {}
  mock.logs = mock.logs.map(l => Object.assign({}, l, {
    desc: l.desc.startsWith('[목업] ') ? l.desc : '[목업] ' + l.desc
  }));
  return normalizeState(mock);
}

async function persistState(options) {
  const skipTouch = options && options.skipTouch;
  if (!skipTouch) {
    touchLastUpdated();
    if (typeof updateTimeStatusBanner === 'function') updateTimeStatusBanner();
  }
  try {
    if (typeof localStorage !== 'undefined' && state && state.theme) {
      localStorage.setItem(THEME_PREF_KEY, state.theme);
    }
  } catch (e) {}

  // 목업(비로그인/비관리자) 모드에서는 메모리 상태만 갱신하고 실제 로컬 데이터는 보호
  if (!isRealDataMode) {
    return;
  }

  try {
    if (typeof localStorage !== 'undefined' && state) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
  } catch (e) {}
  try {
    if (window.notebookAppApi && typeof window.notebookAppApi.setAppState === 'function') {
      await window.notebookAppApi.setAppState(state);
    }
  } catch (e) {}
}


const STORAGE_KEY = 'unified_center_webapp_v14';

// 목록 확장 상태 (식자재 재고, 재주문 추천, 분석 소진 로그)
let groceryListExpanded = false;
let groceryReorderExpanded = false;
let analyticsLogsExpanded = false;



let excludedSubCats = new Set();
