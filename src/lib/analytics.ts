/**
 * 流量統計（Vercel Web Analytics）的開關。
 *
 * 選擇存在 localStorage，只影響目前的瀏覽器；關閉後，瀏覽紀錄在送出前就會被丟棄。
 * 自動測試不用另外處理：Vercel 的程式本來就不統計 navigator.webdriver 的瀏覽器。
 */

export const ANALYTICS_STORAGE_KEY = "analytics";
const OFF = "off";
const CHANGE_EVENT = "analyticschange";

// 瀏覽器不允許存取 localStorage 時，至少在離開網站前有效
let offInMemory = false;

export function isAnalyticsOff(): boolean {
  try {
    return localStorage.getItem(ANALYTICS_STORAGE_KEY) === OFF;
  } catch {
    return offInMemory;
  }
}

export function saveAnalyticsOff(off: boolean): void {
  offInMemory = off;
  try {
    if (off) localStorage.setItem(ANALYTICS_STORAGE_KEY, OFF);
    else localStorage.removeItem(ANALYTICS_STORAGE_KEY);
  } catch {
    // 見 offInMemory
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** 給 useSyncExternalStore：本頁與其他分頁的變更都會通知。 */
export function subscribeAnalytics(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** 每次送出前都會呼叫，所以切換後立即生效；回傳 null 代表不送出。 */
export function filterAnalytics<T>(event: T): T | null {
  return isAnalyticsOff() ? null : event;
}
