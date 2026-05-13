(() => {
  'use strict';

  const AUTH = {
    username: '07716163020',
    password: '07716163020@',
    sessionKey: 'ems_session',
  };

  const KEYS = {
    employees: 'ems_employees',
    financeByMonth: 'ems_finance_by_month',
    attendanceByMonth: 'ems_attendance_by_month',
    archives: 'ems_monthly_archives',
    meta: 'ems_meta',
  };

  const MONTHS_AR = [
    'يناير',
    'فبراير',
    'مارس',
    'أبريل',
    'مايو',
    'يونيو',
    'يوليو',
    'أغسطس',
    'سبتمبر',
    'أكتوبر',
    'نوفمبر',
    'ديسمبر',
  ];

  // --------- DOM helpers ---------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function money(n) {
    const num = Number(n || 0);
    return new Intl.NumberFormat('ar-EG').format(Math.round(num));
  }

  function safeText(s) {
    return String(s ?? '');
  }

  function clampNonNeg(n) {
    const x = Number(n || 0);
    if (!Number.isFinite(x) || x < 0) return 0;
    return x;
  }

  function getNow() {
    return new Date();
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function monthKey(d = new Date()) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; // YYYY-MM
  }

  function monthYearLabel(d = new Date()) {
    return `${MONTHS_AR[d.getMonth()]} ${d.getFullYear()}`;
  }

  function parseLocalDate(dateStr) {
    // expects YYYY-MM-DD
    const [y, m, d] = String(dateStr).split('-').map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  }

  function arabicDate(dateObj) {
    if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return '--/--/----';
    return `${pad2(dateObj.getDate())}/${pad2(dateObj.getMonth() + 1)}/${dateObj.getFullYear()}`;
  }

  // --------- Storage layer (localStorage DB) ---------
  class Storage {
    static getJSON(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) return fallback;
        return JSON.parse(raw);
      } catch {
        return fallback;
      }
    }

    static setJSON(key, value) {
      localStorage.setItem(key, JSON.stringify(value));
    }

    static employees() {
      return Storage.getJSON(KEYS.employees, []);
    }

    static setEmployees(list) {
      Storage.setJSON(KEYS.employees, Array.isArray(list) ? list : []);
    }

    static financeByMonth() {
      return Storage.getJSON(KEYS.financeByMonth, {});
    }

    static setFinanceByMonth(obj) {
      Storage.setJSON(KEYS.financeByMonth, obj || {});
    }

    static attendanceByMonth() {
      return Storage.getJSON(KEYS.attendanceByMonth, {});
    }

    static setAttendanceByMonth(obj) {
      Storage.setJSON(KEYS.attendanceByMonth, obj || {});
    }

    static archives() {
      return Storage.getJSON(KEYS.archives, {});
    }

    static setArchives(obj) {
      Storage.setJSON(KEYS.archives, obj || {});
    }

    static meta() {
      return Storage.getJSON(KEYS.meta, {
        lastProcessedMonth: null,
      });
    }

    static setMeta(meta) {
      Storage.setJSON(KEYS.meta, meta);
    }
  }

  // --------- Toasts / Modals ---------
  class UI {
    static toast(type, title, msg) {
      const container = $('#toastContainer');
      const el = document.createElement('div');
      el.className = `toast ${type === 'success' ? 'success' : type === 'error' ? 'error' : ''}`;
      el.innerHTML = `
        <div class="t-icon">${type === 'success' ? '✅' : type === 'error' ? '⛔' : 'ℹ️'}</div>
        <div>
          <div class="t-title">${safeText(title)}</div>
          <div class="t-msg">${safeText(msg)}</div>
        </div>
      `;
      container.appendChild(el);
      setTimeout(() => {
        el.style.opacity = '0';
        el.style.transform = 'translateY(-6px)';
        el.addEventListener('transitionend', () => el.remove());
      }, 3600);
    }

    static showModal(confirmConfig) {
      const overlay = $('#modalOverlay');
      const body = $('#modalBody');
      const title = $('#modalTitle');
      const btnConfirm = $('#modalConfirmBtn');
      const btnCancel = $('#modalCancelBtn');
      const btnClose = $('#modalCloseBtn');

      title.textContent = confirmConfig.title || 'تأكيد';
      body.textContent = confirmConfig.body || '';

      overlay.hidden = false;

      const onConfirm = () => {
        overlay.hidden = true;
        btnConfirm.removeEventListener('click', onConfirm);
        btnCancel.removeEventListener('click', onCancel);
        btnClose.removeEventListener('click', onCancel);
        confirmConfig.onConfirm?.();
      };

      const onCancel = () => {
        overlay.hidden = true;
        btnConfirm.removeEventListener('click', onConfirm);
        btnCancel.removeEventListener('click', onCancel);
        btnClose.removeEventListener('click', onCancel);
      };

      btnConfirm.addEventListener('click', onConfirm);
      btnCancel.addEventListener('click', onCancel);
      btnClose.addEventListener('click', onCancel);
    }
  }

  // --------- Auth ---------
  class Auth {
    static isLoggedIn() {
      const sess = Storage.getJSON(AUTH.sessionKey, null);
      return !!(sess && sess.ok);
    }

    static login(username, password) {
      if (username === AUTH.username && password === AUTH.password) {
        Storage.setMeta(Storage.meta());
        Storage.setJSON(AUTH.sessionKey, {
          ok: true,
          at: Date.now(),
        });
        return true;
      }
      return false;
    }

    static logout() {
      localStorage.removeItem(AUTH.sessionKey);
    }
  }

  // --------- Monthly Reset / Archive ---------
  class MonthlyEngine {
    static ensureMonthIsCurrent() {
      const meta = Storage.meta();
      const current = monthKey(getNow());
      const last = meta.lastProcessedMonth;

      if (!last) {
        meta.lastProcessedMonth = current;
        Storage.setMeta(meta);
        MonthlyEngine._ensureMonthStructures(current);
        return;
      }

      if (last === current) return;

      // archive last month before reset
      const archives = Storage.archives();
      if (!archives[last]) {
        archives[last] = {
          createdAt: Date.now(),
          finance: Storage.getJSON(KEYS.financeByMonth, {})[last] || null,
          attendance: Storage.getJSON(KEYS.attendanceByMonth, {})[last] || null,
        };
      }

      // reset current month structures (not touching employees master data)
      MonthlyEngine._ensureMonthStructures(current);

      meta.lastProcessedMonth = current;
      Storage.setMeta(meta);
      Storage.setArchives(archives);
    }

    static _ensureMonthStructures(mKey) {
      const finance = Storage.financeByMonth();
      const attendance = Storage.attendanceByMonth();

      if (!finance[mKey]) {
        finance[mKey] = {
          withdrawals: {}, // employeeId => [records]
          totals: {
            salaries: 0,
            withdrawals: 0,
            remaining: 0,
            withdrawalCount: 0,
            employeesWithWithdrawals: 0,
          },
        };
      }

      if (!attendance[mKey]) {
        attendance[mKey] = {
          daily: {}, // employeeId => { YYYY-MM-DD: {present/absent/late} }
          counters: {
            present: 0,
            absent: 0,
            late: 0,
          },
          byEmployee: {}, // employeeId => {present,absent,late}
          monthTotals: {
            present: 0,
            absent: 0,
            late: 0,
          },
        };
      }

      Storage.setFinanceByMonth(finance);
      Storage.setAttendanceByMonth(attendance);
    }
  }

  // --------- Employees CRUD ---------
  class Employees {
    static uid() {
      return `emp_${Math.random().toString(16).slice(2)}_${Date.now()}`;
    }

    static createFromForm(formData) {
      const now = getNow();
      return {
        id: Employees.uid(),
        fullName: formData.fullName,
        jobTitle: formData.jobTitle,
        monthlySalary: clampNonNeg(formData.monthlySalary),
        startDate: formData.startDate,
        phone: formData.phone,
        notes: formData.notes || '',
        photoDataUrl: formData.photoDataUrl || null,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      };
    }

    static updateEmployee(id, formData) {
      const list = Storage.employees();
      const idx = list.findIndex((e) => e.id === id);
      if (idx === -1) throw new Error('الموظف غير موجود');

      const now = getNow();
      list[idx] = {
        ...list[idx],
        fullName: formData.fullName,
        jobTitle: formData.jobTitle,
        monthlySalary: clampNonNeg(formData.monthlySalary),
        startDate: formData.startDate,
        phone: formData.phone,
        notes: formData.notes || '',
        photoDataUrl: formData.photoDataUrl !== undefined ? formData.photoDataUrl : list[idx].photoDataUrl,
        updatedAt: now.toISOString(),
      };

      Storage.setEmployees(list);
    }

    static deleteEmployee(id) {
      const list = Storage.employees();
      Storage.setEmployees(list.filter((e) => e.id !== id));

      // leave archived history, but current month data should be consistent
      const finance = Storage.financeByMonth();
      const attendance = Storage.attendanceByMonth();
      const cKey = monthKey(getNow());

      if (finance[cKey]?.withdrawals) delete finance[cKey].withdrawals[id];
      if (attendance[cKey]?.daily) delete attendance[cKey].daily[id];
      if (attendance[cKey]?.byEmployee) delete attendance[cKey].byEmployee[id];

      Storage.setFinanceByMonth(finance);
      Storage.setAttendanceByMonth(attendance);
    }

    static getById(id) {
      return Storage.employees().find((e) => e.id === id) || null;
    }

    static list() {
      return Storage.employees();
    }
  }

  // --------- Finance ---------
  class Finance {
    static _getCurrentKey() {
      return monthKey(getNow());
    }

    static computeRemainingForEmployee(employee, monthF) {
      const salary = clampNonNeg(employee.monthlySalary);
      const records = monthF?.withdrawals?.[employee.id] || [];
      const totalWithdrawals = records.reduce((s, r) => s + clampNonNeg(r.amount), 0);
      return {
        salary,
        totalWithdrawals,
        remaining: clampNonNeg(salary - totalWithdrawals),
      };
    }

    static addWithdrawal(employeeId, amount, date, note) {
      const emp = Employees.getById(employeeId);
      if (!emp) throw new Error('الموظف غير موجود');

      const mKey = Finance._getCurrentKey();
      const finance = Storage.financeByMonth();
      Finance._ensureFinanceMonth(mKey);

      const monthF = finance[mKey];
      const recs = monthF.withdrawals[employeeId] || [];
      const amountNum = clampNonNeg(amount);
      if (amountNum <= 0) throw new Error('المبلغ غير صالح');

      recs.push({
        id: `w_${Math.random().toString(16).slice(2)}_${Date.now()}`,
        employeeId,
        amount: amountNum,
        date,
        note: note || '',
        createdAt: Date.now(),
      });

      monthF.withdrawals[employeeId] = recs;
      Storage.setFinanceByMonth(finance);

      Finance.recalculateTotalsForMonth(mKey);
    }

    static _ensureFinanceMonth(mKey) {
      const finance = Storage.financeByMonth();
      if (!finance[mKey]) finance[mKey] = { withdrawals: {}, totals: {} };
      if (!finance[mKey].withdrawals) finance[mKey].withdrawals = {};
      Storage.setFinanceByMonth(finance);
    }

    static recalculateTotalsForMonth(mKey) {
      const finance = Storage.financeByMonth();
      const employees = Employees.list();
      const monthF = finance[mKey] || (finance[mKey] = { withdrawals: {}, totals: {} });

      const totals = {
        salaries: 0,
        withdrawals: 0,
        remaining: 0,
        withdrawalCount: 0,
        employeesWithWithdrawals: 0,
      };

      for (const emp of employees) {
        const salary = clampNonNeg(emp.monthlySalary);
        totals.salaries += salary;

        const recs = monthF.withdrawals?.[emp.id] || [];
        const empWithdrawals = recs.reduce((s, r) => s + clampNonNeg(r.amount), 0);

        totals.withdrawals += empWithdrawals;
        totals.remaining += clampNonNeg(salary - empWithdrawals);
        totals.withdrawalCount += recs.length;
        if (empWithdrawals > 0) totals.employeesWithWithdrawals += 1;
      }

      totals.salaries = Math.round(totals.salaries);
      totals.withdrawals = Math.round(totals.withdrawals);
      totals.remaining = Math.round(totals.remaining);

      monthF.totals = totals;
      finance[mKey] = monthF;
      Storage.setFinanceByMonth(finance);
    }

    static getWithdrawalHistory(mKey, q = '') {
      const finance = Storage.financeByMonth();
      const monthF = finance[mKey] || { withdrawals: {} };
      const employees = Employees.list();
      const byId = new Map(employees.map((e) => [e.id, e]));

      let rows = [];
      for (const [empId, recs] of Object.entries(monthF.withdrawals || {})) {
        const emp = byId.get(empId);
        if (!emp) continue;
        for (const r of recs || []) {
          rows.push({
            employee: emp,
            record: r,
          });
        }
      }

      const query = q.trim();
      if (query) {
        rows = rows.filter(({ employee, record }) => {
          const hay = `${employee.fullName} ${employee.jobTitle} ${employee.phone} ${record.note}`;
          return hay.toLowerCase().includes(query.toLowerCase());
        });
      }

      rows.sort((a, b) => String(b.record.date).localeCompare(String(a.record.date)));
      return rows;
    }
  }

  // --------- Attendance ---------
  class Attendance {
    static _getCurrentKey() {
      return monthKey(getNow());
    }

    static mark(employeeId, date, type) {
      const emp = Employees.getById(employeeId);
      if (!emp) throw new Error('الموظف غير موجود');
      const d = date;

      const mKey = Attendance._getCurrentKey();
      const attendance = Storage.attendanceByMonth();
      Attendance._ensureMonth(attendance, mKey);

      const monthA = attendance[mKey];
      if (!monthA.daily[employeeId]) monthA.daily[employeeId] = {};
      if (!monthA.byEmployee[employeeId]) monthA.byEmployee[employeeId] = { present: 0, absent: 0, late: 0 };

      // if already marked, do not double count: store type and recompute counters for that employee+day
      const dayKey = d;

      const prev = monthA.daily[employeeId][dayKey]?.type || null;
      monthA.daily[employeeId][dayKey] = { type };

      const adjust = (fromType, toType) => {
        const counters = monthA.byEmployee[employeeId];
        const monthTotals = monthA.monthTotals;

        const dec = (t) => {
          if (t === 'present') { counters.present -= 1; monthTotals.present -= 1; }
          if (t === 'absent') { counters.absent -= 1; monthTotals.absent -= 1; }
          if (t === 'late') { counters.late -= 1; monthTotals.late -= 1; }
        };
        const inc = (t) => {
          if (t === 'present') { counters.present += 1; monthTotals.present += 1; }
          if (t === 'absent') { counters.absent += 1; monthTotals.absent += 1; }
          if (t === 'late') { counters.late += 1; monthTotals.late += 1; }
        };

        if (fromType) dec(fromType);
        if (toType) inc(toType);
      };

      if (prev !== type) {
        adjust(prev, type);
      }

      // normalize lower bound
      for (const k of ['present', 'absent', 'late']) {
        monthA.byEmployee[employeeId][k] = Math.max(0, monthA.byEmployee[employeeId][k]);
        monthA.monthTotals[k] = Math.max(0, monthA.monthTotals[k]);
      }

      Storage.setAttendanceByMonth(attendance);
    }

    static _ensureMonth(attendanceObj, mKey) {
      if (!attendanceObj[mKey]) {
        attendanceObj[mKey] = {
          daily: {},
          counters: { present: 0, absent: 0, late: 0 },
          byEmployee: {},
          monthTotals: { present: 0, absent: 0, late: 0 },
        };
      }
      if (!attendanceObj[mKey].daily) attendanceObj[mKey].daily = {};
      if (!attendanceObj[mKey].byEmployee) attendanceObj[mKey].byEmployee = {};
      if (!attendanceObj[mKey].monthTotals) attendanceObj[mKey].monthTotals = { present: 0, absent: 0, late: 0 };
    }

    static _currentTotals(mKey) {
      const attendance = Storage.attendanceByMonth();
      Attendance._ensureMonth(attendance, mKey);
      return attendance[mKey];
    }

    static getMonthlyStats(mKey) {
      const monthA = Attendance._currentTotals(mKey);
      return monthA.monthTotals;
    }

    static getEmployeeStats(mKey, empId) {
      const monthA = Attendance._currentTotals(mKey);
      const s = monthA.byEmployee[empId] || { present: 0, absent: 0, late: 0 };
      return { present: s.present || 0, absent: s.absent || 0, late: s.late || 0 };
    }

    static getAttendanceForDate(mKey, date) {
      const monthA = Attendance._currentTotals(mKey);
      const employees = Employees.list();
      const rows = [];
      for (const emp of employees) {
        const type = monthA.daily?.[emp.id]?.[date]?.type || null;
        rows.push({ employee: emp, type });
      }
      return rows;
    }
  }

  // --------- Rendering ---------
  class Renderer {
    static setView(pane) {
      $$('.view[data-view-pane]').forEach((v) => {
        v.hidden = v.dataset.viewPane !== pane;
      });

      $$('.nav-item[data-view]').forEach((b) => {
        b.classList.toggle('active', b.dataset.view === pane);
      });

      const titleMap = {
        dashboard: 'لوحة التحكم',
        employees: 'إدارة الموظفين',
        finance: 'الرواتب والسحوبات',
        attendance: 'الحضور والانصراف',
        archive: 'الأرشيف الشهري',
        settings: 'الإعدادات',
      };
      $('#pageTitle').textContent = titleMap[pane] || 'لوحة التحكم';

      // When switching attendance view, redraw charts from stored data.
      if (pane === 'attendance') {
        Renderer.drawAttendanceCharts();
        Renderer.renderAttendanceEmployeeTable();
      }

      if (pane === 'finance') {
        Renderer.renderFinance();
      }

      if (pane === 'archive') {
        Renderer.renderArchive();
      }
    }

    static renderEmployeesTable() {
      const body = $('#employeesTableBody');
      const empty = $('#employeesEmpty');
      const q = ($('#empSearch')?.value || '').trim().toLowerCase();
      const sort = $('#empSort')?.value || 'name_asc';
      let list = Employees.list();

      if (q) {
        list = list.filter((e) => {
          const hay = `${e.fullName} ${e.jobTitle} ${e.phone} ${e.notes}`.toLowerCase();
          return hay.includes(q);
        });
      }

      const byName = (a, b, dir) => String(a.fullName).localeCompare(String(b.fullName), 'ar') * dir;

      if (sort === 'name_asc') list.sort((a, b) => byName(a, b, 1));
      if (sort === 'name_desc') list.sort((a, b) => byName(a, b, -1));
      if (sort === 'salary_desc') list.sort((a, b) => clampNonNeg(b.monthlySalary) - clampNonNeg(a.monthlySalary));

      body.innerHTML = '';

      const mKey = monthKey(getNow());
      const finance = Storage.financeByMonth();
      const monthF = finance[mKey] || { withdrawals: {}, totals: {} };

      if (!list.length) {
        empty.hidden = false;
        return;
      }
      empty.hidden = true;

      for (const emp of list) {
        const { remaining, totalWithdrawals } = Finance.computeRemainingForEmployee(emp, monthF);
        const tr = document.createElement('tr');
        const byA = Attendance.getEmployeeStats(mKey, emp.id);
        tr.innerHTML = `
          <td>
            <div class="emp-photo">${emp.photoDataUrl ? `<img src="${emp.photoDataUrl}" alt="صورة" />` : ''}</div>
          </td>
          <td>${safeText(emp.fullName)}</td>
          <td>${safeText(emp.jobTitle)}</td>
          <td>${money(emp.monthlySalary)} <span class="pill" style="margin-inline-start:8px;">متبقي: ${money(remaining)}</span></td>
          <td dir="ltr">${safeText(emp.phone)}</td>
          <td>
            <div class="td-actions">
              <button class="btn btn-ok" data-edit-emp="${emp.id}">تعديل</button>
              <button class="btn btn-danger" data-del-emp="${emp.id}">حذف</button>
            </div>
          </td>
        `;
        // Hooks
        tr.querySelector(`[data-edit-emp="${emp.id}"]`).addEventListener('click', () => Renderer.fillEmployeeForm(emp.id));
        tr.querySelector(`[data-del-emp="${emp.id}"]`).addEventListener('click', () => {
          UI.showModal({
            title: 'تأكيد حذف الموظف',
            body: `سيتم حذف بيانات: ${emp.fullName}`,
            onConfirm: () => {
              Employees.deleteEmployee(emp.id);
              // refresh UI
              Renderer.renderEmployeesTable();
              Renderer.renderFinance();
              Renderer.renderDashboard();
              Renderer.renderAttendanceEmployeeTable();
              Renderer.renderArchive();
              UI.toast('success', 'تم الحذف', 'تم حذف الموظف بنجاح.');
            },
          });
        });
        body.appendChild(tr);
      }
    }

    static fillEmployeeForm(employeeId) {
      const emp = Employees.getById(employeeId);
      if (!emp) return;
      $('#employeeId').value = emp.id;
      $('#empFullName').value = emp.fullName;
      $('#empJobTitle').value = emp.jobTitle;
      $('#empMonthlySalary').value = emp.monthlySalary;
      $('#empStartDate').value = emp.startDate;
      $('#empPhone').value = emp.phone;
      $('#empNotes').value = emp.notes || '';

      // photo preview
      const wrap = $('#photoPreviewWrap');
      const img = $('#photoPreviewImg');
      if (emp.photoDataUrl) {
        wrap.hidden = false;
        img.src = emp.photoDataUrl;
      } else {
        wrap.hidden = true;
        img.src = '';
      }

      $('#photoPreviewWrap').dataset.photoLoaded = emp.photoDataUrl ? '1' : '0';
    }

    static clearEmployeeForm() {
      $('#employeeId').value = '';
      $('#employeeForm').reset();
      $('#photoPreviewWrap').hidden = true;
      $('#photoPreviewImg').src = '';
    }

    static renderEmployeeFormPopForNew() {
      $('#saveEmployeeBtn').querySelector('.btn-text').textContent = 'حفظ';
    }

    static renderFinance() {
      Finance.recalculateTotalsForMonth(monthKey(getNow()));

      const mKey = monthKey(getNow());
      const employees = Employees.list();
      const finance = Storage.financeByMonth();
      const monthF = finance[mKey] || { withdrawals: {}, totals: {} };

      // populate select options
      const sel = $('#withdrawalEmpSelect');
      sel.innerHTML = '';
      for (const emp of employees) {
        const opt = document.createElement('option');
        opt.value = emp.id;
        opt.textContent = `${emp.fullName} (${money(emp.monthlySalary)} ج/شهر)`;
        sel.appendChild(opt);
      }

      if (employees.length === 0) {
        $('#withdrawalEmpSelect').innerHTML = '<option value="">لا يوجد موظفين</option>';
      }

      const withdrawSearch = $('#withdrawalSearch')?.value || '';
      Renderer.renderWithdrawalsTable(withdrawSearch);
      Renderer.refreshFinanceCards(monthF, employees);

      Renderer.drawWithdrawalsChart();
    }

    static refreshFinanceCards(monthF, employees) {
      const totals = monthF.totals || {};
      $('#statTotalSalaries').textContent = money(totals.salaries || 0);
      $('#statTotalWithdrawals').textContent = money(totals.withdrawals || 0);
      $('#statTotalRemaining').textContent = money(totals.remaining || 0);
      $('#statWithdrawalCount').textContent = totals.withdrawalCount || 0;
      $('#statEmployeesWithWithdrawals').textContent = totals.employeesWithWithdrawals || 0;

      // top employees rows
      const tbody = $('#topEmployeesFinanceRows');
      tbody.innerHTML = '';
      const rows = employees
        .map((emp) => {
          const x = Finance.computeRemainingForEmployee(emp, monthF);
          return { emp, ...x };
        })
        .sort((a, b) => b.totalWithdrawals - a.totalWithdrawals)
        .slice(0, 6);

      for (const r of rows) {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td>${safeText(r.emp.fullName)}</td>
          <td>${money(r.salary)}</td>
          <td>${money(r.totalWithdrawals)}</td>
          <td>${money(r.remaining)}</td>
        `;
        tbody.appendChild(tr);
      }

      Renderer.updateFinanceSelectedEmployeeCards();
    }

    static updateFinanceSelectedEmployeeCards() {
      const empId = $('#withdrawalEmpSelect').value;
      const employees = Employees.list();
      const emp = employees.find((e) => e.id === empId);
      const mKey = monthKey(getNow());
      const finance = Storage.financeByMonth();
      const monthF = finance[mKey] || { withdrawals: {}, totals: {} };

      if (!emp) {
        $('#finSelectedSalary').textContent = '0';
        $('#finSelectedWithdrawals').textContent = '0';
        $('#finSelectedRemaining').textContent = '0';
        $('#salaryStatusValue').textContent = '—';
        $('#salaryStatusSub').textContent = '—';
        return;
      }

      const s = Finance.computeRemainingForEmployee(emp, monthF);
      $('#finSelectedSalary').textContent = money(s.salary);
      $('#finSelectedWithdrawals').textContent = money(s.totalWithdrawals);
      $('#finSelectedRemaining').textContent = money(s.remaining);

      const statusEl = $('#salaryStatusValue');
      const subEl = $('#salaryStatusSub');
      if (s.remaining > 0) {
        statusEl.textContent = 'بحالة جيدة';
        subEl.textContent = `المتبقي بعد السحوبات: ${money(s.remaining)}`;
      } else if (s.totalWithdrawals > 0) {
        statusEl.textContent = 'تم الاستنفاد';
        subEl.textContent = `تم خصم كامل الراتب.`;
      } else {
        statusEl.textContent = 'لا توجد سحوبات';
        subEl.textContent = 'لم يتم تسجيل سحوبات لهذا الموظف في هذا الشهر.';
      }
    }

    static renderWithdrawalsTable(q = '') {
      const tbody = $('#withdrawalsTableBody');
      const empty = $('#withdrawalsEmpty');
      tbody.innerHTML = '';
      const mKey = monthKey(getNow());

      const rows = Finance.getWithdrawalHistory(mKey, q);
      if (!rows.length) {
        empty.hidden = false;
        return;
      }
      empty.hidden = true;

      for (const { employee, record } of rows) {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td dir="ltr">${safeText(record.date)}</td>
          <td>${safeText(employee.fullName)}</td>
          <td>${money(record.amount)}</td>
          <td>${safeText(record.note || '—')}</td>
        `;
        tbody.appendChild(tr);
      }
    }

    static drawWithdrawalsChart() {
      const canvas = $('#withdrawalsChart');
      if (!canvas) return;
      const ctx = canvas.getContext('2d');

      const mKey = monthKey(getNow());
      const finance = Storage.financeByMonth();
      const monthF = finance[mKey] || { withdrawals: {}, totals: {} };
      const employees = Employees.list();

      const data = employees
        .map((emp) => {
          const recs = monthF.withdrawals?.[emp.id] || [];
          const sum = recs.reduce((s, r) => s + clampNonNeg(r.amount), 0);
          return { emp, sum };
        })
        .sort((a, b) => b.sum - a.sum)
        .slice(0, 8);

      const labels = data.map((d) => d.emp.fullName);
      const values = data.map((d) => Math.round(d.sum));

      if (canvas._chart) canvas._chart.destroy();

      canvas._chart = new Chart(ctx, {
        type: 'bar',
        data: {
          labels,
          datasets: [
            {
              label: 'مجموع السحوبات',
              data: values,
              backgroundColor: 'rgba(255,215,102,.18)',
              borderColor: 'rgba(255,215,102,.75)',
              borderWidth: 1,
              borderRadius: 10,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: 'rgba(232,237,247,.86)' } },
            tooltip: {
              callbacks: {
                label: (ctx) => ` ${money(ctx.raw)} `,
              },
            },
          },
          scales: {
            x: { ticks: { color: 'rgba(232,237,247,.75)' }, grid: { color: 'rgba(255,255,255,.06)' } },
            y: { ticks: { color: 'rgba(232,237,247,.75)' }, grid: { color: 'rgba(255,255,255,.06)' } },
          },
        },
      });
    }

    static renderDashboard() {
      const mKey = monthKey(getNow());
      const finance = Storage.financeByMonth();
      const monthF = finance[mKey] || { totals: { salaries: 0, withdrawals: 0, remaining: 0, withdrawalCount: 0, employeesWithWithdrawals: 0 } };
      Finance.recalculateTotalsForMonth(mKey);

      const attendance = Storage.attendanceByMonth();
      const monthA = attendance[mKey] || { monthTotals: { present: 0, absent: 0, late: 0 } };

      const totals = monthF.totals || {};
      $('#statTotalEmployees').textContent = Employees.list().length;
      $('#statTotalSalaries').textContent = money(totals.salaries || 0);
      $('#statTotalWithdrawals').textContent = money(totals.withdrawals || 0);
      $('#statTotalRemaining').textContent = money(totals.remaining || 0);
      $('#statWithdrawalCount').textContent = totals.withdrawalCount || 0;
      $('#statEmployeesWithWithdrawals').textContent = totals.employeesWithWithdrawals || 0;

      $('#statTotalAttendance').textContent = monthA.monthTotals?.present || 0;
      $('#statTotalAbsence').textContent = monthA.monthTotals?.absent || 0;
      $('#statTotalDelay').textContent = monthA.monthTotals?.late || 0;

      Renderer.renderFinance();
      Renderer.drawDashboardCharts();

      // latest activity (simple: today marks count)
      const today = parseLocalDate($('#attendanceDate')?.value || arabicDate(getNow()).replaceAll('/', '-'));
      const dStr = `${getNow().getFullYear()}-${pad2(getNow().getMonth() + 1)}-${pad2(getNow().getDate())}`;
      const latest = Renderer._latestActivityString(dStr);
      $('#latestActivity').innerHTML = latest || '<span class="pill">لا توجد تحديثات بعد.</span>';
    }

    static _latestActivityString(dateStr) {
      const mKey = monthKey(getNow());
      const attendance = Storage.attendanceByMonth();
      const monthA = attendance[mKey];
      const employees = Employees.list();
      if (!monthA) return '';

      let hits = [];
      for (const emp of employees) {
        const type = monthA.daily?.[emp.id]?.[dateStr]?.type || null;
        if (type) hits.push({ emp, type });
      }

      if (!hits.length) return '';

      const map = { present: 'حضر', absent: 'غياب', late: 'تأخر' };
      return hits
        .slice(0, 5)
        .map((h) => `<div class="small" style="margin:8px 0; color: rgba(232,237,247,.85)"><b>${h.emp.fullName}</b> - ${map[h.type]}</div>`)
        .join('');
    }

    static drawDashboardCharts() {
      Renderer.drawAttendanceCharts('dashboard');
      Renderer.drawWithdrawalsChart();
    }

    static drawAttendanceCharts(mode = 'dashboard') {
      const mKey = monthKey(getNow());
      const attendance = Storage.attendanceByMonth();
      const monthA = attendance[mKey] || { monthTotals: { present: 0, absent: 0, late: 0 } };

      const labels = ['الحضور', 'الغياب', 'التأخر'];
      const values = [monthA.monthTotals.present || 0, monthA.monthTotals.absent || 0, monthA.monthTotals.late || 0];

      const canvasId = mode === 'attendance' ? 'attendanceMonthlyChart' : 'attendanceChart';
      const canvas = $('#' + canvasId);
      if (!canvas) return;

      const ctx = canvas.getContext('2d');
      if (canvas._chart) canvas._chart.destroy();

      canvas._chart = new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels,
          datasets: [
            {
              data: values,
              backgroundColor: ['rgba(56,217,169,.20)', 'rgba(255,77,109,.18)', 'rgba(255,209,102,.20)'],
              borderColor: ['rgba(56,217,169,.80)', 'rgba(255,77,109,.80)', 'rgba(255,209,102,.80)'],
              borderWidth: 1,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              labels: {
                color: 'rgba(232,237,247,.88)',
              },
            },
            tooltip: {
              callbacks: {
                label: (ctx) => `${ctx.label}: ${ctx.raw}`,
              },
            },
          },
          cutout: '58%',
        },
      });

      if (mode === 'attendance') {
        // Attendance per selected day (employee chart)
        Renderer.drawAttendanceEmployeeDayChart();
      }
    }

    static drawAttendanceEmployeeDayChart() {
      const selectedEmp = $('#attendanceEmpSelect').value;
      const selectedDate = $('#attendanceDate').value;
      const mKey = monthKey(getNow());

      const monthA = Storage.attendanceByMonth()[mKey];
      if (!monthA) return;

      const emp = Employees.getById(selectedEmp);
      const type = monthA.daily?.[selectedEmp]?.[selectedDate]?.type || null;

      const labels = ['حضر', 'غائب', 'متأخر'];
      const values = [type === 'present' ? 1 : 0, type === 'absent' ? 1 : 0, type === 'late' ? 1 : 0];

      const canvas = $('#attendanceEmployeeChart');
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (canvas._chart) canvas._chart.destroy();

      canvas._chart = new Chart(ctx, {
        type: 'bar',
        data: {
          labels,
          datasets: [
            {
              label: 'تسجيل اليوم',
              data: values,
              backgroundColor: ['rgba(56,217,169,.20)', 'rgba(255,77,109,.18)', 'rgba(255,209,102,.20)'],
              borderColor: ['rgba(56,217,169,.80)', 'rgba(255,77,109,.80)', 'rgba(255,209,102,.80)'],
              borderWidth: 1,
              borderRadius: 10,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: 'rgba(232,237,247,.86)' } },
          },
          scales: {
            x: { ticks: { color: 'rgba(232,237,247,.75)' }, grid: { color: 'rgba(255,255,255,.06)' } },
            y: { ticks: { color: 'rgba(232,237,247,.75)' }, grid: { color: 'rgba(255,255,255,.06)' }, suggestedMax: 1 },
          },
        },
      });

      // mini cards for selected day
      const rows = Attendance.getAttendanceForDate(mKey, selectedDate);
      const counts = { present: 0, absent: 0, late: 0 };
      for (const r of rows) {
        if (r.type === 'present') counts.present += 1;
        if (r.type === 'absent') counts.absent += 1;
        if (r.type === 'late') counts.late += 1;
      }

      $('#attSelectedPresent').textContent = counts.present;
      $('#attSelectedAbsent').textContent = counts.absent;
      $('#attSelectedLate').textContent = counts.late;
    }

    static renderAttendanceEmployeeTable() {
      const tbody = $('#attendanceTableBody');
      const empty = null;
      tbody.innerHTML = '';

      const mKey = monthKey(getNow());
      const employees = Employees.list();
      for (const emp of employees) {
        const s = Attendance.getEmployeeStats(mKey, emp.id);
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td>${safeText(emp.fullName)}</td>
          <td>${s.present}</td>
          <td>${s.absent}</td>
          <td>${s.late}</td>
        `;
        tbody.appendChild(tr);
      }

      const totals = Attendance.getMonthlyStats(mKey);
      $('#attTotalPresent').textContent = totals.present;
      $('#attTotalAbsent').textContent = totals.absent;
      $('#attTotalLate').textContent = totals.late;

      // redraw charts
      Renderer.drawAttendanceCharts('attendance');
    }

    static renderArchive() {
      const archives = Storage.archives();
      const financeByMonth = Storage.getJSON?.(KEYS.financeByMonth) || Storage.financeByMonth();

      const monthSelect = $('#archiveMonthSelect');
      monthSelect.innerHTML = '';

      const current = monthKey(getNow());

      const keys = new Set(Object.keys(archives));
      // also include past months that may exist in live storage but not archived (rare)
      for (const k of Object.keys(Storage.financeByMonth() || {})) {
        if (k !== current) keys.add(k);
      }

      const sorted = Array.from(keys).sort().reverse();

      if (!sorted.length) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'لا يوجد أرشيف سابق';
        monthSelect.appendChild(opt);
        $('#archiveEmpty').hidden = false;
        $('#archiveTotalSalaries').textContent = '0';
        $('#archiveTotalWithdrawals').textContent = '0';
        $('#archiveTotalRemaining').textContent = '0';
        $('#archiveTableBody').innerHTML = '';
        if ($('#archiveChart')?._chart) $('#archiveChart')._chart.destroy();
        return;
      }

      for (const k of sorted) {
        const d = (() => {
          const [y, mm] = k.split('-').map(Number);
          return new Date(y, mm - 1, 1);
        })();

        const opt = document.createElement('option');
        opt.value = k;
        opt.textContent = `${MONTHS_AR[d.getMonth()]} ${d.getFullYear()}`;
        monthSelect.appendChild(opt);
      }

      $('#archiveEmpty').hidden = true;

      const selected = monthSelect.value || sorted[0];
      const monthLabel = (() => {
        const [y, mm] = selected.split('-').map(Number);
        return `${MONTHS_AR[mm - 1]} ${y}`;
      })();

      const archive = archives[selected];
      const finance = archive?.finance || null;
      const attendance = archive?.attendance || null;

      Renderer._renderArchiveTotalsAndTable(selected, finance, attendance);
      // chart
      Renderer._renderArchiveChart(finance, selected);

      // store handler
      monthSelect.onchange = () => {
        const k = monthSelect.value;
        Renderer._renderArchiveTotalsAndTable(k, archives[k]?.finance || null, archives[k]?.attendance || null);
        Renderer._renderArchiveChart(archives[k]?.finance || null, k);
      };
    }

    static _renderArchiveTotalsAndTable(mKey, finance, attendance) {
      const employees = Employees.list();
      const byId = new Map(employees.map((e) => [e.id, e]));

      const monthF = finance || { withdrawals: {}, totals: {} };

      // totals
      const totals = monthF.totals || null;
      if (totals) {
        $('#archiveTotalSalaries').textContent = money(totals.salaries || 0);
        $('#archiveTotalWithdrawals').textContent = money(totals.withdrawals || 0);
        $('#archiveTotalRemaining').textContent = money(totals.remaining || 0);
      } else {
        // compute from withdrawals
        let salaries = 0, withdrawals = 0, remaining = 0;
        for (const emp of employees) {
          salaries += clampNonNeg(emp.monthlySalary);
          const recs = monthF.withdrawals?.[emp.id] || [];
          const wsum = recs.reduce((s, r) => s + clampNonNeg(r.amount), 0);
          withdrawals += wsum;
          remaining += clampNonNeg(emp.monthlySalary - wsum);
        }
        $('#archiveTotalSalaries').textContent = money(salaries);
        $('#archiveTotalWithdrawals').textContent = money(withdrawals);
        $('#archiveTotalRemaining').textContent = money(remaining);
      }

      // table rows: attendance counters (if archived) + withdrawals (if archived)
      const tbody = $('#archiveTableBody');
      tbody.innerHTML = '';

      let any = false;
      for (const emp of employees) {
        const finRecs = monthF.withdrawals?.[emp.id] || [];
        const finSum = finRecs.reduce((s, r) => s + clampNonNeg(r.amount), 0);

        const att = attendance?.byEmployee?.[emp.id] || { present: 0, absent: 0, late: 0 };

        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td>${safeText(emp.fullName)}</td>
          <td>${att.present || 0}</td>
          <td>${att.absent || 0}</td>
          <td>${att.late || 0}</td>
          <td>${money(finSum)}</td>
        `;

        // show row if any data exists for month
        if ((att.present||att.absent||att.late) || finSum) any = true;
        tbody.appendChild(tr);
      }

      $('#archiveEmpty').hidden = any;
    }

    static _renderArchiveChart(finance, mKey) {
      const canvas = $('#archiveChart');
      if (!canvas) return;
      const ctx = canvas.getContext('2d');

      if (canvas._chart) canvas._chart.destroy();

      const employees = Employees.list();
      const monthF = finance || { withdrawals: {}, totals: {} };

      const data = employees
        .map((emp) => {
          const recs = monthF.withdrawals?.[emp.id] || [];
          const sum = recs.reduce((s, r) => s + clampNonNeg(r.amount), 0);
          return { emp, sum };
        })
        .sort((a, b) => b.sum - a.sum)
        .slice(0, 7);

      canvas._chart = new Chart(ctx, {
        type: 'line',
        data: {
          labels: data.map((d) => d.emp.fullName),
          datasets: [
            {
              label: 'السحوبات (الأرشيف)',
              data: data.map((d) => Math.round(d.sum)),
              borderColor: 'rgba(255,215,102,.8)',
              backgroundColor: 'rgba(255,215,102,.18)',
              tension: 0.35,
              fill: true,
              pointRadius: 4,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: 'rgba(232,237,247,.86)' } },
          },
          scales: {
            x: { ticks: { color: 'rgba(232,237,247,.75)' }, grid: { color: 'rgba(255,255,255,.06)' } },
            y: { ticks: { color: 'rgba(232,237,247,.75)' }, grid: { color: 'rgba(255,255,255,.06)' } },
          },
        },
      });
    }
  }

  // --------- Exports + Backup/Restore ---------
  class Exporter {
    static employeesToRows() {
      const employees = Employees.list();
      return employees
        .map((e) => ({
          'الاسم الكامل': e.fullName,
          'المسمى الوظيفي': e.jobTitle,
          'الراتب الشهري': e.monthlySalary,
          'تاريخ أول عمل': e.startDate,
          'الهاتف': e.phone,
          'ملاحظات': e.notes || '',
        }))
        .slice();
    }

    static downloadBlob(filename, blob) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 500);
    }

    static exportExcel() {
      const rows = Exporter.employeesToRows();
      if (!rows.length) {
        UI.toast('error', 'لا توجد بيانات', 'لا يوجد موظفون للتصدير.');
        return;
      }

      const headers = Object.keys(rows[0]);
      const esc = (v) => {
        const s = String(v ?? '');
        // CSV compatible; excel will open
        return `"${s.replaceAll('"', '""')}"`;
      };

      const csv = [headers.map(esc).join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      Exporter.downloadBlob(`موظفون_${monthKey(getNow())}.csv`, blob);
      UI.toast('success', 'تم التصدير', 'تم إنشاء ملف Excel (CSV) بنجاح.');
    }

    static async exportPDF() {
      const employees = Employees.list();
      if (!employees.length) {
        UI.toast('error', 'لا توجد بيانات', 'لا يوجد موظفون للتصدير.');
        return;
      }

      const wrap = $('#pdfRenderWrap');
      const table = $('#pdfTable');

      const head = `
        <thead>
          <tr>
            <th>الاسم</th>
            <th>الوظيفة</th>
            <th>الراتب الشهري</th>
            <th>تاريخ أول عمل</th>
            <th>الهاتف</th>
            <th>ملاحظات</th>
          </tr>
        </thead>
      `;

      const body = `
        <tbody>
          ${employees
            .map(
              (e) => `
                <tr>
                  <td>${safeText(e.fullName)}</td>
                  <td>${safeText(e.jobTitle)}</td>
                  <td>${money(e.monthlySalary)}</td>
                  <td dir="ltr">${safeText(e.startDate)}</td>
                  <td dir="ltr">${safeText(e.phone)}</td>
                  <td>${safeText(e.notes || '')}</td>
                </tr>
              `
            )
            .join('')}
        </tbody>
      `;

      table.innerHTML = head + body;
      wrap.hidden = false;

      const html2canvasMod = window.html2canvas;
      const jspdfMod = window.jspdf;

      const canvas = await html2canvasMod(wrap, { scale: 2, backgroundColor: '#0b0f14' });
      const imgData = canvas.toDataURL('image/png');

      const { jsPDF } = jspdfMod;
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();

      const imgProps = pdf.getImageProperties(imgData);
      const ratio = imgProps.width / imgProps.height;

      let renderW = pageWidth - 40;
      let renderH = renderW / ratio;
      if (renderH > pageHeight - 40) {
        renderH = pageHeight - 40;
        renderW = renderH * ratio;
      }

      pdf.addImage(imgData, 'PNG', 20, 20, renderW, renderH);
      pdf.save(`موظفون_${monthKey(getNow())}.pdf`);

      wrap.hidden = true;
      UI.toast('success', 'تم التصدير', 'تم إنشاء ملف PDF بنجاح.');
    }

    static backupData() {
      const data = {
        version: 1,
        exportedAt: Date.now(),
        db: {
          employees: Storage.getJSON(KEYS.employees, []),
          financeByMonth: Storage.financeByMonth(),
          attendanceByMonth: Storage.attendanceByMonth(),
          archives: Storage.archives(),
          meta: Storage.meta(),
          session: Storage.getJSON(AUTH.sessionKey, null),
        },
      };

      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      Exporter.downloadBlob(`backup_ems_${Date.now()}.json`, blob);
      UI.toast('success', 'تم النسخ الاحتياطي', 'تم تنزيل نسخة احتياطية بنجاح.');
    }

    static restoreFromFile(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result || ''));
            if (!parsed?.db) throw new Error('صيغة نسخة غير صحيحة');

            const db = parsed.db;

            // Restore
            Storage.setJSON(KEYS.employees, db.employees || []);
            Storage.setJSON(KEYS.financeByMonth, db.financeByMonth || {});
            Storage.setJSON(KEYS.attendanceByMonth, db.attendanceByMonth || {});
            Storage.setJSON(KEYS.archives, db.archives || {});
            Storage.setJSON(KEYS.meta, db.meta || { lastProcessedMonth: null });

            // Keep session? no, user may not be authorized; restore session optionally.
            // We'll not restore session to be safe.
            localStorage.removeItem(AUTH.sessionKey);

            // ensure reset engine processes new month
            MonthlyEngine.ensureMonthIsCurrent();

            resolve(true);
          } catch (e) {
            reject(e);
          }
        };
        reader.onerror = reject;
        reader.readAsText(file);
      });
    }

    static clearAll() {
      localStorage.removeItem(KEYS.employees);
      localStorage.removeItem(KEYS.financeByMonth);
      localStorage.removeItem(KEYS.attendanceByMonth);
      localStorage.removeItem(KEYS.archives);
      localStorage.removeItem(KEYS.meta);
      localStorage.removeItem(AUTH.sessionKey);
    }
  }

  // --------- App Orchestration ---------
  const App = {
    _eventsBound: false,
    init() {
      // live clock
      this._setYear();
      setInterval(() => this._tickClock(), 1000);
      this._tickClock();

      // reset month on load
      MonthlyEngine.ensureMonthIsCurrent();

      // app guard
      if (!Auth.isLoggedIn()) {
        $('#loginView').hidden = false;
        $('#appShell').hidden = true;
        return this._bindLogin();
      }

      $('#loginView').hidden = true;
      $('#appShell').hidden = false;

      this._bindEvents();
      this._bootstrapApp();
      this._postLoginRefresh();
    },

    _setYear() {
      $('#yearNow').textContent = String(new Date().getFullYear());
    },

    _tickClock() {
      const now = getNow();
      $('#liveClock').textContent = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
      $('#liveDate').textContent = arabicDate(now);
      $('#currentMonthYear').textContent = monthYearLabel(now);
    },

    _bindLogin() {
      const form = $('#loginForm');
      const btn = $('#loginBtn');
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const u = $('#username').value.trim();
        const p = $('#password').value;

        btn.disabled = true;
        const loading = $('.btn-loading', btn);
        if (loading) loading.style.display = 'inline-block';

        setTimeout(() => {
          btn.disabled = false;
          if (Auth.login(u, p)) {
            // hard-switch UI immediately
            $('#loginView').hidden = true;
            $('#appShell').hidden = false;

            // sanity check session
            const ok = Auth.isLoggedIn();
            console.log('[EMS] login ok=', ok);

            // prevent double-binding if user re-logs
            try { this._unbindEvents?.(); } catch {}
            this._bindEvents();
            this._bootstrapApp();
            this._postLoginRefresh();

            UI.toast('success', 'تم الدخول', 'مرحباً بك في النظام.');
            setTimeout(() => {
              $('#loginView').hidden = true;
              $('#appShell').hidden = false;
            }, 0);
          } else {
            UI.toast('error', 'فشل الدخول', 'بيانات الدخول غير صحيحة.');
          }
        }, 450);
      });
    },

    _bindEvents() {
      if (this._eventsBound) return;
      this._eventsBound = true;

      // sidebar
      $$('.nav-item[data-view]').forEach((btn) => {
        btn.addEventListener('click', () => {
          Renderer.setView(btn.dataset.view);
        });
      });

      $('#logoutBtn').addEventListener('click', () => {
        Auth.logout();
        location.reload();
      });

      // employees events
      $('#employeeForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const empId = $('#employeeId').value;

        const formData = {
          fullName: $('#empFullName').value.trim(),
          jobTitle: $('#empJobTitle').value.trim(),
          monthlySalary: Number($('#empMonthlySalary').value),
          startDate: $('#empStartDate').value,
          phone: $('#empPhone').value.trim(),
          notes: $('#empNotes').value.trim(),
          photoDataUrl: $('#photoPreviewWrap').hidden ? null : ($('#photoPreviewWrap').dataset.photoDataUrl || null),
        };

        const requireFields = ['fullName', 'jobTitle', 'monthlySalary', 'startDate', 'phone'];
        for (const k of requireFields) {
          if (!formData[k] && k !== 'monthlySalary') {
            UI.toast('error', 'حقول ناقصة', 'يرجى تعبئة البيانات المطلوبة.');
            return;
          }
        }

        // Photo DataURL from preview
        if ($('#photoPreviewWrap').dataset.photoDataUrl) formData.photoDataUrl = $('#photoPreviewWrap').dataset.photoDataUrl;

        try {
          if (!empId) {
            const emp = Employees.createFromForm(formData);
            const list = Storage.employees();
            list.push(emp);
            Storage.setEmployees(list);
            // ensure month structures
            MonthlyEngine.ensureMonthIsCurrent();
            UI.toast('success', 'تم الحفظ', 'تم إضافة الموظف بنجاح.');
          } else {
            Employees.updateEmployee(empId, formData);
            UI.toast('success', 'تم التعديل', 'تم تحديث بيانات الموظف.');
          }

          Renderer.clearEmployeeForm();
          Renderer.renderEmployeesTable();
          Renderer.renderFinance();
          Renderer.renderDashboard();
          Renderer.renderAttendanceEmployeeTable();
        } catch (err) {
          UI.toast('error', 'خطأ', err?.message || 'حدث خطأ أثناء الحفظ.');
        }
      });

      $('#resetEmployeeBtn').addEventListener('click', () => {
        Renderer.clearEmployeeForm();
      });

      $('#empSearch').addEventListener('input', () => Renderer.renderEmployeesTable());
      $('#empSort').addEventListener('change', () => Renderer.renderEmployeesTable());

      // photo upload preview
      $('#empPhoto').addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const wrap = $('#photoPreviewWrap');
        const img = $('#photoPreviewImg');
        wrap.hidden = false;

        const reader = new FileReader();
        reader.onload = () => {
          img.src = String(reader.result || '');
          wrap.dataset.photoDataUrl = String(reader.result || '');
        };
        reader.readAsDataURL(file);
      });

      // finance events
      $('#withdrawalEmpSelect').addEventListener('change', () => {
        Renderer.updateFinanceSelectedEmployeeCards();
      });
      $('#withdrawalSearch').addEventListener('input', () => {
        Renderer.renderWithdrawalsTable($('#withdrawalSearch').value || '');
      });

      $('#withdrawalForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const empId = $('#withdrawalEmpSelect').value;
        const amount = Number($('#withdrawalAmount').value);
        const date = $('#withdrawalDate').value;
        const note = $('#withdrawalNote').value.trim();

        try {
          if (!empId) throw new Error('اختر موظفاً');
          if (!date) throw new Error('اختر تاريخاً');

          Finance.addWithdrawal(empId, amount, date, note);
          Renderer.renderFinance();
          Renderer.renderDashboard();
          Renderer.drawWithdrawalsChart();
          UI.toast('success', 'تمت إضافة السحب', 'تم تسجيل السحب وحساب المتبقي تلقائياً.');

          $('#withdrawalAmount').value = '';
          $('#withdrawalNote').value = '';
        } catch (err) {
          UI.toast('error', 'تعذر إضافة السحب', err?.message || 'حدث خطأ.');
        }
      });

      // attendance events
      const attendanceDateInput = $('#attendanceDate');
      if (attendanceDateInput) {
        const now = getNow();
        const iso = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
        attendanceDateInput.value = iso;
      }

      const populateAttendanceSelect = () => {
        const sel = $('#attendanceEmpSelect');
        if (!sel) return;
        const emps = Employees.list();
        sel.innerHTML = '';
        for (const emp of emps) {
          const opt = document.createElement('option');
          opt.value = emp.id;
          opt.textContent = emp.fullName;
          sel.appendChild(opt);
        }
        if (!emps.length) {
          const opt = document.createElement('option');
          opt.value = '';
          opt.textContent = 'لا يوجد موظفين';
          sel.appendChild(opt);
        }
      };

      populateAttendanceSelect();

      // default re-render
      $('#attendanceDate').addEventListener('change', () => {
        Renderer.drawAttendanceCharts('attendance');
      });
      $('#attendanceEmpSelect').addEventListener('change', () => {
        Renderer.drawAttendanceCharts('attendance');
      });

      // daily attendance buttons
      $$('.btn-group button[data-attendance-type]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const type = btn.dataset.attendanceType;
          const empId = $('#attendanceEmpSelect').value;
          const date = $('#attendanceDate').value;
          if (!empId) return UI.toast('error', 'مطلوب', 'اختر موظفاً.');
          if (!date) return UI.toast('error', 'مطلوب', 'اختر تاريخاً.');

          try {
            Attendance.mark(empId, date, type);
            Renderer.renderDashboard();
            Renderer.renderAttendanceEmployeeTable();
            UI.toast('success', 'تم التسجيل', 'تم تحديث عدادات الحضور للشهر.');
          } catch (err) {
            UI.toast('error', 'خطأ', err?.message || 'تعذر تحديث الحضور.');
          }
        });
      });

      // archive
      $('#archiveMonthSelect')?.addEventListener('change', () => Renderer.renderArchive());

      // exports
      $('#exportPdfBtn')?.addEventListener('click', () => Exporter.exportPDF());
      $('#exportExcelBtn')?.addEventListener('click', () => Exporter.exportExcel());

      // backup restore
      $('#backupBtn')?.addEventListener('click', () => Exporter.backupData());
      $('#restoreBtn')?.addEventListener('click', async () => {
        const file = $('#restoreInput').files?.[0];
        if (!file) return UI.toast('error', 'مطلوب', 'اختر ملف النسخة الاحتياطية.');
        try {
          UI.toast('info', 'جاري الاستعادة', 'يتم استيراد البيانات...');
          await Exporter.restoreFromFile(file);
          UI.toast('success', 'تمت الاستعادة', 'تم استيراد البيانات بنجاح. سيتم تحديث الصفحة.');
          setTimeout(() => location.reload(), 700);
        } catch (err) {
          UI.toast('error', 'تعذر الاستعادة', err?.message || 'ملف غير صالح.');
        }
      });

      $('#clearDataBtn')?.addEventListener('click', () => {
        UI.showModal({
          title: 'مسح البيانات',
          body: 'سيتم حذف جميع بيانات الموظفين والسجلات من المتصفح. هل أنت متأكد؟',
          onConfirm: () => {
            Exporter.clearAll();
            UI.toast('success', 'تم المسح', 'تم حذف البيانات محلياً.');
            setTimeout(() => location.reload(), 500);
          },
        });
      });
    },

    _bootstrapApp() {
      // ensure attendance + finance selects populated
      Renderer.renderEmployeesTable();
      Renderer.renderFinance();
      Renderer.renderAttendanceEmployeeTable();
      Renderer.renderArchive();
      Renderer.renderDashboard();

      // initial view
      Renderer.setView('dashboard');

      // set chart placeholders by drawing again
      Renderer.drawAttendanceCharts();
      Renderer.drawWithdrawalsChart();
    },

    _postLoginRefresh() {
      // After auth, recalc totals
      Finance.recalculateTotalsForMonth(monthKey(getNow()));
      Renderer.renderDashboard();
      Renderer.renderFinance();
      Renderer.renderAttendanceEmployeeTable();
      Renderer.renderArchive();
    },
  };

  // --------- Favicon guard (if supported) ---------
  // Not needed: favicon is already set in HTML.

  // --------- Initialize photo preview dataset defaults ---------
  if ($('#photoPreviewWrap')) {
    $('#photoPreviewWrap').dataset.photoDataUrl = '';
  }

  document.addEventListener('DOMContentLoaded', () => App.init());
})();

