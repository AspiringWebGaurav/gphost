"use client";

import React, {
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
} from "react";
import { createClient } from "@/lib/supabase/client";
import { storageEvents, StorageUpdatedPayload } from "@/lib/storage/events";
import { authFetch } from "@/lib/auth/client-fetch";
import { StorageContext, StorageContextType } from "./storage-context";

interface StorageProviderProps {
  children: React.ReactNode;
  initialProfile: {
    id?: string;
    quota_bytes: number;
    storage_used_bytes: number;
    reserved_bytes: number;
    role: "user" | "admin";
  };
  initialUserId: string;
  initialActiveFilesCount?: number;
}

export function StorageProvider({
  children,
  initialProfile,
  initialUserId,
  initialActiveFilesCount = 0,
}: StorageProviderProps) {
  const [storageUsedBytes, setStorageUsedBytes] = useState<number>(
    initialProfile.storage_used_bytes || 0
  );
  const [quotaBytes, setQuotaBytes] = useState<number>(
    initialProfile.quota_bytes ?? -1
  );
  const [reservedBytes, setReservedBytes] = useState<number>(
    initialProfile.reserved_bytes || 0
  );
  const [activeFilesCount, setActiveFilesCount] = useState<number>(
    initialActiveFilesCount
  );
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [realtimeConnected, setRealtimeConnected] = useState<boolean>(false);

  // Instantly reflect updated server component props from layout.tsx (e.g. on router.refresh())
  const [prevProfileStorage, setPrevProfileStorage] = useState({
    storage_used_bytes: initialProfile.storage_used_bytes,
    quota_bytes: initialProfile.quota_bytes,
    reserved_bytes: initialProfile.reserved_bytes,
    activeFilesCount: initialActiveFilesCount,
  });
  if (
    initialProfile.storage_used_bytes !== prevProfileStorage.storage_used_bytes ||
    initialProfile.quota_bytes !== prevProfileStorage.quota_bytes ||
    initialProfile.reserved_bytes !== prevProfileStorage.reserved_bytes ||
    initialActiveFilesCount !== prevProfileStorage.activeFilesCount
  ) {
    setPrevProfileStorage({
      storage_used_bytes: initialProfile.storage_used_bytes,
      quota_bytes: initialProfile.quota_bytes,
      reserved_bytes: initialProfile.reserved_bytes,
      activeFilesCount: initialActiveFilesCount,
    });
    if (typeof initialProfile.storage_used_bytes === "number") {
      setStorageUsedBytes(initialProfile.storage_used_bytes);
    }
    if (typeof initialProfile.quota_bytes === "number") {
      setQuotaBytes(initialProfile.quota_bytes);
    }
    if (typeof initialProfile.reserved_bytes === "number") {
      setReservedBytes(initialProfile.reserved_bytes);
    }
    setActiveFilesCount(initialActiveFilesCount);
  }

  const isAdmin = initialProfile.role === "admin";
  const isUnlimited = quotaBytes === -1 || isAdmin;

  const realtimeConnectedRef = useRef<boolean>(false);
  const realtimeChannelRef = useRef<ReturnType<ReturnType<typeof createClient>["channel"]> | null>(null);
  const isMountedRef = useRef<boolean>(true);
  const isSyncingRef = useRef<boolean>(false);
  const lastEtagRef = useRef<string>("");
  const refreshTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Authoritative physical Cloudflare R2 reconciliation (User-triggered via "Sync with R2" button)
  const syncWithR2 = useCallback(async (silent = false) => {
    if (isSyncingRef.current) return;
    isSyncingRef.current = true;
    setIsSyncing(true);

    try {
      const res = await authFetch("/api/storage/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      if (res.ok && isMountedRef.current) {
        const json = await res.json();
        if (json.success && json.data) {
          const {
            dbStorageUsedBytes,
            dbFileCount,
            r2ObjectCount,
            r2TotalBytes,
            reconciledFilesCount,
            purgedFilesCount,
            prunedFoldersCount,
            syncedAt,
          } = json.data;
          setStorageUsedBytes(dbStorageUsedBytes);
          setActiveFilesCount(dbFileCount);
          setReservedBytes(0);
          setLastSyncedAt(new Date());

          // Emit through typed event bus across all components and open tabs
          storageEvents.emit("storage:updated", {
            storageUsedBytes: dbStorageUsedBytes,
            activeFilesCount: dbFileCount,
            source: "r2_sync",
          });
          storageEvents.emit("r2:reconciled", {
            r2ObjectCount: r2ObjectCount ?? dbFileCount,
            r2TotalBytes: r2TotalBytes ?? dbStorageUsedBytes,
            dbStorageUsedBytes,
            syncedAt: syncedAt ?? new Date().toISOString(),
            changed:
              (reconciledFilesCount ?? 0) > 0 ||
              (purgedFilesCount ?? 0) > 0 ||
              (prunedFoldersCount ?? 0) > 0,
          });
        }
      }
    } catch (err) {
      if (!silent) {
        console.error("[StorageProvider] R2 sync error:", err);
      }
    } finally {
      isSyncingRef.current = false;
      if (isMountedRef.current) {
        setIsSyncing(false);
      }
    }
  }, []);

  // Smart tracking check on demand (returns 304 if unchanged)
  const refreshStorageState = useCallback(async () => {
    try {
      const headers: Record<string, string> = {};
      if (lastEtagRef.current) {
        headers["If-None-Match"] = lastEtagRef.current;
      }
      const res = await authFetch("/api/storage/signature", { headers });
      if (res.status === 304) {
        // HTTP 304: Not Modified. 0 state work needed!
        return;
      }
      if (res.ok && isMountedRef.current) {
        const etag = res.headers.get("etag");
        if (etag) lastEtagRef.current = etag;
        const data = await res.json();
        if (typeof data.storageUsedBytes === "number") {
          setStorageUsedBytes(data.storageUsedBytes);
        }
        if (typeof data.quotaBytes === "number") {
          setQuotaBytes(data.quotaBytes);
        }
        if (typeof data.reservedBytes === "number") {
          setReservedBytes(data.reservedBytes);
        }
        if (typeof data.activeFilesCount === "number") {
          setActiveFilesCount(data.activeFilesCount);
        }
        setLastSyncedAt(new Date());
      }
    } catch (err) {
      console.error("[StorageProvider] Smart check failed:", err);
    }
  }, []);

  const scheduleDebouncedRefresh = useCallback(() => {
    if (refreshTimeoutRef.current) {
      clearTimeout(refreshTimeoutRef.current);
    }
    refreshTimeoutRef.current = setTimeout(() => {
      void refreshStorageState();
    }, 150);
  }, [refreshStorageState]);

  // Instant local optimistic broadcast (0ms, no network polling)
  const broadcastStorageUpdate = useCallback(
    (patch?: {
      storageUsedBytes?: number;
      reservedBytes?: number;
      activeFilesCountDelta?: number;
    }) => {
      let newBytes = storageUsedBytes;
      if (patch?.storageUsedBytes !== undefined) {
        newBytes = patch.storageUsedBytes;
        setStorageUsedBytes(newBytes);
      }
      if (patch?.reservedBytes !== undefined) {
        setReservedBytes(patch.reservedBytes);
      }
      if (patch?.activeFilesCountDelta !== undefined) {
        setActiveFilesCount((prev) => Math.max(0, prev + patch.activeFilesCountDelta!));
      }

      // Emit across typed event bus (handles local window + BroadcastChannel automatically)
      storageEvents.emit("storage:updated", {
        storageUsedBytes: newBytes,
        reservedBytes: patch?.reservedBytes,
        source: "local_optimistic",
      });
    },
    [storageUsedBytes]
  );

  useEffect(() => {
    isMountedRef.current = true;

    // 1. Initial storage state is authoritatively supplied by layout.tsx server component.
    // Mounting does not fire redundant network calls; live updates are pushed via Supabase Realtime below.

    // 2. Subscribe to typed StorageEventBus (In-tab & Cross-tab)
    const unsubEvents = storageEvents.on("storage:updated", (payload: StorageUpdatedPayload) => {
      if (!isMountedRef.current) return;
      if (typeof payload.storageUsedBytes === "number") {
        setStorageUsedBytes(payload.storageUsedBytes);
      } else if (typeof payload.deltaBytes === "number") {
        setStorageUsedBytes((prev) => Math.max(0, prev + payload.deltaBytes!));
      }
      if (typeof payload.quotaBytes === "number") {
        setQuotaBytes(payload.quotaBytes);
      }
      if (typeof payload.reservedBytes === "number") {
        setReservedBytes(payload.reservedBytes);
      }
      if (typeof payload.activeFilesCount === "number") {
        setActiveFilesCount(payload.activeFilesCount);
      }
    });

    // 3. Subscribe to File Lifecycle events for 0ms optimistic storage reflection
    const unsubFileLifecycle = storageEvents.on("file:lifecycle", (payload) => {
      if (!isMountedRef.current) return;
      if (payload.action === "created") {
        setActiveFilesCount((c) => c + 1);
        if (payload.size) {
          setStorageUsedBytes((b) => b + payload.size);
        }
        scheduleDebouncedRefresh();
      } else if (payload.action === "deleted" || payload.action === "burned") {
        setActiveFilesCount((c) => Math.max(0, c - 1));
        if (payload.size) {
          setStorageUsedBytes((b) => Math.max(0, b - payload.size));
        }
        scheduleDebouncedRefresh();
      }
    });

    // 4. Global screen refresh listener
    const unsubScreenRefresh = storageEvents.on("screen:refresh", () => {
      if (!isMountedRef.current) return;
      scheduleDebouncedRefresh();
    });

    // 5. Smart Conditional Tracker: Re-verify signature when user returns to window (>2s throttle)
    let lastFocusSync = Date.now();
    const onFocus = () => {
      if (document.visibilityState === "visible") {
        const now = Date.now();
        if (now - lastFocusSync > 2000) {
          lastFocusSync = now;
          scheduleDebouncedRefresh();
        }
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);

    // Initial mount self-healing check (validates initial SSR state after 300ms)
    const initialSyncTimer = setTimeout(() => {
      void refreshStorageState();
    }, 300);

    // 6. Supabase Realtime WebSocket Connection (Pure push, zero polling)
    const supabase = createClient();
    const channelName = `storage-realtime-${initialUserId}`;
    const existingChannel = supabase.getChannels().find((c: { topic: string }) => c.topic === `realtime:${channelName}`);
    if (existingChannel) {
      supabase.removeChannel(existingChannel);
    }

    const channel = supabase.channel(channelName);
    realtimeChannelRef.current = channel;

    channel
      // A. Profile updates pushed live via WebSocket (storage_used_bytes, quota_bytes, reserved_bytes)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "profiles",
          filter: `id=eq.${initialUserId}`,
        },
        (payload: { new: Record<string, unknown> }) => {
          if (!isMountedRef.current) return;
          const updated = payload.new as {
            storage_used_bytes?: number;
            quota_bytes?: number;
            reserved_bytes?: number;
          };
          if (typeof updated.storage_used_bytes === "number") {
            setStorageUsedBytes(updated.storage_used_bytes);
          }
          if (typeof updated.quota_bytes === "number") {
            setQuotaBytes(updated.quota_bytes);
          }
          if (typeof updated.reserved_bytes === "number") {
            setReservedBytes(updated.reserved_bytes);
          }
        }
      )
      // B. File additions, updates, and deletions pushed live via WebSocket
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "files",
          filter: `user_id=eq.${initialUserId}`,
        },
        (payload: {
          eventType: string;
          new?: Record<string, unknown>;
          old?: Record<string, unknown>;
        }) => {
          if (!isMountedRef.current) return;
          if (payload.eventType === "INSERT" && payload.new) {
            const isRowActive = payload.new.status === "ACTIVE" || payload.new.status === "EXPIRING";
            if (isRowActive) {
              setActiveFilesCount((c) => c + 1);
              if (payload.new.byte_size) {
                setStorageUsedBytes((b) => b + Number(payload.new!.byte_size));
              }
            }
            scheduleDebouncedRefresh();
            storageEvents.emit("file:lifecycle", {
              fileId: (payload.new.id as string) || "",
              filename: (payload.new.sanitized_name || payload.new.filename) as string,
              size: Number(payload.new.byte_size || 0),
              action: "created",
              rawRecord: payload.new,
            });
          } else if (payload.eventType === "UPDATE" && payload.new) {
            const wasActive = !payload.old || payload.old.status === "ACTIVE" || payload.old.status === "EXPIRING";
            const isNowPurged = payload.new.status === "PURGED" || payload.new.status === "DELETE_PENDING";
            const isNowActive = payload.new.status === "ACTIVE" || payload.new.status === "EXPIRING";
            const wasUploading = payload.old?.status === "UPLOADING";

            if (wasActive && isNowPurged) {
              const reclaimed = Number(payload.new.byte_size || payload.old?.byte_size || 0);
              setActiveFilesCount((c) => Math.max(0, c - 1));
              if (reclaimed > 0) {
                setStorageUsedBytes((b) => Math.max(0, b - reclaimed));
              }
              storageEvents.emit("file:lifecycle", {
                fileId: (payload.new.id as string) || "",
                size: reclaimed,
                action: "deleted",
                rawRecord: payload.new,
              });
            } else if (wasUploading && isNowActive) {
              const added = Number(payload.new.byte_size || 0);
              setActiveFilesCount((c) => c + 1);
              if (added > 0) {
                setStorageUsedBytes((b) => b + added);
              }
              storageEvents.emit("file:lifecycle", {
                fileId: (payload.new.id as string) || "",
                filename: (payload.new.sanitized_name || payload.new.filename) as string,
                size: added,
                action: "created",
                rawRecord: payload.new,
              });
            }
            scheduleDebouncedRefresh();
          } else if (payload.eventType === "DELETE" && payload.old) {
            setActiveFilesCount((c) => Math.max(0, c - 1));
            if (payload.old.byte_size) {
              setStorageUsedBytes((b) => Math.max(0, b - Number(payload.old!.byte_size)));
            }
            scheduleDebouncedRefresh();
            storageEvents.emit("file:lifecycle", {
              fileId: (payload.old.id as string) || "",
              size: Number(payload.old.byte_size || 0),
              action: "deleted",
              rawRecord: payload.old,
            });
          }
        }
      )
      // C. Share link additions, updates, and deletions pushed live via WebSocket
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "share_links",
        },
        (payload: {
          eventType: string;
          new?: Record<string, unknown>;
          old?: Record<string, unknown>;
        }) => {
          if (!isMountedRef.current) return;
          const actionMap: Record<string, "created" | "updated" | "deleted"> = {
            INSERT: "created",
            UPDATE: "updated",
            DELETE: "deleted",
          };
          const action = actionMap[payload.eventType] || "updated";
          storageEvents.emit("share:lifecycle", {
            action,
            shareLink: payload.new,
            oldShareLink: payload.old,
          });
        }
      )
      .subscribe((status: string) => {
        const isConnected = status === "SUBSCRIBED";
        realtimeConnectedRef.current = isConnected;
        if (isMountedRef.current) {
          setRealtimeConnected(isConnected);
        }
      });

    return () => {
      isMountedRef.current = false;
      clearTimeout(initialSyncTimer);
      if (refreshTimeoutRef.current) clearTimeout(refreshTimeoutRef.current);
      unsubEvents();
      unsubFileLifecycle();
      unsubScreenRefresh();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      if (realtimeChannelRef.current) {
        supabase.removeChannel(realtimeChannelRef.current);
      }
    };
  }, [initialUserId, refreshStorageState, scheduleDebouncedRefresh]);

  const contextValue = useMemo<StorageContextType>(
    () => ({
      storageUsedBytes,
      quotaBytes,
      reservedBytes,
      isUnlimited,
      activeFilesCount,
      isSyncing,
      lastSyncedAt,
      realtimeConnected,
      syncWithR2,
      broadcastStorageUpdate,
      refreshStorageState,
    }),
    [
      storageUsedBytes,
      quotaBytes,
      reservedBytes,
      isUnlimited,
      activeFilesCount,
      isSyncing,
      lastSyncedAt,
      realtimeConnected,
      syncWithR2,
      broadcastStorageUpdate,
      refreshStorageState,
    ]
  );

  return (
    <StorageContext.Provider value={contextValue}>
      {children}
    </StorageContext.Provider>
  );
}
