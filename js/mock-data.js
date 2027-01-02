/**
 * Unified Manager - Production-Grade Operational Mock Data & Seeding Utilities
 *
 * 데이터 원칙:
 * - 실제 운영 데이터(store.js / normalizeState)와 100% 동일한 스키마·필드·타입·제약조건 준수
 * - 축약형 더미나 임시 포맷 사용 금지
 * - 컬렉션 내 중복 ID 0건, 필수 필드 누락 0건, 날짜·상태·계좌 여력/카드 청구액 불일치 0건 보장
 */

(function initMockDataModule(globalScope) {
  'use strict';

  function shiftYmd(baseYmd, deltaDays) {
    const safeBase = (baseYmd && /^\d{4}-\d{2}-\d{2}$/.test(baseYmd))
      ? baseYmd
      : getCurrentYmd();
    const dt = new Date(safeBase + 'T00:00:00');
    dt.setDate(dt.getDate() + Number(deltaDays || 0));
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function toShortMd(ymd) {
    if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '01/01';
    return ymd.slice(5).replace('-', '/');
  }

  function getSafeFirebaseConfigText() {
    if (
      typeof globalScope.UnifiedAuth !== 'undefined' &&
      globalScope.UnifiedAuth &&
      globalScope.UnifiedAuth.FIREBASE_CONFIG
    ) {
      return JSON.stringify(globalScope.UnifiedAuth.FIREBASE_CONFIG, null, 2);
    }
    if (typeof createDefaultState === 'function') {
      return createDefaultState().firebaseConfigText;
    }
    return '';
  }

  /**
   * 백업/복원·교차 비교 검증을 즉시 수행할 수 있는 실제 운영 구조의 확장 데이터 세트 생성
   * 실행 시점(TODAY) 기준으로 모든 거래일·입고일·소비기한·카드 결제 주기가 정합성을 유지합니다.
   */
  function createVerificationOperationalState(refDateStr) {
    const refToday = (refDateStr && /^\d{4}-\d{2}-\d{2}$/.test(refDateStr))
      ? refDateStr
      : getCurrentYmd();

    const periodStart = shiftYmd(refToday, -14);
    const periodEnd = shiftYmd(refToday, 15);
    const nowTsSec = `${refToday} ${typeof getCurrentTimeSec === 'function' ? getCurrentTimeSec() : '12:00:00'}`;

    const crdPool = {
      id: 'p_crd_v1',
      name: 'KB굿데이카드',
      type: 'crd',
      accountKind: 'external',
      balance: -164300,
      creditLimit: 0,
      parentPoolId: '',
      includeInBudget: false,
      aliases: ['굿데이카드', 'KB카드'],
      billingStartDay: 3,
      billingEndDay: 2,
      paymentDay: 16,
      adjustBusinessDay: true,
      paymentPoolId: 'p_syn_v1'
    };

    // 당기 카드 주기 계산 (engine.js getCrdCycleInfo가 로드된 경우 동일 함수 사용)
    let crdCycle = null;
    if (typeof getCrdCycleInfo === 'function') {
      crdCycle = getCrdCycleInfo(crdPool, refToday);
    } else {
      crdCycle = {
        periodStart: shiftYmd(refToday, -20),
        periodEnd: shiftYmd(refToday, 10),
        paymentDateShort: toShortMd(shiftYmd(refToday, 24))
      };
    }

    // 카드 거래일 및 카드 예약일이 항상 당기 카드 주기(crdCycle) 안에 위치하도록 보정
    const cardTxDate1 = shiftYmd(refToday, -3) >= crdCycle.periodStart ? shiftYmd(refToday, -3) : crdCycle.periodStart;
    const cardTxDate2 = shiftYmd(refToday, -1) >= crdCycle.periodStart ? shiftYmd(refToday, -1) : crdCycle.periodStart;
    const cardResYmd = shiftYmd(refToday, 2) <= crdCycle.periodEnd ? shiftYmd(refToday, 2) : crdCycle.periodEnd;

    const cardLogSum = 42800 + 26500; // 69,300원
    const cardResSum = 95000;         // 95,000원
    const cardTotal = cardLogSum + cardResSum; // 164,300원
    crdPool.balance = -cardTotal;

    // ovd 한도 계좌 여력: 2,500,000 + (-1,420,000) = 1,080,000 (양방향 syn 풀 잔액과 정확히 일치)
    const pools = [
      {
        id: 'p_ovd_v1',
        name: '국민주거래',
        type: 'ovd',
        accountKind: 'limit',
        balance: -1420000,
        creditLimit: 2500000,
        parentPoolId: '',
        includeInBudget: false,
        aliases: ['국민통장', '주거래']
      },
      {
        id: 'p_syn_v1',
        name: '입출금',
        type: 'syn',
        accountKind: 'budget',
        balance: 1080000,
        creditLimit: 0,
        parentPoolId: 'p_ovd_v1',
        includeInBudget: true,
        aliases: ['생활비입출금']
      },
      {
        id: 'p_ovd_v2',
        name: '마통계좌',
        type: 'ovd',
        accountKind: 'limit',
        balance: -350000,
        creditLimit: 3000000,
        parentPoolId: '',
        includeInBudget: false,
        aliases: ['비상마통계좌']
      },
      {
        id: 'p_vir_v2',
        name: '마통',
        type: 'vir',
        accountKind: 'budget',
        balance: 1800000,
        creditLimit: 0,
        parentPoolId: 'p_ovd_v2',
        includeInBudget: false,
        aliases: ['마통예비비']
      },
      {
        id: 'p_sub_v1',
        name: '토스뱅크',
        type: 'sub',
        accountKind: 'normal',
        balance: 184520,
        creditLimit: 0,
        parentPoolId: '',
        includeInBudget: true,
        aliases: ['토스통장']
      },
      {
        id: 'p_pay_v1',
        name: '토스페이머니',
        type: 'pay',
        accountKind: 'budget',
        balance: 46800,
        creditLimit: 0,
        parentPoolId: '',
        includeInBudget: true,
        aliases: ['토스머니']
      },
      {
        id: 'p_pay_v2',
        name: '네이버페이머니',
        type: 'pay',
        accountKind: 'budget',
        balance: 63250,
        creditLimit: 0,
        parentPoolId: '',
        includeInBudget: true,
        aliases: ['네페머니']
      },
      {
        id: 'p_ind_v1',
        name: '지역화폐',
        type: 'ind',
        accountKind: 'external',
        balance: 31400,
        creditLimit: 0,
        parentPoolId: '',
        includeInBudget: false,
        aliases: ['경기지역화폐']
      },
      crdPool
    ];

    const logs = [
      {
        id: 'lv_1',
        date: refToday,
        time: '09:40',
        type: '지출',
        method: '네이버페이머니',
        amount: 24900,
        desc: '컬리N마트 무항생제 계란·우유·두부 장보기 (공동생활비-장보기)',
        isHomecook: false
      },
      {
        id: 'lv_2',
        date: cardTxDate2,
        time: '19:15',
        type: '지출',
        method: 'KB굿데이카드',
        amount: 26500,
        desc: '동네 정육식당 제육쌈밥 2인 저녁 (공동생활비-식사/외식)',
        isHomecook: false
      },
      {
        id: 'lv_3',
        date: shiftYmd(refToday, -2),
        time: '14:22',
        type: '수입',
        method: '입출금',
        amount: 300000,
        desc: '공동생활비 정기 분담금 입금 (공동생활비-보전)',
        isHomecook: false
      },
      {
        id: 'lv_4',
        date: cardTxDate1,
        time: '11:08',
        type: '지출',
        method: 'KB굿데이카드',
        amount: 42800,
        desc: '오아시스마켓 한우국거리·채소 꾸러미 (공동생활비-장보기)',
        isHomecook: false
      },
      {
        id: 'lv_5',
        date: shiftYmd(refToday, -4),
        time: '20:45',
        type: '지출',
        method: '토스페이머니',
        amount: 21900,
        desc: '배달의민족 숯불치킨 반마리 세트 (공동생활비-식사배달)',
        isHomecook: false
      },
      {
        id: 'lv_6',
        date: shiftYmd(refToday, -5),
        time: '08:12',
        type: '지출',
        method: '입출금',
        amount: 57360,
        desc: '메리츠 실손의료보험 자동이체 (대규-고정비)',
        isHomecook: false
      },
      {
        id: 'lv_7',
        date: shiftYmd(refToday, -6),
        time: '13:05',
        type: '지출',
        method: '지역화폐',
        amount: 14200,
        desc: '우리동네 약국 상비약 구입 (공동생활비-의료)',
        isHomecook: false
      },
      {
        id: 'lv_8',
        date: shiftYmd(refToday, -7),
        time: '06:00',
        type: '수입',
        method: '토스뱅크',
        amount: 642,
        desc: '토스뱅크 월 결산 이자 (공동생활비-금융)',
        isHomecook: false
      }
    ];

    const groceries = [
      {
        id: 'gv_1',
        name: '무항생제 동물복지 유정란',
        qtyNum: 18,
        qtyUnit: '구',
        initialQtyNum: 30,
        storage: '냉장',
        status: '입고중',
        category: '유제품',
        stockedDate: shiftYmd(refToday, -4),
        expiryDate: shiftYmd(refToday, 10),
        price: 9600,
        buyCount: 6,
        isFoodCostTarget: true,
        updatedAt: `${shiftYmd(refToday, -1)} 08:30:00`
      },
      {
        id: 'gv_2',
        name: '한우 1등급 양지 국거리',
        qtyNum: 150,
        qtyUnit: 'g',
        initialQtyNum: 300,
        storage: '냉장',
        status: '입고중',
        category: '정육',
        stockedDate: shiftYmd(refToday, -3),
        expiryDate: shiftYmd(refToday, 2),
        price: 16800,
        buyCount: 3,
        isFoodCostTarget: true,
        updatedAt: `${shiftYmd(refToday, -2)} 18:40:00`
      },
      {
        id: 'gv_3',
        name: '국산 유기농 손두부',
        qtyNum: 0,
        qtyUnit: '모',
        initialQtyNum: 2,
        storage: '냉장',
        status: '소진',
        category: '신선',
        stockedDate: shiftYmd(refToday, -6),
        expiryDate: shiftYmd(refToday, -1),
        price: 3800,
        buyCount: 5,
        isFoodCostTarget: true,
        updatedAt: `${shiftYmd(refToday, -2)} 19:00:00`
      },
      {
        id: 'gv_4',
        name: '제주 세척 당근',
        qtyNum: 3,
        qtyUnit: '개',
        initialQtyNum: 5,
        storage: '냉장',
        status: '입고중',
        category: '채소',
        stockedDate: shiftYmd(refToday, -5),
        expiryDate: shiftYmd(refToday, 9),
        price: 4500,
        buyCount: 2,
        isFoodCostTarget: true,
        updatedAt: `${shiftYmd(refToday, -3)} 12:15:00`
      },
      {
        id: 'gv_5',
        name: '노르웨이 생연어 필렛',
        qtyNum: 400,
        qtyUnit: 'g',
        initialQtyNum: 400,
        storage: '냉장해동',
        status: '입고중',
        category: '수산',
        stockedDate: shiftYmd(refToday, -1),
        expiryDate: shiftYmd(refToday, 1),
        price: 17900,
        buyCount: 2,
        isFoodCostTarget: true,
        updatedAt: `${shiftYmd(refToday, -1)} 17:00:00`
      },
      {
        id: 'gv_6',
        name: '사세 버팔로 윙봉 1kg',
        qtyNum: 1000,
        qtyUnit: 'g',
        initialQtyNum: 1000,
        storage: '냉동',
        status: '배송중',
        category: '정육',
        stockedDate: shiftYmd(refToday, 1),
        expiryDate: shiftYmd(refToday, 181),
        price: 15900,
        buyCount: 4,
        isFoodCostTarget: true,
        updatedAt: `${refToday} 09:45:00`
      },
      {
        id: 'gv_7',
        name: '천일염 국간장 900ml',
        qtyNum: 1,
        qtyUnit: '병',
        initialQtyNum: 1,
        storage: '실온',
        status: '입고중',
        category: '조미료',
        stockedDate: shiftYmd(refToday, -30),
        expiryDate: '',
        price: 7800,
        buyCount: 2,
        isFoodCostTarget: true,
        updatedAt: `${shiftYmd(refToday, -30)} 14:00:00`
      },
      {
        id: 'gv_8',
        name: '스테인리스 24cm 전골냄비',
        qtyNum: 1,
        qtyUnit: '개',
        initialQtyNum: 1,
        storage: '',
        status: '입고중',
        category: '조리기구',
        stockedDate: shiftYmd(refToday, -60),
        expiryDate: '',
        price: 39000,
        buyCount: 1,
        isFoodCostTarget: false,
        updatedAt: `${shiftYmd(refToday, -60)} 11:00:00`
      },
      {
        id: 'gv_9',
        name: '3겹 천연펄프 키친타올',
        qtyNum: 4,
        qtyUnit: '롤',
        initialQtyNum: 6,
        storage: '실온',
        status: '입고중',
        category: '생활소모품',
        stockedDate: shiftYmd(refToday, -10),
        expiryDate: '',
        price: 8400,
        buyCount: 4,
        isFoodCostTarget: false,
        updatedAt: `${shiftYmd(refToday, -4)} 10:10:00`
      }
    ];

    // 소진 원가 계산식이 groceries와 1:1 정합되도록 구성:
    // gv_1: 12/30 * 9600 = 3840원 (부분)
    // gv_2: 150/300 * 16800 = 8400원 (부분)
    // gv_3: 2/2 * 3800 = 3800원 (전량 소진 -> status: '소진', qtyNum: 0)
    const consumptionLogs = [
      {
        id: 'clv_1',
        timestamp: `${shiftYmd(refToday, -1)} 08:30:00`,
        itemId: 'gv_1',
        itemName: '무항생제 동물복지 유정란',
        category: '유제품',
        usedQty: '12구 (부분)',
        cost: 3840,
        note: '아침 에그스크램블 및 반찬 조리'
      },
      {
        id: 'clv_2',
        timestamp: `${shiftYmd(refToday, -2)} 19:00:00`,
        itemId: 'gv_3',
        itemName: '국산 유기농 손두부',
        category: '신선',
        usedQty: '2모 (전량)',
        cost: 3800,
        note: '소고기 두부전골 전량 소진'
      },
      {
        id: 'clv_3',
        timestamp: `${shiftYmd(refToday, -2)} 18:40:00`,
        itemId: 'gv_2',
        itemName: '한우 1등급 양지 국거리',
        category: '정육',
        usedQty: '150g (부분)',
        cost: 8400,
        note: '소고기 무국 및 전골 육수'
      }
    ];

    const recurring = [
      {
        id: 'recv_1',
        cycle: '매월 28일',
        type: '지출',
        poolName: '입출금',
        amount: 180000,
        title: '천호주차장 월주차',
        category: '공동생활비-고정비',
        baseDate: shiftYmd(refToday, 4),
        time: '12:00',
        bizDayRule: 'none',
        active: true
      },
      {
        id: 'recv_2',
        cycle: '매월 말일',
        type: '지출',
        poolName: '입출금',
        amount: 163600,
        title: 'LH임대료',
        category: '대규-고정비',
        baseDate: shiftYmd(refToday, 7),
        time: '12:00',
        bizDayRule: 'prev',
        active: true
      },
      {
        id: 'recv_3',
        cycle: '매월 18일',
        type: '지출',
        poolName: '토스페이머니',
        amount: 5900,
        title: '토스프라임 멤버십',
        category: '공동생활비-고정비',
        baseDate: shiftYmd(refToday, 9),
        time: '10:30',
        bizDayRule: 'none',
        active: true
      }
    ];

    const crdAccumId = `res_crd_${crdPool.id}_${crdCycle.periodStart.replace(/-/g, '')}`;
    const reservations = [
      {
        id: 'rv_1',
        date: toShortMd(cardResYmd),
        type: '지출',
        poolName: 'KB굿데이카드',
        amount: 95000,
        title: '아파트 관리비 카드 자동납부 (공동생활비-고정비)',
        includeInReserve: false,
        executed: false
      },
      {
        id: 'rv_2',
        date: toShortMd(shiftYmd(refToday, 4)),
        type: '지출',
        poolName: '입출금',
        amount: 180000,
        title: '천호주차장 월주차 (공동생활비-고정비)',
        includeInReserve: true,
        executed: false
      },
      {
        id: 'rv_3',
        date: toShortMd(shiftYmd(refToday, 7)),
        type: '지출',
        poolName: '입출금',
        amount: 163600,
        title: 'LH임대료 (대규-고정비)',
        includeInReserve: true,
        executed: false
      },
      {
        id: 'rv_4',
        date: toShortMd(shiftYmd(refToday, 11)),
        type: '지출',
        poolName: '마통',
        amount: 12400,
        title: '마통 월 결산이자',
        includeInReserve: false,
        executed: false
      },
      {
        id: crdAccumId,
        date: crdCycle.paymentDateShort,
        type: '지출',
        poolName: '입출금',
        amount: cardTotal,
        title: `KB굿데이카드 대금결제 (당기 ${crdCycle.periodStart.slice(5)}~${crdCycle.periodEnd.slice(5)} 누계)`,
        includeInReserve: true,
        executed: false,
        crdPoolId: crdPool.id,
        crdLinkRole: 'accum',
        crdCycleKind: 'current',
        crdPeriodStart: crdCycle.periodStart,
        crdPeriodEnd: crdCycle.periodEnd,
        crdManualOffset: 0,
        crdLastAutoSum: cardTotal,
        crdLogSum: cardLogSum,
        crdResSum: cardResSum
      }
    ];

    const schedules = [
      {
        id: 'sv_1',
        date: shiftYmd(refToday, 2),
        tag: '일정',
        text: 'Google Drive 정기 클라우드 백업 및 월간 예산 중간 점검',
        done: false
      },
      {
        id: 'sv_2',
        date: shiftYmd(refToday, 1),
        tag: '할일',
        text: '냉장해동 생연어 필렛 및 한우 국거리 기한 내 조리 소진',
        done: false
      },
      {
        id: 'sv_3',
        date: shiftYmd(refToday, -3),
        tag: '메모',
        text: '차량 주행거리 158,120km · 평균연비 14.8km/L · 타이어 공기압 점검 완료',
        done: true
      }
    ];

    const currentTheme = (typeof state !== 'undefined' && state && (state.theme === 'dark' || state.theme === 'light'))
      ? state.theme
      : 'light';

    const rawDataset = {
      theme: currentTheme,
      role: 'admin',
      lastUpdated: nowTsSec,
      periodStart,
      periodEnd,
      firebaseConfigText: getSafeFirebaseConfigText(),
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
      pools,
      logs,
      consumptionLogs,
      reservations,
      recurring,
      groceries,
      schedules
    };

    return typeof normalizeState === 'function' ? normalizeState(rawDataset) : rawDataset;
  }

  /**
   * 프리셋별 운영 스키마 목업 데이터 반환
   * @param {'default'|'verification'} presetKey
   */
  function getOperationalMockPreset(presetKey = 'verification') {
    if (presetKey === 'default') {
      return typeof createMockSandboxState === 'function'
        ? createMockSandboxState()
        : (typeof createDefaultState === 'function' ? createDefaultState() : createVerificationOperationalState());
    }
    return createVerificationOperationalState();
  }

  /**
   * 현재 앱에 목업 데이터 세트를 주입(Seed)합니다.
   * - 목업 체험 모드에서는 즉시 메모리 상태를 교체하고 화면을 갱신합니다.
   * - 관리자 실제 데이터 모드(isRealDataMode === true)에서는 allowRealOverwrite 옵션 없이는
   *   실제 localStorage 데이터를 덮어쓰지 않도록 보호합니다.
   */
  async function seedMockData(presetKey = 'verification', options = {}) {
    const label = presetKey === 'default' ? '기본 운영형 목업 세트' : '백업·복원 검증용 확장 목업 세트';
    const realMode = typeof isRealDataMode !== 'undefined' && Boolean(isRealDataMode);

    if (realMode && !options.allowRealOverwrite) {
      return {
        ok: false,
        requiresConfirm: true,
        presetKey,
        label,
        message: '현재 관리자 실제 데이터 모드입니다. 실제 데이터를 보호하기 위해 확인 후 시드하거나 비로그인/목업 모드에서 실행해 주세요.'
      };
    }

    if (typeof cancelAllInlineEdits === 'function') {
      cancelAllInlineEdits(true);
    }

    const nextState = getOperationalMockPreset(presetKey);
    if (typeof state !== 'undefined' && state && (state.theme === 'dark' || state.theme === 'light')) {
      nextState.theme = state.theme;
    }

    state = nextState;
    if (typeof syncCrdReservations === 'function') syncCrdReservations();
    if (typeof syncRecurringReservations === 'function') syncRecurringReservations();

    if (realMode && options.allowRealOverwrite && typeof persistState === 'function') {
      await persistState();
    } else if (typeof touchLastUpdated === 'function') {
      touchLastUpdated();
    }

    if (typeof applyTheme === 'function') applyTheme();
    if (typeof renderAll === 'function') renderAll();
    if (!options.silent && typeof showToast === 'function') {
      showToast(`'${label}' 로드 완료 (풀 ${state.pools.length}개 · 거래 ${state.logs.length}건 · 식자재 ${state.groceries.length}건)`);
    }

    return {
      ok: true,
      presetKey,
      label,
      counts: {
        pools: state.pools.length,
        logs: state.logs.length,
        reservations: state.reservations.length,
        recurring: state.recurring.length,
        groceries: state.groceries.length,
        consumptionLogs: state.consumptionLogs.length,
        schedules: state.schedules.length
      }
    };
  }

  /**
   * 스키마 검증 및 실패 시 자동 롤백(Rollback) 동작을 즉시 테스트하기 위한 결함 백업 샘플 생성기
   * (주의: 앱 상태로 직접 주입하지 않으며 importState 검증/롤백 진단 전용으로만 사용)
   */
  function createInvalidBackupEnvelopeForRollbackTest(defectType = 'duplicate_id') {
    const validBase = createVerificationOperationalState();
    const cloned = JSON.parse(JSON.stringify(validBase));

    if (defectType === 'duplicate_id') {
      // 컬렉션 내 중복 ID 위반
      if (cloned.logs.length >= 2) {
        cloned.logs[1].id = cloned.logs[0].id;
      }
    } else if (defectType === 'status_qty_mismatch') {
      // 상태='소진' 인데 잔여 수량(qtyNum)이 남아있는 데이터 정합성 위반
      if (cloned.groceries.length >= 1) {
        cloned.groceries[0].status = '소진';
        cloned.groceries[0].qtyNum = 5;
      }
    } else if (defectType === 'invalid_date') {
      // 운영기간 역전 및 잘못된 날짜 형식 위반
      cloned.periodStart = '2026-12-31';
      cloned.periodEnd = '2026-12-01';
      if (cloned.logs.length >= 1) {
        cloned.logs[0].date = '2026/99/99';
      }
    }

    return {
      schemaVersion: '1.0.0',
      exportedAt: new Date().toISOString(),
      exportedBy: {
        uid: 'diagnostic-test',
        email: 'diagnostic@unified-manager.local',
        displayName: '스키마·롤백 진단기',
        authMode: 'mock',
        appRole: 'admin'
      },
      payload: {
        appState: cloned,
        localStorageMeta: {
          storageKey: typeof STORAGE_KEY === 'string' ? STORAGE_KEY : 'unified_center_webapp_v14',
          themePref: cloned.theme,
          isRealDataMode: false
        },
        extensions: {
          members: null,
          invites: null
        }
      }
    };
  }

  const MockDataAPI = {
    createVerificationOperationalState,
    getOperationalMockPreset,
    seedMockData,
    createInvalidBackupEnvelopeForRollbackTest
  };

  globalScope.UnifiedMockData = MockDataAPI;
  globalScope.seedMockData = seedMockData;
})(typeof window !== 'undefined' ? window : globalThis);
