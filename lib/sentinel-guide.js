/**
 * Sentinel/Guide Infinite Flow Game Engine
 * 向哨无限流 — 文字逃生游戏状态管理
 *
 * Persists to /data/sentinel-guide/
 * Uses askJiushi() for AI generation via system-prompt-sentinel.md
 */

import fs from "node:fs";
import path from "node:path";
import { v4 as uuid } from "uuid";
import { askJiushi, askDeepSeek } from "./ai.js";
import config from "../config.js";
import { summary as bodyStateSummary, deriveFrenzy } from "./body-state.js";

const DATA_DIR = process.env.DATA_DIR || ".";
const SG_DIR = path.join(DATA_DIR, "sentinel-guide");
const STATE_FILE = path.join(SG_DIR, "state.json");
const INDEX_FILE = path.join(SG_DIR, "sessions-index.json");
const SESSIONS_DIR = path.join(SG_DIR, "sessions");
const FORUM_DIR = path.join(SG_DIR, "forum");
const FORUM_POSTS_FILE = path.join(FORUM_DIR, "posts.json");
const FORUM_META_FILE = path.join(FORUM_DIR, "meta.json");

// Ensure directories
try {
  fs.mkdirSync(SG_DIR, { recursive: true });
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  fs.mkdirSync(FORUM_DIR, { recursive: true });
  console.log("[sentinel-guide] Data dir:", SG_DIR);
} catch (e) {
  console.error("[sentinel-guide] Failed to create data dirs:", e.message);
}

// ── Load system prompt ──
let SENTINEL_PROMPT = "";
let SENTINEL_SFW_PROMPT = "";
try {
  const promptPath = config.SENTINEL_PROMPT_PATH || path.join(path.dirname(new URL(import.meta.url).pathname), "..", "system-prompt-sentinel.md");
  SENTINEL_PROMPT = fs.readFileSync(promptPath, "utf-8");
  console.log("[sentinel-guide] Loaded prompt:", SENTINEL_PROMPT.length, "chars");
} catch (e) {
  console.error("[sentinel-guide] Failed to load sentinel prompt:", e.message);
}
try {
  const sfwPath = config.SENTINEL_SFW_PROMPT_PATH || path.join(path.dirname(new URL(import.meta.url).pathname), "..", "system-prompt-sentinel-sfw.md");
  SENTINEL_SFW_PROMPT = fs.readFileSync(sfwPath, "utf-8");
  console.log("[sentinel-guide] Loaded SFW prompt:", SENTINEL_SFW_PROMPT.length, "chars");
} catch (e) {
  console.error("[sentinel-guide] Failed to load SFW prompt:", e.message);
}

// ── In-memory state ──
let currentState = null;
let sessionsIndex = [];

// Load state from disk on startup
try {
  if (fs.existsSync(STATE_FILE)) {
    currentState = JSON.parse(fs.readFileSync(STATE_FILE, "utf-8"));
    console.log("[sentinel-guide] Loaded state, session:", currentState.sessionId);
  }
} catch (e) {
  console.error("[sentinel-guide] Failed to load state:", e.message);
  currentState = null;
}

try {
  if (fs.existsSync(INDEX_FILE)) {
    sessionsIndex = JSON.parse(fs.readFileSync(INDEX_FILE, "utf-8"));
    console.log("[sentinel-guide] Loaded", sessionsIndex.length, "session records");
  }
} catch (e) {
  sessionsIndex = [];
}

// ── Persistence helpers ──

function saveState() {
  try {
    fs.mkdirSync(SG_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(currentState, null, 2), "utf-8");
  } catch (e) {
    console.error("[sentinel-guide] Failed to save state:", e.message);
  }
}

function saveSession(sessionId) {
  if (!currentState || currentState.sessionId !== sessionId) return;
  const file = path.join(SESSIONS_DIR, `${sessionId}.json`);
  try {
    fs.mkdirSync(SESSIONS_DIR, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(currentState, null, 2), "utf-8");
  } catch (e) {
    console.error("[sentinel-guide] Failed to save session:", e.message);
  }
}

function saveIndex() {
  try {
    fs.writeFileSync(INDEX_FILE, JSON.stringify(sessionsIndex, null, 2), "utf-8");
  } catch (e) {
    console.error("[sentinel-guide] Failed to save index:", e.message);
  }
}

// ── Helpers ──

// Theme presets for world generation — each world gets a random unique visual identity
const WORLD_THEMES = [
  {
    name: "血色", emoji: "🩸",
    primary: "#D04020", primaryDim: "rgba(200,50,20,0.18)", accent: "#E05028",
    headerBg: "rgba(20,8,8,0.92)", statusBg: "rgba(20,8,8,0.85)",
    accentBg: "rgba(200,50,20,0.08)", accentBorder: "#8A2010", accentDim: "rgba(224,80,40,0.18)",
    textHighlight: "#FFE8D8", textDim: "#D0A898",
  },
  {
    name: "暗紫", emoji: "🟣",
    primary: "#7B30A0", primaryDim: "rgba(120,40,160,0.15)", accent: "#9B50C0",
    headerBg: "rgba(15,8,22,0.92)", statusBg: "rgba(15,8,22,0.85)",
    accentBg: "rgba(120,40,160,0.06)", accentBorder: "#5A1A80", accentDim: "rgba(155,80,192,0.15)",
    textHighlight: "#E0D0F0", textDim: "#B090C8",
  },
  {
    name: "墨绿", emoji: "💀",
    primary: "#3B7A3B", primaryDim: "rgba(50,120,50,0.15)", accent: "#5A9A5A",
    headerBg: "rgba(8,18,8,0.92)", statusBg: "rgba(8,18,8,0.85)",
    accentBg: "rgba(50,120,50,0.06)", accentBorder: "#2A6A2A", accentDim: "rgba(90,154,90,0.15)",
    textHighlight: "#D0E8D0", textDim: "#90B890",
  },
  {
    name: "枯黄", emoji: "🍂",
    primary: "#9A7A30", primaryDim: "rgba(150,110,40,0.15)", accent: "#B89040",
    headerBg: "rgba(18,14,6,0.92)", statusBg: "rgba(18,14,6,0.85)",
    accentBg: "rgba(150,110,40,0.06)", accentBorder: "#7A5A20", accentDim: "rgba(184,144,64,0.15)",
    textHighlight: "#E8D8B0", textDim: "#B8A070",
  },
  {
    name: "青灰", emoji: "🌫️",
    primary: "#5A7A8A", primaryDim: "rgba(80,110,130,0.15)", accent: "#7A9AAA",
    headerBg: "rgba(8,12,15,0.92)", statusBg: "rgba(8,12,15,0.85)",
    accentBg: "rgba(80,110,130,0.06)", accentBorder: "#3A5A6A", accentDim: "rgba(122,154,170,0.15)",
    textHighlight: "#D0E0E8", textDim: "#90A8B8",
  },
  {
    name: "深蓝", emoji: "🌊",
    primary: "#2A5A8A", primaryDim: "rgba(30,80,130,0.15)", accent: "#4A7AAA",
    headerBg: "rgba(6,10,18,0.92)", statusBg: "rgba(6,10,18,0.85)",
    accentBg: "rgba(30,80,130,0.06)", accentBorder: "#1A4A6A", accentDim: "rgba(74,122,170,0.15)",
    textHighlight: "#C8DCF0", textDim: "#88A8C0",
  },
  {
    name: "深渊", emoji: "🕳️",
    primary: "#606060", primaryDim: "rgba(100,100,100,0.12)", accent: "#808080",
    headerBg: "rgba(5,5,5,0.94)", statusBg: "rgba(5,5,5,0.88)",
    accentBg: "rgba(100,100,100,0.04)", accentBorder: "#404040", accentDim: "rgba(128,128,128,0.12)",
    textHighlight: "#D0D0D0", textDim: "#909090",
  },
  {
    name: "赤铜", emoji: "⚱️",
    primary: "#A05030", primaryDim: "rgba(150,70,40,0.15)", accent: "#C07048",
    headerBg: "rgba(18,10,6,0.92)", statusBg: "rgba(18,10,6,0.85)",
    accentBg: "rgba(150,70,40,0.06)", accentBorder: "#7A3020", accentDim: "rgba(192,112,72,0.15)",
    textHighlight: "#E8D0C0", textDim: "#B89880",
  },
];

function randomTheme() {
  return WORLD_THEMES[Math.floor(Math.random() * WORLD_THEMES.length)];
}

// ── 剧情骨架：每个副本一次性生成「真相+线索链」，让AI每轮有同一根主线可抓 ──
async function generateStoryFrame(worldName, terrorLevel, themeName) {
  const prompt = `为无限流副本世界「${worldName}」设计一份完整的剧情骨架。色调：${themeName || "未知"}，恐怖程度：${terrorLevel || "normal"}。

要求：
- 真相：这个世界的隐藏真相——玩家到来之前这里发生了什么、悲剧的根源是什么。一句话说清，要有恐怖感。
- boss起源：最终BOSS是怎么诞生的，和真相的因果关系。BOSS是悲剧的产物/守护者/受害者。
- 通关条件：玩家理解了真相之后要做什么才能通关（解除诅咒/释放灵魂/摧毁核心物/做出选择），不是简单"打败BOSS"。
- 线索链：4-5条线索，严格按逻辑顺序排列（线索A→B→C→D→真相）。每条线索是一样具体可发现的东西（一件物品/一个地点/一段NPC的话/一页日记/一个痕迹/一具尸体），不是抽象概念。每条线索要能自然引出下一条，最后一条指向真相。
- 关键地点：5-8个可探索区域，每个区域有独特的环境和氛围（不只是"挂线索的地点"，是能让人走进去、感受到氛围的地方）。其中3-5个区域挂主线线索（连成通关路线），其余是可自由探索的环境（可发现支线细节、氛围、道具）。世界要够大、可以到处走，但主线线索链保持清晰。

只输出JSON，不要markdown代码块，不要任何解释：
{"truth":"...","bossOrigin":"...","winCondition":"...","clues":[{"name":"...","detail":"..."}],"locations":[{"name":"...","clue":"..."}]}`;

  try {
    const reply = await askJiushi({
      model: "熊猫-特供-A-55-claude-opus-4.6",
      systemPrompt: "你是无限流恐怖副本的编剧。只输出JSON。",
      userContent: prompt,
      maxTokens: 1600,
      temperature: 0.8,
      timeoutMs: 120000,
    });
    let json = reply;
    const m = reply.match(/\{[\s\S]*\}/);
    if (m) json = m[0];
    const data = JSON.parse(json);
    if (!data.truth || !Array.isArray(data.clues) || data.clues.length === 0) {
      throw new Error("storyFrame 字段缺失");
    }
    return data;
  } catch (e) {
    console.error("[sg:frame] 剧情骨架生成失败:", e.message);
    return null;
  }
}

// ── 系统商城物品目录 ──
const SHOP_ITEMS = [
  { id: "shop-recovery", name: "精神力恢复剂", type: "consumable", cost: 15, description: "恢复精神力30点", effect: "mentalState+30", target: "华生" },
  { id: "shop-shield", name: "感官屏蔽器", type: "consumable", cost: 20, description: "紧急关闭夏彦部分感官，降低过载40点", effect: "senseOverload-40", target: "夏彦" },
  { id: "shop-purify", name: "净化水晶", type: "consumable", cost: 25, description: "清除污染值30点，驱散诡异呓语", effect: "contamination-30", target: "华生" },
  { id: "shop-clue", name: "线索提示器", type: "consumable", cost: 30, description: "在当前世界获得一条关键线索提示", effect: "clue", target: "通用" },
  { id: "shop-barrier", name: "精神屏障增幅器", type: "equipment", cost: 40, description: "提升精神屏障强度，持续3个世界", effect: "barrierBoost", target: "夏彦" },
  { id: "shop-calibrator", name: "五感校准器", type: "equipment", cost: 45, description: "夏彦过载阈值提升，感官更稳定，持续3个世界", effect: "overloadThreshold+20", target: "夏彦" },
  { id: "shop-spirit-stone", name: "精神体强化石", type: "consumable", cost: 50, description: "选择一个精神体永久强化其能力", effect: "spiritBoost", target: "通用" },
  { id: "shop-safezone", name: "安全屋升级卡", type: "consumable", cost: 35, description: "下次安全屋休息恢复效果翻倍", effect: "safeZoneBoost", target: "通用" },
  { id: "shop-amulet", name: "护身符", type: "equipment", cost: 20, description: "抵挡一次致命精神攻击，触发后碎裂", effect: "spiritBlock", target: "华生" },
  { id: "shop-crystal", name: "通讯水晶", type: "equipment", cost: 15, description: "与深渊论坛建立临时通讯，可发帖求助", effect: "forumAccess", target: "通用" },
  { id: "shop-frenzy-calmer", name: "镇定针剂", type: "consumable", cost: 30, description: "紧急降低夏彦失控值30点", effect: "frenzy-30", target: "夏彦" },
  { id: "shop-sync-boost", name: "共鸣石", type: "consumable", cost: 20, description: "临时提升同步率20点，持续5轮", effect: "syncRate+20", target: "通用" },
];

// ── 副本主题专属物品模板 ──
const THEMED_ITEM_TEMPLATES = {
  // 中式古宅/中式
  "血色": [
    { name: "镇魂符", type: "consumable", cost: 20, description: "驱散纸人傀儡，对怨灵类敌人造成震慑", effect: "spiritBlock", target: "通用", usesPerWorld: 3, flavor: "朱砂符文在黑暗中微微发烫——它不喜欢你碰它" },
    { name: "纸人傀儡", type: "consumable", cost: 25, description: "召唤一个纸人替你承受一次伤害，触发后自燃", effect: "spiritBlock", target: "华生", usesPerWorld: 1, flavor: "纸人脸上的表情在你接过它的时候——变了一下" },
  ],
  "暗紫": [
    { name: "紫晶碎片", type: "consumable", cost: 20, description: "吸收一次精神攻击，储满后碎裂", effect: "contamination-15", target: "通用", usesPerWorld: 2, flavor: "碎片里封着一小片星空——不，那不是星星，是眼睛" },
    { name: "暗影斗篷", type: "equipment", cost: 30, description: "隐匿身形，BOSS无法追踪你的气息3轮", effect: "barrierBoost", target: "夏彦", usesPerWorld: 2, flavor: "穿上之后你的心跳声都消失了——太安静了" },
  ],
  // 西式城堡/哥特
  "墨绿": [
    { name: "圣水", type: "consumable", cost: 25, description: "对吸血鬼/怨灵类敌人造成额外伤害，驱散诅咒", effect: "contamination-20", target: "通用", usesPerWorld: 2, flavor: "水在瓶子里自己旋转——它在找什么东西" },
    { name: "银制匕首", type: "equipment", cost: 30, description: "对狼人/吸血鬼造成穿透伤害，无视防御", effect: "barrierBoost", target: "夏彦", usesPerWorld: 3, flavor: "刀刃上刻着你读不出的铭文——夏彦说那是古拉丁语的'净化'" },
  ],
  // 荒野/枯黄
  "枯黄": [
    { name: "野兽诱饵", type: "consumable", cost: 15, description: "投掷后吸引附近怪物注意力，持续2轮", effect: "clue", target: "通用", usesPerWorld: 2, flavor: "一块还在滴血的生肉——但你闻不到它是什么动物的血" },
    { name: "攀岩钩", type: "equipment", cost: 20, description: "通过险要地形时自动判定成功", effect: "barrierBoost", target: "通用", usesPerWorld: 3, flavor: "钩子上有上一任主人的名字缩写——已经锈得看不清了" },
  ],
  // 青灰/都市废墟
  "青灰": [
    { name: "电子解锁器", type: "consumable", cost: 20, description: "破解电子锁/密码门，自动获取通行权限", effect: "clue", target: "通用", usesPerWorld: 2, flavor: "屏幕上的代码自动滚动——它在自言自语" },
    { name: "辐射药", type: "consumable", cost: 25, description: "抵御辐射区域伤害，持续5轮", effect: "contamination-15", target: "华生", usesPerWorld: 2, flavor: "药片是淡绿色的——和这个废墟里发光的霉菌同一个颜色" },
  ],
  // 深蓝/海洋
  "深蓝": [
    { name: "潜水面具", type: "equipment", cost: 20, description: "水下呼吸+抵御深渊水压，持续5轮", effect: "barrierBoost", target: "通用", usesPerWorld: 3, flavor: "面罩内侧有上一任主人的指甲划痕——三道" },
    { name: "声呐探测器", type: "consumable", cost: 25, description: "发出声呐脉冲，探测隐藏通道和潜伏威胁", effect: "clue", target: "通用", usesPerWorld: 2, flavor: "回波里混着什么东西的声音——不像是墙壁反射的" },
  ],
  // 深渊/黑暗
  "深渊": [
    { name: "微光孢子", type: "consumable", cost: 15, description: "撒出后附着在周围物体上发出微光，持续5轮", effect: "clue", target: "通用", usesPerWorld: 3, flavor: "孢子在你手心发热——它们活着，而且很兴奋" },
    { name: "虚空稳定器", type: "consumable", cost: 30, description: "稳定周围空间结构，阻止BOSS的位移/闪现能力3轮", effect: "frenzy-15", target: "夏彦", usesPerWorld: 1, flavor: "指针在疯狂旋转——不对，它根本没有指针" },
  ],
  // 赤铜/沙漠古墓
  "赤铜": [
    { name: "沙暴护符", type: "equipment", cost: 20, description: "免疫沙暴/热浪等环境伤害，持续3轮", effect: "spiritBlock", target: "华生", usesPerWorld: 2, flavor: "护符里的沙子一直在流动——像一个小小的沙漏，但沙子往上走" },
    { name: "古墓钥匙", type: "consumable", cost: 25, description: "打开一扇被封印的门，无需解谜", effect: "clue", target: "通用", usesPerWorld: 1, flavor: "钥匙齿会自动变形——它在适应锁孔的形状。你怎么知道它打开的会是门？" },
  ],
};

// Fixed base items — always available in every shop
const BASE_SHOP_ITEMS = ["shop-recovery", "shop-purify", "shop-amulet", "shop-frenzy-calmer"];

// Random pool items — randomly selected each shop refresh
const POOL_SHOP_ITEMS = ["shop-shield", "shop-clue", "shop-barrier", "shop-calibrator", "shop-spirit-stone", "shop-safezone", "shop-crystal", "shop-sync-boost"];

/**
 * Generate a dynamic shop catalog for the current world.
 * Mix of: fixed base items + random pool items + world-theme-specific items.
 */
export function generateDynamicShop() {
  const points = currentState?.points || 0;
  const catalog = [];

  // 1. Fixed base items (always available)
  for (const id of BASE_SHOP_ITEMS) {
    const template = SHOP_ITEMS.find(i => i.id === id);
    if (template) catalog.push({ ...template, affordable: points >= template.cost, category: "base" });
  }

  // 2. Random pool items (3-5 random)
  const shuffled = [...POOL_SHOP_ITEMS].sort(() => Math.random() - 0.5);
  const poolCount = 3 + Math.floor(Math.random() * 3); // 3-5
  for (let i = 0; i < poolCount && i < shuffled.length; i++) {
    const template = SHOP_ITEMS.find(t => t.id === shuffled[i]);
    if (template) catalog.push({ ...template, affordable: points >= template.cost, category: "random" });
  }

  // 3. World-theme-specific items (1-3)
  const theme = currentState?.world?.theme;
  if (theme) {
    const themeName = theme.name;
    const themedTemplates = THEMED_ITEM_TEMPLATES[themeName];
    if (themedTemplates) {
      const themeCount = 1 + Math.floor(Math.random() * themedTemplates.length); // 1~2
      const shuffledThemed = [...themedTemplates].sort(() => Math.random() - 0.5);
      for (let i = 0; i < Math.min(themeCount, shuffledThemed.length); i++) {
        const t = shuffledThemed[i];
        catalog.push({
          id: "shop-themed-" + t.name.replace(/\s/g, "-").toLowerCase(),
          name: t.name,
          type: t.type,
          cost: t.cost,
          description: t.description + (t.usesPerWorld ? ` [本副本限用${t.usesPerWorld}次]` : ""),
          effect: t.effect,
          target: t.target,
          affordable: points >= t.cost,
          category: "themed",
          usesPerWorld: t.usesPerWorld || 0,
          flavor: t.flavor || "",
        });
      }
    }
  }

  return catalog;
}

// Export for server.js
export { SHOP_ITEMS, THEMED_ITEM_TEMPLATES };

function createNewState(worldConfig) {
  const id = "sg-" + uuid().slice(0, 8);
  return {
    sessionId: id,
    status: "active",
    phase: "init", // init → door_select → exploring → boss_encounter → cleared
    world: worldConfig || null,
    terrorLevel: worldConfig?.terrorLevel || "normal",
    // ── 角色档案 ──
    playerProfile: {
      name: "华生",
      gender: "女",
      age: 24,
      identity: "A级向导",
      goldenFinger: "？？？",
      spiritAnimal: "白鹿",
    },
    xiayanProfile: {
      name: "夏彦",
      gender: "男",
      age: 24,
      identity: "变异哨兵(A级)",
      goldenFinger: "双精神体",
      spiritAnimals: ["德牧", "渡鸦"],
      activeSpirit: "德牧",
    },
    // ── 基础属性（随通关成长）──
    playerBaseStats: {
      生命: 100, 攻击: 60, 敏捷: 70, 抵抗: 60,
      体力: 100, 智力: 80, 幸运: 70,
    },
    xiayanBaseStats: {
      生命: 120, 攻击: 90, 敏捷: 85, 抵抗: 70,
      体力: 110, 智力: 75, 幸运: 50,
    },
    // ── 活跃效果（受伤/诅咒/buff）──
    activeEffects: [],
    // ── 哨兵失控值（感官过载积累）──
    sentinelFrenzy: 0,
    frenzyMode: "none", // none | frenzy(失控) | invite(华生邀请)
    // ── Runtime state ──
    player: {
      mentalState: 90,
      contamination: 0,
      position: "初始空间",
    },
    sentinel: {
      senseOverload: 5,
      barrierStrength: 95,
      syncRate: 85,
      position: "初始空间",
    },
    // Inventory: items purchased from shop or found in worlds
    inventory: [],
    // Warehouse: persistent storage across worlds (shop purchases, saved items)
    warehouse: [],
    // Items given to 夏彦 that he remembers and may use
    xiayanItems: [],
    // ── 月光神鹿进化系统 ──
    whiteDeerEvolved: false,      // 白鹿是否已进化为月光神鹿
    moonDeerReboundUsed: false,   // 本副本触底反弹是否已使用
    // ── 队友记忆 ──
    teammateMemory: [],           // [{ name, role, spiritAnimal, personality, lastSeen, status, notes }]
    // ── 已探索区域地图（连通的开放世界）──
    exploredWorlds: [],           // [{ name, theme, clearedAt }] 之前通关过的区域，地图上会标出来
    narrative: [],
    bossPleasureValue: 0,
    bossErosionValue: 0,
    // ── 月光神鹿 ──
    whiteDeerEvolved: false,
    moonDeerReboundUsed: false, // 重置每副本
    points: 0,
    fragments: 0,
    totalCleared: 0,
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function buildContextBlock(state) {
  // Build a compact context summary for the AI
  let ctx = "";
  ctx += `[当前状态] 阶段:${state.phase} | 同步率:${state.sentinel.syncRate}% | 感官过载:${state.sentinel.senseOverload}% | 精神污染:${state.player.contamination}% | 精神力:${state.player.mentalState}%\n`;
  if (state.world) {
    ctx += `[当前世界] ${state.world.name || "未知"} | ${state.world.description || ""} | 恐怖程度:${state.terrorLevel}\n`;
    if (state.world.theme) {
      ctx += `[世界氛围] ${state.world.theme.emoji} ${state.world.theme.name}色调 | 这个世界的光线和空气都染上了${state.world.theme.name}的质感\n`;
    }
  }
  if (state.world?.storyFrame) {
    const f = state.world.storyFrame;
    const revealed = state.world.cluesRevealed || 0;
    const total = (f.clues || []).length;
    ctx += `\n[剧情框架——本世界的真相与线索链（只有你知道，严禁直接向玩家剧透真相）]\n`;
    ctx += `真相：${f.truth || ""}\n`;
    ctx += `BOSS起源：${f.bossOrigin || ""}\n`;
    ctx += `通关条件：${f.winCondition || ""}\n`;
    ctx += `线索链（严格按顺序揭示，禁止跳）：\n`;
    (f.clues || []).forEach((c, i) => {
      const tag = i < revealed ? "已揭示" : "待揭示";
      ctx += `  ${i + 1}. ${c.name}【${tag}】${c.detail ? "—" + c.detail : ""}\n`;
    });
    if (revealed < total) {
      const next = f.clues[revealed];
      ctx += `本轮目标：沿着第${revealed + 1}条线索【${next?.name || ""}】推进，把玩家往真相再推一步。别另起炉灶，别跳去新线索。\n`;
    } else {
      ctx += `本轮目标：线索已揭示完——让真相浮出水面，引出BOSS。\n`;
    }
  }
  if (state.phase === "boss_encounter") {
    ctx += `[BOSS欢愉值] ${state.bossPleasureValue}%\n`;
  }
  ctx += bodyStateSummary(state);
  if (state.frenzyMode && state.frenzyMode !== "none") {
    ctx += `[失控模式] ${state.frenzyMode}\n`;
  }
  ctx += `[积分] ★${state.points} | 碎片:${state.fragments || 0} | 已通关:${state.totalCleared}个世界\n`;
  ctx += `[位置] 夏彦:${state.sentinel.position} | 华生:${state.player.position}\n`;
  // Inventory — items the player has
  if (state.inventory && state.inventory.length > 0) {
    ctx += `[背包物品] ${state.inventory.map(item => `${item.name}${item.equipped ? '(已装备)' : ''}`).join("、")}\n`;
  }
  // Warehouse — persistent items across worlds
  if (state.warehouse && state.warehouse.length > 0) {
    ctx += `[仓库物品] ${state.warehouse.map(item => `${item.name}（${item.type === "consumable" ? "消耗品" : "装备"}）`).join("、")}\n`;
    ctx += `【重要】仓库中的物品可以在任何时候取出使用——在副本探索中、BOSS战前、或安全屋休息时。\n`;
  }
  // Items given to 夏彦 — he remembers and may use these
  if (state.xiayanItems && state.xiayanItems.length > 0) {
    ctx += `[夏彦携带的物品] ${state.xiayanItems.map(item => `${item.name}（${item.source || "华生给的"}）`).join("、")}\n`;
    ctx += `【重要】以上是阿鹿给你的物品。你珍视它们——在合适的时机自然使用，而不是忘记它们的存在。\n`;
  }
  // Player RPG stats (persistent, grow with worlds cleared)
  if (state.playerBaseStats) {
    const s = state.playerBaseStats;
    ctx += `[华生属性] 生命:${s.生命} 攻击:${s.攻击} 敏捷:${s.敏捷} 抵抗:${s.抵抗} 体力:${s.体力} 智力:${s.智力} 幸运:${s.幸运}\n`;
  }
  if (state.xiayanBaseStats) {
    const s = state.xiayanBaseStats;
    ctx += `[夏彦属性] 生命:${s.生命} 攻击:${s.攻击} 敏捷:${s.敏捷} 抵抗:${s.抵抗} 体力:${s.体力} 智力:${s.智力} 幸运:${s.幸运}\n`;
  }
  // Active effects (debuffs/buffs)
  if (state.activeEffects && state.activeEffects.length > 0) {
    ctx += `[活跃效果] ${state.activeEffects.map(e => `${e.name}(${e.statAffected}${e.value > 0 ? "+" : ""}${e.value}, 剩余${e.turns}轮)`).join(" | ")}\n`;
  }
  // ── 队友记忆 ──
  if (state.teammateMemory && state.teammateMemory.length > 0) {
    ctx += `[队友记忆] 之前遇到过的幸存者：\n`;
    for (const m of state.teammateMemory) {
      ctx += `  - ${m.name}（${m.role || "未知"}，精神体:${m.spiritAnimal || "未知"}）· ${m.personality || ""} · 最后见到:${m.lastSeen || "未知"} · 状态:${m.status || "存活"}\n`;
    }
    ctx += `【重要】生成新的幸存者队伍时，随机从上述队友中拉人回来（更新其近况和状态），或创建新队友加入这个列表。再次遇到时夏彦和玩家应该认识他们——不要重新自我介绍。\n`;
  }
  // ── 已探索区域地图（连通的开放世界）──
  if (state.exploredWorlds && state.exploredWorlds.length > 0) {
    ctx += `[已探索区域] 你们之前通关过的区域（互相连通，标在地图上）：\n`;
    for (const w of state.exploredWorlds) {
      ctx += `  - ${w.name}${w.theme ? `（${w.theme}）` : ""}\n`;
    }
    ctx += `【重要】新的区域和这些已探索区域在地理/生态上相连——选区域时，新区域应该自然地从这些区域的边缘延伸出去，而不是完全无关的孤立世界。\n`;
  }
  return ctx;
}

function buildHistoryForAI(narrative, maxTurns) {
  // Build conversation history as alternating user/assistant messages.
  // Narration is plain prose now — no [旁白] markers, no separate xiayan.
  const recent = narrative.slice(-(maxTurns || 20));
  const messages = [];

  for (let i = 0; i < recent.length; i++) {
    const entry = recent[i];
    if (entry.role === "player") {
      messages.push({ role: "user", content: `阿鹿的行动：${entry.content}` });
    } else if (entry.role === "narration") {
      messages.push({ role: "assistant", content: entry.content });
    } else if (entry.role === "xiayan") {
      // Legacy — skip empty xiayan entries, include non-empty ones
      if (entry.content && entry.content.trim()) {
        messages.push({ role: "assistant", content: entry.content });
      }
    }
  }

  // Strip leading assistant entries — Claude API requires first message to be user.
  // The initial narration+xiayan from startSession is part of the current scene
  // context; the model has it from the state context block.
  while (messages.length > 0 && messages[0].role === "assistant") {
    messages.shift();
  }

  return messages.filter(m => m.content);
}

// ── 做爱/深度亲密场景判定 → 切企业按量强模型 ──
function detectIntimateScene(actionText) {
  if (!currentState) return false;
  const a = (actionText || "").toLowerCase();

  // 华生主动邀请/进行中的做爱关键词
  const intimateKw = /做爱|上床|要你|要我|进来|深入|结合|交合|缠绵|内射|高潮|骑上|坐上来|进去|发情|亲热|想要|吻遍|舔|口交/.test(a);

  // 夏彦失控值过高（安全屋）→ 迫切深度净化
  const frenzyUrgent = (currentState.sentinelFrenzy || 0) >= 50 && currentState.phase === "cleared";

  if (intimateKw || frenzyUrgent) {
    currentState.intimateActive = true;
  }

  // 结束做爱场景：明确结束词，或离开安全屋
  if (/睡了|休息|停下|够了|不要了|结束|别弄|不做了|起来|穿衣服/.test(a) || currentState.phase !== "cleared") {
    currentState.intimateActive = false;
  }

  return !!currentState.intimateActive;
}

// ── Public API ──

/**
 * Start a new game session
 */
export async function startSession(worldConfig) {
  // Archive current session if exists
  if (currentState && currentState.status === "active") {
    await archiveSession(currentState.sessionId);
  }

  currentState = createNewState(worldConfig);
  saveState();

  // Generate initial narration + Xia Yan opening
  const ctx = buildContextBlock(currentState);
  const userContent = `${ctx}

初始场景。夏彦和阿鹿刚从一场无法解释的坠落中醒来——躺在陌生房间的地板上。上一秒还在未名市街上走，下一秒就在这里。

房间约二十平米。铁架床、木桌、两把折叠椅、暖黄色壁灯。深灰色墙壁，没有窗户。空气静止但能呼吸。墙角堆着纸箱补给。一扇厚重铁门，关着。

【写作视角——铁则】
全程夏彦第三人称有限视角。用"他"或"夏彦"称夏彦，用"阿鹿"称华生。绝不使用"你"来称呼阿鹿。所有信息通过夏彦的眼睛、耳朵、皮肤来感知——他看到什么、听到什么、闻到什么、摸到什么、身体有什么反应。

【剧情要求】
两人是完全的普通人——不知道"哨兵""向导""深渊""精神体"这些概念。夏彦的反应：
- 第一反应确认阿鹿安全——检查她有没有受伤
- 用特工本能观察房间——门、墙壁、光源
- 注意到自己感官变得异常——能听到她心跳、闻到空气里没有的味道——但不理解为什么
- 全程警戒和保护她

【绝对禁止】
- 禁止精神体/动物影子/虚影/任何超自然视觉
- 禁止【系统】出现
- 禁止"不是...，是..."句式
- 禁止心理活动/情绪分析写入动作描写
- 禁止碎片单字成段（"白。""静。""冷。"）
- 本轮不生成【选项】

请生成初始场景。`;

  try {
    const reply = await askJiushi({
      model: "熊猫-特供-A-55-claude-opus-4.6",
      systemPrompt: SENTINEL_PROMPT,
      userContent,
      maxTokens: 3000,
      temperature: 0.5,
      timeoutMs: 120000,
    });

    // Parse narration and dialogue
    const parsed = parseReply(reply);
    currentState.narrative.push(
      { role: "narration", content: parsed.narration, timestamp: Date.now() },
    );
    if (parsed.xiayan) {
      currentState.narrative.push(
        { role: "xiayan", content: parsed.xiayan, timestamp: Date.now() }
      );
    }
    currentState.updatedAt = new Date().toISOString();
    saveState();
    saveSession(currentState.sessionId);

    return {
      sessionId: currentState.sessionId,
      state: getPublicState(),
      reply: { narration: parsed.narration, xiayan: parsed.xiayan, systemNotification: parsed.systemNotification, statChanges: parsed.statChanges, choices: parsed.choices },
    };
  } catch (e) {
    console.error("[sentinel-guide] startSession AI failed:", e.message);
    // Fallback without AI
    const fallback = {
      narration: "这是一个不大的房间。墙壁是深灰色的，没有窗户。一张床、一张桌子、两把椅子。一盏暖黄色的灯嵌在墙里——没有开关。空气是静止的，但能正常呼吸。房间只有一扇厚重的铁门，关着的。\n\n桌面上突然亮起一小块屏幕。光很暗，但在这个没有其他光源的房间里足够显眼。\n\n夏彦一只手还握着阿鹿的手腕，另一只手本能地挡在她身前。他在原地转了半圈——扫了门、墙壁、桌子、天花板，然后回到她脸上。\n\n\"你没事吧？有没有哪里受伤？\"\n\n他压低声音。\n\n\"这个房间……没有通风口，没有窗，但那扇门从里面打不开。\"",
      xiayan: "",
    };
    currentState.narrative.push(
      { role: "narration", content: fallback.narration, timestamp: Date.now() },
      { role: "xiayan", content: fallback.xiayan, timestamp: Date.now() }
    );
    currentState.updatedAt = new Date().toISOString();
    saveState();
    saveSession(currentState.sessionId);
    return {
      sessionId: currentState.sessionId,
      state: getPublicState(),
      reply: fallback,
    };
  }
}

/**
 * Process player action — advance the game
 */
export async function playerAction(actionText) {
  if (!currentState || currentState.status !== "active") {
    return { error: "No active game session" };
  }

  // Add player action to narrative (for timeline ordering)
  currentState.narrative.push(
    { role: "player", content: actionText, timestamp: Date.now() }
  );

  const ctx = buildContextBlock(currentState);

  // Build phase-specific instructions
  let phaseHint = "";
  if (currentState.phase === "init") {
    const roundNum = currentState._initRounds || 1;
    if (roundNum === 1) {
      phaseHint = `\n\n【第一轮——系统现身】\n\n夏彦和阿鹿在灰色安全屋醒来。两个普通人——被莫名其妙拖进了这个空间。阿鹿刚醒，说她头痛耳鸣。夏彦在帮她检查。\n\n【⚠ 格式铁则——系统对话必须用【系统】块】\n系统说的话单独成块，用【系统】包裹，与周围叙述空行隔开：\n\n德牧盯着屏幕，喉咙里发出很低的声音。\n\n【系统】\n啊。新来的。还活着呢——不错，至少比上一批开局就死了一个的强。\n\n光在屏幕上跳动了一下。夏彦把阿鹿往身后挡了挡。\n\n【系统】\n哦，已经开始了。护着她——很好。这种本能的保护欲待会儿会很好玩。\n\n───\n\n【⚠ 本轮只做这一件事】系统从屏幕上现身，介绍自己是谁、这里是Lustbound Abyss无限流世界（不同时空的人被拖进来、通关副本才能活下去）。系统语气：愉快的旁观者、嘴贱但不能说谎、享受看人挣扎。不要说哨兵向导、不要说精神体、不要觉醒。就聊。等阿鹿回应。\n\n【本轮禁止出现门和精神体】`;
    } else {
      phaseHint = `\n\n【系统对话中】系统已经自我介绍过了，也解释了这是Lustbound Abyss无限流世界。阿鹿可能在问问题，可能在和夏彦交流，也可能在跟系统说话。\n\n【系统的规则】\n- 不能说谎，规则问题必须准确回答。但不能透露副本具体内容、BOSS弱点、隐藏机制\n- 不能主动建议选哪个区域——只能说危险程度"偏高""一般""说不准"\n- 不能干预副本内的任何事。不能表露关心/担忧/恐惧——可以刻薄、不耐烦、嘲讽\n- 每次2-4句，不念说明书\n\n【系统对话必须用【系统】块包裹，与叙述空行隔开】\n\n【接下来的走向——由阿鹿的反应决定】\n- 如果阿鹿还在问系统问题→系统回答\n- 如果阿鹿说要开始/准备好了/门呢→系统说"终于。"然后1-2轮内展开区域地图\n- 如果阿鹿问为什么夏彦能听到她心跳/为什么自己头痛→系统可以提哨兵向导，做资质测试，觉醒精神体\n- 不要自己推进太快。等阿鹿的节奏。\n\n【重要】地图出现时用【系统】通知：\n【系统】\n区域通道已开启。地图上亮着的区域，选一个。祝你们死得愉快。`;
    }
    currentState._initRounds = roundNum + 1;
  } else if (currentState.phase === "door_select") {
    phaseHint = "\n\n区域地图已经在玩家面前。描述每个新区域的世界信息（和已探索区域怎么衔接），等待玩家选择。";
  } else if (currentState.phase === "exploring") {
    phaseHint = "\n\n玩家正在探索当前世界。紧凑推进场景——每轮至少一件实质性事件（新线索、新NPC、新威胁、新发现）。不要慢悠悠描写环境，2-3句定调后立刻推进。引入NPC或其他幸存者队伍，让世界感觉有人存在。【BOSS时机】6-10轮内必须推进到BOSS遭遇——线索收束/关键地点探索完/连续2-3轮无进展/华生精神力低于40或污染高于45时，立刻触发BOSS。不要让探索无限拖长。【NPC限制】每个NPC每轮最多3-5句话，线索给完就退场。禁止NPC长篇回忆独白。每轮必须有夏彦的行动和判断——他是主角不是评论员。";
  } else if (currentState.phase === "boss_encounter") {
    phaseHint = `\n\nBOSS战阶段。当前欢愉值:${currentState.bossPleasureValue}%。BOSS会根据欢愉值产生不同反应。继续推进场景。`;
  } else if (currentState.phase === "cleared") {
    currentState._safehouseRounds = (currentState._safehouseRounds || 0) + 1;
    const shRounds = currentState._safehouseRounds;
    if (shRounds === 1) {
      phaseHint = `\n\n【⚠ 刚回安全屋（第一轮休息）】\n\n这一轮做三件休息的事（只做这一次，下轮别重复）：\n1. 两人坐下来整理战利品分类（华生用/夏彦用），边整理边聊起某件东西是怎么拿到的\n2. 复盘刚才的副本——聊具体的点（某个机关、某个NPC、某个差点出事的瞬间），别泛泛说"真险"\n3. 商城已弹出，夏彦提醒一句即可（不替阿鹿做购物选择）\n\n夏彦先关心阿鹿的状态（精神力/污染值），语气里带着"差点失去她"的后怕。\n\n【⚠ 强制——系统级信息（结算/积分/战利品）必须用【系统】块，禁止写进旁白叙述。`;
    } else if (shRounds === 2) {
      phaseHint = `\n\n【安全屋休息（第二轮）——别再重复结算流程】\n\n整理/复盘/商城上一轮已经做过了，这一轮不要从头再说一遍。\n\n跟着阿鹿当下的状态自然走：她想温存就温存，想聊副本里某个具体的点就聊那个点，想安静待着就安静待着。夏彦可以自然流露"差点失去她"的黏人和后怕。商城只在阿鹿主动提购物时才继续。`;
    } else {
      phaseHint = `\n\n【安全屋休息（第${shRounds}轮）——禁止原地打转】\n\n结算/整理/复盘/购物前面都做过了，绝对不要再重复提。\n\n- 跟着阿鹿这轮的动作和情绪走，她说啥你接啥，接完往前走一步，别把上一轮说过的话换个说法再说一遍\n- 温存/亲密是流动的，不是固定流程——她的反应变了你就跟着变，别每轮都从"抱一下"重新开始\n- 想看下一扇门就偶尔自然提一句，别每轮都催\n- 每轮都要有新的东西，禁止复读`;
    }
  }

  // Exclude the last entry (current player action) from history to avoid
  // duplicate user messages — the action is already in userContent below
  const historyForAI = buildHistoryForAI(currentState.narrative.slice(0, -1), 15);
  // Ensure world has a theme
  if (!currentState.world?.theme) {
    currentState.world = currentState.world || {};
    currentState.world.theme = randomTheme();
    // Don't auto-advance from init — system dialogue needs to happen first
    if (currentState.phase === "door_select") {
      currentState.phase = "exploring";
    }
    console.log("[sentinel-guide] Theme assigned:", currentState.world.theme.name);
  }

  const userContent = `${ctx}${phaseHint}\n\n阿鹿的行动：${actionText}\n\n【输出格式——照这个写】\n\n✅ 正确（对话穿插在叙述里，不堆末尾）：\n\n夏彦撑起身体，手掌贴在地面上。冰凉的触感，水泥地。然后他听到了旁边的呼吸声。\n\n阿鹿就躺在他旁边不到半米的地方，侧着身，还没醒。夏彦立刻爬过去，扶住她肩膀。\n\n"阿鹿。"\n\n他手指在她肩膀上按了按——没有骨折的异常凸起，没有血迹。然后托住她后脑勺，指腹在头发里慢慢摸了一圈。\n\n"宝宝，能听到我说话吗？"\n\n她的呼吸是稳定的。夏彦低头看着她的脸，又轻轻拍了拍她脸颊。\n\n"醒醒。别怕，我在。"\n\n他抬起头，开始观察这个房间。\n\n───\n\n❌ 错误（对话堆在末尾——绝对禁止）：\n\n夏彦撑起身体，手掌贴在地面上。冰凉的触感，水泥地。阿鹿就躺在他旁边。他爬过去扶住她肩膀，检查了后脑勺，又拍了拍她脸颊。他叫了她的名字，告诉她别怕。\n\n"阿鹿。"\n"宝宝，能听到我说话吗？"\n"醒醒。"\n"别怕，我在。"\n\n───\n\n铁则：叙述和对话交替穿插。每段叙述后最多2句对话，然后必须切回叙述。禁止3句以上对话连在一起。禁止"不是...是..."。禁止写阿鹿的动作/回答。每段至少出现一次"夏彦"。\n\n【系统通知】关键线索/关键地点/重大危险时插入。4-6轮最多一次。\n\n【时间】每轮末尾输出游戏内时间与剩余时限（独立标记块，放在【选项】之前）：\n【时间】\n当前：XXX（游戏内时间，如"第三天·夜"或"农历七月十四·黄昏"）\n时限：剩余X天\n\n【选项】末尾3个建议行动：\n【选项】\n- 选项1\n- 选项2\n- 选项3`;

  try {
    // ── BOSS强制触发（代码层——不依赖AI自觉）──
  if (currentState.phase === "exploring") {
    currentState._exploreRounds = (currentState._exploreRounds || 0) + 1;
    const rounds = currentState._exploreRounds;
    const mentalLow = currentState.player.mentalState < 40;
    const contHigh = currentState.player.contamination > 45;
    const overloadHigh = currentState.sentinel.senseOverload > 70;
    const cluesRevealed = currentState.world?.cluesRevealed || 0;
    const storyReady = cluesRevealed >= 3;

    if (rounds >= 12 || (rounds >= 6 && storyReady) || (rounds >= 5 && (mentalLow || contHigh)) || overloadHigh) {
      currentState.phase = "boss_encounter";
      currentState.bossPleasureValue = Math.max(currentState.bossPleasureValue || 0, 10); // 初始欢愉值
      const reason = rounds >= 12 ? "探索已深入" : storyReady ? "线索收束" : mentalLow ? "华生精神力濒危" : contHigh ? "污染值过高" : "夏彦感官严重过载";
      console.log(`[sg:boss] 强制触发BOSS (${reason}, round ${rounds})`);
      phaseHint = `\n\n【⚠ BOSS强制触发——${reason}】BOSS已出现。当前欢愉值:${currentState.bossPleasureValue}%。描述BOSS的出现方式和形态。BOSS对阿鹿产生了不可抗拒的兴趣——欢愉值开始积累。`;
    }
  } else if (currentState.phase !== "exploring") {
    currentState._exploreRounds = 0; // 离开探索阶段就重置
  }

    // ── 月光鹿进化检测（关键词触发 + 自动触发）──
    if (!currentState.whiteDeerEvolved) {
      const keywordMatch = /月光|明月|星辰|神鹿|异化|进化|光晕|凝实/.test(actionText) && /鹿/.test(actionText);
      const autoTrigger = currentState.player.mentalState <= 25 || currentState.player.contamination >= 60;
      if (keywordMatch || autoTrigger) {
        currentState.whiteDeerEvolved = true;
        currentState.player.mentalState = 100; // 进化瞬间精神力补满
        currentState.player.contamination = Math.max(0, currentState.player.contamination - 40);
        currentState.sentinelFrenzy = Math.max(0, (currentState.sentinelFrenzy || 0) - 30);
        currentState.moonDeerReboundUsed = false;
        console.log(`[sg:moondeer] 月光鹿进化为月光神鹿！(trigger: ${keywordMatch ? 'keyword' : 'auto-临界值'})`);
      }
    }

    // Capture state BEFORE AI processing for delta
    const before = {
      syncRate: currentState.sentinel.syncRate,
      senseOverload: currentState.sentinel.senseOverload,
      mentalState: currentState.player.mentalState,
      contamination: currentState.player.contamination,
      sentinelFrenzy: currentState.sentinelFrenzy || 0,
      bossPleasureValue: currentState.bossPleasureValue || 0,
    };

    // ── 做爱/深度亲密场景 → 切企业按量（强模型，描写更深）──
    const intimateScene = detectIntimateScene(actionText);
    const model = intimateScene ? "熊猫-特供-A-55-claude-opus-4.6" : "熊猫-特供-A-55-claude-opus-4.6";

    const reply = await askJiushi({
      model,
      systemPrompt: SENTINEL_PROMPT,
      userContent,
      history: historyForAI,
      maxTokens: 8000,
    });

    const parsed = parseReply(reply);

    // ── 更新时间/时限 ──
    if (parsed.timeLabel && currentState.world) currentState.world.timeLabel = parsed.timeLabel;
    if (parsed.remainingTime && currentState.world) currentState.world.remainingTime = parsed.remainingTime;

    // ── 线索揭示追踪：从【系统】通知里的🔑/关键线索/线索收束判断，递增进度 ──
    if (currentState.world?.storyFrame && parsed.systemNotification &&
        /🔑|关键线索|线索收束|重要线索|线索开始/.test(parsed.systemNotification)) {
      const total = (currentState.world.storyFrame.clues || []).length;
      currentState.world.cluesRevealed = Math.min((currentState.world.cluesRevealed || 0) + 1, total);
      console.log(`[sg:clue] 线索揭示 → ${currentState.world.cluesRevealed}/${total}`);
    }

    // Update state based on reply content
    const settlement = updateStateFromReply(parsed);

    // 欢愉值兜底：BOSS阶段若本轮没涨（AI没写更高的数字），代码自动涨，保证只增不减
    if (currentState.phase === "boss_encounter" && (currentState.bossPleasureValue || 0) <= (before.bossPleasureValue || 0)) {
      const base = 3 + Math.floor(Math.random() * 6); // +3~8
      currentState.bossPleasureValue = Math.min(100, (before.bossPleasureValue || 0) + base);
      console.log(`[sg:pleasure] 代码兜底涨欢愉值 → ${currentState.bossPleasureValue}%`);
    }

    // Compute stat deltas
    const after = {
      syncRate: currentState.sentinel.syncRate,
      senseOverload: currentState.sentinel.senseOverload,
      mentalState: currentState.player.mentalState,
      contamination: currentState.player.contamination,
      sentinelFrenzy: currentState.sentinelFrenzy || 0,
      bossPleasureValue: currentState.bossPleasureValue || 0,
    };
    const statUpdates = [];
    const labels = { syncRate: "同步率", senseOverload: "感官负荷", mentalState: "精神力", contamination: "精神污染", sentinelFrenzy: "失控值", bossPleasureValue: "欢愉值" };
    for (const [key, label] of Object.entries(labels)) {
      const oldV = before[key];
      const newV = after[key];
      if (oldV !== newV) {
        statUpdates.push({ label, from: oldV, to: newV, delta: newV - oldV });
      }
    }
    if (statUpdates.length > 0) {
      console.log("[sg:stats] delta:", statUpdates.map(u => `${u.label}:${u.from}→${u.to}`).join(", "));
    }

    // 用服务端净变化重建【数值变化】块——保证蓝块、右栏、左栏三者数值一致
    // （AI 写的 delta 会被月光鹿被动等自动机制偏移，不能直接用原始文本）
    const reconciledStatChanges = statUpdates.length > 0
      ? statUpdates.map(u => `${u.label}：${u.delta > 0 ? "+" : ""}${u.delta}`).join("\n")
      : "";

    currentState.narrative.push(
      { role: "narration", content: parsed.narration, timestamp: Date.now() },
    );
    if (parsed.xiayan) {
      currentState.narrative.push(
        { role: "xiayan", content: parsed.xiayan, timestamp: Date.now() }
      );
    }
    currentState.updatedAt = new Date().toISOString();
    saveState();
    saveSession(currentState.sessionId);

    // 结算后注入真实积分/副本数——保留 AI 的系统语气通知，只补真实数字
    let finalSystemNotification = parsed.systemNotification;
    if (settlement && settlement.settled) {
      const realInfo = `积分 +${settlement.pointsEarned}（当前 ★${settlement.totalPoints}）\n已通关 ${settlement.totalCleared} 个世界`;
      finalSystemNotification = (finalSystemNotification && finalSystemNotification.trim())
        ? `${finalSystemNotification.trim()}\n${realInfo}`
        : `恭喜通关。可惜——没有全部死光。\n${realInfo}`;
    }

    return {
      state: getPublicState(),
      reply: { narration: parsed.narration, xiayan: parsed.xiayan, systemNotification: finalSystemNotification, statChanges: reconciledStatChanges, statUpdates, choices: parsed.choices },
      settlement: settlement || undefined,
    };
  } catch (e) {
    console.error("[sentinel-guide] playerAction AI failed:", e.message);
    return { error: "AI generation failed, please try again" };
  }
}

/**
 * Rewind to a specific turn and regenerate from there.
 * @param {number} turnIndex - 0-based index of the turn to regenerate from
 * @param {string} actionText - the player's original action text for that turn
 */
export async function rewindToTurn(turnIndex, actionText) {
  if (!currentState || currentState.status !== "active") {
    return { error: "No active game session" };
  }

  // Count player actions in the narrative to find the truncation point
  let playerActionCount = 0;
  let truncateAt = currentState.narrative.length;

  for (let i = 0; i < currentState.narrative.length; i++) {
    if (currentState.narrative[i].role === "player") {
      if (playerActionCount === turnIndex) {
        truncateAt = i;
        break;
      }
      playerActionCount++;
    }
  }

  if (truncateAt === currentState.narrative.length) {
    return { error: `Turn index ${turnIndex} out of range (found ${playerActionCount} player actions)` };
  }

  // Truncate narrative to just before the target turn
  const discarded = currentState.narrative.slice(truncateAt);
  currentState.narrative = currentState.narrative.slice(0, truncateAt);

  // ── 恢复 state 到副本内状态，避免 cleared + 副本中期叙述的混乱 ──
  if (currentState.phase === "cleared" || currentState.phase === "door_select") {
    currentState.phase = "exploring";
    currentState.bossPleasureValue = 0;
    currentState._exploreRounds = 0;
    console.log(`[sg:rewind] phase 恢复为 exploring（原 phase 为 cleared/door_select）`);
  }

  console.log(`[sg:rewind] 回退到第${turnIndex}轮，丢弃${discarded.length}条叙事（${discarded.filter(e => e.role === "player").length}个玩家行动）`);

  saveState();
  saveSession(currentState.sessionId);

  // Re-generate from this turn's action
  return await playerAction(actionText);
}

/**
 * Generate the five doors for world selection
 */
export async function generateDoors(terrorLevel) {
  if (!currentState) return { error: "No active game session" };

  currentState.phase = "door_select";
  currentState.terrorLevel = terrorLevel || currentState.terrorLevel || "normal";
  if (!currentState.world) {
    currentState.world = {};
  }
  saveState();

  const ctx = buildContextBlock(currentState);
  const historyForAI = buildHistoryForAI(currentState.narrative, 10);
  const userContent = `${ctx}\n\n请在安全屋外展开一张区域地图。已探索过的区域标在地图上（暗色），相邻的未探索区域亮着。每个新区域需要包含：\n- 区域名称和地理方位（和已探索区域怎么衔接——在东边/南边/沿某条路/穿过某片荒原）\n- 区域的世界观和事件背景（2-3句）\n- 可能出现的NPC类型\n- 区域的风格/生态（中式/西式/荒野/都市废墟/未知异境等）\n- 恐怖程度保持为"${currentState.terrorLevel}"\n\n用自然散文描述地图展开的场景，夏彦用哨兵五感感知每个区域的气息。对话穿插在叙述中。`;

  try {
    const reply = await askJiushi({
      model: "熊猫-特供-A-55-claude-opus-4.6",
      systemPrompt: SENTINEL_PROMPT,
      userContent,
      history: historyForAI,
      maxTokens: 2000,
      temperature: 0.8,
      timeoutMs: 120000,
    });

    const parsed = parseReply(reply);
    currentState.narrative.push(
      { role: "narration", content: parsed.narration, timestamp: Date.now() },
    );
    if (parsed.xiayan) {
      currentState.narrative.push(
        { role: "xiayan", content: parsed.xiayan, timestamp: Date.now() }
      );
    }
    currentState.updatedAt = new Date().toISOString();
    saveState();
    saveSession(currentState.sessionId);

    return {
      state: getPublicState(),
      reply: { narration: parsed.narration, xiayan: parsed.xiayan, systemNotification: parsed.systemNotification, statChanges: parsed.statChanges, choices: parsed.choices },
    };
  } catch (e) {
    console.error("[sentinel-guide] generateDoors AI failed:", e.message);
    return { error: "Door generation failed, please try again" };
  }
}

/**
 * Select a world and enter it
 */
export async function selectWorld(worldDescription) {
  if (!currentState) return { error: "No active game session" };

  currentState.phase = "exploring";
  currentState.world = currentState.world || {};
  currentState.world.name = worldDescription;
  currentState.world.enteredAt = new Date().toISOString();
  // Assign a random theme to this world (unless re-entering an existing themed world)
  if (!currentState.world.theme) {
    currentState.world.theme = randomTheme();
    console.log("[sentinel-guide] World theme:", currentState.world.theme.name);
  }
  currentState.player.position = worldDescription + "·入口";
  currentState.sentinel.position = worldDescription + "·入口";
  currentState.world.cluesRevealed = 0;

  // ── 生成剧情骨架（真相+线索链）——让这个世界有一条贯穿始终的主线 ──
  if (!currentState.world.storyFrame) {
    currentState.world.storyFrame = await generateStoryFrame(
      worldDescription,
      currentState.terrorLevel,
      currentState.world.theme?.name
    );
  }
  saveState();

  const ctx = buildContextBlock(currentState);
  const historyForAI = buildHistoryForAI(currentState.narrative, 10);
  const userContent = `${ctx}\n\n玩家选择了"${worldDescription}"这扇门，推门而入。\n\n【重要——你必须这样输出】推门进入新世界后，先用自然散文描述环境（用角色的眼睛看，不堆形容词），然后插入【系统】通知块：\n\n【系统】\n副本名称 + 世界观背景简介（2-3句） + 基础规则提示（如果有特殊规则的话）。系统语气恶劣但不失信息准确性。\n\n【铁则】\n- 画面感优先：不写"这个世界是一个XX风格的XX"，用角色的五感来感受——看到的、闻到的、听到的\n- 系统通知必须出现，不要跳过\n- 禁止大段景物描写——2-3句环境定调后立刻推进剧情\n- 【剧情衔接】本世界的真相和线索链已经在[剧情框架]里。你的开场描写要契合这个真相（场景细节可以暗示，但严禁直接说出真相或剧透）。开场只定调、不揭底。\n\n【时间】开场就定下这个世界的初始时间与时限（独立标记块，放在正文末尾）：\n【时间】\n当前：XXX（初始时间，如"农历七月十四·黄昏"或"第一夜·子时"）\n时限：剩余15天`;

  try {
    const reply = await askJiushi({
      model: "熊猫-特供-A-55-claude-opus-4.6",
      systemPrompt: SENTINEL_PROMPT,
      userContent,
      history: historyForAI,
      maxTokens: 4000,
      temperature: 0.7,
      timeoutMs: 120000,
    });

    const parsed = parseReply(reply);
    if (parsed.timeLabel && currentState.world) currentState.world.timeLabel = parsed.timeLabel;
    if (parsed.remainingTime && currentState.world) currentState.world.remainingTime = parsed.remainingTime;
    currentState.narrative.push(
      { role: "narration", content: parsed.narration, timestamp: Date.now() },
    );
    if (parsed.xiayan) {
      currentState.narrative.push(
        { role: "xiayan", content: parsed.xiayan, timestamp: Date.now() }
      );
    }
    currentState.updatedAt = new Date().toISOString();
    saveState();
    saveSession(currentState.sessionId);

    return {
      state: getPublicState(),
      reply: { narration: parsed.narration, xiayan: parsed.xiayan, systemNotification: parsed.systemNotification, statChanges: parsed.statChanges, choices: parsed.choices },
    };
  } catch (e) {
    console.error("[sentinel-guide] selectWorld AI failed:", e.message);
    return { error: "World entry failed, please try again" };
  }
}

/**
 * Clear current world (BOSS defeated) and grant points
 */
export async function clearWorld(pointsEarned) {
  if (!currentState) return { error: "No active game session" };

  const pts = pointsEarned || Math.floor(Math.random() * 50) + 30;
  currentState.phase = "cleared";
  currentState._safehouseRounds = 0;
  currentState.points += pts;
  currentState.totalCleared += 1;
  currentState.bossPleasureValue = 0;

  // 记录已探索区域（连通的开放世界：通关的区域标在地图上，之后的世界和它们衔接）
  if (currentState.world?.name) {
    if (!currentState.exploredWorlds) currentState.exploredWorlds = [];
    if (!currentState.exploredWorlds.some(w => w.name === currentState.world.name)) {
      currentState.exploredWorlds.push({
        name: currentState.world.name,
        theme: currentState.world.theme?.name || "",
        clearedAt: new Date().toISOString(),
      });
    }
  }

  // ── Growth: stats improve with worlds cleared ──
  applyGrowth(currentState);

  // ── Random debuff from story events ──
  const newDebuff = rollDebuff(currentState);
  if (newDebuff) {
    if (!currentState.activeEffects) currentState.activeEffects = [];
    currentState.activeEffects.push(newDebuff);
    console.log("[sg:growth] Debuff applied:", newDebuff.name);
  }

  saveState();
  saveSession(currentState.sessionId);

  // Archive completed session
  await archiveSession(currentState.sessionId);

  // Generate settlement: classify collected items
  const worldLoot = (currentState.inventory || []).filter(item => !item.fromWarehouse);
  const settlementItems = worldLoot.map(item => ({
    ...item,
    suggestedOwner: item.type === "weapon" || item.type === "equipment" && (item.description || "").includes("哨兵") ? "夏彦" : "华生",
  }));

  // Build shop catalog for this settlement
  const shopCatalog = generateDynamicShop();

  return {
    state: getPublicState(),
    pointsEarned: pts,
    totalPoints: currentState.points,
    totalCleared: currentState.totalCleared,
    growth: currentState.totalCleared,
    settlement: {
      worldLoot: settlementItems,
      newDebuff,
      shopCatalog,
      warehouse: currentState.warehouse || [],
    },
  };
}

// ── Growth & Debuff System ──

const STAT_NAMES = ["生命", "攻击", "敏捷", "抵抗", "体力", "智力", "幸运"];

const DEBUFF_POOL = [
  { name: "感官后遗症", statAffected: "敏捷", value: -8, source: "BOSS精神力残留", turns: 4 },
  { name: "精神污染残留", statAffected: "智力", value: -5, source: "副本精神攻击", turns: 3 },
  { name: "轻度内伤", statAffected: "生命", value: -10, source: "战斗中受伤", turns: 5 },
  { name: "诅咒印记", statAffected: "幸运", value: -8, source: "BOSS临死诅咒", turns: 4 },
  { name: "体力透支", statAffected: "体力", value: -8, source: "长时间战斗疲劳", turns: 3 },
  { name: "防御破损", statAffected: "抵抗", value: -6, source: "装备耐久耗损", turns: 4 },
  { name: "感官过载残留", statAffected: "攻击", value: -5, source: "哨兵感官负荷扩散", turns: 3 },
];

function applyGrowth(state) {
  if (!state.playerBaseStats) state.playerBaseStats = { 生命:100, 攻击:60, 敏捷:70, 抵抗:60, 体力:100, 智力:80, 幸运:70 };
  if (!state.xiayanBaseStats) state.xiayanBaseStats = { 生命:120, 攻击:90, 敏捷:85, 抵抗:70, 体力:110, 智力:75, 幸运:50 };

  // Each character gets 2 random stats boosted by 2-5
  const pickAndGrow = (stats) => {
    const shuffled = [...STAT_NAMES].sort(() => Math.random() - 0.5);
    for (let i = 0; i < 2; i++) {
      const gain = 2 + Math.floor(Math.random() * 4); // 2~5
      stats[shuffled[i]] += gain;
    }
  };

  pickAndGrow(state.playerBaseStats);
  pickAndGrow(state.xiayanBaseStats);
  console.log("[sg:growth] World cleared! Total:", state.totalCleared,
    "Player:", JSON.stringify(state.playerBaseStats),
    "Xiayan:", JSON.stringify(state.xiayanBaseStats));
}

function rollDebuff(state) {
  // 60% chance of a debuff after boss encounter
  if (Math.random() < 0.4) return null;
  const template = DEBUFF_POOL[Math.floor(Math.random() * DEBUFF_POOL.length)];
  return {
    id: "eff-" + uuid().slice(0, 6),
    ...template,
    type: "debuff",
    acquiredAt: new Date().toISOString(),
  };
}

/**
 * Continue to next world — reset world state but keep points/cleared count
 */
export async function continueToNext() {
  if (!currentState) return { error: "No active game session" };

  const oldPoints = currentState.points;
  const oldFragments = currentState.fragments || 0;
  const oldCleared = currentState.totalCleared;
  const oldTerror = currentState.terrorLevel;
  const oldInventory = currentState.inventory || [];
  const oldWarehouse = currentState.warehouse || [];
  const oldXiayanItems = currentState.xiayanItems || [];
  // Carry over persistent stats
  const oldPlayerBaseStats = currentState.playerBaseStats ? { ...currentState.playerBaseStats } : null;
  const oldXiayanBaseStats = currentState.xiayanBaseStats ? { ...currentState.xiayanBaseStats } : null;
  const oldPlayerProfile = currentState.playerProfile ? { ...currentState.playerProfile } : null;
  const oldXiayanProfile = currentState.xiayanProfile ? { ...currentState.xiayanProfile } : null;
  const oldPlayTime = currentState.playTimeMinutes || 0;
  const oldActiveEffects = currentState.activeEffects ? [...currentState.activeEffects] : [];
  const oldWhiteDeerEvolved = currentState.whiteDeerEvolved || false;
  const oldTeammateMemory = currentState.teammateMemory || [];
  const oldExploredWorlds = currentState.exploredWorlds || [];

  // Archive old session
  await archiveSession(currentState.sessionId);

  // Create new session with carried-over stats
  currentState = createNewState(null);
  currentState.points = oldPoints;
  currentState.fragments = oldFragments;
  currentState.totalCleared = oldCleared;
  currentState.terrorLevel = oldTerror;
  currentState.inventory = oldInventory;
  currentState.warehouse = oldWarehouse;
  currentState.xiayanItems = oldXiayanItems;
  if (oldPlayerBaseStats) currentState.playerBaseStats = oldPlayerBaseStats;
  if (oldXiayanBaseStats) currentState.xiayanBaseStats = oldXiayanBaseStats;
  if (oldPlayerProfile) currentState.playerProfile = oldPlayerProfile;
  if (oldXiayanProfile) currentState.xiayanProfile = oldXiayanProfile;
  currentState.playTimeMinutes = oldPlayTime;
  currentState.activeEffects = oldActiveEffects;
  currentState.whiteDeerEvolved = oldWhiteDeerEvolved;
  currentState.teammateMemory = oldTeammateMemory;
  currentState.exploredWorlds = oldExploredWorlds;
  currentState.sentinelFrenzy = currentState.sentinelFrenzy || 0;
  saveState();

  return generateDoors(oldTerror);
}

/**
 * Manually update game state (for the "update" button)
 */
export function refreshState(partial) {
  if (!currentState) return null;

  if (partial) {
    if (partial.player) Object.assign(currentState.player, partial.player);
    if (partial.sentinel) Object.assign(currentState.sentinel, partial.sentinel);
    if (partial.phase) currentState.phase = partial.phase;
    if (partial.bossPleasureValue !== undefined) currentState.bossPleasureValue = partial.bossPleasureValue;
  }

  currentState.updatedAt = new Date().toISOString();
  saveState();
  saveSession(currentState.sessionId);
  return getPublicState();
}

// ── Inventory management ──

/**
 * Add an item to player's inventory (from shop purchase or world discovery)
 */
export function addItem(item) {
  if (!currentState) return { error: "No active game session" };
  if (!currentState.inventory) currentState.inventory = [];

  const newItem = {
    id: "item-" + uuid().slice(0, 6),
    name: item.name,
    type: item.type || "misc", // weapon, equipment, consumable, misc
    description: item.description || "",
    equipped: false,
    acquiredAt: new Date().toISOString(),
    cost: item.cost || 0,
    stats: item.stats || null, // optional stat bonuses
  };

  currentState.inventory.push(newItem);
  if (item.cost) {
    currentState.points = Math.max(0, currentState.points - item.cost);
  }
  saveState();
  saveSession(currentState.sessionId);
  return { item: newItem, points: currentState.points };
}

/**
 * Give an item from inventory to Xia Yan — he remembers and may use it later
 */
/**
 * Buy an item and give it directly to 夏彦 (skips warehouse/inventory)
 */
export function buyForXiayan(shopItemId) {
  const bought = purchaseItem(shopItemId);
  if (bought.error) return bought;
  const withdrawn = withdrawFromWarehouse(bought.item.id);
  if (withdrawn.error) return withdrawn;
  return giveItemToXiayan(withdrawn.item.id);
}

export function giveItemToXiayan(itemId) {
  if (!currentState) return { error: "No active game session" };
  if (!currentState.inventory) currentState.inventory = [];
  if (!currentState.xiayanItems) currentState.xiayanItems = [];

  const idx = currentState.inventory.findIndex(item => item.id === itemId);
  if (idx === -1) return { error: "Item not found in inventory" };

  const [item] = currentState.inventory.splice(idx, 1);
  const xiayanItem = {
    ...item,
    givenAt: new Date().toISOString(),
    source: "华生赠送",
    usedInWorld: null, // set when he uses it
  };
  currentState.xiayanItems.push(xiayanItem);
  saveState();
  saveSession(currentState.sessionId);
  return { item: xiayanItem, inventory: currentState.inventory, xiayanItems: currentState.xiayanItems };
}

/**
 * Mark an item in 夏彦's possession as used (e.g., he used the weapon in battle)
 */
export function useXiayanItem(itemId, worldName) {
  if (!currentState || !currentState.xiayanItems) return { error: "No active game session" };
  const item = currentState.xiayanItems.find(i => i.id === itemId);
  if (!item) return { error: "Item not found" };
  item.usedInWorld = worldName || currentState.world?.name || "未知世界";
  item.usedAt = new Date().toISOString();
  saveState();
  saveSession(currentState.sessionId);
  return { item };
}

/**
 * Remove an item from inventory
 */
export function removeItem(itemId) {
  if (!currentState || !currentState.inventory) return { error: "No active game session" };
  const idx = currentState.inventory.findIndex(item => item.id === itemId);
  if (idx === -1) return { error: "Item not found" };
  currentState.inventory.splice(idx, 1);
  saveState();
  saveSession(currentState.sessionId);
  return { inventory: currentState.inventory };
}

/**
 * Equip/unequip an item from inventory
 */
export function toggleEquipItem(itemId) {
  if (!currentState || !currentState.inventory) return { error: "No active game session" };
  const item = currentState.inventory.find(i => i.id === itemId);
  if (!item) return { error: "Item not found" };
  item.equipped = !item.equipped;
  saveState();
  saveSession(currentState.sessionId);
  return { item };
}

// ── 系统商城 & 仓库管理 ──

/**
 * Get all shop items (with availability check based on current points)
 */
export function getShopItems() {
  const points = currentState?.points || 0;
  return SHOP_ITEMS.map(item => ({
    ...item,
    affordable: points >= item.cost,
  }));
}

/**
 * Purchase an item from the shop → goes to warehouse
 */
export function purchaseItem(shopItemId) {
  if (!currentState) return { error: "No active game session" };
  if (!currentState.warehouse) currentState.warehouse = [];

  const template = SHOP_ITEMS.find(i => i.id === shopItemId);
  if (!template) return { error: "Item not found in shop" };

  if (currentState.points < template.cost) {
    return { error: "Not enough points", need: template.cost, have: currentState.points };
  }

  currentState.points -= template.cost;

  const newItem = {
    id: "wh-" + uuid().slice(0, 6),
    shopId: template.id,
    name: template.name,
    type: template.type,
    description: template.description,
    effect: template.effect,
    target: template.target,
    cost: template.cost,
    purchasedAt: new Date().toISOString(),
    used: false,
  };

  currentState.warehouse.push(newItem);
  saveState();
  saveSession(currentState.sessionId);

  return { item: newItem, points: currentState.points, warehouse: currentState.warehouse };
}

/**
 * Withdraw an item from warehouse to inventory (for use in current world)
 */
export function withdrawFromWarehouse(warehouseItemId) {
  if (!currentState) return { error: "No active game session" };
  if (!currentState.warehouse) return { error: "Warehouse is empty" };
  if (!currentState.inventory) currentState.inventory = [];

  const idx = currentState.warehouse.findIndex(item => item.id === warehouseItemId);
  if (idx === -1) return { error: "Item not found in warehouse" };

  const [item] = currentState.warehouse.splice(idx, 1);
  const invItem = {
    ...item,
    id: "item-" + uuid().slice(0, 6),
    equipped: false,
    fromWarehouse: true,
    warehouseId: item.id,
  };
  currentState.inventory.push(invItem);
  saveState();
  saveSession(currentState.sessionId);
  return { item: invItem, inventory: currentState.inventory, warehouse: currentState.warehouse };
}

/**
 * Use a warehouse item directly (consume without withdrawing to inventory first)
 */
export function useWarehouseItem(warehouseItemId) {
  if (!currentState) return { error: "No active game session" };
  if (!currentState.warehouse) return { error: "Warehouse is empty" };

  const idx = currentState.warehouse.findIndex(item => item.id === warehouseItemId);
  if (idx === -1) return { error: "Item not found in warehouse" };

  const item = currentState.warehouse[idx];

  // Apply immediate effects for consumables
  if (item.type === "consumable" && item.effect) {
    applyItemEffect(currentState, item.effect);
  }

  // Consumables are consumed, equipment stays (marked as used)
  if (item.type === "consumable") {
    currentState.warehouse.splice(idx, 1);
  } else {
    item.used = true;
    item.usedAt = new Date().toISOString();
  }

  saveState();
  saveSession(currentState.sessionId);
  return { item, warehouse: currentState.warehouse, state: getPublicState() };
}

/**
 * Deposit an inventory item to warehouse for safekeeping
 */
export function depositToWarehouse(inventoryItemId) {
  if (!currentState) return { error: "No active game session" };
  if (!currentState.inventory) return { error: "Inventory is empty" };
  if (!currentState.warehouse) currentState.warehouse = [];

  const idx = currentState.inventory.findIndex(item => item.id === inventoryItemId);
  if (idx === -1) return { error: "Item not found in inventory" };

  const [item] = currentState.inventory.splice(idx, 1);
  item.depositedAt = new Date().toISOString();
  currentState.warehouse.push(item);
  saveState();
  saveSession(currentState.sessionId);
  return { item, inventory: currentState.inventory, warehouse: currentState.warehouse };
}

function applyItemEffect(state, effectStr) {
  if (!effectStr || !state) return;
  const parts = effectStr.split(",");
  for (const part of parts) {
    const [key, valStr] = part.split(/[+=-]/);
    const val = parseInt(valStr);
    if (isNaN(val)) continue;

    if (key === "mentalState" || key === "精神力") state.player.mentalState = Math.min(100, state.player.mentalState + val);
    else if (key === "senseOverload" || key === "过载") state.sentinel.senseOverload = Math.max(0, state.sentinel.senseOverload + val);
    else if (key === "contamination" || key === "污染") state.player.contamination = Math.max(0, state.player.contamination + val);
    else if (key === "frenzy" || key === "失控") state.sentinelFrenzy = Math.max(0, (state.sentinelFrenzy || 0) + val);
    else if (key === "syncRate" || key === "同步") state.sentinel.syncRate = Math.max(10, Math.min(100, state.sentinel.syncRate + val));
  }
}

/**
 * Get current public state (safe for client)
 */
export function resetAllState() {
  currentState = null;
  // Also wipe all session files
  try {
    if (fs.existsSync(SESSIONS_DIR)) {
      for (const f of fs.readdirSync(SESSIONS_DIR).filter(f => f.endsWith(".json"))) {
        fs.unlinkSync(path.join(SESSIONS_DIR, f));
      }
    }
    if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);
    if (fs.existsSync(INDEX_FILE)) fs.unlinkSync(INDEX_FILE);
    sessionsIndex = [];
  } catch (e) {
    console.error("[sg] resetAllState file cleanup:", e.message);
  }
}

export function getPublicState() {
  if (!currentState) return null;
  return {
    sessionId: currentState.sessionId,
    status: currentState.status,
    phase: currentState.phase,
    world: currentState.world,
    terrorLevel: currentState.terrorLevel,
    player: {
      ...currentState.player,
      stats: currentState.playerBaseStats || currentState.player?.stats || { 生命: 100, 攻击: 60, 敏捷: 70, 抵抗: 60, 体力: 100, 智力: 80, 幸运: 70 },
    },
    sentinel: {
      ...currentState.sentinel,
      stats: currentState.xiayanBaseStats || currentState.sentinel?.stats || { 生命: 120, 攻击: 90, 敏捷: 85, 抵抗: 70, 体力: 110, 智力: 75, 幸运: 50 },
    },
    playerBaseStats: currentState.playerBaseStats ? { ...currentState.playerBaseStats } : null,
    xiayanBaseStats: currentState.xiayanBaseStats ? { ...currentState.xiayanBaseStats } : null,
    playerProfile: currentState.playerProfile || null,
    xiayanProfile: currentState.xiayanProfile || null,
    activeEffects: currentState.activeEffects || [],
    bossPleasureValue: currentState.bossPleasureValue,
    sentinelFrenzy: currentState.sentinelFrenzy || 0,
    frenzyMode: currentState.frenzyMode || "none",
    points: currentState.points,
    fragments: currentState.fragments || 0,
    totalCleared: currentState.totalCleared,
    playTimeMinutes: currentState.playTimeMinutes || 0,
    inventory: currentState.inventory || [],
    warehouse: currentState.warehouse || [],
    xiayanItems: currentState.xiayanItems || [],
    whiteDeerEvolved: currentState.whiteDeerEvolved || false,
    moonDeerReboundUsed: currentState.moonDeerReboundUsed || false,
    startedAt: currentState.startedAt,
    updatedAt: currentState.updatedAt,
    narrativeLength: currentState.narrative.length,
    narrative: (currentState.narrative || []).slice(-50),
  };
}

/**
 * Get full narrative history for a session
 */
export function getHistory(sessionId) {
  const sid = sessionId || currentState?.sessionId;
  if (!sid) return [];

  // Try current state first
  if (currentState && currentState.sessionId === sid) {
    return currentState.narrative;
  }

  // Try loading from disk
  const file = path.join(SESSIONS_DIR, `${sid}.json`);
  try {
    if (fs.existsSync(file)) {
      const data = JSON.parse(fs.readFileSync(file, "utf-8"));
      return data.narrative || [];
    }
  } catch (e) {
    console.error("[sentinel-guide] Failed to load history:", e.message);
  }
  return [];
}

/**
 * Get system panel data (character sheets, stats, spirit animals, effects, progress)
 */
export function getSystemPanel() {
  if (!currentState) {
    return {
      playerProfile: { name: "华生", gender: "女", age: 24, identity: "A级向导", goldenFinger: "？？？", spiritAnimal: "白鹿" },
      xiayanProfile: { name: "夏彦", gender: "男", age: 24, identity: "变异哨兵(A级)", goldenFinger: "双精神体", spiritAnimals: ["德牧", "渡鸦"], activeSpirit: "德牧" },
      playerBaseStats: { 生命: 100, 攻击: 60, 敏捷: 70, 抵抗: 60, 体力: 100, 智力: 80, 幸运: 70 },
      xiayanBaseStats: { 生命: 120, 攻击: 90, 敏捷: 85, 抵抗: 70, 体力: 110, 智力: 75, 幸运: 50 },
      activeEffects: [],
      totalCleared: 0,
      points: 0,
      fragments: 0,
      bossPleasureValue: 0,
      playTimeMinutes: 0,
      currentWorld: "未开始",
      phase: "idle",
    };
  }
  return {
    playerProfile: currentState.playerProfile || { name: "华生", gender: "女", age: 24, identity: "A级向导", goldenFinger: "？？？", spiritAnimal: "白鹿" },
    xiayanProfile: currentState.xiayanProfile || { name: "夏彦", gender: "男", age: 24, identity: "变异哨兵(A级)", goldenFinger: "双精神体", spiritAnimals: ["德牧", "渡鸦"], activeSpirit: "德牧" },
    playerBaseStats: currentState.playerBaseStats || { 生命: 100, 攻击: 60, 敏捷: 70, 抵抗: 60, 体力: 100, 智力: 80, 幸运: 70 },
    xiayanBaseStats: currentState.xiayanBaseStats || { 生命: 120, 攻击: 90, 敏捷: 85, 抵抗: 70, 体力: 110, 智力: 75, 幸运: 50 },
    activeEffects: currentState.activeEffects || [],
    totalCleared: currentState.totalCleared || 0,
    points: currentState.points || 0,
    fragments: currentState.fragments || 0,
    bossPleasureValue: currentState.bossPleasureValue || 0,
    sentinelFrenzy: currentState.sentinelFrenzy || 0,
    frenzyMode: currentState.frenzyMode || "none",
    playTimeMinutes: currentState.playTimeMinutes || 0,
    currentWorld: currentState.world?.name || "初始空间",
    phase: currentState.phase,
  };
}

/**
 * Get the narrative history of the current session
 */
export function getSGHistory() {
  if (!currentState) return [];
  return currentState.narrative || [];
}

/**
 * List all session records
 */
export function listSessions() {
  // Refresh index from filesystem
  const diskSessions = [];
  try {
    const files = fs.readdirSync(SESSIONS_DIR).filter(f => f.endsWith(".json"));
    for (const f of files) {
      const filePath = path.join(SESSIONS_DIR, f);
      try {
        const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
        diskSessions.push({
          sessionId: data.sessionId,
          worldName: data.world?.name || "未知世界",
          phase: data.phase,
          totalCleared: data.totalCleared || 0,
          points: data.points || 0,
          narrativeLength: data.narrative?.length || 0,
          startedAt: data.startedAt,
          updatedAt: data.updatedAt,
        });
      } catch {}
    }
    // Sort by startedAt desc
    diskSessions.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
  } catch {}

  // Merge with in-memory index
  sessionsIndex = diskSessions;
  saveIndex();
  return sessionsIndex;
}

/**
 * Load a historical session (read-only view)
 */
export function loadSession(sessionId) {
  const file = path.join(SESSIONS_DIR, `${sessionId}.json`);
  try {
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, "utf-8"));
    }
  } catch (e) {
    console.error("[sentinel-guide] Failed to load session:", e.message);
  }
  return null;
}

/**
 * Restore a historical session as the active current state
 */
export function restoreSession(sessionId) {
  if (!sessionId) return { error: "Missing sessionId" };
  const file = path.join(SESSIONS_DIR, `${sessionId}.json`);
  if (!fs.existsSync(file)) return { error: "Session not found" };
  try {
    currentState = JSON.parse(fs.readFileSync(file, "utf-8"));
    currentState.status = "active";
    currentState.updatedAt = new Date().toISOString();
    saveState();
    saveSession(currentState.sessionId);
    console.log("[sentinel-guide] Restored session:", sessionId, "phase:", currentState.phase);
    return { state: getPublicState() };
  } catch (e) {
    return { error: "Failed to restore: " + e.message };
  }
}

/**
 * Delete a session
 */
export function deleteSession(sessionId) {
  const file = path.join(SESSIONS_DIR, `${sessionId}.json`);
  try {
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch (e) {
    console.error("[sentinel-guide] Failed to delete session file:", e.message);
  }

  sessionsIndex = sessionsIndex.filter(s => s.sessionId !== sessionId);
  saveIndex();

  // If deleting current session, reset
  if (currentState && currentState.sessionId === sessionId) {
    currentState = null;
    try { if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE); } catch {}
  }
  return true;
}

/**
 * Get current session (for WS state push)
 */
export function getCurrentSession() {
  return currentState;
}

// ── Internal helpers ──

function parseReply(reply) {
  let narration = "";
  let xiayan = "";
  let statChanges = "";
  let systemNotification = "";

  const text = reply || "";
  console.log("[sg:parse] raw reply length:", text.length);

  let working = text;

  // ── Extract 【系统】 ──
  // System block is short (1-4 lines). End at blank line or next 【 marker.
  // Must NOT swallow narration that follows the system block.
  const sysIdx = working.indexOf("【系统】");
  if (sysIdx >= 0) {
    const before = working.slice(0, sysIdx);
    const afterSys = working.slice(sysIdx);
    // Match 【系统】 header + content until blank line or next marker
    const sysBlockMatch = afterSys.match(/【系统】\s*\n([\s\S]*?)(?=\n\s*\n|\n【|$)/);
    if (sysBlockMatch) {
      systemNotification = sysBlockMatch[0].replace(/^【系统】\s*\n?/, "").trim();
      // Put back: text before 【系统】 + text after system block
      working = (before + afterSys.slice(sysBlockMatch[0].length)).trim();
    }
  }

  // ── Extract 【时间】 ──
  let timeLabel = "";
  let remainingTime = "";
  const timeIdx = working.indexOf("【时间】");
  if (timeIdx >= 0) {
    const before = working.slice(0, timeIdx);
    const afterTime = working.slice(timeIdx);
    const timeBlockMatch = afterTime.match(/【时间】\s*\n([\s\S]*?)(?=\n\s*\n|\n【|$)/);
    if (timeBlockMatch) {
      const timeText = timeBlockMatch[0].replace(/^【时间】\s*\n?/, "").trim();
      const curMatch = timeText.match(/(?:当前|时间|现在)[:：]\s*(.+)/);
      const limMatch = timeText.match(/(?:时限|剩余|剩余时限)[:：]\s*(.+)/);
      if (curMatch) timeLabel = curMatch[1].trim();
      if (limMatch) remainingTime = limMatch[1].trim();
      working = (before + afterTime.slice(timeBlockMatch[0].length)).trim();
    }
  }

  // ── Extract 【数值变化】 ──
  const statIdx = working.indexOf("【数值变化】");
  if (statIdx >= 0) {
    const before = working.slice(0, statIdx);
    const afterStat = working.slice(statIdx);
    const statBlockMatch = afterStat.match(/【数值变化】\s*\n([\s\S]*?)(?=\n\s*\n|\n【|$)/);
    if (statBlockMatch) {
      statChanges = statBlockMatch[0].replace(/^【数值变化】\s*\n?/, "").trim();
      working = (before + afterStat.slice(statBlockMatch[0].length)).trim();
    }
  }

  // ── Extract 【选项】 ──
  let choices = [];
  const optIdx = working.indexOf("【选项】");
  if (optIdx >= 0) {
    const optText = working.slice(optIdx);
    const optMatch = optText.match(/【选项】\s*\n?([\s\S]*)/);
    if (optMatch) {
      working = working.slice(0, optIdx).trim();
      choices = optMatch[1].split("\n")
        .map(line => line.replace(/^[-•]\s*/, "").trim())
        .filter(c => c.length > 0 && c.length < 30);
    }
  }

  // ── Narration: keep full text with "..." dialogue inline ──
  let cleanText = working
    .replace(/\[旁白\]\s*/g, "")
    .replace(/（[^）]*）/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  // ── 后处理：剔除"不是...是..."模式 ──
  // 匹配：不是A，是B / 不是A，而是B / 并不是A，只是B / 没有A，就是B / 倒不是A，主要是B
  cleanText = cleanText.replace(
    /(?:并?不是|没有|倒不是)\s*[^，,。．\n]{1,30}[，,。．]\s*(?:而是|是|只是|就是|主要是)\s*/g,
    ""
  );
  // 也处理中间无逗号的变体：不是A而是B
  cleanText = cleanText.replace(
    /(?:并?不是|倒不是)\s*[^，,。．\n]{1,25}\s*(?:而是|是|只是|就是)\s*/g,
    ""
  );

  // ── 后处理：检测并剔除替阿鹿写的动作/回答 ──
  // 匹配段落中主语是"阿鹿"或"她"后跟动作动词的句子（在叙述中）
  // 注意：不能简单粗暴全删——需要通过上下文判断。这里做保守处理：
  // 只删除明确是阿鹿做动作/说话的模式，保留夏彦观察到的结果
  const lines = cleanText.split("\n");
  const filteredLines = lines.filter(line => {
    const trimmed = line.trim();
    if (!trimmed) return true; // 保留空行
    // 跳过引号内的对话（那是夏彦或NPC说的）
    if (/[""][^""]{2,}[""]/.test(trimmed)) return true;
    // 检测：以"阿鹿"或"她"开头 + 动作动词 — 这是替阿鹿写的
    const aLuAction = /^(?:阿鹿|她)\s*(?:点了点头|摇了摇头|笑了笑|皱了皱眉|开了口|说道|回答|回应|开口|眨了眨眼|瞪大了眼|后退|往前走|伸出手|抬起手|转身|回头|蹲下|站起来|坐|走|跑|推开|拉开门|选|选择|决定|心想|觉得|感觉)/.test(trimmed);
    if (aLuAction) {
      console.log("[sg:parse] 剔除替阿鹿写的动作:", trimmed.substring(0, 40));
      return false;
    }
    return true;
  });
  if (filteredLines.length < lines.length) {
    cleanText = filteredLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  narration = cleanText;
  xiayan = "";

  // Safety cleanup
  narration = narration.replace(/【选项】[\s\S]*$/g, "").replace(/【系统】[\s\S]*$/g, "").replace(/【数值变化】[\s\S]*$/g, "").trim();

  if (!narration && text.trim()) {
    narration = text.trim();
  }

  console.log("[sg:parse] result — narration:", narration.length, "chars, xiayan:", xiayan.length, "chars, choices:", choices.length);
  return { narration, xiayan, systemNotification, statChanges, choices, timeLabel, remainingTime };
}

function updateStateFromReply(parsed) {
  if (!currentState) return;

  const combined = (parsed.narration + " " + parsed.xiayan + " " + (parsed.statChanges || "")).toLowerCase();

  // Detect phase transitions from reply content
  // Only transition from init→door_select when doors are explicitly described
  // (not just mentioning the word "door" in passing)
  if ((combined.includes("区域地图") || combined.includes("地图展开") || combined.includes("地图浮现") || combined.includes("一个区域")) &&
      combined.includes("区域")) {
    if (currentState.phase === "init" && (currentState._initRounds || 1) >= 3) {
      currentState.phase = "door_select";
    }
  }

  if (combined.includes("boss") || combined.includes("首领") || combined.includes("守护者") || combined.includes("最终")) {
    if (currentState.phase === "exploring") {
      currentState.phase = "boss_encounter";
    }
  }

  // Detect world entry — only when in door_select phase
  const worldEntryPatterns = ["踏进", "走进", "进入", "踏入", "选了第", "选第", "先进去", "走向", "前往", "进入这个区域"];
  const justEnteredWorld = worldEntryPatterns.some(p => combined.includes(p));
  const isEnteringPhase = currentState.phase === "door_select";
  if (justEnteredWorld && isEnteringPhase) {
    currentState.world = currentState.world || {};
    if (!currentState.world.theme) {
      currentState.world.theme = randomTheme();
      console.log("[sentinel-guide] Auto-assigned theme:", currentState.world.theme.name);
    }
    // Try to extract world name from AI response
    const nameMatch = combined.match(/(?:进入|来到|踏入|走进|推开|穿过)(?:了)?(?:一扇门[，,]\s*)?(?:一座|一个|一栋|一处|一间|一片)?(.{2,8}?(?:古宅|城堡|医院|学校|小镇|村庄|森林|山洞|旅馆|公寓|工厂|教堂|墓地|废墟|雪山|荒原|矿井|灯塔|洋馆|庭院|老宅|别墅|大楼|房间|空间))/);
    if (nameMatch && !currentState.world.name) {
      currentState.world.name = nameMatch[1];
      console.log("[sentinel-guide] Auto-detected world name:", currentState.world.name);
    }
    currentState.phase = "exploring";
    currentState.player.position = (currentState.world.name || "未知世界") + "·入口";
    currentState.sentinel.position = (currentState.world.name || "未知世界") + "·入口";
  }

  // Detect sync rate / mental state changes — ONLY from 【数值变化】 block
  // NOT from narration prose (AI may mention numbers loosely in narrative)
  const statText = (parsed.statChanges || "").toLowerCase();

  // ── 数值应用：优先提取 delta（"同步率：-7"），fallback 旧格式箭头（"同步率：75→68"）──
  // 关键：用 before+delta 计算 to，看板 delta 和正文一致——不再信 AI 编的 from/to 绝对值
  const clampStat = (v, min, max) => Math.max(min, Math.min(max, v));
  const applyStat = (labelRe, current, min, max) => {
    const deltaMatch = statText.match(new RegExp(labelRe + "[：:]\\s*([+-]\\d+)"));
    if (deltaMatch) return clampStat(current + parseInt(deltaMatch[1]), min, max);
    const toMatch = statText.match(new RegExp(labelRe + "[：:].*?→\\s*(\\d+)"));
    if (toMatch) return clampStat(parseInt(toMatch[1]), min, max);
    return null; // 无匹配，保持原值
  };

  const newSync = applyStat("同步率", currentState.sentinel.syncRate, 10, 100);
  if (newSync !== null) currentState.sentinel.syncRate = newSync;
  const newOverload = applyStat("(?:感官)?过载", currentState.sentinel.senseOverload, 0, 100);
  if (newOverload !== null) currentState.sentinel.senseOverload = newOverload;
  const newContam = applyStat("(?:精神)?污染", currentState.player.contamination, 0, 100);
  if (newContam !== null) currentState.player.contamination = newContam;
  const newMental = applyStat("精神力", currentState.player.mentalState, 10, 100);
  if (newMental !== null) currentState.player.mentalState = newMental;
  const newFrenzy = applyStat("(?:失控值|哨兵失控)", currentState.sentinelFrenzy || 0, 0, 100);
  if (newFrenzy !== null) currentState.sentinelFrenzy = newFrenzy;

  // Detect 欢愉值 changes — from stat block first, then prose (BOSS intro shows "欢愉值：0%")
  // 只升不降：AI 写回更低/重复的数字（比如每轮都写"0%"）时不倒退
  let pleasureMatch = statText.match(/欢愉值[：:]\s*(\d+)/);
  if (!pleasureMatch) pleasureMatch = combined.match(/欢愉值[：:]\s*(\d+)/);
  if (pleasureMatch) {
    currentState.bossPleasureValue = Math.max(currentState.bossPleasureValue || 0, parseInt(pleasureMatch[1]));
  }

  // Detect erosion value (侵蚀值) changes (from DeepSeek SFW prompt)
  let erosionMatch = statText.match(/侵蚀值[：:]\s*(\d+)/);
  if (!erosionMatch) erosionMatch = combined.match(/侵蚀值[：:]\s*(\d+)/);
  if (erosionMatch) {
    currentState.bossErosionValue = parseInt(erosionMatch[1]);
  }

  // Active stat progression — only apply drift when AI didn't provide explicit values
  const aiProvidedStats = [newSync, newOverload, newContam, newMental, newFrenzy].some(v => v !== null);
  if (!aiProvidedStats) {
    applyStatDrift(currentState);
  }

  // ── 月光鹿被动回复（始终运行，不受AI数值覆盖影响）──
  applyMoonDeerPassive(currentState);

  // ── 自动结算检测 ──
  return detectAndApplySettlement(combined, parsed.systemNotification);
}

// 自动检测通关结算——AI在叙述中写了通关但服务端状态未更新
function detectAndApplySettlement(combined, systemNotification = "") {
  if (!currentState) return null;
  if (currentState.phase === "cleared") return null; // 已结算
  if (currentState.phase !== "exploring" && currentState.phase !== "boss_encounter") return null;

  const sysNotif = (systemNotification || "").toLowerCase();

  // ── 权威信号1：【系统】块明确写通关（prompt 强制要求结算信息走【系统】块）──
  const sysSettlement = /恭喜通关|通关结算|副本.*完成|世界.*通关|通关奖励|积分结算|通关.*个世界/.test(sysNotif);

  // ── 权威信号2：叙述里的"完成态"传送——带完成标记，避免"等回到安全屋"这种展望误判 ──
  const narrativeSettlement = /传送回安全屋|回到了安全屋|已回到安全屋|回到安全屋的门|安全屋的门.{0,8}(?:关|合|缓缓)|世界已通关|副本已通关|已通关|恭喜通关|通关奖励|积分结算/.test(combined);

  if (!sysSettlement && !narrativeSettlement) return null;

  // ── 执行结算 ──
  const pts = Math.floor(Math.random() * 50) + 30;
  currentState.phase = "cleared";
  currentState._safehouseRounds = 0;
  currentState.points += pts;
  currentState.totalCleared += 1;
  currentState.bossPleasureValue = 0;

  applyGrowth(currentState);

  const newDebuff = rollDebuff(currentState);
  if (newDebuff) {
    if (!currentState.activeEffects) currentState.activeEffects = [];
    currentState.activeEffects.push(newDebuff);
  }

  saveState();
  saveSession(currentState.sessionId);
  archiveSession(currentState.sessionId);

  const worldLoot = (currentState.inventory || []).filter(item => !item.fromWarehouse);
  const shopCatalog = generateDynamicShop();

  console.log(`[sg:auto-settle] 自动结算触发！+${pts}积分，总计${currentState.totalCleared}通关`);

  return {
    settled: true,
    pointsEarned: pts,
    totalPoints: currentState.points,
    totalCleared: currentState.totalCleared,
    growth: currentState.totalCleared,
    worldLoot,
    newDebuff,
    shopCatalog,
    warehouse: currentState.warehouse || [],
  };
}

// 月光鹿被动光环——始终生效，不受AI统计覆盖
function applyMoonDeerPassive(state) {
  if (!state || !state.player || !state.sentinel) return;
  const p = state.player;
  const s = state.sentinel;

  // 基础月光鹿：持续治愈场
  if (p.mentalState < 100) {
    p.mentalState = Math.min(100, p.mentalState + (Math.floor(Math.random() * 4) + 2)); // +2~5/轮
  }
  if (s.senseOverload > 0) {
    s.senseOverload = Math.max(0, s.senseOverload - (Math.floor(Math.random() * 3) + 1)); // -1~3/轮
  }
  if (p.contamination > 0) {
    p.contamination = Math.max(0, p.contamination - Math.floor(Math.random() * 2)); // -0~1/轮
  }

  // 进化月光神鹿：增强恢复
  if (state.whiteDeerEvolved) {
    if (p.mentalState < 100) {
      p.mentalState = Math.min(100, p.mentalState + (Math.floor(Math.random() * 3) + 3)); // +3~5/轮
    }
    if (p.contamination > 0) {
      p.contamination = Math.max(0, p.contamination - (Math.floor(Math.random() * 3) + 2)); // -2~4/轮
    }
    if (s.senseOverload > 0) {
      s.senseOverload = Math.max(0, s.senseOverload - (Math.floor(Math.random() * 3) + 2)); // -2~4/轮
    }
    if ((state.sentinelFrenzy || 0) > 0) {
      state.sentinelFrenzy = Math.max(0, (state.sentinelFrenzy || 0) - (Math.floor(Math.random() * 3) + 1)); // -1~3/轮
    }
    // 触底反弹
    if (p.mentalState <= 5 && !state.moonDeerReboundUsed) {
      p.mentalState = 100;
      state.moonDeerReboundUsed = true;
      console.log("[sg:moondeer] 触底反弹！精神力 0→100");
    }
  }

  // Clamp
  p.mentalState = Math.max(10, Math.min(100, p.mentalState));
  p.contamination = Math.max(0, Math.min(100, p.contamination));
  s.senseOverload = Math.max(0, Math.min(100, s.senseOverload));
}

function applyStatDrift(state) {
  if (!state) return;
  const s = state.sentinel;
  const p = state.player;
  const phase = state.phase;

  // ── 同步率 drift ──
  if (phase === "boss_encounter") {
    // BOSS战：剧烈波动，总体下降
    const swing = Math.floor(Math.random() * 11) - 7; // -7 to +3
    s.syncRate = Math.max(10, Math.min(100, s.syncRate + swing));
    s.senseOverload = Math.min(100, s.senseOverload + 3 + Math.floor(Math.random() * 5)); // +3~7
    p.mentalState = Math.max(10, p.mentalState - (2 + Math.floor(Math.random() * 6))); // -2~7
    p.contamination = Math.min(100, p.contamination + 2 + Math.floor(Math.random() * 4)); // +2~5
  } else if (phase === "exploring") {
    // 探索：轻微积累
    s.syncRate = Math.max(10, Math.min(100, s.syncRate - (1 + Math.floor(Math.random() * 2)))); // -1~2
    s.senseOverload = Math.min(100, s.senseOverload + 1 + Math.floor(Math.random() * 3)); // +1~3
    // 精神力：每2轮消耗1次
    const exploreRounds = state._exploreRounds || 0;
    if (exploreRounds % 2 === 0) {
      p.mentalState = Math.max(10, p.mentalState - (1 + Math.floor(Math.random() * 2))); // -1~2
    }
    // 污染值：每3轮增长1次
    if (exploreRounds % 3 === 0) {
      p.contamination = Math.min(100, p.contamination + 1 + Math.floor(Math.random() * 2)); // +1~2
    }
  }

  // ── 安全阶段恢复 ──
  if (phase === "init" || phase === "door_select" || phase === "cleared") {
    p.mentalState = Math.min(100, p.mentalState + 5 + Math.floor(Math.random() * 6)); // +5~10
    s.senseOverload = Math.max(0, s.senseOverload - (3 + Math.floor(Math.random() * 5))); // -3~7
  }

  // ── 污染值自然衰减（非BOSS阶段）──
  if (phase !== "boss_encounter" && p.contamination > 0) {
    p.contamination = Math.max(0, p.contamination - Math.floor(Math.random() * 2)); // -0~1
  }

  // ── 高过载惩罚 ──
  if (s.senseOverload > 60) {
    s.syncRate = Math.max(10, s.syncRate - (2 + Math.floor(Math.random() * 4))); // -2~5
  }

  // ── 失控值 tracking ──
  if (state.sentinelFrenzy === undefined) state.sentinelFrenzy = 0;
  if (s.senseOverload > 50) {
    state.sentinelFrenzy = Math.min(100, state.sentinelFrenzy + 1 + Math.floor(Math.random() * 3)); // +1~3
  } else if (s.senseOverload > 30) {
    state.sentinelFrenzy = Math.min(100, state.sentinelFrenzy + (Math.random() < 0.5 ? 1 : 0)); // 50%概率+1
  }
  if (phase === "boss_encounter") {
    state.sentinelFrenzy = Math.min(100, state.sentinelFrenzy + 1 + Math.floor(Math.random() * 3)); // +1~3
  }
  if (s.senseOverload <= 30 && phase !== "boss_encounter") {
    state.sentinelFrenzy = Math.max(0, state.sentinelFrenzy - (1 + Math.floor(Math.random() * 3))); // -1~3
  }
  if (state.sentinelFrenzy < 20 && state.frenzyMode === "frenzy") {
    state.frenzyMode = "none";
  }

  // ── Clamp ──
  s.syncRate = Math.max(10, Math.min(100, s.syncRate));
  s.senseOverload = Math.max(0, Math.min(100, s.senseOverload));
  p.contamination = Math.max(0, Math.min(100, p.contamination));
  p.mentalState = Math.max(10, Math.min(100, p.mentalState));
}

function applyFrenzyReduction(state, actionText) {
  if (!state || !actionText) return;

  const a = actionText;

  // ── Frenzy reduction ──
  if (state.sentinelFrenzy !== undefined && state.sentinelFrenzy > 0) {
    let reduction = 0;
    let mode = "";

    if (/做爱|上床|要[你我]|进来|深入|结合|交合|缠绵/.test(a)) {
      reduction = state.sentinelFrenzy; // full reset
      mode = "frenzy";
      if (state.frenzyMode === "frenzy") state.frenzyMode = "none";
      console.log("[sg:frenzy] Deep purification: frenzy", state.sentinelFrenzy, "→ 0");
    }
    else if (/深吻|舌吻|吻住|用力吻|压[着在]吻|按[着在]墙.*吻|吻.*不放/.test(a)) {
      reduction = 30 + Math.floor(Math.random() * 21); // 30-50
      mode = "invite";
      console.log("[sg:frenzy] Deep kiss: frenzy -" + reduction);
    }
    else if (/吻|亲[嘴唇舌]|接吻/.test(a)) {
      reduction = 20 + Math.floor(Math.random() * 16); // 20-35
      mode = "invite";
      console.log("[sg:frenzy] Kiss: frenzy -" + reduction);
    }
    else if (/贴.*额|额.*贴|额头.*抵|抵.*额头|额头.*碰|碰.*额头/.test(a)) {
      reduction = 12 + Math.floor(Math.random() * 11); // 12-22
      mode = "invite";
      console.log("[sg:frenzy] Forehead touch: frenzy -" + reduction);
    }
    else if (/紧.*抱|死死.*抱|用力.*抱|抱.*紧|抱.*不放|搂.*入怀|按.*入怀|扑.*怀|钻进.*怀|埋.*胸|埋.*怀/.test(a)) {
      reduction = 15 + Math.floor(Math.random() * 11); // 15-25
      console.log("[sg:frenzy] Tight hug: frenzy -" + reduction);
    }
    else if (/抱|拥[抱]|搂|依偎|靠[在着]怀|环.*腰|圈.*怀里/.test(a)) {
      reduction = 10 + Math.floor(Math.random() * 11); // 10-20
      console.log("[sg:frenzy] Hug: frenzy -" + reduction);
    }
    else if (/牵[手]|拉[手着住]手|握[着住].*手|十指/.test(a)) {
      reduction = 8 + Math.floor(Math.random() * 8); // 8-15
      console.log("[sg:frenzy] Hand holding: frenzy -" + reduction);
    }

    if (reduction > 0) {
      state.sentinelFrenzy = Math.max(0, state.sentinelFrenzy - reduction);
      if (mode && !state.frenzyMode) state.frenzyMode = mode;
    }
  }

  // ── Contamination reduction ──
  if (state.player.contamination !== undefined && state.player.contamination > 0) {
    let contamReduction = 0;

    if (/深吻|舌吻|吻住|用力吻|压[在着]吻|按[着在]墙.*吻|吻.*不放/.test(a)) {
      contamReduction = 15 + Math.floor(Math.random() * 16); // 15-30
      console.log("[sg:contam] Deep kiss purification: -" + contamReduction);
    }
    else if (/吻|亲[嘴唇舌面额]|接吻/.test(a)) {
      contamReduction = 10 + Math.floor(Math.random() * 11); // 10-20
      console.log("[sg:contam] Kiss purification: -" + contamReduction);
    }
    else if (/贴.*额|额.*贴|额头.*抵|抵.*额头/.test(a)) {
      contamReduction = 5 + Math.floor(Math.random() * 6); // 5-10
    }
    else if (/紧.*抱|死死.*抱|用力.*抱|抱.*紧|抱.*不放|搂.*入怀|按.*入怀/.test(a)) {
      contamReduction = 5 + Math.floor(Math.random() * 11); // 5-15
      console.log("[sg:contam] Embrace purification: -" + contamReduction);
    }
    else if (/月光鹿.*净化|月光鹿.*清理|鹿角.*净化|净化.*月光鹿|精神图景.*清理|清理.*精神图景/.test(a)) {
      contamReduction = 10 + Math.floor(Math.random() * 11); // 10-20
    }
    else if (/德牧.*净化|渡鸦.*啄|精神体.*净化|精神体.*清理/.test(a)) {
      contamReduction = 5 + Math.floor(Math.random() * 6); // 5-10
    }
    else if (/净化点|净化.*泉|净化.*井|净化.*木|净化.*坛|神木|祭坛|圣泉|净化.*地/.test(a)) {
      contamReduction = 15 + Math.floor(Math.random() * 16); // 15-30
    }

    if (contamReduction > 0) {
      state.player.contamination = Math.max(0, state.player.contamination - contamReduction);
    }
  }

  // ── Sense overload reduction from physical contact ──
  if (state.sentinel.senseOverload !== undefined && state.sentinel.senseOverload > 0) {
    let odReduction = 0;
    if (/深吻|舌吻|吻住/.test(a)) odReduction = 10 + Math.floor(Math.random() * 11); // 10-20
    else if (/吻|亲[嘴唇舌]|接吻/.test(a)) odReduction = 5 + Math.floor(Math.random() * 11); // 5-15
    else if (/贴.*额|额.*贴|额头.*抵|抵.*额头/.test(a)) odReduction = 5 + Math.floor(Math.random() * 8); // 5-12
    else if (/紧.*抱|抱.*紧|抱.*不放|搂.*入怀|按.*入怀/.test(a)) odReduction = 5 + Math.floor(Math.random() * 6); // 5-10
    else if (/抱|拥[抱]|搂|依偎|靠[在着]怀/.test(a)) odReduction = 3 + Math.floor(Math.random() * 6); // 3-8
    else if (/牵[手]|拉[手着住]手|握[着住].*手|十指/.test(a)) odReduction = 3 + Math.floor(Math.random() * 6); // 3-8
    if (odReduction > 0) {
      state.sentinel.senseOverload = Math.max(0, state.sentinel.senseOverload - odReduction);
      console.log("[sg:overload] Contact: overload -" + odReduction);
    }
  }

  // ── Mental state recovery from physical contact ──
  if (state.player.mentalState !== undefined && state.player.mentalState < 100) {
    let msRecovery = 0;
    if (/深吻|舌吻|吻住/.test(a)) msRecovery = 5 + Math.floor(Math.random() * 11); // 5-15
    else if (/吻|亲[嘴唇舌]|接吻/.test(a)) msRecovery = 3 + Math.floor(Math.random() * 8); // 3-10
    else if (/贴.*额|额.*贴|额头.*抵|抵.*额头/.test(a)) msRecovery = 5 + Math.floor(Math.random() * 6); // 5-10
    else if (/紧.*抱|抱.*紧|抱.*不放|搂.*入怀|按.*入怀/.test(a)) msRecovery = 3 + Math.floor(Math.random() * 6); // 3-8
    else if (/抱|拥[抱]|搂|依偎|靠[在着]怀/.test(a)) msRecovery = 2 + Math.floor(Math.random() * 5); // 2-6
    else if (/牵[手]|拉[手着住]手|握[着住].*手|十指/.test(a)) msRecovery = 1 + Math.floor(Math.random() * 4); // 1-4
    if (msRecovery > 0) {
      state.player.mentalState = Math.min(100, state.player.mentalState + msRecovery);
      console.log("[sg:mental] Contact: mental +" + msRecovery);
    }
  }
}async function archiveSession(sessionId) {
  // Save final version of session
  if (currentState && currentState.sessionId === sessionId) {
    saveSession(sessionId);
  }

  // Update index
  const file = path.join(SESSIONS_DIR, `${sessionId}.json`);
  try {
    if (fs.existsSync(file)) {
      const data = JSON.parse(fs.readFileSync(file, "utf-8"));
      const existing = sessionsIndex.find(s => s.sessionId === sessionId);
      const entry = {
        sessionId: data.sessionId,
        worldName: data.world?.name || "未知世界",
        phase: data.phase,
        totalCleared: data.totalCleared || 0,
        points: data.points || 0,
        narrativeLength: data.narrative?.length || 0,
        startedAt: data.startedAt,
        updatedAt: data.updatedAt,
      };
      if (existing) {
        Object.assign(existing, entry);
      } else {
        sessionsIndex.unshift(entry);
      }
      saveIndex();
    }
  } catch {}
}

// ── Forum (夜话坛) ──

const FORUM_CATEGORIES = ["真人真事", "求助专区", "交易市场", "攻略分享", "寻人启事", "大佬赞美"];
const FORUM_TAGS = ["亲历", "劲", "回应", "后续", "求助", "交易", "攻略", "寻人", "赞美"];
const FORUM_AUTHORS = [
  { name: "暗夜旅人", avatar: "🌑", level: 6 },
  { name: "桥洞风声", avatar: "📖", level: 7 },
  { name: "夜路独行", avatar: "🚲", level: 5 },
  { name: "妆奁旧事", avatar: "🪞", level: 4 },
  { name: "深蓝守望", avatar: "🔑", level: 4 },
  { name: "老陈的杂货铺", avatar: "📦", level: 7 },
  { name: "独翼渡鸦", avatar: "🏕️", level: 8 },
  { name: "暮雨寒", avatar: "🌧️", level: 3 },
  { name: "电磁猫", avatar: "📡", level: 6 },
  { name: "镜中人", avatar: "🪟", level: 2 },
];

function loadForumPosts() {
  try {
    if (fs.existsSync(FORUM_POSTS_FILE)) {
      return JSON.parse(fs.readFileSync(FORUM_POSTS_FILE, "utf-8"));
    }
  } catch (e) {
    console.error("[forum] Failed to load posts:", e.message);
  }
  return [];
}

function saveForumPosts(posts) {
  try {
    fs.mkdirSync(FORUM_DIR, { recursive: true });
    fs.writeFileSync(FORUM_POSTS_FILE, JSON.stringify(posts, null, 2), "utf-8");
  } catch (e) {
    console.error("[forum] Failed to save posts:", e.message);
  }
}

function loadForumMeta() {
  try {
    if (fs.existsSync(FORUM_META_FILE)) {
      return JSON.parse(fs.readFileSync(FORUM_META_FILE, "utf-8"));
    }
  } catch {}
  return { lastGenerated: 0, totalGenerated: 0 };
}

function saveForumMeta(meta) {
  try {
    fs.mkdirSync(FORUM_DIR, { recursive: true });
    fs.writeFileSync(FORUM_META_FILE, JSON.stringify(meta, null, 2), "utf-8");
  } catch (e) {
    console.error("[forum] Failed to save meta:", e.message);
  }
}

export function getForumPosts() {
  return loadForumPosts();
}

export async function generateForumPost() {
  const meta = loadForumMeta();
  const now = Date.now();
  if (now - meta.lastGenerated < 20 * 60 * 1000) {
    return null; // cooldown: 20 min
  }

  // 30% chance of praise post if player has cleared at least 1 world
  const playerCleared = (currentState?.totalCleared || 0) >= 1;
  const isPraisePost = playerCleared && Math.random() < 0.3;

  let category, tag;
  if (isPraisePost) {
    category = "大佬赞美";
    tag = "赞美";
  } else {
    category = FORUM_CATEGORIES[Math.floor(Math.random() * (FORUM_CATEGORIES.length - 1))];
    tag = FORUM_TAGS[Math.floor(Math.random() * (FORUM_TAGS.length - 1))];
  }
  const author = FORUM_AUTHORS[Math.floor(Math.random() * FORUM_AUTHORS.length)];
  const commenters = FORUM_AUTHORS.filter(a => a.name !== author.name).sort(() => Math.random() - 0.5).slice(0, 2 + Math.floor(Math.random() * 3));

  // Build praise post context
  let praiseContext = "";
  if (isPraisePost) {
    const praiseTarget = Math.random() < 0.5 ? "华生和夏彦" : "其他玩家";
    if (praiseTarget === "华生和夏彦") {
      const worldName = currentState?.world?.name || "某个副本";
      const clearedCount = currentState?.totalCleared || 1;
      praiseContext = `\n\n【重要——赞美帖】这篇帖子是赞美华生和夏彦的。他们在${worldName}副本中的出色表现帮助了作者。他们已经通关了${clearedCount}个世界。帖子要具体提到他们的哨向配合（夏彦的哨兵五感/德牧或渡鸦精神体，华生的向导精神力/白鹿精神体）。语气可以是感激、崇拜、或者劫后余生的庆幸。`;
    } else {
      const randomPlayer = FORUM_AUTHORS[Math.floor(Math.random() * FORUM_AUTHORS.length)];
      praiseContext = `\n\n【重要——赞美帖】这篇帖子是赞美一位名叫"${randomPlayer.name}"的大佬玩家的。可以是任何副本场景中的英雄事迹。`;
    }
  }

  const prompt = `你是一个无限流恐怖世界的论坛用户。请以第一人称写一篇论坛帖子。

【帖子要求】
- 分类：${category}
- 标签：[${tag}]
- 作者昵称：${author.name}
- 作者等级：Lv${author.level}
- 必须有标题（10-25字），标题前加【${tag}】
- 正文200-400字，第一人称，口语化${praiseContext}
- 内容是无限流恐怖副本相关：副本经历、求助、交易物品、攻略分享、寻找失踪队友、赞美大佬等
- 要有真实感——细节具体、语气自然
- 禁止使用"不是...，是..."句式
- 如果合适，提到具体的副本场景（中式古宅/西式城堡/荒野山洞/废弃医院/雪山哨站/都市废墟等）
- 可以提到哨兵/向导/精神体等设定

请输出JSON格式（只输出JSON，不要其他内容）：
{"title": "...", "body": "..."}`;

  try {
    const reply = await askDeepSeek({
      systemPrompt: "你是一个无限流幸存者论坛的活跃用户。你的回复要自然、真实、有细节。只输出纯JSON，不要markdown代码块。",
      userContent: prompt,
      maxTokens: 800,
      temperature: 0.9,
      timeoutMs: 30000,
    });

    let json = reply;
    const jsonMatch = reply.match(/\{[\s\S]*\}/);
    if (jsonMatch) json = jsonMatch[0];
    const data = JSON.parse(json);

    const post = {
      id: "fp-" + uuid().slice(0, 8),
      title: data.title,
      tag,
      category,
      preview: data.body.slice(0, 150) + "……",
      body: data.body,
      author: author.name,
      authorLevel: author.level,
      avatar: author.avatar,
      views: Math.floor(Math.random() * 500) + 50,
      likes: Math.floor(Math.random() * 40),
      comments: commenters.map(c => ({
        id: "fc-" + uuid().slice(0, 6),
        author: c.name,
        authorLevel: c.level,
        content: generateForumComment(data.body, c.name, data.title),
        score: Math.floor(Math.random() * 9) + 1,
        createdAt: "刚刚",
      })),
      bookmarks: Math.floor(Math.random() * 20),
      createdAt: "刚刚",
    };

    const posts = loadForumPosts();
    posts.unshift(post);
    if (posts.length > 50) posts.length = 50;
    saveForumPosts(posts);
    saveForumMeta({ lastGenerated: now, totalGenerated: meta.totalGenerated + 1 });
    console.log("[forum] Generated new post:", post.title);
    return post;
  } catch (e) {
    console.error("[forum] Failed to generate post:", e.message);
    return null;
  }
}

function generateForumComment(body, commenterName, postTitle) {
  const genericReplies = [
    "天哪……这也太吓人了。你们没事真的太好了。",
    "感谢分享！我们队正准备进类似的副本，这个信息太有用了。",
    "我也是在这个副本里遇到了一模一样的情况！！但我们的处理方式不一样——",
    "作为一个刚进深渊的新人，看完这个帖子后背发凉……",
    "已收藏。这种经验帖真的太珍贵了。",
    "问一下楼主，你们队是什么配置过的？我们配置差不多想参考一下。",
    "类似的情况遇到过。补充一点：带精神力恢复剂，越多越好。",
    "这就去告诉我的向导。我们队正要进一个类似的副本。",
    "握草，跟我上周经历的一模一样。那个井里的东西，是不是还会模仿你队友的声音？",
    "建议楼主在安全区多休一天。精神污染这种东西，累积起来很麻烦的。",
    "有没有人一起组队？我们队刚丢了一个哨兵，缺侦察位。",
    "别说了，我看到一半我哨兵在旁边已经开始警戒了。他精神体直接竖耳朵。",
    "加油楼主。深渊里的每个人都有自己的坎，但总会过去的。",
    "新人想问——这种副本是不是必须带向导？我们队只有一个哨兵一个普通人。",
    "补充一个细节：如果BOSS的威胁值超过50，立刻停手拉开距离。别问我怎么知道的。",
  ];
  return genericReplies[Math.floor(Math.random() * genericReplies.length)];
}
