// ═══════════════════════════════════════════════════════
//  State
// ═══════════════════════════════════════════════════════
let reminders = [];
let reminderLog = [];
let tickInterval = null;
let editingId = null;

// ═══════════════════════════════════════════════════════
//  Storage
// ═══════════════════════════════════════════════════════
function loadState() {
  return new Promise(resolve => {
    chrome.storage.local.get(['reminders', 'reminder_log'], data => {
      reminders = data.reminders || [];
      reminderLog = data.reminder_log || [];
      resolve();
    });
  });
}

function saveReminders() {
  chrome.storage.local.set({ reminders });
}

// ═══════════════════════════════════════════════════════
//  Utilities
// ═══════════════════════════════════════════════════════
function uid() {
  return Math.random().toString(36).slice(2, 9);
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function formatTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function formatDate(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return `${pad(d.getMonth()+1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function remainingText(reminder) {
  if (!reminder.active || !reminder.nextFireAt) return null;
  const ms = reminder.nextFireAt - Date.now();
  if (ms <= 0) return '곧 울려요';
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  if (m > 0) return `${m}분 ${pad(s)}초 후`;
  return `${s}초 후`;
}

function isSoon(reminder) {
  if (!reminder.active || !reminder.nextFireAt) return false;
  return (reminder.nextFireAt - Date.now()) < 60 * 1000;
}

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 2800);
}

// ═══════════════════════════════════════════════════════
//  Notification permission
// ═══════════════════════════════════════════════════════
function requestNotificationPermission() {
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
    Notification.requestPermission();
  }
}

// ═══════════════════════════════════════════════════════
//  Background messaging
// ═══════════════════════════════════════════════════════
function bgSchedule(reminder) {
  chrome.runtime.sendMessage({ type: 'SCHEDULE', reminder });
}

function bgClear(reminderId) {
  chrome.runtime.sendMessage({ type: 'CLEAR', reminderId });
}

// ═══════════════════════════════════════════════════════
//  Rendering
// ═══════════════════════════════════════════════════════
function renderReminders() {
  const list = document.getElementById('reminderList');
  const empty = document.getElementById('emptyState');
  const activeCount = reminders.filter(r => r.active).length;
  document.getElementById('activeCount').textContent = `활성 알림 ${activeCount}개`;

  if (reminders.length === 0) {
    list.innerHTML = '';
    empty.style.display = 'block';
    return;
  }
  empty.style.display = 'none';

  // Re-render each card (update timers in place if card exists, else rebuild)
  reminders.forEach(r => {
    const existing = document.getElementById(`card-${r.id}`);
    const html = buildCardHTML(r);
    if (existing) {
      // Only update the countdown part to avoid flicker
      const nextEl = existing.querySelector('.card-next');
      if (nextEl) {
        const rem = remainingText(r);
        const soon = isSoon(r);
        nextEl.className = 'card-next' + (soon ? ' soon' : '') + (!r.active ? ' inactive' : '');
        nextEl.innerHTML = r.active
          ? `<svg width="10" height="10" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" stroke="currentColor" stroke-width="1" fill="none"/><path d="M5 2.5v2.5l1.5 1" stroke="currentColor" stroke-width="1" stroke-linecap="round"/></svg>${rem || '-'}`
          : `비활성`;
      }
    } else {
      const div = document.createElement('div');
      div.innerHTML = html;
      list.appendChild(div.firstElementChild);
      bindCardEvents(r.id);
    }
  });

  // Remove cards for deleted reminders
  [...list.children].forEach(el => {
    const id = el.id?.replace('card-', '');
    if (id && !reminders.find(r => r.id === id)) el.remove();
  });
}

function buildCardHTML(r) {
  const rem = remainingText(r);
  const soon = isSoon(r);
  return `
  <div class="reminder-card ${r.active ? 'active' : ''}" id="card-${r.id}">
    <div class="card-top">
      <span class="card-name">${escHtml(r.name)}</span>
      <div class="card-actions">
        <label class="toggle">
          <input type="checkbox" ${r.active ? 'checked' : ''} data-id="${r.id}" class="toggle-input">
          <div class="toggle-track"></div>
          <div class="toggle-thumb"></div>
        </label>
        <button class="btn-sm edit-btn" data-id="${r.id}" title="수정">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M8.5 1.5l2 2L3 11H1v-2L8.5 1.5z" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>
          </svg>
        </button>
        <button class="btn-sm danger delete-btn" data-id="${r.id}" title="삭제">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M2 3h8M5 3V2h2v1M4 3v6h4V3" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
      </div>
    </div>
    <div class="card-msg">${escHtml(r.message)}</div>
    <div class="card-meta">
      <span class="card-interval">
        <svg width="10" height="10" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" stroke="currentColor" stroke-width="1" fill="none"/><path d="M5 2v3l2 1" stroke="currentColor" stroke-width="1" stroke-linecap="round"/></svg>
        ${r.intervalMinutes}분마다
      </span>
      <span class="card-next ${soon ? 'soon' : ''} ${!r.active ? 'inactive' : ''}">
        ${r.active
          ? `<svg width="10" height="10" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" stroke="currentColor" stroke-width="1" fill="none"/><path d="M5 2.5v2.5l1.5 1" stroke="currentColor" stroke-width="1" stroke-linecap="round"/></svg>${rem || '-'}`
          : `비활성`
        }
      </span>
    </div>
  </div>`;
}

function bindCardEvents(id) {
  const card = document.getElementById(`card-${id}`);
  if (!card) return;

  card.querySelector('.toggle-input')?.addEventListener('change', e => {
    toggleReminder(id, e.target.checked);
  });
  card.querySelector('.edit-btn')?.addEventListener('click', () => openModal(id));
  card.querySelector('.delete-btn')?.addEventListener('click', () => deleteReminder(id));
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ═══════════════════════════════════════════════════════
//  Log rendering
// ═══════════════════════════════════════════════════════
function renderLog() {
  const list = document.getElementById('logList');
  const empty = document.getElementById('logEmpty');
  if (reminderLog.length === 0) {
    list.innerHTML = '';
    empty.style.display = 'block';
    return;
  }
  empty.style.display = 'none';
  list.innerHTML = reminderLog.map(entry => `
    <div class="log-item">
      <div class="log-item-top">
        <span class="log-name">${escHtml(entry.reminderName)}</span>
        <span class="log-time">${formatDate(entry.time)}</span>
      </div>
      <div class="log-msg">${escHtml(entry.message)}</div>
    </div>
  `).join('');
}

// ═══════════════════════════════════════════════════════
//  CRUD
// ═══════════════════════════════════════════════════════
function addReminder(name, message, intervalMinutes) {
  const r = {
    id: uid(),
    name: name || '새 알림',
    message: message || '알림!',
    intervalMinutes: Math.max(1, parseInt(intervalMinutes) || 30),
    active: true,
    nextFireAt: Date.now() + Math.max(1, parseInt(intervalMinutes) || 30) * 60 * 1000,
    lastFiredAt: null
  };
  reminders.push(r);
  saveReminders();
  bgSchedule(r);
  renderReminders();
  showToast(`"${r.name}" 알림이 추가됐어요`);
}

function editReminder(id, name, message, intervalMinutes) {
  const idx = reminders.findIndex(r => r.id === id);
  if (idx === -1) return;
  const mins = Math.max(1, parseInt(intervalMinutes) || 30);
  reminders[idx] = {
    ...reminders[idx],
    name: name || '알림',
    message: message || '알림!',
    intervalMinutes: mins,
    nextFireAt: reminders[idx].active ? Date.now() + mins * 60 * 1000 : reminders[idx].nextFireAt
  };
  saveReminders();
  if (reminders[idx].active) bgSchedule(reminders[idx]);
  // Re-render card
  const existing = document.getElementById(`card-${id}`);
  if (existing) {
    existing.outerHTML = buildCardHTML(reminders[idx]);
    bindCardEvents(id);
  }
  showToast(`"${reminders[idx].name}" 수정됐어요`);
}

function deleteReminder(id) {
  const r = reminders.find(r => r.id === id);
  if (!r) return;
  bgClear(id);
  reminders = reminders.filter(r => r.id !== id);
  saveReminders();
  renderReminders();
  showToast(`알림이 삭제됐어요`);
}

function toggleReminder(id, active) {
  const idx = reminders.findIndex(r => r.id === id);
  if (idx === -1) return;
  reminders[idx].active = active;
  if (active) {
    reminders[idx].nextFireAt = Date.now() + reminders[idx].intervalMinutes * 60 * 1000;
    bgSchedule(reminders[idx]);
  } else {
    reminders[idx].nextFireAt = null;
    bgClear(id);
  }
  saveReminders();
  renderReminders();
}

// ═══════════════════════════════════════════════════════
//  Modal
// ═══════════════════════════════════════════════════════
function openModal(id = null) {
  editingId = id;
  const overlay = document.getElementById('modalOverlay');
  const title = document.getElementById('modalTitle');
  const nameEl = document.getElementById('fieldName');
  const msgEl = document.getElementById('fieldMsg');
  const intEl = document.getElementById('fieldInterval');

  if (id) {
    const r = reminders.find(r => r.id === id);
    title.textContent = '알림 수정';
    nameEl.value = r.name;
    msgEl.value = r.message;
    intEl.value = r.intervalMinutes;
  } else {
    title.textContent = '새 알림';
    nameEl.value = '';
    msgEl.value = '';
    intEl.value = '30';
  }

  overlay.style.display = 'flex';
  setTimeout(() => nameEl.focus(), 50);
}

function closeModal() {
  document.getElementById('modalOverlay').style.display = 'none';
  editingId = null;
}

function submitModal() {
  const name = document.getElementById('fieldName').value.trim();
  const msg = document.getElementById('fieldMsg').value.trim();
  const interval = document.getElementById('fieldInterval').value;

  if (!name) { showToast('이름을 입력해주세요'); return; }
  if (!msg)  { showToast('메시지를 입력해주세요'); return; }
  if (parseInt(interval) < 1) { showToast('간격은 최소 1분이에요'); return; }

  if (editingId) {
    editReminder(editingId, name, msg, interval);
  } else {
    addReminder(name, msg, interval);
  }
  closeModal();
}

// ═══════════════════════════════════════════════════════
//  View switching
// ═══════════════════════════════════════════════════════
function showLog() {
  chrome.storage.local.get('reminder_log', data => {
    reminderLog = data.reminder_log || [];
    renderLog();
    document.getElementById('mainView').style.display = 'none';
    document.getElementById('logView').style.display = 'flex';
  });
}

function showMain() {
  document.getElementById('logView').style.display = 'none';
  document.getElementById('mainView').style.display = 'flex';
}

// ═══════════════════════════════════════════════════════
//  Live tick (countdown updates)
// ═══════════════════════════════════════════════════════
function startTick() {
  if (tickInterval) clearInterval(tickInterval);
  tickInterval = setInterval(() => {
    if (document.getElementById('mainView').style.display !== 'none') {
      renderReminders();
    }
  }, 1000);
}

// Listen for storage changes (background fired a notification)
chrome.storage.onChanged.addListener((changes) => {
  if (changes.reminders) {
    reminders = changes.reminders.newValue || [];
    renderReminders();
  }
});

// ═══════════════════════════════════════════════════════
//  Init
// ═══════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', async () => {
  requestNotificationPermission();
  await loadState();
  renderReminders();
  startTick();

  // Events
  document.getElementById('btnAdd').addEventListener('click', () => openModal());
  document.getElementById('btnShowLog').addEventListener('click', showLog);
  document.getElementById('btnBack').addEventListener('click', showMain);
  document.getElementById('btnModalCancel').addEventListener('click', closeModal);
  document.getElementById('btnModalOk').addEventListener('click', submitModal);

  document.getElementById('btnClearLog').addEventListener('click', () => {
    chrome.storage.local.set({ reminder_log: [] });
    reminderLog = [];
    renderLog();
  });

  document.getElementById('modalOverlay').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeModal();
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeModal();
    if (e.key === 'Enter' && document.getElementById('modalOverlay').style.display !== 'none') {
      submitModal();
    }
  });
});
