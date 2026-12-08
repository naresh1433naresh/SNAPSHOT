import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import CitizenFeedScreen from './src/screens/CitizenFeedScreen';
import HomeScreen from './src/screens/HomeScreen';
import LoginScreen from './src/screens/LoginScreen';
import SignupScreen from './src/screens/SignupScreen';
import { fetchCurrentUser, logoutUser } from './src/services/api';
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
    let active = true;

    async function restoreSession() {
      try {
        const stored = await getAuthSession();
        if (!stored?.access_token) {
          return;
        }
        const profile = await fetchCurrentUser(stored.access_token);
        if (active) {
          setToken(stored.access_token);
          setUser(profile);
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

  if (bootstrapping) {
    return (
      <SafeAreaProvider>
        <View style={styles.splash}>
          <StatusBar style="dark" />
          <ActivityIndicator size="large" color={colors.snapBlue} />
        </View>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {token && user ? (
        user.role === 'CITIZEN' ? (
          <CitizenFeedScreen user={user} token={token} onLogout={handleLogout} />
        ) : (
          <HomeScreen user={user} token={token} onLogout={handleLogout} />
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
