/**
 * HUD 边栏样式兼容（v0.5.5）契约测试
 *
 * 产品要求：dsh-awesome-hud 面板为边栏样式（.hud-panel[data-style="sidebar"]）时，
 * 面板背景保持 HUD 原生纯色外观，不再显示本插件提供的动效背景、鲸鱼网格与毛玻璃；
 * 卡片样式保持 v0.5.4 行为。这里锁纯函数闸门、装配源码与 CSS 选择器三处约定。
 */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { CSS } from '../src/styles.js';
import { PAGE_CHAT, PAGE_HERO, resolvePanelGridTarget, resolvePanelTargets } from '../src/page.js';
import { resolveHudSidebarCut } from '../src/stage.js';

const STAGE = await readFile(new URL('../src/stage.js', import.meta.url), 'utf8');

function sliceFunction(source, declaration, followedBy) {
  const start = source.indexOf(declaration);
  assert.ok(start >= 0, `找不到 ${declaration}`);
  const end = source.indexOf(followedBy, start);
  assert.ok(end > start, `找不到 ${declaration} 的结束标记`);
  return source.slice(start, end);
}

function blocks(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selector: match[1].trim(),
    body: match[2],
  }));
}

test('sidebar: 纯函数闸门——边栏样式关闭补场/毛玻璃与网格，卡片/缺失保持原行为', () => {
  for (const page of [PAGE_HERO, PAGE_CHAT]) {
    const base = { page, pageEnabled: true, backgroundEnabled: true, master: true, whaleEnabled: true };
    assert.deepEqual(resolvePanelTargets({ ...base, panelStyle: 'sidebar' }), { hud: false });
    assert.deepEqual(resolvePanelTargets({ ...base, panelStyle: 'card' }), { hud: true });
    assert.deepEqual(resolvePanelTargets({ ...base }), { hud: true });
    assert.deepEqual(resolvePanelTargets({ ...base, panelStyle: 'unknown' }), { hud: true });
    assert.equal(resolvePanelGridTarget({ ...base, panelStyle: 'sidebar' }), false);
    assert.equal(resolvePanelGridTarget({ ...base, panelStyle: 'card' }), true);
    assert.equal(resolvePanelGridTarget({ ...base }), true);
  }
  // 边栏样式不得绕过页面/开关闸门
  assert.deepEqual(
    resolvePanelTargets({ page: PAGE_CHAT, pageEnabled: true, backgroundEnabled: false, panelStyle: 'sidebar' }),
    { hud: false },
  );
  assert.equal(resolvePanelGridTarget({ page: PAGE_CHAT, master: false, pageEnabled: true, whaleEnabled: true }), false);
});

test('sidebar: syncRoot 读取面板样式并据此写玻璃标记', () => {
  const body = sliceFunction(STAGE, 'function syncRoot', '// ---- 自检');
  assert.match(body, /hudPanelStyleOf\(hudPanelEl\)/, '玻璃闸门必须读取 HUD 面板样式');
  assert.match(body, /panelStyle: hudPanelStyleOf\(hudPanelEl\)/, 'control 把 panelStyle 传给 resolvePanelTargets');
  assert.match(body, /resolvePanelTargets\(\{/, '仍走纯函数闸门');
});

test('sidebar: syncHudBackdrop 读取样式并跳过边栏，保持原有补场参数契约', () => {
  const body = sliceFunction(STAGE, 'function syncHudBackdrop', 'function hudGridWanted');
  assert.match(body, /hudPanelStyleOf\(panel\)/, '补场必须识别边栏样式');
  assert.match(body, /resolvePanelTargets\(\{/, '补场闸门走 resolvePanelTargets');
  assert.match(body, /panelStyle,/, '必须把 panelStyle 传进闸门');
  assert.match(body, /createField\(hudBackdropEl, \{/, '卡片样式仍需创建补场引擎');
  assert.match(body, /intro: false/, '补场仍不播入场揭示');
  assert.match(body, /interact: pageBackground\.interact/, '补场交互仍来自当前页背景设置');
});

test('sidebar: 网格闸门读取样式并在边栏下销毁，卡片样式仍跟随鲸鱼开关', () => {
  const grid = sliceFunction(STAGE, 'function hudGridWanted', 'function syncHudWhale');
  assert.match(grid, /resolvePanelGridTarget\(\{/, '网格闸门走纯函数');
  assert.match(grid, /panelStyle,/, '必须把 panelStyle 传进网格闸门');
  assert.doesNotMatch(grid, /backgroundScopeOf/, '网格仍不得读背景开关');
  const sync = sliceFunction(STAGE, 'function syncHudWhale', '/** 面板会随窗口缩放');
  assert.match(sync, /hudPanelStyleOf\(panel\)/, 'syncHudWhale 必须识别边栏样式');
  assert.match(sync, /hudGridWanted\(state, panelStyle\)/, '网格开关必须接收面板样式');
  assert.match(sync, /destroyHudWhale\(\)/, '边栏/关闭时必须销毁网格层');
});

test('sidebar: 安装时观察 data-style / data-side / data-overlay 变化以即时重算', () => {
  const install = sliceFunction(STAGE, 'function install', 'return { install, diagnose };');
  assert.match(
    install,
    /attributeFilter:\s*\["data-style",\s*"data-side",\s*"data-overlay"\]/,
    '必须观察 HUD 样式、停靠侧与浮层模式变化',
  );
  assert.match(install, /subtree:\s*true/, '观察范围需覆盖面板子树');
  assert.match(install, /schedule\(true\)/, '样式切换走立即同步');
});

test('sidebar: 内容区裁切纯函数——右侧面板收右边、左侧面板收左边、不重叠归零', () => {
  const box = { left: 0, top: 0, right: 1220, width: 1220, height: 800 };
  // 右侧边栏：内容面仍铺到视口右缘，面板左缘在 920 → 收右边 300。
  assert.deepEqual(
    resolveHudSidebarCut({ box, panel: { left: 920, right: 1220, width: 300 }, side: 'right' }),
    { left: 0, right: 300 },
  );
  // 左侧边栏：面板右缘在 300 → 收左边 300。
  assert.deepEqual(
    resolveHudSidebarCut({ box, panel: { left: 0, right: 300, width: 300 }, side: 'left' }),
    { left: 300, right: 0 },
  );
  // 浮层模式：面板离视口边 8px 时，图层仍应裁到面板左缘（含缝隙）。
  assert.deepEqual(
    resolveHudSidebarCut({ box, panel: { left: 912, right: 1212, width: 300 }, side: 'right' }),
    { left: 0, right: 308 },
  );
  // 内容面已经被收窄到面板左侧（不重叠）：不裁切。
  assert.deepEqual(
    resolveHudSidebarCut({
      box: { left: 0, right: 900, width: 900 },
      panel: { left: 920, right: 1220, width: 300 },
      side: 'right',
    }),
    { left: 0, right: 0 },
  );
  // 面板在右侧但未传 side 时按几何判定。
  assert.deepEqual(
    resolveHudSidebarCut({ box, panel: { left: 920, right: 1220, width: 300 } }),
    { left: 0, right: 300 },
  );
  // 垃圾输入不抛错。
  for (const input of [undefined, null, 0, '', {}, { panel: null }, { box: {}, panel: {} }]) {
    assert.deepEqual(resolveHudSidebarCut(input), { left: 0, right: 0 });
  }
});

test('sidebar: syncHudSidebarCut 仅在边栏样式写入裁切变量，clearRoot 清理', () => {
  const body = sliceFunction(STAGE, 'function syncHudSidebarCut', 'function syncRoot');
  assert.match(body, /!state\.enabled \|\| hudPanelStyleOf\(panel\) !== "sidebar"/, '总开关关闭或非边栏样式不得裁切');
  assert.match(body, /setFlag\(root, "data-mui-hud-sidebar", false\)/, '非边栏样式移除裁切属性');
  assert.match(body, /setVar\(root, "--mui-hud-cut-left", "0px"\)/, '非边栏样式左裁切归零');
  assert.match(body, /setVar\(root, "--mui-hud-cut-right", "0px"\)/, '非边栏样式右裁切归零');
  assert.match(body, /resolveHudSidebarCut\(\{/, '裁切量由纯函数计算');
  assert.match(body, /setVar\(root, "--mui-hud-cut-left", `\$\{cut\.left\}px`\)/);
  assert.match(body, /setVar\(root, "--mui-hud-cut-right", `\$\{cut\.right\}px`\)/);
  const clear = sliceFunction(STAGE, 'function clearRoot', 'function clearStage');
  assert.match(clear, /"data-mui-hud-sidebar"/, 'clearRoot 必须清理裁切属性');
  assert.match(clear, /--mui-hud-cut-left/, 'clearRoot 必须清理左裁切变量');
  assert.match(clear, /--mui-hud-cut-right/, 'clearRoot 必须清理右裁切变量');
  assert.match(STAGE, /syncRoot\(state, dark\);\n\s*\/\/ v0\.5\.5：HUD 边栏样式下先收紧内容区图层[\s\S]*?syncHudSidebarCut\(state\);/, 'sync() 必须在内容区图层同步前调用裁切');
});

test('sidebar: 边栏裁切 CSS 只作用于插件自有内容区图层', () => {
  const rule = blocks(CSS).find(
    (block) =>
      /\[data-mui-hud-sidebar\]/.test(block.selector) &&
      /\[data-mui-field\]:not\(\[data-mui-field-hud\]\)/.test(block.selector) &&
      /\[data-mui-whale\]/.test(block.selector),
  );
  assert.ok(rule, '缺少 HUD 边栏样式下内容区图层裁切规则');
  assert.match(rule.selector, /html\[data-mui-hud-sidebar\]/, '裁切必须受边栏样式根属性约束');
  assert.match(rule.body, /left:\s*var\(--mui-hud-cut-left,\s*0px\)/);
  assert.match(rule.body, /right:\s*var\(--mui-hud-cut-right,\s*0px\)/);
  assert.doesNotMatch(rule.selector, /\.hud-panel/, '裁切规则不得直接改写 HUD 面板');
});

test('sidebar: 自检回读面板样式与边栏判定', () => {
  assert.match(STAGE, /style=\$\{hudPanel \? String\(hudPanel\.getAttribute\("data-style"\) \|\| "card"\) : "-"\}/);
  assert.match(STAGE, /sidebar=\$\{hudPanel && hudPanel\.getAttribute\("data-style"\) === "sidebar" \? "yes" : "no"\}/);
});

test('sidebar: HUD 毛玻璃规则全部排除 data-style="sidebar"', () => {
  const glass = blocks(CSS).filter(
    (block) =>
      /\[data-mui-hud-glass\]/.test(block.selector) &&
      /\.hud-panel/.test(block.selector) &&
      !/\[data-composer-card\]/.test(block.selector),
  );
  assert.ok(glass.length >= 3, '应至少有宿主、::before、暗色与 @supports 覆盖规则');
  for (const block of glass) {
    assert.match(
      block.selector,
      /\.hud-panel:not\(\[data-style="sidebar"\]\)/,
      `HUD 玻璃规则必须排除边栏样式：${block.selector}`,
    );
  }
});
