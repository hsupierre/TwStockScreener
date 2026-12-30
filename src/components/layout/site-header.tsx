import { ChartNoAxesColumn } from "lucide-react";
import Link from "next/link";

import { UserMenu } from "@/components/auth/user-menu";
import { siteConfig } from "@/lib/site";

import { ThemeMenu } from "./theme-menu";

const NAV = [
  { href: "/screener", label: "選股" },
  { href: "/etfs", label: "ETF" },
  { href: "/rankings", label: "排行榜" },
  { href: "/industries", label: "產業" },
] as const;

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-14 max-w-screen-2xl items-center gap-4 px-4 sm:gap-6">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <ChartNoAxesColumn className="size-5" aria-hidden />
          {/* 窄螢幕只留圖示，導覽文字才不會折行 */}
          <span className="max-sm:sr-only">{siteConfig.name}</span>
        </Link>
        <nav aria-label="主選單" className="flex items-center gap-4 text-sm whitespace-nowrap">
          {NAV.map((item) => (
            <Link key={item.href} href={item.href} className="text-muted-foreground hover:text-foreground">
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ThemeMenu />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}
