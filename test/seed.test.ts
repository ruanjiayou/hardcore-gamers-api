import { describe, test, expect } from 'bun:test';
import { SEED_GAMES, SEED_ROBOTS, SEED_SKIN_SAMPLES, robotPlayerSeed, officialRoomSeeds, OFFICIAL_ROOMS_PER_GAME, SNAKE_ENDLESS_BOT_COUNT, stripRobotEmoji } from '../src/seed.data';
import { missingArenaVariantKeys, staleVariantNumbers } from '../src/seed';
import { normalizeSkinMeta } from '../src/services/AssetsService';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

describe('种子数据一致性', () => {
  test('基础游戏：五子棋、象棋、黑白棋、国际象棋、2048、俄罗斯方块、贪吃蛇、鱼吃鱼', () => {
    expect(SEED_GAMES.length).toBe(8);
    const slugs = SEED_GAMES.map(g => g.slug).sort();
    expect(slugs).toEqual(['2048', 'chess', 'fish', 'gomoku', 'othello', 'snake', 'tetris', 'xiangqi']);
    const soloSlugs = ['2048', 'tetris', 'fish'];
    SEED_GAMES.forEach(g => {
      expect(g._id).toBe(g.slug);
      expect(g.title).toBeTruthy();
      if (soloSlugs.includes(g.slug)) {
        // 单人游戏：主页直接开始，无需房间
        expect(g.mode).toBe('solo');
        expect(g.numbers.min).toBe(1);
        expect(g.numbers.max).toBe(1);
      } else if (g.slug === 'snake') {
        // 两种玩法都是房间制：无尽 1–10 人同图、团队每房 1 队 5 人（3 房合局共 15 人）
        expect(g.mode).toBe('room');
        expect(g.numbers.max).toBe(10);
        expect(g.variants?.map(v => v.key).sort()).toEqual(['endless', 'team']);
        const endless = g.variants?.find(v => v.key === 'endless');
        const team = g.variants?.find(v => v.key === 'team');
        expect(endless?.mode).toBe('room');
        expect(endless?.numbers?.max).toBe(10);
        // 无尽是常驻竞技场玩法（arena=true）：官方桌常驻 playing，玩家随时进出
        expect(endless?.arena).toBe(true);
        expect(team?.mode).toBe('room');
        expect(team?.numbers?.max).toBe(5);
        // 团队玩法不是竞技场（要等房主开局）
        expect(team?.arena).toBeUndefined();
        expect(g.boards?.map(b => b.key).sort()).toEqual(['endless', 'team']);
        // 团队模式：3 队，每队 5 人（GM-snake-36）
        expect(g.role_config).toEqual({
          mode: 'team',
          roles: [
            { name: '红队', size: 5 },
            { name: '蓝队', size: 5 },
            { name: '黄队', size: 5 },
          ],
        });
        expect(team?.teams).toEqual(g.role_config.roles);
      } else {
        // 棋类：房间制
        expect(g.mode).toBe('room');
        expect(g.numbers.min).toBe(2);
        expect(g.numbers.max).toBe(2);
      }
    });
  });

  test('官方公共房：每个房间制游戏 4 桌，单人游戏不建房', () => {
    const rooms = officialRoomSeeds();
    const roomGames = SEED_GAMES.filter(g => g.mode === 'room');
    // 有玩法变体的游戏（贪吃蛇）每种房间玩法各建一组官方桌
    const groups = roomGames.reduce((n, g) => {
      const variants = (g.variants || []).filter(v => v.mode === 'room');
      return n + Math.max(1, variants.length);
    }, 0);
    expect(rooms.length).toBe(groups * OFFICIAL_ROOMS_PER_GAME);
    // _id 固定且唯一，保证 seed 幂等
    const ids = rooms.map(r => r._id);
    expect(new Set(ids).size).toBe(ids.length);
    rooms.forEach(r => {
      expect(r.official).toBe(true);
      expect(r.allowSpectate).toBe(true);
      expect(r.transient).toBe(false);
      expect(r.isPrivate).toBe(false);
      expect(r.status).toBe('waiting');
      expect(r.members).toEqual([]);
      expect(SEED_GAMES.some(g => g._id === r.game_id)).toBe(true);
    });
    // 单人游戏（2048 / 俄罗斯方块）不产生官方房
    expect(rooms.some(r => r.game_id === '2048')).toBe(false);
    expect(rooms.some(r => r.game_id === 'tetris')).toBe(false);
    // 每个房间制游戏：每种房间玩法各 4 桌（无变体的棋类只有一组）
    roomGames.forEach(g => {
      const variants = (g.variants || []).filter(v => v.mode === 'room');
      const perGame = Math.max(1, variants.length) * OFFICIAL_ROOMS_PER_GAME;
      expect(rooms.filter(r => r.game_id === g._id).length).toBe(perGame);
    });
    // 贪吃蛇：无尽 4 桌 + 团队 4 桌
    const snakeRooms = rooms.filter(r => r.game_id === 'snake');
    expect(snakeRooms.length).toBe(OFFICIAL_ROOMS_PER_GAME * 2);
    expect(snakeRooms.filter(r => r.settings?.variant === 'endless').length).toBe(OFFICIAL_ROOMS_PER_GAME);
    expect(snakeRooms.filter(r => r.settings?.variant === 'team').length).toBe(OFFICIAL_ROOMS_PER_GAME);
    // 无尽桌按 1–10 人配置
    snakeRooms.filter(r => r.settings?.variant === 'endless')
      .forEach(r => expect(r.numbers).toEqual({ min: 1, max: 10 }));
    // 常驻竞技场标记：只有无尽桌带 settings.arena（团队桌不是竞技场）
    snakeRooms.filter(r => r.settings?.variant === 'endless')
      .forEach(r => expect(r.settings?.arena).toBe(true));
    snakeRooms.filter(r => r.settings?.variant === 'team')
      .forEach(r => expect(r.settings?.arena).toBeUndefined());
    // 团队房：一间 = 一队 5 人（GM-snake-36），3 间合 1 局；座位表同步缩为 3 队
    snakeRooms.filter(r => r.settings?.variant === 'team')
      .forEach(r => {
        expect(r.numbers).toEqual({ min: 2, max: 5 });
        expect(r.seats?.length).toBe(3);
        expect(r.seats?.every(s => s.size === 5)).toBe(true);
      });
  });

  test('机器人账号：每个游戏至少一个、player_id 唯一；贪吃蛇人机够填满第一个官方无尽桌', () => {
    const slugs = SEED_ROBOTS.map(r => r.slug);
    ['chess', 'gomoku', 'othello', 'snake', 'xiangqi'].forEach(slug => {
      expect(slugs.includes(slug)).toBe(true);
    });
    // 贪吃蛇人机只填**第一个**官方无尽桌（每桌 SNAKE_ENDLESS_BOT_COUNT 个）。
    // 账号池留余量：人机掉线后要有空闲账号可替换。
    const endlessRooms = officialRoomSeeds().filter(r => r.settings?.variant === 'endless');
    const snakeBots = SEED_ROBOTS.filter(r => r.slug === 'snake').length;
    expect(endlessRooms.length).toBeGreaterThan(0);
    expect(snakeBots).toBeGreaterThanOrEqual(SNAKE_ENDLESS_BOT_COUNT);
    const playerIds = SEED_ROBOTS.map(r => r.player_id);
    expect(new Set(playerIds).size).toBe(playerIds.length);
    const userIds = SEED_ROBOTS.map(r => r.user_id);
    expect(new Set(userIds).size).toBe(userIds.length);
    SEED_ROBOTS.forEach(r => {
      // 机器人所属 game_id 必须能在基础游戏里找到
      expect(SEED_GAMES.some(g => g._id === r.game_id)).toBe(true);
    });
  });

  test('机器人玩家初始状态为 online/robot，才能被 addRobot 选中', () => {
    SEED_ROBOTS.forEach(r => {
      const player = robotPlayerSeed(r);
      expect(player.type).toBe('robot');
      expect(player.state).toBe('online');
      expect(player.game_id).toBe(r.game_id);
      expect(player.user_id).toBe(r.user_id);
      expect(player.room_id).toBe('');
    });
  });
  test('人机昵称不带 🤖 前缀（UI-054）：源头干净，存量库由 seed 清洗', () => {
    SEED_ROBOTS.forEach(r => {
      expect(r.user_name.startsWith('🤖')).toBe(false);
      expect(robotPlayerSeed(r).nickname.startsWith('🤖')).toBe(false);
    });
  });
});

describe('人机昵称前缀清洗（存量库迁移用）', () => {
  test('去掉开头的 🤖 与其后空白', () => {
    expect(stripRobotEmoji('🤖 贪吃蛇 1 号')).toBe('贪吃蛇 1 号');
    expect(stripRobotEmoji('🤖五子棋大师')).toBe('五子棋大师');
    expect(stripRobotEmoji('🤖   象棋大师')).toBe('象棋大师');
  });

  test('普通昵称原样返回（不误伤）', () => {
    expect(stripRobotEmoji('小明')).toBe('小明');
    expect(stripRobotEmoji('🐯 老虎')).toBe('🐯 老虎');
    expect(stripRobotEmoji('大 🤖 师')).toBe('大 🤖 师');
  });

  test('空值安全', () => {
    expect(stripRobotEmoji(undefined)).toBe('');
    expect(stripRobotEmoji(null)).toBe('');
    expect(stripRobotEmoji('')).toBe('');
  });

  test('幂等：洗过一次再洗不变', () => {
    const once = stripRobotEmoji('🤖 贪吃蛇 1 号');
    expect(stripRobotEmoji(once)).toBe(once);
  });
});

/**
 * 竞技场属性自愈（GM-snake-34 / 线上真实故障）：
 * 库里 games.snake.variants[].arena 缺失 → 匹配认不出竞技场玩法 →
 * 官方无尽桌（常驻 playing）一张都选不上 → 玩家被丢进「自己新开的一张桌」。
 * 这里盯住「缺了就补、只补 arena、已补过的不动」。
 */
describe('竞技场玩法属性自愈（games.variants[].arena）', () => {
  const seed = [{ key: 'endless', arena: true }, { key: 'team' }];

  test('库里缺 arena 的竞技场变体被识别出来', () => {
    expect(missingArenaVariantKeys(seed, [{ key: 'endless' }, { key: 'team' }])).toEqual(['endless']);
    expect(missingArenaVariantKeys(seed, [{ key: 'endless', arena: false }])).toEqual(['endless']);
  });

  test('已经补过就什么都不做（幂等，可以每次启动都跑）', () => {
    expect(missingArenaVariantKeys(seed, [{ key: 'endless', arena: true }, { key: 'team' }])).toEqual([]);
  });

  test('非竞技场变体永远不被置 true', () => {
    // team 不是竞技场玩法：库里缺 arena 也不补
    expect(missingArenaVariantKeys(seed, [{ key: 'endless', arena: true }, { key: 'team' }])).toEqual([]);
  });

  test('库里没有这个变体（运营删了）不凭空补', () => {
    expect(missingArenaVariantKeys(seed, [{ key: 'team' }])).toEqual([]);
    expect(missingArenaVariantKeys(seed, [])).toEqual([]);
  });

  test('真实种子数据：只有贪吃蛇 endless 是竞技场', () => {
    const snake = SEED_GAMES.find(g => g.slug === 'snake')!;
    const db = snake.variants!.map(v => ({ key: v.key, arena: undefined }));
    expect(missingArenaVariantKeys(snake.variants!, db)).toEqual(['endless']);
  });
});

/**
 * 变体人数上限自愈（SB-060 续）：团队玩法的 `numbers.max` 就是**每队人数**，
 * 库里写错（曾出现 max=30）时新房间会继承错值 → 服务端按 room.numbers.max 拦人失效。
 */
describe('变体人数上限自愈（games.variants[].numbers）', () => {
  const seed = [
    { key: 'endless', numbers: { min: 1, max: 10 } },
    { key: 'team', numbers: { min: 2, max: 5 } },
  ];

  test('库里人数上限与代码不一致的变体被识别出来', () => {
    expect(staleVariantNumbers(seed, [
      { key: 'endless', numbers: { min: 1, max: 10 } },
      { key: 'team', numbers: { min: 2, max: 30 } },
    ])).toEqual([{ key: 'team', min: 2, max: 5 }]);
  });

  test('下限不一致也要校正', () => {
    expect(staleVariantNumbers(seed, [
      { key: 'endless', numbers: { min: 6, max: 10 } },
    ])).toEqual([{ key: 'endless', min: 1, max: 10 }]);
  });

  test('库里整块 numbers 缺失 → 按种子补上', () => {
    expect(staleVariantNumbers(seed, [{ key: 'team' }])).toEqual([{ key: 'team', min: 2, max: 5 }]);
  });

  test('已经一致就什么都不做（幂等，可以每次启动都跑）', () => {
    expect(staleVariantNumbers(seed, [
      { key: 'endless', numbers: { min: 1, max: 10 } },
      { key: 'team', numbers: { min: 2, max: 5 } },
    ])).toEqual([]);
  });

  test('库里没有这个变体（运营删了）不凭空补', () => {
    expect(staleVariantNumbers(seed, [])).toEqual([]);
    expect(staleVariantNumbers(seed, [{ key: 'team', numbers: { min: 2, max: 5 } }])).toEqual([]);
  });

  test('种子没写 numbers 的变体不动库里的值', () => {
    expect(staleVariantNumbers([{ key: 'pvp' }], [{ key: 'pvp', numbers: { min: 2, max: 2 } }])).toEqual([]);
  });

  test('真实种子数据：贪吃蛇团队玩法应该是每队 5 人', () => {
    const snake = SEED_GAMES.find(g => g.slug === 'snake')!;
    // 线上真实脏数据：团队变体是 min 2 / max 30（其余变体正常）
    const db = snake.variants!.map(v => ({
      key: v.key,
      numbers: { min: v.numbers!.min, max: v.key === 'team' ? 30 : v.numbers!.max },
    }));
    expect(staleVariantNumbers(snake.variants!, db)).toEqual([{ key: 'team', min: 2, max: 5 }]);
  });
});

/**
 * 示例皮肤（GM-snake-39）：五种类型各一条，用来验证「单图 / 头身 / 头身尾 /
 * 两种身体交替 / 全功能」在真实数据里都能画出正确的部件数量。
 * 素材是程序化 SVG，必须真的在 public 下（否则清单里全是死链，客户端只能回退矢量）。
 */
describe('GM-snake-39 示例皮肤覆盖五种类型', () => {
  const partsOf = (asset: typeof SEED_SKIN_SAMPLES[number]) => normalizeSkinMeta(asset.meta, asset.url);

  test('五种类型每样至少一条', () => {
    const types = new Set(SEED_SKIN_SAMPLES.map(a => partsOf(a).skinType));
    for (const t of ['single', 'head_body', 'head_body_tail', 'alt_body', 'head_alt_body_tail']) {
      expect(types.has(t as any), t).toBe(true);
    }
  });

  test('每种类型的部件数量与类型匹配（1/2/3/2/4）', () => {
    const want: Record<string, number> = {
      single: 1, head_body: 2, head_body_tail: 3, alt_body: 2, head_alt_body_tail: 4,
    };
    for (const asset of SEED_SKIN_SAMPLES) {
      const p = partsOf(asset);
      const have = [p.body, p.bodyAlt, p.head, p.tail].filter(Boolean).length;
      expect(have, `${asset.key} (${p.skinType})`).toBe(want[p.skinType]);
    }
  });

  test('全部部件图都在 public 下真实存在', () => {
    for (const asset of SEED_SKIN_SAMPLES) {
      const p = partsOf(asset);
      for (const url of [asset.url, p.body, p.bodyAlt, p.head, p.tail]) {
        if (!url) continue;
        expect(existsSync(join(import.meta.dir, '..', 'public', url)), url).toBe(true);
      }
    }
  });

  test('示例皮肤都可装备、都免授权（否则玩家在设置里看不到）', () => {
    for (const asset of SEED_SKIN_SAMPLES) {
      expect(asset.equippable).toBe(true);
      expect(asset.free).toBe(true);
      expect(asset.status).toBe(1);
      expect(asset.game).toBe('snake');
      expect(asset.group).toBe('snake');
    }
  });
});
