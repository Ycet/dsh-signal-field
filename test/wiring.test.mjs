import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * 装配冒烟测试（不是视觉验证）
 *
 * 目的只有一个：在没有浏览器的情况下确认 bundle 的模块接线没有写错
 * （未定义标识符、导出名不匹配、apply 里同步抛错），避免把「一加载就崩」的
 * Client 模块交给运行中的页面。它不渲染任何 React 组件、不检查任何外观，
 * 因此不能替代人工视觉验收。
 */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** 最小元素替身：只要够 apply() 同步路径跑通即可。 */
/**
 * 最小元素替身：够 apply() 同步路径跑通，并且**记录属性**——
 * 作用范围的核心证据就是「哪些页面被写上了 data-mui* 属性」。
 */
function element(tag) {
  const attrs = new Map();
  const node = {
    tagName: String(tag).toUpperCase(),
    style: {
      values: new Map(),
      setProperty(name, value) {
        this.values.set(String(name), String(value));
      },
      removeProperty(name) {
        this.values.delete(String(name));
      },
      getPropertyValue(name) {
        return this.values.get(String(name)) || '';
      },
    },
    dataset: {},
    children: [],
    firstChild: null,
    className: '',
    attrs,
    setAttribute(name, value) {
      attrs.set(String(name), value === undefined ? '' : String(value));
    },
    getAttribute(name) {
      const key = String(name);
      return attrs.has(key) ? attrs.get(key) : null;
    },
    removeAttribute(name) {
      attrs.delete(String(name));
    },
    toggleAttribute(name, force) {
      const key = String(name);
      if (force === undefined) {
        if (attrs.has(key)) attrs.delete(key);
        else attrs.set(key, '');
      } else if (force) attrs.set(key, '');
      else attrs.delete(key);
      return attrs.has(key);
    },
    hasAttribute(name) {
      return attrs.has(String(name));
    },
    append(child) {
      // v0.4.0 起记录 parentElement：鲸鱼图层要靠它判断「宿主是否被重建过」，
      // 不记录的话每次 sync 都会被误判成脱离文档而反复重建。
      child.parentElement = node;
      node.children.push(child);
      if (!node.firstChild) node.firstChild = child;
    },
    insertBefore(child, reference) {
      child.parentElement = node;
      const index = reference ? node.children.indexOf(reference) : -1;
      if (index >= 0) {
        node.children.splice(index, 0, child);
        node.firstChild = node.children[0];
        return child;
      }
      node.children.unshift(child);
      node.firstChild = child;
      return child;
    },
    remove() {
      const parent = node.parentElement;
      if (!parent) return;
      const index = parent.children.indexOf(node);
      if (index >= 0) parent.children.splice(index, 1);
      parent.firstChild = parent.children[0] || null;
      node.parentElement = null;
    },
    addEventListener() {},
    removeEventListener() {},
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    closest() {
      return null;
    },
    getBoundingClientRect() {
      // v0.5.3：HUD 面板与内容区的几何由用例按需覆盖（补场/网格的竖带计算需要非零矩形）。
      return node.rect || { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
    },
    getContext() {
      return null;
    },
    clientWidth: 0,
    clientHeight: 0,
    isConnected: true,
  };
  return node;
}

/**
 * @param {{ conversationPhase?: string }} [options]
 *   传入 conversationPhase 时，模拟「停在某个会话页」——`[data-conversation-content]` 可被查到。
 *   不传则模拟面板页（插件管理页/自动化任务页），即本插件不该介入的页面。
 */
function documentStub(options) {
  const doc = element('#document');
  doc.head = element('head');
  doc.body = element('body');
  doc.documentElement = element('html');
  doc.createElement = (tag) => element(tag);
  doc.createElementNS = (_ns, tag) => element(tag);
  doc.fonts = { ready: Promise.resolve(), load: () => Promise.resolve() };
  doc.hidden = false;

  const phase = options && options.conversationPhase;
  const conversation = phase ? element('div') : null;
  if (conversation) conversation.setAttribute('data-content-phase', phase);
  doc.conversation = conversation;

  // v0.5.3：可选地模拟 dsh-awesome-hud 的悬浮面板（.hud-panel 挂在 shell.overlay 里）。
  // 几何给非零值，补场与 HUD 网格层的竖带计算才会真正执行。
  const panel = options && options.hudPanel ? element('section') : null;
  if (panel) {
    panel.className = 'hud-panel';
    panel.setAttribute('data-side', 'right');
    // v0.5.5：HUD 面板样式（card / sidebar），缺省模拟现行卡片样式。
    panel.setAttribute('data-style', (options && options.hudPanelStyle) || 'card');
    const overlay = element('div');
    overlay.append(panel);
    doc.body.append(overlay);
    doc.hudPanel = panel;
    doc.hudOverlay = overlay;
    // 内容区 900x800，面板贴住内容区右缘、两侧各留一点视口边距：带子应为 900→1220。
    // v0.5.5 新增 hudPanelOverlap：模拟边栏样式下内容面仍铺到视口右缘、被面板盖住 300px 的布局。
    const overlap = !!(options && options.hudPanelOverlap);
    if (conversation) {
      conversation.rect = overlap
        ? { left: 0, top: 0, width: 1220, height: 800, right: 1220, bottom: 800 }
        : { left: 0, top: 0, width: 900, height: 800, right: 900, bottom: 800 };
    }
    panel.rect = overlap
      ? { left: 920, top: 12, width: 300, height: 760, right: 1220, bottom: 772 }
      : { left: 908, top: 12, width: 300, height: 760, right: 1208, bottom: 772 };
    doc.documentElement.clientWidth = 1220;
    doc.documentElement.clientHeight = 820;
  }

  // v0.5.1：模拟聊天页里的子视图标记（轨迹的滚动容器 / 统计表头），
  // 用来验证「切到轨迹、统计视图后鲸鱼图层仍在，且 data-mui-active 不被收回」。
  const view = options && options.conversationView;
  const marked = {};
  if (view === 'trajectory') marked.trajectory = element('div');
  if (view === 'stats') marked.stats = element('div');
  doc.querySelector = (selector) => {
    if (!conversation) return null;
    const sel = String(selector);
    if (sel === '[data-conversation-content]') return conversation;
    if (sel === '.hud-panel') return panel || null;
    if (sel === '[data-content-phase="hero"]') {
      return conversation.getAttribute('data-content-phase') === 'hero' ? conversation : null;
    }
    if (sel === '[data-trajectory-scroll]') return marked.trajectory || null;
    if (sel === '[data-conversation-composer-overlay]') return marked.stats || null;
    if (sel === 'table th') return null;
    return null;
  };
  return doc;
}

function reactStub() {
  return {
    createElement: (type, props, ...children) => ({ type, props, children }),
    Fragment: Symbol('Fragment'),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useMemo: (factory) => factory(),
    useCallback: (fn) => fn,
    useRef: (value) => ({ current: value }),
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
  };
}

/** 载入 bundle，返回模块导出与替身 DOM（便于断言作用域属性）。 */
async function loadModule(options) {
  const source = await readFile(join(ROOT, 'client.js'), 'utf8');
  let captured = null;
  const windowStub = {
    __ModuleLoader__: {
      load(spec) {
        captured = spec;
      },
    },
    addEventListener() {},
    removeEventListener() {},
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    localStorage: {
      // options.settings 传入时把它当作已落盘的存档（键名与 settings.js 的 STORAGE_KEY 一致）；
      // 其它键一律返回 null，避免旧键迁移逻辑被误触发。
      getItem: (key) =>
        options && typeof options.settings === 'string' && key === 'dsh-signal-field:v1'
          ? options.settings
          : null,
      setItem: () => {},
      removeItem: () => {},
    },
    getComputedStyle: () => ({ getPropertyValue: () => '', fontSize: '16px' }),
  };
  const doc = documentStub(options);
  const noopObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  };
  const run = new Function(
    'window',
    'document',
    'getComputedStyle',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'MutationObserver',
    'ResizeObserver',
    'IntersectionObserver',
    'performance',
    'localStorage',
    source,
  );
  run(
    windowStub,
    doc,
    windowStub.getComputedStyle,
    windowStub.requestAnimationFrame,
    windowStub.cancelAnimationFrame,
    noopObserver,
    noopObserver,
    noopObserver,
    { now: () => 0 },
    windowStub.localStorage,
  );
  assert.ok(captured, 'bundle 必须调用 window.__ModuleLoader__.load');
  const mod = captured.factory((id) => {
    if (id === 'react') return reactStub();
    throw new Error(`包装器不该 require 除 react 之外的包：${id}`);
  });
  return { captured, mod, doc };
}

test('wiring: bundle 通过 ModuleLoader 注册，id 与包名一致', async () => {
  const manifest = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
  const { captured } = await loadModule();
  assert.equal(captured.id, manifest.name);
  assert.equal(typeof captured.factory, 'function');
});

test('wiring: 模块导出 apply / inject，inject 声明 slots / locale', async () => {
  const { mod } = await loadModule();
  assert.equal(typeof mod.apply, 'function');
  // v0.1.1 起页面判定只看 [data-conversation-content]，不再需要 layout 服务。
  assert.deepEqual(mod.inject, ['slots', 'locale']);
});

test('wiring: apply(ctx) 在空壳环境下同步跑通并完成注册', async () => {
  const { mod, doc } = await loadModule();
  const effects = [];
  const registrations = [];
  const injections = [];
  const ctx = {
    effect(factory) {
      const dispose = factory();
      effects.push(dispose);
      return () => {};
    },
    locale: {
      register() {
        return () => {};
      },
      bind() {
        return (key) => key;
      },
    },
    slots: {
      inject(key, callback) {
        injections.push(key);
        callback();
      },
      register(options, component) {
        registrations.push({ options, component });
        return () => {};
      },
    },
    get() {
      return null;
    },
  };

  await assert.doesNotReject(async () => mod.apply(ctx));

  assert.deepEqual(injections, ['settings.section']);
  const section = registrations.find((item) => item.options.id === 'signal-field');
  assert.ok(section, '必须注册 id=signal-field 的设置页');
  assert.equal(section.options.name, 'settings.section');
  assert.equal(section.options.order, 58);
  assert.equal(section.options.locale, 'signal-field');
  assert.equal(typeof section.component, 'function');
  // 前六个 effect：locale / styles / stage（以及后续可能的扩展），至少要有可调用的清理函数
  assert.ok(effects.length >= 3);
  for (const dispose of effects) {
    assert.equal(typeof dispose === 'function' || dispose === undefined, true);
  }
  // 没有会话内容面 = 不在作用范围：不得在任何地方留下作用域标记。
  const root = doc.documentElement;
  for (const attr of [
    'data-mui',
    'data-mui-active',
    'data-mui-dark',
    'data-mui-glass-hero',
    'data-mui-glass-chat',
  ]) {
    assert.equal(root.hasAttribute(attr), false, `面板页不应写入 ${attr}`);
  }
});

test('wiring: 停在会话页（hero）时进入挂载路径且不抛错', async () => {
  const { mod, doc } = await loadModule({ conversationPhase: 'hero' });
  const ctx = {
    effect(factory) {
      const dispose = factory();
      return () => {
        if (typeof dispose === 'function') dispose();
      };
    },
    locale: { register: () => () => {}, bind: () => (key) => key },
    slots: {
      inject(_key, callback) {
        callback();
      },
      register() {
        return () => {};
      },
    },
  };

  // 无 WebGL2 / 无 Canvas2D 的替身环境下引擎会降级，但装配本身不允许抛错。
  assert.doesNotThrow(() => mod.apply(ctx));

  const root = doc.documentElement;
  assert.equal(root.hasAttribute('data-mui'), true, '会话页应写入作用域根属性');
  assert.equal(root.hasAttribute('data-mui-glass-hero'), true, 'hero 页应开启 hero 毛玻璃作用域');
  assert.equal(root.hasAttribute('data-mui-glass-chat'), false, 'hero 页不应开启聊天页毛玻璃作用域');
  assert.equal(root.hasAttribute('data-mui-hud-glass'), true, 'HUD 面板毛玻璃默认开启');
  assert.equal(root.hasAttribute('data-mui-rightbar-bg'), false, 'v0.2.4 起不再写右栏属性（能力已移除）');
  assert.equal(doc.conversation.hasAttribute('data-mui-surface'), true, '会话内容面应被标记为图层宿主');
  assert.ok(doc.conversation.children.length >= 1, '应在会话内容面内插入背景图层');
});

test('wiring: 停在聊天会话页（active）时只开聊天页作用域', async () => {
  const { mod, doc } = await loadModule({ conversationPhase: 'active' });
  const ctx = {
    effect(factory) {
      const dispose = factory();
      return () => {
        if (typeof dispose === 'function') dispose();
      };
    },
    locale: { register: () => () => {}, bind: () => (key) => key },
    slots: {
      inject(_key, callback) {
        callback();
      },
      register() {
        return () => {};
      },
    },
  };

  assert.doesNotThrow(() => mod.apply(ctx));

  const root = doc.documentElement;
  assert.equal(root.hasAttribute('data-mui'), true);
  assert.equal(root.hasAttribute('data-mui-glass-chat'), true, '聊天页应开启聊天页毛玻璃作用域');
  assert.equal(root.hasAttribute('data-mui-glass-hero'), false, '聊天页不应开启 hero 毛玻璃作用域');
});

test('wiring: 面板页上残留的作用域属性会被清理干净', async () => {
  // 模拟「刚从会话页切到插件管理页」：此时 <html> 上还挂着上一页的标记。
  const { mod, doc } = await loadModule();
  const root = doc.documentElement;
  const scopeAttrs = [
    'data-mui',
    'data-mui-active',
    'data-mui-dark',
    'data-mui-glass-hero',
    'data-mui-glass-chat',
    'data-mui-title-static',
    'data-mui-hud-sidebar',
  ];
  for (const attr of scopeAttrs) root.setAttribute(attr, '');
  assert.equal(scopeAttrs.every((attr) => root.hasAttribute(attr)), true);

  const ctx = {
    effect(factory) {
      const dispose = factory();
      return () => {
        if (typeof dispose === 'function') dispose();
      };
    },
    locale: { register: () => () => {}, bind: () => (key) => key },
    slots: {
      inject(_key, callback) {
        callback();
      },
      register() {
        return () => {};
      },
    },
  };

  assert.doesNotThrow(() => mod.apply(ctx));

  for (const attr of scopeAttrs) {
    assert.equal(root.hasAttribute(attr), false, `面板页不应残留 ${attr}`);
  }
});

test('wiring: 设置页 inject 暴露 store / status / t 三个面', async () => {
  const { mod } = await loadModule();
  let options = null;
  const ctx = {
    effect(factory) {
      factory();
      return () => {};
    },
    locale: { register: () => () => {}, bind: () => (key) => key },
    slots: {
      inject(_key, callback) {
        callback();
      },
      register(config) {
        options = config;
        return () => {};
      },
    },
    get: () => null,
  };
  mod.apply(ctx);
  assert.ok(options && typeof options.inject === 'function');
  const injected = options.inject();
  assert.equal(typeof injected.store.getSnapshot, 'function');
  assert.equal(typeof injected.store.update, 'function');
  assert.equal(typeof injected.status.getSnapshot, 'function');
  assert.equal(typeof injected.t, 'function');
  assert.equal(injected.t('title'), 'title');
});

test('wiring: 自检文本可生成（覆盖座位背衬与 HUD 补场两段）', async () => {
  // diagnose() 只读 DOM，不写任何状态；它挂在设置页 inject 上，是实机排障的唯一入口，
  // 因此在没有浏览器的环境里至少确认它跑得通、且不会漏掉 v0.2.5 新加的两段回读。
  const { mod } = await loadModule({ conversationPhase: 'active' });
  let options = null;
  const ctx = {
    effect(factory) {
      factory();
      return () => {};
    },
    locale: { register: () => () => {}, bind: () => (key) => key },
    slots: {
      inject(_key, callback) {
        callback();
      },
      register(config) {
        options = config;
        return () => {};
      },
    },
    get: () => null,
  };
  mod.apply(ctx);
  const injected = options.inject();
  assert.equal(typeof injected.diagnose, 'function');
  const text = injected.diagnose();
  assert.equal(typeof text, 'string');
  assert.match(text, /seatVeil:/, '自检应回读座位背衬');
  assert.match(text, /hudBackdrop:/, '自检应回读 HUD 补场');
  assert.match(text, /sameAsPanel=/, '自检应回读补场与面板是否同层');
  // v0.5.4：标题舞台与滚动容器余量（滚动条回归只靠这两行判断）
  assert.match(text, /titleStage:/, '自检应回读标题舞台');
  assert.match(text, /titleScroll:/, '自检应回读滚动容器余量');
});

// ---- v0.4.0：鲸鱼图层的装配 ------------------------------------------------

/** 在给定存档下装配一次，返回替身 DOM 与鲸鱼图层查询结果。 */
async function mountWith(settings, conversationPhase = 'hero', conversationView, extra) {
  const { mod, doc } = await loadModule({
    conversationPhase,
    conversationView,
    settings: settings === undefined ? undefined : JSON.stringify(settings),
    ...(extra || {}),
  });
  const ctx = {
    effect(factory) {
      const dispose = factory();
      return () => {
        if (typeof dispose === 'function') dispose();
      };
    },
    locale: { register: () => () => {}, bind: () => (key) => key },
    slots: {
      inject(_key, callback) {
        callback();
      },
      register() {
        return () => {};
      },
    },
  };
  mod.apply(ctx);
  const layers = doc.conversation.children.filter((child) => child.hasAttribute('data-mui-whale'));
  return { doc, layers, panel: doc.hudPanel || null, overlay: doc.hudOverlay || null };
}

test('wiring: hero 页默认挂出鲸鱼图层，且引擎失败时走兜底不抛错', async () => {
  // 替身没有 Canvas2D（getContext 返回 null），所以引擎必定构造失败；
  // 这一条同时验证「图层挂上了」与「失败被兜住、没把 apply 炸掉」。
  const { layers } = await mountWith(undefined);
  assert.equal(layers.length, 1, 'hero 页应恰好有一个鲸鱼图层');
  const layer = layers[0];
  assert.equal(layer.hasAttribute('aria-hidden'), true, '鲸鱼图层必须对读屏隐藏');
  assert.equal(layer.children.length, 1, '图层里应有一个 canvas');
  assert.equal(layer.children[0].tagName, 'CANVAS');
  assert.equal(layer.hasAttribute('data-whale-fallback'), true, '无 Canvas2D 时应标记兜底状态');
});

test('wiring: 鲸鱼开关关闭时不建图层', async () => {
  // v0.5.0：鲸鱼挂在新建会话页分组下
  const { layers } = await mountWith({ pages: { hero: { whale: { enabled: false } } } });
  assert.equal(layers.length, 0, '关掉鲸鱼开关后不该有任何鲸鱼图层');
});

test('wiring: 「新建会话页」总开关关闭时不建图层（页面开关是上级）', async () => {
  const { layers } = await mountWith({ pages: { hero: { enabled: false } } });
  assert.equal(layers.length, 0, '页面总开关关闭时鲸鱼也应停用');
});

test('wiring: 聊天会话页默认也挂出鲸鱼图层（v0.5.1）', async () => {
  const { layers } = await mountWith(undefined, 'active');
  assert.equal(layers.length, 1, '聊天页默认应有一个鲸鱼图层');
  assert.equal(layers[0].hasAttribute('data-mui-whale'), true);
});

test('wiring: 聊天页的鲸鱼开关独立于新建页', async () => {
  // 只关聊天页：新建页那份仍开着
  const off = await mountWith({ version: 3, pages: { chat: { whale: { enabled: false } } } }, 'active');
  assert.equal(off.layers.length, 0, '关掉聊天页鲸鱼开关后不该有图层');
  const heroStill = await mountWith({ version: 3, pages: { chat: { whale: { enabled: false } } } }, 'hero');
  assert.equal(heroStill.layers.length, 1, '新建页不应被聊天页的鲸鱼开关牵连');
});

test('wiring: 总开关关闭时不建鲸鱼图层', async () => {
  const { layers } = await mountWith({ enabled: false });
  assert.equal(layers.length, 0, '总开关关闭后不该有任何鲸鱼图层');
});

// ---- v0.5.1：聊天页的「轨迹」「统计」子视图 ---------------------------------

/**
 * 三个子视图共用同一个 `[data-conversation-content]`，插件的页面分类与挂载点不变，
 * 因此切视图**不应**销毁鲸鱼图层；真正可能出事的是视图根的不透明底色。
 * 这里锁两件事：
 *   1. 轨迹/统计视图下鲸鱼图层仍在内容面里；
 *   2. `data-mui-active` 仍写着（样式层靠它清掉视图底色），且只开鲸鱼时也要写。
 */
test('wiring: 聊天页切到「轨迹」视图时鲸鱼图层仍在，且 data-mui-active 保留', async () => {
  const { doc } = await mountWith(undefined, 'active', 'trajectory');
  assert.equal(doc.documentElement.hasAttribute('data-mui-active'), true, '视图底色需要这个属性才能被清掉');
  const layers = doc.conversation.children.filter((child) => child.hasAttribute('data-mui-whale'));
  assert.equal(layers.length, 1, '轨迹视图下鲸鱼图层不应被拆掉');
});

test('wiring: 聊天页切到「统计」视图时鲸鱼图层仍在，且 data-mui-active 保留', async () => {
  const { doc } = await mountWith(undefined, 'active', 'stats');
  assert.equal(doc.documentElement.hasAttribute('data-mui-active'), true);
  const layers = doc.conversation.children.filter((child) => child.hasAttribute('data-mui-whale'));
  assert.equal(layers.length, 1, '统计视图下鲸鱼图层不应被拆掉');
});

test('wiring: 只开鲸鱼、关掉背景时 data-mui-active 仍要写（否则视图底色盖住鲸鱼）', async () => {
  // 关掉聊天页背景，只留鲸鱼：这正是「轨迹页看不到鲸鱼」的高风险组合。
  const { doc } = await mountWith(
    { version: 3, pages: { chat: { background: { enabled: false }, whale: { enabled: true } } } },
    'active',
    'trajectory',
  );
  const root = doc.documentElement;
  // data-mui-active 的语义是「这一页至少有一层图层在跑」，只开鲸鱼时同样要写：
  // 内容容器、输入框座位与视图根的底色都靠它清掉，缺了鲸鱼就会被整片盖住。
  assert.equal(root.hasAttribute('data-mui-active'), true, '只开鲸鱼时也必须写 data-mui-active');
  const layers = doc.conversation.children.filter((child) => child.hasAttribute('data-mui-whale'));
  assert.equal(layers.length, 1, '背景关掉不应牵连鲸鱼');
  // 反证：背景图层本身不应再有 data-on
  const fieldLayer = doc.conversation.children.find((child) => child.hasAttribute('data-mui-field'));
  assert.equal(fieldLayer && fieldLayer.hasAttribute('data-on'), false, '背景关掉后信号场不应显示');
});

test('wiring: 两页都关掉动效后 data-mui-active 不残留', async () => {
  const { doc } = await mountWith(
    {
      version: 3,
      pages: {
        hero: { enabled: true, background: { enabled: false }, whale: { enabled: false } },
        chat: { enabled: true, background: { enabled: false }, whale: { enabled: false } },
      },
    },
    'active',
  );
  assert.equal(doc.documentElement.hasAttribute('data-mui-active'), false, '没有任何图层时不得留下作用域标记');
});

// ---- v0.5.3：HUD 面板区域的鲸鱼网格层 ---------------------------------------

/** 取 HUD 悬浮层里的网格图层（与内容区的 [data-mui-whale] 区分开）。 */
function hudGridLayers(overlay) {
  if (!overlay) return [];
  return overlay.children.filter((child) => child.hasAttribute('data-mui-whale-hud'));
}

test('wiring: HUD 面板打开时挂出网格层，且排在补场之后、面板之前', async () => {
  // 替身没有 Canvas2D，引擎必定构造失败——这一条同时验证「图层挂上了」与「失败被兜住」。
  const { overlay, panel } = await mountWith(undefined, 'hero', undefined, { hudPanel: true });
  const layers = hudGridLayers(overlay);
  assert.equal(layers.length, 1, '面板打开时应有且只有一个 HUD 网格层');
  const layer = layers[0];
  assert.equal(layer.hasAttribute('aria-hidden'), true, '网格层必须对读屏隐藏');
  assert.equal(layer.children.length, 1, '图层里应有一个 canvas');
  assert.equal(layer.children[0].tagName, 'CANVAS');
  // 层序：补场 → 网格 → 面板。网格在补场之前会被盖住，在面板之后会盖住面板。
  const backdrop = overlay.children.find((child) => child.hasAttribute('data-mui-field-hud'));
  assert.ok(backdrop, '默认设置下补场也应在');
  assert.ok(overlay.children.indexOf(backdrop) < overlay.children.indexOf(layer), '补场必须排在网格层之前');
  assert.equal(overlay.children.indexOf(layer), overlay.children.indexOf(panel) - 1, '网格层必须是面板的前一个兄弟');
  // 几何来自与补场相同的竖带：内容区右缘 900 → 视口右缘 1220，高度铺到视口底。
  assert.equal(layer.getAttribute('data-mui-hud-side'), 'right');
  assert.equal(layer.style.left, '900px');
  assert.equal(layer.style.top, '0px');
  assert.equal(layer.style.width, '320px');
  assert.equal(layer.style.height, '820px');
  assert.equal(layer.hasAttribute('data-off'), false, '有几何时不应隐藏');
  assert.equal(layer.hasAttribute('data-whale-fallback'), true, '无 Canvas2D 时应标记兜底状态');
});

test('wiring: 关掉鲸鱼后不建 HUD 网格层（闸门跟随鲸鱼）', async () => {
  const { overlay } = await mountWith(
    { version: 3, pages: { hero: { whale: { enabled: false } } } },
    'hero',
    undefined,
    { hudPanel: true },
  );
  assert.equal(hudGridLayers(overlay).length, 0, '关掉鲸鱼后 HUD 区不该再有网格层');
});

test('wiring: 只关背景、鲸鱼仍开时 HUD 网格层仍在（与背景解耦）', async () => {
  const { overlay } = await mountWith(
    { version: 3, pages: { chat: { background: { enabled: false }, whale: { enabled: true } } } },
    'active',
    undefined,
    { hudPanel: true },
  );
  const layers = hudGridLayers(overlay);
  assert.equal(layers.length, 1, '背景关闭不应牵连 HUD 网格层');
  // 反证：补场跟随背景，这个组合下不应存在。
  const backdrop = overlay.children.find((child) => child.hasAttribute('data-mui-field-hud'));
  assert.equal(backdrop, undefined, '背景关掉后不应创建 HUD 补场');
  // 用户要求：只开鲸鱼、关掉背景时 HUD 不需要毛玻璃。
  // 网格层仍在背后的竖带里，但面板玻璃继续只跟随「背景」。
  const { doc } = await mountWith(
    { version: 3, pages: { chat: { background: { enabled: false }, whale: { enabled: true } } } },
    'active',
    undefined,
    { hudPanel: true },
  );
  const root = doc.documentElement;
  assert.equal(root.hasAttribute('data-mui-hud-glass'), false, '只开鲸鱼时不得强制面板毛玻璃');
});

test('wiring: 只开背景时面板玻璃开（原闸门不变）', async () => {
  const { doc } = await mountWith(
    { version: 3, pages: { chat: { background: { enabled: true }, whale: { enabled: false } } } },
    'active',
    undefined,
    { hudPanel: true },
  );
  const root = doc.documentElement;
  assert.equal(root.hasAttribute('data-mui-hud-glass'), true, '背景开时面板玻璃照旧');
});

test('wiring: 背景与鲸鱼都关时面板回到原生外观', async () => {
  const { doc, overlay } = await mountWith(
    { version: 3, pages: { chat: { background: { enabled: false }, whale: { enabled: false } } } },
    'active',
    undefined,
    { hudPanel: true },
  );
  const root = doc.documentElement;
  assert.equal(root.hasAttribute('data-mui-hud-glass'), false, '没有可模糊内容时玻璃必须关');
  assert.equal(hudGridLayers(overlay).length, 0, '鲸鱼关时不应有网格层');
});

test('wiring: 页总开关关闭时不建 HUD 网格层', async () => {
  const { overlay } = await mountWith(
    { version: 3, pages: { hero: { enabled: false } } },
    'hero',
    undefined,
    { hudPanel: true },
  );
  assert.equal(hudGridLayers(overlay).length, 0, '页总开关关闭时网格层也应停用');
});

test('wiring: 没有 HUD 面板时不建网格层', async () => {
  const { overlay } = await mountWith(undefined, 'hero');
  assert.equal(overlay, null, '未打开面板时不应有悬浮层');
  // 没有面板就没有 HUD 图层；内容区鲸鱼层不受影响。
  const { doc } = await mountWith(undefined, 'hero');
  assert.equal(doc.hudOverlay, undefined);
});

// ---- v0.5.5：HUD 边栏样式保持原生纯色背景 -------------------------------

test('wiring: HUD 边栏样式下不挂补场与网格，不写玻璃标记，内容区图层不受影响', async () => {
  const { doc, overlay, layers } = await mountWith(undefined, 'hero', undefined, {
    hudPanel: true,
    hudPanelStyle: 'sidebar',
  });
  const root = doc.documentElement;
  assert.equal(root.hasAttribute('data-mui-hud-glass'), false, '边栏样式不得写 HUD 玻璃标记');
  const backdrop = overlay.children.find((child) => child.hasAttribute('data-mui-field-hud'));
  assert.equal(backdrop, undefined, '边栏样式不应创建 HUD 补场');
  assert.equal(hudGridLayers(overlay).length, 0, '边栏样式不应创建 HUD 鲸鱼网格');
  // 内容区自己的背景与鲸鱼图层仍按原开关创建（HUD 样式只影响面板区域）。
  assert.ok(
    doc.conversation.children.some((child) => child.hasAttribute('data-mui-field')),
    '内容区信号场不受 HUD 样式影响',
  );
  assert.equal(layers.length, 1, '内容区鲸鱼图层不受 HUD 样式影响');
});

test('wiring: HUD 卡片样式仍保留补场、网格与玻璃标记（v0.5.4 回归）', async () => {
  const { doc, overlay } = await mountWith(undefined, 'hero', undefined, {
    hudPanel: true,
    hudPanelStyle: 'card',
  });
  const root = doc.documentElement;
  assert.equal(root.hasAttribute('data-mui-hud-glass'), true, '卡片样式应保留 HUD 玻璃标记');
  const backdrop = overlay.children.find((child) => child.hasAttribute('data-mui-field-hud'));
  assert.ok(backdrop, '卡片样式应创建 HUD 补场');
  assert.equal(hudGridLayers(overlay).length, 1, '卡片样式应创建 HUD 鲸鱼网格');
});

test('wiring: 面板缺少 data-style 时按卡片样式兼容', async () => {
  const { mod, doc } = await loadModule({ conversationPhase: 'hero', hudPanel: true });
  doc.hudPanel.removeAttribute('data-style');
  const ctx = {
    effect(factory) {
      const dispose = factory();
      return () => {
        if (typeof dispose === 'function') dispose();
      };
    },
    locale: { register: () => () => {}, bind: () => (key) => key },
    slots: {
      inject(_key, callback) {
        callback();
      },
      register() {
        return () => {};
      },
    },
  };
  assert.doesNotThrow(() => mod.apply(ctx));
  assert.equal(doc.documentElement.hasAttribute('data-mui-hud-glass'), true, '缺省样式按卡片保留玻璃');
  const overlay = doc.hudOverlay;
  assert.ok(overlay.children.some((child) => child.hasAttribute('data-mui-field-hud')), '缺省样式应创建补场');
});

test('wiring: 自检包含 HUD 面板样式与边栏判定', async () => {
  const { mod, doc } = await loadModule({ conversationPhase: 'hero', hudPanel: true, hudPanelStyle: 'sidebar' });
  let options = null;
  const ctx = {
    effect(factory) {
      factory();
      return () => {};
    },
    locale: { register: () => () => {}, bind: () => (key) => key },
    slots: {
      inject(_key, callback) {
        callback();
      },
      register(config) {
        options = config;
        return () => {};
      },
    },
  };
  mod.apply(ctx);
  const text = options.inject().diagnose();
  assert.match(text, /style=sidebar/, '自检应回读 HUD 面板样式');
  assert.match(text, /sidebar=yes/, '自检应标明边栏判定');
  assert.match(text, /hudBackdrop: null/, '边栏样式下补场应为空');
  assert.match(text, /hudWhale: null/, '边栏样式下网格应为空');
});

test('wiring: HUD 边栏样式下内容区图层收边到面板左缘，切回卡片样式后复位', async () => {
  const { doc, overlay } = await mountWith(undefined, 'hero', undefined, {
    hudPanel: true,
    hudPanelStyle: 'sidebar',
    hudPanelOverlap: true,
  });
  const root = doc.documentElement;
  assert.equal(root.hasAttribute('data-mui-hud-sidebar'), true, '边栏样式应写入裁切根属性');
  assert.equal(root.style.getPropertyValue('--mui-hud-cut-right'), '300px', '右侧面板应让内容区图层右侧收 300px');
  assert.equal(root.style.getPropertyValue('--mui-hud-cut-left'), '0px');
  // 面板区域仍不创建 HUD 自己的补场/网格。
  assert.equal(overlay.children.some((child) => child.hasAttribute('data-mui-field-hud')), false);
  assert.equal(hudGridLayers(overlay).length, 0);
  // 内容区信号场与鲸鱼图层保留，裁切由 CSS 变量作用在它们身上。
  assert.ok(doc.conversation.children.some((child) => child.hasAttribute('data-mui-field')));
  assert.ok(doc.conversation.children.some((child) => child.hasAttribute('data-mui-whale')));
});

test('wiring: HUD 卡片样式不写边栏裁切属性，裁切变量归零', async () => {
  const { doc } = await mountWith(undefined, 'hero', undefined, {
    hudPanel: true,
    hudPanelStyle: 'card',
    hudPanelOverlap: true,
  });
  const root = doc.documentElement;
  assert.equal(root.hasAttribute('data-mui-hud-sidebar'), false, '卡片样式不得启用内容区裁切');
  assert.equal(root.style.getPropertyValue('--mui-hud-cut-right'), '0px');
  assert.equal(root.style.getPropertyValue('--mui-hud-cut-left'), '0px');
});
