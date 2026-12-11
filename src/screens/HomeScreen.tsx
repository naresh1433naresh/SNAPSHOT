import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  Camera,
  ClipboardList,
  User as UserIcon,
  Wrench,
} from 'lucide-react-native';
import CurvedBottomBar from '../components/CurvedBottomBar';
import MinimalSnapSpotMark from '../components/MinimalSnapSpotMark';
import ProfileView, { type ProfileRowItem } from '../components/ProfileView';
import SnapCaptureScreen from './SnapCaptureScreen';
import { fetchSpots, updateSpotStatus } from '../services/api';
import { colors } from '../theme/colors';
import type { Spot, SpotCategory, UserPublic } from '../types/auth';

interface HomeScreenProps {
  user: UserPublic;
  token: string;
  onLogout: () => void;
  onDeleteAccount?: () => Promise<void>;
}

const PAGE_SIZE = 20;

const CATEGORY_LABELS: Record<SpotCategory, string> = {
  ROAD: 'Pothole',
  SANITATION: 'Drainage',
  LIGHTING: 'Streetlight',
  WATER: 'Water',
  OTHER: 'Issue',
};

function formatRelativeTime(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) {
    return 'just now';
  }
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) {
    return `${Math.max(1, mins)}m ago`;
  }
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function formatDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): string {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const meters = Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  if (meters < 1000) {
    return `${meters}m away`;
  }
  return `${(meters / 1000).toFixed(1)}km away`;
}

interface ContractorTaskCardProps {
  item: Spot;
  myCoords: { latitude: number; longitude: number } | null;
  claiming: boolean;
  onStartWork: (spotId: string) => void;
  onSelectCompletion: (spot: Spot) => void;
}

const ContractorTaskCard = React.memo(function ContractorTaskCard({
  item,
  myCoords,
  claiming,
  onStartWork,
  onSelectCompletion,
}: ContractorTaskCardProps) {
  const isResolved = item.status === 'RESOLVED';
  const isInProgress = item.status === 'IN_PROGRESS';
  const categoryText = CATEGORY_LABELS[item.category] ?? 'Issue';
  const timeText = `Reported ${formatRelativeTime(item.created_at)}`;
  const locationText =
    myCoords && item.latitude != null && item.longitude != null
      ? formatDistanceMeters(
          myCoords.latitude,
          myCoords.longitude,
          item.latitude,
          item.longitude,
        )
      : item.address || 'Nearby';
  const beforeUri = item.before_photo_url ?? item.photo_uri;

  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.cardHeaderText}>
          <Text style={styles.cardTitle} numberOfLines={1}>
            {item.street_title || item.title}
          </Text>
          <Text style={styles.cardSubtitle} numberOfLines={1}>
            {categoryText} • {timeText} • {locationText}
          </Text>
        </View>

        <View
          style={[
            styles.statusPill,
            isResolved
              ? styles.statusPillResolved
              : isInProgress
                ? styles.statusPillInProgress
                : styles.statusPillOpen,
          ]}
        >
          <Text style={styles.statusPillText}>
            {isResolved ? 'Resolved' : isInProgress ? 'In Progress' : 'Open'}
          </Text>
        </View>
      </View>

      {beforeUri ? (
        <View style={styles.photosRow}>
          <View style={styles.photoBox}>
            <Image source={{ uri: beforeUri }} style={styles.photo} resizeMode="cover" />
            <View style={styles.photoTag}>
              <Text style={styles.photoTagText}>BEFORE</Text>
            </View>
          </View>
          {isResolved && item.after_photo_url ? (
            <View style={styles.photoBox}>
              <Image
                source={{ uri: item.after_photo_url }}
                style={styles.photo}
                resizeMode="cover"
              />
              <View style={styles.photoTag}>
                <Text style={styles.photoTagText}>AFTER</Text>
              </View>
            </View>
          ) : null}
        </View>
      ) : null}

      {!isResolved ? (
        <View style={styles.cardActionWrap}>
          {!isInProgress ? (
            <TouchableOpacity
              style={styles.claimOutlineBtn}
              onPress={() => onStartWork(item.id)}
              disabled={claiming}
              activeOpacity={0.8}
            >
              {claiming ? (
                <ActivityIndicator size="small" color={colors.snapBlue} />
              ) : (
                <>
                  <Wrench size={15} color={colors.snapBlue} strokeWidth={2} />
                  <Text style={styles.claimOutlineText}>Start Work</Text>
                </>
              )}
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            style={[
              styles.uploadCompletionBtn,
              !isInProgress && styles.uploadCompletionFlex,
            ]}
            onPress={() => onSelectCompletion(item)}
            activeOpacity={0.85}
          >
            <Camera size={17} color="#FFFFFF" strokeWidth={2} />
            <Text style={styles.uploadCompletionText}>
              {isInProgress ? 'Upload Completion Photo' : 'Complete'}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
});

export default function HomeScreen({
  user,
  token,
  onLogout,
  onDeleteAccount,
}: HomeScreenProps) {
  const [activeBottomTab, setActiveBottomTab] = useState<'tasks' | 'profile'>('tasks');
  const [taskFilter, setTaskFilter] = useState<'PENDING' | 'RESOLVED'>('PENDING');
  const [spots, setSpots] = useState<Spot[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [completionTarget, setCompletionTarget] = useState<Spot | null>(null);
  const [myCoords, setMyCoords] = useState<{ latitude: number; longitude: number } | null>(
    null,
  );

  useEffect(() => {
    let active = true;

    async function loadData() {
      try {
        const items = await fetchSpots(token, undefined, undefined, {
          limit: PAGE_SIZE,
          offset: 0,
        });
        if (active) {
          setError(null);
          setSpots(items);
          setHasMore(items.length === PAGE_SIZE);
        }
      } catch (err: any) {
        if (active) {
          setError(err?.message || 'Could not load contractor tasks.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    async function loadGps() {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          return;
        }
        const pos = await Location.getLastKnownPositionAsync();
        if (active && pos) {
          setMyCoords({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          });
        }
      } catch {
        // Ignore optional distance calculation failure.
      }
    }

    loadData();
    loadGps();
    return () => {
      active = false;
    };
  }, [token]);

  const refreshSpots = useCallback(async () => {
    try {
      setError(null);
      setRefreshing(true);
      const items = await fetchSpots(token, undefined, undefined, {
        limit: PAGE_SIZE,
        offset: 0,
      });
      setSpots(items);
      setHasMore(items.length === PAGE_SIZE);
    } catch (err: any) {
      setError(err?.message || 'Could not refresh tasks.');
    } finally {
      setRefreshing(false);
    }
  }, [token]);

  const loadMoreSpots = useCallback(async () => {
    if (loading || loadingMore || !hasMore) {
      return;
    }
    try {
      setLoadingMore(true);
      const nextPage = await fetchSpots(token, undefined, undefined, {
        limit: PAGE_SIZE,
        offset: spots.length,
      });
      setSpots((prev) => {
        const seen = new Set(prev.map((s) => s.id));
        return [...prev, ...nextPage.filter((s) => !seen.has(s.id))];
      });
      setHasMore(nextPage.length === PAGE_SIZE);
    } catch (err: any) {
      setError(err?.message || 'Could not load more tasks.');
    } finally {
      setLoadingMore(false);
    }
  }, [loading, loadingMore, hasMore, token, spots.length]);

  const handleStartWork = useCallback(
    async (spotId: string) => {
      try {
        setError(null);
        setClaimingId(spotId);
        const updated = await updateSpotStatus(token, spotId, 'IN_PROGRESS');
        setSpots((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      } catch (err: any) {
        setError(err?.message || 'Could not claim task.');
      } finally {
        setClaimingId(null);
      }
    },
    [token],
  );

  const pendingSpots = useMemo(
    () => spots.filter((s) => s.status !== 'RESOLVED'),
    [spots],
  );
  const resolvedSpots = useMemo(
    () => spots.filter((s) => s.status === 'RESOLVED'),
    [spots],
  );

  const visibleSpots = taskFilter === 'PENDING' ? pendingSpots : resolvedSpots;
  const firmLabel = user.company_or_party || user.full_name;

  const handleCompletionCaptured = useCallback((updated: Spot) => {
    setSpots((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    setCompletionTarget(null);
  }, []);

  const keyExtractor = useCallback((item: Spot) => item.id, []);
  const renderTaskCard = useCallback(
    ({ item }: { item: Spot }) => (
      <ContractorTaskCard
        item={item}
        myCoords={myCoords}
        claiming={claimingId === item.id}
        onStartWork={handleStartWork}
        onSelectCompletion={setCompletionTarget}
      />
    ),
    [myCoords, claimingId, handleStartWork],
  );

  const profileRows = useMemo<ProfileRowItem[]>(
    () => [
      { label: 'License ID', value: user.license_or_govt_id || 'Verified' },
      { label: 'Phone', value: user.phone },
      { label: 'Email', value: user.email || 'Not added' },
      {
        label: 'Resolved / Assigned',
        value: `${resolvedSpots.length} / ${spots.length}`,
      },
    ],
    [user.license_or_govt_id, user.phone, user.email, resolvedSpots.length, spots.length],
  );

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <MinimalSnapSpotMark width={30} height={26} />
          <Text style={styles.brandWordmark}>
            Snap<Text style={styles.brandWordmarkBlue}>Spot</Text>
          </Text>
        </View>

        <View style={styles.firmBadge}>
          <Text style={styles.firmBadgeText} numberOfLines={1}>
            {firmLabel}
          </Text>
        </View>
      </View>

      {activeBottomTab === 'tasks' ? (
        <View style={styles.body}>
          <View style={styles.kpiSection}>
            <View style={styles.kpiCard}>
              <View style={styles.kpiItem}>
                <Text style={[styles.kpiValue, { color: colors.spotCoral }]}>
                  {pendingSpots.length}
                </Text>
                <Text style={styles.kpiLabel}>PENDING</Text>
              </View>

              <View style={styles.kpiDivider} />

              <View style={styles.kpiItem}>
                <Text style={[styles.kpiValue, { color: colors.resolvedText }]}>
                  {resolvedSpots.length}
                </Text>
                <Text style={styles.kpiLabel}>RESOLVED</Text>
              </View>

              <View style={styles.kpiDivider} />

              <View style={styles.kpiItem}>
                <Text style={[styles.kpiValue, { color: colors.textPrimary }]}>
                  {spots.length}
                </Text>
                <Text style={styles.kpiLabel}>ASSIGNED</Text>
              </View>
            </View>
          </View>

          <View style={styles.tabRow}>
            <TouchableOpacity
              style={styles.tabItem}
              onPress={() => setTaskFilter('PENDING')}
              activeOpacity={0.75}
            >
              <Text
                style={[
                  styles.tabText,
                  taskFilter === 'PENDING' && styles.tabTextActive,
                ]}
              >
                Pending ({pendingSpots.length})
              </Text>
              {taskFilter === 'PENDING' ? <View style={styles.tabIndicator} /> : null}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.tabItem}
              onPress={() => setTaskFilter('RESOLVED')}
              activeOpacity={0.75}
            >
              <Text
                style={[
                  styles.tabText,
                  taskFilter === 'RESOLVED' && styles.tabTextActive,
                ]}
              >
                Resolved
              </Text>
              {taskFilter === 'RESOLVED' ? <View style={styles.tabIndicator} /> : null}
            </TouchableOpacity>
          </View>

          {error ? <Text style={styles.errorBanner}>{error}</Text> : null}

          {loading ? (
            <View style={styles.centered}>
              <ActivityIndicator size="large" color={colors.snapBlue} />
            </View>
          ) : (
            <FlatList
              data={visibleSpots}
              keyExtractor={keyExtractor}
              renderItem={renderTaskCard}
              contentContainerStyle={styles.listContent}
              initialNumToRender={6}
              maxToRenderPerBatch={6}
              windowSize={5}
              removeClippedSubviews
              onEndReached={loadMoreSpots}
              onEndReachedThreshold={0.4}
              refreshControl={
                <RefreshControl refreshing={refreshing} onRefresh={refreshSpots} />
              }
              ListFooterComponent={
                loadingMore ? (
                  <ActivityIndicator
                    size="small"
                    color={colors.snapBlue}
                    style={{ paddingVertical: 12 }}
                  />
                ) : undefined
              }
              ListEmptyComponent={
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyTitle}>
                    {taskFilter === 'PENDING'
                      ? 'No pending tasks'
                      : 'No resolved tasks yet'}
                  </Text>
                  <Text style={styles.emptySub}>
                    {taskFilter === 'PENDING'
                      ? 'All civic issues in your queue are resolved.'
                      : 'Upload a completion photo on a pending task to resolve it.'}
                  </Text>
                </View>
              }
            />
          )}
        </View>
      ) : (
        <ProfileView
          name={user.full_name}
          subtitle={firmLabel}
          rows={profileRows}
          deletePromptMessage="Deactivate your SnapSpot contractor account and revoke all sessions?"
          onLogout={onLogout}
          onDeleteAccount={onDeleteAccount}
          onError={setError}
        />
      )}

      <CurvedBottomBar
        onCenterPress={() => {
          if (pendingSpots.length > 0) {
            setCompletionTarget(pendingSpots[0]);
          }
        }}
        centerAccessibilityLabel="Capture completion photo"
        leftSlot={
          <TouchableOpacity
            style={styles.bottomItem}
            onPress={() => setActiveBottomTab('tasks')}
            activeOpacity={0.7}
            accessibilityLabel="Tasks"
          >
            <ClipboardList
              size={22}
              color={
                activeBottomTab === 'tasks' ? colors.snapBlue : colors.textSecondary
              }
              strokeWidth={activeBottomTab === 'tasks' ? 2 : 1.75}
            />
            <Text
              style={[
                styles.bottomLabel,
                activeBottomTab === 'tasks' && styles.bottomLabelActive,
              ]}
            >
              Tasks
            </Text>
          </TouchableOpacity>
        }
        rightSlot={
          <TouchableOpacity
            style={styles.bottomItem}
            onPress={() => setActiveBottomTab('profile')}
            activeOpacity={0.7}
            accessibilityLabel="Profile"
          >
            <UserIcon
              size={24}
              color={
                activeBottomTab === 'profile' ? colors.snapBlue : colors.textSecondary
              }
              strokeWidth={activeBottomTab === 'profile' ? 2 : 1.75}
            />
          </TouchableOpacity>
        }
      />

      <Modal
        visible={Boolean(completionTarget)}
        animationType="slide"
        onRequestClose={() => setCompletionTarget(null)}
      >
        <SafeAreaProvider>
          {completionTarget ? (
            <SnapCaptureScreen
              token={token}
              completionSpot={completionTarget}
              onClose={() => setCompletionTarget(null)}
              onCaptured={handleCompletionCaptured}
            />
          ) : null}
        </SafeAreaProvider>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
    backgroundColor: colors.surface,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandWordmark: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.4,
  },
  brandWordmarkBlue: {
    color: colors.snapBlue,
  },
  firmBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    maxWidth: 140,
  },
  firmBadgeText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.primaryNavy,
  },
  body: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  kpiSection: {
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 14,
  },
  kpiCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 14,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  kpiItem: {
    flex: 1,
    alignItems: 'center',
  },
  kpiDivider: {
    width: 1,
    height: 34,
    backgroundColor: colors.border,
  },
  kpiValue: {
    fontSize: 22,
    fontWeight: '700',
  },
  kpiLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 2,
    letterSpacing: 0.5,
  },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 11,
    position: 'relative',
  },
  tabText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  tabTextActive: {
    color: colors.textPrimary,
  },
  tabIndicator: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 2.5,
    backgroundColor: colors.snapBlue,
  },
  errorBanner: {
    color: colors.spotCoral,
    fontSize: 13,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  listContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 38,
    gap: 14,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  cardHeaderText: {
    flex: 1,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  cardSubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 3,
  },
  statusPill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusPillOpen: {
    backgroundColor: colors.spotCoral,
  },
  statusPillInProgress: {
    backgroundColor: colors.snapBlue,
  },
  statusPillResolved: {
    backgroundColor: colors.resolvedText,
  },
  statusPillText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  photosRow: {
    flexDirection: 'row',
    gap: 2,
    width: '100%',
  },
  photoBox: {
    flex: 1,
    height: 190,
    position: 'relative',
    backgroundColor: '#E2E8F0',
  },
  photo: {
    width: '100%',
    height: '100%',
  },
  photoTag: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.88)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 12,
  },
  photoTagText: {
    color: colors.textPrimary,
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  cardActionWrap: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
  },
  claimOutlineBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.snapBlue,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  claimOutlineText: {
    color: colors.snapBlue,
    fontSize: 14,
    fontWeight: '600',
  },
  uploadCompletionBtn: {
    flex: 1,
    height: 44,
    backgroundColor: colors.snapBlue,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  uploadCompletionFlex: {
    flex: 1.25,
  },
  uploadCompletionText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '600',
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  emptySub: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 6,
  },
  bottomItem: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  bottomLabel: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  bottomLabelActive: {
    color: colors.snapBlue,
    fontWeight: '600',
  },
});
