"use client";

import { NotebookPen } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { loginHref } from "@/lib/auth/redirect";
import { useAuth } from "@/lib/auth/session";

// 點擊時才下載表單，個股頁的 JavaScript 不會變大
const TransactionDialog = dynamic(() => import("./transaction-dialog").then((m) => m.TransactionDialog), {
  ssr: false,
});

/** 個股頁的「記錄交易」；未登入時導向登入頁。 */
export function TradeButton({ code, name }: { code: string; name: string }) {
  const auth = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={auth.status === "loading"}
        onClick={() => {
          if (auth.status === "signedIn") setOpen(true);
          else router.push(loginHref(window.location.pathname + window.location.search) as Route);
        }}
      >
        <NotebookPen aria-hidden />
        記錄交易
      </Button>
      {open && <TransactionDialog security={{ code, name, kind: "stock" }} onClose={() => setOpen(false)} />}
    </>
  );
}
