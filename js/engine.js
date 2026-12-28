function addDays(dateStr, days) {
  const base = (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) ? dateStr : TODAY;
  const d = new Date(base + 'T00:00:00');
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function diffDaysFromToday(targetDate) {
  if (!targetDate || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return null;
  const t0 = new Date(TODAY + 'T00:00:00');
  const t1 = new Date(targetDate + 'T00:00:00');
  return Math.round((t1 - t0) / 86400000);
}

function defaultExpiryByStorage(storage, stockedDate) {
  if (storage === '냉동') return addDays(stockedDate || TODAY, 180);
  if (storage === '냉장') return addDays(stockedDate || TODAY, 7);
  if (storage === '냉장해동') return addDays(stockedDate || TODAY, 3);
  return '';
}

function isNonFoodCategory(catName) {
  const found = (state.itemCategories || []).find(c => c.name === catName);
  if (found) return found.kind === 'equipment' || found.kind === 'supply';
  return catName === '조리기구' || catName === '생활소모품';
}

function isEquipmentCategory(catName) {
  const found = (state.itemCategories || []).find(c => c.name === catName);
  return found ? found.kind === 'equipment' : catName === '조리기구';
}



function getOvdAvailableCapacity(ovd) {
  if (!ovd) return 0;
  if (ovd.type === 'ovd' && ovd.accountKind === 'limit') {
    return (Number(ovd.creditLimit) || 0) + (Number(ovd.balance) || 0);
  }
  return Number(ovd.balance) || 0;
}

function getLinkedSyncPools(ovdId) {
  if (!state || !Array.isArray(state.pools) || !ovdId) return [];
  return state.pools.filter(p => p.type === 'syn' && p.parentPoolId === ovdId);
}

function syncOvdAndSynPools(changedPool) {
  if (!changedPool || !state || !Array.isArray(state.pools)) return;
  if (changedPool.type === 'ovd' && changedPool.accountKind === 'limit') {
    const cap = getOvdAvailableCapacity(changedPool);
    getLinkedSyncPools(changedPool.id).forEach(sp => {
      sp.balance = cap;
    });
  } else if (changedPool.type === 'syn' && changedPool.parentPoolId) {
    const ovd = state.pools.find(p => p.id === changedPool.parentPoolId && p.type === 'ovd' && p.accountKind === 'limit');
    if (ovd) {
      ovd.balance = (Number(changedPool.balance) || 0) - (Number(ovd.creditLimit) || 0);
      const cap = getOvdAvailableCapacity(ovd);
      getLinkedSyncPools(ovd.id).forEach(sp => {
        if (sp.id !== changedPool.id) sp.balance = cap;
      });
    }
  }
}

function applyPoolBalanceDelta(pool, delta) {
  if (!pool) return;
  const d = Number(delta) || 0;
  pool.balance = (Number(pool.balance) || 0) + d;
  syncOvdAndSynPools(pool);
}

function setPoolBalanceExact(pool, newBalance) {
  if (!pool) return;
  pool.balance = Number(newBalance) || 0;
  syncOvdAndSynPools(pool);
}

function isPoolIncludedInBudget(p) {
  if (!p) return false;
  return p.includeInBudget !== undefined ? Boolean(p.includeInBudget) : (p.type === 'ovd' || p.type === 'pay');
}

function computeBudgetSummary() {
  const budgetPools = state.pools.filter(isPoolIncludedInBudget);
  const budgetBalance = budgetPools.reduce((sum, p) => {
    if (p.type === 'ovd' && p.accountKind === 'limit') return sum + (Number(p.creditLimit) || 0) + (Number(p.balance) || 0);
    return sum + (Number(p.balance) || 0);
  }, 0);
  const crdPoolNames = new Set((state.pools || []).filter(p => p.type === 'crd').map(p => p.name));
  const pendingRes = state.reservations.filter(r => !r.executed && r.includeInReserve && r.type !== '수입' && !(!r.crdPoolId && crdPoolNames.has(r.poolName)));
  const reservedFund = pendingRes.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const availableBudget = budgetBalance - reservedFund;
  const remainingDays = Math.max(1, (diffDaysFromToday(state.periodEnd) || 0) + 1);
  const dailyBudget = Math.round(availableBudget / remainingDays);
  return { budgetBalance, reservedFund, availableBudget, dailyBudget, remainingDays };
}


function parseKoreanAmountToken(tok) {
  if (!tok) return null;
  const clean = tok.replace(/,/g, '').replace(/원$/, '').trim();
  const m = clean.match(/^([+-]?)(\d+(?:\.\d+)?)(만|천)?$/);
  if (!m) return null;
  let val = Number(m[2]);
  if (m[3] === '만') val *= 10000;
  else if (m[3] === '천') val *= 1000;
  return Math.round(val);
}

function resolvePoolByMethodToken(methodRaw) {
  const m = (methodRaw || '').trim();
  if (!m) return null;
  if (m === '입출금') {
    return state.pools.find(p => p.type === 'ovd') || state.pools[0] || null;
  }
  return (
    state.pools.find(p => p.name === m) ||
    state.pools.find(p => p.name.includes(m) || m.includes(p.name)) ||
    state.pools.find(p => (m === '토스' && p.name.includes('토스')) || (m === '카드' && p.type === 'crd') || (m === '식비' && p.name.includes('식비'))) ||
    null
  );
}

function parsePipeTimestamp(tsRaw) {
  const s = (tsRaw || '').trim();
  const fullM = s.match(/^(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?)?$/);
  if (fullM) {
    const date = fullM[1];
    const time = fullM[2] ? `${fullM[2].padStart(2, '0')}:${fullM[3]}` : '00:00';
    return { date, time };
  }
  const mdM = s.match(/^(\d{1,2})\/(\d{1,2})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?)?$/);
  if (mdM) {
    const year = (typeof TODAY === 'string' && TODAY.length >= 4) ? TODAY.slice(0, 4) : String(new Date().getFullYear());
    const date = `${year}-${mdM[1].padStart(2, '0')}-${mdM[2].padStart(2, '0')}`;
    const time = mdM[3] ? `${mdM[3].padStart(2, '0')}:${mdM[4]}` : '00:00';
    return { date, time };
  }
  return { date: typeof TODAY === 'string' ? TODAY : '', time: '' };
}

function parsePipeAmountCell(raw) {
  if (!raw) return null;
  const cleaned = String(raw).replace(/\([^)]*\)/g, '').trim();
  return parseKoreanAmountToken(cleaned);
}

function parsePipeBatchTransactions(rawText) {
  const cleaned = (rawText || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
  if (!cleaned.includes('|')) return [];

  // 줄바꿈 없이 한 줄로 이어 붙여진 경우에도 거래 시작 패턴([- ]날짜/시간 | 수입/지출 |) 앞에 줄바꿈 강제 삽입
  const tsPattern = '(?:-\\s*)?(?:\\d{4}-\\d{2}-\\d{2}(?:\\s+\\d{1,2}:\\d{2}(?::\\d{2})?)?|\\d{1,2}\\/\\d{1,2}(?:\\s+\\d{1,2}:\\d{2}(?::\\d{2})?)?)';
  const txStartBoundaryRe = new RegExp(`(${tsPattern})\\s*\\|\\s*(?:수입|지출)\\s*\\|`, 'g');
  const normalized = cleaned.replace(txStartBoundaryRe, (match, _ts, offset) => {
    return offset > 0 ? `\n${match}` : match;
  });

  const multiPipeRe = new RegExp(
    `(${tsPattern})\\s*\\|\\s*(수입|지출)\\s*\\|\\s*([^|\\r\\n]+?)\\s*\\|\\s*([^|\\r\\n]+?)\\s*\\|\\s*([^\\r\\n]+)`,
    'g'
  );

  const txs = [];
  for (const m of normalized.matchAll(multiPipeRe)) {
    const tsClean = m[1].replace(/^-\s*/, '').trim();
    const { date, time } = parsePipeTimestamp(tsClean);
    const type = m[2];
    const col3 = m[3].trim();
    const col4 = m[4].trim();
    const amt3 = parsePipeAmountCell(col3);
    const amt4 = parsePipeAmountCell(col4);

    let amount = null;
    let methodRaw = '';
    if (amt4 !== null && amt4 > 0 && (amt3 === null || amt3 <= 0 || resolvePoolByMethodToken(col3))) {
      // 기본 내보내기 형식: 날짜 | 구분 | 수단 | 금액 | 내역
      methodRaw = col3;
      amount = Math.abs(amt4);
    } else if (amt3 !== null && amt3 > 0) {
      // 대체 형식: 날짜 | 구분 | 금액 | 수단 | 내역
      amount = Math.abs(amt3);
      methodRaw = col4;
    } else if (amt4 !== null && amt4 > 0) {
      methodRaw = col3;
      amount = Math.abs(amt4);
    }

    const matchedPool = resolvePoolByMethodToken(methodRaw);
    const poolName = matchedPool ? matchedPool.name : methodRaw;
    const desc = m[5].trim();
    const isGrocery = /(장보기|마트|쿠팡|오아시스|컬리|트레이더스|코스트코|토스쇼핑)/.test(desc);
    if (amount > 0 && poolName && desc) {
      txs.push({
        kind: 'tx',
        date,
        time,
        type,
        poolName,
        poolId: matchedPool ? matchedPool.id : '',
        amount,
        desc,
        isGrocery
      });
    }
  }

  // 날짜 없는 4단 파이프 형식 지원: 수입/지출 | 수단(또는 금액) | 금액(또는 수단) | 내역
  if (txs.length === 0) {
    const lines = cleaned.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    for (const line of lines) {
      const parts = line.split('|').map(s => s.trim());
      if (parts.length >= 4 && (parts[0] === '수입' || parts[0] === '지출')) {
        const type = parts[0];
        const col2 = parts[1];
        const col3 = parts[2];
        const desc = parts.slice(3).join(' | ').trim();
        const amt2 = parsePipeAmountCell(col2);
        const amt3 = parsePipeAmountCell(col3);
        let amount = null;
        let methodRaw = '';
        if (amt3 !== null && amt3 > 0 && (amt2 === null || amt2 <= 0 || resolvePoolByMethodToken(col2))) {
          methodRaw = col2;
          amount = Math.abs(amt3);
        } else if (amt2 !== null && amt2 > 0) {
          amount = Math.abs(amt2);
          methodRaw = col3;
        }
        const matchedPool = resolvePoolByMethodToken(methodRaw);
        const poolName = matchedPool ? matchedPool.name : methodRaw;
        const isGrocery = /(장보기|마트|쿠팡|오아시스|컬리|트레이더스|코스트코|토스쇼핑)/.test(desc);
        if (amount > 0 && poolName && desc) {
          txs.push({
            kind: 'tx',
            date: typeof TODAY === 'string' ? TODAY : '',
            time: '',
            type,
            poolName,
            poolId: matchedPool ? matchedPool.id : '',
            amount,
            desc,
            isGrocery
          });
        }
      }
    }
  }

  return txs;
}

function parseSignedKoreanAmountToken(tok) {
  if (!tok) return null;
  const clean = String(tok).replace(/,/g, '').replace(/\s*원$/, '').trim();
  const m = clean.match(/^([+-]?)(\d+(?:\.\d+)?)(만|천)?$/);
  if (!m) return null;
  let val = Number(m[2]);
  if (m[3] === '만') val *= 10000;
  else if (m[3] === '천') val *= 1000;
  val = Math.round(val);
  return m[1] === '-' ? -val : val;
}

function normPoolKey(str) {
  return String(str || '').trim().toLowerCase().replace(/\s+/g, '');
}

function stripPoolSuffix(str) {
  return normPoolKey(str).replace(/(카드|계좌|은행|통장)$/g, '');
}

// 방안 B: 정확 일치 -> 별칭(alias) 일치 -> 공백/대소문자 무시 유일 일치 -> 접미사(카드/계좌/은행/통장) 제외 유일 일치
function resolvePoolSmart(rawName, preferredType) {
  const raw = String(rawName || '').trim();
  if (!raw || !state || !Array.isArray(state.pools)) {
    return { status: 'unresolved', pool: null, candidates: [], rawName: raw, preferredType: preferredType || '' };
  }
  const pools = state.pools;
  const exact = pools.find(p => p.name === raw);
  if (exact) return { status: 'matched', pool: exact, matchBy: 'exact' };

  const rawNorm = normPoolKey(raw);
  const aliasMatch = pools.find(p => Array.isArray(p.aliases) && p.aliases.some(a => normPoolKey(a) === rawNorm));
  if (aliasMatch) return { status: 'matched', pool: aliasMatch, matchBy: 'alias' };

  const normMatches = pools.filter(p => normPoolKey(p.name) === rawNorm);
  if (normMatches.length === 1) return { status: 'matched', pool: normMatches[0], matchBy: 'norm' };

  const strippedRaw = stripPoolSuffix(raw);
  if (strippedRaw) {
    let suffixMatches = pools.filter(p => {
      const sp = stripPoolSuffix(p.name);
      return sp === strippedRaw || (sp.length >= 2 && strippedRaw.length >= 2 && (sp === strippedRaw));
    });
    if (preferredType && suffixMatches.length > 1) {
      const typed = suffixMatches.filter(p => p.type === preferredType);
      if (typed.length === 1) return { status: 'matched', pool: typed[0], matchBy: 'suffix_type' };
    }
    if (suffixMatches.length === 1) {
      return { status: 'matched', pool: suffixMatches[0], matchBy: 'suffix' };
    }
    // 부분 포함 후보 수집 (미리보기 선택지용)
    const partialCandidates = pools.filter(p => {
      const np = normPoolKey(p.name);
      return np.includes(strippedRaw) || strippedRaw.includes(np);
    });
    return { status: 'unresolved', pool: null, candidates: partialCandidates, rawName: raw, preferredType: preferredType || '' };
  }

  return { status: 'unresolved', pool: null, candidates: [], rawName: raw, preferredType: preferredType || '' };
}

function resolvePoolForCommand(token) {
  const res = resolvePoolSmart(token);
  if (res.status === 'matched') return res.pool;
  // 단일 부분일치만 허용 (모호하면 null)
  if (res.candidates && res.candidates.length === 1) return res.candidates[0];
  return null;
}

function parseTransferCommand(rawText) {
  const text = String(rawText || '').trim();
  const hasArrow = /(?:->|→)/.test(text);
  const hasTransferWord = /(?:^|\s)이체(?:$|\s)|이체$/.test(text);
  const hasFromToParticle = /에서\s+.+?(?:으로|로)(?:\s|$)/.test(text);
  if (!hasArrow && !hasTransferWord && !hasFromToParticle) return null;

  // 금액 추출
  const normalized = text.replace(/->|→/g, ' → ').trim();
  const tokens = normalized.split(/\s+/).filter(Boolean);
  let amount = null;
  const nonAmtTokens = [];
  tokens.forEach(tok => {
    const cleanTok = tok.replace(/(?:에서|으로|로)$/, '');
    if (amount === null) {
      const a = parseKoreanAmountToken(tok);
      if (a !== null && a > 0) { amount = a; return; }
    }
    nonAmtTokens.push(tok);
  });

  let fromPool = null;
  let toPool = null;

  if (hasArrow) {
    const joined = nonAmtTokens.join(' ');
    const parts = joined.split('→').map(s => s.replace(/(?:^|\s)이체(?:$|\s)/g, ' ').trim());
    if (parts.length === 2) {
      const leftToks = parts[0].split(/\s+/).filter(Boolean);
      const rightToks = parts[1].split(/\s+/).filter(Boolean);
      fromPool = resolvePoolForCommand(parts[0]) || leftToks.map(resolvePoolForCommand).find(Boolean) || null;
      toPool = resolvePoolForCommand(parts[1]) || rightToks.map(resolvePoolForCommand).find(Boolean) || null;
    }
  } else if (hasFromToParticle) {
    const fromM = normalized.match(/(\S+)에서/);
    const toM = normalized.match(/(\S+?)(?:으로|로)(?:\s|$)/);
    if (fromM) fromPool = resolvePoolForCommand(fromM[1]);
    if (toM) toPool = resolvePoolForCommand(toM[1]);
  } else {
    // 어순 무관: '이체' 제외 나머지 토큰에서 풀 2개 순서대로 탐색
    const poolToks = nonAmtTokens.filter(t => t !== '이체');
    const foundPools = [];
    for (const t of poolToks) {
      const p = resolvePoolForCommand(t);
      if (p) foundPools.push(p);
    }
    if (foundPools.length >= 2) {
      fromPool = foundPools[0];
      toPool = foundPools[1];
    }
  }

  if (!fromPool || !toPool || amount === null || amount <= 0) {
    return {
      kind: 'transfer_error',
      error: '이체 구문을 인식했지만 출발풀·도착풀·금액 중 일부가 모호합니다. (예: 이체 입출금 토스뱅크 5만 또는 입출금 -> 토스뱅크 5만)'
    };
  }
  if (fromPool.id === toPool.id) {
    return { kind: 'transfer_error', error: '출발풀과 도착풀이 같습니다. 서로 다른 풀을 지정해 주세요.' };
  }
  return { kind: 'transfer', fromPool, toPool, amount };
}

function defaultAccountKindByType(type) {
  if (type === 'ovd') return 'limit';
  if (type === 'vir' || type === 'syn' || type === 'pay') return 'budget';
  if (type === 'crd' || type === 'ind') return 'external';
  return 'normal';
}

function defaultIncludeInBudgetByType(type) {
  return type === 'vir' || type === 'syn' || type === 'sub' || type === 'pay';
}

function parsePoolCommandLine(rawLine) {
  const line = String(rawLine || '').trim();
  if (!line) return null;

  // 1) 스냅샷 [멀티풀 잔액] 라인: 풀명(타입): 금액 원 (...) 또는 crd 당기/차기
  const snapPoolM = line.match(/^(.+?)\((ovd|vir|syn|sub|pay|ind|crd)\)\s*:\s*(.+)$/i);
  if (snapPoolM) {
    const rawName = snapPoolM[1].trim();
    const pType = snapPoolM[2].toLowerCase();
    const rest = snapPoolM[3].trim();
    if (pType === 'crd') {
      const curM = rest.match(/당기(?:\([^)]*\))?\s*([+-]?[\d,]+)\s*원/);
      const nextM = rest.match(/차기(?:\([^)]*\))?\s*([+-]?[\d,]+)\s*원/);
      const curAmt = curM ? Number(curM[1].replace(/,/g, '')) : 0;
      const nextAmt = nextM ? Number(nextM[1].replace(/,/g, '')) : 0;
      return {
        kind: 'pool_snap_set',
        rawName,
        poolType: 'crd',
        balance: -Math.abs(curAmt),
        crdCurTotal: curAmt,
        crdNextTotal: nextAmt,
        creditLimit: 0,
        hasLimit: false
      };
    }
    const amtM = rest.match(/^([+-]?[\d,.]+(?:만|천)?)\s*원?/);
    if (amtM) {
      const val = parseSignedKoreanAmountToken(amtM[1]);
      if (val !== null) {
        const limM = rest.match(/한도\s*:\s*([\d,]+)\s*원/);
        return {
          kind: 'pool_snap_set',
          rawName,
          poolType: pType,
          balance: val,
          creditLimit: limM ? Number(limM[1].replace(/,/g, '')) : 0,
          hasLimit: Boolean(limM)
        };
      }
    }
  }

  // 2) 풀 신규 등록: + 풀명(타입) 금액  또는  신규 풀명(타입) 금액
  const addM = line.match(/^(?:\+|신규|풀추가)\s+(.+?)(?:\((ovd|vir|syn|sub|pay|ind|crd)\))?(?:\s+([+-]?[\d,.]+(?:만|천)?원?))?$/i);
  if (addM) {
    const rawName = addM[1].trim();
    const pType = (addM[2] || 'sub').toLowerCase();
    const amt = addM[3] ? (parseSignedKoreanAmountToken(addM[3]) ?? 0) : 0;
    if (rawName) {
      return { kind: 'pool_add', name: rawName, poolType: pType, balance: amt };
    }
  }

  // 3) 풀 삭제: - 풀명  또는  삭제 풀명  또는  풀삭제 풀명
  const delM = line.match(/^(?:-|삭제|풀삭제)\s+(.+?)$/);
  if (delM) {
    const rawName = delM[1].trim();
    const target = resolvePoolForCommand(rawName);
    if (!target) {
      return { kind: 'pool_error', error: `삭제할 풀 '${rawName}'을(를) 찾지 못했습니다.` };
    }
    return { kind: 'pool_delete', pool: target };
  }

  // 4) 잔액 정정: 정정 풀명 = 금액  또는  정정 풀명 금액  또는  풀명 = 금액
  const corrEqM = line.match(/^(?:정정\s+)?(.+?)\s*=\s*([+-]?[\d,.]+(?:만|천)?원?)$/);
  if (corrEqM) {
    const target = resolvePoolForCommand(corrEqM[1].trim());
    const val = parseSignedKoreanAmountToken(corrEqM[2]);
    if (target && val !== null) {
      return { kind: 'correct', pool: target, amount: val };
    }
    if (/^정정\s+/.test(line)) {
      return { kind: 'pool_error', error: `정정 대상 풀 '${corrEqM[1].trim()}' 또는 금액을 확인해 주세요.` };
    }
  }
  const corrSpM = line.match(/^정정\s+(\S+)\s+([+-]?[\d,.]+(?:만|천)?원?)$/);
  if (corrSpM) {
    const target = resolvePoolForCommand(corrSpM[1].trim());
    const val = parseSignedKoreanAmountToken(corrSpM[2]);
    if (target && val !== null) {
      return { kind: 'correct', pool: target, amount: val };
    }
    return { kind: 'pool_error', error: `정정 대상 풀 '${corrSpM[1].trim()}' 또는 금액을 확인해 주세요.` };
  }

  return null;
}

function parseMultiPoolBatch(rawText) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(s => s && !/^\[멀티풀\s*잔액\]$/.test(s));
  if (lines.length === 0) return null;

  const ops = [];
  let hasPoolOp = false;
  for (const line of lines) {
    const op = parsePoolCommandLine(line);
    if (!op) return null;
    if (op.kind === 'pool_snap_set') {
      const resolved = resolvePoolSmart(op.rawName, op.poolType);
      ops.push(Object.assign({}, op, { resolved }));
    } else {
      ops.push(op);
    }
    hasPoolOp = true;
  }
  if (!hasPoolOp) return null;

  // 누락된 기존 풀 계산 (블록 붙여넣기 시)
  const matchedIds = new Set(ops.filter(o => o.resolved && o.resolved.pool).map(o => o.resolved.pool.id));
  const missingPools = (lines.length >= 2 && ops.some(o => o.kind === 'pool_snap_set'))
    ? (state.pools || []).filter(p => !matchedIds.has(p.id))
    : [];

  return { kind: 'pool_batch', ops, missingPools };
}

function inferSmartYmd(dateStr, refYmd) {
  const s = String(dateStr || '').trim();
  const baseYmd = (refYmd && /^\d{4}-\d{2}-\d{2}$/.test(refYmd)) ? refYmd : (typeof TODAY === 'string' ? TODAY : '2026-12-28');
  const baseYear = Number(baseYmd.slice(0, 4));
  const baseMonth = Number(baseYmd.slice(5, 7));

  const mFull = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/);
  if (mFull) {
    return `${mFull[1]}-${String(mFull[2]).padStart(2, '0')}-${String(mFull[3]).padStart(2, '0')}`;
  }
  const mShort = s.match(/^(\d{1,2})[\/.-](\d{1,2})$/);
  if (mShort) {
    const mo = Number(mShort[1]);
    const dy = Number(mShort[2]);
    let yr = baseYear;
    if (baseMonth >= 10 && mo <= 3) yr = baseYear + 1;
    else if (baseMonth <= 2 && mo >= 10) yr = baseYear - 1;
    return `${yr}-${String(mo).padStart(2, '0')}-${String(dy).padStart(2, '0')}`;
  }
  return '';
}

function isFullSnapshotText(rawText) {
  const t = String(rawText || '');
  const markers = [
    /\[📊?\s*대시보드/,
    /\[핵심\s*운영\s*지표/,
    /\[멀티풀\s*잔액\]/,
    /\[예약\s*내역\]/,
    /\[최근\s*수입\/지출\]/,
    /\[일정\/할일\/메모\]/
  ];
  let hit = 0;
  markers.forEach(re => { if (re.test(t)) hit += 1; });
  return hit >= 2;
}

function parseFullSnapshot(rawText) {
  const cleaned = String(rawText || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ');
  const lines = cleaned.split(/\r?\n/);

  let refYmd = typeof TODAY === 'string' ? TODAY : '2026-12-28';
  let periodStart = '';
  let periodEnd = '';
  let section = 'header';

  const poolEntries = [];
  const resEntries = [];
  const logEntries = [];
  let ignoredTransferLogs = 0;
  const scheduleEntries = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^\[멀티풀\s*잔액\]/.test(line)) { section = 'pools'; continue; }
    if (/^\[예약\s*내역\]/.test(line)) { section = 'reservations'; continue; }
    if (/^\[최근\s*수입\/지출\]/.test(line)) { section = 'logs'; continue; }
    if (/^\[일정\/할일\/메모\]/.test(line)) { section = 'schedules'; continue; }
    if (/^\[(?:핵심\s*운영\s*지표|지출누계|상세\s*범주별\s*소비액)/.test(line)) { section = 'ignore'; continue; }
    if (/^\[📊?\s*대시보드/.test(line)) { section = 'header'; continue; }

    if (section === 'header') {
      const refM = line.match(/^기준일시\s*:\s*(\d{4}-\d{2}-\d{2})/);
      if (refM) refYmd = refM[1];
      const perM = line.match(/^운영기간\s*:\s*(\d{1,2}\/\d{1,2})\s*~\s*(\d{1,2}\/\d{1,2})/);
      if (perM) {
        periodStart = inferSmartYmd(perM[1], refYmd);
        periodEnd = inferSmartYmd(perM[2], periodStart || refYmd);
        if (periodEnd && periodStart && periodEnd < periodStart) {
          const nextYr = Number(periodStart.slice(0, 4)) + 1;
          periodEnd = `${nextYr}${periodEnd.slice(4)}`;
        }
      }
      continue;
    }

    if (section === 'ignore') continue;

    if (section === 'pools') {
      const op = parsePoolCommandLine(line);
      if (op && op.kind === 'pool_snap_set') {
        const resolved = resolvePoolSmart(op.rawName, op.poolType);
        poolEntries.push({
          rawName: op.rawName,
          poolType: op.poolType,
          balance: op.balance,
          creditLimit: op.creditLimit,
          hasLimit: op.hasLimit,
          crdCurTotal: op.crdCurTotal,
          crdNextTotal: op.crdNextTotal,
          resolved,
          action: resolved.status === 'matched' ? 'update' : (resolved.candidates && resolved.candidates.length === 0 ? 'create' : 'unresolved'),
          targetPoolId: resolved.pool ? resolved.pool.id : '__new__'
        });
      }
      continue;
    }

    if (section === 'reservations') {
      // 12/28 | KB굿데이 | 102,410 원 | LH관리비 선차감 후 잔액 (대규-고정비) [예약금 제외 - 카드결제 / ...]
      const parts = line.split('|').map(s => s.trim());
      if (parts.length >= 4) {
        const rawDate = parts[0];
        const rawPool = parts[1];
        const rawAmt = parts[2];
        let restTitle = parts.slice(3).join(' | ').trim();
        let includeInReserve = true;
        const metaM = restTitle.match(/\[([^\]]*)\]\s*$/);
        if (metaM) {
          const metaStr = metaM[1];
          if (/예약금\s*제외/.test(metaStr)) includeInReserve = false;
          else if (/예약금\s*포함/.test(metaStr)) includeInReserve = true;
          restTitle = restTitle.slice(0, metaM.index).trim();
        }
        const amt = parseKoreanAmountToken(rawAmt);
        const ymd = inferSmartYmd(rawDate, refYmd);
        const dispDate = ymd ? (ymd.slice(0, 4) === refYmd.slice(0, 4) ? ymd.slice(5).replace('-', '/') : ymd) : rawDate;
        const resolvedPool = resolvePoolSmart(rawPool);
        const poolName = resolvedPool.pool ? resolvedPool.pool.name : rawPool;
        if (amt !== null && restTitle) {
          const normTitle = stripParenCategoryText(restTitle).replace(/\s+/g, '');
          // 기존 예약 내역과 동일 건 판별 (날짜 + 정규화 제목)
          const existing = (state.reservations || []).find(r => {
            const rYmd = inferSmartYmd(r.date, refYmd);
            const rNormTitle = stripParenCategoryText(r.title).replace(/\s+/g, '');
            return rYmd === ymd && (rNormTitle === normTitle || rNormTitle.includes(normTitle) || normTitle.includes(rNormTitle));
          });
          let status = 'new';
          let diffs = [];
          if (existing) {
            const exAmt = Math.abs(Number(existing.amount) || 0);
            const exInc = Boolean(existing.includeInReserve);
            const exPool = String(existing.poolName || '').trim();
            if (exAmt !== Math.abs(amt)) diffs.push(`금액 ${fmtWon(exAmt)} → ${fmtWon(amt)}`);
            if (exInc !== includeInReserve) diffs.push(`예약금 ${exInc ? '포함' : '제외'} → ${includeInReserve ? '포함' : '제외'}`);
            if (exPool !== poolName) diffs.push(`풀 ${exPool} → ${poolName}`);
            status = diffs.length > 0 ? 'conflict' : 'duplicate';
          }
          resEntries.push({
            date: dispDate,
            ymd,
            rawPool,
            poolName,
            type: '지출',
            amount: Math.abs(amt),
            title: restTitle,
            includeInReserve,
            status,
            existingId: existing ? existing.id : '',
            diffs,
            decision: status === 'conflict' ? 'update' : (status === 'duplicate' ? 'skip' : 'add')
          });
        }
      }
      continue;
    }

    if (section === 'logs') {
      const parts = line.split('|').map(s => s.trim());
      if (parts.length >= 5) {
        const txType = parts[1];
        if (txType === '이체') {
          ignoredTransferLogs += 1;
          continue;
        }
        if (txType !== '수입' && txType !== '지출') continue;
        const { date, time } = parsePipeTimestamp(parts[0]);
        const c2Amt = parseKoreanAmountToken(parts[2]);
        const c3Amt = parseKoreanAmountToken(parts[3]);
        let amount = null;
        let rawPool = '';
        if (c2Amt !== null && c2Amt > 0) {
          amount = Math.abs(c2Amt);
          rawPool = parts[3];
        } else if (c3Amt !== null && c3Amt > 0) {
          rawPool = parts[2];
          amount = Math.abs(c3Amt);
        }
        const desc = parts.slice(4).join(' | ').trim();
        const resolvedPool = resolvePoolSmart(rawPool);
        const method = resolvedPool.pool ? resolvedPool.pool.name : rawPool;
        if (amount > 0 && method && desc) {
          const cand = { date, time, type: txType, method, amount, desc };
          const dup = findDuplicateLog(cand, state.logs);
          logEntries.push({
            date,
            time,
            type: txType,
            rawPool,
            method,
            amount,
            desc,
            isDuplicate: Boolean(dup)
          });
        }
      }
      continue;
    }

    if (section === 'schedules') {
      const sm = line.match(/^\[([^\]]+)\]\s*(?:\((\d{1,2}\/\d{1,2}|\d{4}-\d{2}-\d{2})\))?\s*(.+)$/);
      if (sm) {
        const tag = sm[1].trim();
        const rawD = sm[2] ? sm[2].trim() : '';
        const ymd = rawD ? inferSmartYmd(rawD, refYmd) : '';
        const text = sm[3].trim();
        const isDup = (state.schedules || []).some(s =>
          String(s.tag || '').trim() === tag &&
          String(s.date || '').trim() === ymd &&
          String(s.text || '').trim() === text
        );
        scheduleEntries.push({ tag, date: ymd, text, isDuplicate: isDup });
      }
    }
  }

  // 누락된 기존 풀 계산
  const matchedIds = new Set(poolEntries.filter(p => p.resolved && p.resolved.pool).map(p => p.resolved.pool.id));
  const missingPools = (state.pools || []).filter(p => !matchedIds.has(p.id));

  return {
    kind: 'snapshot',
    refYmd,
    periodStart,
    periodEnd,
    pools: poolEntries,
    missingPools,
    reservations: resEntries,
    logs: logEntries,
    ignoredTransferLogs,
    schedules: scheduleEntries
  };
}

function parseSingleFlexibleTx(text) {
  // 0) 풀 단일 명령 (+, -, 정정)
  const poolOp = parsePoolCommandLine(text);
  if (poolOp) {
    if (poolOp.kind === 'pool_snap_set') {
      const resolved = resolvePoolSmart(poolOp.rawName, poolOp.poolType);
      return { kind: 'pool_batch', ops: [Object.assign({}, poolOp, { resolved })], missingPools: [] };
    }
    return poolOp;
  }

  // 1) 이체: 유연한 어순/화살표/조사 지원 + 실패 시 지출 폴백 차단
  const trCmd = parseTransferCommand(text);
  if (trCmd) return trCmd;

  // 2) 유연한 일반 거래 파서 (순서 무관: 금액, 입출금/수단, 수입/지출, 내용)
  const tokens = text.split(/\s+/).filter(Boolean);
  let amount = null;
  let type = '지출';
  let matchedPool = null;
  const descTokens = [];

  tokens.forEach(tok => {
    if (tok === '수입' || tok === '입금') { type = '수입'; return; }
    if (tok === '지출' || tok === '출금') { type = '지출'; return; }
    if (tok === '입출금') {
      if (!matchedPool) matchedPool = state.pools.find(p => p.name === '입출금') || state.pools.find(p => p.type === 'ovd') || state.pools[0];
      return;
    }
    if (amount === null) {
      const parsedAmt = parseKoreanAmountToken(tok);
      if (parsedAmt !== null && parsedAmt > 0) {
        amount = parsedAmt;
        return;
      }
    }
    if (!matchedPool) {
      const res = resolvePoolSmart(tok);
      if (res.status === 'matched') { matchedPool = res.pool; return; }
      const fallback = state.pools.find(p => p.name.includes(tok) || (tok === '토스' && p.name.includes('토스')) || (tok === '카드' && p.type === 'crd') || (tok === '식비' && p.name.includes('식비')));
      if (fallback) { matchedPool = fallback; return; }
    }
    descTokens.push(tok);
  });

  if (amount === null) amount = 10000;
  const poolName = matchedPool ? matchedPool.name : (state.pools[1] ? state.pools[1].name : '기본 계좌');
  const desc = descTokens.join(' ').trim() || '간편 거래';
  const isGrocery = /(장보기|마트|쿠팡|오아시스|컬리|트레이더스|코스트코|토스쇼핑)/.test(desc);

  return { kind: 'tx', type, poolName, poolId: matchedPool ? matchedPool.id : '', amount, desc, isGrocery };
}

function parseFlexibleQuickInput(raw) {
  const text = (raw || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
  if (!text) return { error: '입력 내용을 작성하거나 샘플 버튼을 눌러 주세요.' };

  // 0) 전체 스냅샷 붙여넣기 감지
  if (isFullSnapshotText(text)) {
    return parseFullSnapshot(text);
  }

  // 0-1) [멀티풀 잔액] 블록 또는 다중 풀 관리 구문 감지
  const poolBatch = parseMultiPoolBatch(text);
  if (poolBatch) {
    if (poolBatch.ops.length === 1 && ['correct', 'pool_add', 'pool_delete', 'pool_error'].includes(poolBatch.ops[0].kind)) {
      return poolBatch.ops[0];
    }
    return poolBatch;
  }

  // 0-2) 파이프(|) 구분 거래 로그
  if (text.includes('|')) {
    const pipeTxs = parsePipeBatchTransactions(text);
    if (pipeTxs.length === 1) return pipeTxs[0];
    if (pipeTxs.length > 1) return { kind: 'batch_tx', txs: pipeTxs };
  }

  // 0-3) 여러 줄 또는 세미콜론(;) 구분 간편 입력 일괄 처리
  if (/[\r\n;]/.test(text)) {
    const lines = text.split(/\r?\n|;/).map(s => s.trim()).filter(Boolean);
    if (lines.length > 1) {
      const parsedItems = lines.map(l => parseSingleFlexibleTx(l));
      const errItem = parsedItems.find(it => it.error || it.kind === 'transfer_error' || it.kind === 'pool_error');
      if (errItem) return errItem;
      if (parsedItems.every(it => it.kind === 'tx')) {
        return { kind: 'batch_tx', txs: parsedItems };
      }
      return { kind: 'batch_mixed', items: parsedItems };
    }
  }

  return parseSingleFlexibleTx(text);
}

function fillSampleGroceryTx() {
  if (typeof syncQuickInputValue === 'function') {
    syncQuickInputValue('장보기 4.5만 토스');
  }
  showToast('장보기 샘플 문구를 채웠습니다. 반영 실행을 눌러 보세요.');
}


function parseBulkGroceryText(rawText, stockedDate, defaultStatus, opts) {
  const lines = (rawText || '').split(/[\r\n,]+/).map(s => s.trim()).filter(Boolean);
  const storageRe = /(?:^|\s)(냉장해동|냉동|냉장|실온)(?=\s|$)/;
  const qtyRe = /^(\d+(?:\.\d+)?)(g|kg|ml|l|L|개|구|판|봉|망|롤|세트|병|통|팩)$/;
  const out = [];
  lines.forEach(line => {
    let storage = '냉장';
    let rest = line;
    const sm = rest.match(storageRe);
    if (sm) {
      storage = sm[1];
      rest = (rest.slice(0, sm.index) + ' ' + rest.slice(sm.index + sm[0].length)).trim();
    }
    let price = 0;
    let qtyNum = 1;
    let qtyUnit = '개';
    let category = '';
    let expiryDays = null;
    const nameParts = [];
    rest.split(/\s+/).filter(Boolean).forEach(tok => {
      if (/^[\d,]+원$/.test(tok)) { price = Number(tok.replace(/[,원]/g, '')) || 0; return; }
      const dm = tok.match(/^\+?(\d{1,3})일$/);
      if (dm) { expiryDays = Number(dm[1]); return; }
      const qm = tok.match(qtyRe);
      if (qm) { qtyNum = Number(qm[1]); qtyUnit = qm[2]; return; }
      const foundCat = state.itemCategories.find(c => c.name === tok && !(opts && opts.excludeEquipment && c.kind === 'equipment'));
      if (foundCat) { category = foundCat.name; return; }
      nameParts.push(tok);
    });
    const name = nameParts.join(' ').trim();
    if (!name) return;
    if (!category) {
      if (/(간장|된장|고추장|소금|설탕|참기름|양념|소스)/.test(name)) category = '조미료';
      else if (!(opts && opts.excludeEquipment) && /(프라이어|팬|냄비|칼|도마|국자|집게)/.test(name)) category = '조리기구';
      else if (/(키친타올|세제|장갑|랩|지퍼백|수세미)/.test(name)) category = '생활소모품';
      else if (/(삼겹살|소고기|한돈|닭|돼지|정육)/.test(name)) category = '정육';
      else if (/(우유|치즈|요거트|계란|버터)/.test(name)) category = '유제품';
      else if (/(양파|대파|상추|배추|고구마|감자|마늘)/.test(name)) category = '채소';
      else if (/(사과|배|바나나|귤|딸기)/.test(name)) category = '과일';
      else category = '신선';
    }
    const isEquip = isEquipmentCategory(category);
    const nonFood = isNonFoodCategory(category);
    const finalStorage = isEquip ? '' : storage;
    const sDate = stockedDate || TODAY;
    const status = defaultStatus || (sDate > TODAY ? '배송중' : '입고중');
    const expiryDate = nonFood ? '' : (expiryDays !== null ? addDays(sDate, expiryDays) : defaultExpiryByStorage(finalStorage, sDate));
    out.push({
      id: 'g_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      name,
      qtyNum,
      qtyUnit,
      initialQtyNum: qtyNum,
      storage: finalStorage,
      status,
      category,
      stockedDate: sDate,
      expiryDate,
      price,
      buyCount: 1,
      isFoodCostTarget: !nonFood,
      updatedAt: getCurrentTimestampSec()
    });
  });
  return out;
}

function parseLogCategory(desc) {
  const text = (desc || '').trim();
  const match = text.match(/\(([^()]+)\)\s*$/);
  if (!match) {
    return { major: '미분류', sub: '기타' };
  }
  const inner = match[1].trim();
  const dashIdx = inner.indexOf('-');
  if (dashIdx === -1) {
    return { major: inner || '미분류', sub: '기타' };
  }
  const major = inner.slice(0, dashIdx).trim() || '미분류';
  const rawSub = inner.slice(dashIdx + 1).trim();
  const sub = (rawSub.split('/')[0] || '').trim() || '기타';
  return { major, sub };
}

function calculateCategorySummary(currentState, excludedSet) {
  const start = currentState.periodStart;
  const end = currentState.periodEnd;
  const hasExcl = excludedSet && excludedSet.size > 0;
  const budgetPoolTypes = ['ovd', 'pay', 'vir', 'sub'];

  let totalExpense = 0;
  let inBudgetExpense = 0;
  let outBudgetExpense = 0;
  let spentFixed = 0;
  let livingExpense = 0;
  let expenseLogCount = 0;
  const majorMap = {};

  (currentState.logs || []).forEach(log => {
    if (log.type !== '지출') return;
    if (log.isCardSettlement || log.excludeFromSpending) return;
    const logDate = log.date || (log.timestamp || '').slice(0, 10);
    if (start && end && logDate && (logDate < start || logDate > end)) return;

    const amt = Number(log.amount) || 0;
    const { major, sub } = parseLogCategory(log.desc);
    const key = `${major}||${sub}`;

    if (!majorMap[major]) {
      majorMap[major] = { major, total: 0, subs: {} };
    }
    majorMap[major].subs[sub] = (majorMap[major].subs[sub] || 0) + amt;

    if (!hasExcl || !excludedSet.has(key)) {
      majorMap[major].total += amt;
      totalExpense += amt;
      expenseLogCount += 1;

      const pool = (currentState.pools || []).find(p => p.name === log.method);
      const isInBudget = pool ? budgetPoolTypes.includes(pool.type) : false;
      if (isInBudget) inBudgetExpense += amt;
      else outBudgetExpense += amt;

      if (/고정비/.test(sub)) spentFixed += amt;
      else livingExpense += amt;
    }
  });

  const reservedFixed = (currentState.reservations || [])
    .filter(r => !r.executed && r.type !== '수입' && /고정비/.test(r.title || ''))
    .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const totalFixed = spentFixed + reservedFixed;

  let elapsedDays = 1;
  if (start && /^\d{4}-\d{2}-\d{2}$/.test(start)) {
    const sDt = new Date(start + 'T00:00:00');
    const tDt = new Date(TODAY + 'T00:00:00');
    elapsedDays = Math.max(1, Math.floor((tDt - sDt) / 86400000) + 1);
  }
  const dailyLivingAvg = Math.round(livingExpense / elapsedDays);

  const groups = Object.values(majorMap)
    .map(g => ({
      major: g.major,
      total: g.total,
      subs: Object.entries(g.subs)
        .map(([sub, amount]) => ({ sub, amount }))
        .sort((a, b) => b.amount - a.amount)
    }))
    .sort((a, b) => b.total - a.total);

  return {
    expenseLogCount,
    totalExpense,
    inBudgetExpense,
    outBudgetExpense,
    spentFixed,
    reservedFixed,
    totalFixed,
    livingExpense,
    elapsedDays,
    dailyLivingAvg,
    groups
  };
}


function clampDayOfMonth(year, month1to12, day) {
  const maxDay = new Date(year, month1to12, 0).getDate();
  return Math.max(1, Math.min(Number(day) || 1, maxDay));
}

function formatYmd(year, month1to12, day) {
  return `${year}-${String(month1to12).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function shiftMonth(year, month1to12, delta) {
  const d = new Date(year, (month1to12 - 1) + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

function adjustToBusinessDay(dateStr, enabled) {
  return adjustToBusinessDayRule(dateStr, enabled ? 'next' : 'none');
}

function adjustToBusinessDayRule(dateStr, rule) {
  if (!rule || rule === 'none' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const dt = new Date(dateStr + 'T00:00:00');
  const dow = dt.getDay();
  if (rule === 'prev') {
    if (dow === 6) dt.setDate(dt.getDate() - 1);
    else if (dow === 0) dt.setDate(dt.getDate() - 2);
  } else {
    if (dow === 6) dt.setDate(dt.getDate() + 2);
    else if (dow === 0) dt.setDate(dt.getDate() + 1);
  }
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function formatCycleFromDate(ymd, freqKind) {
  const safe = (ymd && /^\d{4}-\d{2}-\d{2}$/.test(ymd)) ? ymd : TODAY;
  const [, mm, dd] = safe.split('-').map(Number);
  const dt = new Date(safe + 'T00:00:00');
  const weekdays = ['일', '월', '화', '수', '목', '금', '토'];
  const w = weekdays[dt.getDay()] || '월';
  if (freqKind === 'monthly_last') return '매월 말일';
  if (freqKind === 'weekly') return `매주 ${w}요일`;
  if (freqKind === 'biweekly') return `격주 ${w}요일`;
  if (freqKind === 'yearly') return `매년 ${mm}월 ${dd}일`;
  return `매월 ${dd}일`;
}

function getCrdCycleInfo(pool, refDateStr) {
  const ref = (refDateStr && /^\d{4}-\d{2}-\d{2}$/.test(refDateStr)) ? refDateStr : TODAY;
  const [ry, rm, rd] = ref.split('-').map(Number);
  const startDay = Math.max(1, Math.min(31, Number(pool.billingStartDay) || 3));
  const endDay = Math.max(1, Math.min(31, Number(pool.billingEndDay) || 2));
  const payDay = Math.max(1, Math.min(31, Number(pool.paymentDay) || 16));
  const adjustBiz = pool.adjustBusinessDay !== false;

  let startYm, endYm, payYm;
  if (startDay > endDay) {
    // 예: 전월 3일 ~ 동월 2일
    if (rd <= endDay) {
      startYm = shiftMonth(ry, rm, -1);
      endYm = { year: ry, month: rm };
    } else {
      startYm = { year: ry, month: rm };
      endYm = shiftMonth(ry, rm, 1);
    }
    payYm = endYm;
  } else {
    // 예: 동월 1일 ~ 동월 말일
    if (rd <= endDay) {
      startYm = { year: ry, month: rm };
      endYm = { year: ry, month: rm };
    } else {
      startYm = shiftMonth(ry, rm, 1);
      endYm = shiftMonth(ry, rm, 1);
    }
    payYm = payDay > endDay ? endYm : shiftMonth(endYm.year, endYm.month, 1);
  }

  const periodStart = formatYmd(startYm.year, startYm.month, clampDayOfMonth(startYm.year, startYm.month, startDay));
  const periodEnd = formatYmd(endYm.year, endYm.month, clampDayOfMonth(endYm.year, endYm.month, endDay));
  const rawPayDate = formatYmd(payYm.year, payYm.month, clampDayOfMonth(payYm.year, payYm.month, payDay));
  const paymentDate = adjustToBusinessDay(rawPayDate, adjustBiz);

  return {
    periodStart,
    periodEnd,
    rawPayDate,
    paymentDate,
    paymentDateShort: paymentDate.slice(5).replace('-', '/')
  };
}

function resolveCrdReservationYmd(res, minYmd, maxYmd) {
  if (!res) return '';
  if (res.recurringDate && /^\d{4}-\d{2}-\d{2}$/.test(res.recurringDate)) return res.recurringDate;
  const raw = String(res.date || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const mShort = raw.match(/^(\d{1,2})[\/.-](\d{1,2})$/);
  if (!mShort) return normalizeReservationDateToYmd(raw, TODAY.slice(0, 4));
  const mm = String(mShort[1]).padStart(2, '0');
  const dd = String(mShort[2]).padStart(2, '0');
  const baseYear = Number(TODAY.slice(0, 4));
  const candidates = [baseYear - 1, baseYear, baseYear + 1].map(y => `${y}-${mm}-${dd}`);
  if (minYmd && maxYmd) {
    const inRange = candidates.find(c => c >= minYmd && c <= maxYmd);
    if (inRange) return inRange;
  }
  const futureOrToday = candidates.find(c => c >= (minYmd || TODAY));
  return futureOrToday || `${baseYear}-${mm}-${dd}`;
}

function getCrdCurrentAndNextCycles(pool, refDateStr) {
  const cur = getCrdCycleInfo(pool, refDateStr || TODAY);
  const nextRef = addDays(cur.periodEnd, 1);
  const next = getCrdCycleInfo(pool, nextRef);
  return { cur, next };
}

function computeCrdPeriodBreakdown(pool, periodStart, periodEnd, rangeMinYmd, rangeMaxYmd) {
  let logSum = 0;
  (state.logs || []).forEach(log => {
    if (log.isCardSettlement || log.excludeFromSpending) return;
    if (log.method !== pool.name) return;
    const d = log.date || (log.timestamp || '').slice(0, 10);
    if (!d || d < periodStart || d > periodEnd) return;
    const amt = Number(log.amount) || 0;
    if (log.type === '수입') logSum -= amt;
    else logSum += amt;
  });

  let resSum = 0;
  let resCount = 0;
  const minBound = rangeMinYmd || periodStart;
  const maxBound = rangeMaxYmd || periodEnd;
  (state.reservations || []).forEach(r => {
    if (r.executed || r.crdPoolId) return;
    if (r.poolName !== pool.name) return;
    const rYmd = resolveCrdReservationYmd(r, minBound, maxBound);
    if (!rYmd || rYmd < periodStart || rYmd > periodEnd) return;
    const amt = Number(r.amount) || 0;
    if (r.type === '수입') resSum -= amt;
    else resSum += amt;
    resCount += 1;
  });

  const confirmedSum = Math.max(0, logSum + resSum);
  return { logSum, resSum, confirmedSum, resCount };
}

function computeCrdPeriodSum(pool, periodStart, periodEnd) {
  return computeCrdPeriodBreakdown(pool, periodStart, periodEnd, periodStart, periodEnd).confirmedSum;
}

function getCrdReservationCycleKind(res, pool) {
  if (!res || !pool || pool.type !== 'crd') return '';
  const { cur, next } = getCrdCurrentAndNextCycles(pool, TODAY);
  const rYmd = resolveCrdReservationYmd(res, cur.periodStart, next.periodEnd);
  if (!rYmd) return '';
  if (rYmd >= cur.periodStart && rYmd <= cur.periodEnd) return 'current';
  if (rYmd >= next.periodStart && rYmd <= next.periodEnd) return 'next';
  return '';
}

function getCrdSplitSummary(pool) {
  if (!pool || pool.type !== 'crd') return null;
  const { cur, next } = getCrdCurrentAndNextCycles(pool, TODAY);
  const curBd = computeCrdPeriodBreakdown(pool, cur.periodStart, cur.periodEnd, cur.periodStart, next.periodEnd);
  const nextBd = computeCrdPeriodBreakdown(pool, next.periodStart, next.periodEnd, cur.periodStart, next.periodEnd);

  const curRes = (state.reservations || []).find(
    r => r.crdPoolId === pool.id && r.crdLinkRole === 'accum' && !r.executed &&
      r.crdPeriodStart === cur.periodStart && r.crdPeriodEnd === cur.periodEnd
  ) || null;
  const nextRes = (state.reservations || []).find(
    r => r.crdPoolId === pool.id && r.crdLinkRole === 'accum' && !r.executed &&
      r.crdPeriodStart === next.periodStart && r.crdPeriodEnd === next.periodEnd
  ) || null;

  const curOffset = 0;
  const nextOffset = 0;
  const curTotal = Math.max(0, curBd.confirmedSum);
  const nextTotal = Math.max(0, nextBd.confirmedSum);

  const fallbackPayPool = (state.pools || []).find(p => p.type === 'ovd') || (state.pools || [])[0] || null;
  const payPool = (state.pools || []).find(p => p.id === pool.paymentPoolId) || fallbackPayPool;
  const payPoolParent = (payPool && payPool.parentPoolId)
    ? (state.pools || []).find(p => p.id === payPool.parentPoolId) || null
    : null;

  const fmtMd = ymd => ymd.slice(5).replace('-', '/');
  const fmtShortMd = md => String(md || '').replace(/^0/, '').replace('/0', '/');

  return {
    cur,
    next,
    curPeriodLabel: `${fmtMd(cur.periodStart)}~${fmtMd(cur.periodEnd)}`,
    nextPeriodLabel: `${fmtMd(next.periodStart)}~${fmtMd(next.periodEnd)}`,
    curPayShort: fmtShortMd(cur.paymentDateShort),
    nextPayShort: fmtShortMd(next.paymentDateShort),
    curConfirmed: curBd.confirmedSum,
    curLogSum: curBd.logSum,
    curResSum: curBd.resSum,
    curOffset,
    curTotal,
    nextConfirmed: nextBd.confirmedSum,
    nextLogSum: nextBd.logSum,
    nextResSum: nextBd.resSum,
    nextOffset,
    nextTotal,
    payPool,
    payPoolParent,
    paymentDay: Math.max(1, Math.min(31, Number(pool.paymentDay) || 16))
  };
}

function syncCrdReservations() {
  if (!state || !Array.isArray(state.pools) || !Array.isArray(state.reservations)) return false;
  let changed = false;
  const crdPools = state.pools.filter(p => p.type === 'crd');
  const fallbackPayPool = state.pools.find(p => p.type === 'ovd') || state.pools[0];

  crdPools.forEach(pool => {
    const payPool = state.pools.find(p => p.id === pool.paymentPoolId) || fallbackPayPool;
    const payPoolName = payPool ? payPool.name : pool.name;
    const { cur, next } = getCrdCurrentAndNextCycles(pool, TODAY);

    // 1) 사용기간이 경과한 미마감 누계건 -> 금액 확정(settle) 상태로 전환
    state.reservations.forEach(r => {
      if (r.crdPoolId === pool.id && r.crdLinkRole === 'accum' && !r.executed) {
        if (r.crdPeriodEnd && TODAY > r.crdPeriodEnd) {
          const finalAutoSum = computeCrdPeriodSum(pool, r.crdPeriodStart, r.crdPeriodEnd);
          r.crdManualOffset = 0;
          r.crdLastAutoSum = finalAutoSum;
          r.amount = Math.max(0, finalAutoSum);
          r.crdLinkRole = 'settle';
          r.crdCycleKind = 'settled';
          r.poolName = payPoolName;
          r.title = `${pool.name} 대금결제 (확정 · ${r.crdPeriodStart.slice(5)}~${r.crdPeriodEnd.slice(5)})`;
          changed = true;
        }
      }
    });

    // 2) 당기 & 차기 사용기간에 대한 누계 연동 예약건 확인 및 자동 등록/업데이트
    const cycleSpecs = [
      { kind: 'current', label: '당기', info: cur },
      { kind: 'next', label: '차기', info: next }
    ];

    cycleSpecs.forEach(spec => {
      const c = spec.info;
      let accumRes = state.reservations.find(
        r => r.crdPoolId === pool.id &&
          r.crdLinkRole === 'accum' &&
          !r.executed &&
          r.crdPeriodStart === c.periodStart &&
          r.crdPeriodEnd === c.periodEnd
      );

      const bd = computeCrdPeriodBreakdown(pool, c.periodStart, c.periodEnd, cur.periodStart, next.periodEnd);

      if (!accumRes) {
        accumRes = {
          id: `res_crd_${pool.id}_${c.periodStart.replace(/-/g, '')}`,
          date: c.paymentDateShort,
          type: '지출',
          poolName: payPoolName,
          amount: bd.confirmedSum,
          title: `${pool.name} 대금결제 (${spec.label} ${c.periodStart.slice(5)}~${c.periodEnd.slice(5)} 누계)`,
          includeInReserve: true,
          executed: false,
          crdPoolId: pool.id,
          crdLinkRole: 'accum',
          crdCycleKind: spec.kind,
          crdPeriodStart: c.periodStart,
          crdPeriodEnd: c.periodEnd,
          crdManualOffset: 0,
          crdLastAutoSum: bd.confirmedSum,
          crdLogSum: bd.logSum,
          crdResSum: bd.resSum
        };
        state.reservations.unshift(accumRes);
        changed = true;
      }

      const nextAmount = Math.max(0, bd.confirmedSum);
      const nextTitle = `${pool.name} 대금결제 (${spec.label} ${c.periodStart.slice(5)}~${c.periodEnd.slice(5)} 누계)`;

      if (
        (Number(accumRes.crdManualOffset) || 0) !== 0 ||
        accumRes.amount !== nextAmount ||
        accumRes.crdLastAutoSum !== bd.confirmedSum ||
        accumRes.crdLogSum !== bd.logSum ||
        accumRes.crdResSum !== bd.resSum ||
        accumRes.crdCycleKind !== spec.kind ||
        accumRes.date !== c.paymentDateShort ||
        accumRes.poolName !== payPoolName ||
        accumRes.title !== nextTitle
      ) {
        accumRes.crdManualOffset = 0;
        accumRes.crdLastAutoSum = bd.confirmedSum;
        accumRes.crdLogSum = bd.logSum;
        accumRes.crdResSum = bd.resSum;
        accumRes.crdCycleKind = spec.kind;
        accumRes.amount = nextAmount;
        accumRes.date = c.paymentDateShort;
        accumRes.poolName = payPoolName;
        accumRes.title = nextTitle;
        changed = true;
      }
    });

    // 3) 카드 풀 잔액을 당기 합계액 + 차기 합계액(실제 거래내역+예약내역 연동)과 일치시킴
    const splitSummary = getCrdSplitSummary(pool);
    if (splitSummary) {
      const syncedBalance = -(splitSummary.curTotal + splitSummary.nextTotal);
      if (Number(pool.balance) !== syncedBalance) {
        pool.balance = syncedBalance;
        changed = true;
      }
    }
  });

  return changed;
}

// ===== 반복예약 <-> 개별예약 연동 엔진 =====
function parseRecurringCycle(cycleStr) {
  const s = String(cycleStr || "").trim();
  const weekdayMap = { "일": 0, "월": 1, "화": 2, "수": 3, "목": 4, "금": 5, "토": 6 };

  if (/매월\s*말일|^말일$/.test(s)) {
    return { kind: "monthly_last" };
  }
  const mMonthly = s.match(/(?:매월\s*)?(\d{1,2})\s*일(?!마다)/);
  if (mMonthly && !/매년|주|마다/.test(s)) {
    return { kind: "monthly_day", day: Math.max(1, Math.min(31, Number(mMonthly[1]))) };
  }
  const mBiweekly = s.match(/격주\s*([일월화수목금토])(?:요일)?/);
  if (mBiweekly) {
    return { kind: "biweekly", weekday: weekdayMap[mBiweekly[1]] };
  }
  const mWeekly = s.match(/매주\s*([일월화수목금토])(?:요일)?/);
  if (mWeekly) {
    return { kind: "weekly", weekday: weekdayMap[mWeekly[1]] };
  }
  const mYearly1 = s.match(/매년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (mYearly1) {
    return { kind: "yearly", month: Math.max(1, Math.min(12, Number(mYearly1[1]))), day: Math.max(1, Math.min(31, Number(mYearly1[2]))) };
  }
  const mYearly2 = s.match(/매년\s*(\d{1,2})\s*[\/.-]\s*(\d{1,2})/);
  if (mYearly2) {
    return { kind: "yearly", month: Math.max(1, Math.min(12, Number(mYearly2[1]))), day: Math.max(1, Math.min(31, Number(mYearly2[2]))) };
  }
  const mInterval = s.match(/(\d+)\s*(일|주|개월)\s*마다/);
  if (mInterval) {
    const step = Math.max(1, Number(mInterval[1]));
    const unit = mInterval[2] === "일" ? "day" : mInterval[2] === "주" ? "week" : "month";
    return { kind: "interval", unit, step };
  }
  const fallbackDay = Number(String(TODAY || "2026-12-16").slice(8, 10)) || 1;
  return { kind: "monthly_day", day: fallbackDay };
}

function getNextRecurringOccurrences(cycleStr, refYmd, count) {
  const ref = (refYmd && /^\d{4}-\d{2}-\d{2}$/.test(refYmd)) ? refYmd : TODAY;
  const maxCount = Math.max(1, count || 24);
  const spec = parseRecurringCycle(cycleStr);
  const [ry, rm, rd] = ref.split("-").map(Number);
  const out = [];

  if (spec.kind === "monthly_day" || spec.kind === "monthly_last") {
    const targetDay = spec.kind === "monthly_last" ? 31 : spec.day;
    let ym = { year: ry, month: rm };
    let candidate = formatYmd(ym.year, ym.month, clampDayOfMonth(ym.year, ym.month, targetDay));
    if (candidate < ref) {
      ym = shiftMonth(ym.year, ym.month, 1);
      candidate = formatYmd(ym.year, ym.month, clampDayOfMonth(ym.year, ym.month, targetDay));
    }
    out.push(candidate);
    for (let i = 1; i < maxCount; i++) {
      ym = shiftMonth(ym.year, ym.month, 1);
      out.push(formatYmd(ym.year, ym.month, clampDayOfMonth(ym.year, ym.month, targetDay)));
    }
    return out;
  }

  if (spec.kind === "weekly" || spec.kind === "biweekly") {
    const stepDays = spec.kind === "biweekly" ? 14 : 7;
    const dt = new Date(ref + "T00:00:00");
    const diff = (spec.weekday - dt.getDay() + 7) % 7;
    let cur = addDays(ref, diff);
    out.push(cur);
    for (let i = 1; i < maxCount; i++) {
      cur = addDays(cur, stepDays);
      out.push(cur);
    }
    return out;
  }

  if (spec.kind === "yearly") {
    let y = ry;
    let candidate = formatYmd(y, spec.month, clampDayOfMonth(y, spec.month, spec.day));
    if (candidate < ref) {
      y += 1;
      candidate = formatYmd(y, spec.month, clampDayOfMonth(y, spec.month, spec.day));
    }
    out.push(candidate);
    for (let i = 1; i < maxCount; i++) {
      y += 1;
      out.push(formatYmd(y, spec.month, clampDayOfMonth(y, spec.month, spec.day)));
    }
    return out;
  }

  // interval
  let cur = ref;
  out.push(cur);
  for (let i = 1; i < maxCount; i++) {
    if (spec.unit === "day") cur = addDays(cur, spec.step);
    else if (spec.unit === "week") cur = addDays(cur, spec.step * 7);
    else {
      const [cy, cm] = cur.split("-").map(Number);
      const nextYm = shiftMonth(cy, cm, spec.step);
      cur = formatYmd(nextYm.year, nextYm.month, clampDayOfMonth(nextYm.year, nextYm.month, rd));
    }
    out.push(cur);
  }
  return out;
}

function normalizeReservationDateToYmd(dateStr, refYear) {
  const s = String(dateStr || "").trim();
  const yr = String(refYear || TODAY.slice(0, 4));
  const mFull = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/);
  if (mFull) {
    return `${mFull[1]}-${String(mFull[2]).padStart(2, "0")}-${String(mFull[3]).padStart(2, "0")}`;
  }
  const mShort = s.match(/^(\d{1,2})[\/.-](\d{1,2})$/);
  if (mShort) {
    return `${yr}-${String(mShort[1]).padStart(2, "0")}-${String(mShort[2]).padStart(2, "0")}`;
  }
  return "";
}

function formatReservationDisplayDate(ymd) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return String(ymd || "");
  if (ymd.slice(0, 4) === TODAY.slice(0, 4)) {
    return ymd.slice(5).replace("-", "/");
  }
  return ymd;
}

function isRecurringOccurrenceRegistered(rec, targetYmd) {
  if (!state || !Array.isArray(state.reservations)) return false;
  const targetYear = targetYmd.slice(0, 4);
  const recTitle = String(rec.title || "").trim();
  const recType = rec.type || "지출";
  const recAmt = Number(rec.amount) || 0;

  return state.reservations.some(r => {
    const rYmd = r.recurringDate || normalizeReservationDateToYmd(r.date, targetYear);
    if (r.recurringId && r.recurringId === rec.id) {
      return rYmd === targetYmd;
    }
    if (rYmd !== targetYmd) return false;
    if (r.poolName !== rec.poolName) return false;
    if ((r.type || "지출") !== recType) return false;
    if (Number(r.amount) !== recAmt) return false;
    const rTitle = String(r.title || "").trim();
    return rTitle === recTitle || (recTitle && rTitle.includes(recTitle)) || (rTitle && recTitle.includes(rTitle));
  });
}

function buildReservationFromRecurring(rec, targetYmd) {
  const resType = rec.type || "지출";
  const effectiveYmd = adjustToBusinessDayRule(targetYmd, rec.bizDayRule || "none");
  return {
    id: `r_rec_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    date: formatReservationDisplayDate(effectiveYmd),
    time: rec.time || "",
    category: rec.category || "",
    type: resType,
    poolName: rec.poolName,
    amount: Number(rec.amount) || 0,
    title: rec.title,
    includeInReserve: resType !== "수입",
    executed: false,
    recurringId: rec.id,
    recurringDate: targetYmd
  };
}

function syncRecurringReservations() {
  if (!state || !Array.isArray(state.recurring) || !Array.isArray(state.reservations)) return false;
  let changed = false;
  state.recurring.forEach(rec => {
    if (rec.active === false) return;
    const candidates = getNextRecurringOccurrences(rec.cycle, TODAY, 1);
    const firstFutureYmd = candidates[0];
    if (!firstFutureYmd || firstFutureYmd < TODAY) return;
    if (!isRecurringOccurrenceRegistered(rec, firstFutureYmd)) {
      state.reservations.unshift(buildReservationFromRecurring(rec, firstFutureYmd));
      changed = true;
    }
  });
  return changed;
}

function manualAddReservationFromRecurring(recId) {
  if (!state || !Array.isArray(state.recurring) || !Array.isArray(state.reservations)) {
    return { ok: false, reason: "invalid_state" };
  }
  const rec = state.recurring.find(x => x.id === recId);
  if (!rec) return { ok: false, reason: "not_found" };

  const candidates = getNextRecurringOccurrences(rec.cycle, TODAY, 36);
  const firstYmd = candidates[0];
  if (!firstYmd || firstYmd < TODAY) {
    return { ok: false, reason: "no_future_date" };
  }

  if (!isRecurringOccurrenceRegistered(rec, firstYmd)) {
    const newRes = buildReservationFromRecurring(rec, firstYmd);
    state.reservations.unshift(newRes);
    return {
      ok: true,
      alreadyFirst: false,
      addedDate: firstYmd,
      displayDate: newRes.date,
      rec
    };
  }

  const nextYmd = candidates.slice(1).find(d => d >= TODAY && !isRecurringOccurrenceRegistered(rec, d));
  if (!nextYmd) {
    return { ok: false, reason: "all_registered" };
  }
  const newRes = buildReservationFromRecurring(rec, nextYmd);
  state.reservations.unshift(newRes);
  return {
    ok: true,
    alreadyFirst: true,
    firstDate: firstYmd,
    firstDisplayDate: formatReservationDisplayDate(firstYmd),
    addedDate: nextYmd,
    displayDate: newRes.date,
    rec
  };
}

function createRecurringFromReservationRecord(resId) {
  if (!state || !Array.isArray(state.reservations) || !Array.isArray(state.recurring)) {
    return { ok: false, reason: "invalid_state" };
  }
  const r = state.reservations.find(x => x.id === resId);
  if (!r) return { ok: false, reason: "not_found" };

  let day = Number(TODAY.slice(8, 10)) || 1;
  const s = String(r.date || "").trim();
  const mFull = s.match(/^\d{4}[-./]\d{1,2}[-./](\d{1,2})$/);
  const mShort = s.match(/^\d{1,2}[\/.-](\d{1,2})$/);
  const mDay = s.match(/(\d{1,2})\s*일?$/);
  if (mFull) day = Math.max(1, Math.min(31, Number(mFull[1])));
  else if (mShort) day = Math.max(1, Math.min(31, Number(mShort[1])));
  else if (mDay) day = Math.max(1, Math.min(31, Number(mDay[1])));

  const cycle = `매월 ${day}일`;
  const rType = r.type || "지출";
  const rAmt = Number(r.amount) || 0;
  const rTitle = String(r.title || "").trim() || "반복 예약";

  const dup = state.recurring.find(rec =>
    rec.cycle === cycle &&
    (rec.type || "지출") === rType &&
    rec.poolName === r.poolName &&
    Number(rec.amount) === rAmt &&
    String(rec.title || "").trim() === rTitle
  );
  if (dup) {
    if (!r.recurringId) r.recurringId = dup.id;
    return { ok: false, reason: "duplicate", rec: dup };
  }

  const newRec = {
    id: `rec_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    cycle,
    type: rType,
    poolName: r.poolName,
    amount: rAmt,
    title: rTitle,
    active: true
  };
  state.recurring.unshift(newRec);
  r.recurringId = newRec.id;
  const ymd = normalizeReservationDateToYmd(r.date, TODAY.slice(0, 4));
  if (ymd) r.recurringDate = ymd;
  return { ok: true, rec: newRec };
}

function extractRecurringDraftFromLog(log) {
  const firstPool = (state && Array.isArray(state.pools) && state.pools[0] && state.pools[0].name) || "우리은행 생활비통장";
  const rawDesc = String((log && log.desc) || "").trim();
  let title = rawDesc || "반복 예약";
  let category = String((log && log.category) || "").trim();
  const catMatch = rawDesc.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (catMatch) {
    const baseTitle = catMatch[1].trim();
    const parenCat = catMatch[2].trim();
    if (baseTitle) title = baseTitle;
    if (!category && parenCat) category = parenCat;
  }
  const baseDate = (log && log.date && /^\d{4}-\d{2}-\d{2}$/.test(log.date)) ? log.date : TODAY;
  const rawTime = String((log && log.time) || "").trim();
  const time = /^\d{1,2}:\d{2}$/.test(rawTime) ? rawTime.padStart(5, "0") : "12:00";
  const cyclePreset = "monthly";
  const cycle = formatCycleFromDate(baseDate, cyclePreset);
  return {
    logId: log ? log.id : "",
    title,
    category,
    type: (log && log.type) || "지출",
    poolName: (log && log.method) || firstPool,
    amount: Number(log && log.amount) || 0,
    baseDate,
    time,
    cyclePreset,
    cycle,
    bizDayRule: "none",
    active: true
  };
}

function createRecurringFromDraft(draft) {
  if (!state || !Array.isArray(state.recurring)) {
    return { ok: false, reason: "invalid_state" };
  }
  const d = draft || {};
  const firstPool = (state.pools[0] && state.pools[0].name) || "우리은행 생활비통장";
  const baseDate = (d.baseDate && /^\d{4}-\d{2}-\d{2}$/.test(d.baseDate)) ? d.baseDate : TODAY;
  const cycle = String(d.cycle || "").trim() || formatCycleFromDate(baseDate, d.cyclePreset || "monthly");
  const rType = d.type === "수입" ? "수입" : "지출";
  const poolName = String(d.poolName || "").trim() || firstPool;
  const amount = Number(d.amount) || 0;
  const title = String(d.title || "").trim() || "반복 예약";
  const category = String(d.category || "").trim();
  const time = /^\d{1,2}:\d{2}$/.test(String(d.time || "").trim()) ? String(d.time).trim().padStart(5, "0") : "12:00";
  const bizDayRule = (d.bizDayRule === "next" || d.bizDayRule === "prev") ? d.bizDayRule : "none";
  const active = d.active !== false;

  const dup = state.recurring.find(rec =>
    rec.cycle === cycle &&
    (rec.type || "지출") === rType &&
    rec.poolName === poolName &&
    Number(rec.amount) === amount &&
    String(rec.title || "").trim() === title &&
    (rec.bizDayRule || "none") === bizDayRule
  );
  if (dup) {
    return { ok: false, reason: "duplicate", rec: dup };
  }

  const newRec = {
    id: `rec_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    cycle,
    type: rType,
    poolName,
    amount,
    title,
    category,
    baseDate,
    time,
    bizDayRule,
    active
  };
  state.recurring.unshift(newRec);
  syncRecurringReservations();
  return { ok: true, rec: newRec };
}


// ===== 거래내역 트위터 스타일 검색 파서 & 선택 합계/내보내기 =====
function normalizeLogSearchDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const baseYear = (typeof TODAY === 'string' && /^\d{4}/.test(TODAY)) ? TODAY.slice(0, 4) : '2026';

  let m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/);
  if (m) {
    const mm = Number(m[2]);
    const dd = Number(m[3]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      return `${m[1]}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
    return null;
  }

  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) {
    const mm = Number(m[2]);
    const dd = Number(m[3]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      return `${m[1]}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
    return null;
  }

  m = s.match(/^(\d{1,2})[-./](\d{1,2})$/);
  if (m) {
    const mm = Number(m[1]);
    const dd = Number(m[2]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      return `${baseYear}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
    return null;
  }

  return null;
}

function tokenizeLogSearch(rawQuery) {
  const src = String(rawQuery || '');
  const tokens = [];
  let i = 0;
  const n = src.length;

  const isStopChar = ch => /\s|[()&|]/.test(ch);

  const readQuoted = quoteChar => {
    i += 1; // skip opening quote
    let out = '';
    while (i < n) {
      const ch = src[i];
      if (ch === '\\' && i + 1 < n) {
        out += src[i + 1];
        i += 2;
        continue;
      }
      if (ch === quoteChar) {
        i += 1;
        break;
      }
      out += ch;
      i += 1;
    }
    return out;
  };

  while (i < n) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'LPAREN' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'RPAREN' });
      i += 1;
      continue;
    }
    if (ch === '&') {
      if (src[i + 1] === '&') i += 2;
      else i += 1;
      tokens.push({ kind: 'AND' });
      continue;
    }
    if (ch === '|') {
      if (src[i + 1] === '|') i += 2;
      else i += 1;
      tokens.push({ kind: 'OR' });
      continue;
    }
    if ((ch === '-' || ch === '!') && i + 1 < n && !/\s/.test(src[i + 1])) {
      tokens.push({ kind: 'NOT' });
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const val = readQuoted(ch);
      if (val !== '') {
        tokens.push({ kind: 'TERM', field: 'desc', value: val, quoted: true });
      }
      continue;
    }

    // Read unquoted word/prefix token up to whitespace or operator
    let word = '';
    while (i < n && !isStopChar(src[i]) && src[i] !== '"' && src[i] !== "'") {
      word += src[i];
      i += 1;
    }

    // Check for key:value where value may be quoted (e.g., pool:"KB굿데이카드")
    const colonIdx = word.indexOf(':');
    if (colonIdx > 0) {
      const prefix = word.slice(0, colonIdx).toLowerCase();
      let val = word.slice(colonIdx + 1);
      if (!val && i < n && (src[i] === '"' || src[i] === "'")) {
        val = readQuoted(src[i]);
      }
      if (prefix === 'since' || prefix === 'until' || prefix === 'pool' || prefix === 'ptype' || prefix === 'type') {
        tokens.push({ kind: 'TERM', field: prefix, value: val, quoted: false });
        continue;
      }
    }

    // If word ended right before a quote (unlikely bareword+"..."), keep reading
    if (word === 'AND') {
      tokens.push({ kind: 'AND' });
    } else if (word === 'OR') {
      tokens.push({ kind: 'OR' });
    } else if (word !== '') {
      tokens.push({ kind: 'TERM', field: 'desc', value: word, quoted: false });
    }
  }

  return tokens;
}

function parseLogSearchQuery(rawQuery) {
  const tokens = tokenizeLogSearch(rawQuery);
  if (tokens.length === 0) return null;
  let pos = 0;

  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function parseOr() {
    let left = parseAnd();
    while (peek() && peek().kind === 'OR') {
      consume();
      const right = parseAnd();
      if (left && right) left = { op: 'OR', left, right };
      else left = left || right;
    }
    return left;
  }

  function parseAnd() {
    let left = parseNot();
    while (peek()) {
      const t = peek();
      if (t.kind === 'AND') {
        consume();
        const right = parseNot();
        if (left && right) left = { op: 'AND', left, right };
        else left = left || right;
      } else if (t.kind === 'TERM' || t.kind === 'LPAREN' || t.kind === 'NOT') {
        // Implicit AND between adjacent clauses
        const right = parseNot();
        if (left && right) left = { op: 'AND', left, right };
        else left = left || right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseNot() {
    if (peek() && peek().kind === 'NOT') {
      consume();
      const inner = parseNot();
      return inner ? { op: 'NOT', node: inner } : null;
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const t = peek();
    if (!t) return null;
    if (t.kind === 'LPAREN') {
      consume();
      const expr = parseOr();
      if (peek() && peek().kind === 'RPAREN') consume();
      return expr;
    }
    if (t.kind === 'TERM') {
      consume();
      return { op: 'TERM', field: t.field, value: t.value };
    }
    if (t.kind === 'RPAREN') {
      consume();
      return null;
    }
    consume();
    return null;
  }

  return parseOr();
}

function buildPoolLookupMap() {
  const map = new Map();
  const pools = (state && Array.isArray(state.pools)) ? state.pools : [];
  pools.forEach(p => {
    const key = String(p.name || '').trim().toLowerCase();
    if (key) map.set(key, p);
  });
  return map;
}

function evalLogSearchNode(node, log, poolMap) {
  if (!node) return true;
  if (node.op === 'AND') {
    return evalLogSearchNode(node.left, log, poolMap) && evalLogSearchNode(node.right, log, poolMap);
  }
  if (node.op === 'OR') {
    return evalLogSearchNode(node.left, log, poolMap) || evalLogSearchNode(node.right, log, poolMap);
  }
  if (node.op === 'NOT') {
    return !evalLogSearchNode(node.node, log, poolMap);
  }
  if (node.op === 'TERM') {
    const val = String(node.value || '').trim();
    if (!val) return true;
    const valLower = val.toLowerCase();

    if (node.field === 'since') {
      const d = normalizeLogSearchDate(val);
      if (!d) return true;
      return String(log.date || '') >= d;
    }
    if (node.field === 'until') {
      const d = normalizeLogSearchDate(val);
      if (!d) return true;
      return String(log.date || '') <= d;
    }
    if (node.field === 'pool') {
      return String(log.method || '').toLowerCase().includes(valLower);
    }
    if (node.field === 'ptype') {
      const methodKey = String(log.method || '').trim().toLowerCase();
      const pool = poolMap.get(methodKey);
      if (!pool) return false;
      const pType = String(pool.type || '').toLowerCase();
      const pKind = String(pool.accountKind || '').toLowerCase();
      const typeLabels = (typeof POOL_TYPE_LABELS !== 'undefined' && POOL_TYPE_LABELS[pool.type])
        ? String(POOL_TYPE_LABELS[pool.type]).toLowerCase()
        : '';
      const kindLabels = (typeof POOL_KIND_LABELS !== 'undefined' && POOL_KIND_LABELS[pool.accountKind])
        ? String(POOL_KIND_LABELS[pool.accountKind]).toLowerCase()
        : '';
      return (
        pType === valLower ||
        pType.includes(valLower) ||
        typeLabels.includes(valLower) ||
        pKind === valLower ||
        kindLabels.includes(valLower)
      );
    }
    if (node.field === 'type') {
      return String(log.type || '').toLowerCase().includes(valLower);
    }
    // Default: item name / description (항목명)
    return String(log.desc || '').toLowerCase().includes(valLower);
  }
  return true;
}

function filterLogsBySearch(logs, rawQuery) {
  const arr = Array.isArray(logs) ? logs : [];
  const q = String(rawQuery || '').trim();
  if (!q) return arr;
  const ast = parseLogSearchQuery(q);
  if (!ast) return arr;
  const poolMap = buildPoolLookupMap();
  return arr.filter(log => evalLogSearchNode(ast, log, poolMap));
}

function filterDataCollection(type, arr, rawQuery) {
  const items = Array.isArray(arr) ? arr : [];
  const q = String(rawQuery || '').trim();
  if (!q) return items;
  if (type === 'logs') return filterLogsBySearch(items, q);
  const qLower = q.toLowerCase();
  return items.filter(item => JSON.stringify(item).toLowerCase().includes(qLower));
}

function computeLogsSelectionSummary(logs) {
  let incomeSum = 0;
  let expenseSum = 0;
  const items = Array.isArray(logs) ? logs : [];
  items.forEach(l => {
    const amt = Number(l.amount) || 0;
    if (l.type === '수입') incomeSum += amt;
    else expenseSum += amt;
  });
  return {
    count: items.length,
    incomeSum,
    expenseSum,
    netSum: incomeSum - expenseSum,
    absSum: incomeSum + expenseSum
  };
}

function buildSelectedLogsExportText(selectedLogs) {
  const items = Array.isArray(selectedLogs) ? selectedLogs : [];
  const s = computeLogsSelectionSummary(items);
  const fmtSigned = n => `${n > 0 ? '+' : n < 0 ? '-' : ''}${Math.abs(n).toLocaleString('ko-KR')}원`;
  const header = `[선택 거래내역 텍스트 로그 · ${s.count}건 · 순합계 ${fmtSigned(s.netSum)} (수입 ${s.incomeSum.toLocaleString('ko-KR')}원 / 지출 ${s.expenseSum.toLocaleString('ko-KR')}원)]`;
  const lines = items.map(l => `${l.date} ${l.time || ''} | ${l.type} | ${l.method} | ${l.amount}원 | ${l.desc}`.replace(/\s+\|/g, ' |'));
  return [header, ...lines].join('\n');
}


// ===== 거래내역 중복 검수 · 정렬 · 상호등록 판별 헬퍼 =====
function getLogDuplicateKey(log) {
  if (!log) return '';
  const date = String(log.date || '').trim();
  const time = String(log.time || '').trim().replace(/^(\d):/, '0$1:').slice(0, 5);
  const type = log.type === '수입' ? '수입' : '지출';
  const method = String(log.method || log.poolName || '').trim();
  const amount = Math.abs(Number(log.amount) || 0);
  if (time) {
    return `${date}|${time}|${type}|${method}|${amount}`;
  }
  const normDesc = String(log.desc || log.title || '').replace(/\([^)]*\)/g, '').replace(/\s+/g, '').trim();
  return `${date}||${type}|${method}|${amount}|${normDesc}`;
}

function findDuplicateLog(candidate, existingLogs, excludeId) {
  const key = getLogDuplicateKey(candidate);
  if (!key) return null;
  const list = Array.isArray(existingLogs) ? existingLogs : ((state && state.logs) || []);
  return list.find(l => l && l.id !== excludeId && getLogDuplicateKey(l) === key) || null;
}

function analyzeDuplicateLogs(logs) {
  const list = Array.isArray(logs) ? logs : ((state && state.logs) || []);
  const byKey = new Map();
  list.forEach(l => {
    if (!l) return;
    const key = getLogDuplicateKey(l);
    if (!key) return;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(l);
  });
  const groups = [];
  const duplicateIds = new Set();
  byKey.forEach((items, key) => {
    if (items.length > 1) {
      groups.push({ key, keep: items[0], duplicates: items.slice(1), items });
      items.slice(1).forEach(d => duplicateIds.add(d.id));
    }
  });
  return { groups, duplicateIds, duplicateCount: duplicateIds.size };
}

function deduplicateLogsArray(logs) {
  const list = Array.isArray(logs) ? logs : [];
  const seen = new Set();
  const uniqueLogs = [];
  let removedCount = 0;
  list.forEach(l => {
    if (!l) return;
    const key = getLogDuplicateKey(l);
    if (key && seen.has(key)) {
      removedCount += 1;
      return;
    }
    if (key) seen.add(key);
    uniqueLogs.push(l);
  });
  return { uniqueLogs, removedCount };
}

function normalizeTimeToSec(timeStr) {
  const s = String(timeStr || '').trim().replace(/^(\d):/, '0$1:');
  if (/^\d{2}:\d{2}:\d{2}$/.test(s)) return s;
  if (/^\d{2}:\d{2}$/.test(s)) return s + ':00';
  return '00:00:00';
}

function sortLogsByDateTime(list, order = 'desc') {
  const items = Array.isArray(list) ? list : [];
  const dir = order === 'asc' ? 1 : -1;
  return items
    .map((item, idx) => {
      const d = String((item && item.date) || '').trim() || '0000-00-00';
      const t = normalizeTimeToSec(item && item.time);
      return { item, idx, key: `${d} ${t}` };
    })
    .sort((a, b) => {
      if (a.key !== b.key) return a.key < b.key ? -dir : dir;
      return a.idx - b.idx;
    })
    .map(x => x.item);
}

function stripParenCategoryText(str) {
  return String(str || '').replace(/\s*\([^()]*\)\s*$/g, '').trim().toLowerCase();
}

function hasMatchingRecurringForLog(log) {
  if (!log || !state || !Array.isArray(state.recurring)) return false;
  const logType = log.type === '수입' ? '수입' : '지출';
  const logAmt = Math.abs(Number(log.amount) || 0);
  const logMethod = String(log.method || '').trim();
  const logTitle = stripParenCategoryText(log.desc);
  return state.recurring.some(rec => {
    if (!rec) return false;
    if ((rec.type || '지출') !== logType) return false;
    if (String(rec.poolName || '').trim() !== logMethod) return false;
    if (Math.abs(Number(rec.amount) || 0) !== logAmt) return false;
    const recTitle = stripParenCategoryText(rec.title);
    if (!recTitle || !logTitle) return recTitle === logTitle;
    return recTitle === logTitle || logTitle.includes(recTitle) || recTitle.includes(logTitle);
  });
}

function hasMatchingRecurringForReservation(res) {
  if (!res || !state || !Array.isArray(state.recurring)) return false;
  if (res.crdPoolId) return true;
  if (res.recurringId && state.recurring.some(rec => rec.id === res.recurringId)) return true;
  const resType = res.type === '수입' ? '수입' : '지출';
  const resAmt = Math.abs(Number(res.amount) || 0);
  const resPool = String(res.poolName || '').trim();
  const resTitle = stripParenCategoryText(res.title);
  return state.recurring.some(rec => {
    if (!rec) return false;
    if ((rec.type || '지출') !== resType) return false;
    if (String(rec.poolName || '').trim() !== resPool) return false;
    if (Math.abs(Number(rec.amount) || 0) !== resAmt) return false;
    const recTitle = stripParenCategoryText(rec.title);
    if (!recTitle || !resTitle) return recTitle === resTitle;
    return recTitle === resTitle || resTitle.includes(recTitle) || recTitle.includes(resTitle);
  });
}

function hasRegisteredReservationForRecurring(rec) {
  if (!rec || typeof getNextRecurringOccurrences !== 'function' || typeof isRecurringOccurrenceRegistered !== 'function') return false;
  const candidates = getNextRecurringOccurrences(rec.cycle, TODAY, 1);
  const firstYmd = candidates && candidates[0];
  if (!firstYmd) return false;
  return isRecurringOccurrenceRegistered(rec, firstYmd);
}


// ===== 미래 시점 거래 판별 · 예약 전환 · 텍스트 복구 섹션 분리 =====
function isFutureLogDate(dateStr, timeStr) {
  const str = String(dateStr || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const nowYmd = getCurrentYmd();
  if (str > nowYmd) return true;
  if (str < nowYmd) return false;
  const tRaw = String(timeStr || '').trim().replace(/^(\d):/, '0$1:');
  if (!tRaw) return false;
  const normTime = /^\d{2}:\d{2}:\d{2}$/.test(tRaw)
    ? tRaw
    : (/^\d{2}:\d{2}$/.test(tRaw) ? `${tRaw}:00` : '');
  if (!normTime) return false;
  return `${str} ${normTime}` > getCurrentTimestampSec();
}

function convertLogToReservationItem(logItem, idxOffset = 0) {
  const ymd = String((logItem && logItem.date) || TODAY).trim();
  const dispDate = typeof formatReservationDisplayDate === 'function' ? formatReservationDisplayDate(ymd) : ymd;
  const methodRaw = String((logItem && (logItem.method || logItem.poolName)) || '').trim();
  const poolObj = (typeof state !== 'undefined' && state && Array.isArray(state.pools))
    ? state.pools.find(p => p.name === methodRaw)
    : null;
  const isIncome = logItem && logItem.type === '수입';
  return {
    id: `r_fut_${Date.now()}_${idxOffset}`,
    date: dispDate,
    type: isIncome ? '수입' : '지출',
    poolName: poolObj ? poolObj.name : (methodRaw || '고정비·공과금 예산'),
    amount: Math.abs(Number(logItem && logItem.amount) || 0),
    title: String((logItem && (logItem.desc || logItem.title)) || '').trim() || '예약 항목',
    includeInReserve: !isIncome,
    executed: false
  };
}

function getReservationDuplicateKey(res) {
  if (!res) return '';
  const ymd = normalizeReservationDateToYmd(res.date, TODAY.slice(0, 4)) || String(res.date || '').trim();
  const type = res.type === '수입' ? '수입' : '지출';
  const poolName = String(res.poolName || '').trim();
  const amount = Math.abs(Number(res.amount) || 0);
  const title = String(res.title || '').replace(/\s+/g, '').trim();
  return `${ymd}|${type}|${poolName}|${amount}|${title}`;
}

function parseDataRestoreText(rawText) {
  const cleaned = String(rawText || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ');
  const lines = cleaned.split(/\r?\n/);
  let section = 'auto';
  const logsLines = [];
  const resLines = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    if (/^거래내역(?:\s*\(\d+건\))?\s*:/.test(trimmed)) {
      section = 'logs';
      continue;
    }
    if (/^예약\s*내역(?:\s*\(\d+건\))?\s*:/.test(trimmed)) {
      section = 'reservations';
      continue;
    }
    if (/^(?:\[통합관리센터|예산잔액\s*:|식자재\s*재고(?:\s*\(\d+건\))?\s*:|반복예약|멀티풀|일정[·\s]?메모)/.test(trimmed)) {
      section = 'other';
      continue;
    }

    if (section === 'logs') {
      logsLines.push(rawLine);
    } else if (section === 'reservations') {
      resLines.push(rawLine);
    } else if (section === 'auto') {
      if (/\[(?:예약금 포함|제외)\]\s*$/.test(trimmed)) {
        resLines.push(rawLine);
      } else {
        logsLines.push(rawLine);
      }
    }
  }

  const logTxs = logsLines.length ? parsePipeBatchTransactions(logsLines.join('\n')) : [];
  const resItems = [];
  const baseTs = Date.now();
  resLines.forEach((rawLine, idx) => {
    let line = rawLine.trim();
    let includeInReserve = null;
    const tagM = line.match(/\[(예약금 포함|제외)\]\s*$/);
    if (tagM) {
      includeInReserve = tagM[1] === '예약금 포함';
      line = line.slice(0, tagM.index).trim();
    }
    const parsed = parsePipeBatchTransactions(line);
    parsed.forEach((t, subIdx) => {
      const dispDate = formatReservationDisplayDate(t.date || TODAY);
      const isIncome = t.type === '수입';
      resItems.push({
        id: `r_rst_${baseTs}_${idx}_${subIdx}`,
        date: dispDate,
        type: isIncome ? '수입' : '지출',
        poolName: t.poolName,
        amount: t.amount,
        title: t.desc,
        includeInReserve: includeInReserve !== null ? includeInReserve : !isIncome,
        executed: false
      });
    });
  });

  return { logTxs, resItems };
}


function sortDataCollection(type, list, order = 'desc') {
  const items = Array.isArray(list) ? list.slice() : [];
  const dir = order === 'asc' ? 1 : -1;
  if (type === 'logs') return sortLogsByDateTime(items, order);

  if (type === 'reservations') {
    const refYmd = typeof TODAY === 'string' ? TODAY : '2026-12-28';
    return items
      .map((item, idx) => ({
        item,
        idx,
        key: inferSmartYmd(item && item.date, refYmd) || '0000-00-00'
      }))
      .sort((a, b) => (a.key !== b.key ? (a.key < b.key ? -dir : dir) : a.idx - b.idx))
      .map(x => x.item);
  }

  if (type === 'groceries') {
    return items
      .map((item, idx) => ({
        item,
        idx,
        key: String((item && item.stockedDate) || '').trim() || '0000-00-00'
      }))
      .sort((a, b) => (a.key !== b.key ? (a.key < b.key ? -dir : dir) : a.idx - b.idx))
      .map(x => x.item);
  }

  if (type === 'schedules') {
    // '상시'(날짜 미지정) 항목은 정렬 방향과 무관하게 항상 맨 아래 고정
    return items
      .map((item, idx) => {
        const d = String((item && item.date) || '').trim();
        const hasDate = /^\d{4}-\d{2}-\d{2}$/.test(d);
        return { item, idx, hasDate, key: hasDate ? d : '' };
      })
      .sort((a, b) => {
        if (a.hasDate !== b.hasDate) return a.hasDate ? -1 : 1;
        if (!a.hasDate) return a.idx - b.idx;
        if (a.key !== b.key) return a.key < b.key ? -dir : dir;
        return a.idx - b.idx;
      })
      .map(x => x.item);
  }

  return items;
}
