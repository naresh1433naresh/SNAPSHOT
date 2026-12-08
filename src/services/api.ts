import { Platform } from 'react-native';
import { API_BASE_URL } from '../config/api';
import type {
  CreateSpotInput,
  Spot,
  SpotStatus,
  SpotUpdateItem,
  UserPublic,
} from '../types/auth';

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  token?: string,
  baseUrl: string = API_BASE_URL,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers,
  });

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    throw new Error(data?.detail || `Request failed (${res.status})`);
  }
  return data as T;
}

export function fetchCurrentUser(token: string, baseUrl = API_BASE_URL): Promise<UserPublic> {
  return requestJson<UserPublic>('/auth/me', { method: 'GET' }, token, baseUrl);
}

export function logoutUser(token: string, baseUrl = API_BASE_URL): Promise<{ message: string }> {
  return requestJson<{ message: string }>('/auth/logout', { method: 'POST' }, token, baseUrl);
}

export function fetchSpots(
  token: string,
  statusFilter?: SpotStatus,
  searchQuery?: string,
  baseUrl = API_BASE_URL,
): Promise<Spot[]> {
  const params = new URLSearchParams();
  if (statusFilter) {
    params.set('status', statusFilter);
  }
  if (searchQuery && searchQuery.trim()) {
    params.set('q', searchQuery.trim());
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

export async function uploadSpotPhoto(
  token: string,
  fileUri: string,
  baseUrl = API_BASE_URL,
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

    const res = await fetch(`${baseUrl}/upload/photo`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: formData,
    });

    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) {
      throw new Error(data?.detail || `Photo upload failed (${res.status})`);
    }
    return data;
  }

  // Native React Native / Expo: use XMLHttpRequest so { uri, name, type } avoids Expo Fetch's FormDataPart error.
  formData.append('file', {
    uri: fileUri,
    name: 'spot.jpg',
    type: 'image/jpeg',
  } as any);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${baseUrl}/upload/photo`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.onload = () => {
      try {
        const data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data);
        } else {
          reject(new Error(data?.detail || `Photo upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error(`Photo upload failed (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error('Network error while uploading photo.'));
    xhr.send(formData);
  });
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
