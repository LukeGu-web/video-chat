/**
 * Debug overlay: face and object boxes on top of the camera view.
 * Subscribes to the debug store itself so HomeScreen does not re-render on every update.
 */
import React, { useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { usePerceptionDebugStore } from '../../store/perceptionDebugStore';
import { boxToPixels, faceBoxLabel, objectBoxLabel } from '../../capabilities/perception';

const FACE_COLOR = '#2ecc71';
const OBJECT_COLOR = '#f1c40f';

interface BoxProps {
  rect: { left: number; top: number; width: number; height: number };
  color: string;
  label: string;
  fontSize: number;
}

const Box: React.FC<BoxProps> = ({ rect, color, label, fontSize }) => (
  <View style={{ position: 'absolute', ...rect, borderWidth: 1.5, borderColor: color }}>
    <Text
      numberOfLines={1}
      style={{ position: 'absolute', top: 0, left: 0, fontSize, color: '#000', backgroundColor: color }}
    >
      {label}
    </Text>
  </View>
);

export const PerceptionOverlay: React.FC<{ expanded?: boolean }> = ({ expanded }) => {
  const snapshot = usePerceptionDebugStore((s) => s.snapshot);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const onLayout = (e: LayoutChangeEvent) => setSize(e.nativeEvent.layout);
  const fontSize = expanded ? 11 : 7;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents='none' onLayout={onLayout}>
      {snapshot && size.width > 0
        ? (
            <>
              {snapshot.objects.map((o, i) => (
                <Box
                  key={`o${i}`}
                  rect={boxToPixels(o.box, snapshot.position, size.width, size.height)}
                  color={OBJECT_COLOR}
                  label={objectBoxLabel(o)}
                  fontSize={fontSize}
                />
              ))}
              {snapshot.tracks.map((t) => (
                <Box
                  key={`f${t.trackingId}`}
                  rect={boxToPixels(t.box, snapshot.position, size.width, size.height)}
                  color={FACE_COLOR}
                  label={faceBoxLabel(t)}
                  fontSize={fontSize}
                />
              ))}
            </>
          )
        : null}
    </View>
  );
};
