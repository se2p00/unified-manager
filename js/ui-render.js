function updateTimeStatusBanner() {
  const el = document.getElementById('timeStatusBanner');
  if (!el) return;
  const nowMin = getCurrentTimestampMin();
  const lastUpdMin = formatTimestampToMin(state && state.lastUpdated ? state.lastUpdated : getCurrentTimestampSec());
  el.textContent = `현재 시각 ${nowMin} · 최종 업데이트 ${lastUpdMin}`;
}

function renderAll() {
  const roleLabels = { admin: '어드민 (전체 편집)', interactive: '인터랙티브 (조회·필터)', viewer: '뷰어 (열람 전용)' };
  const roleBadge = document.getElementById('headerRoleBadge');
  if (roleBadge) roleBadge.textContent = `권한: ${roleLabels[state.role]}`;
  const periodBanner = document.getElementById('periodBanner');
  const sum = computeBudgetSummary();
  if (periodBanner) {
    if (periodEditMode) {
      periodBanner.classList.add('period-editing');
      periodBanner.innerHTML = `
        <span class="period-edit-inline">
          <span class="period-edit-label">예산 관리기간</span>
          <input type="date" class="input input-sm period-date-input" value="${escHtml(state.periodStart)}" aria-label="관리기간 시작일" onclick="event.stopPropagation()" onchange="updateBudgetPeriod(this.value, null)">
          <span>~</span>
          <input type="date" class="input input-sm period-date-input" value="${escHtml(state.periodEnd)}" aria-label="관리기간 종료일" onclick="event.stopPropagation()" onchange="updateBudgetPeriod(null, this.value)">
          <span class="muted">(잔여 ${sum.remainingDays}일 · 다시 터치하면 닫힘)</span>
        </span>
      `;
    } else {
      periodBanner.classList.remove('period-editing');
      periodBanner.textContent = `운영기간: ${state.periodStart} ~ ${state.periodEnd} (잔여 ${sum.remainingDays}일) · 터치하여 기간 수정`;
    }
    periodBanner.onclick = togglePeriodEditMode;
    periodBanner.title = periodEditMode ? '다시 터치하면 기본 표시로 돌아갑니다' : '터치하여 예산 관리기간 수정';
  }
  updateTimeStatusBanner();
  renderDashboardTab(sum);
  renderGroceryTab();
  renderAnalyticsTab();
  renderDataTab();
  renderSettingsTab();
}


function renderDashboardTab(sum) {
  const container = document.getElementById('stack-dashboard');
  if (!container) return;
  const cards = {};

  // 1) 4대 핵심 지표 (2열 그리드 유지)
  cards['dash-kpi'] = wrapCard('dashboard', 'dash-kpi', '핵심 예산 지표', '예산잔액 · 예약금 · 가용예산 · 하루예산 (2열 고정)', `
    <div class="kpi-grid-2col">
      <div class="kpi-tile" data-status="info">
        <div class="kpi-label">예산잔액</div>
        <div class="kpi-value">${fmtWon(sum.budgetBalance)}</div>
        <div class="kpi-note">예산 포함 풀 합계</div>
      </div>
      <div class="kpi-tile" data-status="warn">
        <div class="kpi-label">예약금</div>
        <div class="kpi-value">${fmtWon(sum.reservedFund)}</div>
        <div class="kpi-note">미집행 지출 예약 합계</div>
      </div>
      <div class="kpi-tile" data-status="${sum.availableBudget < 0 ? 'alert' : 'ok'}">
        <div class="kpi-label">가용예산</div>
        <div class="kpi-value ${sum.availableBudget < 0 ? 'val-negative' : 'val-positive'}">${fmtWon(sum.availableBudget)}</div>
        <div class="kpi-note">예산잔액 - 예약금</div>
      </div>
      <div class="kpi-tile" data-status="${sum.dailyBudget < 0 ? 'alert' : 'ok'}">
        <div class="kpi-label">하루예산 (잔여 ${sum.remainingDays}일)</div>
        <div class="kpi-value ${sum.dailyBudget < 0 ? 'val-negative' : ''}">${fmtWon(sum.dailyBudget)}</div>
        <div class="kpi-note">일일 권장 사용 한도</div>
      </div>
    </div>
  `);

  // 2) 간편 텍스트 거래 입력기 + 장보기 드로어
  let drawerHtml = '';
  if (quickDrawer) {
    drawerHtml = `
      <div class="drawer-box">
        <div class="row-between" style="margin-bottom:var(--space-sm);">
          <strong>구입 품목 입력 드로어 (${escHtml(quickDrawer.txDesc)} · ${fmtWon(quickDrawer.txAmount)})</strong>
          <button type="button" class="btn btn-sm btn-sub" onclick="closeQuickDrawer()">닫기</button>
        </div>
        <div class="row" style="margin-bottom:var(--space-sm);">
          <div class="field-group" style="width:170px;">
            <label class="field-label" for="drawerStockInput">입고(예정)일</label>
            <input class="input input-sm" type="date" id="drawerStockInput" value="${escHtml(quickDrawer.stockedDate)}" onchange="quickDrawer.stockedDate=this.value; updateDrawerPreview()">
          </div>
          <div class="field-group" style="flex:1; min-width:220px;">
            <label class="field-label" for="drawerBulkTextarea">여러 줄 텍스트 블록 일괄 입력</label>
            <textarea class="input" id="drawerBulkTextarea" data-ref="drawerBulkTextarea" rows="3" oninput="updateDrawerPreview()">${escHtml(quickDrawer.bulkText)}</textarea>
          </div>
        </div>
        <div class="preview-strip" id="drawerBulkPreview" data-ref="drawerBulkPreview"></div>
        <div class="row" style="margin-top:var(--space-sm); justify-content:flex-end;">
          <button type="button" class="btn btn-sm" onclick="saveDrawerBulkItems()">텍스트 블록 일괄 저장</button>
        </div>
        <div style="margin-top:var(--space-md); padding-top:var(--space-sm); border-top:1px dashed var(--outline-variant);">
          <div class="field-label" style="margin-bottom:var(--space-xs);">개별 품목 단건 추가</div>
          <div class="row">
            <div class="field-group" style="flex:1; min-width:130px;">
              <label class="field-label" for="drSingleName">품목명</label>
              <input class="input input-sm" id="drSingleName" value="${escHtml(quickDrawer.singleName)}" oninput="quickDrawer.singleName=this.value" placeholder="예: 애호박">
            </div>
            <div class="field-group" style="width:76px;">
              <label class="field-label" for="drSingleQty">수량</label>
              <input class="input input-sm" type="number" id="drSingleQty" value="${quickDrawer.singleQtyNum}" oninput="quickDrawer.singleQtyNum=this.value">
            </div>
            <div class="field-group" style="width:72px;">
              <label class="field-label" for="drSingleUnit">단위</label>
              <input class="input input-sm" id="drSingleUnit" value="${escHtml(quickDrawer.singleQtyUnit)}" oninput="quickDrawer.singleQtyUnit=this.value">
            </div>
            <div class="field-group" style="width:108px;">
              <label class="field-label" for="drSingleStorage">보관유형</label>
              <select class="input input-sm" id="drSingleStorage" onchange="quickDrawer.singleStorage=this.value; quickDrawer.singleExpiry=defaultExpiryByStorage(this.value, quickDrawer.stockedDate); renderAll()">
                ${['냉장', '냉동', '냉장해동', '실온'].map(s => `<option value="${s}" ${quickDrawer.singleStorage === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
            <div class="field-group" style="width:118px;">
              <label class="field-label" for="drSingleCat">품목유형</label>
              <select class="input input-sm" id="drSingleCat" onchange="quickDrawer.singleCategory=this.value">
                ${state.itemCategories.filter(c => c.kind !== 'equipment').map(c => `<option value="${escHtml(c.name)}" ${quickDrawer.singleCategory === c.name ? 'selected' : ''}>${escHtml(c.name)}</option>`).join('')}
              </select>
            </div>
            <div class="field-group" style="width:92px;">
              <label class="field-label" for="drSinglePrice">가격(원)</label>
              <input class="input input-sm" type="number" id="drSinglePrice" value="${quickDrawer.singlePrice}" oninput="quickDrawer.singlePrice=this.value">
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

  cards['dash-quick'] = wrapCard('dashboard', 'dash-quick', '간편 텍스트 거래 입력', '입력 형식에 막히지 않는 유연한 파서 (장보기·마트·쿠팡 입력 시 품목 드로어 자동 오픈)', `
    <div class="${isViewer() ? 'viewer-hidden' : ''}">
      <div class="row">
        <div class="field-group" style="flex:1; min-width:220px;">
          <label class="field-label" for="quickTxInput">거래 문구 (예: 입출금 4.5만 장보기 / 여러 건은 Shift+Enter 줄바꿈 또는 파이프(|) 로그 붙여넣기)</label>
          <textarea class="input" id="quickTxInput" data-ref="quickTxInput" rows="2" placeholder="입출금 4.5만 장보기" oninput="updateQuickPreview()" onkeydown="if(event.key==='Enter' && !event.shiftKey){event.preventDefault();submitQuickTx();}" style="resize:vertical; min-height:44px;"></textarea>
        </div>
        <button type="button" class="btn btn-outline" onclick="fillSampleGroceryTx()">장보기 샘플 채우기</button>
        <button type="button" class="btn" onclick="submitQuickTx()">거래 반영</button>
      </div>
      <div class="preview-strip" id="quickTxPreview" data-ref="quickTxPreview" style="display:none;"></div>
      ${drawerHtml}
    </div>
    ${isViewer() ? '<div class="muted">뷰어 모드에서는 거래 입력이 숨겨집니다.</div>' : ''}
  `);

  // 3) 다중 OVD (기준 계좌) & 연결 VIR (세부 예산) 현황 (카드형 + 터치 시 칩 변환 편집)
  const ovds = state.pools.filter(p => p.type === 'ovd');
  const otherPools = state.pools.filter(p => p.type !== 'ovd' && !((p.type === 'vir' || p.type === 'syn') && ovds.some(o => o.id === p.parentPoolId)));

  const renderDashPoolEditor = (isEdit) => {
    const d = dashPoolDraft;
    if (!d) return '';
    const limitOvds = ovds.filter(o => o.accountKind === 'limit');
    const parentTargetList = d.type === 'syn' ? limitOvds : ovds;
    const parentName = d.parentPoolId ? (parentTargetList.find(o => o.id === d.parentPoolId)?.name || '연결 안 함') : '연결 안 함';
    const synCandidates = state.pools.filter(p => p.type === 'syn' && p.id !== dashPoolEditId);
    const syncTargetLabel = d.syncPoolId === '__new_syn__'
      ? '새 동기화풀 자동 생성'
      : (d.syncPoolId ? (synCandidates.find(p => p.id === d.syncPoolId)?.name || '연결 안 함') : '연결 안 함');
    return `
      <div class="inline-chip-editor" onclick="event.stopPropagation()">
        <div class="chip-fields-wrap">
          <label class="chip-field chip-input-wrap">
            <span class="chip-field-label">계좌명</span>
            <input class="chip-input chip-input-wide" value="${escHtml(d.name)}" placeholder="계좌·예산명" oninput="dashPoolDraft.name=this.value">
          </label>
          <span class="chip-field chip-cycle" onclick="cycleDashPoolField('type', event)" title="터치하여 풀 유형 순환">
            <span class="chip-field-label">유형</span>
            <span class="chip-field-val">${POOL_TYPE_LABELS[d.type] || d.type} ↻</span>
          </span>
          <span class="chip-field chip-cycle" onclick="cycleDashPoolField('accountKind', event)" title="터치하여 계좌 구분 순환">
            <span class="chip-field-label">구분</span>
            <span class="chip-field-val">${POOL_KIND_LABELS[d.accountKind] || d.accountKind} ↻</span>
          </span>
          <span class="chip-field chip-cycle" onclick="cycleDashPoolField('includeInBudget', event)" title="터치하여 예산잔액 포함 여부 전환">
            <span class="chip-field-label">예산잔액</span>
            <span class="chip-field-val">${d.includeInBudget ? '포함' : '제외'} ↻</span>
          </span>
          ${(d.type === 'vir' || d.type === 'syn') ? `
            <span class="chip-field chip-cycle" onclick="cycleDashPoolField('parentPoolId', event)" title="${d.type === 'syn' ? '터치하여 여력 동기화할 한도 계좌 순환' : '터치하여 연결 기준계좌 순환'}">
              <span class="chip-field-label">${d.type === 'syn' ? '동기화계좌(ovd)' : '연결계좌'}</span>
              <span class="chip-field-val">${escHtml(parentName)} ↻</span>
            </span>
          ` : ''}
          <label class="chip-field chip-input-wrap">
            <span class="chip-field-label">잔액</span>
            <input class="chip-input chip-input-num" type="number" value="${Number(d.balance) || 0}" oninput="dashPoolDraft.balance=Number(this.value)||0">
          </label>
          ${d.type === 'ovd' && d.accountKind === 'limit' ? `
            <label class="chip-field chip-input-wrap">
              <span class="chip-field-label">한도</span>
              <input class="chip-input chip-input-num" type="number" value="${Number(d.creditLimit) || 0}" oninput="dashPoolDraft.creditLimit=Number(this.value)||0">
            </label>
            <span class="chip-field chip-cycle" onclick="cycleDashPoolField('syncPoolId', event)" title="가용출금여력을 양방향 동기화할 풀 선택">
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
                <input class="chip-input" style="width:46px;" type="number" min="1" max="31" value="${Number(d.billingStartDay) || 3}" oninput="dashPoolDraft.billingStartDay=Number(this.value)||1">
              </label>
              <label class="chip-field chip-input-wrap">
                <span class="chip-field-label">이용종료일</span>
                <input class="chip-input" style="width:46px;" type="number" min="1" max="31" value="${Number(d.billingEndDay) || 2}" oninput="dashPoolDraft.billingEndDay=Number(this.value)||1">
              </label>
              <label class="chip-field chip-input-wrap">
                <span class="chip-field-label">결제일</span>
                <input class="chip-input" style="width:46px;" type="number" min="1" max="31" value="${Number(d.paymentDay) || 16}" oninput="dashPoolDraft.paymentDay=Number(this.value)||1">
              </label>
              <span class="chip-field chip-cycle" onclick="cycleDashPoolField('adjustBusinessDay', event)" title="주말인 경우 다음 영업일로 이월 여부">
                <span class="chip-field-label">영업일반영</span>
                <span class="chip-field-val">${d.adjustBusinessDay !== false ? '반영(평일이월)' : '미반영'} ↻</span>
              </span>
              <span class="chip-field chip-cycle" onclick="cycleDashPoolField('paymentPoolId', event)" title="대금결제 시 차감될 연결 풀">
                <span class="chip-field-label">대금연결풀</span>
                <span class="chip-field-val">${escHtml(payPoolLabel)} ↻</span>
              </span>
            `;
          })() : ''}
        </div>
        <div class="action-bar">
          <div class="action-bar-left">
            ${isEdit ? `<button type="button" class="btn btn-sm btn-danger" onclick="deleteDashPool('${dashPoolEditId}', event)">삭제</button>` : ''}
          </div>
          <div class="action-bar-right">
            <button type="button" class="btn btn-sm btn-sub" onclick="cancelAllInlineEdits(false); event.stopPropagation()">취소</button>
            <button type="button" class="btn btn-sm" onclick="saveDashPool(event)">저장</button>
          </div>
        </div>
      </div>
    `;
  };

  const newPoolHtml = dashPoolEditId === '__new__' ? renderDashPoolEditor(false) : '';

  const ovdCardsHtml = ovds.map(ovd => {
    const linkedSyns = state.pools.filter(s => s.type === 'syn' && s.parentPoolId === ovd.id);
    const linkedVirs = state.pools.filter(v => v.type === 'vir' && v.parentPoolId === ovd.id);
    const virSum = linkedVirs.reduce((s, v) => s + (Number(v.balance) || 0), 0);
    const isLimit = ovd.accountKind === 'limit';
    const availCapacity = isLimit ? ((Number(ovd.creditLimit) || 0) + (Number(ovd.balance) || 0)) : (Number(ovd.balance) || 0);
    const effectiveRemain = availCapacity - virSum;
    const isEditingOvd = dashPoolEditId === ovd.id;
    const ovdIncluded = isPoolIncludedInBudget(ovd);
    return `
      <div class="ovd-card" data-pool-id="${escHtml(ovd.id)}" data-pool-group="ovd">
        ${isEditingOvd ? renderDashPoolEditor(true) : `
          <div class="${isAdmin() ? 'clickable-row' : ''}" ${isAdmin() ? `onclick="openDashPoolEdit('${ovd.id}', event)"` : ''} style="padding-top:4px; padding-bottom:4px;">
            <div class="row-between">
              <div>
                <span class="badge badge-info">기준 계좌 (ovd)</span>
                <strong style="margin-left:var(--space-xs);">${escHtml(ovd.name)}</strong>
              </div>
              <div class="chip-row">
                <span class="badge ${ovdIncluded ? 'badge-ok' : 'badge-neutral'}">${ovdIncluded ? '예산포함' : '예산제외'}</span>
                <span class="badge ${isLimit ? 'badge-warn' : 'badge-ok'}">${isLimit ? '한도 계좌' : '일반 계좌'}</span>
              </div>
            </div>
            <div style="margin-top:var(--space-sm); font-size:0.9rem;">
              <div>현재 계좌 잔액: <span class="num-tabular">${fmtWon(ovd.balance)}</span> ${isLimit ? `· 총 한도 <span class="num-tabular">${fmtWon(ovd.creditLimit)}</span>` : ''}</div>
              ${isLimit ? `<div>가용출금여력: <strong class="num-tabular">${fmtWon(availCapacity)}</strong>${linkedSyns.length ? ` <span class="muted">(${linkedSyns.map(s => escHtml(s.name)).join(', ')} 양방향 동기화)</span>` : ''}</div>` : ''}
              <div>세부 예산 편성 합계: <span class="num-tabular">${fmtWon(virSum)}</span></div>
              <div style="margin-top:2px;">
                ${isLimit ? '실효잔여한도' : '미편성 잔액'}:
                <strong class="num-tabular ${effectiveRemain < 0 ? 'val-negative' : 'val-positive'}">${fmtWon(effectiveRemain)}</strong>
              </div>
            </div>
          </div>
        `}
        ${linkedSyns.length > 0 ? `
          <div style="margin-top:var(--space-sm);">
            <div class="field-label">가용출금여력 양방향 동기화 풀 (syn)</div>
            ${linkedSyns.map(sp => {
              if (dashPoolEditId === sp.id) return renderDashPoolEditor(true);
              const spIncluded = isPoolIncludedInBudget(sp);
              return `
                <div class="vir-item ${isAdmin() ? 'clickable-row' : ''}" data-pool-id="${escHtml(sp.id)}" data-pool-group="syn-${escHtml(ovd.id)}" ${isAdmin() ? `onclick="openDashPoolEdit('${sp.id}', event)"` : ''}>
                  <span><span class="badge badge-info">syn · 양방향</span> ${escHtml(sp.name)} ${spIncluded ? '<span class="badge badge-ok" style="margin-left:4px;">예산포함</span>' : ''}</span>
                  <span class="num-tabular">${fmtWon(sp.balance)}</span>
                </div>
              `;
            }).join('')}
          </div>
        ` : ''}
        <div style="margin-top:var(--space-sm);">
          <div class="field-label">소속 세부 예산 (편성 풀·vir)</div>
          ${linkedVirs.length === 0 ? '<div class="muted">연결된 세부 예산 없음</div>' : linkedVirs.map(v => {
            if (dashPoolEditId === v.id) return renderDashPoolEditor(true);
            const vIncluded = isPoolIncludedInBudget(v);
            return `
              <div class="vir-item ${isAdmin() ? 'clickable-row' : ''}" data-pool-id="${escHtml(v.id)}" data-pool-group="vir-${escHtml(ovd.id)}" ${isAdmin() ? `onclick="openDashPoolEdit('${v.id}', event)"` : ''}>
                <span><span class="badge badge-neutral">vir</span> ${escHtml(v.name)} ${vIncluded ? '<span class="badge badge-ok" style="margin-left:4px;">예산포함</span>' : ''}</span>
                <span class="num-tabular">${fmtWon(v.balance)}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }).join('');

  const otherPoolsHtml = otherPools.length === 0 ? '' : `
    <div style="margin-top:var(--space-md);">
      <div class="field-label" style="margin-bottom:var(--space-xs);">기타 연결 풀 (페이머니 · 신용카드 · 미연결 예산)</div>
      <div class="pool-cards-grid">
        ${otherPools.map(p => {
          if (dashPoolEditId === p.id) return renderDashPoolEditor(true);
          let crdMeta = '';
          if (p.type === 'crd' && typeof getCrdSplitSummary === 'function') {
            const s = getCrdSplitSummary(p);
            if (s) {
              const payAccountLabel = s.payPool
                ? `${s.payPool.name}${s.payPoolParent ? ` [${s.payPoolParent.name} ${s.payPoolParent.type}]` : ''}`
                : '자동';
              const fmtDetail = (logSum, resSum, payShort) => {
                const body = (logSum !== 0 || resSum !== 0)
                  ? `거래 ${logSum.toLocaleString('ko-KR')} + 예약 ${resSum.toLocaleString('ko-KR')}`
                  : '내역 없음';
                return ` <span class="muted">(${body} / ${escHtml(payShort)} 연동)</span>`;
              };
              crdMeta = `
                <div style="font-size:0.77rem; margin-top:4px; line-height:1.45;">
                  <div><strong>당기(${escHtml(s.curPeriodLabel)})</strong> <span class="num-tabular">${fmtWon(s.curTotal)}</span>${fmtDetail(s.curLogSum, s.curResSum, s.curPayShort)}</div>
                  <div><strong>차기(${escHtml(s.nextPeriodLabel)})</strong> <span class="num-tabular">${fmtWon(s.nextTotal)}</span>${fmtDetail(s.nextLogSum, s.nextResSum, s.nextPayShort)}</div>
                  <div class="muted" style="font-size:0.73rem;">출금계좌: ${escHtml(payAccountLabel)} / 결제일: 매월 ${s.paymentDay}일${p.adjustBusinessDay !== false ? ' (영업일)' : ''}</div>
                </div>
              `;
            }
          }
          const pIncluded = isPoolIncludedInBudget(p);
          return `
            <div class="pool-card-item" data-pool-id="${escHtml(p.id)}" data-pool-group="other" data-pool-type="${escHtml(p.type)}" ${isAdmin() ? `onclick="openDashPoolEdit('${p.id}', event)"` : ''}>
              <div class="row-between">
                <div class="chip-row">
                  <span class="badge ${p.type === 'pay' ? 'badge-warn' : p.type === 'crd' ? 'badge-danger' : 'badge-neutral'}">${POOL_TYPE_LABELS[p.type] || p.type}</span>
                  <span class="badge ${pIncluded ? 'badge-ok' : 'badge-neutral'}">${pIncluded ? '예산포함' : '예산제외'}</span>
                </div>
                ${p.type === 'crd' ? '<span class="muted" style="font-size:0.76rem;">당기 · 차기 분리</span>' : `<span class="num-tabular">${fmtWon(p.balance)}</span>`}
              </div>
              <div style="margin-top:4px; font-weight:700;">${escHtml(p.name)}</div>
              ${crdMeta}
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;

  cards['dash-ovd'] = wrapCard('dashboard', 'dash-ovd', '기준 계좌(ovd) 및 세부 예산(vir) 연결 현황', '터치로 수정 · 길게 누르기 후 드래그로 풀 순서 변경 (어드민 전용)', `
    ${newPoolHtml}
    <div class="ovd-grid">${ovdCardsHtml}</div>
    ${otherPoolsHtml}
  `, `<button type="button" class="btn btn-sm ${isAdmin() ? '' : 'viewer-hidden'}" onclick="openDashPoolNew(event)">+ 새 풀 등록</button>`);

  // 4) 최근 거래, 출금 예정, 3일 이내 기한 임박 식재료 요약
  const recent3 = (typeof sortLogsByDateTime === 'function' ? sortLogsByDateTime(state.logs, 'desc') : state.logs).slice(0, 3);
  const upcomingRes = state.reservations.filter(r => !r.executed && r.type === '지출' && (Number(r.amount) || 0) > 0).slice(0, 3);
  const urgentItems = state.groceries.filter(g => {
    if (g.status === '소진' || isNonFoodCategory(g.category)) return false;
    const d = diffDaysFromToday(g.expiryDate);
    return d !== null && d <= 3;
  }).sort((a, b) => a.expiryDate.localeCompare(b.expiryDate)).slice(0, 3);

  cards['dash-summaries'] = wrapCard('dashboard', 'dash-summaries', '최근 거래 · 출금 예정 · 기한 임박 식재료', '3일 이내 소진이 필요한 식재료 최대 3건 요약', `
    <div class="three-col-split">
      <div>
        <div class="field-label" style="margin-bottom:var(--space-xs);">최근 거래 (3건)</div>
        ${recent3.map(l => `
          <div class="list-row">
            <div class="list-main">
              <span class="badge ${l.type === '수입' ? 'badge-ok' : 'badge-neutral'}">${l.type}</span>
              <span>${escHtml(l.desc)}</span>
            </div>
            <span class="num-tabular">${l.type === '수입' ? '+' : '-'}${fmtWon(l.amount)}</span>
          </div>
        `).join('')}
      </div>
      <div>
        <div class="field-label" style="margin-bottom:var(--space-xs);">다가오는 출금 예정</div>
        ${upcomingRes.map(r => `
          <div class="list-row">
            <div class="list-main">
              <span class="badge badge-warn">${escHtml(r.date)}</span>
              <span>${escHtml(r.title)}</span>
            </div>
            <span class="num-tabular">${fmtWon(r.amount)}</span>
          </div>
        `).join('')}
      </div>
      <div>
        <div class="row-between" style="margin-bottom:var(--space-xs);">
          <span class="field-label">기한 임박 식재료 (3일 이내)</span>
          <button type="button" class="btn btn-sm btn-outline" onclick="switchTab('grocery')">식자재 탭 바로가기</button>
        </div>
        ${urgentItems.length === 0 ? '<div class="muted">3일 이내 임박 품목이 없습니다.</div>' : urgentItems.map(g => {
          const d = diffDaysFromToday(g.expiryDate);
          return `
            <div class="list-row">
              <div class="list-main">
                <span class="badge ${d <= 1 ? 'badge-danger' : 'badge-warn'}">${d < 0 ? 'D+' + Math.abs(d) : (d === 0 ? 'D-Day' : 'D-' + d)}</span>
                <span>${escHtml(g.name)} (${g.qtyNum}${escHtml(g.qtyUnit)})</span>
              </div>
              <span class="badge badge-${g.storage === '냉동' ? 'frozen' : g.storage === '냉장' ? 'fridge' : g.storage === '냉장해동' ? 'thaw' : 'room'}">${g.storage}</span>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `);

  container.innerHTML = state.cardOrder.dashboard.map(id => cards[id] || '').join('');
  if (quickDrawer) updateDrawerPreview();
}


function toggleExcludedSubCat(key) {
  if (isViewer()) return;
  if (excludedSubCats.has(key)) excludedSubCats.delete(key);
  else excludedSubCats.add(key);
  renderAll();
}

function resetExcludedSubCats() {
  excludedSubCats.clear();
  renderAll();
}

function renderAnalyticsTab() {
  const container = document.getElementById('stack-analytics');
  if (!container) return;
  const cards = {};

  // 0) 전체 소비구조 분석 (대분류-소분류 기준 지출누계 및 상세 범주별 소비액)
  const cs = calculateCategorySummary(state, excludedSubCats);
  const exclCount = excludedSubCats.size;
  const exclSuffix = exclCount > 0 ? ` · ${exclCount}개 항목 제외` : '';
  const totalForShare = Math.max(1, cs.totalExpense);

  const catGroupsHtml = cs.groups.length === 0
    ? '<div class="muted">현재 기간 내 집계할 지출 로그가 없습니다. 거래 내용 끝에 <strong>(대분류-소분류)</strong> 형식으로 입력하면 자동 집계됩니다.</div>'
    : cs.groups.map(g => {
        const sharePct = cs.totalExpense > 0 ? Math.round((g.total / totalForShare) * 100) : 0;
        const subChipsHtml = g.subs.map(s => {
          const key = `${g.major}||${s.sub}`;
          const isExcl = excludedSubCats.has(key);
          const safeKey = escHtml(key).replace(/'/g, "\\'");
          return `<span class="chip chip-cat-sub ${isExcl ? 'chip-cat-excluded' : ''}" title="${isExcl ? '클릭하여 합계에 다시 포함' : '클릭하여 합계에서 제외'}" onclick="toggleExcludedSubCat('${safeKey}')">${escHtml(s.sub)} ${fmtWon(s.amount)}</span>`;
        }).join('');
        return `
          <div class="cat-group">
            <div class="cat-group-header">
              <span>${escHtml(g.major)} <span class="cat-group-share">${sharePct}%</span></span>
              <span class="num-tabular">${fmtWon(g.total)}</span>
            </div>
            <div class="cat-group-bar-track"><div class="cat-group-bar-fill" style="width:${Math.min(100, sharePct)}%"></div></div>
            <div class="cat-sub-chips">${subChipsHtml}</div>
          </div>
        `;
      }).join('');

  cards['ana-category-breakdown'] = wrapCard(
    'analytics',
    'ana-category-breakdown',
    '전체 소비구조 분석 (대분류 · 소분류)',
    `${state.periodStart} ~ ${state.periodEnd} · 지출 ${cs.expenseLogCount}건 합산${exclSuffix} (소분류 칩 터치 시 합계 제외/포함)`,
    `
      <div class="row-between" style="margin-bottom:var(--space-sm);">
        <span class="muted">거래 내용 끝 <code>(대규-장보기)</code>, <code>(사빈이-카페)</code>, <code>(공동생활비-고정비)</code> 형식 자동 집계</span>
        ${exclCount > 0 ? '<button type="button" class="btn btn-sm btn-outline" onclick="resetExcludedSubCats()">제외 초기화</button>' : ''}
      </div>
      <div class="cat-summary-grid">
        <div class="cat-stat">
          <div class="cat-stat-label">현지출 (기간 내)</div>
          <div class="cat-stat-val">${fmtWon(cs.totalExpense)}</div>
          <div class="cat-stat-sub">예산 내 ${fmtWon(cs.inBudgetExpense)} / 외 ${fmtWon(cs.outBudgetExpense)}</div>
        </div>
        <div class="cat-stat">
          <div class="cat-stat-label">생활비 (고정비 제외)</div>
          <div class="cat-stat-val">${fmtWon(cs.livingExpense)}</div>
          <div class="cat-stat-sub">일평균 ${fmtWon(cs.dailyLivingAvg)} (${cs.elapsedDays}일 경과)</div>
        </div>
        <div class="cat-stat">
          <div class="cat-stat-label">총 고정비</div>
          <div class="cat-stat-val">${fmtWon(cs.totalFixed)}</div>
          <div class="cat-stat-sub">완료 ${fmtWon(cs.spentFixed)} + 예약 ${fmtWon(cs.reservedFixed)}</div>
        </div>
      </div>
      <div>${catGroupsHtml}</div>
    `
  );

  // 카테고리 집계: 식자재 소진(홈쿡) 분리 산출 (조리기구·생활소모품 제외)
  const homecookCost = state.consumptionLogs
    .filter(c => !isNonFoodCategory(c.category))
    .reduce((s, c) => s + (Number(c.cost) || 0), 0);

  let eatOutCost = 0;
  let deliveryCost = 0;
  let groceryPurchaseCost = 0;
  let otherCost = 0;

  state.logs.filter(l => l.type === '지출').forEach(l => {
    if (/장보기/.test(l.desc)) groceryPurchaseCost += l.amount;
    else if (/배달/.test(l.desc)) deliveryCost += l.amount;
    else if (/외식|식사|점심|저녁/.test(l.desc)) eatOutCost += l.amount;
    else otherCost += l.amount;
  });

  const catRows = [
    { label: '식자재 소진(홈쿡)', amount: homecookCost, cls: 'homecook', note: '부분·전량 소진 원가 기반 (조리기구·생활소모품 제외)' },
    { label: '식사 · 외식', amount: eatOutCost, cls: '', note: '외식 지출 거래' },
    { label: '식사 · 배달', amount: deliveryCost, cls: 'warn', note: '배달 지출 거래' },
    { label: '생활 · 소모품 등', amount: otherCost, cls: '', note: '비식비 지출 거래' }
  ];
  const maxAmt = Math.max(1, ...catRows.map(r => r.amount), groceryPurchaseCost);

  cards['ana-kpis'] = wrapCard('analytics', 'ana-kpis', '식비 구조 비교 요약', '장보기 현금흐름(구입액)과 실제 주방 소진 원가(홈쿡)를 분리해 분석', `
    <div class="kpi-grid-2col">
      <div class="kpi-tile" data-status="ok">
        <div class="kpi-label">식자재 소진(홈쿡) 실소비</div>
        <div class="kpi-value">${fmtWon(homecookCost)}</div>
        <div class="kpi-note">소진 타임스탬프 로그 합산</div>
      </div>
      <div class="kpi-tile" data-status="warn">
        <div class="kpi-label">외식 · 배달 합계</div>
        <div class="kpi-value">${fmtWon(eatOutCost + deliveryCost)}</div>
        <div class="kpi-note">외식 ${fmtWon(eatOutCost)} + 배달 ${fmtWon(deliveryCost)}</div>
      </div>
      <div class="kpi-tile" data-status="info">
        <div class="kpi-label">장보기 총 구입액 (재고 전환)</div>
        <div class="kpi-value">${fmtWon(groceryPurchaseCost)}</div>
        <div class="kpi-note">소진 시 홈쿡 식비로 점진 반영</div>
      </div>
      <div class="kpi-tile" data-status="info">
        <div class="kpi-label">홈쿡 비중 (실제 식사 원가 중)</div>
        <div class="kpi-value">${Math.round((homecookCost / Math.max(1, homecookCost + eatOutCost + deliveryCost)) * 100)}%</div>
        <div class="kpi-note">식사/배달 대비 홈쿡 비율</div>
      </div>
    </div>
  `);

  cards['ana-cats'] = wrapCard('analytics', 'ana-cats', '카테고리별 지출 · 소진 원가 비교', '식자재 소진(홈쿡)은 식사·외식·배달과 별도 항목으로 집계', `
    ${catRows.map(r => `
      <div class="chart-bar-row">
        <div>
          <strong>${escHtml(r.label)}</strong>
          <div class="muted" style="font-size:0.75rem;">${escHtml(r.note)}</div>
        </div>
        <div class="chart-track"><div class="chart-fill ${r.cls}" style="width:${Math.min(100, Math.round((r.amount / maxAmt) * 100))}%"></div></div>
        <div class="num-tabular" style="text-align:right;">${fmtWon(r.amount)}</div>
      </div>
    `).join('')}
  `);

  const logLimit = 5;
  const visibleAnaLogs = analyticsLogsExpanded ? state.consumptionLogs : state.consumptionLogs.slice(0, logLimit);
  cards['ana-consumption-logs'] = wrapCard('analytics', 'ana-consumption-logs', '식자재 소진 타임스탬프 로그', '부분/전량 소진 시 자동 기록되는 식비 산출 이력 (조리기구·생활소모품은 0원 처리)', `
    ${visibleAnaLogs.map(c => `
      <div class="list-row">
        <div class="list-main">
          <span class="badge badge-info">${escHtml(formatTimestampToMin(c.timestamp))}</span>
          <span class="badge badge-neutral">${escHtml(c.category)}</span>
          <strong>${escHtml(c.itemName)}</strong>
          <span class="muted">${escHtml(c.usedQty)} · ${escHtml(c.note)}</span>
        </div>
        <span class="num-tabular">${c.cost > 0 ? fmtWon(c.cost) : '원가 제외'}</span>
      </div>
    `).join('')}
    ${state.consumptionLogs.length > logLimit ? `
      <div style="margin-top:var(--space-sm); text-align:center;">
        <button type="button" class="btn btn-sm btn-outline" onclick="analyticsLogsExpanded=!analyticsLogsExpanded; renderAll()">
          ${analyticsLogsExpanded ? `접기 (최신 ${logLimit}건만 보기)` : `더보기 (전체 ${state.consumptionLogs.length}건 펼치기)`}
        </button>
      </div>
    ` : ''}
  `);

  container.innerHTML = state.cardOrder.analytics.map(id => cards[id] || '').join('');
}

// Data Management Tab Helpers
function togglePeriodEditMode(e) {
  if (e) e.stopPropagation();
  if (!periodEditMode && !isAdmin()) {
    showToast('어드민 권한에서만 예산 관리기간을 수정할 수 있습니다.');
    return;
  }
  periodEditMode = !periodEditMode;
  renderAll();
}

function updateBudgetPeriod(newStart, newEnd) {
  if (!isAdmin()) return;
  let start = (newStart && /^\d{4}-\d{2}-\d{2}$/.test(newStart)) ? newStart : state.periodStart;
  let end = (newEnd && /^\d{4}-\d{2}-\d{2}$/.test(newEnd)) ? newEnd : state.periodEnd;
  if (start > end) {
    if (newStart) end = start;
    else start = end;
  }
  if (start === state.periodStart && end === state.periodEnd) return;
  state.periodStart = start;
  state.periodEnd = end;
  persistState();
  renderAll();
  showToast(`관리기간을 ${start} ~ ${end}로 바로 적용했습니다.`);
}

function openDashPoolNew(e) {
  if (e) e.stopPropagation();
  if (!isAdmin()) return;
  cancelAllInlineEdits(true);
  dashPoolEditId = '__new__';
  const firstOvd = state.pools.find(p => p.type === 'ovd');
  dashPoolDraft = {
    name: '',
    type: 'vir',
    accountKind: 'budget',
    balance: 0,
    creditLimit: 0,
    parentPoolId: firstOvd ? firstOvd.id : '',
    includeInBudget: false
  };
  renderAll();
}

function openDashPoolEdit(id, e) {
  if (e) e.stopPropagation();
  if (typeof justDraggedPool !== 'undefined' && justDraggedPool) return;
  if (!isAdmin()) return;
  const p = state.pools.find(x => x.id === id);
  if (!p) return;
  cancelAllInlineEdits(true);
  dashPoolEditId = id;
  const linkedSyn = p.type === 'ovd' ? state.pools.find(x => x.type === 'syn' && x.parentPoolId === p.id) : null;
  dashPoolDraft = Object.assign({
    creditLimit: 0,
    parentPoolId: '',
    syncPoolId: linkedSyn ? linkedSyn.id : '',
    billingStartDay: 3,
    billingEndDay: 2,
    paymentDay: 16,
    adjustBusinessDay: true,
    paymentPoolId: '',
    includeInBudget: isPoolIncludedInBudget(p),
    _origBalance: Number(p.balance) || 0,
    _origParentPoolId: p.parentPoolId || ''
  }, p);
  renderAll();
}

function cycleDashPoolField(field, e) {
  if (e) e.stopPropagation();
  if (!dashPoolDraft) return;
  if (field === 'type') {
    const next = cycleArrayValue(POOL_TYPES, dashPoolDraft.type);
    dashPoolDraft.type = next;
    if (next === 'ovd') {
      dashPoolDraft.accountKind = dashPoolDraft.accountKind === 'limit' ? 'limit' : 'normal';
      dashPoolDraft.parentPoolId = '';
    } else if (next === 'vir') {
      dashPoolDraft.accountKind = 'budget';
      if (!dashPoolDraft.parentPoolId) {
        const firstOvd = state.pools.find(p => p.type === 'ovd');
        dashPoolDraft.parentPoolId = firstOvd ? firstOvd.id : '';
      }
    } else if (next === 'syn') {
      dashPoolDraft.accountKind = 'budget';
      const limitOvd = state.pools.find(p => p.type === 'ovd' && p.accountKind === 'limit');
      dashPoolDraft.parentPoolId = limitOvd ? limitOvd.id : '';
    } else if (next === 'sub') {
      dashPoolDraft.accountKind = 'normal';
      dashPoolDraft.parentPoolId = '';
    } else if (next === 'pay') {
      dashPoolDraft.accountKind = 'budget';
      dashPoolDraft.parentPoolId = '';
    } else if (next === 'ind' || next === 'crd') {
      dashPoolDraft.accountKind = 'external';
      dashPoolDraft.parentPoolId = '';
    }
  } else if (field === 'accountKind') {
    dashPoolDraft.accountKind = cycleArrayValue(POOL_KINDS, dashPoolDraft.accountKind);
  } else if (field === 'includeInBudget') {
    dashPoolDraft.includeInBudget = !dashPoolDraft.includeInBudget;
  } else if (field === 'parentPoolId') {
    const ovdIds = state.pools
      .filter(p => p.type === 'ovd' && p.id !== dashPoolEditId && (dashPoolDraft.type !== 'syn' || p.accountKind === 'limit'))
      .map(p => p.id);
    ovdIds.push('');
    dashPoolDraft.parentPoolId = cycleArrayValue(ovdIds, dashPoolDraft.parentPoolId || '');
  } else if (field === 'syncPoolId') {
    const synIds = state.pools.filter(p => p.type === 'syn' && p.id !== dashPoolEditId).map(p => p.id);
    synIds.push('__new_syn__', '');
    dashPoolDraft.syncPoolId = cycleArrayValue(synIds, dashPoolDraft.syncPoolId || '');
  } else if (field === 'adjustBusinessDay') {
    dashPoolDraft.adjustBusinessDay = dashPoolDraft.adjustBusinessDay === false;
  } else if (field === 'paymentPoolId') {
    const payTargets = state.pools.filter(p => p.type !== 'crd' && p.id !== dashPoolEditId).map(p => p.id);
    payTargets.push('');
    dashPoolDraft.paymentPoolId = cycleArrayValue(payTargets, dashPoolDraft.paymentPoolId || '');
  }
  renderAll();
}

function saveDashPool(e) {
  if (e) e.stopPropagation();
  if (!dashPoolDraft || !String(dashPoolDraft.name || '').trim()) {
    showToast('계좌·예산명을 입력해 주세요.');
    return;
  }
  const clean = {
    name: String(dashPoolDraft.name).trim(),
    type: dashPoolDraft.type || 'vir',
    accountKind: dashPoolDraft.accountKind || 'budget',
    balance: Number(dashPoolDraft.balance) || 0,
    creditLimit: (dashPoolDraft.type === 'ovd' && dashPoolDraft.accountKind === 'limit') ? (Number(dashPoolDraft.creditLimit) || 0) : 0,
    parentPoolId: (dashPoolDraft.type === 'vir' || dashPoolDraft.type === 'syn') ? (dashPoolDraft.parentPoolId || '') : '',
    includeInBudget: Boolean(dashPoolDraft.includeInBudget)
  };
  if (clean.type === 'crd') {
    clean.billingStartDay = Math.max(1, Math.min(31, Number(dashPoolDraft.billingStartDay) || 3));
    clean.billingEndDay = Math.max(1, Math.min(31, Number(dashPoolDraft.billingEndDay) || 2));
    clean.paymentDay = Math.max(1, Math.min(31, Number(dashPoolDraft.paymentDay) || 16));
    clean.adjustBusinessDay = dashPoolDraft.adjustBusinessDay !== false;
    clean.paymentPoolId = dashPoolDraft.paymentPoolId || '';
  }
  let savedPool = null;
  if (dashPoolEditId === '__new__') {
    savedPool = Object.assign({ id: 'p_' + Date.now() }, clean);
    state.pools.push(savedPool);
    showToast('새 풀을 등록했습니다.');
  } else {
    const idx = state.pools.findIndex(p => p.id === dashPoolEditId);
    if (idx !== -1) {
      state.pools[idx] = Object.assign({}, state.pools[idx], clean);
      savedPool = state.pools[idx];
    }
    showToast('풀 정보를 저장했습니다.');
  }
  if (savedPool && savedPool.type === 'ovd' && savedPool.accountKind === 'limit') {
    const wantedSynId = dashPoolDraft.syncPoolId || '';
    state.pools.forEach(sp => {
      if (sp.type === 'syn' && sp.parentPoolId === savedPool.id && sp.id !== wantedSynId) {
        sp.parentPoolId = '';
      }
    });
    if (wantedSynId === '__new_syn__') {
      state.pools.push({
        id: 'p_syn_' + Date.now(),
        name: savedPool.name + ' 여력',
        type: 'syn',
        accountKind: 'budget',
        balance: getOvdAvailableCapacity(savedPool),
        creditLimit: 0,
        parentPoolId: savedPool.id,
        includeInBudget: true
      });
    } else if (wantedSynId) {
      const targetSyn = state.pools.find(sp => sp.id === wantedSynId);
      if (targetSyn) {
        targetSyn.type = 'syn';
        targetSyn.accountKind = 'budget';
        targetSyn.parentPoolId = savedPool.id;
      }
    }
    syncOvdAndSynPools(savedPool);
  } else if (savedPool && savedPool.type === 'syn' && savedPool.parentPoolId) {
    const parentOvd = state.pools.find(o => o.id === savedPool.parentPoolId && o.type === 'ovd' && o.accountKind === 'limit');
    if (parentOvd) {
      const parentChanged = dashPoolEditId === '__new__' || dashPoolDraft._origParentPoolId !== savedPool.parentPoolId;
      const balChanged = dashPoolEditId !== '__new__' && savedPool.balance !== dashPoolDraft._origBalance;
      if (parentChanged && !balChanged) {
        savedPool.balance = getOvdAvailableCapacity(parentOvd);
      } else {
        syncOvdAndSynPools(savedPool);
      }
    }
  }
  if (typeof syncCrdReservations === 'function') syncCrdReservations();
  dashPoolEditId = null;
  dashPoolDraft = null;
  persistState();
  renderAll();
}

function deleteDashPool(id, e) {
  if (e) e.stopPropagation();
  state.pools = state.pools.filter(p => p.id !== id);
  state.pools.forEach(p => {
    if (p.parentPoolId === id) p.parentPoolId = '';
  });
  dashPoolEditId = null;
  dashPoolDraft = null;
  persistState();
  renderAll();
  showToast('풀을 삭제했습니다.');
}
