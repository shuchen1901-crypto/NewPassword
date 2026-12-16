'use strict';

const byId = (id) => document.getElementById(id);
const state = {
  user: null,
  permissions: [],
  locale: localStorage.getItem('nanhu.locale') || 'zh-Hant',
  theme: localStorage.getItem('nanhu.theme') || 'light',
  fontSize: localStorage.getItem('nanhu.fontSize') || 'normal',
  sidebarCollapsed: localStorage.getItem('nanhu.sidebarCollapsed') === 'true',
  showBackToTop: localStorage.getItem('nanhu.showBackToTop') !== 'false',
  courses: [],
  managedCourses: [],
  selectedCourse: null,
  courseRequest: null,
  courseRequestVersion: 0,
  localeStrings: {},
};
const enrollmentAttempts = window.NanhuEnrollmentRetry.createEnrollmentKeyManager();

function t(key) {
  return state.localeStrings[key] || key;
}

function showStatus(message, kind = 'info') {
  const region = byId('status-message');
  region.textContent = message || '';
  region.dataset.kind = kind;
}

function getCookie(name) {
  for (const part of document.cookie.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return '';
}

async function api(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});
  if (options.body !== undefined) headers.set('Content-Type', 'application/json');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const csrf = getCookie('nanhu_csrf');
    if (csrf) headers.set('X-CSRF-Token', csrf);
  }
  const response = await fetch(path, {
    ...options,
    method,
    headers,
    credentials: 'same-origin',
  });
  if (response.status === 204) return null;
  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json') ? await response.json() : null;
  if (!response.ok) {
    const error = new Error(payload?.error?.message || t('genericError'));
    error.code = payload?.error?.code || 'INTERNAL_ERROR';
    error.status = response.status;
    throw error;
  }
  return payload;
}

async function loadLocale(locale) {
  const safeLocale = locale === 'en' ? 'en' : 'zh-Hant';
  try {
    const response = await fetch(`/locales/${safeLocale}.json`, { cache: 'no-store' });
    if (!response.ok) throw new Error('Locale unavailable.');
    state.localeStrings = await response.json();
    state.locale = safeLocale;
    localStorage.setItem('nanhu.locale', safeLocale);
    document.documentElement.lang = safeLocale;
    document.title = `${t('appName')}｜${t('courses')}`;
    document.querySelectorAll('[data-i18n]').forEach((node) => {
      const translated = t(node.dataset.i18n);
      if (translated !== node.dataset.i18n) node.textContent = translated;
    });
    document.querySelectorAll('[data-i18n-aria]').forEach((node) => {
      node.setAttribute('aria-label', t(node.dataset.i18nAria));
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((node) => {
      node.setAttribute('placeholder', t(node.dataset.i18nPlaceholder));
    });
    byId('locale-toggle').textContent = safeLocale === 'zh-Hant' ? 'EN' : '繁中';
    if (state.user) {
      const isManager = hasPermission('courses:manage');
      byId('account-label').textContent = `${state.user.name} · ${isManager ? t('courseManagerRole') : t('studentRole')}`;
    }
    refreshCourseViews();
  } catch {
    showStatus(t('localeLoadFailed'), 'error');
  }
}

function applyPreferences() {
  document.body.dataset.theme = state.theme;
  document.body.dataset.fontSize = state.fontSize;
  byId('app-layout').classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
  byId('sidebar-toggle').setAttribute('aria-expanded', String(!state.sidebarCollapsed));
  byId('sidebar-toggle').setAttribute('aria-label', state.sidebarCollapsed ? t('expandNavigation') : t('collapseNavigation'));
  byId('back-to-top').hidden = !state.showBackToTop;
  byId('back-to-top-setting').checked = state.showBackToTop;
}

function hasPermission(permission) {
  return state.permissions.includes(permission);
}

function setAuthPanels(mode) {
  const isLogin = mode === 'login';
  const isRegister = mode === 'register';
  const isSetup = mode === 'setup';
  byId('login-form').hidden = !isLogin;
  byId('register-form').hidden = !isRegister;
  byId('setup-form').hidden = !isSetup;
  byId('login-tab').classList.toggle('is-active', isLogin);
  byId('register-tab').classList.toggle('is-active', isRegister);
  byId('login-tab').setAttribute('aria-selected', String(isLogin));
  byId('register-tab').setAttribute('aria-selected', String(isRegister));
}

function showDataKey(dataKey) {
  byId('data-key-value').textContent = dataKey;
  byId('key-saved-check').checked = false;
  byId('close-key-dialog').disabled = true;
  byId('data-key-dialog').hidden = false;
  byId('data-key-value').focus();
}

function clearDataKey() {
  byId('data-key-value').textContent = '';
  byId('key-saved-check').checked = false;
  byId('data-key-dialog').hidden = true;
  setAuthPanels('login');
  byId('login-email').focus();
}

function setAccount(user, permissions) {
  disconnectPlatformEvents();
  if (state.user?.id !== user?.id) enrollmentAttempts.clear();
  state.user = user;
  state.permissions = Array.isArray(permissions) ? permissions : [];
  const isManager = hasPermission('courses:manage');
  byId('login-panel').hidden = Boolean(user);
  byId('application-panel').hidden = !user;
  byId('account-summary').hidden = !user;
  byId('manage-nav').hidden = !isManager;
  byId('platform-nav').hidden = !hasPermission('platform:read');
  if (user) {
    byId('account-label').textContent = `${user.name} · ${isManager ? t('courseManagerRole') : t('studentRole')}`;
    byId('account-avatar').textContent = [...user.name][0] || '學';
    showView('courses-view');
    loadCourses();
  } else {
    byId('account-label').textContent = '';
    byId('course-detail').hidden = true;
    state.selectedCourse = null;
  }
}

function showView(viewId) {
  const allowedViews = ['courses-view', 'manage-view', 'notifications-view', 'settings-view', 'platform-view'];
  if (!allowedViews.includes(viewId)) return;
  if (viewId === 'manage-view' && !hasPermission('courses:manage')) return;
  if (viewId === 'platform-view' && !hasPermission('platform:read')) return;
  document.querySelectorAll('.view-panel').forEach((panel) => { panel.hidden = panel.id !== viewId; });
  document.querySelectorAll('.nav-item[data-view]').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.view === viewId);
  });
  if (viewId === 'manage-view') loadManagedCourses();
  if (viewId === 'notifications-view') loadNotifications();
  if (viewId === 'platform-view') {
    loadPlatformStatus();
    loadPlatformSettings();
    loadSchedules();
    connectPlatformEvents();
  }
}

function makeEmptyState(message) {
  const empty = document.createElement('p');
  empty.className = 'empty-state';
  empty.textContent = message;
  return empty;
}

function refreshCourseViews() {
  renderCourses(state.courses);
  if (state.user && hasPermission('courses:manage')) renderManagedCourses(state.managedCourses);
  if (state.selectedCourse) renderSelectedCourse(state.selectedCourse);
}

function renderCourses(courses) {
  const list = byId('course-list');
  list.replaceChildren();
  byId('course-result-count').textContent = t('courseCount').replace('{count}', String(courses.length));
  if (!courses.length) {
    list.append(makeEmptyState(t('noCourses')));
    return;
  }
  for (const course of courses) {
    const article = document.createElement('article');
    article.className = 'course-card';
    const title = document.createElement('h3');
    title.textContent = course.title;
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'course-open-button';
    open.textContent = t('viewCourse');
    open.setAttribute('aria-label', `${t('viewCourse')}: ${course.title}`);
    open.addEventListener('click', () => selectCourse(course.id));
    const description = document.createElement('p');
    description.textContent = course.description || t('noDescription');
    article.append(title, open, description);
    list.append(article);
  }
}

function renderManagedCourses(courses) {
  if (!hasPermission('courses:manage')) return;
  const list = byId('managed-course-list');
  list.replaceChildren();
  const count = courses.length;
  byId('managed-course-count').textContent = t('courseCount').replace('{count}', String(count));
  if (!count) {
    list.append(makeEmptyState(t('noManagedCourses')));
    return;
  }
  for (const course of courses) {
    const item = document.createElement('article');
    item.className = 'managed-course-item';
    const details = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = course.title;
    const status = document.createElement('p');
    status.className = 'status-label';
    status.textContent = course.status === 'published' ? t('published') : t('draft');
    details.append(title, status);
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'secondary-button';
    edit.textContent = t('edit');
    edit.setAttribute('aria-label', `${t('edit')}: ${course.title}`);
    edit.addEventListener('click', () => editCourse(course));
    item.append(details, edit);
    list.append(item);
  }
}

function renderSelectedCourse(course) {
  state.selectedCourse = course;
  byId('course-detail').hidden = false;
  byId('course-detail-title').textContent = course.title;
  byId('course-detail-description').textContent = course.description || t('noDescription');
  const status = byId('course-detail-status');
  status.hidden = !hasPermission('courses:manage');
  status.textContent = course.status === 'published' ? t('published') : t('draft');
  byId('enroll-button').hidden = hasPermission('courses:manage');
  byId('enroll-button').textContent = t('submitEnrollment');
  byId('enroll-button').disabled = false;
}

async function loadCourses(query = '') {
  if (!state.user) return;
  if (state.courseRequest) state.courseRequest.abort();
  const controller = new AbortController();
  state.courseRequest = controller;
  const requestVersion = ++state.courseRequestVersion;
  try {
    const queryString = query ? `?q=${encodeURIComponent(query)}` : '';
    const payload = await api(`/api/courses${queryString}`, { signal: controller.signal });
    if (requestVersion !== state.courseRequestVersion) return;
    state.courses = payload.courses;
    renderCourses(state.courses);
    if (state.selectedCourse) {
      const refreshed = state.courses.find((course) => course.id === state.selectedCourse.id);
      if (refreshed) renderSelectedCourse(refreshed);
    }
  } catch (error) {
    if (error.name === 'AbortError') return;
    if (requestVersion === state.courseRequestVersion) showStatus(error.message, 'error');
  } finally {
    if (requestVersion === state.courseRequestVersion) state.courseRequest = null;
  }
}

async function loadManagedCourses() {
  if (!hasPermission('courses:manage')) return;
  try {
    const payload = await api('/api/courses?includeDrafts=true');
    state.managedCourses = payload.courses;
    renderManagedCourses(state.managedCourses);
  } catch (error) {
    showStatus(error.message, 'error');
  }
}

async function selectCourse(courseId) {
  try {
    const payload = await api(`/api/courses/${encodeURIComponent(courseId)}`);
    renderSelectedCourse(payload.course);
    byId('course-detail-title').focus?.();
  } catch (error) {
    showStatus(error.message, 'error');
  }
}

function editCourse(course) {
  byId('course-id').value = course.id;
  byId('course-title').value = course.title;
  byId('course-description-input').value = course.description;
  byId('course-status').value = course.status;
  byId('course-form-heading').textContent = t('editCourse');
  byId('course-title').focus();
}

function clearCourseForm() {
  byId('course-form').reset();
  byId('course-id').value = '';
  byId('course-status').value = 'draft';
  byId('course-form-heading').textContent = t('newCourse');
}

async function loadNotifications() {
  const list = byId('notification-list');
  if (!state.user) return;
  try {
    const payload = await api('/api/notifications');
    byId('unread-count').hidden = payload.unreadCount === 0;
    byId('unread-count').textContent = String(payload.unreadCount);
    list.replaceChildren();
    if (!payload.notifications.length) {
      list.append(makeEmptyState(t('notificationsEmpty')));
      return;
    }
    for (const notification of payload.notifications) {
      const item = document.createElement('article');
      item.className = 'notification-item';
      const message = document.createElement('p');
      message.textContent = notification.message;
      const time = document.createElement('time');
      time.dateTime = notification.createdAt;
      time.textContent = new Date(notification.createdAt).toLocaleString(state.locale === 'en' ? 'en' : 'zh-Hant');
      const actions = document.createElement('div');
      actions.className = 'notification-actions';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'secondary-button';
      toggle.textContent = notification.isRead ? t('markUnread') : t('markRead');
      toggle.addEventListener('click', async () => {
        try {
          await api(`/api/notifications/${encodeURIComponent(notification.id)}`, {
            method: 'PATCH', body: JSON.stringify({ isRead: !notification.isRead }),
          });
          await loadNotifications();
        } catch (error) { showStatus(error.message, 'error'); }
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'secondary-button';
      remove.textContent = t('deleteNotification');
      remove.addEventListener('click', async () => {
        try {
          await api(`/api/notifications/${encodeURIComponent(notification.id)}`, { method: 'DELETE' });
          await loadNotifications();
        } catch (error) { showStatus(error.message, 'error'); }
      });
      actions.append(toggle, remove);
      item.append(message, time, actions);
      list.append(item);
    }
  } catch (error) {
    list.replaceChildren(makeEmptyState(error.message));
  }
}

let platformEvents;

function disconnectPlatformEvents() {
  if (!platformEvents) return;
  platformEvents.close();
  platformEvents = null;
}

let platformMetricsRequest = 0;

async function refreshPlatformMetrics() {
  if (!hasPermission('platform:read')) return;
  const requestVersion = ++platformMetricsRequest;
  const payload = await api('/api/admin/status');
  if (requestVersion !== platformMetricsRequest) return;
  byId('platform-version').textContent = payload.version;
  byId('platform-uptime').textContent = `${payload.uptimeSeconds}s`;
  byId('platform-memory').textContent = `${Math.round(payload.memory.heapUsedBytes / 1_048_576)} MiB`;
  byId('platform-records').textContent = String(payload.tenant.accountCount + payload.tenant.courseCount + payload.tenant.enrollmentCount);
}

async function loadPlatformStatus() {
  if (!hasPermission('platform:read')) return;
  try {
    await refreshPlatformMetrics();
    byId('platform-live-state').textContent = t('platformStatusReady');
  } catch (error) { showStatus(error.message, 'error'); }
}

async function loadAudit() {
  try {
    const payload = await api('/api/admin/audit');
    const list = byId('audit-list');
    list.replaceChildren();
    if (!payload.entries.length) list.append(makeEmptyState(t('auditEmpty')));
    for (const entry of payload.entries) {
      const row = document.createElement('p');
      row.textContent = `${new Date(entry.createdAt).toLocaleString(state.locale === 'en' ? 'en' : 'zh-Hant')} · ${entry.action}`;
      list.append(row);
    }
  } catch (error) { showStatus(error.message, 'error'); }
}

async function loadPlatformSettings() {
  try {
    const [cors, backup] = await Promise.all([
      api('/api/admin/settings/cors'),
      api('/api/admin/settings/backup'),
    ]);
    byId('cors-origins').value = cors.origins.join('\n');
    byId('backup-enabled').checked = backup.enabled;
  } catch (error) { showStatus(error.message, 'error'); }
}

async function saveCorsSettings() {
  try {
    const origins = byId('cors-origins').value.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
    const payload = await api('/api/admin/settings/cors', { method: 'PUT', body: JSON.stringify({ origins }) });
    byId('cors-origins').value = payload.origins.join('\n');
    showStatus(t('corsSaved'), 'success');
  } catch (error) { showStatus(error.message, 'error'); }
}

async function restoreCorsSettings() {
  try {
    const payload = await api('/api/admin/settings/cors/rollback', { method: 'POST', body: '{}' });
    byId('cors-origins').value = payload.origins.join('\n');
    showStatus(t('corsRestored'), 'success');
  } catch (error) { showStatus(error.message, 'error'); }
}

async function saveBackupSetting() {
  try {
    const payload = await api('/api/admin/settings/backup', {
      method: 'PUT', body: JSON.stringify({ enabled: byId('backup-enabled').checked }),
    });
    byId('backup-enabled').checked = payload.enabled;
    showStatus(t('settingsSaved'), 'success');
  } catch (error) { showStatus(error.message, 'error'); }
}

async function loadSchedules() {
  try {
    const payload = await api('/api/admin/schedules');
    const list = byId('schedule-list');
    list.replaceChildren();
    if (!payload.schedules.length) list.append(makeEmptyState(t('scheduleEmpty')));
    for (const schedule of payload.schedules) {
      const row = document.createElement('div');
      row.className = 'schedule-row';
      const details = document.createElement('span');
      details.textContent = `${schedule.task} · ${new Date(schedule.runAt).toLocaleString(state.locale === 'en' ? 'en' : 'zh-Hant')} · ${schedule.status}`;
      row.append(details);
      if (schedule.status === 'scheduled') {
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'secondary-button';
        cancel.textContent = t('cancelSchedule');
        cancel.addEventListener('click', async () => {
          try {
            await api(`/api/admin/schedules/${encodeURIComponent(schedule.id)}`, { method: 'DELETE' });
            await loadSchedules();
          } catch (error) { showStatus(error.message, 'error'); }
        });
        row.append(cancel);
      }
      list.append(row);
    }
  } catch (error) { showStatus(error.message, 'error'); }
}

async function createSchedule(event) {
  event.preventDefault();
  try {
    const runAt = new Date(byId('schedule-run-at').value);
    if (!Number.isFinite(runAt.getTime())) throw new Error(t('scheduleTimeInvalid'));
    await api('/api/admin/schedules', {
      method: 'POST',
      body: JSON.stringify({ task: byId('schedule-task').value, runAt: runAt.toISOString() }),
    });
    byId('schedule-form').reset();
    showStatus(t('scheduleCreated'), 'success');
    await loadSchedules();
  } catch (error) { showStatus(error.message, 'error'); }
}

async function downloadBackup() {
  try {
    const response = await fetch('/api/admin/backup', { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) {
      const payload = await response.json();
      throw new Error(payload?.error?.message || t('genericError'));
    }
    const objectUrl = URL.createObjectURL(await response.blob());
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = 'nanhu-tenant-backup.nhcb';
    anchor.click();
    URL.revokeObjectURL(objectUrl);
  } catch (error) { showStatus(error.message, 'error'); }
}

function connectPlatformEvents() {
  if (!hasPermission('platform:read') || platformEvents) return;
  platformEvents = new EventSource('/api/events');
  platformEvents.addEventListener('ready', () => {
    byId('platform-live-state').textContent = t('platformLive');
  });
  platformEvents.addEventListener('operation', (event) => {
    try {
      const operation = JSON.parse(event.data);
      byId('platform-live-state').textContent = `${operation.type}: ${operation.state}`;
      if (['finished', 'error', 'aborted'].includes(operation.state)) {
        void refreshPlatformMetrics().catch((error) => showStatus(error.message, 'error'));
      }
    } catch { byId('platform-live-state').textContent = t('platformLive'); }
  });
  platformEvents.onerror = () => { byId('platform-live-state').textContent = t('platformReconnecting'); };
}

async function loadSetupStatus() {
  try {
    const payload = await api('/api/setup/status');
    byId('setup-toggle').hidden = payload.managerConfigured;
  } catch {
    byId('setup-toggle').hidden = true;
  }
}

async function checkSession() {
  try {
    const payload = await api('/api/session');
    setAccount(payload.user, payload.permissions);
  } catch (error) {
    setAccount(null, []);
    showStatus(error.message, 'error');
  }
}

function formObject(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function wireEvents() {
  byId('login-tab').addEventListener('click', () => setAuthPanels('login'));
  byId('register-tab').addEventListener('click', () => setAuthPanels('register'));
  byId('setup-toggle').addEventListener('click', () => setAuthPanels('setup'));
  byId('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!event.currentTarget.reportValidity()) return;
    try {
      const result = await api('/api/login', { method: 'POST', body: JSON.stringify(formObject(event.currentTarget)) });
      showStatus(t('loginSuccess'), 'success');
      setAccount(result.user, result.permissions);
      event.currentTarget.reset();
    } catch (error) {
      showStatus(error.message, 'error');
    }
  });
  byId('register-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!event.currentTarget.reportValidity()) return;
    try {
      const result = await api('/api/register', { method: 'POST', body: JSON.stringify(formObject(event.currentTarget)) });
      event.currentTarget.reset();
      setAuthPanels('login');
      showStatus(t('registrationSuccess'), 'success');
      showDataKey(result.dataKey);
    } catch (error) {
      showStatus(error.message, 'error');
    }
  });
  byId('setup-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!event.currentTarget.reportValidity()) return;
    try {
      const result = await api('/api/setup', { method: 'POST', body: JSON.stringify(formObject(event.currentTarget)) });
      event.currentTarget.reset();
      setAuthPanels('login');
      byId('setup-toggle').hidden = true;
      showStatus(t('managerCreated'), 'success');
      showDataKey(result.dataKey);
    } catch (error) {
      showStatus(error.message, 'error');
    }
  });
  byId('logout-button').addEventListener('click', async () => {
    try {
      await api('/api/logout', { method: 'POST', body: '{}' });
      setAccount(null, []);
      showStatus(t('signedOut'), 'success');
    } catch (error) {
      showStatus(error.message, 'error');
    }
  });
  byId('course-search-form').addEventListener('submit', (event) => {
    event.preventDefault();
    loadCourses(byId('course-query').value.trim());
  });
  byId('new-course-button').addEventListener('click', () => {
    clearCourseForm();
    byId('course-title').focus();
  });
  byId('cancel-edit-button').addEventListener('click', clearCourseForm);
  byId('course-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!event.currentTarget.reportValidity()) return;
    const id = byId('course-id').value;
    const body = JSON.stringify({
      title: byId('course-title').value,
      description: byId('course-description-input').value,
      status: byId('course-status').value,
    });
    try {
      const payload = id
        ? await api(`/api/courses/${encodeURIComponent(id)}`, { method: 'PATCH', body })
        : await api('/api/courses', { method: 'POST', body });
      showStatus(t(id ? 'courseUpdated' : 'courseCreated'), 'success');
      clearCourseForm();
      await loadCourses();
      await loadManagedCourses();
      if (payload.course.status === 'published') showView('courses-view');
    } catch (error) {
      showStatus(error.message, 'error');
    }
  });
  byId('enroll-button').addEventListener('click', async () => {
    if (!state.selectedCourse) return;
    const courseId = state.selectedCourse.id;
    const idempotencyKey = enrollmentAttempts.keyFor(courseId);
    const button = byId('enroll-button');
    button.disabled = true;
    try {
      const result = await api('/api/enrollments', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({ courseId }),
      });
      enrollmentAttempts.complete(courseId);
      showStatus(t('enrollmentSubmitted'), 'success');
      button.textContent = t('enrollmentPending');
      button.disabled = true;
      if (result.duplicate) showStatus(t('alreadySubmitted'), 'info');
    } catch (error) {
      showStatus(error.message, 'error');
      button.disabled = false;
    }
  });
  document.querySelectorAll('.nav-item[data-view]').forEach((button) => {
    button.addEventListener('click', () => showView(button.dataset.view));
  });
  byId('sidebar-toggle').addEventListener('click', () => {
    state.sidebarCollapsed = !state.sidebarCollapsed;
    localStorage.setItem('nanhu.sidebarCollapsed', String(state.sidebarCollapsed));
    applyPreferences();
  });
  byId('locale-toggle').addEventListener('click', () => loadLocale(state.locale === 'zh-Hant' ? 'en' : 'zh-Hant'));
  const toggleTheme = () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('nanhu.theme', state.theme);
    applyPreferences();
  };
  byId('theme-toggle').addEventListener('click', toggleTheme);
  byId('settings-theme-toggle').addEventListener('click', toggleTheme);
  const setFontSize = (fontSize) => {
    state.fontSize = fontSize;
    localStorage.setItem('nanhu.fontSize', fontSize);
    applyPreferences();
  };
  byId('font-smaller').addEventListener('click', () => setFontSize('small'));
  byId('settings-font-smaller').addEventListener('click', () => setFontSize('small'));
  byId('font-larger').addEventListener('click', () => setFontSize('large'));
  byId('settings-font-larger').addEventListener('click', () => setFontSize('large'));
  byId('back-to-top-setting').addEventListener('change', (event) => {
    state.showBackToTop = event.currentTarget.checked;
    localStorage.setItem('nanhu.showBackToTop', String(state.showBackToTop));
    applyPreferences();
  });
  byId('back-to-top').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  byId('key-saved-check').addEventListener('change', (event) => {
    byId('close-key-dialog').disabled = !event.currentTarget.checked;
  });
  byId('copy-data-key').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(byId('data-key-value').textContent);
      showStatus(t('keyCopied'), 'success');
    } catch {
      showStatus(t('copyUnavailable'), 'error');
    }
  });
  byId('close-key-dialog').addEventListener('click', clearDataKey);
  byId('refresh-platform').addEventListener('click', loadPlatformStatus);
  byId('load-audit').addEventListener('click', loadAudit);
  byId('download-backup').addEventListener('click', downloadBackup);
  byId('save-backup-setting').addEventListener('click', saveBackupSetting);
  byId('save-cors').addEventListener('click', saveCorsSettings);
  byId('restore-cors').addEventListener('click', restoreCorsSettings);
  byId('schedule-form').addEventListener('submit', createSchedule);
}

async function syncVersion() {
  try {
    const response = await fetch('/health/live', { cache: 'no-store' });
    if (!response.ok) return;
    const payload = await response.json();
    byId('version-label').textContent = payload.version;
  } catch {
    // Version remains the packaged value if the health endpoint is unavailable.
  }
}

async function start() {
  applyPreferences();
  wireEvents();
  await loadLocale(state.locale);
  await Promise.all([loadSetupStatus(), syncVersion()]);
  await checkSession();
}

start();
