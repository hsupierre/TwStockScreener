"use client";

import { ExternalLink, FlaskConical } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export interface BetaLinks {
  /** Google 網路論壇（Play Console 封閉測試的測試人員名單） */
  groupUrl: string;
  /** Play 封閉測試的加入網址 */
  testingUrl: string;
}

/**
 * Google Play 封閉測試的加入步驟。測試人員名單用 Google 網路論壇：
 * 訪客自己加入群組就成為測試人員，網站不經手 Email。
 */
export function BetaDialog({ app, links }: { app: string; links: BetaLinks }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm">
          <FlaskConical aria-hidden />
          加入封測
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>加入「{app}」封閉測試</DialogTitle>
          <DialogDescription>
            目前在 Google Play 封閉測試中，照下面三個步驟就能免費下載 Android 測試版。
          </DialogDescription>
        </DialogHeader>
        <ol className="flex flex-col gap-4">
          <Step n={1} title="加入測試人員群組">
            <p>
              請使用<strong className="text-foreground">手機 Play 商店登入的同一個 Google 帳號</strong>
              ，在群組頁面按「加入群組」。
            </p>
            <ExternalButton href={links.groupUrl}>開啟群組</ExternalButton>
          </Step>
          <Step n={2} title="成為測試人員">
            <p>開啟測試頁面，按「成為測試人員」。</p>
            <ExternalButton href={links.testingUrl}>開啟測試頁面</ExternalButton>
          </Step>
          <Step n={3} title="下載測試版">
            <p>
              在測試頁面點「在 Google Play 下載」，或到 Play 商店搜尋「{app}」。加入後可能要等幾分鐘才看得到。
            </p>
          </Step>
        </ol>
        <p className="text-xs text-muted-foreground">
          群組只用來當作測試名單，不會寄信給你，其他成員也看不到你的 Email；隨時可以退出群組。
        </p>
      </DialogContent>
    </Dialog>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground"
        aria-hidden
      >
        {n}
      </span>
      <div className="flex flex-col items-start gap-2 text-sm text-muted-foreground">
        <p className="font-medium text-foreground">
          <span className="sr-only">第 {n} 步：</span>
          {title}
        </p>
        {children}
      </div>
    </li>
  );
}

function ExternalButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Button asChild variant="outline" size="sm">
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
        <ExternalLink aria-hidden />
        <span className="sr-only">（另開新視窗）</span>
      </a>
    </Button>
  );
}
