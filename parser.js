// Bộ phân tích file DOE ROSTER (.csv, .xlsx, .xls)
(function (global) {
  'use strict';

  function parseCSV(text) {
    const clean = text.replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQuotes) {
        if (ch === '"') {
          if (clean[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          row.push(field);
          field = '';
        } else if (ch === '\r') {
          if (clean[i + 1] === '\n') i++;
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        } else if (ch === '\n') {
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        } else {
          field += ch;
        }
      }
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    return rows;
  }

  function normalizeText(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function cellStr(val) {
    if (val === null || val === undefined) return '';
    return String(val).trim();
  }

  function toISO(year, month, day) {
    const y = String(year).padStart(4, '0');
    const m = String(month).padStart(2, '0');
    const d = String(day).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseDateDMY(dStr, mStr, yStr) {
    const d = parseInt(dStr, 10);
    const m = parseInt(mStr, 10);
    let y = parseInt(yStr, 10);
    if (y < 100) y += 2000;
    return new Date(y, m - 1, d);
  }

  function formatDateVN(iso) {
    const [y, m, d] = iso.split('-');
    return `${parseInt(d, 10)}/${parseInt(m, 10)}/${y}`;
  }

  function getWeekdayVN(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const names = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    return names[dt.getDay()];
  }

  function parseRosterRows(rawRows, sourceName = '') {
    if (!rawRows || rawRows.length < 5) {
      throw new Error('File không đủ dữ liệu bảng lịch.');
    }

    const rows = rawRows.map((r) => (Array.isArray(r) ? r.map((c) => (c == null ? '' : String(c))) : []));

    // 1. Tìm dòng header chứa "No." và các số ngày (1, 2, 3...)
    let headerRowIdx = -1;
    for (let i = 0; i < Math.min(rows.length, 15); i++) {
      const c0 = cellStr(rows[i][0]).toLowerCase();
      const c1 = cellStr(rows[i][1]).toLowerCase();
      if (
        c0 === 'no.' ||
        c0 === 'no' ||
        c0 === 'stt' ||
        c1.includes('full name') ||
        c1.includes('họ tên')
      ) {
        headerRowIdx = i;
        break;
      }
    }

    if (headerRowIdx === -1) {
      throw new Error('Không tìm thấy dòng tiêu đề "No." / "FULL NAME" trong file.');
    }

    // 2. Lấy metadata từ các dòng phía trên headerRowIdx
    let title = 'DOE ROSTER';
    let dateRangeText = '';
    let startDateObj = null;
    let endDateObj = null;
    let approver = '';
    let noteRowIdx = -1;

    const rangeRegex = /(\d{1,2})\s*[\/\-]\s*(\d{1,2})\s*[\/\-]\s*(\d{2,4})\s*[-–~]\s*(\d{1,2})\s*[\/\-]\s*(\d{1,2})\s*[\/\-]\s*(\d{2,4})/;

    for (let i = 0; i < headerRowIdx; i++) {
      const joined = rows[i].map(cellStr).filter(Boolean).join(' ');
      if (!joined) continue;

      const rangeMatch = joined.match(rangeRegex);
      if (rangeMatch && !startDateObj) {
        dateRangeText = rangeMatch[0];
        startDateObj = parseDateDMY(rangeMatch[1], rangeMatch[2], rangeMatch[3]);
        endDateObj = parseDateDMY(rangeMatch[4], rangeMatch[5], rangeMatch[6]);
        continue;
      }

      if (joined.toUpperCase().includes('NGƯỜI DUYỆT') || joined.toUpperCase().includes('APPROVER')) {
        approver = joined.replace(/^NGƯỜI DUYỆT\s*:\s*/i, '').trim();
        continue;
      }

      if (i === 0 && !joined.match(rangeRegex)) {
        const uniqueCells = Array.from(new Set(rows[i].map(cellStr).filter(Boolean)));
        title = uniqueCells.join(' ') || 'DOE ROSTER';
        continue;
      }

      // Dòng ghi chú đặc biệt trên cột ngày (VD: X-10h-QRF)
      const dayColsHaveText = rows[i].slice(2).some((c) => cellStr(c) !== '');
      if (dayColsHaveText) {
        noteRowIdx = i;
      }
    }

    // Fallback nếu không có range trong file: lấy tháng/năm hiện tại
    if (!startDateObj) {
      const now = new Date();
      startDateObj = new Date(now.getFullYear(), now.getMonth(), 1);
    }

    // 3. Xác định các cột ngày từ headerRowIdx
    const headerRow = rows[headerRowIdx];
    const nextRow = rows[headerRowIdx + 1] || [];
    const hasWeekdayRow = nextRow.slice(2).some((c) => /^(mon|tue|wed|thu|fri|sat|sun|t2|t3|t4|t5|t6|t7|cn)$/i.test(cellStr(c)));
    const weekdayRow = hasWeekdayRow ? nextRow : [];

    const dayColumns = [];
    let curYear = startDateObj.getFullYear();
    let curMonth = startDateObj.getMonth() + 1;
    let prevDay = null;

    for (let col = 2; col < headerRow.length; col++) {
      const val = cellStr(headerRow[col]);
      if (!val) continue;
      const dayNum = parseInt(val, 10);
      if (isNaN(dayNum) || dayNum < 1 || dayNum > 31) continue;

      if (prevDay !== null && dayNum < prevDay) {
        curMonth++;
        if (curMonth > 12) {
          curMonth = 1;
          curYear++;
        }
      } else if (prevDay === null && dayNum < startDateObj.getDate()) {
        // Trường hợp hiếm nếu cột đầu tiên sang tháng mới
        curMonth++;
        if (curMonth > 12) {
          curMonth = 1;
          curYear++;
        }
      }
      prevDay = dayNum;

      const iso = toISO(curYear, curMonth, dayNum);
      const note = noteRowIdx !== -1 ? cellStr(rows[noteRowIdx][col]) : '';
      const weekdayRaw = cellStr(weekdayRow[col]);

      dayColumns.push({
        colIndex: col,
        iso,
        day: dayNum,
        month: curMonth,
        year: curYear,
        weekdayRaw,
        weekdayVN: getWeekdayVN(iso),
        note
      });
    }

    if (dayColumns.length === 0) {
      throw new Error('Không tìm thấy cột ngày hợp lệ trong file.');
    }

    const startISO = dayColumns[0].iso;
    const endISO = dayColumns[dayColumns.length - 1].iso;
    if (!dateRangeText) {
      dateRangeText = `${formatDateVN(startISO)} - ${formatDateVN(endISO)}`;
    }

    // 4. Đọc danh sách nhân viên (mỗi nhân viên gồm Row A: ca làm, Row B: vị trí/nhiệm vụ)
    const dataStartIdx = headerRowIdx + (hasWeekdayRow ? 2 : 1);
    const staff = [];

    let r = dataStartIdx;
    while (r < rows.length) {
      const rowA = rows[r];
      const c0 = cellStr(rowA[0]);
      const c1 = cellStr(rowA[1]);

      // Bỏ qua dòng hoàn toàn trống
      const rowHasAny = rowA.some((c) => cellStr(c) !== '');
      if (!rowHasAny) {
        r++;
        continue;
      }

      // Kiểm tra xem có phải Row A (có số thứ tự hoặc có tên ở cột 1)
      const isStaffRow = /^\d+$/.test(c0) || (c1 !== '' && !/^\d+$/.test(c1));
      if (!isStaffRow) {
        r++;
        continue;
      }

      // Tách tên và SĐT trong col 1 của Row A
      const lines = c1
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      const name = (lines[0] || `Nhân viên ${c0}`).replace(/\s+/g, ' ').trim();
      const phones = [];
      for (let k = 1; k < lines.length; k++) {
        if (lines[k]) phones.push(lines[k]);
      }

      // Kiểm tra Row B ngay bên dưới (col 0 trống)
      let rowB = null;
      if (r + 1 < rows.length) {
        const nextR = rows[r + 1];
        const nextC0 = cellStr(nextR[0]);
        if (nextC0 === '') {
          rowB = nextR;
          const nextC1 = cellStr(nextR[1]);
          if (nextC1) {
            nextC1
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean)
              .forEach((p) => {
                if (!phones.includes(p)) phones.push(p);
              });
          }
        }
      }

      const schedule = {};
      for (const dc of dayColumns) {
        const shift = cellStr(rowA[dc.colIndex]);
        const role = rowB ? cellStr(rowB[dc.colIndex]) : '';
        if (shift !== '' || role !== '') {
          schedule[dc.iso] = { shift, role };
        }
      }

      staff.push({
        no: c0 ? parseInt(c0, 10) : staff.length + 1,
        name,
        normName: normalizeText(name),
        phones,
        schedule
      });

      r += rowB ? 2 : 1;
    }

    if (staff.length === 0) {
      throw new Error('Không đọc được danh sách nhân viên nào từ file.');
    }

    const id = `${startISO}_${endISO}`;
    return {
      id,
      title,
      dateRangeText,
      startISO,
      endISO,
      approver,
      sourceName,
      uploadedAt: new Date().toISOString(),
      dates: dayColumns.map(({ colIndex, ...rest }) => rest),
      staff
    };
  }

  const SHIFT_WINDOWS = {
    '0': [0, 6],
    '5': [5, 13],
    '6': [6, 14],
    '7': [7, 16],
    '8': [8, 17],
    '9': [9, 18],
    '10': [10, 19],
    '14': [14, 22],
    '17': [17, 24],
    '18': [18, 25],
    '20': [20, 26],
    '22': [22, 28]
  };

  function formatHourMod24(h) {
    const mod = ((h % 24) + 24) % 24;
    return `${String(mod).padStart(h >= 24 ? 2 : 1, '0')}h`;
  }

  function getShiftWindow(shift) {
    const s = cellStr(shift);
    if (!s || classifyShift(s) === 'off') return null;
    if (SHIFT_WINDOWS[s]) return SHIFT_WINDOWS[s];
    const num = parseInt(s, 10);
    if (!isNaN(num) && SHIFT_WINDOWS[String(num)]) {
      return SHIFT_WINDOWS[String(num)];
    }
    return null;
  }

  function getShiftOverlap(shiftA, shiftB) {
    const wA = getShiftWindow(shiftA);
    const wB = getShiftWindow(shiftB);
    if (!wA || !wB) return null;

    const start = Math.max(wA[0], wB[0]);
    const end = Math.min(wA[1], wB[1]);
    if (end <= start) return null;

    return {
      start,
      end,
      hours: end - start,
      label: `Trùng ${formatHourMod24(start)}–${formatHourMod24(end)} (${end - start}h)`
    };
  }

  function formatShiftRange(shift) {
    const w = getShiftWindow(shift);
    if (w) {
      return `${formatHourMod24(w[0])}–${formatHourMod24(w[1])}`;
    }
    return formatShiftLabel(shift);
  }

  function cleanPhone(p) {
    return String(p || '').replace(/[\s.\-()]/g, '');
  }

  function isFocusPerson(person, targetNorm = 'ly ngoc thong', targetPhone = '0397090051') {
    if (!person) return false;
    if (person.normName === targetNorm) return true;
    const phoneDigits = cleanPhone(targetPhone).replace(/^0/, '');
    if (Array.isArray(person.phones)) {
      for (const p of person.phones) {
        const cleaned = cleanPhone(p);
        if (cleaned && (cleaned === targetPhone || cleaned.endsWith(phoneDigits))) {
          return true;
        }
      }
    }
    if (person.normName && person.normName.includes('ngoc thong')) return true;
    return false;
  }

  function expandSheetMerges(ws, XLSX) {
    if (!ws || !ws['!merges'] || !XLSX || !XLSX.utils) return;
    for (const merge of ws['!merges']) {
      // Không bung ô gộp dọc ở cột No. (0) và Họ tên (1) để giữ đúng cấu trúc 2 dòng/nhân viên (dòng ca + dòng vị trí)
      if (merge.s.c <= 1 && merge.e.r > merge.s.r) continue;
      const startAddr = XLSX.utils.encode_cell(merge.s);
      const startCell = ws[startAddr];
      if (!startCell) continue;
      for (let r = merge.s.r; r <= merge.e.r; r++) {
        for (let c = merge.s.c; c <= merge.e.c; c++) {
          if (r === merge.s.r && c === merge.s.c) continue;
          const addr = XLSX.utils.encode_cell({ r, c });
          if (!ws[addr] || ws[addr].v === undefined || ws[addr].v === '') {
            ws[addr] = { t: startCell.t, v: startCell.v, w: startCell.w };
          }
        }
      }
    }
  }

  function classifyShift(shift) {
    const s = cellStr(shift).toUpperCase();
    if (!s) return 'empty';
    if (s === 'NT' || s === 'OFF' || s === 'X') return 'off';
    const num = parseInt(s, 10);
    if (isNaN(num)) return 'other';
    if (num >= 5 && num <= 9) return 'morning';
    if (num >= 10 && num <= 15) return 'afternoon';
    if (num >= 16 || num === 0) return 'evening';
    return 'other';
  }

  function formatShiftLabel(shift) {
    const s = cellStr(shift);
    if (!s) return '—';
    if (/^NT$/i.test(s)) return 'Nghỉ (NT)';
    if (/^\d{1,2}$/.test(s)) return `${s}h`;
    return s;
  }

  global.RosterParser = {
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
  };
})(window);
