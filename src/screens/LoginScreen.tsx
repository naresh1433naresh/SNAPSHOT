import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import MinimalSnapSpotMark from '../components/MinimalSnapSpotMark';
import PasswordInput from '../components/PasswordInput';
import RoleTabs from '../components/RoleTabs';
import { API_BASE_URL } from '../config/api';
import { colors } from '../theme/colors';
import type { LoginResponse, UserRole } from '../types/auth';

export type { LoginResponse, UserRole } from '../types/auth';

export interface LoginScreenProps {
  apiBaseUrl?: string;
  onAuthenticated?: (session: LoginResponse) => void;
  onNavigateSignup?: () => void;
}

export default function LoginScreen({
  apiBaseUrl = API_BASE_URL,
  onAuthenticated,
  onNavigateSignup,
}: LoginScreenProps) {
  const [role, setRole] = useState<UserRole>('CITIZEN');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async () => {
    setError(null);
    if (!identifier.trim() || !password.trim()) {
      setError('Enter your phone or email and password.');
      return;
    }

    try {
      setLoading(true);
      const res = await fetch(`${apiBaseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          role,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.detail || 'Invalid credentials.');
      }

      onAuthenticated?.(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.container}
      >
        <View style={styles.header}>
          <MinimalSnapSpotMark />
          <Text style={styles.wordmark}>
            Snap<Text style={styles.wordmarkBlue}>Spot</Text>
          </Text>
        </View>

        <RoleTabs
          role={role}
          onChangeRole={(nextRole) => {
            setRole(nextRole);
            setError(null);
          }}
          style={styles.tabRowSpacing}
        />

        <View style={styles.form}>
          <Text style={styles.label}>Phone or Email</Text>
          <TextInput
            style={styles.underlineInput}
            placeholder="name@example.com"
            placeholderTextColor={colors.placeholder}
            autoCapitalize="none"
            keyboardType="email-address"
            value={identifier}
            onChangeText={setIdentifier}
          />

          <Text style={[styles.label, styles.passwordLabelSpacing]}>Password</Text>
          <PasswordInput value={password} onChangeText={setPassword} />

          {error && <Text style={styles.errorText}>{error}</Text>}

          <TouchableOpacity
            style={[styles.loginButton, loading && styles.loginButtonDisabled]}
            onPress={handleLogin}
            disabled={loading}
            activeOpacity={0.85}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.loginButtonText}>Log In</Text>
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.footer}>
          <Text style={styles.footerText}>New user? </Text>
          <TouchableOpacity onPress={onNavigateSignup}>
            <Text style={styles.footerLink}>Create an account</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  container: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  header: {
    alignItems: 'center',
    marginBottom: 40,
  },
  wordmark: {
    fontSize: 32,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 16,
    letterSpacing: -0.6,
  },
  wordmarkBlue: {
    color: colors.snapBlue,
  },
  tabRowSpacing: {
    marginBottom: 32,
  },
  form: {
    width: '100%',
  },
  label: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
    marginBottom: 8,
  },
  passwordLabelSpacing: {
    marginTop: 24,
  },
  underlineInput: {
    height: 44,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    fontSize: 15,
    color: colors.textPrimary,
    paddingVertical: 8,
  },
  errorText: {
    fontSize: 13,
    color: colors.spotCoral,
    marginTop: 14,
  },
  loginButton: {
    height: 50,
    backgroundColor: colors.snapBlue,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 32,
  },
  loginButtonDisabled: {
    opacity: 0.7,
  },
  loginButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 40,
  },
  footerText: {
    fontSize: 14,
    color: colors.placeholder,
  },
  footerLink: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.snapBlue,
  },
});
