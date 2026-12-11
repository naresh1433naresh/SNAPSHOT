import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import { MapPin, RotateCcw, Send, X } from 'lucide-react-native';
import { createSpot, updateSpotStatus, uploadSpotPhoto } from '../services/api';
import { colors } from '../theme/colors';
import type { Spot, SpotCategory } from '../types/auth';

interface SnapCaptureScreenProps {
  token: string;
  onClose: () => void;
  onCaptured: (spot: Spot) => void;
  completionSpot?: Spot;
}

interface IssueOption {
  id: 'POTHOLE' | 'GARBAGE' | 'STREETLIGHT';
  label: string;
  category: SpotCategory;
}

interface GpsSnapshot {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  areaLabel: string;
}

interface CapturedPhotoData {
  uri: string;
  width: number;
  height: number;
  base64?: string;
  exifJson?: string;
  capturedAt: string;
}

const ISSUE_OPTIONS: IssueOption[] = [
  { id: 'POTHOLE', label: 'Pothole', category: 'ROAD' },
  { id: 'GARBAGE', label: 'Garbage', category: 'SANITATION' },
  { id: 'STREETLIGHT', label: 'Streetlight', category: 'LIGHTING' },
];

async function fetchExactGps(
  cachedSnapshot: GpsSnapshot | null = null,
): Promise<GpsSnapshot | null> {
  const { status } = await Location.getForegroundPermissionsAsync();
  if (status !== 'granted') {
    const requested = await Location.requestForegroundPermissionsAsync();
    if (requested.status !== 'granted') {
      return null;
    }
  }

  let position: Location.LocationObject | null = null;
  try {
    position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Highest,
    });
  } catch {
    position = await Location.getLastKnownPositionAsync();
  }

  if (!position) {
    return null;
  }

  const { latitude, longitude, accuracy } = position.coords;
  const approxAcc = typeof accuracy === 'number' ? Number(accuracy.toFixed(1)) : null;

  // Reuse cached reverse-geocoded street label if user moved less than ~25m.
  if (
    cachedSnapshot &&
    Math.abs(cachedSnapshot.latitude - latitude) < 0.00022 &&
    Math.abs(cachedSnapshot.longitude - longitude) < 0.00022
  ) {
    return {
      latitude,
      longitude,
      accuracy: approxAcc,
      areaLabel: cachedSnapshot.areaLabel,
    };
  }

  let areaLabel = `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;

  try {
    const places = await Location.reverseGeocodeAsync({ latitude, longitude });
    if (places.length > 0) {
      const p = places[0];
      const formatted = [p.street || p.name || p.district, p.city || p.subregion]
        .filter(Boolean)
        .join(', ');
      if (formatted) {
        areaLabel = formatted;
      }
    }
  } catch {
    // Keep coordinate fallback when reverse geocoding is unavailable.
  }

  return {
    latitude,
    longitude,
    accuracy: approxAcc,
    areaLabel,
  };
}

export default function SnapCaptureScreen({
  token,
  onClose,
  onCaptured,
  completionSpot,
}: SnapCaptureScreenProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);

  const [selectedIssue, setSelectedIssue] = useState<IssueOption>(ISSUE_OPTIONS[0]);
  const [gpsLabel, setGpsLabel] = useState('Locating...');
  const [gpsSnapshot, setGpsSnapshot] = useState<GpsSnapshot | null>(null);
  const [capturedPhoto, setCapturedPhoto] = useState<CapturedPhotoData | null>(null);
  const [note, setNote] = useState('');
  const [capturing, setCapturing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function lockInitialGps() {
      try {
        const snapshot = await fetchExactGps();
        if (!active) {
          return;
        }
        if (!snapshot) {
          setGpsLabel('GPS Permission Off');
          return;
        }
        setGpsSnapshot(snapshot);
        setGpsLabel(snapshot.areaLabel);
      } catch {
        if (active) {
          setGpsLabel('GPS Unavailable');
        }
      }
    }

    lockInitialGps();
    return () => {
      active = false;
    };
  }, []);

  const handleCapture = async () => {
    if (!cameraRef.current || capturing) {
      return;
    }

    try {
      setError(null);
      setCapturing(true);

      // Fetch exact GPS location and full image data simultaneously when shutter is pressed.
      const [photo, exactGps] = await Promise.all([
        cameraRef.current.takePictureAsync({
          quality: 0.8,
          exif: true,
          base64: true,
          skipProcessing: false,
        }),
        fetchExactGps(gpsSnapshot).catch(() => null),
      ]);

      const resolvedGps = exactGps ?? gpsSnapshot;
      if (resolvedGps) {
        setGpsSnapshot(resolvedGps);
        setGpsLabel(resolvedGps.areaLabel);
      }

      if (photo?.uri) {
        const exifJson = photo.exif ? JSON.stringify(photo.exif) : undefined;
        setCapturedPhoto({
          uri: photo.uri,
          width: photo.width,
          height: photo.height,
          base64: photo.base64,
          exifJson,
          capturedAt: new Date().toISOString(),
        });
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to capture photo and GPS data.');
    } finally {
      setCapturing(false);
    }
  };

  const handleSubmit = async () => {
    if (!capturedPhoto || submitting) {
      return;
    }

    try {
      setError(null);
      setSubmitting(true);

      let uploadedUrl: string | undefined;
      let imageSizeBytes: number | undefined;
      let imageMimeType: string | undefined;

      try {
        const uploaded = await uploadSpotPhoto(token, capturedPhoto.uri);
        uploadedUrl = uploaded.path;
        imageSizeBytes = uploaded.size_bytes;
        imageMimeType = uploaded.mime_type;
      } catch (uploadErr) {
        if (!capturedPhoto.base64) {
          throw uploadErr;
        }
      }

      if (completionSpot) {
        const resolved = await updateSpotStatus(
          token,
          completionSpot.id,
          'RESOLVED',
          note.trim() || `Completion photo uploaded for ${completionSpot.street_title}.`,
          uploadedUrl,
          uploadedUrl ? undefined : capturedPhoto.base64,
        );
        onCaptured(resolved);
        return;
      }

      const areaText =
        gpsSnapshot?.areaLabel ||
        (gpsLabel === 'Locating...' || gpsLabel.startsWith('GPS ')
          ? 'Current Location'
          : gpsLabel);

      const created = await createSpot(token, {
        title: `${selectedIssue.label} — ${areaText}`,
        description:
          note.trim() ||
          `${selectedIssue.label} issue snapped and GPS-locked at ${areaText}.`,
        category: selectedIssue.category,
        address: areaText,
        latitude: gpsSnapshot?.latitude,
        longitude: gpsSnapshot?.longitude,
        gps_accuracy: gpsSnapshot?.accuracy ?? undefined,
        captured_at: capturedPhoto.capturedAt,
        photo_uri: uploadedUrl,
        photo_base64: uploadedUrl ? undefined : capturedPhoto.base64,
        image_width: capturedPhoto.width,
        image_height: capturedPhoto.height,
        image_mime_type: imageMimeType ?? 'image/jpeg',
        image_size_bytes: imageSizeBytes,
        image_exif_json: capturedPhoto.exifJson,
      });

      onCaptured(created);
    } catch (err: any) {
      setError(err?.message || 'Failed to save spot.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!permission) {
    return (
      <SafeAreaView style={styles.darkContainer} edges={['top', 'bottom']}>
        <ActivityIndicator size="large" color={colors.spotCoral} />
      </SafeAreaView>
    );
  }

  if (!permission.granted) {
    return (
      <SafeAreaView style={styles.permissionContainer} edges={['top', 'bottom']}>
        <TouchableOpacity style={styles.permissionClose} onPress={onClose}>
          <X size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.permissionTitle}>Camera Access Needed</Text>
        <Text style={styles.permissionSub}>
          Allow SnapSpot to use your camera to capture and GPS-lock civic issues.
        </Text>
        <TouchableOpacity style={styles.permissionBtn} onPress={requestPermission}>
          <Text style={styles.permissionBtnText}>Allow Camera</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  if (capturedPhoto) {
    const exactCoordsText = gpsSnapshot
      ? `${gpsSnapshot.latitude.toFixed(5)}, ${gpsSnapshot.longitude.toFixed(5)}${
          gpsSnapshot.accuracy ? ` (±${gpsSnapshot.accuracy}m)` : ''
        }`
      : 'GPS coordinates unavailable';

    return (
      <SafeAreaView style={styles.darkContainer} edges={['top', 'bottom']}>
        <Image
          source={{ uri: capturedPhoto.uri }}
          style={styles.previewImage}
          resizeMode="cover"
        />

        {/* Top Bar */}
        <View style={styles.topOverlay}>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <X size={24} color="#FFFFFF" strokeWidth={2.2} />
          </TouchableOpacity>
          <View style={styles.gpsPill}>
            <MapPin size={14} color={colors.spotCoral} fill={colors.spotCoral} />
            <Text style={styles.gpsPillText} numberOfLines={1}>
              GPS LOCK • {gpsLabel}
            </Text>
          </View>
          <View style={styles.topSpacer} />
        </View>

        {/* Bottom Confirmation Card */}
        <View style={styles.previewBottomSheet}>
          <View style={styles.previewBadgeRow}>
            <View style={styles.selectedCategoryPill}>
              <Text style={styles.categoryTextActive}>
                {completionSpot ? `After • ${completionSpot.street_title}` : selectedIssue.label}
              </Text>
            </View>
            <Text style={styles.captureMetaChip}>
              {capturedPhoto.width}×{capturedPhoto.height}
            </Text>
          </View>

          <Text style={styles.exactGpsText}>
            Exact GPS: {exactCoordsText}
          </Text>

          <TextInput
            style={styles.noteInput}
            placeholder={
              completionSpot
                ? 'Add completion note (optional)'
                : `Add note about this ${selectedIssue.label.toLowerCase()} (optional)`
            }
            placeholderTextColor="#94A3B8"
            value={note}
            onChangeText={setNote}
          />

          {error ? <Text style={styles.errorBanner}>{error}</Text> : null}

          <View style={styles.previewActions}>
            <TouchableOpacity
              style={styles.retakeBtn}
              onPress={() => {
                setCapturedPhoto(null);
                setError(null);
              }}
              disabled={submitting}
            >
              <RotateCcw size={18} color="#FFFFFF" />
              <Text style={styles.retakeText}>Retake</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.submitSpotBtn, submitting && styles.disabledBtn]}
              onPress={handleSubmit}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Send size={16} color="#FFFFFF" />
                  <Text style={styles.submitSpotText}>
                    {completionSpot ? 'Mark Resolved' : 'Submit Spot'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.darkContainer}>
      <CameraView ref={cameraRef} style={styles.camera} facing="back">
        <SafeAreaView style={styles.cameraOverlay} edges={['top', 'bottom']}>
          {/* Top Bar: Close X + GPS LOCK pill */}
          <View style={styles.topOverlay}>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityLabel="Close camera"
            >
              <X size={24} color="#FFFFFF" strokeWidth={2.2} />
            </TouchableOpacity>

            <View style={styles.gpsPill}>
              <MapPin size={14} color={colors.spotCoral} fill={colors.spotCoral} />
              <Text style={styles.gpsPillText} numberOfLines={1}>
                GPS LOCK • {gpsLabel}
              </Text>
            </View>

            <View style={styles.topSpacer} />
          </View>

          {/* Center Viewfinder Brackets */}
          <View style={styles.reticleContainer} pointerEvents="none">
            <View style={styles.reticleBox}>
              <View style={[styles.corner, styles.cornerTL]} />
              <View style={[styles.corner, styles.cornerTR]} />
              <View style={[styles.corner, styles.cornerBL]} />
              <View style={[styles.corner, styles.cornerBR]} />
            </View>
          </View>

          {/* Bottom Controls: Issue Pills + Coral Shutter */}
          <View style={styles.bottomControls}>
            {error ? <Text style={styles.errorBanner}>{error}</Text> : null}

            {completionSpot ? (
              <View style={styles.completionTargetPill}>
                <Text style={styles.categoryTextActive} numberOfLines={1}>
                  After Photo • {completionSpot.street_title}
                </Text>
              </View>
            ) : (
              <View style={styles.categoryPillRow}>
                {ISSUE_OPTIONS.map((option) => {
                  const active = selectedIssue.id === option.id;
                  return (
                    <TouchableOpacity
                      key={option.id}
                      style={[
                        styles.categoryPill,
                        active ? styles.categoryPillActive : styles.categoryPillInactive,
                      ]}
                      onPress={() => setSelectedIssue(option)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.categoryText,
                          active && styles.categoryTextActive,
                        ]}
                      >
                        {option.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            <TouchableOpacity
              style={styles.shutterOuter}
              onPress={handleCapture}
              disabled={capturing}
              activeOpacity={0.8}
              accessibilityLabel="Capture spot photo"
            >
              <View style={styles.shutterInner}>
                {capturing ? <ActivityIndicator color="#FFFFFF" /> : null}
              </View>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </CameraView>
    </View>
  );
}

const styles = StyleSheet.create({
  darkContainer: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'center',
  },
  camera: {
    flex: 1,
  },
  cameraOverlay: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topOverlay: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  closeBtn: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
  topSpacer: {
    width: 36,
  },
  gpsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '76%',
    backgroundColor: 'rgba(30, 41, 59, 0.85)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  gpsPillText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  reticleContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  reticleBox: {
    width: 240,
    height: 220,
    position: 'relative',
  },
  corner: {
    position: 'absolute',
    width: 36,
    height: 36,
    borderColor: '#FFFFFF',
  },
  cornerTL: {
    top: 0,
    left: 0,
    borderTopWidth: 2.5,
    borderLeftWidth: 2.5,
    borderTopLeftRadius: 10,
  },
  cornerTR: {
    top: 0,
    right: 0,
    borderTopWidth: 2.5,
    borderRightWidth: 2.5,
    borderTopRightRadius: 10,
  },
  cornerBL: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 2.5,
    borderLeftWidth: 2.5,
    borderBottomLeftRadius: 10,
  },
  cornerBR: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 2.5,
    borderRightWidth: 2.5,
    borderBottomRightRadius: 10,
  },
  bottomControls: {
    alignItems: 'center',
    paddingBottom: 30,
    paddingHorizontal: 16,
    gap: 22,
  },
  categoryPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  completionTargetPill: {
    backgroundColor: 'rgba(0, 102, 255, 0.9)',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 20,
    maxWidth: '90%',
  },
  categoryPill: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 20,
  },
  categoryPillActive: {
    backgroundColor: colors.snapBlue,
  },
  categoryPillInactive: {
    backgroundColor: 'rgba(30, 41, 59, 0.78)',
  },
  categoryText: {
    color: '#E2E8F0',
    fontSize: 14,
    fontWeight: '600',
  },
  categoryTextActive: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  shutterOuter: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.25)',
  },
  shutterInner: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: colors.spotCoral,
    justifyContent: 'center',
    alignItems: 'center',
  },
  permissionContainer: {
    flex: 1,
    backgroundColor: '#0F172A',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  permissionClose: {
    position: 'absolute',
    top: 20,
    left: 20,
    padding: 8,
  },
  permissionTitle: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 8,
  },
  permissionSub: {
    color: '#94A3B8',
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 24,
  },
  permissionBtn: {
    backgroundColor: colors.snapBlue,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 10,
  },
  permissionBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  previewImage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  previewBottomSheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    padding: 20,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    gap: 12,
  },
  previewBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectedCategoryPill: {
    backgroundColor: colors.snapBlue,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
  },
  captureMetaChip: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '600',
  },
  exactGpsText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '500',
  },
  noteInput: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: '#FFFFFF',
    fontSize: 14,
  },
  previewActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 4,
  },
  retakeBtn: {
    flex: 1,
    height: 48,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  retakeText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  submitSpotBtn: {
    flex: 1.4,
    height: 48,
    borderRadius: 10,
    backgroundColor: colors.spotCoral,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  submitSpotText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  disabledBtn: {
    opacity: 0.7,
  },
  errorBanner: {
    color: '#FCA5A5',
    fontSize: 13,
    textAlign: 'center',
  },
});
