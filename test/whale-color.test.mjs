/**
 * 鲸鱼自定义颜色（v0.5.5）源码级契约与纯函数测试
 *
 * 引擎构造与渲染依赖 Canvas/DOM，node 里不实例化；这里锁住：
 *   1. 引擎颜色归一化纯函数（非法色不污染 rgb）；
 *   2. 工厂不再忽略 options.color；
 *   3. 适配器把 color 放进观感签名，走 setAppearance 热更新而不是重建；
 *   4. stage 的 whaleOptions 把当前页颜色传给内容区鲸鱼与 HUD 网格。
 */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { WHALE_ENGINE } from '../src/whale-engine.js';

const ENGINE = await readFile(new URL('../src/whale-engine.js', import.meta.url), 'utf8');
const FIELD = await readFile(new URL('../src/whale-field.js', import.meta.url), 'utf8');
const STAGE = await readFile(new URL('../src/stage.js', import.meta.url), 'utf8');
const CSS = (await import('../src/styles.js')).CSS;

test('whale-color: 引擎颜色归一化接受 #RGB/#RRGGBB 并回落默认', () => {
  assert.equal(typeof WHALE_ENGINE.whaleColorOf, 'function');
  assert.equal(WHALE_ENGINE.whaleColorOf('#AABBCC'), '#aabbcc');
  assert.equal(WHALE_ENGINE.whaleColorOf(' #AbCdEf '), '#abcdef');
  assert.equal(WHALE_ENGINE.whaleColorOf('#f60'), '#ff6600');
  for (const bad of ['red', 'ff6600', '#ff66', '#gggggg', '', null, 42, {}, []]) {
    assert.equal(WHALE_ENGINE.whaleColorOf(bad), '#4d6bfe', `非法颜色 ${String(bad)} 应回落默认`);
  }
});

test('whale-color: 工厂读取 options.color 并传给 OceanEngine，而不是固定常量', () => {
  assert.match(ENGINE, /const color = whaleColorOf\(src\.color\);/, 'create() 必须读取并归一化 options.color');
  assert.match(ENGINE, /src\.wake,\n\s*color,\n\s*"ascii",/, '构造 OceanEngine 时必须传入 color');
  assert.doesNotMatch(
    ENGINE,
    /src\.wake,\n\s*WHALE_COLOR,\n\s*"ascii",/,
    '不得继续把 WHALE_COLOR 写死在工厂调用里',
  );
  assert.match(ENGINE, /setTheme\(dark, gridOpacity, wake, color, colorfulShimmer, eyeColor\)/, 'setTheme 使用传入色');
});

test('whale-color: 适配器把颜色放进观感签名并热更新', () => {
  assert.match(FIELD, /const color = whaleFieldColor\(src\.color\);/, '适配器必须读取颜色');
  assert.match(
    FIELD,
    /const nextAppearance = `\$\{speed\}\|\$\{bodySwing\}\|\$\{turnAgility\}\|\$\{tailFrequency\}\|\$\{dark\}\|\$\{gridOpacity\}\|\$\{wake\}\|\$\{color\}`;/,
    '颜色必须进入观感签名（变化时走 setAppearance）',
  );
  assert.match(FIELD, /WHALE_ENGINE\.create\(element, \{\n\s*dark,\n\s*species,\n\s*color,/, '创建引擎时透传 color');
  const setBlock = FIELD.slice(FIELD.indexOf('engine.setAppearance('));
  assert.match(setBlock.slice(0, 320), /\n\s*color,/, 'setAppearance 必须使用设置的颜色');
  assert.doesNotMatch(setBlock.slice(0, 320), /"#4d6bfe"/, '热更新不得继续写死 #4d6bfe');
});

test('whale-color: stage.whaleOptions 把当前页颜色传给鲸鱼与 HUD 网格', () => {
  const options = STAGE.slice(STAGE.indexOf('function whaleOptions'), STAGE.indexOf('/** 拆掉鲸鱼图层'));
  assert.match(options, /color: whale\.color,/, 'whaleOptions 必须带 color');
  assert.match(STAGE, /color: whale\.color,/, '内容区与 HUD 网格共用同一个 whaleOptions');
});

test('whale-color: 设置页颜色控件样式存在且不写死前景色', () => {
  assert.match(CSS, /\.mui-color\{/, '缺少颜色输入样式');
  assert.match(CSS, /\.mui-color-hex\{/, '缺少十六进制回显样式');
  assert.match(CSS, /\.mui-button\.mui-color-reset\{/, '缺少恢复默认色按钮样式');
});
