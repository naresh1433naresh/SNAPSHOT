import AsyncStorage from '@react-native-async-storage/async-storage';
import type { UserRole } from '../types/auth';

const SESSION_KEY = 'snapspot_auth_session_v1';

export interface StoredSession {
  access_token: string;
  user_id: string;
  role: UserRole;
}

export async function saveAuthSession(session: StoredSession): Promise<void> {
  await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export async function getAuthSession(): Promise<StoredSession | null> {
  const raw = await AsyncStorage.getItem(SESSION_KEY);
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as StoredSession;
  } catch {
    await AsyncStorage.removeItem(SESSION_KEY);
    return null;
  }
}

export async function clearAuthSession(): Promise<void> {
  await AsyncStorage.removeItem(SESSION_KEY);
}
