import * as THREE from 'three';

export interface TreeConfig {
  colors: {
    emerald: THREE.Color;
    gold: THREE.Color;
    red: THREE.Color;
    brown: THREE.Color;
  };
  settings: {
    particleCount: number;
    branchLayers: number;
    sphereCount: number;
    giftCount: number;
    photoSize: number;
  };
}

export interface AppInternalState {
  mode: 'FORMED' | 'CHAOS';
  rotationY: number;
  scale: number;
  targetRotationY: number;
  targetScale: number;
  handDetected: boolean;
  photoMode: boolean;
  activePhoto: number;
  photoSwitchCooldown: number;
}

export type StatusColor = '#D4AF37' | '#0f0' | '#f00' | '#00d5ff' | 'red';

export interface UIStatus {
  text: string;
  color: StatusColor;
}
