(() => {
  'use strict';

  const AUTH = {
    username: '07716163020',
    password: '07716163020@',
    sessionKey: 'ems_session',
  };

  const KEYS = {
    meta: 'ems_meta',
  };

  const $ = (sel, root = document) => root.querySelector(sel);

  function safeText(s) {
    return String(s ?? '');
  }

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

    static meta() {
      return Storage.getJSON(KEYS.meta, {
        lastProcessedMonth: null,
      });
    }

    static setMeta(meta) {
      Storage.setJSON(KEYS.meta, meta);
    }
  }

  class UI {
    static toast(type, title, msg) {
      const container = $('#toastContainer');
      if (!container) return;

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

      if (!overlay || !body || !title || !btnConfirm || !btnCancel || !btnClose) return;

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

  const App = {
    init() {
      this._setYear();
      if (Auth.isLoggedIn()) {
        location.href = './dashboard.html';
        return;
      }
      this._bindLogin();
    },

    _setYear() {
      const el = $('#yearNow');
      if (el) el.textContent = String(new Date().getFullYear());
    },

    _bindLogin() {
      const form = $('#loginForm');
      const btn = $('#loginBtn');
      const usernameEl = $('#username');
      const passwordEl = $('#password');

      if (!form || !btn || !usernameEl || !passwordEl) return;

      form.addEventListener('submit', (e) => {
        e.preventDefault();

        const u = usernameEl.value.trim();
        const p = passwordEl.value;

        btn.disabled = true;
        const loading = $('.btn-loading', btn);
        if (loading) loading.style.display = 'inline-block';

        setTimeout(() => {
          btn.disabled = false;
          if (Auth.login(u, p)) {
            UI.toast('success', 'تم الدخول', 'مرحباً بك في النظام.');
            location.href = './dashboard.html';
          } else {
            UI.toast('error', 'فشل الدخول', 'بيانات الدخول غير صحيحة.');
          }
        }, 350);
      });
    },
  };

  document.addEventListener('DOMContentLoaded', () => App.init());
})();

