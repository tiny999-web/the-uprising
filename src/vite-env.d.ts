/// <reference types="vite/client" />

interface ThreeGameDiagnostics {
  frame: number;
  phase: string;
  gold: number;
  believers: number;
  eyes: number;
  health: number;
  timeLeft: number;
  fps: number;
  guardsAlive: number;
  allies: number;
  player: {
    position: { x: number; y: number; z: number };
    speed: number;
  };
  renderer: {
    calls: number;
    triangles: number;
    geometries: number;
    textures: number;
  };
  canvas: {
    clientWidth: number;
    clientHeight: number;
    width: number;
    height: number;
    dpr: number;
  };
  eyeSpots: Array<{ x: number; z: number; taken: boolean }>;
  guards: Array<{ x: number; z: number; state: string; dead: boolean }>;
}

interface UprisingQA {
  teleport(x: number, z: number): void;
  placeEyeNearest(): void;
  grantFollowers(n: number): void;
  addGold(n: number): void;
  state(): {
    phase: string;
    believers: number;
    eyes: number;
    gold: number;
    health: number;
    timeLeft: number;
  };
}

interface Window {
  __THREE_GAME_DIAGNOSTICS__?: ThreeGameDiagnostics;
  __UPRISING_QA__?: UprisingQA;
  __UPRISING_SCENE__?: unknown;
}
