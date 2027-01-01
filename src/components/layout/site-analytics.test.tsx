import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ANALYTICS_STORAGE_KEY, filterAnalytics, saveAnalyticsOff } from "@/lib/analytics";

import { AnalyticsOptOut } from "./site-analytics";

const event = { type: "pageview", url: "https://example.com/" };
const checkbox = () => screen.getByRole("checkbox", { name: /不要統計這個瀏覽器/ });

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("排除自己的瀏覽", () => {
  it("預設會統計；勾選後立即不送出，取消後恢復", async () => {
    const user = userEvent.setup();
    render(<AnalyticsOptOut />);
    expect(checkbox()).not.toBeChecked();
    expect(filterAnalytics(event)).toBe(event);

    await user.click(checkbox());
    expect(checkbox()).toBeChecked();
    expect(filterAnalytics(event)).toBeNull();

    await user.click(checkbox());
    expect(checkbox()).not.toBeChecked();
    expect(filterAnalytics(event)).toBe(event);
    expect(localStorage.getItem(ANALYTICS_STORAGE_KEY)).toBeNull();
  });

  it("其他分頁的變更會同步", () => {
    render(<AnalyticsOptOut />);
    act(() => {
      localStorage.setItem(ANALYTICS_STORAGE_KEY, "off");
      window.dispatchEvent(new StorageEvent("storage", { key: ANALYTICS_STORAGE_KEY }));
    });
    expect(checkbox()).toBeChecked();
  });

  it("不能使用 localStorage 時不會出錯，離開網站前仍有效", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    saveAnalyticsOff(true);
    expect(filterAnalytics(event)).toBeNull();
    saveAnalyticsOff(false);
    expect(filterAnalytics(event)).toBe(event);
  });
});
