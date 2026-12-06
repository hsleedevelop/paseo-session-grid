// Offline fixture build. Runs unchanged, pinned upstream drawing functions.
// Uses the workspace's existing TypeScript compiler; installs nothing.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');
const root = __dirname, upstream = path.join(root, 'vendor/agent-lobby/client/pixel');
const cache = new Map();
function sourceRequire(request) {
  const key = request.replace(/^\.\//, '');
  if (cache.has(key)) return cache.get(key).exports;
  const module = { exports: {} }; cache.set(key, module);
  const source = fs.readFileSync(path.join(upstream, key + '.ts'), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, reportDiagnostics: true });
  const errors = (compiled.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error);
  if (errors.length) throw new Error(ts.formatDiagnosticsWithColorAndContext(errors, { getCurrentDirectory: () => root, getCanonicalFileName: f => f, getNewLine: () => "\n" }));
  new Function('require', 'module', 'exports', compiled.outputText)(sourceRequire, module, module.exports);
  return module.exports;
}
const { prop, tile } = sourceRequire('./props');
const { character } = sourceRequire('./characters');
const { lookFor, officePalette, slotIndex } = sourceRequire('./palette');
const { parseColor } = sourceRequire('./color');
const { emote } = sourceRequire('./emotes');
const { composite } = sourceRequire('./grid');
const { encodeIndexedPng, upscale } = sourceRequire('./png');

const LOOK_COUNT = 12;
const SPRITE_UPSCALE = 2;

const labColors = { floor: '#3e5264', floorAlt: '#45596c', floorSeam: '#36495b', wood: '#a67155', woodShade: '#573e45', woodLight: '#c48e6c', fabric: '#536d98', fabricShade: '#354962', fabricLight: '#7692bf', outline: '#222738', screenLit: '#206677', screenGlow: '#84e1d5' };
const variants = {
  retro: { floor: '#685039', floorAlt: '#75583c', floorSeam: '#654832', wood: '#ad8253', woodShade: '#704831', woodLight: '#d5ae72', fabric: '#a64e69', fabricShade: '#693547', fabricLight: '#ca7484', outline: '#25272d', screenLit: '#315951', screenGlow: '#89bd96' },
  hotel: { floor: '#b89b72', floorAlt: '#c0a680', floorSeam: '#a58969', wood: '#bd8346', woodShade: '#79512f', woodLight: '#e2b76d', fabric: '#bc793e', fabricShade: '#884f35', fabricLight: '#ddb167', outline: '#473528', screenLit: '#416a5d', screenGlow: '#aac9a0' },
  lab: labColors,
};
const palette = officePalette({ colors: { surface0: '#f1f2ed', surface1: '#d7c8a8', surface2: '#c9d4ca', foreground: '#303638', foregroundMuted: '#7c8582', accent: '#296f59', statusWarning: '#ab7a25', statusDanger: '#b95049', statusSuccess: '#3e8772' } });

function themedColors(variant) {
  const colors = [...palette.colors];
  for (const [slot, color] of Object.entries(variants[variant])) colors[slotIndex(slot)] = parseColor(color);
  return colors;
}

/** Remap a bitmap's fabric/outline slots into extra palette indices so Retro/Hotel sofas live in the same atlas. */
function makeRemappedProp(baseBitmap, targetVariant, extraColors) {
  const remap = new Map();
  for (const slot of ['fabric', 'fabricShade', 'fabricLight', 'outline']) {
    const fromIdx = slotIndex(slot);
    const toIdx = extraColors.length;
    extraColors.push(parseColor(variants[targetVariant][slot]));
    remap.set(fromIdx, toIdx);
  }
  const pixels = new Uint8Array(baseBitmap.pixels.length);
  for (let i = 0; i < baseBitmap.pixels.length; i++) {
    const v = baseBitmap.pixels[i];
    pixels[i] = remap.get(v) ?? v;
  }
  return { ...baseBitmap, key: `${baseBitmap.key}:${targetVariant}`, pixels };
}

if (process.argv[2] === '--plugin-motion-art') {
  const size = 448;
  const sprites = {};
  const layers = [];
  let x = 1, y = 1, rowHeight = 0;
  function addFrame(name, draw) {
    const still = draw(0), frame = draw(1);
    if (frame.width !== still.width || frame.height !== still.height || frame.pixels.every((pixel, i) => pixel === still.pixels[i])) {
      throw new Error(`Invalid ${name} animation frame`);
    }
    if (x + frame.width + 1 > size) { x = 1; y += rowHeight + 1; rowHeight = 0; }
    if (y + frame.height + 1 > size) throw new Error('Motion atlas is full');
    sprites[name] = { x, y, w: frame.width, h: frame.height };
    layers.push({ bitmap: frame, x: x + frame.anchor.x, y: y + frame.anchor.y });
    x += frame.width + 1;
    rowHeight = Math.max(rowHeight, frame.height);
  }
  for (let i = 0; i < LOOK_COUNT; i++) {
    const look = lookFor(`fixture-agent-${i + 1}`);
    for (const [name, pose, facing, screen, carry] of [
      ['running', 'sit', 'up', 'lit', null],
      ['waiting', 'idle', 'down', 'lit', null],
      ['error', 'idle', 'down', 'error', null],
      ['standing', 'idle', 'down', null, null],
      ['resting', 'doze', 'down', null, null],
      ['drinking', 'drink', 'down', null, null],
      ['stretching', 'stretch', 'down', null, null],
      ['intern', 'talk', 'down', null, 'book'],
    ]) addFrame(name + i, frame => {
      const person = character({ look, pose, facing, carry, frame });
      if (!screen) return person;
      return composite(`motion-${name}-${i}-${frame}`, 40, 44, [
        { bitmap: prop('chair'), x: 20, y: 44 },
        { bitmap: prop('desk', { screen, frame: name === 'running' ? frame : 0 }), x: 20, y: 28 },
        { bitmap: person, x: 20, y: 44 },
      ]);
    });
  }
  for (const [id, altFrame] of [['thinking', 1], ['zzz', 1], ['readyCup', 1], ['readySpark', 3]]) {
    addFrame(id, frame => emote(id, frame === 0 ? 0 : altFrame));
  }
  const colors = themedColors('lab');
  const atlas = composite('plugin-lab-motion', size, size, layers);
  const upscaled = upscale(atlas.pixels, size, size, SPRITE_UPSCALE);
  const png = encodeIndexedPng(upscaled, size * SPRITE_UPSCALE, size * SPRITE_UPSCALE, colors);
  fs.writeFileSync(path.resolve(root, '../../../client/agent-lab-motion-art.ts'), [
    '// Generated by .ai/designs/office-three-studies/build-agent-lobby-art.cjs --plugin-motion-art.',
    '// 2x nearest-neighbor alternate frames from the pinned agent-lobby pixel renderer.',
    `export const labMotionAtlas = { uri: ${JSON.stringify('data:image/png;base64,' + Buffer.from(png).toString('base64'))} };`,
    `export const labMotionAtlasSize = ${size};`,
    `export const labMotionSprites = ${JSON.stringify(sprites, null, 2)} as const;`, '',
  ].join('\n'));
  console.log(`Verified ${Object.keys(sprites).length} alternate frames (2x nearest-neighbor, ${png.length} B).`);
  return;
}

const context = {}; vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(root, 'data.js'), 'utf8') + '\nglobalThis.fixture=agents;', context);
const fixture = context.fixture;
const items = new Map();
function add(name, bitmap) { items.set(name, bitmap); return bitmap; }
for (const id of ['desk', 'chair', 'plant', 'coffee', 'sofa', 'water', 'fridge', 'counter', 'table', 'bookshelf', 'lowTable', 'beanbag', 'stool', 'archive', 'screenH']) add('prop-' + id, prop(id));
for (const id of ['floor', 'floorAlt', 'wall']) add('tile-' + id, tile(id));
for (const id of ['alert', 'fail', 'check', 'zzz', 'thinking']) add('emote-' + id, emote(id, 0));
for (const a of fixture) {
  const look = lookFor('fixture-agent-' + a.id), screen = a.status === 'idle' ? 'off' : a.status === 'error' ? 'error' : 'lit';
  const layers = [{ bitmap: prop('chair'), x: 20, y: 44 }, { bitmap: prop('desk', { screen, frame: 0 }), x: 20, y: 28 }];
  if (a.status !== 'idle') layers.push({ bitmap: character({ look, pose: a.status === 'running' ? 'sit' : 'idle', facing: a.status === 'running' ? 'up' : 'down', frame: 0 }), x: 20, y: 44 });
  add('station-' + a.id, composite('source-fixture-station-' + a.id, 40, 44, layers));
  add('portrait-' + a.id, character({ look, pose: 'idle', facing: 'down', frame: 0 }));
  if (a.status === 'idle') {
    const first = a.id === 5;
    add('rest-' + a.id, composite('source-fixture-rest-' + a.id, first ? 36 : 24, first ? 40 : 32, [{ bitmap: prop(first ? 'sofa' : 'beanbag'), x: first ? 18 : 12, y: first ? 40 : 32 }, { bitmap: character({ look, pose: first ? 'doze' : 'sit', facing: 'down', carry: first ? null : 'book', frame: 0 }), x: first ? 18 : 12, y: first ? 36 : 29 }]));
    if (a.id === 20) add('massaging-20', character({ look, pose: 'doze', facing: 'down', frame: 0 }));
  }
}
const width = 512, height = 256, layers = [], sprites = {}; let x = 1, y = 1, rowHeight = 0;
for (const [name, bitmap] of items) {
  if (x + bitmap.width + 1 > width) { x = 1; y += rowHeight + 1; rowHeight = 0; }
  if (y + bitmap.height + 1 > height) throw new Error('Atlas is full');
  layers.push({ bitmap, x: x + bitmap.anchor.x, y: y + bitmap.anchor.y });
  sprites[name] = { x, y, width: bitmap.width, height: bitmap.height, anchor: bitmap.anchor };
  x += bitmap.width + 1; rowHeight = Math.max(rowHeight, bitmap.height);
}
const atlas = composite('source-fixture-atlas-v1', width, height, layers);
const png = encodeIndexedPng(atlas.pixels, width, height, palette.colors);
fs.writeFileSync(path.join(root, 'agent-lobby-atlas.png'), png);
for (const variant of Object.keys(variants)) {
  fs.writeFileSync(path.join(root, `agent-lobby-atlas-${variant}.png`), encodeIndexedPng(atlas.pixels, width, height, themedColors(variant)));
}
const manifest = { repository: 'https://github.com/linhmh8/agent-lobby', commit: '411692e3b61dcd5d4c182279769e6e4d0776ec97', href: 'agent-lobby-atlas.png', width, height, sprites };
const scaleModule = ts.transpileModule(fs.readFileSync(path.join(upstream, 'scale.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
fs.writeFileSync(path.join(root, 'agent-lobby-art.js'), '// Generated from unchanged, pinned agent-lobby pixel sources. See SOURCE.md.\nglobalThis.AgentLobbyArt=' + JSON.stringify(manifest) + ';\n(()=>{const module={exports:{}};const exports=module.exports;' + scaleModule + '\nglobalThis.AgentLobbyScale=module.exports;})();\n');
for (const [name, bitmap] of items) { const s = sprites[name]; for (let yy = 0; yy < bitmap.height; yy++) for (let xx = 0; xx < bitmap.width; xx++) if (atlas.pixels[(s.y + yy) * width + s.x + xx] !== bitmap.pixels[yy * bitmap.width + xx]) throw new Error('Atlas mismatch: ' + name); }
const result = { source_commit: manifest.commit, sprite_count: items.size, atlas_width: width, atlas_height: height, atlas_bytes: png.length, atlas_sha256: crypto.createHash('sha256').update(png).digest('hex'), pixel_match: 'PASS: every packed pixel equals its upstream bitmap' };
fs.writeFileSync(path.join(root, 'source-art-verification.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));

function writePluginArt(backgroundLine) {
  const extraColors = themedColors('lab');
  const liveItems = new Map();
  const makeStation = (id, screen, sitter) => composite(id, 40, 44, [
    { bitmap: prop('chair'), x: 20, y: 44 },
    { bitmap: prop('desk', { screen, frame: 0 }), x: 20, y: 28 },
    ...(sitter ? [{ bitmap: sitter, x: 20, y: 44 }] : []),
  ]);
  liveItems.set('empty', makeStation('plugin-empty', 'off'));
  for (let lookIndex = 0; lookIndex < LOOK_COUNT; lookIndex++) {
    const look = lookFor(`fixture-agent-${lookIndex + 1}`);
    const standing = character({ look, pose: 'idle', facing: 'down', frame: 0 });
    const running = character({ look, pose: 'sit', facing: 'up', frame: 0 });
    liveItems.set(`running${lookIndex}`, makeStation(`plugin-running-${lookIndex}`, 'lit', running));
    liveItems.set(`waiting${lookIndex}`, makeStation(`plugin-waiting-${lookIndex}`, 'lit', standing));
    liveItems.set(`error${lookIndex}`, makeStation(`plugin-error-${lookIndex}`, 'error', standing));
    liveItems.set(`standing${lookIndex}`, standing);
    liveItems.set(`resting${lookIndex}`, character({ look, pose: 'doze', facing: 'down', frame: 0 }));
    liveItems.set(`drinking${lookIndex}`, character({ look, pose: 'drink', facing: 'down', frame: 0 }));
    liveItems.set(`stretching${lookIndex}`, character({ look, pose: 'stretch', facing: 'down', frame: 0 }));
    liveItems.set(`lying${lookIndex}`, character({ look, pose: 'lie', facing: 'down', frame: 0 }));
    liveItems.set(`intern${lookIndex}`, character({ look, pose: 'talk', facing: 'down', carry: 'book', frame: 0 }));
  }
  for (const id of ['alert', 'question', 'fail', 'check', 'zzz', 'thinking', 'readyCup', 'readySpark']) {
    liveItems.set(id, emote(id, 0));
  }
  const baseSofa = prop('sofa');
  liveItems.set('sofa', baseSofa);
  liveItems.set('sofaRetro', makeRemappedProp(baseSofa, 'retro', extraColors));
  liveItems.set('sofaHotel', makeRemappedProp(baseSofa, 'hotel', extraColors));

  const liveWidth = 448, liveHeight = 448, liveLayers = [], liveSprites = {};
  let left = 1, top = 1, row = 0;
  for (const [key, bitmap] of liveItems) {
    if (left + bitmap.width + 1 > liveWidth) { left = 1; top += row + 1; row = 0; }
    if (top + bitmap.height + 1 > liveHeight) throw new Error('Plugin atlas is full');
    liveLayers.push({ bitmap, x: left + bitmap.anchor.x, y: top + bitmap.anchor.y });
    liveSprites[key] = { x: left, y: top, w: bitmap.width, h: bitmap.height };
    left += bitmap.width + 1;
    row = Math.max(row, bitmap.height);
  }
  const liveAtlas = composite('plugin-agent-lab-v2', liveWidth, liveHeight, liveLayers);
  const upscaled = upscale(liveAtlas.pixels, liveWidth, liveHeight, SPRITE_UPSCALE);
  const rgbaPng = encodeIndexedPng(upscaled, liveWidth * SPRITE_UPSCALE, liveHeight * SPRITE_UPSCALE, extraColors);
  const target = path.resolve(root, '../../../client/agent-lab-art.ts');
  const uri = bytes => `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
  fs.writeFileSync(target, [
    '// Generated by .ai/designs/office-three-studies/build-agent-lobby-art.cjs --plugin-art.',
    `// Sprite source: ${manifest.repository}/tree/${manifest.commit}/client/pixel (MIT).`,
    backgroundLine,
    `export const labAtlas = { uri: ${JSON.stringify(uri(rgbaPng))} };`,
    `export const labAtlasSize = ${liveWidth};`,
    `export const labSprites = ${JSON.stringify(liveSprites, null, 2)} as const;`,
    '',
  ].join('\n'));
  console.log(`Agent Lab sprites: ${rgbaPng.length} B atlas (2x nearest-neighbor), ${liveItems.size} sprites, ${extraColors.length} palette colors`);
}

async function buildPluginArt(playwrightModule) {
  const { chromium } = require(playwrightModule);
  const buildContext = {
    document: { body: { dataset: { study: 'compare' } } },
    location: { search: '' }, URLSearchParams,
  };
  vm.createContext(buildContext);
  for (const file of ['data.js', 'agent-lobby-art.js', 'b-variants.js', 'b-floor.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), buildContext, { filename: file });
  }
  const sourceAtlas = fs.readFileSync(path.join(root, 'agent-lobby-atlas-lab.png')).toString('base64');
  const backgroundSvg = buildContext.drawZonedOfficeBackground('lab')
    .replaceAll('href="agent-lobby-atlas-lab.png"', `href="data:image/png;base64,${sourceAtlas}"`);
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  let background;
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 454 }, deviceScaleFactor: 2 });
    await page.setContent(`<body style="margin:0;background:#141b2b">${backgroundSvg}</body>`);
    await page.locator('svg image').evaluateAll(async imgs => {
      await Promise.all(imgs.map(image => new Promise((resolve, reject) => {
        const img = new Image(); img.onload = resolve; img.onerror = reject; img.src = image.getAttribute('href');
      })));
    });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    background = await page.screenshot({ animations: 'disabled' });
    fs.mkdirSync('/tmp/project-floor-host-qa', { recursive: true });
    fs.writeFileSync('/tmp/project-floor-host-qa/lab-floor.png', background);
  } finally {
    await browser.close();
  }
  const uri = bytes => `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
  writePluginArt(`export const labBackground = { uri: ${JSON.stringify(uri(background))} };`);
}

if (process.argv[2] === '--plugin-sprites') {
  const target = path.resolve(root, '../../../client/agent-lab-art.ts');
  const existing = fs.readFileSync(target, 'utf8');
  const bgLine = existing.split('\n').find(line => line.startsWith('export const labBackground = '));
  if (!bgLine) throw new Error('Existing labBackground not found');
  writePluginArt(bgLine);
} else if (process.argv[2] === '--plugin-art') {
  buildPluginArt(process.argv[3] ?? 'playwright').catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
