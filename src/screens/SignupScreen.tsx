import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import MinimalSnapSpotMark from '../components/MinimalSnapSpotMark';
import PasswordInput from '../components/PasswordInput';
import RoleTabs from '../components/RoleTabs';
import { API_BASE_URL } from '../config/api';
import { colors } from '../theme/colors';
import type { AuthResponse, UserRole } from '../types/auth';

export interface SignupScreenProps {
  apiBaseUrl?: string;
  onAuthenticated?: (session: AuthResponse) => void;
  onNavigateLogin?: () => void;
}

export default function SignupScreen({
  apiBaseUrl = API_BASE_URL,
  onAuthenticated,
  onNavigateLogin,
}: SignupScreenProps) {
  const [role, setRole] = useState<UserRole>('CITIZEN');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [licenseId, setLicenseId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRoleChange = (nextRole: UserRole) => {
    setRole(nextRole);
    setError(null);
  };

  const handleSignup = async () => {
    setError(null);

    if (!fullName.trim() || !phone.trim() || !password.trim()) {
      setError('Full name, phone number, and password are required.');
      return;
    }

    if (password.trim().length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    if (role === 'CONTRACTOR' && (!companyName.trim() || !licenseId.trim())) {
      setError('Enter your agency name and government license ID.');
      return;
    }

    try {
      setLoading(true);
      const res = await fetch(`${apiBaseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: fullName.trim(),
          phone: phone.trim(),
          email: email.trim() || null,
          password,
          role,
          company_or_party: role === 'CONTRACTOR' ? companyName.trim() : null,
          license_or_govt_id: role === 'CONTRACTOR' ? licenseId.trim() : null,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.detail || 'Unable to create account.');
      }

      onAuthenticated?.(data);
    } catch (err: any) {
      setError(err?.message || 'Registration failed. Try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <MinimalSnapSpotMark width={64} height={54} />
            <Text style={styles.wordmark}>
              Snap<Text style={styles.wordmarkBlue}>Spot</Text>
            </Text>
          </View>

          <RoleTabs
            role={role}
            onChangeRole={handleRoleChange}
            style={styles.tabRowSpacing}
          />

          <View style={styles.form}>
            <Text style={styles.label}>Full Name</Text>
            <TextInput
              style={styles.underlineInput}
              placeholder="Rahul Verma"
              placeholderTextColor={colors.placeholder}
              autoCapitalize="words"
              value={fullName}
              onChangeText={setFullName}
            />

            <Text style={[styles.label, styles.fieldSpacing]}>Phone Number</Text>
            <TextInput
              style={styles.underlineInput}
              placeholder="+91 98765 43210"
              placeholderTextColor={colors.placeholder}
              keyboardType="phone-pad"
              value={phone}
              onChangeText={setPhone}
            />

            <Text style={[styles.label, styles.fieldSpacing]}>Email (Optional)</Text>
            <TextInput
              style={styles.underlineInput}
              placeholder="name@example.com"
              placeholderTextColor={colors.placeholder}
              autoCapitalize="none"
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
            />

            {role === 'CONTRACTOR' && (
              <>
                <Text style={[styles.label, styles.fieldSpacing]}>Agency or Firm Name</Text>
                <TextInput
                  style={styles.underlineInput}
                  placeholder="R.K. Infra Projects"
                  placeholderTextColor={colors.placeholder}
                  value={companyName}
                  onChangeText={setCompanyName}
                />

                <Text style={[styles.label, styles.fieldSpacing]}>Government License ID</Text>
                <TextInput
                  style={styles.underlineInput}
                  placeholder="UP-PWD-40291"
                  placeholderTextColor={colors.placeholder}
                  autoCapitalize="characters"
                  value={licenseId}
                  onChangeText={setLicenseId}
                />
              </>
            )}

            <Text style={[styles.label, styles.fieldSpacing]}>Password</Text>
            <PasswordInput value={password} onChangeText={setPassword} />

            {error && <Text style={styles.errorText}>{error}</Text>}

            <TouchableOpacity
              style={[styles.primaryButton, loading && styles.primaryButtonDisabled]}
              onPress={handleSignup}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryButtonText}>Create Account</Text>
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.footer}>
            <Text style={styles.footerText}>Already have an account? </Text>
            <TouchableOpacity onPress={onNavigateLogin}>
              <Text style={styles.footerLink}>Log in</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingVertical: 28,
  },
  header: {
    alignItems: 'center',
    marginBottom: 32,
  },
  wordmark: {
    fontSize: 30,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 14,
    letterSpacing: -0.6,
  },
  wordmarkBlue: {
    color: colors.snapBlue,
  },
  tabRowSpacing: {
    marginBottom: 28,
  },
  form: {
    width: '100%',
  },
  label: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
    marginBottom: 6,
  },
  fieldSpacing: {
    marginTop: 20,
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
  primaryButton: {
    height: 50,
    backgroundColor: colors.snapBlue,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 32,
  },
  primaryButtonDisabled: {
    opacity: 0.7,
  },
  primaryButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 32,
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
