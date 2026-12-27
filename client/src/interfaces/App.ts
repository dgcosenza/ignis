import { Model } from '.';

export interface NewAppCategory {
  name: string;
  isPublic: boolean;
}

export interface AppCategory extends Model, NewAppCategory {
  isPinned: boolean;
  orderId: number;
  apps?: App[];
}

export interface NewApp {
  name: string;
  url: string;
  icon: string;
  isPublic: boolean;
  description: string;
  statusCheckEnabled: boolean;
  statusCheckUrl: string;
  categoryId: number | null;
}

export interface AppStatusEntry {
  online: boolean;
  statusCode: number | null;
  latencyMs: number | null;
  checkedAt: string;
  reason: string | null;
}

export interface AppStatusResponse {
  enabled: boolean;
  enabledLocked?: boolean;
  intervalSec: number;
  intervalLocked?: boolean;
  checkedAt: string | null;
  statuses: Record<string, AppStatusEntry>;
}

export interface App extends Model, NewApp {
  orderId: number;
  isPinned: boolean;
  // Read-only; present only on authenticated responses.
  status?: 'online' | 'offline' | null;
  statusCheckedAt?: string | null;
}
