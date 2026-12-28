let groceryTabSortOrder = 'desc';
function toggleGroceryTabSortOrder(e) {
  if (e) e.stopPropagation();
  groceryTabSortOrder = groceryTabSortOrder === 'desc' ? 'asc' : 'desc';
  renderAll();
  showToast(groceryTabSortOrder === 'desc' ? '재고 목록을 입고일 최신순으로 정렬했습니다.' : '재고 목록을 입고일 과거순으로 정렬했습니다.');
}

function openGroceryAddMode(mode) {
  groceryInputMode = groceryInputMode === mode ? 'none' : mode;
  if (mode === 'chip') {
    groceryDraft = {
      name: '', qtyNum: 1, qtyUnit: '개', storage: '냉장', status: '입고중',
      category: '신선', stockedDate: TODAY, expiryDate: defaultExpiryByStorage('냉장', TODAY), price: 0
    };
  } else if (mode === 'equipment') {
    const eqCat = (state.itemCategories || []).find(c => c.kind === 'equipment');
    groceryDraft = {
      name: '', qtyNum: 1, qtyUnit: '개', storage: '', status: '입고중',
      category: eqCat ? eqCat.name : '조리기구', stockedDate: TODAY, expiryDate: '', price: 0
    };
  }
  renderAll();
}

function addDraftExpiryDays(days) {
  if (!groceryDraft) return;
  const base = groceryDraft.expiryDate || groceryDraft.stockedDate || TODAY;
  groceryDraft.expiryDate = addDays(base, days);
  renderAll();
}

function applyDefaultExpiryForDraft(storage) {
  if (!groceryDraft) return;
  if (isEquipmentCategory(groceryDraft.category)) {
    groceryDraft.storage = '';
    groceryDraft.expiryDate = '';
    renderAll();
    return;
  }
  groceryDraft.storage = storage || '냉장';
  if (!isNonFoodCategory(groceryDraft.category)) {
    groceryDraft.expiryDate = defaultExpiryByStorage(groceryDraft.storage, groceryDraft.stockedDate);
  } else {
    groceryDraft.expiryDate = '';
  }
  renderAll();
}

function saveChipGrocery() {
  if (!groceryDraft || !groceryDraft.name.trim()) {
    showToast('품목명을 입력해 주세요.');
    return;
  }
  const isEquip = isEquipmentCategory(groceryDraft.category);
  const nonFood = isNonFoodCategory(groceryDraft.category);
  const status = groceryDraft.status || (groceryDraft.stockedDate > TODAY ? '배송중' : '입고중');
  const storage = isEquip ? '' : (groceryDraft.storage || '냉장');
  const expiryDate = nonFood ? '' : groceryDraft.expiryDate;
  if (groceryEditingId) {
    const idx = state.groceries.findIndex(g => g.id === groceryEditingId);
    if (idx !== -1) {
      state.groceries[idx] = Object.assign({}, state.groceries[idx], groceryDraft, {
        storage,
        status,
        expiryDate,
        isFoodCostTarget: !nonFood,
        updatedAt: getCurrentTimestampSec()
      });
    }
    groceryEditingId = null;
    showToast('품목 정보를 수정했습니다.');
  } else {
    state.groceries.unshift(Object.assign({}, groceryDraft, {
      id: 'g_' + Date.now(),
      initialQtyNum: Number(groceryDraft.qtyNum) || 1,
      storage,
      status,
      expiryDate,
      buyCount: 1,
      isFoodCostTarget: !nonFood,
      updatedAt: getCurrentTimestampSec()
    }));
    groceryInputMode = 'none';
    showToast(isEquip ? '새 조리도구를 등록했습니다.' : '새 품목을 등록했습니다.');
  }
  groceryDraft = null;
  persistState();
  renderAll();
}

function deleteEditingGrocery() {
  if (!groceryEditingId) return;
  state.groceries = state.groceries.filter(g => g.id !== groceryEditingId);
  groceryEditingId = null;
  groceryDraft = null;
  persistState();
  renderAll();
  showToast('품목을 삭제했습니다.');
}

function saveBulkTextGroceries() {
  const ta = document.querySelector('[data-ref="grocBulkTextInp"]');
  const stockInp = document.querySelector('[data-ref="grocBulkStockInp"]');
  const statusSel = document.querySelector('[data-ref="grocBulkStatusSel"]');
  if (!ta) return;
  const items = parseBulkGroceryText(ta.value, stockInp ? stockInp.value : TODAY, statusSel ? statusSel.value : '');
  if (items.length === 0) { showToast('인식된 품목이 없습니다.'); return; }
  state.groceries.unshift(...items);
  groceryInputMode = 'none';
  persistState();
  renderAll();
  showToast(`${items.length}개 품목을 텍스트로 일괄 등록했습니다.`);
}

function saveBulkJsonGroceries() {
  const ta = document.querySelector('[data-ref="grocBulkJsonInp"]');
  if (!ta) return;
  try {
    const arr = JSON.parse(ta.value);
    if (!Array.isArray(arr)) throw new Error('배열 JSON 형식이 아닙니다.');
    const added = arr.map(x => {
      const cat = x.category || '신선';
      const nonFood = isNonFoodCategory(cat);
      const st = x.storage || '냉장';
      const sd = x.stockedDate || TODAY;
      return {
        id: 'g_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        name: String(x.name || '무제 품목').trim(),
        qtyNum: Number(x.qtyNum) || 1,
        qtyUnit: x.qtyUnit || '개',
        initialQtyNum: Number(x.initialQtyNum || x.qtyNum) || 1,
        storage: st,
        status: x.status || (sd > TODAY ? '배송중' : '입고중'),
        category: cat,
        stockedDate: sd,
        expiryDate: nonFood ? '' : (x.expiryDate || defaultExpiryByStorage(st, sd)),
        price: Number(x.price) || 0,
        buyCount: Number(x.buyCount) || 1,
        isFoodCostTarget: !nonFood,
        updatedAt: getCurrentTimestampSec()
      };
    });
    state.groceries.unshift(...added);
    groceryInputMode = 'none';
    persistState();
    renderAll();
    showToast(`${added.length}개 품목을 JSON으로 일괄 등록했습니다.`);
  } catch (e) {
    showToast('JSON 파싱 오류: ' + e.message);
  }
}

function toggleGrocerySelect(id) {
  if (selectedGroceryIds.has(id)) selectedGroceryIds.delete(id);
  else selectedGroceryIds.add(id);
  renderAll();
}

function bulkDeleteGroceries() {
  if (selectedGroceryIds.size === 0) { showToast('삭제할 품목을 먼저 체크해 주세요.'); return; }
  const cnt = selectedGroceryIds.size;
  state.groceries = state.groceries.filter(g => !selectedGroceryIds.has(g.id));
  selectedGroceryIds.clear();
  persistState();
  renderAll();
  showToast(`${cnt}개 품목을 일괄 삭제했습니다.`);
}

function applyPartialConsume(id, customAmount) {
  const item = state.groceries.find(g => g.id === id);
  if (!item) return;
  const curQty = Number(item.qtyNum) || 0;
  if (curQty <= 0) return;
  const useAmt = Math.min(curQty, Math.max(0.01, Number(customAmount) || 0));
  const baseQty = Number(item.initialQtyNum) || curQty;
  const ratioCost = (!isNonFoodCategory(item.category) && item.price > 0)
    ? Math.round((item.price * useAmt) / baseQty)
    : 0;

  const remain = Math.max(0, Number((curQty - useAmt).toFixed(2)));
  item.qtyNum = remain;
  if (remain <= 0) item.status = '소진';
  const ts = getCurrentTimestampSec();
  item.updatedAt = ts;

  state.consumptionLogs.unshift({
    id: 'cl_' + Date.now(),
    timestamp: ts,
    itemId: item.id,
    itemName: item.name,
    category: item.category,
    usedQty: `${useAmt}${item.qtyUnit} (${remain <= 0 ? '전량' : '부분'})`,
    cost: ratioCost,
    note: isNonFoodCategory(item.category) ? '비식비(생활/장비) 소진' : '홈쿡 식재료 소진'
  });

  partialUseId = null;
  partialAmountInput = '';
  persistState();
  renderAll();
  showToast(`${item.name} ${useAmt}${item.qtyUnit} 소진 기록 (${ratioCost > 0 ? '식비 ' + fmtWon(ratioCost) + ' 산출' : '식비 산출 제외'})`);
}

function changeGroceryStatus(id, nextStatus) {
  const item = state.groceries.find(g => g.id === id);
  if (!item) return;
  if (nextStatus === '소진' && item.status !== '소진' && item.qtyNum > 0) {
    applyPartialConsume(id, item.qtyNum);
    return;
  }
  item.status = nextStatus;
  if (nextStatus === '입고중' && item.qtyNum === 0) item.qtyNum = item.initialQtyNum || 1;
  persistState();
  renderAll();
}

function reorderItemClick(id) {
  const item = state.groceries.find(g => g.id === id);
  if (!item) return;
  const arrival = addDays(TODAY, 1);
  state.groceries.unshift({
    id: 'g_' + Date.now(),
    name: item.name,
    qtyNum: item.initialQtyNum || 1,
    qtyUnit: item.qtyUnit || '개',
    initialQtyNum: item.initialQtyNum || 1,
    storage: item.storage,
    status: '배송중',
    category: item.category,
    stockedDate: arrival,
    expiryDate: isNonFoodCategory(item.category) ? '' : defaultExpiryByStorage(item.storage, arrival),
    price: item.price || 0,
    buyCount: (Number(item.buyCount) || 1) + 1,
    isFoodCostTarget: !isNonFoodCategory(item.category),
    updatedAt: getCurrentTimestampSec()
  });
  persistState();
  renderAll();
  showToast(`'${item.name}' 재주문 (내일 입고 예정 · 배송중)으로 등록했습니다.`);
}

function addCustomCategory() {
  const nameInp = document.querySelector('[data-ref="newCatNameInp"]');
  const kindSel = document.querySelector('[data-ref="newCatKindSel"]');
  if (!nameInp || !nameInp.value.trim()) return;
  const name = nameInp.value.trim();
  if (state.itemCategories.some(c => c.name === name)) {
    showToast('이미 존재하는 유형명입니다.');
    return;
  }
  state.itemCategories.push({ name, kind: kindSel ? kindSel.value : 'food' });
  nameInp.value = '';
  persistState();
  renderAll();
  showToast(`품목 유형 '${name}'을(를) 추가했습니다.`);
}

function saveEditCategory(idx) {
  const nameInp = document.querySelector(`#editCatName_${idx}`);
  const kindSel = document.querySelector(`#editCatKind_${idx}`);
  if (!nameInp || !nameInp.value.trim()) return;
  const oldName = state.itemCategories[idx].name;
  const newName = nameInp.value.trim();
  state.itemCategories[idx] = { name: newName, kind: kindSel ? kindSel.value : 'food' };
  state.groceries.forEach(g => { if (g.category === oldName) g.category = newName; });
  editingCatIdx = null;
  persistState();
  renderAll();
  showToast(`유형 '${newName}'으로 수정했습니다.`);
}

function deleteCategory(idx) {
  const cat = state.itemCategories[idx];
  if (!cat) return;
  state.itemCategories.splice(idx, 1);
  editingCatIdx = null;
  persistState();
  renderAll();
  showToast(`유형 '${cat.name}'을(를) 삭제했습니다.`);
}

function buildAiExportPrompt() {
  const activeFoods = state.groceries.filter(g => g.status !== '소진' && !isNonFoodCategory(g.category) && g.category !== '조미료');
  const urgent = activeFoods.filter(g => {
    const d = diffDaysFromToday(g.expiryDate);
    return d !== null && d <= 5;
  }).sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  const seasonings = state.groceries.filter(g => g.status !== '소진' && g.category === '조미료');
  const equipments = state.groceries.filter(g => g.status !== '소진' && isEquipmentCategory(g.category));
  const reorders = state.groceries.filter(g => g.status === '소진' && (Number(g.buyCount) || 1) >= 2);

  const byStorage = { 냉동: [], 냉장: [], 냉장해동: [], 실온: [] };
  activeFoods.forEach(g => {
    if (!byStorage[g.storage]) byStorage[g.storage] = [];
    byStorage[g.storage].push(`${g.name} (${g.qtyNum}${g.qtyUnit}, ${g.status}${g.expiryDate ? ', ~' + g.expiryDate : ''})`);
  });

  const lines = [
    `[주방·생활 재고 현황 스냅샷 · 현재 시각 ${getCurrentTimestampMin()} · 최종 업데이트 ${formatTimestampToMin(state.lastUpdated)}]`,
    ``,
    `1. 기한 임박 우선 소진 품목 (5일 이내):`,
    urgent.length ? urgent.map(g => `- ${g.name} ${g.qtyNum}${g.qtyUnit} [${g.storage}] (기한: ${g.expiryDate})`).join('\n') : '- 해당 없음',
    ``,
    `2. 보관별 보유 식재료:`,
    ...Object.keys(byStorage).map(st => `- ${st}: ${byStorage[st].length ? byStorage[st].join(', ') : '없음'}`),
    ``,
    `3. 상시 보유 조미료/양념:`,
    seasonings.length ? seasonings.map(g => `- ${g.name}`).join('\n') : '- 등록된 조미료 없음',
    ``,
    `4. 보유 조리기구/장비:`,
    equipments.length ? equipments.map(g => `- ${g.name}`).join('\n') : '- 등록된 조리기구 없음',
    ``,
    `5. 반복 구입 소진 품목 (재주문 추천 후보):`,
    reorders.length ? reorders.map(g => `- ${g.name} (누적 ${g.buyCount}회 구매, 최근 ${fmtWon(g.price)})`).join('\n') : '- 추천 후보 없음',
    ``,
    `[AI 요청 프롬프트]`,
    `위 재고 목록과 보유 조리기구·조미료를 바탕으로:`,
    `1) 기한 임박 식재료를 우선 소진할 수 있는 오늘/내일 집밥 메뉴 3가지와 간단 레시피를 추천해 주세요.`,
    `2) 반복 구입 소진 품목 중 이번 주말 장보기로 재주문할 품목 조합과 장보기 예산을 제안해 주세요.`
  ];
  aiExportText = lines.join('\n');
  aiExportVisible = true;
  renderAll();
}


function openGroceryInlineEdit(id, e) {
  if (e) e.stopPropagation();
  if (!isAdmin()) return;
  const found = state.groceries.find(x => x.id === id);
  if (!found) return;
  cancelAllInlineEdits(true);
  groceryEditingId = id;
  groceryDraft = Object.assign({}, found);
  groceryInputMode = 'none';
  renderAll();
}

function cycleGroceryDraftField(field, e) {
  if (e) e.stopPropagation();
  if (!groceryDraft) return;
  if (field === 'storage') {
    const next = cycleArrayValue(['냉장', '냉동', '냉장해동', '실온'], groceryDraft.storage);
    applyDefaultExpiryForDraft(next);
    return;
  } else if (field === 'status') {
    groceryDraft.status = cycleArrayValue(['입고중', '배송중', '소진'], groceryDraft.status);
  } else if (field === 'category') {
    const cats = (state.itemCategories || []).filter(c => c.kind !== 'equipment').map(c => c.name);
    if (cats.length > 0) {
      groceryDraft.category = cycleArrayValue(cats, groceryDraft.category);
    }
    applyDefaultExpiryForDraft(groceryDraft.storage);
    return;
  }
  renderAll();
}

function toggleGrocerySelectAll(e) {
  if (e) e.stopPropagation();
  const filteredIds = state.groceries.filter(g => {
    if (groceryFilter.status === 'active' && g.status === '소진') return false;
    if (groceryFilter.status !== 'all' && groceryFilter.status !== 'active' && g.status !== groceryFilter.status) return false;
    if (groceryFilter.storage !== 'all' && g.storage !== groceryFilter.storage) return false;
    if (groceryFilter.category !== 'all' && g.category !== groceryFilter.category) return false;
    if (groceryFilter.search && !g.name.toLowerCase().includes(groceryFilter.search.toLowerCase())) return false;
    return true;
  }).map(g => g.id);
  const allSelected = filteredIds.length > 0 && filteredIds.every(id => selectedGroceryIds.has(id));
  if (allSelected) {
    selectedGroceryIds.clear();
    grocerySelectMode = false;
  } else {
    grocerySelectMode = true;
    filteredIds.forEach(id => selectedGroceryIds.add(id));
  }
  renderAll();
}

function renderChipFormHtml(isEdit) {
  if (!groceryDraft) return '';
  const isEquip = isEquipmentCategory(groceryDraft.category);
  const nonFood = isNonFoodCategory(groceryDraft.category);
  return `
    <div class="inline-chip-editor" onclick="event.stopPropagation()">
      <div class="chip-fields-wrap">
        <label class="chip-field chip-input-wrap">
          <span class="chip-field-label">${isEquip ? '도구명' : '품목명'}</span>
          <input class="chip-input chip-input-wide" value="${escHtml(groceryDraft.name)}" oninput="groceryDraft.name=this.value" placeholder="${isEquip ? '예: 스텐 프라이팬 28cm' : '예: 대패 삼겹살'}">
        </label>
        <label class="chip-field chip-input-wrap">
          <span class="chip-field-label">수량</span>
          <input class="chip-input" style="width:56px; text-align:right;" type="number" step="any" value="${groceryDraft.qtyNum}" oninput="groceryDraft.qtyNum=Number(this.value)||0">
        </label>
        <label class="chip-field chip-input-wrap">
          <span class="chip-field-label">단위</span>
          <input class="chip-input" style="width:44px;" value="${escHtml(groceryDraft.qtyUnit)}" oninput="groceryDraft.qtyUnit=this.value">
        </label>
        ${isEquip ? '' : `
          <span class="chip-field chip-cycle" onclick="cycleGroceryDraftField('storage', event)" title="터치하여 보관유형 순환">
            <span class="chip-field-label">보관</span>
            <span class="chip-field-val">${escHtml(groceryDraft.storage || '냉장')} ↻</span>
          </span>
        `}
        <span class="chip-field chip-cycle" onclick="cycleGroceryDraftField('status', event)" title="터치하여 상태 순환">
          <span class="chip-field-label">상태</span>
          <span class="chip-field-val">${escHtml(groceryDraft.status)} ↻</span>
        </span>
        ${isEquip ? `
          <span class="chip-field">
            <span class="chip-field-label">유형</span>
            <span class="chip-field-val">${escHtml(groceryDraft.category)}</span>
          </span>
        ` : `
          <span class="chip-field chip-cycle" onclick="cycleGroceryDraftField('category', event)" title="터치하여 품목유형 순환">
            <span class="chip-field-label">유형</span>
            <span class="chip-field-val">${escHtml(groceryDraft.category)} ↻</span>
          </span>
        `}
        <label class="chip-field chip-input-wrap">
          <span class="chip-field-label">가격</span>
          <input class="chip-input chip-input-num" type="number" value="${groceryDraft.price}" oninput="groceryDraft.price=Number(this.value)||0">
        </label>
        <label class="chip-field chip-input-wrap">
          <span class="chip-field-label">입고일</span>
          <input class="chip-input" type="date" value="${escHtml(groceryDraft.stockedDate)}" onchange="groceryDraft.stockedDate=this.value; if(this.value>TODAY)groceryDraft.status='배송중'; applyDefaultExpiryForDraft(groceryDraft.storage)">
        </label>
        ${isEquip ? '' : (nonFood ? '<span class="chip-field"><span class="chip-field-label">소비기한</span><span class="chip-field-val">비식비 제외</span></span>' : `
          <label class="chip-field chip-input-wrap">
            <span class="chip-field-label">기한</span>
            <input class="chip-input" type="date" value="${escHtml(groceryDraft.expiryDate)}" oninput="groceryDraft.expiryDate=this.value">
          </label>
          <button type="button" class="btn btn-sm btn-outline" onclick="addDraftExpiryDays(1)">+1일</button>
          <button type="button" class="btn btn-sm btn-outline" onclick="addDraftExpiryDays(7)">+7일</button>
          <button type="button" class="btn btn-sm btn-outline" onclick="addDraftExpiryDays(30)">+30일</button>
          <button type="button" class="btn btn-sm btn-sub" onclick="groceryDraft.expiryDate=''; renderAll()">기한비움</button>
        `)}
      </div>
      <div class="action-bar">
        <div class="action-bar-left">
          ${isEdit ? `<button type="button" class="btn btn-sm btn-danger" onclick="deleteEditingGrocery()">삭제</button>` : ''}
        </div>
        <div class="action-bar-right">
          <button type="button" class="btn btn-sm btn-sub" onclick="groceryEditingId=null; groceryInputMode='none'; groceryDraft=null; renderAll()">취소</button>
          <button type="button" class="btn btn-sm" onclick="saveChipGrocery()">저장</button>
        </div>
      </div>
    </div>
  `;
}

function renderGroceryTab() {
  const container = document.getElementById('stack-grocery');
  if (!container) return;
  const cards = {};

  const activeCnt = state.groceries.filter(g => g.status === '입고중').length;
  const shippingCnt = state.groceries.filter(g => g.status === '배송중').length;
  const consumedCnt = state.groceries.filter(g => g.status === '소진').length;
  const urgentCnt = state.groceries.filter(g => {
    if (g.status === '소진' || isNonFoodCategory(g.category)) return false;
    const d = diffDaysFromToday(g.expiryDate);
    return d !== null && d <= 3;
  }).length;

  // 1) 요약 및 품목 유형 관리
  const catListHtml = showCatManager ? `
    <div class="edit-box">
      <div class="field-label" style="margin-bottom:var(--space-xs);">품목/식품 유형 사용자 지정 관리</div>
      <div class="row" style="margin-bottom:var(--space-sm);">
        <div class="field-group" style="flex:1; min-width:140px;">
          <label class="field-label" for="newCatNameInp">새 유형명</label>
          <input class="input input-sm" id="newCatNameInp" data-ref="newCatNameInp" placeholder="예: 반찬, 베이커리">
        </div>
        <div class="field-group" style="width:150px;">
          <label class="field-label" for="newCatKindSel">성격</label>
          <select class="input input-sm" id="newCatKindSel" data-ref="newCatKindSel">
            <option value="food">일반 식재료</option>
            <option value="seasoning">조미료/양념</option>
            <option value="equipment">조리기구(영구/비식비)</option>
            <option value="supply">생활소모품(비식비)</option>
          </select>
        </div>
        <button type="button" class="btn btn-sm" onclick="addCustomCategory()">유형 추가</button>
      </div>
      ${state.itemCategories.map((c, idx) => {
        if (editingCatIdx === idx) {
          return `
            <div class="edit-box" style="margin-top:var(--space-xs);">
              <div class="row">
                <div class="field-group" style="flex:1;">
                  <label class="field-label" for="editCatName_${idx}">유형명</label>
                  <input class="input input-sm" id="editCatName_${idx}" value="${escHtml(c.name)}">
                </div>
                <div class="field-group" style="width:160px;">
                  <label class="field-label" for="editCatKind_${idx}">성격</label>
                  <select class="input input-sm" id="editCatKind_${idx}">
                    <option value="food" ${c.kind === 'food' ? 'selected' : ''}>일반 식재료</option>
                    <option value="seasoning" ${c.kind === 'seasoning' ? 'selected' : ''}>조미료/양념</option>
                    <option value="equipment" ${c.kind === 'equipment' ? 'selected' : ''}>조리기구</option>
                    <option value="supply" ${c.kind === 'supply' ? 'selected' : ''}>생활소모품</option>
                  </select>
                </div>
              </div>
              <div class="action-bar">
                <div class="action-bar-left"><button type="button" class="btn btn-sm btn-danger" onclick="deleteCategory(${idx})">삭제</button></div>
                <div class="action-bar-right">
                  <button type="button" class="btn btn-sm btn-sub" onclick="editingCatIdx=null; renderAll()">취소</button>
                  <button type="button" class="btn btn-sm" onclick="saveEditCategory(${idx})">저장</button>
                </div>
              </div>
            </div>
          `;
        }
        return `
          <div class="list-row">
            <div class="list-main">
              <strong>${escHtml(c.name)}</strong>
              <span class="badge badge-neutral">${c.kind === 'equipment' ? '조리기구·영구' : c.kind === 'supply' ? '생활소모품·비식비' : c.kind === 'seasoning' ? '조미료' : '식재료'}</span>
            </div>
            <button type="button" class="btn btn-sm btn-sub" onclick="editingCatIdx=${idx}; renderAll()">수정</button>
          </div>
        `;
      }).join('')}
    </div>
  ` : '';

  cards['groc-overview'] = wrapCard('grocery', 'groc-overview', '주방·생활 재고 현황', '식재료 · 조미료 · 영구 조리기구 · 생활소모품 통합 관리', `
    <div class="kpi-grid-2col">
      <div class="kpi-tile" data-status="ok">
        <div class="kpi-label">입고중 보유</div>
        <div class="kpi-value">${activeCnt}개</div>
      </div>
      <div class="kpi-tile" data-status="info">
        <div class="kpi-label">배송중 (입고 예정)</div>
        <div class="kpi-value">${shippingCnt}개</div>
      </div>
      <div class="kpi-tile" data-status="${urgentCnt > 0 ? 'alert' : 'ok'}">
        <div class="kpi-label">3일 이내 기한 임박</div>
        <div class="kpi-value">${urgentCnt}개</div>
      </div>
      <div class="kpi-tile" data-status="warn">
        <div class="kpi-label">소진·품절 누적</div>
        <div class="kpi-value">${consumedCnt}개</div>
      </div>
    </div>
    ${catListHtml}
  `, `<button type="button" class="btn btn-sm btn-outline ${isViewer() ? 'viewer-hidden' : ''}" onclick="showCatManager=!showCatManager; renderAll()">${showCatManager ? '유형 관리 닫기' : '품목 유형 관리'}</button>`);

  // 2) 재주문 추천
  const reorderCandidates = state.groceries.filter(g => g.status === '소진' && (Number(g.buyCount) || 1) >= 2);
  const reorderLimit = 3;
  const visibleReorder = groceryReorderExpanded ? reorderCandidates : reorderCandidates.slice(0, reorderLimit);
  cards['groc-reorder'] = wrapCard('grocery', 'groc-reorder', '재주문 추천', '반복 구입 빈도가 높은 소진·품절 식재료를 바로 재주문 목록(배송중)에 담습니다', `
    ${reorderCandidates.length === 0 ? '<div class="muted">현재 반복 구입 품목 중 소진된 항목이 없습니다.</div>' : `
      <div class="chip-row">
        ${visibleReorder.map(g => `
          <div class="vir-item" style="flex:1; min-width:220px;">
            <div>
              <strong>${escHtml(g.name)}</strong>
              <div class="muted">누적 ${g.buyCount}회 구매 · 최근 ${fmtWon(g.price)} · ${g.storage}</div>
            </div>
            <button type="button" class="btn btn-sm ${isAdmin() ? '' : 'viewer-hidden'}" onclick="reorderItemClick('${g.id}')">재주문 담기</button>
          </div>
        `).join('')}
      </div>
      ${reorderCandidates.length > reorderLimit ? `
        <div style="margin-top:var(--space-sm); text-align:center;">
          <button type="button" class="btn btn-sm btn-outline" onclick="groceryReorderExpanded=!groceryReorderExpanded; renderAll()">
            ${groceryReorderExpanded ? `접기 (상위 ${reorderLimit}건만 보기)` : `더보기 (전체 ${reorderCandidates.length}건 펼치기)`}
          </button>
        </div>
      ` : ''}
    `}
  `);

  // 3) AI 요리·주문 추천용 내보내기
  cards['groc-ai'] = wrapCard('grocery', 'groc-ai', 'AI 요리·주문 추천용 현 상태 내보내기', '기한 임박 우선 소진 품목, 보관별 식재료, 조미료·조리기구, 재주문 후보를 프롬프트와 함께 구조화', `
    <div class="row">
      <button type="button" class="btn btn-sm" onclick="buildAiExportPrompt()">추천용 텍스트 생성</button>
      ${aiExportVisible ? `<button type="button" class="btn btn-sm btn-outline" onclick="copyTextSafe(aiExportText, 'AI 추천용 프롬프트')">클립보드 복사</button>` : ''}
    </div>
    ${aiExportVisible ? `
      <div class="field-group" style="margin-top:var(--space-sm);">
        <label class="field-label" for="aiExportTa">생성된 제미나이/AI 전달용 스냅샷</label>
        <textarea class="input" id="aiExportTa" rows="9" readonly>${escHtml(aiExportText)}</textarea>
      </div>
    ` : ''}
  `);

  // 4) 재고 목록 & 다중 입력
  let inputPanelHtml = '';
  if ((groceryInputMode === 'chip' || groceryInputMode === 'equipment') && !groceryEditingId) {
    inputPanelHtml = renderChipFormHtml(false);
  } else if (groceryInputMode === 'text') {
    inputPanelHtml = `
      <div class="edit-box">
        <div class="row">
          <div class="field-group" style="width:160px;">
            <label class="field-label" for="grocBulkStockInp">공통 입고(예정)일</label>
            <input class="input input-sm" type="date" id="grocBulkStockInp" data-ref="grocBulkStockInp" value="${TODAY}">
          </div>
          <div class="field-group" style="width:130px;">
            <label class="field-label" for="grocBulkStatusSel">기본 상태</label>
            <select class="input input-sm" id="grocBulkStatusSel" data-ref="grocBulkStatusSel">
              <option value="">날짜 자동판별</option>
              <option value="입고중">입고중</option>
              <option value="배송중">배송중</option>
            </select>
          </div>
        </div>
        <div class="field-group" style="margin-top:var(--space-sm);">
          <label class="field-label" for="grocBulkTextInp">텍스트 여러 건 입력 (띄어쓰기 품목명 · 수량 · 보관 · 가격 · +일수)</label>
          <textarea class="input" id="grocBulkTextInp" data-ref="grocBulkTextInp" rows="4" placeholder="국내산 대파 1단 냉장 2500원 +7일&#10;유기농 우유 900ml 냉장 3800원"></textarea>
        </div>
        <div class="action-bar">
          <div class="action-bar-left"><button type="button" class="btn btn-sm btn-danger" onclick="groceryInputMode='none'; renderAll()">삭제(초기화)</button></div>
          <div class="action-bar-right">
            <button type="button" class="btn btn-sm btn-sub" onclick="groceryInputMode='none'; renderAll()">취소</button>
            <button type="button" class="btn btn-sm" onclick="saveBulkTextGroceries()">여러 건 저장</button>
          </div>
        </div>
      </div>
    `;
  } else if (groceryInputMode === 'json') {
    inputPanelHtml = `
      <div class="edit-box">
        <div class="field-group">
          <label class="field-label" for="grocBulkJsonInp">JSON 배열 여러 건 입력</label>
          <textarea class="input" id="grocBulkJsonInp" data-ref="grocBulkJsonInp" rows="5">[{"name":"냉동 블루베리","qtyNum":500,"qtyUnit":"g","storage":"냉동","category":"과일","price":7900}]</textarea>
        </div>
        <div class="action-bar">
          <div class="action-bar-left"><button type="button" class="btn btn-sm btn-danger" onclick="groceryInputMode='none'; renderAll()">삭제(닫기)</button></div>
          <div class="action-bar-right">
            <button type="button" class="btn btn-sm btn-sub" onclick="groceryInputMode='none'; renderAll()">취소</button>
            <button type="button" class="btn btn-sm" onclick="saveBulkJsonGroceries()">JSON 일괄 저장</button>
          </div>
        </div>
      </div>
    `;
  }



  cards['groc-inventory'] = wrapCard('grocery', 'groc-inventory', '품목 등록 및 재고 목록', '보관 상태(배송중/입고중/소진) · 보관 유형(냉동/냉장/냉장해동/실온) 필터 및 일괄 작업', `
    <div class="row-between ${isAdmin() ? '' : 'viewer-hidden'}" style="margin-bottom:var(--space-sm);">
      <div class="chip-row">
        <button type="button" class="btn btn-sm" onclick="openGroceryAddMode('chip'); event.stopPropagation()">+ 개별 칩 입력</button>
        <button type="button" class="btn btn-sm btn-outline" onclick="openGroceryAddMode('equipment'); event.stopPropagation()">+ 조리도구 등록</button>
        <button type="button" class="btn btn-sm btn-outline" onclick="openGroceryAddMode('text')">텍스트 여러 건 입력</button>
        <button type="button" class="btn btn-sm btn-outline" onclick="openGroceryAddMode('json')">JSON 여러 건 입력</button>
        <button type="button" class="btn btn-sm btn-sub" onclick="toggleGrocerySelectAll(event)">${grocerySelectMode ? '선택 해제' : '전체선택'}</button>
      </div>
      ${selectedGroceryIds.size > 0 ? `<button type="button" class="btn btn-sm btn-danger" onclick="bulkDeleteGroceries()">선택 ${selectedGroceryIds.size}건 일괄 삭제</button>` : ''}
    </div>
    ${inputPanelHtml}
    <div class="row" style="margin-top:var(--space-sm); margin-bottom:var(--space-sm);">
      <div class="field-group" style="flex:1; min-width:160px;">
        <label class="field-label" for="grocSearchInp">품목 검색</label>
        <input class="input input-sm" id="grocSearchInp" value="${escHtml(groceryFilter.search)}" oncompositionstart="this._composing=true" oncompositionend="this._composing=false; groceryFilter.search=this.value; updateGroceryListOnly()" oninput="groceryFilter.search=this.value; updateGroceryListOnly()" placeholder="품목명 검색">
      </div>
      <div class="field-group" style="width:120px;">
        <label class="field-label" for="grocStatusSel">상태</label>
        <select class="input input-sm" id="grocStatusSel" onchange="groceryFilter.status=this.value; renderAll()">
          <option value="active" ${groceryFilter.status === 'active' ? 'selected' : ''}>보유/배송중</option>
          <option value="배송중" ${groceryFilter.status === '배송중' ? 'selected' : ''}>배송중만</option>
          <option value="입고중" ${groceryFilter.status === '입고중' ? 'selected' : ''}>입고중만</option>
          <option value="소진" ${groceryFilter.status === '소진' ? 'selected' : ''}>소진완료</option>
          <option value="all" ${groceryFilter.status === 'all' ? 'selected' : ''}>전체</option>
        </select>
      </div>
      <div class="field-group" style="width:120px;">
        <label class="field-label" for="grocStorageSel">보관유형</label>
        <select class="input input-sm" id="grocStorageSel" onchange="groceryFilter.storage=this.value; renderAll()">
          <option value="all" ${groceryFilter.storage === 'all' ? 'selected' : ''}>전체 보관</option>
          ${['냉동', '냉장', '냉장해동', '실온'].map(s => `<option value="${s}" ${groceryFilter.storage === s ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
      </div>
      <div class="field-group" style="width:130px;">
        <label class="field-label" for="grocCatSel">품목유형</label>
        <select class="input input-sm" id="grocCatSel" onchange="groceryFilter.category=this.value; renderAll()">
          <option value="all" ${groceryFilter.category === 'all' ? 'selected' : ''}>전체 유형</option>
          ${state.itemCategories.map(c => `<option value="${escHtml(c.name)}" ${groceryFilter.category === c.name ? 'selected' : ''}>${escHtml(c.name)}</option>`).join('')}
        </select>
      </div>
      <div class="chip-row" style="padding-top:18px;">
        <button type="button" class="btn btn-sm btn-outline" onclick="toggleGroceryTabSortOrder(event)">${groceryTabSortOrder === 'desc' ? '정렬: 최신순 ↓' : '정렬: 과거순 ↑'}</button>
      </div>
    </div>
    <div id="grocInventoryListWrap">${buildGroceryListSectionHtml()}</div>
  `);

  container.innerHTML = state.cardOrder.grocery.map(id => cards[id] || '').join('');
}

function buildGroceryListSectionHtml() {
  const filtered = state.groceries.filter(g => {
    if (groceryFilter.status === 'active' && g.status === '소진') return false;
    if (groceryFilter.status !== 'all' && groceryFilter.status !== 'active' && g.status !== groceryFilter.status) return false;
    if (groceryFilter.storage !== 'all' && g.storage !== groceryFilter.storage) return false;
    if (groceryFilter.category !== 'all' && g.category !== groceryFilter.category) return false;
    if (groceryFilter.search && !g.name.toLowerCase().includes(groceryFilter.search.toLowerCase())) return false;
    return true;
  }).sort((a, b) => {
    const da = String(a.stockedDate || '').trim() || '0000-00-00';
    const db = String(b.stockedDate || '').trim() || '0000-00-00';
    if (da !== db) return groceryTabSortOrder === 'asc' ? da.localeCompare(db) : db.localeCompare(da);
    if (a.expiryDate && b.expiryDate) return a.expiryDate.localeCompare(b.expiryDate);
    return 0;
  });

  const groceryLimit = 5;
  const forceExpandGrocery = groceryListExpanded || Boolean(groceryFilter.search) || Boolean(groceryEditingId);
  const visibleGroceries = forceExpandGrocery ? filtered : filtered.slice(0, groceryLimit);
  const listRowsHtml = filtered.length === 0
    ? '<div class="muted" style="padding:var(--space-md) 0;">조건에 맞는 품목이 없습니다.</div>'
    : visibleGroceries.map(g => {
        if (groceryEditingId === g.id && groceryDraft) {
          return renderChipFormHtml(true);
        }
        const nonFood = isNonFoodCategory(g.category);
        const dLeft = !nonFood ? diffDaysFromToday(g.expiryDate) : null;
        const expBadge = dLeft === null ? ''
          : dLeft < 0 ? `<span class="badge badge-danger">D+${Math.abs(dLeft)} 경과</span>`
          : dLeft === 0 ? `<span class="badge badge-danger">D-Day 오늘까지</span>`
          : dLeft <= 3 ? `<span class="badge badge-warn">D-${dLeft} (${g.expiryDate.slice(5)})</span>`
          : `<span class="badge badge-info">~${g.expiryDate.slice(5)}</span>`;
        const stCls = g.storage === '냉동' ? 'frozen' : g.storage === '냉장' ? 'fridge' : g.storage === '냉장해동' ? 'thaw' : 'room';
        const statusCls = g.status === '배송중' ? 'badge-info' : g.status === '소진' ? 'badge-neutral' : 'badge-ok';

        const partialBar = partialUseId === g.id ? `
          <div class="drawer-box" style="width:100%; margin-top:var(--space-xs);">
            <div class="row">
              <div class="field-group" style="width:130px;">
                <label class="field-label" for="partInp_${g.id}">사용량 (${escHtml(g.qtyUnit)})</label>
                <input class="input input-sm" type="number" step="any" id="partInp_${g.id}" value="${escHtml(partialAmountInput || '1')}" oninput="partialAmountInput=this.value">
              </div>
              <button type="button" class="btn btn-sm btn-outline" onclick="applyPartialConsume('${g.id}', ${Math.min(g.qtyNum, Math.max(1, Math.round(g.qtyNum * 0.5)))})">절반 소진</button>
              <button type="button" class="btn btn-sm" onclick="applyPartialConsume('${g.id}', partialAmountInput || '1')">차감 기록</button>
              <button type="button" class="btn btn-sm btn-sub" onclick="partialUseId=null; renderAll()">취소</button>
            </div>
          </div>
        ` : '';

        const hasActiveFilter = groceryFilter.status !== 'active' || groceryFilter.storage !== 'all' || groceryFilter.category !== 'all' || Boolean((groceryFilter.search || '').trim());
        const showCheckboxes = isAdmin() && (grocerySelectMode || hasActiveFilter || selectedGroceryIds.size > 0);
        return `
          <div class="list-row ${isAdmin() ? 'clickable-row' : ''}" ${isAdmin() ? `onclick="openGroceryInlineEdit('${g.id}', event)"` : ''}>
            <div class="list-main">
              ${showCheckboxes ? `<input type="checkbox" aria-label="${escHtml(g.name)} 선택" ${selectedGroceryIds.has(g.id) ? 'checked' : ''} onclick="event.stopPropagation()" onchange="toggleGrocerySelect('${g.id}')">` : ''}
              <span class="badge ${statusCls}">${g.status}</span>
              ${g.storage && !isEquipmentCategory(g.category) ? `<span class="badge badge-${stCls}">${escHtml(g.storage)}</span>` : ''}
              <span class="badge badge-neutral">${escHtml(g.category)}</span>
              <strong class="${g.status === '소진' ? 'strike' : ''}">${escHtml(g.name)}</strong>
              <span class="num-tabular">${g.qtyNum}${escHtml(g.qtyUnit)}</span>
              ${g.stockedDate ? `<span class="muted">입고 ${g.stockedDate.slice(5)}</span>` : ''}
              ${g.status !== '소진' ? expBadge : ''}
              ${g.price > 0 ? `<span class="muted">${fmtWon(g.price)}</span>` : ''}
              ${nonFood ? `<span class="badge badge-neutral">식비·알림 제외</span>` : ''}
            </div>
            <div class="row ${isAdmin() ? '' : 'viewer-hidden'}" onclick="event.stopPropagation()">
              ${g.status === '배송중' ? `<button type="button" class="btn btn-sm btn-outline" onclick="changeGroceryStatus('${g.id}', '입고중')">입고확인</button>` : ''}
              ${g.status !== '소진' && g.qtyNum > 0 ? `<button type="button" class="btn btn-sm btn-outline" onclick="partialUseId = partialUseId==='${g.id}' ? null : '${g.id}'; partialAmountInput='${g.qtyNum >= 100 ? Math.round(g.qtyNum / 2) : 1}'; renderAll()">부분소진</button>` : ''}
              ${g.status !== '소진' ? `<button type="button" class="btn btn-sm btn-sub" onclick="changeGroceryStatus('${g.id}', '소진')">전량소진</button>` : `<button type="button" class="btn btn-sm btn-sub" onclick="changeGroceryStatus('${g.id}', '입고중')">복원</button>`}
            </div>
            ${partialBar}
          </div>
        `;
      }).join('');
  return `
    <div>${listRowsHtml}</div>
    ${filtered.length > groceryLimit && !groceryFilter.search && !groceryEditingId ? `
      <div style="margin-top:var(--space-sm); text-align:center;">
        <button type="button" class="btn btn-sm btn-outline" onclick="groceryListExpanded=!groceryListExpanded; renderAll()">
          ${groceryListExpanded ? `접기 (상위 ${groceryLimit}건만 보기)` : `더보기 (전체 ${filtered.length}건 펼치기)`}
        </button>
      </div>
    ` : ''}
  `;
}

function updateGroceryListOnly() {
  const wrap = document.getElementById('grocInventoryListWrap');
  if (wrap) wrap.innerHTML = buildGroceryListSectionHtml();
}
