import { useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';

interface BrowserInstallEvent extends Event {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const reminderKey = 'erpx.desktopInstall.remindAt';
const reminderDelay = 7 * 24 * 60 * 60 * 1000;
const listeners = new Set<() => void>();
let installEvent: BrowserInstallEvent | null = null;

function updateInstallEvent(event: BrowserInstallEvent | null) {
  installEvent = event;
  listeners.forEach((listener) => listener());
}

function isDesktopBrowser() {
  const { userAgent, maxTouchPoints } = navigator;
  return !/Android|iPhone|iPad|iPod/i.test(userAgent) &&
    !(/Macintosh/i.test(userAgent) && maxTouchPoints > 1);
}

// Capture the browser event as the application loads, before the user signs in.
window.addEventListener('beforeinstallprompt', (event) => {
  if (!isDesktopBrowser() || window.matchMedia('(display-mode: standalone)').matches) return;
  event.preventDefault();
  updateInstallEvent(event as BrowserInstallEvent);
});
window.addEventListener('appinstalled', () => updateInstallEvent(null));

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function reminderIsPending() {
  try {
    return Number(localStorage.getItem(reminderKey)) > Date.now();
  } catch {
    return false;
  }
}

export default function DesktopInstallPrompt() {
  const { i18n } = useTranslation();
  const arabic = (i18n.resolvedLanguage ?? i18n.language).startsWith('ar');
  const event = useSyncExternalStore(subscribe, () => installEvent);
  const [dismissed, setDismissed] = useState(reminderIsPending);

  function remindLater() {
    setDismissed(true);
    try {
      localStorage.setItem(reminderKey, String(Date.now() + reminderDelay));
    } catch {
      // The reminder is still dismissed for this visit.
    }
  }

  async function install() {
    if (!event || event !== installEvent) return;
    updateInstallEvent(null);
    try {
      await event.prompt();
      if ((await event.userChoice).outcome === 'dismissed') remindLater();
    } catch {
      remindLater();
    }
  }

  if (!event || dismissed) return null;

  return (
    <aside className="erpx-desktop-install" aria-label={arabic ? 'تثبيت ERPX-AI' : 'Install ERPX-AI'} dir={arabic ? 'rtl' : 'ltr'}>
      <div className="erpx-desktop-install-summary">
        <img src="/icons/erpx-192.png" width="48" height="48" alt="" />
        <div>
          <strong>{arabic ? 'ثبّت ERPX-AI على جهازك' : 'Install ERPX-AI on your desktop'}</strong>
          <p>{arabic ? 'افتح النظام مباشرةً من أيقونة التطبيق.' : 'Open ERPX-AI directly from its app icon.'}</p>
        </div>
      </div>
      <div className="erpx-desktop-install-actions">
        <button type="button" className="ws-btn ws-btn-primary" onClick={() => void install()}>
          {arabic ? 'تثبيت النظام' : 'Install app'}
        </button>
        <button type="button" className="ws-btn" onClick={remindLater}>
          {arabic ? 'ذكّرني لاحقًا' : 'Remind me later'}
        </button>
      </div>
    </aside>
  );
}
