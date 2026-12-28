import { expect, test } from "bun:test";
import fs from "fs";

test("Question cards contain .q-meta-tags and .q-meta-actions containers for clean mobile layout", () => {
  const html = fs.readFileSync("index.html", "utf8");

  // Must have dedicated wrapper containers so tags and action buttons don't wrap with awkward indents
  expect(html).toContain('class="q-meta-tags"');
  expect(html).toContain('class="q-meta-actions"');

  // .q-toggle-btn must NOT have margin-left: auto which pushes line 2 to the right on mobile
  expect(html).not.toMatch(/\.q-toggle-btn\s*\{[^}]*margin-left:\s*auto/);
});

test("Smart sticky bars do NOT hide on fast scroll (no bar-hidden disappearing bug)", () => {
  const html = fs.readFileSync("index.html", "utf8");

  // handleSmartScroll and bar-hidden that caused search bar to disappear on fast scroll must be removed
  expect(html).not.toContain("handleSmartScroll");
  expect(html).not.toMatch(/\.smart-sticky-bar\.bar-hidden/);

  // All 3 sticky bars exist and stay sticky
  expect(html).toContain('id="quiz-sticky-bar"');
  expect(html).toContain('id="matrix-sticky-bar"');
  expect(html).toContain('id="ste-sticky-bar"');
});

test("CSS includes mobile responsive rules for .q-meta-actions and .playlist-toolbar", () => {
  const html = fs.readFileSync("index.html", "utf8");

  expect(html).toContain(".q-meta-actions");
  expect(html).toContain(".playlist-toolbar");
});

test("Subtabs switcher (.view-subtabs-group) has sleek mobile layout without awkward multiline breaks", () => {
  const html = fs.readFileSync("index.html", "utf8");

  // Must have short text for mobile and full text for desktop
  expect(html).toContain('subtab-text-short');
  expect(html).toContain('subtab-text-full');

  // Must have mobile styles that hide the reading-time-pill inside view-subtab-btn on mobile
  expect(html).toContain('.view-subtab-btn .reading-time-pill');
  expect(html).toContain('fc-mastered-count-subtab-short');
});

test("Header logo/brand links back to topics home page and theory audio aligns controls to both sides on mobile", () => {
  const html = fs.readFileSync("index.html", "utf8");

  // Header brand has link/click action to topics home
  expect(html).toContain('goToHome');
  expect(html).toMatch(/\.brand\s*\{[^}]*cursor:\s*pointer/);

  // Theory audio toolbar aligns play button and time display to both sides on mobile
  expect(html).toMatch(/\.theory-audio-left\s*\{[^}]*justify-content:\s*space-between/);

  // 10s seek buttons are grouped together in .theory-seek-btns to avoid space-between separation
  expect(html).toContain('class="theory-seek-btns"');
  expect(html).toMatch(/\.theory-seek-btns\s*\{[^}]*gap:\s*0\.35rem/);
});

test("Exam timer does NOT auto-start on load, and header stats pill has responsive mobile layout", () => {
  const html = fs.readFileSync("index.html", "utf8");

  // Timer must initialize paused so it does not auto-decrement on page load
  expect(html).toContain('let isTimerPaused = true;');
  expect(html).toContain('let isTimerStarted = false;');

  // Header stats pill must have short labels for compact mobile display
  expect(html).toContain('stat-label-short');
  expect(html).toContain('stat-label-full');

  // Stats pill must be hidden by default and only shown on quiz tab via .is-active (not overriding display:none with !important)
  expect(html).toContain('.stats-pill.is-active');
  expect(html).toContain("statsPill.classList.toggle('is-active', tabId === 'quiz')");
});

test("Quiz playlist toolbar removes 57 câu có sẵn badge and tightens headphone icon spacing", () => {
  const html = fs.readFileSync("index.html", "utf8");

  // Removed redundant 57 câu có sẵn badge from quiz playlist toolbar
  expect(html).not.toContain('id="playlist-active-badge"');
  expect(html).not.toContain('57 câu có sẵn');

  // .playlist-info aligns headphone icon close to title
  expect(html).toMatch(/\.playlist-info\s*\{[^}]*gap:\s*0\.45rem/);
});

test("Topic domain navigation prevents focus conflict between domain cards", () => {
  const html = fs.readFileSync("index.html", "utf8");

  // .topic-domain-btn has outline: none on focus to avoid browser sticky outline
  expect(html).toMatch(/\.topic-domain-btn:focus\s*\{[^}]*outline:\s*none/);

  // switchTopicDomain blurs inactive buttons
  expect(html).toContain("btn.blur()");
});

test("Desktop header tabs are distributed evenly across .nav-tabs and exam timer widget has modern capsule styling", () => {
  const html = fs.readFileSync("index.html", "utf8");

  // Nav tabs distributed evenly across the bar on desktop with 100% width matching the content below
  expect(html).toContain('.nav-tabs');
  expect(html).toMatch(/\.nav-tabs\s*\{[^}]*width:\s*100%/);
  expect(html).toMatch(/\.tab-btn\s*\{[^}]*flex:\s*1\s*1\s*0/);
  expect(html).toMatch(/\.tab-btn\s*\{[^}]*justify-content:\s*center/);

  // Exam timer widget redesigned with elegant capsule layout
  expect(html).toContain('class="timer-icon-wrap"');
  expect(html).toContain('class="timer-divider"');
  expect(html).toContain('class="timer-action-btn primary"');
  expect(html).toContain('.exam-timer-widget.is-running');
});

test("Mobile bottom-nav-bar is strictly hidden on desktop, and Cram Sheet header is responsive", () => {
  const html = fs.readFileSync("index.html", "utf8");

  // .bottom-nav-bar must have display: none in desktop base styles
  expect(html).toMatch(/\.bottom-nav-bar\s*\{[^}]*display:\s*none/);

  // Cram sheet header uses responsive badge group and full-width title
  expect(html).toContain('class="cram-badge-group"');
  expect(html).toContain('class="cram-header-top"');
});

test("Quiz set selector is horizontally scrollable on mobile with un-squished dots and chips", () => {
  for (const filePath of ["index.html", "aif-c01-study-guide/index.html"]) {
    const html = fs.readFileSync(filePath, "utf8");

    // .mode-dot must never squish inside narrow flex containers
    expect(html).toMatch(/\.mode-dot\s*\{[^}]*flex-shrink:\s*0/);

    // Inline styles on .quiz-set-selector and its buttons must be moved to CSS so mobile overrides work cleanly
    expect(html).not.toMatch(/class="quiz-set-selector"\s+style=/);
    expect(html).not.toMatch(/id="qset-[^"]+"[^>]*style="font-size:/);

    // Base .quiz-set-selector rule exists and keeps buttons on one line
    expect(html).toMatch(/\.quiz-set-selector\s*\{[^}]*display:\s*flex/);
    expect(html).toMatch(/\.quiz-set-selector\s+\.mode-btn\s*\{[^}]*white-space:\s*nowrap/);

    // Mobile media query makes .quiz-set-selector a single-row horizontal scroll strip without flex: 1 squishing
    const mobileMediaMatch = html.match(/@media\s*\(max-width:\s*768px\)\s*\{([\s\S]*?)\n\s*\}\s*<\/style>/);
    expect(mobileMediaMatch).not.toBeNull();
    const mobileCss = mobileMediaMatch ? mobileMediaMatch[1] : "";

    expect(mobileCss).toMatch(/\.quiz-set-selector\s*\{[^}]*flex-wrap:\s*nowrap/);
    expect(mobileCss).toMatch(/\.quiz-set-selector\s*\{[^}]*overflow-x:\s*auto/);
    expect(mobileCss).toMatch(/\.quiz-set-selector\s+\.mode-btn\s*\{[^}]*flex:\s*0\s+0\s+auto/);
    expect(mobileCss).toMatch(/\.quiz-set-selector\s+\.mode-btn\s*\{[^}]*white-space:\s*nowrap/);
  }
});
