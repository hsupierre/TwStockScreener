import type { ReactNode } from "react";

/** 標籤＋輸入欄位＋說明。 */
export function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

/** 輸入框的文字轉數字：允許千分位逗號，空白或格式不符時為 NaN。 */
export function parseNumber(text: string): number {
  const clean = text.replaceAll(",", "").trim();
  return clean === "" ? NaN : Number(clean);
}
