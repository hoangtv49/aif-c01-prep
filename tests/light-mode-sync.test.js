import { expect, test } from "bun:test";
import fs from "fs";

test("Light mode provides high-contrast text for selected option states", () => {
  const html = fs.readFileSync("index.html", "utf8");

  // Selected correct must have dark green text (not pale/white)
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.option-item\.selected-correct\s+\.opt-text\s*\{[^}]*color:\s*#065f46/);

  // Selected wrong must have dark red text (not pale/white)
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.option-item\.selected-wrong\s+\.opt-text\s*\{[^}]*color:\s*#991b1b/);
});

test("Light mode overrides .topic-domain-header and title", () => {
  const html = fs.readFileSync("index.html", "utf8");

  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.topic-domain-header\s*\{[^}]*background:\s*#ffffff/);
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.topic-domain-title\s*\{[^}]*color:\s*#0f172a/);
});

test("Light mode overrides .playlist-toolbar and .exam-timer-widget", () => {
  const html = fs.readFileSync("index.html", "utf8");

  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.playlist-toolbar\s*\{[^}]*background:\s*#ffffff/);
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.exam-timer-widget\s*\{[^}]*background:\s*#f8fafc/);
});

test("Light mode overrides .graph-svg-wrapper for concept knowledge graph", () => {
  const html = fs.readFileSync("index.html", "utf8");

  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.graph-svg-wrapper\s*\{[^}]*background:[^;]*#f8fafc/);
});

test("Light mode overrides .view-subtabs-group and .cram-header", () => {
  const html = fs.readFileSync("index.html", "utf8");

  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.view-subtabs-group\s*\{[^}]*background:\s*#f1f5f9/);
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.cram-header\s*\{[^}]*background:\s*#ffffff/);
});

test("Light mode overrides .graph-container, .topic-subtab-btn, speed buttons, mode switcher, and question palette", () => {
  const html = fs.readFileSync("index.html", "utf8");

  // .graph-container must be white in light mode
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.graph-container\s*\{[^}]*background:\s*#ffffff/);

  // .topic-subtab-btn must be styled for light mode
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.topic-subtab-btn\.active\s*\{[^}]*background:\s*#ffffff/);

  // Audio speed buttons & seek controls
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.theory-speed-chips\s*\{[^}]*background:\s*#f1f5f9/);
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.theory-ctrl-btn\s*\{[^}]*background:\s*#ffffff/);
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.q-speed-btn\s*\{[^}]*background:\s*#f1f5f9/);
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.q-ctrl-btn\s*\{[^}]*background:\s*#ffffff/);

  // Mode switcher group
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.mode-switch-group\s*\{[^}]*background:\s*#f1f5f9/);

  // Palette quick button and palette container
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.palette-quick-btn\s*\{[^}]*background:\s*#ffffff/);
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.palette-container\s*\{[^}]*background:\s*#ffffff/);
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.palette-filter-btn\s*\{[^}]*background:\s*#f1f5f9/);

  // Cram filter chips
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.cram-filter-chip\s*\{[^}]*background:\s*#f1f5f9/);
});

test("Light mode synchronizes 3D flashcards and audio toolbar states", () => {
  const html = fs.readFileSync("index.html", "utf8");

  // Flashcards toolbar and controls
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.fc-toolbar\s*\{[^}]*background:\s*#ffffff/);
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.fc-nav-btn\s*\{[^}]*background:\s*#ffffff/);
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.fc-master-btn\s*\{[^}]*background:\s*#ecfdf5/);
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.fc-back-title\s*\{[^}]*color:\s*#0f172a/);
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.fc-progress-track\s*\{[^}]*background:\s*#e2e8f0/);

  // Audio toolbar light active state
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.theory-audio-toolbar\.is-playing\s*\{[^}]*background:\s*#f0f9ff/);
});

test("Mobile responsive media query preserves Light mode styles for topic subtabs and view subtabs", () => {
  const html = fs.readFileSync("index.html", "utf8");

  // Mobile media query must contain light mode overrides for subtabs
  const mobileMediaMatch = html.match(/@media\s*\(max-width:\s*768px\)\s*\{([\s\S]*?)\n\s*\}\s*<\/style>/);
  expect(mobileMediaMatch).not.toBeNull();
  const mobileCss = mobileMediaMatch ? mobileMediaMatch[1] : "";

  expect(mobileCss).toMatch(/\[data-theme=["']light["']\]\s+\.topic-subtab-bar\s*\{[^}]*background:\s*rgba\(255,\s*255,\s*255/);
  expect(mobileCss).toMatch(/\[data-theme=["']light["']\]\s+\.topic-subtab-btn\s*\{[^}]*background:\s*#f8fafc/);
  expect(mobileCss).toMatch(/\[data-theme=["']light["']\]\s+\.topic-subtab-btn\.active\s*\{[^}]*background:\s*#ffffff/);
  expect(mobileCss).toMatch(/\[data-theme=["']light["']\]\s+\.view-subtabs-group\s*\{[^}]*background:\s*#f1f5f9/);
  expect(mobileCss).toMatch(/\[data-theme=["']light["']\]\s+\.view-subtab-btn\.active\s*\{[^}]*background:\s*#ffffff/);
  expect(mobileCss).toMatch(/\[data-theme=["']light["']\]\s+\.graph-inspector\s*\{[^}]*background:\s*rgba\(255,\s*255,\s*255/);
});

test("Section titles and table terms do not use hardcoded inline color: #fff", () => {
  const html = fs.readFileSync("index.html", "utf8");

  expect(html).not.toContain('<h2 style="font-size: 1.25rem; font-weight: 700; color: #fff;">Bản đồ Liên kết Khái niệm');
  expect(html).not.toContain('<h2 style="font-size: 1.25rem; font-weight: 700; color: #fff; margin-bottom: 0.35rem;">Bảng Quyết Định');
  expect(html).not.toContain('<h2 style="font-size: 1.25rem; font-weight: 700; color: #fff; margin-bottom: 0.35rem;">Bộ Từ Điển');
  expect(html).not.toMatch(/<strong style=["']color:\s*#fff;/);
});

test("Light mode synchronizes all scoreboard modal elements for high contrast", () => {
  for (const filePath of ["index.html", "aif-c01-study-guide/index.html"]) {
    const html = fs.readFileSync(filePath, "utf8");
    expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.scoreboard-title\s*\{\s*color:\s*#0f172a/);
    expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.score-val\s*\{\s*color:\s*#0f172a/);
    expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.score-desc\s*\{\s*color:\s*#475569/);
    expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.score-stat-box\s*\{[^}]*background:\s*#f8fafc/);
    expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.score-stat-box\s+\.num\.correct\s*\{\s*color:\s*#059669/);
    expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.score-stat-box\s+\.num\.elapsed\s*\{\s*color:\s*#0284c7/);
    expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.modal-btn\.secondary\s*\{[^}]*background:\s*#f1f5f9/);
    expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.score-badge\.fail\s*\{[^}]*color:\s*#991b1b/);
  }
});
