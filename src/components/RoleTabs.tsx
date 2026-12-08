import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { colors } from '../theme/colors';
import type { UserRole } from '../types/auth';

interface RoleTabsProps {
  role: UserRole;
  onChangeRole: (role: UserRole) => void;
  style?: StyleProp<ViewStyle>;
}

const ROLES: { value: UserRole; label: string }[] = [
  { value: 'CITIZEN', label: 'Citizen' },
  { value: 'CONTRACTOR', label: 'Contractor' },
];

/** Underline tab selector for Citizen and Contractor auth roles. */
export default function RoleTabs({ role, onChangeRole, style }: RoleTabsProps) {
  return (
    <View style={[styles.tabRow, style]}>
      {ROLES.map((item) => {
        const isActive = role === item.value;
        return (
          <TouchableOpacity
            key={item.value}
            style={styles.tabItem}
            onPress={() => onChangeRole(item.value)}
            activeOpacity={0.7}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
          >
            <Text style={[styles.tabText, isActive && styles.tabTextActive]}>
              {item.label}
            </Text>
            {isActive && <View style={styles.activeIndicator} />}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  tabRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    paddingBottom: 12,
    position: 'relative',
  },
  tabText: {
    fontSize: 15,
    fontWeight: '500',
    color: colors.placeholder,
  },
  tabTextActive: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  activeIndicator: {
    position: 'absolute',
    bottom: -1,
    width: 64,
    height: 2.5,
    backgroundColor: colors.snapBlue,
    borderRadius: 2,
  },
});
