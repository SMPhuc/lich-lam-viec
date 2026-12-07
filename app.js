(function () {
  'use strict';

  const STORAGE_KEY = 'doe_roster_store_v1';
  const DEFAULT_FOCUS_NORM = 'ly ngoc thong';

  const {
    parseCSV,
    parseRosterRows,
    normalizeText,
    formatDateVN,
    getWeekdayVN,
    classifyShift,
    formatShiftLabel
  } = window.RosterParser;

  // State
  let store = {
    rosters: [],
    focusNormName: DEFAULT_FOCUS_NORM
  };

  let viewYear = 2026;
  let viewMonth = 12; // 1-12
  let selectedISO = null;

  // DOM refs
  const focusPersonSelect = document.getElementById('focusPersonSelect');
  const focusPhoneBadge = document.getElementById('focusPhoneBadge');
  const currentMonthLabel = document.getElementById('currentMonthLabel');
  const prevMonthBtn = document.getElementById('prevMonthBtn');
  const nextMonthBtn = document.getElementById('nextMonthBtn');
  const todayBtn = document.getElementById('todayBtn');
  const uploadBtn = document.getElementById('uploadBtn');
  const manageBtn = document.getElementById('manageBtn');

  const statWorkDays = document.getElementById('statWorkDays');
  const statOffDays = document.getElementById('statOffDays');
  const statBreakdown = document.getElementById('statBreakdown');
  const activePeriods = document.getElementById('activePeriods');

  const calendarGrid = document.getElementById('calendarGrid');
  const detailDateTitle = document.getElementById('detailDateTitle');
  const detailWeekdayBadge = document.getElementById('detailWeekdayBadge');
  const detailMetaNote = document.getElementById('detailMetaNote');
  const focusDayCard = document.getElementById('focusDayCard');
  const colleagueSearch = document.getElementById('colleagueSearch');
  const roleFilter = document.getElementById('roleFilter');
  const sameShiftCount = document.getElementById('sameShiftCount');
  const sameShiftList = document.getElementById('sameShiftList');
  const otherShiftCount = document.getElementById('otherShiftCount');
  const otherShiftList = document.getElementById('otherShiftList');
  const offShiftCount = document.getElementById('offShiftCount');
  const offShiftList = document.getElementById('offShiftList');

  const uploadModal = document.getElementById('uploadModal');
  const manageModal = document.getElementById('manageModal');
  const dropZone = document.getElementById('dropZone');
  const fileInput = document.getElementById('fileInput');
  const csvPasteInput = document.getElementById('csvPasteInput');
  const parsePasteBtn = document.getElementById('parsePasteBtn');
  const loadSampleBtn = document.getElementById('loadSampleBtn');
  const uploadStatus = document.getElementById('uploadStatus');

  const savedRosterList = document.getElementById('savedRosterList');
  const exportJsonBtn = document.getElementById('exportJsonBtn');
  const importJsonInput = document.getElementById('importJsonInput');
  const clearAllBtn = document.getElementById('clearAllBtn');

  // --- Persistence ---
  function saveStore() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (err) {
      console.error('Lỗi lưu localStorage:', err);
    }
  }

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.rosters)) {
          store = {
            rosters: parsed.rosters,
            focusNormName: parsed.focusNormName || DEFAULT_FOCUS_NORM
          };
          return;
        }
      }
    } catch (err) {
      console.error('Lỗi đọc localStorage:', err);
    }

    // Lần đầu mở trang: nạp dữ liệu mẫu
    if (window.SAMPLE_ROSTER_CSV) {
      try {
        const sample = parseRosterRows(parseCSV(window.SAMPLE_ROSTER_CSV), 'Dữ liệu mẫu 1/12 - 15/12/2026');
        store.rosters = [sample];
        store.focusNormName = DEFAULT_FOCUS_NORM;
        saveStore();
      } catch (err) {
        console.error('Lỗi nạp dữ liệu mẫu:', err);
      }
    }
  }

  function upsertRoster(roster) {
    const idx = store.rosters.findIndex((r) => r.id === roster.id);
    if (idx >= 0) {
      store.rosters[idx] = roster;
    } else {
      store.rosters.push(roster);
    }
    store.rosters.sort((a, b) => a.startISO.localeCompare(b.startISO));
    saveStore();
  }

  // --- Data Aggregation for Current Month ---
  function getMonthDayMap(year, month) {
    const prefix = `${year}-${String(month).padStart(2, '0')}-`;
    const dayMap = {};
    const matchedPeriods = [];

    // Duyệt theo thứ tự uploadedAt tăng dần để file mới hơn ghi đè nếu trùng ngày
    const sorted = [...store.rosters].sort((a, b) => (a.uploadedAt || '').localeCompare(b.uploadedAt || ''));

    for (const roster of sorted) {
      let hasDateInMonth = false;
      for (const d of roster.dates) {
        if (!d.iso.startsWith(prefix)) continue;
        hasDateInMonth = true;
        dayMap[d.iso] = {
          iso: d.iso,
          note: d.note || '',
          approver: roster.approver || '',
          rosterTitle: roster.title || 'DOE ROSTER',
          entries: roster.staff.map((person) => {
            const cell = person.schedule[d.iso] || { shift: '', role: '' };
            return {
              no: person.no,
              name: person.name,
              normName: person.normName,
              phones: person.phones || [],
              shift: cell.shift || '',
              role: cell.role || ''
            };
          })
        };
      }
      if (hasDateInMonth) {
        matchedPeriods.push(roster.dateRangeText);
      }
    }

    return { dayMap, matchedPeriods };
  }

  function getAllStaffOptions() {
    const map = new Map();
    for (const roster of store.rosters) {
      for (const p of roster.staff) {
        if (!map.has(p.normName)) {
          map.set(p.normName, { name: p.name, normName: p.normName, phones: p.phones || [] });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }

  function renderFocusPersonSelect() {
    const list = getAllStaffOptions();
    focusPersonSelect.innerHTML = '';

    if (list.length === 0) {
      const opt = document.createElement('option');
      opt.value = DEFAULT_FOCUS_NORM;
      opt.textContent = 'LÝ NGỌC THÔNG (Chưa có dữ liệu)';
      focusPersonSelect.appendChild(opt);
      focusPhoneBadge.textContent = '';
      return;
    }

    let found = false;
    for (const p of list) {
      const opt = document.createElement('option');
      opt.value = p.normName;
      opt.textContent = p.name;
      if (p.normName === store.focusNormName) {
        opt.selected = true;
        found = true;
        focusPhoneBadge.textContent = p.phones.length ? `📞 ${p.phones.join(' / ')}` : '';
      }
      focusPersonSelect.appendChild(opt);
    }

    if (!found) {
      const defaultOpt = list.find((p) => p.normName === DEFAULT_FOCUS_NORM) || list[0];
      store.focusNormName = defaultOpt.normName;
      focusPersonSelect.value = defaultOpt.normName;
      focusPhoneBadge.textContent = defaultOpt.phones.length ? `📞 ${defaultOpt.phones.join(' / ')}` : '';
    }
  }

  // --- Render Stats & Calendar ---
  function renderAll() {
    renderFocusPersonSelect();
    currentMonthLabel.textContent = `Tháng ${viewMonth}/${viewYear}`;

    const { dayMap, matchedPeriods } = getMonthDayMap(viewYear, viewMonth);

    // Chọn ngày mặc định nếu selectedISO chưa thuộc tháng hiện tại
    const prefix = `${viewYear}-${String(viewMonth).padStart(2, '0')}-`;
    if (!selectedISO || !selectedISO.startsWith(prefix)) {
      const todayISO = toTodayISO();
      if (todayISO.startsWith(prefix) && dayMap[todayISO]) {
        selectedISO = todayISO;
      } else {
        const firstAvailable = Object.keys(dayMap).sort()[0];
        selectedISO = firstAvailable || `${prefix}01`;
      }
    }

    renderStats(dayMap, matchedPeriods);
    renderCalendarGrid(dayMap);
    renderDayDetail(dayMap[selectedISO] || null, selectedISO);
  }

  function renderStats(dayMap, matchedPeriods) {
    let workDays = 0;
    let offDays = 0;
    const shiftCounts = {};
    const roleCounts = {};

    const dates = Object.keys(dayMap).sort();
    for (const iso of dates) {
      const entry = dayMap[iso].entries.find((e) => e.normName === store.focusNormName);
      if (!entry || !entry.shift) continue;

      const kind = classifyShift(entry.shift);
      if (kind === 'off') {
        offDays++;
      } else {
        workDays++;
        const sLabel = formatShiftLabel(entry.shift);
        shiftCounts[sLabel] = (shiftCounts[sLabel] || 0) + 1;
        if (entry.role) {
          roleCounts[entry.role] = (roleCounts[entry.role] || 0) + 1;
        }
      }
    }

    statWorkDays.textContent = workDays;
    statOffDays.textContent = offDays;

    statBreakdown.innerHTML = '';
    const shiftEntries = Object.entries(shiftCounts);
    const roleEntries = Object.entries(roleCounts);
    if (shiftEntries.length === 0) {
      statBreakdown.innerHTML = '<span class="mini-chip">Chưa có dữ liệu tháng này</span>';
    } else {
      for (const [k, v] of shiftEntries) {
        const chip = document.createElement('span');
        chip.className = 'mini-chip';
        chip.textContent = `Ca ${k}: ${v}`;
        statBreakdown.appendChild(chip);
      }
      for (const [k, v] of roleEntries) {
        const chip = document.createElement('span');
        chip.className = 'mini-chip';
        chip.textContent = `${k}: ${v}`;
        statBreakdown.appendChild(chip);
      }
    }

    activePeriods.innerHTML = '';
    if (matchedPeriods.length === 0) {
      activePeriods.innerHTML = '<span class="mini-chip">Chưa tải lịch tháng này</span>';
    } else {
      for (const p of matchedPeriods) {
        const chip = document.createElement('span');
        chip.className = 'period-chip';
        chip.textContent = p;
        activePeriods.appendChild(chip);
      }
    }
  }

  function toTodayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function renderCalendarGrid(dayMap) {
    calendarGrid.innerHTML = '';
    const firstDay = new Date(viewYear, viewMonth - 1, 1);
    const daysInMonth = new Date(viewYear, viewMonth, 0).getDate();
    // Monday-first offset: JS getDay() returns 0=Sun,1=Mon..6=Sat
    const startOffset = (firstDay.getDay() + 6) % 7;
    const todayISO = toTodayISO();

    for (let i = 0; i < startOffset; i++) {
      const pad = document.createElement('div');
      pad.className = 'day-cell empty-pad';
      calendarGrid.appendChild(pad);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${viewYear}-${String(viewMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dayData = dayMap[iso];
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'day-cell';
      if (!dayData) cell.classList.add('no-data');
      if (iso === selectedISO) cell.classList.add('is-selected');
      if (iso === todayISO) cell.classList.add('is-today');

      const top = document.createElement('div');
      top.className = 'day-top';

      const numEl = document.createElement('span');
      numEl.className = 'day-num';
      numEl.textContent = day;
      top.appendChild(numEl);

      if (dayData && dayData.note) {
        const noteEl = document.createElement('span');
        noteEl.className = 'day-note-tag';
        noteEl.textContent = dayData.note;
        noteEl.title = dayData.note;
        top.appendChild(noteEl);
      }

      cell.appendChild(top);

      if (dayData) {
        const focusEntry = dayData.entries.find((e) => e.normName === store.focusNormName);
        if (focusEntry && focusEntry.shift) {
          const kind = classifyShift(focusEntry.shift);
          const pill = document.createElement('div');
          pill.className = `shift-pill shift-${kind}`;

          const shiftTxt = document.createElement('span');
          shiftTxt.textContent = formatShiftLabel(focusEntry.shift);
          pill.appendChild(shiftTxt);

          if (focusEntry.role) {
            const roleTxt = document.createElement('span');
            roleTxt.className = 'role-tag';
            roleTxt.textContent = focusEntry.role;
            pill.appendChild(roleTxt);
          }
          cell.appendChild(pill);

          if (kind !== 'off') {
            const sameCount = dayData.entries.filter(
              (e) => e.normName !== store.focusNormName && e.shift === focusEntry.shift
            ).length;
            const coEl = document.createElement('div');
            coEl.className = 'coworker-mini';
            coEl.textContent = `👥 ${sameCount} người cùng ca`;
            cell.appendChild(coEl);
          } else {
            const coEl = document.createElement('div');
            coEl.className = 'coworker-mini';
            coEl.textContent = 'Nghỉ theo lịch';
            cell.appendChild(coEl);
          }
        } else {
          const emptyEl = document.createElement('div');
          emptyEl.className = 'coworker-mini';
          emptyEl.textContent = 'Không có ca';
          cell.appendChild(emptyEl);
        }
      } else {
        const noDataEl = document.createElement('div');
        noDataEl.className = 'coworker-mini';
        noDataEl.textContent = 'Chưa có lịch';
        cell.appendChild(noDataEl);
      }

      cell.addEventListener('click', () => {
        selectedISO = iso;
        renderCalendarGrid(dayMap);
        renderDayDetail(dayData || null, iso);
      });

      calendarGrid.appendChild(cell);
    }
  }

  // --- Render Day Detail ---
  function renderDayDetail(dayData, iso) {
    detailDateTitle.textContent = formatDateVN(iso);
    detailWeekdayBadge.textContent = getWeekdayVN(iso);

    if (!dayData) {
      detailMetaNote.textContent = '';
      focusDayCard.innerHTML = '<div class="empty-hint">Chưa có dữ liệu lịch cho ngày này. Hãy bấm "+ Tải lịch mới" để thêm file.</div>';
      sameShiftCount.textContent = '0';
      otherShiftCount.textContent = '0';
      offShiftCount.textContent = '0';
      sameShiftList.innerHTML = '';
      otherShiftList.innerHTML = '';
      offShiftList.innerHTML = '';
      return;
    }

    const metaParts = [];
    if (dayData.note) metaParts.push(`Ghi chú ngày: ${dayData.note}`);
    if (dayData.approver) metaParts.push(`Người duyệt: ${dayData.approver}`);
    detailMetaNote.textContent = metaParts.join(' • ');

    const focusEntry = dayData.entries.find((e) => e.normName === store.focusNormName);
    if (focusEntry) {
      const kind = classifyShift(focusEntry.shift);
      const shiftDisplay = formatShiftLabel(focusEntry.shift);
      focusDayCard.innerHTML = `
        <div class="focus-card-top">
          <div>
            <div class="focus-card-name">${escapeHtml(focusEntry.name)}</div>
            <div class="focus-card-sub">${focusEntry.phones.length ? '📞 ' + escapeHtml(focusEntry.phones.join(' / ')) : 'Không có SĐT'}</div>
          </div>
          <div class="colleague-badges">
            <span class="badge-shift shift-${kind}">${escapeHtml(shiftDisplay)}</span>
            ${focusEntry.role ? `<span class="badge-role">${escapeHtml(focusEntry.role)}</span>` : ''}
          </div>
        </div>
      `;
    } else {
      focusDayCard.innerHTML = '<div class="empty-hint">Không tìm thấy nhân viên trọng tâm trong kỳ lịch này.</div>';
    }

    // Populate role filter options for this day
    const prevRole = roleFilter.value;
    const rolesSet = new Set();
    dayData.entries.forEach((e) => {
      if (e.role) rolesSet.add(e.role);
    });
    roleFilter.innerHTML = '<option value="">Tất cả vị trí</option>';
    Array.from(rolesSet)
      .sort()
      .forEach((r) => {
        const opt = document.createElement('option');
        opt.value = r;
        opt.textContent = r;
        if (r === prevRole) opt.selected = true;
        roleFilter.appendChild(opt);
      });

    const query = normalizeText(colleagueSearch.value);
    const selectedRole = roleFilter.value;

    const others = dayData.entries.filter((e) => {
      if (e.normName === store.focusNormName) return false;
      if (query) {
        const matchName = e.normName.includes(query);
        const matchPhone = e.phones.some((p) => p.includes(query));
        if (!matchName && !matchPhone) return false;
      }
      if (selectedRole && e.role !== selectedRole) return false;
      return true;
    });

    const focusShift = focusEntry ? focusEntry.shift : '';
    const focusIsWorking = focusShift && classifyShift(focusShift) !== 'off';

    const sameShift = [];
    const otherShiftsMap = new Map();
    const offList = [];

    for (const person of others) {
      const kind = classifyShift(person.shift);
      if (kind === 'off' || !person.shift) {
        offList.push(person);
      } else if (focusIsWorking && person.shift === focusShift) {
        sameShift.push(person);
      } else {
        const key = person.shift;
        if (!otherShiftsMap.has(key)) otherShiftsMap.set(key, []);
        otherShiftsMap.get(key).push(person);
      }
    }

    // Render Same Shift
    sameShiftCount.textContent = sameShift.length;
    sameShiftList.innerHTML = '';
    if (!focusIsWorking) {
      sameShiftList.innerHTML = '<div class="empty-hint">Hôm nay nhân viên trọng tâm nghỉ, không có ca chung.</div>';
    } else if (sameShift.length === 0) {
      sameShiftList.innerHTML = '<div class="empty-hint">Không có ai làm cùng ca (hoặc không khớp bộ lọc).</div>';
    } else {
      sameShift.forEach((p) => sameShiftList.appendChild(createColleagueItem(p, true)));
    }

    // Render Other Shifts (sorted by shift hour)
    const otherTotal = Array.from(otherShiftsMap.values()).reduce((sum, arr) => sum + arr.length, 0);
    otherShiftCount.textContent = otherTotal;
    otherShiftList.innerHTML = '';
    if (otherTotal === 0) {
      otherShiftList.innerHTML = '<div class="empty-hint">Không có người làm ca khác.</div>';
    } else {
      const sortedKeys = Array.from(otherShiftsMap.keys()).sort((a, b) => {
        const na = parseInt(a, 10);
        const nb = parseInt(b, 10);
        if (!isNaN(na) && !isNaN(nb)) return na - nb;
        return a.localeCompare(b);
      });
      for (const key of sortedKeys) {
        const group = document.createElement('div');
        group.className = 'shift-group';
        const kind = classifyShift(key);

        const title = document.createElement('div');
        title.className = 'shift-group-title';
        title.innerHTML = `<span class="badge-shift shift-${kind}">Ca ${escapeHtml(formatShiftLabel(key))}</span> <span>(${otherShiftsMap.get(key).length} người)</span>`;
        group.appendChild(title);

        const list = document.createElement('div');
        list.className = 'colleague-list';
        otherShiftsMap.get(key).forEach((p) => list.appendChild(createColleagueItem(p, false)));
        group.appendChild(list);

        otherShiftList.appendChild(group);
      }
    }

    // Render Off
    offShiftCount.textContent = offList.length;
    offShiftList.innerHTML = '';
    if (offList.length === 0) {
      offShiftList.innerHTML = '<div class="empty-hint">Không có ai nghỉ hôm nay.</div>';
    } else {
      offList.forEach((p) => offShiftList.appendChild(createColleagueItem(p, false)));
    }
  }

  function createColleagueItem(person, isSameShift) {
    const el = document.createElement('div');
    el.className = `colleague-item${isSameShift ? ' is-same-shift' : ''}`;
    const kind = classifyShift(person.shift);
    const shiftText = formatShiftLabel(person.shift);

    el.innerHTML = `
      <div class="colleague-info">
        <div class="colleague-name">${escapeHtml(person.name)}</div>
        <div class="colleague-phone">${person.phones.length ? escapeHtml(person.phones.join(' / ')) : '—'}</div>
      </div>
      <div class="colleague-badges">
        <span class="badge-shift shift-${kind}">${escapeHtml(shiftText)}</span>
        ${person.role ? `<span class="badge-role">${escapeHtml(person.role)}</span>` : ''}
      </div>
    `;
    return el;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // --- Upload & File Handling ---
  function showUploadStatus(msg, isError = false) {
    uploadStatus.textContent = msg;
    uploadStatus.className = `upload-status ${isError ? 'error' : 'success'}`;
  }

  function handleParsedRoster(roster) {
    upsertRoster(roster);
    const [y, m] = roster.startISO.split('-').map(Number);
    viewYear = y;
    viewMonth = m;
    selectedISO = roster.startISO;
    renderAll();
    showUploadStatus(
      `Đã lưu lịch "${roster.dateRangeText}" (${roster.staff.length} nhân viên, ${roster.dates.length} ngày).`
    );
  }

  function processFile(file) {
    if (!file) return;
    const name = file.name.toLowerCase();

    if (name.endsWith('.csv')) {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const rows = parseCSV(e.target.result);
          const roster = parseRosterRows(rows, file.name);
          handleParsedRoster(roster);
        } catch (err) {
          showUploadStatus(`Lỗi đọc CSV: ${err.message}`, true);
        }
      };
      reader.readAsText(file, 'UTF-8');
    } else if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
      if (typeof window.XLSX === 'undefined') {
        showUploadStatus('Thư viện đọc Excel chưa tải xong (hoặc đang offline). Vui lòng xuất sang .CSV để tải lên.', true);
        return;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const wb = window.XLSX.read(e.target.result, { type: 'array' });
          const firstSheet = wb.Sheets[wb.SheetNames[0]];
          const rows = window.XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '' });
          const roster = parseRosterRows(rows, file.name);
          handleParsedRoster(roster);
        } catch (err) {
          showUploadStatus(`Lỗi đọc Excel: ${err.message}`, true);
        }
      };
      reader.readAsArrayBuffer(file);
    } else {
      showUploadStatus('Chỉ hỗ trợ file .csv, .xlsx hoặc .xls.', true);
    }
  }

  // --- Manage Modal ---
  function renderSavedRosterList() {
    savedRosterList.innerHTML = '';
    if (store.rosters.length === 0) {
      savedRosterList.innerHTML = '<div class="empty-hint">Chưa có kỳ lịch nào được lưu.</div>';
      return;
    }

    for (const r of store.rosters) {
      const item = document.createElement('div');
      item.className = 'saved-roster-item';
      item.innerHTML = `
        <div>
          <div class="saved-roster-title">${escapeHtml(r.dateRangeText)} — ${escapeHtml(r.title)}</div>
          <div class="saved-roster-meta">${r.staff.length} nhân viên • ${r.dates.length} ngày • Nguồn: ${escapeHtml(r.sourceName || 'File')}</div>
        </div>
        <div class="colleague-badges">
          <button class="btn btn-secondary btn-jump">Xem</button>
          <button class="btn btn-danger btn-del">Xóa</button>
        </div>
      `;

      item.querySelector('.btn-jump').addEventListener('click', () => {
        const [y, m] = r.startISO.split('-').map(Number);
        viewYear = y;
        viewMonth = m;
        selectedISO = r.startISO;
        closeModal(manageModal);
        renderAll();
      });

      item.querySelector('.btn-del').addEventListener('click', () => {
        if (!confirm(`Xóa lịch "${r.dateRangeText}"?`)) return;
        store.rosters = store.rosters.filter((x) => x.id !== r.id);
        saveStore();
        renderSavedRosterList();
        renderAll();
      });

      savedRosterList.appendChild(item);
    }
  }

  function openModal(modal) {
    modal.classList.remove('hidden');
  }

  function closeModal(modal) {
    modal.classList.add('hidden');
  }

  // --- Events ---
  focusPersonSelect.addEventListener('change', () => {
    store.focusNormName = focusPersonSelect.value;
    saveStore();
    renderAll();
  });

  prevMonthBtn.addEventListener('click', () => {
    viewMonth--;
    if (viewMonth < 1) {
      viewMonth = 12;
      viewYear--;
    }
    renderAll();
  });

  nextMonthBtn.addEventListener('click', () => {
    viewMonth++;
    if (viewMonth > 12) {
      viewMonth = 1;
      viewYear++;
    }
    renderAll();
  });

  todayBtn.addEventListener('click', () => {
    const now = new Date();
    viewYear = now.getFullYear();
    viewMonth = now.getMonth() + 1;
    selectedISO = toTodayISO();
    renderAll();
  });

  colleagueSearch.addEventListener('input', () => {
    const { dayMap } = getMonthDayMap(viewYear, viewMonth);
    renderDayDetail(dayMap[selectedISO] || null, selectedISO);
  });

  roleFilter.addEventListener('change', () => {
    const { dayMap } = getMonthDayMap(viewYear, viewMonth);
    renderDayDetail(dayMap[selectedISO] || null, selectedISO);
  });

  uploadBtn.addEventListener('click', () => {
    uploadStatus.classList.add('hidden');
    openModal(uploadModal);
  });

  manageBtn.addEventListener('click', () => {
    renderSavedRosterList();
    openModal(manageModal);
  });

  document.querySelectorAll('[data-close]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-close');
      closeModal(document.getElementById(id));
    });
  });

  fileInput.addEventListener('change', (e) => {
    if (e.target.files[0]) {
      processFile(e.target.files[0]);
      fileInput.value = '';
    }
  });

  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('drag-over');
  });

  dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('drag-over');
  });

  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    if (e.dataTransfer.files[0]) {
      processFile(e.dataTransfer.files[0]);
    }
  });

  parsePasteBtn.addEventListener('click', () => {
    const text = csvPasteInput.value.trim();
    if (!text) {
      showUploadStatus('Vui lòng dán nội dung CSV trước khi phân tích.', true);
      return;
    }
    try {
      const rows = parseCSV(text);
      const roster = parseRosterRows(rows, 'Dán trực tiếp');
      handleParsedRoster(roster);
      csvPasteInput.value = '';
    } catch (err) {
      showUploadStatus(`Lỗi phân tích CSV: ${err.message}`, true);
    }
  });

  loadSampleBtn.addEventListener('click', () => {
    try {
      const sample = parseRosterRows(parseCSV(window.SAMPLE_ROSTER_CSV), 'Dữ liệu mẫu 1/12 - 15/12/2026');
      handleParsedRoster(sample);
    } catch (err) {
      showUploadStatus(`Lỗi nạp mẫu: ${err.message}`, true);
    }
  });

  exportJsonBtn.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(store, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lich-lam-viec-backup-${toTodayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  importJsonInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const imported = JSON.parse(ev.target.result);
        if (!imported || !Array.isArray(imported.rosters)) {
          throw new Error('File JSON không đúng định dạng sao lưu.');
        }
        for (const r of imported.rosters) {
          upsertRoster(r);
        }
        if (imported.focusNormName) {
          store.focusNormName = imported.focusNormName;
          saveStore();
        }
        renderSavedRosterList();
        renderAll();
        alert(`Đã nhập thành công ${imported.rosters.length} kỳ lịch!`);
      } catch (err) {
        alert(`Lỗi nhập JSON: ${err.message}`);
      }
      importJsonInput.value = '';
    };
    reader.readAsText(file, 'UTF-8');
  });

  clearAllBtn.addEventListener('click', () => {
    if (!confirm('Xóa toàn bộ lịch đã lưu trên trình duyệt?')) return;
    store.rosters = [];
    saveStore();
    renderSavedRosterList();
    renderAll();
  });

  // --- Init ---
  loadStore();
  if (store.rosters.length > 0) {
    const latest = store.rosters[store.rosters.length - 1];
    const [y, m] = latest.startISO.split('-').map(Number);
    viewYear = y;
    viewMonth = m;
    const todayISO = toTodayISO();
    selectedISO = todayISO.startsWith(`${y}-${String(m).padStart(2, '0')}-`)
      ? todayISO
      : latest.startISO;
  }
  renderAll();
})();
