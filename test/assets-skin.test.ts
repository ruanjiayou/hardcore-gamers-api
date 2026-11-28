import { describe, expect, test } from 'bun:test';
import { SEED_ASSET_PACKS, SEED_TIME } from '../src/seed.data';
import {
  SKIN_TYPES,
  composeManifest,
  normalizeSkinMeta,
  validateSkinMeta,
} from '../src/services/AssetsService';
import type { IAsset, IAssetPack } from '../src/types';

const packs = SEED_ASSET_PACKS as IAssetPack[];

/** 造一条 snake 分组的皮肤资源 */
function skin(key: string, url: string, meta: Record<string, unknown> = {}): IAsset {
  return {
    _id: `default_snake_snake_${key}`,
    pack: 'default',
    game: 'snake',
    group: 'snake',
    key,
    label: key,
    kind: 'image',
    url,
    meta,
    equippable: true,
    free: true,
    status: 1,
    order: 0,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  };
}

/** 造一条非皮肤图（食物），用来验证 skinType 不会漏到别的分组 */
function food(key: string, url: string): IAsset {
  return { ...skin(key, url), _id: `default_snake_food_${key}`, group: 'food', equippable: false };
}

const manifestOf = (rows: IAsset[]) => composeManifest(packs, rows, { game: 'snake' });

/**
 * 皮肤类型：一张图 → 一套部件集合。
 *
 * 关键设计（GM-snake-39）：`skin_type` 是**编辑期模板**（后台据此显示哪几个上传槽、
 * 校验张数），**运行期只认部件**——有 head 图就画头、有 alt 就交替、有 tail 就收尾。
 * 所以「声明了却没填」不会让客户端崩，只是少画一个部件。
 */
describe('GM-snake-39 皮肤类型归一化', () => {
  test('存量数据（meta 全空）就是单图皮肤：body 取 url', () => {
    const p = normalizeSkinMeta(undefined, '/skins/a.svg');
    expect(p.skinType).toBe('single');
    expect(p.body).toBe('/skins/a.svg');
    expect(p.head).toBe('');
    expect(p.tail).toBe('');
    expect(p.bodyAlt).toBe('');
  });

  test('只有 head 没有 typ：旧约定按头身图处理（向后兼容）', () => {
    const p = normalizeSkinMeta({ head: '/h.svg' }, '/b.svg');
    expect(p.skinType).toBe('head_body');
    expect(p.head).toBe('/h.svg');
    expect(p.body).toBe('/b.svg');
  });

  test('五种类型都能原样读回', () => {
    const cases: [string, Record<string, unknown>][] = [
      ['single', { skin_type: 'single', body: '/b.svg' }],
      ['head_body', { skin_type: 'head_body', body: '/b.svg', head: '/h.svg' }],
      ['head_body_tail', { skin_type: 'head_body_tail', body: '/b.svg', head: '/h.svg', tail: '/t.svg' }],
      ['alt_body', { skin_type: 'alt_body', body: '/b.svg', body_alt: '/b2.svg' }],
      ['head_alt_body_tail', { skin_type: 'head_alt_body_tail', body: '/b.svg', body_alt: '/b2.svg', head: '/h.svg', tail: '/t.svg' }],
    ];
    for (const [type, meta] of cases) {
      expect(normalizeSkinMeta(meta, '/fallback.svg').skinType).toBe(type as any);
    }
    expect(SKIN_TYPES.length).toBe(5);
  });

  test('非法 skin_type 不采信，按实际部件推断', () => {
    expect(normalizeSkinMeta({ skin_type: 'weird', head: '/h.svg' }, '/b.svg').skinType).toBe('head_body');
    expect(normalizeSkinMeta({ skin_type: 'weird', body_alt: '/b2.svg' }, '/b.svg').skinType).toBe('alt_body');
  });

  test('meta.body 优先于 url（url 是列表缩略图，body 才是身体图）', () => {
    expect(normalizeSkinMeta({ body: '/real-body.svg' }, '/thumb.svg').body).toBe('/real-body.svg');
    expect(normalizeSkinMeta({}, '/thumb.svg').body).toBe('/thumb.svg');
  });

  test('空串槽位一律当「没有」，不产生 ":head" 这种半截 key', () => {
    const p = normalizeSkinMeta({ head: '', tail: '', body_alt: '' }, '/b.svg');
    expect(p.skinType).toBe('single');
    expect([p.head, p.tail, p.bodyAlt]).toEqual(['', '', '']);
  });
});

describe('GM-snake-39 后台保存校验：类型要求的槽位必须齐全', () => {
  test('单图只要 body', () => {
    expect(validateSkinMeta({ skin_type: 'single' }, '/b.svg')).toEqual([]);
    expect(validateSkinMeta({ skin_type: 'single' }, '')).toEqual(['body']);
  });

  test('头身尾三张缺一不可', () => {
    expect(validateSkinMeta({ skin_type: 'head_body_tail', head: '/h', tail: '/t' }, '/b')).toEqual([]);
    expect(validateSkinMeta({ skin_type: 'head_body_tail', tail: '/t' }, '/b')).toEqual(['head']);
    expect(validateSkinMeta({ skin_type: 'head_body_tail', head: '/h' }, '/b')).toEqual(['tail']);
  });

  test('交替身体必须两张', () => {
    expect(validateSkinMeta({ skin_type: 'alt_body' }, '/b')).toEqual(['bodyAlt']);
    expect(validateSkinMeta({ skin_type: 'head_alt_body_tail', body_alt: '/b2' }, '/b')).toEqual(['head', 'tail']);
  });
});

describe('GM-snake-39 清单下发四种部件槽', () => {
  test('头身尾：images 里三张 key 齐全，item 带 skinType/tail', () => {
    const m = manifestOf([skin('three', '/b.svg', { skin_type: 'head_body_tail', head: '/h.svg', tail: '/t.svg' })]);
    const id = 'default_snake_snake_three';
    expect(m.images[id]).toBe('/b.svg');
    expect(m.images[`${id}:head`]).toBe('/h.svg');
    expect(m.images[`${id}:tail`]).toBe('/t.svg');
    const item = m.groups.snake.items[0];
    expect(item.skinType).toBe('head_body_tail');
    expect(item.tail).toBe('/t.svg');
    expect(item.bodyAlt).toBeUndefined();
  });

  test('交替身体：两张身体图分别落在 id 与 id:alt', () => {
    const m = manifestOf([skin('alt', '/b.svg', { skin_type: 'alt_body', body_alt: '/b2.svg' })]);
    const id = 'default_snake_snake_alt';
    expect(m.images[id]).toBe('/b.svg');
    expect(m.images[`${id}:alt`]).toBe('/b2.svg');
    expect(m.images[`${id}:tail`]).toBeUndefined();
    const item = m.groups.snake.items[0];
    expect(item.skinType).toBe('alt_body');
    expect(item.bodyAlt).toBe('/b2.svg');
  });

  test('全功能四张：head / body / alt / tail 全部下发', () => {
    const m = manifestOf([
      skin('full', '/b.svg', { skin_type: 'head_alt_body_tail', head: '/h.svg', body_alt: '/b2.svg', tail: '/t.svg' }),
    ]);
    const id = 'default_snake_snake_full';
    expect(Object.keys(m.images).sort()).toEqual([id, `${id}:alt`, `${id}:head`, `${id}:tail`].sort());
    expect(m.groups.snake.items[0].skinType).toBe('head_alt_body_tail');
  });

  test('非皮肤图（食物）不带 skinType，也不产生 :head/:alt 之类的 key', () => {
    const m = manifestOf([food('small', '/f.svg'), skin('plain', '/s.svg')]);
    expect(m.groups.food.items[0].skinType).toBeUndefined();
    expect(Object.keys(m.images)).toEqual(['default_snake_food_small', 'default_snake_snake_plain']);
  });

  test('单图皮肤的 images 里只有一条，不凭空加空串 key', () => {
    const m = manifestOf([skin('plain', '/s.svg')]);
    expect(Object.keys(m.images)).toEqual(['default_snake_snake_plain']);
    expect(m.groups.snake.items[0].skinType).toBe('single');
  });
});
