import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import ErrorBoundary from './src/components/ErrorBoundary';
import CitizenFeedScreen from './src/screens/CitizenFeedScreen';
import HomeScreen from './src/screens/HomeScreen';
import LoginScreen from './src/screens/LoginScreen';
import SignupScreen from './src/screens/SignupScreen';
import {
  deleteAccount,
  fetchCurrentUser,
  logoutUser,
  refreshAuthToken,
  setTokenRefreshListener,
} from './src/services/api';
import {
  clearAuthSession,
  getAuthSession,
  saveAuthSession,
} from './src/services/sessionStorage';
import { colors } from './src/theme/colors';
import type { AuthResponse, UserPublic } from './src/types/auth';

type AuthScreen = 'login' | 'signup';

export default function App() {
  const [authScreen, setAuthScreen] = useState<AuthScreen>('login');
  const [bootstrapping, setBootstrapping] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserPublic | null>(null);

  useEffect(() => {
    setTokenRefreshListener((nextToken) => {
      setToken(nextToken);
    });
    return () => {
      setTokenRefreshListener(null);
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function restoreSession() {
      try {
        const stored = await getAuthSession();
        if (!stored?.access_token) {
          return;
        }
        try {
          const profile = await fetchCurrentUser(stored.access_token);
          if (active) {
            setToken(stored.access_token);
            setUser(profile);
          }
        } catch {
          if (!stored.refresh_token) {
            throw new Error('Session expired');
          }
          const refreshed = await refreshAuthToken(stored.refresh_token);
          await saveAuthSession({
            access_token: refreshed.access_token,
            refresh_token: refreshed.refresh_token,
            user_id: refreshed.user_id,
            role: refreshed.role,
          });
          const profile = refreshed.user ?? (await fetchCurrentUser(refreshed.access_token));
          if (active) {
            setToken(refreshed.access_token);
            setUser(profile);
          }
        }
      } catch {
        await clearAuthSession();
      } finally {
        if (active) {
          setBootstrapping(false);
        }
      }
    }

    restoreSession();
    return () => {
      active = false;
    };
  }, []);

  const handleAuthenticated = async (session: AuthResponse) => {
    await saveAuthSession({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      user_id: session.user_id,
      role: session.role,
    });
    const profile = session.user ?? (await fetchCurrentUser(session.access_token));
    setToken(session.access_token);
    setUser(profile);
  };

  const handleLogout = async () => {
    if (token) {
      try {
        await logoutUser(token);
      } catch {
        // Proceed with local session clear even if server is unreachable.
      }
    }
    await clearAuthSession();
    setToken(null);
    setUser(null);
    setAuthScreen('login');
  };

  const handleDeleteAccount = async () => {
    if (!token) {
      return;
    }
    await deleteAccount(token);
    await clearAuthSession();
    setToken(null);
    setUser(null);
    setAuthScreen('login');
  };

  if (bootstrapping) {
    return (
      <ErrorBoundary>
        <SafeAreaProvider>
          <View style={styles.splash}>
            <StatusBar style="dark" />
            <ActivityIndicator size="large" color={colors.snapBlue} />
          </View>
        </SafeAreaProvider>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <StatusBar style="dark" />
        {token && user ? (
          user.role === 'CITIZEN' ? (
            <CitizenFeedScreen
              user={user}
              token={token}
              onLogout={handleLogout}
              onDeleteAccount={handleDeleteAccount}
            />
          ) : (
            <HomeScreen
              user={user}
              token={token}
              onLogout={handleLogout}
              onDeleteAccount={handleDeleteAccount}
            />
          )
        ) : authScreen === 'login' ? (
          <LoginScreen
            onAuthenticated={handleAuthenticated}
            onNavigateSignup={() => setAuthScreen('signup')}
          />
        ) : (
          <SignupScreen
            onAuthenticated={handleAuthenticated}
            onNavigateLogin={() => setAuthScreen('login')}
          />
        )}
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.surface,
  },
});
