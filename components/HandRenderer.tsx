// FIX: Add a triple-slash directive to explicitly include @react-three/fiber's
// type definitions. This helps TypeScript recognize R3F's JSX elements like <mesh>,
// <sphereGeometry>, etc., when the environment configuration doesn't pick them up automatically.
/// <reference types="@react-three/fiber" />
import React from 'react';
import { Canvas } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import * as THREE from 'three';

// This is a workaround because the CDN build of @mediapipe/hands
// does not export HAND_CONNECTIONS as a named ES module export.
// The value is taken directly from the library's source code.
const HAND_CONNECTIONS: [number, number][] = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20],
    [0, 17]
];

interface HandRendererProps {
  landmarks: any[] | null;
  width: number;
  height: number;
}

const HandSkeleton: React.FC<HandRendererProps> = ({ landmarks, width, height }) => {
  if (!landmarks || landmarks.length === 0 || width === 0 || height === 0) {
    return null;
  }

  const points = landmarks.map(
    (lm) =>
      new THREE.Vector3(
        (0.5 - lm.x) * width, // Flip horizontally
        (0.5 - lm.y) * height,
        -lm.z * width // Scale Z by width for depth perception
      )
  );

  return (
    <>
      {HAND_CONNECTIONS.map(([start, end], i) => (
        <Line
          key={i}
          points={[points[start], points[end]]}
          color={'#06b6d4'}
          lineWidth={10}
          dashed={false}
        />
      ))}
      {points.map((point, i) => (
        <mesh key={i} position={point}>
          <sphereGeometry args={[6, 16, 16]} />
          <meshBasicMaterial color={'#67e8f9'} transparent opacity={0.8} />
        </mesh>
      ))}
    </>
  );
};

export const HandRenderer: React.FC<HandRendererProps> = ({ landmarks, width, height }) => {
  return (
    <Canvas
      orthographic
      camera={{
        position: [0, 0, 1000],
        left: -width / 2,
        right: width / 2,
        top: height / 2,
        bottom: -height / 2,
        near: 0.1,
        far: 2000,
      }}
      style={{ background: 'transparent' }}
    >
      <ambientLight intensity={0.5} />
      <pointLight position={[0, 0, 100]} />
      <HandSkeleton landmarks={landmarks} width={width} height={height} />
    </Canvas>
  );
};
