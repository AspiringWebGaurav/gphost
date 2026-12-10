"use client";

import { useState, type ReactNode } from "react";
import { Key, Link as LinkIcon, Settings, ShieldCheck, User, Wrench } from "lucide-react";

export type SettingsTabId = "profile" | "api-keys" | "xurl" | "privacy" | "owner";

interface SettingsTabsProps {
  isOwner: boolean;
  initialTab?: SettingsTabId;
  profileContent: ReactNode;
  apiKeysContent: ReactNode;
  xurlContent: ReactNode;
  privacyContent: ReactNode;
  ownerContent?: ReactNode;
}

export function SettingsTabs({
  isOwner,
  initialTab = "profile",
  profileContent,
  apiKeysContent,
  xurlContent,
  privacyContent,
  ownerContent,
}: SettingsTabsProps) {
  const normalizedInitial: SettingsTabId =
    initialTab === "owner" && !isOwner ? "profile" : initialTab;

  const [activeTab, setActiveTab] = useState<SettingsTabId>(normalizedInitial);
  const [prevInitialTab, setPrevInitialTab] = useState<SettingsTabId>(normalizedInitial);

  if (normalizedInitial !== prevInitialTab) {
    setPrevInitialTab(normalizedInitial);
    setActiveTab(normalizedInitial);
  }

  const handleSelectTab = (tab: SettingsTabId) => {
    if (tab === "owner" && !isOwner) return;
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (tab === "profile") {
        url.searchParams.delete("tab");
      } else {
        url.searchParams.set("tab", tab);
      }
      window.history.replaceState({}, "", url.pathname + url.search);
    }
  };

  const tabs: Array<{
    id: SettingsTabId;
    label: string;
    icon: typeof User;
    ownerOnly?: boolean;
  }> = [
    { id: "profile", label: "Profile", icon: User },
    { id: "api-keys", label: "API Keys & CLI", icon: Key },
    { id: "xurl", label: "XURL", icon: LinkIcon },
    { id: "privacy", label: "Privacy & Data", icon: ShieldCheck },
    ...(isOwner ? [{ id: "owner" as const, label: "Owner Maintenance", icon: Wrench, ownerOnly: true }] : []),
  ];

  return (
    <div className="space-y-4 max-w-5xl mx-auto">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-2.5 border-b border-border/60">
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
                : "Manage your profile identity, developer API keys, XURL integration, and GDPR data controls."}
            </p>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Settings sections"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-muted/60 border border-border/70 shrink-0 self-start lg:self-auto overflow-x-auto max-w-full"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleSelectTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                  isSelected
                    ? tab.ownerOnly
                      ? "bg-background text-amber-600 dark:text-amber-400 shadow-xs border border-amber-500/30"
                      : "bg-background text-foreground shadow-xs border border-border/60"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Conditional rendering so inactive tabs unmount and avoid unnecessary fetches */}
      {activeTab === "profile" && <div>{profileContent}</div>}
      {activeTab === "api-keys" && <div>{apiKeysContent}</div>}
      {activeTab === "xurl" && <div>{xurlContent}</div>}
      {activeTab === "privacy" && <div>{privacyContent}</div>}
      {isOwner && activeTab === "owner" && <div>{ownerContent}</div>}
    </div>
  );
}
