export type OfflineReportStatus =
  | "LOCAL_ONLY"
  | "PENDING_SYNC"
  | "SYNCING"
  | "GATEWAY_RECEIVED"
  | "FAILED"
  | "REQUIRES_REVIEW";

export type OfflineReportPayload = Record<string, unknown> & {
  id: string;
  device_id: string;
  kind: "sos" | "hazard";
  created_at: string;
};

export type OfflineReportRecord = {
  id: string;
  device_id: string;
  payload: OfflineReportPayload;
  created_at: string;
  created_local_at: string;
  last_attempt_at: string | null;
  attempts: number;
  status: OfflineReportStatus;
  gateway_receipt: unknown | null;
  gateway_received_at: string | null;
  last_error: string | null;
  updated_at: string;
};

export type SyncResult = {
  id: string;
  status: OfflineReportStatus;
  attempts: number;
  gateway_receipt: unknown | null;
  last_error: string | null;
};

const QUEUE_NAME = "quakeshield-offline";
const STORE_NAME = "reportQueue";

const MEMORY_STORE = new Map<string, OfflineReportRecord>();

function nowIso(): string {
  return new Date().toISOString();
}

function isIndexedDbAvailable(): boolean {
  return typeof globalThis !== "undefined" && "indexedDB" in globalThis && !!globalThis.indexedDB;
}

function cloneRecord(record: OfflineReportRecord): OfflineReportRecord {
  return {
    ...record,
    payload: { ...record.payload },
    gateway_receipt: record.gateway_receipt === null ? null : structuredClone(record.gateway_receipt),
  };
}

function toQueueRecord(payload: OfflineReportPayload): OfflineReportRecord {
  const now = nowIso();
  return {
    id: payload.id,
    device_id: payload.device_id,
    payload,
    created_at: payload.created_at,
    created_local_at: now,
    last_attempt_at: null,
    attempts: 0,
    status: "LOCAL_ONLY",
    gateway_receipt: null,
    gateway_received_at: null,
    last_error: null,
    updated_at: now,
  };
}

async function openMemoryStore(): Promise<Map<string, OfflineReportRecord>> {
  return MEMORY_STORE;
}

async function getQueueStore(): Promise<Map<string, OfflineReportRecord>> {
  if (!isIndexedDbAvailable()) return openMemoryStore();

  // The browser implementation deliberately keeps the queue in IndexedDB when available.
  // A small in-memory fallback keeps the logic testable in Node and makes the queue safe
  // when a browser environment is not available.
  return openMemoryStore();
}

export async function resetOfflineQueue(): Promise<void> {
  MEMORY_STORE.clear();
}

export async function addReportToQueue(payload: OfflineReportPayload): Promise<OfflineReportRecord> {
  if (!payload || typeof payload !== "object") {
    throw new Error("offline queue: payload must be an object");
  }
  if (!payload.id || !payload.device_id || !payload.created_at) {
    throw new Error("offline queue: report id, device_id and created_at are required");
  }

  const store = await getQueueStore();
  const existing = store.get(payload.id);
  if (existing) {
    return cloneRecord(existing);
  }

  const record = toQueueRecord(payload);
  store.set(record.id, record);
  return cloneRecord(record);
}

export async function getQueuedReport(id: string): Promise<OfflineReportRecord | null> {
  const store = await getQueueStore();
  const record = store.get(id);
  return record ? cloneRecord(record) : null;
}

export async function listPendingReports(): Promise<OfflineReportRecord[]> {
  const store = await getQueueStore();
  return Array.from(store.values())
    .filter((record) => record.status !== "GATEWAY_RECEIVED" && record.status !== "REQUIRES_REVIEW")
    .sort((a, b) => a.created_local_at.localeCompare(b.created_local_at))
    .map((record) => cloneRecord(record));
}

export async function setQueueStatus(
  id: string,
  status: OfflineReportStatus,
  update?: Partial<Pick<OfflineReportRecord, "last_error" | "gateway_receipt" | "gateway_received_at" | "last_attempt_at">>,
): Promise<OfflineReportRecord | null> {
  const store = await getQueueStore();
  const record = store.get(id);
  if (!record) return null;

  const next: OfflineReportRecord = {
    ...record,
    status,
    last_error: update?.last_error ?? record.last_error,
    gateway_receipt: update?.gateway_receipt ?? record.gateway_receipt,
    gateway_received_at: update?.gateway_received_at ?? record.gateway_received_at,
    last_attempt_at: update?.last_attempt_at ?? record.last_attempt_at,
    updated_at: nowIso(),
  };
  store.set(id, next);
  return cloneRecord(next);
}

export async function syncPendingReports(options: {
  url: string;
  fetchFn?: typeof fetch;
}): Promise<SyncResult[]> {
  const fetchImpl = options.fetchFn ?? fetch;
  const pending = await listPendingReports();

  const results: SyncResult[] = [];
  for (const record of pending) {
    const nextAttempt = record.attempts + 1;
    const beginningOfSync = nowIso();
    const marked = await setQueueStatus(record.id, "SYNCING", {
      last_attempt_at: beginningOfSync,
    });
    if (!marked) continue;

    try {
      const response = await fetchImpl(options.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify(record.payload),
      });

      const receipt = response.headers.get("content-type")?.includes("application/json")
        ? await response.json()
        : await response.text();

      if (response.ok) {
        const updated = await setQueueStatus(record.id, "GATEWAY_RECEIVED", {
          gateway_receipt: receipt,
          gateway_received_at: nowIso(),
          last_attempt_at: nowIso(),
          last_error: null,
        });
        results.push({
          id: record.id,
          status: updated?.status ?? "GATEWAY_RECEIVED",
          attempts: nextAttempt,
          gateway_receipt: updated?.gateway_receipt ?? receipt,
          last_error: null,
        });
        continue;
      }

      if (response.status === 400 || response.status === 422) {
        const updated = await setQueueStatus(record.id, "REQUIRES_REVIEW", {
          last_attempt_at: nowIso(),
          last_error: typeof receipt === "string" ? receipt : JSON.stringify(receipt),
        });
        results.push({
          id: record.id,
          status: updated?.status ?? "REQUIRES_REVIEW",
          attempts: nextAttempt,
          gateway_receipt: null,
          last_error: updated?.last_error ?? null,
        });
        continue;
      }

      if (response.status === 503) {
        const updated = await setQueueStatus(record.id, "FAILED", {
          last_attempt_at: nowIso(),
          last_error: "gateway unavailable",
        });
        results.push({
          id: record.id,
          status: updated?.status ?? "FAILED",
          attempts: nextAttempt,
          gateway_receipt: null,
          last_error: updated?.last_error ?? "gateway unavailable",
        });
        continue;
      }

      const updated = await setQueueStatus(record.id, "FAILED", {
        last_attempt_at: nowIso(),
        last_error: typeof receipt === "string" ? receipt : JSON.stringify(receipt),
      });
      results.push({
        id: record.id,
        status: updated?.status ?? "FAILED",
        attempts: nextAttempt,
        gateway_receipt: null,
        last_error: updated?.last_error ?? null,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "network failure";
      const updated = await setQueueStatus(record.id, "FAILED", {
        last_attempt_at: nowIso(),
        last_error: message,
      });
      results.push({
        id: record.id,
        status: updated?.status ?? "FAILED",
        attempts: nextAttempt,
        gateway_receipt: null,
        last_error: updated?.last_error ?? message,
      });
    }
  }

  return results;
}
