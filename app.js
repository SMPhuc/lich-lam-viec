(function () {
  'use strict';

  const STORAGE_KEY = 'doe_roster_store_v1';
  const DEFAULT_FOCUS_NORM = 'ly ngoc thong';
  const FIREBASE_COLLECTION = 'doe_roster';
  const FIREBASE_DOC_ID = 'main';

  const firebaseConfig = {
    apiKey: 'AIzaSyDjAQ05KtZlKs8yIbGa-VBHa6V5jOuAN_A',
    authDomain: 'checkbills-smphuc.firebaseapp.com',
    projectId: 'checkbills-smphuc',
    storageBucket: 'checkbills-smphuc.firebasestorage.app',
    messagingSenderId: '532002943598',
    appId: '1:532002943598:web:9806e7024804c766ebec7f',
    measurementId: 'G-G1NX5HZNQT'
  };

  let firestoreDocRef = null;
  try {
    if (window.firebase && typeof window.firebase.initializeApp === 'function') {
      if (!window.firebase.apps.length) {
        window.firebase.initializeApp(firebaseConfig);
      }
      firestoreDocRef = window.firebase.firestore().collection(FIREBASE_COLLECTION).doc(FIREBASE_DOC_ID);
    }
  } catch (err) {
    console.error('Lỗi khởi tạo Firebase:', err);
  }

  const {
    SHIFT_WINDOWS,
    parseCSV,
    parseRosterRows,
    normalizeText,
    formatDateVN,
    getWeekdayVN,
    classifyShift,
    formatShiftLabel,
    formatShiftRange,
    getShiftWindow,
    getShiftOverlap,
    isFocusPerson,
    expandSheetMerges
  } = window.RosterParser;

  // State
  let store = {
    rosters: [],
    swapHistory: [],
    focusNormName: DEFAULT_FOCUS_NORM
  };

  let viewYear = new Date().getFullYear();
  let viewMonth = new Date().getMonth() + 1; // 1-12
  let selectedISO = null;
  let activePeriodId = null;
  let activeShiftFilter = null;
  let activeRoleFilter = null;

  // DOM refs
  const focusPersonName = document.getElementById('focusPersonName');
  const focusPhoneBadge = document.getElementById('focusPhoneBadge');
  const syncBadge = document.getElementById('syncBadge');
  const currentMonthLabel = document.getElementById('currentMonthLabel');
  const prevMonthBtn = document.getElementById('prevMonthBtn');
  const nextMonthBtn = document.getElementById('nextMonthBtn');
  const todayBtn = document.getElementById('todayBtn');
  const uploadBtn = document.getElementById('uploadBtn');
  const historyBtn = document.getElementById('historyBtn');
  const manageBtn = document.getElementById('manageBtn');
  const menuToggleBtn = document.getElementById('menuToggleBtn');
  const mobileSidebar = document.getElementById('mobileSidebar');
  const sidebarBackdrop = document.getElementById('sidebarBackdrop');
  const sidebarCloseBtn = document.getElementById('sidebarCloseBtn');
  const sideUploadBtn = document.getElementById('sideUploadBtn');
  const sideHistoryBtn = document.getElementById('sideHistoryBtn');
  const sideManageBtn = document.getElementById('sideManageBtn');

  const statWorkDays = document.getElementById('statWorkDays');
  const statOffDays = document.getElementById('statOffDays');
  const statBreakdown = document.getElementById('statBreakdown');
  const activePeriods = document.getElementById('activePeriods');

  const calendarGrid = document.getElementById('calendarGrid');
  const calendarPanel = document.querySelector('.calendar-panel');
  const detailPanel = document.getElementById('detailPanel');
  const backToCalBtn = document.getElementById('backToCalBtn');
  const detailDateTitle = document.getElementById('detailDateTitle');
  const detailWeekdayBadge = document.getElementById('detailWeekdayBadge');
  const focusDayCard = document.getElementById('focusDayCard');
  const meetupBox = document.getElementById('meetupBox');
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
  const uploadStatus = document.getElementById('uploadStatus');
  const toastBanner = document.getElementById('toastBanner');

  const savedRosterList = document.getElementById('savedRosterList');
  const shiftSwapModal = document.getElementById('shiftSwapModal');
  const shiftSwapModalTitle = document.getElementById('shiftSwapModalTitle');
  const swapCurrentInfo = document.getElementById('swapCurrentInfo');
  const swapColleagueSelect = document.getElementById('swapColleagueSelect');
  const editShiftSelect = document.getElementById('editShiftSelect');
  const editRoleSelect = document.getElementById('editRoleSelect');
  const editRoleCustomInput = document.getElementById('editRoleCustomInput');
  const saveShiftEditBtn = document.getElementById('saveShiftEditBtn');
  const historyModal = document.getElementById('historyModal');
  const swapHistoryList = document.getElementById('swapHistoryList');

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
            swapHistory: Array.isArray(parsed.swapHistory) ? parsed.swapHistory : [],
            focusNormName: parsed.focusNormName || DEFAULT_FOCUS_NORM
          };
          return;
        }
      }
    } catch (err) {
      console.error('Lỗi đọc localStorage:', err);
    }
    store = { rosters: [], swapHistory: [], focusNormName: DEFAULT_FOCUS_NORM };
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
    const matchedPeriodsMap = new Map();

    // Duyệt theo thứ tự uploadedAt tăng dần để file mới hơn ghi đè nếu trùng ngày
    const sorted = [...store.rosters].sort((a, b) => (a.uploadedAt || '').localeCompare(b.uploadedAt || ''));

    for (const roster of sorted) {
      const datesInMonth = roster.dates.filter((d) => d.iso.startsWith(prefix));
      if (datesInMonth.length === 0) continue;

      matchedPeriodsMap.set(roster.id, {
        id: roster.id,
        label: roster.dateRangeText,
        startISO: datesInMonth[0].iso
      });

      if (activePeriodId && roster.id !== activePeriodId) continue;

      for (const d of datesInMonth) {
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
    }

    const matchedPeriods = Array.from(matchedPeriodsMap.values()).sort((a, b) =>
      a.startISO.localeCompare(b.startISO)
    );
    if (activePeriodId && !matchedPeriods.some((p) => p.id === activePeriodId)) {
      activePeriodId = null;
      return getMonthDayMap(year, month);
    }

    return { dayMap, matchedPeriods };
  }

  function renderFocusPersonBadge() {
    let matched = null;
    for (const roster of store.rosters) {
      const found = roster.staff.find((p) => isFocusPerson(p));
      if (found) {
        matched = found;
        break;
      }
    }
    focusPersonName.textContent = matched ? matched.name : 'LÝ NGỌC THÔNG';
    focusPhoneBadge.textContent = matched && matched.phones.length ? `📞 ${matched.phones.join(' / ')}` : '';
  }

  // --- Render Stats & Calendar ---
  function renderAll() {
    store.focusNormName = DEFAULT_FOCUS_NORM;
    renderFocusPersonBadge();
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

  function getShiftSortOrder(shift) {
    const n = parseInt(shift, 10);
    if (isNaN(n)) return 999;
    // Ca 0h (0h-6h) xếp cuối ngày sau 22h để đảm bảo thứ tự từ sáng -> chiều -> tối -> đêm
    return n === 0 ? 24 : n;
  }

  function renderStats(dayMap, matchedPeriods) {
    let workDays = 0;
    let offDays = 0;
    const shiftCounts = {};
    const roleCounts = {};

    const dates = Object.keys(dayMap).sort();
    for (const iso of dates) {
      const entry = dayMap[iso].entries.find((e) => isFocusPerson(e));
      if (!entry || (!entry.shift && !entry.role)) continue;

      if (entry.shift) {
        const kind = classifyShift(entry.shift);
        if (kind === 'off') {
          offDays++;
        } else {
          workDays++;
          shiftCounts[entry.shift] = (shiftCounts[entry.shift] || 0) + 1;
        }
      }
      if (entry.role) {
        roleCounts[entry.role] = (roleCounts[entry.role] || 0) + 1;
      }
    }

    statWorkDays.textContent = workDays;
    statOffDays.textContent = offDays;

    const offCard = statOffDays.closest('.stat-card');
    if (offCard) {
      offCard.classList.add('clickable-card');
      offCard.classList.toggle('is-active-card', activeShiftFilter === '__OFF__');
      offCard.title = 'Bấm để lọc các ngày nghỉ (NT)';
      offCard.onclick = () => {
        activeShiftFilter = activeShiftFilter === '__OFF__' ? null : '__OFF__';
        renderAll();
      };
    }

    statBreakdown.innerHTML = '';
    // Sắp xếp ca từ sáng đến tối
    const shiftEntries = Object.entries(shiftCounts).sort(
      (a, b) => getShiftSortOrder(a[0]) - getShiftSortOrder(b[0])
    );
    // Sắp xếp vị trí từ lớn đến bé
    const roleEntries = Object.entries(roleCounts).sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
    );

    if (shiftEntries.length === 0 && offDays === 0 && roleEntries.length === 0) {
      statBreakdown.innerHTML = '<span class="mini-chip">Chưa có dữ liệu tháng này</span>';
    } else {
      const container = document.createElement('div');
      container.className = 'stat-breakdown-rows';

      if (shiftEntries.length > 0 || offDays > 0) {
        const shiftRow = document.createElement('div');
        shiftRow.className = 'stat-row';
        for (const [rawShift, count] of shiftEntries) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = `mini-chip clickable-chip${activeShiftFilter === rawShift ? ' is-active' : ''}`;
          chip.textContent = `Ca ${formatShiftLabel(rawShift)}: ${count}`;
          chip.title = 'Bấm để lọc ngày theo ca này';
          chip.addEventListener('click', () => {
            activeShiftFilter = activeShiftFilter === rawShift ? null : rawShift;
            renderAll();
          });
          shiftRow.appendChild(chip);
        }
        if (offDays > 0) {
          const offChip = document.createElement('button');
          offChip.type = 'button';
          offChip.className = `mini-chip clickable-chip${activeShiftFilter === '__OFF__' ? ' is-active' : ''}`;
          offChip.textContent = `Nghỉ (NT): ${offDays}`;
          offChip.title = 'Bấm để lọc các ngày nghỉ (NT)';
          offChip.addEventListener('click', () => {
            activeShiftFilter = activeShiftFilter === '__OFF__' ? null : '__OFF__';
            renderAll();
          });
          shiftRow.appendChild(offChip);
        }
        container.appendChild(shiftRow);
      }

      if (roleEntries.length > 0 || activeShiftFilter || activeRoleFilter) {
        const roleRow = document.createElement('div');
        roleRow.className = 'stat-row stat-row-roles';
        for (const [role, count] of roleEntries) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = `mini-chip clickable-chip${activeRoleFilter === role ? ' is-active' : ''}`;
          chip.textContent = `${role}: ${count}`;
          chip.title = 'Bấm để lọc ngày theo vị trí này';
          chip.addEventListener('click', () => {
            activeRoleFilter = activeRoleFilter === role ? null : role;
            renderAll();
          });
          roleRow.appendChild(chip);
        }
        if (activeShiftFilter || activeRoleFilter) {
          const resetChip = document.createElement('button');
          resetChip.type = 'button';
          resetChip.className = 'mini-chip clickable-chip';
          resetChip.textContent = '✕ Bỏ lọc';
          resetChip.addEventListener('click', () => {
            activeShiftFilter = null;
            activeRoleFilter = null;
            renderAll();
          });
          roleRow.appendChild(resetChip);
        }
        container.appendChild(roleRow);
      }

      statBreakdown.appendChild(container);
    }

    activePeriods.innerHTML = '';
    if (matchedPeriods.length === 0) {
      activePeriods.innerHTML = '<span class="mini-chip">Chưa tải lịch tháng này</span>';
    } else {
      for (const p of matchedPeriods) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `period-chip clickable-chip${activePeriodId === p.id ? ' is-active' : ''}`;
        chip.textContent = p.label;
        chip.title = activePeriodId === p.id ? 'Bấm để hiện tất cả kỳ trong tháng' : 'Bấm để chỉ xem kỳ này';
        chip.addEventListener('click', () => {
          activePeriodId = activePeriodId === p.id ? null : p.id;
          selectedISO = p.startISO;
          renderAll();
        });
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

      cell.appendChild(top);

      if (dayData) {
        const focusEntry = dayData.entries.find((e) => isFocusPerson(e));
        if (activeShiftFilter || activeRoleFilter) {
          const matchShift =
            !activeShiftFilter ||
            (activeShiftFilter === '__OFF__'
              ? focusEntry && classifyShift(focusEntry.shift) === 'off'
              : focusEntry && focusEntry.shift === activeShiftFilter);
          const matchRole = !activeRoleFilter || (focusEntry && focusEntry.role === activeRoleFilter);
          if (!matchShift || !matchRole) {
            cell.classList.add('is-dimmed');
          }
        }
        if (focusEntry && (focusEntry.shift || focusEntry.role)) {
          const kind = classifyShift(focusEntry.shift);
          if (focusEntry.shift) {
            const pill = document.createElement('div');
            pill.className = `shift-pill shift-${kind}`;

            const shiftTxt = document.createElement('span');
            shiftTxt.textContent = formatShiftLabel(focusEntry.shift);
            pill.appendChild(shiftTxt);
            cell.appendChild(pill);
          }

          if (focusEntry.role) {
            const roleBadge = document.createElement('div');
            roleBadge.className = 'day-role-badge';
            roleBadge.textContent = focusEntry.role;
            roleBadge.title = `Vị trí: ${focusEntry.role}`;
            cell.appendChild(roleBadge);
          }

          if (focusEntry.shift && kind !== 'off') {
            const sameCount = dayData.entries.filter(
              (e) => !isFocusPerson(e) && e.shift === focusEntry.shift
            ).length;
            const coEl = document.createElement('div');
            coEl.className = 'coworker-mini';
            coEl.textContent = `👥 ${sameCount} người cùng ca`;
            cell.appendChild(coEl);
          } else if (focusEntry.shift) {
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
        if (window.innerWidth <= 1024 && detailPanel) {
          detailPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });

      calendarGrid.appendChild(cell);
    }
  }

  // --- Meetup Calculator & Shift Edit ---
  function subtractInterval(intervals, cutStart, cutEnd) {
    const out = [];
    for (const [s, e] of intervals) {
      if (cutEnd <= s || cutStart >= e) {
        out.push([s, e]);
      } else {
        if (cutStart > s) out.push([s, cutStart]);
        if (cutEnd < e) out.push([cutEnd, e]);
      }
    }
    return out;
  }

  function intersectIntervals(listA, listB) {
    const out = [];
    for (const [a1, a2] of listA) {
      for (const [b1, b2] of listB) {
        const s = Math.max(a1, b1);
        const e = Math.min(a2, b2);
        if (e - s >= 0.5) out.push([s, e]);
      }
    }
    return out;
  }

  function formatHourRange(s, e) {
    return `${String(s).padStart(2, '0')}h–${String(e).padStart(2, '0')}h`;
  }

  function renderMeetupBox(iso, focusEntry) {
    if (!meetupBox) return;
    if (!focusEntry) {
      meetupBox.className = 'meetup-box hidden';
      return;
    }

    const [y, m, d] = iso.split('-').map(Number);
    const dow = new Date(y, m - 1, d).getDay(); // 0=CN, 1=T2..6=T7
    const isWeekend = dow === 0 || dow === 6;
    const isBadmintonDay = dow === 1 || dow === 3; // T2 hoặc T4

    // Giờ rảnh của vợ trong khung sinh hoạt 06h-23h
    let wifeFree = [[6, 23]];
    const wifeKind = classifyShift(focusEntry.shift);
    if (wifeKind !== 'off' && focusEntry.shift) {
      const w = getShiftWindow(focusEntry.shift);
      if (w) {
        wifeFree = subtractInterval(wifeFree, Math.max(6, w[0]), Math.min(23, w[1]));
      }
    }

    // Giờ rảnh của bạn trong khung 06h-23h
    let husbandBase = isWeekend ? [[6, 23]] : [[6, 8], [17, 23]];
    const meetNormal = intersectIntervals(husbandBase, wifeFree);

    let html = '';
    let statusClass = 'meetup-box';

    if (isWeekend) {
      if (wifeKind === 'off' || !focusEntry.shift) {
        statusClass += ' is-free';
        html = `<div class="meetup-title">💑 Giờ gặp nhau</div>
          <div class="meetup-detail"><strong>Cả ngày (06h–23h)</strong> — Cuối tuần Phúc nghỉ và Thông cũng nghỉ!</div>`;
      } else if (meetNormal.length > 0) {
        statusClass += ' is-free';
        const txt = meetNormal.map(([s, e]) => formatHourRange(s, e)).join(', ');
        html = `<div class="meetup-title">💑 Giờ gặp nhau</div>
          <div class="meetup-detail">Gặp được lúc: <strong>${txt}</strong></div>
          <div class="meetup-note">Cuối tuần Phúc rảnh cả ngày, tránh giờ Thông làm (${formatShiftRange(focusEntry.shift)}).</div>`;
      } else {
        statusClass += ' is-none';
        html = `<div class="meetup-title">💑 Giờ gặp nhau</div>
          <div class="meetup-detail">Khó gặp trong ngày do lịch Thông bận kín khung sinh hoạt.</div>`;
      }
    } else if (isBadmintonDay) {
      const husbandAfterBadminton = [[6, 8], [20, 23]];
      const meetBadminton = intersectIntervals(husbandAfterBadminton, wifeFree);
      const eveningNormal = meetNormal.filter(([s]) => s >= 17);
      const eveningBadminton = meetBadminton.filter(([s]) => s >= 19);

      if (meetNormal.length === 0) {
        statusClass += ' is-none';
        html = `<div class="meetup-title">💑 Giờ gặp nhau</div>
          <div class="meetup-detail">Không trùng giờ rảnh buổi tối (Thông làm ${formatShiftRange(focusEntry.shift)}, Phúc làm 08h–17h).</div>`;
      } else {
        if (eveningBadminton.length > 0) statusClass += ' is-free';
        const morningTxt = meetNormal.filter(([, e]) => e <= 8).map(([s, e]) => formatHourRange(s, e));
        const parts = [];
        if (morningTxt.length) parts.push(`Sáng: <strong>${morningTxt.join(', ')}</strong>`);
        if (eveningBadminton.length > 0) {
          parts.push(`Tối (nếu Phúc đánh cầu về 19h–20h): <strong>từ ${eveningBadminton[0][0] === 20 ? '19h/20h' : eveningBadminton[0][0] + 'h'}–${eveningBadminton[0][1]}h</strong>`);
        } else if (eveningNormal.length > 0) {
          parts.push(`Tối (chỉ gặp được nếu Phúc nghỉ đánh cầu): <strong>${eveningNormal.map(([s, e]) => formatHourRange(s, e)).join(', ')}</strong>`);
        }
        html = `<div class="meetup-title">💑 Giờ gặp nhau (${dow === 1 ? 'Thứ 2' : 'Thứ 4'})</div>
          <div class="meetup-detail">${parts.join(' • ')}</div>
          <div class="meetup-note">Phúc làm 08h–17h, T2/T4 có thể đánh cầu đến 19h–20h.</div>`;
      }
    } else {
      // T3, T5, T6
      if (meetNormal.length === 0) {
        statusClass += ' is-none';
        html = `<div class="meetup-title">💑 Giờ gặp nhau</div>
          <div class="meetup-detail">Khó gặp trong ngày (Phúc làm 08h–17h, Thông làm ${formatShiftRange(focusEntry.shift)}).</div>`;
      } else {
        const hasEvening = meetNormal.some(([s]) => s >= 17);
        if (hasEvening) statusClass += ' is-free';
        const txt = meetNormal.map(([s, e]) => formatHourRange(s, e)).join(', ');
        html = `<div class="meetup-title">💑 Giờ gặp nhau</div>
          <div class="meetup-detail">Gặp được lúc: <strong>${txt}</strong></div>
          <div class="meetup-note">Lịch Phúc làm 08h–17h.</div>`;
      }
    }

    meetupBox.className = statusClass;
    meetupBox.innerHTML = html;
  }

  let activeSwapContext = null;

  function getAllKnownRoles(dayData) {
    const set = new Set(['ALL', 'HT', 'HD', 'QR', 'QRF', 'MAIL,ALL', 'SQ', 'VCT', 'DGR']);
    if (dayData && Array.isArray(dayData.entries)) {
      dayData.entries.forEach((e) => {
        if (e.role) set.add(e.role);
      });
    }
    for (const r of store.rosters) {
      for (const p of r.staff || []) {
        for (const cell of Object.values(p.schedule || {})) {
          if (cell && cell.role) set.add(cell.role);
        }
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }

  function setEditRoleValue(roleVal) {
    const val = (roleVal || '').trim();
    const hasOption = Array.from(editRoleSelect.options).some((o) => o.value === val);
    if (hasOption) {
      editRoleSelect.value = val;
      editRoleCustomInput.value = '';
      editRoleCustomInput.classList.add('hidden');
    } else {
      editRoleSelect.value = '__CUSTOM__';
      editRoleCustomInput.value = val;
      editRoleCustomInput.classList.remove('hidden');
    }
  }

  function getEditRoleValue() {
    if (editRoleSelect.value === '__CUSTOM__') {
      return editRoleCustomInput.value.trim();
    }
    return editRoleSelect.value;
  }

  function openShiftSwapModal(iso, dayData, focusEntry) {
    if (!shiftSwapModal || !focusEntry) return;
    const swappable = dayData.entries
      .filter((e) => !isFocusPerson(e))
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));

    activeSwapContext = { iso, swappable };
    shiftSwapModalTitle.textContent = `Đổi ca ngày ${formatDateVN(iso)} (${getWeekdayVN(iso)})`;
    swapCurrentInfo.innerHTML = `Ca hiện tại của <strong>${escapeHtml(focusEntry.name)}</strong>: <strong>${escapeHtml(
      formatShiftRange(focusEntry.shift)
    )}</strong>${focusEntry.role ? ` (${escapeHtml(focusEntry.role)})` : ''}`;

    swapColleagueSelect.innerHTML = `<option value="">— Tự chỉnh ca (không hoán đổi người) —</option>` +
      swappable
        .map(
          (c) =>
            `<option value="${escapeHtml(c.normName)}">${escapeHtml(c.name)} — ${escapeHtml(
              formatShiftRange(c.shift)
            )}${c.role ? ' (' + escapeHtml(c.role) + ')' : ''}</option>`
        )
        .join('');

    editShiftSelect.innerHTML = `<option value="NT">Nghỉ (NT)</option>` +
      Object.keys(SHIFT_WINDOWS)
        .sort((a, b) => getShiftSortOrder(a) - getShiftSortOrder(b))
        .map((k) => `<option value="${k}">Ca ${formatShiftRange(k)}</option>`)
        .join('');

    const knownRoles = getAllKnownRoles(dayData);
    editRoleSelect.innerHTML =
      `<option value="">— Không có —</option>` +
      knownRoles.map((r) => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join('') +
      `<option value="__CUSTOM__">+ Khác (tự nhập)...</option>`;

    swapColleagueSelect.value = '';
    editShiftSelect.value = focusEntry.shift || 'NT';
    setEditRoleValue(focusEntry.role || '');
    openModal(shiftSwapModal);
  }

  async function updateFocusShiftForDay(iso, newShift, newRole, swapNormName = '') {
    let targetRoster = null;
    const sorted = [...store.rosters].sort((a, b) => (a.uploadedAt || '').localeCompare(b.uploadedAt || ''));
    for (const r of sorted) {
      if (r.dates.some((d) => d.iso === iso)) {
        targetRoster = r;
      }
    }
    if (!targetRoster) return;

    const person = targetRoster.staff.find((p) => isFocusPerson(p));
    if (!person) return;

    const prevFocus = person.schedule[iso] ? { ...person.schedule[iso] } : { shift: 'NT', role: '' };
    const cleanShift = newShift.trim();
    const cleanRole = classifyShift(cleanShift) === 'off' ? '' : newRole.trim().toUpperCase();

    let swappedWithName = '';
    let prevColleague = null;
    if (swapNormName) {
      const colleague = targetRoster.staff.find((p) => p.normName === swapNormName);
      if (colleague) {
        prevColleague = colleague.schedule[iso] ? { ...colleague.schedule[iso] } : { shift: 'NT', role: '' };
        colleague.schedule[iso] = {
          shift: prevFocus.shift || 'NT',
          role: prevFocus.role || ''
        };
        swappedWithName = colleague.name;
      }
    }

    person.schedule[iso] = {
      shift: cleanShift,
      role: cleanRole
    };
    targetRoster.uploadedAt = new Date().toISOString();

    if (!Array.isArray(store.swapHistory)) store.swapHistory = [];
    store.swapHistory.unshift({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      timestamp: new Date().toISOString(),
      iso,
      rosterId: targetRoster.id,
      prevFocus,
      newFocus: { shift: cleanShift, role: cleanRole },
      colleagueNormName: swapNormName || '',
      colleagueName: swappedWithName,
      prevColleague,
      undone: false
    });
    if (store.swapHistory.length > 100) {
      store.swapHistory = store.swapHistory.slice(0, 100);
    }

    saveStore();
    closeModal(shiftSwapModal);
    renderAll();
    const msg = swappedWithName
      ? `✓ Đã đổi ca ngày ${formatDateVN(iso)} với ${swappedWithName} (${formatShiftRange(cleanShift)})!`
      : `✓ Đã đổi ca ngày ${formatDateVN(iso)} thành ${formatShiftRange(cleanShift)}!`;
    showToast(msg, 'success');
    autoSyncPush();
  }

  function undoSwapEntry(entryId) {
    const entry = (store.swapHistory || []).find((h) => h.id === entryId);
    if (!entry || entry.undone) return;

    const targetRoster = store.rosters.find((r) => r.id === entry.rosterId) ||
      store.rosters.find((r) => r.dates.some((d) => d.iso === entry.iso));
    if (!targetRoster) {
      showToast('Không tìm thấy kỳ lịch gốc để hoàn tác.', 'error');
      return;
    }

    const person = targetRoster.staff.find((p) => isFocusPerson(p));
    if (person) {
      person.schedule[entry.iso] = {
        shift: (entry.prevFocus && entry.prevFocus.shift) || 'NT',
        role: (entry.prevFocus && entry.prevFocus.role) || ''
      };
    }

    if (entry.colleagueNormName && entry.prevColleague) {
      const colleague = targetRoster.staff.find((p) => p.normName === entry.colleagueNormName);
      if (colleague) {
        colleague.schedule[entry.iso] = {
          shift: entry.prevColleague.shift || 'NT',
          role: entry.prevColleague.role || ''
        };
      }
    }

    entry.undone = true;
    entry.undoneAt = new Date().toISOString();
    targetRoster.uploadedAt = new Date().toISOString();

    // Lưu thêm 1 dòng log xác nhận thao tác hoàn tác vào lịch sử
    const restoredFrom = entry.newFocus || { shift: 'NT', role: '' };
    const restoredTo = entry.prevFocus || { shift: 'NT', role: '' };
    store.swapHistory.unshift({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      type: 'undo',
      timestamp: entry.undoneAt,
      iso: entry.iso,
      rosterId: targetRoster.id,
      prevFocus: restoredFrom,
      newFocus: restoredTo,
      colleagueNormName: entry.colleagueNormName || '',
      colleagueName: entry.colleagueName || '',
      prevColleague: entry.prevColleague || null,
      undone: true,
      undoneAt: entry.undoneAt
    });

    saveStore();
    renderSwapHistoryList();
    renderAll();
    showToast(`↩️ Đã hoàn tác lịch ngày ${formatDateVN(entry.iso)}!`, 'success');
    autoSyncPush();
  }

  function renderSwapHistoryList() {
    if (!swapHistoryList) return;
    swapHistoryList.innerHTML = '';
    const list = store.swapHistory || [];
    if (list.length === 0) {
      swapHistoryList.innerHTML = '<div class="empty-hint">Chưa có lịch sử đổi ca nào.</div>';
      return;
    }

    const seenActiveIso = new Set();
    for (const h of list) {
      const item = document.createElement('div');
      item.className = `saved-roster-item${h.undone ? ' history-undone' : ''}`;
      const timeStr = h.timestamp ? new Date(h.timestamp).toLocaleString('vi-VN') : '';
      const undoneTimeStr = h.undoneAt ? new Date(h.undoneAt).toLocaleString('vi-VN') : '';
      const prevTxt = `${formatShiftRange(h.prevFocus && h.prevFocus.shift)}${h.prevFocus && h.prevFocus.role ? ' (' + h.prevFocus.role + ')' : ''}`;
      const newTxt = `${formatShiftRange(h.newFocus && h.newFocus.shift)}${h.newFocus && h.newFocus.role ? ' (' + h.newFocus.role + ')' : ''}`;

      let desc = '';
      if (h.type === 'undo') {
        desc = `<strong>↩️ Hoàn tác</strong>${h.colleagueName ? ` (với ${escapeHtml(h.colleagueName)})` : ''}: khôi phục ${escapeHtml(prevTxt)} → ${escapeHtml(newTxt)}`;
      } else if (h.colleagueName) {
        desc = `Đổi với <strong>${escapeHtml(h.colleagueName)}</strong>: ${escapeHtml(prevTxt)} ⇄ ${escapeHtml(newTxt)}`;
      } else {
        desc = `Tự chỉnh: ${escapeHtml(prevTxt)} → ${escapeHtml(newTxt)}`;
      }

      const statusMeta =
        h.type === 'undo'
          ? `Hoàn tác lúc: ${escapeHtml(timeStr)}`
          : `Lúc: ${escapeHtml(timeStr)}${h.undone && undoneTimeStr ? ` • Đã hoàn tác lúc: ${escapeHtml(undoneTimeStr)}` : ''}`;

      let actionHtml = '';
      if (!h.undone && h.type !== 'undo') {
        if (!seenActiveIso.has(h.iso)) {
          seenActiveIso.add(h.iso);
          actionHtml = '<button type="button" class="btn btn-secondary btn-undo">↩️ Hoàn tác</button>';
        } else {
          actionHtml = '<span class="undone-badge">Chờ hoàn tác lần mới hơn</span>';
        }
      } else {
        actionHtml = '<button type="button" class="btn btn-ghost btn-readjust">✏️ Chỉnh lại</button>';
      }

      item.innerHTML = `
        <div>
          <div class="saved-roster-title">Ngày ${escapeHtml(formatDateVN(h.iso))} (${escapeHtml(getWeekdayVN(h.iso))})</div>
          <div class="saved-roster-meta">${desc}</div>
          <div class="saved-roster-meta">${statusMeta}</div>
        </div>
        <div class="colleague-badges">${actionHtml}</div>
      `;

      const undoBtn = item.querySelector('.btn-undo');
      if (undoBtn) {
        undoBtn.addEventListener('click', () => {
          if (!confirm(`Hoàn tác lần đổi ca ngày ${formatDateVN(h.iso)}?`)) return;
          undoSwapEntry(h.id);
        });
      }

      const readjustBtn = item.querySelector('.btn-readjust');
      if (readjustBtn) {
        readjustBtn.addEventListener('click', () => {
          const [y, m] = h.iso.split('-').map(Number);
          viewYear = y;
          viewMonth = m;
          selectedISO = h.iso;
          closeModal(historyModal);
          renderAll();
          const { dayMap } = getMonthDayMap(viewYear, viewMonth);
          const dayData = dayMap[h.iso];
          const focusEntry = dayData && dayData.entries.find((e) => isFocusPerson(e));
          if (dayData && focusEntry) {
            openShiftSwapModal(h.iso, dayData, focusEntry);
          }
        });
      }

      swapHistoryList.appendChild(item);
    }
  }

  // --- Render Day Detail ---
  function renderDayDetail(dayData, iso) {
    detailDateTitle.textContent = formatDateVN(iso);
    detailWeekdayBadge.textContent = getWeekdayVN(iso);

    if (!dayData) {
      focusDayCard.innerHTML = '<div class="empty-hint">Chưa có dữ liệu lịch cho ngày này. Hãy bấm "+ Tải lịch mới" để thêm file.</div>';
      if (meetupBox) meetupBox.className = 'meetup-box hidden';
      sameShiftCount.textContent = '0';
      otherShiftCount.textContent = '0';
      offShiftCount.textContent = '0';
      sameShiftList.innerHTML = '';
      otherShiftList.innerHTML = '';
      offShiftList.innerHTML = '';
      return;
    }

    const focusEntry = dayData.entries.find((e) => isFocusPerson(e));
    if (focusEntry) {
      const kind = classifyShift(focusEntry.shift);
      const shiftDisplay = formatShiftRange(focusEntry.shift);

      focusDayCard.innerHTML = `
        <div class="focus-card-top">
          <div>
            <div class="focus-card-name">${escapeHtml(focusEntry.name)}</div>
            <div class="focus-card-sub">${focusEntry.phones.length ? '📞 ' + escapeHtml(focusEntry.phones.join(' / ')) : 'Không có SĐT'}</div>
          </div>
          <div class="colleague-badges">
            <span class="badge-shift shift-${kind}">${escapeHtml(shiftDisplay)}</span>
            ${focusEntry.role ? `<span class="badge-role">${escapeHtml(focusEntry.role)}</span>` : ''}
            <button type="button" id="editFocusShiftBtn" class="btn-edit-shift" title="Đổi ca ngày này">✏️ Đổi ca</button>
          </div>
        </div>
      `;

      const editBtn = document.getElementById('editFocusShiftBtn');
      editBtn.addEventListener('click', () => {
        openShiftSwapModal(iso, dayData, focusEntry);
      });
    } else {
      focusDayCard.innerHTML = '<div class="empty-hint">Không tìm thấy nhân viên trọng tâm trong kỳ lịch này.</div>';
    }

    renderMeetupBox(iso, focusEntry);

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
      if (isFocusPerson(e)) return false;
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
      sameShiftList.innerHTML = '<div class="empty-hint">HÔM NAY VỢ NGHỈ KHÔNG ĐI LÀM</div>';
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
        const overlap = focusIsWorking ? getShiftOverlap(focusShift, key) : null;
        const overlapHtml = overlap ? `<span class="overlap-badge">${escapeHtml(overlap.label)}</span>` : '';
        title.innerHTML = `<span class="badge-shift shift-${kind}">Ca ${escapeHtml(formatShiftRange(key))}</span> <span>(${otherShiftsMap.get(key).length} người)</span> ${overlapHtml}`;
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
  let toastTimer = null;

  function showToast(msg, type = 'success') {
    if (!toastBanner) return;
    toastBanner.textContent = msg;
    toastBanner.className = `toast-banner is-${type}`;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastBanner.classList.add('hidden');
    }, 4000);
  }

  function showUploadStatus(msg, isError = false) {
    uploadStatus.textContent = msg;
    uploadStatus.className = `upload-status ${isError ? 'error' : 'success'}`;
  }

  async function handleParsedRoster(roster) {
    upsertRoster(roster);
    const [y, m] = roster.startISO.split('-').map(Number);
    viewYear = y;
    viewMonth = m;
    selectedISO = roster.startISO;
    renderAll();

    closeModal(uploadModal);
    showToast(`✓ Đã đọc lịch "${roster.dateRangeText}" (${roster.staff.length} NV). Đang đồng bộ Firebase...`, 'success');
    const ok = await pushToFirebase(true);
    if (ok) {
      showToast(`✓ Đã lưu & đồng bộ lịch "${roster.dateRangeText}" lên Firebase!`, 'success');
    } else {
      showToast(`Đã lưu lịch trên máy, nhưng chưa đồng bộ được lên Firebase.`, 'error');
    }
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
          expandSheetMerges(firstSheet, window.XLSX);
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

    // Sắp xếp từ mới đến cũ (cũ nhất ở dưới cùng)
    const sortedRosters = [...store.rosters].sort((a, b) => b.startISO.localeCompare(a.startISO));
    for (const r of sortedRosters) {
      const item = document.createElement('div');
      item.className = 'saved-roster-item';
      item.innerHTML = `
        <div>
          <div class="saved-roster-title">${escapeHtml(r.dateRangeText)}</div>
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
        autoSyncPush();
      });

      savedRosterList.appendChild(item);
    }
  }

  // --- Firebase Realtime Sync ---
  let isPushingFirebase = false;

  function setSyncBadge(text, state = 'ok') {
    if (!syncBadge) return;
    if (!text) {
      syncBadge.className = 'sync-badge hidden';
      syncBadge.textContent = '';
      return;
    }
    syncBadge.textContent = text;
    syncBadge.className = `sync-badge${state === 'syncing' ? ' is-syncing' : state === 'error' ? ' is-error' : ''}`;
  }

  function showFbStatus(msg, isError = false) {
    if (!fbSyncStatus) return;
    fbSyncStatus.textContent = msg;
    fbSyncStatus.className = `upload-status ${isError ? 'error' : 'success'}`;
  }

  function getStoreSignature(rosters, swapHistory) {
    try {
      return JSON.stringify({
        rosters: (rosters || []).map((r) => {
          const focus = (r.staff || []).find((p) => isFocusPerson(p));
          return {
            id: r.id,
            uploadedAt: r.uploadedAt || '',
            staffCount: (r.staff || []).length,
            datesCount: (r.dates || []).length,
            focusSchedule: focus ? focus.schedule : null
          };
        }),
        history: (swapHistory || []).map((h) => `${h.id}:${h.undone ? 1 : 0}`)
      });
    } catch {
      return '';
    }
  }

  function applyRemoteRosters(remoteRosters, remoteHistory) {
    store.rosters = (remoteRosters || []).slice().sort((a, b) => a.startISO.localeCompare(b.startISO));
    if (Array.isArray(remoteHistory)) {
      store.swapHistory = remoteHistory;
    }
    saveStore();
    renderSavedRosterList();
    renderSwapHistoryList();
    if (store.rosters.length > 0 && !selectedISO) {
      const latest = store.rosters[store.rosters.length - 1];
      const [y, m] = latest.startISO.split('-').map(Number);
      viewYear = y;
      viewMonth = m;
      selectedISO = latest.startISO;
    }
    renderAll();
  }

  function formatFirebaseError(err) {
    const code = err && err.code ? String(err.code) : '';
    if (code.includes('permission-denied')) {
      return 'Firebase từ chối quyền ghi/đọc (hãy mở Firestore Rules cho phép read, write trên collection doe_roster).';
    }
    return (err && err.message) || 'Không kết nối được Firebase.';
  }

  async function pullFromFirebase(silent = false) {
    if (!firestoreDocRef) {
      setSyncBadge('⚠️ Chưa kết nối', 'error');
      if (!silent) showFbStatus('SDK Firebase chưa sẵn sàng.', true);
      return false;
    }
    try {
      setSyncBadge('☁️ Đang tải...', 'syncing');
      if (!silent) showFbStatus('Đang tải dữ liệu từ Firebase...');
      const snap = await firestoreDocRef.get();
      if (!snap.exists) {
        if (store.rosters.length > 0) {
          await pushToFirebase(true);
        } else {
          setSyncBadge('☁️ Đã đồng bộ', 'ok');
        }
        if (!silent) showFbStatus('Firebase chưa có dữ liệu lịch.');
        return true;
      }
      const data = snap.data() || {};
      const imported = data.rostersJson ? JSON.parse(data.rostersJson) : [];
      const importedHistory = data.swapHistoryJson ? JSON.parse(data.swapHistoryJson) : [];
      if (!Array.isArray(imported)) throw new Error('Dữ liệu Firebase không hợp lệ.');

      const localSig = getStoreSignature(store.rosters, store.swapHistory);
      const remoteSig = getStoreSignature(imported, importedHistory);
      if (localSig !== remoteSig) {
        applyRemoteRosters(imported, importedHistory);
      }
      setSyncBadge('☁️ Đã đồng bộ', 'ok');
      if (!silent) showFbStatus(`Đã tải ${imported.length} kỳ lịch từ Firebase!`);
      return true;
    } catch (err) {
      setSyncBadge('⚠️ Chưa đồng bộ', 'error');
      if (!silent) showFbStatus(`Lỗi tải Firebase: ${formatFirebaseError(err)}`, true);
      return false;
    }
  }

  async function pushToFirebase(silent = false) {
    if (!firestoreDocRef) {
      setSyncBadge('⚠️ Chưa kết nối', 'error');
      if (!silent) showFbStatus('SDK Firebase chưa sẵn sàng.', true);
      return false;
    }
    isPushingFirebase = true;
    try {
      setSyncBadge('☁️ Đang đồng bộ...', 'syncing');
      if (!silent) showFbStatus('Đang đẩy lịch lên Firebase...');
      const localSig = getStoreSignature(store.rosters, store.swapHistory);
      await firestoreDocRef.set({
        rostersJson: JSON.stringify(store.rosters),
        swapHistoryJson: JSON.stringify(store.swapHistory || []),
        sig: localSig,
        updatedAt: new Date().toISOString()
      });

      // Đọc lại để xác minh dữ liệu trên Firebase đã khớp
      const verifySnap = await firestoreDocRef.get();
      const verified = verifySnap.exists && (verifySnap.data() || {}).sig === localSig;
      if (verified) {
        setSyncBadge('☁️ Đã đồng bộ', 'ok');
        if (!silent) showFbStatus(`Đã đồng bộ & xác minh trên Firebase (${store.rosters.length} kỳ lịch)!`);
      } else {
        setSyncBadge('⚠️ Chưa đồng bộ', 'error');
        if (!silent) showFbStatus('Đã gửi lên Firebase nhưng xác minh chưa khớp.', true);
      }
      return verified;
    } catch (err) {
      setSyncBadge('⚠️ Chưa đồng bộ', 'error');
      if (!silent) showFbStatus(`Lỗi đẩy Firebase: ${formatFirebaseError(err)}`, true);
      return false;
    } finally {
      isPushingFirebase = false;
    }
  }

  function autoSyncPush() {
    pushToFirebase(true);
  }

  function startRealtimeSync() {
    if (!firestoreDocRef) return;
    setSyncBadge('☁️ Đang đồng bộ...', 'syncing');
    firestoreDocRef.onSnapshot(
      (snap) => {
        if (isPushingFirebase) return;
        if (!snap.exists) {
          if (store.rosters.length > 0) {
            pushToFirebase(true);
          } else {
            setSyncBadge('☁️ Đã đồng bộ', 'ok');
          }
          return;
        }
        try {
          const data = snap.data() || {};
          const imported = data.rostersJson ? JSON.parse(data.rostersJson) : [];
          const importedHistory = data.swapHistoryJson ? JSON.parse(data.swapHistoryJson) : [];
          if (Array.isArray(imported)) {
            const localSig = getStoreSignature(store.rosters, store.swapHistory);
            const remoteSig = getStoreSignature(imported, importedHistory);
            if (localSig !== remoteSig) {
              applyRemoteRosters(imported, importedHistory);
            }
            setSyncBadge('☁️ Đã đồng bộ', 'ok');
          }
        } catch (err) {
          console.error('Lỗi đọc snapshot Firebase:', err);
          setSyncBadge('⚠️ Chưa đồng bộ', 'error');
        }
      },
      (err) => {
        console.error('Lỗi realtime Firebase:', err);
        setSyncBadge('⚠️ Chưa đồng bộ', 'error');
      }
    );
  }

  function syncBodyScrollLock() {
    const anyModalOpen = document.querySelector('.modal:not(.hidden)');
    const sidebarOpen = mobileSidebar && !mobileSidebar.classList.contains('hidden');
    document.body.classList.toggle('modal-open', Boolean(anyModalOpen || sidebarOpen));
  }

  function openModal(modal) {
    modal.classList.remove('hidden');
    syncBodyScrollLock();
  }

  function closeModal(modal) {
    modal.classList.add('hidden');
    syncBodyScrollLock();
  }

  // --- Events ---
  if (backToCalBtn) {
    backToCalBtn.addEventListener('click', () => {
      if (calendarPanel) {
        calendarPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });

    const toggleFloatingBackBtn = () => {
      if (window.innerWidth > 1024 || !calendarPanel) {
        backToCalBtn.classList.remove('is-visible');
        return;
      }
      const rect = calendarPanel.getBoundingClientRect();
      // Chỉ hiện nút khi phần lịch đã cuộn khuất lên trên màn hình
      if (rect.bottom < 160) {
        backToCalBtn.classList.add('is-visible');
      } else {
        backToCalBtn.classList.remove('is-visible');
      }
    };

    window.addEventListener('scroll', toggleFloatingBackBtn, { passive: true });
    window.addEventListener('resize', toggleFloatingBackBtn, { passive: true });
  }

  // --- Sidebar Mobile ---
  function openSidebar() {
    if (mobileSidebar) mobileSidebar.classList.remove('hidden');
    syncBodyScrollLock();
  }
  function closeSidebar() {
    if (mobileSidebar) mobileSidebar.classList.add('hidden');
    syncBodyScrollLock();
  }
  if (menuToggleBtn) menuToggleBtn.addEventListener('click', openSidebar);
  if (sidebarBackdrop) sidebarBackdrop.addEventListener('click', closeSidebar);
  if (sidebarCloseBtn) sidebarCloseBtn.addEventListener('click', closeSidebar);
  if (sideUploadBtn) {
    sideUploadBtn.addEventListener('click', () => {
      closeSidebar();
      uploadBtn.click();
    });
  }
  if (sideHistoryBtn) {
    sideHistoryBtn.addEventListener('click', () => {
      closeSidebar();
      if (historyBtn) historyBtn.click();
    });
  }
  if (sideManageBtn) {
    sideManageBtn.addEventListener('click', () => {
      closeSidebar();
      manageBtn.click();
    });
  }

  prevMonthBtn.addEventListener('click', () => {
    viewMonth--;
    if (viewMonth < 1) {
      viewMonth = 12;
      viewYear--;
    }
    activePeriodId = null;
    activeShiftFilter = null;
    activeRoleFilter = null;
    renderAll();
  });

  nextMonthBtn.addEventListener('click', () => {
    viewMonth++;
    if (viewMonth > 12) {
      viewMonth = 1;
      viewYear++;
    }
    activePeriodId = null;
    activeShiftFilter = null;
    activeRoleFilter = null;
    renderAll();
  });

  todayBtn.addEventListener('click', () => {
    const now = new Date();
    viewYear = now.getFullYear();
    viewMonth = now.getMonth() + 1;
    selectedISO = toTodayISO();
    activePeriodId = null;
    activeShiftFilter = null;
    activeRoleFilter = null;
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

  if (historyBtn) {
    historyBtn.addEventListener('click', () => {
      renderSwapHistoryList();
      openModal(historyModal);
    });
  }

  if (swapColleagueSelect) {
    swapColleagueSelect.addEventListener('change', () => {
      if (!activeSwapContext) return;
      const chosen = activeSwapContext.swappable.find((c) => c.normName === swapColleagueSelect.value);
      if (chosen) {
        editShiftSelect.value = chosen.shift || 'NT';
        setEditRoleValue(chosen.role || '');
      }
    });
  }

  if (editRoleSelect) {
    editRoleSelect.addEventListener('change', () => {
      if (editRoleSelect.value === '__CUSTOM__') {
        editRoleCustomInput.classList.remove('hidden');
      } else {
        editRoleCustomInput.classList.add('hidden');
      }
    });
  }

  if (saveShiftEditBtn) {
    saveShiftEditBtn.addEventListener('click', () => {
      if (!activeSwapContext) return;
      updateFocusShiftForDay(
        activeSwapContext.iso,
        editShiftSelect.value,
        getEditRoleValue(),
        swapColleagueSelect.value
      );
    });
  }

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

  if (syncBadge) {
    syncBadge.style.cursor = 'pointer';
    syncBadge.title = 'Bấm để đồng bộ lại với Firebase';
    syncBadge.addEventListener('click', async () => {
      const ok = await pullFromFirebase(true);
      showToast(ok ? '✓ Đã đồng bộ dữ liệu mới nhất từ Firebase!' : 'Không kết nối được Firebase.', ok ? 'success' : 'error');
    });
  }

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
  startRealtimeSync();

  // Đăng ký Service Worker để dùng offline sau lần mở đầu tiên
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
})();
