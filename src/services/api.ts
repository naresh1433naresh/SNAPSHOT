import { Platform } from 'react-native';
import { API_BASE_URL } from '../config/api';
import { getAuthSession, saveAuthSession } from './sessionStorage';
import type {
  AuthResponse,
  CreateSpotInput,
  Spot,
  SpotStatus,
  SpotUpdateItem,
  UserPublic,
} from '../types/auth';

const REQUEST_TIMEOUT_MS = 15000;

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type TokenRefreshListener = (nextAccessToken: string) => void;
let tokenRefreshListener: TokenRefreshListener | null = null;
let refreshInFlight: Promise<string | null> | null = null;

export function setTokenRefreshListener(listener: TokenRefreshListener | null): void {
  tokenRefreshListener = listener;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('Request timed out. Check your network connection.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function tryRefreshAccessToken(baseUrl: string): Promise<string | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    try {
      const stored = await getAuthSession();
      if (!stored?.refresh_token) {
        return null;
      }
      const res = await fetchWithTimeout(`${baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: stored.refresh_token }),
      });
      if (!res.ok) {
        return null;
      }
      const data = (await res.json()) as AuthResponse;
      await saveAuthSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token ?? stored.refresh_token,
        user_id: data.user_id,
        role: data.role,
      });
      tokenRefreshListener?.(data.access_token);
      return data.access_token;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  token?: string,
  baseUrl: string = API_BASE_URL,
  allowRefresh = true,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetchWithTimeout(`${baseUrl}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && token && allowRefresh && !path.startsWith('/auth/')) {
    const refreshedToken = await tryRefreshAccessToken(baseUrl);
    if (refreshedToken) {
      return requestJson<T>(path, options, refreshedToken, baseUrl, false);
    }
  }

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    throw new ApiError(data?.detail || `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

export function fetchCurrentUser(token: string, baseUrl = API_BASE_URL): Promise<UserPublic> {
  return requestJson<UserPublic>('/auth/me', { method: 'GET' }, token, baseUrl);
}

export function refreshAuthToken(
  refreshToken: string,
  baseUrl = API_BASE_URL,
): Promise<AuthResponse> {
  return requestJson<AuthResponse>(
    '/auth/refresh',
    {
      method: 'POST',
      body: JSON.stringify({ refresh_token: refreshToken }),
    },
    undefined,
    baseUrl,
    false,
  );
}

export function logoutUser(token: string, baseUrl = API_BASE_URL): Promise<{ message: string }> {
  return requestJson<{ message: string }>('/auth/logout', { method: 'POST' }, token, baseUrl, false);
}

export function deleteAccount(token: string, baseUrl = API_BASE_URL): Promise<{ message: string }> {
  return requestJson<{ message: string }>('/auth/me', { method: 'DELETE' }, token, baseUrl, false);
}

export function fetchSpots(
  token: string,
  statusFilter?: SpotStatus,
  searchQuery?: string,
  options?: { limit?: number; offset?: number },
  baseUrl = API_BASE_URL,
): Promise<Spot[]> {
  const params = new URLSearchParams();
  if (statusFilter) {
    params.set('status', statusFilter);
  }
  if (searchQuery && searchQuery.trim()) {
    params.set('q', searchQuery.trim());
  }
  if (options?.limit != null) {
    params.set('limit', String(options.limit));
  }
  if (options?.offset != null) {
    params.set('offset', String(options.offset));
  }
  const qs = params.toString();
  return requestJson<Spot[]>(`/spots${qs ? `?${qs}` : ''}`, { method: 'GET' }, token, baseUrl);
}

export function fetchSpotUpdates(
  token: string,
  spotId: string,
  baseUrl = API_BASE_URL,
): Promise<SpotUpdateItem[]> {
  return requestJson<SpotUpdateItem[]>(
    `/spots/${spotId}/updates`,
    { method: 'GET' },
    token,
    baseUrl,
  );
}

export function addSpotComment(
  token: string,
  spotId: string,
  note: string,
  baseUrl = API_BASE_URL,
): Promise<SpotUpdateItem> {
  return requestJson<SpotUpdateItem>(
    `/spots/${spotId}/updates`,
    {
      method: 'POST',
      body: JSON.stringify({ note }),
    },
    token,
    baseUrl,
  );
}

function uploadNativeWithXhr(
  url: string,
  token: string,
  formData: FormData,
): Promise<{
  status: number;
  data: any;
}> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.timeout = REQUEST_TIMEOUT_MS;
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.onload = () => {
      try {
        const data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
        resolve({ status: xhr.status, data });
      } catch {
        reject(new ApiError(`Photo upload failed (${xhr.status})`, xhr.status));
      }
    };
    xhr.ontimeout = () => reject(new Error('Photo upload timed out.'));
    xhr.onerror = () => reject(new Error('Network error while uploading photo.'));
    xhr.send(formData);
  });
}

export async function uploadSpotPhoto(
  token: string,
  fileUri: string,
  baseUrl = API_BASE_URL,
  allowRefresh = true,
): Promise<{
  filename: string;
  path: string;
  url: string;
  size_bytes: number;
  mime_type: string;
}> {
  const formData = new FormData();
  if (Platform.OS === 'web') {
    const blob = await (await fetch(fileUri)).blob();
    formData.append('file', blob, 'spot.jpg');

    const res = await fetchWithTimeout(`${baseUrl}/upload/photo`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: formData,
    });

    if (res.status === 401 && allowRefresh) {
      const refreshedToken = await tryRefreshAccessToken(baseUrl);
      if (refreshedToken) {
        return uploadSpotPhoto(refreshedToken, fileUri, baseUrl, false);
      }
    }

    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) {
      throw new ApiError(data?.detail || `Photo upload failed (${res.status})`, res.status);
    }
    return data;
  }

  // Native React Native / Expo: use XMLHttpRequest so { uri, name, type } avoids Expo Fetch's FormDataPart error.
  formData.append('file', {
    uri: fileUri,
    name: 'spot.jpg',
    type: 'image/jpeg',
  } as any);

  const { status, data } = await uploadNativeWithXhr(`${baseUrl}/upload/photo`, token, formData);
  if (status === 401 && allowRefresh) {
    const refreshedToken = await tryRefreshAccessToken(baseUrl);
    if (refreshedToken) {
      return uploadSpotPhoto(refreshedToken, fileUri, baseUrl, false);
    }
  }
  if (status < 200 || status >= 300) {
    throw new ApiError(data?.detail || `Photo upload failed (${status})`, status);
  }
  return data;
}

export function createSpot(
  token: string,
  payload: CreateSpotInput,
  baseUrl = API_BASE_URL,
): Promise<Spot> {
  return requestJson<Spot>(
    '/spots',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token,
    baseUrl,
  );
}

export function updateSpotStatus(
  token: string,
  spotId: string,
  status: 'IN_PROGRESS' | 'RESOLVED',
  note?: string,
  proofPhotoUri?: string,
  proofPhotoBase64?: string,
  baseUrl = API_BASE_URL,
): Promise<Spot> {
  return requestJson<Spot>(
    `/spots/${spotId}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        status,
        note,
        proof_photo_uri: proofPhotoUri,
        proof_photo_base64: proofPhotoBase64,
      }),
    },
    token,
    baseUrl,
  );
}

export function toggleSpotUpvote(
  token: string,
  spotId: string,
  baseUrl = API_BASE_URL,
): Promise<{ spot_id: string; upvotes_count: number; has_upvoted: boolean }> {
  return requestJson(
    `/spots/${spotId}/upvote`,
    { method: 'POST' },
    token,
    baseUrl,
  );
}
