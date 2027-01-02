export type ArchetypeId = 'barrage' | 'cascade' | 'swarm' | 'verdict';

export type SubArchetypeId =
  | 'discard'
  | 'swap'
  | 'growth'
  | 'point_stack'
  | 'resurrect'
  | 'weapon'
  | 'backstab'
  | 'chain'
  | 'magazine'
  | 'synthesis'
  | 'overdraw'
  | 'last_shot';

export type PlayMode =
  | 'RAPID_WEAVE'
  | 'INSTANT_CHAIN'
  | 'DEPLOY_COMMAND'
  | 'CHARGE_VERDICT';

export type CardLifecycle = 'ANCHORED' | 'STANDARD' | 'EPHEMERAL' | 'SPECIAL';

export type CardCategory =
  | 'ATTACK_MOD'
  | 'DIRECT_STRIKE'
  | 'STAT_SURVIVE'
  | 'BUFF_LAW'
  | 'SUMMON'
  | 'GENERATOR'
  | 'TACTICAL'
  | 'CURSE_DEBUFF';

export type SpecialCardRule =
  | 'AUTO_ON_DRAW'
  | 'PASSIVE_IN_HAND'
  | 'BLOOD_PACT'
  | 'ECHO_REPEAT'
  | 'ONLY_IN_BULLET_TIME'
  | 'CHARGE_ON_KILL'
  | 'SHIELD_BREAK_AUTO'
  /** @deprecated Compatibility alias for canonical `SHIELD_BREAK_AUTO`. */
  | 'AUTO_ON_SHIELD_BREAK'
  | 'SHATTER_ON_DEPLETE'
  | 'TRIGGER_ON_EXPIRE'
  | 'COPY_LAST_PLAYED'
  | 'STREAK_FREE'
  | 'LAST_SHOT_AMPLIFY'
  | 'HAND_DUMP';

export type CardRarity = 'common' | 'rare' | 'epic' | 'law' | 'curse';

export type BulletRole =
  | 'primer'
  | 'accelerator'
  | 'finisher'
  | 'stabilizer'
  | 'reorder';

export interface CardBallistics {
  bulletRole: BulletRole;
  /** Relative caliber mass (0.5 light .. 2.0 heavy) driving audio weight and impact feel. */
  caliberWeight: number;
  /** Recoil kickback velocity impulse applied opposite to aim direction. */
  recoilKick: number;
  /** Barrel heat added when firing this round (0..45). */
  heatLoad: number;
  /** Additional spread bloom degrees added by firing this round. */
  bloomDeg: number;
  /** Soft chamber recovery beat (seconds) added after firing this round. */
  recoveryDelaySec: number;
  /** Optional heat vented by stabilizer rounds. */
  heatVent?: number;
  /** Optional spread bloom tightened by stabilizer rounds. */
  bloomTightenDeg?: number;
  /** If true, cancels recoil kickback on the next heavy round. */
  cancelNextRecoil?: boolean;
  /** If true, rotates the back card of hand into chamber slot 1 after firing. */
  rotateBackToFront?: boolean;
  /** Optional projectile speed multiplier granted to the next round. */
  nextSpeedMul?: number;
  /** Optional recovery delay scale (<1 speeds up cycling) granted to the next round. */
  nextRecoveryScale?: number;
  /** Optional homing bonus granted to the next round. */
  nextHomingBonus?: number;
  /** Optional rebound punch stacks added for the next finisher. */
  reboundStackBonus?: number;
}

export interface MagazineState {
  barrelHeat: number;
  maxHeat: number;
  spreadBloomDeg: number;
  recoilImpulse: number;
  recoilVelX: number;
  recoilVelY: number;
  chamberDelayRemaining: number;
  lastBulletRole: BulletRole | null;
  comboTier: number;
  comboTimer: number;
  comboDamageMul: number;
  nextRoundSpeedMul: number;
  nextRoundDamageMul: number;
  nextRoundHomingBonus: number;
  nextRoundRecoveryScale: number;
  nextRoundRecoilCancel: boolean;
  reboundStack: number;
}

export type GameMode = 'campaign' | 'endless';

export type GameEventName =
  | 'onAttack'
  | 'onProjectileHit'
  | 'onProjectileBounce'
  | 'onProjectileSplit'
  | 'onKill'
  | 'onCardPlay'
  | 'onCardGenerated'
  | 'onCardExhausted'
  | 'onCardExpired'
  | 'onCardDepleted'
  | 'onCardOverdraw'
  | 'onCardSynthesized'
  | 'onCascadeTier'
  | 'onSummonSpawn'
  | 'onSummonChainDetonate'
  | 'onDodge'
  | 'onBulletTimeEnter'
  | 'onPerfectBulletTime'
  | 'onRoomClear'
  | 'onCardDiscarded'
  | 'onChamberSwapped'
  | 'onChamberRotated'
  | 'onSequenceCombo'
  | 'onLastCardPlayed'
  | 'onHandEmpty'
  | 'onCardGrowth'
  | 'onPointsSpent';

export type SequenceHookId =
  | 'eject_shrapnel_casing'
  | 'discard_vent_capacitor'
  | 'shell_recycler_loader'
  | 'scrap_salvo_primer'
  | 'hot_brass_overload'
  | 'ejection_magnet_coil'
  | 'jettison_rail_slug'
  | 'law_of_spent_brass'
  | 'tactical_slide_swap'
  | 'chamber_index_pulse'
  | 'parity_flip_barrel'
  | 'kinetic_rack_shift'
  | 'twin_chamber_sync'
  | 'revolver_spin_gambit'
  | 'breach_order_breaker'
  | 'law_of_chamber_order'
  | 'seq_spark_relay'
  | 'cadence_link_bolt'
  | 'triad_resonance_arc'
  | 'odd_chamber_amplifier'
  | 'even_chamber_stabilizer'
  | 'domino_tracer_round'
  | 'crescendo_rail_finale'
  | 'law_of_unbroken_cadence';

export interface Vec2 {
  x: number;
  y: number;
}

export interface ProjectileEffectSpec {
  count: number;
  damageMul: number;
  speed: number;
  spreadDeg: number;
  radius: number;
  pierce?: number;
  bounces?: number;
  splitCount?: number;
  homing?: number;
  orbitSec?: number;
  delayDetonateSec?: number;
  isLaser?: boolean;
  maxAge?: number;
  aoeRadius?: number;
  flankCurve?: boolean;
  applyRearVulnerableMul?: number;
  applyRearVulnerableSec?: number;
  spriteId: string;
}

export type WeaponStanceId =
  | 'shotgun'
  | 'railgun'
  | 'gatling'
  | 'sniper'
  | 'plasma_cannon'
  | 'blade_gun'
  | 'ricochet_carbine'
  | 'mortar';

export interface WeaponStanceSpec {
  stanceId: WeaponStanceId;
  name: string;
  projectileCount: number;
  damageMul: number;
  speed: number;
  spreadDeg: number;
  progressiveSpreadDeg?: number;
  maxProgressiveSpreadDeg?: number;
  radius: number;
  fireIntervalMul: number;
  recoilImpulse: number;
  pierce?: number;
  bounces?: number;
  splitCount?: number;
  homing?: number;
  critChanceAdd?: number;
  critMulAdd?: number;
  maxAge?: number;
  delayDetonateSec?: number;
  aoeRadius?: number;
  isLaser?: boolean;
  hybridSlashRadius?: number;
  hybridSlashDamageMul?: number;
  spriteId: string;
}

export interface ActiveWeaponStance {
  spec: WeaponStanceSpec;
  sustainedShots: number;
  idleTimer: number;
}

export interface BackstabEffectSpec {
  kind:
    | 'blink_behind'
    | 'spine_rend'
    | 'cloak_pivot'
    | 'ambush_mark';
  radius: number;
  power: number;
  durationSec?: number;
  vulnerableMul?: number;
  slowMul?: number;
  chainDamageMul?: number;
}

export interface ReviveSummonEffectSpec {
  kind:
    | 'necro_rebuild'
    | 'martyr_detonate'
    | 'soul_link'
    | 'phantom_turret'
    | 'graveyard_rally'
    | 'drone_resurgence'
    | 'echo_harvest'
    | 'undying_swarm';
  maxRevive?: number;
  damageMul?: number;
  hpMul?: number;
  radius?: number;
  durationSec?: number;
  energyPerEcho?: number;
  bulletTimePerEcho?: number;
  fireRatePerEcho?: number;
  charges?: number;
  spriteId?: string;
}

export interface FallenSummonRecord {
  summonType: SummonEntity['summonType'];
  maxHp: number;
  damageMul: number;
  fireInterval: number;
  maxTtl: number;
  inheritMods: boolean;
  spriteId: string;
  x: number;
  y: number;
  fallenAtSec: number;
  reason: 'expired' | 'destroyed' | 'detonated';
}

export interface AttackModEffectSpec {
  durationSec: number;
  bonusProjectiles?: number;
  spreadDeg?: number;
  bounceAdd?: number;
  pierceAdd?: number;
  splitAdd?: number;
  critChanceAdd?: number;
  critMulAdd?: number;
  damageMul?: number;
  inheritToSummons?: boolean;
}

export interface DirectStrikeEffectSpec {
  kind: 'chain_lightning' | 'meteor_aoe' | 'execute_beam';
  damageMul: number;
  radius: number;
  targets?: number;
}

export interface StatSurviveEffectSpec {
  baseDamageAdd?: number;
  maxHpAdd?: number;
  heal?: number;
  shield?: number;
}

export interface DebuffEnemiesEffectSpec {
  radius: number;
  vulnerableMul?: number;
  slowMul?: number;
  burnDps?: number;
  durationSec: number;
}

export interface BuffLawEffectSpec {
  durationSec: number;
  shield?: number;
  heal?: number;
  fireRateMul?: number;
  moveSpeedMul?: number;
  critChanceAdd?: number;
  critMulAdd?: number;
  damageMul?: number;
  btDrainMul?: number;
  btGainMul?: number;
  lifesteal?: number;
  exhaustToDamage?: number;
  autoChainNext?: boolean;
  rearCritGuaranteed?: boolean;
  rearCritMulAdd?: number;
  nextRearVolleyMul?: number;
  soulLinkPerEchoMul?: number;
  onHitGenerate?: {
    cardId: string;
    chance?: number;
    count?: number;
    cooldownSec?: number;
  };
  volatileOverdrawDamageMul?: number;
  emptyHandGenerateCardId?: string;
}

export interface SummonEffectSpec {
  summonType: 'turret' | 'kamikaze' | 'drone' | 'mirror_clone' | 'decoy';
  count: number;
  hp: number;
  damageMul: number;
  fireInterval: number;
  durationSec: number;
  inheritMods: boolean;
  spriteId: string;
}

export interface GenerateCardEffectSpec {
  cardId: string;
  count: number;
  toHand?: boolean;
  upgradeBonus?: number;
}

export interface TacticalEffectSpec {
  kind:
    | 'blink_slash'
    | 'black_hole'
    | 'time_shield'
    | 'clear_bullets'
    | 'discharge_verdict';
  radius: number;
  power: number;
  durationSec?: number;
}

export interface VerdictChargeEffectSpec {
  stacks: number;
  multPerStack: number;
}

export interface PassiveHandAuraSpec {
  damageMul?: number;
  critChanceAdd?: number;
  moveSpeedMul?: number;
  btGainMul?: number;
}

export interface HandDumpEffectSpec {
  mode: 'discard' | 'auto_cast';
  maxCards?: number;
  damageMulPerCard?: number;
  gainEnergyPerCard?: number;
  gainBulletTimePerCard?: number;
}

export interface LastShotAmplifyEffectSpec {
  baseMul: number;
  perStreakBonus: number;
  maxStreakMul?: number;
  loopCardId?: string;
}

export interface CardGrowthEffectSpec {
  target: 'self' | 'hand_all' | 'hand_random' | 'deck_random' | 'growth_tagged';
  stacks: number;
  maxStacks?: number;
  /** Optional kill-triggered passive growth while this card is in hand. */
  growOnKill?: number;
  /** Optional shield gained per current growth stack on the played card. */
  shieldPerStack?: number;
}

export interface SpendPointEffectSpec {
  /** Maximum stacks to spend from the player's spendable verdict stack pool. */
  maxSpend: number;
  /** Minimum stacks required before spending triggers (defaults to 1). */
  minSpend?: number;
  /** Bonus damage multiplier added per spent stack (e.g. 0.25 => +25% per stack). */
  damageMulPerPoint?: number;
  /** Shield gained per spent stack. */
  shieldPerPoint?: number;
  /** Energy refunded per spent stack. */
  energyPerPoint?: number;
  /** Cards drawn per N spent stacks (rounded down, capped at 3). */
  drawPerPoints?: number;
  /** Growth stacks infused into a random hand card per spent stack. */
  growthPerPoint?: number;
}

export interface CardEffectBundle {
  fireProjectile?: ProjectileEffectSpec;
  addAttackMod?: AttackModEffectSpec;
  directStrike?: DirectStrikeEffectSpec;
  statSurvive?: StatSurviveEffectSpec;
  debuffEnemies?: DebuffEnemiesEffectSpec;
  addBuffLaw?: BuffLawEffectSpec;
  spawnSummon?: SummonEffectSpec;
  generateCard?: GenerateCardEffectSpec;
  drawCards?: number;
  gainEnergy?: number;
  gainBulletTime?: number;
  rechargeStandardUses?: number;
  tactical?: TacticalEffectSpec;
  verdictCharge?: VerdictChargeEffectSpec;
  selfDamage?: number;
  setWeaponStance?: WeaponStanceSpec;
  backstabAction?: BackstabEffectSpec;
  reviveSummon?: ReviveSummonEffectSpec;
  handDump?: HandDumpEffectSpec;
  lastShotAmplify?: LastShotAmplifyEffectSpec;
  cardGrowth?: CardGrowthEffectSpec;
  spendPoints?: SpendPointEffectSpec;
}

export interface CardDef {
  id: string;
  name: string;
  nameEn: string;
  lifecycle: CardLifecycle;
  category: CardCategory;
  archetype: ArchetypeId | 'universal';
  /** Optional secondary playstyle tag for sub-archetype synergy and reward affinity. */
  subArchetype?: SubArchetypeId;
  rarity: CardRarity;
  cost: number;
  cooldownSec?: number;
  /** Standard cards carry finite uses; null/omitted on Anchored (unlimited). */
  maxUses?: number;
  /** Ephemeral cards expire after N subsequent card plays if unused. */
  expireInPlays?: number;
  /** Special cards carry unique usage/trigger rules. */
  specialRule?: SpecialCardRule;
  bloodCost?: number;
  killChargeRequired?: number;
  streakRequired?: number;
  passiveAura?: PassiveHandAuraSpec;
  spriteId: string;
  description: string;
  tags: string[];
  effects: CardEffectBundle;
  /** Optional declarative reactive effect bundle fired when a STANDARD or SPECIAL card depletes its final use (no specialRule required). */
  onDepleteEffects?: CardEffectBundle;
  /** Optional declarative fallback effect bundle fired when an EPHEMERAL or SPECIAL card expires via play countdown (no specialRule required). */
  onExpireEffects?: CardEffectBundle;
  /** Optional reactive effect bundle fired when card is manually discarded from magazine. */
  onDiscardEffects?: CardEffectBundle;
  /** Optional volatile payload bundle fired when this card is overdrawn at full hand capacity. */
  onOverdrawEffects?: CardEffectBundle;
  /** Optional shooter ballistics metadata for magazine chambering, recoil, heat, and bloom. */
  ballistics?: CardBallistics;
  /** Optional soft recoil / fire-rate recovery weight in seconds (light ~0.10-0.15s, medium ~0.24-0.32s, heavy ~0.45-0.52s). */
  recoilWeight?: number;
  /** Optional declarative sequence/chamber synergy hook identifier. */
  sequenceHook?: SequenceHookId;
  overlimitScalable?: boolean;
}

export interface CardInstance {
  uid: string;
  defId: string;
  upgradeLevel: number;
  overlimitStacks: number;
  cooldownRemaining: number;
  remainingUses: number | null;
  maxUses: number | null;
  playsUntilExpire: number | null;
  killCharge: number;
  isInterference?: boolean;
  /** Synthesis tier for forged cards (1..MAX_FUSION_TIER). */
  fusionTier?: number;
  /** Safe duration multiplier applied to forged card effects. */
  durationScale?: number;
  /** Bounded permanent per-card growth stacks accumulated across the run. */
  growthStacks?: number;
}

export interface SynthesisRecipeDef {
  id: string;
  name: string;
  inputs: [string, string];
  resultCardId: string;
  durationScale: number;
  powerBonus?: number;
  description?: string;
}

export interface TagSynthesisRuleDef {
  id: string;
  name: string;
  tags: [string, string];
  resultCardId: string;
  durationScale: number;
  powerBonus?: number;
  priority?: number;
}

export interface SynthesisRecipesData {
  recipes: SynthesisRecipeDef[];
  tagRules: TagSynthesisRuleDef[];
}

export interface SynthesisMatchResult {
  mode: 'recipe' | 'tag_pair';
  recipeId: string;
  recipeName: string;
  resultCardId: string;
  fusionTier: number;
  durationScale: number;
  inheritedUpgradeLevel: number;
  inheritedOverlimitStacks: number;
  estimatedPowerMul: number;
}

export interface SynthesisPreviewPair {
  indexA: number;
  indexB: number;
  uidA: string;
  uidB: string;
  match: SynthesisMatchResult;
}

export interface SynthesisSnapshotPair {
  indexA: number;
  indexB: number;
  cardIdA: string;
  cardIdB: string;
  match: SynthesisMatchResult;
}

export interface SynthesisSnapshotState {
  availablePairCount: number;
  topPair: SynthesisSnapshotPair | null;
  pendingSequenceCardId: string | null;
  totalSynthesized: number;
  lastSynthesizedCardId: string | null;
}

export type BossPatternId =
  | 'boss_arbiter'
  | 'boss_architect'
  | 'boss_paradox'
  | 'boss_fate'
  | 'boss_prism'
  | 'boss_furnace'
  | 'boss_chrono'
  | 'boss_sovereign'
  | 'boss_apex_singularity'
  | 'boss_apex_overlord';

export interface EnemyDef {
  id: string;
  name: string;
  nameEn: string;
  role: 'grunt' | 'ranged' | 'rusher' | 'elite' | 'boss';
  hp: number;
  speed: number;
  radius: number;
  contactDamage: number;
  fireInterval: number;
  projectileSpeed: number;
  projectileDamage: number;
  pattern:
    | 'single'
    | 'fan3'
    | 'ring8'
    | 'burst'
    | 'laser_sweep'
    | 'bomber'
    | 'sniper'
    | 'summoner'
    | 'dash_burst'
    | 'spiral4'
    | 'cross4'
    | 'mortar_arc'
    | 'blink_shot'
    | 'split_orb'
    | 'cross_laser'
    | 'spiral_burst'
    | BossPatternId;
  spriteId: string;
  scoreValue: number;
  goldValue: number;
  chapterMin: number;
}

export interface EndlessAffixDef {
  id:
    | 'split'
    | 'berserk'
    | 'reflect'
    | 'death_nova'
    | 'shield_regen'
    | 'reinforce'
    | 'time_resist'
    | 'void_link'
    | 'vampiric'
    | 'overclock'
    | 'phase_shift';
  name: string;
  description: string;
  hpMul: number;
  damageMul: number;
  minFloor: number;
  color: string;
}

export type HazardType =
  | 'destructible_cover'
  | 'pulse_floor'
  | 'cryo_field'
  | 'conveyor'
  | 'moving_laser'
  | 'explosive_barrel'
  | 'refract_portal'
  | 'sacrifice_altar'
  | 'gravity_well'
  | 'law_zone'
  | 'sanction_pillar'
  | 'chrono_rift'
  | 'gauntlet_sigil'
  | 'forge_altar_prop'
  | 'law_switch_prop'
  | 'synthesis_bench_prop'
  | 'vault_prop';

export interface BattlefieldLawSpec {
  id: string;
  name: string;
  description: string;
  cardGenBonus?: number;
  projectileSpeedMul?: number;
  critBonus?: number;
  damageMul?: number;
  verdictMultBonus?: number;
  btGainMul?: number;
}

export interface ChapterDef {
  index: number;
  id: string;
  name: string;
  nameEn: string;
  subtitle: string;
  accentColor: string;
  gridTint: string;
  roomCount: number;
  enemyPool: string[];
  eliteId: string;
  elitePool?: string[];
  bossId: string;
  bossPool?: string[];
  hazards: HazardType[];
  lawMod?: {
    name: string;
    description: string;
    cardGenBonus?: number;
    projectileSpeedMul?: number;
    critBonus?: number;
  };
}

export interface RelicTriggerFilter {
  source?: 'player' | 'summon';
  lifecycle?: CardLifecycle;
  category?: CardCategory;
  isCrit?: boolean;
  isBoss?: boolean;
  roomType?: RoomType;
}

export interface RelicTriggerEffect {
  generateCard?: { cardId: string; count: number };
  gainVerdictStacks?: number;
  gainEnergy?: number;
  gainBulletTime?: number;
  gainShield?: number;
  heal?: number;
  baseDamageAdd?: number;
  drawCards?: number;
  rechargeStandardUses?: number;
  fireHomingBolt?: { count: number; damageMul: number; spriteId?: string };
  spawnSummon?: SummonEffectSpec;
  addAttackMod?: AttackModEffectSpec;
  addBuffLaw?: BuffLawEffectSpec;
  directStrike?: DirectStrikeEffectSpec;
}

export interface RelicTriggerSpec {
  id: string;
  event: GameEventName;
  cooldownSec?: number;
  maxPerRoom?: number;
  chance?: number;
  filter?: RelicTriggerFilter;
  effect: RelicTriggerEffect;
}

export interface RelicDef {
  id: string;
  name: string;
  nameEn: string;
  spriteId: string;
  archetype: ArchetypeId | 'universal';
  /** Optional secondary playstyle tag for sub-archetype synergy and reward affinity. */
  subArchetype?: SubArchetypeId;
  /** Optional cross-archetype pair list enabling hybrid reward offers to all listed archetypes. */
  hybridArchetypes?: ArchetypeId[];
  overlimit: boolean;
  description: string;
  stats: {
    damageMul?: number;
    critChanceAdd?: number;
    critMulAdd?: number;
    maxHpAdd?: number;
    bonusProjectiles?: number;
    bounceAdd?: number;
    pierceAdd?: number;
    splitAdd?: number;
    summonCapAdd?: number;
    btMaxAdd?: number;
    btDrainMul?: number;
    btCritAdd?: number;
    genCardBonus?: number;
    chainTriggerBonus?: number;
    verdictMultBonus?: number;
    energyRegenMul?: number;
  };
  triggers?: RelicTriggerSpec[];
}

export type RoomType =
  | 'start'
  | 'combat'
  | 'hazard'
  | 'treasure'
  | 'shop'
  | 'elite'
  | 'boss'
  | 'gauntlet'
  | 'forge_altar'
  | 'law_switch'
  | 'synthesis_bench'
  | 'vault';

export interface HazardEntity {
  id: string;
  type: HazardType;
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
  hp: number;
  maxHp: number;
  active: boolean;
  timer: number;
  dirX: number;
  dirY: number;
  pairId?: string;
  used?: boolean;
  spriteId: string;
}

export interface RoomNode {
  id: string;
  gx: number;
  gy: number;
  type: RoomType;
  cleared: boolean;
  visited: boolean;
  doors: Array<'N' | 'S' | 'E' | 'W'>;
  hazards: HazardEntity[];
  enemyWaveIds: string[];
  gauntletWave?: number;
  gauntletSecondWaveIds?: string[];
  specialResolved?: boolean;
  hazardAltarTrial?: boolean;
  lawLabel?: string;
  treasureOpened?: boolean;
}

export interface Projectile {
  active: boolean;
  id: number;
  friendly: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  isCrit: boolean;
  pierceLeft: number;
  bouncesLeft: number;
  splitCount: number;
  homing: number;
  age: number;
  maxAge: number;
  orbitAngle?: number;
  orbitRadius?: number;
  delayDetonateSec?: number;
  isLaser?: boolean;
  aoeRadius?: number;
  flankCurve?: boolean;
  applyRearVulnerableMul?: number;
  applyRearVulnerableSec?: number;
  condensedCount: number;
  resonanceCount: number;
  fromOverdraw?: boolean;
  spriteId: string;
  hitIds: Set<string>;
}

export interface SwarmLaserLink {
  turretId: string;
  droneId: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface SummonEntity {
  id: string;
  summonType: 'turret' | 'kamikaze' | 'drone' | 'mirror_clone' | 'decoy';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  damageMul: number;
  fireInterval: number;
  fireCooldown: number;
  ttl: number;
  maxTtl: number;
  inheritMods: boolean;
  spriteId: string;
  orbitAngle: number;
}

export interface EnemyEntity {
  id: string;
  defId: string;
  name: string;
  role: EnemyDef['role'];
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  speed: number;
  contactDamage: number;
  fireInterval: number;
  fireCooldown: number;
  projectileSpeed: number;
  projectileDamage: number;
  pattern: EnemyDef['pattern'];
  spriteId: string;
  goldValue: number;
  hitFlashSec: number;
  phase: number;
  phaseTimer: number;
  telegraphSec: number;
  telegraphAngle: number;
  facingAngle?: number;
  shieldAngle?: number;
  ambushMarkSec?: number;
  ambushMarkBonus?: number;
  invulnSec: number;
  vulnerableSec: number;
  vulnerableMul: number;
  slowSec: number;
  slowMul: number;
  burnSec: number;
  burnDps: number;
  affixes: EndlessAffixDef['id'][];
  splitGeneration: number;
  sharedHpGroupId?: string;
  twinCoreIndex?: 0 | 1;
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  alpha: number;
  age: number;
  maxAge: number;
}

export interface DamageNumber {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  value: number;
  text: string;
  tier: 'normal' | 'crit' | 'overlimit';
  age: number;
  maxAge: number;
}

export type DangerZoneShape = 'line' | 'circle' | 'cone';

export interface DangerZone {
  active: boolean;
  id: number;
  shape: DangerZoneShape;
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
  radius: number;
  arcAngle: number;
  age: number;
  warnDuration: number;
  activeDuration: number;
  damage: number;
  triggered: boolean;
  color: string;
}

export interface RewardOption {
  id: string;
  kind:
    | 'card'
    | 'relic'
    | 'overlimit'
    | 'upgrade'
    | 'heal'
    | 'recharge'
    | 'forge_upgrade'
    | 'forge_transform'
    | 'forge_recharge'
    | 'law_switch'
    | 'altar_blood_forge'
    | 'altar_law_pact'
    | 'altar_elite_trial'
    | 'bench_fuse'
    | 'bench_catalyst'
    | 'bench_empower'
    | 'vault_relic_wager'
    | 'vault_forged_wager'
    | 'vault_safe_cache';
  title: string;
  subtitle: string;
  description: string;
  rarity: CardRarity;
  refId: string;
  costGold?: number;
}

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  aimX: number;
  aimY: number;
  radius: number;
  hp: number;
  maxHp: number;
  shield: number;
  energy: number;
  maxEnergy: number;
  energyRegen: number;
  bulletTime: number;
  maxBulletTime: number;
  bulletTimeActive: boolean;
  dodgeCooldown: number;
  dodgeTimer: number;
  dodgeDirX: number;
  dodgeDirY: number;
  invulnTimer: number;
  hitFlashSec: number;
  baseDamage: number;
  fireCooldown: number;
  fireInterval: number;
  moveSpeed: number;
  gold: number;
  comboCount: number;
  comboTimer: number;
  verdictStacks: number;
  verdictMult: number;
  cascadeStreak: number;
  cascadeTier: number;
  swarmFocusX: number;
  swarmFocusY: number;
  swarmFocusActive: boolean;
  perfectBulletTimeTimer: number;
  perfectBulletTimeCooldown: number;
  archetype: ArchetypeId;
  playMode: PlayMode;
  magazine: MagazineState;
  activeMods: Array<{ spec: AttackModEffectSpec; remaining: number }>;
  activeBuffs: Array<{ spec: BuffLawEffectSpec; remaining: number }>;
  relics: Array<{ id: string; stacks: number }>;
  afterimages: Array<{ x: number; y: number; alpha: number }>;
  weaponStance?: ActiveWeaponStance | null;
}

export interface DeckState {
  anchored: CardInstance[];
  drawPile: CardInstance[];
  hand: CardInstance[];
  discardPile: CardInstance[];
  exhaustCount: number;
  expiredCount: number;
  depletedCount: number;
  generatedCount: number;
  playedCount: number;
  discardCount: number;
  roomDiscardCount: number;
  overdrawCount: number;
  maxHandSize: number;
}

export interface RunStats {
  elapsedSec: number;
  kills: number;
  roomsCleared: number;
  cardsPlayed: number;
  ephemeralGenerated: number;
  ephemeralExpired: number;
  standardDepleted: number;
  cardsOverdrawn: number;
  cardsSynthesized: number;
  maxSingleHit: number;
  peakProjectiles: number;
  condensedMerges: number;
  chaptersCleared: number;
  endlessFloor: number;
}

export type GamePhase =
  | 'menu'
  | 'playing'
  | 'reward'
  | 'shop'
  | 'victory'
  | 'gameover';

export interface AudioEvent {
  type:
    | 'shoot'
    | 'hit'
    | 'crit'
    | 'kill'
    | 'card_play'
    | 'card_gen'
    | 'card_synth'
    | 'bt_enter'
    | 'bt_exit'
    | 'bt_heartbeat'
    | 'dodge'
    | 'verdict_boom'
    | 'boss_warn'
    | 'boss_phase'
    | 'danger_detonate'
    | 'room_clear'
    | 'hurt'
    | 'chamber_click'
    | 'recoil_heavy'
    | 'last_bullet_ping'
    | 'reload_snap'
    | 'combo_arpeggio'
    | 'overflow_boom'
    | 'synth_fuse'
    | 'stance_swap'
    | 'backstab_crit'
    | 'summon_revive'
    | 'card_growth'
    | 'point_spend'
    | 'card_discard';
  intensity?: number;
  combo?: number;
  archetype?: ArchetypeId;
  phase?: number;
  caliberWeight?: number;
  heatRatio?: number;
  comboTier?: number;
  bulletRole?: BulletRole;
  stanceId?: WeaponStanceId;
}

export interface InputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  aimX: number;
  aimY: number;
  fireHeld: boolean;
  bulletTimeHeld: boolean;
}

export interface WeaponStanceSnapshotState {
  stanceId: WeaponStanceId;
  name: string;
  sustainedShots: number;
}

export interface EngineSnapshot {
  phase: GamePhase;
  mode: GameMode;
  archetype: ArchetypeId;
  chapterIndex: number;
  chapterName: string;
  endlessFloor: number;
  roomId: string;
  roomType: RoomType;
  roomCleared: boolean;
  doorsOpen: boolean;
  hp: number;
  maxHp: number;
  shield: number;
  energy: number;
  maxEnergy: number;
  bulletTime: number;
  maxBulletTime: number;
  bulletTimeActive: boolean;
  timeScale: number;
  gold: number;
  enemyCount: number;
  projectileCount: number;
  condensedProjectiles: number;
  summonCount: number;
  handSize: number;
  anchoredCount: number;
  ephemeralInHand: number;
  specialInHand: number;
  verdictStacks: number;
  cascadeStreak: number;
  cascadeTier: number;
  lastShotStreak: number;
  swarmFocusActive: boolean;
  swarmLinkCount: number;
  perfectBulletTimeActive: boolean;
  maxProjectileResonance: number;
  verdictExecutePreview: number;
  relicCount: number;
  rewardCount: number;
  playerInLawZone: boolean;
  activeLawModName: string | null;
  barrelHeat: number;
  spreadBloomDeg: number;
  recoilImpulse: number;
  magazineComboTier: number;
  chamberCardId: string | null;
  cardsOverdrawn: number;
  overdrawFlashActive: boolean;
  weaponStance: WeaponStanceSnapshotState | null;
  summonGraveyardCount: number;
  rearCritGuaranteed: boolean;
  maxGrowthStacks: number;
  totalGrowthStacks: number;
  spendPointsReady: number;
  synthesis: SynthesisSnapshotState;
  stats: RunStats;
}

export interface HudTelemetry {
  condensedProjectiles: number;
  maxProjectileResonance: number;
  verdictExecutePreview: number;
  verdictStripPreview: number;
  bonusProjectiles: number;
  bounceAdd: number;
  summonCap: number;
  rearCritGuaranteed: boolean;
  ephemeralInHand: number;
  maxGrowthStacks: number;
  totalGrowthStacks: number;
  spendPointsReady: number;
  weaponStance: WeaponStanceSnapshotState | null;
  cascadeStreak: number;
  lastShotStreak: number;
  swarmFocusActive: boolean;
  swarmLinkCount: number;
  perfectBulletTimeActive: boolean;
  cardsOverdrawn: number;
  overdrawFlashActive: boolean;
  summonGraveyardCount: number;
  verdictStacks: number;
}
