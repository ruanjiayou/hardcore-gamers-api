import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * GM-snake-40：身体贴图 = **一节蛇身的重复单元**。
 *
 * 渲染层现在把整张身体图缩到「一节蛇身」大小、沿路径逐节贴（不再用 CanvasPattern 描边）。
 * 所以素材本身必须只有一块重复单元 —— 以前 candy 是 96px 画布里平铺 3×3 块、
 * crystal 平铺 4×4 块，缩到一节蛇身后等于把 9 / 16 块塞进一个身宽，
 * 花纹碎得看不清，还白占带宽。
 */

const PUBLIC = join(import.meta.dir, '..', 'public');
const SKIN_DIR = '/skins/arcade/snake/snake/';

/** 该目录下会被当作「身体」用的图（其余是 head / tail 部件） */
const BODY_TILES = [
  'candy.svg',
  'crystal-body.svg',
  'default.svg',
  'forest-body.svg',
  'lava.svg',
  'neon.svg',
  'scale-a.svg',
  'scale-b.svg',
];

function readSvg(url: string) {
  const raw = readFileSync(join(PUBLIC, url), 'utf8');
  const num = (attr: string) => Number(new RegExp(`\\b${attr}="([0-9.]+)"`).exec(raw)?.[1] ?? 0);
  return { raw, w: num('width'), h: num('height') };
}

describe('GM-snake-40 皮肤贴图是单块重复单元', () => {
  test('身体图里不能再嵌 <pattern>（那说明画了多块平铺单元）', () => {
    for (const file of BODY_TILES) {
      const { raw } = readSvg(SKIN_DIR + file);
      expect(raw.includes('<pattern'), file).toBe(false);
    }
  });

  test('身体图是正方形：缩到一节蛇身时才不会被压扁', () => {
    for (const file of BODY_TILES) {
      const { w, h } = readSvg(SKIN_DIR + file);
      expect(w, file).toBeGreaterThan(0);
      expect(h, `${file} 宽高不等（${w}×${h}）`).toBe(w);
    }
  });

  test('糖果 32×32、水晶 24×24（原来是 96 画布里平铺 3×3 / 4×4 块）', () => {
    expect(readSvg(SKIN_DIR + 'candy.svg').w).toBe(32);
    expect(readSvg(SKIN_DIR + 'crystal-body.svg').w).toBe(24);
  });

  test('身体图边长不超过 96：再大就说明还在把多块拼进一张图', () => {
    for (const file of BODY_TILES) {
      expect(readSvg(SKIN_DIR + file).w, file).toBeLessThanOrEqual(96);
    }
  });
});

/**
 * GM-snake-41：身体贴图的形状分两种。
 *
 * - **能无缝平铺的**（整幅同底色的 lava / default / neon）保留长方形，四边对得上；
 * - **其余一律画成圆形**（画布四角透明），相邻贴图叠起来才是「鳞片」而不是一圈方片边。
 *
 * 水晶原来铺了一张 `#1e1b4b` 的深蓝底，玩家反馈背景发蓝，改成透明圆底 + 宝石面。
 */
describe('GM-snake-41 圆形身体贴图', () => {
  /** 可以无缝平铺、允许满幅背景的长方形贴图 */
  const SEAMLESS = ['default.svg', 'lava.svg', 'neon.svg'];

  test('非无缝贴图不能画满幅 <rect>（那是方形底色），必须是圆形', () => {
    for (const file of BODY_TILES) {
      if (SEAMLESS.includes(file)) continue;
      const { raw, w } = readSvg(SKIN_DIR + file);
      expect(raw.includes('<rect'), `${file} 还有满幅矩形底色`).toBe(false);
      // 圆要盖满画布：直径 ≈ 边长（留 1~3px 抗锯齿余量）
      const rs = [...raw.matchAll(/<circle[^>]*\br="([0-9.]+)"/g)].map(m => Number(m[1]));
      const r = Math.max(0, ...rs);
      expect(r, `${file} 不是盖满画布的圆形贴图`).toBeGreaterThanOrEqual(w / 2 - 3);
    }
  });

  test('水晶身体图不再有深蓝背景', () => {
    const { raw } = readSvg(SKIN_DIR + 'crystal-body.svg');
    expect(raw.includes('#1e1b4b')).toBe(false);
    expect(raw.includes('rect')).toBe(false);
  });

  test('无缝贴图仍然铺满整幅（可以长方形）', () => {
    for (const file of SEAMLESS) {
      const { raw } = readSvg(SKIN_DIR + file);
      expect(raw.includes('<rect'), `${file} 丢了底色就不再无缝`).toBe(true);
    }
  });
});
