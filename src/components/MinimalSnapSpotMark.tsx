import React from 'react';
import Svg, { Path, Rect, Circle, Line } from 'react-native-svg';

interface MinimalSnapSpotMarkProps {
  width?: number;
  height?: number;
}

/** Minimal camera-and-pin brand mark for SnapSpot auth screens. */
export default function MinimalSnapSpotMark({
  width = 72,
  height = 60,
}: MinimalSnapSpotMarkProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 120 100">
      <Path
        d="M22 30 H34 L41 20 H69 L76 30 H88 C94.6 30 100 35.4 100 42 V74 C100 80.6 94.6 86 88 86 H68 M42 86 H22 C15.4 86 10 80.6 10 74 V42 C10 35.4 15.4 30 22 30"
        fill="none"
        stroke="#1E293B"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Line
        x1="24"
        y1="23"
        x2="32"
        y2="23"
        stroke="#1E293B"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <Rect x="82" y="39" width="8" height="5" rx="2" fill="#1E293B" />
      <Line x1="103" y1="22" x2="103" y2="14" stroke="#1E293B" strokeWidth="4" strokeLinecap="round" />
      <Line x1="109" y1="26" x2="115" y2="20" stroke="#1E293B" strokeWidth="4" strokeLinecap="round" />
      <Line x1="111" y1="33" x2="118" y2="33" stroke="#1E293B" strokeWidth="4" strokeLinecap="round" />
      <Path
        d="M55 40 C42.8 40 33 49.8 33 62 C33 77.2 52 94.5 53.8 96.1 C54.5 96.7 55.5 96.7 56.2 96.1 C58 94.5 77 77.2 77 62 C77 49.8 67.2 40 55 40 Z"
        fill="#FF4D26"
      />
      <Circle cx="55" cy="61" r="10.5" fill="#FFFFFF" />
      <Circle cx="55" cy="61" r="5.5" fill="#1E293B" />
    </Svg>
  );
}
