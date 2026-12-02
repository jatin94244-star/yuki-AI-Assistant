import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import ffmpegStaticPath from 'ffmpeg-static';
import { Resvg } from '@resvg/resvg-js';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { safeFetch } from '../utils/security.js';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

let ffmpegInstallerExe = '';
try {
  ffmpegInstallerExe = path.join(path.dirname(require.resolve('@ffmpeg-installer/win32-x64/package.json')), 'ffmpeg.exe');
} catch {
  ffmpegInstallerExe = '';
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function wrapLines(text, maxChars = 24) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const w of words) {
    if (!current) current = w;
    else if (current.length + 1 + w.length <= maxChars) current += ' ' + w;
    else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function findHeadlessBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || '';
}

function pickEdgeVoice(language = 'hi', voiceGender = 'male') {
  const isHindi = language === 'hi' || language === 'hinglish';
  if (isHindi) {
    return voiceGender === 'female' ? 'hi-IN-SwaraNeural' : 'hi-IN-MadhurNeural';
  }
  return voiceGender === 'female' ? 'en-US-AriaNeural' : 'en-US-GuyNeural';
}

function pickFocusPosition(index = 0) {
  const positions = ['50% 22%', '50% 35%', '35% 28%', '65% 28%', '50% 18%'];
  return positions[index % positions.length];
}

function buildMangaBgHtml({ width, height, bgDataUrl, index }) {
  const focusPos = pickFocusPosition(index);
  const artCss = bgDataUrl
    ? `background-image: url('${bgDataUrl}'); background-size: cover; background-position: ${focusPos};`
    : `background: radial-gradient(circle at 50% 32%, #6d0e28 0%, #1d0916 48%, #07080d 100%);`;
  const paletteTint =
    index % 2 === 0
      ? 'radial-gradient(circle at 50% 38%, rgba(255,46,67,0.12), rgba(7,8,13,0.42) 85%)'
      : 'radial-gradient(circle at 50% 38%, rgba(255,214,10,0.10), rgba(7,8,13,0.42) 85%)';

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { width: ${width}px; height: ${height}px; overflow: hidden; background: #07080d; position: relative; }
  .full-art {
    position: absolute; inset: 0; ${artCss}
    filter: saturate(1.18) contrast(1.08) brightness(0.95);
  }
  .tint { position: absolute; inset: 0; background: ${paletteTint}; }
  .speedlines {
    position: absolute; inset: -10%; opacity: 0.14; mix-blend-mode: screen;
    background: repeating-conic-gradient(from ${(index * 17) % 45}deg at 50% 42%, rgba(255,255,255,0.28) 0deg 1.6deg, transparent 1.6deg 10deg);
  }
  .halftone {
    position: absolute; inset: 0; opacity: 0.14;
    background-image: radial-gradient(rgba(255,46,67,0.65) 1.5px, transparent 1.5px);
    background-size: 24px 24px;
  }
</style>
</head>
<body>
  <div class="full-art"></div>
  <div class="tint"></div>
  <div class="speedlines"></div>
  <div class="halftone"></div>
</body>
</html>`;
}

function buildCyberBgHtml({ width, height, bgDataUrl, index }) {
  const focusPos = pickFocusPosition(index);
  const bgCss = bgDataUrl
    ? `background-image: url('${bgDataUrl}'); background-size: cover; background-position: ${focusPos};`
    : `background: radial-gradient(circle at 35% 28%, #520d22 0%, #101526 52%, #06070c 100%);`;
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { width: ${width}px; height: ${height}px; overflow: hidden; background: #06070c; position: relative; }
  .bg-photo {
    position: absolute; inset: 0; ${bgCss}
    filter: saturate(1.22) contrast(1.06) brightness(0.84);
  }
  .grid-overlay {
    position: absolute; inset: 0; opacity: 0.14;
    background-image: linear-gradient(rgba(255,255,255,0.14) 1px, transparent 1px),
                      linear-gradient(90deg, rgba(255,255,255,0.14) 1px, transparent 1px);
    background-size: 68px 68px;
  }
</style>
</head>
<body>
  <div class="bg-photo"></div>
  <div class="grid-overlay"></div>
</body>
</html>`;
}

function buildBgSlideHtml({ width, height, category, bgDataUrl, visualStyle = 'cyber', index = 0 }) {
  if (visualStyle === 'manga' || category === 'manga' || category === 'anime') {
    return buildMangaBgHtml({ width, height, bgDataUrl, index });
  }
  return buildCyberBgHtml({ width, height, bgDataUrl, index });
}

function buildHudHtml({
  width,
  height,
  category,
  headline,
  caption,
  narration,
  visualStyle = 'cyber',
  index = 0,
  total = 1,
}) {
  const isVertical = height > width;
  const isManga = visualStyle === 'manga' || category === 'manga' || category === 'anime';
  const displayCaption = caption || narration || '';
  const progressPct = Math.round(((index + 1) / Math.max(1, total)) * 100);
  const padNum = (n) => String(n).padStart(2, '0');

  if (isManga) {
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${width}px; height: ${height}px; overflow: hidden;
    background: transparent !important;
    font-family: 'Nirmala UI', 'Segoe UI', Arial, sans-serif; color: #fff; position: relative;
  }
  .top-scrim {
    position: absolute; left: 0; right: 0; top: 0; height: ${isVertical ? '250px' : '160px'};
    background: linear-gradient(180deg, rgba(6,8,14,0.84) 0%, rgba(6,8,14,0.35) 58%, transparent 100%);
  }
  .bottom-scrim {
    position: absolute; left: 0; right: 0; bottom: 0; height: ${isVertical ? '54%' : '56%'};
    background: linear-gradient(180deg, transparent 0%, rgba(6,8,14,0.52) 38%, rgba(6,8,14,0.90) 76%, rgba(6,8,14,0.96) 100%);
  }
  .comic-frame {
    position: absolute; inset: ${isVertical ? '20px' : '18px'};
    border: 4px solid rgba(255,255,255,0.86);
    box-shadow: inset 0 0 0 3px rgba(0,0,0,0.45);
    pointer-events: none;
  }
  .hud {
    position: relative; z-index: 2; width: 100%; height: 100%;
    padding: ${isVertical ? '52px 52px 230px' : '38px 64px 168px'};
    display: flex; flex-direction: column; justify-content: space-between;
  }
  .top-row { width: 100%; display: flex; justify-content: space-between; align-items: center; }
  .manga-tag {
    background: #ff2e43; color: #fff; font-weight: 900; font-size: ${isVertical ? '26px' : '22px'}; letter-spacing: 2px;
    padding: 12px 26px; border: 4px solid #fff; box-shadow: 6px 6px 0 #000; transform: skewX(-6deg);
  }
  .chap-box {
    background: #ffd60a; color: #0b0d14; font-family: Consolas, monospace; font-weight: 900;
    font-size: ${isVertical ? '25px' : '22px'}; padding: 10px 22px; border: 4px solid #000; box-shadow: 5px 5px 0 #ff2e43;
  }
  .story-zone {
    display: flex; flex-direction: column; align-items: center; gap: ${isVertical ? '26px' : '18px'}; width: 100%;
  }
  .action-title {
    font-size: ${isVertical ? '74px' : '58px'}; font-weight: 900; line-height: 1.12; color: #ffd60a;
    text-align: center; transform: rotate(-1.2deg); max-width: 96%;
    text-shadow: 5px 5px 0 #000, -2px -2px 0 #000, 0 6px 28px rgba(0,0,0,0.9);
  }
  .speech-box {
    width: 100%; max-width: ${isVertical ? '940px' : '1360px'};
    background: rgba(255, 255, 255, 0.96); color: #0a0c12;
    border: 5px solid #0a0c12; box-shadow: 10px 10px 0 #ff2e43, 0 18px 40px rgba(0,0,0,0.6);
    padding: ${isVertical ? '26px 34px' : '20px 32px'};
    font-size: ${isVertical ? '42px' : '34px'}; font-weight: 800; line-height: 1.32; text-align: center;
  }
  .progress-wrap {
    position: absolute; left: 52px; right: 52px; bottom: 48px; z-index: 3;
    height: 14px; background: rgba(255,255,255,0.22); border: 2px solid #000;
  }
  .progress-bar { height: 100%; width: ${progressPct}%; background: linear-gradient(90deg, #ff2e43, #ffd60a); }
</style>
</head>
<body>
  <div class="top-scrim"></div>
  <div class="bottom-scrim"></div>
  <div class="comic-frame"></div>
  <div class="hud">
    <div class="top-row">
      <div class="manga-tag">${escapeHtml(String(category || 'MANGA').toUpperCase())} VERSE</div>
      <div class="chap-box">PANEL ${padNum(index + 1)}/${padNum(total)}</div>
    </div>
    <div class="story-zone">
      <div class="action-title">${escapeHtml(headline)}</div>
      <div class="speech-box">${escapeHtml(displayCaption)}</div>
    </div>
  </div>
  <div class="progress-wrap"><div class="progress-bar"></div></div>
</body>
</html>`;
  }

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${width}px; height: ${height}px; overflow: hidden;
    background: transparent !important;
    font-family: 'Nirmala UI', 'Segoe UI', Arial, sans-serif; color: #fff; position: relative;
  }
  .bg-vignette {
    position: absolute; inset: 0;
    background: linear-gradient(180deg, rgba(6,8,14,0.82) 0%, rgba(6,8,14,0.18) 32%, rgba(6,8,14,0.45) 62%, rgba(6,8,14,0.94) 100%);
  }
  .frame {
    position: relative; z-index: 2; width: 100%; height: 100%;
    padding: ${isVertical ? '58px 54px 235px' : '42px 72px 175px'};
    display: flex; flex-direction: column; justify-content: space-between;
  }
  .top-row { display: flex; justify-content: space-between; align-items: center; }
  .badge {
    display: inline-flex; align-items: center; gap: 12px;
    padding: 13px 26px; border-radius: 999px;
    background: rgba(12, 14, 22, 0.78); border: 2px solid #ff2e43;
    font-size: ${isVertical ? '25px' : '22px'}; font-weight: 800; letter-spacing: 2px;
    color: #ffd60a; box-shadow: 0 0 24px rgba(255,46,67,0.45);
  }
  .dot { width: 14px; height: 14px; border-radius: 50%; background: #ff2e43; box-shadow: 0 0 12px #ff2e43; }
  .step-pill {
    font-family: Consolas, monospace; font-size: 25px; font-weight: 700;
    padding: 10px 22px; border-radius: 999px; background: rgba(12,14,22,0.78); border: 1px solid rgba(255,255,255,0.22); color: #f8fafc;
  }
  .center-stage {
    display: flex; flex-direction: column; align-items: center; text-align: center; gap: ${isVertical ? '26px' : '18px'};
  }
  .headline {
    font-size: ${isVertical ? '78px' : '64px'}; font-weight: 900; line-height: 1.12;
    color: #ffd60a; text-shadow: 0 6px 0 #1b050a, 0 14px 36px rgba(0,0,0,0.9);
  }
  .caption-card {
    width: 100%; max-width: ${isVertical ? '940px' : '1320px'};
    padding: ${isVertical ? '30px 38px' : '24px 38px'}; border-radius: 28px;
    background: rgba(10, 13, 22, 0.86); border: 2px solid rgba(255, 46, 67, 0.65);
    box-shadow: 0 22px 54px rgba(0,0,0,0.65);
    font-size: ${isVertical ? '44px' : '36px'}; font-weight: 700; line-height: 1.35; color: #f8fafc;
  }
  .progress-wrap {
    position: absolute; left: 54px; right: 54px; bottom: 48px; z-index: 3;
    height: 14px; border-radius: 999px; background: rgba(255,255,255,0.20); overflow: hidden;
  }
  .progress-bar {
    height: 100%; width: ${progressPct}%;
    background: linear-gradient(90deg, #ff2e43, #ffd60a); border-radius: 999px;
  }
</style>
</head>
<body>
  <div class="bg-vignette"></div>
  <div class="frame">
    <div class="top-row">
      <div class="badge"><span class="dot"></span> ${escapeHtml(category && category !== 'all' ? `${String(category).toUpperCase()} UPDATE` : 'TRENDING NOW')}</div>
      <div class="step-pill">${padNum(index + 1)} / ${padNum(total)}</div>
    </div>
    <div class="center-stage">
      <div class="headline">${escapeHtml(headline)}</div>
      <div class="caption-card">${escapeHtml(displayCaption)}</div>
    </div>
  </div>
  <div class="progress-wrap"><div class="progress-bar"></div></div>
</body>
</html>`;
}

function buildMangaSlideHtml({ width, height, category, headline, caption, narration, bgDataUrl, index, total }) {
  const isVertical = height > width;
  const displayCaption = caption || narration || '';
  const progressPct = Math.round(((index + 1) / Math.max(1, total)) * 100);
  const focusPos = pickFocusPosition(index);
  const artCss = bgDataUrl
    ? `background-image: url('${bgDataUrl}'); background-size: cover; background-position: ${focusPos};`
    : `background: radial-gradient(circle at 50% 32%, #6d0e28 0%, #1d0916 48%, #07080d 100%);`;
  const padNum = (n) => String(n).padStart(2, '0');

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: ${width}px; height: ${height}px; overflow: hidden;
    font-family: 'Nirmala UI', 'Segoe UI', Arial, sans-serif;
    color: #fff; background: #07080d; position: relative;
  }
  .full-art { position: absolute; inset: 0; ${artCss} filter: saturate(1.18) contrast(1.08); }
  .scrim {
    position: absolute; inset: 0;
    background: linear-gradient(180deg, rgba(6,8,14,0.82) 0%, transparent 24%, transparent 52%, rgba(6,8,14,0.92) 86%, rgba(6,8,14,0.97) 100%);
  }
  .comic-frame { position: absolute; inset: 20px; border: 4px solid rgba(255,255,255,0.86); pointer-events: none; }
  .panel-wrap {
    position: relative; z-index: 2; width: 100%; height: 100%;
    padding: ${isVertical ? '52px 52px 230px' : '38px 64px 168px'};
    display: flex; flex-direction: column; justify-content: space-between;
  }
  .top-row { width: 100%; display: flex; justify-content: space-between; align-items: center; }
  .manga-tag {
    background: #ff2e43; color: #fff; font-weight: 900; font-size: ${isVertical ? '26px' : '22px'}; letter-spacing: 2px;
    padding: 12px 26px; border: 4px solid #fff; box-shadow: 6px 6px 0 #000; transform: skewX(-6deg);
  }
  .chap-box {
    background: #ffd60a; color: #0b0d14; font-family: Consolas, monospace; font-weight: 900;
    font-size: ${isVertical ? '25px' : '22px'}; padding: 10px 22px; border: 4px solid #000; box-shadow: 5px 5px 0 #ff2e43;
  }
  .story-zone { display: flex; flex-direction: column; align-items: center; gap: 24px; width: 100%; }
  .action-title {
    font-size: ${isVertical ? '74px' : '58px'}; font-weight: 900; color: #ffd60a;
    text-align: center; transform: rotate(-1.2deg);
    text-shadow: 5px 5px 0 #000, -2px -2px 0 #000, 0 6px 28px rgba(0,0,0,0.9);
  }
  .speech-box {
    width: 100%; max-width: ${isVertical ? '940px' : '1360px'};
    background: rgba(255, 255, 255, 0.96); color: #0a0c12;
    border: 5px solid #0a0c12; box-shadow: 10px 10px 0 #ff2e43;
    padding: ${isVertical ? '26px 34px' : '20px 32px'};
    font-size: ${isVertical ? '42px' : '34px'}; font-weight: 800; line-height: 1.32; text-align: center;
  }
  .progress-wrap {
    position: absolute; left: 52px; right: 52px; bottom: 48px; z-index: 3;
    height: 14px; background: rgba(255,255,255,0.22); border: 2px solid #000;
  }
  .progress-bar { height: 100%; width: ${progressPct}%; background: linear-gradient(90deg, #ff2e43, #ffd60a); }
</style>
</head>
<body>
  <div class="full-art"></div>
  <div class="scrim"></div>
  <div class="comic-frame"></div>
  <div class="panel-wrap">
    <div class="top-row">
      <div class="manga-tag">${escapeHtml(String(category || 'MANGA').toUpperCase())} VERSE</div>
      <div class="chap-box">PANEL ${padNum(index + 1)}/${padNum(total)}</div>
    </div>
    <div class="story-zone">
      <div class="action-title">${escapeHtml(headline)}</div>
      <div class="speech-box">${escapeHtml(displayCaption)}</div>
    </div>
  </div>
  <div class="progress-wrap"><div class="progress-bar"></div></div>
</body>
</html>`;
}

function buildSlideHtml({ width, height, category, headline, caption, narration, bgDataUrl, visualStyle = 'cyber', index, total }) {
  if (visualStyle === 'manga' || category === 'manga' || category === 'anime') {
    return buildMangaSlideHtml({ width, height, category, headline, caption, narration, bgDataUrl, index, total });
  }
  const isVertical = height > width;
  const displayCaption = caption || narration || '';
  const progressPct = Math.round(((index + 1) / Math.max(1, total)) * 100);
  const bgCss = bgDataUrl
    ? `background-image: url('${bgDataUrl}'); background-size: cover; background-position: center;`
    : `background: radial-gradient(circle at 30% 20%, #3a0918, #07080d 70%);`;

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: ${width}px; height: ${height}px; overflow: hidden;
    font-family: 'Nirmala UI', 'Segoe UI', Arial, sans-serif;
    color: #fff; background: #07080d; position: relative;
  }
  .bg-photo {
    position: absolute; inset: -24px; ${bgCss}
    filter: blur(10px) brightness(0.42) saturate(1.25);
  }
  .bg-vignette {
    position: absolute; inset: 0;
    background: radial-gradient(circle at 50% 30%, rgba(255,46,67,0.22), rgba(7,8,13,0.92) 72%),
                linear-gradient(180deg, rgba(5,6,10,0.65) 0%, rgba(5,6,10,0.3) 45%, rgba(5,6,10,0.94) 100%);
  }
  .grid-overlay {
    position: absolute; inset: 0; opacity: 0.16;
    background-image: linear-gradient(rgba(255,255,255,0.12) 1px, transparent 1px),
                      linear-gradient(90deg, rgba(255,255,255,0.12) 1px, transparent 1px);
    background-size: 64px 64px;
  }
  .frame {
    position: relative; z-index: 2; width: 100%; height: 100%;
    padding: ${isVertical ? '88px 64px 250px' : '56px 90px 190px'};
    display: flex; flex-direction: column; justify-content: space-between;
  }
  .top-row { display: flex; justify-content: space-between; align-items: center; }
  .badge {
    display: inline-flex; align-items: center; gap: 12px;
    padding: 14px 28px; border-radius: 999px;
    background: rgba(255, 46, 67, 0.22); border: 2px solid #ff2e43;
    font-size: ${isVertical ? '26px' : '22px'}; font-weight: 800; letter-spacing: 2px;
    color: #ffd60a; box-shadow: 0 0 28px rgba(255,46,67,0.45);
  }
  .dot { width: 14px; height: 14px; border-radius: 50%; background: #ff2e43; box-shadow: 0 0 12px #ff2e43; }
  .step-pill {
    font-family: Consolas, monospace; font-size: 26px; font-weight: 700;
    padding: 10px 22px; border-radius: 999px; background: rgba(255,255,255,0.1); color: #e2e8f0;
  }
  .center-stage {
    display: flex; flex-direction: column; align-items: center; text-align: center; gap: ${isVertical ? '38px' : '24px'};
  }
  .headline {
    font-size: ${isVertical ? '88px' : '74px'}; font-weight: 900; line-height: 1.12;
    color: #ffd60a;
    text-shadow: 0 6px 0 #1b050a, 0 14px 38px rgba(0,0,0,0.85);
    letter-spacing: 1px;
  }
  .caption-card {
    width: 100%; max-width: ${isVertical ? '920px' : '1320px'};
    padding: ${isVertical ? '42px 44px' : '28px 42px'};
    border-radius: 32px;
    background: rgba(11, 14, 22, 0.78);
    border: 2px solid rgba(255, 46, 67, 0.55);
    box-shadow: 0 24px 60px rgba(0,0,0,0.65), inset 0 0 28px rgba(255,46,67,0.12);
    font-size: ${isVertical ? '48px' : '40px'}; font-weight: 700; line-height: 1.38; color: #f8fafc;
  }
  .progress-wrap {
    position: absolute; left: 64px; right: 64px; bottom: 56px; z-index: 3;
    height: 14px; border-radius: 999px; background: rgba(255,255,255,0.14); overflow: hidden;
  }
  .progress-bar {
    height: 100%; width: ${progressPct}%;
    background: linear-gradient(90deg, #ff2e43, #ffd60a); border-radius: 999px;
  }
</style>
</head>
<body>
  <div class="bg-photo"></div>
  <div class="bg-vignette"></div>
  <div class="grid-overlay"></div>
  <div class="frame">
    <div class="top-row">
      <div class="badge"><span class="dot"></span> ${escapeHtml(category && category !== 'all' ? `${String(category).toUpperCase()} UPDATE` : 'TRENDING NOW')}</div>
      <div class="step-pill">0${index + 1} / 0${total}</div>
    </div>
    <div class="center-stage">
      <div class="headline">${escapeHtml(headline)}</div>
      <div class="caption-card">${escapeHtml(displayCaption)}</div>
    </div>
    <div></div>
  </div>
  <div class="progress-wrap"><div class="progress-bar"></div></div>
</body>
</html>`;
}

function buildThumbnailHtml({ thumbnailText, title, category, bgDataUrl }) {
  const bgCss = bgDataUrl
    ? `background-image: url('${bgDataUrl}'); background-size: cover; background-position: center;`
    : `background: linear-gradient(135deg, #090a10, #340814);`;
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1280px; height: 720px; overflow: hidden;
    font-family: 'Nirmala UI', 'Segoe UI', Arial, sans-serif;
    background: #07080d; color: #fff; position: relative;
  }
  .bg { position: absolute; inset: 0; ${bgCss} filter: brightness(0.48) contrast(1.15); }
  .grad {
    position: absolute; inset: 0;
    background: linear-gradient(90deg, rgba(7,8,13,0.95) 0%, rgba(7,8,13,0.75) 55%, rgba(255,46,67,0.25) 100%);
  }
  .wrap {
    position: relative; z-index: 2; padding: 64px 72px; height: 100%;
    display: flex; flex-direction: column; justify-content: center; gap: 26px;
  }
  .pill {
    align-self: flex-start; padding: 12px 26px; border-radius: 999px;
    background: #ff2e43; font-size: 28px; font-weight: 900; letter-spacing: 2px;
  }
  .big {
    font-size: 104px; font-weight: 900; line-height: 1.08; color: #ffd60a;
    text-shadow: 0 8px 0 #1b050a, 0 18px 40px rgba(0,0,0,0.9); max-width: 960px;
  }
  .sub { font-size: 34px; font-weight: 700; color: #e2e8f0; max-width: 860px; }
</style>
</head>
<body>
  <div class="bg"></div>
  <div class="grad"></div>
  <div class="wrap">
    <div class="pill">${escapeHtml(String(category || 'TRENDING').toUpperCase())}</div>
    <div class="big">${escapeHtml(thumbnailText || title)}</div>
    <div class="sub">${escapeHtml(title)}</div>
  </div>
</body>
</html>`;
}

function buildFallbackSvg({ width, height, category, headline, narration, index, total }) {
  const isVertical = height > width;
  const headLines = wrapLines(headline.toUpperCase(), isVertical ? 16 : 26).slice(0, 3);
  const bodyLines = wrapLines(narration, isVertical ? 28 : 46).slice(0, 5);
  const headY = isVertical ? 560 : 290;
  const bodyY = headY + headLines.length * (isVertical ? 82 : 70) + 70;
  const progressWidth = Math.round(((index + 1) / Math.max(1, total)) * (width - 160));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#0a0c14" />
  <rect x="48" y="48" width="${width - 96}" height="${height - 96}" rx="32" fill="none" stroke="#ff2e43" stroke-width="4" />
  <text x="${width / 2}" y="${headY}" text-anchor="middle" font-family="Segoe UI, Arial" font-size="${isVertical ? 68 : 58}" font-weight="800" fill="#ffd60a">
    ${headLines.map((ln, i) => `<tspan x="${width / 2}" dy="${i === 0 ? 0 : 80}">${escapeHtml(ln)}</tspan>`).join('')}
  </text>
  <text x="${width / 2}" y="${bodyY}" text-anchor="middle" font-family="Segoe UI, Arial" font-size="${isVertical ? 42 : 36}" fill="#eef1f7">
    ${bodyLines.map((ln, i) => `<tspan x="${width / 2}" dy="${i === 0 ? 0 : 54}">${escapeHtml(ln)}</tspan>`).join('')}
  </text>
  <rect x="80" y="${height - 100}" width="${progressWidth}" height="14" rx="7" fill="#ff2e43" />
</svg>`;
}

/**
 * High-retention local video, thumbnail, and voiceover renderer
 * (ElevenLabs -> Microsoft Edge Neural Hindi/English TTS -> Windows SAPI fallback).
 */
export function createVideoRendererService({
  elevenLabsService,
  execFileImpl = execFileAsync,
  fetchImpl = fetch,
  ffmpegPathOverride = '',
  browserPathOverride = undefined,
} = {}) {
  function resolveFfmpegPath() {
    if (ffmpegPathOverride && fs.existsSync(ffmpegPathOverride)) return ffmpegPathOverride;
    if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
    if (ffmpegInstallerExe && fs.existsSync(ffmpegInstallerExe) && fs.statSync(ffmpegInstallerExe).size > 0) {
      return ffmpegInstallerExe;
    }
    if (ffmpegStaticPath && fs.existsSync(ffmpegStaticPath) && fs.statSync(ffmpegStaticPath).size > 0) {
      return ffmpegStaticPath;
    }
    return 'ffmpeg';
  }

  async function synthesizeVoice({ text, outDir, language = 'hi', voiceGender = 'male' }) {
    fs.mkdirSync(outDir, { recursive: true });
    const cleanText = String(text || '').trim();
    if (!cleanText) throw new Error('Narration text is empty.');

    if (elevenLabsService?.isConfigured()) {
      try {
        const modelId = language === 'hi' || language === 'hinglish' ? 'eleven_multilingual_v2' : undefined;
        const { audioBuffer } = await elevenLabsService.synthesizeSpeech({ text: cleanText, modelId });
        fs.mkdirSync(outDir, { recursive: true });
        const audioPath = path.join(outDir, 'voice.mp3');
        fs.writeFileSync(audioPath, audioBuffer);
        console.log('[VideoRenderer] Synthesized voice via elevenlabs');
        return { audioPath, voiceProvider: 'elevenlabs' };
      } catch (err) {
        console.warn('[VideoRenderer] ElevenLabs unavailable, trying Edge Neural TTS:', err.message);
      }
    }

    // Free Microsoft Edge Neural TTS (natural Hindi & English voices)
    const voiceName = pickEdgeVoice(language, voiceGender);
    const tts = new MsEdgeTTS();
    try {
      await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
      const { audioStream } = tts.toStream(cleanText, { rate: '+6%' });
      const chunks = [];
      for await (const chunk of audioStream) chunks.push(chunk);
      const buf = Buffer.concat(chunks);
      if (buf.length > 500) {
        fs.mkdirSync(outDir, { recursive: true });
        const audioPath = path.join(outDir, 'voice.mp3');
        fs.writeFileSync(audioPath, buf);
        console.log(`[VideoRenderer] Synthesized voice via edge-neural (${voiceName})`);
        return { audioPath, voiceProvider: `edge-neural (${voiceName})` };
      }
    } catch (err) {
      console.warn('[VideoRenderer] Edge Neural TTS failed, falling back to Windows SAPI:', err.message);
    } finally {
      try {
        tts.close();
      } catch {
        // Ignore close errors
      }
    }

    if (process.platform === 'win32') {
      fs.mkdirSync(outDir, { recursive: true });
      const audioPath = path.join(outDir, 'voice.wav');
      const psScriptPath = path.join(outDir, 'tts.ps1');
      const textFilePath = path.join(outDir, 'narration.txt');
      fs.writeFileSync(textFilePath, cleanText, 'utf8');
      const psScript = [
        'Add-Type -AssemblyName System.Speech',
        '$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer',
        `$synth.SetOutputToWaveFile('${audioPath.replaceAll("'", "''")}')`,
        `$txt = Get-Content -Path '${textFilePath.replaceAll("'", "''")}' -Raw -Encoding UTF8`,
        '$synth.Speak($txt)',
        '$synth.Dispose()',
      ].join('\n');
      fs.writeFileSync(psScriptPath, psScript, 'utf8');
      await execFileImpl('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psScriptPath]);
      return { audioPath, voiceProvider: 'windows-tts' };
    }

    throw new Error('No TTS provider succeeded.');
  }

  async function fetchBackgroundDataUrls(urls = []) {
    const out = [];
    for (const rawUrl of urls.slice(0, 8)) {
      if (!rawUrl) continue;
      const clean = String(rawUrl).trim();
      if (clean.startsWith('data:image/')) {
        out.push(clean);
        continue;
      }
      try {
        const res = await safeFetch(fetchImpl, clean, {}, { timeoutMs: 12_000 });
        if (!res.ok) continue;
        const buf = Buffer.from(await res.arrayBuffer());
        const mime = res.headers?.get?.('content-type') || 'image/jpeg';
        if (!mime.toLowerCase().startsWith('image/')) continue;
        out.push(`data:${mime};base64,${buf.toString('base64')}`);
      } catch (err) {
        console.warn('[VideoRenderer] Skipped unsafe/unreachable background URL:', err.message);
      }
    }
    return out;
  }

  async function renderHtmlToPng({ browserPath, html, pngPath, width, height, userDataDir, transparent = false }) {
    const htmlPath = `${pngPath}.html`;
    fs.writeFileSync(htmlPath, html, 'utf8');
    const fileUrl = pathToFileURL(htmlPath).href;
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--hide-scrollbars',
      `--user-data-dir=${userDataDir}`,
      '--force-device-scale-factor=1',
      `--window-size=${width},${height}`,
      `--screenshot=${pngPath}`,
    ];
    if (transparent) {
      args.splice(6, 0, '--default-background-color=00000000');
    }
    args.push(fileUrl);
    try {
      await execFileImpl(browserPath, args);
    } finally {
      fs.rmSync(htmlPath, { force: true });
    }
  }

  async function renderVisualAssets({
    title,
    thumbnailText,
    category,
    scenes,
    format = 'shorts',
    visualStyle = 'cyber',
    backgroundUrls = [],
    outDir,
  }) {
    fs.mkdirSync(outDir, { recursive: true });
    const isLandscape = format === 'landscape';
    const width = isLandscape ? 1920 : 1080;
    const height = isLandscape ? 1080 : 1920;

    const safeScenes = scenes?.length ? scenes : [{ headline: title, caption: title, narration: title }];
    const browserPath = browserPathOverride !== undefined ? browserPathOverride : findHeadlessBrowser();
    const bgImages = browserPath ? await fetchBackgroundDataUrls(backgroundUrls) : [];

    const slidePaths = [];
    const bgPaths = [];
    const hudPaths = [];
    const thumbnailPath = path.join(outDir, 'thumbnail.png');

    if (browserPath) {
      const userDataDir = path.join(outDir, '.browser-profile');
      fs.mkdirSync(userDataDir, { recursive: true });
      try {
        for (let i = 0; i < safeScenes.length; i++) {
          const scene = safeScenes[i];
          const slidePath = path.join(outDir, `slide-${i}.png`);
          const bgPath = path.join(outDir, `bg-${i}.png`);
          const hudPath = path.join(outDir, `hud-${i}.png`);
          const bgDataUrl = bgImages.length ? bgImages[i % bgImages.length] : '';

          const bgHtml = buildBgSlideHtml({
            width,
            height,
            category,
            bgDataUrl,
            visualStyle,
            index: i,
          });
          await renderHtmlToPng({ browserPath, html: bgHtml, pngPath: bgPath, width, height, userDataDir });
          bgPaths.push(bgPath);

          const hudHtml = buildHudHtml({
            width,
            height,
            category,
            headline: scene.headline || title,
            caption: scene.caption || scene.narration,
            narration: scene.narration || '',
            visualStyle,
            index: i,
            total: safeScenes.length,
          });
          await renderHtmlToPng({
            browserPath,
            html: hudHtml,
            pngPath: hudPath,
            width,
            height,
            userDataDir,
            transparent: true,
          });
          hudPaths.push(hudPath);

          const slideHtml = buildSlideHtml({
            width,
            height,
            category,
            headline: scene.headline || title,
            caption: scene.caption || scene.narration,
            narration: scene.narration || '',
            bgDataUrl,
            visualStyle,
            index: i,
            total: safeScenes.length,
          });
          await renderHtmlToPng({ browserPath, html: slideHtml, pngPath: slidePath, width, height, userDataDir });
          slidePaths.push(slidePath);
        }

        const thumbHtml = buildThumbnailHtml({
          thumbnailText,
          title,
          category,
          bgDataUrl: bgImages[0] || '',
        });
        await renderHtmlToPng({
          browserPath,
          html: thumbHtml,
          pngPath: thumbnailPath,
          width: 1280,
          height: 720,
          userDataDir,
        });
        return { slidePaths, bgPaths, hudPaths, thumbnailPath };
      } finally {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      }
    }

    // Fallback SVG -> PNG renderer
    for (let i = 0; i < safeScenes.length; i++) {
      const scene = safeScenes[i];
      const svg = buildFallbackSvg({
        width,
        height,
        category,
        headline: scene.headline || title,
        narration: scene.caption || scene.narration || '',
        index: i,
        total: safeScenes.length,
      });
      const slidePath = path.join(outDir, `slide-${i}.png`);
      fs.writeFileSync(slidePath, new Resvg(svg).render().asPng());
      slidePaths.push(slidePath);
    }

    const thumbSvg = buildFallbackSvg({
      width: 1280,
      height: 720,
      category,
      headline: thumbnailText || title,
      narration: title,
      index: 0,
      total: 1,
    });
    fs.writeFileSync(thumbnailPath, new Resvg(thumbSvg).render().asPng());
    return { slidePaths, bgPaths: [], hudPaths: [], thumbnailPath };
  }

  async function getAudioDurationSec(audioPath) {
    if (audioPath.endsWith('.wav') && fs.existsSync(audioPath)) {
      const buf = fs.readFileSync(audioPath);
      if (buf.length > 44 && buf.toString('ascii', 0, 4) === 'RIFF') {
        const byteRate = buf.readUInt32LE(28);
        const dataSize = buf.readUInt32LE(40);
        if (byteRate > 0) return Math.max(4, dataSize / byteRate);
      }
    }

    const ffmpeg = resolveFfmpegPath();
    try {
      await execFileImpl(ffmpeg, ['-i', audioPath]);
    } catch (err) {
      const stderr = String(err?.stderr || '');
      const m = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (m) {
        return Math.max(4, Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]));
      }
    }
    return 15;
  }

  function computeSceneFrameCounts({ totalSec, fps, count, scenes = [] }) {
    const safeCount = Math.max(1, count);
    const totalFrames = Math.max(safeCount * 15, Math.round(totalSec * fps));
    const minFrames = Math.min(Math.round(1.2 * fps), Math.max(10, Math.floor(totalFrames / safeCount)));
    const weights = Array.from({ length: safeCount }, (_, i) => {
      const text = scenes?.[i]?.narration || scenes?.[i]?.caption || '';
      return Math.max(18, text.trim().length || 40);
    });
    const sumWeights = weights.reduce((a, b) => a + b, 0);
    const remaining = Math.max(0, totalFrames - minFrames * safeCount);
    const counts = weights.map((w) => minFrames + Math.round((w / sumWeights) * remaining));
    const diff = totalFrames - counts.reduce((a, b) => a + b, 0);
    counts[counts.length - 1] = Math.max(minFrames, counts[counts.length - 1] + diff);
    return counts;
  }

  function buildKenBurnsParams(index = 0) {
    const mode = index % 4;
    if (mode === 0) {
      return {
        z: `min(zoom+0.0012,1.14)`,
        x: `iw/2-(iw/zoom/2)`,
        y: `ih/2-(ih/zoom/2)`,
      };
    }
    if (mode === 1) {
      return {
        z: `if(lte(zoom,1.0),1.14,max(1.0,zoom-0.0012))`,
        x: `iw/2-(iw/zoom/2)`,
        y: `ih*0.32-(ih/zoom*0.32)`,
      };
    }
    if (mode === 2) {
      return {
        z: `min(zoom+0.0012,1.14)`,
        x: `iw*0.58-(iw/zoom*0.58)`,
        y: `ih*0.38-(ih/zoom*0.38)`,
      };
    }
    return {
      z: `if(lte(zoom,1.0),1.14,max(1.0,zoom-0.0012))`,
      x: `iw*0.42-(iw/zoom*0.42)`,
      y: `ih/2-(ih/zoom/2)`,
    };
  }

  async function renderMp4({
    slidePaths = [],
    bgPaths = [],
    hudPaths = [],
    scenes = [],
    audioPath,
    outputMp4Path,
    durationSec = 0,
    format = 'shorts',
  }) {
    const outDir = path.dirname(outputMp4Path);
    fs.mkdirSync(outDir, { recursive: true });
    const totalSec = durationSec > 0 ? durationSec : await getAudioDurationSec(audioPath);
    const fps = 30;
    const isLandscape = format === 'landscape';
    const width = isLandscape ? 1920 : 1080;
    const height = isLandscape ? 1080 : 1920;

    const useDualLayer =
      bgPaths.length > 0 &&
      hudPaths.length === bgPaths.length &&
      bgPaths.every((p) => fs.existsSync(p)) &&
      hudPaths.every((p) => fs.existsSync(p));

    const panelCount = useDualLayer ? bgPaths.length : slidePaths.length;
    if (panelCount === 0) throw new Error('No slides available to render video.');
    const frameCounts = computeSceneFrameCounts({ totalSec, fps, count: panelCount, scenes });

    const args = ['-y'];
    const filterParts = [];
    const concatInputs = [];
    let audioIdx = 0;

    if (useDualLayer) {
      for (const bp of bgPaths) args.push('-i', bp);
      for (const hp of hudPaths) args.push('-i', hp);
      audioIdx = bgPaths.length + hudPaths.length;
      args.push('-i', audioPath);

      for (let i = 0; i < panelCount; i++) {
        const hudIdx = panelCount + i;
        const frames = frameCounts[i];
        const kb = buildKenBurnsParams(i);
        // Single-frame input (no -loop 1 -t) ensures zoompan generates exact `frames` count per panel.
        filterParts.push(
          `[${i}:v]scale=${width}:${height},zoompan=z='${kb.z}':x='${kb.x}':y='${kb.y}':d=${frames}:s=${width}x${height}:fps=${fps},format=rgba[bg${i}]`,
        );
        filterParts.push(
          `[bg${i}][${hudIdx}:v]overlay=0:0:eof_action=repeat,format=yuv420p,setsar=1[v${i}]`,
        );
        concatInputs.push(`[v${i}]`);
      }
    } else {
      for (const sp of slidePaths) args.push('-i', sp);
      audioIdx = slidePaths.length;
      args.push('-i', audioPath);

      for (let i = 0; i < panelCount; i++) {
        const frames = frameCounts[i];
        filterParts.push(
          `[${i}:v]scale=${width}:${height},zoompan=z='min(zoom+0.0005,1.03)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=${fps},format=yuv420p,setsar=1[v${i}]`,
        );
        concatInputs.push(`[v${i}]`);
      }
    }

    filterParts.push(`${concatInputs.join('')}concat=n=${panelCount}:v=1:a=0[basev]`);
    const waveY = isLandscape ? height - 155 : height - 205;
    filterParts.push(
      `[${audioIdx}:a]showwaves=s=${width}x120:mode=cline:colors=0xff2e43|0xffd60a:rate=${fps},format=rgba[waves]`,
    );
    filterParts.push(`[basev][waves]overlay=0:${waveY}:shortest=1[vout]`);
    filterParts.push(`[${audioIdx}:a]volume=1.35[aout]`);

    args.push(
      '-filter_complex',
      filterParts.join(';'),
      '-map',
      '[vout]',
      '-map',
      '[aout]',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '21',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-shortest',
      '-movflags',
      '+faststart',
      outputMp4Path,
    );

    const ffmpeg = resolveFfmpegPath();
    await execFileImpl(ffmpeg, args);

    return { outputMp4Path, durationSec: Number(totalSec.toFixed(2)) };
  }

  return {
    resolveFfmpegPath,
    synthesizeVoice,
    renderVisualAssets,
    getAudioDurationSec,
    renderMp4,
  };
}
