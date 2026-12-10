import type { Role, StaffUser } from '../types';

export class ApiError extends Error {
  status: number;
  code?: string;
  lockedUntilMs?: number | null;
  details?: unknown;
  notPosted?: boolean;

  constructor(
    message: string,
    status: number,
    code?: string,
    lockedUntilMs?: number | null,
    details?: unknown,
    notPosted?: boolean,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.lockedUntilMs = lockedUntilMs;
    this.details = details;
    this.notPosted = notPosted;
  }
}

async function request<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
    operationId?: string;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.operationId) {
    headers['X-Operation-Id'] = options.operationId;
  }

  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError('Could not reach the shop server. Check connection and retry.', 0, 'network_error');
  }

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }
  }

  if (!res.ok) {
    const msg =
      typeof parsed.error === 'string'
        ? parsed.error
        : typeof parsed.detail === 'string'
          ? parsed.detail
          : `Request failed (${res.status})`;
    const code = typeof parsed.code === 'string' ? parsed.code : undefined;
    const lockedUntilMs =
      typeof parsed.lockedUntilMs === 'number' ? parsed.lockedUntilMs : null;
    const notPosted = parsed.not_posted === true;
    throw new ApiError(msg, res.status, code, lockedUntilMs, parsed, notPosted);
  }

  return parsed as T;
}

export interface BusinessSummary {
  businessId: string;
  nameEn: string;
  nameTa: string;
  dbRelPath: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthStatusResponse {
  initialized: boolean;
  trialMode: boolean;
  tutorialActive?: boolean;
  shopNameEn: string;
  shopNameTa: string;
  deviceId?: string;
  activeBusinessId?: string | null;
  activeBusiness?: BusinessSummary | null;
  businesses?: BusinessSummary[];
  staff: StaffUser[];
}

export interface AuthSessionResponse {
  access_token: string;
  user: {
    id: string;
    name: string;
    name_ta?: string;
    role: Role;
    onboarding_completed?: boolean;
  };
  business?: BusinessSummary | null;
  activeBusinessId?: string | null;
  businesses?: BusinessSummary[];
  trialMode?: boolean;
  tutorialActive?: boolean;
}

export const api = {
  get<T>(path: string, token?: string | null): Promise<T> {
    return request<T>(path, { method: 'GET', token });
  },

  post<T>(path: string, body: unknown, token?: string | null, operationId?: string): Promise<T> {
    return request<T>(path, { method: 'POST', body, token, operationId });
  },

  put<T>(path: string, body: unknown, token?: string | null): Promise<T> {
    return request<T>(path, { method: 'PUT', body, token });
  },

  changeOwnPin(currentPin: string, newPin: string, token: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>('/auth/change-own-pin', {
      method: 'POST',
      body: { currentPin, newPin },
      token,
    });
  },

  getStatus(): Promise<AuthStatusResponse> {
    return request<AuthStatusResponse>('/auth/status');
  },

  bootstrapOwner(payload: {
    ownerName: string;
    ownerNameTa?: string;
    pin: string;
    shopNameEn: string;
    shopNameTa?: string;
    addressEn?: string;
    addressTa?: string;
    phone?: string;
    taxId?: string;
  }): Promise<AuthSessionResponse> {
    return request<AuthSessionResponse>('/auth/bootstrap-owner', {
      method: 'POST',
      body: payload,
    });
  },

  bootstrapTrial(): Promise<{ staff: Array<{ name: string; role: Role; pin: string }> }> {
    return request<{ staff: Array<{ name: string; role: Role; pin: string }> }>('/auth/bootstrap-trial', {
      method: 'POST',
      body: {},
    });
  },

  resetTrial(): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>('/auth/reset-trial', {
      method: 'POST',
      body: {},
    });
  },

  signIn(pin: string, roleOrStaffId: string, staffId?: string): Promise<AuthSessionResponse> {
    return request<AuthSessionResponse>('/auth/login', {
      method: 'POST',
      body: {
        pin,
        staffId: staffId || undefined,
        role: staffId ? undefined : roleOrStaffId,
      },
    });
  },

  verifyPin(pin: string, token: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>('/auth/verify-pin', {
      method: 'POST',
      body: { pin },
      token,
    });
  },

  signOut(token: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>('/auth/logout', {
      method: 'POST',
      body: {},
      token,
    });
  },

  completeOnboarding(token: string): Promise<{ ok: boolean; onboarding_completed: boolean }> {
    return request<{ ok: boolean; onboarding_completed: boolean }>('/auth/onboarding/complete', {
      method: 'POST',
      body: {},
      token,
    });
  },

  getTutorialStatus(token: string): Promise<{
    active: boolean;
    recordCount: number;
    summary?: { products: number; batches: number; customers: number; invoices: number; payments: number };
  }> {
    return request<{
      active: boolean;
      recordCount: number;
      summary?: { products: number; batches: number; customers: number; invoices: number; payments: number };
    }>('/tutorial/status', {
      method: 'GET',
      token,
    });
  },

  startTutorial(token: string): Promise<{ ok: boolean; active: boolean; seeded: boolean; recordCount: number }> {
    return request<{ ok: boolean; active: boolean; seeded: boolean; recordCount: number }>('/tutorial/start', {
      method: 'POST',
      body: {},
      token,
    });
  },

  cleanupTutorial(token: string): Promise<{ ok: boolean; removedCount: number }> {
    return request<{ ok: boolean; removedCount: number }>('/tutorial/cleanup', {
      method: 'POST',
      body: {},
      token,
    });
  },

  getBusinesses(): Promise<{
    deviceId: string;
    activeBusinessId: string | null;
    activeBusiness: BusinessSummary | null;
    businesses: BusinessSummary[];
  }> {
    return request('/businesses', { method: 'GET' });
  },

  createBusiness(payload: {
    nameEn: string;
    nameTa?: string;
    addressEn?: string;
    addressTa?: string;
    phone?: string;
    taxId?: string;
    ownerName: string;
    ownerNameTa?: string;
    pin: string;
  }): Promise<AuthSessionResponse> {
    return request<AuthSessionResponse>('/businesses/create', {
      method: 'POST',
      body: payload,
    });
  },

  switchBusiness(businessId: string): Promise<{
    ok: boolean;
    activeBusinessId: string;
    activeBusiness: BusinessSummary;
    businesses: BusinessSummary[];
  }> {
    return request('/businesses/switch', {
      method: 'POST',
      body: { businessId },
    });
  },

  getLocalSyncStatus(token: string): Promise<{
    businessId: string | null;
    deviceId: string;
    syncStatus: string;
    cloudAvailable: false;
    lastPulledCursor: string;
    lastSuccessfulSyncAt: string | null;
    pendingCount: number;
    processingCount: number;
    failedCount: number;
    conflictCount: number;
    totalOutboxCount: number;
  }> {
    return request('/sync/local-status', { method: 'GET', token });
  },
};
