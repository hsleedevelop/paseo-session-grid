'use strict';
(() => {

// The prototype uses a smaller fixture. Furniture and people come from the upstream atlas.
const officeAtlas = globalThis.AgentLobbyArt;
const officeVariants = globalThis.BOfficeVariants;
const selectedVariant = 'lab';
const variantParam = new URLSearchParams(location.search).get('variant');
const variant = Object.hasOwn(officeVariants, variantParam) ? variantParam : selectedVariant;
const officeWidth = 800;
const officeHeight = 454;
const sampleIds = [1, 3, 4, 5, 6, 9, 11, 13, 17, 20];
const officeAgents = agents.filter(agent => sampleIds.includes(agent.id));
const zones = {
  studio: { name: 'Studio', bounds: [14, 12, 210, 145], color: '#d5b485', seam: '#bd9a6f', tag: [112, 20] },
  quiet: { name: 'Focus Area', bounds: [14, 192, 210, 289], color: '#bea28a', seam: '#ab8d77', tag: [53, 206] },
  lounge: { name: 'Lounge', bounds: [254, 12, 410, 101], color: '#acb99b', seam: '#92a284', tag: [373, 25] },
  cafe: { name: 'Coffee Bar', bounds: [254, 146, 410, 209], color: '#d5b6a0', seam: '#bfa08e', tag: [392, 169] },
  retreat: { name: 'Quiet Room', bounds: [254, 243, 410, 306], color: '#a69a88', seam: '#8d8376', tag: [379, 253] },
};
const agentPlaces = {
  1: ['studio', 55, 64, 'station-1'],
  3: ['studio', 119, 64, 'station-3'],
  4: ['cafe', 327, 184, 'portrait-4'],
  5: ['lounge', 344, 73, 'rest-5'],
  6: ['studio', 182, 64, 'station-6'],
  9: ['studio', 119, 126, 'station-9'],
  11: ['quiet', 106, 251, 'station-11'],
  13: ['lounge', 274, 72, 'portrait-13'],
  17: ['quiet', 169, 251, 'station-17'],
  20: ['retreat', 363, 288, 'massaging-20', 8],
};
const floorPoint = (u, v, z = 0) => [342 + u - v, 70 + Math.round((u + v) / 2) - z];
const corners = (u, v, right, bottom, z = 0) => [
  floorPoint(u, v, z), floorPoint(right, v, z),
  floorPoint(right, bottom, z), floorPoint(u, bottom, z),
];
const polygon = (points, color, opacity = 1) =>
  `<polygon points="${points.map(p => p.join(',')).join(' ')}" fill="${color}"${opacity < 1 ? ` fill-opacity="${opacity}"` : ''}/>`;
const surface = (u, v, right, bottom, color, z = 0, opacity = 1) =>
  polygon(corners(u, v, right, bottom, z), color, opacity);
const stroke = (from, to, color, width = 1, opacity = 1) =>
  `<path d="M${from.join(' ')}L${to.join(' ')}" fill="none" stroke="${color}" stroke-width="${width}"${opacity < 1 ? ` stroke-opacity="${opacity}"` : ''}/>`;
const groundShadow = (u, v, right, bottom, opacity = 0.24) =>
  surface(u, v, right, bottom, '#090d17', 0, opacity);

function block(u, v, right, bottom, height, colors) {
  const [a, b, c, d] = corners(u, v, right, bottom, height);
  const [, baseB, baseC, baseD] = corners(u, v, right, bottom);
  return polygon([b, c, baseC, baseB], colors[2])
    + polygon([d, c, baseC, baseD], colors[1])
    + polygon([a, b, c, d], colors[0]);
}

function face(u, v, right, bottom, low, high, color, opacity = 1) {
  return polygon([floorPoint(u, v, high), floorPoint(right, bottom, high),
    floorPoint(right, bottom, low), floorPoint(u, v, low)], color, opacity);
}

function sprite(id, x = 0, y = 0) {
  const { width, height, x: atlasX, y: atlasY } = officeAtlas.sprites[id];
  return `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="${atlasX} ${atlasY} ${width} ${height}" aria-hidden="true" style="overflow:hidden"><image href="${officeAtlas.href}" width="${officeAtlas.width}" height="${officeAtlas.height}" style="image-rendering:pixelated"/></svg>`;
}

function placedSprite(id, u, v, shadow = true) {
  const [x, y] = floorPoint(u, v);
  const { width, height } = officeAtlas.sprites[id];
  let art = '';
  if (shadow) {
    const rx = Math.max(5, Math.round(width * 0.36));
    const ry = Math.max(2, Math.round(rx * 0.42));
    art += `<ellipse cx="${x}" cy="${y - 1}" rx="${rx}" ry="${ry}" fill="#090d17" fill-opacity="0.28"/>`;
  }
  return art + sprite(id, x - Math.floor(width / 2), y - height);
}

const WINDOW_THEMES = {
  lab: {
    frame: '#3d5868',
    skyTop: '#122036',
    skyMid: '#1b314f',
    skyLow: '#264669',
    building: '#142338',
    lights: ['#7ce6d8', '#f2d488', '#8fc8f2'],
    mullion: '#4d6c7d',
    sill: '#7eaab4',
    beam: '#80dce0',
    beamOpacity: 0.08,
    stars: true,
  },
  retro: {
    frame: '#4c3847',
    skyTop: '#362745',
    skyMid: '#77475e',
    skyLow: '#c67d62',
    building: '#2e1f33',
    lights: ['#f6cf8a', '#f29e74', '#fce8b8'],
    mullion: '#634857',
    sill: '#cfa29d',
    beam: '#f2b586',
    beamOpacity: 0.09,
    stars: false,
  },
  hotel: {
    frame: '#6b4c33',
    skyTop: '#1d1c34',
    skyMid: '#3a2d4c',
    skyLow: '#704b56',
    building: '#19172b',
    lights: ['#f7d98b', '#ffbe70', '#fff0c2'],
    mullion: '#8f6944',
    sill: '#e9c884',
    beam: '#f8d588',
    beamOpacity: 0.1,
    stars: true,
  },
};

function wallWindow(u, v, right, bottom, mode = 'lab') {
  const wt = WINDOW_THEMES[mode] ?? WINDOW_THEMES.lab;
  const points = height => [floorPoint(u, v, height), floorPoint(right, bottom, height)];
  const stepU = (right - u) / 7;
  const stepV = (bottom - v) / 7;
  let art = face(u, v, right, bottom, 11, 35, wt.frame);
  // Multi-band evening / night / dusk sky
  art += face(u + stepU * .25, v + stepV * .25, right - stepU * .25, bottom - stepV * .25, 25, 32, wt.skyTop);
  art += face(u + stepU * .25, v + stepV * .25, right - stepU * .25, bottom - stepV * .25, 19, 25, wt.skyMid);
  art += face(u + stepU * .25, v + stepV * .25, right - stepU * .25, bottom - stepV * .25, 14, 19, wt.skyLow);
  // Distant stars for night/dusk themes
  if (wt.stars) {
    for (const [si, sz] of [[1.1, 30], [2.7, 29], [4.9, 31], [5.8, 28]]) {
      const [sx, sy] = floorPoint(u + si * stepU, v + si * stepV, sz);
      art += rect(sx, sy, 1, 1, '#e8f1ff');
    }
  }
  // City skyline silhouettes + glowing pixel windows
  for (const [idx, [i, height]] of [[1, 21], [2, 24], [3, 20], [5, 25]].entries()) {
    art += face(u + i * stepU, v + i * stepV, u + (i + .68) * stepU, v + (i + .68) * stepV, 14, height, wt.building);
    const [lx, ly] = floorPoint(u + (i + .25) * stepU, v + (i + .25) * stepV, height - 3);
    art += rect(lx, ly, 2, 1, wt.lights[idx % wt.lights.length]);
    if (height >= 23) {
      const [lx2, ly2] = floorPoint(u + (i + .42) * stepU, v + (i + .42) * stepV, height - 6);
      art += rect(lx2, ly2, 2, 1, wt.lights[(idx + 1) % wt.lights.length]);
    }
  }
  // Subtle glass reflection & sill
  art += stroke(...points(27), '#ffffff', 1, 0.22) + stroke(...points(12), wt.sill, 3);
  for (const i of [0, 3.5, 7]) {
    art += stroke(floorPoint(u + i * stepU, v + i * stepV, 35), floorPoint(u + i * stepU, v + i * stepV, 13), wt.mullion, 2);
  }
  return art;
}

function windowLightShaft(u, v, right, bottom, mode = 'lab', depth = 38) {
  const wt = WINDOW_THEMES[mode] ?? WINDOW_THEMES.lab;
  // Project light onto the floor perpendicular to the wall.
  if (v === bottom) {
    // Wall along u-axis (top-right wall), casts light in +v direction
    return surface(u + 4, v + 3, right - 4, v + depth, wt.beam, 0, wt.beamOpacity)
      + surface(u + 10, v + 3, right - 10, v + Math.round(depth * 0.58), wt.beam, 0, wt.beamOpacity * 0.7);
  }
  // Wall along v-axis (top-left wall), casts light in +u direction
  return surface(u + 3, v + 4, u + depth, bottom - 4, wt.beam, 0, wt.beamOpacity)
    + surface(u + 3, v + 10, u + Math.round(depth * 0.58), bottom - 10, wt.beam, 0, wt.beamOpacity * 0.7);
}

function drawZone({ bounds, color, seam }, tiled, checker = false) {
  const [u, v, right, bottom] = bounds;
  let art = surface(u - 2, v - 2, right + 2, bottom + 2, '#222836', 0, 0.32);
  art += surface(u - 1, v - 1, right + 1, bottom + 1, '#848a77', 0, 0.45);
  art += surface(u, v, right, bottom, color);
  if (checker) {
    for (let row = v; row < bottom; row += 12) {
      for (let col = u + ((row - v) % 24 === 0 ? 12 : 0); col < right; col += 24) {
        art += surface(col, row, Math.min(col + 12, right), Math.min(row + 12, bottom), '#c1bba7', 0, 0.35);
      }
    }
  }
  for (let row = v + 12; row < bottom; row += 12) {
    art += stroke(floorPoint(u, row), floorPoint(right, row), seam);
    if (!tiled) {
      const offset = (row - v) % 24 === 0 ? 22 : 48;
      for (let col = u + offset; col < right; col += 54) {
        art += stroke(floorPoint(col, row - 12), floorPoint(col, row), seam);
      }
    }
  }
  if (tiled) {
    for (let col = u + 14; col < right; col += 14) {
      art += stroke(floorPoint(col, v), floorPoint(col, bottom), seam);
    }
  }
  return art;
}

const WOOD_THEMES = {
  lab: ['#9f7559', '#6d4c3e', '#503934'],
  retro: ['#b48252', '#7d5234', '#5c3c27'],
  hotel: ['#c69150', '#8d5d33', '#664225'],
};

const FABRIC_THEMES = {
  lab: ['#6c88b5', '#4b6590', '#34496a'],
  retro: ['#c67387', '#9c4b64', '#6b3346'],
  hotel: ['#d8a65f', '#b2753b', '#83512b'],
};

function drawIsoBookshelf(u, v, axis = 'u', mode = 'lab') {
  const wood = WOOD_THEMES[mode] ?? WOOD_THEMES.lab;
  const books = ['#d06c5c', '#5ca29a', '#e0b768', '#6a86bd', '#8db372', '#c27ba0', '#d98c5f'];
  const w = axis === 'u' ? 32 : 10;
  const d = axis === 'u' ? 10 : 32;
  let art = groundShadow(u - 1, v - 1, u + w + 3, v + d + 3, 0.28);
  art += block(u, v, u + w, v + d, 25, wood);
  if (axis === 'u') {
    // Books visible on the front (+v) face
    for (const [rowIdx, z] of [4, 11, 18].entries()) {
      art += face(u + 2, v + d, u + w - 2, v + d, z, z + 5, '#241e26');
      for (let i = 0; i < 6; i++) {
        const bu = u + 3 + i * 4.4;
        const bh = z + 4 + ((i + rowIdx) % 2);
        art += face(bu, v + d, bu + 3.4, v + d, z, bh, books[(i + rowIdx * 3) % books.length]);
      }
      art += stroke(floorPoint(u + 1, v + d, z), floorPoint(u + w - 1, v + d, z), wood[0], 1);
    }
  } else {
    // Books visible on the front-right (+u) face
    for (const [rowIdx, z] of [4, 11, 18].entries()) {
      art += face(u + w, v + 2, u + w, v + d - 2, z, z + 5, '#241e26');
      for (let i = 0; i < 6; i++) {
        const bv = v + 3 + i * 4.4;
        const bh = z + 4 + ((i + rowIdx) % 2);
        art += face(u + w, bv, u + w, bv + 3.4, z, bh, books[(i + rowIdx * 2) % books.length]);
      }
      art += stroke(floorPoint(u + w, v + 1, z), floorPoint(u + w, v + d - 1, z), wood[0], 1);
    }
  }
  return art;
}

function drawIsoArchive(u, v, axis = 'u', mode = 'lab') {
  const metal = mode === 'hotel'
    ? ['#cbb89d', '#9b866d', '#756450']
    : mode === 'retro'
      ? ['#9ea7ad', '#737c84', '#535b63']
      : ['#b5c4cd', '#8396a3', '#5f717e'];
  const w = axis === 'u' ? 14 : 12;
  const d = axis === 'u' ? 12 : 14;
  let art = groundShadow(u - 1, v - 1, u + w + 3, v + d + 3, 0.28);
  art += block(u, v, u + w, v + d, 21, metal);
  if (axis === 'u') {
    for (const z of [3, 9, 15]) {
      art += stroke(floorPoint(u + 2, v + d, z), floorPoint(u + w - 2, v + d, z), '#3a4652', 1);
      art += face(u + 5, v + d, u + w - 5, v + d, z + 2, z + 4, '#eef2eb');
    }
  } else {
    for (const z of [3, 9, 15]) {
      art += stroke(floorPoint(u + w, v + 2, z), floorPoint(u + w, v + d - 2, z), '#3a4652', 1);
      art += face(u + w, v + 5, u + w, v + d - 5, z + 2, z + 4, '#eef2eb');
    }
  }
  return art;
}

function drawIsoSofa(u, v, mode = 'lab') {
  // 2-seat quarter-view sofa facing +v (front-left)
  const fab = FABRIC_THEMES[mode] ?? FABRIC_THEMES.lab;
  let art = groundShadow(u - 20, v - 7, u + 22, v + 12, 0.28);
  // Base & seat cushion
  art += block(u - 18, v - 6, u + 18, v + 8, 6, fab);
  // Backrest
  art += block(u - 18, v - 6, u + 18, v - 1, 15, [fab[0], fab[1], fab[2]]);
  // Cushion split seam
  art += stroke(floorPoint(u, v - 1, 6), floorPoint(u, v + 8, 6), fab[2], 1);
  art += stroke(floorPoint(u, v - 1, 7), floorPoint(u, v - 1, 14), fab[2], 1);
  // Left & right armrests
  art += block(u - 20, v - 6, u - 14, v + 8, 11, fab);
  art += block(u + 14, v - 6, u + 20, v + 8, 11, fab);
  return art;
}

function drawCot(du = 0, dv = 0) {
  // Folding legs, a pale pillow and a folded blanket keep the small silhouette legible.
  let art = groundShadow(272 + du, 256 + dv, 339 + du, 290 + dv, 0.3);
  art += surface(274 + du, 258 + dv, 337 + du, 287 + dv, '#4b434b');
  for (const u of [279, 330]) {
    art += stroke(floorPoint(u + du, 263 + dv, 7), floorPoint(u + 3 + du, 282 + dv), '#343a43', 2);
    art += stroke(floorPoint(u + du, 281 + dv, 7), floorPoint(u + 2 + du, 262 + dv), '#4a4b4e', 2);
  }
  art += surface(275 + du, 260 + dv, 335 + du, 285 + dv, '#454d53', 8);
  art += face(275 + du, 285 + dv, 335 + du, 285 + dv, 6, 9, '#5b6870');
  art += face(335 + du, 260 + dv, 335 + du, 285 + dv, 6, 9, '#3c4e56');
  art += surface(277 + du, 261 + dv, 333 + du, 283 + dv, '#d6c9aa', 10);
  art += surface(280 + du, 264 + dv, 294 + du, 280 + dv, '#f4e7c9', 12);
  art += stroke(floorPoint(281 + du, 280 + dv, 12), floorPoint(292 + du, 280 + dv, 12), '#b9a88d');
  art += surface(302 + du, 261 + dv, 333 + du, 283 + dv, '#718a91', 11);
  art += surface(302 + du, 261 + dv, 306 + du, 283 + dv, '#9eb0aa', 12);
  art += face(318 + du, 283 + dv, 331 + du, 283 + dv, 7, 11, '#546b76');
  return art;
}

function drawMassageChair(du = 0, dv = 0) {
  let art = groundShadow(345 + du, 269 + dv, 382 + du, 307 + dv, 0.3);
  art += surface(347 + du, 270 + dv, 379 + du, 305 + dv, '#4c4956');
  art += block(349 + du, 271 + dv, 378 + du, 295 + dv, 8, ['#555969', '#333d4b', '#293744']);
  art += block(349 + du, 271 + dv, 378 + du, 277 + dv, 23, ['#647789', '#475667', '#2e3d4c']);
  art += face(354 + du, 277 + dv, 373 + du, 277 + dv, 9, 21, '#5e7480');
  art += face(358 + du, 277 + dv, 369 + du, 277 + dv, 18, 22, '#8c9698');
  art += surface(354 + du, 278 + dv, 372 + du, 292 + dv, '#627782', 8);
  art += block(349 + du, 278 + dv, 354 + du, 293 + dv, 13, ['#737f88', '#495c69', '#384d58']);
  art += block(372 + du, 278 + dv, 378 + du, 294 + dv, 13, ['#737f88', '#495c69', '#384d58']);
  art += surface(373 + du, 283 + dv, 377 + du, 289 + dv, '#26333e', 14);
  art += surface(374 + du, 284 + dv, 376 + du, 287 + dv, '#80d0bc', 14);
  art += block(354 + du, 293 + dv, 373 + du, 304 + dv, 6, ['#677b85', '#435661', '#354b57']);
  for (const u of [356, 365]) art += surface(u + du, 295 + dv, u + 6 + du, 302 + dv, '#293d48', 7);
  return art;
}

function drawGameConsole() {
  let art = groundShadow(379, 55, 408, 75, 0.28);
  art += block(380, 56, 405, 71, 9, ['#aa8a6d', '#755d58', '#604d4c']);
  art += face(380, 58, 380, 71, 1, 7, '#80655a');
  art += block(383, 55, 403, 59, 27, ['#67657a', '#35394d', '#252c3d']);
  art += face(385, 59, 401, 59, 13, 25, '#253449');
  art += face(386, 59, 400, 59, 14, 23, '#355777');
  art += face(396, 59, 398, 59, 19, 21, '#e1bd75');
  art += face(387, 59, 399, 59, 15, 16, '#6bbaa3');
  art += block(383, 63, 392, 69, 11, ['#7c7b8a', '#535568', '#42465a']);
  art += surface(384, 64, 391, 66, '#373e52', 12);
  const [x, y] = floorPoint(398, 67, 10);
  return art + rect(x - 3, y, 7, 3, '#43465c') + rect(x - 3, y + 2, 2, 2, '#43465c')
    + rect(x + 2, y + 2, 2, 2, '#43465c') + rect(x + 2, y, 1, 1, '#e68878');
}

function drawMagazineStand() {
  let art = groundShadow(384, 280, 404, 294, 0.25);
  art += block(385, 281, 402, 292, 17, ['#ab8d73', '#7f6c5d', '#5e514c']);
  for (const [index, cover] of ['#c58473', '#b6be94', '#8bb4c5'].entries()) {
    const u = 387 + index * 4;
    art += face(u, 292, u + 4, 292, 7, 15, cover);
    art += stroke(floorPoint(u + 1, 292, 13), floorPoint(u + 3, 292, 13), '#e3d6ba');
  }
  art += stroke(floorPoint(385, 292, 7), floorPoint(402, 292, 7), '#c1a383', 2);
  return art;
}

function drawRetreat(mode = 'lab') {
  return `${readingLampBody(272, 290, mode)}
    <g data-retreat-prop="cot">${drawCot()}</g>
    <g data-retreat-prop="massage-chair">${drawMassageChair()}</g>
    <g data-retreat-prop="magazine-stand">${drawMagazineStand()}</g>`;
}

function roomDetails(mode) {
  // Architectural details and small additions are drawn in the map's same pixel grid.
  let art = '';
  if (!mode) {
    art += surface(26, 15, 83, 47, '#e5c899') + surface(116, 15, 153, 46, '#e1c395');
    art += surface(271, 15, 324, 48, '#bec9a5') + surface(341, 50, 398, 90, '#bec9a6');
  }
  art += face(156, 0, 218, 0, 12, 39, '#5d7168');
  art += face(159, 0, 215, 0, 15, 36, '#e3e5cd');
  for (const [u, width, z, color] of [[165, 8, 28, '#d9ac70'], [177, 8, 28, '#95ad9f'], [190, 17, 29, '#879e93'], [166, 28, 20, '#a5afa2']]) {
    art += stroke(floorPoint(u, 0, z), floorPoint(u + width, 0, z), color, u < 180 && z === 28 ? 5 : 2);
  }
  art += face(0, 138, 0, 171, 0, 36, '#6e7d70') + face(0, 141, 0, 168, 0, 32, '#a98a66');
  art += face(0, 145, 0, 164, 17, 28, '#a5bfb4') + stroke(floorPoint(0, 148, 13), floorPoint(0, 151, 13), '#ead39b', 3);
  art += face(347, 0, 370, 0, 17, 34, '#725f55') + face(350, 0, 367, 0, 20, 31, '#ddd4ae');
  art += stroke(floorPoint(353, 0, 24), floorPoint(363, 0, 24), '#8ba17c', 3);
  art += face(381, 0, 401, 0, 21, 33, '#756750') + face(384, 0, 398, 0, 24, 30, '#c5d5b4');
  return art;
}

function lampGlowDef(mode = 'lab') {
  const glow = mode === 'hotel' ? '#ffe08a' : mode === 'retro' ? '#ffcf86' : '#ffe39c';
  return `<radialGradient id="lamp-glow-${mode}" cx="50%" cy="50%" r="50%">`
    + `<stop offset="0%" stop-color="${glow}" stop-opacity="0.26"/>`
    + `<stop offset="52%" stop-color="${glow}" stop-opacity="0.10"/>`
    + `<stop offset="100%" stop-color="${glow}" stop-opacity="0"/>`
    + `</radialGradient>`;
}

function readingLampGlow(u, v, mode = 'lab') {
  const [x, y] = floorPoint(u, v);
  return `<ellipse cx="${x}" cy="${y - 1}" rx="22" ry="11" fill="url(#lamp-glow-${mode})"/>`;
}

function readingLampBody(u, v, mode = 'lab') {
  const [x, y] = floorPoint(u, v);
  const pole = mode === 'hotel' ? '#a67b42' : '#586963';
  const shade = mode === 'hotel' ? '#e3b868' : '#d7b57c';
  return `<ellipse cx="${x}" cy="${y}" rx="5" ry="2" fill="#090d17" fill-opacity="0.30"/>`
    + rect(x - 4, y - 2, 9, 2, pole) + rect(x, y - 22, 2, 21, pole)
    + polygon([[x - 5, y - 28], [x + 7, y - 28], [x + 10, y - 20], [x - 8, y - 20]], shade)
    + rect(x - 7, y - 21, 16, 2, '#fff0b8')
    + `<ellipse cx="${x + 1}" cy="${y - 19}" rx="7" ry="2" fill="#ffe9a6" fill-opacity="0.24"/>`;
}

function readingLamp(u, v, mode = 'lab') {
  return readingLampGlow(u, v, mode) + readingLampBody(u, v, mode);
}

function equipment() {
  // Printer and paper tray stand near the whiteboard.
  let art = groundShadow(157, 21, 177, 36, 0.25);
  art += block(158, 22, 175, 34, 8, ['#b6a48a', '#9c8d75', '#847960']);
  art += block(160, 23, 173, 33, 17, ['#dce1ca', '#a3b0a7', '#81968f']);
  art += surface(162, 24, 171, 30, '#f0edda', 17);
  art += stroke(floorPoint(162, 33, 12), floorPoint(171, 33, 12), '#617c76', 2);
  return art;
}

function cafeCounter(mode = 'lab') {
  const colors = mode === 'hotel'
    ? ['#efd398', '#b57b42', '#7e532e']
    : mode === 'retro'
      ? ['#c99662', '#8e623d', '#67452c']
      : ['#e1bc91', '#ac825f', '#896e5b'];
  let art = groundShadow(282, 148, 350, 167, 0.28);
  art += block(284, 149, 347, 164, 14, colors);
  if (mode === 'hotel') {
    // Marble counter inlay for hotel
    art += surface(287, 151, 344, 162, '#efe5d2', 14);
  }
  for (const u of [293, 312, 331]) art += stroke(floorPoint(u, 164, 9), floorPoint(u + 6, 164, 9), colors[0], 2);
  const [x, y] = floorPoint(308, 154, 14);
  art += sprite('prop-coffee', x - 8, y - 14);
  for (const u of [321, 327, 333]) {
    const [cupX, cupY] = floorPoint(u, 156, 14);
    art += rect(cupX, cupY - 4, 4, 4, '#e9e4cb') + rect(cupX + 4, cupY - 3, 1, 2, '#bd9e81');
  }
  return art;
}

function paletteMarkup(art, mode) {
  return mode ? art.replaceAll(`href="${officeAtlas.href}"`, `href="agent-lobby-atlas-${mode}.png"`) : art;
}

function crt(x, y, state) {
  const screen = state === 'error' ? '#682833' : '#263f3a';
  const ink = state === 'error' ? '#eda098' : '#9bcfa4';
  return rect(x + 1, y + 1, 15, 13, '#25282c') + rect(x, y, 15, 12, '#b6bdb8')
    + rect(x + 1, y + 1, 13, 2, '#e6e1cb') + rect(x + 2, y + 3, 11, 7, screen)
    + rect(x + 4, y + 5, 6, 1, ink) + rect(x + 4, y + 7, 4, 1, ink)
    + rect(x + 4, y + 12, 8, 2, '#86988f');
}

function themedProps(mode) {
  let art = '';
  if (mode === 'retro') {
    art += face(216, 0, 246, 0, 14, 36, '#172333') + face(220, 0, 242, 0, 18, 32, '#a38a6e');
    const [x, y] = floorPoint(231, 0, 25);
    art += rect(x - 5, y - 5, 10, 10, '#e4d9b8') + rect(x, y - 3, 1, 5, '#65594a') + rect(x, y + 1, 4, 1, '#65594a');
    // Retro extra bookshelf tucked behind the CRT table along the Studio left wall
    art += drawIsoBookshelf(14, 62, 'v', mode);
    art += groundShadow(30, 107, 72, 127, 0.25);
    art += block(31, 108, 70, 125, 10, ['#be9462', '#896039', '#704b30']);
    const [tableX, tableY] = floorPoint(51, 120, 17);
    art += crt(tableX - 7, tableY - 10);
  }
  if (mode === 'hotel') {
    art += groundShadow(216, 74, 233, 155, 0.28);
    art += block(218, 75, 230, 153, 17, ['#e7bd77', '#ab733d', '#795232']);
    for (const v of [86, 109, 132]) art += stroke(floorPoint(230, v, 8), floorPoint(230, v + 10, 8), '#e4bd7d', 2);
    art += surface(215, 159, 239, 224, '#ad6e4e');
    for (const [u, v] of [[218, 85], [220, 143]]) {
      const [x, y] = floorPoint(u, v, 18);
      art += rect(x - 2, y - 9, 2, 9, '#775436') + rect(x - 5, y - 13, 8, 5, '#f4cf80');
    }
    for (const [u, right] of [[263, 270], [323, 330]]) art += face(u, 0, right, 0, 7, 36, '#a36a3c');
  }
  if (mode === 'lab') {
    let terminals = '';
    for (const [u, v] of [[31, 114], [78, 214], [186, 16]]) {
      terminals += groundShadow(u - 1, v - 1, u + 18, v + 13, 0.28);
      terminals += block(u, v, u + 16, v + 11, 25, ['#546b79', '#293e50', '#203041']);
      for (const z of [6, 11, 16, 21]) {
        terminals += stroke(floorPoint(u + 3, v + 11, z), floorPoint(u + 12, v + 11, z), '#66babb', 2);
      }
    }
    art += terminals;
    for (const path of [[[46, 129], [204, 129], [204, 73]], [[113, 230], [192, 230], [192, 253]]]) {
      for (let i = 1; i < path.length; i++) art += stroke(floorPoint(...path[i - 1]), floorPoint(...path[i]), '#77c9c1', 2);
    }
    art += groundShadow(298, 41, 325, 53, 0.24);
    art += block(299, 42, 323, 51, 15, ['#6a8390', '#3f5f72', '#354d66']);
    art += stroke(floorPoint(302, 51, 12), floorPoint(320, 51, 12), '#7de5d4', 3);
    art += groundShadow(353, 151, 401, 168, 0.26);
    art += block(354, 152, 399, 166, 18, ['#718793', '#40586a', '#2d4459']);
    art += surface(359, 154, 394, 163, '#376e80', 18);
    for (const u of [362, 371, 380, 389]) {
      art += stroke(floorPoint(u, 157, 18), floorPoint(u + 4, 157, 18), '#7edbc8', 2);
    }
  }
  return art;
}

function drawFloor(mode = '', includeSpareDesks = true) {
  const effectiveMode = mode || 'lab';
  const theme = officeVariants[mode];
  const patternId = `office-planks-${mode || 'base'}`;
  const trim = theme?.trim ?? ['#63786d', '#7f9886'];
  let art = `<defs><pattern id="${patternId}" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="matrix(1 .5 -1 .5 342 70)">${sprite('tile-floor')}</pattern>${lampGlowDef(effectiveMode)}</defs>`;
  art += face(0, 316, 420, 316, -8, 0, theme?.partition[1] ?? '#8c9d89');
  art += face(420, 0, 420, 316, -8, 0, theme?.partition[2] ?? '#788d80');
  art += `<polygon points="${corners(0, 0, 420, 316).map(p => p.join(',')).join(' ')}" fill="url(#${patternId})" stroke="${trim[0]}"/>`;
  for (const [id, zone] of Object.entries(zones)) {
    const colors = theme?.floor[id];
    art += drawZone(colors ? {...zone, color:colors[0], seam:colors[1]} : zone, id === 'cafe', mode === 'retro' && id === 'cafe');
  }

  // Subtle floor light shafts cast from windows & floor lamp glows (drawn under walls/partitions so light never bleeds onto walls)
  art += windowLightShaft(0, 29, 0, 92, effectiveMode, 42);
  art += windowLightShaft(0, 187, 0, 245, effectiveMode, 42);
  art += windowLightShaft(74, 0, 142, 0, effectiveMode, 40);
  art += windowLightShaft(264, 0, 329, 0, effectiveMode, 40);
  art += readingLampGlow(272, 290, effectiveMode);
  art += readingLampGlow(196, 206, effectiveMode);
  art += readingLampGlow(318, 26, effectiveMode);

  const wallHeight = 43;
  art += face(0, 0, 420, 0, 0, wallHeight, theme?.walls[0] ?? '#abbfb4');
  art += face(0, 0, 0, 316, 0, wallHeight, theme?.walls[1] ?? '#bcc7b5');
  for (const z of [4, 15, wallHeight]) {
    const color = z === wallHeight ? trim[0] : trim[1];
    art += stroke(floorPoint(0, 0, z), floorPoint(420, 0, z), color, 2);
    art += stroke(floorPoint(0, 0, z), floorPoint(0, 316, z), color, 2);
  }
  if (mode === 'hotel') {
    art += surface(-10, -10, 420, 0, '#f2d89e', wallHeight);
    art += surface(-10, 0, 0, 316, '#efd398', wallHeight);
    for (let col = 0; col <= 420; col += 28) art += stroke(floorPoint(col, -10, wallHeight), floorPoint(col, 0, wallHeight), '#b69865');
    for (let row = 0; row <= 316; row += 28) art += stroke(floorPoint(-10, row, wallHeight), floorPoint(0, row, wallHeight), '#b69865');
  }
  art += wallWindow(0, 29, 0, 92, effectiveMode) + wallWindow(0, 187, 0, 245, effectiveMode);
  art += wallWindow(74, 0, 142, 0, effectiveMode) + wallWindow(264, 0, 329, 0, effectiveMode);
  art += roomDetails(mode);

  const partition = theme?.partition ?? ['#9fb5a1', '#748f7d', '#647f75'];
  const partitionHeight = mode === 'hotel' ? 21 : mode === 'retro' ? 17 : 10;
  const drawPartition = footprint => {
    const [u, v, right, bottom] = footprint;
    return groundShadow(u, v + 2, right + 2, bottom + 4, 0.2)
      + block(...footprint, partitionHeight, partition)
      + surface(u - 1, v - 1, right + 1, bottom + 1, theme?.partition[0] ?? '#b8c3a6', partitionHeight + 1);
  };
  // Short partitions mark each room. Their openings face the broad center aisle.
  for (const footprint of [
    [14, 146, 210, 152], [14, 186, 123, 192],
    [249, 12, 254, 66],
    [249, 147, 254, 168],
    [249, 244, 254, 283], [254, 237, 331, 243],
  ]) {
    art += drawPartition(footprint);
  }

  // Quarter-view built-in bookshelves & archives aligned flush to walls (zero overlap)
  art += drawIsoBookshelf(16, 16, 'v', effectiveMode);
  art += drawIsoArchive(98, 12, 'u', effectiveMode);
  art += drawIsoBookshelf(16, 198, 'v', effectiveMode);
  art += drawIsoBookshelf(260, 12, 'u', effectiveMode);

  art += drawRetreat(effectiveMode) + equipment() + cafeCounter(effectiveMode);
  // Non-overlapping floor lamp bodies (glows are already rendered on the floor layer beneath walls/partitions)
  art += readingLampBody(196, 206, effectiveMode) + readingLampBody(318, 26, effectiveMode);
  art += `<g data-lounge-prop="game-console">${drawGameConsole()}</g>`;
  art += themedProps(mode);

  const furniture = [
    ...(mode === 'lab' ? [['plant', 202, 42]] : [['plant', 198, 26]]),
    ['plant', 22, 248], ['water', 22, 278],
    ['plant', 398, 28], ['lowTable', 358, 86], ['beanbag', 278, 82],
    ['fridge', 266, 155], ['plant', 268, 202],
    ['table', 376, 184], ['stool', 360, 189], ['stool', 392, 184],
    ['plant', 266, 256], ['plant', 400, 256],
    ['plant', 229, 137], ['plant', 228, 224], ['water', 188, 160],
    ...(includeSpareDesks ? [['desk', 53, 253], ['chair', 53, 267], ['desk', 182, 105], ['chair', 182, 119]] : []),
    ...(theme?.furniture ?? []),
  ];
  for (const [id, u, v] of furniture.sort((a, b) => a[1] + a[2] - b[1] - b[2])) {
    art += placedSprite(`prop-${id}`, u, v);
  }
  // Foreground room partitions sit in front of interior Lounge/Coffee Bar props
  art += drawPartition([300, 101, 410, 107]);
  art += drawPartition([342, 209, 410, 215]);
  return paletteMarkup(art, mode);
}

const statusEmote = { running: 'thinking', waiting: 'alert', finished: 'check', error: 'fail', idle: 'zzz' };
function agentSprite(agent, id, mode) {
  const frame = mode === 'retro' && id.startsWith('station-') ? crt(12, 1, agent.status) : '';
  return paletteMarkup(sprite(id), mode) + frame;
}

function officeBackground(mode = selectedVariant) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${officeWidth}" height="${officeHeight}" viewBox="0 0 ${officeWidth} ${officeHeight}" shape-rendering="crispEdges">${drawFloor(mode, false)}</svg>`;
}

function officeThumbnail(mode = selectedVariant) {
  const people = [...officeAgents].sort((a, b) => {
    const [, ax, ay] = agentPlaces[a.id], [, bx, by] = agentPlaces[b.id];
    return ax + ay - bx - by;
  }).map(agent => {
    const [, u, v, id, lift] = agentPlaces[agent.id];
    const [x, y] = floorPoint(u, v, lift);
    const { width, height } = officeAtlas.sprites[id];
    return `<g transform="translate(${x - width / 2} ${y - height})">${agentSprite(agent, id, mode)}</g>`;
  }).join('');
  const name = officeVariants[mode]?.name ?? 'B 쿼터뷰';
  return `<svg viewBox="0 0 ${officeWidth} ${officeHeight}" role="img" aria-label="${name} · Studio, Focus Area, Lounge, Coffee Bar, Quiet Room">${drawFloor(mode)}${people}</svg>`;
}

if (document.body.dataset.study === 'compare') {
  globalThis.drawZonedOffice = officeThumbnail;
  globalThis.drawZonedOfficeBackground = officeBackground;
  globalThis.projectRoomTools = {
    floorPoint, surface, stroke, face, block, groundShadow,
    wallWindow, windowLightShaft, drawZone, placedSprite,
    lampGlowDef, readingLamp, readingLampGlow, readingLampBody,
    drawIsoBookshelf, drawIsoArchive, drawIsoSofa,
    drawCot, drawMassageChair,
  };
  return;
}

if (document.body.dataset.study === 'b-variants') {
  document.getElementById('app').innerHTML = `
    <header class="topbar"><a href="b.html" class="brand">Session Grid / B 쿼터뷰</a><a href="index.html">A·B·C 비교</a></header>
    <div class="compare-heading"><h1>B 오피스, 세 가지 분위기</h1><p>${officeVariants[selectedVariant].name}을 최종 시안으로 선택했습니다.</p></div>
    <section class="studies b-variant-cards" aria-label="B 오피스 변형 비교">
      ${Object.entries(officeVariants).map(([key, theme]) => {
        const chosen = key === selectedVariant;
        const href = chosen ? 'b.html' : `b.html?variant=${key}`;
        return `<a class="study-card" href="${href}" style="--backdrop:${theme.backdrop}"><h2>${theme.name}</h2><p>${theme.description}</p><div class="thumbnail">${officeThumbnail(key)}</div><span class="open-link">${chosen ? '확정 시안 열기' : '시안 열기'}</span></a>`;
      }).join('')}
    </section>`;
  return;
}
function drawAgent(agent) {
  const [zone, u, v, spriteId, lift] = agentPlaces[agent.id];
  const [x, y] = floorPoint(u, v, lift);
  const { width, height } = officeAtlas.sprites[spriteId];
  return `<button type="button" class="floor-agent" data-agent="${agent.id}" data-zone="${zone}" aria-pressed="false" aria-label="${agent.title}, ${statuses[agent.status].label}, ${zones[zone].name}" style="left:${x / officeWidth * 100}%;top:${(y - height) / officeHeight * 100}%;width:${width / officeWidth * 100}%;aspect-ratio:${width}/${height};z-index:${y};--emote-ratio:${11 / width}">
    <svg viewBox="0 0 ${width} ${height}" aria-hidden="true">${agentSprite(agent, spriteId, variant)}</svg>
    <svg class="floor-emote" viewBox="0 0 12 12" aria-hidden="true">${paletteMarkup(sprite(`emote-${statusEmote[agent.status]}`), variant)}</svg>
  </button>`;
}

function drawVacatedSeat(agent) {
  const [, u, v, spriteId] = agentPlaces[agent.id];
  let art;
  if (spriteId.startsWith('station-')) {
    art = placedSprite('prop-chair', u, v) + placedSprite('prop-desk', u - 16, v - 16);
  } else if (spriteId === 'rest-5') {
    art = placedSprite('prop-sofa', u, v);
  } else {
    return '';
  }
  return `<g data-vacated="${agent.id}" style="display:none">${paletteMarkup(art, variant)}</g>`;
}

const projectOptions = ['all', ...projects];
const statusOptions = ['all', ...Object.keys(statuses)];
const app = document.getElementById('app');
const theme = officeVariants[variant];
document.title = theme ? `${theme.name} · B 쿼터뷰` : 'Maple 오피스 · B 쿼터뷰';
if (theme) document.body.dataset.officeVariant = variant;
app.innerHTML = `
  <header class="floor-header">
    <div class="floor-brand"><a href="index.html">Session Grid</a><span>/</span><h1>${theme?.name ?? 'Maple 오피스'}</h1></div>
    <a href="b-variants.html" class="floor-back">B 변형 시안 비교</a>
  </header>
  <div class="floor-controls">
    <nav id="floor-projects" class="project-nav" aria-label="프로젝트 선택">${projectOptions.map(id => `<button type="button" class="project" data-project="${id}" aria-pressed="false">${id === 'all' ? '전체' : id}<span class="count"></span></button>`).join('')}</nav>
    <nav id="floor-statuses" class="filters" aria-label="상태 선택">${statusOptions.map(id => `<button type="button" class="filter" data-status="${id}" aria-pressed="false" style="--status:${statuses[id]?.color ?? '#53646b'}">${id === 'all' ? '' : '<span class="dot" aria-hidden="true"></span>'}${statuses[id]?.label ?? '모든 상태'}<span class="count"></span></button>`).join('')}</nav>
  </div>
  <div class="floor-viewport" ${theme ? `style="--floor-backdrop:${theme.backdrop}"` : ''} tabindex="0" role="region" aria-label="쿼터뷰 오피스. 작은 화면에서는 좌우로 이동할 수 있습니다.">
    <div class="floor-map">
      <svg class="floor-background" viewBox="0 0 ${officeWidth} ${officeHeight}" role="img" aria-label="Studio, Focus Area, Lounge, Coffee Bar, Quiet Room. Lounge에는 게임 콘솔이, Quiet Room에는 간이침대, 안마의자, 잡지 스탠드가 있습니다.">${drawFloor(variant)}${officeAgents.map(drawVacatedSeat).join('')}</svg>
      ${Object.entries(zones).map(([id, zone]) => { const [x, y] = floorPoint(...zone.tag, 17); return `<span class="floor-zone" data-room="${id}" style="left:${x / officeWidth * 100}%;top:${y / officeHeight * 100}%">${zone.name}</span>`; }).join('')}
      ${officeAgents.map(drawAgent).join('')}
    </div>
  </div>
  <section class="floor-detail" aria-live="polite"><div id="floor-portrait"></div><div><span id="floor-meta"></span><h2 id="floor-title"></h2><p id="floor-description"></p></div><span id="floor-count"></span></section>`;

let currentProject = 'all';
let currentStatus = 'all';
let currentAgent = officeAgents[0];
const projectButtons = [...app.querySelectorAll('[data-project]')];
const statusButtons = [...app.querySelectorAll('[data-status]')];
const agentButtons = [...app.querySelectorAll('[data-agent]')];
const vacatedSeats = new Map([...app.querySelectorAll('[data-vacated]')].map(seat => [seat.dataset.vacated, seat]));
const membersOf = id => officeAgents.filter(agent => id === 'all' || agent.project === id);
const matchesStatus = agent => currentStatus === 'all' || agent.status === currentStatus;

function renderFloor() {
  const projectAgents = membersOf(currentProject);
  const visibleAgents = projectAgents.filter(matchesStatus);
  if (!visibleAgents.includes(currentAgent)) currentAgent = visibleAgents[0];
  for (const button of projectButtons) {
    button.querySelector('.count').textContent = membersOf(button.dataset.project).length;
    button.setAttribute('aria-pressed', String(button.dataset.project === currentProject));
  }
  for (const button of statusButtons) {
    const id = button.dataset.status;
    const count = id === 'all' ? projectAgents.length : projectAgents.filter(agent => agent.status === id).length;
    button.querySelector('.count').textContent = count;
    button.setAttribute('aria-pressed', String(id === currentStatus));
    button.disabled = count === 0;
  }
  for (const button of agentButtons) {
    const agent = officeAgents.find(a => a.id === Number(button.dataset.agent));
    button.hidden = !visibleAgents.includes(agent);
    button.setAttribute('aria-pressed', String(agent === currentAgent));
    const seat = vacatedSeats.get(button.dataset.agent);
    if (seat) seat.style.display = button.hidden ? '' : 'none';
  }
  document.getElementById('floor-count').textContent = `${visibleAgents.length} / ${officeAgents.length}개 세션`;
  document.getElementById('floor-portrait').innerHTML = `<svg viewBox="0 0 16 24" aria-hidden="true">${paletteMarkup(sprite(`portrait-${currentAgent.id}`), variant)}</svg>`;
  document.getElementById('floor-meta').textContent = `${zones[agentPlaces[currentAgent.id][0]].name} · ${currentAgent.project} · ${statuses[currentAgent.status].label}`;
  document.getElementById('floor-title').textContent = currentAgent.title;
  document.getElementById('floor-description').textContent = currentAgent.description;
}

for (const button of projectButtons) button.addEventListener('click', () => {
  currentProject = button.dataset.project;
  currentStatus = 'all';
  renderFloor();
});
for (const button of statusButtons) button.addEventListener('click', () => {
  currentStatus = button.dataset.status;
  renderFloor();
});
for (const button of agentButtons) button.addEventListener('click', () => {
  currentAgent = officeAgents.find(agent => agent.id === Number(button.dataset.agent));
  renderFloor();
});
renderFloor();
})();
