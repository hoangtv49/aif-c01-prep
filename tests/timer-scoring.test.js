import { expect, test } from "bun:test";

test("AWS Scaled Score calculation adheres to 100-1000 scale with 700 pass threshold", () => {
  function calcScore(correct, total) {
    if (total === 0) return 100;
    return 100 + Math.round((correct / total) * 900);
  }

  expect(calcScore(0, 57)).toBe(100);
  expect(calcScore(57, 57)).toBe(1000);

  // Passing threshold: 700+
  // 38/57 = 66.6% -> 100 + 600 = 700
  expect(calcScore(38, 57)).toBe(700);
  expect(calcScore(37, 57)).toBe(684);
  expect(calcScore(45, 57)).toBe(811);
});

test("Timer formatting HH:MM:SS", () => {
  function formatTimer(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const pad = (n) => String(n).padStart(2, "0");
    if (h > 0) {
      return `${pad(h)}:${pad(m)}:${pad(s)}`;
    }
    return `${pad(m)}:${pad(s)}`;
  }

  expect(formatTimer(5100)).toBe("01:25:00");
  expect(formatTimer(900)).toBe("15:00");
  expect(formatTimer(45)).toBe("00:45");
});

test("Domain breakdown computes correct domain percentages", () => {
  const questions = [
    { id: "d1-1", domainId: 1, correctAnswer: "A" },
    { id: "d1-2", domainId: 1, correctAnswer: "B" },
    { id: "d2-1", domainId: 2, correctAnswer: "C" },
    { id: "d2-2", domainId: 2, correctAnswer: "D" },
  ];
  const userAnswers = {
    "d1-1": ["A"], // correct
    "d1-2": ["C"], // wrong
    "d2-1": ["C"], // correct
    "d2-2": ["D"], // correct
  };

  const domainStats = {};
  [1, 2].forEach(dId => {
    domainStats[dId] = { total: 0, correct: 0 };
  });

  questions.forEach(q => {
    domainStats[q.domainId].total++;
    const sel = userAnswers[q.id] || [];
    if (sel.join("") === q.correctAnswer) {
      domainStats[q.domainId].correct++;
    }
  });

  expect(domainStats[1].correct).toBe(1);
  expect(domainStats[1].total).toBe(2);
  expect(Math.round((domainStats[1].correct / domainStats[1].total) * 100)).toBe(50);

  expect(domainStats[2].correct).toBe(2);
  expect(domainStats[2].total).toBe(2);
  expect(Math.round((domainStats[2].correct / domainStats[2].total) * 100)).toBe(100);
});

test("Timer widget mobile responsive styling prevents horizontal overflow", () => {
  const fs = require("fs");
  const html = fs.readFileSync("index.html", "utf8");

  // Timer label must have white-space: nowrap to avoid wrapping into 3 lines
  expect(html).toContain(".timer-label");
  expect(html).toContain("white-space: nowrap");

  // Mobile CSS hides or optimizes verbose timer reading pill to preserve button visibility
  expect(html).toContain(".exam-timer-widget .reading-time-pill");
});

test("isQuestionCorrect and isQuestionWrong accurately identify correct and wrong questions", () => {
  const fs = require("fs");
  const html = fs.readFileSync("index.html", "utf8");
  const fnMatch = html.match(/function getQuestionCorrectLetters[\s\S]*?function isQuestionWrong\(q\) \{[\s\S]*?\n    \}/)[0];
  const { isQuestionCorrect, isQuestionWrong } = new Function(fnMatch + `
    return { getQuestionCorrectLetters, isQuestionCorrect, isQuestionWrong };
  `)();

  const qSingle = { id: "d1-q1", correctAnswer: "B. Amazon Textract", isMultiple: false };
  const qMulti = { id: "d1-q4", correctAnswer: "A. Amazon Polly** và **B. Amazon Transcribe", isMultiple: true };

  // Correct single
  globalThis.userAnswers = { "d1-q1": ["B"] };
  expect(isQuestionCorrect(qSingle)).toBe(true);
  expect(isQuestionWrong(qSingle)).toBe(false);

  // Wrong single
  globalThis.userAnswers = { "d1-q1": ["A"] };
  expect(isQuestionCorrect(qSingle)).toBe(false);
  expect(isQuestionWrong(qSingle)).toBe(true);

  // Correct multi
  globalThis.userAnswers = { "d1-q4": ["A", "B"] };
  expect(isQuestionCorrect(qMulti)).toBe(true);
  expect(isQuestionWrong(qMulti)).toBe(false);

  // Wrong multi
  globalThis.userAnswers = { "d1-q4": ["A", "C"] };
  expect(isQuestionCorrect(qMulti)).toBe(false);
  expect(isQuestionWrong(qMulti)).toBe(true);

  // Unanswered
  globalThis.userAnswers = {};
  expect(isQuestionCorrect(qSingle)).toBe(false);
  expect(isQuestionWrong(qSingle)).toBe(false);
});

test("Scoreboard report calculates and displays elapsed exam time", () => {
  const fs = require("fs");
  for (const filePath of ["index.html", "aif-c01-study-guide/index.html"]) {
    const html = fs.readFileSync(filePath, "utf8");

    // Extract and test formatElapsedTime directly
    const fnMatch = html.match(/function formatElapsedTime\(sec\) \{[\s\S]*?\n    \}/);
    expect(fnMatch).not.toBeNull();
    const formatElapsedTime = new Function(fnMatch[0] + "\nreturn formatElapsedTime;")();

    expect(formatElapsedTime(0)).toBe("00:00");
    expect(formatElapsedTime(754)).toBe("12:34");
    expect(formatElapsedTime(3600)).toBe("01:00:00");
    expect(formatElapsedTime(5100)).toBe("01:25:00");
    expect(formatElapsedTime(-10)).toBe("00:00");

    // submitExam renders elapsed time into .score-stat-box.time-box
    expect(html).toContain("const elapsedSeconds = Math.max(0, EXAM_TOTAL_SECONDS - examTimeRemaining);");
    expect(html).toContain('class="score-stat-box time-box"');
    expect(html).toContain("Chưa bật giờ");
    expect(html).toContain("Thời gian làm");

    // Desktop uses 4-column grid; mobile puts time-box full-width cleanly
    expect(html).toMatch(/\.score-stats-grid\s*\{[^}]*repeat\(4,\s*1fr\)/);
    expect(html).toMatch(/\.score-stat-box\.time-box\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);

    // Scoreboard modal close button is properly styled and never squishes
    expect(html).toMatch(/\.modal-close-btn\s*\{[^}]*width:\s*32px/);
    expect(html).toMatch(/\.modal-close-btn\s*\{[^}]*flex-shrink:\s*0/);
    expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.modal-close-btn\s*\{[^}]*background:\s*#f1f5f9/);
  }
});

test("Exam mode hides answers until submission and locks answers after submission", () => {
  const fs = require("fs");
  for (const filePath of ["index.html", "aif-c01-study-guide/index.html"]) {
    const html = fs.readFileSync(filePath, "utf8");

    // Tracks submitted exam sets in state & localStorage
    expect(html).toContain("let submittedExamSets = new Set();");
    expect(html).toContain("aif_submitted_sets");
    expect(html).toContain("function isExamInProgress()");
    expect(html).toContain("function isExamLocked()");
    expect(html).toContain("submittedExamSets.add(currentQuestionSet);");

    // Neutral selection & locked CSS styles exist for both dark and light modes
    expect(html).toMatch(/\.option-item\.selected-neutral\s*\{[^}]*border-color:\s*#38bdf8/);
    expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.option-item\.selected-neutral\s*\{[^}]*border-color:\s*#0284c7/);
    expect(html).toMatch(/\.option-item\.locked\s*\{[^}]*cursor:\s*default/);
    expect(html).toMatch(/\.palette-pill\.answered\s*\{/);

    // Functional simulation of handleOptionClick locking and reveal logic
    expect(html).toContain("if (prefix === 'quiz' && isExamLocked())");
    expect(html).toContain("if (prefix === 'quiz' && isExamInProgress())");
    expect(html).toContain("stateClass = 'selected-neutral';");
    expect(html).toContain("if (lockOptionsInExam) stateClass += ' locked';");
    expect(html).toContain("submittedExamSets.delete(currentQuestionSet);");
    expect(html).toContain("submittedExamSets.clear();");
    expect(html).toContain("Xem các câu làm sai");

    // Study mode must NOT auto-reveal correct answers until user clicks an option
    expect(html).not.toContain("(quizMode === 'study') || lockOptionsInExam");
    expect(html).toContain("Chế độ Ôn tập (Chấm ngay)");

    // Trap Alert section is removed from rendered explanation drawer
    expect(html).not.toContain("Cảnh báo bẫy phòng thi (Trap Alert):");

    // Quick takeaway box puts ⚡ inline at start of line (no separate label row)
    expect(html).toContain('class="exp-quick-takeaway"');
    expect(html).not.toContain('class="exp-quick-label"');
    expect(html).not.toContain("⚡ Nhớ nhanh");
    expect(html).toContain('<div class="exp-quick-text">⚡ ${formatQuickTakeaway(q.quickTakeaway)}</div>');
    expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.exp-quick-takeaway\s*\{[^}]*background:\s*#f0f9ff/);

    // Quiz mode persists across reload via localStorage
    expect(html).toContain("localStorage.getItem('aif_quiz_mode')");
    expect(html).toContain("localStorage.setItem('aif_quiz_mode', quizMode)");
    expect(html).toContain("function syncQuizModeUI()");
    expect(html).toContain("loadStoredState();\n      syncQuizModeUI();");

    // Detailed explanation block is collapsed by default behind a clickable text toggle
    expect(html).toContain("const expandedDetailCards = new Set();");
    expect(html).toContain("function toggleDetailedExplanation(qId, event)");
    expect(html).toContain('class="exp-detail-toggle"');
    expect(html).toContain("Xem giải thích chi tiết");
    expect(html).toContain("Ẩn giải thích chi tiết");
    expect(html).toMatch(/\.exp-detail-body\s*\{[^}]*display:\s*none/);
    expect(html).toMatch(/\.exp-detail-wrap\.expanded\s+\.exp-detail-body\s*\{[^}]*display:\s*block/);
    expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.exp-detail-toggle\s*\{[^}]*color:\s*#0284c7/);
  }
});

test("All 473 questions include formatted quickTakeaway lines (=> : ≠)", () => {
  const fs = require("fs");
  const data = JSON.parse(fs.readFileSync("aif-c01-study-guide/data.json", "utf8"));
  const allQs = [
    ...data.domains.flatMap(d => d.questions),
    ...data.mockExams.flatMap(m => m.questions)
  ];
  expect(allQs.length).toBe(473);
  for (const q of allQs) {
    expect(typeof q.quickTakeaway).toBe("string");
    expect(q.quickTakeaway).toContain(" => ");
    expect(q.quickTakeaway).toContain(": ");
    expect(q.quickTakeaway).toContain(" ≠ ");
    const afterNeq = q.quickTakeaway.slice(q.quickTakeaway.indexOf(" ≠ ") + 3).trim();
    expect(afterNeq.endsWith(").")).toBe(true);
    expect(afterNeq.includes(" (")).toBe(true);
  }

  // Test formatQuickTakeaway HTML output directly
  const html = fs.readFileSync("index.html", "utf8");
  const fnMatch = html.match(/function formatQuickTakeaway\(text\) \{[\s\S]*?\n    \}/);
  expect(fnMatch).not.toBeNull();
  const formatQuickTakeaway = new Function(fnMatch[0] + "\nreturn formatQuickTakeaway;")();
  const rendered = formatQuickTakeaway("Yêu cầu A => Amazon Bedrock: Serverless ≠ SageMaker AI.");
  expect(rendered).toContain('class="qt-service">Amazon Bedrock</span>');
  expect(rendered).toContain('class="qt-distractor">SageMaker AI.</span>');
  expect(rendered).toContain('class="qt-sep">=&gt;</span>');
  expect(rendered).toContain('class="qt-sep">≠</span>');

  const renderedWithNote = formatQuickTakeaway("Yêu cầu A => Amazon Textract: Trích bảng biểu ≠ Amazon Rekognition (chỉ đọc chữ đơn lẻ trong ảnh).");
  expect(renderedWithNote).toContain('class="qt-distractor">Amazon Rekognition</span>');
  expect(renderedWithNote).toContain('class="qt-distractor-note">(chỉ đọc chữ đơn lẻ trong ảnh)</span>.');

  const renderedNestedName = formatQuickTakeaway("Yêu cầu A => F1 score: Dữ liệu mất cân bằng ≠ Mean Squared Error (MSE) (dùng cho regression, không phải classification).");
  expect(renderedNestedName).toContain('class="qt-distractor">Mean Squared Error (MSE)</span>');
  expect(renderedNestedName).toContain('class="qt-distractor-note">(dùng cho regression, không phải classification)</span>.');
  expect(html).toMatch(/\[data-theme=["']light["']\]\s+\.exp-quick-text\s+\.qt-distractor-note\s*\{/);
});
