export const WORLD = {
  size: 60, // square city, -30..30
  wallThickness: 1.2,
};

export const PLAYER = {
  walkSpeed: 5.2,
  sneakSpeed: 2.7,
  runSpeed: 7.4,
  radius: 0.45,
  assassinateRange: 1.9,
  assassinateTime: 0.55, // seconds behind a guard
  health: 100,
  detectedDecay: 22, // stealth meter recovery per second
};

export const GUARD = {
  fovDeg: 78,
  viewDistance: 12,
  patrolSpeed: 2.3,
  chaseSpeed: 4.7,
  radius: 0.5,
  detectRate: 42, // stealth meter fill per second when fully exposed
  loseSightTime: 3.2,
  hearingRadius: 6.5, // running player is heard
  count: 9,
};

export const EYE = {
  cost: 120,
  radius: 7.5,
  collectInterval: 1.6, // seconds per follower spawn per eye
  maxFollowersPerEye: 12,
  maxEyes: 4,
  targetFollowers: 40, // win condition
};

export const LEVEL = {
  timeLimit: 300, // seconds
  startingGold: 260,
};

export const ABILITIES = {
  thunder: { name: '五雷正法', key: '1', stunDuration: 6, cooldown: 40, gold: 0, desc: '全屏击晕所有官军 6 秒' },
  swift: { name: '神行符', key: '2', duration: 7, cooldown: 26, gold: 0, desc: '移速翻倍并隐身 7 秒' },
  gold: { name: '增金', key: '3', amount: 1000, cooldown: 0, gold: 0, desc: '+1000 游戏金币' },
  summon: { name: '黄巾力士卷轴', key: '4', cooldown: 45, gold: 0, desc: '召唤一个自动攻击的友方力士' },
  staff: { name: '九节杖', key: '5', rangeMul: 1.9, speedMul: 0.5, cooldown: 30, gold: 0, desc: '暗杀范围与速度大幅提升' },
};

export type GuardState = 'patrol' | 'suspicious' | 'chase' | 'stunned' | 'dead';

export type Vec2 = { x: number; z: number };
