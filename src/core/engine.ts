import {
  ARCHETYPES,
  CARDS,
  CARD_MAP,
  CHAPTERS,
  RELICS,
  RELIC_MAP,
  getCardDef,
  getRelicDef
} from '../data/index.ts';
import {
  ARCHETYPE_MECHANICS_CONFIG,
  advanceCascadeStreak,
  applyBarrageResonance,
  computeDronePosition,
  computeSplitChildResonance,
  computeSwarmSynergyMul,
  computeTurretDroneLinks,
  detectNearMissThreat,
  estimateVerdictSlashDamage,
  findChainKamikazeTargets,
  SYNERGY_DRAFT_TARGET_SHARE,
  pointToSegmentDistance,
  sampleSynergyWeighted,
  selectSwarmTarget
} from './archetypeMechanics.ts';
import { formatBigNumber, getDamageTier, safeAdd, safeMul, safeNum } from './bignum.ts';
import {
  ARCHETYPE_LABELS,
  CARD_CATEGORY_LABELS,
  SPECIAL_RULE_LABELS,
  getCardLifecyclePayoffTags
} from './labels.ts';
import {
  fireBossPattern,
  getTelegraphDuration,
  isBossPattern,
  updateBossFrame,
  type BossChoreographyContext
} from './bossChoreography.ts';
import {
  addCardToDeck,
  chargeKillSpecialCards,
  createCardInstance,
  createInitialDeck,
  discardCard,
  drawCards,
  findShieldBreakAutoCards,
  generateEphemeralCard,
  purgeEphemeralOnRoomExit,
  rechargeStandardCardUses,
  resolveCardPostPlay,
  rotateMagazine,
  swapMagazineSlots,
  tickAnchoredCooldowns,
  upgradeRandomCards
} from './cards.ts';
import {
  clampToArena,
  computePlayerStats,
  spawnEnemyEntity,
  type ArenaPoint,
  type ComputedPlayerStats
} from './combat.ts';
import { GameEventBus } from './eventBus.ts';
import { LastShotController } from './lastShot.ts';
import {
  applyCardGrowthTargets,
  computeGrowthScale,
  computeSpendPointsOutcome,
  getDominantSubArchetype,
  growHandCardsOnKill
} from './subArchetypeMechanics.ts';
import {
  ARENA_H,
  ARENA_W,
  WALL_PAD,
  generateChapterFloor,
  generateEndlessFloor,
  isEndlessApexFloor,
  pickChapterElite
} from './levelGen.ts';
import {
  MAGAZINE_CONFIG,
  applyShotBallistics,
  computeHeatSoftPenalties,
  createInitialMagazineState,
  reorderHandCard,
  resolveBallisticsForCard,
  rotateBackToChamberFront,
  rotateChamberFrontToBack,
  swapHandCards,
  tickMagazineState,
  type ShotBallisticsOutcome
} from './magazine.ts';
import { DamageNumberPool, DangerZonePool, ParticlePool, ProjectilePool } from './pool.ts';
import { SeededRng } from './rng.ts';
import {
  BATTLEFIELD_LAW_PRESETS,
  LAW_ZONE_BONUSES,
  buildForgeAltarOptions,
  buildHazardAltarOptions,
  buildLawSwitchOptions,
  buildSynthesisBenchOptions,
  buildVaultOptions,
  findAltarLawPactById,
  findBattlefieldLawById
} from './roomEvents.ts';
import {
  SequenceComboEngine,
  type SequenceEvalResult
} from './sequenceCombo.ts';
import {
  computeFusionPowerScale,
  computeScaledDuration,
  createForgedCardInstance,
  findSynthesisPairsInHand,
  resolveSynthesisMatch,
  shouldSequenceAutoSynthesize
} from './synthesis.ts';
import { RelicTriggerDispatcher } from './triggers.ts';
import {
  TactileFeedbackController,
  isHeavyCard,
  isSequenceComboPair
} from './tactileFeedback.ts';
import {
  composeChamberVolleyWithStance,
  computeBackstabDamage,
  computeFlankTargetPoint,
  computeRecoilOffset,
  computeSoulLinkDamageMul,
  isRearArcHit,
  popFallenSummons,
  recordFallenSummon,
  resolvePrimaryVolleyFromStance,
  type StanceVolleyResolution
} from './weaponBackstabRevive.ts';
import type {
  ArchetypeId,
  AudioEvent,
  BackstabEffectSpec,
  BattlefieldLawSpec,
  CardDef,
  CardEffectBundle,
  CardInstance,
  ChapterDef,
  DeckState,
  EnemyEntity,
  EngineSnapshot,
  FallenSummonRecord,
  GameMode,
  GamePhase,
  HazardEntity,
  HudTelemetry,
  InputState,
  PlayerState,
  RelicDef,
  RelicTriggerEffect,
  ReviveSummonEffectSpec,
  RewardOption,
  RoomNode,
  RunStats,
  SubArchetypeId,
  SummonEntity,
  SwarmLaserLink,
  SynthesisMatchResult,
  SynthesisPreviewPair,
  WeaponStanceSnapshotState
} from './types.ts';

export { BATTLEFIELD_LAW_PRESETS };

export interface ActiveVisualBurst {
  x: number;
  y: number;
  radius: number;
  color: string;
  age: number;
  maxAge: number;
  kind: 'ring' | 'slash' | 'blackhole';
  angle?: number;
}

const EMPTY_HAND: readonly CardInstance[] = [];

export class GameEngine {
  public rng: SeededRng;
  public bus: GameEventBus;
  public projectiles: ProjectilePool;
  public particles: ParticlePool;
  public damageNumbers: DamageNumberPool;
  private readonly hudWeaponStanceScratch = {
    stanceId: 'gatling' as WeaponStanceSnapshotState['stanceId'],
    name: '',
    sustainedShots: 0
  };
  private readonly hudTelemetryScratch: HudTelemetry = {
    condensedProjectiles: 0,
    maxProjectileResonance: 0,
    verdictExecutePreview: 0,
    verdictStripPreview: 0,
    bonusProjectiles: 0,
    bounceAdd: 0,
    summonCap: 0,
    rearCritGuaranteed: false,
    ephemeralInHand: 0,
    maxGrowthStacks: 0,
    totalGrowthStacks: 0,
    spendPointsReady: 0,
    weaponStance: null,
    cascadeStreak: 0,
    lastShotStreak: 0,
    swarmFocusActive: false,
    swarmLinkCount: 0,
    perfectBulletTimeActive: false,
    cardsOverdrawn: 0,
    overdrawFlashActive: false,
    summonGraveyardCount: 0,
    verdictStacks: 0
  };
  public dangerZones: DangerZonePool;
  public bursts: ActiveVisualBurst[] = [];
  public audioQueue: AudioEvent[] = [];
  public readonly tactile = new TactileFeedbackController();
  private lastOverflowMergeMilestone = 0;

  public phase: GamePhase = 'menu';
  public mode: GameMode = 'campaign';
  public chapter: ChapterDef = CHAPTERS[0];
  public chapterIndex = 1;
  public endlessFloor = 0;

  public rooms: Map<string, RoomNode> = new Map();
  public currentRoom!: RoomNode;
  public enemies: EnemyEntity[] = [];
  public summons: SummonEntity[] = [];
  public summonGraveyard: FallenSummonRecord[] = [];
  public undyingSwarmCharges = 0;
  public swarmLinks: SwarmLaserLink[] = [];
  public player!: PlayerState;
  public deck!: DeckState;
  public rewards: RewardOption[] = [];
  public shopItems: RewardOption[] = [];

  public input: InputState = {
    up: false,
    down: false,
    left: false,
    right: false,
    aimX: ARENA_W * 0.7,
    aimY: ARENA_H * 0.5,
    fireHeld: false,
    bulletTimeHeld: false
  };

  public stats: RunStats = this.createEmptyStats();
  public hitstopTimer = 0;
  public shakeIntensity = 0;
  public bannerText = '';
  public bannerTimer = 0;
  public timeScale = 1;
  public verdictSlashCooldown = 0;
  private summonUidSeq = 1;
  private autoWeaveTimer = 0;
  private swarmLinkTickTimer = 0;
  private currentHpScale = 1;
  private currentDamageScale = 1;
  private currentSpeedScale = 1;
  private currentAffixes: EnemyEntity['affixes'] = [];
  private bulletTimeWasActive = false;
  public readonly relicTriggerDispatcher = new RelicTriggerDispatcher(4);
  public readonly lastShot = new LastShotController();
  public get relicTriggersFired(): number {
    return this.relicTriggerDispatcher.totalFired;
  }
  public lastPlayedCardDefId: string | null = null;
  public pendingSequenceCard: CardInstance | null = null;
  public lastSynthesizedCardId: string | null = null;
  public lastSynthesisFlashTimer = 0;
  public readonly sequenceCombo = new SequenceComboEngine(8);
  private resolvingShieldBreakAuto = false;
  private resolvingLifecycleEffect = false;
  private resolvingSequenceHook = false;
  private resolvingOverdrawEffect = false;
  private overdrawGenFrameCount = 0;
  private overdrawGenWindowTimes: number[] = [];
  private overdrawDetonateFrameCount = 0;
  private overdrawDetonateWindowTimes: number[] = [];
  private onHitGenCooldownRemaining = 0;
  public overdrawFlashTimer = 0;
  public activeBattlefieldLaw: BattlefieldLawSpec | null = null;
  public activeLawMod: BattlefieldLawSpec | null = null;
  public playerInLawZone = false;
  public playerInGauntletSigil = false;
  public playerInChronoRift = false;
  private chronoRiftVerdictAcc = 0;
  private activeRewardSource:
    | 'room_clear'
    | 'forge_altar'
    | 'law_switch'
    | 'hazard_altar'
    | 'synthesis_bench'
    | 'vault' = 'room_clear';
  private btHeartbeatTimer = 0;
  private readonly statsScratch: ComputedPlayerStats = {
    damageMul: 1,
    critChance: 0.14,
    critMul: 1.75,
    bonusProjectiles: 0,
    bounceAdd: 0,
    pierceAdd: 0,
    splitAdd: 0,
    summonCap: 5,
    fireRateMul: 1,
    moveSpeedMul: 1,
    btDrainMul: 1,
    btGainMul: 1,
    energyRegenMul: 1,
    lifesteal: 0,
    exhaustToDamage: 0,
    genCardBonus: 0,
    chainTriggerBonus: 0,
    verdictMultBonus: 0,
    autoChainNext: false,
    rearCritGuaranteed: false,
    rearCritMulAdd: 0,
    nextRearVolleyMul: 1,
    soulLinkPerEchoMul: 0,
    onHitGenerateSpecs: [],
    volatileOverdrawDamageMul: 0
  };
  private readonly clampScratch: ArenaPoint = { x: 0, y: 0 };

  constructor(seed = 20270101) {
    this.rng = new SeededRng(seed);
    this.bus = new GameEventBus();
    this.projectiles = new ProjectilePool(950);
    this.particles = new ParticlePool(600);
    this.damageNumbers = new DamageNumberPool(220);
    this.dangerZones = new DangerZonePool(48);
    this.startRun('campaign', 'barrage', seed);
    this.phase = 'menu';
  }

  private createEmptyStats(): RunStats {
    return {
      elapsedSec: 0,
      kills: 0,
      roomsCleared: 0,
      cardsPlayed: 0,
      ephemeralGenerated: 0,
      ephemeralExpired: 0,
      standardDepleted: 0,
      cardsOverdrawn: 0,
      cardsSynthesized: 0,
      maxSingleHit: 0,
      peakProjectiles: 0,
      condensedMerges: 0,
      chaptersCleared: 0,
      endlessFloor: 0
    };
  }

  public startRun(
    mode: GameMode,
    archetype: ArchetypeId,
    seed = Date.now()
  ): void {
    this.rng = new SeededRng(seed);
    this.bus.clear();
    this.projectiles.reset();
    this.projectiles.condensedMerges = 0;
    this.particles.reset();
    this.damageNumbers.reset();
    this.dangerZones.reset();
    this.bursts = [];
    this.audioQueue = [];
    this.tactile.reset();
    this.lastOverflowMergeMilestone = 0;
    this.enemies = [];
    this.summons = [];
    this.summonGraveyard = [];
    this.undyingSwarmCharges = 0;
    this.swarmLinks = [];
    this.swarmLinkTickTimer = 0;
    this.rewards = [];
    this.shopItems = [];
    this.hitstopTimer = 0;
    this.shakeIntensity = 0;
    this.timeScale = 1;
    this.bulletTimeWasActive = false;
    this.relicTriggerDispatcher.reset();
    this.lastShot.resetRun();
    this.lastPlayedCardDefId = null;
    this.pendingSequenceCard = null;
    this.lastSynthesizedCardId = null;
    this.lastSynthesisFlashTimer = 0;
    this.sequenceCombo.reset();
    this.resolvingShieldBreakAuto = false;
    this.resolvingLifecycleEffect = false;
    this.resolvingSequenceHook = false;
    this.resolvingOverdrawEffect = false;
    this.overdrawGenFrameCount = 0;
    this.overdrawGenWindowTimes = [];
    this.overdrawDetonateFrameCount = 0;
    this.overdrawDetonateWindowTimes = [];
    this.onHitGenCooldownRemaining = 0;
    this.overdrawFlashTimer = 0;
    this.activeBattlefieldLaw = null;
    this.btHeartbeatTimer = 0;
    this.mode = mode;
    this.stats = this.createEmptyStats();

    const starter = ARCHETYPES[archetype];
    this.player = {
      x: ARENA_W * 0.5,
      y: ARENA_H * 0.5,
      vx: 0,
      vy: 0,
      aimX: ARENA_W * 0.75,
      aimY: ARENA_H * 0.5,
      radius: 14,
      hp: starter.baseHp,
      maxHp: starter.baseHp,
      shield: 0,
      energy: 4,
      maxEnergy: 5,
      energyRegen: 1.05,
      bulletTime: 100,
      maxBulletTime: 100,
      bulletTimeActive: false,
      dodgeCooldown: 0,
      dodgeTimer: 0,
      dodgeDirX: 1,
      dodgeDirY: 0,
      invulnTimer: 0,
      hitFlashSec: 0,
      baseDamage: starter.baseDamage,
      fireCooldown: 0,
      fireInterval: starter.fireInterval,
      moveSpeed: 285,
      gold: 30,
      comboCount: 0,
      comboTimer: 0,
      verdictStacks: 0,
      verdictMult: 0.65,
      cascadeStreak: 0,
      cascadeTier: 0,
      swarmFocusX: ARENA_W * 0.75,
      swarmFocusY: ARENA_H * 0.5,
      swarmFocusActive: false,
      perfectBulletTimeTimer: 0,
      perfectBulletTimeCooldown: 0,
      archetype,
      playMode: starter.playMode,
      magazine: createInitialMagazineState(),
      activeMods: [],
      activeBuffs: [],
      relics: [{ id: starter.starterRelicId, stacks: 1 }],
      afterimages: [],
      weaponStance: null
    };

    this.deck = createInitialDeck(archetype, this.rng);
    this.registerCoreBusHooks();

    if (mode === 'campaign') {
      this.chapterIndex = 1;
      this.endlessFloor = 0;
      this.loadChapter(1);
    } else {
      this.chapterIndex = 1;
      this.endlessFloor = 1;
      this.loadEndlessFloor(1);
    }

    this.phase = 'playing';
  }

  private registerCoreBusHooks(): void {
    // Exhaust -> bonus homing lightning arc when exhaustToDamage buff active
    this.bus.on('onCardExhausted', ({ cardId }) => {
      const st = this.getStats();
      if (st.exhaustToDamage > 0 && this.enemies.length > 0) {
        const target = this.findNearestEnemy(this.player.x, this.player.y);
        if (target) {
          const angle = Math.atan2(target.y - this.player.y, target.x - this.player.x);
          const dmg = safeMul(st.exhaustToDamage, st.damageMul);
          this.projectiles.spawn({
            friendly: true,
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(angle) * 760,
            vy: Math.sin(angle) * 760,
            radius: 6,
            damage: dmg,
            isCrit: this.rng.next() < st.critChance,
            pierceLeft: 1,
            bouncesLeft: 1,
            splitCount: 0,
            homing: 7,
            age: 0,
            maxAge: 2.0,
            spriteId: 'proj_shard'
          });
        }
      }
      // Cascade passive: actively exhausting an ephemeral restores a sliver of bullet time & advances streak gauge
      if (this.player.archetype === 'cascade' && cardId !== 'room_purge') {
        this.player.bulletTime = Math.min(
          this.getMaxBulletTime(),
          this.player.bulletTime + 4
        );
        const def = getCardDef(cardId);
        if (def.lifecycle === 'EPHEMERAL') {
          const streakRes = advanceCascadeStreak(this.player.cascadeStreak);
          this.player.cascadeStreak = streakRes.nextStreak;
          if (streakRes.tier !== 0 && streakRes.reward) {
            const tier: 1 | 2 | 3 = streakRes.tier;
            this.player.cascadeTier = tier;
            this.bus.emit('onCascadeTier', {
              tier,
              streak:
                tier === 3
                  ? ARCHETYPE_MECHANICS_CONFIG.cascade.tier3Threshold
                  : streakRes.nextStreak,
              reward: streakRes.reward
            });
            this.triggerCascadeTierReward(streakRes.reward);
          }
        }
      }
    });

    // Kill -> combo + bullet time recharge + kill-charge special cards + cascade synergy
    this.bus.on('onKill', ({ x, y, isBoss }) => {
      this.player.comboCount += 1;
      this.player.comboTimer = 3.5;
      chargeKillSpecialCards(this.deck, isBoss ? 4 : 1);
      const killGrown = growHandCardsOnKill(this.deck, isBoss, this.bus);
      if (killGrown > 0) {
        this.pushAudio({
          type: 'card_growth',
          combo: this.player.comboCount,
          intensity: Math.min(1.5, 0.8 + killGrown * 0.2)
        });
        this.tactile.recordCardGrowth(this.player.x, this.player.y, killGrown);
      }
      const st = this.getStats();
      this.player.bulletTime = Math.min(
        this.getMaxBulletTime(),
        this.player.bulletTime + (isBoss ? 40 : 9) * st.btGainMul
      );
      if (this.player.archetype === 'cascade' && this.rng.next() < 0.3) {
        generateEphemeralCard(this.deck, 'temp_shard_bolt', 1, this.bus, 'kill_cascade');
        this.stats.ephemeralGenerated += 1;
      }
      if (this.player.archetype === 'verdict') {
        this.player.verdictStacks = Math.min(20, this.player.verdictStacks + 1);
      }
      this.spawnExplosionParticles(x, y, isBoss ? 34 : 14, isBoss ? '#facc15' : '#f43f5e');
    });

    this.bus.on('onCardExpired', ({ cardId }) => {
      this.stats.ephemeralExpired += 1;
      const def = CARD_MAP.get(cardId);
      if (
        def &&
        (def.specialRule === 'TRIGGER_ON_EXPIRE' || Boolean(def.onExpireEffects)) &&
        !this.resolvingLifecycleEffect
      ) {
        this.resolvingLifecycleEffect = true;
        try {
          const st = this.getStats();
          const synthetic = createCardInstance(cardId);
          this.applyCardEffectBundle(
            synthetic,
            def,
            def.onExpireEffects ?? def.effects,
            st,
            1,
            true
          );
          this.spawnExplosionParticles(this.player.x, this.player.y, 12, '#34d399');
        } finally {
          this.resolvingLifecycleEffect = false;
        }
      }
    });

    this.bus.on('onCardDepleted', ({ cardId }) => {
      this.stats.standardDepleted += 1;
      const def = CARD_MAP.get(cardId);
      if (
        def &&
        (def.specialRule === 'SHATTER_ON_DEPLETE' || Boolean(def.onDepleteEffects)) &&
        !this.resolvingLifecycleEffect
      ) {
        this.resolvingLifecycleEffect = true;
        try {
          const st = this.getStats();
          const synthetic = createCardInstance(cardId);
          this.applyCardEffectBundle(
            synthetic,
            def,
            def.onDepleteEffects ?? def.effects,
            st,
            1,
            true
          );
          this.spawnExplosionParticles(this.player.x, this.player.y, 20, '#f472b6');
          this.addShake(6);
        } finally {
          this.resolvingLifecycleEffect = false;
        }
      }
    });

    this.bus.on('onProjectileHit', ({ friendly, fromOverdraw }) => {
      if (!friendly || fromOverdraw || this.resolvingOverdrawEffect) return;
      if (this.onHitGenCooldownRemaining > 0) return;

      const st = this.getStats();
      const hitGenSpecs = st.onHitGenerateSpecs;
      if (!hitGenSpecs || hitGenSpecs.length === 0) return;

      const now = this.stats.elapsedSec;
      while (
        this.overdrawGenWindowTimes.length > 0 &&
        now - this.overdrawGenWindowTimes[0] >= 1.0
      ) {
        this.overdrawGenWindowTimes.shift();
      }
      if (
        this.overdrawGenFrameCount >= 2 ||
        this.overdrawGenWindowTimes.length >= 6
      ) {
        return;
      }

      const specs = hitGenSpecs.slice();
      for (const spec of specs) {
        if (
          this.overdrawGenFrameCount >= 2 ||
          this.overdrawGenWindowTimes.length >= 6
        ) {
          break;
        }
        if (spec.chance < 1 && this.rng.next() >= spec.chance) continue;

        const remainingFrame = 2 - this.overdrawGenFrameCount;
        const remainingSec = 6 - this.overdrawGenWindowTimes.length;
        const allowed = Math.min(spec.count, remainingFrame, remainingSec);
        if (allowed <= 0) break;

        this.overdrawGenFrameCount += allowed;
        for (let k = 0; k < allowed; k++) {
          this.overdrawGenWindowTimes.push(now);
        }
        if (spec.cooldownSec > 0) {
          this.onHitGenCooldownRemaining = Math.max(
            this.onHitGenCooldownRemaining,
            spec.cooldownSec
          );
        }

        const created = generateEphemeralCard(
          this.deck,
          spec.cardId,
          allowed,
          this.bus,
          'on_hit_generate'
        );
        this.stats.ephemeralGenerated += created.length;
        if (created.length > 0) {
          this.pushAudio({ type: 'card_gen', combo: this.player.comboCount });
        }
      }
    });

    this.bus.on('onCardOverdraw', ({ cardId }) => {
      this.stats.cardsOverdrawn += 1;
      this.overdrawFlashTimer = 0.45;
      if (this.resolvingOverdrawEffect) return;

      const now = this.stats.elapsedSec;
      while (
        this.overdrawDetonateWindowTimes.length > 0 &&
        now - this.overdrawDetonateWindowTimes[0] >= 1.0
      ) {
        this.overdrawDetonateWindowTimes.shift();
      }
      if (
        this.overdrawDetonateFrameCount >= 2 ||
        this.overdrawDetonateWindowTimes.length >= 8
      ) {
        return;
      }

      const def = CARD_MAP.get(cardId);
      const st = this.getStats();

      if (def?.onOverdrawEffects) {
        this.overdrawDetonateFrameCount += 1;
        this.overdrawDetonateWindowTimes.push(now);
        this.resolvingOverdrawEffect = true;
        try {
          const synthetic = createCardInstance(cardId);
          this.applyCardEffectBundle(
            synthetic,
            def,
            def.onOverdrawEffects,
            st,
            1,
            true,
            undefined,
            0,
            null,
            true
          );
          this.spawnExplosionParticles(this.player.x, this.player.y, 12, '#fb923c');
          this.addShake(3.2);
        } finally {
          this.resolvingOverdrawEffect = false;
        }
      } else if ((st.volatileOverdrawDamageMul ?? 0) > 0 && this.enemies.length > 0) {
        const target = this.findNearestEnemy(this.player.x, this.player.y);
        if (target) {
          this.overdrawDetonateFrameCount += 1;
          this.overdrawDetonateWindowTimes.push(now);
          this.resolvingOverdrawEffect = true;
          try {
            const angle = Math.atan2(target.y - this.player.y, target.x - this.player.x);
            const isCrit = this.rng.next() < st.critChance;
            let dmg = safeMul(
              safeMul(this.player.baseDamage, st.volatileOverdrawDamageMul ?? 0),
              st.damageMul
            );
            if (isCrit) dmg = safeMul(dmg, st.critMul);
            dmg = Math.max(1, safeNum(dmg, 1));
            this.projectiles.spawn({
              friendly: true,
              x: this.player.x,
              y: this.player.y,
              vx: Math.cos(angle) * 740,
              vy: Math.sin(angle) * 740,
              radius: 7,
              damage: dmg,
              isCrit,
              pierceLeft: 1,
              bouncesLeft: 0,
              splitCount: 0,
              homing: 9,
              age: 0,
              maxAge: 2.0,
              fromOverdraw: true,
              spriteId: 'proj_overdraw_blast'
            });
            this.bursts.push({
              x: this.player.x,
              y: this.player.y,
              radius: 56,
              color: '#fb923c',
              age: 0,
              maxAge: 0.28,
              kind: 'ring'
            });
            this.spawnExplosionParticles(this.player.x, this.player.y, 10, '#fbbf24');
            this.addShake(2.8);
          } finally {
            this.resolvingOverdrawEffect = false;
          }
        }
      }
    });

    this.bus.on('onBulletTimeEnter', () => {
      this.pushAudio({ type: 'bt_enter' });
      if (this.player.archetype === 'verdict') {
        this.player.verdictStacks = Math.min(20, this.player.verdictStacks + 1);
      }
    });

    this.relicTriggerDispatcher.registerOnBus(this.bus, {
      getOwnedRelics: () => (this.player ? this.player.relics : []),
      getRng: () => this.rng,
      applyEffect: (relicId, effect, stacks) => {
        this.applyRelicTriggerEffect(relicId, effect, stacks);
      }
    });
  }

  private applyRelicTriggerEffect(
    relicId: string,
    effect: RelicTriggerEffect,
    stacks: number
  ): void {
    const stackScale = Math.max(1, stacks);
    const st = this.getStats();

    if (effect.generateCard) {
      const count = Math.min(4, effect.generateCard.count);
      const created = generateEphemeralCard(
        this.deck,
        effect.generateCard.cardId,
        count,
        this.bus,
        relicId
      );
      this.stats.ephemeralGenerated += created.length;
      if (created.length > 0) {
        this.pushAudio({ type: 'card_gen', combo: this.player.comboCount });
      }
    }

    if (effect.gainVerdictStacks) {
      const add = Math.min(10, Math.round(safeMul(effect.gainVerdictStacks, stackScale)));
      this.player.verdictStacks = Math.min(35, this.player.verdictStacks + add);
    }

    if (effect.gainEnergy) {
      const add = safeMul(effect.gainEnergy, Math.min(3, stackScale));
      this.player.energy = Math.min(
        this.player.maxEnergy + 3,
        safeAdd(this.player.energy, add)
      );
    }

    if (effect.gainBulletTime) {
      const add = safeMul(effect.gainBulletTime, st.btGainMul);
      this.player.bulletTime = Math.min(
        this.getMaxBulletTime(),
        safeAdd(this.player.bulletTime, add)
      );
    }

    if (effect.gainShield) {
      const add = Math.round(safeMul(effect.gainShield, Math.min(4, stackScale)));
      this.player.shield = Math.min(
        this.player.maxHp * 1.5,
        safeAdd(this.player.shield, add)
      );
    }

    if (effect.heal) {
      const add = Math.round(safeMul(effect.heal, Math.min(4, stackScale)));
      this.player.hp = Math.min(this.player.maxHp, safeAdd(this.player.hp, add));
    }

    if (effect.baseDamageAdd) {
      const add = safeMul(effect.baseDamageAdd, Math.min(4, stackScale));
      this.player.baseDamage = safeAdd(this.player.baseDamage, add);
    }

    if (effect.drawCards) {
      this.drawAndTriggerAutoCards(Math.min(3, effect.drawCards));
    }

    if (effect.rechargeStandardUses) {
      rechargeStandardCardUses(this.deck, Math.min(4, effect.rechargeStandardUses));
    }

    if (effect.fireHomingBolt && this.enemies.length > 0) {
      const target = this.findNearestEnemy(this.player.x, this.player.y);
      if (target) {
        const count = Math.min(8, effect.fireHomingBolt.count);
        const baseAngle = Math.atan2(target.y - this.player.y, target.x - this.player.x);
        const dmg = safeMul(
          safeMul(this.player.baseDamage, effect.fireHomingBolt.damageMul),
          safeMul(st.damageMul, Math.min(4, stackScale))
        );
        for (let i = 0; i < count; i++) {
          const offset = count === 1 ? 0 : (i / (count - 1) - 0.5) * 0.48;
          const a = baseAngle + offset;
          this.projectiles.spawn({
            friendly: true,
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(a) * 720,
            vy: Math.sin(a) * 720,
            radius: 5.5,
            damage: dmg,
            isCrit: this.rng.next() < st.critChance,
            pierceLeft: 1,
            bouncesLeft: 1,
            splitCount: 0,
            homing: 7.5,
            age: 0,
            maxAge: 2.0,
            spriteId: effect.fireHomingBolt.spriteId ?? 'proj_shard'
          });
        }
      }
    }

    if (effect.spawnSummon) {
      const sp = effect.spawnSummon;
      const count = Math.min(3, sp.count);
      for (let i = 0; i < count; i++) {
        this.spawnSummonUnit(sp, 1 + (stackScale - 1) * 0.25, i, count);
      }
    }

    if (effect.addAttackMod) {
      this.player.activeMods.push({
        spec: { ...effect.addAttackMod },
        remaining: effect.addAttackMod.durationSec
      });
    }

    if (effect.addBuffLaw) {
      this.player.activeBuffs.push({
        spec: { ...effect.addBuffLaw },
        remaining: effect.addBuffLaw.durationSec
      });
    }

    if (effect.directStrike && this.enemies.length > 0) {
      this.resolveDirectStrike(effect.directStrike, 1 + (stackScale - 1) * 0.25);
    }
  }

  public getMaxBulletTime(): number {
    let extra = 0;
    for (const r of this.player.relics) {
      const def = RELIC_MAP.get(r.id);
      if (def?.stats.btMaxAdd) extra += def.stats.btMaxAdd * r.stacks;
    }
    return this.player.maxBulletTime + extra;
  }

  public getEffectiveLawProjectileSpeedMul(friendly = false): number {
    const chMul = this.chapter.lawMod?.projectileSpeedMul ?? 1;
    const swMul = this.activeBattlefieldLaw?.projectileSpeedMul ?? 1;
    const rtMul = this.activeLawMod?.projectileSpeedMul ?? 1;
    const zoneMul = this.playerInLawZone
      ? friendly
        ? LAW_ZONE_BONUSES.friendlyProjectileSpeedMul
        : LAW_ZONE_BONUSES.enemyProjectileSpeedMul
      : 1;
    return chMul * swMul * rtMul * zoneMul;
  }

  public getStats(): ComputedPlayerStats {
    const chLaw = this.chapter.lawMod;
    const swLaw = this.activeBattlefieldLaw;
    const rtLaw = this.activeLawMod;
    const zoneCrit = this.playerInLawZone ? LAW_ZONE_BONUSES.critBonus : 0;
    const zoneGen = this.playerInLawZone ? LAW_ZONE_BONUSES.cardGenBonus : 0;
    const hazardBtGainMul =
      (this.playerInGauntletSigil ? 1.25 : 1) * (this.playerInChronoRift ? 1.35 : 1);
    const hazardFireRateMul = this.playerInGauntletSigil ? 1.18 : 1;
    return computePlayerStats(
      this.player,
      this.deck?.hand ?? EMPTY_HAND,
      (chLaw?.critBonus ?? 0) + (swLaw?.critBonus ?? 0) + (rtLaw?.critBonus ?? 0) + zoneCrit,
      (chLaw?.cardGenBonus ?? 0) + (swLaw?.cardGenBonus ?? 0) + (rtLaw?.cardGenBonus ?? 0) + zoneGen,
      this.statsScratch,
      safeMul(swLaw?.damageMul ?? 1, rtLaw?.damageMul ?? 1),
      (swLaw?.verdictMultBonus ?? 0) + (rtLaw?.verdictMultBonus ?? 0),
      (swLaw?.btGainMul ?? 1) * (rtLaw?.btGainMul ?? 1) * hazardBtGainMul,
      hazardFireRateMul
    );
  }

  public loadChapter(index: number): void {
    const gen = generateChapterFloor(index, this.rng);
    this.chapter = gen.chapter;
    this.chapterIndex = index;
    this.rooms = gen.rooms;
    this.activeBattlefieldLaw = null;
    this.activeLawMod = null;
    this.playerInLawZone = false;
    this.playerInGauntletSigil = false;
    this.playerInChronoRift = false;
    this.chronoRiftVerdictAcc = 0;
    this.currentHpScale = Math.pow(2.85, index - 1);
    this.currentDamageScale = 1 + (index - 1) * 1.04;
    this.currentSpeedScale = 1 + (index - 1) * 0.18;
    this.currentAffixes = [];
    this.enterRoom(gen.startId, null);
    this.showBanner(`${this.chapter.name} · ${this.chapter.subtitle}`, 2.6);
  }

  public loadEndlessFloor(floor: number): void {
    this.endlessFloor = floor;
    this.stats.endlessFloor = Math.max(this.stats.endlessFloor, floor);
    const spec = generateEndlessFloor(floor, this.rng);
    this.chapter = spec.chapterVisual;
    this.chapterIndex = spec.chapterVisual.index;
    this.activeLawMod = null;
    this.playerInLawZone = false;
    this.playerInGauntletSigil = false;
    this.playerInChronoRift = false;
    this.chronoRiftVerdictAcc = 0;
    this.currentHpScale = spec.hpScale;
    this.currentDamageScale = spec.damageScale;
    this.currentSpeedScale = spec.speedScale;
    this.currentAffixes = spec.affixes;
    this.rooms = new Map([[spec.room.id, spec.room]]);
    this.enterRoom(spec.room.id, null);
    this.showBanner(
      `永恒爬塔 · 第 ${floor} 层${
        spec.isBossFloor
          ? isEndlessApexFloor(floor)
            ? ' [融合 BOSS · APEX]'
            : ' [融合 BOSS]'
          : ''
      }`,
      2.2
    );
  }

  public enterRoom(
    roomId: string,
    enteredFrom: 'N' | 'S' | 'E' | 'W' | null
  ): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    this.currentRoom = room;
    room.visited = true;
    this.projectiles.reset();
    this.dangerZones.reset();
    this.enemies = [];
    this.summons = [];
    this.summonGraveyard = [];
    this.undyingSwarmCharges = 0;
    this.swarmLinks.length = 0;
    this.swarmLinkTickTimer = 0;
    this.player.swarmFocusActive = false;
    this.playerInLawZone = false;
    this.playerInGauntletSigil = false;
    this.playerInChronoRift = false;
    this.chronoRiftVerdictAcc = 0;
    this.bursts = [];
    this.relicTriggerDispatcher.resetRoomCaps();
    this.lastShot.resetRoom();
    this.sequenceCombo.resetRoom();
    this.deck.roomDiscardCount = 0;
    this.pendingSequenceCard = null;
    purgeEphemeralOnRoomExit(this.deck, this.rng, this.bus);

    // Position player cleanly inside room away from doors
    if (enteredFrom === 'N') {
      this.player.x = ARENA_W * 0.5;
      this.player.y = ARENA_H - WALL_PAD - 56;
    } else if (enteredFrom === 'S') {
      this.player.x = ARENA_W * 0.5;
      this.player.y = WALL_PAD + 56;
    } else if (enteredFrom === 'E') {
      this.player.x = WALL_PAD + 56;
      this.player.y = ARENA_H * 0.5;
    } else if (enteredFrom === 'W') {
      this.player.x = ARENA_W - WALL_PAD - 56;
      this.player.y = ARENA_H * 0.5;
    } else {
      this.player.x = ARENA_W * 0.5;
      this.player.y = ARENA_H * 0.72;
    }

    if (!room.cleared && room.enemyWaveIds.length > 0) {
      if (room.type === 'gauntlet') {
        room.gauntletWave = 1;
        this.spawnEnemyWave(room.enemyWaveIds);
        this.pushAudio({ type: 'boss_warn', phase: 1 });
        this.showBanner('双精英车轮战 · 第一波！', 2.0);
      } else {
        this.spawnEnemyWave(room.enemyWaveIds);
        if (room.type === 'boss') {
          const boss = this.enemies.find((e) => e.role === 'boss');
          this.pushAudio({ type: 'boss_warn', phase: 1 });
          if (boss) {
            this.showBanner(`警告 · ${boss.name} 降临！`, 2.0);
            this.bursts.push({
              x: boss.x,
              y: boss.y,
              radius: 240,
              color: '#fb923c',
              age: 0,
              maxAge: 0.5,
              kind: 'ring'
            });
          }
        }
      }
    } else if (room.type === 'treasure' && !room.treasureOpened) {
      room.treasureOpened = true;
      this.openRewardChoice('relic');
    } else if (room.type === 'shop') {
      this.prepareShopInventory();
    } else if (
      this.mode === 'campaign' &&
      enteredFrom === null &&
      room.type === 'forge_altar' &&
      !room.specialResolved
    ) {
      room.specialResolved = true;
      for (const h of room.hazards) {
        if (h.type === 'forge_altar_prop') h.used = true;
      }
      this.openForgeAltarChoice();
    } else if (
      this.mode === 'campaign' &&
      enteredFrom === null &&
      room.type === 'law_switch' &&
      !room.specialResolved
    ) {
      room.specialResolved = true;
      for (const h of room.hazards) {
        if (h.type === 'law_switch_prop') h.used = true;
      }
      this.openLawSwitchChoice();
    }
  }

  private spawnEnemyWave(waveIds: string[]): void {
    const count = waveIds.length;
    const independentBossCount = waveIds.filter(
      (id) => id.startsWith('boss_') && id !== 'boss_twin_paradox'
    ).length;
    let independentBossSeen = 0;
    for (let i = 0; i < count; i++) {
      const defId = waveIds[i];
      const isBoss = defId.startsWith('boss_');
      const angle = (Math.PI * 2 * i) / Math.max(1, count);
      const dist = isBoss ? 0 : 180 + (i % 2) * 75;
      let sx = isBoss ? ARENA_W * 0.5 : ARENA_W * 0.5 + Math.cos(angle) * dist;
      let sy = isBoss ? ARENA_H * 0.3 : ARENA_H * 0.38 + Math.sin(angle) * dist * 0.6;
      if (isBoss && defId !== 'boss_twin_paradox' && independentBossCount > 1) {
        const offset = (independentBossSeen - (independentBossCount - 1) * 0.5) * 260;
        sx = ARENA_W * 0.5 + offset;
        independentBossSeen++;
      }
      // Ensure spawn isn't right on top of player
      if (Math.hypot(sx - this.player.x, sy - this.player.y) < 170) {
        sx = ARENA_W - this.player.x;
        sy = ARENA_H - this.player.y;
      }
      if (defId === 'boss_twin_paradox') {
        const groupId = `twin_paradox_${this.currentRoom.id}`;
        const offsets = [-150, 150];
        for (let k = 0; k < 2; k++) {
          const twin = spawnEnemyEntity(
            defId,
            ARENA_W * 0.5 + offsets[k],
            ARENA_H * 0.3,
            this.currentHpScale,
            this.currentDamageScale,
            this.currentSpeedScale,
            this.currentAffixes,
            this.rng
          );
          twin.sharedHpGroupId = groupId;
          twin.twinCoreIndex = k as 0 | 1;
          twin.name = k === 0 ? '双生悖论·α核' : '双生悖论·β核';
          twin.fireInterval = Number((twin.fireInterval * 1.42).toFixed(2));
          twin.fireCooldown = 0.7 + k * 0.45;
          this.enemies.push(twin);
        }
        continue;
      }
      this.enemies.push(
        spawnEnemyEntity(
          defId,
          sx,
          sy,
          this.currentHpScale,
          this.currentDamageScale,
          this.currentSpeedScale,
          this.currentAffixes,
          this.rng
        )
      );
    }
  }

  public triggerDodge(): boolean {
    if (this.phase !== 'playing') return false;
    if (this.player.dodgeCooldown > 0) return false;
    let dx = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    let dy = (this.input.down ? 1 : 0) - (this.input.up ? 1 : 0);
    if (dx === 0 && dy === 0) {
      dx = this.player.aimX - this.player.x;
      dy = this.player.aimY - this.player.y;
    }
    const len = Math.hypot(dx, dy) || 1;
    this.player.dodgeDirX = dx / len;
    this.player.dodgeDirY = dy / len;
    this.player.dodgeTimer = 0.17;
    this.player.invulnTimer = Math.max(this.player.invulnTimer, 0.28);
    this.player.dodgeCooldown = 0.72;
    this.pushAudio({ type: 'dodge' });
    this.bus.emit('onDodge', { x: this.player.x, y: this.player.y });
    return true;
  }

  public playAnchoredCard(slotIndex: number): boolean {
    if (this.phase !== 'playing') return false;
    const card = this.deck.anchored[slotIndex];
    if (!card || card.cooldownRemaining > 0) return false;
    return this.executeCard(card, true);
  }

  public playHandCard(handIndex: number): boolean {
    if (this.phase !== 'playing') return false;
    const card = this.deck.hand[handIndex];
    if (!card) return false;
    return this.executeCard(card, false);
  }

  public discardHandCard(slotIndex: number): boolean {
    if (this.phase !== 'playing') return false;
    const removed = discardCard(this.deck, slotIndex, this.bus);
    if (!removed) return false;

    const def = getCardDef(removed.defId);
    const reaction = this.sequenceCombo.recordDiscard();
    this.handleDiscardSynergyHook(removed, def, slotIndex);

    if (reaction.triggerTripletCascade) {
      this.triggerTripletCascadeBurst('matching');
    }

    if (this.deck.hand.length === 0) {
      this.drawAndTriggerAutoCards(1);
    }
    this.pushAudio({ type: 'card_discard', combo: this.player.comboCount, intensity: 0.85 });
    this.tactile.recordCardDiscard(this.player.x, this.player.y);
    return true;
  }

  public swapHandSlots(indexA: number, indexB: number): boolean {
    if (this.phase !== 'playing') return false;
    const swapped = swapMagazineSlots(this.deck, indexA, indexB, this.bus);
    if (!swapped) return false;
    this.sequenceCombo.recordSwapOrRotate(indexA === 0 || indexB === 0);
    this.pushAudio({
      type: 'chamber_click',
      comboTier: this.player.magazine.comboTier
    });
    return true;
  }

  public rotateHand(direction: 'left' | 'right'): boolean {
    if (this.phase !== 'playing') return false;
    const rotated = rotateMagazine(this.deck, direction, this.bus);
    if (!rotated) return false;
    this.sequenceCombo.recordSwapOrRotate(true);
    this.pushAudio({
      type: 'chamber_click',
      comboTier: this.player.magazine.comboTier
    });
    return true;
  }

  public reorderHand(fromIndex: number, toIndex: number): boolean {
    if (this.phase !== 'playing') return false;
    const ok = reorderHandCard(this.deck.hand, fromIndex, toIndex);
    if (ok) {
      this.sequenceCombo.recordSwapOrRotate(fromIndex === 0 || toIndex === 0);
      this.pushAudio({
        type: 'chamber_click',
        comboTier: this.player.magazine.comboTier
      });
    }
    return ok;
  }

  public swapHand(idxA: number, idxB: number): boolean {
    if (this.phase !== 'playing') return false;
    const ok = swapHandCards(this.deck.hand, idxA, idxB);
    if (ok) {
      this.sequenceCombo.recordSwapOrRotate(idxA === 0 || idxB === 0);
      this.pushAudio({
        type: 'chamber_click',
        comboTier: this.player.magazine.comboTier
      });
    }
    return ok;
  }

  public rotateMagazine(direction: 1 | -1 = 1): boolean {
    if (this.phase !== 'playing') return false;
    const ok =
      direction >= 0
        ? rotateBackToChamberFront(this.deck.hand)
        : rotateChamberFrontToBack(this.deck.hand);
    if (ok) {
      this.sequenceCombo.recordSwapOrRotate(true);
      this.pushAudio({
        type: 'chamber_click',
        comboTier: this.player.magazine.comboTier
      });
    }
    return ok;
  }

  public getSynthesisPairs(): SynthesisPreviewPair[] {
    return findSynthesisPairsInHand(this.deck.hand);
  }

  public previewSynthesis(
    indexA: number,
    indexB: number
  ): SynthesisMatchResult | null {
    if (indexA === indexB) return null;
    const cardA = this.deck.hand[indexA];
    const cardB = this.deck.hand[indexB];
    if (!cardA || !cardB) return null;
    return resolveSynthesisMatch(cardA, cardB);
  }

  public fuseHandCards(indexA: number, indexB: number): CardInstance | null {
    if (this.phase !== 'playing') return null;
    if (indexA === indexB) return null;
    const cardA = this.deck.hand[indexA];
    const cardB = this.deck.hand[indexB];
    if (!cardA || !cardB) return null;

    const match = resolveSynthesisMatch(cardA, cardB);
    if (!match) return null;

    const hi = Math.max(indexA, indexB);
    const lo = Math.min(indexA, indexB);
    this.deck.hand.splice(hi, 1);
    this.deck.hand.splice(lo, 1);

    const forged = createForgedCardInstance(cardA, cardB, match);
    this.placeForgedCardInHand(forged);
    this.recordSynthesisEvent('manual', match, [cardA.defId, cardB.defId]);
    return forged;
  }

  public quickFuseTopPair(): CardInstance | null {
    if (this.phase !== 'playing') return null;
    const pairs = this.getSynthesisPairs();
    if (pairs.length === 0) return null;
    return this.fuseHandCards(pairs[0].indexA, pairs[0].indexB);
  }

  private placeForgedCardInHand(forged: CardInstance): void {
    if (this.deck.hand.length < this.deck.maxHandSize) {
      this.deck.hand.push(forged);
    } else {
      const replaceIdx = this.deck.hand.findIndex(
        (c) =>
          getCardDef(c.defId).lifecycle === 'EPHEMERAL' &&
          !getCardDef(c.defId).tags.includes('forged') &&
          !c.isInterference
      );
      if (replaceIdx >= 0) {
        this.deck.hand.splice(replaceIdx, 1);
        this.deck.hand.push(forged);
      } else {
        this.deck.hand.push(forged);
      }
    }
    this.deck.generatedCount += 1;
    if (getCardDef(forged.defId).lifecycle === 'EPHEMERAL') {
      this.stats.ephemeralGenerated += 1;
    }
  }

  private recordSynthesisEvent(
    trigger: 'manual' | 'sequence',
    match: SynthesisMatchResult,
    inputCardIds: [string, string]
  ): void {
    this.stats.cardsSynthesized += 1;
    this.lastSynthesizedCardId = match.resultCardId;
    this.lastSynthesisFlashTimer = 1.6;
    const resultDef = getCardDef(match.resultCardId);
    this.pushAudio({ type: 'card_synth', combo: this.player.comboCount });
    this.notifySynthesisFuse();
    this.bursts.push({
      x: this.player.x,
      y: this.player.y,
      radius: 92,
      color: '#fde047',
      age: 0,
      maxAge: 0.42,
      kind: 'ring'
    });
    this.showBanner(
      `${trigger === 'manual' ? '手牌合成' : '连锁合成'} · ${resultDef.name} (时长×${match.durationScale.toFixed(2)})`,
      1.6
    );
    this.bus.emit('onCardSynthesized', {
      trigger,
      mode: match.mode,
      recipeId: match.recipeId,
      inputCardIds,
      resultCardId: match.resultCardId,
      fusionTier: match.fusionTier,
      durationScale: match.durationScale
    });
  }

  private handleDiscardSynergyHook(
    card: CardInstance,
    def: CardDef,
    slotIndex: number
  ): void {
    if (this.resolvingSequenceHook) return;
    this.resolvingSequenceHook = true;
    try {
      const st = this.getStats();
      const levelScale = 1 + card.upgradeLevel * 0.28 + card.overlimitStacks * 0.45;
      let empoweredByCard = false;

      if (def.onDiscardEffects) {
        this.applyCardEffectBundle(card, def, def.onDiscardEffects, st, levelScale, true);
      }

      switch (def.sequenceHook) {
        case 'eject_shrapnel_casing': {
          this.firePlayerVolley(
            this.player.x,
            this.player.y,
            this.player.aimX,
            this.player.aimY,
            {
              count: 5,
              damageMul: safeMul(0.75, levelScale),
              speed: 620,
              spreadDeg: 46,
              radius: 5,
              pierce: 1,
              spriteId: 'proj_brass_shrapnel'
            },
            'player'
          );
          this.sequenceCombo.empowerNextBullet({ damageMul: 1.2 }, 1);
          empoweredByCard = true;
          break;
        }
        case 'discard_vent_capacitor': {
          this.player.bulletTime = Math.min(
            this.getMaxBulletTime(),
            this.player.bulletTime + 15 * st.btGainMul
          );
          this.player.energy = Math.min(this.player.maxEnergy + 3, this.player.energy + 1);
          this.sequenceCombo.empowerNextBullet({ pierceAdd: 1 }, 1);
          empoweredByCard = true;
          break;
        }
        case 'shell_recycler_loader': {
          this.drawAndTriggerAutoCards(1);
          this.sequenceCombo.oddSlotDamageBonus = Math.min(
            0.9,
            safeAdd(this.sequenceCombo.oddSlotDamageBonus, 0.15)
          );
          this.sequenceCombo.empowerNextBullet({ damageMul: 1.15 }, 1);
          empoweredByCard = true;
          break;
        }
        case 'scrap_salvo_primer': {
          const shards = Math.min(12, Math.max(1, Math.round(this.sequenceCombo.roomDiscardCount)));
          this.firePlayerVolley(
            this.player.x,
            this.player.y,
            this.player.aimX,
            this.player.aimY,
            {
              count: shards,
              damageMul: safeMul(0.65, levelScale),
              speed: 640,
              spreadDeg: 32,
              radius: 5,
              homing: 5.5,
              spriteId: 'proj_brass_shrapnel'
            },
            'player'
          );
          this.sequenceCombo.empowerNextBullet({ damageMul: 1.12 }, 1);
          empoweredByCard = true;
          break;
        }
        case 'hot_brass_overload': {
          for (const e of this.enemies) {
            if (Math.hypot(e.x - this.player.x, e.y - this.player.y) <= 260) {
              e.burnSec = Math.max(e.burnSec, 4.0);
              e.burnDps = Math.max(e.burnDps, safeMul(18, st.damageMul));
            }
          }
          this.bursts.push({
            x: this.player.x,
            y: this.player.y,
            radius: 170,
            color: '#f97316',
            age: 0,
            maxAge: 0.3,
            kind: 'ring'
          });
          this.sequenceCombo.empowerNextBullet({ burnDps: 20, damageMul: 1.15 }, 1);
          empoweredByCard = true;
          break;
        }
        case 'ejection_magnet_coil': {
          this.resolveTacticalEffect({ kind: 'black_hole', radius: 220, power: 0.8 }, levelScale);
          for (const e of this.enemies) {
            if (Math.hypot(e.x - this.player.aimX, e.y - this.player.aimY) <= 240) {
              e.vulnerableSec = Math.max(e.vulnerableSec, 4.0);
              e.vulnerableMul = Math.max(e.vulnerableMul, 1.35);
            }
          }
          this.sequenceCombo.empowerNextBullet({ vulnerableMul: 1.35, damageMul: 1.15 }, 1);
          empoweredByCard = true;
          break;
        }
        case 'jettison_rail_slug': {
          if (slotIndex === 0) {
            this.firePlayerVolley(
              this.player.x,
              this.player.y,
              this.player.aimX,
              this.player.aimY,
              {
                count: 1,
                damageMul: safeMul(2.4, levelScale),
                speed: 980,
                spreadDeg: 0,
                radius: 8,
                pierce: 6,
                isLaser: true,
                spriteId: 'proj_rail_slug'
              },
              'player'
            );
            this.addShake(6);
          }
          this.sequenceCombo.empowerNextBullet({ pierceAdd: 2, damageMul: 1.2 }, 1);
          empoweredByCard = true;
          break;
        }
        case 'law_of_spent_brass': {
          this.sequenceCombo.lawOfSpentBrassTimer = Math.max(
            this.sequenceCombo.lawOfSpentBrassTimer,
            18
          );
          this.sequenceCombo.empowerNextBullet({ damageMul: 1.25, critChanceAdd: 0.15 }, 2);
          empoweredByCard = true;
          break;
        }
        default:
          break;
      }

      if (!empoweredByCard) {
        // Baseline eject reward: modest next-bullet empowerment for tactical discarding
        this.sequenceCombo.empowerNextBullet({ damageMul: 1.08 }, 1);
      }
    } finally {
      this.resolvingSequenceHook = false;
    }
  }

  private triggerTripletCascadeBurst(kind: 'matching' | 'distinct'): void {
    const st = this.getStats();
    const scale = this.sequenceCombo.computeCascadeScaling(this.sequenceCombo.comboLength);
    this.firePlayerVolley(
      this.player.x,
      this.player.y,
      this.player.aimX,
      this.player.aimY,
      {
        count: kind === 'matching' ? 3 : 4,
        damageMul: safeMul(0.62, scale),
        speed: 740,
        spreadDeg: 28,
        radius: 5,
        pierce: 1,
        homing: 3.5,
        spriteId: 'proj_triad_arc'
      },
      'player'
    );
    this.bursts.push({
      x: this.player.x,
      y: this.player.y,
      radius: 120,
      color: kind === 'matching' ? '#fbbf24' : '#38bdf8',
      age: 0,
      maxAge: 0.28,
      kind: 'ring'
    });
    if (this.sequenceCombo.lawOfUnbrokenCadenceTimer > 0) {
      const created = generateEphemeralCard(
        this.deck,
        'temp_shard_bolt',
        1,
        this.bus,
        'law_of_unbroken_cadence'
      );
      this.stats.ephemeralGenerated += created.length;
      if (this.enemies.length > 0) {
        this.resolveDirectStrike(
          { kind: 'chain_lightning', damageMul: safeMul(0.85, scale), radius: 260, targets: 3 },
          1
        );
      }
    }
    if (st.autoChainNext) {
      this.addShake(3);
    }
  }

  private applySequenceCardHook(
    _card: CardInstance,
    def: CardDef,
    slotIndex: number,
    evalResult: SequenceEvalResult,
    levelScale: number,
    prevRecord: { tags: readonly string[]; category: string } | null
  ): { extraDamageMul: number; extraProjectiles: number; extraRecoilMul: number } {
    let extraDamageMul = 1;
    let extraProjectiles = 0;
    let extraRecoilMul = 1;

    switch (def.sequenceHook) {
      case 'scrap_salvo_primer': {
        const shards = Math.min(12, Math.round(this.sequenceCombo.roomDiscardCount));
        if (shards > 0) {
          extraProjectiles += shards;
        }
        break;
      }
      case 'law_of_spent_brass': {
        this.sequenceCombo.lawOfSpentBrassTimer = 18;
        this.sequenceCombo.empowerNextBullet({ damageMul: 1.25 }, 2);
        break;
      }
      case 'tactical_slide_swap': {
        if (this.deck.hand.length >= 2) {
          swapMagazineSlots(this.deck, 0, 1, this.bus);
          this.sequenceCombo.recordSwapOrRotate(true);
        }
        this.sequenceCombo.empowerNextBullet({ critChanceAdd: 0.25 }, 1);
        break;
      }
      case 'chamber_index_pulse': {
        if (this.deck.hand.length >= 2) {
          rotateMagazine(this.deck, 'left', this.bus);
          this.sequenceCombo.recordSwapOrRotate(true);
        }
        this.sequenceCombo.forceFirstBulletNext = true;
        break;
      }
      case 'parity_flip_barrel': {
        for (let i = 0; i + 1 < this.deck.hand.length; i += 2) {
          swapMagazineSlots(this.deck, i, i + 1, this.bus);
        }
        this.sequenceCombo.recordSwapOrRotate(true);
        this.sequenceCombo.parityFlipTimer = 4.0;
        break;
      }
      case 'kinetic_rack_shift': {
        const stacks = this.sequenceCombo.consumeSwapRotateStacks();
        extraProjectiles += Math.min(4, stacks);
        break;
      }
      case 'twin_chamber_sync': {
        if (this.deck.hand.length >= 2) {
          rotateMagazine(this.deck, 'right', this.bus);
          this.sequenceCombo.recordSwapOrRotate(true);
        }
        this.sequenceCombo.guaranteedPairNext = true;
        break;
      }
      case 'revolver_spin_gambit': {
        for (let spin = 0; spin < 3; spin++) {
          if (this.deck.hand.length >= 2) {
            rotateMagazine(this.deck, 'left', this.bus);
            this.sequenceCombo.recordSwapOrRotate(true);
          }
          this.firePlayerVolley(
            this.player.x,
            this.player.y,
            this.player.aimX,
            this.player.aimY,
            {
              count: 3,
              damageMul: safeMul(0.55, levelScale),
              speed: 680,
              spreadDeg: 34,
              radius: 5,
              spriteId: 'proj_cadence_bolt'
            },
            'player'
          );
        }
        break;
      }
      case 'breach_order_breaker': {
        if (this.sequenceCombo.slot0SwappedTimer > 0) {
          extraDamageMul = safeMul(extraDamageMul, 1.6);
        }
        break;
      }
      case 'law_of_chamber_order': {
        this.sequenceCombo.lawOfChamberOrderTimer = 18;
        this.sequenceCombo.empowerNextBullet({ damageMul: 1.3, bounceAdd: 1 }, 1);
        break;
      }
      case 'seq_spark_relay': {
        if (slotIndex === 0) {
          this.sequenceCombo.empowerNextBullet({ chainLightning: true, damageMul: 1.15 }, 1);
        }
        break;
      }
      case 'cadence_link_bolt': {
        if (
          prevRecord &&
          (prevRecord.tags.includes('projectile') || prevRecord.tags.includes('cascade'))
        ) {
          this.sequenceCombo.comboLength = safeAdd(this.sequenceCombo.comboLength, 1);
          extraRecoilMul = safeMul(extraRecoilMul, 0.7);
        }
        break;
      }
      case 'triad_resonance_arc': {
        if (evalResult.tripletTriggered && evalResult.tripletKind === 'distinct') {
          this.resolveDirectStrike(
            { kind: 'chain_lightning', damageMul: safeMul(1.55, levelScale), radius: 320, targets: 3 },
            levelScale
          );
        }
        break;
      }
      case 'odd_chamber_amplifier': {
        if (slotIndex >= 0 && slotIndex % 2 === 1) {
          this.sequenceCombo.empowerNextBullet({ damageMul: 1.4, splitAdd: 1 }, 1);
        }
        break;
      }
      case 'even_chamber_stabilizer': {
        if (slotIndex >= 0 && slotIndex % 2 === 0) {
          this.sequenceCombo.empowerNextBullet({ recoilMul: 0.6 }, 1);
          this.player.bulletTime = Math.min(
            this.getMaxBulletTime(),
            this.player.bulletTime + 8 * this.getStats().btGainMul
          );
        }
        break;
      }
      case 'domino_tracer_round': {
        this.sequenceCombo.empowerNextBullet({ damageMul: 1.25 }, 1);
        this.sequenceCombo.guaranteedPairNext = true;
        break;
      }
      case 'crescendo_rail_finale': {
        const comboScale = this.sequenceCombo.computeCascadeScaling(
          Math.max(1, evalResult.comboLength)
        );
        extraDamageMul = safeMul(extraDamageMul, comboScale);
        break;
      }
      case 'law_of_unbroken_cadence': {
        this.sequenceCombo.lawOfUnbrokenCadenceTimer = 18;
        this.sequenceCombo.comboDecayTimer = 8.0;
        break;
      }
      default:
        break;
    }

    return { extraDamageMul, extraProjectiles, extraRecoilMul };
  }

  public canPlayCard(card: CardInstance, fromAnchored = false): boolean {
    if (this.phase !== 'playing') return false;
    const def = getCardDef(card.defId);
    if (fromAnchored && card.cooldownRemaining > 0) return false;
    if (def.lifecycle === 'SPECIAL') {
      if (def.specialRule === 'ONLY_IN_BULLET_TIME' && !this.player.bulletTimeActive) {
        return false;
      }
      if (def.specialRule === 'BLOOD_PACT') {
        return this.player.hp > (def.bloodCost ?? 10);
      }
      if (def.specialRule === 'CHARGE_ON_KILL') {
        return card.killCharge >= (def.killChargeRequired ?? 4);
      }
      if (def.specialRule === 'STREAK_FREE') {
        if (this.player.comboCount >= (def.streakRequired ?? 3)) {
          return true;
        }
      }
    }
    return this.player.energy >= def.cost;
  }

  private drawAndTriggerAutoCards(count: number): void {
    const willReshuffle =
      this.deck.drawPile.length < count && this.deck.discardPile.length > 0;
    const drawn = drawCards(this.deck, count, this.rng, this.bus);
    if (willReshuffle && drawn.length > 0 && !this.tactile.reloadActive) {
      this.tactile.startReload(0.42);
    }
    for (const c of drawn) {
      const def = getCardDef(c.defId);
      if (def.lifecycle === 'SPECIAL' && def.specialRule === 'AUTO_ON_DRAW') {
        this.executeCard(c, false, true);
      }
    }
  }

  /**
   * Clears the active weapon stance back to null so primary fire returns to the
   * default archetype weapon / Barrage chamber pattern.
   */
  public clearWeaponStance(): boolean {
    if (!this.player.weaponStance) return false;
    this.player.weaponStance = null;
    this.player.fireCooldown = Math.min(this.player.fireCooldown, 0.08);
    this.bursts.push({
      x: this.player.x,
      y: this.player.y,
      radius: 36,
      color: '#94a3b8',
      age: 0,
      maxAge: 0.2,
      kind: 'ring'
    });
    return true;
  }

  private executeCard(
    card: CardInstance,
    fromAnchored: boolean,
    bypassChecks = false,
    stanceResolution: StanceVolleyResolution | null = null
  ): boolean {
    const def = getCardDef(card.defId);
    if (!bypassChecks && !this.canPlayCard(card, fromAnchored)) return false;

    if (!bypassChecks) {
      if (def.lifecycle === 'SPECIAL' && def.specialRule === 'BLOOD_PACT') {
        const hpCost = def.bloodCost ?? 10;
        this.player.hp = Math.max(1, this.player.hp - hpCost);
      } else if (
        def.lifecycle === 'SPECIAL' &&
        def.specialRule === 'STREAK_FREE' &&
        this.player.comboCount >= (def.streakRequired ?? 3)
      ) {
        // Free play when kill streak threshold is met
      } else {
        this.player.energy = Math.max(0, this.player.energy - def.cost);
      }
    }

    const st = this.getStats();
    const isSoleCardInHand =
      !fromAnchored &&
      this.deck.hand.length === 1 &&
      this.deck.hand[0].uid === card.uid;
    const slotIndex = fromAnchored
      ? -1
      : this.deck.hand.findIndex((c) => c.uid === card.uid);
    const prevHist = this.sequenceCombo.getHistory();
    const prevRecord = prevHist.length > 0 ? prevHist[prevHist.length - 1] : null;
    const seqEval = this.sequenceCombo.evaluateCardPlay(def, slotIndex, fromAnchored);
    const fusionPower = computeFusionPowerScale(card.fusionTier);
    const growthPower = computeGrowthScale(card.growthStacks);
    let levelScale = safeMul(
      safeMul(1 + card.upgradeLevel * 0.28 + card.overlimitStacks * 0.45, fusionPower),
      growthPower
    );
    const fx = def.effects;
    if (
      isSoleCardInHand &&
      (fx.lastShotAmplify || def.specialRule === 'LAST_SHOT_AMPLIFY')
    ) {
      const ampSpec = fx.lastShotAmplify;
      const ampMul = this.lastShot.computeLastShotAmplifyMul(
        ampSpec?.baseMul ?? 1.35,
        ampSpec?.perStreakBonus ?? 0.22,
        ampSpec?.maxStreakMul ?? 4.0
      );
      levelScale = safeMul(levelScale, ampMul);
    }
    const hookBonus = this.applySequenceCardHook(
      card,
      def,
      slotIndex,
      seqEval,
      levelScale,
      prevRecord
    );
    const effectiveLevelScale = safeMul(
      safeMul(levelScale, seqEval.damageMul),
      hookBonus.extraDamageMul
    );
    const repeatCount =
      def.lifecycle === 'SPECIAL' && def.specialRule === 'ECHO_REPEAT' ? 2 : 1;

    const cardBallistics =
      !fromAnchored && (this.player.archetype === 'barrage' || Boolean(def.ballistics))
        ? resolveBallisticsForCard(def)
        : null;
    const shotBallistics = cardBallistics
      ? applyShotBallistics(
          this.player.magazine,
          cardBallistics,
          Math.atan2(this.player.aimY - this.player.y, this.player.aimX - this.player.x)
        )
      : null;

    if (shotBallistics) {
      if (shotBallistics.caliberWeight >= 1.4 && !shotBallistics.recoilCancelled) {
        this.addShake(Math.min(5.5, shotBallistics.caliberWeight * 2.4));
      }
      const baseRecovery = Math.max(
        0.06,
        shotBallistics.recoveryDelaySec / Math.max(0.75, st.fireRateMul)
      );
      const scaledRecovery = stanceResolution
        ? Math.max(0.05, Math.min(0.85, safeMul(baseRecovery, stanceResolution.fireIntervalMul)))
        : baseRecovery;
      this.player.fireCooldown = Math.max(this.player.fireCooldown, scaledRecovery);
    }

    for (let rep = 0; rep < repeatCount; rep++) {
      this.applyCardEffectBundle(
        card,
        def,
        fx,
        st,
        effectiveLevelScale,
        false,
        seqEval,
        hookBonus.extraProjectiles,
        rep === 0 ? shotBallistics : null,
        false,
        stanceResolution
      );
    }

    if (seqEval.chainLightning && this.enemies.length > 0) {
      this.resolveDirectStrike(
        { kind: 'chain_lightning', damageMul: 0.9, radius: 260, targets: 3 },
        levelScale
      );
    }
    if ((seqEval.burnDps > 0 || seqEval.vulnerableMul > 1) && this.enemies.length > 0) {
      for (const e of this.enemies) {
        if (Math.hypot(e.x - this.player.aimX, e.y - this.player.aimY) <= 220) {
          if (seqEval.burnDps > 0) {
            e.burnSec = Math.max(e.burnSec, 3.5);
            e.burnDps = Math.max(e.burnDps, safeMul(seqEval.burnDps, st.damageMul));
          }
          if (seqEval.vulnerableMul > 1) {
            e.vulnerableSec = Math.max(e.vulnerableSec, 3.5);
            e.vulnerableMul = Math.max(e.vulnerableMul, seqEval.vulnerableMul);
          }
        }
      }
    }

    if (
      def.lifecycle === 'SPECIAL' &&
      def.specialRule === 'COPY_LAST_PLAYED' &&
      this.lastPlayedCardDefId
    ) {
      const copiedDef = getCardDef(this.lastPlayedCardDefId);
      this.applyCardEffectBundle(
        card,
        copiedDef,
        copiedDef.effects,
        st,
        effectiveLevelScale,
        true
      );
    }

    const prevDef = this.lastPlayedCardDefId ? getCardDef(this.lastPlayedCardDefId) : null;
    const isLastBullet = !fromAnchored && this.deck.hand.length === 1;
    const heavy = isHeavyCard(def);
    const aimAngle = Math.atan2(this.player.aimY - this.player.y, this.player.aimX - this.player.x);
    const accentColor = ARCHETYPES[this.player.archetype].accentColor;

    if (def.specialRule !== 'COPY_LAST_PLAYED') {
      this.lastPlayedCardDefId = card.defId;
    }

    if (seqEval.tripletTriggered && seqEval.tripletKind && !this.resolvingSequenceHook) {
      this.resolvingSequenceHook = true;
      try {
        this.triggerTripletCascadeBurst(seqEval.tripletKind);
      } finally {
        this.resolvingSequenceHook = false;
      }
    }

    if (def.recoilWeight && def.recoilWeight > 0) {
      const baseRecoilDelay = safeMul(
        safeMul(def.recoilWeight, seqEval.recoilMul),
        hookBonus.extraRecoilMul
      );
      const recoilDelay = stanceResolution
        ? safeMul(baseRecoilDelay, stanceResolution.fireIntervalMul)
        : baseRecoilDelay;
      this.player.fireCooldown = Math.max(this.player.fireCooldown, Math.min(0.65, recoilDelay));
    }

    if (stanceResolution) {
      this.applyStanceRecoilAndSlash(
        stanceResolution,
        st,
        Boolean(shotBallistics?.recoilCancelled)
      );
    }

    resolveCardPostPlay(this.deck, card, fromAnchored, this.bus);
    if (shotBallistics?.shouldRotateBackToFront && this.deck.hand.length >= 2) {
      rotateBackToChamberFront(this.deck.hand);
      this.pushAudio({
        type: 'chamber_click',
        comboTier: this.player.magazine.comboTier
      });
    }
    if (seqEval.pairTriggered || seqEval.tripletTriggered || seqEval.empoweredConsumed) {
      this.bus.emit('onSequenceCombo', {
        cardId: card.defId,
        slotIndex,
        comboLength: seqEval.comboLength,
        pairTriggered: seqEval.pairTriggered,
        tripletTriggered: seqEval.tripletTriggered,
        tripletKind: seqEval.tripletKind,
        empowered: seqEval.empoweredConsumed,
        damageMul: seqEval.damageMul
      });
    }
    this.stats.cardsPlayed += 1;
    this.pushAudio({
      type: 'card_play',
      combo: this.player.comboCount,
      comboTier: shotBallistics?.comboTier
    });

    // Played-sequence auto-synthesis: resolves recipe/tag-pair when two compatible hand cards execute in sequence
    if (!fromAnchored && !bypassChecks) {
      const prevSeq = this.pendingSequenceCard;
      if (prevSeq && shouldSequenceAutoSynthesize(prevSeq, card)) {
        const seqMatch = resolveSynthesisMatch(prevSeq, card);
        if (seqMatch) {
          const forged = createForgedCardInstance(prevSeq, card, seqMatch);
          this.placeForgedCardInHand(forged);
          this.pendingSequenceCard = null;
          this.recordSynthesisEvent('sequence', seqMatch, [prevSeq.defId, card.defId]);
        } else if (!def.tags.includes('forged') && def.rarity !== 'curse' && !card.isInterference) {
          this.pendingSequenceCard = { ...card };
        }
      } else if (
        !def.tags.includes('forged') &&
        def.rarity !== 'curse' &&
        !card.isInterference &&
        def.lifecycle !== 'ANCHORED'
      ) {
        this.pendingSequenceCard = { ...card };
      }
    }

    // Last-shot state machine: emit onLastCardPlayed / onHandEmpty and run bounded loop generation before grace refill
    if (!fromAnchored && this.deck.hand.length === 0) {
      const record = this.lastShot.recordLastCardPlayed();
      this.bus.emit('onLastCardPlayed', {
        cardId: card.defId,
        lifecycle: def.lifecycle,
        category: def.category,
        streak: record.streak,
        multiplier: record.multiplier
      });

      if (this.deck.hand.length === 0) {
        this.bus.emit('onHandEmpty', {
          lastCardId: card.defId,
          streak: record.streak,
          roomLoopCount: this.lastShot.roomLoopCount,
          maxLoopsPerRoom: this.lastShot.maxLoopsPerRoom
        });
      }

      if (this.deck.hand.length === 0 && this.lastShot.canTriggerLoopGeneration()) {
        const loopCardId =
          (isSoleCardInHand ? fx.lastShotAmplify?.loopCardId : undefined) ??
          this.findActiveEmptyHandGeneratorCardId();
        if (loopCardId) {
          this.lastShot.recordLoopGeneration();
          const created = generateEphemeralCard(
            this.deck,
            loopCardId,
            1,
            this.bus,
            'last_shot_loop',
            card.upgradeLevel
          );
          this.stats.ephemeralGenerated += created.length;
          if (created.length > 0) {
            this.pushAudio({ type: 'card_gen', combo: this.player.comboCount });
          }
        }
      }

      if (this.deck.hand.length === 0) {
        this.lastShot.beginEmptyHandGrace();
      } else {
        this.lastShot.cancelEmptyHandGrace();
      }
    } else if (this.deck.hand.length > 0) {
      this.lastShot.cancelEmptyHandGrace();
    }

    const chamberClicked = this.tactile.recordShot(
      this.player.x,
      this.player.y,
      aimAngle,
      heavy,
      accentColor
    );
    if (heavy) {
      this.pushAudio({ type: 'recoil_heavy', intensity: def.cost >= 3 ? 1.35 : 1.0 });
    } else if (chamberClicked) {
      this.pushAudio({ type: 'chamber_click', intensity: 0.7 });
    }
    if (isLastBullet) {
      this.tactile.recordLastBullet(this.player.x, this.player.y, aimAngle);
      this.pushAudio({ type: 'last_bullet_ping' });
    }
    if (prevDef && isSequenceComboPair(prevDef, def)) {
      this.tactile.recordSequenceCombo(`${prevDef.name}→${def.name}`);
      this.pushAudio({ type: 'combo_arpeggio', combo: this.player.comboCount });
    }
    if (
      (def.lifecycle === 'SPECIAL' && def.specialRule === 'COPY_LAST_PLAYED') ||
      card.overlimitStacks > 0
    ) {
      this.notifySynthesisFuse();
    }

    // Cascade archetype: INSTANT_CHAIN auto-dumps 0-cost ephemeral cards with sequence combo scaling
    if (
      (this.player.archetype === 'cascade' || st.autoChainNext) &&
      def.lifecycle !== 'EPHEMERAL' &&
      !fromAnchored &&
      !bypassChecks
    ) {
      const maxChain = Math.min(
        5,
        Math.round(
          safeAdd(
            safeAdd(1 + st.chainTriggerBonus + (st.autoChainNext ? 1 : 0), seqEval.cascadeChainBonus),
            0
          )
        )
      );
      let chained = 0;
      while (chained < maxChain) {
        const epIdx = this.deck.hand.findIndex(
          (c) =>
            getCardDef(c.defId).lifecycle === 'EPHEMERAL' &&
            getCardDef(c.defId).cost === 0 &&
            !c.isInterference
        );
        if (epIdx < 0) break;
        this.executeCard(this.deck.hand[epIdx], false);
        chained++;
      }
    }

    return true;
  }

  private findActiveEmptyHandGeneratorCardId(): string | null {
    for (let i = this.player.activeBuffs.length - 1; i >= 0; i--) {
      const id = this.player.activeBuffs[i].spec.emptyHandGenerateCardId;
      if (id) return id;
    }
    return null;
  }

  private applyCardEffectBundle(
    card: CardInstance,
    def: CardDef,
    fx: CardEffectBundle,
    st: ReturnType<GameEngine['getStats']>,
    levelScale: number,
    skipSelfDamage: boolean,
    seqEval?: SequenceEvalResult,
    extraProjectiles = 0,
    shotBallistics: ShotBallisticsOutcome | null = null,
    fromOverdraw = false,
    stanceResolution: StanceVolleyResolution | null = null
  ): void {
      let effectiveScale = levelScale;
      if (fx.verdictCharge) {
        const addStacks = fx.verdictCharge.stacks + Math.floor(card.upgradeLevel);
        this.player.verdictStacks = Math.min(35, this.player.verdictStacks + addStacks);
        this.player.verdictMult = Math.max(
          this.player.verdictMult,
          fx.verdictCharge.multPerStack
        );
      }
      if (fx.spendPoints) {
        const spendOutcome = computeSpendPointsOutcome(this.player.verdictStacks, fx.spendPoints);
        if (spendOutcome.spent > 0) {
          this.player.verdictStacks = spendOutcome.remaining;
          if (spendOutcome.damageMul > 1) {
            effectiveScale = safeMul(effectiveScale, spendOutcome.damageMul);
          }
          if (spendOutcome.shieldGain > 0) {
            this.player.shield = Math.min(
              this.player.maxHp * 1.5,
              this.player.shield + spendOutcome.shieldGain
            );
          }
          if (spendOutcome.energyGain > 0) {
            this.player.energy = Math.min(
              this.player.maxEnergy + 3,
              safeAdd(this.player.energy, spendOutcome.energyGain)
            );
          }
          if (spendOutcome.drawCount > 0) {
            this.drawAndTriggerAutoCards(spendOutcome.drawCount);
          }
          if (spendOutcome.growthStacksToInfuse > 0) {
            const infused = applyCardGrowthTargets(
              this.deck,
              card,
              { target: 'hand_random', stacks: spendOutcome.growthStacksToInfuse },
              this.rng,
              this.bus,
              `${card.defId}:spend_points`
            );
            if (infused.length > 0) {
              this.tactile.recordCardGrowth(this.player.x, this.player.y, infused.length);
            }
          }
          this.bus.emit('onPointsSpent', {
            cardId: card.defId,
            spent: spendOutcome.spent,
            remaining: spendOutcome.remaining,
            damageMul: spendOutcome.damageMul
          });
          this.pushAudio({
            type: 'point_spend',
            intensity: Math.min(1.8, 0.75 + spendOutcome.spent * 0.12)
          });
          this.tactile.recordPointSpend(this.player.x, this.player.y, spendOutcome.spent);
          this.bursts.push({
            x: this.player.x,
            y: this.player.y,
            radius: 56 + spendOutcome.spent * 6,
            color: '#c084fc',
            age: 0,
            maxAge: 0.28,
            kind: 'ring'
          });
        }
      }
      if (fx.handDump && this.lastShot.enterFrameRecursion()) {
        try {
          const dump = fx.handDump;
          const maxDump = Math.min(6, Math.max(1, dump.maxCards ?? 6));
          const targets = this.deck.hand
            .filter((c) => {
              if (c.uid === card.uid) return false;
              if (dump.mode === 'auto_cast') {
                if (c.isInterference) return false;
                const cDef = getCardDef(c.defId);
                if (cDef.specialRule === 'HAND_DUMP' || cDef.effects.handDump) return false;
              }
              return true;
            })
            .slice(0, maxDump);

          let dumpedCount = 0;
          if (dump.mode === 'discard') {
            for (const other of targets) {
              const idx = this.deck.hand.findIndex((c) => c.uid === other.uid);
              if (idx < 0) continue;
              this.deck.hand.splice(idx, 1);
              const otherDef = getCardDef(other.defId);
              if (otherDef.lifecycle === 'EPHEMERAL') {
                this.deck.exhaustCount += 1;
                this.bus.emit('onCardExhausted', {
                  cardId: other.defId,
                  count: this.deck.exhaustCount
                });
              } else {
                this.deck.discardPile.push(other);
              }
              dumpedCount += 1;
            }
          } else {
            for (const other of targets) {
              if (!this.deck.hand.some((c) => c.uid === other.uid)) continue;
              if (this.executeCard(other, false, true)) {
                dumpedCount += 1;
              }
            }
          }

          if (dumpedCount > 0) {
            if (dump.damageMulPerCard) {
              const bonus = safeAdd(1, safeMul(dumpedCount, dump.damageMulPerCard));
              effectiveScale = safeMul(effectiveScale, bonus);
            }
            if (dump.gainEnergyPerCard) {
              const energyAdd = safeMul(dumpedCount, dump.gainEnergyPerCard);
              this.player.energy = Math.min(
                this.player.maxEnergy + 3,
                safeAdd(this.player.energy, energyAdd)
              );
            }
            if (dump.gainBulletTimePerCard) {
              const btAdd = safeMul(safeMul(dumpedCount, dump.gainBulletTimePerCard), st.btGainMul);
              this.player.bulletTime = Math.min(
                this.getMaxBulletTime(),
                safeAdd(this.player.bulletTime, btAdd)
              );
            }
          }
        } finally {
          this.lastShot.exitFrameRecursion();
        }
      }

      if (fx.fireProjectile) {
        const bonus = def.overlimitScalable ? st.bonusProjectiles : 0;
        const cardBonusProj =
          bonus +
          card.overlimitStacks +
          (seqEval?.bonusProjectiles ?? 0) +
          extraProjectiles;
        const volleySpec = stanceResolution
          ? composeChamberVolleyWithStance(
              fx.fireProjectile,
              stanceResolution,
              effectiveScale,
              cardBonusProj,
              st.pierceAdd,
              st.bounceAdd,
              st.splitAdd,
              seqEval?.pierceAdd ?? 0,
              seqEval?.bounceAdd ?? 0,
              seqEval?.splitAdd ?? 0
            )
          : {
              ...fx.fireProjectile,
              count: Math.min(40, fx.fireProjectile.count + cardBonusProj),
              damageMul: safeMul(fx.fireProjectile.damageMul, effectiveScale),
              pierce: (fx.fireProjectile.pierce ?? 0) + st.pierceAdd + (seqEval?.pierceAdd ?? 0),
              bounces: (fx.fireProjectile.bounces ?? 0) + st.bounceAdd + (seqEval?.bounceAdd ?? 0),
              splitCount:
                (fx.fireProjectile.splitCount ?? 0) + st.splitAdd + (seqEval?.splitAdd ?? 0)
            };
        const critOverride = stanceResolution
          ? {
              critChanceAdd: safeAdd(seqEval?.critChanceAdd ?? 0, stanceResolution.critChanceAdd),
              critMulAdd: stanceResolution.critMulAdd
            }
          : (seqEval?.critChanceAdd ?? 0);
        this.firePlayerVolley(
          this.player.x,
          this.player.y,
          this.player.aimX,
          this.player.aimY,
          volleySpec,
          'player',
          critOverride,
          shotBallistics,
          fromOverdraw
        );
      }

      if (fx.directStrike) {
        this.resolveDirectStrike(fx.directStrike, effectiveScale, fromOverdraw);
      }

      if (fx.statSurvive) {
        const ss = fx.statSurvive;
        if (ss.baseDamageAdd) {
          this.player.baseDamage = safeAdd(this.player.baseDamage, ss.baseDamageAdd);
        }
        if (ss.maxHpAdd) {
          this.player.maxHp += ss.maxHpAdd;
          this.player.hp = Math.min(this.player.maxHp, this.player.hp + ss.maxHpAdd);
        }
        if (ss.heal) {
          this.player.hp = Math.min(
            this.player.maxHp,
            this.player.hp + Math.round(ss.heal * levelScale)
          );
        }
        if (ss.shield) {
          this.player.shield = Math.min(
            this.player.maxHp * 1.5,
            this.player.shield + Math.round(ss.shield * levelScale)
          );
        }
      }

      const durationScale = card.durationScale ?? 1;

      if (fx.debuffEnemies) {
        const db = fx.debuffEnemies;
        const scaledDur = computeScaledDuration(db.durationSec, durationScale);
        for (const e of this.enemies) {
          if (Math.hypot(e.x - this.player.aimX, e.y - this.player.aimY) <= db.radius ||
              Math.hypot(e.x - this.player.x, e.y - this.player.y) <= db.radius) {
            if (db.vulnerableMul) {
              e.vulnerableSec = Math.max(e.vulnerableSec, scaledDur);
              e.vulnerableMul = Math.max(e.vulnerableMul, db.vulnerableMul);
            }
            if (db.slowMul) {
              e.slowSec = Math.max(e.slowSec, scaledDur);
              e.slowMul = Math.min(e.slowMul, db.slowMul);
            }
            if (db.burnDps) {
              e.burnSec = Math.max(e.burnSec, scaledDur);
              e.burnDps = Math.max(e.burnDps, safeMul(db.burnDps, st.damageMul));
            }
          }
        }
        this.bursts.push({
          x: this.player.aimX,
          y: this.player.aimY,
          radius: db.radius * 0.65,
          color: '#a855f7',
          age: 0,
          maxAge: 0.35,
          kind: 'ring'
        });
      }

      if (fx.addAttackMod) {
        const scaledDur = computeScaledDuration(fx.addAttackMod.durationSec, durationScale);
        this.player.activeMods.push({
          spec: {
            ...fx.addAttackMod,
            durationSec: scaledDur,
            bonusProjectiles:
              (fx.addAttackMod.bonusProjectiles ?? 0) +
              Math.floor(card.overlimitStacks / 2)
          },
          remaining: scaledDur
        });
      }

      if (fx.addBuffLaw) {
        const b = fx.addBuffLaw;
        const scaledDur = computeScaledDuration(b.durationSec, durationScale);
        if (b.shield) {
          this.player.shield = Math.min(
            this.player.maxHp * 1.5,
            this.player.shield + Math.round(b.shield * levelScale)
          );
        }
        if (b.heal) {
          this.player.hp = Math.min(
            this.player.maxHp,
            this.player.hp + Math.round(b.heal * levelScale)
          );
        }
        this.player.activeBuffs.push({
          spec: { ...b, durationSec: scaledDur },
          remaining: scaledDur
        });
      }

      if (fx.spawnSummon) {
        const sp = fx.spawnSummon;
        const scaledSp =
          durationScale > 1
            ? { ...sp, durationSec: computeScaledDuration(sp.durationSec, durationScale) }
            : sp;
        const spawnCount = sp.count + Math.floor(card.overlimitStacks / 2);
        for (let i = 0; i < spawnCount; i++) {
          this.spawnSummonUnit(scaledSp, levelScale, i, spawnCount);
        }
      }

      if (fx.generateCard) {
        const gc = fx.generateCard;
        const genTotal = gc.count + st.genCardBonus;
        const created = generateEphemeralCard(
          this.deck,
          gc.cardId,
          genTotal,
          this.bus,
          card.defId,
          gc.upgradeBonus ?? card.upgradeLevel
        );
        this.stats.ephemeralGenerated += created.length;
        if (created.length > 0) {
          this.pushAudio({ type: 'card_gen', combo: this.player.comboCount });
        }
      }

      if (fx.rechargeStandardUses) {
        rechargeStandardCardUses(this.deck, fx.rechargeStandardUses);
      }

      if (fx.drawCards) {
        this.drawAndTriggerAutoCards(fx.drawCards);
      }
      if (fx.gainEnergy) {
        this.player.energy = Math.min(
          this.player.maxEnergy + 3,
          this.player.energy + fx.gainEnergy
        );
      }
      if (fx.gainBulletTime) {
        this.player.bulletTime = Math.min(
          this.getMaxBulletTime(),
          this.player.bulletTime + fx.gainBulletTime * st.btGainMul
        );
      }
      if (fx.tactical) {
        this.resolveTacticalEffect(fx.tactical, levelScale, fromOverdraw);
      }
      if (fx.setWeaponStance) {
        if (this.player.weaponStance?.spec.stanceId === fx.setWeaponStance.stanceId) {
          this.clearWeaponStance();
        } else {
          this.player.weaponStance = {
            spec: { ...fx.setWeaponStance },
            sustainedShots: 0,
            idleTimer: 0
          };
          this.player.fireCooldown = Math.min(this.player.fireCooldown, 0.08);
          this.pushAudio({
            type: 'stance_swap',
            stanceId: fx.setWeaponStance.stanceId,
            intensity: 1
          });
          this.tactile.recordStanceSwap(
            this.player.x,
            this.player.y,
            fx.setWeaponStance.stanceId
          );
          this.bursts.push({
            x: this.player.x,
            y: this.player.y,
            radius: 48,
            color: '#38bdf8',
            age: 0,
            maxAge: 0.25,
            kind: 'ring'
          });
        }
      }
      if (fx.backstabAction) {
        this.resolveBackstabAction(fx.backstabAction, levelScale);
      }
      if (fx.reviveSummon) {
        this.resolveReviveSummon(fx.reviveSummon, levelScale, card.upgradeLevel);
      }
      if (fx.cardGrowth) {
        if (fx.cardGrowth.shieldPerStack && (card.growthStacks ?? 0) > 0) {
          const shieldBonus = Math.min(
            120,
            Math.round(safeMul(card.growthStacks ?? 0, fx.cardGrowth.shieldPerStack))
          );
          this.player.shield = Math.min(this.player.maxHp * 1.5, this.player.shield + shieldBonus);
        }
        const grown = applyCardGrowthTargets(
          this.deck,
          card,
          fx.cardGrowth,
          this.rng,
          this.bus,
          card.defId
        );
        if (grown.length > 0) {
          this.pushAudio({
            type: 'card_growth',
            combo: this.player.comboCount,
            intensity: Math.min(1.5, 0.8 + grown.length * 0.2)
          });
          this.tactile.recordCardGrowth(this.player.x, this.player.y, grown.length);
          this.bursts.push({
            x: this.player.x,
            y: this.player.y,
            radius: 44,
            color: '#4ade80',
            age: 0,
            maxAge: 0.24,
            kind: 'ring'
          });
        }
      }
      if (!skipSelfDamage && fx.selfDamage && fx.selfDamage > 0) {
        this.damagePlayer(fx.selfDamage, true);
      }
  }

  private resolveDirectStrike(
    ds: NonNullable<ReturnType<typeof getCardDef>['effects']['directStrike']>,
    levelScale: number,
    fromOverdraw = false
  ): void {
    const st = this.getStats();
    const isCrit = this.rng.next() < st.critChance;
    let dmg = safeMul(safeMul(this.player.baseDamage * ds.damageMul, levelScale), st.damageMul);
    if (isCrit) dmg = safeMul(dmg, st.critMul);

    if (ds.kind === 'chain_lightning') {
      const targets = [...this.enemies]
        .sort(
          (a, b) =>
            Math.hypot(a.x - this.player.x, a.y - this.player.y) -
            Math.hypot(b.x - this.player.x, b.y - this.player.y)
        )
        .slice(0, ds.targets ?? 4);
      for (const e of targets) {
        if (Math.hypot(e.x - this.player.x, e.y - this.player.y) <= ds.radius * 1.4) {
          this.applyDamageToEnemy(e, dmg, isCrit, 0, 0, { fromOverdraw });
          this.bursts.push({
            x: e.x,
            y: e.y,
            radius: 42,
            color: '#38bdf8',
            age: 0,
            maxAge: 0.25,
            kind: 'ring'
          });
        }
      }
      this.addShake(5);
    } else if (ds.kind === 'meteor_aoe') {
      for (const e of [...this.enemies]) {
        if (Math.hypot(e.x - this.player.aimX, e.y - this.player.aimY) <= ds.radius) {
          this.applyDamageToEnemy(e, dmg, true, 0, 0, { fromOverdraw });
        }
      }
      this.bursts.push({
        x: this.player.aimX,
        y: this.player.aimY,
        radius: ds.radius,
        color: '#f97316',
        age: 0,
        maxAge: 0.45,
        kind: 'ring'
      });
      this.triggerHitstop(0.04);
      this.addShake(9);
    } else if (ds.kind === 'execute_beam') {
      for (const e of [...this.enemies]) {
        if (Math.hypot(e.x - this.player.x, e.y - this.player.y) <= ds.radius) {
          this.applyDamageToEnemy(e, dmg, true, 0, 0, { fromOverdraw });
        }
      }
      this.bursts.push({
        x: this.player.x,
        y: this.player.y,
        radius: ds.radius * 0.85,
        color: '#fde047',
        age: 0,
        maxAge: 0.42,
        kind: 'ring'
      });
      this.triggerHitstop(0.055);
      this.addShake(11);
      this.pushAudio({ type: 'verdict_boom' });
    }
  }

  private spawnSummonUnit(
    sp: NonNullable<ReturnType<typeof getCardDef>['effects']['spawnSummon']>,
    levelScale: number,
    index: number,
    total: number
  ): void {
    const st = this.getStats();
    while (this.summons.length >= st.summonCap) {
      this.summons.shift();
    }
    // Deploy command: swarm places units near aimed point!
    const anchorX =
      this.player.playMode === 'DEPLOY_COMMAND' ? this.player.aimX : this.player.x;
    const anchorY =
      this.player.playMode === 'DEPLOY_COMMAND' ? this.player.aimY : this.player.y;
    const angle = (Math.PI * 2 * index) / Math.max(1, total);
    const offset = total > 1 ? 34 : 0;
    const clamped = clampToArena(
      anchorX + Math.cos(angle) * offset,
      anchorY + Math.sin(angle) * offset,
      14,
      this.clampScratch
    );
    const summonX = clamped.x;
    const summonY = clamped.y;

    const summon: SummonEntity = {
      id: `sum_${this.summonUidSeq++}`,
      summonType: sp.summonType,
      x: summonX,
      y: summonY,
      vx: 0,
      vy: 0,
      radius: sp.summonType === 'kamikaze' ? 10 : 14,
      hp: Math.round(sp.hp * levelScale),
      maxHp: Math.round(sp.hp * levelScale),
      damageMul: safeMul(sp.damageMul, levelScale),
      fireInterval: sp.fireInterval,
      fireCooldown: 0.15,
      ttl: sp.durationSec,
      maxTtl: sp.durationSec,
      inheritMods: sp.inheritMods,
      spriteId: sp.spriteId,
      orbitAngle: angle
    };
    this.summons.push(summon);
    this.bus.emit('onSummonSpawn', {
      summonId: summon.id,
      summonType: summon.summonType
    });
  }

  private resolveTacticalEffect(
    tac: NonNullable<ReturnType<typeof getCardDef>['effects']['tactical']>,
    levelScale: number,
    fromOverdraw = false
  ): void {
    const st = this.getStats();
    if (tac.kind === 'blink_slash') {
      const dx = this.player.aimX - this.player.x;
      const dy = this.player.aimY - this.player.y;
      const dist = Math.min(220, Math.hypot(dx, dy) || 140);
      const angle = Math.atan2(dy, dx);
      const startX = this.player.x;
      const startY = this.player.y;
      const dest = clampToArena(
        startX + Math.cos(angle) * dist,
        startY + Math.sin(angle) * dist,
        this.player.radius,
        this.clampScratch
      );
      const destX = dest.x;
      const destY = dest.y;
      this.player.x = destX;
      this.player.y = destY;
      this.player.invulnTimer = Math.max(this.player.invulnTimer, 0.32);
      const dmg = safeMul(
        safeMul(this.player.baseDamage * tac.power, levelScale),
        st.damageMul
      );
      for (const e of [...this.enemies]) {
        const midDist = Math.hypot(
          e.x - (startX + destX) * 0.5,
          e.y - (startY + destY) * 0.5
        );
        if (midDist <= tac.radius) {
          this.applyDamageToEnemy(e, dmg, true, Math.cos(angle), Math.sin(angle), {
            originX: destX,
            originY: destY,
            fromOverdraw
          });
        }
      }
      this.bursts.push({
        x: destX,
        y: destY,
        radius: tac.radius,
        color: '#c084fc',
        age: 0,
        maxAge: 0.28,
        kind: 'slash',
        angle
      });
      this.addShake(7);
    } else if (tac.kind === 'black_hole') {
      const cx = this.player.aimX;
      const cy = this.player.aimY;
      const dmg = safeMul(
        safeMul(this.player.baseDamage * tac.power, levelScale),
        st.damageMul
      );
      for (const e of [...this.enemies]) {
        const dist = Math.hypot(e.x - cx, e.y - cy);
        if (dist <= tac.radius) {
          const pull = e.role === 'boss' ? 0.22 : 0.68;
          e.x += (cx - e.x) * pull;
          e.y += (cy - e.y) * pull;
          this.applyDamageToEnemy(e, dmg, false, 0, 0, { fromOverdraw });
        }
      }
      this.bursts.push({
        x: cx,
        y: cy,
        radius: tac.radius,
        color: '#a855f7',
        age: 0,
        maxAge: 0.55,
        kind: 'blackhole'
      });
      this.addShake(6);
    } else if (tac.kind === 'clear_bullets') {
      let cleared = 0;
      for (let pi = this.projectiles.activeItems.length - 1; pi >= 0; pi--) {
        const p = this.projectiles.activeItems[pi];
        if (!p.active || p.friendly) continue;
        if (Math.hypot(p.x - this.player.x, p.y - this.player.y) <= tac.radius) {
          this.projectiles.release(p);
          cleared++;
        }
      }
      this.player.shield = Math.min(this.player.maxHp * 1.5, this.player.shield + cleared);
      this.bursts.push({
        x: this.player.x,
        y: this.player.y,
        radius: tac.radius,
        color: '#22d3ee',
        age: 0,
        maxAge: 0.35,
        kind: 'ring'
      });
    } else if (tac.kind === 'discharge_verdict') {
      this.dischargeVerdictSlash(tac.power * levelScale, tac.radius);
    }
  }

  private resolveBackstabAction(
    act: BackstabEffectSpec,
    levelScale: number
  ): void {
    const st = this.getStats();
    if (act.kind === 'blink_behind') {
      const target = this.findNearestEnemy(this.player.aimX, this.player.aimY);
      const dmg = safeMul(
        safeMul(this.player.baseDamage * act.power, levelScale),
        st.damageMul
      );
      if (target) {
        const rearAngle = (target.facingAngle ?? Math.PI) + Math.PI;
        const offset = target.radius + this.player.radius + 16;
        const dest = clampToArena(
          target.x + Math.cos(rearAngle) * offset,
          target.y + Math.sin(rearAngle) * offset,
          this.player.radius,
          this.clampScratch
        );
        this.player.x = dest.x;
        this.player.y = dest.y;
        this.player.invulnTimer = Math.max(this.player.invulnTimer, 0.48);
        const slashAngle = Math.atan2(target.y - dest.y, target.x - dest.x);
        let hitCount = 0;
        for (const e of [...this.enemies]) {
          if (Math.hypot(e.x - target.x, e.y - target.y) <= act.radius) {
            hitCount += 1;
            this.applyDamageToEnemy(
              e,
              dmg,
              true,
              Math.cos(slashAngle),
              Math.sin(slashAngle),
              { originX: dest.x, originY: dest.y }
            );
          }
        }
        if (hitCount === 0) {
          this.pushAudio({ type: 'backstab_crit', intensity: 0.95 });
          this.tactile.recordBackstabCrit(target.x, target.y, slashAngle, act.radius);
        }
        this.bursts.push({
          x: target.x,
          y: target.y,
          radius: act.radius,
          color: '#e879f9',
          age: 0,
          maxAge: 0.28,
          kind: 'slash',
          angle: slashAngle
        });
        this.addShake(7);
      } else {
        this.player.invulnTimer = Math.max(this.player.invulnTimer, 0.28);
      }
    } else if (act.kind === 'spine_rend') {
      const aimAngle = Math.atan2(
        this.player.aimY - this.player.y,
        this.player.aimX - this.player.x
      );
      const dmg = safeMul(
        safeMul(this.player.baseDamage * act.power, levelScale),
        st.damageMul
      );
      for (const e of [...this.enemies]) {
        const dx = e.x - this.player.x;
        const dy = e.y - this.player.y;
        const dist = Math.hypot(dx, dy);
        if (dist > act.radius) continue;
        const diff = Math.abs(
          Math.atan2(Math.sin(Math.atan2(dy, dx) - aimAngle), Math.cos(Math.atan2(dy, dx) - aimAngle))
        );
        if (diff <= 0.92 || dist <= e.radius + this.player.radius + 24) {
          this.applyDamageToEnemy(
            e,
            dmg,
            this.rng.next() < st.critChance,
            Math.cos(aimAngle),
            Math.sin(aimAngle),
            {
              originX: this.player.x,
              originY: this.player.y,
              applyRearVulnerable:
                act.vulnerableMul && act.durationSec
                  ? { mul: act.vulnerableMul, durationSec: act.durationSec }
                  : undefined
            }
          );
        }
      }
      this.bursts.push({
        x: this.player.x,
        y: this.player.y,
        radius: act.radius,
        color: '#f43f5e',
        age: 0,
        maxAge: 0.28,
        kind: 'slash',
        angle: aimAngle
      });
      this.addShake(5);
    } else if (act.kind === 'cloak_pivot') {
      const dur = act.durationSec ?? 3.5;
      this.player.invulnTimer = Math.max(this.player.invulnTimer, 0.48);
      for (const e of this.enemies) {
        if (Math.hypot(e.x - this.player.x, e.y - this.player.y) <= act.radius) {
          e.slowSec = Math.max(e.slowSec, dur);
          e.slowMul = Math.min(e.slowMul, act.slowMul ?? 0.55);
        }
      }
      const target = this.findNearestEnemy(this.player.aimX, this.player.aimY);
      if (target) {
        const rearAngle = (target.facingAngle ?? Math.PI) + Math.PI;
        const offset = Math.min(180, target.radius + this.player.radius + 36);
        const dest = clampToArena(
          target.x + Math.cos(rearAngle) * offset,
          target.y + Math.sin(rearAngle) * offset,
          this.player.radius,
          this.clampScratch
        );
        this.player.x = dest.x;
        this.player.y = dest.y;
        const pivotAngle = Math.atan2(target.y - dest.y, target.x - dest.x);
        this.pushAudio({ type: 'backstab_crit', intensity: 0.9 });
        this.tactile.recordBackstabCrit(
          target.x,
          target.y,
          pivotAngle,
          Math.max(36, target.radius + 22)
        );
      }
      this.bursts.push({
        x: this.player.x,
        y: this.player.y,
        radius: act.radius * 0.7,
        color: '#94a3b8',
        age: 0,
        maxAge: 0.38,
        kind: 'ring'
      });
    } else if (act.kind === 'ambush_mark') {
      const dur = act.durationSec ?? 6.5;
      const bonus = act.chainDamageMul ?? 0.65;
      const nearest = this.findNearestEnemy(this.player.aimX, this.player.aimY);
      let marked = 0;
      for (const e of this.enemies) {
        if (
          e === nearest ||
          Math.hypot(e.x - this.player.aimX, e.y - this.player.aimY) <= act.radius
        ) {
          e.ambushMarkSec = Math.max(e.ambushMarkSec ?? 0, dur);
          e.ambushMarkBonus = Math.max(e.ambushMarkBonus ?? 0, bonus);
          marked++;
        }
      }
      if (marked > 0 && nearest) {
        const markAngle = Math.atan2(nearest.y - this.player.y, nearest.x - this.player.x);
        this.pushAudio({ type: 'backstab_crit', intensity: 0.95 });
        this.tactile.recordBackstabCrit(
          nearest.x,
          nearest.y,
          markAngle,
          Math.max(38, nearest.radius + 24)
        );
        this.bursts.push({
          x: nearest.x,
          y: nearest.y,
          radius: 46,
          color: '#f43f5e',
          age: 0,
          maxAge: 0.3,
          kind: 'ring'
        });
      }
    }
  }

  private spawnRevivedSummonFromRecord(
    rec: FallenSummonRecord,
    damageMulScale: number,
    hpMulScale: number,
    overrideType?: SummonEntity['summonType'],
    overrideSpriteId?: string,
    overrideInheritMods?: boolean,
    index = 0,
    total = 1
  ): SummonEntity {
    const st = this.getStats();
    while (this.summons.length >= st.summonCap) {
      const evicted = this.summons.shift();
      if (evicted) {
        recordFallenSummon(this.summonGraveyard, evicted, this.stats.elapsedSec, 'expired');
      }
    }
    const angle = (Math.PI * 2 * index) / Math.max(1, total);
    const offset = total > 1 ? 36 : 18;
    const clamped = clampToArena(
      this.player.x + Math.cos(angle) * offset,
      this.player.y + Math.sin(angle) * offset,
      14,
      this.clampScratch
    );
    const summonType = overrideType ?? (rec.summonType === 'decoy' ? 'turret' : rec.summonType);
    const maxHp = Math.max(12, Math.round(safeMul(rec.maxHp, hpMulScale)));
    const summon: SummonEntity = {
      id: `sum_${this.summonUidSeq++}`,
      summonType,
      x: clamped.x,
      y: clamped.y,
      vx: 0,
      vy: 0,
      radius: summonType === 'kamikaze' ? 10 : 14,
      hp: maxHp,
      maxHp,
      damageMul: safeMul(rec.damageMul, damageMulScale),
      fireInterval: Math.max(0.22, rec.fireInterval),
      fireCooldown: 0.12,
      ttl: rec.maxTtl,
      maxTtl: rec.maxTtl,
      inheritMods: overrideInheritMods ?? rec.inheritMods,
      spriteId: overrideSpriteId ?? rec.spriteId,
      orbitAngle: angle
    };
    this.summons.push(summon);
    this.bus.emit('onSummonSpawn', {
      summonId: summon.id,
      summonType: summon.summonType
    });
    this.tactile.recordSummonRevive(
      this.player.x,
      this.player.y,
      summon.x,
      summon.y,
      total
    );
    return summon;
  }

  private resolveReviveSummon(
    rv: ReviveSummonEffectSpec,
    levelScale: number,
    upgradeLevel: number
  ): void {
    const st = this.getStats();
    let reviveCueCount = 0;
    if (rv.kind === 'necro_rebuild') {
      const popped = popFallenSummons(this.summonGraveyard, rv.maxRevive ?? 2);
      reviveCueCount = popped.length;
      for (let i = 0; i < popped.length; i++) {
        this.spawnRevivedSummonFromRecord(
          popped[i],
          safeMul(rv.damageMul ?? 1.25, levelScale),
          rv.hpMul ?? 1.2,
          undefined,
          rv.spriteId ?? 'summon_necro_echo',
          true,
          i,
          popped.length
        );
      }
      this.bursts.push({
        x: this.player.x,
        y: this.player.y,
        radius: 90,
        color: '#34d399',
        age: 0,
        maxAge: 0.35,
        kind: 'ring'
      });
    } else if (rv.kind === 'martyr_detonate') {
      const blastRadius = rv.radius ?? 145;
      const dmgScale = safeMul(rv.damageMul ?? 2.2, levelScale);
      const activeList = this.summons.filter((s) => s.ttl > 0 && s.hp > 0);
      this.summons = [];
      for (const s of activeList) {
        const dmg = safeMul(
          safeMul(this.player.baseDamage * s.damageMul, dmgScale),
          st.damageMul
        );
        for (const e of [...this.enemies]) {
          if (Math.hypot(e.x - s.x, e.y - s.y) <= blastRadius) {
            this.applyDamageToEnemy(e, dmg, true, 0, 0);
          }
        }
        recordFallenSummon(this.summonGraveyard, s, this.stats.elapsedSec, 'detonated');
        this.bursts.push({
          x: s.x,
          y: s.y,
          radius: blastRadius,
          color: '#f97316',
          age: 0,
          maxAge: 0.3,
          kind: 'ring'
        });
        this.spawnExplosionParticles(s.x, s.y, 10, '#f97316');
      }
      if (activeList.length > 0) {
        reviveCueCount = activeList.length;
        this.addShake(Math.min(10, 4 + activeList.length * 1.5));
      }
    } else if (rv.kind === 'soul_link') {
      reviveCueCount = Math.max(1, this.summons.length);
      for (const s of this.summons) {
        this.tactile.recordSummonRevive(this.player.x, this.player.y, s.x, s.y, this.summons.length);
      }
      this.bursts.push({
        x: this.player.x,
        y: this.player.y,
        radius: 110,
        color: '#a855f7',
        age: 0,
        maxAge: 0.38,
        kind: 'ring'
      });
    } else if (rv.kind === 'phantom_turret') {
      const popped = popFallenSummons(this.summonGraveyard, rv.maxRevive ?? 2);
      reviveCueCount = popped.length;
      for (let i = 0; i < popped.length; i++) {
        this.spawnRevivedSummonFromRecord(
          popped[i],
          safeMul(rv.damageMul ?? 1.15, levelScale),
          rv.hpMul ?? 1.0,
          'turret',
          rv.spriteId ?? 'summon_phantom_turret',
          true,
          i,
          popped.length
        );
      }
    } else if (rv.kind === 'graveyard_rally') {
      for (const s of this.summons) {
        s.hp = s.maxHp;
        s.ttl = Math.min(s.maxTtl * 1.4, s.ttl + (rv.durationSec ?? 6));
      }
      const popped = popFallenSummons(this.summonGraveyard, rv.maxRevive ?? 1);
      reviveCueCount = popped.length + (this.summons.length > 0 ? 1 : 0);
      for (let i = 0; i < popped.length; i++) {
        this.spawnRevivedSummonFromRecord(
          popped[i],
          safeMul(rv.damageMul ?? 1.1, levelScale),
          rv.hpMul ?? 1.1,
          undefined,
          undefined,
          true,
          i,
          popped.length
        );
      }
      this.bursts.push({
        x: this.player.x,
        y: this.player.y,
        radius: 115,
        color: '#34d399',
        age: 0,
        maxAge: 0.34,
        kind: 'ring'
      });
    } else if (rv.kind === 'drone_resurgence') {
      const maxCount = rv.maxRevive ?? 2;
      let popped = popFallenSummons(
        this.summonGraveyard,
        maxCount,
        (r) => r.summonType === 'drone'
      );
      if (popped.length < maxCount) {
        const extra = popFallenSummons(this.summonGraveyard, maxCount - popped.length);
        popped = popped.concat(extra);
      }
      reviveCueCount = popped.length;
      const nearest = this.findNearestEnemy(this.player.aimX, this.player.aimY);
      for (let i = 0; i < popped.length; i++) {
        const spawned = this.spawnRevivedSummonFromRecord(
          popped[i],
          safeMul(rv.damageMul ?? 1.15, levelScale),
          rv.hpMul ?? 1.0,
          'drone',
          rv.spriteId ?? 'summon_resurgent_drone',
          true,
          i,
          popped.length
        );
        spawned.fireInterval = Math.max(0.26, spawned.fireInterval * 0.78);
        const tx = nearest ? nearest.x : this.player.aimX;
        const ty = nearest ? nearest.y : this.player.aimY;
        this.firePlayerVolley(
          spawned.x,
          spawned.y,
          tx,
          ty,
          {
            count: 3,
            damageMul: safeMul(spawned.damageMul, 0.85),
            speed: 680,
            spreadDeg: 22,
            radius: 4.5,
            pierce: st.pierceAdd,
            bounces: st.bounceAdd,
            spriteId: 'proj_summon'
          },
          'summon'
        );
      }
    } else if (rv.kind === 'echo_harvest') {
      const popped = popFallenSummons(this.summonGraveyard, rv.maxRevive ?? 4);
      const count = popped.length;
      if (count > 0) {
        reviveCueCount = count;
        const energyGain = safeMul(count, rv.energyPerEcho ?? 0.65);
        const btGain = safeMul(count, rv.bulletTimePerEcho ?? 9);
        const frMul = Math.min(2.2, safeAdd(1, safeMul(count, rv.fireRatePerEcho ?? 0.14)));
        this.player.energy = Math.min(
          this.player.maxEnergy + 3,
          safeAdd(this.player.energy, energyGain)
        );
        this.player.bulletTime = Math.min(
          this.getMaxBulletTime(),
          safeAdd(this.player.bulletTime, safeMul(btGain, st.btGainMul))
        );
        this.player.activeBuffs.push({
          spec: { durationSec: rv.durationSec ?? 5.5, fireRateMul: frMul },
          remaining: rv.durationSec ?? 5.5
        });
        this.tactile.recordSummonRevive(
          this.player.x + 24,
          this.player.y - 18,
          this.player.x,
          this.player.y,
          count
        );
        this.bursts.push({
          x: this.player.x,
          y: this.player.y,
          radius: 85,
          color: '#22d3ee',
          age: 0,
          maxAge: 0.32,
          kind: 'ring'
        });
      }
    } else if (rv.kind === 'undying_swarm') {
      const addedCharges = Math.max(1, (rv.charges ?? 1) + Math.floor(upgradeLevel));
      this.undyingSwarmCharges += addedCharges;
      reviveCueCount = addedCharges;
      this.bursts.push({
        x: this.player.x,
        y: this.player.y,
        radius: 95,
        color: '#c084fc',
        age: 0,
        maxAge: 0.36,
        kind: 'ring'
      });
    }
    if (reviveCueCount > 0) {
      this.pushAudio({
        type: 'summon_revive',
        intensity: Math.min(1.6, 0.85 + reviveCueCount * 0.2)
      });
    }
  }

  private triggerProjectileAoeDetonation(
    p: ReturnType<ProjectilePool['spawn']>,
    skipEnemyId?: string
  ): void {
    const aoeRadius = p.aoeRadius ?? 0;
    if (aoeRadius <= 0) return;
    const splashDmg = Math.max(1, safeNum(safeMul(p.damage, 0.72), 1));
    for (const e of [...this.enemies]) {
      if (skipEnemyId && e.id === skipEnemyId) continue;
      if (Math.hypot(e.x - p.x, e.y - p.y) <= aoeRadius + e.radius) {
        this.applyDamageToEnemy(e, splashDmg, p.isCrit, 0, 0, {
          originX: p.x,
          originY: p.y
        });
      }
    }
    this.bursts.push({
      x: p.x,
      y: p.y,
      radius: aoeRadius,
      color: p.spriteId === 'proj_mortar_shell' ? '#f97316' : '#38bdf8',
      age: 0,
      maxAge: 0.28,
      kind: 'ring'
    });
    this.spawnExplosionParticles(p.x, p.y, 8, '#38bdf8');
  }

  public estimateVerdictSlashDamage(basePower = 1.85): number {
    const st = this.getStats();
    const stacks = Math.max(1, this.player.verdictStacks);
    return estimateVerdictSlashDamage(
      this.player.baseDamage,
      stacks,
      this.player.verdictMult,
      st.verdictMultBonus,
      st.damageMul,
      st.critMul,
      basePower
    );
  }

  public dischargeVerdictSlash(basePower = 1.75, radius = 260): void {
    const stacks = Math.max(1, this.player.verdictStacks);
    const dmg = this.estimateVerdictSlashDamage(basePower);
    const angle = Math.atan2(
      this.player.aimY - this.player.y,
      this.player.aimX - this.player.x
    );
    let hits = 0;
    for (const e of [...this.enemies]) {
      const dx = e.x - this.player.x;
      const dy = e.y - this.player.y;
      const dist = Math.hypot(dx, dy);
      const diff = Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - angle), Math.cos(Math.atan2(dy, dx) - angle)));
      if (dist <= radius * 0.95 || (dist <= radius * 1.7 && diff < 0.7)) {
        this.applyDamageToEnemy(e, dmg, true, Math.cos(angle), Math.sin(angle));
        hits++;
      }
    }
    if (hits === 0 && this.enemies.length > 0) {
      this.player.verdictStacks = Math.floor(this.player.verdictStacks * 0.5);
      const multBonusAboveBase = Math.max(0, safeAdd(this.player.verdictMult, -0.65));
      this.player.verdictMult = safeAdd(0.65, safeMul(multBonusAboveBase, 0.5));
    } else {
      this.player.verdictStacks = 0;
      this.player.verdictMult = 0.65;
    }
    if (hits > 0) {
      this.player.shield = Math.min(this.player.maxHp * 1.5, this.player.shield + 12);
    }
    this.bursts.push({
      x: this.player.x,
      y: this.player.y,
      radius: radius * 1.25,
      color: '#facc15',
      age: 0,
      maxAge: 0.42,
      kind: 'slash',
      angle
    });
    if (hits > 0) {
      this.triggerHitstop(0.055);
      this.addShake(12);
    }
    this.pushAudio({ type: 'verdict_boom', intensity: Math.min(2, stacks * 0.25) });
    this.notifyOverflowBurst(this.player.x, this.player.y, radius);
  }

  private firePlayerVolley(
    ox: number,
    oy: number,
    tx: number,
    ty: number,
    spec: NonNullable<ReturnType<typeof getCardDef>['effects']['fireProjectile']>,
    source: 'player' | 'summon',
    critOverride?: number | { critChanceAdd?: number; critMulAdd?: number },
    ballistics: ShotBallisticsOutcome | null = null,
    fromOverdraw = false
  ): void {
    const st = this.getStats();
    const lawSpeedMul = this.getEffectiveLawProjectileSpeedMul(true);
    const baseAngle = Math.atan2(ty - oy, tx - ox);
    const count = Math.max(1, spec.count);
    const spreadRad = ((spec.spreadDeg || 0) * Math.PI) / 180;
    const bloomDeg =
      source === 'player'
        ? ballistics
          ? ballistics.bloomDeg
          : this.player.archetype === 'barrage'
            ? Math.min(
                MAGAZINE_CONFIG.maxBloomDeg,
                safeAdd(
                  this.player.magazine.spreadBloomDeg,
                  computeHeatSoftPenalties(this.player.magazine).bloomAddDeg
                )
              )
            : 0
        : 0;
    const bloomRad = (bloomDeg * Math.PI) / 180;
    const comboDamageMul = ballistics ? ballistics.damageMul : 1;
    const speedScale = ballistics ? ballistics.speedMul : 1;
    const homingBonus = ballistics ? ballistics.homingBonus : 0;
    const effCritChance =
      typeof critOverride === 'number'
        ? Math.min(0.95, safeAdd(st.critChance, critOverride))
        : Math.min(1, safeAdd(st.critChance, critOverride?.critChanceAdd ?? 0));
    const effCritMul = safeAdd(
      st.critMul,
      typeof critOverride === 'object' ? (critOverride?.critMulAdd ?? 0) : 0
    );

    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : i / (count - 1) - 0.5;
      const bloomJitter =
        bloomRad > 0 ? this.rng.range(-bloomRad * 0.5, bloomRad * 0.5) : 0;
      const angle = baseAngle + t * spreadRad + bloomJitter;
      const isCrit = this.rng.next() < effCritChance;
      let dmg = safeMul(
        safeMul(this.player.baseDamage * spec.damageMul, st.damageMul),
        comboDamageMul
      );
      if (isCrit) dmg = safeMul(dmg, effCritMul);
      const speed = spec.speed * lawSpeedMul * speedScale;

      this.projectiles.spawn({
        friendly: true,
        x: ox,
        y: oy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: spec.radius,
        damage: dmg,
        isCrit,
        pierceLeft: spec.pierce ?? 0,
        bouncesLeft: spec.bounces ?? 0,
        splitCount: spec.splitCount ?? 0,
        homing: (spec.homing ?? 0) + homingBonus,
        age: 0,
        maxAge: spec.orbitSec ?? (spec.delayDetonateSec ?? spec.maxAge ?? 2.2),
        orbitAngle: spec.orbitSec ? (Math.PI * 2 * i) / count : undefined,
        orbitRadius: spec.orbitSec ? 64 : undefined,
        delayDetonateSec: spec.delayDetonateSec,
        isLaser: spec.isLaser,
        aoeRadius: spec.aoeRadius,
        flankCurve: spec.flankCurve,
        applyRearVulnerableMul: spec.applyRearVulnerableMul,
        applyRearVulnerableSec: spec.applyRearVulnerableSec,
        fromOverdraw,
        spriteId: spec.spriteId
      });
    }

    this.stats.peakProjectiles = Math.max(
      this.stats.peakProjectiles,
      this.projectiles.activeCount
    );
    this.stats.condensedMerges = this.projectiles.condensedMerges;
    if (this.projectiles.condensedMerges >= this.lastOverflowMergeMilestone + 40) {
      this.lastOverflowMergeMilestone = this.projectiles.condensedMerges;
      this.notifyOverflowBurst(ox, oy, 165);
    }

    if (source === 'player') {
      const heatRatio =
        ballistics?.heatRatio ??
        computeHeatSoftPenalties(this.player.magazine).heatRatio;
      this.pushAudio({
        type: 'shoot',
        archetype: this.player.archetype,
        caliberWeight: ballistics?.caliberWeight ?? 0.75,
        heatRatio,
        comboTier: ballistics?.comboTier ?? this.player.magazine.comboTier,
        bulletRole: ballistics?.bulletRole
      });
      const clicked = this.tactile.recordShot(
        ox,
        oy,
        baseAngle,
        count >= 5 || spec.damageMul >= 1.9,
        ARCHETYPES[this.player.archetype].accentColor
      );
      if (clicked) {
        this.pushAudio({ type: 'chamber_click', intensity: 0.45 });
      }
    }
    this.bus.emit('onAttack', {
      damage: safeMul(
        safeMul(this.player.baseDamage * spec.damageMul, st.damageMul),
        comboDamageMul
      ),
      projectileCount: count,
      source
    });
  }

  public step(rawDt: number): void {
    const dt = Math.max(0, Math.min(0.05, rawDt));
    if (this.phase !== 'playing') return;

    this.overdrawGenFrameCount = 0;
    this.overdrawDetonateFrameCount = 0;
    if (this.onHitGenCooldownRemaining > 0) {
      this.onHitGenCooldownRemaining = Math.max(0, this.onHitGenCooldownRemaining - dt);
    }
    if (this.overdrawFlashTimer > 0) {
      this.overdrawFlashTimer = Math.max(0, this.overdrawFlashTimer - dt);
    }

    if (this.bannerTimer > 0) this.bannerTimer = Math.max(0, this.bannerTimer - dt);
    if (this.lastSynthesisFlashTimer > 0) {
      this.lastSynthesisFlashTimer = Math.max(0, this.lastSynthesisFlashTimer - dt);
    }
    if (this.shakeIntensity > 0) {
      this.shakeIntensity = Math.max(0, this.shakeIntensity * Math.pow(0.004, dt) - dt * 1.5);
    }

    // Hitstop freeze frame (25ms-65ms)
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    const st = this.getStats();

    // Bullet time state
    if (this.player.perfectBulletTimeTimer > 0) {
      this.player.perfectBulletTimeTimer = Math.max(
        0,
        this.player.perfectBulletTimeTimer - dt
      );
    }
    if (this.player.perfectBulletTimeCooldown > 0) {
      this.player.perfectBulletTimeCooldown = Math.max(
        0,
        this.player.perfectBulletTimeCooldown - dt
      );
    }

    const wantsBt = this.input.bulletTimeHeld && this.player.bulletTime > 3;
    this.player.bulletTimeActive = wantsBt;
    if (wantsBt && !this.bulletTimeWasActive) {
      this.bus.emit('onBulletTimeEnter', { remaining: this.player.bulletTime });
      // Verdict signature: entering bullet time while an enemy projectile is inside the near-miss ring
      if (
        this.player.archetype === 'verdict' &&
        this.player.perfectBulletTimeCooldown <= 0
      ) {
        const threatDist = detectNearMissThreat(
          this.player.x,
          this.player.y,
          this.player.radius,
          this.projectiles.activeItems
        );
        if (threatDist !== null) {
          const vCfg = ARCHETYPE_MECHANICS_CONFIG.verdict;
          this.player.verdictStacks = Math.min(
            vCfg.perfectMaxStacks,
            this.player.verdictStacks + vCfg.perfectStacksBonus
          );
          this.player.invulnTimer = Math.max(
            this.player.invulnTimer,
            vCfg.perfectSafetySec
          );
          this.player.perfectBulletTimeTimer = vCfg.perfectHighlightSec;
          this.player.perfectBulletTimeCooldown = vCfg.perfectCooldownSec;
          this.bursts.push({
            x: this.player.x,
            y: this.player.y,
            radius: vCfg.nearMissRingRadius,
            color: '#fde047',
            age: 0,
            maxAge: 0.45,
            kind: 'ring'
          });
          this.addShake(6);
          this.pushAudio({ type: 'verdict_boom', intensity: 1.2 });
          this.bus.emit('onPerfectBulletTime', {
            x: this.player.x,
            y: this.player.y,
            stacksAdded: vCfg.perfectStacksBonus,
            closestThreatDist: threatDist
          });
        }
      }
    } else if (!wantsBt && this.bulletTimeWasActive) {
      this.pushAudio({ type: 'bt_exit' });
      // Verdict archetype: exiting bullet time with >= 2 stacks triggers automatic "拔刀斩"!
      if (
        this.player.playMode === 'CHARGE_VERDICT' &&
        this.player.verdictStacks >= 2 &&
        this.verdictSlashCooldown <= 0
      ) {
        this.dischargeVerdictSlash(1.85, 270);
        this.verdictSlashCooldown = 0.85;
      }
    }
    this.bulletTimeWasActive = wantsBt;

    if (wantsBt && this.player.archetype === 'swarm') {
      this.player.swarmFocusActive = true;
      this.player.swarmFocusX = this.input.aimX;
      this.player.swarmFocusY = this.input.aimY;
    } else {
      this.player.swarmFocusActive = false;
    }

    if (this.verdictSlashCooldown > 0) {
      this.verdictSlashCooldown = Math.max(0, this.verdictSlashCooldown - dt);
    }
    this.relicTriggerDispatcher.tickCooldowns(dt);

    if (wantsBt) {
      this.timeScale = 0.2;
      this.player.bulletTime = Math.max(0, this.player.bulletTime - 28 * st.btDrainMul * dt);
      this.btHeartbeatTimer -= dt;
      if (this.btHeartbeatTimer <= 0) {
        this.btHeartbeatTimer = 0.55;
        this.pushAudio({ type: 'bt_heartbeat' });
      }
      if (this.player.playMode === 'CHARGE_VERDICT') {
        // Slowly accumulate charge in bullet time
        if (this.rng.next() < dt * 1.8) {
          this.player.verdictStacks = Math.min(25, this.player.verdictStacks + 1);
        }
      }
    } else {
      this.timeScale = 1.0;
      this.btHeartbeatTimer = 0;
      this.player.bulletTime = Math.min(
        this.getMaxBulletTime(),
        this.player.bulletTime + 11 * st.btGainMul * dt
      );
    }

    if (this.playerInChronoRift) {
      const interval = wantsBt ? 0.55 : 0.9;
      this.chronoRiftVerdictAcc += dt;
      while (this.chronoRiftVerdictAcc >= interval) {
        this.chronoRiftVerdictAcc -= interval;
        this.player.verdictStacks = Math.min(25, this.player.verdictStacks + 1);
      }
    } else {
      this.chronoRiftVerdictAcc = 0;
    }

    const worldDt = dt * this.timeScale;
    const playerDt = dt * (wantsBt ? 0.62 : 1.0);
    this.stats.elapsedSec += dt;

    // Energy & cooldowns & buffs
    this.player.energy = Math.min(
      this.player.maxEnergy,
      this.player.energy + this.player.energyRegen * st.energyRegenMul * dt
    );
    tickAnchoredCooldowns(this.deck, dt);
    tickMagazineState(this.player.magazine, dt);
    this.sequenceCombo.tick(dt);

    if (this.player.comboTimer > 0) {
      this.player.comboTimer = Math.max(0, this.player.comboTimer - dt);
      if (this.player.comboTimer === 0) this.player.comboCount = 0;
    }

    for (let i = this.player.activeMods.length - 1; i >= 0; i--) {
      this.player.activeMods[i].remaining -= dt;
      if (this.player.activeMods[i].remaining <= 0) {
        this.player.activeMods.splice(i, 1);
      }
    }
    for (let i = this.player.activeBuffs.length - 1; i >= 0; i--) {
      this.player.activeBuffs[i].remaining -= dt;
      if (this.player.activeBuffs[i].remaining <= 0) {
        this.player.activeBuffs.splice(i, 1);
      }
    }

    // Bounded empty-hand grace window before fallback 3-card refill
    if (this.deck.hand.length === 0) {
      if (!this.tactile.reloadActive) {
        this.tactile.startReload(0.35);
      }
      if (this.lastShot.tickGrace(dt, 0)) {
        this.drawAndTriggerAutoCards(3);
      }
    } else {
      this.lastShot.cancelEmptyHandGrace();
    }

    const tactileStep = this.tactile.step(dt);
    if (tactileStep.reloadCompleted) {
      this.pushAudio({ type: 'reload_snap' });
    }

    this.updatePlayerMovement(playerDt, st.moveSpeedMul);
    this.updatePlayerCombat(dt, st);
    this.updateHazards(worldDt);
    this.updateDangerZones(worldDt);
    this.updateSummons(worldDt, st);
    this.updateEnemies(worldDt, dt);
    this.updateProjectiles(worldDt);
    this.particles.update(worldDt);
    this.damageNumbers.update(dt);

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      this.bursts[i].age += dt;
      if (this.bursts[i].age >= this.bursts[i].maxAge) {
        this.bursts.splice(i, 1);
      }
    }

    // Room clear & door checks (never walk through doors on the frame a reward/victory modal opens)
    if (!this.currentRoom.cleared && this.enemies.length === 0) {
      if (
        this.currentRoom.type === 'gauntlet' &&
        (this.currentRoom.gauntletWave ?? 1) === 1 &&
        (this.currentRoom.gauntletSecondWaveIds?.length ?? 0) > 0
      ) {
        this.currentRoom.gauntletWave = 2;
        this.spawnEnemyWave(this.currentRoom.gauntletSecondWaveIds!);
        this.pushAudio({ type: 'boss_warn' });
        this.showBanner('双精英车轮战 · 第二波来袭！', 2.0);
      } else {
        this.onCurrentRoomCleared();
      }
    } else if (this.currentRoom.cleared && this.phase === 'playing') {
      this.checkDoorTransition();
    }
  }

  private updatePlayerMovement(dt: number, moveSpeedMul: number): void {
    if (this.player.dodgeCooldown > 0) {
      this.player.dodgeCooldown = Math.max(0, this.player.dodgeCooldown - dt);
    }
    if (this.player.invulnTimer > 0) {
      this.player.invulnTimer = Math.max(0, this.player.invulnTimer - dt);
    }
    if (this.player.hitFlashSec > 0) {
      this.player.hitFlashSec = Math.max(0, this.player.hitFlashSec - dt);
    }

    // Fade dodge afterimages
    for (let i = this.player.afterimages.length - 1; i >= 0; i--) {
      this.player.afterimages[i].alpha -= dt * 4.5;
      if (this.player.afterimages[i].alpha <= 0) {
        this.player.afterimages.splice(i, 1);
      }
    }

    if (this.player.dodgeTimer > 0) {
      this.player.dodgeTimer = Math.max(0, this.player.dodgeTimer - dt);
      const speed = 760;
      this.player.vx = this.player.dodgeDirX * speed;
      this.player.vy = this.player.dodgeDirY * speed;
      this.player.afterimages.push({
        x: this.player.x,
        y: this.player.y,
        alpha: 0.72
      });
    } else {
      let mx = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
      let my = (this.input.down ? 1 : 0) - (this.input.up ? 1 : 0);
      const len = Math.hypot(mx, my);
      if (len > 0) {
        mx /= len;
        my /= len;
      }
      const speed = this.player.moveSpeed * moveSpeedMul;
      this.player.vx = mx * speed + this.player.magazine.recoilVelX;
      this.player.vy = my * speed + this.player.magazine.recoilVelY;
    }

    const next = clampToArena(
      this.player.x + this.player.vx * dt,
      this.player.y + this.player.vy * dt,
      this.player.radius,
      this.clampScratch
    );
    this.player.x = next.x;
    this.player.y = next.y;
  }

  private updatePlayerCombat(
    dt: number,
    st: ReturnType<GameEngine['getStats']>
  ): void {
    this.player.aimX = this.input.aimX;
    this.player.aimY = this.input.aimY;

    if (this.player.fireCooldown > 0) {
      this.player.fireCooldown = Math.max(0, this.player.fireCooldown - dt);
    }
    if (this.autoWeaveTimer > 0) {
      this.autoWeaveTimer = Math.max(0, this.autoWeaveTimer - dt);
    }

    if (this.player.weaponStance && !this.input.fireHeld) {
      this.player.weaponStance.idleTimer += dt;
      if (this.player.weaponStance.idleTimer >= 0.35) {
        this.player.weaponStance.sustainedShots = 0;
      }
    }

    if (this.input.fireHeld && this.player.fireCooldown <= 0) {
      const stance = this.player.weaponStance;
      const resolvedStance = stance
        ? resolvePrimaryVolleyFromStance(
            stance,
            st.bonusProjectiles,
            st.pierceAdd,
            st.bounceAdd,
            st.splitAdd
          )
        : null;

      let firedChamberRound = false;
      if (this.player.archetype === 'barrage' && this.deck.hand.length > 0) {
        const chamberCard = this.deck.hand[0];
        const chamberDef = getCardDef(chamberCard.defId);
        if (
          resolveBallisticsForCard(chamberDef) !== null &&
          this.canPlayCard(chamberCard, false)
        ) {
          if (stance && resolvedStance) {
            stance.idleTimer = 0;
            stance.sustainedShots = Math.min(16, stance.sustainedShots + 1);
          }
          firedChamberRound = this.executeCard(chamberCard, false, false, resolvedStance);
        }
      }

      if (!firedChamberRound) {
        const heatPen =
          this.player.archetype === 'barrage'
            ? computeHeatSoftPenalties(this.player.magazine)
            : null;

        if (stance && resolvedStance) {
          const interval = Math.max(
            0.05,
            safeMul(
              (this.player.fireInterval * resolvedStance.fireIntervalMul) /
                Math.max(0.25, st.fireRateMul),
              heatPen ? heatPen.cadenceScale : 1
            )
          );
          this.player.fireCooldown = interval;
          stance.idleTimer = 0;
          stance.sustainedShots = Math.min(16, stance.sustainedShots + 1);

          this.firePlayerVolley(
            this.player.x,
            this.player.y,
            this.player.aimX,
            this.player.aimY,
            resolvedStance.projectileSpec,
            'player',
            {
              critChanceAdd: resolvedStance.critChanceAdd,
              critMulAdd: resolvedStance.critMulAdd
            }
          );

          this.applyStanceRecoilAndSlash(resolvedStance, st, false);
        } else {
          const interval = Math.max(
            0.06,
            safeMul(
              this.player.fireInterval / Math.max(0.25, st.fireRateMul),
              heatPen ? heatPen.cadenceScale : 1
            )
          );
          this.player.fireCooldown = interval;
          this.firePlayerVolley(
            this.player.x,
            this.player.y,
            this.player.aimX,
            this.player.aimY,
            {
              count: 1 + st.bonusProjectiles,
              damageMul: 1.0,
              speed: 680,
              spreadDeg: st.bonusProjectiles > 0 ? Math.min(48, 8 + st.bonusProjectiles * 5) : 0,
              radius: 5,
              pierce: st.pierceAdd,
              bounces: st.bounceAdd,
              splitCount: st.splitAdd,
              spriteId: 'proj_player_bolt'
            },
            'player'
          );
        }
      }

      // Barrage archetype: RAPID_WEAVE automatically weaves ready 0-cost/anchored attack mod cards!
      if (this.player.playMode === 'RAPID_WEAVE' && this.autoWeaveTimer <= 0) {
        this.autoWeaveTimer = 0.55;
        if (this.deck.anchored[0] && this.deck.anchored[0].cooldownRemaining <= 0) {
          this.playAnchoredCard(0);
        } else {
          const modIdx = this.deck.hand.findIndex((c) => {
            const d = getCardDef(c.defId);
            if (
              d.effects.setWeaponStance &&
              this.player.weaponStance?.spec.stanceId === d.effects.setWeaponStance.stanceId
            ) {
              return false;
            }
            return d.category === 'ATTACK_MOD' && d.cost <= this.player.energy && d.cost <= 1;
          });
          if (modIdx >= 0) {
            this.playHandCard(modIdx);
          }
        }
      }
    }
  }

  private applyStanceRecoilAndSlash(
    resolved: StanceVolleyResolution,
    st: ComputedPlayerStats,
    recoilCancelled: boolean
  ): void {
    if (resolved.recoilImpulse > 0 && !recoilCancelled) {
      const recoil = computeRecoilOffset(
        this.player.x,
        this.player.y,
        this.player.aimX,
        this.player.aimY,
        resolved.recoilImpulse
      );
      const pushed = clampToArena(
        this.player.x + recoil.dx,
        this.player.y + recoil.dy,
        this.player.radius,
        this.clampScratch
      );
      this.player.x = pushed.x;
      this.player.y = pushed.y;
    }

    if (resolved.hybridSlashRadius > 0 && resolved.hybridSlashDamageMul > 0) {
      const aimAngle = Math.atan2(
        this.player.aimY - this.player.y,
        this.player.aimX - this.player.x
      );
      const slashDmg = safeMul(
        safeMul(this.player.baseDamage, resolved.hybridSlashDamageMul),
        st.damageMul
      );
      for (const e of [...this.enemies]) {
        const dx = e.x - this.player.x;
        const dy = e.y - this.player.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= resolved.hybridSlashRadius + e.radius) {
          const diff = Math.abs(
            Math.atan2(
              Math.sin(Math.atan2(dy, dx) - aimAngle),
              Math.cos(Math.atan2(dy, dx) - aimAngle)
            )
          );
          if (diff <= 0.95) {
            this.applyDamageToEnemy(
              e,
              slashDmg,
              this.rng.next() < st.critChance,
              Math.cos(aimAngle),
              Math.sin(aimAngle),
              { originX: this.player.x, originY: this.player.y }
            );
          }
        }
      }
      this.bursts.push({
        x: this.player.x,
        y: this.player.y,
        radius: resolved.hybridSlashRadius,
        color: '#67e8f9',
        age: 0,
        maxAge: 0.16,
        kind: 'slash',
        angle: aimAngle
      });
    }
  }

  private updateHazards(dt: number): void {
    let insideLawZone = false;
    let insideChronoRift = false;
    let insideGauntletSigil = false;
    for (const h of this.currentRoom.hazards) {
      if (!h.active) continue;
      h.timer += dt;

      if (h.type === 'conveyor') {
        const insidePlayer =
          Math.abs(this.player.x - h.x) <= h.w * 0.5 &&
          Math.abs(this.player.y - h.y) <= h.h * 0.5;
        if (insidePlayer) {
          const moved = clampToArena(
            this.player.x + h.dirX * 145 * dt,
            this.player.y + h.dirY * 145 * dt,
            this.player.radius,
            this.clampScratch
          );
          this.player.x = moved.x;
          this.player.y = moved.y;
        }
      } else if (h.type === 'pulse_floor') {
        const cycle = h.timer % 3.5;
        if (cycle >= 2.75 && cycle - dt < 2.75) {
          if (Math.hypot(this.player.x - h.x, this.player.y - h.y) <= h.radius) {
            this.damagePlayer(8);
          }
          for (const e of [...this.enemies]) {
            if (Math.hypot(e.x - h.x, e.y - h.y) <= h.radius) {
              this.applyDamageToEnemy(e, 24, false, 0, 0);
            }
          }
        }
      } else if (h.type === 'cryo_field') {
        for (const e of this.enemies) {
          if (Math.hypot(e.x - h.x, e.y - h.y) <= h.radius + e.radius) {
            e.slowSec = Math.max(e.slowSec, 0.25);
            e.slowMul = Math.min(e.slowMul, 0.72);
          }
        }
      } else if (h.type === 'gravity_well') {
        const pullRadius = h.radius * 1.45;
        const pdx = h.x - this.player.x;
        const pdy = h.y - this.player.y;
        const pdist = Math.hypot(pdx, pdy);
        if (pdist > 18 && pdist <= h.radius) {
          const pStep = Math.min(pdist - 14, 62 * dt);
          const pMoved = clampToArena(
            this.player.x + (pdx / pdist) * pStep,
            this.player.y + (pdy / pdist) * pStep,
            this.player.radius,
            this.clampScratch
          );
          this.player.x = pMoved.x;
          this.player.y = pMoved.y;
        }
        for (const e of this.enemies) {
          const dx = h.x - e.x;
          const dy = h.y - e.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 14 && dist <= pullRadius) {
            const pullStrength = (e.role === 'boss' ? 42 : 95) * dt;
            const step = Math.min(dist - 10, pullStrength);
            const pulled = clampToArena(
              e.x + (dx / dist) * step,
              e.y + (dy / dist) * step,
              e.radius,
              this.clampScratch
            );
            e.x = pulled.x;
            e.y = pulled.y;
          }
        }
      } else if (h.type === 'sanction_pillar') {
        const cycle = h.timer % 3.2;
        if (cycle >= 2.6 && cycle - dt < 2.6) {
          const orbDmg = Math.max(1, safeMul(12, this.currentDamageScale));
          const orbSpeed = 265 * this.getEffectiveLawProjectileSpeedMul(false);
          for (let k = 0; k < 8; k++) {
            const a = (Math.PI * 2 * k) / 8 + h.timer * 0.35;
            this.projectiles.spawn({
              friendly: false,
              x: h.x + Math.cos(a) * (h.radius + 4),
              y: h.y + Math.sin(a) * (h.radius + 4),
              vx: Math.cos(a) * orbSpeed,
              vy: Math.sin(a) * orbSpeed,
              radius: 6,
              damage: orbDmg,
              isCrit: false,
              pierceLeft: 0,
              bouncesLeft: 0,
              splitCount: 0,
              homing: 0,
              age: 0,
              maxAge: 2.8,
              spriteId: 'proj_enemy_orb'
            });
          }
          this.bursts.push({
            x: h.x,
            y: h.y,
            radius: h.radius * 3.4,
            color: '#facc15',
            age: 0,
            maxAge: 0.32,
            kind: 'ring'
          });
        }
      } else if (h.type === 'chrono_rift') {
        if (Math.hypot(this.player.x - h.x, this.player.y - h.y) <= h.radius) {
          insideChronoRift = true;
        }
      } else if (h.type === 'moving_laser') {
        h.x = ARENA_W * 0.5 + Math.sin(h.timer * 0.9) * (ARENA_W * 0.32);
        const hitPlayer =
          Math.abs(this.player.x - h.x) <= h.w * 0.5 + this.player.radius * 0.6 &&
          Math.abs(this.player.y - h.y) <= h.h * 0.5;
        if (hitPlayer) {
          this.damagePlayer(9);
        }
      } else if (h.type === 'law_zone') {
        if (Math.hypot(this.player.x - h.x, this.player.y - h.y) <= h.radius) {
          insideLawZone = true;
        }
      } else if (h.type === 'gauntlet_sigil') {
        if (
          !this.currentRoom.cleared &&
          Math.hypot(this.player.x - h.x, this.player.y - h.y) <= h.radius
        ) {
          insideGauntletSigil = true;
        }
      } else if (h.type === 'sacrifice_altar' && !h.used) {
        if (Math.hypot(this.player.x - h.x, this.player.y - h.y) <= h.radius + this.player.radius) {
          h.used = true;
          this.openHazardAltarChoice();
        }
      } else if (h.type === 'forge_altar_prop' && !h.used) {
        if (Math.hypot(this.player.x - h.x, this.player.y - h.y) <= h.radius + this.player.radius) {
          h.used = true;
          this.currentRoom.specialResolved = true;
          this.openForgeAltarChoice();
        }
      } else if (h.type === 'law_switch_prop' && !h.used) {
        if (Math.hypot(this.player.x - h.x, this.player.y - h.y) <= h.radius + this.player.radius) {
          h.used = true;
          this.currentRoom.specialResolved = true;
          this.openLawSwitchChoice();
        }
      } else if (h.type === 'synthesis_bench_prop' && !h.used) {
        if (Math.hypot(this.player.x - h.x, this.player.y - h.y) <= h.radius + this.player.radius) {
          h.used = true;
          this.currentRoom.specialResolved = true;
          this.openSynthesisBenchChoice();
        }
      } else if (h.type === 'vault_prop' && !h.used) {
        if (Math.hypot(this.player.x - h.x, this.player.y - h.y) <= h.radius + this.player.radius) {
          h.used = true;
          this.currentRoom.specialResolved = true;
          this.openVaultChoice();
        }
      }
    }
    this.playerInLawZone = insideLawZone;
    this.playerInChronoRift = insideChronoRift;
    this.playerInGauntletSigil = insideGauntletSigil;
  }

  private overloadSanctionPillar(pillar: HazardEntity): void {
    if (!pillar.active) return;
    pillar.active = false;
    const radius = 165;
    const dmg = safeMul(safeMul(this.player.baseDamage, 2.4), this.getStats().damageMul);
    for (const e of [...this.enemies]) {
      if (Math.hypot(e.x - pillar.x, e.y - pillar.y) <= radius) {
        this.applyDamageToEnemy(e, dmg, true, 0, 0);
      }
    }
    for (let pi = this.projectiles.activeItems.length - 1; pi >= 0; pi--) {
      const p = this.projectiles.activeItems[pi];
      if (!p || !p.active || p.friendly) continue;
      if (Math.hypot(p.x - pillar.x, p.y - pillar.y) <= 120) {
        this.projectiles.release(p);
      }
    }
    this.bursts.push({
      x: pillar.x,
      y: pillar.y,
      radius,
      color: '#facc15',
      age: 0,
      maxAge: 0.4,
      kind: 'ring'
    });
    this.spawnExplosionParticles(pillar.x, pillar.y, 22, '#facc15');
    this.addShake(8);
    this.triggerHitstop(0.03);
  }

  private detonateBarrel(barrel: HazardEntity): void {
    if (!barrel.active) return;
    barrel.active = false;
    const radius = 155;
    const dmg = safeMul(this.player.baseDamage * 5.2, this.getStats().damageMul);
    for (const e of [...this.enemies]) {
      if (Math.hypot(e.x - barrel.x, e.y - barrel.y) <= radius) {
        this.applyDamageToEnemy(e, dmg, true, 0, 0);
      }
    }
    this.bursts.push({
      x: barrel.x,
      y: barrel.y,
      radius,
      color: '#f97316',
      age: 0,
      maxAge: 0.38,
      kind: 'ring'
    });
    this.spawnExplosionParticles(barrel.x, barrel.y, 24, '#f97316');
    this.addShake(9);
    this.triggerHitstop(0.035);
    // Chain detonate nearby barrels
    for (const other of this.currentRoom.hazards) {
      if (
        other.active &&
        other.type === 'explosive_barrel' &&
        Math.hypot(other.x - barrel.x, other.y - barrel.y) <= radius
      ) {
        this.detonateBarrel(other);
      }
    }
  }

  private triggerCascadeTierReward(
    reward: 'chain_arc' | 'free_draw' | 'hand_upgrade'
  ): void {
    const cfg = ARCHETYPE_MECHANICS_CONFIG.cascade;
    if (reward === 'chain_arc') {
      if (this.enemies.length > 0) {
        this.resolveDirectStrike(
          {
            kind: 'chain_lightning',
            damageMul: cfg.chainArcDamageMul,
            radius: cfg.chainArcRadius,
            targets: cfg.chainArcTargets
          },
          1
        );
      }
      this.bursts.push({
        x: this.player.x,
        y: this.player.y,
        radius: 68,
        color: '#34d399',
        age: 0,
        maxAge: 0.3,
        kind: 'ring'
      });
    } else if (reward === 'free_draw') {
      this.drawAndTriggerAutoCards(cfg.freeDrawCount);
      this.bursts.push({
        x: this.player.x,
        y: this.player.y,
        radius: 82,
        color: '#38bdf8',
        age: 0,
        maxAge: 0.34,
        kind: 'ring'
      });
    } else if (reward === 'hand_upgrade') {
      let upgraded = 0;
      for (const c of this.deck.hand) {
        if (getCardDef(c.defId).lifecycle === 'EPHEMERAL' && !c.isInterference) {
          c.upgradeLevel += 1;
          upgraded += 1;
          if (upgraded >= cfg.handUpgradeCount) break;
        }
      }
      if (upgraded === 0) {
        upgradeRandomCards(this.deck, 1, this.rng);
      }
      this.bursts.push({
        x: this.player.x,
        y: this.player.y,
        radius: 105,
        color: '#fde047',
        age: 0,
        maxAge: 0.42,
        kind: 'ring'
      });
      this.pushAudio({ type: 'card_gen', combo: this.player.comboCount });
    }
  }

  private detonateKamikaze(
    summon: SummonEntity,
    st: ReturnType<GameEngine['getStats']>,
    chainDepth: number,
    triggeredIds: Set<string>
  ): void {
    if (triggeredIds.has(summon.id)) return;
    triggeredIds.add(summon.id);
    summon.hp = 0;

    const cfg = ARCHETYPE_MECHANICS_CONFIG.swarm;
    const depthMul =
      chainDepth > 0
        ? Math.pow(cfg.kamikazeChainDamageMul, Math.min(cfg.kamikazeMaxChainDepth, chainDepth))
        : 1;
    const dmg = safeMul(
      safeMul(this.player.baseDamage * summon.damageMul, st.damageMul),
      depthMul
    );

    for (const e of [...this.enemies]) {
      if (Math.hypot(e.x - summon.x, e.y - summon.y) <= cfg.kamikazeBlastRadius) {
        this.applyDamageToEnemy(e, dmg, true, 0, 0);
      }
    }

    this.bursts.push({
      x: summon.x,
      y: summon.y,
      radius: cfg.kamikazeBlastRadius,
      color: chainDepth > 0 ? '#fde047' : '#f59e0b',
      age: 0,
      maxAge: 0.28,
      kind: 'ring'
    });
    this.spawnExplosionParticles(summon.x, summon.y, 12, '#f59e0b');
    this.bus.emit('onSummonChainDetonate', {
      x: summon.x,
      y: summon.y,
      chainDepth,
      radius: cfg.kamikazeBlastRadius,
      damage: dmg
    });
    this.bus.emit('onAttack', {
      damage: dmg,
      projectileCount: 1,
      source: 'summon'
    });

    if (chainDepth < cfg.kamikazeMaxChainDepth) {
      const neighbors = findChainKamikazeTargets(
        this.summons,
        summon.x,
        summon.y,
        triggeredIds
      );
      for (const next of neighbors) {
        this.detonateKamikaze(next, st, chainDepth + 1, triggeredIds);
      }
    }
  }

  private updateSummons(
    dt: number,
    st: ReturnType<GameEngine['getStats']>
  ): void {
    const focusActive =
      this.player.archetype === 'swarm' && this.player.swarmFocusActive;
    const isDeployCommand = this.player.playMode === 'DEPLOY_COMMAND';
    const focusX = this.player.swarmFocusX;
    const focusY = this.player.swarmFocusY;
    const triggeredKamikazes = new Set<string>();
    let activeSummonCount = 0;
    for (let i = 0; i < this.summons.length; i++) {
      if (this.summons[i].ttl > 0 && this.summons[i].hp > 0) {
        activeSummonCount++;
      }
    }
    const soulLinkMul = computeSoulLinkDamageMul(
      this.summonGraveyard.length,
      st.soulLinkPerEchoMul ?? 0
    );
    const summonSynergyMul = safeMul(
      computeSwarmSynergyMul(activeSummonCount),
      soulLinkMul
    );

    for (let i = 0; i < this.summons.length; i++) {
      const s = this.summons[i];
      s.ttl -= dt;
      if (s.ttl <= 0 || s.hp <= 0) continue;

      const useAimFocus =
        isDeployCommand &&
        !focusActive &&
        (s.summonType === 'turret' || s.summonType === 'mirror_clone');
      const target = selectSwarmTarget(
        this.enemies,
        s.x,
        s.y,
        focusActive || useAimFocus,
        focusActive ? focusX : this.player.aimX,
        focusActive ? focusY : this.player.aimY
      );

      if (s.summonType === 'drone') {
        s.orbitAngle += dt * 2.4;
        const pos = computeDronePosition(
          this.player.x,
          this.player.y,
          focusActive,
          focusX,
          focusY,
          s.orbitAngle,
          s.radius
        );
        s.x = pos.x;
        s.y = pos.y;
      } else if (s.summonType === 'kamikaze' && target) {
        const angle = Math.atan2(target.y - s.y, target.x - s.x);
        s.x += Math.cos(angle) * 330 * dt;
        s.y += Math.sin(angle) * 330 * dt;
        if (Math.hypot(target.x - s.x, target.y - s.y) <= target.radius + s.radius + 6) {
          this.detonateKamikaze(s, st, 0, triggeredKamikazes);
          continue;
        }
      }

      if (s.summonType !== 'kamikaze' && s.summonType !== 'decoy' && target) {
        s.fireCooldown -= dt;
        if (s.fireCooldown <= 0) {
          s.fireCooldown = s.fireInterval;
          const inheritCount = s.inheritMods
            ? 1 + Math.min(4, st.bonusProjectiles)
            : 1;
          this.firePlayerVolley(
            s.x,
            s.y,
            target.x,
            target.y,
            {
              count: inheritCount,
              damageMul: safeMul(s.damageMul, summonSynergyMul),
              speed: 620,
              spreadDeg: inheritCount > 1 ? 18 : 0,
              radius: 4.5,
              pierce: s.inheritMods ? st.pierceAdd : 0,
              bounces: s.inheritMods ? st.bounceAdd : 0,
              splitCount: s.inheritMods ? Math.min(2, st.splitAdd) : 0,
              spriteId: 'proj_summon'
            },
            'summon'
          );
        }
      }
    }

    // Remove expired or detonated summons safely after loop & record to graveyard
    const autoReviveQueue: FallenSummonRecord[] = [];
    for (let i = this.summons.length - 1; i >= 0; i--) {
      const s = this.summons[i];
      if (s.ttl <= 0 || s.hp <= 0) {
        const reason = s.hp <= 0 ? 'destroyed' : 'expired';
        const rec = recordFallenSummon(
          this.summonGraveyard,
          s,
          this.stats.elapsedSec,
          reason
        );
        this.summons.splice(i, 1);
        if (
          this.undyingSwarmCharges > 0 &&
          s.summonType !== 'decoy' &&
          this.summons.length + autoReviveQueue.length < st.summonCap
        ) {
          this.undyingSwarmCharges -= 1;
          autoReviveQueue.push(rec);
        }
      }
    }
    for (let i = 0; i < autoReviveQueue.length; i++) {
      this.spawnRevivedSummonFromRecord(
        autoReviveQueue[i],
        1.1,
        1.0,
        undefined,
        'summon_necro_echo',
        true,
        i,
        autoReviveQueue.length
      );
    }
    if (autoReviveQueue.length > 0) {
      this.pushAudio({
        type: 'summon_revive',
        intensity: Math.min(1.5, 0.9 + autoReviveQueue.length * 0.2)
      });
    }

    // Swarm turret-drone synergy laser links
    computeTurretDroneLinks(this.summons, this.swarmLinks);
    if (this.swarmLinks.length > 0 && this.enemies.length > 0) {
      const cfg = ARCHETYPE_MECHANICS_CONFIG.swarm;
      this.swarmLinkTickTimer += dt;
      if (this.swarmLinkTickTimer >= cfg.laserLinkTickInterval) {
        this.swarmLinkTickTimer -= cfg.laserLinkTickInterval;
        const linkDmg = safeMul(
          this.player.baseDamage * cfg.laserLinkDamageMul,
          st.damageMul
        );
        for (let li = 0; li < this.swarmLinks.length; li++) {
          const link = this.swarmLinks[li];
          for (const e of [...this.enemies]) {
            const dist = pointToSegmentDistance(
              e.x,
              e.y,
              link.x1,
              link.y1,
              link.x2,
              link.y2
            );
            if (dist <= e.radius + cfg.laserLinkWidth * 0.5) {
              this.applyDamageToEnemy(e, linkDmg, false, 0, 0);
            }
          }
        }
      }
    } else {
      this.swarmLinkTickTimer = 0;
    }
  }

  private createBossChoreographyContext(): BossChoreographyContext {
    return {
      player: this.player,
      deck: this.deck,
      bus: this.bus,
      rng: this.rng,
      enemies: this.enemies,
      projectiles: this.projectiles,
      dangerZones: this.dangerZones,
      currentHpScale: this.currentHpScale,
      currentDamageScale: this.currentDamageScale,
      currentSpeedScale: this.currentSpeedScale,
      showBanner: (text, durationSec) => this.showBanner(text, durationSec),
      pushAudio: (event) => this.pushAudio(event),
      addShake: (amount) => this.addShake(amount),
      emitBurst: (x, y, radius, color, maxAge) => {
        this.bursts.push({ x, y, radius, color, age: 0, maxAge, kind: 'ring' });
      },
      spawnExplosionParticles: (x, y, count, color) => {
        this.spawnExplosionParticles(x, y, count, color);
      },
      setActiveLawMod: (law) => {
        this.activeLawMod = law;
        this.currentRoom.lawLabel = law.name;
      }
    };
  }

  private updateEnemies(worldDt: number, rawDt: number): void {
    const lawSpeedMul = this.getEffectiveLawProjectileSpeedMul(false);
    const bossCtx = this.createBossChoreographyContext();

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!e) continue;
      // Time-resistant enemies resist half of bullet time slow
      const eDt =
        this.player.bulletTimeActive && e.affixes.includes('time_resist')
          ? rawDt * 0.55
          : worldDt;

      if (e.hitFlashSec > 0) e.hitFlashSec = Math.max(0, e.hitFlashSec - rawDt);
      if (e.invulnSec > 0) e.invulnSec = Math.max(0, e.invulnSec - eDt);
      if (e.ambushMarkSec && e.ambushMarkSec > 0) {
        e.ambushMarkSec = Math.max(0, e.ambushMarkSec - eDt);
        if (e.ambushMarkSec === 0) e.ambushMarkBonus = 0;
      }
      if (e.vulnerableSec > 0) {
        e.vulnerableSec = Math.max(0, e.vulnerableSec - eDt);
        if (e.vulnerableSec === 0) e.vulnerableMul = 1;
      }
      if (e.slowSec > 0) {
        e.slowSec = Math.max(0, e.slowSec - eDt);
        if (e.slowSec === 0) e.slowMul = 1;
      }
      if (e.burnSec > 0) {
        e.burnSec = Math.max(0, e.burnSec - eDt);
        const burnTick = safeMul(e.burnDps, eDt);
        if (burnTick > 0.5) {
          this.applyDamageToEnemy(e, burnTick, false, 0, 0);
          if (e.hp <= 0) continue;
        }
      }

      // Shield regen affix
      if (e.maxShield > 0 && e.affixes.includes('shield_regen')) {
        e.shield = Math.min(e.maxShield, e.shield + e.maxShield * 0.08 * eDt);
      }

      // Vampiric affix: gradual HP regeneration
      if (e.affixes.includes('vampiric') && e.hp > 0 && e.hp < e.maxHp) {
        e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.015 * eDt);
      }

      const berserkMul =
        e.affixes.includes('berserk') && e.hp < e.maxHp * 0.5 ? 1.45 : 1;
      const overclockMul = e.affixes.includes('overclock') ? 1.2 : 1;

      const dx = this.player.x - e.x;
      const dy = this.player.y - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      const toPlayerAngle = Math.atan2(dy, dx);

      // Shadow Decoy diverts enemy facingAngle & targeting attention
      let activeDecoy: SummonEntity | null = null;
      let bestDecoyDist = Infinity;
      for (let si = 0; si < this.summons.length; si++) {
        const s = this.summons[si];
        if (s.summonType === 'decoy' && s.hp > 0 && s.ttl > 0) {
          const dd = Math.hypot(s.x - e.x, s.y - e.y);
          if (dd < bestDecoyDist) {
            bestDecoyDist = dd;
            activeDecoy = s;
          }
        }
      }
      const desiredFacingAngle = activeDecoy
        ? Math.atan2(activeDecoy.y - e.y, activeDecoy.x - e.x)
        : toPlayerAngle;
      const curFacing = e.facingAngle ?? toPlayerAngle;
      const facingDiff = Math.atan2(
        Math.sin(desiredFacingAngle - curFacing),
        Math.cos(desiredFacingAngle - curFacing)
      );
      const maxTurn = (activeDecoy ? 7.5 : 4.2) * eDt;
      if (Math.abs(facingDiff) <= maxTurn) {
        e.facingAngle = desiredFacingAngle;
      } else {
        e.facingAngle = curFacing + Math.sign(facingDiff) * maxTurn;
      }

      // Boss phase transitions & choreography (modularized in bossChoreography.ts)
      if (e.role === 'boss') {
        updateBossFrame(e, eDt, toPlayerAngle, bossCtx);
      } else {
        e.phaseTimer += eDt;
      }

      // Phase-shift affix: periodic short blink reposition
      if (
        e.affixes.includes('phase_shift') &&
        Math.floor(e.phaseTimer / 4.2) !== Math.floor((e.phaseTimer - eDt) / 4.2)
      ) {
        const blinkAngle = toPlayerAngle + (this.rng.next() < 0.5 ? 1.2 : -1.2);
        const blinkPos = clampToArena(
          e.x + Math.cos(blinkAngle) * 85,
          e.y + Math.sin(blinkAngle) * 85,
          e.radius,
          this.clampScratch
        );
        e.x = blinkPos.x;
        e.y = blinkPos.y;
      }

      // Movement AI
      const desiredDist =
        e.role === 'rusher' ? 0 : e.role === 'boss' ? 230 : e.role === 'ranged' ? 260 : 140;
      let moveAngle = toPlayerAngle;
      if (dist < desiredDist * 0.75) {
        moveAngle = toPlayerAngle + Math.PI;
      } else if (dist < desiredDist * 1.15) {
        const strafeDir = e.twinCoreIndex === 1 ? -1 : 1;
        moveAngle = toPlayerAngle + Math.PI * 0.5 * strafeDir;
      }
      const nextPos = clampToArena(
        e.x + Math.cos(moveAngle) * e.speed * berserkMul * e.slowMul * eDt,
        e.y + Math.sin(moveAngle) * e.speed * berserkMul * e.slowMul * eDt,
        e.radius,
        this.clampScratch
      );
      e.x = nextPos.x;
      e.y = nextPos.y;

      // Contact damage
      if (dist < e.radius + this.player.radius) {
        this.damagePlayer(e.contactDamage);
      }

      // Fire & pattern-specific telegraph timers (0.55s-0.75s for bosses)
      const telegraphDur = getTelegraphDuration(e);
      e.fireCooldown -= eDt * berserkMul * overclockMul;
      if (e.fireCooldown <= telegraphDur && e.telegraphSec <= 0) {
        e.telegraphSec = telegraphDur;
        e.telegraphAngle = toPlayerAngle;
      }
      if (e.telegraphSec > 0) {
        e.telegraphSec = Math.max(0, e.telegraphSec - eDt);
      }

      if (e.fireCooldown <= 0) {
        e.fireCooldown = e.fireInterval / (e.role === 'boss' ? 1 + (e.phase - 1) * 0.2 : 1);
        this.fireEnemyPattern(e, toPlayerAngle, lawSpeedMul * overclockMul, bossCtx);

        // Reinforce affix
        if (
          e.affixes.includes('reinforce') &&
          this.enemies.length < 14 &&
          this.rng.next() < 0.22
        ) {
          this.enemies.push(
            spawnEnemyEntity(
              'dash_striker',
              e.x + this.rng.range(-40, 40),
              e.y + this.rng.range(-40, 40),
              this.currentHpScale * 0.5,
              this.currentDamageScale * 0.75,
              this.currentSpeedScale,
              [],
              this.rng,
              1
            )
          );
        }
      }
    }
  }

  private fireEnemyPattern(
    e: EnemyEntity,
    angle: number,
    lawSpeedMul: number,
    bossCtx: BossChoreographyContext
  ): void {
    const spd = e.projectileSpeed * lawSpeedMul;
    const voidExtra = e.affixes.includes('void_link') ? 2 : 0;

    const shoot = (a: number, speed = spd, radius = 6) => {
      this.projectiles.spawn({
        friendly: false,
        x: e.x,
        y: e.y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        radius,
        damage: e.projectileDamage,
        isCrit: false,
        pierceLeft: 0,
        bouncesLeft: 0,
        splitCount: 0,
        homing: 0,
        age: 0,
        maxAge: 4.0,
        spriteId: 'proj_enemy_orb'
      });
    };

    switch (e.pattern) {
      case 'single':
      case 'sniper':
        shoot(angle, e.pattern === 'sniper' ? spd * 1.25 : spd, 6);
        break;
      case 'fan3':
      case 'burst': {
        const n = 3 + voidExtra;
        for (let i = 0; i < n; i++) {
          const offset = (i - (n - 1) / 2) * 0.24;
          shoot(angle + offset);
        }
        break;
      }
      case 'ring8':
      case 'bomber': {
        const n = 8 + voidExtra;
        for (let i = 0; i < n; i++) {
          shoot((Math.PI * 2 * i) / n + e.phaseTimer * 0.5);
        }
        break;
      }
      case 'laser_sweep':
        for (let i = -2; i <= 2; i++) {
          shoot(angle + i * 0.14, spd * 1.15, 7);
        }
        break;
      case 'summoner':
        shoot(angle - 0.2);
        shoot(angle + 0.2);
        if (this.enemies.length < 12) {
          this.enemies.push(
            spawnEnemyEntity(
              'vector_grunt',
              e.x + 28,
              e.y + 28,
              this.currentHpScale * 0.55,
              this.currentDamageScale * 0.8,
              this.currentSpeedScale,
              [],
              this.rng,
              1
            )
          );
        }
        break;
      case 'dash_burst': {
        const lunge = clampToArena(
          e.x + Math.cos(angle) * 52,
          e.y + Math.sin(angle) * 52,
          e.radius,
          this.clampScratch
        );
        e.x = lunge.x;
        e.y = lunge.y;
        for (const off of [-0.18, 0, 0.18]) {
          shoot(angle + off, spd * 1.08, 5.5);
        }
        break;
      }
      case 'spiral4': {
        const n = 4 + voidExtra;
        for (let i = 0; i < n; i++) {
          shoot((Math.PI * 2 * i) / n + e.phaseTimer * 1.35, spd * 0.96, 6);
        }
        break;
      }
      case 'cross4': {
        const base = e.phaseTimer * 0.7;
        for (let i = 0; i < 4; i++) {
          shoot(base + (Math.PI * 0.5 * i), spd, 6.5);
        }
        break;
      }
      case 'mortar_arc': {
        const target = clampToArena(this.player.x, this.player.y, 64);
        if (this.dangerZones.activeItems.length < 5) {
          this.dangerZones.spawn({
            shape: 'circle',
            x: target.x,
            y: target.y,
            angle: 0,
            length: 0,
            width: 0,
            radius: 58,
            arcAngle: 0,
            warnDuration: 0.72,
            activeDuration: 0.12,
            damage: Math.max(7, Math.round(e.projectileDamage * 1.1)),
            color: '#fb923c'
          });
        }
        shoot(angle - 0.25, spd * 0.9, 6);
        shoot(angle + 0.25, spd * 0.9, 6);
        break;
      }
      case 'blink_shot': {
        const side = this.rng.next() < 0.5 ? 1 : -1;
        const nextPos = clampToArena(
          e.x + Math.cos(angle + Math.PI * 0.5 * side) * 72,
          e.y + Math.sin(angle + Math.PI * 0.5 * side) * 72,
          e.radius,
          this.clampScratch
        );
        e.x = nextPos.x;
        e.y = nextPos.y;
        const newAngle = Math.atan2(this.player.y - e.y, this.player.x - e.x);
        shoot(newAngle - 0.12, spd * 1.1, 6);
        shoot(newAngle + 0.12, spd * 1.1, 6);
        break;
      }
      case 'split_orb': {
        for (const off of [-0.28, 0, 0.28]) {
          shoot(angle + off, spd * 0.92, 7);
        }
        shoot(angle - 0.14, spd * 1.14, 5);
        shoot(angle + 0.14, spd * 1.14, 5);
        break;
      }
      case 'cross_laser': {
        for (let i = 0; i < 4; i++) {
          shoot(angle + (Math.PI * 0.5 * i), spd * 1.12, 6.5);
        }
        if (this.dangerZones.activeItems.length < 4) {
          this.dangerZones.spawn({
            shape: 'line',
            x: e.x,
            y: e.y,
            angle,
            length: 360,
            width: 24,
            radius: 0,
            arcAngle: 0,
            warnDuration: 0.65,
            activeDuration: 0.12,
            damage: Math.max(8, Math.round(e.projectileDamage * 1.1)),
            color: '#f43f5e'
          });
        }
        break;
      }
      case 'spiral_burst': {
        const n = 6 + voidExtra;
        for (let i = 0; i < n; i++) {
          shoot((Math.PI * 2 * i) / n + e.phaseTimer * 1.5, spd * 0.98, 6);
        }
        shoot(angle, spd * 1.18, 6.5);
        break;
      }
      default:
        if (isBossPattern(e.pattern)) {
          fireBossPattern(e, angle, spd, voidExtra, shoot, bossCtx);
        }
        break;
    }
  }

  private updateDangerZones(dt: number): void {
    for (let i = this.dangerZones.activeItems.length - 1; i >= 0; i--) {
      const z = this.dangerZones.activeItems[i];
      if (!z || !z.active) continue;
      z.age += dt;

      if (!z.triggered && z.age >= z.warnDuration) {
        z.triggered = true;
        this.pushAudio({ type: 'danger_detonate' });
        if (this.isPointInDangerZone(this.player.x, this.player.y, this.player.radius, z)) {
          this.damagePlayer(z.damage);
        }
        if (z.shape === 'circle') {
          this.bursts.push({
            x: z.x,
            y: z.y,
            radius: z.radius,
            color: z.color,
            age: 0,
            maxAge: 0.25,
            kind: 'ring'
          });
          this.spawnExplosionParticles(z.x, z.y, 10, z.color);
        } else if (z.shape === 'line') {
          const mx = z.x + Math.cos(z.angle) * (z.length * 0.5);
          const my = z.y + Math.sin(z.angle) * (z.length * 0.5);
          this.spawnExplosionParticles(mx, my, 8, z.color);
        } else if (z.shape === 'cone') {
          const mx = z.x + Math.cos(z.angle) * (z.radius * 0.65);
          const my = z.y + Math.sin(z.angle) * (z.radius * 0.65);
          this.spawnExplosionParticles(mx, my, 10, z.color);
        }
      }

      if (z.age >= z.warnDuration + z.activeDuration) {
        this.dangerZones.release(z);
      }
    }
  }

  private isPointInDangerZone(
    px: number,
    py: number,
    pr: number,
    z: {
      shape: 'line' | 'circle' | 'cone';
      x: number;
      y: number;
      angle: number;
      length: number;
      width: number;
      radius: number;
      arcAngle: number;
    }
  ): boolean {
    if (z.shape === 'circle') {
      return Math.hypot(px - z.x, py - z.y) <= z.radius + pr * 0.6;
    }
    if (z.shape === 'line') {
      const cos = Math.cos(z.angle);
      const sin = Math.sin(z.angle);
      const dx = px - z.x;
      const dy = py - z.y;
      const proj = dx * cos + dy * sin;
      if (proj < -pr || proj > z.length + pr) return false;
      const perp = Math.abs(-dx * sin + dy * cos);
      return perp <= z.width * 0.5 + pr * 0.6;
    }
    // cone
    const dx = px - z.x;
    const dy = py - z.y;
    const dist = Math.hypot(dx, dy);
    if (dist > z.radius + pr * 0.5) return false;
    if (dist <= pr) return true;
    const pointAngle = Math.atan2(dy, dx);
    const diff = Math.abs(
      Math.atan2(Math.sin(pointAngle - z.angle), Math.cos(pointAngle - z.angle))
    );
    return diff <= z.arcAngle;
  }

  private updateProjectiles(dt: number): void {
    for (let pi = this.projectiles.activeItems.length - 1; pi >= 0; pi--) {
      const p = this.projectiles.activeItems[pi];
      if (!p || !p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        if (p.friendly && p.delayDetonateSec) {
          if (p.aoeRadius && p.aoeRadius > 0) {
            this.triggerProjectileAoeDetonation(p);
          }
          if (p.splitCount > 0 || !p.aoeRadius) {
            this.splitProjectile(p, Math.max(3, p.splitCount));
          }
        }
        this.projectiles.release(p);
        continue;
      }

      if (p.orbitRadius && p.orbitAngle !== undefined) {
        p.orbitAngle += dt * 4.8;
        p.x = this.player.x + Math.cos(p.orbitAngle) * p.orbitRadius;
        p.y = this.player.y + Math.sin(p.orbitAngle) * p.orbitRadius;
      } else {
        if (p.friendly && p.homing > 0 && this.enemies.length > 0) {
          const target = this.findNearestEnemy(p.x, p.y);
          if (target) {
            const steerPt = p.flankCurve
              ? computeFlankTargetPoint(target, p.x, p.y)
              : { x: target.x, y: target.y };
            const desired = Math.atan2(steerPt.y - p.y, steerPt.x - p.x);
            const cur = Math.atan2(p.vy, p.vx);
            const speed = Math.hypot(p.vx, p.vy) || 500;
            const diff = Math.atan2(
              Math.sin(desired - cur),
              Math.cos(desired - cur)
            );
            const nextA = cur + Math.max(-p.homing * dt, Math.min(p.homing * dt, diff));
            p.vx = Math.cos(nextA) * speed;
            p.vy = Math.sin(nextA) * speed;
          }
        }
        let moveScale = 1;
        if (!p.friendly) {
          for (const h of this.currentRoom.hazards) {
            if (!h.active) continue;
            if (
              h.type === 'cryo_field' &&
              Math.hypot(p.x - h.x, p.y - h.y) <= h.radius
            ) {
              moveScale = 0.72;
              break;
            } else if (
              h.type === 'chrono_rift' &&
              Math.hypot(p.x - h.x, p.y - h.y) <= h.radius
            ) {
              moveScale = 1.18;
              break;
            }
          }
        }
        p.x += p.vx * dt * moveScale;
        p.y += p.vy * dt * moveScale;
      }

      // Arena walls & bounce
      let bounced = false;
      if (p.x < WALL_PAD + p.radius || p.x > ARENA_W - WALL_PAD - p.radius) {
        if (p.bouncesLeft > 0) {
          p.vx = -p.vx;
          p.x = Math.max(WALL_PAD + p.radius, Math.min(ARENA_W - WALL_PAD - p.radius, p.x));
          p.bouncesLeft -= 1;
          bounced = true;
        } else if (!p.orbitRadius) {
          this.projectiles.release(p);
          continue;
        }
      }
      if (p.y < WALL_PAD + p.radius || p.y > ARENA_H - WALL_PAD - p.radius) {
        if (p.bouncesLeft > 0) {
          p.vy = -p.vy;
          p.y = Math.max(WALL_PAD + p.radius, Math.min(ARENA_H - WALL_PAD - p.radius, p.y));
          p.bouncesLeft -= 1;
          bounced = true;
        } else if (!p.orbitRadius) {
          this.projectiles.release(p);
          continue;
        }
      }
      if (bounced) {
        p.hitIds.clear();
        if (p.friendly) {
          if (this.player.archetype === 'barrage') {
            applyBarrageResonance(
              p,
              this.player.archetype,
              this.getStats().critMul,
              () => this.rng.next()
            );
          }
          this.bus.emit('onProjectileBounce', {
            projectileId: p.id,
            x: p.x,
            y: p.y,
            resonanceCount: p.resonanceCount,
            radius: p.radius
          });
        }
      }

      // Hazard interactions (cover, barrels, portals)
      let consumedByHazard = false;
      for (const h of this.currentRoom.hazards) {
        if (!h.active) continue;
        if (h.type === 'destructible_cover') {
          if (
            Math.abs(p.x - h.x) <= h.w * 0.5 + p.radius &&
            Math.abs(p.y - h.y) <= h.h * 0.5 + p.radius
          ) {
            h.hp -= p.damage;
            if (h.hp <= 0) h.active = false;
            if (!p.isLaser && !p.orbitRadius) {
              this.projectiles.release(p);
              consumedByHazard = true;
              break;
            }
          }
        } else if (h.type === 'explosive_barrel' && p.friendly) {
          if (Math.hypot(p.x - h.x, p.y - h.y) <= h.radius + p.radius) {
            h.hp -= p.damage;
            if (h.hp <= 0) this.detonateBarrel(h);
            if (!p.orbitRadius) {
              this.projectiles.release(p);
              consumedByHazard = true;
              break;
            }
          }
        } else if (h.type === 'refract_portal' && p.friendly && !p.hitIds.has(h.id)) {
          if (Math.hypot(p.x - h.x, p.y - h.y) <= h.radius) {
            const pair = this.currentRoom.hazards.find((o) => o.id === h.pairId);
            if (pair) {
              p.x = pair.x;
              p.y = pair.y;
              p.damage = safeMul(p.damage, 1.35);
              p.hitIds.add(h.id);
              p.hitIds.add(pair.id);
            }
          }
        } else if (h.type === 'gravity_well' && p.friendly) {
          if (Math.hypot(p.x - h.x, p.y - h.y) <= h.radius) {
            const speed = Math.hypot(p.vx, p.vy) || 400;
            const target = this.findNearestEnemy(p.x, p.y);
            const targetAngle = target
              ? Math.atan2(target.y - p.y, target.x - p.x)
              : Math.atan2(h.y - p.y, h.x - p.x) + 0.45;
            const curAngle = Math.atan2(p.vy, p.vx);
            const diff = Math.atan2(
              Math.sin(targetAngle - curAngle),
              Math.cos(targetAngle - curAngle)
            );
            const bend = Math.max(-3.2 * dt, Math.min(3.2 * dt, diff));
            const nextAngle = curAngle + bend;
            p.vx = Math.cos(nextAngle) * speed;
            p.vy = Math.sin(nextAngle) * speed;
            if (!p.hitIds.has(h.id)) {
              p.damage = safeMul(p.damage, 1.18);
              p.hitIds.add(h.id);
            }
          }
        } else if (h.type === 'sanction_pillar' && p.friendly) {
          if (Math.hypot(p.x - h.x, p.y - h.y) <= h.radius + p.radius) {
            h.hp -= p.damage;
            if (h.hp <= 0) this.overloadSanctionPillar(h);
            if (!p.orbitRadius) {
              this.projectiles.release(p);
              consumedByHazard = true;
              break;
            }
          }
        }
      }
      if (consumedByHazard) continue;

      if (p.friendly) {
        for (let ei = this.enemies.length - 1; ei >= 0; ei--) {
          const e = this.enemies[ei];
          if (!e) continue;
          if (p.hitIds.has(e.id)) continue;
          if (Math.hypot(p.x - e.x, p.y - e.y) <= p.radius + e.radius) {
            p.hitIds.add(e.id);
            const speed = Math.hypot(p.vx, p.vy) || 1;
            let finalDmg = p.damage;
            // Boss 1 directional shield: bullet time breaks shield for 1.6x damage!
            if (e.pattern === 'boss_arbiter' && e.shieldAngle !== undefined) {
              if (this.player.bulletTimeActive) {
                finalDmg = safeMul(finalDmg, 1.6);
              } else {
                const hitAngle = Math.atan2(p.y - e.y, p.x - e.x);
                const diff = Math.abs(
                  Math.atan2(
                    Math.sin(hitAngle - e.shieldAngle),
                    Math.cos(hitAngle - e.shieldAngle)
                  )
                );
                if (diff < 0.85) {
                  finalDmg = safeMul(finalDmg, 0.35);
                }
              }
            }

            const hitOriginX = p.x - (p.vx / speed) * 14;
            const hitOriginY = p.y - (p.vy / speed) * 14;
            const rearHit = isRearArcHit(
              hitOriginX,
              hitOriginY,
              e.x,
              e.y,
              e.facingAngle ?? Math.PI
            );

            this.applyDamageToEnemy(
              e,
              finalDmg,
              p.isCrit,
              p.vx / speed,
              p.vy / speed,
              {
                isBackstab: rearHit,
                originX: hitOriginX,
                originY: hitOriginY,
                applyRearVulnerable:
                  p.applyRearVulnerableMul && p.applyRearVulnerableSec
                    ? {
                        mul: p.applyRearVulnerableMul,
                        durationSec: p.applyRearVulnerableSec
                      }
                    : undefined,
                fromOverdraw: Boolean(p.fromOverdraw)
              }
            );

            if (p.aoeRadius && p.aoeRadius > 0 && !p.delayDetonateSec) {
              this.triggerProjectileAoeDetonation(p, e.id);
            }

            // Reflect affix fires back occasionally
            if (e.affixes.includes('reflect') && this.rng.next() < 0.14) {
              const backA = Math.atan2(this.player.y - e.y, this.player.x - e.x);
              this.projectiles.spawn({
                friendly: false,
                x: e.x,
                y: e.y,
                vx: Math.cos(backA) * 260,
                vy: Math.sin(backA) * 260,
                radius: 5,
                damage: e.projectileDamage * 0.75,
                isCrit: false,
                pierceLeft: 0,
                bouncesLeft: 0,
                splitCount: 0,
                homing: 0,
                age: 0,
                maxAge: 2.5,
                spriteId: 'proj_enemy_orb'
              });
            }

            if (p.splitCount > 0) {
              this.splitProjectile(p, p.splitCount);
              p.splitCount = 0;
            }
            if (p.pierceLeft > 0) {
              p.pierceLeft -= 1;
            } else if (!p.orbitRadius) {
              this.projectiles.release(p);
              break;
            }
          }
        }
      } else {
        if (Math.hypot(p.x - this.player.x, p.y - this.player.y) <= p.radius + this.player.radius) {
          this.damagePlayer(p.damage);
          this.projectiles.release(p);
        }
      }
    }
  }

  private splitProjectile(
    p: ReturnType<ProjectilePool['spawn']>,
    count: number
  ): void {
    const baseAngle = Math.atan2(p.vy, p.vx);
    const speed = Math.hypot(p.vx, p.vy) || 560;
    const n = Math.min(5, count);
    const st = this.getStats();
    const targetResonance = computeSplitChildResonance(
      p.resonanceCount,
      this.player.archetype
    );
    for (let i = 0; i < n; i++) {
      const a = baseAngle + ((i - (n - 1) / 2) * 0.55);
      const child = this.projectiles.spawn({
        friendly: true,
        x: p.x,
        y: p.y,
        vx: Math.cos(a) * speed * 0.9,
        vy: Math.sin(a) * speed * 0.9,
        radius: Math.max(4, p.radius - 1),
        damage: safeMul(p.damage, 0.55),
        isCrit: p.isCrit,
        pierceLeft: 0,
        bouncesLeft: Math.max(0, p.bouncesLeft - 1),
        splitCount: 0,
        homing: p.homing,
        age: 0,
        maxAge: 1.1,
        resonanceCount: p.resonanceCount,
        spriteId: 'proj_shard'
      });
      if (this.player.archetype === 'barrage') {
        applyBarrageResonance(
          child,
          this.player.archetype,
          st.critMul,
          () => this.rng.next()
        );
      }
    }
    this.bus.emit('onProjectileSplit', {
      projectileId: p.id,
      x: p.x,
      y: p.y,
      childCount: n,
      resonanceCount: targetResonance
    });
  }

  private applyDamageToEnemy(
    e: EnemyEntity,
    rawDamage: number,
    isCrit: boolean,
    knockX: number,
    knockY: number,
    opts?: {
      isBackstab?: boolean;
      originX?: number;
      originY?: number;
      applyRearVulnerable?: { mul: number; durationSec: number };
      skipAmbushChain?: boolean;
      fromOverdraw?: boolean;
    }
  ): void {
    if (e.invulnSec > 0) return;
    const st = this.getStats();
    const isRear =
      opts?.isBackstab !== undefined
        ? opts.isBackstab
        : opts?.originX !== undefined && opts?.originY !== undefined
          ? isRearArcHit(opts.originX, opts.originY, e.x, e.y, e.facingAngle ?? Math.PI)
          : false;

    const backstabRes = computeBackstabDamage(
      rawDamage,
      isCrit,
      isRear,
      st.critMul,
      st.rearCritGuaranteed ?? false,
      st.rearCritMulAdd ?? 0,
      st.nextRearVolleyMul ?? 1
    );
    let effectiveCrit = backstabRes.isCrit;
    if (backstabRes.triggeredBackstab) {
      const originX = opts?.originX ?? this.player.x;
      const originY = opts?.originY ?? this.player.y;
      const ambushAngle =
        e.x === originX && e.y === originY ? 0 : Math.atan2(e.y - originY, e.x - originX);
      this.tactile.recordBackstabCrit(
        e.x,
        e.y,
        ambushAngle,
        Math.max(36, e.radius + 26)
      );
      if ((st.nextRearVolleyMul ?? 1) > 1) {
        for (let bi = this.player.activeBuffs.length - 1; bi >= 0; bi--) {
          if (this.player.activeBuffs[bi].spec.nextRearVolleyMul) {
            this.player.activeBuffs.splice(bi, 1);
          }
        }
      }
      if (opts?.applyRearVulnerable) {
        e.vulnerableSec = Math.max(
          e.vulnerableSec,
          opts.applyRearVulnerable.durationSec
        );
        e.vulnerableMul = Math.max(
          e.vulnerableMul,
          opts.applyRearVulnerable.mul
        );
      }
    }

    const vulnMul = e.vulnerableSec > 0 ? e.vulnerableMul : 1;
    const dmg = Math.max(1, safeNum(safeMul(backstabRes.damage, vulnMul), 1));
    this.stats.maxSingleHit = Math.max(this.stats.maxSingleHit, dmg);

    let remaining = dmg;
    if (e.shield > 0) {
      const absorbed = Math.min(e.shield, remaining);
      e.shield -= absorbed;
      remaining -= absorbed;
    }
    e.hp -= remaining;
    e.hitFlashSec = 0.06;

    // Synchronize HP across shared-HP linked entities (e.g. dual-core Twin Paradox)
    if (e.sharedHpGroupId) {
      for (const other of this.enemies) {
        if (other !== e && other.sharedHpGroupId === e.sharedHpGroupId) {
          other.hp = e.hp;
          other.hitFlashSec = 0.06;
        }
      }
    }

    // Knockback
    const kb = e.role === 'boss' ? 2.5 : 11;
    const pushed = clampToArena(
      e.x + knockX * kb,
      e.y + knockY * kb,
      e.radius,
      this.clampScratch
    );
    e.x = pushed.x;
    e.y = pushed.y;

    // Lifesteal
    if (st.lifesteal > 0) {
      this.player.hp = Math.min(
        this.player.maxHp,
        this.player.hp + Math.min(8, dmg * st.lifesteal)
      );
    }

    const tier = getDamageTier(dmg, effectiveCrit);
    this.damageNumbers.spawn(
      e.x + this.rng.range(-12, 12),
      e.y - e.radius,
      dmg,
      formatBigNumber(dmg),
      tier
    );

    if (backstabRes.triggeredBackstab) {
      this.pushAudio({
        type: 'backstab_crit',
        intensity: tier === 'overlimit' ? 1.45 : 1.05
      });
      if (effectiveCrit || tier === 'overlimit') {
        this.triggerHitstop(tier === 'overlimit' ? 0.042 : 0.025);
        this.addShake(tier === 'overlimit' ? 6.5 : 3.2);
      }
    } else if (effectiveCrit || tier === 'overlimit') {
      this.pushAudio({ type: 'crit' });
      this.triggerHitstop(tier === 'overlimit' ? 0.042 : 0.025);
      this.addShake(tier === 'overlimit' ? 6.5 : 3.2);
    } else {
      this.pushAudio({ type: 'hit' });
    }

    this.bus.emit('onProjectileHit', {
      enemyId: e.id,
      damage: dmg,
      isCrit: effectiveCrit,
      friendly: true,
      x: e.x,
      y: e.y,
      fromOverdraw: Boolean(opts?.fromOverdraw)
    });

    // Rear Ambush Mark chain trigger on backstab hits
    if (
      backstabRes.triggeredBackstab &&
      !opts?.skipAmbushChain &&
      e.ambushMarkSec &&
      e.ambushMarkSec > 0 &&
      e.ambushMarkBonus &&
      e.ambushMarkBonus > 0
    ) {
      const chainDmg = Math.max(1, safeNum(safeMul(dmg, e.ambushMarkBonus), 1));
      const nearby = this.enemies
        .filter((o) => o !== e && o.hp > 0 && Math.hypot(o.x - e.x, o.y - e.y) <= 240)
        .slice(0, 2);
      for (const o of nearby) {
        this.applyDamageToEnemy(o, chainDmg, true, 0, 0, {
          isBackstab: false,
          skipAmbushChain: true
        });
      }
      this.bursts.push({
        x: e.x,
        y: e.y,
        radius: 64,
        color: '#f43f5e',
        age: 0,
        maxAge: 0.22,
        kind: 'ring'
      });
    }

    if (e.hp <= 0) {
      const idx = this.enemies.indexOf(e);
      if (idx >= 0) this.enemies.splice(idx, 1);
      // Remove any linked shared-HP siblings cleanly so the room never deadlocks
      if (e.sharedHpGroupId) {
        for (let si = this.enemies.length - 1; si >= 0; si--) {
          if (this.enemies[si].sharedHpGroupId === e.sharedHpGroupId) {
            const sib = this.enemies[si];
            this.spawnExplosionParticles(sib.x, sib.y, 14, '#c084fc');
            this.enemies.splice(si, 1);
          }
        }
      }
      this.stats.kills += 1;
      this.player.gold += Math.max(1, Math.round(e.goldValue * 0.62));
      this.pushAudio({ type: 'kill', combo: this.player.comboCount });
      if (e.role === 'elite' || e.role === 'boss') {
        this.triggerHitstop(0.06);
        this.addShake(11);
      }

      // Affix death effects
      if (e.affixes.includes('death_nova')) {
        for (let k = 0; k < 8; k++) {
          const a = (Math.PI * 2 * k) / 8;
          this.projectiles.spawn({
            friendly: false,
            x: e.x,
            y: e.y,
            vx: Math.cos(a) * 240,
            vy: Math.sin(a) * 240,
            radius: 6,
            damage: e.projectileDamage,
            isCrit: false,
            pierceLeft: 0,
            bouncesLeft: 0,
            splitCount: 0,
            homing: 0,
            age: 0,
            maxAge: 2.5,
            spriteId: 'proj_enemy_orb'
          });
        }
      }
      if (e.affixes.includes('split') && e.splitGeneration === 0 && e.role !== 'boss') {
        for (let k = 0; k < 2; k++) {
          this.enemies.push(
            spawnEnemyEntity(
              e.defId,
              e.x + (k === 0 ? -18 : 18),
              e.y,
              this.currentHpScale,
              this.currentDamageScale,
              this.currentSpeedScale,
              [],
              this.rng,
              1
            )
          );
        }
      }

      this.bus.emit('onKill', {
        enemyId: e.id,
        defId: e.defId,
        isBoss: e.role === 'boss',
        x: e.x,
        y: e.y
      });
    }
  }

  public damagePlayer(rawAmount: number, ignoreInvuln = false): void {
    if (!ignoreInvuln && this.player.invulnTimer > 0) return;
    let dmg = Math.max(1, Math.round(safeNum(rawAmount, 1)));
    const prevShield = this.player.shield;
    if (this.player.shield > 0) {
      const absorbed = Math.min(this.player.shield, dmg);
      this.player.shield -= absorbed;
      dmg -= absorbed;
    }
    if (dmg > 0) {
      this.player.hp = Math.max(0, this.player.hp - dmg);
      this.player.hitFlashSec = 0.16;
      this.addShake(8);
      this.pushAudio({ type: 'hurt' });
    }
    if (!ignoreInvuln) {
      this.player.invulnTimer = 0.22;
    }
    if (this.player.hp <= 0) {
      this.phase = 'gameover';
      return;
    }
    if (prevShield > 0 && this.player.shield <= 0 && !this.resolvingShieldBreakAuto) {
      const autoCards = findShieldBreakAutoCards(this.deck);
      if (autoCards.length > 0) {
        this.resolvingShieldBreakAuto = true;
        try {
          for (const c of autoCards) {
            if (this.deck.hand.includes(c)) {
              this.executeCard(c, false, true);
            }
          }
        } finally {
          this.resolvingShieldBreakAuto = false;
        }
      }
    }
  }

  private onCurrentRoomCleared(): void {
    this.currentRoom.cleared = true;
    this.dangerZones.reset();
    this.stats.roomsCleared += 1;
    this.pushAudio({ type: 'room_clear' });
    this.bus.emit('onRoomClear', {
      roomId: this.currentRoom.id,
      roomType: this.currentRoom.type,
      chapterIndex: this.chapterIndex,
      endlessFloor: this.endlessFloor
    });

    if (this.mode === 'endless') {
      this.openRewardChoice(this.endlessFloor % 2 === 0 ? 'overlimit' : 'card');
      return;
    }

    if (this.currentRoom.type === 'boss') {
      this.stats.chaptersCleared = Math.max(
        this.stats.chaptersCleared,
        this.chapterIndex
      );
      if (this.chapterIndex >= CHAPTERS.length) {
        this.phase = 'victory';
        return;
      }
      this.openRewardChoice('relic');
    } else if (this.currentRoom.type === 'gauntlet') {
      this.player.gold += 18;
      this.openRewardChoice('gauntlet');
    } else if (
      this.currentRoom.type === 'combat' ||
      this.currentRoom.type === 'hazard' ||
      this.currentRoom.type === 'elite'
    ) {
      const grantRelic =
        this.currentRoom.type === 'elite' ||
        (this.currentRoom.type === 'hazard' && Boolean(this.currentRoom.hazardAltarTrial));
      this.openRewardChoice(grantRelic ? 'relic' : 'card');
    }
  }

  public openForgeAltarChoice(): void {
    this.activeRewardSource = 'forge_altar';
    this.rewards = buildForgeAltarOptions(this.chapterIndex);
    this.phase = 'reward';
  }

  public openLawSwitchChoice(): void {
    this.activeRewardSource = 'law_switch';
    this.rewards = buildLawSwitchOptions(this.chapterIndex);
    this.phase = 'reward';
  }

  public openHazardAltarChoice(): void {
    this.activeRewardSource = 'hazard_altar';
    this.rewards = buildHazardAltarOptions(this.chapterIndex);
    this.phase = 'reward';
  }

  public openSynthesisBenchChoice(): void {
    this.activeRewardSource = 'synthesis_bench';
    this.rewards = buildSynthesisBenchOptions(this.chapterIndex);
    this.phase = 'reward';
  }

  public openVaultChoice(): void {
    this.activeRewardSource = 'vault';
    this.rewards = buildVaultOptions(this.chapterIndex);
    this.phase = 'reward';
  }

  private pickWeightedRelics(
    candidates: readonly RelicDef[],
    count: number,
    dominantSub: SubArchetypeId | null,
    preferUnownedSub = true
  ): RelicDef[] {
    if (candidates.length === 0 || count <= 0) return [];
    const isArchetypeMatch = (r: RelicDef): boolean =>
      r.archetype === this.player.archetype ||
      (r.hybridArchetypes?.includes(this.player.archetype) ?? false);
    const relicSynergyShare = 0.63;

    if (dominantSub) {
      const allSubCandidates = candidates.filter((r) => r.subArchetype === dominantSub);
      if (allSubCandidates.length > 0) {
        const ownedIds = new Set(this.player.relics.map((r) => r.id));
        const subPool = preferUnownedSub
          ? allSubCandidates.filter((r) => !ownedIds.has(r.id))
          : allSubCandidates;
        if (subPool.length > 0) {
          const [first] = sampleSynergyWeighted(
            subPool,
            isArchetypeMatch,
            1,
            () => this.rng.next(),
            relicSynergyShare
          );
          if (count === 1 || !first) return first ? [first] : [];
          const remaining = candidates.filter((r) => r.id !== first.id);
          const picked = [
            first,
            ...sampleSynergyWeighted(
              remaining,
              isArchetypeMatch,
              count - 1,
              () => this.rng.next(),
              relicSynergyShare
            )
          ];
          this.rng.shuffle(picked);
          return picked;
        }
      }
    }

    return sampleSynergyWeighted(
      candidates,
      isArchetypeMatch,
      count,
      () => this.rng.next(),
      relicSynergyShare
    );
  }

  public openRewardChoice(kind: 'card' | 'relic' | 'overlimit' | 'gauntlet'): void {
    this.activeRewardSource = 'room_clear';
    const options: RewardOption[] = [];
    const dominantSub = getDominantSubArchetype(this.deck, this.player.relics);
    if (kind === 'card') {
      const candidates = CARDS.filter(
        (c) =>
          (c.lifecycle === 'STANDARD' || c.lifecycle === 'SPECIAL') &&
          !c.tags.includes('forged') &&
          (c.archetype === this.player.archetype || c.archetype === 'universal')
      );
      const isOwnArchetype = (c: CardDef): boolean => c.archetype === this.player.archetype;
      const affinityCandidates = dominantSub
        ? candidates.filter((c) => c.subArchetype === dominantSub)
        : [];
      let picked: CardDef[];
      if (affinityCandidates.length > 0) {
        const [first] = sampleSynergyWeighted(
          affinityCandidates,
          isOwnArchetype,
          1,
          () => this.rng.next()
        );
        const remaining = candidates.filter((c) => c.id !== first.id);
        const remainingShare = isOwnArchetype(first)
          ? Math.max(0, (SYNERGY_DRAFT_TARGET_SHARE * 3 - 1) / 2)
          : SYNERGY_DRAFT_TARGET_SHARE;
        picked = [
          first,
          ...sampleSynergyWeighted(
            remaining,
            isOwnArchetype,
            2,
            () => this.rng.next(),
            remainingShare
          )
        ];
      } else {
        picked = sampleSynergyWeighted(candidates, isOwnArchetype, 3, () => this.rng.next());
      }
      for (const c of picked) {
        const payoffTags = getCardLifecyclePayoffTags(c);
        let lifeTag: string;
        if (c.lifecycle === 'SPECIAL') {
          const ruleLabel = c.specialRule ? SPECIAL_RULE_LABELS[c.specialRule] : '特殊规则';
          const extraPayoffs = payoffTags.filter((tag) => tag !== ruleLabel);
          lifeTag =
            extraPayoffs.length > 0
              ? `特殊 · ${ruleLabel} · ${extraPayoffs.join(' · ')}`
              : `特殊 · ${ruleLabel}`;
        } else {
          lifeTag =
            payoffTags.length > 0
              ? `普通 · ${c.maxUses ?? 6}次耐久 · ${payoffTags.join(' · ')}`
              : `普通 · ${c.maxUses ?? 6}次耐久`;
        }
        options.push({
          id: `rw_${c.id}`,
          kind: 'card',
          title: c.name,
          subtitle: `${lifeTag} · ${CARD_CATEGORY_LABELS[c.category]} · ${c.cost}费`,
          description: c.description,
          rarity: c.rarity,
          refId: c.id
        });
      }
    } else if (kind === 'relic') {
      const candidates = RELICS.filter(
        (r) =>
          !r.overlimit &&
          (r.archetype === this.player.archetype ||
            r.archetype === 'universal' ||
            (r.hybridArchetypes?.includes(this.player.archetype) ?? false))
      );
      const picked = this.pickAffinityRelics(candidates, 3);
      for (const r of picked) {
        options.push({
          id: `rw_${r.id}`,
          kind: 'relic',
          title: r.name,
          subtitle:
            r.hybridArchetypes && r.hybridArchetypes.length >= 2
              ? `跨流派杂交遗物 · ${r.hybridArchetypes.map((a) => ARCHETYPE_LABELS[a]).join(' × ')}`
              : r.triggers && r.triggers.length > 0
                ? '跨流派杂交遗物'
                : '核心遗物',
          description: r.description,
          rarity: 'epic',
          refId: r.id
        });
      }
    } else if (kind === 'gauntlet') {
      const relicCandidates = RELICS.filter(
        (r) =>
          !r.overlimit &&
          (r.archetype === this.player.archetype ||
            r.archetype === 'universal' ||
            (r.hybridArchetypes?.includes(this.player.archetype) ?? false))
      );
      const picked = this.pickAffinityRelics(relicCandidates, 2);
      for (const r of picked) {
        options.push({
          id: `rw_gauntlet_${r.id}`,
          kind: 'relic',
          title: r.name,
          subtitle: r.triggers && r.triggers.length > 0 ? '车轮战高阶 · 杂交遗物' : '车轮战高阶 · 核心遗物',
          description: r.description,
          rarity: 'law',
          refId: r.id
        });
      }
      options.push({
        id: 'rw_gauntlet_upgrade',
        kind: 'upgrade',
        title: '车轮战超限锻造',
        subtitle: '全牌库随机 2 张牌叠加超限层数',
        description: '永久提升 2 张卡牌的超限倍率与额外投射物/召唤加成。',
        rarity: 'law',
        refId: 'overlimit_upgrade'
      });
    } else {
      const candidates = RELICS.filter((r) => r.overlimit);
      const picked = this.pickWeightedRelics(candidates, 2, dominantSub, false);
      for (const r of picked) {
        options.push({
          id: `rw_${r.id}`,
          kind: 'overlimit',
          title: r.name,
          subtitle:
            r.hybridArchetypes && r.hybridArchetypes.length >= 2
              ? `爬塔超限杂交法则 · ${r.hybridArchetypes.map((a) => ARCHETYPE_LABELS[a]).join(' × ')}`
              : '爬塔超限法则（无限叠加）',
          description: r.description,
          rarity: 'law',
          refId: r.id
        });
      }
      options.push({
        id: 'rw_overlimit_upgrade',
        kind: 'upgrade',
        title: '牌组超限强化',
        subtitle: '全牌库随机 2 张牌叠加超限层数',
        description: '提升 2 张牌的基础倍率、投射物数量与召唤上限。',
        rarity: 'law',
        refId: 'overlimit_upgrade'
      });
    }

    this.rewards = options;
    this.phase = 'reward';
  }

  public pickReward(index: number): boolean {
    if (this.phase !== 'reward') return false;
    const choice = this.rewards[index];
    if (!choice) return false;

    if (choice.kind === 'card') {
      addCardToDeck(this.deck, choice.refId);
    } else if (choice.kind === 'relic' || choice.kind === 'overlimit') {
      this.grantRelic(choice.refId);
    } else if (choice.kind === 'upgrade') {
      upgradeRandomCards(this.deck, 2, this.rng, true);
    } else if (choice.kind === 'forge_upgrade') {
      if (choice.refId === 'forge_ch2_upgrade') {
        this.player.hp = Math.max(1, this.player.hp - 12);
        upgradeRandomCards(this.deck, 2, this.rng, false);
        this.showBanner('工坊熔炉 · 炽铁双锻：-12 HP，2 张卡牌永久强化！', 2.0);
      } else if (choice.refId === 'forge_ch3_upgrade') {
        this.player.hp = Math.max(1, this.player.hp - 10);
        upgradeRandomCards(this.deck, 1, this.rng, true);
        this.showBanner('镜殿星砧 · 折光超限：-10 HP，1 张卡牌叠加超限层数！', 2.0);
      } else if (choice.refId === 'forge_ch4_upgrade') {
        this.player.hp = Math.max(1, this.player.hp - 12);
        upgradeRandomCards(this.deck, 2, this.rng, true);
        this.showBanner('终焉圣锻 · 敕令双超限：-12 HP，2 张卡牌叠加超限层数！', 2.0);
      } else {
        this.player.hp = Math.max(1, this.player.hp - 10);
        upgradeRandomCards(this.deck, 1, this.rng, false);
        this.player.shield = Math.min(this.player.maxHp * 1.5, this.player.shield + 18);
        this.showBanner('霓虹锻台 · 血淬强化：-10 HP，1 张卡牌强化并获 +18 护盾！', 2.0);
      }
    } else if (choice.kind === 'forge_transform') {
      this.player.hp = Math.max(1, this.player.hp - 8);
      if (choice.refId === 'forge_ch2_transform') {
        this.transformOneCardAtForge({ bonusUpgrade: true });
      } else if (choice.refId === 'forge_ch3_transform') {
        this.transformOneCardAtForge();
        this.player.maxEnergy = Math.min(12, Number((this.player.maxEnergy + 0.5).toFixed(2)));
        this.player.energy = this.player.maxEnergy;
        this.showBanner('镜殿星砧 · 镜像嬗变：能量上限 +0.5 并回满能量！', 2.0);
      } else if (choice.refId === 'forge_ch4_transform') {
        this.transformOneCardAtForge({ minRarity: 'epic' });
        this.player.verdictStacks = Math.min(20, this.player.verdictStacks + 4);
        this.showBanner('终焉圣锻 · 公理重塑：升格史诗/法则牌并获 +4 裁决点数！', 2.0);
      } else {
        this.transformOneCardAtForge();
        this.player.bulletTime = Math.min(this.player.maxBulletTime, this.player.bulletTime + 15);
      }
    } else if (choice.kind === 'forge_recharge') {
      if (choice.refId === 'forge_ch2_recharge') {
        rechargeStandardCardUses(this.deck, 5);
        this.player.baseDamage = safeAdd(this.player.baseDamage, 1);
        this.player.gold += 18;
        this.showBanner('工坊熔炉 · 润滑检修：全牌库耐久 +5，基础攻击 +1，+18 金币！', 2.0);
      } else if (choice.refId === 'forge_ch3_recharge') {
        rechargeStandardCardUses(this.deck, 3);
        this.player.baseDamage = safeAdd(this.player.baseDamage, 2);
        this.player.maxHp += 10;
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 10);
        this.showBanner('镜殿星砧 · 虚空回充：耐久 +3，攻击 +2，生命上限 +10！', 2.0);
      } else if (choice.refId === 'forge_ch4_recharge') {
        rechargeStandardCardUses(this.deck, 6);
        this.player.baseDamage = safeAdd(this.player.baseDamage, 3);
        this.player.shield = Math.min(this.player.maxHp * 1.5, this.player.shield + 25);
        this.showBanner('终焉圣锻 · 圣律回溯：耐久 +6，攻击 +3，+25 护盾！', 2.0);
      } else {
        rechargeStandardCardUses(this.deck, 3);
        this.player.baseDamage = safeAdd(this.player.baseDamage, 1);
        this.player.moveSpeed = Math.min(460, this.player.moveSpeed + 10);
        this.showBanner('霓虹锻台 · 脉冲充能：耐久 +3，基础攻击 +1，移速 +10！', 2.0);
      }
    } else if (choice.kind === 'law_switch') {
      const law = findBattlefieldLawById(choice.refId);
      this.activeBattlefieldLaw = law;
      this.currentRoom.lawLabel = law.name;
      this.showBanner(`战场律令已切换：${law.name}`, 2.2);
    } else if (choice.kind === 'altar_blood_forge') {
      if (choice.refId === 'altar_ch2_blood_forge') {
        this.player.hp = Math.max(15, this.player.hp - 15);
        this.player.gold += 55;
        upgradeRandomCards(this.deck, 2, this.rng, false);
        rechargeStandardCardUses(this.deck, 3);
        this.showBanner('工坊献祭坛 · 熔渣血铸：-15 HP，+55 金币，2 张牌强化并全库耐久 +3！', 2.1);
      } else if (choice.refId === 'altar_ch3_blood_forge') {
        this.player.hp = Math.max(15, this.player.hp - 15);
        this.player.gold += 40;
        upgradeRandomCards(this.deck, 2, this.rng, true);
        this.player.bulletTime = Math.min(this.player.maxBulletTime, this.player.bulletTime + 20);
        this.showBanner('镜殿献祭坛 · 虚空血铸：-15 HP，+40 金币，2 张牌超限，+20 子弹时间！', 2.1);
      } else if (choice.refId === 'altar_ch4_blood_forge') {
        this.player.hp = Math.max(15, this.player.hp - 18);
        this.player.gold += 60;
        upgradeRandomCards(this.deck, 3, this.rng, false);
        this.player.baseDamage = safeAdd(this.player.baseDamage, 2);
        this.showBanner('法庭献祭坛 · 圣血锻造：-18 HP，+60 金币，3 张牌强化，基础攻击 +2！', 2.1);
      } else {
        this.player.hp = Math.max(15, this.player.hp - 15);
        this.player.gold += 35;
        upgradeRandomCards(this.deck, 2, this.rng, false);
        this.player.shield = Math.min(this.player.maxHp * 1.5, this.player.shield + 20);
        this.showBanner('回廊献祭坛 · 霓虹血铸：-15 HP，+35 金币，2 张牌强化，+20 护盾！', 2.1);
      }
    } else if (choice.kind === 'altar_law_pact') {
      this.player.hp = Math.max(15, this.player.hp - 10);
      const pact = findAltarLawPactById(choice.refId);
      this.activeLawMod = pact;
      this.currentRoom.lawLabel = pact.name;
      if (pact.id === 'altar_foundry_slag_pact') {
        this.player.gold += 20;
      } else if (pact.id === 'altar_void_prism_pact') {
        this.player.bulletTime = Math.min(this.player.maxBulletTime, this.player.bulletTime + 25);
      } else if (pact.id === 'altar_final_verdict_pact') {
        this.player.verdictStacks = Math.min(20, this.player.verdictStacks + 3);
        this.player.shield = Math.min(this.player.maxHp * 1.5, this.player.shield + 15);
      } else {
        this.player.shield = Math.min(this.player.maxHp * 1.5, this.player.shield + 10);
      }
      this.showBanner(`献祭祭坛 · 律法改写：${pact.name}`, 2.2);
    } else if (choice.kind === 'altar_elite_trial') {
      if (choice.refId === 'altar_ch2_elite_trial') {
        this.player.gold += 60;
        upgradeRandomCards(this.deck, 1, this.rng, false);
      } else if (choice.refId === 'altar_ch3_elite_trial') {
        this.player.gold += 50;
        this.player.energy = this.player.maxEnergy;
        this.player.bulletTime = Math.min(this.player.maxBulletTime, this.player.bulletTime + 30);
      } else if (choice.refId === 'altar_ch4_elite_trial') {
        this.player.gold += 75;
        this.player.baseDamage = safeAdd(this.player.baseDamage, 2);
        this.player.verdictStacks = Math.min(20, this.player.verdictStacks + 3);
      } else {
        this.player.gold += 45;
        this.player.shield = Math.min(this.player.maxHp * 1.5, this.player.shield + 20);
      }
      this.currentRoom.hazardAltarTrial = true;
      this.currentRoom.cleared = false;
      this.spawnEnemyWave([pickChapterElite(this.chapter, this.rng)]);
      this.pushAudio({ type: 'boss_warn', phase: 1 });
      this.showBanner('献祭祭坛 · 精英试炼启动：击破精英赢取高阶遗物！', 2.2);
    } else if (choice.kind === 'bench_fuse') {
      this.resolveSynthesisBenchFuse();
    } else if (choice.kind === 'bench_catalyst') {
      const cost = choice.costGold ?? 18;
      if (this.player.gold >= cost) {
        this.player.gold -= cost;
      }
      const catalysts = CARDS.filter(
        (c) =>
          !c.tags.includes('forged') &&
          (c.lifecycle === 'STANDARD' || c.lifecycle === 'SPECIAL') &&
          (c.tags.includes('catalyst') || c.tags.includes('material'))
      );
      if (catalysts.length > 0) {
        const picked = this.rng.pick(catalysts);
        addCardToDeck(this.deck, picked.id);
        this.player.shield = Math.min(this.player.maxHp * 1.5, this.player.shield + 15);
        this.showBanner(`合成工作台：获得【${picked.name}】与 +15 护盾！`, 2.0);
      }
    } else if (choice.kind === 'bench_empower') {
      const allDeck = [...this.deck.hand, ...this.deck.drawPile, ...this.deck.discardPile];
      const synthCards = allDeck.filter((c) => {
        const def = getCardDef(c.defId);
        return def.tags.includes('forged') || def.tags.includes('synthesis');
      });
      if (synthCards.length > 0) {
        for (const c of synthCards.slice(0, 2)) {
          c.upgradeLevel += 1;
          if (c.maxUses !== null) {
            c.maxUses += 2;
            c.remainingUses = (c.remainingUses ?? 0) + 2;
          }
        }
      } else {
        upgradeRandomCards(this.deck, 1, this.rng, false);
      }
      rechargeStandardCardUses(this.deck, 3);
      this.showBanner('合成工作台 · 锻造共鸣：合成体系强化并全牌库耐久 +3！', 2.0);
    } else if (choice.kind === 'vault_relic_wager') {
      const cost = choice.costGold ?? 25;
      if (this.player.gold >= cost) {
        this.player.gold -= cost;
      } else {
        this.player.hp = Math.max(15, this.player.hp - 14);
      }
      const owned = new Set(this.player.relics.map((r) => r.id));
      const pool = RELICS.filter((r) => !r.overlimit && !owned.has(r.id));
      const picked = this.pickAffinityRelics(pool.length > 0 ? pool : RELICS.filter((r) => !r.overlimit), 1);
      if (picked[0]) {
        this.grantRelic(picked[0].id);
        this.showBanner(`秘藏保险库 · 遗物豪赌：获得【${picked[0].name}】！`, 2.2);
      }
    } else if (choice.kind === 'vault_forged_wager') {
      this.player.hp = Math.max(15, this.player.hp - 12);
      upgradeRandomCards(this.deck, 2, this.rng, true);
      this.player.shield = Math.min(this.player.maxHp * 1.5, this.player.shield + 30);
      this.showBanner('秘藏保险库 · 超限密匣：-12 HP，2 张牌超限强化并获 +30 护盾！', 2.1);
    } else if (choice.kind === 'vault_safe_cache') {
      this.player.gold += 25;
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 20);
      this.showBanner('秘藏保险库 · 应急补给：+25 金币，回复 20 HP！', 2.0);
    }

    const rewardSource = this.activeRewardSource;
    this.activeRewardSource = 'room_clear';
    this.rewards = [];
    this.phase = 'playing';

    if (this.mode === 'endless') {
      if (rewardSource !== 'hazard_altar') {
        if (rewardSource === 'room_clear') {
          this.player.hp = Math.min(
            this.player.maxHp,
            this.player.hp + Math.round(this.player.maxHp * 0.25)
          );
        }
        this.loadEndlessFloor(this.endlessFloor + 1);
      }
    } else if (this.currentRoom.type === 'boss' && this.chapterIndex < CHAPTERS.length) {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 20);
      this.loadChapter(this.chapterIndex + 1);
    }

    return true;
  }

  public skipReward(): void {
    if (this.phase !== 'reward') return;
    const rewardSource = this.activeRewardSource;
    this.activeRewardSource = 'room_clear';
    this.player.gold += 15;
    this.rewards = [];
    this.phase = 'playing';
    if (this.mode === 'endless') {
      if (rewardSource !== 'hazard_altar') {
        this.loadEndlessFloor(this.endlessFloor + 1);
      }
    } else if (this.currentRoom.type === 'boss' && this.chapterIndex < CHAPTERS.length) {
      this.loadChapter(this.chapterIndex + 1);
    }
  }

  private resolveSynthesisBenchFuse(): void {
    const allPiles: Array<{ pile: CardInstance[]; card: CardInstance }> = [
      ...this.deck.hand.map((card) => ({ pile: this.deck.hand, card })),
      ...this.deck.drawPile.map((card) => ({ pile: this.deck.drawPile, card })),
      ...this.deck.discardPile.map((card) => ({ pile: this.deck.discardPile, card }))
    ];
    for (let i = 0; i < allPiles.length; i++) {
      for (let j = i + 1; j < allPiles.length; j++) {
        const match = resolveSynthesisMatch(allPiles[i].card, allPiles[j].card);
        if (match) {
          const forged = createForgedCardInstance(allPiles[i].card, allPiles[j].card, match);
          const idxA = allPiles[i].pile.indexOf(allPiles[i].card);
          if (idxA >= 0) allPiles[i].pile.splice(idxA, 1);
          const idxB = allPiles[j].pile.indexOf(allPiles[j].card);
          if (idxB >= 0) allPiles[j].pile.splice(idxB, 1);
          this.deck.drawPile.push(forged);
          this.stats.cardsSynthesized += 1;
          const forgedDef = getCardDef(forged.defId);
          this.showBanner(`合成工作台 · 定向锻造成功：【${forgedDef.name}】入库！`, 2.2);
          return;
        }
      }
    }
    // Deterministic fallback: synthesize a persistent forged card matched to the dominant sub-archetype or universal pool
    const dominantSub = getDominantSubArchetype(this.deck, this.player.relics);
    const forgedPool = CARDS.filter((c) => c.tags.includes('forged'));
    const preferred = dominantSub
      ? forgedPool.filter((c) => c.subArchetype === dominantSub)
      : [];
    const fallbackDef =
      preferred[0] ??
      forgedPool.find((c) => c.lifecycle === 'STANDARD') ??
      forgedPool[0];
    if (fallbackDef) {
      addCardToDeck(this.deck, fallbackDef.id);
      this.stats.cardsSynthesized += 1;
      this.showBanner(`合成工作台 · 原料铸造：【${fallbackDef.name}】入库！`, 2.2);
    }
  }

  private transformOneCardAtForge(options?: {
    minRarity?: 'epic';
    bonusUpgrade?: boolean;
  }): void {
    const highTierPool = CARDS.filter(
      (c) =>
        (c.lifecycle === 'STANDARD' || c.lifecycle === 'SPECIAL') &&
        !c.tags.includes('forged') &&
        (options?.minRarity === 'epic'
          ? c.rarity === 'epic' || c.rarity === 'law'
          : c.rarity === 'rare' || c.rarity === 'epic' || c.rarity === 'law') &&
        (c.archetype === this.player.archetype || c.archetype === 'universal')
    );
    if (highTierPool.length === 0) return;
    const replacementDef = this.rng.pick(highTierPool);
    const mutablePool = [...this.deck.hand, ...this.deck.drawPile, ...this.deck.discardPile].filter(
      (c) => getCardDef(c.defId).lifecycle === 'STANDARD'
    );
    if (mutablePool.length > 0) {
      const target = this.rng.pick(mutablePool);
      target.defId = replacementDef.id;
      if (replacementDef.lifecycle === 'STANDARD') {
        target.maxUses = replacementDef.maxUses ?? 6;
        target.remainingUses = target.maxUses;
      } else {
        target.maxUses = replacementDef.maxUses ?? null;
        target.remainingUses = replacementDef.maxUses ?? null;
      }
      target.playsUntilExpire = null;
      target.killCharge = 0;
      if (options?.bonusUpgrade) {
        target.upgradeLevel += 1;
        if (target.maxUses !== null) {
          target.maxUses += 2;
          target.remainingUses = (target.remainingUses ?? 0) + 2;
        }
      }
    } else {
      const added = addCardToDeck(this.deck, replacementDef.id);
      if (options?.bonusUpgrade) {
        added.upgradeLevel += 1;
      }
    }
    this.showBanner(`锻造祭坛：-8 HP，重铸为【${replacementDef.name}】！`, 2.0);
  }

  public grantRelic(relicId: string): void {
    const def = getRelicDef(relicId);
    const existing = this.player.relics.find((r) => r.id === relicId);
    if (existing) {
      existing.stacks += 1;
    } else {
      this.player.relics.push({ id: relicId, stacks: 1 });
    }
    if (def.stats.maxHpAdd) {
      this.player.maxHp += def.stats.maxHpAdd;
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + def.stats.maxHpAdd);
    }
  }

  private pickAffinityRelics(candidates: readonly RelicDef[], count: number): RelicDef[] {
    const isRelicSynergy = (r: RelicDef): boolean =>
      r.archetype === this.player.archetype ||
      (r.hybridArchetypes?.includes(this.player.archetype) ?? false);
    const dominantSub = getDominantSubArchetype(this.deck, this.player.relics);
    const ownedRelicIds = new Set(this.player.relics.map((r) => r.id));
    const affinityCandidates =
      dominantSub && count > 0
        ? RELICS.filter(
            (r) => !r.overlimit && !ownedRelicIds.has(r.id) && r.subArchetype === dominantSub
          )
        : [];
    if (affinityCandidates.length > 0) {
      const [first] = sampleSynergyWeighted(
        affinityCandidates,
        isRelicSynergy,
        1,
        () => this.rng.next()
      );
      const remaining = candidates.filter((r) => r.id !== first.id);
      const remainingCount = Math.max(0, count - 1);
      const remainingShare =
        remainingCount > 0 && isRelicSynergy(first)
          ? Math.max(0, (SYNERGY_DRAFT_TARGET_SHARE * count - 1) / remainingCount)
          : SYNERGY_DRAFT_TARGET_SHARE;
      return [
        first,
        ...sampleSynergyWeighted(
          remaining,
          isRelicSynergy,
          remainingCount,
          () => this.rng.next(),
          remainingShare
        )
      ];
    }
    return sampleSynergyWeighted(candidates, isRelicSynergy, count, () => this.rng.next());
  }

  private prepareShopInventory(): void {
    const ch = Math.max(1, this.chapterIndex);
    const isEndless = this.mode === 'endless';
    const endlessFloor = Math.max(1, this.endlessFloor);
    // Bounded safeMul price scaling for Endless Mode so floor 200+ remains strictly finite
    const endlessPriceScale = Math.min(
      25,
      safeMul(
        1 + Math.min(endlessFloor - 1, 120) * 0.12,
        1 + Math.floor(Math.min(endlessFloor, 200) / 15) * 0.08
      )
    );
    const chapterPriceScale =
      ch === 1 ? 1.0 : ch === 2 ? 2.25 : ch === 3 ? 3.75 : 5.25;
    const activePriceScale = isEndless ? endlessPriceScale : chapterPriceScale;
    const scaleCost = (base: number): number =>
      Math.max(10, Math.round(safeMul(base, activePriceScale)));

    const candidates = CARDS.filter(
      (c) =>
        (c.lifecycle === 'STANDARD' || c.lifecycle === 'SPECIAL') &&
        !c.tags.includes('forged')
    );
    const dominantSub = getDominantSubArchetype(this.deck, this.player.relics);
    const isOwnArchetypeCard = (c: CardDef): boolean => c.archetype === this.player.archetype;
    const shopCards: CardDef[] = [];
    if (candidates.length > 0) {
      const affinityCandidates = dominantSub
        ? candidates.filter((c) => c.subArchetype === dominantSub)
        : [];
      const [slot1] =
        affinityCandidates.length > 0
          ? sampleSynergyWeighted(
              affinityCandidates,
              isOwnArchetypeCard,
              1,
              () => this.rng.next()
            )
          : sampleSynergyWeighted(
              candidates,
              isOwnArchetypeCard,
              1,
              () => this.rng.next()
            );
      shopCards.push(slot1);
      const remaining = candidates.filter((c) => c.id !== slot1.id);
      if (remaining.length > 0) {
        shopCards.push(remaining[this.rng.int(0, remaining.length - 1)]);
      }
    }

    const items: RewardOption[] = [
      {
        id: 'shop_heal',
        kind: 'heal',
        title: '紧急纳米修复',
        subtitle: '回复 45 点生命',
        description: '立即恢复 45 HP 与 20 护盾。',
        rarity: 'common',
        refId: 'heal',
        costGold: scaleCost(20)
      },
      {
        id: 'shop_recharge',
        kind: 'recharge',
        title: '牌库全耐久充能',
        subtitle: '所有普通牌使用次数 +4',
        description: '修复全牌组所有有限次卡牌的使用次数，延长构筑续航。',
        rarity: 'rare',
        refId: 'recharge',
        costGold: scaleCost(24)
      },
      {
        id: 'shop_upgrade',
        kind: 'upgrade',
        title: '牌库超频熔炉',
        subtitle: '强化随机 2 张牌（含耐久+2）',
        description: '永久提升 2 张牌的基础威力 +28% 与使用次数上限 +2。',
        rarity: 'rare',
        refId: 'upgrade',
        costGold: scaleCost(34)
      },
      ...shopCards.map((c) => ({
        id: `shop_${c.id}`,
        kind: 'card' as const,
        title: c.name,
        subtitle: `${c.lifecycle === 'SPECIAL' ? '特殊牌' : `普通 ${c.maxUses ?? 6}次`} · 费用 ${c.cost}`,
        description: c.description,
        rarity: c.rarity,
        refId: c.id,
        costGold: scaleCost(
          c.rarity === 'law' ? 52 : c.rarity === 'epic' ? 42 : c.rarity === 'rare' ? 30 : 20
        )
      }))
    ];

    // Endless-specific stock: overlimit upgrades, overlimit law relics, and synthesis catalysts
    if (isEndless) {
      const overlimitRelics = RELICS.filter((r) => r.overlimit);
      const [pickOverlimit] = this.pickWeightedRelics(
        overlimitRelics,
        1,
        dominantSub,
        false
      );
      items.push({
        id: 'shop_endless_overlimit_upgrade',
        kind: 'upgrade',
        title: '爬塔超限强化炉',
        subtitle: `第 ${endlessFloor} 层特供 · 随机 2 张牌叠加超限层数`,
        description: '永久为 2 张卡牌叠加超限层数，显著拔高永恒爬塔后期输出上限。',
        rarity: 'law',
        refId: 'endless_overlimit_upgrade',
        costGold: scaleCost(48)
      });
      if (pickOverlimit) {
        items.push({
          id: `shop_endless_overlimit_${pickOverlimit.id}`,
          kind: 'overlimit',
          title: `超限法则 · ${pickOverlimit.name}`,
          subtitle: `第 ${endlessFloor} 层无限叠加法则`,
          description: pickOverlimit.description,
          rarity: 'law',
          refId: pickOverlimit.id,
          costGold: scaleCost(64)
        });
      }
      const catalystPool = candidates.filter(
        (c) => c.tags.includes('catalyst') || c.tags.includes('material')
      );
      if (catalystPool.length > 0) {
        const pickCatalyst = catalystPool[this.rng.int(0, catalystPool.length - 1)];
        items.push({
          id: `shop_endless_catalyst_${pickCatalyst.id}`,
          kind: 'card',
          title: `合成催化 · ${pickCatalyst.name}`,
          subtitle: '永恒工坊催化素材 · 触发双牌锻造',
          description: pickCatalyst.description,
          rarity: pickCatalyst.rarity,
          refId: pickCatalyst.id,
          costGold: scaleCost(28)
        });
      }
    }

    // Late-chapter high-cost gold sinks (Chapters 2-4): Master Forge & Relic Vault
    if (!isEndless && ch >= 2) {
      const owned = new Set(this.player.relics.map((r) => r.id));
      const relicPool = RELICS.filter((r) => !r.overlimit && !owned.has(r.id));
      const isRelicArchetypeMatch = (r: RelicDef): boolean =>
        r.archetype === this.player.archetype ||
        (r.hybridArchetypes?.includes(this.player.archetype) ?? false);
      const isShopRelicSynergy = (r: RelicDef): boolean =>
        (dominantSub !== null && r.subArchetype === dominantSub) || isRelicArchetypeMatch(r);
      const dominantRelicPool = dominantSub
        ? relicPool.filter((r) => r.subArchetype === dominantSub)
        : [];
      let pickRelic: RelicDef;
      if (dominantRelicPool.length > 0) {
        [pickRelic] = sampleSynergyWeighted(
          dominantRelicPool,
          isRelicArchetypeMatch,
          1,
          () => this.rng.next()
        );
      } else if (relicPool.length > 0) {
        [pickRelic] = sampleSynergyWeighted(
          relicPool,
          isShopRelicSynergy,
          1,
          () => this.rng.next()
        );
      } else {
        pickRelic = RELICS[this.rng.int(0, RELICS.length - 1)];
      }
      items.push({
        id: `shop_relic_${pickRelic.id}`,
        kind: 'relic',
        title: `秘宝柜 · ${pickRelic.name}`,
        subtitle: `第 ${ch} 章珍稀遗物`,
        description: pickRelic.description,
        rarity: pickRelic.overlimit ? 'law' : 'epic',
        refId: pickRelic.id,
        costGold: scaleCost(56)
      });
      items.push({
        id: 'shop_master_forge',
        kind: 'forge_upgrade',
        title: '高阶法则精炼炉',
        subtitle: '强化 3 张牌并全队充能 +2',
        description: '永久强化随机 3 张卡牌（含耐久+2）并恢复全牌库使用次数 +2。',
        rarity: 'epic',
        refId: 'master_forge',
        costGold: scaleCost(62)
      });
    }

    this.shopItems = items;
  }

  public openShop(): boolean {
    if (this.currentRoom.type !== 'shop' || this.phase !== 'playing') return false;
    this.phase = 'shop';
    return true;
  }

  public buyShopItem(index: number): boolean {
    if (this.phase !== 'shop') return false;
    const item = this.shopItems[index];
    if (!item || (item.costGold ?? 0) > this.player.gold) return false;
    this.player.gold -= item.costGold ?? 0;
    if (item.kind === 'heal') {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 45);
      this.player.shield = Math.min(this.player.maxHp * 1.5, this.player.shield + 20);
    } else if (item.kind === 'recharge') {
      rechargeStandardCardUses(this.deck, 4);
    } else if (item.kind === 'upgrade') {
      upgradeRandomCards(
        this.deck,
        2,
        this.rng,
        item.refId === 'endless_overlimit_upgrade'
      );
    } else if (item.kind === 'forge_upgrade') {
      upgradeRandomCards(this.deck, 3, this.rng);
      rechargeStandardCardUses(this.deck, 2);
    } else if (item.kind === 'relic' || item.kind === 'overlimit') {
      this.grantRelic(item.refId);
    } else if (item.kind === 'card') {
      addCardToDeck(this.deck, item.refId);
    }
    this.shopItems.splice(index, 1);
    return true;
  }

  public closeShop(): void {
    if (this.phase === 'shop') this.phase = 'playing';
  }

  public moveThroughDoor(dir: 'N' | 'S' | 'E' | 'W'): boolean {
    if (!this.currentRoom.cleared || !this.currentRoom.doors.includes(dir)) {
      return false;
    }
    if (this.mode === 'endless') {
      this.loadEndlessFloor(this.endlessFloor + 1);
      return true;
    }
    const delta =
      dir === 'N'
        ? { dx: 0, dy: -1 }
        : dir === 'S'
          ? { dx: 0, dy: 1 }
          : dir === 'E'
            ? { dx: 1, dy: 0 }
            : { dx: -1, dy: 0 };
    const nextId = `${this.currentRoom.gx + delta.dx},${this.currentRoom.gy + delta.dy}`;
    if (!this.rooms.has(nextId)) return false;
    this.enterRoom(nextId, dir);
    return true;
  }

  private checkDoorTransition(): void {
    const px = this.player.x;
    const py = this.player.y;
    const doorSpan = 42;
    if (
      this.currentRoom.doors.includes('N') &&
      Math.abs(px - ARENA_W * 0.5) < doorSpan &&
      py <= WALL_PAD + this.player.radius + 6
    ) {
      this.moveThroughDoor('N');
    } else if (
      this.currentRoom.doors.includes('S') &&
      Math.abs(px - ARENA_W * 0.5) < doorSpan &&
      py >= ARENA_H - WALL_PAD - this.player.radius - 6
    ) {
      this.moveThroughDoor('S');
    } else if (
      this.currentRoom.doors.includes('W') &&
      Math.abs(py - ARENA_H * 0.5) < doorSpan &&
      px <= WALL_PAD + this.player.radius + 6
    ) {
      this.moveThroughDoor('W');
    } else if (
      this.currentRoom.doors.includes('E') &&
      Math.abs(py - ARENA_H * 0.5) < doorSpan &&
      px >= ARENA_W - WALL_PAD - this.player.radius - 6
    ) {
      this.moveThroughDoor('E');
    }
  }

  private findNearestEnemy(x: number, y: number): EnemyEntity | null {
    let best: EnemyEntity | null = null;
    let bestDist = Infinity;
    for (const e of this.enemies) {
      const d = Math.hypot(e.x - x, e.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = e;
      }
    }
    return best;
  }

  private spawnExplosionParticles(
    x: number,
    y: number,
    count: number,
    color: string
  ): void {
    for (let i = 0; i < count; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const spd = this.rng.range(60, 290);
      this.particles.spawn(
        x,
        y,
        Math.cos(a) * spd,
        Math.sin(a) * spd,
        this.rng.range(2, 4.5),
        color,
        this.rng.range(0.22, 0.52)
      );
    }
  }

  private triggerHitstop(durationSec: number): void {
    this.hitstopTimer = Math.max(this.hitstopTimer, Math.min(0.065, durationSec));
  }

  private addShake(amount: number): void {
    this.shakeIntensity = Math.min(14, this.shakeIntensity + amount);
  }

  private showBanner(text: string, durationSec: number): void {
    this.bannerText = text;
    this.bannerTimer = durationSec;
  }

  private pushAudio(ev: AudioEvent): void {
    if (this.audioQueue.length < 32) {
      this.audioQueue.push(ev);
    }
  }

  public drainAudioEvents(): AudioEvent[] {
    if (this.audioQueue.length === 0) return [];
    const copy = this.audioQueue;
    this.audioQueue = [];
    return copy;
  }

  public notifySynthesisFuse(x = this.player.x, y = this.player.y): void {
    this.tactile.recordSynthFuse(x, y);
    this.pushAudio({ type: 'synth_fuse' });
  }

  public notifyOverflowBurst(x = this.player.x, y = this.player.y, radius = 175): void {
    const accent = ARCHETYPES[this.player.archetype].accentColor;
    this.tactile.triggerOverflowShockwave(x, y, radius, accent, '#fde047');
    this.pushAudio({ type: 'overflow_boom', intensity: Math.min(1.6, radius / 140) });
  }

  public notifyMagazineReload(durationSec = 0.42): void {
    this.tactile.startReload(durationSec);
  }

  public getHudTelemetry(): HudTelemetry {
    const st = this.getStats();
    const p = this.player;
    const isBarrage = p.archetype === 'barrage';
    const isVerdict = p.archetype === 'verdict';

    const projCounts = this.projectiles.getHudCounts(isBarrage);

    let verdictExecutePreview = 0;
    let verdictStripPreview = 0;
    if (isVerdict) {
      if (p.verdictStacks > 0) {
        verdictExecutePreview = Math.round(
          estimateVerdictSlashDamage(
            p.baseDamage,
            p.verdictStacks,
            p.verdictMult,
            st.verdictMultBonus,
            st.damageMul,
            st.critMul
          )
        );
      }
      verdictStripPreview = Math.round(
        estimateVerdictSlashDamage(
          p.baseDamage,
          Math.max(1, p.verdictStacks),
          p.verdictMult,
          st.verdictMultBonus,
          st.damageMul,
          st.critMul
        )
      );
    }

    let maxGrowthStacks = 0;
    let totalGrowthStacks = 0;
    let ephemeralInHand = 0;
    let spendPointsReady = 0;
    const verdictStacks = p.verdictStacks;

    const anchored = this.deck.anchored;
    for (let i = 0; i < anchored.length; i++) {
      const c = anchored[i];
      const g = Math.max(0, Math.floor(safeNum(c.growthStacks ?? 0, 0)));
      if (g > 0) {
        if (g > maxGrowthStacks) maxGrowthStacks = g;
        totalGrowthStacks = Math.floor(safeAdd(totalGrowthStacks, g));
      }
      const spendSpec = getCardDef(c.defId).effects.spendPoints;
      if (spendSpec && computeSpendPointsOutcome(verdictStacks, spendSpec).spent > 0) {
        spendPointsReady += 1;
      }
    }

    const hand = this.deck.hand;
    for (let i = 0; i < hand.length; i++) {
      const c = hand[i];
      const g = Math.max(0, Math.floor(safeNum(c.growthStacks ?? 0, 0)));
      if (g > 0) {
        if (g > maxGrowthStacks) maxGrowthStacks = g;
        totalGrowthStacks = Math.floor(safeAdd(totalGrowthStacks, g));
      }
      const def = getCardDef(c.defId);
      if (def.lifecycle === 'EPHEMERAL') ephemeralInHand += 1;
      const spendSpec = def.effects.spendPoints;
      if (spendSpec && computeSpendPointsOutcome(verdictStacks, spendSpec).spent > 0) {
        spendPointsReady += 1;
      }
    }

    const drawPile = this.deck.drawPile;
    for (let i = 0; i < drawPile.length; i++) {
      const g = Math.max(0, Math.floor(safeNum(drawPile[i].growthStacks ?? 0, 0)));
      if (g > 0) {
        if (g > maxGrowthStacks) maxGrowthStacks = g;
        totalGrowthStacks = Math.floor(safeAdd(totalGrowthStacks, g));
      }
    }

    const discardPile = this.deck.discardPile;
    for (let i = 0; i < discardPile.length; i++) {
      const g = Math.max(0, Math.floor(safeNum(discardPile[i].growthStacks ?? 0, 0)));
      if (g > 0) {
        if (g > maxGrowthStacks) maxGrowthStacks = g;
        totalGrowthStacks = Math.floor(safeAdd(totalGrowthStacks, g));
      }
    }

    const activeStance = p.weaponStance;
    let weaponStance: WeaponStanceSnapshotState | null = null;
    if (activeStance) {
      this.hudWeaponStanceScratch.stanceId = activeStance.spec.stanceId;
      this.hudWeaponStanceScratch.name = activeStance.spec.name;
      this.hudWeaponStanceScratch.sustainedShots = Math.max(
        0,
        Math.floor(safeNum(activeStance.sustainedShots, 0))
      );
      weaponStance = this.hudWeaponStanceScratch;
    }

    const out = this.hudTelemetryScratch;
    out.condensedProjectiles = projCounts.condensed;
    out.maxProjectileResonance = projCounts.maxResonance;
    out.verdictExecutePreview = verdictExecutePreview;
    out.verdictStripPreview = verdictStripPreview;
    out.bonusProjectiles = st.bonusProjectiles;
    out.bounceAdd = st.bounceAdd;
    out.summonCap = st.summonCap;
    out.rearCritGuaranteed = Boolean(st.rearCritGuaranteed);
    out.ephemeralInHand = ephemeralInHand;
    out.maxGrowthStacks = maxGrowthStacks;
    out.totalGrowthStacks = totalGrowthStacks;
    out.spendPointsReady = spendPointsReady;
    out.weaponStance = weaponStance;
    out.cascadeStreak = p.cascadeStreak;
    out.lastShotStreak = this.lastShot.lastShotStreak;
    out.swarmFocusActive = p.swarmFocusActive;
    out.swarmLinkCount = this.swarmLinks.length;
    out.perfectBulletTimeActive = p.perfectBulletTimeTimer > 0;
    out.cardsOverdrawn = this.stats.cardsOverdrawn;
    out.overdrawFlashActive = this.overdrawFlashTimer > 0;
    out.summonGraveyardCount = this.summonGraveyard.length;
    out.verdictStacks = verdictStacks;
    return out;
  }

  public getSnapshot(): EngineSnapshot {
    const st = this.getStats();
    const verdictPreview = estimateVerdictSlashDamage(
      this.player.baseDamage,
      this.player.verdictStacks,
      this.player.verdictMult,
      st.verdictMultBonus,
      st.damageMul,
      st.critMul
    );

    let maxGrowthStacks = 0;
    let totalGrowthStacks = 0;
    const allDeckCards = [
      ...this.deck.anchored,
      ...this.deck.hand,
      ...this.deck.drawPile,
      ...this.deck.discardPile
    ];
    for (const c of allDeckCards) {
      const g = Math.max(0, Math.floor(safeNum(c.growthStacks ?? 0, 0)));
      if (g > 0) {
        if (g > maxGrowthStacks) maxGrowthStacks = g;
        totalGrowthStacks = Math.floor(safeAdd(totalGrowthStacks, g));
      }
    }

    let spendPointsReady = 0;
    for (const c of [...this.deck.hand, ...this.deck.anchored]) {
      const spendSpec = getCardDef(c.defId).effects.spendPoints;
      if (spendSpec && computeSpendPointsOutcome(this.player.verdictStacks, spendSpec).spent > 0) {
        spendPointsReady++;
      }
    }

    const activeStance = this.player.weaponStance;
    const weaponStance = activeStance
      ? {
          stanceId: activeStance.spec.stanceId,
          name: activeStance.spec.name,
          sustainedShots: Math.max(0, Math.floor(safeNum(activeStance.sustainedShots, 0)))
        }
      : null;

    return {
      phase: this.phase,
      mode: this.mode,
      archetype: this.player.archetype,
      chapterIndex: this.chapterIndex,
      chapterName: this.chapter.name,
      endlessFloor: this.endlessFloor,
      roomId: this.currentRoom.id,
      roomType: this.currentRoom.type,
      roomCleared: this.currentRoom.cleared,
      doorsOpen: this.currentRoom.cleared,
      hp: Math.round(this.player.hp),
      maxHp: Math.round(this.player.maxHp),
      shield: Math.round(this.player.shield),
      energy: Number(this.player.energy.toFixed(2)),
      maxEnergy: this.player.maxEnergy,
      bulletTime: Math.round(this.player.bulletTime),
      maxBulletTime: this.getMaxBulletTime(),
      bulletTimeActive: this.player.bulletTimeActive,
      timeScale: this.timeScale,
      gold: this.player.gold,
      enemyCount: this.enemies.length,
      projectileCount: this.projectiles.activeCount,
      condensedProjectiles: this.projectiles.getCondensedCount(),
      summonCount: this.summons.length,
      handSize: this.deck.hand.length,
      anchoredCount: this.deck.anchored.length,
      ephemeralInHand: this.deck.hand.filter(
        (c) => getCardDef(c.defId).lifecycle === 'EPHEMERAL'
      ).length,
      specialInHand: this.deck.hand.filter(
        (c) => getCardDef(c.defId).lifecycle === 'SPECIAL'
      ).length,
      verdictStacks: this.player.verdictStacks,
      cascadeStreak: this.player.cascadeStreak,
      cascadeTier: this.player.cascadeTier,
      lastShotStreak: this.lastShot.lastShotStreak,
      swarmFocusActive: this.player.swarmFocusActive,
      swarmLinkCount: this.swarmLinks.length,
      perfectBulletTimeActive: this.player.perfectBulletTimeTimer > 0,
      maxProjectileResonance: this.projectiles.getMaxResonance(),
      verdictExecutePreview: Math.round(verdictPreview),
      relicCount: this.player.relics.reduce((sum, r) => sum + r.stacks, 0),
      rewardCount: this.rewards.length,
      playerInLawZone: this.playerInLawZone,
      activeLawModName: this.activeLawMod?.name ?? null,
      barrelHeat: Number(this.player.magazine.barrelHeat.toFixed(1)),
      spreadBloomDeg: Number(this.player.magazine.spreadBloomDeg.toFixed(2)),
      recoilImpulse: Number(this.player.magazine.recoilImpulse.toFixed(3)),
      magazineComboTier: this.player.magazine.comboTier,
      chamberCardId: this.deck.hand[0]?.defId ?? null,
      cardsOverdrawn: this.stats.cardsOverdrawn,
      overdrawFlashActive: this.overdrawFlashTimer > 0,
      weaponStance,
      summonGraveyardCount: this.summonGraveyard.length,
      rearCritGuaranteed: Boolean(st.rearCritGuaranteed),
      maxGrowthStacks,
      totalGrowthStacks,
      spendPointsReady,
      synthesis: (() => {
        const pairs = this.getSynthesisPairs();
        const first = pairs[0];
        return {
          availablePairCount: pairs.length,
          topPair: first
            ? {
                indexA: first.indexA,
                indexB: first.indexB,
                cardIdA: this.deck.hand[first.indexA]?.defId ?? '',
                cardIdB: this.deck.hand[first.indexB]?.defId ?? '',
                match: first.match
              }
            : null,
          pendingSequenceCardId: this.pendingSequenceCard?.defId ?? null,
          totalSynthesized: this.stats.cardsSynthesized,
          lastSynthesizedCardId: this.lastSynthesizedCardId
        };
      })(),
      stats: { ...this.stats }
    };
  }
}
