export type GameState = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

export type GameOverReason = 'OUT_OF_FUEL' | 'HEAD_CRUSH' | null;

export type CoinValue = 5 | 25 | 100 | 500;

export interface CoinItem {
  id: number;
  x: number;
  y: number;
  value: CoinValue;
  collected: boolean;
  phase: number;
}

export interface FuelItem {
  id: number;
  x: number;
  y: number;
  collected: boolean;
  phase: number;
}

export interface GemItem {
  id: number;
  x: number;
  y: number;
  collected: boolean;
  phase: number;
}

export interface SoilCrater {
  x: number;
  yOffset: number;
  radius: number;
  depth: number;
  variant: 'crater' | 'rock';
  rot: number;
}

export interface GrassTuft {
  x: number;
  lean: number;
  scale: number;
  blades: number;
}

export interface WoodenBridge {
  id: number;
  startX: number;
  endX: number;
  leftY: number;
  rightY: number;
  planks: number;
  sag: number; // unloaded resting catenary sag in px
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
  kind: 'dirt' | 'smoke' | 'spark' | 'flame' | 'coin' | 'fuel' | 'gem';
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  subText?: string;
  color: string;
  stroke: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface CloudItem {
  x: number;
  y: number;
  scale: number;
  speed: number;
  puffs: number;
}

export interface ControlState {
  gas: boolean;
  brake: boolean;
  boost: boolean;
}

export interface HudSnapshot {
  state: GameState;
  fuel: number; // 0..100
  coins: number;
  totalCoins: number;
  gems: number;
  totalGems: number;
  distance: number;
  bestDistance: number;
  isNewBest: boolean;
  rpm: number; // 0..1
  boost: number; // 0..1
  boostCharge: number; // 0..100
  boosting: boolean;
  flips: number;
  airBonusTotal: number;
  checkpointBonus: number;
  lastCheckpoint: number;
  gameOverReason: GameOverReason;
  muted: boolean;
  speedKmh: number;
}

export interface PersistedStats {
  totalCoins: number;
  totalGems: number;
  bestDistance: number;
  muted: boolean;
}

export const PIXELS_PER_METER = 18;
