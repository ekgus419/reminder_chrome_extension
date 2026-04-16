// ─── Storage Helpers ───────────────────────────────────────────────
const STORAGE_KEY = 'reminders';
const LOG_KEY = 'reminder_log';
const MAX_LOG = 50;

async function getReminders() {
  return new Promise(resolve => {
    chrome.storage.local.get(STORAGE_KEY, data => {
      resolve(data[STORAGE_KEY] || []);
    });
  });
}

async function saveReminders(reminders) {
  return new Promise(resolve => {
    chrome.storage.local.set({ [STORAGE_KEY]: reminders }, resolve);
  });
}

async function getLog() {
  return new Promise(resolve => {
    chrome.storage.local.get(LOG_KEY, data => {
      resolve(data[LOG_KEY] || []);
    });
  });
}

async function appendLog(entry) {
  const log = await getLog();
  log.unshift(entry);
  if (log.length > MAX_LOG) log.splice(MAX_LOG);
  return new Promise(resolve => {
    chrome.storage.local.set({ [LOG_KEY]: log }, resolve);
  });
}

// ─── Alarm Scheduling ──────────────────────────────────────────────
async function scheduleAlarm(reminder) {
  const alarmName = `reminder_${reminder.id}`;
  await chrome.alarms.clear(alarmName);
  if (reminder.active) {
    chrome.alarms.create(alarmName, {
      delayInMinutes: reminder.intervalMinutes,
      periodInMinutes: reminder.intervalMinutes
    });
    // Save next fire time
    const reminders = await getReminders();
    const idx = reminders.findIndex(r => r.id === reminder.id);
    if (idx !== -1) {
      reminders[idx].nextFireAt = Date.now() + reminder.intervalMinutes * 60 * 1000;
      await saveReminders(reminders);
    }
  }
}

async function clearAlarm(reminderId) {
  await chrome.alarms.clear(`reminder_${reminderId}`);
}

async function rescheduleAll() {
  const reminders = await getReminders();
  for (const r of reminders) {
    if (r.active) {
      await scheduleAlarm(r);
    }
  }
}

// ─── Alarm Fired ───────────────────────────────────────────────────
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (!alarm.name.startsWith('reminder_')) return;

  const id = alarm.name.replace('reminder_', '');
  const reminders = await getReminders();
  const reminder = reminders.find(r => r.id === id);

  if (!reminder || !reminder.active) return;

  // Show system notification
  chrome.notifications.create(`notif_${id}_${Date.now()}`, {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: reminder.name,
    message: reminder.message,
    priority: 2
  });

  // Update next fire time & last fired
  const idx = reminders.findIndex(r => r.id === id);
  reminders[idx].lastFiredAt = Date.now();
  reminders[idx].nextFireAt = Date.now() + reminder.intervalMinutes * 60 * 1000;
  await saveReminders(reminders);

  // Log entry
  await appendLog({
    time: Date.now(),
    reminderId: id,
    reminderName: reminder.name,
    message: reminder.message
  });
});

// ─── Message Handler (from popup) ──────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg.type === 'SCHEDULE') {
      await scheduleAlarm(msg.reminder);
      sendResponse({ ok: true });
    } else if (msg.type === 'CLEAR') {
      await clearAlarm(msg.reminderId);
      sendResponse({ ok: true });
    } else if (msg.type === 'RESCHEDULE_ALL') {
      await rescheduleAll();
      sendResponse({ ok: true });
    }
  })();
  return true;
});

// ─── On install / startup ──────────────────────────────────────────
chrome.runtime.onInstalled.addListener(rescheduleAll);
chrome.runtime.onStartup.addListener(rescheduleAll);
