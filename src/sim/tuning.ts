/** Every number worth adjusting while playing. Metres, seconds and metres per second. */
export const TUNING = {
  walkSpeed: 4.2,
  crouchSpeed: 2.1,
  wallSpeed: 1.9,
  wadeSpeed: 2.1,
  radius: 0.32,
  eyeStanding: 1.55,
  eyeCrouched: 0.8,
  health: 100,
  /** Health comes back slowly after this long without being hit. */
  healDelay: 6,
  healRate: 12,

  stepNoise: 4.5,
  metalStepNoise: 7,
  /** Steps in wet boots, even when crouching. */
  wetStepNoise: 3.5,
  valveNoise: 8,
  pebbleNoise: 10,
  pebbleRange: 8,
  shotNoise: 24,
  /** Outdoors, heavy rain shrinks every sound to this share of its reach. */
  rainMuffle: 0.55,
  rainDry: 22,
  rainHeavy: 14,

  startAmmo: 6,
  shotRange: 16,
  aimAssist: 15,

  guardSpeed: 1.9,
  guardLookSpeed: 2.4,
  guardChaseSpeed: 3.7,
  guardSight: 12,
  guardHalfAngle: 32,
  /** A crouched player in ferns is only noticed from this close. */
  fernSight: 1.8,
  /** Seconds that boots stay wet and noisy after leaving the water. */
  wetTime: 10,
  /** Seconds the channel takes to fill or drain. */
  flowTime: 6,
  guardPause: 1.4,
  guardShotRange: 10,
  guardShotEvery: 1.1,
  guardDamage: 20,
  stunTime: 45,
  takedownReach: 1.5,

  cameraSight: 9,
  cameraHalfAngle: 20,
  cameraSwing: 45,
  cameraPeriod: 9,

  /** Seconds out of sight before the alarm is called off. */
  alarmTime: 14,
  /** Guards this close to where the player was seen join the alarm. */
  alarmReach: 26,
};
