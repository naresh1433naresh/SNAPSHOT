import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowUp,
  Home,
  LogOut,
  Search,
  User as UserIcon,
  X,
} from 'lucide-react-native';
import CurvedBottomBar from '../components/CurvedBottomBar';
import MinimalSnapSpotMark from '../components/MinimalSnapSpotMark';
import SnapCaptureScreen from './SnapCaptureScreen';
import { fetchSpots, toggleSpotUpvote } from '../services/api';
import { colors } from '../theme/colors';
import type { Spot, SpotStatus, UserPublic } from '../types/auth';

interface CitizenFeedScreenProps {
  user: UserPublic;
  token: string;
  onLogout: () => void;
  onOpenCapture?: () => void;
  onOpenProfile?: () => void;
}

function getStatusPillStyle(status: SpotStatus) {
  if (status === 'RESOLVED') {
    return {
      bg: '#F0FDF4',
      border: '#4ADE80',
      text: colors.resolvedText,
      label: 'RESOLVED',
    };
  }
  if (status === 'IN_PROGRESS') {
    return {
      bg: '#EFF6FF',
      border: '#60A5FA',
      text: colors.snapBlue,
      label: 'IN PROGRESS',
    };
  }
  return {
    bg: '#FFF7ED',
    border: '#FDBA74',
    text: colors.openText,
    label: 'OPEN',
  };
}

export default function CitizenFeedScreen({
  user,
  token,
  onLogout,
  onOpenCapture,
  onOpenProfile,
}: CitizenFeedScreenProps) {
  const [activeTab, setActiveTab] = useState<'feed' | 'profile'>('feed');
  const [posts, setPosts] = useState<Spot[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showSearch, setShowSearch] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<SpotStatus | undefined>(undefined);
  const [snapModalOpen, setSnapModalOpen] = useState(false);

  const activeQuery = searchText.trim() || undefined;

  useEffect(() => {
    let active = true;

    async function loadFeed() {
      try {
        const data = await fetchSpots(token, statusFilter, activeQuery);
        if (active) {
          setError(null);
          setPosts(data);
        }
      } catch (err: any) {
        if (active) {
          setError(err?.message || 'Unable to load feed.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadFeed();
    return () => {
      active = false;
    };
  }, [token, statusFilter, activeQuery]);

  const handleRefresh = useCallback(async () => {
    try {
      setError(null);
      setRefreshing(true);
      const data = await fetchSpots(token, statusFilter, activeQuery);
      setPosts(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to refresh feed.');
    } finally {
      setRefreshing(false);
    }
  }, [token, statusFilter, activeQuery]);

  const handleVerifyToggle = async (spotId: string) => {
    try {
      const updated = await toggleSpotUpvote(token, spotId);
      setPosts((prev) =>
        prev.map((post) =>
          post.id === spotId
            ? {
                ...post,
                upvotes_count: updated.upvotes_count,
                verifications_count: updated.upvotes_count,
                has_upvoted: updated.has_upvoted,
                user_verified: updated.has_upvoted,
              }
            : post,
        ),
      );
    } catch (err: any) {
      setError(err?.message || 'Unable to verify spot.');
    }
  };

  const handleSpotCaptured = (created: Spot) => {
    setPosts((prev) => [created, ...prev]);
    setSnapModalOpen(false);
    setActiveTab('feed');
  };

  const renderPost = ({ item }: { item: Spot }) => {
    const pill = getStatusPillStyle(item.status);
    const verified = item.user_verified ?? item.has_upvoted;
    const count = item.verifications_count ?? item.upvotes_count;
    const beforeUri = item.before_photo_url ?? item.photo_uri;

    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardHeaderText}>
            <Text style={styles.streetTitle} numberOfLines={1}>
              {item.street_title || item.title}
            </Text>
            <Text style={styles.cardSubtitle} numberOfLines={1}>
              {item.contractor_name} • {item.official_name}
            </Text>
          </View>

          <View
            style={[
              styles.statusPill,
              { backgroundColor: pill.bg, borderColor: pill.border },
            ]}
          >
            <Text style={[styles.statusPillText, { color: pill.text }]}>
              {pill.label}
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
            {item.after_photo_url ? (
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

        <TouchableOpacity
          style={styles.cardFooter}
          onPress={() => handleVerifyToggle(item.id)}
          activeOpacity={0.7}
          accessibilityLabel="Verify spot"
        >
          <ArrowUp
            size={17}
            color={verified ? colors.snapBlue : colors.textSecondary}
            strokeWidth={2}
          />
          <Text
            style={[
              styles.verificationsText,
              verified && styles.verificationsTextActive,
            ]}
          >
            {count} verifications
          </Text>
        </TouchableOpacity>
      </View>
    );
  };

  const isAllTab = statusFilter === undefined;
  const isResolvedTab = statusFilter === 'RESOLVED';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      {/* Top Header */}
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <MinimalSnapSpotMark width={30} height={26} />
          <Text style={styles.brandWordmark}>
            Snap<Text style={styles.brandWordmarkBlue}>Spot</Text>
          </Text>
        </View>

        <TouchableOpacity
          style={styles.searchToggleBtn}
          onPress={() => {
            if (showSearch && searchText) {
              setLoading(true);
              setSearchText('');
            }
            setShowSearch((prev) => !prev);
          }}
          accessibilityLabel="Search spots"
        >
          <Search size={22} color={colors.primaryNavy} strokeWidth={1.9} />
        </TouchableOpacity>
      </View>

      {activeTab === 'feed' ? (
        <>
          {showSearch ? (
            <View style={styles.searchBar}>
              <Search size={16} color={colors.placeholder} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search street, contractor, official..."
                placeholderTextColor={colors.placeholder}
                value={searchText}
                onChangeText={(text) => {
                  setLoading(true);
                  setSearchText(text);
                }}
              />
              {searchText ? (
                <TouchableOpacity
                  onPress={() => {
                    setLoading(true);
                    setSearchText('');
                  }}
                >
                  <X size={16} color={colors.textSecondary} />
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}

          {/* 2-Tab Underline Bar: All | Resolved */}
          <View style={styles.feedTabRow}>
            <TouchableOpacity
              style={styles.feedTabItem}
              onPress={() => {
                if (!isAllTab) {
                  setLoading(true);
                  setStatusFilter(undefined);
                }
              }}
              activeOpacity={0.75}
            >
              <Text style={[styles.feedTabText, isAllTab && styles.feedTabTextActive]}>
                All
              </Text>
              {isAllTab ? <View style={styles.feedTabIndicator} /> : null}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.feedTabItem}
              onPress={() => {
                if (!isResolvedTab) {
                  setLoading(true);
                  setStatusFilter('RESOLVED');
                }
              }}
              activeOpacity={0.75}
            >
              <Text style={[styles.feedTabText, isResolvedTab && styles.feedTabTextActive]}>
                Resolved
              </Text>
              {isResolvedTab ? <View style={styles.feedTabIndicator} /> : null}
            </TouchableOpacity>
          </View>

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          {loading ? (
            <View style={styles.centered}>
              <ActivityIndicator size="large" color={colors.snapBlue} />
            </View>
          ) : (
            <FlatList
              data={posts}
              keyExtractor={(item) => item.id}
              renderItem={renderPost}
              style={styles.feedBackground}
              contentContainerStyle={styles.feedList}
              refreshControl={
                <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
              }
              ListEmptyComponent={
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyTitle}>No spots found</Text>
                  <Text style={styles.emptySub}>
                    Tap the camera button below to snap a new spot.
                  </Text>
                </View>
              }
            />
          )}
        </>
      ) : (
        <ScrollView
          style={styles.feedBackground}
          contentContainerStyle={styles.profileContainer}
        >
          <View style={styles.profileCard}>
            <View style={styles.avatarCircle}>
              <UserIcon size={28} color={colors.snapBlue} />
            </View>
            <Text style={styles.profileName}>{user.full_name}</Text>
            <Text style={styles.profileRole}>Citizen Account</Text>

            <View style={styles.profileDivider} />
            <View style={styles.profileRow}>
              <Text style={styles.profileLabel}>Phone</Text>
              <Text style={styles.profileValue}>{user.phone}</Text>
            </View>
            <View style={styles.profileRow}>
              <Text style={styles.profileLabel}>Email</Text>
              <Text style={styles.profileValue}>{user.email || 'Not added'}</Text>
            </View>
            <View style={styles.profileRow}>
              <Text style={styles.profileLabel}>Spots in Feed</Text>
              <Text style={styles.profileValue}>{posts.length}</Text>
            </View>

            <TouchableOpacity style={styles.logoutBtn} onPress={onLogout}>
              <LogOut size={16} color="#FFFFFF" />
              <Text style={styles.logoutBtnText}>Log Out</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      )}

      {/* Minimal 3-Icon Bottom Tab Bar with Curved Center Arch */}
      <CurvedBottomBar
        onCenterPress={onOpenCapture ?? (() => setSnapModalOpen(true))}
        centerAccessibilityLabel="Snap and report spot"
        leftSlot={
          <TouchableOpacity
            style={styles.tabTouch}
            onPress={() => setActiveTab('feed')}
            activeOpacity={0.7}
            accessibilityLabel="Home feed"
          >
            <Home
              size={24}
              color={activeTab === 'feed' ? colors.snapBlue : colors.textSecondary}
              strokeWidth={activeTab === 'feed' ? 2 : 1.75}
            />
          </TouchableOpacity>
        }
        rightSlot={
          <TouchableOpacity
            style={styles.tabTouch}
            onPress={onOpenProfile ?? (() => setActiveTab('profile'))}
            activeOpacity={0.7}
            accessibilityLabel="Profile"
          >
            <UserIcon
              size={24}
              color={activeTab === 'profile' ? colors.snapBlue : colors.textSecondary}
              strokeWidth={activeTab === 'profile' ? 2 : 1.75}
            />
          </TouchableOpacity>
        }
      />

      {/* Full-Screen Camera Capture Modal */}
      <Modal
        visible={snapModalOpen}
        animationType="slide"
        onRequestClose={() => setSnapModalOpen(false)}
      >
        <SafeAreaProvider>
          <SnapCaptureScreen
            token={token}
            onClose={() => setSnapModalOpen(false)}
            onCaptured={handleSpotCaptured}
          />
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
  searchToggleBtn: {
    padding: 4,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.textPrimary,
  },
  feedTabRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  feedTabItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    position: 'relative',
  },
  feedTabText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  feedTabTextActive: {
    color: colors.snapBlue,
  },
  feedTabIndicator: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 2.5,
    backgroundColor: colors.snapBlue,
  },
  errorText: {
    fontSize: 13,
    color: colors.spotCoral,
    paddingHorizontal: 16,
    paddingTop: 8,
    backgroundColor: '#F8FAFC',
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
  },
  feedBackground: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  feedList: {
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
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  cardHeaderText: {
    flex: 1,
  },
  streetTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  cardSubtitle: {
    fontSize: 12.5,
    color: colors.textSecondary,
    marginTop: 2,
  },
  statusPill: {
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  photosRow: {
    flexDirection: 'row',
    gap: 2,
    width: '100%',
  },
  photoBox: {
    flex: 1,
    height: 250,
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
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 12,
  },
  photoTagText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  verificationsText: {
    fontSize: 13.5,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  verificationsTextActive: {
    color: colors.snapBlue,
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
  tabTouch: {
    padding: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
