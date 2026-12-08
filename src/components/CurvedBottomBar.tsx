import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Camera } from 'lucide-react-native';
import Svg, { Path } from 'react-native-svg';
import { colors } from '../theme/colors';

interface CurvedBottomBarProps {
  leftSlot: React.ReactNode;
  rightSlot: React.ReactNode;
  onCenterPress: () => void;
  centerAccessibilityLabel?: string;
}

/** Minimal 3-slot bottom bar with curved white center arch and coral camera button. */
export default function CurvedBottomBar({
  leftSlot,
  rightSlot,
  onCenterPress,
  centerAccessibilityLabel = 'Open camera',
}: CurvedBottomBarProps) {
  return (
    <View style={styles.bottomBar}>
      <View style={styles.bottomArchOverlay} pointerEvents="none">
        <View style={styles.bottomHairline} />
        <Svg width={124} height={26} viewBox="0 0 124 26">
          <Path
            d="M 0 25.5 C 26 25.5, 32 2, 62 2 C 92 2, 98 25.5, 124 25.5 L 124 26 L 0 26 Z"
            fill={colors.surface}
          />
          <Path
            d="M 0 25.5 C 26 25.5, 32 2, 62 2 C 92 2, 98 25.5, 124 25.5"
            fill="none"
            stroke={colors.border}
            strokeWidth={1}
          />
        </Svg>
        <View style={styles.bottomHairline} />
      </View>

      <View style={styles.tabSlot}>{leftSlot}</View>

      <View style={styles.centerSlot}>
        <TouchableOpacity
          style={styles.centerCameraBtn}
          onPress={onCenterPress}
          activeOpacity={0.85}
          accessibilityLabel={centerAccessibilityLabel}
        >
          <Camera size={26} color="#FFFFFF" strokeWidth={2} />
        </TouchableOpacity>
      </View>

      <View style={styles.tabSlot}>{rightSlot}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  bottomBar: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    position: 'relative',
  },
  bottomArchOverlay: {
    position: 'absolute',
    top: -25,
    left: 0,
    right: 0,
    height: 26,
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  bottomHairline: {
    flex: 1,
    height: 1,
    backgroundColor: colors.border,
  },
  tabSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerSlot: {
    width: 84,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerCameraBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.spotCoral,
    alignItems: 'center',
    justifyContent: 'center',
    top: -15,
    shadowColor: colors.spotCoral,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 8,
  },
});
