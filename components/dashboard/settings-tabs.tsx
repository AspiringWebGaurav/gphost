"use client";

import { useState, type ReactNode } from "react";
import { Settings, Wrench } from "lucide-react";

interface SettingsTabsProps {
  isOwner: boolean;
  initialTab?: "account" | "owner";
  accountContent: ReactNode;
  ownerContent: ReactNode;
}

export function SettingsTabs({
  isOwner,
  initialTab = "account",
  accountContent,
  ownerContent,
}: SettingsTabsProps) {
  const [activeTab, setActiveTab] = useState<"account" | "owner">(
    isOwner && initialTab === "owner" ? "owner" : "account"
  );

  const handleSelectTab = (tab: "account" | "owner") => {
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (tab === "owner") {
        url.searchParams.set("tab", "owner");
      } else {
        url.searchParams.delete("tab");
      }
      window.history.replaceState({}, "", url.pathname + url.search);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2.5 border-b border-border/60">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border shadow-2xs ${
              activeTab === "owner"
                ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                : "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
            }`}
          >
            {activeTab === "owner" ? <Wrench className="w-4 h-4" /> : <Settings className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-foreground truncate">
              {activeTab === "owner" ? "Owner Maintenance & Storage" : "Account & Developer Settings"}
            </h1>
            <p className="text-xs text-muted-foreground truncate">
              {activeTab === "owner"
                ? "Purge outdated OTA binaries or manage your Cloudflare R2 bucket."
                : "Manage your profile identity, GDPR data transparency, and developer API keys."}
            </p>
          </div>
        </div>

        {isOwner && (
          <div
            role="tablist"
            aria-label="Settings sections"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-muted/60 border border-border/70 shrink-0 self-start sm:self-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "account"}
              onClick={() => handleSelectTab("account")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                activeTab === "account"
                  ? "bg-background text-foreground shadow-xs border border-border/60"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              Account
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "owner"}
              onClick={() => handleSelectTab("owner")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                activeTab === "owner"
                  ? "bg-background text-amber-600 dark:text-amber-400 shadow-xs border border-amber-500/30"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Wrench className="w-3.5 h-3.5" />
              Owner Maintenance
            </button>
          </div>
        )}
      </div>

      {isOwner && activeTab === "owner" ? (
        <div className="space-y-4 sm:space-y-5">{ownerContent}</div>
      ) : (
        <div className="space-y-4 sm:space-y-5">{accountContent}</div>
      )}
    </div>
  );
}
