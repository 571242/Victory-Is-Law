import cardsRaw from './cards.json';
import enemiesRaw from './enemies.json';
import chaptersRaw from './chapters.json';
import relicsRaw from './relics.json';
import recipesRaw from './recipes.json';
import type {
  ArchetypeId,
  CardDef,
  ChapterDef,
  EndlessAffixDef,
  EnemyDef,
  PlayMode,
  RelicDef,
  SynthesisRecipeDef,
  SynthesisRecipesData,
  TagSynthesisRuleDef
} from '../core/types.ts';

export const CARDS: readonly CardDef[] = cardsRaw as CardDef[];
export const ENEMIES: readonly EnemyDef[] = enemiesRaw.enemies as EnemyDef[];
export const ENDLESS_AFFIXES: readonly EndlessAffixDef[] =
  enemiesRaw.affixes as EndlessAffixDef[];
export const CHAPTERS: readonly ChapterDef[] = chaptersRaw as ChapterDef[];
export const RELICS: readonly RelicDef[] = relicsRaw as RelicDef[];
export const SYNTHESIS_DATA: SynthesisRecipesData = recipesRaw as SynthesisRecipesData;
export const SYNTHESIS_RECIPES: readonly SynthesisRecipeDef[] = SYNTHESIS_DATA.recipes;
export const TAG_SYNTHESIS_RULES: readonly TagSynthesisRuleDef[] = SYNTHESIS_DATA.tagRules;

export const CARD_MAP = new Map<string, CardDef>(CARDS.map((c) => [c.id, c]));
export const ENEMY_MAP = new Map<string, EnemyDef>(ENEMIES.map((e) => [e.id, e]));
export const AFFIX_MAP = new Map<string, EndlessAffixDef>(
  ENDLESS_AFFIXES.map((a) => [a.id, a])
);
export const CHAPTER_MAP = new Map<string, ChapterDef>(
  CHAPTERS.map((c) => [c.id, c])
);
export const RELIC_MAP = new Map<string, RelicDef>(RELICS.map((r) => [r.id, r]));

export interface ArchetypeStarter {
  id: ArchetypeId;
  name: string;
  nameEn: string;
  playMode: PlayMode;
  playModeLabel: string;
  accentColor: string;
  summary: string;
  anchoredIds: string[];
  starterDeckIds: string[];
  starterRelicId: string;
  baseHp: number;
  baseDamage: number;
  fireInterval: number;
}

export const ARCHETYPES: Record<ArchetypeId, ArchetypeStarter> = {
  barrage: {
    id: 'barrage',
    name: '弹幕织网',
    nameEn: 'Barrage Weaver',
    playMode: 'RAPID_WEAVE',
    playModeLabel: '弹夹连射流 · 编排膛位顺序触发引信加速终结',
    accentColor: '#22d3ee',
    summary: '手牌即弹夹顺序，按住开火依序击发引信/加速/终结子弹，配合稳压泄热打出丝滑射击连段。',
    anchoredIds: ['arc_pulse_bolt', 'prism_refract_array'],
    starterDeckIds: [
      'mag_tracer_primer',
      'mag_overdrive_accel',
      'mag_rail_finisher',
      'mag_cryo_vent',
      'fan_scatter',
      'ricochet_prism',
      'overclock_trigger',
      'bullet_purge_wave'
    ],
    starterRelicId: 'relic_prism_lens',
    baseHp: 86,
    baseDamage: 8.8,
    fireInterval: 0.24
  },
  cascade: {
    id: 'cascade',
    name: '无限衍生',
    nameEn: 'Infinite Cascade',
    playMode: 'INSTANT_CHAIN',
    playModeLabel: '瞬发连击流 · 0费衍生牌手牌自动倾泻',
    accentColor: '#34d399',
    summary: '打出造牌核心衍生大量 0 费临时牌，消耗临时牌返能抽牌与触发额外电弧。',
    anchoredIds: ['spark_flick', 'echo_fabricator'],
    starterDeckIds: [
      'chain_catalyst',
      'chain_catalyst',
      'card_alchemy',
      'momentum_draw',
      'exhaust_furnace',
      'phase_blink_slash'
    ],
    starterRelicId: 'relic_perpetual_printer',
    baseHp: 106,
    baseDamage: 13.8,
    fireInterval: 0.24
  },
  swarm: {
    id: 'swarm',
    name: '机械蜂群',
    nameEn: 'Mech Swarm',
    playMode: 'DEPLOY_COMMAND',
    playModeLabel: '阵地指挥流 · 瞄准定点投放，继承弹幕词条',
    accentColor: '#f59e0b',
    summary: '炮台、无人机、自爆虫与镜像分身铺场代打，本体在子弹时间优雅校准阵型。',
    anchoredIds: ['mini_turret_beacon', 'hive_command_pulse'],
    starterDeckIds: [
      'seeker_beetle_pod',
      'seeker_beetle_pod',
      'aegis_drone_wing',
      'swarm_overdrive',
      'harvest_protocol',
      'bullet_purge_wave'
    ],
    starterRelicId: 'relic_hive_crown',
    baseHp: 122,
    baseDamage: 24.8,
    fireInterval: 0.25
  },
  verdict: {
    id: 'verdict',
    name: '裁决时刻',
    nameEn: 'Verdict Hour',
    playMode: 'CHARGE_VERDICT',
    playModeLabel: '蓄力一击流 · 慢放叠倍率，退出瞬间拔刀斩',
    accentColor: '#c084fc',
    summary: '进入子弹时间叠满裁决印记与暴击乘区，退出慢放或主动拔刀秒杀 Boss。',
    anchoredIds: ['verdict_blade_mark', 'chrono_sheath'],
    starterDeckIds: [
      'chrono_overcharge',
      'chrono_overcharge',
      'absolute_crit_eye',
      'singularity_pull',
      'phase_blink_slash',
      'bullet_purge_wave'
    ],
    starterRelicId: 'relic_chrono_heart',
    baseHp: 110,
    baseDamage: 17.0,
    fireInterval: 0.24
  }
};

export const ARCHETYPE_LIST: readonly ArchetypeStarter[] = [
  ARCHETYPES.barrage,
  ARCHETYPES.cascade,
  ARCHETYPES.swarm,
  ARCHETYPES.verdict
];

export function getCardDef(id: string): CardDef {
  const def = CARD_MAP.get(id);
  if (!def) throw new Error(`Unknown card id: ${id}`);
  return def;
}

export function getEnemyDef(id: string): EnemyDef {
  const def = ENEMY_MAP.get(id);
  if (!def) throw new Error(`Unknown enemy id: ${id}`);
  return def;
}

export function getRelicDef(id: string): RelicDef {
  const def = RELIC_MAP.get(id);
  if (!def) throw new Error(`Unknown relic id: ${id}`);
  return def;
}
