import React, { useState } from 'react';
import {
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LogOut, User as UserIcon } from 'lucide-react-native';
import { colors } from '../theme/colors';

export interface ProfileRowItem {
  label: string;
  value: string;
}

interface ProfileViewProps {
  name: string;
  subtitle: string;
  rows: ProfileRowItem[];
  deletePromptMessage: string;
  onLogout: () => void;
  onDeleteAccount?: () => Promise<void>;
  onError?: (message: string) => void;
}

/** Shared account profile card for Citizen and Contractor views. */
function ProfileViewComponent({
  name,
  subtitle,
  rows,
  deletePromptMessage,
  onLogout,
  onDeleteAccount,
  onError,
}: ProfileViewProps) {
  const [deleting, setDeleting] = useState(false);

  const confirmDelete = () => {
    if (!onDeleteAccount || deleting) {
      return;
    }

    const runDelete = async () => {
      try {
        setDeleting(true);
        await onDeleteAccount();
      } catch (err: any) {
        onError?.(err?.message || 'Unable to delete account.');
      } finally {
        setDeleting(false);
      }
    };

    if (Platform.OS === 'web') {
      runDelete();
      return;
    }

    Alert.alert('Delete Account', deletePromptMessage, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: runDelete },
    ]);
  };

  return (
    <ScrollView
      style={styles.containerBackground}
      contentContainerStyle={styles.profileContainer}
    >
      <View style={styles.profileCard}>
        <View style={styles.avatarCircle}>
          <UserIcon size={28} color={colors.snapBlue} />
        </View>
        <Text style={styles.profileName}>{name}</Text>
        <Text style={styles.profileRole}>{subtitle}</Text>

        <View style={styles.profileDivider} />

        {rows.map((row) => (
          <View key={row.label} style={styles.profileRow}>
            <Text style={styles.profileLabel}>{row.label}</Text>
            <Text style={styles.profileValue}>{row.value}</Text>
          </View>
        ))}

        <TouchableOpacity style={styles.logoutBtn} onPress={onLogout}>
          <LogOut size={16} color="#FFFFFF" />
          <Text style={styles.logoutBtnText}>Log Out</Text>
        </TouchableOpacity>

        {onDeleteAccount ? (
          <TouchableOpacity
            style={styles.deleteAccountBtn}
            onPress={confirmDelete}
            disabled={deleting}
          >
            <Text style={styles.deleteAccountText}>
              {deleting ? 'Deactivating...' : 'Delete Account'}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </ScrollView>
  );
}

export default React.memo(ProfileViewComponent);

const styles = StyleSheet.create({
  containerBackground: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  profileContainer: {
    padding: 20,
  },
  profileCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 24,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  avatarCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#EBF3FF',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  profileName: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  profileRole: {
    fontSize: 13,
    color: colors.snapBlue,
    fontWeight: '600',
    marginTop: 4,
  },
  profileDivider: {
    width: '100%',
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 18,
  },
  profileRow: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  profileLabel: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  profileValue: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  logoutBtn: {
    marginTop: 12,
    width: '100%',
    height: 46,
    borderRadius: 10,
    backgroundColor: colors.primaryNavy,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  logoutBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  deleteAccountBtn: {
    marginTop: 12,
    paddingVertical: 10,
  },
  deleteAccountText: {
    color: colors.spotCoral,
    fontSize: 13.5,
    fontWeight: '600',
  },
});
