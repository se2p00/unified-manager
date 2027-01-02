let globalQuickOpen = false;
let quickInputText = '';
let quickParsedCache = null;

function toggleGlobalQuickBar() {
  if (isViewer()) { showToast('뷰어 모드에서는 간편 입력을 사용할 수 없습니다.'); return; }
  globalQuickOpen = !globalQuickOpen;
  renderGlobalQuickPanel();
  if (globalQuickOpen) {
    setTimeout(() => {
      const el = document.getElementById('globalQuickInput');
      if (el) el.focus();
    }, 30);
  }
}

function renderQuickDrawerHtml() {
  if (!quickDrawer) return '';
  return `
    <div class="drawer-box" id="quickGroceryDrawer">
      <div class="row-between" style="margin-bottom:var(--space-sm);">
        <strong>장보기 품목 즉시 등록 (${escHtml(quickDrawer.txDesc)} · ${fmtWon(quickDrawer.txAmount)})</strong>
        <button type="button" class="btn btn-sm btn-sub" onclick="closeQuickDrawer()">닫기</button>
      </div>
      <div class="row" style="margin-bottom:var(--space-sm);">
        <div class="field-group" style="width:170px;">
          <label class="field-label">입고일 기준 (장보기일)</label>
          <input class="input input-sm" type="date" value="${escHtml(quickDrawer.stockedDate)}" onchange="quickDrawer.stockedDate=this.value; updateDrawerPreview()">
        </div>
        <span class="muted" style="padding-top:18px;">보관유형별 기본 기한(냉동+180일, 냉장+7일, 냉장해동+3일)이 자동 적용됩니다.</span>
      </div>
      <div class="field-group">
        <label class="field-label">텍스트 여러 건 일괄 입력 (품목명 수량 보관유형 금액 +유통기한일수, 줄바꿈 또는 쉼표 구분)</label>
        <textarea class="input" data-ref="drawerBulkTextarea" rows="3" oninput="quickDrawer.bulkText=this.value; updateDrawerPreview()" placeholder="대패 삼겹살 600g 냉동 12900원&#10;유기농 우유 900ml 냉장 3800원&#10;깐 양파 1망 실온 2900원">${escHtml(quickDrawer.bulkText)}</textarea>
      </div>
      <div class="preview-strip" data-ref="drawerBulkPreview" style="margin-top:var(--space-xs);"></div>
      <div class="row" style="margin-top:var(--space-sm); margin-bottom:var(--space-md);">
        <button type="button" class="btn btn-sm" onclick="saveDrawerBulkItems()">텍스트 일괄 품목 저장</button>
      </div>

      <div style="border-top:1px solid var(--outline-variant); padding-top:var(--space-sm);">
        <div class="field-label" style="margin-bottom:var(--space-xs);">또는 개별 품목 입력</div>
        <div class="row">
          <div class="field-group" style="flex:1; min-width:140px;">
            <label class="field-label">품목명</label>
            <input class="input input-sm" value="${escHtml(quickDrawer.singleName)}" oninput="quickDrawer.singleName=this.value" placeholder="예: 유기농 계란">
          </div>
          <div class="field-group" style="width:80px;">
            <label class="field-label">수량</label>
            <input class="input input-sm" type="number" step="any" value="${quickDrawer.singleQtyNum}" oninput="quickDrawer.singleQtyNum=this.value">
          </div>
          <div class="field-group" style="width:80px;">
            <label class="field-label">단위</label>
            <input class="input input-sm" value="${escHtml(quickDrawer.singleQtyUnit)}" oninput="quickDrawer.singleQtyUnit=this.value">
          </div>
          <div class="field-group" style="width:110px;">
            <label class="field-label">보관유형</label>
            <select class="input input-sm" onchange="quickDrawer.singleStorage=this.value; quickDrawer.singleExpiry=defaultExpiryByStorage(this.value, quickDrawer.stockedDate); renderAll()">
              ${['냉동', '냉장', '냉장해동', '실온'].map(s => `<option value="${s}" ${quickDrawer.singleStorage === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          <div class="field-group" style="width:120px;">
            <label class="field-label">품목유형</label>
            <select class="input input-sm" onchange="quickDrawer.singleCategory=this.value">
              ${state.itemCategories.filter(c => c.kind !== 'equipment').map(c => `<option value="${escHtml(c.name)}" ${quickDrawer.singleCategory === c.name ? 'selected' : ''}>${escHtml(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field-group" style="width:110px;">
            <label class="field-label">금액(원)</label>
            <input class="input input-sm" type="number" value="${quickDrawer.singlePrice}" oninput="quickDrawer.singlePrice=this.value">
          </div>
          <div class="field-group" style="width:145px;">
            <label class="field-label">소비기한</label>
            <input class="input input-sm" type="date" value="${escHtml(quickDrawer.singleExpiry)}" oninput="quickDrawer.singleExpiry=this.value">
          </div>
        </div>
        <div class="action-bar">
          <div class="action-bar-left">
            <button type="button" class="btn btn-sm btn-danger" onclick="closeQuickDrawer()">삭제(폐기)</button>
          </div>
          <div class="action-bar-right">
            <button type="button" class="btn btn-sm btn-sub" onclick="closeQuickDrawer()">취소</button>
            <button type="button" class="btn btn-sm" onclick="saveDrawerSingleItem()">개별 품목 저장</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderQuickInputCoreHtml(scope) {
  const inputId = scope === 'global' ? 'globalQuickInput' : 'quickTxInput';
  const drawerHtml = (scope === 'global' && globalQuickOpen) || (scope === 'dash' && !globalQuickOpen)
    ? renderQuickDrawerHtml()
    : '';
  return `
    <div class="${isViewer() ? 'viewer-hidden' : ''}">
      <div class="row">
        <div class="field-group" style="flex:1; min-width:220px;">
          <label class="field-label" for="${inputId}">거래 · 이체 · 풀(+/-/정정) · 멀티풀 블록 · 전체 스냅샷 붙여넣기</label>
          <textarea class="input" id="${inputId}" data-quick-input="${scope}" rows="2" placeholder="예: 입출금 4.5만 장보기 / 이체 입출금 토스뱅크 5만 / + 비상금(sub) 50만 / 스냅샷 전체 붙여넣기" oninput="syncQuickInputValue(this.value, this)" onkeydown="if(event.key==='Enter' && !event.shiftKey){event.preventDefault();submitQuickTx();}" style="resize:vertical; min-height:46px;">${escHtml(quickInputText)}</textarea>
        </div>
        <div class="chip-row" style="align-self:flex-end;">
          <button type="button" class="btn btn-outline btn-sm" onclick="fillSampleGroceryTx()">장보기 샘플</button>
          <button type="button" class="btn btn-sub btn-sm" onclick="clearQuickInput()">비우기</button>
          <button type="button" class="btn" onclick="submitQuickTx()">반영 실행</button>
        </div>
      </div>
      <div data-quick-preview="${scope}"></div>
      ${drawerHtml}
    </div>
    ${isViewer() ? '<div class="muted">뷰어 모드에서는 간편 입력이 숨겨집니다.</div>' : ''}
  `;
}

function renderGlobalQuickPanel() {
  const btn = document.getElementById('globalQuickToggleBtn');
  if (btn) {
    btn.classList.toggle('viewer-hidden', isViewer());
    btn.textContent = globalQuickOpen ? '⚡ 간편 입력 닫기' : '⚡ 간편 입력';
  }
  const panel = document.getElementById('globalQuickPanel');
  if (!panel) return;
  if (!globalQuickOpen || isViewer()) {
    panel.style.display = 'none';
    panel.innerHTML = '';
    return;
  }
  panel.style.display = 'block';
  panel.innerHTML = `
    <div class="global-quick-head">
      <div>
        <strong>⚡ 공통 간편 텍스트 입력기</strong>
        <span class="muted" style="font-size:0.8rem; margin-left:6px;">어느 탭에서나 거래 · 풀 이체 · 풀 등록/삭제/정정 · 스냅샷 일괄 반영</span>
      </div>
      <button type="button" class="btn btn-sm btn-sub" onclick="toggleGlobalQuickBar()">닫기</button>
    </div>
    ${renderQuickInputCoreHtml('global')}
  `;
  updateQuickPreview();
  if (quickDrawer) updateDrawerPreview();
}

function clearQuickInput() {
  quickInputText = '';
  quickParsedCache = null;
  document.querySelectorAll('[data-quick-input]').forEach(el => { el.value = ''; });
  updateQuickPreview();
}

function syncQuickInputValue(val, sourceEl) {
  quickInputText = val;
  quickParsedCache = null;
  document.querySelectorAll('[data-quick-input]').forEach(el => {
    if (el !== sourceEl) el.value = val;
  });
  updateQuickPreview();
}

function setSnapshotPoolResolution(idx, val) {
  if (!quickParsedCache || quickParsedCache.kind !== 'snapshot') return;
  const entry = quickParsedCache.pools[idx];
  if (!entry) return;
  entry.targetPoolId = val;
  if (val === '__skip__') entry.action = 'skip';
  else if (val === '__new__') entry.action = 'create';
  else entry.action = 'update';
  updateQuickPreview(true);
}

function setPoolBatchResolution(idx, val) {
  if (!quickParsedCache || quickParsedCache.kind !== 'pool_batch') return;
  const op = quickParsedCache.ops[idx];
  if (!op) return;
  op.targetPoolId = val;
  updateQuickPreview(true);
}

function setSnapshotResDecision(idx, decision) {
  if (!quickParsedCache || quickParsedCache.kind !== 'snapshot') return;
  const r = quickParsedCache.reservations[idx];
  if (!r) return;
  r.decision = decision;
  updateQuickPreview(true);
}

function buildQuickPreviewHtml(res) {
  if (!res) return '';
  if (res.error || res.kind === 'transfer_error' || res.kind === 'pool_error') {
    return `<div class="preview-strip" style="border-color:var(--error); color:var(--danger-text); background:var(--danger-bg);">${escHtml(res.error)}</div>`;
  }
  if (res.kind === 'correct') {
    return `<div class="preview-strip">잔액 정정: <strong>${escHtml(res.pool.name)}</strong> → ${fmtWon(res.amount)}</div>`;
  }
  if (res.kind === 'pool_add') {
    return `<div class="preview-strip">신규 풀 등록: <strong>${escHtml(res.name)}</strong> (${escHtml(res.poolType)}) · 초기 잔액 ${fmtWon(res.balance)}</div>`;
  }
  if (res.kind === 'pool_delete') {
    return `<div class="preview-strip" style="border-color:var(--warning); background:var(--warning-bg);">풀 삭제 예정: <strong>${escHtml(res.pool.name)}</strong> (${escHtml(res.pool.type)}) — 반영 시 확인 창 표시</div>`;
  }
  if (res.kind === 'transfer') {
    return `<div class="preview-strip">계좌 이체: <strong>${escHtml(res.fromPool.name)}</strong> → <strong>${escHtml(res.toPool.name)}</strong> (${fmtWon(res.amount)})</div>`;
  }
  if (res.kind === 'batch_tx') {
    const summary = res.txs.slice(0, 3).map(t => `[${t.poolName}] ${t.type} ${fmtWon(t.amount)}`).join(' · ');
    return `<div class="preview-strip">📦 일괄 거래 ${res.txs.length}건 인식됨: ${escHtml(summary)}${res.txs.length > 3 ? ` 외 ${res.txs.length - 3}건` : ''}</div>`;
  }
  if (res.kind === 'batch_mixed') {
    return `<div class="preview-strip">📦 복합 명령 ${res.items.length}건 인식됨 (거래 · 이체 · 풀 명령 일괄 반영)</div>`;
  }
  if (res.kind === 'tx') {
    const datePrefix = res.date ? `${res.date}${res.time ? ' ' + res.time : ''} · ` : '';
    return `<div class="preview-strip">${res.type} 인식: ${escHtml(datePrefix)}[<strong>${escHtml(res.poolName)}</strong>] ${fmtWon(res.amount)} · ${escHtml(res.desc)}${res.isGrocery ? ' → 저장 후 구입 품목 드로어 자동 오픈' : ''}</div>`;
  }

  if (res.kind === 'pool_batch') {
    const addCnt = res.ops.filter(o => o.kind === 'pool_add').length;
    const delCnt = res.ops.filter(o => o.kind === 'pool_delete').length;
    const setCnt = res.ops.filter(o => o.kind === 'correct' || o.kind === 'pool_snap_set').length;
    const unresolvedHtml = res.ops.map((o, idx) => {
      if (o.kind !== 'pool_snap_set' || (o.resolved && o.resolved.status === 'matched')) return '';
      const selVal = o.targetPoolId || '__new__';
      return `
        <div class="snapshot-diff-row is-warning">
          <span>미등록/모호 풀: <strong>${escHtml(o.rawName)}(${escHtml(o.poolType)})</strong> (${fmtWon(o.balance)})</span>
          <select class="input input-sm" style="width:auto;" onchange="setPoolBatchResolution(${idx}, this.value)">
            <option value="__new__" ${selVal === '__new__' ? 'selected' : ''}>➕ 신규 풀로 등록</option>
            ${(state.pools || []).map(p => `<option value="${escHtml(p.id)}" ${selVal === p.id ? 'selected' : ''}>연결: ${escHtml(p.name)} (${escHtml(p.type)})</option>`).join('')}
            <option value="__skip__" ${selVal === '__skip__' ? 'selected' : ''}>⏭️ 건너뛰기</option>
          </select>
        </div>
      `;
    }).join('');
    const missingHtml = (res.missingPools && res.missingPools.length > 0)
      ? `<div class="muted" style="font-size:0.8rem;">ℹ️ 입력에서 누락된 기존 풀(유지됨): ${res.missingPools.map(p => escHtml(p.name)).join(', ')}</div>`
      : '';
    return `
      <div class="snapshot-preview-box">
        <div class="row-between">
          <strong>🏦 멀티풀 일괄 처리 인식</strong>
          <span class="muted" style="font-size:0.82rem;">수정 ${setCnt}건 · 신규 ${addCnt}건 · 삭제 ${delCnt}건</span>
        </div>
        ${unresolvedHtml}
        ${missingHtml}
        <div class="row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-sm" onclick="submitQuickTx()">멀티풀 일괄 적용</button>
        </div>
      </div>
    `;
  }

  if (res.kind === 'snapshot') {
    const newPools = res.pools.filter(p => p.action === 'create').length;
    const updPools = res.pools.filter(p => p.action === 'update').length;
    const unresPools = res.pools.filter(p => p.resolved && p.resolved.status === 'unresolved');
    const newResCnt = res.reservations.filter(r => r.status === 'new').length;
    const conflictRes = res.reservations.filter(r => r.status === 'conflict');
    const dupResCnt = res.reservations.filter(r => r.status === 'duplicate').length;
    const newLogsCnt = res.logs.filter(l => !l.isDuplicate).length;
    const dupLogsCnt = res.logs.filter(l => l.isDuplicate).length;
    const newSchedCnt = res.schedules.filter(s => !s.isDuplicate).length;

    const poolMapHtml = unresPools.length === 0 ? '' : `
      <div class="snapshot-section-block">
        <div class="field-label" style="margin-bottom:4px;">미등록/모호 풀 연결 선택 (선택 시 별칭 자동 기억)</div>
        ${res.pools.map((p, idx) => {
          if (!p.resolved || p.resolved.status === 'matched') return '';
          const selVal = p.targetPoolId || '__new__';
          return `
            <div class="snapshot-diff-row is-warning">
              <span><strong>${escHtml(p.rawName)}(${escHtml(p.poolType)})</strong> · ${fmtWon(p.balance)}</span>
              <select class="input input-sm" style="width:auto;" onchange="setSnapshotPoolResolution(${idx}, this.value)">
                <option value="__new__" ${selVal === '__new__' ? 'selected' : ''}>➕ 신규 풀로 등록</option>
                ${(state.pools || []).map(ep => `<option value="${escHtml(ep.id)}" ${selVal === ep.id ? 'selected' : ''}>연결: ${escHtml(ep.name)} (${escHtml(ep.type)})</option>`).join('')}
                <option value="__skip__" ${selVal === '__skip__' ? 'selected' : ''}>⏭️ 건너뛰기</option>
              </select>
            </div>
          `;
        }).join('')}
      </div>
    `;

    const resDiffHtml = conflictRes.length === 0 ? '' : `
      <div class="snapshot-section-block">
        <div class="field-label" style="margin-bottom:4px;">예약 내역 부분 불일치 감지 (건별 선택)</div>
        ${res.reservations.map((r, idx) => {
          if (r.status !== 'conflict') return '';
          return `
            <div class="snapshot-diff-row is-warning">
              <div>
                <strong>${escHtml(r.date)} · ${escHtml(r.title)}</strong>
                <div class="muted" style="font-size:0.78rem;">변경점: ${r.diffs.map(d => escHtml(d)).join(' / ')}</div>
              </div>
              <div class="chip-row">
                <button type="button" class="btn btn-sm ${r.decision === 'update' ? '' : 'btn-outline'}" onclick="setSnapshotResDecision(${idx}, 'update')">업데이트</button>
                <button type="button" class="btn btn-sm ${r.decision === 'skip' ? 'btn-danger' : 'btn-outline'}" onclick="setSnapshotResDecision(${idx}, 'skip')">제외</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    const missingHtml = (res.missingPools && res.missingPools.length > 0)
      ? `<div class="muted" style="font-size:0.8rem;">ℹ️ 스냅샷에 누락된 기존 풀(삭제하지 않고 유지됨): <strong>${res.missingPools.map(p => escHtml(p.name)).join(', ')}</strong></div>`
      : '';

    return `
      <div class="snapshot-preview-box">
        <div class="row-between">
          <strong>📋 스냅샷 파싱 요약 (${res.periodStart ? `${res.periodStart} ~ ${res.periodEnd}` : res.refYmd})</strong>
          <button type="button" class="btn btn-sm" onclick="submitQuickTx()">스냅샷 일괄 적용</button>
        </div>
        <div style="font-size:0.83rem; line-height:1.55;">
          • <strong>멀티풀</strong>: 기존 갱신 ${updPools}건 / 신규·선택 ${unresPools.length}건 (누락 유지 ${res.missingPools.length}건)<br>
          • <strong>예약 내역</strong>: 신규 ${newResCnt}건 · 불일치 ${conflictRes.length}건 · 동일 중복 제외 ${dupResCnt}건<br>
          • <strong>거래내역</strong>: 신규 추가 ${newLogsCnt}건 (중복 ${dupLogsCnt}건 · 이체 ${res.ignoredTransferLogs}건 자동 제외)<br>
          • <strong>일정·메모</strong>: 신규 추가 ${newSchedCnt}건
        </div>
        ${poolMapHtml}
        ${resDiffHtml}
        ${missingHtml}
      </div>
    `;
  }
  return '';
}

function updateQuickPreview(preserveCache = false) {
  const val = quickInputText.trim();
  const containers = document.querySelectorAll('[data-quick-preview]');
  if (!val) {
    quickParsedCache = null;
    containers.forEach(c => { c.innerHTML = ''; });
    return;
  }
  if (!preserveCache || !quickParsedCache) {
    quickParsedCache = parseFlexibleQuickInput(val);
  }
  const html = buildQuickPreviewHtml(quickParsedCache);
  containers.forEach(c => { c.innerHTML = html; });
}

function applySingleQuickOp(cmd) {
  if (cmd.kind === 'correct') {
    setPoolBalanceExact(cmd.pool, cmd.amount);
    return `${cmd.pool.name} 잔액을 ${fmtWon(cmd.amount)}로 정정`;
  }
  if (cmd.kind === 'pool_add') {
    const newPool = {
      id: 'p_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
      name: cmd.name,
      type: cmd.poolType || 'sub',
      accountKind: defaultAccountKindByType(cmd.poolType || 'sub'),
      balance: Number(cmd.balance) || 0,
      creditLimit: 0,
      parentPoolId: '',
      aliases: [],
      includeInBudget: defaultIncludeInBudgetByType(cmd.poolType || 'sub')
    };
    state.pools.push(newPool);
    return `신규 풀 '${newPool.name}(${newPool.type})' 등록`;
  }
  if (cmd.kind === 'pool_delete') {
    state.pools = state.pools.filter(p => p.id !== cmd.pool.id);
    return `풀 '${cmd.pool.name}' 삭제`;
  }
  if (cmd.kind === 'transfer') {
    applyPoolBalanceDelta(cmd.fromPool, -cmd.amount);
    applyPoolBalanceDelta(cmd.toPool, cmd.amount);
    return `${cmd.fromPool.name} → ${cmd.toPool.name} ${fmtWon(cmd.amount)} 이체`;
  }
  return '';
}

function submitQuickTx() {
  if (!isAdmin()) { showToast('어드민 권한에서만 반영할 수 있습니다.'); return; }
  const raw = quickInputText.trim();
  if (!raw) {
    showToast('입력 내용을 작성해 주세요.');
    return;
  }
  const cmd = (quickParsedCache && (quickParsedCache.kind === 'snapshot' || quickParsedCache.kind === 'pool_batch'))
    ? quickParsedCache
    : parseFlexibleQuickInput(raw);

  if (cmd.error || cmd.kind === 'transfer_error' || cmd.kind === 'pool_error') {
    showToast(cmd.error || '입력 형식을 확인해 주세요.');
    return;
  }

  if (cmd.kind === 'pool_delete') {
    if (!confirm(`'${cmd.pool.name}' 풀을 정말 삭제하시겠습니까?`)) return;
    const msg = applySingleQuickOp(cmd);
    showToast(`${msg} 완료.`);
  } else if (cmd.kind === 'correct' || cmd.kind === 'pool_add' || cmd.kind === 'transfer') {
    const msg = applySingleQuickOp(cmd);
    showToast(`${msg} 완료.`);
  } else if (cmd.kind === 'pool_batch') {
    const dels = cmd.ops.filter(o => o.kind === 'pool_delete');
    if (dels.length > 0 && !confirm(`풀 삭제 ${dels.length}건(${dels.map(d => d.pool.name).join(', ')})을 포함하여 일괄 반영할까요?`)) {
      return;
    }
    let updCount = 0, addCount = 0, delCount = 0;
    cmd.ops.forEach(op => {
      if (op.kind === 'pool_snap_set') {
        const targetId = op.targetPoolId || (op.resolved && op.resolved.pool ? op.resolved.pool.id : '__new__');
        if (targetId === '__skip__') return;
        if (targetId === '__new__') {
          state.pools.push({
            id: 'p_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
            name: op.rawName,
            type: op.poolType || 'sub',
            accountKind: defaultAccountKindByType(op.poolType || 'sub'),
            balance: Number(op.balance) || 0,
            creditLimit: Number(op.creditLimit) || 0,
            parentPoolId: '',
            aliases: [],
            includeInBudget: defaultIncludeInBudgetByType(op.poolType || 'sub')
          });
          addCount += 1;
        } else {
          const targetPool = state.pools.find(p => p.id === targetId);
          if (targetPool) {
            targetPool.balance = Number(op.balance) || 0;
            if (op.hasLimit) targetPool.creditLimit = Number(op.creditLimit) || 0;
            if (targetPool.name !== op.rawName) {
              targetPool.aliases = Array.isArray(targetPool.aliases) ? targetPool.aliases : [];
              if (!targetPool.aliases.includes(op.rawName)) targetPool.aliases.push(op.rawName);
            }
            updCount += 1;
          }
        }
      } else {
        applySingleQuickOp(op);
        if (op.kind === 'pool_add') addCount += 1;
        else if (op.kind === 'pool_delete') delCount += 1;
        else updCount += 1;
      }
    });
    const missNote = (cmd.missingPools && cmd.missingPools.length > 0)
      ? ` (누락 풀 ${cmd.missingPools.length}건 유지: ${cmd.missingPools.map(p => p.name).join(', ')})`
      : '';
    showToast(`멀티풀 반영 완료 (수정 ${updCount} · 신규 ${addCount} · 삭제 ${delCount})${missNote}`);
  } else if (cmd.kind === 'snapshot') {
    if (cmd.periodStart && cmd.periodEnd) {
      state.periodStart = cmd.periodStart;
      state.periodEnd = cmd.periodEnd;
    }
    let poolUpd = 0, poolAdd = 0;
    const snapPoolNameMap = {};
    cmd.pools.forEach(pEntry => {
      const targetId = pEntry.targetPoolId || (pEntry.resolved && pEntry.resolved.pool ? pEntry.resolved.pool.id : '__new__');
      if (targetId === '__skip__') return;
      if (targetId === '__new__') {
        const newP = {
          id: 'p_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
          name: pEntry.rawName,
          type: pEntry.poolType || 'sub',
          accountKind: defaultAccountKindByType(pEntry.poolType || 'sub'),
          balance: Number(pEntry.balance) || 0,
          creditLimit: Number(pEntry.creditLimit) || 0,
          parentPoolId: '',
          aliases: [],
          includeInBudget: defaultIncludeInBudgetByType(pEntry.poolType || 'sub')
        };
        state.pools.push(newP);
        snapPoolNameMap[pEntry.rawName] = newP.name;
        poolAdd += 1;
      } else {
        const target = state.pools.find(ep => ep.id === targetId);
        if (target) {
          // 스냅샷에 명시된 잔액을 그대로 반영 (이중 동기화 덮어쓰기 방지)
          target.balance = Number(pEntry.balance) || 0;
          if (pEntry.hasLimit) target.creditLimit = Number(pEntry.creditLimit) || 0;
          if (target.name !== pEntry.rawName) {
            target.aliases = Array.isArray(target.aliases) ? target.aliases : [];
            if (!target.aliases.includes(pEntry.rawName)) target.aliases.push(pEntry.rawName);
          }
          snapPoolNameMap[pEntry.rawName] = target.name;
          poolUpd += 1;
        }
      }
    });

    let resAdd = 0, resUpd = 0;
    cmd.reservations.forEach((r, idx) => {
      const mappedPoolName = snapPoolNameMap[r.rawPool] || r.poolName;
      if (r.status === 'new') {
        state.reservations.unshift({
          id: `r_snap_${Date.now()}_${idx}`,
          date: r.date,
          type: r.type,
          poolName: mappedPoolName,
          amount: r.amount,
          title: r.title,
          includeInReserve: r.includeInReserve,
          executed: false
        });
        resAdd += 1;
      } else if (r.status === 'conflict' && r.decision === 'update' && r.existingId) {
        const ex = state.reservations.find(er => er.id === r.existingId);
        if (ex) {
          ex.poolName = mappedPoolName;
          ex.amount = r.amount;
          ex.includeInReserve = r.includeInReserve;
          resUpd += 1;
        }
      }
    });

    // 스냅샷 거래내역은 중복 제외 후 로그만 추가 (멀티풀 잔액이 이미 반영되므로 이중 차감 방지)
    let logAdd = 0;
    const newLogs = cmd.logs.filter(l => !l.isDuplicate);
    for (let i = newLogs.length - 1; i >= 0; i--) {
      const l = newLogs[i];
      const mappedMethod = snapPoolNameMap[l.rawPool] || l.method;
      state.logs.unshift({
        id: `l_snap_${Date.now()}_${i}`,
        date: l.date,
        time: l.time || getCurrentTimeSec(),
        type: l.type,
        method: mappedMethod,
        amount: l.amount,
        desc: l.desc,
        isHomecook: false
      });
      logAdd += 1;
    }

    let schedAdd = 0;
    cmd.schedules.filter(s => !s.isDuplicate).forEach((s, idx) => {
      state.schedules.unshift({
        id: `s_snap_${Date.now()}_${idx}`,
        date: s.date,
        tag: s.tag,
        text: s.text,
        done: false
      });
      schedAdd += 1;
    });

    const missMsg = cmd.missingPools.length > 0
      ? ` · 누락 풀 ${cmd.missingPools.length}건 유지(${cmd.missingPools.map(p => p.name).join(', ')})`
      : '';
    showToast(`스냅샷 반영: 풀 ${poolUpd + poolAdd}건 · 예약 +${resAdd}/수정${resUpd} · 거래 +${logAdd}건 · 메모 +${schedAdd}건${missMsg}`);
  } else if (cmd.kind === 'batch_mixed') {
    let txCnt = 0, opCnt = 0;
    cmd.items.forEach((it, idx) => {
      if (it.kind === 'tx') {
        const pool = state.pools.find(p => p.name === it.poolName);
        if (pool) applyPoolBalanceDelta(pool, it.type === '수입' ? it.amount : -it.amount);
        state.logs.unshift({
          id: `l_mix_${Date.now()}_${idx}`,
          date: it.date || TODAY,
          time: it.time || getCurrentTimeSec(),
          type: it.type,
          method: it.poolName,
          amount: it.amount,
          desc: it.isGrocery && !/\(/.test(it.desc) ? `${it.desc} (식생활-장보기)` : it.desc,
          isHomecook: false
        });
        txCnt += 1;
      } else {
        applySingleQuickOp(it);
        opCnt += 1;
      }
    });
    showToast(`복합 입력 반영 완료 (거래 ${txCnt}건 · 이체/풀 ${opCnt}건).`);
  } else if (cmd.kind === 'batch_tx') {
    const fallbackTimeSec = getCurrentTimeSec();
    const baseTs = Date.now();
    const allCandidates = cmd.txs.map((t, i) => ({
      id: `l_${baseTs}_${i}`,
      date: t.date || TODAY,
      time: t.time || fallbackTimeSec,
      type: t.type,
      method: t.poolName,
      amount: t.amount,
      desc: t.isGrocery && !/\(/.test(t.desc) ? `${t.desc} (식생활-장보기)` : t.desc,
      isHomecook: false
    }));
    const futureBatch = allCandidates.filter(c => isFutureLogDate(c.date, c.time));
    const candidates = allCandidates.filter(c => !isFutureLogDate(c.date, c.time));
    let movedResCount = 0;
    if (futureBatch.length > 0) {
      if (confirm(`총 ${allCandidates.length}건 중 ${futureBatch.length}건이 미래 시점(현재 시각 ${getCurrentTimestampMin()} 이후)입니다.\n미래 시점 거래내역은 등록할 수 없으므로 [예약내역]으로 전환하여 등록할까요?\n(취소 시 미래 시점 항목은 제외됩니다)`)) {
        for (let i = futureBatch.length - 1; i >= 0; i--) {
          state.reservations.unshift(convertLogToReservationItem(futureBatch[i], i));
        }
        movedResCount = futureBatch.length;
      } else if (candidates.length === 0) {
        showToast('미래 시점 거래내역 등록을 취소했습니다.');
        return;
      }
    }

    const seenKeys = new Set((state.logs || []).map(getLogDuplicateKey));
    const uniqueCandidates = [];
    let dupCount = 0;
    candidates.forEach(c => {
      const k = getLogDuplicateKey(c);
      if (k && seenKeys.has(k)) dupCount += 1;
      else {
        if (k) seenKeys.add(k);
        uniqueCandidates.push(c);
      }
    });
    let toInsert = uniqueCandidates;
    if (dupCount > 0) {
      if (uniqueCandidates.length === 0) {
        if (!confirm(`입력한 ${candidates.length}건 모두 이미 동일한 거래내역이 존재합니다.\n그래도 중복 등록하시겠습니까?`)) {
          showToast('중복 거래내역 등록을 취소했습니다.');
          return;
        }
        toInsert = candidates;
      } else if (!confirm(`총 ${candidates.length}건 중 ${dupCount}건의 중복 거래내역이 감지되었습니다.\n중복을 제외한 ${uniqueCandidates.length}건만 등록하시겠습니까?`)) {
        showToast('일괄 거래 등록을 취소했습니다.');
        return;
      }
    }
    for (let i = toInsert.length - 1; i >= 0; i--) {
      const item = toInsert[i];
      const pool = state.pools.find(p => p.name === item.method);
      if (pool) applyPoolBalanceDelta(pool, item.type === '수입' ? item.amount : -item.amount);
      state.logs.unshift(item);
    }
    showToast(`일괄 거래 ${toInsert.length}건 반영${movedResCount > 0 ? `, 미래 시점 ${movedResCount}건 예약내역 전환` : ''} 완료.${dupCount > 0 && toInsert.length === uniqueCandidates.length ? ` (중복 ${dupCount}건 제외)` : ''}`);
  } else {
    const newLog = {
      id: 'l_' + Date.now(),
      date: cmd.date || TODAY,
      time: cmd.time || getCurrentTimeSec(),
      type: cmd.type,
      method: cmd.poolName,
      amount: cmd.amount,
      desc: cmd.isGrocery && !/\(/.test(cmd.desc) ? `${cmd.desc} (식생활-장보기)` : cmd.desc,
      isHomecook: false
    };
    if (isFutureLogDate(newLog.date, newLog.time)) {
      if (confirm(`미래 시점(${newLog.date})의 거래내역은 직접 등록할 수 없습니다.\n대신 [예약내역]으로 등록하시겠습니까?`)) {
        state.reservations.unshift(convertLogToReservationItem(newLog, 0));
        if (typeof syncCrdReservations === 'function') syncCrdReservations();
        clearQuickInput();
        persistState();
        renderAll();
        showToast(`미래 시점(${newLog.date}) 항목을 [예약내역]으로 등록했습니다.`);
      } else {
        showToast('미래 시점 거래내역 등록을 취소했습니다.');
      }
      return;
    }
    const dupLog = findDuplicateLog(newLog, state.logs);
    if (dupLog) {
      if (!confirm(`이미 동일한 거래내역이 존재합니다.\n(${dupLog.date} ${dupLog.time || ''} · ${dupLog.type} · ${dupLog.method} · ${fmtWon(dupLog.amount)} · ${dupLog.desc})\n\n그래도 중복 등록하시겠습니까?`)) {
        showToast('중복 거래내역 등록을 취소했습니다.');
        return;
      }
    }
    const pool = state.pools.find(p => p.name === cmd.poolName);
    if (pool) applyPoolBalanceDelta(pool, cmd.type === '수입' ? cmd.amount : -cmd.amount);
    state.logs.unshift(newLog);
    if (cmd.isGrocery) {
      quickDrawer = {
        txDesc: cmd.desc,
        txAmount: cmd.amount,
        stockedDate: TODAY,
        bulkText: `대패 삼겹살 600g 냉동 12900원\n유기농 우유 900ml 냉장 3800원\n깐 양파 1망 실온 2900원`,
        singleName: '',
        singleQtyNum: 1,
        singleQtyUnit: '개',
        singleStorage: '냉장',
        singleCategory: '신선',
        singlePrice: 0,
        singleExpiry: addDays(TODAY, 7)
      };
      showToast('장보기 거래를 반영하고 구입 품목 입력 드로어를 열었습니다.');
    } else {
      showToast(`${cmd.type} ${fmtWon(cmd.amount)} (${cmd.desc}) 반영 완료.`);
    }
  }
  if (typeof syncCrdReservations === 'function') syncCrdReservations();
  clearQuickInput();
  persistState();
  renderAll();
}

function updateDrawerPreview() {
  if (!quickDrawer) return;
  const ta = document.querySelector('[data-ref="drawerBulkTextarea"]');
  if (ta) quickDrawer.bulkText = ta.value;
  const parsed = parseBulkGroceryText(quickDrawer.bulkText, quickDrawer.stockedDate, '', { excludeEquipment: true });
  const pv = document.querySelector('[data-ref="drawerBulkPreview"]');
  if (pv) {
    pv.textContent = parsed.length > 0
      ? `인식된 품목 ${parsed.length}건: ` + parsed.map(x => `${x.name}(${x.qtyNum}${x.qtyUnit}·${x.storage}·${x.category})`).join(', ')
      : '인식된 품목이 없습니다. 한 줄에 하나씩 입력해 주세요.';
  }
}

function saveDrawerBulkItems() {
  if (!quickDrawer) return;
  const parsed = parseBulkGroceryText(quickDrawer.bulkText, quickDrawer.stockedDate, '', { excludeEquipment: true });
  if (parsed.length === 0) { showToast('등록할 품목이 없습니다.'); return; }
  state.groceries.unshift(...parsed);
  quickDrawer = null;
  persistState();
  renderAll();
  showToast(`장보기 드로어에서 ${parsed.length}건의 품목을 저장했습니다.`);
}

function saveDrawerSingleItem() {
  if (!quickDrawer) return;
  const nm = (quickDrawer.singleName || '').trim();
  if (!nm) { showToast('개별 품목명을 입력해 주세요.'); return; }
  const sDate = quickDrawer.stockedDate || TODAY;
  const nonFood = isNonFoodCategory(quickDrawer.singleCategory);
  state.groceries.unshift({
    id: 'g_' + Date.now(),
    name: nm,
    qtyNum: Number(quickDrawer.singleQtyNum) || 1,
    qtyUnit: quickDrawer.singleQtyUnit || '개',
    initialQtyNum: Number(quickDrawer.singleQtyNum) || 1,
    storage: quickDrawer.singleStorage || '냉장',
    status: sDate > TODAY ? '배송중' : '입고중',
    category: quickDrawer.singleCategory || '신선',
    stockedDate: sDate,
    expiryDate: nonFood ? '' : (quickDrawer.singleExpiry || defaultExpiryByStorage(quickDrawer.singleStorage, sDate)),
    price: Number(quickDrawer.singlePrice) || 0,
    buyCount: 1,
    isFoodCostTarget: !nonFood,
    updatedAt: getCurrentTimestampSec()
  });
  quickDrawer.singleName = '';
  persistState();
  renderAll();
  showToast(`'${nm}' 품목을 추가했습니다.`);
}

function closeQuickDrawer() {
  quickDrawer = null;
  renderAll();
}


function getCollectionByType(type) {
  if (type === 'logs') return state.logs;
  if (type === 'reservations') return state.reservations;
  if (type === 'recurring') return state.recurring;
  if (type === 'pools') return state.pools;
  if (type === 'groceries') return state.groceries;
  return state.schedules;
}

function buildDataExportText(type, fmt) {
  const target = type === 'all' ? state : getCollectionByType(type);
  if (fmt === 'json') {
    return JSON.stringify(target, null, 2);
  }
  if (type === 'all') {
    return `[통합관리센터 전체 텍스트 스냅샷 · 현재 시각 ${getCurrentTimestampMin()} · 최종 업데이트 ${formatTimestampToMin(state.lastUpdated)}]\n` +
      `예산잔액: ${fmtWon(computeBudgetSummary().budgetBalance)}\n` +
      `거래내역(${state.logs.length}건):\n` + state.logs.map(l => `- ${l.date} ${l.time || ''} | ${l.type} | ${l.method} | ${fmtWon(l.amount)} | ${l.desc}`).join('\n') + `\n\n` +
      `예약내역(${state.reservations.length}건):\n` + state.reservations.map(r => `- ${r.date} | ${r.type} | ${r.poolName} | ${fmtWon(r.amount)} | ${r.title}`).join('\n') + `\n\n` +
      `식자재재고(${state.groceries.length}건):\n` + state.groceries.map(g => `- [${g.status}/${g.storage}] ${g.name} ${g.qtyNum}${g.qtyUnit} (${g.category})`).join('\n');
  }
  if (type === 'logs') {
    return target.map(l => `${l.date} ${l.time || ''} | ${l.type} | ${l.method} | ${l.amount}원 | ${l.desc}`).join('\n');
  }
  if (type === 'reservations') {
    return target.map(r => `${r.date} | ${r.type} | ${r.poolName} | ${r.amount}원 | ${r.title} [${r.includeInReserve ? '예약금 포함' : '제외'}]`).join('\n');
  }
  if (type === 'recurring') {
    return target.map(r => `${r.cycle} | ${r.type} | ${r.poolName} | ${r.amount}원 | ${r.title}`).join('\n');
  }
  if (type === 'pools') {
    return target.map(p => `${p.name}(${p.type}/${p.accountKind || ''}) | 잔액 ${p.balance}원`).join('\n');
  }
  if (type === 'groceries') {
    return target.map(g => `[${g.status}] ${g.name} ${g.qtyNum}${g.qtyUnit} | ${g.storage} | ${g.category} | 입고:${g.stockedDate} | 기한:${g.expiryDate || '없음'} | ${g.price}원`).join('\n');
  }
  return target.map(s => `[${s.tag}] ${s.date || '상시'} | ${s.text}`).join('\n');
}

function exportDataFormat(type, fmt, skipDownload) {
  const labelMap = { all: '전체 백업', logs: '거래내역', reservations: '예약 내역', recurring: '반복예약·고정비', pools: '멀티풀', groceries: '식자재 재고', schedules: '일정·메모' };
  const text = buildDataExportText(type, fmt);
  dataExportPreview = { type, fmt, title: `${labelMap[type] || '데이터'} (${fmt.toUpperCase()}) 내보내기`, text, visible: true };
  renderAll();
  if (!skipDownload && window.notebookAppApi && typeof window.notebookAppApi.triggerFileDownload === 'function') {
    window.notebookAppApi.triggerFileDownload({
      content: text,
      contentType: 'text/plain',
      encoding: 'UTF-8',
      filename: `export_${type}_${TODAY}.${fmt === 'json' ? 'json' : 'txt'}`
    });
  }
}

function openDataExportModal(type, fmt) {
  dataRestoreModal.visible = false;
  exportDataFormat(type || 'all', fmt || 'json', true);
}

function downloadCurrentExport() {
  if (!dataExportPreview || !dataExportPreview.text) return;
  const type = dataExportPreview.type || 'all';
  const fmt = dataExportPreview.fmt || 'json';
  if (window.notebookAppApi && typeof window.notebookAppApi.triggerFileDownload === 'function') {
    window.notebookAppApi.triggerFileDownload({
      content: dataExportPreview.text,
      contentType: 'text/plain',
      encoding: 'UTF-8',
      filename: `export_${type}_${TODAY}.${fmt === 'json' ? 'json' : 'txt'}`
    });
  } else {
    copyTextSafe(dataExportPreview.text, '내보내기 데이터');
  }
}

function openDataRestoreModal(fmt) {
  dataExportPreview.visible = false;
  dataRestoreModal = { visible: true, fmt: fmt || 'json', text: dataRestoreModal.text || '' };
  renderAll();
}

function executeDataRestore() {
  const ta = document.querySelector('[data-ref="dataRestoreTa"]');
  const raw = ta ? ta.value : dataRestoreModal.text;
  if (!raw || !raw.trim()) {
    showToast(`복구할 ${dataRestoreModal.fmt === 'txt' ? '텍스트' : 'JSON'} 데이터를 붙여 넣어 주세요.`);
    return;
  }
  if (dataRestoreModal.fmt === 'txt') {
    const { logTxs, resItems } = parseDataRestoreText(raw);
    if (!logTxs.length && !resItems.length) {
      showToast('인식된 파이프(|) 형식의 거래내역 또는 예약내역이 없습니다. (예: 2026-12-17 19:23 | 수입 | 입출금 | 4원 | 내역)');
      return;
    }
    const baseTs = Date.now();
    const allLogCandidates = logTxs.map((t, i) => ({
      id: `l_rst_${baseTs}_${i}`,
      date: t.date || TODAY,
      time: t.time || '12:00',
      type: t.type,
      method: t.poolName,
      amount: t.amount,
      desc: t.desc,
      isHomecook: false
    }));
    const futureLogCandidates = allLogCandidates.filter(c => isFutureLogDate(c.date, c.time));
    const candidates = allLogCandidates.filter(c => !isFutureLogDate(c.date, c.time));

    const extraResFromFuture = [];
    if (futureLogCandidates.length > 0) {
      if (confirm(`거래내역 섹션 중 미래 시점(현재 시각 ${getCurrentTimestampMin()} 이후) 항목 ${futureLogCandidates.length}건이 감지되었습니다.\n거래내역 대신 [예약내역]으로 전환하여 복구할까요?\n(취소 시 미래 시점 항목은 제외됩니다)`)) {
        futureLogCandidates.forEach((c, idx) => {
          extraResFromFuture.push(convertLogToReservationItem(c, idx));
        });
      }
    }

    let toRestoreLogs = [];
    let dupLogCount = 0;
    let uniqueLogsLen = 0;
    if (candidates.length > 0) {
      const seenKeys = new Set((state.logs || []).map(getLogDuplicateKey));
      const uniqueItems = [];
      candidates.forEach(c => {
        const k = getLogDuplicateKey(c);
        if (k && seenKeys.has(k)) {
          dupLogCount += 1;
        } else {
          if (k) seenKeys.add(k);
          uniqueItems.push(c);
        }
      });
      uniqueLogsLen = uniqueItems.length;
      toRestoreLogs = uniqueItems;
      if (dupLogCount > 0) {
        if (uniqueItems.length === 0) {
          if (confirm(`복구할 거래내역 ${candidates.length}건 모두 이미 등록된 중복 내역입니다.\n그래도 중복 복구하시겠습니까?`)) {
            toRestoreLogs = candidates;
          } else {
            toRestoreLogs = [];
          }
        } else {
          if (!confirm(`복구할 거래내역 ${candidates.length}건 중 ${dupLogCount}건의 중복 내역이 감지되었습니다.\n중복을 제외한 ${uniqueItems.length}건만 복구하시겠습니까?`)) {
            toRestoreLogs = [];
          }
        }
      }
    }

    const allResCandidates = [...resItems, ...extraResFromFuture];
    let toRestoreRes = [];
    let dupResCount = 0;
    if (allResCandidates.length > 0) {
      const seenResKeys = new Set((state.reservations || []).map(getReservationDuplicateKey));
      allResCandidates.forEach(r => {
        const rk = getReservationDuplicateKey(r);
        if (rk && seenResKeys.has(rk)) {
          dupResCount += 1;
        } else {
          if (rk) seenResKeys.add(rk);
          toRestoreRes.push(r);
        }
      });
    }

    for (let i = toRestoreLogs.length - 1; i >= 0; i--) {
      state.logs.unshift(toRestoreLogs[i]);
    }
    for (let i = toRestoreRes.length - 1; i >= 0; i--) {
      state.reservations.unshift(toRestoreRes[i]);
    }
    if (typeof syncCrdReservations === 'function') syncCrdReservations();
    dataRestoreModal.text = '';
    dataRestoreModal.visible = false;
    persistState();
    renderAll();

    const parts = [];
    if (toRestoreLogs.length > 0) parts.push(`거래내역 ${toRestoreLogs.length}건${dupLogCount > 0 && toRestoreLogs.length === uniqueLogsLen ? ` (중복 ${dupLogCount}건 제외)` : ''}`);
    if (toRestoreRes.length > 0) parts.push(`예약내역 ${toRestoreRes.length}건${dupResCount > 0 ? ` (중복 ${dupResCount}건 제외)` : ''}`);
    if (parts.length > 0) {
      showToast(`텍스트 백업에서 ${parts.join(', ')}을(를) 복구했습니다.`);
    } else {
      showToast('복구할 신규 내역이 없거나 취소되었습니다.');
    }
    return;
  }
  try {
    const parsed = JSON.parse(raw);
    const nextState = normalizeState(parsed);
    const dupRes = analyzeDuplicateLogs(nextState.logs);
    if (dupRes.duplicateCount > 0) {
      if (confirm(`복구할 JSON 데이터의 거래내역 중 ${dupRes.duplicateCount}건의 중복 내역이 발견되었습니다.\n중복 내역을 자동 정리하고 복구할까요?`)) {
        nextState.logs = deduplicateLogsArray(nextState.logs).uniqueLogs;
      }
    }
    state = nextState;
    if (typeof syncCrdReservations === 'function') syncCrdReservations();
    dataRestoreModal.text = '';
    dataRestoreModal.visible = false;
    persistState();
    renderAll();
    showToast('신규 필드를 포함하여 전체 데이터를 안전하게 복구했습니다.');
  } catch (e) {
    showToast('JSON 복구 실패: ' + e.message);
  }
}

function toggleDataBulk(type, id) {
  const set = dataBulkSelected[type];
  if (!set) return;
  if (set.has(id)) set.delete(id);
  else set.add(id);
  renderAll();
}

function bulkDeleteData(type) {
  const set = dataBulkSelected[type];
  if (!set || set.size === 0) { showToast('삭제할 항목을 선택해 주세요.'); return; }
  if (type === 'reservations') {
    const hasActiveCrd = state.reservations.some(r => set.has(r.id) && r.crdLinkRole === 'accum' && !r.executed);
    if (hasActiveCrd && !confirm('선택 항목에 사용기간이 마감되지 않은 신용카드 대금결제 누계 연동 예약건이 포함되어 있습니다.\n삭제해도 거래내역 기반 자동 연동으로 다시 등록될 수 있습니다. 계속 삭제하시겠습니까?')) {
      return;
    }
  }
  const cnt = set.size;
  const keep = x => !set.has(x.id);
  if (type === 'logs') state.logs = state.logs.filter(keep);
  if (type === 'reservations') state.reservations = state.reservations.filter(keep);
  if (type === 'recurring') state.recurring = state.recurring.filter(keep);
  if (type === 'pools') state.pools = state.pools.filter(keep);
  if (type === 'groceries') state.groceries = state.groceries.filter(keep);
  if (type === 'schedules') state.schedules = state.schedules.filter(keep);
  if (typeof syncCrdReservations === 'function') syncCrdReservations();
  set.clear();
  persistState();
  renderAll();
  showToast(`${cnt}건을 일괄 삭제했습니다.`);
}

function toggleDataSelectAll(type, e) {
  if (e) e.stopPropagation();
  const arr = getCollectionByType(type);
  const matchedIds = filterDataCollection(type, arr, dataSearch[type] || '').map(x => x.id);
  const set = dataBulkSelected[type];
  const allSelected = matchedIds.length > 0 && matchedIds.every(id => set.has(id));
  if (allSelected) {
    set.clear();
    dataSelectMode[type] = false;
  } else {
    dataSelectMode[type] = true;
    matchedIds.forEach(id => set.add(id));
  }
  renderAll();
}

function clearDataSelection(type, e) {
  if (e) e.stopPropagation();
  const set = dataBulkSelected[type];
  if (set) set.clear();
  dataSelectMode[type] = false;
  if (type === 'logs') logsSelectedExportPreview.visible = false;
  renderAll();
}

function triggerTextFileDownload(filename, text) {
  if (window.notebookAppApi && typeof window.notebookAppApi.triggerFileDownload === 'function') {
    window.notebookAppApi.triggerFileDownload({
      content: text,
      contentType: 'text/plain',
      encoding: 'UTF-8',
      filename
    });
    return true;
  }
  try {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch (err) {
    return false;
  }
}

function exportSelectedLogsText(e) {
  if (e) e.stopPropagation();
  const set = dataBulkSelected.logs;
  const selLogs = (state.logs || []).filter(l => set.has(l.id));
  if (selLogs.length === 0) {
    showToast('텍스트 로그로 내보낼 거래내역을 먼저 선택해 주세요.');
    return;
  }
  const text = buildSelectedLogsExportText(selLogs);
  logsSelectedExportPreview = { visible: true, count: selLogs.length, text };
  renderAll();
  showToast(`선택한 거래내역 ${selLogs.length}건의 텍스트 로그를 생성했습니다.`);
}

function downloadLogsSelectedExport() {
  if (!logsSelectedExportPreview || !logsSelectedExportPreview.text) return;
  const ok = triggerTextFileDownload(`logs_selected_${TODAY}.txt`, logsSelectedExportPreview.text);
  if (!ok) {
    copyTextSafe(logsSelectedExportPreview.text, '선택 거래내역 텍스트 로그');
  }
}

function openBulkEditData(type, e) {
  if (e) e.stopPropagation();
  const poolNames = state.pools.map(p => p.name);
  const defVal = type === 'groceries' ? '냉장'
    : type === 'reservations' ? '포함'
    : type === 'schedules' ? '할일'
    : type === 'pools' ? 'budget'
    : (poolNames[0] || '');
  dataBulkEditPanel = { type, val: defVal };
  renderAll();
}

function cycleBulkEditVal(type, e) {
  if (e) e.stopPropagation();
  if (!dataBulkEditPanel || dataBulkEditPanel.type !== type) return;
  const poolNames = state.pools.map(p => p.name);
  if (type === 'groceries') dataBulkEditPanel.val = cycleArrayValue(['냉장', '냉동', '냉장해동', '실온'], dataBulkEditPanel.val);
  else if (type === 'reservations') dataBulkEditPanel.val = dataBulkEditPanel.val === '포함' ? '제외' : '포함';
  else if (type === 'schedules') dataBulkEditPanel.val = cycleArrayValue(['일정', '할일', '메모'], dataBulkEditPanel.val);
  else if (type === 'pools') dataBulkEditPanel.val = cycleArrayValue(POOL_KINDS, dataBulkEditPanel.val);
  else if (type === 'logs' || type === 'recurring') dataBulkEditPanel.val = cycleArrayValue(poolNames, dataBulkEditPanel.val);
  renderAll();
}

function applyBulkEditData(type, e) {
  if (e) e.stopPropagation();
  const set = dataBulkSelected[type];
  if (!set || set.size === 0 || !dataBulkEditPanel) return;
  const v = dataBulkEditPanel.val;
  getCollectionByType(type).forEach(item => {
    if (!set.has(item.id)) return;
    if (type === 'logs') item.method = v;
    else if (type === 'reservations') item.includeInReserve = v === '포함';
    else if (type === 'recurring') item.poolName = v;
    else if (type === 'pools') item.accountKind = v;
    else if (type === 'groceries') item.storage = v;
    else if (type === 'schedules') item.tag = v;
  });
  dataBulkEditPanel = null;
  set.clear();
  dataSelectMode[type] = false;
  persistState();
  renderAll();
  showToast('선택 항목을 일괄 수정했습니다.');
}

function makeDefaultDataDraft(type) {
  const firstPool = (state.pools[0] && state.pools[0].name) || '우리은행 생활비통장';
  const firstOvd = state.pools.find(p => p.type === 'ovd')?.id || '';
  if (type === 'logs') return { date: TODAY, time: getCurrentTimeSec(), type: '지출', method: firstPool, amount: 0, desc: '' };
  if (type === 'reservations') return { date: '12/22', type: '지출', poolName: firstPool, amount: 0, title: '', includeInReserve: true, executed: false };
  if (type === 'recurring') return { cycle: '매월 15일', type: '지출', poolName: firstPool, amount: 0, title: '', category: '', baseDate: TODAY, time: '12:00', bizDayRule: 'none', active: true };
  if (type === 'pools') return { name: '', type: 'vir', accountKind: 'budget', balance: 0, creditLimit: 0, parentPoolId: firstOvd, includeInBudget: false };
  if (type === 'groceries') return { name: '', qtyNum: 1, qtyUnit: '개', storage: '냉장', status: '입고중', category: '신선', stockedDate: TODAY, expiryDate: defaultExpiryByStorage('냉장', TODAY), price: 0 };
  if (type === 'schedules') return { date: TODAY, tag: '할일', text: '', done: false };
  return {};
}

function openDataNewForm(type, e) {
  if (e) e.stopPropagation();
  if (!isAdmin()) return;
  cancelAllInlineEdits(true);
  dataNewForm = type === 'logs'
    ? { type, mode: 'chip', pasteText: '', balanceReflect: false }
    : { type };
  dataDraft = makeDefaultDataDraft(type);
  renderAll();
}

function setDataLogNewMode(mode, e) {
  if (e) e.stopPropagation();
  if (!dataNewForm || dataNewForm.type !== 'logs') return;
  dataNewForm.mode = mode;
  renderAll();
}

function parseLogPastePreview(mode, raw) {
  const txt = (raw || '').trim();
  if (!txt) return { count: 0, msg: '' };
  const existingKeys = new Set((state.logs || []).map(getLogDuplicateKey));
  if (mode === 'json') {
    try {
      const parsed = JSON.parse(txt);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      const valid = arr.filter(x => x && typeof x === 'object');
      if (!valid.length) return { count: 0, msg: '유효한 거래내역 객체가 없습니다.' };
      const dupCnt = valid.filter(item => existingKeys.has(getLogDuplicateKey({
        date: item.date || TODAY,
        time: item.time || '12:00',
        type: item.type === '수입' ? '수입' : '지출',
        method: item.method || item.poolName || '',
        amount: Math.abs(Number(item.amount) || 0),
        desc: item.desc || item.title || ''
      }))).length;
      return { count: valid.length, msg: `JSON 거래내역 ${valid.length}건 인식됨${dupCnt > 0 ? ` (중복 ${dupCnt}건 감지)` : ''}` };
    } catch (err) {
      return { count: 0, msg: 'JSON 형식 오류: ' + err.message };
    }
  }
  const cmd = parseFlexibleQuickInput(txt);
  if (cmd.error) return { count: 0, msg: cmd.error };
  if (cmd.kind === 'batch_tx') {
    const dupCnt = cmd.txs.filter(t => existingKeys.has(getLogDuplicateKey({
      date: t.date || TODAY, time: t.time || '12:00', type: t.type, method: t.poolName, amount: t.amount, desc: t.desc
    }))).length;
    return { count: cmd.txs.length, msg: `텍스트 거래내역 ${cmd.txs.length}건 인식됨${dupCnt > 0 ? ` (중복 ${dupCnt}건 감지)` : ''}` };
  }
  if (cmd.kind === 'tx') {
    const isDup = existingKeys.has(getLogDuplicateKey({
      date: cmd.date || TODAY, time: cmd.time || '', type: cmd.type, method: cmd.poolName, amount: cmd.amount, desc: cmd.desc
    }));
    return { count: 1, msg: `1건 인식됨: ${cmd.date || TODAY} · [${cmd.poolName}] ${cmd.type} ${fmtWon(cmd.amount)} · ${cmd.desc}${isDup ? ' [중복 감지]' : ''}` };
  }
  return { count: 0, msg: '거래내역(수입/지출) 형식만 붙여넣을 수 있습니다.' };
}

function updateDataLogPastePreview() {
  if (!dataNewForm || dataNewForm.type !== 'logs') return;
  const ta = document.querySelector('[data-ref="dataLogPasteTa"]');
  const prev = document.querySelector('[data-ref="dataLogPastePreview"]');
  if (!ta || !prev) return;
  dataNewForm.pasteText = ta.value;
  const info = parseLogPastePreview(dataNewForm.mode, ta.value);
  if (!ta.value.trim()) {
    prev.style.display = 'none';
    return;
  }
  prev.style.display = 'block';
  prev.textContent = info.msg;
}

function submitDataLogPaste(mode, e) {
  if (e) e.stopPropagation();
  if (!dataNewForm || dataNewForm.type !== 'logs') return;
  const ta = document.querySelector('[data-ref="dataLogPasteTa"]');
  const raw = (ta ? ta.value : dataNewForm.pasteText || '').trim();
  if (!raw) {
    showToast('붙여넣을 거래내역을 입력해 주세요.');
    return;
  }
  const reflectBalance = Boolean(dataNewForm.balanceReflect);
  const firstPool = (state.pools[0] && state.pools[0].name) || '우리은행 생활비통장';
  const baseTs = Date.now();
  let added = [];

  if (mode === 'json') {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      showToast('JSON 파싱 실패: ' + err.message);
      return;
    }
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    const valid = arr.filter(x => x && typeof x === 'object');
    if (!valid.length) {
      showToast('추가할 유효한 거래내역 JSON이 없습니다.');
      return;
    }
    const existingIds = new Set(state.logs.map(l => l.id));
    valid.forEach((item, idx) => {
      const candidateId = item.id && !existingIds.has(item.id) ? String(item.id) : `logs_${baseTs}_${idx}`;
      existingIds.add(candidateId);
      const txType = item.type === '수입' ? '수입' : '지출';
      const method = String(item.method || item.poolName || firstPool).trim() || firstPool;
      const amount = Math.abs(Number(item.amount) || 0);
      const desc = String(item.desc || item.title || '').trim() || '내역';
      added.push({
        id: candidateId,
        date: item.date || TODAY,
        time: item.time || '12:00',
        type: txType,
        method,
        amount,
        desc,
        isHomecook: Boolean(item.isHomecook),
        ...(item.isCardSettlement ? { isCardSettlement: true } : {}),
        ...(item.excludeFromSpending ? { excludeFromSpending: true } : {})
      });
    });
  } else {
    const cmd = parseFlexibleQuickInput(raw);
    if (cmd.error) {
      showToast(cmd.error);
      return;
    }
    const list = cmd.kind === 'batch_tx' ? cmd.txs : (cmd.kind === 'tx' ? [cmd] : []);
    if (!list.length) {
      showToast('거래내역으로 인식된 항목이 없습니다.');
      return;
    }
    const fallbackTimeSec = getCurrentTimeSec();
    list.forEach((t, idx) => {
      added.push({
        id: `logs_${baseTs}_${idx}`,
        date: t.date || TODAY,
        time: t.time || fallbackTimeSec,
        type: t.type === '수입' ? '수입' : '지출',
        method: t.poolName || firstPool,
        amount: Math.abs(Number(t.amount) || 0),
        desc: t.isGrocery && !/\(/.test(t.desc) ? `${t.desc} (식생활-장보기)` : (t.desc || '내역'),
        isHomecook: false
      });
    });
  }

  const seenKeys = new Set((state.logs || []).map(getLogDuplicateKey));
  const uniqueAdded = [];
  let dupCount = 0;
  added.forEach(item => {
    const k = getLogDuplicateKey(item);
    if (k && seenKeys.has(k)) {
      dupCount += 1;
    } else {
      if (k) seenKeys.add(k);
      uniqueAdded.push(item);
    }
  });
  let toInsert = uniqueAdded;
  if (dupCount > 0) {
    if (uniqueAdded.length === 0) {
      if (!confirm(`입력한 ${added.length}건 모두 이미 동일한 거래내역이 존재합니다.\n그래도 중복 등록하시겠습니까?`)) {
        showToast('중복 거래내역 추가를 취소했습니다.');
        return;
      }
      toInsert = added;
    } else {
      if (!confirm(`총 ${added.length}건 중 ${dupCount}건의 중복 거래내역이 감지되었습니다.\n중복을 제외한 ${uniqueAdded.length}건만 추가하시겠습니까?`)) {
        showToast('거래내역 추가를 취소했습니다.');
        return;
      }
    }
  }

  for (let i = toInsert.length - 1; i >= 0; i--) {
    const logItem = toInsert[i];
    if (reflectBalance) {
      const pool = state.pools.find(p => p.name === logItem.method);
      if (pool) applyPoolBalanceDelta(pool, logItem.type === '수입' ? logItem.amount : -logItem.amount);
    }
    state.logs.unshift(logItem);
  }

  if (typeof syncCrdReservations === 'function') syncCrdReservations();
  dataNewForm = null;
  dataDraft = null;
  persistState();
  renderAll();
  showToast(`거래내역 ${toInsert.length}건 추가${movedPasteRes > 0 ? `, 미래 시점 ${movedPasteRes}건 예약내역 전환` : ''} 완료.${dupCount > 0 && toInsert.length === uniqueAdded.length ? ` (중복 ${dupCount}건 제외)` : ''}`);
}

function openDataInlineEdit(type, id, e) {
  if (e) e.stopPropagation();
  if (!isAdmin()) return;
  const arr = getCollectionByType(type);
  const found = arr.find(x => x.id === id);
  if (!found) return;
  cancelAllInlineEdits(true);
  dataEditTarget = { type, id };
  dataDraft = Object.assign({}, found);
  if (type === 'pools') {
    dataDraft.includeInBudget = isPoolIncludedInBudget(found);
    const linkedSyn = found.type === 'ovd' ? state.pools.find(x => x.type === 'syn' && x.parentPoolId === found.id) : null;
    dataDraft.syncPoolId = linkedSyn ? linkedSyn.id : '';
    dataDraft._origBalance = Number(found.balance) || 0;
    dataDraft._origParentPoolId = found.parentPoolId || '';
  }
  renderAll();
}

function cycleDataDraftField(type, field, e) {
  if (e) e.stopPropagation();
  if (!dataDraft) return;
  const poolNames = state.pools.map(p => p.name);
  if (type === 'pools') {
    if (field === 'type') {
      const next = cycleArrayValue(POOL_TYPES, dataDraft.type);
      dataDraft.type = next;
      if (next === 'ovd') {
        dataDraft.accountKind = dataDraft.accountKind === 'limit' ? 'limit' : 'normal';
        dataDraft.parentPoolId = '';
      } else if (next === 'vir') {
        dataDraft.accountKind = 'budget';
        if (!dataDraft.parentPoolId) {
          dataDraft.parentPoolId = state.pools.find(p => p.type === 'ovd')?.id || '';
        }
      } else if (next === 'syn') {
        dataDraft.accountKind = 'budget';
        dataDraft.parentPoolId = state.pools.find(p => p.type === 'ovd' && p.accountKind === 'limit')?.id || '';
      } else if (next === 'sub') {
        dataDraft.accountKind = 'normal';
        dataDraft.parentPoolId = '';
      } else if (next === 'pay') {
        dataDraft.accountKind = 'budget';
        dataDraft.parentPoolId = '';
      } else if (next === 'ind' || next === 'crd') {
        dataDraft.accountKind = 'external';
        dataDraft.parentPoolId = '';
      }
    } else if (field === 'accountKind') {
      dataDraft.accountKind = cycleArrayValue(POOL_KINDS, dataDraft.accountKind);
    } else if (field === 'includeInBudget') {
      dataDraft.includeInBudget = !dataDraft.includeInBudget;
    } else if (field === 'parentPoolId') {
      const curId = dataEditTarget ? dataEditTarget.id : '';
      const ovdIds = state.pools
        .filter(p => p.type === 'ovd' && p.id !== curId && (dataDraft.type !== 'syn' || p.accountKind === 'limit'))
        .map(p => p.id);
      ovdIds.push('');
      dataDraft.parentPoolId = cycleArrayValue(ovdIds, dataDraft.parentPoolId || '');
    } else if (field === 'syncPoolId') {
      const curId = dataEditTarget ? dataEditTarget.id : '';
      const synIds = state.pools.filter(p => p.type === 'syn' && p.id !== curId).map(p => p.id);
      synIds.push('__new_syn__', '');
      dataDraft.syncPoolId = cycleArrayValue(synIds, dataDraft.syncPoolId || '');
    } else if (field === 'adjustBusinessDay') {
      dataDraft.adjustBusinessDay = dataDraft.adjustBusinessDay === false;
    } else if (field === 'paymentPoolId') {
      const curId = dataEditTarget ? dataEditTarget.id : '';
      const payIds = state.pools.filter(p => p.type !== 'crd' && p.id !== curId).map(p => p.id);
      payIds.push('');
      dataDraft.paymentPoolId = cycleArrayValue(payIds, dataDraft.paymentPoolId || '');
    }
  } else if (type === 'logs') {
    if (field === 'type') dataDraft.type = dataDraft.type === '수입' ? '지출' : '수입';
    else if (field === 'method') dataDraft.method = cycleArrayValue(poolNames, dataDraft.method);
  } else if (type === 'reservations') {
    if (field === 'type') dataDraft.type = dataDraft.type === '수입' ? '지출' : '수입';
    else if (field === 'poolName') dataDraft.poolName = cycleArrayValue(poolNames, dataDraft.poolName);
    else if (field === 'includeInReserve') dataDraft.includeInReserve = !dataDraft.includeInReserve;
    else if (field === 'executed') dataDraft.executed = !dataDraft.executed;
  } else if (type === 'recurring') {
    if (field === 'type') dataDraft.type = dataDraft.type === '수입' ? '지출' : '수입';
    else if (field === 'poolName') dataDraft.poolName = cycleArrayValue(poolNames, dataDraft.poolName);
    else if (field === 'bizDayRule') dataDraft.bizDayRule = cycleArrayValue(['none', 'next', 'prev'], dataDraft.bizDayRule || 'none');
    else if (field === 'active') dataDraft.active = !dataDraft.active;
  } else if (type === 'groceries') {
    if (field === 'storage') {
      dataDraft.storage = cycleArrayValue(['냉장', '냉동', '냉장해동', '실온'], dataDraft.storage);
      dataDraft.expiryDate = isNonFoodCategory(dataDraft.category) ? '' : defaultExpiryByStorage(dataDraft.storage, dataDraft.stockedDate || TODAY);
    } else if (field === 'status') {
      dataDraft.status = cycleArrayValue(['입고중', '배송중', '소진'], dataDraft.status);
    } else if (field === 'category') {
      const cats = (state.itemCategories || []).filter(c => c.kind !== 'equipment').map(c => c.name);
      if (cats.length > 0) dataDraft.category = cycleArrayValue(cats, dataDraft.category);
      dataDraft.expiryDate = isNonFoodCategory(dataDraft.category) ? '' : defaultExpiryByStorage(dataDraft.storage || '냉장', dataDraft.stockedDate || TODAY);
    }
  } else if (type === 'schedules') {
    if (field === 'tag') dataDraft.tag = cycleArrayValue(['일정', '할일', '메모'], dataDraft.tag);
    else if (field === 'done') dataDraft.done = !dataDraft.done;
  }
  renderAll();
}

function saveDataRecord(type, id, e) {
  if (e) e.stopPropagation();
  if (!dataDraft) return;
  const arr = getCollectionByType(type);
  const isEdit = Boolean(id);
  const target = isEdit ? arr.find(x => x.id === id) : { id: type + '_' + Date.now() };
  if (!target) return;

  if (type === 'logs') {
    const nextLog = {
      date: dataDraft.date || TODAY,
      time: dataDraft.time || getCurrentTimeSec(),
      type: dataDraft.type || '지출',
      method: dataDraft.method || '우리은행 생활비통장',
      amount: Number(dataDraft.amount) || 0,
      desc: String(dataDraft.desc || '').trim() || '내역'
    };
    if (isFutureLogDate(nextLog.date, nextLog.time)) {
      const msg = isEdit
        ? `미래 시점(${nextLog.date})으로는 거래내역을 저장할 수 없습니다.\n이 내역을 [예약내역]으로 전환하여 이동할까요?`
        : `미래 시점(${nextLog.date})의 거래내역은 등록할 수 없습니다.\n대신 [예약내역]으로 등록하시겠습니까?`;
      if (confirm(msg)) {
        if (isEdit) {
          state.logs = state.logs.filter(x => x.id !== id);
        }
        state.reservations.unshift(convertLogToReservationItem(nextLog, 0));
        if (typeof syncCrdReservations === 'function') syncCrdReservations();
        dataEditTarget = null;
        dataNewForm = null;
        dataDraft = null;
        persistState();
        renderAll();
        showToast(`미래 시점(${nextLog.date}) 항목을 [예약내역]으로 ${isEdit ? '이동' : '등록'}했습니다.`);
      } else {
        showToast('미래 시점 거래내역 저장을 취소했습니다.');
      }
      return;
    }
    const dupLog = findDuplicateLog(nextLog, state.logs, isEdit ? id : null);
    if (dupLog) {
      if (!confirm(`이미 동일한 거래내역이 존재합니다.\n(${dupLog.date} ${dupLog.time || ''} · ${dupLog.type} · ${dupLog.method} · ${fmtWon(dupLog.amount)} · ${dupLog.desc})\n\n그래도 저장하시겠습니까?`)) {
        showToast('중복 거래내역 저장을 취소했습니다.');
        return;
      }
    }
    Object.assign(target, nextLog);
  } else if (type === 'reservations') {
    const nextAmt = Number(dataDraft.amount) || 0;
    const isActiveCrdAccum = isEdit && target.crdLinkRole === 'accum' && !target.executed;
    Object.assign(target, {
      date: dataDraft.date || '12/20',
      type: dataDraft.type || '지출',
      poolName: dataDraft.poolName || '고정비·공과금 예산',
      amount: nextAmt,
      title: String(dataDraft.title || '').trim() || '예약 항목',
      includeInReserve: Boolean(dataDraft.includeInReserve),
      executed: Boolean(dataDraft.executed),
      ...(isActiveCrdAccum ? { crdManualOffset: 0 } : {})
    });
  } else if (type === 'recurring') {
    Object.assign(target, {
      cycle: dataDraft.cycle || '매월 1일',
      type: dataDraft.type || '지출',
      poolName: dataDraft.poolName || '고정비·공과금 예산',
      amount: Number(dataDraft.amount) || 0,
      title: String(dataDraft.title || '').trim() || '반복 고정비',
      category: String(dataDraft.category || '').trim(),
      baseDate: dataDraft.baseDate || TODAY,
      time: dataDraft.time || '12:00',
      bizDayRule: dataDraft.bizDayRule || 'none',
      active: dataDraft.active !== false
    });
  } else if (type === 'pools') {
    if (!String(dataDraft.name || '').trim()) { showToast('계좌·예산명을 입력해 주세요.'); return; }
    const poolObj = {
      name: String(dataDraft.name).trim(),
      type: dataDraft.type || 'vir',
      accountKind: dataDraft.accountKind || 'budget',
      balance: Number(dataDraft.balance) || 0,
      creditLimit: (dataDraft.type === 'ovd' && dataDraft.accountKind === 'limit') ? (Number(dataDraft.creditLimit) || 0) : 0,
      parentPoolId: (dataDraft.type === 'vir' || dataDraft.type === 'syn') ? (dataDraft.parentPoolId || '') : '',
      includeInBudget: Boolean(dataDraft.includeInBudget)
    };
    if (poolObj.type === 'crd') {
      poolObj.billingStartDay = Math.max(1, Math.min(31, Number(dataDraft.billingStartDay) || 3));
      poolObj.billingEndDay = Math.max(1, Math.min(31, Number(dataDraft.billingEndDay) || 2));
      poolObj.paymentDay = Math.max(1, Math.min(31, Number(dataDraft.paymentDay) || 16));
      poolObj.adjustBusinessDay = dataDraft.adjustBusinessDay !== false;
      poolObj.paymentPoolId = dataDraft.paymentPoolId || '';
    }
    Object.assign(target, poolObj);
    if (target.type === 'ovd' && target.accountKind === 'limit') {
      const wantedSynId = dataDraft.syncPoolId || '';
      state.pools.forEach(sp => {
        if (sp.type === 'syn' && sp.parentPoolId === target.id && sp.id !== wantedSynId) {
          sp.parentPoolId = '';
        }
      });
      if (wantedSynId === '__new_syn__') {
        state.pools.push({
          id: 'p_syn_' + Date.now(),
          name: target.name + ' 여력',
          type: 'syn',
          accountKind: 'budget',
          balance: getOvdAvailableCapacity(target),
          creditLimit: 0,
          parentPoolId: target.id,
          includeInBudget: true
        });
      } else if (wantedSynId) {
        const targetSyn = state.pools.find(sp => sp.id === wantedSynId);
        if (targetSyn) {
          targetSyn.type = 'syn';
          targetSyn.accountKind = 'budget';
          targetSyn.parentPoolId = target.id;
        }
      }
      syncOvdAndSynPools(target);
    } else if (target.type === 'syn' && target.parentPoolId) {
      const parentOvd = state.pools.find(o => o.id === target.parentPoolId && o.type === 'ovd' && o.accountKind === 'limit');
      if (parentOvd) {
        const parentChanged = !isEdit || dataDraft._origParentPoolId !== target.parentPoolId;
        const balChanged = isEdit && target.balance !== dataDraft._origBalance;
        if (parentChanged && !balChanged) {
          target.balance = getOvdAvailableCapacity(parentOvd);
        } else {
          syncOvdAndSynPools(target);
        }
      }
    }
  } else if (type === 'groceries') {
    const cat = dataDraft.category || '신선';
    const isEquip = isEquipmentCategory(cat);
    const storage = isEquip ? '' : (dataDraft.storage || '냉장');
    Object.assign(target, {
      name: String(dataDraft.name || '').trim() || '새 품목',
      storage,
      status: dataDraft.status || '입고중',
      category: cat,
      qtyNum: Number(dataDraft.qtyNum) || 1,
      qtyUnit: dataDraft.qtyUnit || '개',
      initialQtyNum: Number(dataDraft.initialQtyNum || dataDraft.qtyNum) || 1,
      stockedDate: dataDraft.stockedDate || TODAY,
      expiryDate: isNonFoodCategory(cat) ? '' : (dataDraft.expiryDate || defaultExpiryByStorage(storage, TODAY)),
      price: Number(dataDraft.price) || 0,
      buyCount: Number(dataDraft.buyCount) || 1,
      isFoodCostTarget: !isNonFoodCategory(cat),
      updatedAt: getCurrentTimestampSec()
    });
  } else if (type === 'schedules') {
    Object.assign(target, {
      date: dataDraft.date || '',
      tag: dataDraft.tag || '할일',
      text: String(dataDraft.text || '').trim() || '새 일정',
      done: Boolean(dataDraft.done)
    });
  }

  if (!isEdit) arr.unshift(target);
  if (typeof syncCrdReservations === 'function') syncCrdReservations();
  dataNewForm = null;
  if (typeof syncCrdReservations === 'function') syncCrdReservations();
  dataEditTarget = null;
  dataDraft = null;
  persistState();
  renderAll();
  showToast(isEdit ? '항목을 수정했습니다.' : '새 항목을 추가했습니다.');
}

function executeReservationItem(id, e) {
  if (e) e.stopPropagation();
  if (!isAdmin()) { showToast('어드민 권한에서만 집행할 수 있습니다.'); return; }
  const r = state.reservations.find(x => x.id === id);
  if (!r) return;
  if (r.executed) { showToast('이미 집행 완료된 예약건입니다.'); return; }

  const amt = Number(r.amount) || 0;
  let payPool = null;
  if (r.crdPoolId) {
    const crdPool = state.pools.find(p => p.id === r.crdPoolId);
    if (crdPool && crdPool.paymentPoolId) {
      payPool = state.pools.find(p => p.id === crdPool.paymentPoolId);
    }
    if (crdPool && amt > 0) {
      crdPool.balance += amt;
    }
  }
  if (!payPool) {
    payPool = state.pools.find(p => p.name === r.poolName) || state.pools.find(p => p.type === 'ovd') || state.pools[0];
  }
  if (payPool && amt > 0) {
    applyPoolBalanceDelta(payPool, r.type === '수입' ? amt : -amt);
  }

  const execLog = {
    id: 'l_res_' + Date.now(),
    date: TODAY,
    time: getCurrentTimeSec(),
    type: r.type || '지출',
    method: payPool ? payPool.name : (r.poolName || '기본 계좌'),
    amount: amt,
    desc: r.crdPoolId ? `${r.title} [대금결제 집행]` : `${r.title} [예약 집행]`,
    isHomecook: false,
    isCardSettlement: Boolean(r.crdPoolId),
    excludeFromSpending: Boolean(r.crdPoolId)
  };
  const dupExecLog = findDuplicateLog(execLog, state.logs);
  let skipDuplicateLog = false;
  if (dupExecLog) {
    skipDuplicateLog = !confirm(`오늘 동일한 예약 집행 거래내역이 이미 존재합니다.\n(${dupExecLog.date} · ${dupExecLog.method} · ${fmtWon(dupExecLog.amount)} · ${dupExecLog.desc})\n\n거래내역에 중복으로 추가하시겠습니까? (취소 시 예약 상태만 집행완료로 변경)`);
  }
  r.executed = true;
  if (!skipDuplicateLog) {
    state.logs.unshift(execLog);
  }

  if (typeof syncCrdReservations === 'function') syncCrdReservations();
  persistState();
  renderAll();
  showToast(`'${r.title}' ${fmtWon(amt)}을(를) [${payPool ? payPool.name : r.poolName}]에서 집행했습니다.`);
}

function deleteDataRecord(type, id, e) {
  if (e) e.stopPropagation();
  if (type === 'reservations') {
    const target = state.reservations.find(x => x.id === id);
    if (target && target.crdLinkRole === 'accum' && !target.executed) {
      if (!confirm('사용기간이 마감되지 않은 신용카드 대금결제 누계 연동 예약건입니다.\n삭제해도 거래내역 기반 자동 누계 연동으로 다시 등록될 수 있습니다. 정말 삭제하시겠습니까?')) {
        return;
      }
    }
    state.reservations = state.reservations.filter(x => x.id !== id);
  }
  if (type === 'logs') state.logs = state.logs.filter(x => x.id !== id);
  if (type === 'recurring') state.recurring = state.recurring.filter(x => x.id !== id);
  if (type === 'pools') {
    state.pools = state.pools.filter(x => x.id !== id);
    state.pools.forEach(p => { if (p.parentPoolId === id) p.parentPoolId = ''; });
  }
  if (type === 'groceries') state.groceries = state.groceries.filter(x => x.id !== id);
  if (type === 'schedules') state.schedules = state.schedules.filter(x => x.id !== id);
  dataEditTarget = null;
  dataDraft = null;
  persistState();
  renderAll();
  showToast('항목을 삭제했습니다.');
}

function renderDataChipEditor(type, isEdit, editId) {
  const d = dataDraft;
  if (!d) return '';
  let chipsHtml = '';
  if (type === 'pools') {
    const ovds = state.pools.filter(p => p.type === 'ovd' && p.id !== editId);
    const limitOvds = ovds.filter(o => o.accountKind === 'limit');
    const parentTargetList = d.type === 'syn' ? limitOvds : ovds;
    const parentName = d.parentPoolId ? (parentTargetList.find(o => o.id === d.parentPoolId)?.name || '연결 안 함') : '연결 안 함';
    const synCandidates = state.pools.filter(p => p.type === 'syn' && p.id !== editId);
    const syncTargetLabel = d.syncPoolId === '__new_syn__'
      ? '새 동기화풀 자동 생성'
      : (d.syncPoolId ? (synCandidates.find(p => p.id === d.syncPoolId)?.name || '연결 안 함') : '연결 안 함');
    chipsHtml = `
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">계좌명</span>
        <input class="chip-input chip-input-wide" value="${escHtml(d.name)}" placeholder="계좌·예산명" oninput="dataDraft.name=this.value">
      </label>
      <span class="chip-field chip-cycle" onclick="cycleDataDraftField('pools','type',event)">
        <span class="chip-field-label">유형</span>
        <span class="chip-field-val">${POOL_TYPE_LABELS[d.type] || d.type} ↻</span>
      </span>
      <span class="chip-field chip-cycle" onclick="cycleDataDraftField('pools','accountKind',event)">
        <span class="chip-field-label">구분</span>
        <span class="chip-field-val">${POOL_KIND_LABELS[d.accountKind] || d.accountKind} ↻</span>
      </span>
      <span class="chip-field chip-cycle" onclick="cycleDataDraftField('pools','includeInBudget',event)">
        <span class="chip-field-label">예산잔액</span>
        <span class="chip-field-val">${d.includeInBudget ? '포함' : '제외'} ↻</span>
      </span>
      ${(d.type === 'vir' || d.type === 'syn') ? `
        <span class="chip-field chip-cycle" onclick="cycleDataDraftField('pools','parentPoolId',event)">
          <span class="chip-field-label">${d.type === 'syn' ? '동기화계좌(ovd)' : '연결계좌'}</span>
          <span class="chip-field-val">${escHtml(parentName)} ↻</span>
        </span>
      ` : ''}
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">잔액</span>
        <input class="chip-input chip-input-num" type="number" value="${Number(d.balance) || 0}" oninput="dataDraft.balance=Number(this.value)||0">
      </label>
      ${d.type === 'ovd' && d.accountKind === 'limit' ? `
        <label class="chip-field chip-input-wrap">
          <span class="chip-field-label">한도</span>
          <input class="chip-input chip-input-num" type="number" value="${Number(d.creditLimit) || 0}" oninput="dataDraft.creditLimit=Number(this.value)||0">
        </label>
        <span class="chip-field chip-cycle" onclick="cycleDataDraftField('pools','syncPoolId',event)">
          <span class="chip-field-label">여력동기화</span>
          <span class="chip-field-val">${escHtml(syncTargetLabel)} ↻</span>
        </span>
      ` : ''}
      ${d.type === 'crd' ? (() => {
        const payPoolTarget = state.pools.find(p => p.id === d.paymentPoolId);
        const payPoolLabel = payPoolTarget ? payPoolTarget.name : '자동(기준계좌)';
        return `
          <label class="chip-field chip-input-wrap">
            <span class="chip-field-label">이용시작일</span>
            <input class="chip-input" style="width:46px;" type="number" min="1" max="31" value="${Number(d.billingStartDay) || 3}" oninput="dataDraft.billingStartDay=Number(this.value)||1">
          </label>
          <label class="chip-field chip-input-wrap">
            <span class="chip-field-label">이용종료일</span>
            <input class="chip-input" style="width:46px;" type="number" min="1" max="31" value="${Number(d.billingEndDay) || 2}" oninput="dataDraft.billingEndDay=Number(this.value)||1">
          </label>
          <label class="chip-field chip-input-wrap">
            <span class="chip-field-label">결제일</span>
            <input class="chip-input" style="width:46px;" type="number" min="1" max="31" value="${Number(d.paymentDay) || 16}" oninput="dataDraft.paymentDay=Number(this.value)||1">
          </label>
          <span class="chip-field chip-cycle" onclick="cycleDataDraftField('pools','adjustBusinessDay',event)">
            <span class="chip-field-label">영업일반영</span>
            <span class="chip-field-val">${d.adjustBusinessDay !== false ? '반영(평일이월)' : '미반영'} ↻</span>
          </span>
          <span class="chip-field chip-cycle" onclick="cycleDataDraftField('pools','paymentPoolId',event)">
            <span class="chip-field-label">대금연결풀</span>
            <span class="chip-field-val">${escHtml(payPoolLabel)} ↻</span>
          </span>
        `;
      })() : ''}
    `;
  } else if (type === 'logs') {
    const newMode = (!isEdit && dataNewForm && dataNewForm.type === 'logs') ? (dataNewForm.mode || 'chip') : 'chip';
    if (!isEdit && newMode !== 'chip') {
      const pasteVal = dataNewForm.pasteText || '';
      const info = parseLogPastePreview(newMode, pasteVal);
      return `
        <div class="inline-chip-editor" onclick="event.stopPropagation()">
          <div class="chip-row" style="margin-bottom:var(--space-sm);">
            <button type="button" class="btn btn-sm btn-outline" onclick="setDataLogNewMode('chip', event)">개별 입력</button>
            <button type="button" class="btn btn-sm ${newMode === 'txt' ? '' : 'btn-outline'}" onclick="setDataLogNewMode('txt', event)">텍스트</button>
            <button type="button" class="btn btn-sm ${newMode === 'json' ? '' : 'btn-outline'}" onclick="setDataLogNewMode('json', event)">JSON</button>
          </div>
          <div class="field-group">
            <label class="field-label" for="dataLogPasteTa">${newMode === 'json' ? '거래내역 JSON 붙여넣기 (단일 객체 또는 배열)' : '텍스트 로그 붙여넣기 (단일건 또는 여러 줄 일괄 입력)'}</label>
            <textarea class="input" id="dataLogPasteTa" data-ref="dataLogPasteTa" rows="4" placeholder="${newMode === 'json' ? '[{"date":"2026-12-17","time":"19:23","type":"수입","method":"입출금","amount":4,"desc":"체크카드 복권 당첨"}]' : '2026-12-17 19:23 | 수입 | 입출금 | 4원 | 체크카드 복권 당첨'}" oninput="updateDataLogPastePreview()">${escHtml(pasteVal)}</textarea>
          </div>
          <div class="preview-strip" data-ref="dataLogPastePreview" style="display:${pasteVal.trim() ? 'block' : 'none'};">${escHtml(info.msg)}</div>
          <div class="action-bar" style="margin-top:var(--space-xs);">
            <div class="action-bar-left">
              <label style="display:inline-flex; align-items:center; gap:6px; font-size:0.82rem; cursor:pointer;">
                <input type="checkbox" ${dataNewForm.balanceReflect ? 'checked' : ''} onchange="dataNewForm.balanceReflect=this.checked">
                <span>계좌 잔액에도 반영</span>
              </label>
            </div>
            <div class="action-bar-right">
              <button type="button" class="btn btn-sm btn-sub" onclick="cancelAllInlineEdits(false); event.stopPropagation()">취소</button>
              <button type="button" class="btn btn-sm" onclick="submitDataLogPaste('${newMode}', event)">${newMode === 'json' ? 'JSON 반영' : '텍스트 반영'}</button>
            </div>
          </div>
        </div>
      `;
    }
    const modeBarHtml = !isEdit ? `
      <div class="chip-row" style="width:100%; margin-bottom:var(--space-xs);">
        <button type="button" class="btn btn-sm" onclick="setDataLogNewMode('chip', event)">개별 입력</button>
        <button type="button" class="btn btn-sm btn-outline" onclick="setDataLogNewMode('txt', event)">텍스트</button>
        <button type="button" class="btn btn-sm btn-outline" onclick="setDataLogNewMode('json', event)">JSON</button>
      </div>
    ` : '';
    chipsHtml = `
      ${modeBarHtml}
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">일자</span>
        <input class="chip-input" type="date" value="${escHtml(d.date)}" oninput="dataDraft.date=this.value">
      </label>
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">시각</span>
        <input class="chip-input" type="time" value="${escHtml((d.time || '12:00').replace(/^(\d):/, '0$1:').slice(0, 5))}" oninput="dataDraft.time=this.value">
      </label>
      <span class="chip-field chip-cycle" onclick="cycleDataDraftField('logs','type',event)">
        <span class="chip-field-label">구분</span>
        <span class="chip-field-val">${escHtml(d.type)} ↻</span>
      </span>
      <span class="chip-field chip-cycle" onclick="cycleDataDraftField('logs','method',event)">
        <span class="chip-field-label">수단</span>
        <span class="chip-field-val">${escHtml(d.method)} ↻</span>
      </span>
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">금액</span>
        <input class="chip-input chip-input-num" type="number" value="${Number(d.amount) || 0}" oninput="dataDraft.amount=Number(this.value)||0">
      </label>
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">내역</span>
        <input class="chip-input chip-input-wide" value="${escHtml(d.desc)}" placeholder="거래 내역" oninput="dataDraft.desc=this.value">
      </label>
    `;
  } else if (type === 'reservations') {
    chipsHtml = `
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">일자</span>
        <input class="chip-input" style="width:92px;" value="${escHtml(d.date)}" placeholder="12/22" oninput="dataDraft.date=this.value">
      </label>
      <span class="chip-field chip-cycle" onclick="cycleDataDraftField('reservations','type',event)">
        <span class="chip-field-label">구분</span>
        <span class="chip-field-val">${escHtml(d.type)} ↻</span>
      </span>
      <span class="chip-field chip-cycle" onclick="cycleDataDraftField('reservations','poolName',event)">
        <span class="chip-field-label">수단</span>
        <span class="chip-field-val">${escHtml(d.poolName)} ↻</span>
      </span>
      <span class="chip-field chip-cycle" onclick="cycleDataDraftField('reservations','includeInReserve',event)">
        <span class="chip-field-label">예약금</span>
        <span class="chip-field-val">${d.includeInReserve ? '포함' : '제외'} ↻</span>
      </span>
      <span class="chip-field chip-cycle" onclick="cycleDataDraftField('reservations','executed',event)">
        <span class="chip-field-label">집행</span>
        <span class="chip-field-val">${d.executed ? '완료' : '예정'} ↻</span>
      </span>
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">금액</span>
        <input class="chip-input chip-input-num" type="number" value="${Number(d.amount) || 0}" oninput="dataDraft.amount=Number(this.value)||0">
      </label>
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">제목</span>
        <input class="chip-input chip-input-wide" value="${escHtml(d.title)}" placeholder="예약 제목" oninput="dataDraft.title=this.value">
      </label>
    `;
  } else if (type === 'recurring') {
    const bizRuleLabel = d.bizDayRule === 'next' ? '다음 영업일(이월)' : (d.bizDayRule === 'prev' ? '이전 영업일(선반영)' : '미반영');
    chipsHtml = `
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">주기</span>
        <input class="chip-input" style="width:96px;" value="${escHtml(d.cycle)}" placeholder="매월 15일" oninput="dataDraft.cycle=this.value">
      </label>
      <span class="chip-field chip-cycle" onclick="cycleDataDraftField('recurring','type',event)">
        <span class="chip-field-label">구분</span>
        <span class="chip-field-val">${escHtml(d.type)} ↻</span>
      </span>
      <span class="chip-field chip-cycle" onclick="cycleDataDraftField('recurring','poolName',event)">
        <span class="chip-field-label">수단</span>
        <span class="chip-field-val">${escHtml(d.poolName)} ↻</span>
      </span>
      <span class="chip-field chip-cycle" onclick="cycleDataDraftField('recurring','bizDayRule',event)">
        <span class="chip-field-label">영업일</span>
        <span class="chip-field-val">${bizRuleLabel} ↻</span>
      </span>
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">시각</span>
        <input class="chip-input" type="time" value="${escHtml(d.time || '12:00')}" oninput="dataDraft.time=this.value">
      </label>
      <span class="chip-field chip-cycle" onclick="cycleDataDraftField('recurring','active',event)">
        <span class="chip-field-label">상태</span>
        <span class="chip-field-val">${d.active !== false ? '활성' : '중지'} ↻</span>
      </span>
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">금액</span>
        <input class="chip-input chip-input-num" type="number" value="${Number(d.amount) || 0}" oninput="dataDraft.amount=Number(this.value)||0">
      </label>
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">카테고리</span>
        <input class="chip-input" style="width:110px;" value="${escHtml(d.category || '')}" placeholder="예: 식비, 고정비" oninput="dataDraft.category=this.value">
      </label>
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">제목</span>
        <input class="chip-input chip-input-wide" value="${escHtml(d.title)}" placeholder="고정비명" oninput="dataDraft.title=this.value">
      </label>
    `;
  } else if (type === 'groceries') {
    chipsHtml = `
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">품목</span>
        <input class="chip-input chip-input-wide" value="${escHtml(d.name)}" placeholder="품목명" oninput="dataDraft.name=this.value">
      </label>
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">수량</span>
        <input class="chip-input" style="width:52px; text-align:right;" type="number" step="any" value="${Number(d.qtyNum) || 0}" oninput="dataDraft.qtyNum=Number(this.value)||0">
      </label>
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">단위</span>
        <input class="chip-input" style="width:42px;" value="${escHtml(d.qtyUnit || '개')}" oninput="dataDraft.qtyUnit=this.value">
      </label>
      ${isEquipmentCategory(d.category) ? '' : `
        <span class="chip-field chip-cycle" onclick="cycleDataDraftField('groceries','storage',event)">
          <span class="chip-field-label">보관</span>
          <span class="chip-field-val">${escHtml(d.storage || '냉장')} ↻</span>
        </span>
      `}
      <span class="chip-field chip-cycle" onclick="cycleDataDraftField('groceries','status',event)">
        <span class="chip-field-label">상태</span>
        <span class="chip-field-val">${escHtml(d.status)} ↻</span>
      </span>
      ${isEquipmentCategory(d.category) ? `
        <span class="chip-field">
          <span class="chip-field-label">유형</span>
          <span class="chip-field-val">${escHtml(d.category)}</span>
        </span>
      ` : `
        <span class="chip-field chip-cycle" onclick="cycleDataDraftField('groceries','category',event)">
          <span class="chip-field-label">유형</span>
          <span class="chip-field-val">${escHtml(d.category)} ↻</span>
        </span>
      `}
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">가격</span>
        <input class="chip-input chip-input-num" type="number" value="${Number(d.price) || 0}" oninput="dataDraft.price=Number(this.value)||0">
      </label>
    `;
  } else if (type === 'schedules') {
    chipsHtml = `
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">일자</span>
        <input class="chip-input" type="date" value="${escHtml(d.date)}" oninput="dataDraft.date=this.value">
      </label>
      <span class="chip-field chip-cycle" onclick="cycleDataDraftField('schedules','tag',event)">
        <span class="chip-field-label">태그</span>
        <span class="chip-field-val">${escHtml(d.tag)} ↻</span>
      </span>
      <span class="chip-field chip-cycle" onclick="cycleDataDraftField('schedules','done',event)">
        <span class="chip-field-label">상태</span>
        <span class="chip-field-val">${d.done ? '완료' : '진행'} ↻</span>
      </span>
      <label class="chip-field chip-input-wrap">
        <span class="chip-field-label">내용</span>
        <input class="chip-input chip-input-wide" value="${escHtml(d.text)}" placeholder="일정·메모 내용" oninput="dataDraft.text=this.value">
      </label>
    `;
  }

  const origItem = isEdit ? getCollectionByType(type).find(x => x.id === editId) : null;
  let editLinkBtnHtml = '';
  let logGroceryDrawerHtml = '';
  if (isEdit && origItem && isAdmin()) {
    if (type === 'logs') {
      if (!hasMatchingRecurringForLog(origItem)) {
        editLinkBtnHtml += `<button type="button" class="btn btn-sm btn-outline" onclick="openRecurringFromLog('${editId}', event)">반복예약 등록</button>`;
      }
      if (isGroceryLogDesc(d.desc || origItem.desc)) {
        const isDrawerOpen = logEditGroceryDrawer && logEditGroceryDrawer.logId === editId;
        editLinkBtnHtml += `<button type="button" class="btn btn-sm ${isDrawerOpen ? 'btn-sub' : 'btn-outline'}" onclick="toggleLogGroceryDrawer('${editId}', event)">${isDrawerOpen ? '품목 드로어 닫기' : '+ 식료품·품목 추가'}</button>`;
        if (isDrawerOpen) {
          const ld = logEditGroceryDrawer;
          const ldParsed = parseBulkGroceryText(ld.bulkText, ld.stockedDate, '', { excludeEquipment: true });
          const ldPreviewText = ldParsed.length > 0
            ? `인식된 품목 ${ldParsed.length}건: ` + ldParsed.map(x => `${x.name}(${x.qtyNum}${x.qtyUnit}·${x.storage}·${x.category})`).join(', ')
            : '인식된 품목이 없습니다. 한 줄에 하나씩 입력해 주세요.';
          logGroceryDrawerHtml = `
            <div class="drawer-box" style="margin-top:var(--space-sm);" onclick="event.stopPropagation()">
              <div class="row-between" style="margin-bottom:var(--space-sm);">
                <strong>구입 품목 입력 드로어 (${escHtml(origItem.desc)} · ${fmtWon(origItem.amount)})</strong>
                <button type="button" class="btn btn-sm btn-sub" onclick="closeLogGroceryDrawer(event)">닫기</button>
              </div>
              <div class="row" style="margin-bottom:var(--space-sm);">
                <div class="field-group" style="width:170px;">
                  <label class="field-label" for="logDrStockInput">입고(예정)일</label>
                  <input class="input input-sm" type="date" id="logDrStockInput" value="${escHtml(ld.stockedDate)}" onchange="logEditGroceryDrawer.stockedDate=this.value; updateLogDrawerPreview()">
                </div>
                <div class="field-group" style="flex:1; min-width:220px;">
                  <label class="field-label" for="logDrBulkTextarea">여러 줄 텍스트 블록 일괄 입력</label>
                  <textarea class="input" id="logDrBulkTextarea" data-ref="logDrBulkTextarea" rows="3" placeholder="예: 사세 가라아게 1kg 냉동 21300원" oninput="updateLogDrawerPreview()">${escHtml(ld.bulkText)}</textarea>
                </div>
              </div>
              <div class="preview-strip" data-ref="logDrBulkPreview">${escHtml(ldPreviewText)}</div>
              <div class="row" style="margin-top:var(--space-sm); justify-content:flex-end;">
                <button type="button" class="btn btn-sm" onclick="saveLogDrawerBulkItems(event)">텍스트 블록 일괄 저장</button>
              </div>
              <div style="margin-top:var(--space-md); padding-top:var(--space-sm); border-top:1px dashed var(--outline-variant);">
                <div class="field-label" style="margin-bottom:var(--space-xs);">개별 품목 단건 추가</div>
                <div class="row">
                  <div class="field-group" style="flex:1; min-width:130px;">
                    <label class="field-label" for="logDrSingleName">품목명</label>
                    <input class="input input-sm" id="logDrSingleName" value="${escHtml(ld.singleName)}" oninput="logEditGroceryDrawer.singleName=this.value" placeholder="예: 애호박">
                  </div>
                  <div class="field-group" style="width:76px;">
                    <label class="field-label" for="logDrSingleQty">수량</label>
                    <input class="input input-sm" type="number" id="logDrSingleQty" value="${ld.singleQtyNum}" oninput="logEditGroceryDrawer.singleQtyNum=this.value">
                  </div>
                  <div class="field-group" style="width:72px;">
                    <label class="field-label" for="logDrSingleUnit">단위</label>
                    <input class="input input-sm" id="logDrSingleUnit" value="${escHtml(ld.singleQtyUnit)}" oninput="logEditGroceryDrawer.singleQtyUnit=this.value">
                  </div>
                  <div class="field-group" style="width:108px;">
                    <label class="field-label" for="logDrSingleStorage">보관유형</label>
                    <select class="input input-sm" id="logDrSingleStorage" onchange="logEditGroceryDrawer.singleStorage=this.value; logEditGroceryDrawer.singleExpiry=defaultExpiryByStorage(this.value, logEditGroceryDrawer.stockedDate); renderAll()">
                      ${['냉장', '냉동', '냉장해동', '실온'].map(s => `<option value="${s}" ${ld.singleStorage === s ? 'selected' : ''}>${s}</option>`).join('')}
                    </select>
                  </div>
                  <div class="field-group" style="width:118px;">
                    <label class="field-label" for="logDrSingleCat">품목유형</label>
                    <select class="input input-sm" id="logDrSingleCat" onchange="logEditGroceryDrawer.singleCategory=this.value">
                      ${state.itemCategories.filter(c => c.kind !== 'equipment').map(c => `<option value="${escHtml(c.name)}" ${ld.singleCategory === c.name ? 'selected' : ''}>${escHtml(c.name)}</option>`).join('')}
                    </select>
                  </div>
                  <div class="field-group" style="width:92px;">
                    <label class="field-label" for="logDrSinglePrice">가격(원)</label>
                    <input class="input input-sm" type="number" id="logDrSinglePrice" value="${ld.singlePrice}" oninput="logEditGroceryDrawer.singlePrice=this.value">
                  </div>
                </div>
                <div class="action-bar">
                  <div class="action-bar-left"></div>
                  <div class="action-bar-right">
                    <button type="button" class="btn btn-sm btn-sub" onclick="closeLogGroceryDrawer(event)">취소</button>
                    <button type="button" class="btn btn-sm" onclick="saveLogDrawerSingleItem(event)">개별 품목 저장</button>
                  </div>
                </div>
              </div>
            </div>
          `;
        }
      }
    } else if (type === 'reservations' && !hasMatchingRecurringForReservation(origItem)) {
      editLinkBtnHtml = `<button type="button" class="btn btn-sm btn-outline" onclick="createRecurringFromReservation('${editId}', event)">반복예약 등록</button>`;
    } else if (type === 'recurring' && !hasRegisteredReservationForRecurring(origItem)) {
      editLinkBtnHtml = `<button type="button" class="btn btn-sm btn-outline" onclick="addReservationFromRecurring('${editId}', event)">개별예약 추가</button>`;
    }
  }

  return `
    <div class="inline-chip-editor" onclick="event.stopPropagation()">
      <div class="chip-fields-wrap">${chipsHtml}</div>
      <div class="action-bar">
        <div class="action-bar-left">
          ${isEdit ? `<button type="button" class="btn btn-sm btn-danger" onclick="deleteDataRecord('${type}', '${editId}', event)">삭제</button>` : ''}
          ${editLinkBtnHtml}
        </div>
        <div class="action-bar-right">
          <button type="button" class="btn btn-sm btn-sub" onclick="cancelAllInlineEdits(false); event.stopPropagation()">취소</button>
          <button type="button" class="btn btn-sm" onclick="saveDataRecord('${type}', '${isEdit ? editId : ''}', event)">저장</button>
        </div>
      </div>
      ${logGroceryDrawerHtml}
    </div>
  `;
}

const dataSectionMeta = {};

function buildDataSectionBodyHtml(type) {
  const meta = dataSectionMeta[type] || {};
  const formatSummaryFn = meta.formatSummaryFn;
  const arr = getCollectionByType(type);
  const rawQuery = dataSearch[type] || '';
  const hasFilter = Boolean(rawQuery.trim());
  const filtered = filterDataCollection(type, arr, rawQuery);
  const matched = sortDataCollection(type, filtered, getDataSortOrder(type));
  const isExpanded = Boolean(dataSectionExpanded[type]);
  const limit = 3;
  const visibleItems = (isExpanded || hasFilter) ? matched : matched.slice(0, limit);
  const selSet = dataBulkSelected[type];
  const showCheckboxes = (type === 'logs' || isAdmin()) && (Boolean(dataSelectMode[type]) || hasFilter || selSet.size > 0);

  let logsSummaryHtml = '';
  if (type === 'logs') {
    const fmtSignedWon = n => `${n > 0 ? '+' : n < 0 ? '-' : ''}${fmtWon(Math.abs(n))}`;
    const selItems = arr.filter(item => selSet.has(item.id));
    if (selItems.length > 0) {
      const s = computeLogsSelectionSummary(selItems);
      logsSummaryHtml = `
        <div class="preview-strip row-between" style="margin-bottom:var(--space-sm); gap:8px; flex-wrap:wrap;">
          <div style="font-size:0.84rem;">
            <strong>선택 ${s.count}건</strong> ·
            순합계 <strong class="num-tabular">${fmtSignedWon(s.netSum)}</strong>
            <span class="muted">(수입 ${fmtWon(s.incomeSum)} · 지출 ${fmtWon(s.expenseSum)})</span>
          </div>
          <div class="chip-row">
            <button type="button" class="btn btn-sm" onclick="exportSelectedLogsText(event)">텍스트 로그 내보내기</button>
            <button type="button" class="btn btn-sm btn-sub" onclick="clearDataSelection('logs', event)">선택 해제</button>
          </div>
        </div>
      `;
    } else if (hasFilter) {
      const ms = computeLogsSelectionSummary(matched);
      logsSummaryHtml = `
        <div class="preview-strip row-between" style="margin-bottom:var(--space-sm); gap:8px; flex-wrap:wrap;">
          <div style="font-size:0.82rem;">
            검색결과 <strong>${ms.count}건</strong> ·
            순합계 <strong class="num-tabular">${fmtSignedWon(ms.netSum)}</strong>
            <span class="muted">(수입 ${fmtWon(ms.incomeSum)} · 지출 ${fmtWon(ms.expenseSum)})</span>
          </div>
          ${matched.length > 0 ? `<button type="button" class="btn btn-sm btn-outline" onclick="toggleDataSelectAll('logs', event)">검색결과 전체선택</button>` : ''}
        </div>
      `;
    }
    if (logsDupCheckPanel && logsDupCheckPanel.visible) {
      const dupInfo = analyzeDuplicateLogs(arr);
      logsSummaryHtml += `
        <div class="edit-box" style="margin-bottom:var(--space-sm);" onclick="event.stopPropagation()">
          <div class="row-between" style="margin-bottom:var(--space-xs); gap:8px; flex-wrap:wrap;">
            <strong>중복 거래내역 검수 결과 (${dupInfo.groups.length}개 그룹 · 중복 ${dupInfo.duplicateCount}건)</strong>
            <div class="chip-row">
              ${dupInfo.duplicateCount > 0 && isAdmin() ? `<button type="button" class="btn btn-sm btn-danger" onclick="applyLogsDeduplicate(event)">중복 ${dupInfo.duplicateCount}건 일괄 정리</button>` : ''}
              <button type="button" class="btn btn-sm btn-sub" onclick="logsDupCheckPanel.visible=false; renderAll()">닫기</button>
            </div>
          </div>
          ${dupInfo.groups.length === 0
            ? '<div class="muted" style="font-size:0.84rem;">저장된 거래내역 중 중복된 항목이 없습니다.</div>'
            : dupInfo.groups.map((g, gi) => `
              <div style="padding:6px 0; border-top:1px solid var(--border-subtle, rgba(255,255,255,0.08)); font-size:0.82rem;">
                <div><strong>#${gi + 1}</strong> ${escHtml(g.keep.date)}${g.keep.time ? ' ' + escHtml(g.keep.time) : ''} · ${escHtml(g.keep.type)} · ${escHtml(g.keep.method)} · <strong class="num-tabular">${fmtWon(g.keep.amount)}</strong> · ${escHtml(g.keep.desc)}</div>
                <div class="muted">유지 1건 (ID: ${escHtml(g.keep.id)}) / 중복 ${g.duplicates.length}건 (${g.duplicates.map(d => `${escHtml(d.desc || '')} [${escHtml(d.id)}]`).join(', ')})</div>
              </div>
            `).join('')
          }
        </div>
      `;
    }
    if (logsSelectedExportPreview && logsSelectedExportPreview.visible) {
      logsSummaryHtml += `
        <div class="edit-box" style="margin-bottom:var(--space-sm);" onclick="event.stopPropagation()">
          <div class="row-between" style="margin-bottom:var(--space-xs); gap:8px; flex-wrap:wrap;">
            <strong>선택 거래내역 텍스트 로그 (${logsSelectedExportPreview.count}건)</strong>
            <div class="chip-row">
              <button type="button" class="btn btn-sm btn-outline" onclick="copyTextSafe(logsSelectedExportPreview.text, '선택 거래내역 텍스트 로그')">복사</button>
              <button type="button" class="btn btn-sm btn-outline" onclick="downloadLogsSelectedExport()">파일 저장 (.txt)</button>
              <button type="button" class="btn btn-sm btn-sub" onclick="logsSelectedExportPreview.visible=false; renderAll()">닫기</button>
            </div>
          </div>
          <textarea class="input" rows="7" readonly>${escHtml(logsSelectedExportPreview.text)}</textarea>
        </div>
      `;
    }
  }

  const itemsHtml = type === 'pools'
    ? `<div class="pool-cards-grid">
        ${visibleItems.map(item => {
          if (dataEditTarget && dataEditTarget.type === 'pools' && dataEditTarget.id === item.id) {
            return renderDataChipEditor('pools', true, item.id);
          }
          const parentOvd = item.parentPoolId ? state.pools.find(o => o.id === item.parentPoolId) : null;
          return `
            <div class="pool-card-item" data-pool-type="${escHtml(item.type)}" ${isAdmin() ? `onclick="openDataInlineEdit('pools', '${item.id}', event)"` : ''}>
              <div class="row-between">
                <div class="chip-row">
                  ${showCheckboxes ? `<input type="checkbox" aria-label="항목 선택" ${selSet.has(item.id) ? 'checked' : ''} onclick="event.stopPropagation()" onchange="toggleDataBulk('pools', '${item.id}')">` : ''}
                  <span class="badge ${item.type === 'ovd' ? 'badge-info' : item.type === 'vir' ? 'badge-ok' : item.type === 'pay' ? 'badge-warn' : 'badge-danger'}">${POOL_TYPE_LABELS[item.type] || item.type}</span>
                  <span class="badge badge-neutral">${POOL_KIND_LABELS[item.accountKind] || item.accountKind}</span>
                  <span class="badge ${isPoolIncludedInBudget(item) ? 'badge-ok' : 'badge-neutral'}">${isPoolIncludedInBudget(item) ? '예산포함' : '예산제외'}</span>
                </div>
                <span class="num-tabular">${fmtWon(item.balance)}</span>
              </div>
              <div style="margin-top:4px; font-weight:700;">${escHtml(item.name)}</div>
              ${parentOvd ? `<div class="muted" style="font-size:0.78rem;">연결: ${escHtml(parentOvd.name)}</div>` : ''}
              ${item.type === 'ovd' && item.accountKind === 'limit' ? `<div class="muted" style="font-size:0.78rem;">한도: ${fmtWon(item.creditLimit)}</div>` : ''}
            </div>
          `;
        }).join('')}
      </div>`
    : `<div>
        ${visibleItems.length === 0 ? '<div class="muted" style="padding:var(--space-sm) 0;">검색 조건에 맞는 항목이 없습니다.</div>' : visibleItems.map(item => {
          if (type === 'logs' && logToRecurringDraft && logToRecurringDraft.logId === item.id) {
            return renderLogToRecurringEditor(item);
          }
          if (dataEditTarget && dataEditTarget.type === type && dataEditTarget.id === item.id) {
            return renderDataChipEditor(type, true, item.id);
          }
          return `
            <div class="list-row ${isAdmin() ? 'clickable-row' : ''}" ${isAdmin() ? `onclick="openDataInlineEdit('${type}', '${item.id}', event)"` : ''}>
              <div class="list-main">
                ${showCheckboxes ? `<input type="checkbox" aria-label="항목 선택" ${selSet.has(item.id) ? 'checked' : ''} onclick="event.stopPropagation()" onchange="toggleDataBulk('${type}', '${item.id}')">` : ''}
                ${formatSummaryFn ? formatSummaryFn(item) : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>`;

  const moreBtnHtml = (matched.length > limit && !hasFilter) ? `
    <div style="margin-top:var(--space-sm); text-align:center;">
      <button type="button" class="btn btn-sm btn-outline" onclick="dataSectionExpanded['${type}']=!dataSectionExpanded['${type}']; renderAll()">
        ${isExpanded ? '접기 (최신 3건만 보기)' : `더보기 (전체 ${matched.length}건 펼치기)`}
      </button>
    </div>
  ` : '';

  return { html: logsSummaryHtml + itemsHtml + moreBtnHtml, count: matched.length };
}

function updateDataSectionBody(type) {
  const wraps = document.querySelectorAll(`[data-section-body="${type}"]`);
  if (!wraps.length) return;
  const res = buildDataSectionBodyHtml(type);
  const meta = dataSectionMeta[type];
  wraps.forEach(wrap => {
    wrap.innerHTML = res.html;
    if (meta && meta.title) {
      const card = wrap.closest('.section-card');
      const titleEl = card ? card.querySelector('.card-title') : null;
      if (titleEl) titleEl.textContent = `${meta.title} (${res.count}건)`;
    }
  });
}

function renderDataSectionCard(type, cardId, title, formatSummaryFn, tabKey = 'data') {
  dataSectionMeta[type] = { title, formatSummaryFn };
  const selSet = dataBulkSelected[type];
  const newFormHtml = (dataNewForm && dataNewForm.type === type) ? renderDataChipEditor(type, false, '') : '';

  const bulkEditHtml = dataBulkEditPanel && dataBulkEditPanel.type === type ? `
    <div class="inline-chip-editor" onclick="event.stopPropagation()">
      <div class="chip-fields-wrap">
        <span class="chip-field chip-cycle" onclick="cycleBulkEditVal('${type}', event)">
          <span class="chip-field-label">일괄 변경값</span>
          <span class="chip-field-val">${escHtml(dataBulkEditPanel.val)} ↻</span>
        </span>
      </div>
      <div class="action-bar">
        <div class="action-bar-left"></div>
        <div class="action-bar-right">
          <button type="button" class="btn btn-sm btn-sub" onclick="dataBulkEditPanel=null; renderAll(); event.stopPropagation()">취소</button>
          <button type="button" class="btn btn-sm" onclick="applyBulkEditData('${type}', event)">일괄 반영</button>
        </div>
      </div>
    </div>
  ` : '';

  const body = buildDataSectionBodyHtml(type);

  return wrapCard(tabKey, cardId, `${title} (${body.count}건)`, '목록을 터치하면 칩 형태로 바로 편집 · 바깥 영역 터치 시 취소', `
    <div class="row-between" style="margin-bottom:var(--space-sm);">
      <div class="field-group" style="flex:1; min-width:200px;">
        <label class="field-label" for="ds_${tabKey}_${type}">${type === 'logs' ? '거래내역 검색 (트위터 구문 지원)' : '검색'}</label>
        <input class="input input-sm" id="ds_${tabKey}_${type}" value="${escHtml(dataSearch[type] || '')}" oncompositionstart="this._composing=true" oncompositionend="this._composing=false; dataSearch['${type}']=this.value; updateDataSectionBody('${type}')" oninput="dataSearch['${type}']=this.value; updateDataSectionBody('${type}')" placeholder="${type === 'logs' ? '예: since:2026-12-18 until:2026-12-19 pool:입출금 ptype:pay &quot;타코 샐러드&quot; | &quot;냉면&quot;' : '키워드 검색'}">
        ${type === 'logs' ? `<div class="muted" style="font-size:0.75rem; margin-top:4px;">구문: <code>since:</code> <code>until:</code> (날짜) · <code>pool:</code> (풀명) · <code>ptype:</code> (ovd, vir, syn, sub, pay, ind, crd) · <code>"항목명"</code> (띄어쓰기 포함) · <code>&amp;</code> (AND) · <code>|</code> (OR) · <code>-제외</code></div>` : ''}
      </div>
      <div class="chip-row" style="padding-top:18px;">
        ${['logs', 'reservations', 'groceries', 'schedules'].includes(type) ? `
          <button type="button" class="btn btn-sm btn-outline" onclick="toggleDataSortOrder('${type}', event)">${getDataSortOrder(type) === 'desc' ? '정렬: 최신순 ↓' : '정렬: 과거순 ↑'}</button>
        ` : ''}
        ${type === 'logs' ? (() => {
          const dupCnt = analyzeDuplicateLogs(state.logs).duplicateCount;
          return `<button type="button" class="btn btn-sm ${dupCnt > 0 ? 'btn-danger' : 'btn-outline'}" onclick="openLogsDupCheck(event)">중복 검수${dupCnt > 0 ? ` (${dupCnt})` : ''}</button>`;
        })() : ''}
        <button type="button" class="btn btn-sm ${isAdmin() ? '' : 'viewer-hidden'}" onclick="openDataNewForm('${type}', event)">+ 신규</button>
        <button type="button" class="btn btn-sm btn-sub ${(type === 'logs' || isAdmin()) ? '' : 'viewer-hidden'}" onclick="toggleDataSelectAll('${type}', event)">${dataSelectMode[type] ? '선택 해제' : '전체선택'}</button>
        ${type !== 'logs' ? `
          <button type="button" class="btn btn-sm btn-outline" onclick="exportDataFormat('${type}', 'json')">JSON</button>
          <button type="button" class="btn btn-sm btn-outline" onclick="exportDataFormat('${type}', 'txt')">텍스트</button>
        ` : ''}
        ${selSet.size > 0 && isAdmin() ? `
          <button type="button" class="btn btn-sm btn-sub" onclick="openBulkEditData('${type}', event)">선택(${selSet.size}) 일괄편집</button>
          <button type="button" class="btn btn-sm btn-danger" onclick="bulkDeleteData('${type}')">선택 삭제</button>
        ` : ''}
      </div>
    </div>
    ${type === 'reservations' ? (() => {
      const crdPools = (state.pools || []).filter(p => p.type === 'crd');
      if (crdPools.length === 0 || typeof getCrdSplitSummary !== 'function') return '';
      const lines = crdPools.map(cp => {
        const s = getCrdSplitSummary(cp);
        if (!s) return '';
        const payAccountLabel = s.payPool
          ? `${s.payPool.name}${s.payPoolParent ? ` [${s.payPoolParent.name} ${s.payPoolParent.type}]` : ''}`
          : '자동';
        const fmtSub = (logSum, resSum, payShort) => {
          const body = (logSum !== 0 || resSum !== 0)
            ? `거래 ${logSum.toLocaleString('ko-KR')} + 예약 ${resSum.toLocaleString('ko-KR')}`
            : '내역 없음';
          return ` (${body} / ${escHtml(payShort)} 연동)`;
        };
        return `
          <div style="font-size:0.82rem; line-height:1.5;">
            <strong>${escHtml(cp.name)}(crd)</strong>:
            당기(${escHtml(s.curPeriodLabel)}) <strong class="num-tabular">${fmtWon(s.curTotal)}</strong>${fmtSub(s.curLogSum, s.curResSum, s.curPayShort)}
            | 차기(${escHtml(s.nextPeriodLabel)}) <strong class="num-tabular">${fmtWon(s.nextTotal)}</strong>${fmtSub(s.nextLogSum, s.nextResSum, s.nextPayShort)}
            <span class="muted">(출금계좌: ${escHtml(payAccountLabel)} / 결제일: 매월 ${s.paymentDay}일)</span>
          </div>
        `;
      }).join('');
      return lines ? `<div class="preview-strip" style="margin-bottom:var(--space-sm);">${lines}</div>` : '';
    })() : ''}
    ${newFormHtml}
    ${bulkEditHtml}
    <div id="dataSectionBody_${tabKey}_${type}" data-section-body="${type}">${body.html}</div>
  `);
}

function renderDataTab() {
  const container = document.getElementById('stack-data');
  if (!container) return;
  const cards = {};

  cards['data-backup'] = wrapCard('data', 'data-backup', '데이터 내보내기 및 복구', '모든 원자료(신규 필드 포함) JSON · TXT 내보내기 및 복구', `
    <div class="chip-row">
      <button type="button" class="btn btn-sm" onclick="openDataExportModal('all', 'json')">내보내기</button>
      <button type="button" class="btn btn-sm btn-sub" onclick="openDataRestoreModal('json')">복구하기</button>
    </div>
    ${dataExportPreview.visible ? `
      <div class="edit-box">
        <div class="row-between" style="margin-bottom:var(--space-xs); gap:8px; flex-wrap:wrap;">
          <div class="chip-row">
            <strong>${escHtml(dataExportPreview.title)}</strong>
            <button type="button" class="btn btn-sm ${dataExportPreview.fmt === 'json' ? '' : 'btn-outline'}" onclick="exportDataFormat(dataExportPreview.type || 'all', 'json', true)">JSON</button>
            <button type="button" class="btn btn-sm ${dataExportPreview.fmt === 'txt' ? '' : 'btn-outline'}" onclick="exportDataFormat(dataExportPreview.type || 'all', 'txt', true)">TXT</button>
          </div>
          <div class="chip-row">
            <button type="button" class="btn btn-sm btn-outline" onclick="copyTextSafe(dataExportPreview.text, '내보내기 데이터')">복사</button>
            <button type="button" class="btn btn-sm btn-outline" onclick="downloadCurrentExport()">파일 저장</button>
            <button type="button" class="btn btn-sm btn-sub" onclick="dataExportPreview.visible=false; renderAll()">닫기</button>
          </div>
        </div>
        <textarea class="input" rows="7" readonly>${escHtml(dataExportPreview.text)}</textarea>
      </div>
    ` : ''}
    ${dataRestoreModal.visible ? `
      <div id="dataRestoreWrap" data-ref="dataRestoreWrap" class="edit-box">
        <div class="row-between" style="margin-bottom:var(--space-xs); gap:8px; flex-wrap:wrap;">
          <div class="chip-row">
            <strong>데이터 복구</strong>
            <button type="button" class="btn btn-sm ${dataRestoreModal.fmt === 'json' ? '' : 'btn-outline'}" onclick="dataRestoreModal.fmt='json'; renderAll()">JSON</button>
            <button type="button" class="btn btn-sm ${dataRestoreModal.fmt === 'txt' ? '' : 'btn-outline'}" onclick="dataRestoreModal.fmt='txt'; renderAll()">TXT</button>
          </div>
          <button type="button" class="btn btn-sm btn-sub" onclick="dataRestoreModal.visible=false; renderAll()">닫기</button>
        </div>
        <div class="field-group">
          <label class="field-label" for="dataRestoreTa">${dataRestoreModal.fmt === 'txt' ? '텍스트 백업/로그 붙여넣기 (파이프 구분 거래내역 복구)' : '전체 백업 JSON 붙여넣기 (신규 필드 자동 호환)'}</label>
          <textarea class="input" id="dataRestoreTa" data-ref="dataRestoreTa" rows="5" oninput="dataRestoreModal.text=this.value" placeholder="${dataRestoreModal.fmt === 'txt' ? '2026-12-17 19:23 | 수입 | 입출금 | 4원 | 체크카드 복권 당첨' : '{"pools":[...],"groceries":[...]}'}">${escHtml(dataRestoreModal.text || '')}</textarea>
        </div>
        <div class="action-bar">
          <div class="action-bar-left"><button type="button" class="btn btn-sm btn-danger" onclick="dataRestoreModal.text=''; const ta=document.querySelector('[data-ref=dataRestoreTa]'); if(ta) ta.value='';">비우기</button></div>
          <div class="action-bar-right">
            <button type="button" class="btn btn-sm btn-sub" onclick="dataRestoreModal.visible=false; renderAll()">취소</button>
            <button type="button" class="btn btn-sm" onclick="executeDataRestore()">${dataRestoreModal.fmt === 'txt' ? 'TXT 복구 실행' : 'JSON 복구 실행'}</button>
          </div>
        </div>
      </div>
    ` : ''}
  `);

  cards['data-logs'] = renderDataSectionCard('logs', 'data-logs', '거래내역', l => `
    <span class="badge ${l.type === '수입' ? 'badge-ok' : 'badge-neutral'}">${l.type}</span>
    <span class="muted">${l.date}${l.time ? ' ' + escHtml(formatTimeToMin(l.time)) : ''}</span>
    <strong>${escHtml(l.desc)}</strong>
    <span class="muted">(${escHtml(l.method)})</span>
    <span class="num-tabular">${fmtWon(l.amount)}</span>
  `);
  cards['data-reservations'] = renderDataSectionCard('reservations', 'data-reservations', '예약 내역', r => {
    const crdPoolByName = !r.crdPoolId ? (state.pools || []).find(p => p.type === 'crd' && p.name === r.poolName) : null;
    const cardCycleKind = (crdPoolByName && !r.executed && typeof getCrdReservationCycleKind === 'function')
      ? getCrdReservationCycleKind(r, crdPoolByName)
      : '';
    const accumBadge = r.crdLinkRole === 'accum'
      ? (r.crdCycleKind === 'next'
        ? '<span class="badge badge-neutral">차기누계연동</span>'
        : '<span class="badge badge-info">당기누계연동</span>')
      : (r.crdLinkRole === 'settle' ? '<span class="badge badge-danger">청구확정</span>' : '');
    const cardCycleBadge = cardCycleKind === 'current'
      ? '<span class="badge badge-info">당기카드반영</span>'
      : (cardCycleKind === 'next' ? '<span class="badge badge-neutral">차기카드반영</span>' : '');
    const accumBreakdown = (r.crdLinkRole === 'accum' && !r.executed)
      ? `<span class="muted" style="font-size:0.78rem;">(거래 ${(Number(r.crdLogSum) || 0).toLocaleString('ko-KR')} + 예약 ${(Number(r.crdResSum) || 0).toLocaleString('ko-KR')})</span>`
      : '';
    return `
      <span class="badge ${r.executed ? 'badge-ok' : (crdPoolByName ? 'badge-info' : (r.includeInReserve ? 'badge-warn' : 'badge-neutral'))}">${r.executed ? '집행완료' : (crdPoolByName ? '카드청구합산' : (r.includeInReserve ? '예약금 포함' : '제외'))}</span>
      ${accumBadge}${cardCycleBadge}
      <span class="muted">${escHtml(r.date)}</span>
      <strong>${escHtml(r.title)}</strong>
      <span class="muted">(${escHtml(r.poolName)})</span>
      <span class="num-tabular">${fmtWon(r.amount)}</span>
      ${accumBreakdown}
      ${isAdmin() && !r.executed ? `
        <span class="chip-row" style="margin-left:auto;">
          <button type="button" class="btn btn-sm" onclick="executeReservationItem('${r.id}', event)">집행</button>
        </span>
      ` : ''}
    `;
  });
  cards['data-recurring'] = renderDataSectionCard('recurring', 'data-recurring', '반복 예약·고정비', r => `
    <span class="badge ${r.active !== false ? 'badge-info' : 'badge-neutral'}">${escHtml(r.cycle)}</span>
    ${r.bizDayRule && r.bizDayRule !== 'none' ? `<span class="badge badge-warn">${r.bizDayRule === 'next' ? '다음영업일' : '이전영업일'}</span>` : ''}
    ${r.active === false ? '<span class="badge badge-neutral">중지</span>' : ''}
    <strong>${escHtml(r.title)}</strong>
    ${r.category ? `<span class="badge badge-neutral">${escHtml(r.category)}</span>` : ''}
    <span class="muted">(${escHtml(r.poolName)}${r.time ? ' · ' + escHtml(r.time) : ''})</span>
    <span class="num-tabular">${fmtWon(r.amount)}</span>
  `);
  cards['data-pools'] = renderDataSectionCard('pools', 'data-pools', '멀티풀 (계좌·예산)', p => {
    if (p.type === 'crd' && typeof getCrdSplitSummary === 'function') {
      const s = getCrdSplitSummary(p);
      if (s) {
        return `
          <span class="badge badge-info">${escHtml(p.type)}</span>
          <strong>${escHtml(p.name)}</strong>
          <span class="muted" style="font-size:0.8rem;">당기(${escHtml(s.curPeriodLabel)}) <strong class="num-tabular">${fmtWon(s.curTotal)}</strong> | 차기(${escHtml(s.nextPeriodLabel)}) <strong class="num-tabular">${fmtWon(s.nextTotal)}</strong></span>
        `;
      }
    }
    return `
      <span class="badge badge-info">${escHtml(p.type)}</span>
      <strong>${escHtml(p.name)}</strong>
      <span class="num-tabular">${fmtWon(p.balance)}</span>
    `;
  });
  cards['data-groceries'] = renderDataSectionCard('groceries', 'data-groceries', '식자재·생활 재고', g => `
    <span class="badge badge-ok">${g.status}</span>
    <span class="badge badge-neutral">${g.storage}</span>
    <strong>${escHtml(g.name)}</strong>
    <span>${g.qtyNum}${escHtml(g.qtyUnit)}</span>
  `);
  cards['data-schedules'] = renderDataSectionCard('schedules', 'data-schedules', '일정 · 할일 · 메모', s => `
    <span class="badge badge-info">${escHtml(s.tag)}</span>
    <span class="muted">${escHtml(s.date || '상시')}</span>
    <strong>${escHtml(s.text)}</strong>
  `);

  container.innerHTML = state.cardOrder.data.map(id => cards[id] || '').join('');
}

function setRole(role) {
  state.role = role;
  persistState();
  renderAll();
  showToast(`권한 모드를 '${role}'으로 전환했습니다.`);
}

function copyShareUrl(mode) {
  const originBase = (window.location.origin && window.location.origin !== 'null')
    ? (window.location.origin + window.location.pathname)
    : 'household_manager.html';
  const shareStr = `${originBase}?mode=${mode}&doc=${encodeURIComponent(state.firebaseDocId || 'main')}`;
  copyTextSafe(shareStr, `${mode} 공유 URL`);
}


function resetSampleState(btn) {
  if (btn.dataset.armed !== 'true') {
    btn.dataset.armed = 'true';
    btn.textContent = '다시 누르면 샘플 초기화';
    setTimeout(() => { btn.dataset.armed = 'false'; btn.textContent = '샘플 데이터 초기화'; }, 3500);
    return;
  }
  state = (typeof isRealDataMode !== 'undefined' && isRealDataMode)
    ? normalizeState(createDefaultState())
    : createMockSandboxState();
  persistState();
  applyTheme();
  renderAll();
  showToast(isRealDataMode ? '초기 샘플 데이터로 복원했습니다.' : '체험용 목업 데이터를 초기 상태로 되돌렸습니다.');
}

function renderSettingsAuthCardHtml() {
  const snap = (typeof window !== 'undefined' && window.UnifiedAuth && typeof window.UnifiedAuth.getAuthSnapshot === 'function')
    ? window.UnifiedAuth.getAuthSnapshot()
    : { ready: false, user: null, access: { isAuthorizedRealData: false, modeLabel: '체험 모드 (목업)' }, projectId: 'gen-lang-client-0445661123' };

  const u = snap.user;
  const isReal = Boolean(snap.access && snap.access.isAuthorizedRealData);

  const statusBadge = !snap.ready
    ? '<span class="badge badge-neutral">인증 세션 확인 중…</span>'
    : (u
        ? (isReal
            ? '<span class="badge badge-ok">관리자 인증됨 · 실제 데이터 모드</span>'
            : '<span class="badge badge-warn">일반 계정 로그인됨 · 목업 체험 모드</span>')
        : '<span class="badge badge-neutral">비로그인 · 목업 체험 모드</span>');

  const userBoxesHtml = u ? `
    <div class="auth-detail-grid">
      <div class="auth-detail-box">
        <div class="auth-detail-label">이름 (Display Name)</div>
        <div class="auth-detail-val">${escHtml(u.displayName || '이름 미설정')}</div>
      </div>
      <div class="auth-detail-box">
        <div class="auth-detail-label">이메일 (Email)</div>
        <div class="auth-detail-val">${escHtml(u.email || '-')}</div>
      </div>
      <div class="auth-detail-box">
        <div class="auth-detail-label">사용자 고유 식별자 (UID)</div>
        <div class="auth-detail-val" style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:0.8rem;">${escHtml(u.uid)}</div>
      </div>
    </div>
  ` : `
    <div class="preview-strip" style="margin-bottom:var(--space-sm);">
      현재 로그인되어 있지 않습니다. 비로그인 또는 미등록 계정 상태에서는 <strong>목업(샘플) 데이터</strong>로 모든 기능을 안전하게 조작해 볼 수 있으며, 등록된 관리자 Google 계정으로 로그인하면 실제 데이터가 로드·저장됩니다.
    </div>
  `;

  const actionBtnsHtml = u ? `
    <button type="button" class="btn btn-sm btn-sub" onclick="copyAuthUid()">UID 복사</button>
    <button type="button" class="btn btn-sm btn-outline" onclick="loginWithGoogle({ prompt: 'select_account' })">다른 Google 계정 전환</button>
    <button type="button" class="btn btn-sm btn-danger" onclick="logoutGoogle()">로그아웃</button>
  ` : `
    <button type="button" class="btn btn-sm" onclick="loginWithGoogle()">Google 계정으로 로그인</button>
    <button type="button" class="btn btn-sm btn-sub" onclick="loginWithGoogleRedirect()">팝업 차단 시 리다이렉트 로그인</button>
  `;

  return `
    <div class="row-between" style="margin-bottom:var(--space-sm);">
      <div class="row" style="gap:8px;">
        ${statusBadge}
        <span class="muted" style="font-size:0.78rem;">프로젝트: ${escHtml(snap.projectId || 'gen-lang-client-0445661123')}</span>
      </div>
    </div>
    ${userBoxesHtml}
    <div class="row" style="gap:8px; flex-wrap:wrap;">
      ${actionBtnsHtml}
    </div>
    <div class="muted" style="font-size:0.78rem; margin-top:var(--space-sm);">
      확장 모듈(<code>js/auth.js</code>): 향후 Firestore 초대·권한 제어, Google Drive 백업(<code>drive.file</code>), Android/iOS 통합 인증 브릿지를 지원합니다.
    </div>
  `;
}

function renderSettingsTab() {
  const container = document.getElementById('stack-settings');
  if (!container) return;
  const cards = {};

  cards['set-auth'] = wrapCard(
    'settings',
    'set-auth',
    'Google 계정 & 인증 상태',
    '관리자 로그인 시 실제 데이터 활성화 · 비로그인/게스트는 안전한 목업 체험 모드 동작',
    renderSettingsAuthCardHtml()
  );

  cards['set-role'] = wrapCard('settings', 'set-role', '권한 모드 시뮬레이션 & 가족 공유 URL', '어드민 / 인터랙티브 / 뷰어 권한별 화면 동작 즉시 테스트', `
    <div class="row">
      <div class="field-group" style="width:240px;">
        <label class="field-label" for="roleModeSel">현재 권한 모드</label>
        <select class="input" id="roleModeSel" onchange="setRole(this.value)">
          <option value="admin" ${state.role === 'admin' ? 'selected' : ''}>어드민 (전체 편집 가능)</option>
          <option value="interactive" ${state.role === 'interactive' ? 'selected' : ''}>인터랙티브 (조회·필터·복사)</option>
          <option value="viewer" ${state.role === 'viewer' ? 'selected' : ''}>뷰어 (단순 열람 전용)</option>
        </select>
      </div>
      <button type="button" class="btn btn-outline" onclick="copyShareUrl('interactive')">가족 공유 URL (인터랙티브)</button>
      <button type="button" class="btn btn-sub" onclick="copyShareUrl('viewer')">가족 공유 URL (뷰어)</button>
      <button type="button" class="btn btn-danger" onclick="resetSampleState(this)">샘플 데이터 초기화</button>
    </div>
  `);

  cards['set-firebase'] = wrapCard('settings', 'set-firebase', 'Firebase 클라우드 연동 설정 (Spark 무료 플랜 밑그림)', '문서 ID 기반 가족 공유 및 클라우드 동기화 구성', `
    <div class="field-group">
      <label class="field-label" for="fbCfgTa">Firebase Config JSON</label>
      <textarea class="input" id="fbCfgTa" data-ref="fbCfgTa" rows="4">${escHtml(state.firebaseConfigText)}</textarea>
    </div>
    <div class="row" style="margin-top:var(--space-sm);">
      <div class="field-group" style="width:220px;">
        <label class="field-label" for="fbDocInp">Firestore 문서 ID</label>
        <input class="input input-sm" id="fbDocInp" data-ref="fbDocInp" value="${escHtml(state.firebaseDocId)}">
      </div>
      <span class="badge ${state.firebaseConnected ? 'badge-ok' : 'badge-neutral'}">${state.firebaseConnected ? '클라우드 연결됨(시뮬레이션)' : '앱 내부 영속 저장소 동작 중'}</span>
    </div>
    <div class="action-bar">
      <div class="action-bar-left">
        <button type="button" class="btn btn-sm btn-danger" onclick="state.firebaseConnected=false; persistState(); renderAll()">연결 해제(삭제)</button>
      </div>
      <div class="action-bar-right">
        <button type="button" class="btn btn-sm btn-sub" onclick="showToast('최신 스냅샷을 클라우드에서 불러왔습니다.')">클라우드 불러오기</button>
        <button type="button" class="btn btn-sm" onclick="toggleFirebaseSync()">${state.firebaseConnected ? '클라우드 업로드' : '연동 테스트 저장'}</button>
      </div>
    </div>
  `);

  container.innerHTML = state.cardOrder.settings.map(id => cards[id] || '').join('');
}


function openRecurringFromLog(logId, e) {
  if (e) e.stopPropagation();
  if (!isAdmin()) { showToast('어드민 권한에서만 반복 예약을 등록할 수 있습니다.'); return; }
  const log = (state.logs || []).find(x => x.id === logId);
  if (!log) return;
  cancelAllInlineEdits(true);
  logToRecurringDraft = extractRecurringDraftFromLog(log);
  renderAll();
}

function cycleLogToRecurringField(field, e) {
  if (e) e.stopPropagation();
  if (!logToRecurringDraft) return;
  const poolNames = state.pools.map(p => p.name);
  if (field === 'type') {
    logToRecurringDraft.type = logToRecurringDraft.type === '수입' ? '지출' : '수입';
  } else if (field === 'poolName') {
    logToRecurringDraft.poolName = cycleArrayValue(poolNames, logToRecurringDraft.poolName);
  } else if (field === 'cyclePreset') {
    const presets = ['monthly', 'weekly', 'biweekly', 'yearly', 'monthly_last'];
    logToRecurringDraft.cyclePreset = cycleArrayValue(presets, logToRecurringDraft.cyclePreset || 'monthly');
    logToRecurringDraft.cycle = formatCycleFromDate(logToRecurringDraft.baseDate || TODAY, logToRecurringDraft.cyclePreset);
  } else if (field === 'bizDayRule') {
    logToRecurringDraft.bizDayRule = cycleArrayValue(['none', 'next', 'prev'], logToRecurringDraft.bizDayRule || 'none');
  } else if (field === 'active') {
    logToRecurringDraft.active = !logToRecurringDraft.active;
  }
  renderAll();
}

function updateLogToRecurringBaseDate(val) {
  if (!logToRecurringDraft) return;
  logToRecurringDraft.baseDate = val || TODAY;
  if (logToRecurringDraft.cyclePreset) {
    logToRecurringDraft.cycle = formatCycleFromDate(logToRecurringDraft.baseDate, logToRecurringDraft.cyclePreset);
  }
  renderAll();
}

function renderLogToRecurringEditor(log) {
  const d = logToRecurringDraft;
  if (!d) return '';
  const presetLabels = { monthly: '매월(일자)', weekly: '매주(요일)', biweekly: '격주(요일)', yearly: '매년(월/일)', monthly_last: '매월 말일' };
  const bizLabels = { none: '미반영(해당일)', next: '다음 영업일(이월)', prev: '이전 영업일(선반영)' };
  return `
    <div class="inline-chip-editor" onclick="event.stopPropagation()">
      <div class="row-between" style="margin-bottom:var(--space-xs);">
        <strong style="font-size:0.86rem;">거래내역 → 반복예약 변환 등록</strong>
        <span class="muted" style="font-size:0.78rem;">추출된 기본값을 확인·수정한 뒤 저장하세요</span>
      </div>
      <div class="chip-fields-wrap">
        <label class="chip-field chip-input-wrap">
          <span class="chip-field-label">항목</span>
          <input class="chip-input chip-input-wide" value="${escHtml(d.title)}" placeholder="반복예약 항목명" oninput="logToRecurringDraft.title=this.value">
        </label>
        <label class="chip-field chip-input-wrap">
          <span class="chip-field-label">카테고리</span>
          <input class="chip-input" style="width:120px;" value="${escHtml(d.category)}" placeholder="예: 식비, 고정비" oninput="logToRecurringDraft.category=this.value">
        </label>
        <span class="chip-field chip-cycle" onclick="cycleLogToRecurringField('type', event)">
          <span class="chip-field-label">구분</span>
          <span class="chip-field-val">${escHtml(d.type)} ↻</span>
        </span>
        <span class="chip-field chip-cycle" onclick="cycleLogToRecurringField('poolName', event)">
          <span class="chip-field-label">결제수단</span>
          <span class="chip-field-val">${escHtml(d.poolName)} ↻</span>
        </span>
        <label class="chip-field chip-input-wrap">
          <span class="chip-field-label">금액</span>
          <input class="chip-input chip-input-num" type="number" value="${Number(d.amount) || 0}" oninput="logToRecurringDraft.amount=Number(this.value)||0">
        </label>
        <label class="chip-field chip-input-wrap">
          <span class="chip-field-label">결제일자</span>
          <input class="chip-input" type="date" value="${escHtml(d.baseDate)}" onchange="updateLogToRecurringBaseDate(this.value)">
        </label>
        <label class="chip-field chip-input-wrap">
          <span class="chip-field-label">결제시각</span>
          <input class="chip-input" type="time" value="${escHtml(d.time)}" oninput="logToRecurringDraft.time=this.value">
        </label>
        <span class="chip-field chip-cycle" onclick="cycleLogToRecurringField('cyclePreset', event)">
          <span class="chip-field-label">주기유형</span>
          <span class="chip-field-val">${presetLabels[d.cyclePreset] || '매월(일자)'} ↻</span>
        </span>
        <label class="chip-field chip-input-wrap">
          <span class="chip-field-label">반복주기</span>
          <input class="chip-input" style="width:105px;" value="${escHtml(d.cycle)}" placeholder="매월 17일" oninput="logToRecurringDraft.cycle=this.value">
        </label>
        <span class="chip-field chip-cycle" onclick="cycleLogToRecurringField('bizDayRule', event)">
          <span class="chip-field-label">영업일</span>
          <span class="chip-field-val">${bizLabels[d.bizDayRule] || '미반영(해당일)'} ↻</span>
        </span>
        <span class="chip-field chip-cycle" onclick="cycleLogToRecurringField('active', event)">
          <span class="chip-field-label">상태</span>
          <span class="chip-field-val">${d.active !== false ? '활성' : '중지'} ↻</span>
        </span>
      </div>
      <div class="action-bar">
        <div class="action-bar-left">
          <span class="muted" style="font-size:0.78rem;">원본: ${escHtml(log.date)}${log.time ? ' ' + escHtml(log.time) : ''} · ${escHtml(log.desc)}</span>
        </div>
        <div class="action-bar-right">
          <button type="button" class="btn btn-sm btn-sub" onclick="cancelAllInlineEdits(false); event.stopPropagation()">취소</button>
          <button type="button" class="btn btn-sm" onclick="saveRecurringFromLogDraft(event)">반복예약 저장</button>
        </div>
      </div>
    </div>
  `;
}

function saveRecurringFromLogDraft(e) {
  if (e) e.stopPropagation();
  if (!isAdmin()) { showToast('어드민 권한에서만 반복 예약을 등록할 수 있습니다.'); return; }
  if (!logToRecurringDraft) return;
  const res = createRecurringFromDraft(logToRecurringDraft);
  if (!res.ok) {
    if (res.reason === 'duplicate') {
      showToast(`이미 동일한 반복 예약(${res.rec.cycle} · ${res.rec.title})이 등록되어 있습니다.`);
    } else {
      showToast('반복 예약을 저장할 수 없습니다.');
    }
    return;
  }
  logToRecurringDraft = null;
  persistState();
  renderAll();
  showToast(`'${res.rec.title}' (${res.rec.cycle}) 반복 예약을 등록했습니다.`);
}

function createRecurringFromReservation(resId, e) {
  if (e) e.stopPropagation();
  if (!isAdmin()) { showToast('어드민 권한에서만 반복 예약을 생성할 수 있습니다.'); return; }
  if (typeof createRecurringFromReservationRecord !== 'function') return;
  const res = createRecurringFromReservationRecord(resId);
  if (!res.ok) {
    if (res.reason === 'duplicate') {
      showToast(`이미 동일한 반복 예약(${res.rec.cycle} · ${res.rec.title})이 등록되어 있습니다.`);
    } else {
      showToast('반복 예약을 생성할 수 없습니다.');
    }
    return;
  }
  persistState();
  renderAll();
  showToast(`'${res.rec.title}' (${res.rec.cycle}) 반복 예약을 생성했습니다.`);
}

function addReservationFromRecurring(recId, e) {
  if (e) e.stopPropagation();
  if (!isAdmin()) { showToast('어드민 권한에서만 개별 예약을 추가할 수 있습니다.'); return; }
  if (typeof manualAddReservationFromRecurring !== 'function') return;
  const res = manualAddReservationFromRecurring(recId);
  if (!res.ok) {
    showToast('추가할 수 있는 미래 주기의 개별 예약을 찾지 못했습니다.');
    return;
  }
  persistState();
  renderAll();
  if (res.alreadyFirst) {
    showToast(`${res.firstDisplayDate} 미래 예약이 이미 등록되어 있어 다음 주기(${res.displayDate}) 개별 예약을 추가했습니다.`);
  } else {
    showToast(`'${res.rec.title}' (${res.displayDate}) 개별 예약을 추가했습니다.`);
  }
}


function toggleLogsSortOrder(e) {
  if (e) e.stopPropagation();
  logsSortOrder = logsSortOrder === 'desc' ? 'asc' : 'desc';
  renderAll();
  showToast(logsSortOrder === 'desc' ? '거래내역을 최신순으로 정렬했습니다.' : '거래내역을 과거순으로 정렬했습니다.');
}

function openLogsDupCheck(e) {
  if (e) e.stopPropagation();
  const info = analyzeDuplicateLogs(state.logs);
  logsDupCheckPanel.visible = !logsDupCheckPanel.visible || info.duplicateCount > 0;
  renderAll();
  if (info.duplicateCount === 0) {
    showToast(`저장된 거래내역(${(state.logs || []).length}건) 중 중복된 내역이 없습니다.`);
  } else {
    showToast(`중복 거래내역 ${info.duplicateCount}건(${info.groups.length}개 그룹)이 감지되었습니다.`);
  }
}

function applyLogsDeduplicate(e) {
  if (e) e.stopPropagation();
  if (!isAdmin()) { showToast('어드민 권한에서만 정리할 수 있습니다.'); return; }
  const info = analyzeDuplicateLogs(state.logs);
  if (info.duplicateCount === 0) {
    showToast('정리할 중복 거래내역이 없습니다.');
    return;
  }
  if (!confirm(`중복된 거래내역 ${info.duplicateCount}건을 정리(삭제)하시겠습니까?\n각 그룹의 첫 번째 내역만 유지됩니다.`)) {
    return;
  }
  const { uniqueLogs, removedCount } = deduplicateLogsArray(state.logs);
  state.logs = uniqueLogs;
  if (typeof syncCrdReservations === 'function') syncCrdReservations();
  logsDupCheckPanel.visible = false;
  persistState();
  renderAll();
  showToast(`중복 거래내역 ${removedCount}건을 정리했습니다.`);
}


function isGroceryLogDesc(desc) {
  return /(장보기|마트|쿠팡|오아시스|컬리|트레이더스|코스트코|토스쇼핑)/.test(String(desc || ''));
}

function toggleLogGroceryDrawer(logId, e) {
  if (e) e.stopPropagation();
  if (logEditGroceryDrawer && logEditGroceryDrawer.logId === logId) {
    logEditGroceryDrawer = null;
    renderAll();
    return;
  }
  const log = (state.logs || []).find(l => l.id === logId);
  if (!log) return;
  const sDate = log.date || TODAY;
  logEditGroceryDrawer = {
    logId,
    stockedDate: sDate,
    bulkText: '',
    singleName: '',
    singleQtyNum: 1,
    singleQtyUnit: '개',
    singleStorage: '냉장',
    singleCategory: '신선',
    singlePrice: Number(log.amount) || 0,
    singleExpiry: addDays(sDate, 7)
  };
  renderAll();
}

function closeLogGroceryDrawer(e) {
  if (e) e.stopPropagation();
  logEditGroceryDrawer = null;
  renderAll();
}

function updateLogDrawerPreview() {
  if (!logEditGroceryDrawer) return;
  const ta = document.querySelector('[data-ref="logDrBulkTextarea"]');
  if (ta) logEditGroceryDrawer.bulkText = ta.value;
  const parsed = parseBulkGroceryText(logEditGroceryDrawer.bulkText, logEditGroceryDrawer.stockedDate, '', { excludeEquipment: true });
  const pv = document.querySelector('[data-ref="logDrBulkPreview"]');
  if (pv) {
    pv.textContent = parsed.length > 0
      ? `인식된 품목 ${parsed.length}건: ` + parsed.map(x => `${x.name}(${x.qtyNum}${x.qtyUnit}·${x.storage}·${x.category})`).join(', ')
      : '인식된 품목이 없습니다. 한 줄에 하나씩 입력해 주세요.';
  }
}

function saveLogDrawerBulkItems(e) {
  if (e) e.stopPropagation();
  if (!logEditGroceryDrawer) return;
  const parsed = parseBulkGroceryText(logEditGroceryDrawer.bulkText, logEditGroceryDrawer.stockedDate, '', { excludeEquipment: true });
  if (parsed.length === 0) { showToast('등록할 품목이 없습니다.'); return; }
  state.groceries.unshift(...parsed);
  logEditGroceryDrawer = null;
  persistState();
  renderAll();
  showToast(`장보기 거래 품목 ${parsed.length}건을 식자재 재고에 추가했습니다.`);
}

function saveLogDrawerSingleItem(e) {
  if (e) e.stopPropagation();
  if (!logEditGroceryDrawer) return;
  const nm = (logEditGroceryDrawer.singleName || '').trim();
  if (!nm) { showToast('개별 품목명을 입력해 주세요.'); return; }
  const sDate = logEditGroceryDrawer.stockedDate || TODAY;
  const nonFood = isNonFoodCategory(logEditGroceryDrawer.singleCategory);
  state.groceries.unshift({
    id: 'g_' + Date.now(),
    name: nm,
    qtyNum: Number(logEditGroceryDrawer.singleQtyNum) || 1,
    qtyUnit: logEditGroceryDrawer.singleQtyUnit || '개',
    initialQtyNum: Number(logEditGroceryDrawer.singleQtyNum) || 1,
    storage: logEditGroceryDrawer.singleStorage || '냉장',
    status: sDate > TODAY ? '배송중' : '입고중',
    category: logEditGroceryDrawer.singleCategory || '신선',
    stockedDate: sDate,
    expiryDate: nonFood ? '' : (logEditGroceryDrawer.singleExpiry || defaultExpiryByStorage(logEditGroceryDrawer.singleStorage || '냉장', sDate)),
    price: Number(logEditGroceryDrawer.singlePrice) || 0,
    buyCount: 1,
    isFoodCostTarget: !nonFood,
    updatedAt: TODAY + ' 12:00'
  });
  logEditGroceryDrawer = null;
  persistState();
  renderAll();
  showToast(`"${nm}" 품목을 식자재 재고에 추가했습니다.`);
}


const dataSortOrder = {
  logs: 'desc',
  reservations: 'desc',
  groceries: 'desc',
  schedules: 'desc'
};

function getDataSortOrder(type) {
  if (type === 'logs') return logsSortOrder;
  return dataSortOrder[type] || 'desc';
}

function toggleDataSortOrder(type, e) {
  if (e) e.stopPropagation();
  if (type === 'logs') {
    toggleLogsSortOrder(e);
    return;
  }
  const next = getDataSortOrder(type) === 'desc' ? 'asc' : 'desc';
  dataSortOrder[type] = next;
  renderAll();
  const labelMap = { reservations: '예약 내역', groceries: '식자재·생활 재고', schedules: '일정·메모' };
  showToast(`${labelMap[type] || type}을(를) ${next === 'desc' ? '최신순' : '과거순'}으로 정렬했습니다.`);
}

function jumpToDataSection(cardId) {
  switchTab('data');
  setTimeout(() => {
    const el = document.querySelector(`#stack-data [data-card-id="${cardId}"]`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 60);
}
