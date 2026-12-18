(function () {
  'use strict';

  const CACHE_KEY = 'doe_roster_watch_cache_v1';
  const FIRESTORE_URL =
    'https://firestore.googleapis.com/v1/projects/checkbills-smphuc/databases/(default)/documents/doe_roster/main';

  const {
    formatDateVN,
    getWeekdayVN,
    classifyShift,
    formatShiftRange,
    getShiftWindow,
    getShiftOverlap,
    isFocusPerson
  } = window.RosterParser;

  let rosters = [];
  let viewYear = new Date().getFullYear();
  let viewMonth = new Date().getMonth() + 1;
  let selectedISO = toTodayISO();

  const wPrevBtn = document.getElementById('wPrevBtn');
  const wNextBtn = document.getElementById('wNextBtn');
  const wMonthLabel = document.getElementById('wMonthLabel');
  const wTodayBtn = document.getElementById('wTodayBtn');
  const wQuickSummary = document.getElementById('wQuickSummary');
  const wSyncStatus = document.getElementById('wSyncStatus');
  const wCalView = document.getElementById('wCalView');
  const wDetailView = document.getElementById('wDetailView');
  const wCalGrid = document.getElementById('wCalGrid');
  const wBackBtn = document.getElementById('wBackBtn');
  const wDetailTitle = document.getElementById('wDetailTitle');
  const wHeroCard = document.getElementById('wHeroCard');
  const wMeetupCard = document.getElementById('wMeetupCard');
  const wSameCount = document.getElementById('wSameCount');
  const wSameList = document.getElementById('wSameList');
  const wOtherCount = document.getElementById('wOtherCount');
  const wOtherList = document.getElementById('wOtherList');
  const wToast = document.getElementById('wToast');

  function toTodayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  let toastTimer = null;
  function showToast(msg) {
    if (!wToast) return;
    wToast.textContent = msg;
    wToast.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      wToast.classList.add('hidden');
    }, 2200);
  }

  function shiftClass(shift) {
    const k = classifyShift(shift);
    if (k === 'morning') return 's-morning';
    if (k === 'afternoon') return 's-afternoon';
    if (k === 'evening') return 's-evening';
    return 's-off';
  }

  function shortShift(shift) {
    const s = String(shift || '').trim();
    if (!s) return '—';
    if (/^NT$/i.test(s)) return 'NT';
    if (/^\d{1,2}$/.test(s)) return `${s}h`;
    return s;
  }

  function getShiftSortOrder(shift) {
    const n = parseInt(shift, 10);
    if (isNaN(n)) return 999;
    return n === 0 ? 24 : n;
  }

  function loadCache() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) rosters = parsed;
      }
    } catch {}
  }

  function saveCache() {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(rosters));
    } catch {}
  }

  function setTab(mode) {
    if (mode === 'detail') {
      wCalView.classList.add('hidden');
      wDetailView.classList.remove('hidden');
      window.scrollTo(0, 0);
    } else {
      wDetailView.classList.add('hidden');
      wCalView.classList.remove('hidden');
    }
  }

  // Cho phép MainActivity.java gọi khi bấm/vuốt Back hệ thống
  window.__watchOnBack = function () {
    if (wDetailView && !wDetailView.classList.contains('hidden')) {
      setTab('cal');
      return 'CAL';
    }
    return 'ROOT';
  };

  function getMonthDayMap(year, month) {
    const prefix = `${year}-${String(month).padStart(2, '0')}-`;
    const dayMap = {};
    const sorted = [...rosters].sort((a, b) => (a.uploadedAt || '').localeCompare(b.uploadedAt || ''));
    for (const r of sorted) {
      for (const d of r.dates || []) {
        if (!d.iso.startsWith(prefix)) continue;
        dayMap[d.iso] = {
          iso: d.iso,
          entries: (r.staff || []).map((p) => {
            const c = (p.schedule && p.schedule[d.iso]) || { shift: '', role: '' };
            return {
              name: p.name,
              normName: p.normName,
              phones: p.phones || [],
              shift: c.shift || '',
              role: c.role || ''
            };
          })
        };
      }
    }
    return dayMap;
  }

  function subtractInterval(intervals, cutS, cutE) {
    const out = [];
    for (const [s, e] of intervals) {
      if (cutE <= s || cutS >= e) out.push([s, e]);
      else {
        if (cutS > s) out.push([s, cutS]);
        if (cutE < e) out.push([cutE, e]);
      }
    }
    return out;
  }

  function intersectIntervals(a, b) {
    const out = [];
    for (const [a1, a2] of a) {
      for (const [b1, b2] of b) {
        const s = Math.max(a1, b1);
        const e = Math.min(a2, b2);
        if (e - s >= 0.5) out.push([s, e]);
      }
    }
    return out;
  }

  function fmtHR(s, e) {
    return `${String(s).padStart(2, '0')}h–${String(e).padStart(2, '0')}h`;
  }

  function computeMeetupSummary(iso, focusEntry) {
    if (!focusEntry) return { cls: 'w-meetup-card hidden', html: '', short: '' };

    const [y, m, d] = iso.split('-').map(Number);
    const dow = new Date(y, m - 1, d).getDay();
    const isWeekend = dow === 0 || dow === 6;
    const isBadminton = dow === 1 || dow === 3;

    let wifeFree = [[6, 23]];
    const wKind = classifyShift(focusEntry.shift);
    if (wKind !== 'off' && focusEntry.shift) {
      const w = getShiftWindow(focusEntry.shift);
      if (w) wifeFree = subtractInterval(wifeFree, Math.max(6, w[0]), Math.min(23, w[1]));
    }

    const husbandBase = isWeekend ? [[6, 23]] : [[6, 8], [17, 23]];
    const meetNormal = intersectIntervals(husbandBase, wifeFree);

    let cls = 'w-meetup-card';
    let text = '';
    let short = '';

    if (isWeekend) {
      if (wKind === 'off' || !focusEntry.shift) {
        cls += ' is-free';
        text = '<strong>Cả ngày (06h–23h)</strong> — Cuối tuần cả hai cùng nghỉ!';
        short = 'Cả ngày';
      } else if (meetNormal.length) {
        cls += ' is-free';
        const rTxt = meetNormal.map(([s, e]) => fmtHR(s, e)).join(', ');
        text = `Gặp được: <strong>${rTxt}</strong>`;
        short = rTxt;
      } else {
        cls += ' is-none';
        text = 'Khó gặp trong ngày do lịch Thông bận.';
        short = 'Khó gặp';
      }
    } else if (isBadminton) {
      const meetBad = intersectIntervals([[6, 8], [20, 23]], wifeFree).filter(([s]) => s >= 19);
      const morn = meetNormal.filter(([, e]) => e <= 8).map(([s, e]) => fmtHR(s, e));
      const parts = [];
      if (morn.length) parts.push(`Sáng: <strong>${morn.join(', ')}</strong>`);
      if (meetBad.length) {
        cls += ' is-free';
        parts.push(`Tối (đánh cầu 19h–20h): <strong>19h/20h–${meetBad[0][1]}h</strong>`);
        short = `Tối 19h/20h–${meetBad[0][1]}h`;
      } else if (meetNormal.some(([s]) => s >= 17)) {
        const ev = meetNormal.filter(([s]) => s >= 17).map(([s, e]) => fmtHR(s, e)).join(', ');
        parts.push(`Tối (nếu nghỉ cầu): <strong>${ev}</strong>`);
        short = morn[0] || `Tối ${ev}`;
      } else if (morn.length) {
        short = `Sáng ${morn[0]}`;
      }
      if (!parts.length) {
        cls += ' is-none';
        text = `Không trùng giờ rảnh (Thông ${formatShiftRange(focusEntry.shift)}, Phúc 08h–17h).`;
        short = 'Khó gặp';
      } else {
        text = parts.join('<br>');
      }
    } else {
      if (!meetNormal.length) {
        cls += ' is-none';
        text = `Khó gặp (Phúc 08h–17h, Thông ${formatShiftRange(focusEntry.shift)}).`;
        short = 'Khó gặp';
      } else {
        if (meetNormal.some(([s]) => s >= 17)) cls += ' is-free';
        const rTxt = meetNormal.map(([s, e]) => fmtHR(s, e)).join(', ');
        text = `Gặp được: <strong>${rTxt}</strong>`;
        short = rTxt;
      }
    }

    return { cls, html: `<div class="w-meetup-title">💑 Giờ gặp nhau</div><div>${text}</div>`, short };
  }

  function bindLongPressCopy(el, phones) {
    if (!phones || !phones.length) return;
    const phone = phones[0];
    let timer = null;

    const start = () => {
      timer = setTimeout(async () => {
        timer = null;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(phone);
          } else {
            const ta = document.createElement('textarea');
            ta.value = phone;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
          }
          showToast(`✓ Đã copy SĐT: ${phone}`);
        } catch {
          showToast(`SĐT: ${phone}`);
        }
      }, 500);
    };

    const cancel = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchend', cancel);
    el.addEventListener('touchmove', cancel);
    el.addEventListener('touchcancel', cancel);
    el.addEventListener('mousedown', start);
    el.addEventListener('mouseup', cancel);
    el.addEventListener('mouseleave', cancel);
  }

  function render() {
    wMonthLabel.textContent = `${String(viewMonth).padStart(2, '0')}/${viewYear}`;
    const dayMap = getMonthDayMap(viewYear, viewMonth);
    const todayISO = toTodayISO();

    // Calendar grid
    wCalGrid.innerHTML = '';
    const firstDay = new Date(viewYear, viewMonth - 1, 1);
    const daysInMonth = new Date(viewYear, viewMonth, 0).getDate();
    const startOffset = (firstDay.getDay() + 6) % 7;

    for (let i = 0; i < startOffset; i++) {
      const pad = document.createElement('div');
      pad.className = 'w-cell is-pad';
      wCalGrid.appendChild(pad);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${viewYear}-${String(viewMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dayData = dayMap[iso];
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'w-cell';
      if (iso === todayISO) cell.classList.add('is-today');
      if (iso === selectedISO) cell.classList.add('is-selected');

      const focusEntry = dayData && dayData.entries.find((e) => isFocusPerson(e));
      const shiftHtml = focusEntry && focusEntry.shift
        ? `<div class="w-shift ${shiftClass(focusEntry.shift)}">${escapeHtml(shortShift(focusEntry.shift))}</div>`
        : `<div class="w-shift s-off">—</div>`;
      const roleHtml = focusEntry && focusEntry.role
        ? `<div class="w-role">${escapeHtml(focusEntry.role)}</div>`
        : '';

      cell.innerHTML = `<div class="w-day-num">${day}</div>${shiftHtml}${roleHtml}`;
      cell.addEventListener('click', () => {
        if (selectedISO === iso) {
          setTab('detail');
        } else {
          selectedISO = iso;
          render();
        }
      });
      wCalGrid.appendChild(cell);
    }

    // Quick summary line under calendar for selectedISO
    const selectedDayData = dayMap[selectedISO];
    const selectedFocus = selectedDayData && selectedDayData.entries.find((e) => isFocusPerson(e));
    if (wQuickSummary) {
      if (selectedFocus) {
        const [, mm, dd] = selectedISO.split('-');
        const shiftTxt = formatShiftRange(selectedFocus.shift);
        const roleTxt = selectedFocus.role ? ` (${selectedFocus.role})` : '';
        const meet = computeMeetupSummary(selectedISO, selectedFocus);
        wQuickSummary.classList.remove('hidden');
        wQuickSummary.innerHTML = `<strong>${dd}/${mm}:</strong> ${escapeHtml(shiftTxt)}${escapeHtml(roleTxt)}${meet.short ? ` • 💑 ${escapeHtml(meet.short)}` : ''}`;
      } else {
        wQuickSummary.classList.add('hidden');
      }
    }

    // Detail view
    wDetailTitle.textContent = `${formatDateVN(selectedISO)} (${getWeekdayVN(selectedISO)})`;
    if (!selectedDayData) {
      wHeroCard.innerHTML = '<div class="w-empty">Chưa có lịch ngày này.</div>';
      wMeetupCard.className = 'w-meetup-card hidden';
      wSameCount.textContent = '0';
      wOtherCount.textContent = '0';
      wSameList.innerHTML = '';
      wOtherList.innerHTML = '';
      return;
    }

    if (selectedFocus) {
      wHeroCard.innerHTML = `
        <div>
          <div class="w-hero-name">${escapeHtml(selectedFocus.name)}</div>
          <div class="w-hero-sub">${selectedFocus.phones.length ? '📞 ' + escapeHtml(selectedFocus.phones.join(' / ')) : ''}</div>
        </div>
        <div class="w-hero-badges">
          <span class="w-big-shift ${shiftClass(selectedFocus.shift)}">${escapeHtml(formatShiftRange(selectedFocus.shift))}</span>
          ${selectedFocus.role ? `<span class="w-role-pill">${escapeHtml(selectedFocus.role)}</span>` : ''}
        </div>
      `;
    } else {
      wHeroCard.innerHTML = '<div class="w-empty">Không tìm thấy Lý Ngọc Thông.</div>';
    }

    const meetInfo = computeMeetupSummary(selectedISO, selectedFocus);
    wMeetupCard.className = meetInfo.cls;
    wMeetupCard.innerHTML = meetInfo.html;

    const focusShift = selectedFocus ? selectedFocus.shift : '';
    const isWorking = focusShift && classifyShift(focusShift) !== 'off';
    const others = selectedDayData.entries.filter((e) => !isFocusPerson(e));

    const same = [];
    const diffMap = new Map();
    for (const p of others) {
      const k = classifyShift(p.shift);
      if (k === 'off' || !p.shift) continue;
      if (isWorking && p.shift === focusShift) {
        same.push(p);
      } else {
        if (!diffMap.has(p.shift)) diffMap.set(p.shift, []);
        diffMap.get(p.shift).push(p);
      }
    }

    wSameCount.textContent = same.length;
    wSameList.innerHTML = '';
    if (!isWorking) {
      wSameList.innerHTML = '<div class="w-empty">HÔM NAY VỢ NGHỈ KHÔNG ĐI LÀM</div>';
    } else if (!same.length) {
      wSameList.innerHTML = '<div class="w-empty">Không có ai làm cùng ca.</div>';
    } else {
      same.forEach((p) => {
        const el = document.createElement('div');
        el.className = 'w-item is-same';
        el.innerHTML = `
          <div>
            <div class="w-item-name">${escapeHtml(p.name)}</div>
            <div class="w-item-sub">${p.phones.length ? escapeHtml(p.phones.join(' / ')) : '—'}</div>
          </div>
          <div class="w-hero-badges">
            <span class="w-role-pill">${escapeHtml(p.role || shortShift(p.shift))}</span>
          </div>
        `;
        bindLongPressCopy(el, p.phones);
        wSameList.appendChild(el);
      });
    }

    const diffTotal = Array.from(diffMap.values()).reduce((s, arr) => s + arr.length, 0);
    wOtherCount.textContent = diffTotal;
    wOtherList.innerHTML = '';
    if (!diffTotal) {
      wOtherList.innerHTML = '<div class="w-empty">Không có ca khác.</div>';
    } else {
      const sortedShifts = Array.from(diffMap.keys()).sort(
        (a, b) => getShiftSortOrder(a) - getShiftSortOrder(b)
      );
      for (const sKey of sortedShifts) {
        const group = document.createElement('div');
        group.className = 'w-shift-group';
        const ov = isWorking ? getShiftOverlap(focusShift, sKey) : null;

        const head = document.createElement('div');
        head.className = 'w-group-head';
        head.innerHTML = `<span class="w-role-pill ${shiftClass(sKey)}">Ca ${escapeHtml(formatShiftRange(sKey))}</span> <span>(${diffMap.get(sKey).length})</span>${ov ? `<span class="w-overlap-tag">${escapeHtml(ov.label)}</span>` : ''}`;
        group.appendChild(head);

        diffMap.get(sKey).forEach((p) => {
          const el = document.createElement('div');
          el.className = 'w-item';
          el.innerHTML = `
            <div>
              <div class="w-item-name">${escapeHtml(p.name)}</div>
              <div class="w-item-sub">${p.phones.length ? escapeHtml(p.phones.join(' / ')) : '—'}</div>
            </div>
            <div class="w-hero-badges">
              ${p.role ? `<span class="w-role-pill">${escapeHtml(p.role)}</span>` : ''}
            </div>
          `;
          bindLongPressCopy(el, p.phones);
          group.appendChild(el);
        });

        wOtherList.appendChild(group);
      }
    }
  }

  async function syncFirebase() {
    wSyncStatus.textContent = '☁️ Đang đồng bộ Firebase...';
    wSyncStatus.className = 'w-sync-line';
    try {
      const res = await fetch(FIRESTORE_URL, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const rawStr = json.fields && json.fields.rostersJson && json.fields.rostersJson.stringValue;
      if (!rawStr) throw new Error('Chưa có dữ liệu');
      const parsed = JSON.parse(rawStr);
      if (Array.isArray(parsed)) {
        rosters = parsed;
        saveCache();
        render();
        wSyncStatus.textContent = `☁️ Đã đồng bộ (${rosters.length} kỳ lịch)`;
        wSyncStatus.className = 'w-sync-line is-ok';
      }
    } catch (err) {
      wSyncStatus.textContent = rosters.length
        ? `⚠️ Đang xem bản offline (${rosters.length} kỳ)`
        : '⚠️ Chưa kết nối được Firebase';
      wSyncStatus.className = 'w-sync-line is-err';
    }
  }

  // Swipe left-to-right in Detail view to return to Calendar
  let touchStartX = 0;
  let touchStartY = 0;
  wDetailView.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    },
    { passive: true }
  );
  wDetailView.addEventListener(
    'touchend',
    (e) => {
      if (!e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (dx > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        setTab('cal');
      }
    },
    { passive: true }
  );

  // Events
  wPrevBtn.addEventListener('click', () => {
    viewMonth--;
    if (viewMonth < 1) { viewMonth = 12; viewYear--; }
    render();
  });
  wNextBtn.addEventListener('click', () => {
    viewMonth++;
    if (viewMonth > 12) { viewMonth = 1; viewYear++; }
    render();
  });
  wTodayBtn.addEventListener('click', () => {
    const now = new Date();
    viewYear = now.getFullYear();
    viewMonth = now.getMonth() + 1;
    selectedISO = toTodayISO();
    render();
    setTab('cal');
  });
  wBackBtn.addEventListener('click', () => setTab('cal'));
  wSyncStatus.addEventListener('click', syncFirebase);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      syncFirebase();
    }
  });

  // Register Service Worker for offline OTA caching
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Init
  loadCache();
  render();
  syncFirebase();
})();
