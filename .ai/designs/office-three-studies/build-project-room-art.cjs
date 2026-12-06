// Rooms use the approved Floors drawing helpers and shared character furniture palette.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = __dirname;
const context = {
  document: { body: { dataset: { study: 'compare' } } },
  location: { search: '' }, URLSearchParams,
};
vm.createContext(context);
for (const file of ['data.js', 'agent-lobby-art.js', 'b-variants.js', 'b-floor.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
}
const {
  floorPoint: p, surface, stroke, face, block, groundShadow,
  wallWindow, windowLightShaft, drawZone, placedSprite,
  lampGlowDef, readingLampGlow, readingLampBody,
  drawIsoBookshelf, drawIsoArchive, drawIsoSofa,
} = context.projectRoomTools;

function drawRoomCounter(mode) {
  let art = groundShadow(22, 189, 106, 208, 0.28);
  if (mode === 'retro') {
    // Walnut wood coffee bar counter with warm mugs
    art += block(24, 190, 103, 205, 14, ['#c99662', '#8e623d', '#67452c']);
    art += surface(27, 192, 100, 203, '#b48252', 14);
    for (const u of [58, 70, 82]) {
      const [cx, cy] = p(u, 196, 14);
      art += `<rect x="${cx}" y="${cy - 4}" width="4" height="4" fill="#f1ead5"/><rect x="${cx + 4}" y="${cy - 3}" width="1" height="2" fill="#bd9e81"/>`;
    }
  } else if (mode === 'hotel') {
    // Brass & marble reception coffee counter
    art += block(24, 190, 103, 205, 14, ['#efd398', '#b57b42', '#7e532e']);
    art += surface(27, 192, 100, 203, '#f0e7d6', 14);
    for (const u of [58, 71, 84]) {
      const [cx, cy] = p(u, 196, 14);
      art += `<rect x="${cx}" y="${cy - 4}" width="4" height="4" fill="#f7d98b"/><rect x="${cx + 4}" y="${cy - 3}" width="1" height="2" fill="#a8793e"/>`;
    }
  } else {
    // Lab cyan console counter
    art += block(24, 190, 103, 205, 14, ['#718793', '#40586a', '#2d4459']);
    art += surface(29, 192, 98, 203, '#376e80', 14);
    for (const u of [54, 67, 80, 93]) art += stroke(p(u, 197, 14), p(u + 5, 197, 14), '#7edbc8', 2);
  }
  return art;
}

function drawRoom(mode = 'lab') {
  const theme = context.BOfficeVariants[mode];
  let art = `<defs>${lampGlowDef(mode)}</defs>`
    + face(0, 240, 288, 240, -8, 0, theme.partition[1])
    + face(288, 0, 288, 240, -8, 0, theme.partition[2])
    + surface(0, 0, 288, 240, mode === 'hotel' ? '#584c45' : mode === 'retro' ? '#483f49' : '#45596c');
  for (const [bounds, colors, tiled, checker] of [
    [[14, 12, 274, 171], theme.floor.studio, false, false],
    [[14, 188, 142, 226], theme.floor.cafe, true, mode === 'retro'],
    [[158, 188, 274, 226], theme.floor.lounge, false, false],
  ]) art += drawZone({ bounds, color: colors[0], seam: colors[1] }, tiled, checker);

  // Subtle floor light shafts cast from windows & soft lamp glows under walls/partitions
  art += windowLightShaft(0, 32, 0, 94, mode, 38);
  art += windowLightShaft(82, 0, 150, 0, mode, 36);
  art += windowLightShaft(205, 0, 266, 0, mode, 36);
  art += readingLampGlow(170, 199, mode);
  if (mode === 'hotel') art += readingLampGlow(260, 44, mode);

  // Lab floor cable accent
  if (mode === 'lab') {
    art += stroke(p(24, 118), p(110, 118), '#77c9c1', 2, 0.65);
    art += stroke(p(110, 118), p(110, 166), '#77c9c1', 2, 0.65);
  }

  art += face(0, 0, 288, 0, 0, 43, theme.walls[0]) + face(0, 0, 0, 240, 0, 43, theme.walls[1]);
  for (const z of [4, 15, 43]) {
    art += stroke(p(0, 0, z), p(288, 0, z), z === 43 ? theme.trim[0] : theme.trim[1], 2);
    art += stroke(p(0, 0, z), p(0, 240, z), z === 43 ? theme.trim[0] : theme.trim[1], 2);
  }
  art += wallWindow(0, 32, 0, 94, mode) + wallWindow(82, 0, 150, 0, mode) + wallWindow(205, 0, 266, 0, mode);

  // Whiteboard / wall clock / brass wall panels
  if (mode === 'retro') {
    art += face(160, 0, 194, 0, 15, 36, '#493744');
    art += face(169, 0, 185, 0, 19, 33, '#e4d9b8');
    art += stroke(p(177, 0, 30), p(177, 0, 25), '#65594a', 2);
    art += stroke(p(177, 0, 25), p(182, 0, 25), '#65594a', 2);
  } else {
    art += face(160, 0, 194, 0, 15, 36, mode === 'hotel' ? '#7a5735' : '#5d7168')
      + face(163, 0, 191, 0, 18, 33, '#e3e5cd');
    art += stroke(p(167, 0, 29), p(183, 0, 29), '#879e93', 2) + stroke(p(167, 0, 23), p(188, 0, 23), '#a5afa2', 2);
  }
  if (mode === 'hotel') {
    for (const u of [155, 195]) art += face(u, 0, u + 4, 0, 7, 36, '#a36a3c');
    art += surface(-6, -6, 288, 0, '#f2d89e', 43) + surface(-6, 0, 0, 240, '#efd398', 43);
  }

  // Entry door
  art += face(0, 145, 0, 175, 0, 36, '#6e7d70') + face(0, 148, 0, 172, 0, 33, '#a98a66');
  art += face(0, 151, 0, 168, 17, 29, '#a5bfb4') + stroke(p(0, 153, 12), p(0, 156, 12), '#ead39b', 3);

  // Short divider partitions with shadow
  art += groundShadow(24, 175, 136, 182, 0.2) + groundShadow(165, 175, 276, 182, 0.2);
  art += block(24, 173, 134, 178, 10, theme.partition);
  art += block(165, 173, 274, 178, 10, theme.partition);
  art += surface(22, 171, 136, 180, theme.partition[0], 11) + surface(163, 171, 276, 180, theme.partition[0], 11);

  // Quarter-view built-in furniture (wall-flush, zero overlap)
  art += drawIsoBookshelf(16, 12, 'u', mode);
  art += drawIsoArchive(56, 12, 'u', mode);
  if (mode === 'retro') art += drawIsoBookshelf(258, 38, 'v', mode);
  if (mode === 'hotel') art += readingLampBody(260, 44, mode);

  // Cafe counter + lounge lamp & quarter-view themed sofa
  art += drawRoomCounter(mode);
  art += readingLampBody(170, 199, mode);
  art += drawIsoSofa(210, 200, mode);

  const furniture = [
    ['plant', 268, 22],
    ['coffee', 38, 197],
    ['water', 124, 199],
    ['lowTable', 208, 218],
    ['beanbag', 250, 212],
    ['plant', 267, 204],
  ];
  for (const [id, u, v] of furniture.sort((a, b) => a[1] + a[2] - b[1] - b[2])) {
    // Coffee machine sits atop the counter at z=14
    if (id === 'coffee') {
      const [cx, cy] = p(u, v, 14);
      const s = context.AgentLobbyArt.sprites['prop-coffee'];
      art += `<svg x="${cx - Math.floor(s.width / 2)}" y="${cy - s.height}" width="${s.width}" height="${s.height}" viewBox="${s.x} ${s.y} ${s.width} ${s.height}" aria-hidden="true" style="overflow:hidden"><image href="agent-lobby-atlas.png" width="${context.AgentLobbyArt.width}" height="${context.AgentLobbyArt.height}" style="image-rendering:pixelated"/></svg>`;
    } else {
      art += placedSprite('prop-' + id, u, v);
    }
  }
  const atlas = fs.readFileSync(path.join(root, `agent-lobby-atlas-${mode}.png`)).toString('base64');
  art = art.replaceAll('href="agent-lobby-atlas.png"', `href="data:image/png;base64,${atlas}"`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="370" viewBox="70 0 600 370" shape-rendering="crispEdges">${art}</svg>`;
  return { svg, backdrop: theme.backdrop };
}

module.exports = { drawRoom };

async function main() {
  const { svg, backdrop } = drawRoom('lab');
  const { chromium } = require(process.argv[2] ?? 'playwright');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  let background;
  try {
    const page = await browser.newPage({ viewport: { width: 600, height: 370 }, deviceScaleFactor: 2 });
    await page.setContent(`<body style="margin:0;background:${backdrop}">${svg}</body>`);
    await page.locator('svg image').evaluateAll(async images => {
      await Promise.all(images.map(image => new Promise((resolve, reject) => {
        const img = new Image(); img.onload = resolve; img.onerror = reject; img.src = image.getAttribute('href');
      })));
    });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    background = await page.screenshot({ animations: 'disabled' });
    fs.mkdirSync('/tmp/project-floor-host-qa', { recursive: true });
    fs.writeFileSync('/tmp/project-floor-host-qa/lab-room.png', background);
  } finally { await browser.close(); }
  fs.writeFileSync(path.resolve(root, '../../../client/lobby-room-art.ts'), [
    '// Generated by .ai/designs/office-three-studies/build-project-room-art.cjs.',
    '// Uses the 2x quarter-view helpers and Lab palette. Character sprites come from agent-lab-art.ts.',
    `export const roomBackground = { uri: ${JSON.stringify('data:image/png;base64,' + background.toString('base64'))} };`,
    'export const roomSize = { width: 600, height: 370 } as const;',
    '// Same u-v projection as Floors; the background viewBox starts at x=70.',
    'export function roomPoint(u: number, v: number, lift = 0) { return { x: 272 + u - v, y: 70 + Math.round((u + v) / 2) - lift }; }',
    'export const roomDesks = [[64, 80], [144, 80], [224, 80], [64, 152], [144, 152], [224, 152]] as const;',
    'export const roomCafeSpots = [[40, 214], [108, 224]] as const;',
    'export const roomLoungeSpots = [[210, 200, 6], [250, 212, 3]] as const;',
    '',
  ].join('\n'));
  console.log(`PASS: 1200x740 (2x) quarter-view room generated (${background.length} bytes).`);
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
