(function () {
  'use strict';

  const STORAGE_KEY = 'doe_roster_store_v1';
  const GIST_CFG_KEY = 'doe_roster_gist_cfg_v1';
  const FIXED_GIST_ID = 'ed175349f7264c842df13115cbf9aab2';
  const GIST_FILENAME = 'doe-rosters-backup.json';
  const DEFAULT_FOCUS_NORM = 'ly ngoc thong';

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
  const manageBtn = document.getElementById('manageBtn');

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
  const gistIdInput = document.getElementById('gistIdInput');
  const gistTokenInput = document.getElementById('gistTokenInput');
  const gistPullBtn = document.getElementById('gistPullBtn');
  const gistPushBtn = document.getElementById('gistPushBtn');
  const gistShareBtn = document.getElementById('gistShareBtn');
  const gistStatus = document.getElementById('gistStatus');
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
    store = { rosters: [], focusNormName: DEFAULT_FOCUS_NORM };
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
        html = `<div class="meetup-title">💑 Giờ gặp nhau (Phúc &amp; Thông)</div>
          <div class="meetup-detail"><strong>Cả ngày (06h–23h)</strong> — Cuối tuần Phúc nghỉ và Thông cũng nghỉ!</div>`;
      } else if (meetNormal.length > 0) {
        statusClass += ' is-free';
        const txt = meetNormal.map(([s, e]) => formatHourRange(s, e)).join(', ');
        html = `<div class="meetup-title">💑 Giờ gặp nhau (Phúc &amp; Thông)</div>
          <div class="meetup-detail">Gặp được lúc: <strong>${txt}</strong></div>
          <div class="meetup-note">Cuối tuần Phúc rảnh cả ngày, tránh giờ Thông làm (${formatShiftRange(focusEntry.shift)}).</div>`;
      } else {
        statusClass += ' is-none';
        html = `<div class="meetup-title">💑 Giờ gặp nhau (Phúc &amp; Thông)</div>
          <div class="meetup-detail">Khó gặp trong ngày do lịch Thông bận kín khung sinh hoạt.</div>`;
      }
    } else if (isBadmintonDay) {
      const husbandAfterBadminton = [[6, 8], [20, 23]];
      const meetBadminton = intersectIntervals(husbandAfterBadminton, wifeFree);
      const eveningNormal = meetNormal.filter(([s]) => s >= 17);
      const eveningBadminton = meetBadminton.filter(([s]) => s >= 19);

      if (meetNormal.length === 0) {
        statusClass += ' is-none';
        html = `<div class="meetup-title">💑 Giờ gặp nhau (Phúc &amp; Thông)</div>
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
        html = `<div class="meetup-title">💑 Giờ gặp nhau (${dow === 1 ? 'Thứ 2' : 'Thứ 4'} • Phúc &amp; Thông)</div>
          <div class="meetup-detail">${parts.join(' • ')}</div>
          <div class="meetup-note">Phúc làm 08h–17h, T2/T4 có thể đánh cầu đến 19h–20h.</div>`;
      }
    } else {
      // T3, T5, T6
      if (meetNormal.length === 0) {
        statusClass += ' is-none';
        html = `<div class="meetup-title">💑 Giờ gặp nhau (Phúc &amp; Thông)</div>
          <div class="meetup-detail">Khó gặp trong ngày (Phúc làm 08h–17h, Thông làm ${formatShiftRange(focusEntry.shift)}).</div>`;
      } else {
        const hasEvening = meetNormal.some(([s]) => s >= 17);
        if (hasEvening) statusClass += ' is-free';
        const txt = meetNormal.map(([s, e]) => formatHourRange(s, e)).join(', ');
        html = `<div class="meetup-title">💑 Giờ gặp nhau (Phúc &amp; Thông)</div>
          <div class="meetup-detail">Gặp được lúc: <strong>${txt}</strong></div>
          <div class="meetup-note">Lịch Phúc làm 08h–17h.</div>`;
      }
    }

    meetupBox.className = statusClass;
    meetupBox.innerHTML = html;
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
    if (swapNormName) {
      const colleague = targetRoster.staff.find((p) => p.normName === swapNormName);
      if (colleague) {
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
    saveStore();
    renderAll();
    const msg = swappedWithName
      ? `✓ Đã đổi ca ngày ${formatDateVN(iso)} với ${swappedWithName} (${formatShiftRange(cleanShift)})!`
      : `✓ Đã đổi ca ngày ${formatDateVN(iso)} thành ${formatShiftRange(cleanShift)}!`;
    showToast(msg, 'success');
    autoSyncPush();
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
      const swappable = dayData.entries
        .filter((e) => !isFocusPerson(e))
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name, 'vi'));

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
        <div id="shiftEditForm" class="shift-edit-form hidden">
          <select id="swapColleagueSelect" class="role-select shift-edit-full" title="Chọn người đổi ca cùng">
            <option value="">— Tự chỉnh ca (không hoán đổi người) —</option>
            ${swappable
              .map(
                (c) =>
                  `<option value="${escapeHtml(c.normName)}">${escapeHtml(c.name)} — ${escapeHtml(
                    formatShiftRange(c.shift)
                  )}${c.role ? ' (' + escapeHtml(c.role) + ')' : ''}</option>`
              )
              .join('')}
          </select>
          <select id="editShiftSelect" class="role-select">
            <option value="NT">Nghỉ (NT)</option>
            ${Object.keys(SHIFT_WINDOWS)
              .sort((a, b) => getShiftSortOrder(a) - getShiftSortOrder(b))
              .map((k) => `<option value="${k}">Ca ${formatShiftRange(k)}</option>`)
              .join('')}
          </select>
          <input type="text" id="editRoleInput" class="search-input" placeholder="Vị trí (ALL, HT...)" />
          <div class="shift-edit-actions">
            <button type="button" id="cancelShiftEditBtn" class="btn btn-ghost">Hủy</button>
            <button type="button" id="saveShiftEditBtn" class="btn btn-primary">Lưu đổi ca</button>
          </div>
        </div>
      `;

      const editBtn = document.getElementById('editFocusShiftBtn');
      const editForm = document.getElementById('shiftEditForm');
      const swapSelect = document.getElementById('swapColleagueSelect');
      const editShiftSelect = document.getElementById('editShiftSelect');
      const editRoleInput = document.getElementById('editRoleInput');
      const cancelBtn = document.getElementById('cancelShiftEditBtn');
      const saveBtn = document.getElementById('saveShiftEditBtn');

      swapSelect.addEventListener('change', () => {
        const chosen = swappable.find((c) => c.normName === swapSelect.value);
        if (chosen) {
          editShiftSelect.value = chosen.shift || 'NT';
          editRoleInput.value = chosen.role || '';
        }
      });

      editBtn.addEventListener('click', () => {
        swapSelect.value = '';
        editShiftSelect.value = focusEntry.shift || 'NT';
        editRoleInput.value = focusEntry.role || '';
        editForm.classList.toggle('hidden');
      });
      cancelBtn.addEventListener('click', () => {
        editForm.classList.add('hidden');
      });
      saveBtn.addEventListener('click', () => {
        updateFocusShiftForDay(iso, editShiftSelect.value, editRoleInput.value, swapSelect.value);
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
    const cfg = loadGistConfig();
    if (cfg.token) {
      showToast(`✓ Đã đọc lịch "${roster.dateRangeText}" (${roster.staff.length} NV). Đang đồng bộ Gist...`, 'success');
      const ok = await pushToGist(true);
      if (ok) {
        showToast(`✓ Đã lưu & đồng bộ lịch "${roster.dateRangeText}" lên Gist!`, 'success');
      } else {
        showToast(`Đã lưu lịch trên máy, nhưng chưa đồng bộ được lên Gist.`, 'error');
      }
    } else {
      if (cfg.gistId) {
        setSyncBadge('⚠️ Chưa đồng bộ', 'error');
      }
      showToast(`✓ Đã nạp lịch "${roster.dateRangeText}" (${roster.staff.length} nhân viên).`, 'success');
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

  // --- GitHub Gist Sync ---
  function loadGistConfig() {
    try {
      const raw = localStorage.getItem(GIST_CFG_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return {
        gistId: FIXED_GIST_ID,
        token: parsed.token || '',
        lastSyncedSig: parsed.lastSyncedSig || ''
      };
    } catch {
      return { gistId: FIXED_GIST_ID, token: '', lastSyncedSig: '' };
    }
  }

  function saveGistConfig(cfg) {
    try {
      localStorage.setItem(
        GIST_CFG_KEY,
        JSON.stringify({
          gistId: FIXED_GIST_ID,
          token: cfg.token || '',
          lastSyncedSig: cfg.lastSyncedSig || ''
        })
      );
    } catch (err) {
      console.error('Lỗi lưu cấu hình Gist:', err);
    }
  }

  let lastPullAt = 0;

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

  function showGistStatus(msg, isError = false) {
    if (!gistStatus) return;
    gistStatus.textContent = msg;
    gistStatus.className = `upload-status ${isError ? 'error' : 'success'}`;
  }

  function getStoreSignature(rosters) {
    try {
      return JSON.stringify(
        (rosters || []).map((r) => {
          const focus = (r.staff || []).find((p) => isFocusPerson(p));
          return {
            id: r.id,
            uploadedAt: r.uploadedAt || '',
            staffCount: (r.staff || []).length,
            datesCount: (r.dates || []).length,
            focusSchedule: focus ? focus.schedule : null
          };
        })
      );
    } catch {
      return '';
    }
  }

  async function verifySyncWithGist(silent = true) {
    const cfg = loadGistConfig();
    if (!cfg.gistId) {
      setSyncBadge('');
      return;
    }
    try {
      setSyncBadge('☁️ Đang kiểm tra...', 'syncing');
      const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(cfg.gistId)}`, {
        headers: { Accept: 'application/vnd.github+json' },
        cache: 'no-store'
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const fileObj = (data.files && (data.files[GIST_FILENAME] || Object.values(data.files)[0])) || null;
      if (!fileObj || !fileObj.content) throw new Error('Gist trống');
      const remote = JSON.parse(fileObj.content);
      const remoteSig = getStoreSignature(remote.rosters);
      const localSig = getStoreSignature(store.rosters);

      if (remoteSig === localSig) {
        saveGistConfig({ ...cfg, lastSyncedSig: localSig });
        setSyncBadge('☁️ Đã đồng bộ', 'ok');
        if (!silent) showToast('✓ Dữ liệu trên máy khớp 100% với Gist!', 'success');
      } else {
        setSyncBadge('⚠️ Chưa đồng bộ', 'error');
        if (!silent) showToast('Dữ liệu trên máy khác với Gist. Đang đồng bộ lại...', 'error');
      }
      lastPullAt = Date.now();
    } catch {
      setSyncBadge('⚠️ Chưa đồng bộ', 'error');
      if (!silent) showToast('Không kiểm tra được kết nối tới Gist.', 'error');
    }
  }

  async function pullFromGist(gistId, silent = false) {
    const cfg = loadGistConfig();
    const id = FIXED_GIST_ID;
    if (!id) {
      if (!silent) showGistStatus('Vui lòng nhập Gist ID để tải lịch về.', true);
      return false;
    }
    try {
      setSyncBadge('☁️ Đang tải...', 'syncing');
      if (!silent) showGistStatus('Đang tải dữ liệu từ GitHub Gist...');
      const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(id)}`, {
        headers: { Accept: 'application/vnd.github+json' },
        cache: 'no-store'
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} — kiểm tra lại Gist ID.`);
      const data = await res.json();
      const fileObj = (data.files && (data.files[GIST_FILENAME] || Object.values(data.files)[0])) || null;
      if (!fileObj || !fileObj.content) {
        throw new Error('Gist không chứa dữ liệu lịch hợp lệ.');
      }
      const imported = JSON.parse(fileObj.content);
      if (!imported || !Array.isArray(imported.rosters)) {
        throw new Error('Dữ liệu trong Gist không đúng định dạng.');
      }
      store.rosters = imported.rosters.slice().sort((a, b) => a.startISO.localeCompare(b.startISO));
      saveStore();
      const syncedSig = getStoreSignature(store.rosters);
      saveGistConfig({
        gistId: id,
        token: gistTokenInput && gistTokenInput.value.trim() ? gistTokenInput.value.trim() : cfg.token,
        lastSyncedSig: syncedSig
      });
      lastPullAt = Date.now();
      renderSavedRosterList();
      if (store.rosters.length > 0 && !selectedISO) {
        const latest = store.rosters[store.rosters.length - 1];
        const [y, m] = latest.startISO.split('-').map(Number);
        viewYear = y;
        viewMonth = m;
        selectedISO = latest.startISO;
      }
      renderAll();
      setSyncBadge('☁️ Đã đồng bộ', 'ok');
      if (!silent) showGistStatus(`Đã tải ${imported.rosters.length} kỳ lịch từ Gist!`);
      return true;
    } catch (err) {
      setSyncBadge('⚠️ Chưa đồng bộ', 'error');
      if (!silent) showGistStatus(`Lỗi tải Gist: ${err.message}`, true);
      return false;
    }
  }

  async function pushToGist(silent = false) {
    const cfg = loadGistConfig();
    const id = FIXED_GIST_ID;
    const token = (gistTokenInput && gistTokenInput.value.trim()) || cfg.token || '';
    if (!token) {
      if (id) setSyncBadge('⚠️ Chưa đồng bộ', 'error');
      if (!silent) showGistStatus('Cần nhập GitHub Token (quyền gist) để đẩy dữ liệu lên.', true);
      return false;
    }
    try {
      setSyncBadge('☁️ Đang đồng bộ...', 'syncing');
      if (!silent) showGistStatus('Đang đẩy lịch lên GitHub Gist...');
      const payload = {
        description: 'DOE Roster Calendar Backup (Lý Ngọc Thông)',
        public: false,
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify(store, null, 2)
          }
        }
      };

      const url = id
        ? `https://api.github.com/gists/${encodeURIComponent(id)}`
        : 'https://api.github.com/gists';
      const method = id ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || `HTTP ${res.status}`);
      }
      const data = await res.json();
      if (gistIdInput) gistIdInput.value = data.id;

      // Xác minh lại nội dung đã lưu trên Gist khớp với dữ liệu máy
      const remoteFile = data.files && data.files[GIST_FILENAME];
      let verified = false;
      const localSig = getStoreSignature(store.rosters);
      if (remoteFile && remoteFile.content) {
        try {
          const parsedRemote = JSON.parse(remoteFile.content);
          verified = getStoreSignature(parsedRemote.rosters) === localSig;
        } catch {
          verified = false;
        }
      }
      saveGistConfig({ gistId: data.id, token, lastSyncedSig: verified ? localSig : '' });
      lastPullAt = Date.now();
      if (verified) {
        setSyncBadge('☁️ Đã đồng bộ', 'ok');
        if (!silent) showGistStatus(`Đã đồng bộ & xác minh trên Gist thành công! Gist ID: ${data.id}`);
      } else {
        setSyncBadge('⚠️ Chưa đồng bộ', 'error');
        if (!silent) showGistStatus('Đã gửi lên Gist nhưng xác minh chưa khớp.', true);
      }
      return verified;
    } catch (err) {
      setSyncBadge('⚠️ Chưa đồng bộ', 'error');
      if (!silent) showGistStatus(`Lỗi đẩy Gist: ${err.message}`, true);
      return false;
    }
  }

  function autoSyncPush() {
    const cfg = loadGistConfig();
    if (cfg.token) {
      pushToGist(true);
    }
  }

  function openModal(modal) {
    modal.classList.remove('hidden');
  }

  function closeModal(modal) {
    modal.classList.add('hidden');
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
    const cfg = loadGistConfig();
    if (gistIdInput) gistIdInput.value = FIXED_GIST_ID;
    if (gistTokenInput) gistTokenInput.value = cfg.token || '';
    if (gistStatus) gistStatus.classList.add('hidden');
    renderSavedRosterList();
    openModal(manageModal);
  });

  if (gistPullBtn) {
    gistPullBtn.addEventListener('click', () => {
      pullFromGist(gistIdInput.value);
    });
  }

  if (gistPushBtn) {
    gistPushBtn.addEventListener('click', () => {
      pushToGist();
    });
  }

  if (gistShareBtn) {
    gistShareBtn.addEventListener('click', async () => {
      const id = gistIdInput.value.trim();
      if (!id) {
        showGistStatus('Chưa có Gist ID. Hãy bấm "Đẩy lên Gist" trước để tạo.', true);
        return;
      }
      const shareUrl = `${window.location.origin}${window.location.pathname}?gist=${encodeURIComponent(id)}`;
      try {
        await navigator.clipboard.writeText(shareUrl);
        showGistStatus(`Đã copy link: ${shareUrl}`);
      } catch {
        showGistStatus(`Link chia sẻ: ${shareUrl}`);
      }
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
    syncBadge.title = 'Bấm để kiểm tra lại đồng bộ với Gist';
    syncBadge.addEventListener('click', () => {
      verifySyncWithGist(false);
    });
  }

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
    autoSyncPush();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const cfg = loadGistConfig();
      if (cfg.gistId && Date.now() - lastPullAt > 30000) {
        pullFromGist(cfg.gistId, true);
      }
    }
  });

  // --- Init ---
  loadStore();

  // Nếu URL có ?gist=... thì lưu Gist ID và tự tải dữ liệu mới nhất
  const urlParams = new URLSearchParams(window.location.search);
  const urlGistId = urlParams.get('gist');
  if (urlGistId) {
    const cfg = loadGistConfig();
    saveGistConfig({ gistId: urlGistId.trim(), token: cfg.token || '' });
  }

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

  const activeGistCfg = loadGistConfig();
  if (activeGistCfg.gistId) {
    pullFromGist(activeGistCfg.gistId, true);
  }

  // Đăng ký Service Worker để dùng offline sau lần mở đầu tiên
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
})();
