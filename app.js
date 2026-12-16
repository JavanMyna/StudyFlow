(() => {
  'use strict';

  const STORAGE_KEY = 'studyflow.tasks.v1';
  const FILTERS = ['all', 'active', 'completed', 'overdue'];
  const MAX_TITLE_LENGTH = 120;
  const TOAST_DURATION = 6000;

  const ICON_CALENDAR =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="3" y="5" width="18" height="16" rx="3"/>' +
    '<path d="M16 3v4M8 3v4M3 10h18"/>' +
    '</svg>';

  const ICON_TRASH =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M3 6h18"/>' +
    '<path d="M8 6V4h8v2"/>' +
    '<path d="M19 6l-1 14H6L5 6"/>' +
    '<path d="M10 11v6M14 11v6"/>' +
    '</svg>';

  const timeFormatter = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  const dayFormatter = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  const dayWithYearFormatter = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const weekdayFormatter = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
  const monthFormatter = new Intl.DateTimeFormat('en-US', { month: 'short' });
  const dayNumberFormatter = new Intl.DateTimeFormat('en-US', { day: 'numeric' });
  const headerDateLongFormatter = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const $ = (id) => document.getElementById(id);

  const els = {
    dateChip: $('dateChip'),
    currentDateText: $('currentDateText'),
    dateMonth: $('dateMonth'),
    dateWeekday: $('dateWeekday'),
    dateDay: $('dateDay'),

    form: $('taskForm'),
    titleField: $('titleField'),
    titleInput: $('taskTitleInput'),
    titleError: $('titleError'),
    deadlineField: $('deadlineField'),
    deadlineInput: $('taskDeadlineInput'),
    deadlineError: $('deadlineError'),

    progressCard: $('progressCard'),
    progressFraction: $('progressFraction'),
    progressPercentage: $('progressPercentage'),
    progressFill: $('progressFill'),
    progressBar: $('progressBar'),
    progressMessage: $('progressMessage'),
    statPending: $('statPending'),
    statCompleted: $('statCompleted'),
    statOverdue: $('statOverdue'),

    visibleTaskCount: $('visibleTaskCount'),
    clearCompletedBtn: $('clearCompletedBtn'),
    filterButtons: Array.from(document.querySelectorAll('.filter-btn')),
    countAll: $('countAll'),
    countActive: $('countActive'),
    countCompleted: $('countCompleted'),
    countOverdue: $('countOverdue'),

    taskList: $('taskList'),
    emptyState: $('emptyState'),
    emptyTitle: $('emptyTitle'),
    emptyMessage: $('emptyMessage'),
    emptyActionBtn: $('emptyActionBtn'),
    emptyActionText: $('emptyActionText'),

    liveRegion: $('liveRegion'),
    toast: $('toast'),
    toastMessage: $('toastMessage'),
    toastAction: $('toastAction'),
  };

  const state = {
    tasks: loadTasks(),
    filter: 'all',
    lastAddedId: null,
    deletedBatch: null,
    toastTimer: null,
    toastAction: null,
    storageWarned: false,
  };

  /* ---------- Storage ---------- */

  function makeId() {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
      try {
        return globalThis.crypto.randomUUID();
      } catch (error) {
        // Fall through to the time-based identifier.
      }
    }
    return `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function normalizeTask(entry) {
    if (!entry || typeof entry !== 'object') return null;

    const title = typeof entry.title === 'string' ? entry.title.trim().slice(0, MAX_TITLE_LENGTH) : '';
    if (!title) return null;

    const deadlineTime = typeof entry.deadline === 'string' ? Date.parse(entry.deadline) : NaN;
    if (!Number.isFinite(deadlineTime)) return null;

    const createdTime = typeof entry.createdAt === 'string' ? Date.parse(entry.createdAt) : NaN;
    const completed = entry.completed === true;
    const completedTime =
      completed && typeof entry.completedAt === 'string' ? Date.parse(entry.completedAt) : NaN;

    return {
      id: typeof entry.id === 'string' && entry.id ? entry.id : makeId(),
      title,
      deadline: new Date(deadlineTime).toISOString(),
      completed,
      createdAt: new Date(Number.isFinite(createdTime) ? createdTime : Date.now()).toISOString(),
      completedAt: Number.isFinite(completedTime) ? new Date(completedTime).toISOString() : null,
    };
  }

  function loadTasks() {
    let raw;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      return [];
    }

    if (!raw) return [];

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      return [];
    }

    if (!Array.isArray(parsed)) return [];

    const tasks = [];
    const seenIds = new Set();

    for (const entry of parsed) {
      const task = normalizeTask(entry);
      if (!task) continue;
      if (seenIds.has(task.id)) task.id = makeId();
      seenIds.add(task.id);
      tasks.push(task);
    }

    return tasks;
  }

  function persistTasks() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.tasks));
      state.storageWarned = false;
      return true;
    } catch (error) {
      return false;
    }
  }

  function warnStorageOnce() {
    if (state.storageWarned) return;
    state.storageWarned = true;
    showToast('Browser storage is unavailable, so changes will last only for this tab.');
  }

  /* ---------- Dates and task queries ---------- */

  function isOverdue(task, now) {
    return !task.completed && Date.parse(task.deadline) < now.getTime();
  }

  function calendarDayDiff(date, now) {
    const dueDay = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((dueDay - today) / 86400000);
  }

  function formatDeadline(deadlineIso, now) {
    const date = new Date(deadlineIso);
    const diff = calendarDayDiff(date, now);
    let dayLabel;

    if (diff === 0) dayLabel = 'Today';
    else if (diff === 1) dayLabel = 'Tomorrow';
    else if (diff === -1) dayLabel = 'Yesterday';
    else {
      const formatter = date.getFullYear() === now.getFullYear() ? dayFormatter : dayWithYearFormatter;
      dayLabel = formatter.format(date);
    }

    return `${dayLabel} · ${timeFormatter.format(date)}`;
  }

  function getStats(tasks, now) {
    let completed = 0;
    let overdue = 0;

    for (const task of tasks) {
      if (task.completed) completed += 1;
      else if (isOverdue(task, now)) overdue += 1;
    }

    const total = tasks.length;

    return {
      total,
      completed,
      pending: total - completed,
      overdue,
      percent: total === 0 ? 0 : Math.round((completed / total) * 100),
    };
  }

  function matchesFilter(task, filter, now) {
    if (filter === 'all') return true;
    if (filter === 'active') return !task.completed;
    if (filter === 'completed') return task.completed;
    if (filter === 'overdue') return isOverdue(task, now);
    return false;
  }

  function compareTasks(a, b) {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;

    const deadlineDifference = Date.parse(a.deadline) - Date.parse(b.deadline);
    if (deadlineDifference !== 0) return deadlineDifference;

    return Date.parse(a.createdAt) - Date.parse(b.createdAt);
  }

  function getVisibleTasks(now) {
    return state.tasks
      .filter((task) => matchesFilter(task, state.filter, now))
      .sort(compareTasks);
  }

  function getFilterLabel(filter) {
    if (filter === 'active') return 'To do';
    if (filter === 'completed') return 'Completed';
    if (filter === 'overdue') return 'Overdue';
    return 'All';
  }

  /* ---------- Rendering ---------- */

  function renderToday() {
    const now = new Date();
    els.currentDateText.textContent = headerDateLongFormatter.format(now);
    els.dateMonth.textContent = monthFormatter.format(now);
    els.dateWeekday.textContent = weekdayFormatter.format(now);
    els.dateDay.textContent = dayNumberFormatter.format(now);
    els.dateChip.title = headerDateLongFormatter.format(now);
  }

  function getProgressMessage(stats) {
    if (stats.total === 0) return 'Add a task to start tracking your progress.';
    if (stats.completed === stats.total) return 'All done. Take a well-earned breather.';
    if (stats.overdue > 0) {
      return `${stats.overdue} overdue — tackle one next.`;
    }
    if (stats.completed === 0) return 'Pick one task and start small.';
    return `${stats.pending} task${stats.pending === 1 ? '' : 's'} to go. Keep the momentum.`;
  }

  function renderProgress(stats) {
    els.progressPercentage.textContent = String(stats.percent);
    els.progressFill.style.width = `${stats.percent}%`;
    els.progressBar.setAttribute('aria-valuenow', String(stats.percent));
    els.progressBar.setAttribute(
      'aria-valuetext',
      `${stats.completed} of ${stats.total} ${stats.total === 1 ? 'task' : 'tasks'} completed`
    );
    els.progressFraction.textContent = `${stats.completed} of ${stats.total} done`;
    els.statPending.textContent = String(stats.pending);
    els.statCompleted.textContent = String(stats.completed);
    els.statOverdue.textContent = String(stats.overdue);
    els.progressCard.classList.toggle('has-overdue', stats.overdue > 0);
    els.progressMessage.textContent = getProgressMessage(stats);
  }

  function renderCounts(stats) {
    els.countAll.textContent = String(stats.total);
    els.countActive.textContent = String(stats.pending);
    els.countCompleted.textContent = String(stats.completed);
    els.countOverdue.textContent = String(stats.overdue);
  }

  function renderFilters(stats) {
    const labels = {
      all: `All tasks, ${stats.total}`,
      active: `To do tasks, ${stats.pending}`,
      completed: `Completed tasks, ${stats.completed}`,
      overdue: `Overdue tasks, ${stats.overdue}`,
    };

    for (const button of els.filterButtons) {
      const filter = button.dataset.filter;
      button.setAttribute('aria-pressed', String(filter === state.filter));
      button.setAttribute('aria-label', labels[filter] || '');
    }
  }

  function createBadge(text, modifier) {
    const badge = document.createElement('span');
    badge.className = `badge ${modifier}`;
    badge.textContent = text;
    return badge;
  }

  function createTaskElement(task, now) {
    const overdue = isOverdue(task, now);
    const dueDate = new Date(task.deadline);
    const dueToday = !task.completed && !overdue && calendarDayDiff(dueDate, now) === 0;

    const item = document.createElement('li');
    item.className = 'task-item';
    item.dataset.id = task.id;
    if (task.completed) item.classList.add('is-completed');
    if (overdue) item.classList.add('is-overdue');
    if (task.id === state.lastAddedId) item.classList.add('is-new');

    // Completion checkbox
    const checkLabel = document.createElement('label');
    checkLabel.className = 'task-check';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'task-checkbox';
    checkbox.dataset.id = task.id;
    checkbox.checked = task.completed;
    checkbox.setAttribute(
      'aria-label',
      task.completed
        ? `Mark "${task.title}" as not completed`
        : `Mark "${task.title}" as completed`
    );

    const checkBox = document.createElement('span');
    checkBox.className = 'check-box';
    checkBox.setAttribute('aria-hidden', 'true');

    checkLabel.append(checkbox, checkBox);

    // Title and deadline
    const body = document.createElement('div');
    body.className = 'task-body';

    const title = document.createElement('p');
    title.className = 'task-title';
    title.textContent = task.title;

    const meta = document.createElement('div');
    meta.className = 'task-meta';

    const deadline = document.createElement('span');
    deadline.className = 'task-deadline';

    const calendarIcon = document.createElement('span');
    calendarIcon.className = 'task-deadline-icon';
    calendarIcon.setAttribute('aria-hidden', 'true');
    calendarIcon.innerHTML = ICON_CALENDAR;

    const time = document.createElement('time');
    time.dateTime = task.deadline;
    time.textContent = formatDeadline(task.deadline, now);

    deadline.append(calendarIcon, time);
    meta.append(deadline);

    if (overdue) {
      meta.append(createBadge('Overdue', 'badge--overdue'));
    } else if (dueToday) {
      meta.append(createBadge('Due today', 'badge--today'));
    }

    body.append(title, meta);

    // Delete control
    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'delete-btn';
    deleteBtn.dataset.id = task.id;
    deleteBtn.setAttribute('aria-label', `Delete task: ${task.title}`);
    deleteBtn.title = 'Delete task';
    deleteBtn.innerHTML = ICON_TRASH;

    item.append(checkLabel, body, deleteBtn);
    return item;
  }

  function renderEmptyState() {
    let title;
    let message;
    let actionText = '';
    let showAction = false;

    if (state.filter === 'completed') {
      title = 'No completed tasks yet.';
      message = 'Tick the box beside a finished task and it will land here.';
    } else if (state.filter === 'overdue') {
      title = 'Nothing overdue.';
      message = 'Every unfinished task is still ahead of its deadline. Keep it rolling.';
    } else if (state.tasks.length === 0) {
      title = 'A clean page.';
      message = 'Add your first task and deadline. Everything stays saved in this browser.';
      actionText = 'Add your first task';
      showAction = true;
    } else {
      title = 'Nothing left on your list.';
      message = 'Every task is checked off. Add another when you are ready.';
      actionText = 'Add a task';
      showAction = true;
    }

    els.emptyTitle.textContent = title;
    els.emptyMessage.textContent = message;
    els.emptyActionBtn.hidden = !showAction;
    if (showAction) els.emptyActionText.textContent = actionText;
  }

  function renderList(now) {
    const visibleTasks = getVisibleTasks(now);
    const fragment = document.createDocumentFragment();

    for (const task of visibleTasks) {
      fragment.append(createTaskElement(task, now));
    }

    els.taskList.replaceChildren(fragment);
    els.visibleTaskCount.textContent = String(visibleTasks.length);

    const isEmpty = visibleTasks.length === 0;
    els.taskList.hidden = isEmpty;
    els.emptyState.hidden = !isEmpty;

    if (isEmpty) renderEmptyState();
  }

  function render() {
    const now = new Date();
    const stats = getStats(state.tasks, now);

    renderProgress(stats);
    renderCounts(stats);
    renderFilters(stats);
    renderList(now);
    els.clearCompletedBtn.hidden = stats.completed === 0;

    state.lastAddedId = null;
  }

  /* ---------- Feedback ---------- */

  function announce(message) {
    els.liveRegion.textContent = '';
    window.setTimeout(() => {
      els.liveRegion.textContent = message;
    }, 30);
  }

  function showToast(message, options = {}) {
    const { actionLabel = '', onAction = null, duration = TOAST_DURATION } = options;

    window.clearTimeout(state.toastTimer);
    els.toastMessage.textContent = message;

    if (actionLabel && typeof onAction === 'function') {
      els.toastAction.textContent = actionLabel;
      els.toastAction.hidden = false;
      state.toastAction = onAction;
    } else {
      els.toastAction.hidden = true;
      state.toastAction = null;
    }

    els.toast.hidden = false;
    state.toastTimer = window.setTimeout(hideToast, duration);
  }

  function hideToast() {
    window.clearTimeout(state.toastTimer);
    state.toastTimer = null;
    state.toastAction = null;
    els.toast.hidden = true;
    els.toastAction.hidden = true;
  }

  function focusActiveFilter() {
    const activeButton = els.filterButtons.find((button) => button.dataset.filter === state.filter);
    if (activeButton) activeButton.focus();
  }

  function findCheckbox(id) {
    return (
      Array.from(els.taskList.querySelectorAll('.task-checkbox')).find(
        (checkbox) => checkbox.dataset.id === id
      ) || null
    );
  }

  /* ---------- Form validation ---------- */

  function setFieldError(field, input, errorEl, message) {
    const hasError = Boolean(message);
    field.classList.toggle('has-error', hasError);
    input.setAttribute('aria-invalid', String(hasError));
    errorEl.textContent = message;
    errorEl.hidden = !hasError;
  }

  function handleAddTask(event) {
    event.preventDefault();

    const title = els.titleInput.value.trim();
    const deadlineValue = els.deadlineInput.value;
    const deadlineDate = deadlineValue ? new Date(deadlineValue) : null;

    let titleMessage = '';
    let deadlineMessage = '';

    if (!title) {
      titleMessage = 'Give this task a title.';
    } else if (title.length > MAX_TITLE_LENGTH) {
      titleMessage = `Keep the title under ${MAX_TITLE_LENGTH} characters.`;
    }

    if (!deadlineValue || !deadlineDate || Number.isNaN(deadlineDate.getTime())) {
      deadlineMessage = deadlineValue
        ? 'That deadline is not valid. Pick a date and time.'
        : 'Pick a deadline date and time.';
    }

    setFieldError(els.titleField, els.titleInput, els.titleError, titleMessage);
    setFieldError(els.deadlineField, els.deadlineInput, els.deadlineError, deadlineMessage);

    if (titleMessage) {
      els.titleInput.focus();
      return;
    }

    if (deadlineMessage) {
      els.deadlineInput.focus();
      return;
    }

    const now = new Date();
    const task = {
      id: makeId(),
      title,
      deadline: deadlineDate.toISOString(),
      completed: false,
      createdAt: now.toISOString(),
      completedAt: null,
    };

    state.tasks.push(task);
    state.lastAddedId = task.id;

    if (!persistTasks()) warnStorageOnce();

    // Make sure a newly added task is visible from the current filter.
    if (!matchesFilter(task, state.filter, now)) {
      state.filter = 'all';
    }

    els.form.reset();
    render();
    announce(`Added task: ${task.title}.`);
    els.titleInput.focus();
  }

  /* ---------- Task actions ---------- */

  function toggleTask(id, completed) {
    const task = state.tasks.find((item) => item.id === id);
    if (!task) return;

    task.completed = completed;
    task.completedAt = completed ? new Date().toISOString() : null;

    if (!persistTasks()) warnStorageOnce();

    const now = new Date();
    render();

    if (matchesFilter(task, state.filter, now)) {
      const nextCheckbox = findCheckbox(id);
      if (nextCheckbox) nextCheckbox.focus();
    } else {
      focusActiveFilter();
    }

    const stats = getStats(state.tasks, now);
    announce(
      `${completed ? 'Completed' : 'Reopened'} "${task.title}". ` +
        `${stats.completed} of ${stats.total} ${stats.total === 1 ? 'task' : 'tasks'} completed.`
    );
  }

  function deleteTask(id) {
    const now = new Date();
    const visibleTasks = getVisibleTasks(now);
    const visibleIndex = visibleTasks.findIndex((task) => task.id === id);
    const taskIndex = state.tasks.findIndex((task) => task.id === id);

    if (taskIndex === -1) return;

    const [removed] = state.tasks.splice(taskIndex, 1);
    state.deletedBatch = [{ ...removed }];

    const saved = persistTasks();
    render();

    const deleteButtons = Array.from(els.taskList.querySelectorAll('.delete-btn'));
    const nextButton =
      visibleIndex >= 0 && deleteButtons.length > 0
        ? deleteButtons[Math.min(visibleIndex, deleteButtons.length - 1)]
        : null;

    if (nextButton) nextButton.focus();
    else focusActiveFilter();

    showToast(
      saved
        ? 'Task deleted.'
        : 'Task deleted. Browser storage is unavailable, so this change will not persist.',
      { actionLabel: 'Undo', onAction: undoDelete }
    );
  }

  function undoDelete() {
    const batch = state.deletedBatch;
    state.deletedBatch = null;
    if (!batch || batch.length === 0) return;

    const existingIds = new Set(state.tasks.map((task) => task.id));
    const restored = batch
      .filter((task) => !existingIds.has(task.id))
      .map((task) => ({ ...task }));

    if (restored.length === 0) return;

    state.tasks.push(...restored);

    const now = new Date();
    const allVisible = restored.every((task) => matchesFilter(task, state.filter, now));
    if (!allVisible) state.filter = 'all';

    const saved = persistTasks();
    render();
    if (!saved) warnStorageOnce();
    focusActiveFilter();

    announce(`Restored ${restored.length} task${restored.length === 1 ? '' : 's'}.`);
  }

  function clearCompleted() {
    const completedTasks = state.tasks.filter((task) => task.completed);
    if (completedTasks.length === 0) return;

    state.deletedBatch = completedTasks.map((task) => ({ ...task }));
    state.tasks = state.tasks.filter((task) => !task.completed);

    const saved = persistTasks();
    render();
    focusActiveFilter();

    const countLabel = `${completedTasks.length} completed task${
      completedTasks.length === 1 ? '' : 's'
    } cleared.`;

    showToast(
      saved
        ? countLabel
        : `${countLabel} Browser storage is unavailable, so this change will not persist.`,
      { actionLabel: 'Undo', onAction: undoDelete, duration: 7000 }
    );
  }

  function setFilter(filter) {
    if (!FILTERS.includes(filter) || filter === state.filter) return;

    state.filter = filter;
    render();

    const visibleCount = getVisibleTasks(new Date()).length;
    announce(
      `${getFilterLabel(filter)} filter selected. ${visibleCount} task${
        visibleCount === 1 ? '' : 's'
      } shown.`
    );
  }

  function focusComposer() {
    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    els.titleInput.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'center',
    });
    els.titleInput.focus({ preventScroll: true });
  }

  /* ---------- Events ---------- */

  function bindEvents() {
    els.form.addEventListener('submit', handleAddTask);

    els.titleInput.addEventListener('input', () => {
      if (els.titleInput.value.trim() && els.titleInput.value.trim().length <= MAX_TITLE_LENGTH) {
        setFieldError(els.titleField, els.titleInput, els.titleError, '');
      }
    });

    els.deadlineInput.addEventListener('input', () => {
      if (
        els.deadlineInput.value &&
        !Number.isNaN(new Date(els.deadlineInput.value).getTime())
      ) {
        setFieldError(els.deadlineField, els.deadlineInput, els.deadlineError, '');
      }
    });

    for (const button of els.filterButtons) {
      button.addEventListener('click', () => setFilter(button.dataset.filter));
    }

    els.taskList.addEventListener('change', (event) => {
      const checkbox = event.target.closest('.task-checkbox');
      if (!checkbox) return;
      toggleTask(checkbox.dataset.id, checkbox.checked);
    });

    els.taskList.addEventListener('click', (event) => {
      const deleteButton = event.target.closest('.delete-btn');
      if (!deleteButton) return;
      deleteTask(deleteButton.dataset.id);
    });

    els.clearCompletedBtn.addEventListener('click', clearCompleted);
    els.emptyActionBtn.addEventListener('click', focusComposer);

    els.toastAction.addEventListener('click', () => {
      const action = state.toastAction;
      hideToast();
      if (typeof action === 'function') action();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !els.toast.hidden) hideToast();
    });
  }

  function init() {
    renderToday();
    bindEvents();
    render();
  }

  init();
})();
