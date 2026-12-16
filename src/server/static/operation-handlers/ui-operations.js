/**
 * UI operation handlers for form0-cli
 * Handles UI-related operations like ALERT
 */

import { createAlertDialogContent } from '../dom-utils.js';
import { findQuestionDock } from '../building-plan-question-dock.js';

// Shared alert dialog background overlay
let alertDialogOverlay = null;

// Alert queue to handle multiple alerts
let alertQueue = [];
let isShowingAlert = false;

/**
 * Create or get the shared alert dialog overlay
 */
function getAlertDialogOverlay() {
  if (!alertDialogOverlay) {
    alertDialogOverlay = document.createElement('div');
    alertDialogOverlay.className = 'alert-dialog-overlay';
    alertDialogOverlay.style.display = 'none';
    document.body.appendChild(alertDialogOverlay);
  }
  return alertDialogOverlay;
}

// A plan question docked on a canvas (G34): the card's distance from the canvas's edges, its
// widest, and how long the veil stays for a question that follows at once.
const DOCK_GAP = 12;
const DOCK_MAX_WIDTH = 640;
const VEIL_LINGER_MS = 220;
let planVeil = null;
let planVeilTimer = null;

/** The veil's shape: the viewport with the drawing area cut out, where the pointer passes. */
function veilClip({ left, top, right, bottom }) {
  return `polygon(0 0, 0 100%, ${left}px 100%, ${left}px ${top}px, ${right}px ${top}px, ${right}px ${bottom}px, ${left}px ${bottom}px, ${left}px 100%, 100% 100%, 100% 0)`;
}

/**
 * A plan question docked at the bottom of the canvas showing its floor (G34, 2026-12-15), in
 * place of the centred dialog: the canvas shows what it names and only pans and zooms; a light
 * veil over the rest of the page waits for the answer.
 */
function showDockedQuestion(item, dock) {
  const element = dock.element();
  const previousFocus = document.activeElement;
  clearTimeout(planVeilTimer);
  if (!planVeil) {
    planVeil = document.createElement('div');
    planVeil.className = 'plan-question-veil';
    planVeil.setAttribute('aria-hidden', 'true');
    document.body.appendChild(planVeil);
  }
  const veil = planVeil;
  const card = document.createElement('div');
  card.className = 'plan-question-card';
  card.setAttribute('role', 'alertdialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-labelledby', 'plan-question-title');
  card.setAttribute('aria-describedby', 'plan-question-message');
  const text = document.createElement('div');
  text.className = 'plan-question-text';
  const title = document.createElement('div');
  title.className = 'alert-dialog-header';
  title.id = 'plan-question-title';
  title.textContent = item.title || '';
  const message = document.createElement('div');
  message.className = 'alert-dialog-text';
  message.id = 'plan-question-message';
  message.textContent = item.message || '';
  text.append(title, message);
  const actions = document.createElement('div');
  actions.className = 'plan-question-buttons';
  card.append(text, actions);
  document.body.appendChild(card);

  const place = () => {
    const box = element.getBoundingClientRect();
    veil.style.clipPath = veilClip(box);
    const width = Math.min(box.width - DOCK_GAP * 2, DOCK_MAX_WIDTH);
    card.style.left = `${box.left + (box.width - width) / 2}px`;
    card.style.width = `${width}px`;
    card.style.bottom = `${window.innerHeight - box.bottom + DOCK_GAP}px`;
  };
  let closed = false;
  const close = (response = { cancelled: true }) => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', keydown, true);
    window.removeEventListener('resize', relayout);
    window.removeEventListener('scroll', relayout, true);
    card.remove();
    dock.close();
    planVeilTimer = setTimeout(() => {
      planVeil?.remove();
      planVeil = null;
    }, VEIL_LINGER_MS);
    item.resolve?.(response);
    previousFocus?.focus?.();
    showNextAlert();
  };
  const buttons = (item.buttons || [{ id: 'OK', label: 'OK' }]).map((definition, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className =
      index === 0 ? 'alert-dialog-ok-btn' : 'alert-dialog-ok-btn plan-question-secondary';
    button.textContent = definition.label;
    button.addEventListener('click', () => close({ value: definition.id, input: '' }));
    actions.appendChild(button);
    return button;
  });
  const keydown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
    if (event.key === 'Tab') {
      const index = buttons.indexOf(document.activeElement);
      const next = (index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
      event.preventDefault();
      buttons[next].focus();
    }
  };
  const relayout = () => {
    place();
    dock.frame(card.offsetHeight + DOCK_GAP);
  };
  place();
  dock.open(item.focus);
  dock.frame(card.offsetHeight + DOCK_GAP);
  window.addEventListener('resize', relayout);
  window.addEventListener('scroll', relayout, true);
  document.addEventListener('keydown', keydown, true);
  buttons[0].focus();
}

/**
 * Show the next alert in the queue
 */
function showNextAlert() {
  if (!alertQueue.length) {
    isShowingAlert = false;
    return;
  }
  isShowingAlert = true;
  const item = alertQueue.shift();
  // A plan question about a floor a canvas shows docks on it (G34).
  const dock = item.focus ? findQuestionDock(item.focus, item.askedFrom ?? null) : null;
  if (dock) return showDockedQuestion(item, dock);
  const overlay = getAlertDialogOverlay();
  const previousFocus = document.activeElement;
  overlay.innerHTML = '';
  const content = createAlertDialogContent(item.title, item.message);
  overlay.appendChild(content);
  overlay.style.display = 'flex';
  content.setAttribute('role', 'alertdialog');
  content.setAttribute('aria-modal', 'true');
  const originalButton = content.querySelector('.alert-dialog-ok-btn');
  const footer = originalButton.parentElement;
  const closeButton = content.querySelector('.alert-dialog-close');
  originalButton.remove();
  let input;
  if (item.input) {
    input = document.createElement('input');
    input.type = 'text';
    input.placeholder = item.placeholder || '';
    input.setAttribute('aria-label', item.placeholder || 'Response');
    content.insertBefore(input, footer);
  }
  let closed = false;
  const close = (response = { cancelled: true }) => {
    if (closed) return;
    closed = true;
    overlay.removeEventListener('click', outside);
    document.removeEventListener('keydown', keydown, true);
    overlay.style.display = 'none';
    overlay.innerHTML = '';
    item.resolve?.(response);
    previousFocus?.focus?.();
    showNextAlert();
  };
  const buttons = (item.buttons || [{ id: 'OK', label: 'OK' }]).map((definition) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'alert-dialog-ok-btn';
    button.textContent = definition.label;
    button.addEventListener('click', () =>
      close({ value: definition.id, input: input?.value || '' })
    );
    footer.appendChild(button);
    return button;
  });
  const outside = (event) => {
    if (event.target === overlay) close();
  };
  const keydown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
    if (event.key === 'Tab') {
      const targets = [closeButton, ...(input ? [input] : []), ...buttons];
      const index = targets.indexOf(document.activeElement);
      const next = (index + (event.shiftKey ? -1 : 1) + targets.length) % targets.length;
      event.preventDefault();
      targets[next].focus();
    }
  };
  closeButton.addEventListener('click', () => close());
  overlay.addEventListener('click', outside);
  document.addEventListener('keydown', keydown, true);
  (input || buttons[0]).focus();
}

/**
 * Handler for ALERT operation
 * Displays an alert dialog with title and message
 * @param {Object} params - Operation parameters
 * @param {string} params.title - The title to display
 * @param {string} params.message - The message to display
 * @param {FormStateManager} formStateManager - Form state manager instance
 */
function handleAlert(params, formStateManager) {
  const { title, message } = params;

  console.log(`[ALERT] ${title}: ${message}`);

  // Add to queue
  alertQueue.push({ title, message });

  // Show alert if none is currently showing
  if (!isShowingAlert) {
    showNextAlert();
  }
}

/**
 * Export UI operation handlers
 */
export const uiOperationHandlers = {
  ALERT: handleAlert,
  MESSAGEBOX: (params) =>
    new Promise((resolve) => {
      alertQueue.push({ ...params, resolve });
      if (!isShowingAlert) showNextAlert();
    }),
  // Future handlers will be added here:
  // CONFIRM: handleConfirm,
  // NOTIFY: handleNotify,
  // etc.
};
