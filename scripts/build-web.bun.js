import fs from "fs";
import path from "path";
import { marked } from "marked";

// Custom renderer to wrap all markdown tables in responsive .table-container
marked.use({
  renderer: {
    table(token) {
      const defaultTable = marked.Renderer.prototype.table.call(this, token);
      return `<div class="table-container">\n${defaultTable}</div>\n`;
    }
  }
});

const BASE_DIR = path.resolve("aif-c01-study-guide");

// Load quick takeaway summaries (Requirement => Service: Key differentiator ≠ Common distractor.)
let quickTakeaways = {};
const QUICK_TAKEAWAYS_PATH = path.join(BASE_DIR, "quick-takeaways.json");
if (fs.existsSync(QUICK_TAKEAWAYS_PATH)) {
  try {
    quickTakeaways = JSON.parse(fs.readFileSync(QUICK_TAKEAWAYS_PATH, "utf8"));
  } catch (e) {
    console.warn("Failed to load quick-takeaways.json:", e.message);
  }
}

// Preserve existing English definitions & keywords from data.json when domain markdown uses 2-column glossary tables
const existingSteMeta = new Map();
const EXISTING_DATA_PATH = path.join(BASE_DIR, "data.json");
if (fs.existsSync(EXISTING_DATA_PATH)) {
  try {
    const existing = JSON.parse(fs.readFileSync(EXISTING_DATA_PATH, "utf8"));
    (existing.domains || []).forEach(d => {
      (d.steTerms || []).forEach(t => {
        if (t && t.term) {
          existingSteMeta.set(`${d.domainId}:${t.term.trim().toLowerCase()}`, {
            definition: t.definition || "",
            keywords: t.keywords || ""
          });
        }
      });
    });
  } catch (e) {
    console.warn("Failed to read existing data.json metadata:", e.message);
  }
}

const THEORY_MANIFEST_PATH = path.resolve("audio/theory/manifest.json");
let theoryManifest = {};
if (fs.existsSync(THEORY_MANIFEST_PATH)) {
  try {
    theoryManifest = JSON.parse(fs.readFileSync(THEORY_MANIFEST_PATH, "utf8"));
  } catch (e) {
    console.warn("Failed to load theory manifest:", e);
  }
}

const QUESTIONS_MANIFEST_PATH = path.resolve("audio/questions/manifest.json");
let questionsManifest = {};
if (fs.existsSync(QUESTIONS_MANIFEST_PATH)) {
  try {
    questionsManifest = JSON.parse(fs.readFileSync(QUESTIONS_MANIFEST_PATH, "utf8"));
  } catch (e) {
    console.warn("Failed to load questions manifest:", e);
  }
}

function cleanMath(text) {
  if (!text) return "";
  return text
    .replace(/\$\s*\\rightarrow\s*\$/g, " &rarr; ")
    .replace(/\$\s*\\to\s*\$/g, " &rarr; ")
    .replace(/\$\s*\\approx\s*\$/g, " ≈ ")
    .replace(/\\rightarrow/g, " &rarr; ")
    .replace(/\\to\b/g, " &rarr; ")
    .replace(/\\approx/g, "≈")
    .replace(/\$\\le\s*(\d+)\$/g, " &le; $1 ")
    .replace(/\$\$?([^\$]+)\$\$?/g, (m, expr) => {
      let cleaned = expr
        .replace(/\\text\{([^}]+)\}/g, "$1")
        .replace(/\\rightarrow/g, " &rarr; ")
        .replace(/\\to\b/g, " &rarr; ")
        .replace(/\\approx/g, "≈")
        .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, "($1 / $2)");
      return `<code class="math-tag">${cleaned}</code>`;
    });
}

function parseDomainFile(filename) {
  const content = fs.readFileSync(path.join(BASE_DIR, filename), "utf8");
  const domainId = parseInt(filename.match(/domain-(\d+)/)[1]);
  const titleMatch = content.match(/^# (.*)/m);
  const title = titleMatch ? titleMatch[1] : filename;

  // Extract Theory (Phần 1)
  const p1Match = content.match(/## Phần 1: Trọng tâm lý thuyết & Decision Trees([\s\S]*?)(?=## Phần 2:)/);
  const theoryHtml = p1Match ? marked.parse(cleanMath(p1Match[1])) : "";

  // Extract STE Table (Phần 2)
  const steTerms = [];
  const lines = content.split("\n");
  let inTable = false;
  lines.forEach(line => {
    if (line.includes("| Term") || line.includes("| Thuật ngữ")) inTable = true;
    else if (inTable && line.startsWith("|") && !line.includes("---")) {
      const parts = line.split("|").map(p => p.trim());
      if (parts.length >= 5) {
        steTerms.push({
          term: cleanMath(parts[1].replace(/\*\*/g, "")),
          definition: cleanMath(parts[2]),
          keywords: cleanMath(parts[3]),
          note: cleanMath(parts[4])
        });
      } else if (parts.length === 4 && parts[1] && parts[2]) {
        const termText = cleanMath(parts[1].replace(/\*\*/g, ""));
        const meta = existingSteMeta.get(`${domainId}:${termText.trim().toLowerCase()}`) || {};
        steTerms.push({
          term: termText,
          definition: meta.definition || "",
          keywords: meta.keywords || "",
          note: cleanMath(parts[2])
        });
      }
    } else if (inTable && line.trim() === "") {
      inTable = false;
    }
  });

  // Extract Questions (Phần 3)
  const questions = [];
  const qBlocks = content.split(/### Question \d+/);
  qBlocks.slice(1).forEach((block, qIdx) => {
    const qNum = qIdx + 1;
    const stemAndOpts = block.split(/\*\*Đáp án đúng:\*\*/);
    const stemRaw = stemAndOpts[0].trim();

    const optionLines = [];
    const stemLines = [];
    stemRaw.split("\n").forEach(l => {
      const trimmed = l.trim();
      if (/^[-*]\s+[A-E]\./.test(trimmed)) {
        optionLines.push(trimmed.replace(/^[-*]\s+/, ""));
      } else if (optionLines.length === 0 && trimmed.length > 0) {
        stemLines.push(trimmed);
      }
    });

    const isMultiple = /choose two|select two|choose three/i.test(stemRaw);
    let answerPart = stemAndOpts[1] || "";
    const answerMatch = answerPart.match(/^\s*\*?\*?(.*?)\*?\*?\s*\n/);
    const correctAnswer = answerMatch ? answerMatch[1].trim() : "";
    const reasonMatch = answerPart.match(/\*\*Lý do chọn.*?\*\*([\s\S]*?)(?=\*\*Phân tích|\*\*Cảnh báo|$)/i);
    const reason = reasonMatch ? reasonMatch[1].trim() : "";
    const distractorMatch = answerPart.match(/\*\*Phân tích.*?\*\*([\s\S]*?)(?=\*\*Cảnh báo|$)/i);
    const distractor = distractorMatch ? distractorMatch[1].trim() : "";
    const trapMatch = answerPart.match(/\*\*Cảnh báo.*?\*\*([\s\S]*?)(?=---|###|$)/i);
    const trap = trapMatch ? trapMatch[1].trim() : "";

    const qId = `d${domainId}-q${qNum}`;
    const qAudio = questionsManifest[qId];
    const audioDuration = (qAudio && qAudio.duration > 0) ? qAudio.duration : 60;

    questions.push({
      id: qId,
      domainId,
      number: qNum,
      isMultiple,
      audioDuration,
      stem: cleanMath(stemLines.join(" ")),
      options: optionLines.map(opt => {
        const key = opt.slice(0, 1);
        const text = cleanMath(opt.slice(3).trim());
        return { key, text };
      }),
      correctAnswer: cleanMath(correctAnswer),
      quickTakeaway: quickTakeaways[qId] || "",
      reason: cleanMath(reason),
      distractor: cleanMath(distractor),
      trap: cleanMath(trap)
    });
  });

  const tAudio = theoryManifest[`domain-${domainId}`];
  const theoryDuration = tAudio ? tAudio.duration : 0;

  return { domainId, title, theoryHtml, steTerms, questions, theoryDuration };
}

const domains = [1, 2, 3, 4, 5].map(id => {
  const file = fs.readdirSync(BASE_DIR).find(f => f.startsWith(`domain-${id}`));
  return parseDomainFile(file);
});

// Parse Decision Matrix from README
const readme = fs.readFileSync(path.join(BASE_DIR, "README.md"), "utf8");
const matrixRows = [];
const rLines = readme.split("\n");
let inMatrix = false;
rLines.forEach(l => {
  if (l.includes("| Yêu cầu tình huống trong đề thi |")) inMatrix = true;
  else if (inMatrix && l.startsWith("|") && !l.includes("---")) {
    const parts = l.split("|").map(p => p.trim());
    if (parts.length >= 4) {
      matrixRows.push({
        scenario: cleanMath(parts[1]),
        service: cleanMath(parts[2].replace(/\*\*/g, "")),
        trap: cleanMath(parts[3])
      });
    }
  } else if (inMatrix && l.trim() === "") {
    inMatrix = false;
  }
});

function sortDistractors(incorrectItems, options) {
  if (!incorrectItems || !Array.isArray(incorrectItems) || incorrectItems.length === 0) return [];

  // Flatten items in case multiple items were bundled together
  const flatItems = [];
  incorrectItems.forEach(item => {
    const subParts = item.split(/\n\s*(?=❌)/);
    subParts.forEach(p => {
      if (p.trim()) flatItems.push(p.trim());
    });
  });

  function normalizeDistractorText(s) {
    return s
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/classi\s*cation/g, "classification")
      .replace(/\s+/g, " ")
      .replace(/[\.\,\:\;\s]+$/, "")
      .trim()
      .toLowerCase();
  }

  const mapped = flatItems.map(item => {
    const firstLine = item.replace(/^❌\s*/, '').split('\n')[0].trim();
    const letterMatch = firstLine.match(/^([a-f])[\.\:\s\-]/i);
    let matchedKey = letterMatch ? letterMatch[1].toUpperCase() : null;

    if (!matchedKey) {
      const normFirstLine = normalizeDistractorText(firstLine);
      let bestScore = 0;
      for (const opt of options) {
        const normOpt = normalizeDistractorText(opt.text);
        if (normFirstLine === normOpt) {
          matchedKey = opt.key;
          break;
        }
        if (normFirstLine.includes(normOpt) || normOpt.includes(normFirstLine)) {
          const score = Math.min(normFirstLine.length, normOpt.length);
          if (score > bestScore) {
            bestScore = score;
            matchedKey = opt.key;
          }
        }
      }
    }

    let formattedItem = item;
    if (matchedKey) {
      const rest = item.replace(/^❌\s*([A-F][\.\:\s\-]\s*)?/i, '').trim();
      formattedItem = `❌ ${matchedKey}. ${rest}`;
    }
    return { key: matchedKey || 'Z', text: formattedItem };
  });
  mapped.sort((a, b) => a.key.localeCompare(b.key));
  return mapped.map(m => m.text);
}

// Load Mock Exams from mock-exams directory
const MOCK_EXAMS_DIR = path.join(BASE_DIR, "mock-exams");
const mockExams = [];
if (fs.existsSync(MOCK_EXAMS_DIR)) {
  const EXAM_ORDER = { 1: 0, 2: 1, 3: 2, 0: 3, 4: 4, 5: 5, 6: 6 };
  const mockFiles = fs.readdirSync(MOCK_EXAMS_DIR)
    .filter(f => f.startsWith('raw-exam-') && f.endsWith('.json'))
    .sort((a, b) => {
      const na = Number(a.replace('raw-exam-', '').replace('.json', ''));
      const nb = Number(b.replace('raw-exam-', '').replace('.json', ''));
      if (!Number.isNaN(na) && !Number.isNaN(nb)) {
        const oa = na in EXAM_ORDER ? EXAM_ORDER[na] : 10 + na;
        const ob = nb in EXAM_ORDER ? EXAM_ORDER[nb] : 10 + nb;
        return oa - ob;
      }
      return a.localeCompare(b);
    });
  mockFiles.forEach(file => {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(MOCK_EXAMS_DIR, file), 'utf8'));
      const examId = file.replace('raw-exam-', '').replace('.json', '');
      const transformedQuestions = (raw.questions || []).map(q => {
        const correctKeys = q.correctAnswer || [];
        const correctText = correctKeys.map(k => {
          const opt = (q.options || []).find(o => o.key === k);
          return opt ? `${k}. ${opt.text}` : k;
        }).join(', ');
        const reasonParts = [];
        if (q.explanation && q.explanation.summary) reasonParts.push(q.explanation.summary);
        if (q.explanation && q.explanation.correct) reasonParts.push(q.explanation.correct);
        const rawDistractors = (q.explanation && q.explanation.incorrect) ? q.explanation.incorrect : [];
        const distractorParts = sortDistractors(rawDistractors, q.options || []);
        const tips = (q.explanation && q.explanation.tips) ? q.explanation.tips : '';
        const qId = `mock${examId}-q${q.number}`;
        return {
          id: qId,
          domainId: 0,
          number: q.number,
          isMultiple: correctKeys.length > 1,
          audioDuration: 0,
          stem: cleanMath(q.stem || ''),
          options: (q.options || []).map(o => ({ key: o.key, text: cleanMath(o.text || '') })),
          correctAnswer: correctText,
          quickTakeaway: quickTakeaways[qId] || '',
          reason: cleanMath(reasonParts.join('\n\n')),
          distractor: cleanMath(distractorParts.join('\n\n')),
          trap: cleanMath(tips)
        };
      });
      mockExams.push({
        id: `mock${examId}`,
        name: raw.examName || `Mock Exam ${examId}`,
        totalQuestions: transformedQuestions.length,
        questions: transformedQuestions
      });
      console.log(`  ✅ Loaded mock exam: ${raw.examName || file} (${transformedQuestions.length} questions)`);
    } catch (e) {
      console.warn(`  ⚠️ Failed to load mock exam ${file}:`, e.message);
    }
  });
}

const data = { domains, decisionMatrix: matrixRows, mockExams };
fs.writeFileSync(path.join(BASE_DIR, "data.json"), JSON.stringify(data, null, 2));

// Define Concept Graph Nodes & Edges
const graphData = {
  nodes: [
    // --- ROW 1: SECURITY, STORAGE & NETWORK (y: 40) ---
    { id: "macie", label: "Amazon Macie", domain: 5, group: "security", x: 120, y: 40, desc: "Tự động khám phá, phân loại và bảo vệ dữ liệu nhạy cảm PII lưu trữ trong Amazon S3 data lakes.", docSubtab: "p2", docKeyword: "Amazon Macie", docTitle: "Phần 2: Thuật ngữ Amazon Macie" },
    { id: "s3", label: "Amazon S3 Data Lake", domain: 5, group: "storage", x: 340, y: 40, desc: "Kho lưu trữ đối tượng chứa tài liệu Knowledge Bases, dữ liệu huấn luyện ML, và audit logs.", docSubtab: "p1", docKeyword: "Bảo mật dữ liệu", docTitle: "Phần 1: Bảo mật dữ liệu & S3" },
    { id: "privatelink", label: "AWS PrivateLink (VPC Endpoints)", domain: 5, group: "security", x: 580, y: 40, desc: "Kết nối mạng riêng tư an toàn, đảm bảo lưu lượng gọi API Bedrock không bao giờ đi qua Internet công cộng.", docSubtab: "p1", docKeyword: "PrivateLink", docTitle: "Phần 1: AWS PrivateLink & VPC" },
    { id: "kms", label: "AWS KMS Encryption", domain: 5, group: "security", x: 820, y: 40, desc: "Mã hóa dữ liệu lưu trữ (Encryption at Rest) bằng Customer Managed Keys (CMKs) cho S3, Bedrock, EBS.", docSubtab: "p1", docKeyword: "KMS", docTitle: "Phần 1: Mã hóa AWS KMS" },
    { id: "waf", label: "AWS WAF", domain: 5, group: "security", x: 1040, y: 40, desc: "Tường lửa ứng dụng web lớp 7 bảo vệ AI endpoints khỏi DDoS và chặn bot làm cạn kiệt Bedrock tokens.", docSubtab: "p3", docKeyword: "WAF", docTitle: "Phần 3: Câu hỏi tình huống AWS WAF" },

    // --- ROW 2: RAG, BEDROCK & AUTOMATION (y: 130 - 160) ---
    { id: "rag", label: "RAG Architecture", domain: 2, group: "rag", x: 110, y: 140, desc: "Truy xuất thông tin thực tế từ bên ngoài đưa vào prompt, giúp LLM cập nhật tri thức mới mà không cần train lại.", docSubtab: "p1", docKeyword: "RAG", docTitle: "Phần 1: Kiến trúc RAG" },
    { id: "knowledge_bases", label: "Bedrock Knowledge Bases", domain: 3, group: "rag", x: 340, y: 140, desc: "Giải pháp RAG hoàn chỉnh tự động chunking, tạo vector embedding và truy xuất tài liệu từ S3.", docSubtab: "p1", docKeyword: "Knowledge Bases", docTitle: "Phần 1: Bedrock Knowledge Bases" },
    { id: "bedrock", label: "Amazon Bedrock", domain: 3, group: "platform", x: 580, y: 155, desc: "Dịch vụ Serverless cung cấp quyền truy cập các Foundation Models hàng đầu (Claude, Llama, Titan) qua 1 API duy nhất.", docSubtab: "p1", docKeyword: "Amazon Bedrock", docTitle: "Phần 1: Nền tảng Amazon Bedrock" },
    { id: "bedrock_agents", label: "Bedrock Agents", domain: 3, group: "automation", x: 820, y: 140, desc: "Tác tử tự hành phân tích yêu cầu nhiều bước (ReAct), tự động lập kế hoạch và gọi API doanh nghiệp.", docSubtab: "p1", docKeyword: "Bedrock Agents", docTitle: "Phần 1: Bedrock Agents" },
    { id: "openapi", label: "OpenAPI Schema", domain: 3, group: "automation", x: 1050, y: 115, desc: "Định dạng JSON/YAML chuẩn hóa mô tả API để Bedrock Action Groups hiểu tham số và thực thi.", docSubtab: "p1", docKeyword: "OpenAPI", docTitle: "Phần 1: OpenAPI Schema" },

    // --- ROW 3: VECTOR DB, PARAMS, TRANSFORMERS, TUNING & LAMBDA (y: 220 - 250) ---
    { id: "vector_db", label: "Vector DB (OpenSearch)", domain: 2, group: "rag", x: 110, y: 230, desc: "Lưu trữ vector embeddings nhiều chiều, hỗ trợ tìm kiếm ngữ nghĩa tương đồng (Semantic Search) tốc độ cao.", docSubtab: "p1", docKeyword: "Vector", docTitle: "Phần 1: Vector Database" },
    { id: "inference_params", label: "Inference Params (Temp/Top-P)", domain: 2, group: "genai_foundations", x: 340, y: 230, desc: "Siêu tham số suy luận: Temperature, Top-P, Top-K điều khiển mức độ ngẫu nhiên vs xác định của LLM.", docSubtab: "p1", docKeyword: "Temperature", docTitle: "Phần 1: Siêu tham số suy luận" },
    { id: "transformer", label: "Transformer (Self-Attention)", domain: 2, group: "genai_foundations", x: 580, y: 230, desc: "Kiến trúc mạng nơ-ron xử lý song song với cơ chế Self-Attention; xương sống cốt lõi của các LLMs như Claude, Llama, Titan.", docSubtab: "p1", docKeyword: "Transformer", docTitle: "Phần 1: Kiến trúc Transformer" },
    { id: "fine_tuning", label: "PEFT / LoRA Fine-Tuning", domain: 3, group: "customization", x: 820, y: 230, desc: "Tinh chỉnh tham số mô hình hiệu quả; bắt buộc dùng Provisioned Throughput khi suy luận trên Bedrock.", docSubtab: "p1", docKeyword: "LoRA", docTitle: "Phần 1: PEFT / LoRA Fine-Tuning" },
    { id: "lambda", label: "AWS Lambda", domain: 3, group: "automation", x: 1050, y: 185, desc: "Thực thi mã serverless chạy nghiệp vụ API khi được Bedrock Agents kích hoạt.", docSubtab: "p1", docKeyword: "Lambda", docTitle: "Phần 1: AWS Lambda trong Agents" },
    { id: "rlhf", label: "RLHF Alignment", domain: 3, group: "customization", x: 1050, y: 255, desc: "Học tăng cường từ phản hồi con người, sử dụng reward model để căn chỉnh mô hình hữu ích và an toàn.", docSubtab: "p1", docKeyword: "RLHF", docTitle: "Phần 1: Căn chỉnh mô hình RLHF" },

    // --- ROW 4: SAFETY, DIFFUSION & EVALUATION (y: 310 - 330) ---
    { id: "prompt_injection", label: "Prompt Injection Defense", domain: 5, group: "safety", x: 110, y: 330, desc: "Phòng thủ lỗ hổng OWASP LLM01: Chặn Direct Jailbreaks và Indirect Prompt Poisoning từ tài liệu RAG.", docSubtab: "p1", docKeyword: "Prompt Injection", docTitle: "Phần 1: OWASP Prompt Injection" },
    { id: "diffusion", label: "Diffusion Models", domain: 2, group: "genai_foundations", x: 340, y: 320, desc: "Mô hình sinh ảnh dựa trên quá trình thêm nhiễu và học cách khử nhiễu ngược (Stable Diffusion, Titan Image).", docSubtab: "p1", docKeyword: "Diffusion", docTitle: "Phần 1: Diffusion Models" },
    { id: "bedrock_guardrails", label: "Bedrock Guardrails", domain: 4, group: "safety", x: 580, y: 315, desc: "Hàng rào an toàn cho LLM: Lọc nội dung độc hại, che giấu PII, chặn chủ đề cấm và phát hiện ảo giác.", docSubtab: "p1", docKeyword: "Bedrock Guardrails", docTitle: "Phần 1: Bedrock Guardrails" },
    { id: "model_eval", label: "Bedrock Model Evaluation", domain: 3, group: "evaluation", x: 820, y: 320, desc: "Đánh giá và so sánh chất lượng mô hình bằng benchmark tự động hoặc đánh giá có sự tham gia của con người.", docSubtab: "p1", docKeyword: "Model Evaluation", docTitle: "Phần 1: Đánh giá mô hình FM" },
    { id: "eval_metrics", label: "BLEU vs ROUGE Metrics", domain: 3, group: "evaluation", x: 1050, y: 330, desc: "BLEU đo độ chuẩn xác (Precision) cho Dịch máy; ROUGE đo độ bao phủ (Recall) cho Tóm tắt văn bản.", docSubtab: "p1", docKeyword: "BLEU", docTitle: "Phần 1: BLEU & ROUGE Metrics" },

    // --- ROW 5: GUARDRAIL FILTERS & ENTERPRISE CHAT/SEARCH (y: 410 - 430) ---
    { id: "pii_redaction", label: "PII Masking & Redaction", domain: 4, group: "safety", x: 120, y: 420, desc: "Tự động phát hiện và che giấu (mask) số thẻ tín dụng, CCCD/CMND, email trong prompt và output.", docSubtab: "p1", docKeyword: "PII Redaction", docTitle: "Phần 1: PII Masking & Redaction" },
    { id: "denied_topics", label: "Denied Topics Policy", domain: 4, group: "safety", x: 350, y: 420, desc: "Định nghĩa quy tắc bằng ngôn ngữ tự nhiên cấm mô hình thảo luận các chủ đề nhạy cảm hoặc ngoài phạm vi.", docSubtab: "p1", docKeyword: "Denied Topics", docTitle: "Phần 1: Denied Topics Policy" },
    { id: "grounding_check", label: "Contextual Grounding", domain: 4, group: "safety", x: 580, y: 410, desc: "Kiểm tra mức độ bám sát tài liệu nguồn RAG (Grounding score) để phát hiện và ngăn chặn ảo giác.", docSubtab: "p1", docKeyword: "Contextual Grounding", docTitle: "Phần 1: Contextual Grounding Check" },
    { id: "q_business", label: "Amazon Q Business", domain: 3, group: "enterprise", x: 820, y: 420, desc: "Trợ lý hội thoại doanh nghiệp kết nối hơn 40 kho dữ liệu nội bộ và tự động kế thừa phân quyền ACLs người dùng.", docSubtab: "p1", docKeyword: "Q Business", docTitle: "Phần 1: Amazon Q Business" },
    { id: "q_developer", label: "Amazon Q Developer", domain: 3, group: "enterprise", x: 1050, y: 420, desc: "Trợ lý lập trình AI hỗ trợ viết code, quét lỗ hổng bảo mật và tự động nâng cấp mã nguồn trong IDE.", docSubtab: "p1", docKeyword: "Q Developer", docTitle: "Phần 1: Amazon Q Developer" },

    // --- ROW 6: ML DATA PREP, JUMPSTART & AUDIT (y: 510 - 530) ---
    { id: "data_wrangler", label: "SageMaker Data Wrangler", domain: 1, group: "ml", x: 120, y: 520, desc: "Công cụ trực quan chuẩn bị dữ liệu với hơn 300 phép biến đổi tích hợp cho bảng và hình ảnh.", docSubtab: "p1", docKeyword: "Data Wrangler", docTitle: "Phần 1: SageMaker Data Wrangler" },
    { id: "feature_store", label: "SageMaker Feature Store", domain: 1, group: "ml", x: 350, y: 520, desc: "Kho lưu trữ tập trung quản lý và tái sử dụng các đặc trưng (features) cho cả real-time inference và batch training.", docSubtab: "p1", docKeyword: "Feature Store", docTitle: "Phần 1: SageMaker Feature Store" },
    { id: "jumpstart", label: "SageMaker JumpStart", domain: 1, group: "ml", x: 580, y: 510, desc: "Thư viện mô hình pre-trained nguồn mở triển khai trên máy chủ EC2 ML chuyên dụng nằm trọn trong VPC khách hàng.", docSubtab: "p1", docKeyword: "JumpStart", docTitle: "Phần 1: SageMaker JumpStart" },
    { id: "kendra", label: "Amazon Kendra", domain: 3, group: "search", x: 820, y: 510, desc: "Công cụ tìm kiếm thông minh cho doanh nghiệp, trả về đoạn trích tài liệu chính xác nhất kèm liên kết nguồn gốc.", docSubtab: "p1", docKeyword: "Kendra", docTitle: "Phần 1: Amazon Kendra" },
    { id: "audit_manager", label: "AWS Audit Manager", domain: 5, group: "compliance", x: 1050, y: 510, desc: "Tự động thu thập bằng chứng kỹ thuật liên tục trong tài khoản AWS để phục vụ kiểm toán các khung tuân thủ AI.", docSubtab: "p1", docKeyword: "Audit Manager", docTitle: "Phần 1: AWS Audit Manager" },

    // --- ROW 7: SAGEMAKER CORE, AUTOPILOT & COMPLIANCE (y: 610 - 630) ---
    { id: "ground_truth", label: "SageMaker Ground Truth", domain: 1, group: "ml", x: 120, y: 620, desc: "Dịch vụ gán nhãn dữ liệu chất lượng cao kết hợp học chủ động (active learning) và lực lượng lao động con người.", docSubtab: "p1", docKeyword: "Ground Truth", docTitle: "Phần 1: SageMaker Ground Truth" },
    { id: "sagemaker", label: "Amazon SageMaker AI", domain: 1, group: "ml", x: 350, y: 620, desc: "Nền tảng MLOps toàn diện để chuẩn bị dữ liệu, xây dựng, huấn luyện, tối ưu và triển khai các mô hình học máy.", docSubtab: "p1", docKeyword: "SageMaker", docTitle: "Phần 1: Amazon SageMaker AI" },
    { id: "autopilot", label: "SageMaker Autopilot", domain: 1, group: "ml", x: 580, y: 610, desc: "Nền tảng AutoML tự động khám phá dữ liệu, lựa chọn thuật toán tối ưu và tinh chỉnh siêu tham số.", docSubtab: "p1", docKeyword: "Autopilot", docTitle: "Phần 1: SageMaker Autopilot" },
    { id: "config", label: "AWS Config", domain: 5, group: "compliance", x: 820, y: 610, desc: "Theo dõi lịch sử thay đổi cấu hình tài nguyên và cảnh báo sai lệch tuân thủ so với các quy tắc đặt ra.", docSubtab: "p1", docKeyword: "Config", docTitle: "Phần 1: AWS Config" },
    { id: "artifact", label: "AWS Artifact", domain: 5, group: "compliance", x: 1050, y: 600, desc: "Cổng thông tin tự phục vụ cho phép tải về các báo cáo kiểm toán tuân thủ (SOC 2, ISO, PCI DSS) của AWS.", docSubtab: "p1", docKeyword: "Artifact", docTitle: "Phần 1: AWS Artifact" },

    // --- ROW 8: MODEL REGISTRY, CLARIFY, A2I & MODEL CARDS (y: 700 - 720) ---
    { id: "model_registry", label: "SageMaker Model Registry", domain: 1, group: "ml", x: 130, y: 710, desc: "Quản lý phiên bản mô hình, phê duyệt và theo dõi metadata nguồn gốc trước khi triển khai lên Production.", docSubtab: "p1", docKeyword: "Model Registry", docTitle: "Phần 1: SageMaker Model Registry" },
    { id: "clarify", label: "SageMaker Clarify", domain: 4, group: "responsible", x: 360, y: 720, desc: "Đo lường thiên kiến trước/sau huấn luyện (DPPL, Disparate Impact) và giải thích quyết định bằng SHAP.", docSubtab: "p1", docKeyword: "Clarify", docTitle: "Phần 1: SageMaker Clarify" },
    { id: "a2i", label: "Amazon Augmented AI (A2I)", domain: 4, group: "responsible", x: 590, y: 710, desc: "Quy trình Human-in-the-Loop đưa con người vào đánh giá lại các dự đoán ML có độ tin cậy thấp.", docSubtab: "p1", docKeyword: "Augmented AI", docTitle: "Phần 1: Amazon Augmented AI (A2I)" },
    { id: "model_cards", label: "SageMaker Model Cards", domain: 4, group: "governance", x: 820, y: 710, desc: "Tài liệu quản trị chuẩn mực lưu trữ thông tin huấn luyện, tham số và kết quả đánh giá cho Custom Models.", docSubtab: "p1", docKeyword: "Model Cards", docTitle: "Phần 1: SageMaker Model Cards" },
    { id: "service_cards", label: "AWS AI Service Cards", domain: 4, group: "governance", x: 1050, y: 700, desc: "Tài liệu minh bạch do AWS công bố nêu rõ mục đích sử dụng, hạn chế kỹ thuật và nguyên tắc thiết kế dịch vụ AI.", docSubtab: "p1", docKeyword: "Service Cards", docTitle: "Phần 1: AWS AI Service Cards" },
    { id: "cloudtrail", label: "AWS CloudTrail", domain: 5, group: "compliance", x: 1050, y: 770, desc: "Ghi log toàn bộ lịch sử các lệnh gọi API trong tài khoản phục vụ truy vết điều tra an ninh.", docSubtab: "p1", docKeyword: "CloudTrail", docTitle: "Phần 1: AWS CloudTrail" },

    // --- ROW 9: BIAS METRICS & SHAP EXPLAINABILITY (y: 810) ---
    { id: "bias_detection", label: "Bias Metrics (DPPL / Impact)", domain: 4, group: "responsible", x: 230, y: 810, desc: "Lượng hóa sự mất cân bằng nhãn trước huấn luyện (DPPL) và tỷ lệ chấp thuận chênh lệch sau huấn luyện (Disparate Impact).", docSubtab: "p1", docKeyword: "DPPL", docTitle: "Phần 1: Pre/Post-training Bias" },
    { id: "shap", label: "SHAP Explainability", domain: 4, group: "responsible", x: 490, y: 810, desc: "Giải thích cục bộ (từng dự đoán) và toàn cục (toàn bộ mô hình) thông qua giá trị phân bổ đặc trưng SHAP.", docSubtab: "p1", docKeyword: "SHAP", docTitle: "Phần 1: SHAP Explainability" },

    // --- ROW 10: AWS CORE MANAGED AI SERVICES (y: 910) ---
    { id: "rekognition", label: "Amazon Rekognition", domain: 1, group: "core_ai", x: 110, y: 910, desc: "Computer Vision: Nhận diện vật thể, khuôn mặt, chữ trong ảnh và kiểm duyệt nội dung nhạy cảm.", docSubtab: "p1", docKeyword: "Rekognition", docTitle: "Phần 1: Amazon Rekognition" },
    { id: "textract", label: "Amazon Textract", domain: 1, group: "core_ai", x: 310, y: 910, desc: "OCR thông minh trích xuất văn bản có cấu trúc, bảng biểu (tables) và biểu mẫu (forms) từ tài liệu scan.", docSubtab: "p1", docKeyword: "Textract", docTitle: "Phần 1: Amazon Textract" },
    { id: "comprehend", label: "Amazon Comprehend", domain: 1, group: "core_ai", x: 510, y: 910, desc: "Xử lý ngôn ngữ tự nhiên (NLP): Phân tích cảm xúc (sentiment), trích xuất thực thể và phát hiện thông tin PII.", docSubtab: "p1", docKeyword: "Comprehend", docTitle: "Phần 1: Amazon Comprehend" },
    { id: "translate", label: "Amazon Translate", domain: 1, group: "core_ai", x: 710, y: 910, desc: "Dịch thuật máy móc thần kinh (Neural Machine Translation) đa ngôn ngữ chất lượng cao theo thời gian thực.", docSubtab: "p1", docKeyword: "Translate", docTitle: "Phần 1: Amazon Translate" },
    { id: "transcribe", label: "Amazon Transcribe", domain: 1, group: "core_ai", x: 910, y: 910, desc: "Chuyển giọng nói thành văn bản (Speech-to-Text), phân biệt người nói (diarization) và phân tích cuộc gọi.", docSubtab: "p1", docKeyword: "Transcribe", docTitle: "Phần 1: Amazon Transcribe" },
    { id: "polly", label: "Amazon Polly", domain: 1, group: "core_ai", x: 1090, y: 910, desc: "Chuyển văn bản thành giọng nói tự nhiên (Text-to-Speech) với giọng đọc sống động hỗ trợ SSML.", docSubtab: "p1", docKeyword: "Polly", docTitle: "Phần 1: Amazon Polly" },

    // --- ROW 11: SPECIALIZED AI MANAGED SERVICES (y: 1010) ---
    { id: "lex", label: "Amazon Lex", domain: 1, group: "specialized_ai", x: 180, y: 1010, desc: "Xây dựng giao diện đàm thoại (Chatbot & Voicebot) theo kịch bản quy chuẩn dựa trên Intents, Utterances và Slots.", docSubtab: "p1", docKeyword: "Lex", docTitle: "Phần 1: Amazon Lex" },
    { id: "personalize", label: "Amazon Personalize", domain: 1, group: "specialized_ai", x: 460, y: 1010, desc: "Công cụ gợi ý cá nhân hóa (recommendations) theo thời gian thực dựa trên lịch sử tương tác người dùng.", docSubtab: "p1", docKeyword: "Personalize", docTitle: "Phần 1: Amazon Personalize" },
    { id: "forecast", label: "Amazon Forecast", domain: 1, group: "specialized_ai", x: 740, y: 1010, desc: "Dự báo chuỗi thời gian (time-series forecasting) kết hợp dữ liệu quá khứ và biến số ngoại cảnh (thời tiết, ngày lễ).", docSubtab: "p1", docKeyword: "Forecast", docTitle: "Phần 1: Amazon Forecast" },
    { id: "fraud_detector", label: "Amazon Fraud Detector", domain: 1, group: "specialized_ai", x: 1020, y: 1010, desc: "Tự động phát hiện các giao dịch gian lận trực tuyến và tính điểm rủi ro tài khoản giả mạo.", docSubtab: "p1", docKeyword: "Fraud Detector", docTitle: "Phần 1: Amazon Fraud Detector" }
  ],
  edges: [
    // Bedrock Core & Integrations
    { from: "bedrock", to: "knowledge_bases", label: "RAG Knowledge Base" },
    { from: "bedrock", to: "bedrock_agents", label: "Action Orchestration" },
    { from: "bedrock", to: "bedrock_guardrails", label: "Safety & Policy Filter" },
    { from: "bedrock", to: "model_eval", label: "Benchmark Evaluation" },
    { from: "bedrock", to: "fine_tuning", label: "Custom Models (Provisioned)" },
    { from: "bedrock", to: "inference_params", label: "Temperature & Top-P Sampling" },
    { from: "bedrock", to: "transformer", label: "Powered by Transformer LLMs" },
    { from: "bedrock", to: "jumpstart", label: "Serverless API vs Dedicated EC2" },

    // Transformers & Foundations
    { from: "transformer", to: "fine_tuning", label: "Adapts Low-Rank Weights" },
    { from: "transformer", to: "diffusion", label: "Text Generation vs Image Diffusion" },

    // RAG Pipeline
    { from: "knowledge_bases", to: "rag", label: "Implements Managed RAG" },
    { from: "knowledge_bases", to: "vector_db", label: "Semantic Vector Search" },
    { from: "knowledge_bases", to: "s3", label: "Ingests S3 Documents" },

    // Bedrock Agents & Automation
    { from: "bedrock_agents", to: "openapi", label: "Defines Action Schema" },
    { from: "bedrock_agents", to: "lambda", label: "Executes Business Logic" },
    { from: "fine_tuning", to: "rlhf", label: "Human Alignment Tuning" },

    // Evaluation
    { from: "model_eval", to: "eval_metrics", label: "Automated Benchmark Scores" },
    { from: "eval_metrics", to: "translate", label: "BLEU for Translation" },

    // Safety & Guardrails
    { from: "bedrock_guardrails", to: "pii_redaction", label: "Masks Sensitive PII" },
    { from: "bedrock_guardrails", to: "denied_topics", label: "Blocks Restricted Topics" },
    { from: "bedrock_guardrails", to: "grounding_check", label: "Detects Hallucinations" },
    { from: "bedrock_guardrails", to: "prompt_injection", label: "Blocks Prompt Attacks" },
    { from: "prompt_injection", to: "rag", label: "Indirect Injection via Docs" },

    // Security & Data
    { from: "kms", to: "s3", label: "Server-side Encryption (CMK)" },
    { from: "kms", to: "bedrock", label: "Encrypts Custom Models & Data" },
    { from: "privatelink", to: "bedrock", label: "Private VPC Traffic (No Internet)" },
    { from: "waf", to: "bedrock", label: "Protects Endpoints & Rate Limits" },
    { from: "macie", to: "s3", label: "Scans S3 PII Data Lake" },
    { from: "macie", to: "pii_redaction", label: "Data Lake vs Inference PII" },

    // SageMaker MLOps Lifecycle
    { from: "sagemaker", to: "data_wrangler", label: "Visual Data Preparation" },
    { from: "sagemaker", to: "feature_store", label: "Feature Repository" },
    { from: "sagemaker", to: "ground_truth", label: "Data Labeling Workflows" },
    { from: "sagemaker", to: "autopilot", label: "AutoML Model Selection" },
    { from: "sagemaker", to: "jumpstart", label: "Model Hub (Dedicated EC2)" },
    { from: "sagemaker", to: "model_registry", label: "Model Versioning & Approval" },
    { from: "sagemaker", to: "clarify", label: "Evaluates Bias & Explainability" },

    // Clarify & Explainability
    { from: "clarify", to: "bias_detection", label: "Computes DPPL Metrics" },
    { from: "clarify", to: "shap", label: "Computes SHAP Values" },
    { from: "sagemaker", to: "model_cards", label: "Custom Model Documentation" },
    { from: "model_cards", to: "service_cards", label: "Contrast with AWS AI Cards" },

    // Responsible AI & Human Review
    { from: "a2i", to: "rekognition", label: "Human Review for Low Confidence" },
    { from: "a2i", to: "textract", label: "Human Review for Complex Forms" },
    { from: "a2i", to: "model_eval", label: "Human-in-the-Loop Benchmarking" },

    // Governance & Compliance
    { from: "audit_manager", to: "artifact", label: "Active Evidence vs Static SOC Reports" },
    { from: "config", to: "cloudtrail", label: "Config Drift vs API Audit Logs" },

    // Enterprise Assistants & Search
    { from: "kendra", to: "q_business", label: "Search Index vs GenAI Chatbot" },
    { from: "q_business", to: "q_developer", label: "Business Assistant vs Coding Assistant" },

    // Core AI Pipelines
    { from: "transcribe", to: "comprehend", label: "Audio -> Text -> Sentiment" },
    { from: "transcribe", to: "polly", label: "Speech-to-Text & Text-to-Speech" },

    // Specialized AI & Comparisons
    { from: "lex", to: "bedrock_agents", label: "Intent/Slot Bot vs Autonomous Agent" },
    { from: "personalize", to: "forecast", label: "User Recommendations vs Demand Forecast" },
    { from: "fraud_detector", to: "comprehend", label: "Fraud Scoring & Identity Security" },
    { from: "diffusion", to: "bedrock", label: "Image Gen (Titan Image / SD)" }
  ]
};

const totalStudyQuestions = domains.reduce((acc, d) => acc + d.questions.length, 0);
const totalMockQuestions = mockExams.reduce((acc, me) => acc + me.totalQuestions, 0);
const totalAllQuestions = totalStudyQuestions + totalMockQuestions;
const totalSTETerms = domains.reduce((acc, d) => acc + d.steTerms.length, 0);

const htmlContent = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate">
  <meta http-equiv="Pragma" content="no-cache">
  <meta http-equiv="Expires" content="0">
  <title>AWS Certified AI Practitioner (AIF-C01) - Interactive Mastery Studio</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
  <script id="theme-preload">
    (function() {
      try {
        const savedTheme = localStorage.getItem('aif_theme');
        const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
        const theme = savedTheme ? savedTheme : (prefersLight ? 'light' : 'dark');
        document.documentElement.setAttribute('data-theme', theme);
      } catch (e) {}
    })();
  </script>
  <style>
    :root {
      --bg: #090d16;
      --bg-panel: #111827;
      --bg-card: #162032;
      --bg-card-hover: #1e293b;
      --border: #243047;
      --border-highlight: #3b82f6;
      --primary: #00a4e4;
      --primary-glow: rgba(0, 164, 228, 0.25);
      --indigo: #6366f1;
      --indigo-glow: rgba(99, 102, 241, 0.25);
      --success: #10b981;
      --success-bg: rgba(16, 185, 129, 0.12);
      --error: #ef4444;
      --error-bg: rgba(239, 68, 68, 0.12);
      --warning: #f59e0b;
      --warning-bg: rgba(245, 158, 11, 0.12);
      --text: #f1f5f9;
      --text-muted: #94a3b8;
      --text-dim: #64748b;
      --font-sans: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
      --font-mono: 'JetBrains Mono', ui-monospace, monospace;
    }

    [data-theme="light"] {
      --bg: #f8fafc;
      --bg-panel: #ffffff;
      --bg-card: #ffffff;
      --bg-card-hover: #f1f5f9;
      --border: #e2e8f0;
      --border-highlight: #0284c7;
      --primary: #0284c7;
      --primary-glow: rgba(2, 132, 199, 0.15);
      --indigo: #4f46e5;
      --indigo-glow: rgba(79, 70, 229, 0.12);
      --success: #059669;
      --success-bg: rgba(5, 150, 105, 0.1);
      --error: #dc2626;
      --error-bg: rgba(220, 38, 38, 0.1);
      --warning: #d97706;
      --warning-bg: rgba(217, 119, 6, 0.1);
      --text: #0f172a;
      --text-muted: #475569;
      --text-dim: #64748b;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background-color: var(--bg);
      color: var(--text);
      font-family: var(--font-sans);
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
      overflow-x: hidden;
    }

    /* Container & Layout */
    .app-header {
      background: linear-gradient(180deg, #111928 0%, #0d1321 100%);
      border-bottom: 1px solid var(--border);
      position: sticky;
      top: 0;
      z-index: 50;
      backdrop-filter: blur(12px);
    }
    .header-inner {
      max-width: 1400px;
      margin: 0 auto;
      padding: 0.85rem 1.5rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.85rem 1.5rem;
      flex-wrap: wrap;
    }
    .brand {
      order: 1;
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
      min-width: 0;
      flex-shrink: 0;
      cursor: pointer;
      user-select: none;
      transition: opacity 0.2s ease, transform 0.15s ease;
    }
    .brand:hover {
      opacity: 0.92;
    }
    .brand:active {
      transform: scale(0.985);
    }
    .brand-heading {
      display: inline-flex;
      align-items: center;
      gap: 0.65rem;
    }
    .brand-badge {
      background: linear-gradient(135deg, #00a4e4, #6366f1);
      color: #fff;
      font-weight: 800;
      font-size: 0.78rem;
      line-height: 1;
      padding: 0.35rem 0.6rem;
      border-radius: 5px;
      letter-spacing: 0.05em;
      white-space: nowrap;
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 2px 6px rgba(0, 164, 228, 0.25);
    }
    .brand-title {
      font-size: 1.25rem;
      font-weight: 700;
      line-height: 1.2;
      letter-spacing: -0.02em;
      color: #fff;
      white-space: nowrap;
      margin: 0;
      display: inline-flex;
      align-items: center;
    }
    .brand-subtitle {
      font-size: 0.8rem;
      color: var(--text-muted);
      line-height: 1.35;
      white-space: nowrap;
    }

    /* Nav Tabs */
    .nav-tabs {
      order: 3;
      width: 100%;
      flex-basis: 100%;
      display: flex;
      background: #0d1321;
      padding: 0.35rem;
      border-radius: 10px;
      border: 1px solid var(--border);
      gap: 0.35rem;
      overflow-x: auto;
      white-space: nowrap;
      -webkit-overflow-scrolling: touch;
      scrollbar-width: none;
      box-sizing: border-box;
    }
    .nav-tabs::-webkit-scrollbar {
      display: none;
    }
    .tab-btn {
      flex: 1 1 0;
      justify-content: center;
      text-align: center;
      background: transparent;
      border: none;
      color: var(--text-muted);
      padding: 0.55rem 0.85rem;
      font-family: var(--font-sans);
      font-size: 0.875rem;
      font-weight: 600;
      border-radius: 8px;
      cursor: pointer;
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
      display: flex;
      align-items: center;
      gap: 0.45rem;
      white-space: nowrap;
    }
    .tab-btn:hover {
      color: var(--text);
      background: rgba(255, 255, 255, 0.04);
    }
    .tab-btn.active {
      color: #fff;
      background: #1e293b;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
    }

    /* Header Actions & Theme Toggle Button */
    .header-actions {
      order: 2;
      display: flex;
      align-items: center;
      gap: 0.75rem;
      margin-left: auto;
    }
    .theme-toggle-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      background: #162032;
      border: 1px solid var(--border);
      color: #f1f5f9;
      padding: 0.42rem 0.85rem;
      border-radius: 9999px;
      font-size: 0.825rem;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
      user-select: none;
      white-space: nowrap;
    }
    .theme-toggle-btn:hover {
      border-color: #38bdf8;
      background: #1e293b;
      transform: translateY(-1px);
    }
    .theme-toggle-icon {
      font-size: 1rem;
      line-height: 1;
    }
    .theme-toggle-label {
      font-size: 0.825rem;
      font-weight: 600;
    }

    /* Stats Pill */
    .stats-pill {
      display: none;
      align-items: center;
      gap: 1rem;
      background: #162032;
      border: 1px solid var(--border);
      padding: 0.4rem 0.85rem;
      border-radius: 9999px;
      font-size: 0.825rem;
    }
    .stats-pill.is-active {
      display: flex;
    }
    .stat-item {
      display: flex;
      align-items: center;
      gap: 0.35rem;
    }
    .stat-label { color: var(--text-dim); }
    .stat-label-full { display: inline; }
    .stat-label-short { display: none; }
    .stat-value { font-family: var(--font-mono); font-weight: 600; color: #fff; }

    /* Main Container */
    .main-content {
      max-width: 1400px;
      margin: 0 auto;
      padding: 2rem 1.5rem 5rem;
    }

    .tab-panel {
      display: none;
      animation: fadeIn 0.3s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .tab-panel.active { display: block; }
    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(6px); }
      to { opacity: 1; transform: translateY(0); }
    }

    /* Quiz Header Toolbar & Controls */
    .quiz-controls-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      margin-bottom: 1.25rem;
      flex-wrap: wrap;
      background: var(--bg-panel);
      padding: 0.85rem 1.25rem;
      border-radius: 12px;
      border: 1px solid var(--border);
    }
    .quiz-action-group {
      display: flex;
      align-items: center;
      gap: 0.65rem;
      flex-wrap: wrap;
    }

    /* Sticky Filter & Search Bar */
    .smart-sticky-bar {
      position: sticky;
      top: var(--header-height, 96px);
      z-index: 35;
      background: rgba(13, 21, 34, 0.95);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 0.55rem 0.85rem;
      margin-bottom: 1.5rem;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.35);
    }

    /* Inner Layout of Quiz Sticky Bar */
    .quiz-sticky-inner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      flex-wrap: wrap;
    }
    .quiz-filters {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      flex-wrap: wrap;
    }
    .quiz-sticky-right {
      display: flex;
      align-items: center;
      gap: 0.65rem;
      flex: 1 1 320px;
      max-width: 480px;
    }

    /* Search Input Box with Icon & Clear */
    .search-input-box {
      position: relative;
      display: flex;
      align-items: center;
      flex: 1 1 0%;
      min-width: 0;
      width: auto;
    }
    .search-input-box .search-icon {
      position: absolute;
      left: 0.75rem;
      font-size: 0.85rem;
      color: var(--text-dim);
      pointer-events: none;
      z-index: 2;
    }
    .search-box.sticky-search {
      width: 100%;
      min-width: 0;
      height: 38px;
      padding: 0.45rem 2rem 0.45rem 2.2rem;
      background: #111a2e;
      border: 1px solid #243047;
      border-radius: 8px;
      color: #fff;
      font-family: var(--font-sans);
      font-size: 0.85rem;
      transition: all 0.2s ease;
      box-sizing: border-box;
    }
    .search-box.sticky-search:focus {
      border-color: #38bdf8;
      background: #152238;
      box-shadow: 0 0 12px rgba(56, 189, 248, 0.25);
      outline: none;
    }
    .search-clear-btn {
      position: absolute;
      right: 0.5rem;
      background: rgba(255, 255, 255, 0.12);
      border: none;
      color: #cbd5e1;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.7rem;
      cursor: pointer;
      transition: all 0.2s ease;
      z-index: 2;
    }
    .search-clear-btn:hover {
      background: rgba(255, 255, 255, 0.25);
      color: #fff;
    }
    .palette-quick-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.35rem;
      padding: 0.45rem 0.75rem;
      height: 38px;
      background: #162032;
      border: 1px solid var(--border);
      border-radius: 8px;
      color: #38bdf8;
      font-family: var(--font-sans);
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      transition: all 0.2s ease;
      flex: 0 0 auto;
    }
    .palette-quick-btn:hover {
      background: #1e293b;
      border-color: #38bdf8;
      color: #fff;
    }
    .palette-btn-icon {
      font-size: 0.95rem;
      line-height: 1;
    }
    .palette-btn-text {
      display: inline;
    }

    .filter-group {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .filter-chip {
      background: var(--bg-card);
      border: 1px solid var(--border);
      color: var(--text-muted);
      padding: 0.4rem 0.85rem;
      border-radius: 8px;
      font-size: 0.825rem;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.2s ease;
    }
    .filter-chip:hover { color: #fff; border-color: var(--text-dim); }
    .filter-chip.active {
      background: #00a4e4;
      color: #fff;
      border-color: #00a4e4;
    }

    .search-box {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 0.45rem 0.85rem;
      color: #fff;
      font-family: var(--font-sans);
      font-size: 0.85rem;
      width: 240px;
      transition: border-color 0.2s ease;
    }
    .search-box:focus {
      outline: none;
      border-color: var(--primary);
    }

    /* Mode Switcher Group */
    .mode-switch-group {
      display: flex;
      background: #090e1a;
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 0.25rem;
      gap: 0.25rem;
    }
    .mode-btn {
      background: transparent;
      border: none;
      color: var(--text-muted);
      padding: 0.5rem 0.95rem;
      font-family: var(--font-sans);
      font-size: 0.825rem;
      font-weight: 600;
      border-radius: 8px;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 0.5rem;
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .mode-btn:hover {
      color: #fff;
      background: rgba(255, 255, 255, 0.05);
    }
    .mode-btn.active.exam-mode {
      background: #1e293b;
      color: #38bdf8;
      border: 1px solid #0284c7;
      box-shadow: 0 0 12px rgba(2, 132, 199, 0.25);
    }
    .mode-btn.active.study-mode {
      background: #312e81;
      color: #c7d2fe;
      border: 1px solid #6366f1;
      box-shadow: 0 0 12px rgba(99, 102, 241, 0.25);
    }
    .mode-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--text-dim);
      flex-shrink: 0;
    }
    .mode-btn.active.exam-mode .mode-dot {
      background: #38bdf8;
      box-shadow: 0 0 8px #38bdf8;
    }
    .mode-btn.active.study-mode .mode-dot {
      background: #818cf8;
      box-shadow: 0 0 8px #818cf8;
    }

    /* Question Set Selector Bar */
    .quiz-set-selector {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.75rem 1.25rem;
      border-bottom: 1px solid var(--border);
      background: var(--bg-panel);
    }
    .quiz-set-label {
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--text-muted);
      white-space: nowrap;
      flex-shrink: 0;
    }
    .quiz-set-select-wrap {
      position: relative;
      flex: 1 1 auto;
      max-width: 480px;
      min-width: 0;
    }
    .quiz-set-select {
      width: 100%;
      appearance: none;
      -webkit-appearance: none;
      background: #111a2e;
      color: var(--text);
      border: 1px solid #2a3a54;
      border-radius: 10px;
      padding: 0.55rem 2.25rem 0.55rem 0.85rem;
      font-family: var(--font-sans);
      font-size: 0.85rem;
      font-weight: 600;
      cursor: pointer;
      outline: none;
      text-overflow: ellipsis;
      transition: border-color 0.2s ease, box-shadow 0.2s ease;
    }
    .quiz-set-select:hover {
      border-color: #38bdf8;
    }
    .quiz-set-select:focus {
      border-color: #38bdf8;
      box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.2);
    }
    .quiz-set-select option {
      background: #0f172a;
      color: #f1f5f9;
    }
    .quiz-set-chevron {
      position: absolute;
      right: 0.8rem;
      top: 50%;
      transform: translateY(-50%);
      color: #38bdf8;
      font-size: 0.9rem;
      pointer-events: none;
    }

    /* Per-question toggle button */
    .q-toggle-btn {
      background: #111a2e;
      border: 1px solid var(--border);
      color: #94a3b8;
      font-family: var(--font-sans);
      font-size: 0.775rem;
      font-weight: 600;
      padding: 0.3rem 0.7rem;
      border-radius: 6px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.35rem;
      transition: all 0.2s ease;
      line-height: 1.2;
    }
    .q-toggle-btn:hover {
      color: #38bdf8;
      border-color: #38bdf8;
      background: #1e293b;
    }

    /* Action Buttons (Shuffle / Revert) */
    .action-btn {
      background: #162032;
      border: 1px solid var(--border);
      color: var(--text-muted);
      padding: 0.5rem 0.95rem;
      border-radius: 8px;
      font-family: var(--font-sans);
      font-size: 0.825rem;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 0.45rem;
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .action-btn:hover {
      color: #fff;
      border-color: #3b82f6;
      background: #1e293b;
    }
    .action-btn.shuffle-active {
      background: rgba(245, 158, 11, 0.15);
      border-color: #f59e0b;
      color: #fbbf24;
      box-shadow: 0 0 12px rgba(245, 158, 11, 0.2);
    }
    .action-btn.shuffle-active:hover {
      background: rgba(245, 158, 11, 0.25);
    }

    /* Toast Notification */
    .quiz-toast {
      position: fixed;
      bottom: 2rem;
      left: 50%;
      transform: translateX(-50%) translateY(30px);
      background: #1e293b;
      color: #f8fafc;
      border: 1px solid #3b82f6;
      padding: 0.65rem 1.25rem;
      border-radius: 9999px;
      font-size: 0.85rem;
      font-weight: 600;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6), 0 0 15px rgba(59, 130, 246, 0.3);
      z-index: 9999;
      opacity: 0;
      pointer-events: none;
      transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .quiz-toast.show {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }

    /* Question Cards */
    .questions-grid {
      display: flex;
      flex-direction: column;
      gap: 1.75rem;
    }
    .q-card {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 1.5rem;
      transition: border-color 0.2s ease, box-shadow 0.2s ease;
      position: relative;
    }
    .q-card:hover {
      border-color: #3b82f6;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
    }
    .q-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.65rem;
      margin-bottom: 1rem;
      flex-wrap: wrap;
    }
    .q-meta-tags {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .q-meta-actions {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
      margin-left: auto;
    }
    .q-badge {
      font-size: 0.75rem;
      font-weight: 700;
      font-family: var(--font-mono);
      padding: 0.25rem 0.55rem;
      border-radius: 6px;
      background: #0f172a;
      color: #38bdf8;
      border: 1px solid #1e293b;
    }
    .q-domain-tag {
      font-size: 0.75rem;
      font-weight: 600;
      padding: 0.25rem 0.6rem;
      border-radius: 6px;
      background: rgba(99, 102, 241, 0.15);
      color: #818cf8;
      border: 1px solid rgba(99, 102, 241, 0.3);
    }
    .q-type-tag {
      font-size: 0.75rem;
      font-weight: 600;
      padding: 0.25rem 0.6rem;
      border-radius: 6px;
      background: rgba(245, 158, 11, 0.15);
      color: #fbbf24;
      border: 1px solid rgba(245, 158, 11, 0.3);
    }

    .q-stem {
      font-size: 1.05rem;
      font-weight: 500;
      color: #f8fafc;
      margin-bottom: 1.25rem;
      line-height: 1.6;
    }

    /* Options List */
    .options-list {
      display: flex;
      flex-direction: column;
      gap: 0.65rem;
      margin-bottom: 1.25rem;
    }
    .option-item {
      background: #0d1522;
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 0.85rem 1rem;
      display: flex;
      align-items: flex-start;
      gap: 0.85rem;
      cursor: pointer;
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
      position: relative;
    }
    .option-item:hover {
      background: #152238;
      border-color: #475569;
    }
    .opt-key {
      font-family: var(--font-mono);
      font-weight: 600;
      font-size: 0.85rem;
      background: #1e293b;
      color: #94a3b8;
      width: 26px;
      height: 26px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 6px;
      flex-shrink: 0;
      transition: all 0.2s ease;
    }
    .opt-text {
      font-size: 0.925rem;
      color: #cbd5e1;
      padding-top: 1px;
    }

    /* Option States */
    .option-item.selected-correct {
      background: var(--success-bg) !important;
      border-color: var(--success) !important;
    }
    .option-item.selected-correct .opt-key {
      background: var(--success);
      color: #fff;
    }
    .option-item.selected-correct .opt-text {
      color: #ecfdf5;
      font-weight: 600;
    }

    .option-item.selected-wrong {
      background: var(--error-bg) !important;
      border-color: var(--error) !important;
    }
    .option-item.selected-wrong .opt-key {
      background: var(--error);
      color: #fff;
    }
    .option-item.selected-wrong .opt-text {
      color: #fef2f2;
    }

    .option-item.highlight-correct {
      border-color: var(--success);
      background: rgba(16, 185, 129, 0.08);
    }
    .option-item.highlight-correct .opt-key {
      background: var(--success);
      color: #fff;
    }

    .option-item.selected-neutral {
      background: rgba(56, 189, 248, 0.12) !important;
      border-color: #38bdf8 !important;
    }
    .option-item.selected-neutral .opt-key {
      background: #0284c7;
      color: #fff;
    }
    .option-item.selected-neutral .opt-text {
      color: #e0f2fe;
      font-weight: 600;
    }
    .option-item.locked {
      cursor: default;
    }
    .option-item.locked:hover {
      background: #0d1522;
      border-color: var(--border);
    }

    /* Explanation Drawer */
    .explanation-drawer {
      display: none;
      overflow: hidden;
      margin-top: 1rem;
      background: #0d1522;
      border-radius: 10px;
      border: 1px solid #1e293b;
      padding: 1.25rem;
      animation: expandDrawer 0.3s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .explanation-drawer.revealed { display: block; }
    @keyframes expandDrawer {
      from { opacity: 0; transform: translateY(-4px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .exp-section { margin-bottom: 1rem; }
    .exp-section:last-child { margin-bottom: 0; }
    .exp-title {
      font-size: 0.8rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: 0.4rem;
      display: flex;
      align-items: center;
      gap: 0.4rem;
    }
    .exp-title.correct { color: #34d399; }
    .exp-title.reason { color: #60a5fa; }
    .exp-title.distractor { color: #f87171; }
    .exp-title.trap { color: #fbbf24; }
    .exp-quick-takeaway {
      background: rgba(56, 189, 248, 0.1);
      border: 1px solid rgba(56, 189, 248, 0.35);
      border-left: 4px solid #38bdf8;
      border-radius: 8px;
      padding: 0.7rem 0.9rem;
      margin-bottom: 0.6rem;
    }
    .exp-detail-wrap {
      margin-top: 0.1rem;
    }
    .exp-detail-toggle {
      appearance: none;
      background: none;
      border: none;
      padding: 0.25rem 0;
      margin: 0;
      color: #60a5fa;
      font-family: inherit;
      font-size: 0.84rem;
      font-weight: 600;
      cursor: pointer;
      text-decoration: underline;
      text-underline-offset: 3px;
      transition: color 0.15s ease;
    }
    .exp-detail-toggle:hover {
      color: #93c5fd;
    }
    .exp-detail-body {
      display: none;
      margin-top: 0.85rem;
      padding-top: 0.85rem;
      border-top: 1px solid #1e293b;
    }
    .exp-detail-wrap.expanded .exp-detail-body {
      display: block;
      animation: expandDrawer 0.25s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .exp-quick-text {
      font-size: 0.92rem;
      font-weight: 600;
      color: #f8fafc;
      line-height: 1.5;
    }
    .exp-quick-text .qt-service { color: #34d399; font-weight: 700; }
    .exp-quick-text .qt-distractor { color: #f87171; font-weight: 600; }
    .exp-quick-text .qt-distractor-note { color: #cbd5e1; font-weight: 400; }
    .exp-quick-text .qt-sep { color: #38bdf8; font-weight: 700; margin: 0 0.2rem; }

    .exp-body {
      font-size: 0.885rem;
      color: #cbd5e1;
      line-height: 1.6;
      word-break: break-word;
      overflow-wrap: break-word;
    }
    .exp-body strong {
      color: #f8fafc;
      font-weight: 600;
    }
    .exp-body em {
      color: #e2e8f0;
      font-style: italic;
    }
    .exp-bullet {
      position: relative;
      padding-left: 1.25rem;
      margin-bottom: 0.5rem;
      line-height: 1.6;
      word-break: break-word;
      overflow-wrap: break-word;
    }
    .exp-bullet::before {
      content: "•";
      position: absolute;
      left: 0.15rem;
      top: 0;
      color: var(--primary);
      font-weight: 700;
      font-size: 1.15rem;
      line-height: 1.5;
    }
    .exp-bullet-text {
      display: inline;
      word-break: break-word;
      overflow-wrap: break-word;
    }

    /* Concept Graph Container */
    .graph-container {
      background: #0d1424;
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 1.5rem;
      position: relative;
      overflow: hidden;
    }
    .graph-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 1.5rem;
      flex-wrap: wrap;
      gap: 1rem;
    }
    .graph-legend {
      display: flex;
      gap: 1rem;
      font-size: 0.8rem;
      flex-wrap: wrap;
    }
    .legend-item { display: flex; align-items: center; gap: 0.4rem; }
    .legend-dot { width: 10px; height: 10px; border-radius: 50%; }

    .graph-svg-wrapper {
      width: 100%;
      height: 760px;
      position: relative;
      background: radial-gradient(circle at center, #111d33 0%, #0a0f1d 100%);
      border-radius: 12px;
      overflow: hidden;
      border: 1px solid #1a263c;
    }
    #concept-svg {
      width: 100%;
      height: 100%;
      cursor: grab;
    }
    .graph-edge {
      stroke: #334155;
      stroke-width: 2;
      fill: none;
      transition: stroke 0.3s ease, stroke-width 0.3s ease;
    }
    .graph-edge.active {
      stroke: #00a4e4;
      stroke-width: 3.5;
      stroke-dasharray: 6 3;
      animation: dash 1s linear infinite;
    }
    @keyframes dash {
      to { stroke-dashoffset: -18; }
    }
    .node-group {
      cursor: pointer;
      pointer-events: all;
    }
    .node-group:hover .node-rect {
      stroke: #38bdf8 !important;
      stroke-width: 2.5px !important;
      fill: #1c2b44 !important;
    }
    .node-group:hover .node-text {
      fill: #ffffff !important;
      font-weight: 700 !important;
    }
    .node-group.selected .node-rect {
      stroke: #00a4e4 !important;
      stroke-width: 3.5px !important;
      fill: #1e3a5f !important;
    }
    .node-group.selected .node-text {
      fill: #ffffff !important;
      font-weight: 700 !important;
    }
    .node-rect {
      rx: 8;
      stroke-width: 1.5;
      cursor: pointer;
      pointer-events: all;
      transition: stroke 0.15s ease, fill 0.15s ease;
    }
    .node-text {
      font-family: var(--font-sans);
      font-size: 11px;
      font-weight: 600;
      fill: #f8fafc;
      pointer-events: none;
      text-anchor: middle;
    }

    /* Inspector Floating Drawer for Graph */
    .graph-inspector {
      position: fixed;
      right: 2rem;
      top: 110px;
      width: 400px;
      max-width: calc(100vw - 4rem);
      max-height: calc(100vh - 150px);
      overflow-y: auto;
      background: rgba(13, 21, 37, 0.97);
      border: 1.5px solid #00a4e4;
      border-radius: 14px;
      padding: 1.4rem;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.7), 0 0 25px rgba(0, 164, 228, 0.25);
      display: none;
      z-index: 999;
      backdrop-filter: blur(20px);
      -webkit-backdrop-filter: blur(20px);
      animation: fadeIn 0.2s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .graph-inspector.open {
      display: block;
    }
    .inspector-title-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.6rem;
      margin-bottom: 0.5rem;
      flex-wrap: wrap;
    }
    .inspector-title { font-size: 1.15rem; font-weight: 700; color: #fff; margin-bottom: 0; line-height: 1.3; flex: 1 1 auto; }
    .inspect-doc-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      padding: 0.28rem 0.6rem;
      background: rgba(0, 164, 228, 0.15);
      border: 1px solid rgba(0, 164, 228, 0.45);
      border-radius: 7px;
      color: #38bdf8;
      font-family: var(--font-sans);
      font-size: 0.75rem;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
      white-space: nowrap;
      flex-shrink: 0;
    }
    .inspect-doc-btn:hover {
      background: #00a4e4;
      border-color: #00a4e4;
      color: #ffffff;
      box-shadow: 0 0 14px rgba(0, 164, 228, 0.5);
      transform: translateY(-1px);
    }
    .inspect-doc-btn svg {
      transition: transform 0.2s ease;
      flex-shrink: 0;
    }
    .inspect-doc-btn:hover svg {
      transform: translate(1px, -1px);
    }
    .inspect-doc-callout {
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: rgba(14, 165, 233, 0.08);
      border: 1px solid rgba(14, 165, 233, 0.25);
      border-radius: 8px;
      padding: 0.45rem 0.75rem;
      margin-bottom: 0.85rem;
      cursor: pointer;
      transition: all 0.2s ease;
    }
    .inspect-doc-callout:hover {
      background: rgba(14, 165, 233, 0.2);
      border-color: #38bdf8;
      box-shadow: 0 0 10px rgba(56, 189, 248, 0.25);
      transform: translateY(-1px);
    }
    .inspector-desc { font-size: 0.875rem; color: #cbd5e1; line-height: 1.5; margin-bottom: 0.75rem; }
    .inspector-links-title { font-size: 0.75rem; font-weight: 700; text-transform: uppercase; color: #38bdf8; margin-bottom: 0.5rem; letter-spacing: 0.05em; }
    .inspector-links { list-style: none; font-size: 0.825rem; color: #94a3b8; }
    .inspector-links li { margin-bottom: 0.35rem; }

    /* Target Element Pulse Highlight when navigated from Graph */
    @keyframes targetGlowPulse {
      0% {
        box-shadow: 0 0 0 0 rgba(0, 164, 228, 0.7);
        outline: 2px solid #00a4e4;
        background-color: rgba(0, 164, 228, 0.25);
      }
      50% {
        box-shadow: 0 0 25px 8px rgba(0, 164, 228, 0.6);
        outline: 2.5px solid #38bdf8;
        background-color: rgba(0, 164, 228, 0.35);
      }
      100% {
        box-shadow: 0 0 0 0 rgba(0, 164, 228, 0);
        outline: 2px solid transparent;
        background-color: transparent;
      }
    }
    .doc-target-highlight {
      animation: targetGlowPulse 2.8s cubic-bezier(0.16, 1, 0.3, 1) forwards !important;
      border-radius: 8px !important;
      outline-offset: 3px !important;
      transition: all 0.3s ease;
    }
    .matrix-table tr.doc-target-highlight td {
      background-color: rgba(0, 164, 228, 0.25) !important;
      color: #ffffff !important;
    }

    /* Responsive Table Container */
    .table-container {
      width: 100%;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
      border-radius: 12px;
      border: 1px solid var(--border);
      margin: 1.25rem 0;
      background: var(--bg-card);
    }
    .table-container::-webkit-scrollbar {
      height: 6px;
    }
    .table-container::-webkit-scrollbar-thumb {
      background: #243047;
      border-radius: 9999px;
    }
    .matrix-table {
      width: 100%;
      border-collapse: collapse;
      min-width: 620px;
    }
    .matrix-table th {
      background: #0d1522;
      color: #94a3b8;
      font-size: 0.8rem;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      text-align: left;
      padding: 0.9rem 1.15rem;
      border-bottom: 1px solid var(--border);
    }
    .matrix-table td {
      padding: 0.9rem 1.15rem;
      font-size: 0.875rem;
      border-bottom: 1px solid var(--border);
      color: #e2e8f0;
    }
    .matrix-table tr:hover td { background: #162238; }
    .matrix-table.ste-glossary-table { min-width: 0; }
    
    /* Topic Study Styles */
    .topic-domain-nav {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 0.85rem;
      margin-bottom: 1.5rem;
    }
    .topic-domain-btn {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 1rem 1.15rem;
      text-align: left;
      cursor: pointer;
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
      outline: none;
    }
    .topic-domain-btn:focus {
      outline: none;
    }
    .topic-domain-btn:focus-visible {
      outline: 2px solid #38bdf8;
      outline-offset: 2px;
    }
    .topic-domain-btn:hover {
      background: #1b263b;
      border-color: #3b82f6;
      transform: translateY(-2px);
    }
    @media (hover: none) {
      .topic-domain-btn:hover:not(.active) {
        background: var(--bg-card);
        border-color: var(--border);
        transform: none;
      }
    }
    .topic-domain-btn.active {
      background: linear-gradient(145deg, #162544, #121d33);
      border-color: #00a4e4;
      box-shadow: 0 4px 18px rgba(0, 164, 228, 0.22);
    }
    .topic-domain-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .topic-domain-badge {
      font-size: 0.725rem;
      font-weight: 700;
      text-transform: uppercase;
      padding: 0.2rem 0.5rem;
      border-radius: 6px;
      background: rgba(0, 164, 228, 0.15);
      color: #38bdf8;
      border: 1px solid rgba(0, 164, 228, 0.3);
    }
    .topic-domain-weight {
      font-size: 0.75rem;
      font-family: var(--font-mono);
      font-weight: 700;
      color: #fbbf24;
    }
    .topic-domain-name {
      font-size: 0.9rem;
      font-weight: 600;
      color: #f1f5f9;
      line-height: 1.35;
    }

    .topic-anchor-bar {
      display: flex;
      gap: 0.5rem;
      background: #0d1522;
      padding: 0.5rem;
      border-radius: 10px;
      border: 1px solid var(--border);
      margin-bottom: 2rem;
      overflow-x: auto;
      position: sticky;
      top: 75px;
      z-index: 30;
      backdrop-filter: blur(10px);
    }
    .topic-anchor-btn {
      background: transparent;
      border: none;
      color: var(--text-muted);
      padding: 0.5rem 0.95rem;
      font-family: var(--font-sans);
      font-size: 0.825rem;
      font-weight: 600;
      border-radius: 8px;
      cursor: pointer;
      white-space: nowrap;
      transition: all 0.2s ease;
    }
    .topic-anchor-btn:hover {
      color: #fff;
      background: rgba(255, 255, 255, 0.05);
    }
    .topic-anchor-btn.active {
      color: #38bdf8;
      background: #1e293b;
    }

    .topic-domain-header {
      background: linear-gradient(180deg, #131d31 0%, #0d1522 100%);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 1.5rem 1.75rem;
      margin-bottom: 2rem;
    }
    .topic-domain-title {
      font-size: 1.45rem;
      font-weight: 700;
      color: #fff;
      letter-spacing: -0.02em;
    }

    .topic-section-card {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 2rem;
      margin-bottom: 2.5rem;
      scroll-margin-top: 140px;
    }
    .topic-sec-header {
      margin-bottom: 1.5rem;
      padding-bottom: 1rem;
      border-bottom: 1px solid var(--border);
    }
    .topic-sec-title {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      font-size: 1.25rem;
      font-weight: 700;
      color: #fff;
    }
    .topic-sec-num {
      font-size: 0.75rem;
      font-weight: 700;
      text-transform: uppercase;
      padding: 0.25rem 0.65rem;
      border-radius: 6px;
      background: #0284c7;
      color: #fff;
    }

    /* Theory Content Markdown Styling */
    .theory-content {
      color: #cbd5e1;
      font-size: 0.95rem;
      line-height: 1.7;
    }
    .theory-content h3 {
      font-size: 1.25rem;
      font-weight: 700;
      color: #fff;
      margin: 2rem 0 1rem;
      padding-bottom: 0.5rem;
      border-bottom: 1px solid var(--border);
    }
    .theory-content h3:first-child {
      margin-top: 0;
    }
    .theory-content h4 {
      font-size: 1.05rem;
      font-weight: 600;
      color: #38bdf8;
      margin: 1.5rem 0 0.75rem;
    }
    .theory-content p {
      margin-bottom: 1rem;
    }
    .theory-content ul, .theory-content ol {
      margin-bottom: 1.25rem;
      padding-left: 1.5rem;
    }
    .theory-content li {
      margin-bottom: 0.5rem;
    }
    .theory-content strong {
      color: #f8fafc;
      font-weight: 600;
    }
    .theory-content hr {
      border: 0;
      border-top: 1px solid var(--border);
      margin: 2rem 0;
    }
    .theory-content pre {
      background: #080d18;
      border: 1px solid #1e293b;
      border-radius: 10px;
      padding: 1.25rem;
      overflow-x: auto;
      margin: 1.25rem 0;
      font-family: var(--font-mono);
      font-size: 0.85rem;
      color: #38bdf8;
      line-height: 1.5;
    }
    .theory-content .table-container {
      width: 100%;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
      border-radius: 12px;
      border: 1px solid var(--border);
      margin: 1.5rem 0;
      background: #0d1522;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
    }
    .theory-content .table-container::-webkit-scrollbar {
      height: 6px;
    }
    .theory-content .table-container::-webkit-scrollbar-thumb {
      background: #243047;
      border-radius: 9999px;
    }
    .theory-content table {
      width: 100%;
      border-collapse: collapse;
      min-width: 640px;
      margin: 0;
      background: transparent;
      border: none;
      display: table;
    }
    .theory-content th {
      background: #111a2e;
      color: #94a3b8;
      font-size: 0.8rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      text-align: left;
      padding: 0.9rem 1.15rem;
      border-bottom: 1px solid var(--border);
      white-space: nowrap;
      position: sticky;
      top: 0;
      z-index: 1;
    }
    .theory-content td {
      padding: 0.9rem 1.15rem;
      font-size: 0.875rem;
      border-bottom: 1px solid var(--border);
      color: #e2e8f0;
      vertical-align: top;
      line-height: 1.6;
    }
    .theory-content th:first-child,
    .theory-content td:first-child {
      min-width: 140px;
      font-weight: 600;
      color: #f1f5f9;
    }
    .theory-content tr:last-child td {
      border-bottom: none;
    }
    .theory-content tr:hover td {
      background: #162238;
    }
    .math-tag {
      background: rgba(99, 102, 241, 0.15);
      color: #a5b4fc;
      border: 1px solid rgba(99, 102, 241, 0.3);
      padding: 0.15rem 0.45rem;
      border-radius: 4px;
      font-family: var(--font-mono);
      font-size: 0.85rem;
    }
    .service-tag {
      font-weight: 700;
      color: #38bdf8;
      font-family: var(--font-mono);
      font-size: 0.85rem;
    }
    .trap-tag {
      color: #f87171;
      font-size: 0.85rem;
    }

    /* Floating Back-To-Top Button */
    .back-to-top-btn {
      position: fixed;
      right: 1.5rem;
      bottom: 2rem;
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: #1e293b;
      border: 1px solid #3b82f6;
      color: #fff;
      font-size: 1.1rem;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4), 0 0 10px rgba(59, 130, 246, 0.25);
      z-index: 80;
      opacity: 0;
      pointer-events: none;
      transform: translateY(10px);
      transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .back-to-top-btn.visible {
      opacity: 1;
      pointer-events: auto;
      transform: translateY(0);
    }
    .back-to-top-btn:hover {
      background: #2563eb;
      transform: translateY(-2px);
    }

    /* Mobile Bottom Navigation Bar */
    .bottom-nav-bar {
      display: none;
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      height: 60px;
      background: rgba(13, 21, 34, 0.96);
      backdrop-filter: blur(16px);
      border-top: 1px solid var(--border);
      z-index: 90;
      justify-content: space-around;
      align-items: center;
      padding: 0 0.25rem;
    }
    .bottom-nav-item {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.15rem;
      background: transparent;
      border: none;
      color: var(--text-dim);
      font-family: var(--font-sans);
      font-size: 0.68rem;
      font-weight: 600;
      padding: 0.35rem 0.5rem;
      border-radius: 8px;
      cursor: pointer;
      flex: 1;
      transition: all 0.2s ease;
    }
    .bottom-nav-item .b-icon {
      font-size: 1.1rem;
      line-height: 1;
    }
    .bottom-nav-item.active {
      color: #38bdf8;
    }
    .bottom-nav-item.active .b-icon {
      transform: scale(1.1);
    }

    /* Question Palette Styles */
    .palette-container {
      background: var(--bg-panel);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 1.25rem;
      margin-bottom: 1.75rem;
      animation: fadeIn 0.25s ease;
    }
    .palette-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 1rem;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
    .palette-title {
      font-size: 0.95rem;
      font-weight: 700;
      color: #fff;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .palette-filters {
      display: flex;
      gap: 0.35rem;
      flex-wrap: wrap;
    }
    .palette-filter-btn {
      background: #162032;
      border: 1px solid var(--border);
      color: var(--text-muted);
      padding: 0.25rem 0.6rem;
      border-radius: 6px;
      font-size: 0.75rem;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .palette-filter-btn:hover {
      color: #fff;
      border-color: #475569;
    }
    .palette-filter-btn.active {
      background: #0284c7;
      color: #fff;
      border-color: #0284c7;
    }
    .palette-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(36px, 1fr));
      gap: 0.45rem;
    }
    .palette-pill {
      height: 36px;
      border-radius: 8px;
      background: #111a2e;
      border: 1px solid var(--border);
      color: #94a3b8;
      font-family: var(--font-mono);
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.15s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .palette-pill:hover {
      border-color: #38bdf8;
      color: #fff;
      transform: translateY(-2px);
    }
    .palette-pill.answered {
      background: rgba(56, 189, 248, 0.2);
      border-color: #38bdf8;
      color: #7dd3fc;
    }
    .palette-pill.correct {
      background: rgba(16, 185, 129, 0.2);
      border-color: #10b981;
      color: #34d399;
    }
    .palette-pill.wrong {
      background: rgba(239, 68, 68, 0.2);
      border-color: #ef4444;
      color: #f87171;
    }
    .palette-pill.active-q {
      box-shadow: 0 0 10px #38bdf8;
      border-color: #38bdf8;
      font-weight: 700;
    }

    :root {
      --header-height: 96px;
    }

    /* Sub-tabs for Topic Study */
    .topic-subtab-bar {
      display: flex;
      gap: 0.5rem;
      background: rgba(13, 21, 34, 0.98);
      padding: 0.4rem;
      border-radius: 10px;
      border: 1px solid var(--border);
      margin-bottom: 2rem;
      overflow-x: auto;
      white-space: nowrap;
      -webkit-overflow-scrolling: touch;
      scrollbar-width: none;
      position: sticky;
      top: var(--header-height, 96px);
      z-index: 30;
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
    }
    .topic-subtab-bar::-webkit-scrollbar { display: none; }
    .topic-subtab-btn {
      background: transparent;
      border: none;
      color: var(--text-muted);
      padding: 0.55rem 1rem;
      font-family: var(--font-sans);
      font-size: 0.825rem;
      font-weight: 600;
      border-radius: 8px;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      gap: 0.4rem;
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .topic-subtab-btn:hover {
      color: #fff;
      background: rgba(255, 255, 255, 0.05);
    }
    .topic-subtab-btn.active {
      color: #fff;
      background: #1e293b;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
      border: 1px solid #3b82f6;
    }

    .subtab-text-short {
      display: none;
    }
    .subtab-text-full {
      display: inline;
    }

    /* Table & Search Header Bars */
    .table-header-bar {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      flex-wrap: wrap;
      gap: 1rem;
      margin-bottom: 1.5rem;
    }
    .search-header-group {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .search-header-group .search-box {
      width: 320px;
    }
    .search-count-badge {
      font-size: 0.8rem;
      padding: 0.45rem 0.75rem;
      background: #162032;
      border: 1px solid var(--border);
      border-radius: 9999px;
      color: #38bdf8;
      font-family: var(--font-mono);
      font-weight: 600;
      white-space: nowrap;
      flex-shrink: 0;
    }

    /* Bookmark Button on Question Cards */
    .q-bookmark-btn {
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid var(--border);
      border-radius: 6px;
      color: #94a3b8;
      padding: 0.25rem 0.55rem;
      font-size: 0.95rem;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: all 0.2s ease;
      line-height: 1;
    }
    .q-bookmark-btn:hover {
      background: rgba(245, 158, 11, 0.15);
      border-color: #f59e0b;
      color: #fbbf24;
    }
    .q-bookmark-btn.active {
      background: rgba(245, 158, 11, 0.2);
      border-color: #f59e0b;
      color: #fbbf24;
      box-shadow: 0 0 10px rgba(245, 158, 11, 0.35);
    }

    /* Wrong and Bookmark Filter Chips */
    .filter-chip.filter-wrong-chip {
      border-color: rgba(239, 68, 68, 0.4);
      color: #f87171;
    }
    .filter-chip.filter-wrong-chip:hover {
      border-color: #ef4444;
      background: rgba(239, 68, 68, 0.15);
    }
    .filter-chip.filter-wrong-chip.active {
      background: #ef4444;
      border-color: #ef4444;
      color: #fff;
    }
    .filter-chip.filter-star-chip {
      border-color: rgba(245, 158, 11, 0.4);
      color: #fbbf24;
    }
    .filter-chip.filter-star-chip:hover {
      border-color: #f59e0b;
      background: rgba(245, 158, 11, 0.15);
    }
    .filter-chip.filter-star-chip.active {
      background: #f59e0b;
      border-color: #f59e0b;
      color: #0f172a;
    }

    /* Action Buttons Variations */
    .action-btn.submit-btn {
      background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%);
      color: #fff;
      border-color: #38bdf8;
      box-shadow: 0 0 14px rgba(2, 132, 199, 0.3);
    }
    .action-btn.submit-btn:hover {
      background: linear-gradient(135deg, #0369a1 0%, #075985 100%);
      box-shadow: 0 0 18px rgba(56, 189, 248, 0.45);
    }
    .action-btn.retry-btn {
      background: rgba(239, 68, 68, 0.15);
      border-color: #ef4444;
      color: #fca5a5;
    }
    .action-btn.retry-btn:hover {
      background: rgba(239, 68, 68, 0.25);
      color: #fff;
    }

    /* Reading Time Estimator Pills */
    .reading-time-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      background: rgba(56, 189, 248, 0.1);
      border: 1px solid rgba(56, 189, 248, 0.25);
      color: #38bdf8;
      font-family: var(--font-mono);
      font-size: 0.75rem;
      font-weight: 600;
      padding: 0.2rem 0.55rem;
      border-radius: 9999px;
      white-space: nowrap;
      line-height: 1.2;
    }
    .reading-time-pill.accent {
      background: rgba(245, 158, 11, 0.12);
      border-color: rgba(245, 158, 11, 0.3);
      color: #fbbf24;
    }



    /* Question Audio Player Styles */
    .q-audio-btn {
      background: rgba(56, 189, 248, 0.1);
      border: 1px solid rgba(56, 189, 248, 0.35);
      color: #38bdf8;
      font-family: var(--font-sans);
      font-size: 0.775rem;
      font-weight: 600;
      padding: 0.28rem 0.65rem;
      border-radius: 6px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      transition: all 0.2s ease;
      line-height: 1.2;
    }
    .q-audio-btn:hover {
      background: rgba(56, 189, 248, 0.25);
      border-color: #38bdf8;
      color: #fff;
      box-shadow: 0 0 10px rgba(56, 189, 248, 0.3);
    }
    .q-audio-btn.playing {
      background: #0284c7;
      border-color: #38bdf8;
      color: #fff;
      box-shadow: 0 0 14px rgba(56, 189, 248, 0.5);
      animation: audioPulse 1.2s infinite alternate;
    }
    @keyframes audioPulse {
      from { box-shadow: 0 0 4px rgba(56, 189, 248, 0.3); }
      to { box-shadow: 0 0 16px rgba(56, 189, 248, 0.8); }
    }
    .q-mini-player {
      background: #090e1a;
      border: 1px solid rgba(56, 189, 248, 0.3);
      border-radius: 8px;
      padding: 0.65rem 0.85rem;
      margin-bottom: 1rem;
      animation: expandDrawer 0.25s ease;
    }
    .q-player-controls {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
      margin-bottom: 0.45rem;
    }
    .q-player-btns {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
    }
    .q-player-meta {
      display: inline-flex;
      align-items: center;
      gap: 0.65rem;
    }
    .q-ctrl-btn {
      background: #162032;
      border: 1px solid #334155;
      color: #cbd5e1;
      padding: 0.25rem 0.55rem;
      font-size: 0.75rem;
      font-weight: 600;
      border-radius: 6px;
      cursor: pointer;
      transition: all 0.2s ease;
    }
    .q-ctrl-btn:hover {
      background: #1e293b;
      border-color: #38bdf8;
      color: #fff;
    }
    .q-ctrl-btn.play-pause {
      background: #0284c7;
      border-color: #38bdf8;
      color: #fff;
    }
    .q-player-time {
      font-family: var(--font-mono);
      font-size: 0.75rem;
      color: #38bdf8;
    }
    .q-speed-group {
      display: inline-flex;
      gap: 0.25rem;
      margin-left: auto;
    }
    .q-speed-btn {
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid #334155;
      color: #94a3b8;
      font-family: var(--font-mono);
      font-size: 0.7rem;
      padding: 0.15rem 0.4rem;
      border-radius: 4px;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .q-speed-btn:hover, .q-speed-btn.active {
      background: #0284c7;
      border-color: #38bdf8;
      color: #fff;
    }
    .q-player-slider {
      width: 100%;
      height: 4px;
      background: #1e293b;
      outline: none;
      border-radius: 4px;
      accent-color: #38bdf8;
      cursor: pointer;
    }
    .audio-active-card {
      border-color: #38bdf8 !important;
      box-shadow: 0 0 20px rgba(56, 189, 248, 0.35) !important;
    }

    /* Continuous Playlist Toolbar */
    .playlist-toolbar {
      background: linear-gradient(135deg, #111a2e 0%, #0c1424 100%);
      border: 1px solid rgba(56, 189, 248, 0.35);
      border-radius: 12px;
      padding: 0.85rem 1.25rem;
      margin-bottom: 1.5rem;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 1rem;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.35);
    }
    .playlist-info {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      flex-wrap: wrap;
    }
    .playlist-icon {
      font-size: 1.25rem;
      color: #38bdf8;
    }
    .playlist-title {
      font-size: 0.95rem;
      font-weight: 700;
      color: #fff;
    }
    .playlist-badge {
      font-size: 0.725rem;
      font-family: var(--font-mono);
      background: rgba(56, 189, 248, 0.15);
      border: 1px solid rgba(56, 189, 248, 0.3);
      color: #38bdf8;
      padding: 0.2rem 0.55rem;
      border-radius: 9999px;
      font-weight: 600;
    }
    .playlist-actions {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      flex-wrap: wrap;
    }
    .playlist-btn {
      background: #162032;
      border: 1px solid #334155;
      color: #cbd5e1;
      font-size: 0.8rem;
      font-weight: 600;
      padding: 0.4rem 0.8rem;
      border-radius: 7px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      transition: all 0.2s ease;
    }
    .playlist-btn:hover {
      background: #1e293b;
      border-color: #38bdf8;
      color: #fff;
    }
    .playlist-btn.primary {
      background: #0284c7;
      border-color: #38bdf8;
      color: #fff;
    }
    .playlist-btn.primary:hover {
      background: #0369a1;
      box-shadow: 0 0 10px rgba(56, 189, 248, 0.4);
    }
    .auto-next-label {
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      font-size: 0.8rem;
      color: #94a3b8;
      cursor: pointer;
      user-select: none;
      margin-left: 0.5rem;
    }
    .auto-next-label input[type="checkbox"] {
      accent-color: #38bdf8;
      width: 15px;
      height: 15px;
      cursor: pointer;
    }
    /* Theory Audio Toolbar */
    .theory-audio-toolbar {
      display: flex;
      flex-direction: column;
      gap: 0.65rem;
      background: #090e1a;
      border: 1px solid rgba(56, 189, 248, 0.28);
      border-radius: 10px;
      padding: 0.75rem 1rem;
      margin-bottom: 1.25rem;
      transition: all 0.25s ease;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
    }
    .theory-audio-toolbar.is-playing {
      border-color: #38bdf8;
      box-shadow: 0 0 16px rgba(56, 189, 248, 0.22);
      background: #0d1627;
    }
    .theory-audio-main-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.85rem;
      flex-wrap: wrap;
    }
    .theory-audio-left {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      flex: 1 1 auto;
      min-width: 0;
    }
    .theory-play-btn {
      background: linear-gradient(135deg, #0284c7, #0369a1);
      border: 1px solid #38bdf8;
      color: #fff;
      font-family: var(--font-sans);
      font-size: 0.825rem;
      font-weight: 600;
      border-radius: 7px;
      padding: 0.42rem 0.85rem;
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      cursor: pointer;
      transition: all 0.2s ease;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .theory-play-btn:hover {
      background: linear-gradient(135deg, #0ea5e9, #0284c7);
      box-shadow: 0 0 10px rgba(56, 189, 248, 0.4);
    }
    .theory-time-display {
      font-family: var(--font-mono);
      font-size: 0.825rem;
      color: #94a3b8;
      white-space: nowrap;
    }
    .theory-audio-controls {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      flex-shrink: 0;
    }
    .theory-seek-btns {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
    }
    .theory-ctrl-btn {
      background: #162032;
      border: 1px solid var(--border);
      color: #cbd5e1;
      font-family: var(--font-sans);
      font-size: 0.75rem;
      font-weight: 600;
      border-radius: 6px;
      padding: 0.35rem 0.6rem;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: all 0.15s ease;
      white-space: nowrap;
    }
    .theory-ctrl-btn:hover {
      background: #1e293b;
      border-color: #38bdf8;
      color: #fff;
    }
    .theory-speed-chips {
      display: inline-flex;
      align-items: center;
      gap: 0.2rem;
      background: #0f172a;
      padding: 2px 4px;
      border-radius: 6px;
      border: 1px solid #1e293b;
    }
    .theory-speed-btn {
      background: transparent;
      border: none;
      color: #94a3b8;
      font-family: var(--font-mono);
      font-size: 0.725rem;
      font-weight: 600;
      padding: 0.2rem 0.45rem;
      border-radius: 4px;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .theory-speed-btn:hover {
      color: #fff;
    }
    .theory-speed-btn.active {
      background: #0284c7;
      color: #fff;
    }
    .theory-seek-row {
      width: 100%;
      display: flex;
      align-items: center;
    }
    .theory-seek-slider {
      width: 100%;
      height: 6px;
      accent-color: #38bdf8;
      cursor: pointer;
      border-radius: 4px;
    }

    /* Timed Exam Simulator Widget */
    .exam-timer-widget {
      display: inline-flex;
      align-items: center;
      gap: 0.85rem;
      background: linear-gradient(145deg, #0c1424, #080d19);
      border: 1px solid rgba(56, 189, 248, 0.22);
      border-radius: 10px;
      padding: 0.4rem 0.75rem 0.4rem 0.85rem;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.04);
      transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1);
      box-sizing: border-box;
    }
    .exam-timer-widget.is-running {
      border-color: rgba(56, 189, 248, 0.5);
      box-shadow: 0 0 16px rgba(56, 189, 248, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.06);
    }
    .exam-timer-widget.warning {
      border-color: #f59e0b;
      background: linear-gradient(145deg, rgba(245, 158, 11, 0.12), #0b1324);
      box-shadow: 0 0 16px rgba(245, 158, 11, 0.2);
    }
    .exam-timer-widget.warning .timer-digits {
      color: #fbbf24;
    }
    .exam-timer-widget.danger {
      border-color: #ef4444;
      background: linear-gradient(145deg, rgba(239, 68, 68, 0.16), #0b1324);
      box-shadow: 0 0 20px rgba(239, 68, 68, 0.35);
      animation: timerPulse 1s infinite alternate;
    }
    .exam-timer-widget.danger .timer-digits {
      color: #f87171;
    }
    @keyframes timerPulse {
      from { box-shadow: 0 0 8px rgba(239, 68, 68, 0.25); }
      to { box-shadow: 0 0 22px rgba(239, 68, 68, 0.65); }
    }
    .timer-badge {
      display: inline-flex;
      align-items: center;
      gap: 0.65rem;
    }
    .timer-icon-wrap {
      width: 32px;
      height: 32px;
      border-radius: 8px;
      background: rgba(56, 189, 248, 0.1);
      border: 1px solid rgba(56, 189, 248, 0.25);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1rem;
      flex-shrink: 0;
    }
    .timer-icon {
      line-height: 1;
    }
    .timer-meta-box {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
    }
    .timer-label {
      font-size: 0.65rem;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-dim);
      line-height: 1;
      white-space: nowrap;
    }
    .timer-digits {
      font-family: var(--font-mono);
      font-weight: 700;
      font-size: 1.15rem;
      color: #38bdf8;
      letter-spacing: 0.04em;
      line-height: 1;
    }
    .timer-divider {
      width: 1px;
      height: 24px;
      background: rgba(255, 255, 255, 0.09);
      margin: 0 0.15rem;
      flex-shrink: 0;
    }
    .timer-actions-group {
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      flex-shrink: 0;
    }
    .timer-action-btn {
      background: #131c2e;
      border: 1px solid rgba(255, 255, 255, 0.1);
      color: #cbd5e1;
      cursor: pointer;
      font-family: var(--font-sans);
      font-size: 0.78rem;
      font-weight: 600;
      height: 32px;
      padding: 0 0.75rem;
      border-radius: 7px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.35rem;
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
      white-space: nowrap;
    }
    .timer-action-btn.primary {
      background: linear-gradient(135deg, rgba(2, 132, 199, 0.25), rgba(3, 105, 161, 0.15));
      border: 1px solid rgba(56, 189, 248, 0.4);
      color: #38bdf8;
    }
    .timer-action-btn.primary:hover {
      background: linear-gradient(135deg, #0284c7, #0369a1);
      border-color: #38bdf8;
      color: #fff;
      box-shadow: 0 0 12px rgba(56, 189, 248, 0.35);
      transform: translateY(-1px);
    }
    .timer-action-btn.reset-btn:hover {
      background: #1e293b;
      border-color: rgba(245, 158, 11, 0.5);
      color: #fbbf24;
      transform: translateY(-1px);
    }
    .timer-action-btn:active {
      transform: scale(0.97);
    }

    /* Scoreboard Modal */
    .scoreboard-modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.85);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      z-index: 1000;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      animation: fadeIn 0.25s ease;
    }
    .scoreboard-card {
      background: #0d1525;
      border: 1.5px solid #00a4e4;
      border-radius: 16px;
      width: 100%;
      max-width: 640px;
      max-height: 90vh;
      overflow-y: auto;
      box-shadow: 0 25px 60px rgba(0, 0, 0, 0.8), 0 0 35px rgba(0, 164, 228, 0.3);
      padding: 1.75rem;
      position: relative;
    }
    .scoreboard-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      margin-bottom: 1.25rem;
      border-bottom: 1px solid var(--border);
      padding-bottom: 0.85rem;
    }
    .scoreboard-title {
      font-size: 1.1rem;
      font-weight: 700;
      color: #fff;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .modal-close-btn {
      width: 32px;
      height: 32px;
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: #131d31;
      color: var(--text-muted);
      font-size: 0.95rem;
      line-height: 1;
      cursor: pointer;
      transition: all 0.2s ease;
    }
    .modal-close-btn:hover {
      background: rgba(239, 68, 68, 0.15);
      border-color: #ef4444;
      color: #f87171;
    }
    .score-hero {
      text-align: center;
      padding: 1.25rem;
      border-radius: 12px;
      margin-bottom: 1.5rem;
      background: #111a2e;
      border: 1px solid var(--border);
    }
    .score-badge {
      display: inline-block;
      font-size: 0.875rem;
      font-weight: 700;
      padding: 0.35rem 1rem;
      border-radius: 9999px;
      margin-bottom: 0.85rem;
      letter-spacing: 0.05em;
    }
    .score-badge.pass {
      background: rgba(16, 185, 129, 0.2);
      color: #34d399;
      border: 1px solid #10b981;
    }
    .score-badge.fail {
      background: rgba(239, 68, 68, 0.2);
      color: #f87171;
      border: 1px solid #ef4444;
    }
    .score-val {
      font-family: var(--font-mono);
      font-size: 2.75rem;
      font-weight: 800;
      color: #fff;
      line-height: 1;
      margin-bottom: 0.45rem;
    }
    .score-val span {
      font-size: 1.25rem;
      color: var(--text-dim);
      font-weight: 600;
    }
    .score-desc {
      font-size: 0.85rem;
      color: #cbd5e1;
      max-width: 480px;
      margin: 0 auto;
      line-height: 1.5;
    }
    .score-stats-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 0.75rem;
      margin-bottom: 1.5rem;
    }
    .score-stat-box {
      background: #131d31;
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 0.75rem 0.5rem;
      text-align: center;
    }
    .score-stat-box .num {
      font-family: var(--font-mono);
      font-size: 1.25rem;
      font-weight: 700;
    }
    .score-stat-box .num.correct { color: #34d399; }
    .score-stat-box .num.wrong { color: #f87171; }
    .score-stat-box .num.unattempted { color: #94a3b8; }
    .score-stat-box .num.elapsed { color: #38bdf8; }
    .score-stat-box .label {
      font-size: 0.75rem;
      color: var(--text-dim);
      margin-top: 0.2rem;
    }
    .domain-bars-header {
      font-size: 0.875rem;
      font-weight: 700;
      color: #fff;
      margin-bottom: 0.75rem;
    }
    .domain-bar-row {
      margin-bottom: 0.75rem;
    }
    .domain-bar-meta {
      display: flex;
      justify-content: space-between;
      font-size: 0.8rem;
      color: #cbd5e1;
      margin-bottom: 0.25rem;
    }
    .domain-progress-track {
      width: 100%;
      height: 8px;
      background: #1e293b;
      border-radius: 9999px;
      overflow: hidden;
    }
    .domain-progress-fill {
      height: 100%;
      border-radius: 9999px;
      transition: width 0.6s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .modal-actions {
      display: flex;
      gap: 0.65rem;
      margin-top: 1.5rem;
      flex-wrap: wrap;
    }
    .modal-btn {
      flex: 1 1 160px;
      padding: 0.65rem 1rem;
      font-size: 0.825rem;
      font-weight: 600;
      border-radius: 8px;
      cursor: pointer;
      text-align: center;
      transition: all 0.2s ease;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.4rem;
    }
    .modal-btn.primary {
      background: #00a4e4;
      color: #fff;
      border: 1px solid #00a4e4;
    }
    .modal-btn.primary:hover {
      background: #0284c7;
    }
    .modal-btn.secondary {
      background: #1e293b;
      color: #cbd5e1;
      border: 1px solid var(--border);
    }
    .modal-btn.secondary:hover {
      background: #27354f;
      color: #fff;
    }

    /* Cram Sheet (Cheat Sheet) Styles */
    .cram-header {
      background: linear-gradient(180deg, #131d31 0%, #0d1522 100%);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 1.35rem 1.6rem;
      margin-bottom: 1.5rem;
    }
    .cram-header-top {
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
      margin-bottom: 0.45rem;
    }
    .cram-badge-group {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
    }
    .cram-badge {
      background: rgba(245, 158, 11, 0.15);
      border: 1px solid rgba(245, 158, 11, 0.35);
      color: #fbbf24;
      font-size: 0.72rem;
      font-weight: 700;
      letter-spacing: 0.05em;
      padding: 0.2rem 0.55rem;
      border-radius: 6px;
      line-height: 1;
    }
    .cram-title {
      font-size: 1.35rem;
      font-weight: 700;
      color: #fff;
      line-height: 1.3;
      margin: 0;
    }
    .cram-subtitle {
      font-size: 0.85rem;
      color: var(--text-muted);
      line-height: 1.5;
    }
    .cram-filters {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
      margin-top: 1rem;
    }
    .cram-filter-chip {
      background: #162032;
      border: 1px solid var(--border);
      color: var(--text-muted);
      padding: 0.35rem 0.85rem;
      border-radius: 8px;
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s ease;
    }
    .cram-filter-chip:hover {
      color: #fff;
      border-color: #38bdf8;
    }
    .cram-filter-chip.active {
      background: #00a4e4;
      color: #fff;
      border-color: #00a4e4;
    }
    .cram-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
      gap: 1.25rem;
      margin-bottom: 2rem;
    }
    .cram-card {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 1.25rem;
      display: flex;
      flex-direction: column;
      transition: border-color 0.2s ease, box-shadow 0.2s ease;
    }
    .cram-card:hover {
      border-color: #00a4e4;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
    }
    .cram-card-header {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      padding-bottom: 0.75rem;
      margin-bottom: 0.85rem;
    }
    .cram-card-title {
      font-size: 1rem;
      font-weight: 700;
      color: #fff;
    }
    .cram-rule-item {
      background: #0d1424;
      border: 1px solid #1a253a;
      border-radius: 8px;
      padding: 0.75rem 0.85rem;
      margin-bottom: 0.65rem;
      transition: background 0.15s ease;
    }
    .cram-rule-item:last-child {
      margin-bottom: 0;
    }
    .cram-rule-item:hover {
      background: #111b2f;
      border-color: #24344f;
    }
    .cram-trigger {
      font-size: 0.825rem;
      color: #cbd5e1;
      margin-bottom: 0.35rem;
      line-height: 1.45;
    }
    .cram-trigger strong {
      color: #f1f5f9;
    }
    .cram-result {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .cram-service {
      font-family: var(--font-mono);
      font-weight: 700;
      font-size: 0.85rem;
      color: #38bdf8;
      background: rgba(56, 189, 248, 0.12);
      border: 1px solid rgba(56, 189, 248, 0.3);
      padding: 0.2rem 0.55rem;
      border-radius: 6px;
    }
    .cram-trap-warn {
      font-size: 0.75rem;
      color: #f87171;
      background: rgba(239, 68, 68, 0.1);
      padding: 0.15rem 0.45rem;
      border-radius: 4px;
      border: 1px solid rgba(239, 68, 68, 0.25);
    }

    /* Subtab Navigation Switcher */
    .view-subtabs-group {
      display: flex;
      gap: 0.5rem;
      margin-bottom: 1.25rem;
      background: #090f1d;
      padding: 0.35rem;
      border-radius: 10px;
      border: 1px solid var(--border);
      flex-wrap: wrap;
    }
    .view-subtab-btn {
      flex: 1 1 180px;
      background: transparent;
      border: 1px solid transparent;
      color: var(--text-muted);
      padding: 0.55rem 1rem;
      border-radius: 8px;
      font-family: var(--font-sans);
      font-size: 0.85rem;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.45rem;
      transition: all 0.2s ease;
    }
    .view-subtab-btn:hover {
      color: #fff;
      background: rgba(255, 255, 255, 0.04);
    }
    .view-subtab-btn.active {
      background: #1e293b;
      color: #38bdf8;
      border-color: #0284c7;
      box-shadow: 0 0 12px rgba(2, 132, 199, 0.25);
    }

    /* Confusing Pairs Hub (Versus Cards) */
    .versus-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(460px, 1fr));
      gap: 1.25rem;
      margin-bottom: 2rem;
    }
    .versus-card {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 1.25rem;
      display: flex;
      flex-direction: column;
      gap: 0.95rem;
      transition: border-color 0.2s ease, box-shadow 0.2s ease;
    }
    .versus-card:hover {
      border-color: #38bdf8;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
    }
    .versus-card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      padding-bottom: 0.65rem;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .versus-title {
      font-size: 1.05rem;
      font-weight: 700;
      color: #fff;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .versus-badge {
      font-size: 0.72rem;
      font-weight: 700;
      padding: 0.2rem 0.55rem;
      border-radius: 9999px;
      background: rgba(245, 158, 11, 0.15);
      color: #fbbf24;
      border: 1px solid rgba(245, 158, 11, 0.3);
      letter-spacing: 0.03em;
    }
    .versus-cols {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.85rem;
    }
    .versus-col {
      background: #0a0f1d;
      border: 1px solid #1a253a;
      border-radius: 10px;
      padding: 0.85rem;
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
    }
    .versus-col.service-a {
      border-top: 3px solid #38bdf8;
    }
    .versus-col.service-b {
      border-top: 3px solid #a855f7;
    }
    .versus-svc-name {
      font-family: var(--font-mono);
      font-weight: 700;
      font-size: 0.95rem;
    }
    .versus-col.service-a .versus-svc-name { color: #38bdf8; }
    .versus-col.service-b .versus-svc-name { color: #c084fc; }
    .versus-svc-desc {
      font-size: 0.8rem;
      color: #cbd5e1;
      line-height: 1.45;
    }
    .versus-triggers {
      font-size: 0.78rem;
      color: #fbbf24;
      background: rgba(245, 158, 11, 0.08);
      border: 1px solid rgba(245, 158, 11, 0.2);
      padding: 0.35rem 0.55rem;
      border-radius: 6px;
      line-height: 1.4;
    }
    .versus-difference-box {
      background: #0d1525;
      border: 1px solid #1e293b;
      border-radius: 8px;
      padding: 0.75rem 0.85rem;
      font-size: 0.825rem;
      line-height: 1.5;
      color: #e2e8f0;
    }
    .versus-difference-box strong {
      color: #38bdf8;
    }
    .versus-trap-box {
      background: rgba(239, 68, 68, 0.08);
      border: 1px solid rgba(239, 68, 68, 0.25);
      border-radius: 8px;
      padding: 0.65rem 0.85rem;
      font-size: 0.8rem;
      color: #fca5a5;
      line-height: 1.45;
    }

    /* 3D Interactive Flashcard Deck */
    .flashcard-wrapper {
      max-width: 680px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }
    .fc-toolbar {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      background: #0d1424;
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 1rem;
    }
    .fc-meta-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .fc-counter {
      font-family: var(--font-mono);
      font-size: 0.875rem;
      font-weight: 700;
      color: #38bdf8;
    }
    .fc-mastery-badge {
      font-size: 0.8rem;
      font-weight: 600;
      color: #34d399;
      background: rgba(16, 185, 129, 0.15);
      border: 1px solid rgba(16, 185, 129, 0.3);
      padding: 0.25rem 0.65rem;
      border-radius: 9999px;
    }
    .fc-progress-track {
      width: 100%;
      height: 6px;
      background: #1e293b;
      border-radius: 9999px;
      overflow: hidden;
    }
    .fc-progress-fill {
      height: 100%;
      background: linear-gradient(90deg, #0284c7, #10b981);
      border-radius: 9999px;
      transition: width 0.3s ease;
    }
    .fc-scene {
      perspective: 1200px;
      width: 100%;
      min-height: 380px;
      cursor: pointer;
      user-select: none;
    }
    .fc-card {
      width: 100%;
      min-height: 380px;
      position: relative;
      transform-style: preserve-3d;
      transition: transform 0.55s cubic-bezier(0.4, 0, 0.2, 1);
      border-radius: 16px;
    }
    .fc-card.is-flipped {
      transform: rotateY(180deg);
    }
    .fc-face {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      backface-visibility: hidden;
      -webkit-backface-visibility: hidden;
      border-radius: 16px;
      padding: 2rem 1.75rem;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      box-sizing: border-box;
      box-shadow: 0 12px 36px rgba(0, 0, 0, 0.5);
    }
    .fc-front {
      background: linear-gradient(145deg, #111b2e 0%, #0a1120 100%);
      border: 2px solid #1e293b;
      text-align: center;
      align-items: center;
    }
    .fc-front:hover {
      border-color: #38bdf8;
    }
    .fc-back {
      background: linear-gradient(145deg, #0e172a 0%, #070d18 100%);
      border: 2px solid #0284c7;
      transform: rotateY(180deg);
      text-align: left;
      overflow-y: auto;
    }
    .fc-front-term {
      font-size: 1.75rem;
      font-weight: 800;
      color: #fff;
      margin: 1.25rem 0 0.5rem 0;
      line-height: 1.3;
    }
    .fc-front-hint {
      font-size: 0.85rem;
      color: var(--text-muted);
      line-height: 1.5;
      max-width: 440px;
    }
    .fc-flip-indicator {
      font-size: 0.78rem;
      color: #38bdf8;
      background: rgba(56, 189, 248, 0.1);
      border: 1px solid rgba(56, 189, 248, 0.25);
      padding: 0.35rem 0.85rem;
      border-radius: 9999px;
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
    }
    .fc-back-title {
      font-size: 1.15rem;
      font-weight: 700;
      color: #fff;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      padding-bottom: 0.5rem;
      margin-bottom: 0.75rem;
    }
    .fc-back-definition {
      font-family: var(--font-mono);
      font-size: 0.88rem;
      color: #38bdf8;
      background: rgba(2, 132, 199, 0.1);
      border-left: 3px solid #0284c7;
      padding: 0.6rem 0.85rem;
      border-radius: 0 8px 8px 0;
      margin-bottom: 0.75rem;
      line-height: 1.5;
    }
    .fc-back-section {
      margin-bottom: 0.65rem;
    }
    .fc-back-section-label {
      font-size: 0.72rem;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-dim);
      margin-bottom: 0.2rem;
      font-weight: 600;
    }
    .fc-back-keywords {
      font-size: 0.85rem;
      color: #fbbf24;
      font-weight: 500;
    }
    .fc-back-note {
      font-size: 0.85rem;
      color: #cbd5e1;
      line-height: 1.45;
    }
    .fc-controls-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .fc-nav-btn {
      background: #162032;
      border: 1px solid var(--border);
      color: #fff;
      padding: 0.55rem 1rem;
      border-radius: 8px;
      font-family: var(--font-sans);
      font-size: 0.85rem;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      transition: all 0.2s ease;
      min-height: 40px;
    }
    .fc-nav-btn:hover {
      background: #1e293b;
      border-color: #38bdf8;
    }
    .fc-master-btn {
      flex: 1 1 140px;
      background: rgba(16, 185, 129, 0.15);
      border: 1px solid #10b981;
      color: #34d399;
      padding: 0.55rem 0.85rem;
      border-radius: 8px;
      font-family: var(--font-sans);
      font-size: 0.85rem;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.4rem;
      transition: all 0.2s ease;
      min-height: 40px;
    }
    .fc-master-btn:hover {
      background: rgba(16, 185, 129, 0.25);
      box-shadow: 0 0 12px rgba(16, 185, 129, 0.3);
    }
    .fc-master-btn.mastered {
      background: #10b981;
      color: #fff;
    }

    .section-title-heading {
      font-size: 1.25rem;
      font-weight: 700;
      color: #fff;
      margin-bottom: 0.35rem;
    }
    .ste-term-name {
      color: #fff;
      font-size: 0.95rem;
    }
    .ste-def-cell {
      color: #38bdf8;
      font-family: var(--font-mono);
      font-size: 0.85rem;
      line-height: 1.5;
    }
    .ste-kw-cell {
      color: #fbbf24;
      font-size: 0.85rem;
    }
    .ste-note-cell {
      color: #cbd5e1;
      font-size: 0.85rem;
    }

    /* ==================== LIGHT MODE THEME OVERRIDES ==================== */
    [data-theme="light"] body {
      background-color: var(--bg);
      color: var(--text);
    }

    [data-theme="light"] .app-header {
      background: rgba(255, 255, 255, 0.96);
      border-bottom: 1px solid #e2e8f0;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.05);
    }
    [data-theme="light"] .brand-title { color: #0f172a; }
    [data-theme="light"] .brand-badge { background: #0284c7; color: #ffffff; }
    [data-theme="light"] .brand-subtitle { color: #64748b; }

    [data-theme="light"] .theme-toggle-btn {
      background: #ffffff;
      border-color: #cbd5e1;
      color: #0f172a;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    }
    [data-theme="light"] .theme-toggle-btn:hover {
      border-color: #0284c7;
      background: #f8fafc;
    }

    [data-theme="light"] .nav-tabs {
      background: #f1f5f9;
      border-color: #e2e8f0;
    }
    [data-theme="light"] .tab-btn { color: #475569; }
    [data-theme="light"] .tab-btn:hover { color: #0f172a; background: rgba(0, 0, 0, 0.04); }
    [data-theme="light"] .tab-btn.active {
      color: #0284c7;
      background: #ffffff;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
    }

    [data-theme="light"] .stats-pill {
      background: #ffffff;
      border-color: #e2e8f0;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    }
    [data-theme="light"] .stat-label { color: #64748b; }
    [data-theme="light"] .stat-value { color: #0f172a; }

    [data-theme="light"] .smart-sticky-bar {
      background: rgba(255, 255, 255, 0.94);
      border-color: #e2e8f0;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.06);
    }

    [data-theme="light"] .topic-domain-header {
      background: #ffffff !important;
      border-color: #e2e8f0 !important;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04) !important;
    }
    [data-theme="light"] .topic-domain-title {
      color: #0f172a !important;
    }

    [data-theme="light"] .topic-subtab-bar {
      background: rgba(255, 255, 255, 0.96) !important;
      border-color: #e2e8f0 !important;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04) !important;
    }
    [data-theme="light"] .topic-subtab-btn { color: #475569 !important; }
    [data-theme="light"] .topic-subtab-btn:hover { color: #0f172a !important; background: rgba(0, 0, 0, 0.04) !important; }
    [data-theme="light"] .topic-subtab-btn.active {
      color: #0284c7 !important;
      background: #ffffff !important;
      border-color: #cbd5e1 !important;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08) !important;
    }
    [data-theme="light"] .reading-time-pill {
      background: #f1f5f9;
      color: #0369a1;
      border-color: #cbd5e1;
    }
    [data-theme="light"] .reading-time-pill.accent {
      background: #fef3c7 !important;
      color: #b45309 !important;
      border-color: #fde68a !important;
    }

    [data-theme="light"] .search-box {
      background: #ffffff;
      border-color: #cbd5e1;
      color: #0f172a;
    }
    [data-theme="light"] .search-box::placeholder { color: #94a3b8; }
    [data-theme="light"] .search-box:focus {
      border-color: #0284c7;
      box-shadow: 0 0 0 3px rgba(2, 132, 199, 0.15);
    }
    [data-theme="light"] .search-count-badge {
      background: #f1f5f9;
      color: #475569;
      border-color: #cbd5e1;
    }
    [data-theme="light"] .search-clear-btn { color: #94a3b8; }
    [data-theme="light"] .search-clear-btn:hover { color: #0f172a; }

    [data-theme="light"] .filter-chip {
      background: #f1f5f9;
      border-color: #e2e8f0;
      color: #475569;
    }
    [data-theme="light"] .filter-chip:hover {
      background: #e2e8f0;
      color: #0f172a;
    }
    [data-theme="light"] .filter-chip.active {
      background: #0284c7;
      border-color: #0284c7;
      color: #ffffff;
    }
    [data-theme="light"] .filter-chip.badge-wrong,
    [data-theme="light"] .filter-chip.filter-wrong-chip {
      background: #fee2e2 !important;
      color: #b91c1c !important;
      border-color: #fca5a5 !important;
    }
    [data-theme="light"] .filter-chip.filter-wrong-chip:hover {
      background: #fecaca !important;
      color: #991b1b !important;
    }
    [data-theme="light"] .filter-chip.filter-wrong-chip.active {
      background: #dc2626 !important;
      border-color: #dc2626 !important;
      color: #ffffff !important;
    }
    [data-theme="light"] .filter-chip.filter-star-chip {
      background: #fef3c7 !important;
      color: #b45309 !important;
      border-color: #fde68a !important;
    }
    [data-theme="light"] .filter-chip.filter-star-chip:hover {
      background: #fde68a !important;
      color: #92400e !important;
    }
    [data-theme="light"] .filter-chip.filter-star-chip.active {
      background: #d97706 !important;
      border-color: #d97706 !important;
      color: #ffffff !important;
    }
    [data-theme="light"] .cram-filter-chip {
      background: #f1f5f9 !important;
      border-color: #e2e8f0 !important;
      color: #475569 !important;
    }
    [data-theme="light"] .cram-filter-chip:hover {
      background: #e2e8f0 !important;
      color: #0f172a !important;
      border-color: #cbd5e1 !important;
    }
    [data-theme="light"] .cram-filter-chip.active {
      background: #0284c7 !important;
      border-color: #0284c7 !important;
      color: #ffffff !important;
    }
    [data-theme="light"] .mode-switch-group {
      background: #f1f5f9 !important;
      border-color: #e2e8f0 !important;
    }
    [data-theme="light"] .mode-btn {
      color: #475569 !important;
    }
    [data-theme="light"] .mode-btn:hover {
      color: #0f172a !important;
      background: rgba(0, 0, 0, 0.04) !important;
    }
    [data-theme="light"] .mode-btn.active.exam-mode {
      background: #ffffff !important;
      color: #0284c7 !important;
      border-color: #bae6fd !important;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08) !important;
    }
    [data-theme="light"] .mode-btn.active.study-mode {
      background: #ffffff !important;
      color: #059669 !important;
      border-color: #a7f3d0 !important;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08) !important;
    }

    [data-theme="light"] .topic-domain-btn {
      background: #ffffff;
      border-color: #e2e8f0;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.04);
    }
    [data-theme="light"] .topic-domain-btn:hover:not(.active) {
      border-color: #0284c7;
      background: #f8fafc;
    }
    [data-theme="light"] .topic-domain-btn.active {
      background: #f0f9ff;
      border-color: #0284c7;
      box-shadow: 0 4px 12px rgba(2, 132, 199, 0.12);
    }
    [data-theme="light"] .topic-domain-name { color: #0f172a; }
    [data-theme="light"] .topic-domain-weight {
      background: #f1f5f9;
      color: #0369a1;
    }

    [data-theme="light"] .topic-section-card {
      background: #ffffff;
      border-color: #e2e8f0;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
    }
    [data-theme="light"] .topic-sec-header {
      border-bottom-color: #e2e8f0;
    }
    [data-theme="light"] .topic-sec-title { color: #0f172a; }

    [data-theme="light"] .theory-content { color: #334155; }
    [data-theme="light"] .theory-content h3 {
      color: #0f172a;
      border-bottom-color: #e2e8f0;
    }
    [data-theme="light"] .theory-content h4 { color: #0284c7; }
    [data-theme="light"] .theory-content strong { color: #0f172a; }
    [data-theme="light"] .theory-content pre {
      background: #f8fafc;
      border-color: #cbd5e1;
      color: #0369a1;
    }
    [data-theme="light"] .theory-content code:not(pre code) {
      background: #f1f5f9;
      border-color: #e2e8f0;
      color: #0284c7;
    }
    [data-theme="light"] .math-tag {
      background: rgba(2, 132, 199, 0.08);
      color: #0284c7;
      border-color: rgba(2, 132, 199, 0.25);
    }
    [data-theme="light"] .theory-content .table-container,
    [data-theme="light"] .table-container {
      background: #ffffff;
      border-color: #e2e8f0;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
    }
    [data-theme="light"] .theory-content th,
    [data-theme="light"] .matrix-table th {
      background: #f8fafc;
      color: #475569;
      border-bottom-color: #e2e8f0;
    }
    [data-theme="light"] .theory-content td,
    [data-theme="light"] .matrix-table td {
      color: #1e293b;
      border-bottom-color: #e2e8f0;
    }
    [data-theme="light"] .theory-content th:first-child,
    [data-theme="light"] .theory-content td:first-child {
      color: #0f172a;
    }
    [data-theme="light"] .theory-content tr:hover td,
    [data-theme="light"] .matrix-table tr:hover td {
      background: #f8fafc;
    }

    [data-theme="light"] .q-card {
      background: #ffffff;
      border-color: #e2e8f0;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
    }
    [data-theme="light"] .q-card:hover {
      border-color: #0284c7;
      box-shadow: 0 6px 18px rgba(2, 132, 199, 0.1);
    }
    [data-theme="light"] .q-badge {
      background: #f1f5f9;
      color: #0284c7;
      border-color: #cbd5e1;
    }
    [data-theme="light"] .q-domain-tag {
      background: #e0e7ff !important;
      color: #4338ca !important;
      border-color: #c7d2fe !important;
    }
    [data-theme="light"] .q-type-tag {
      background: #fef3c7 !important;
      color: #b45309 !important;
      border-color: #fde68a !important;
    }
    [data-theme="light"] .q-stem { color: #0f172a; }
    [data-theme="light"] .option-item {
      background: #f8fafc;
      border-color: #e2e8f0;
    }
    [data-theme="light"] .option-item:hover {
      background: #f1f5f9;
      border-color: #cbd5e1;
    }
    [data-theme="light"] .opt-key {
      background: #e2e8f0;
      color: #334155;
    }
    [data-theme="light"] .opt-text { color: #1e293b; }

    /* Light Mode Option State Contrast Fix */
    [data-theme="light"] .option-item.selected-correct {
      background: #dcfce7 !important;
      border-color: #16a34a !important;
    }
    [data-theme="light"] .option-item.selected-correct .opt-key {
      background: #16a34a !important;
      color: #ffffff !important;
    }
    [data-theme="light"] .option-item.selected-correct .opt-text {
      color: #065f46 !important;
      font-weight: 600;
    }
    [data-theme="light"] .option-item.selected-wrong {
      background: #fee2e2 !important;
      border-color: #dc2626 !important;
    }
    [data-theme="light"] .option-item.selected-wrong .opt-key {
      background: #dc2626 !important;
      color: #ffffff !important;
    }
    [data-theme="light"] .option-item.selected-wrong .opt-text {
      color: #991b1b !important;
      font-weight: 600;
    }
    [data-theme="light"] .option-item.highlight-correct {
      background: #f0fdf4 !important;
      border-color: #22c55e !important;
    }
    [data-theme="light"] .option-item.highlight-correct .opt-key {
      background: #22c55e !important;
      color: #ffffff !important;
    }
    [data-theme="light"] .option-item.highlight-correct .opt-text {
      color: #065f46 !important;
      font-weight: 600;
    }
    [data-theme="light"] .option-item.selected-neutral {
      background: #e0f2fe !important;
      border-color: #0284c7 !important;
    }
    [data-theme="light"] .option-item.selected-neutral .opt-key {
      background: #0284c7 !important;
      color: #ffffff !important;
    }
    [data-theme="light"] .option-item.selected-neutral .opt-text {
      color: #0c4a6e !important;
      font-weight: 600;
    }
    [data-theme="light"] .option-item.locked:hover {
      background: #f8fafc;
      border-color: #e2e8f0;
    }

    [data-theme="light"] .explanation-drawer {
      background: #f8fafc;
      border-color: #e2e8f0;
    }
    [data-theme="light"] .exp-body { color: #334155; }
    [data-theme="light"] .exp-body strong { color: #0f172a; }
    [data-theme="light"] .exp-body em { color: #1e293b; }
    [data-theme="light"] .exp-quick-takeaway {
      background: #f0f9ff;
      border-color: #bae6fd;
      border-left-color: #0284c7;
    }
    [data-theme="light"] .exp-quick-text { color: #0f172a; }
    [data-theme="light"] .exp-quick-text .qt-service { color: #059669; }
    [data-theme="light"] .exp-quick-text .qt-distractor { color: #dc2626; }
    [data-theme="light"] .exp-quick-text .qt-distractor-note { color: #475569; font-weight: 400; }
    [data-theme="light"] .exp-quick-text .qt-sep { color: #0284c7; }
    [data-theme="light"] .exp-detail-toggle { color: #0284c7; }
    [data-theme="light"] .exp-detail-toggle:hover { color: #0369a1; }
    [data-theme="light"] .exp-detail-body { border-top-color: #e2e8f0; }

    [data-theme="light"] .playlist-toolbar {
      background: #ffffff !important;
      border-color: #e2e8f0 !important;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04) !important;
    }
    [data-theme="light"] .playlist-title {
      color: #0f172a !important;
    }
    [data-theme="light"] .playlist-badge {
      background: #f0f9ff !important;
      border-color: #bae6fd !important;
      color: #0284c7 !important;
    }
    [data-theme="light"] .playlist-btn {
      background: #f8fafc !important;
      border-color: #cbd5e1 !important;
      color: #334155 !important;
    }
    [data-theme="light"] .playlist-btn:hover {
      background: #f1f5f9 !important;
      border-color: #0284c7 !important;
      color: #0f172a !important;
    }
    [data-theme="light"] .playlist-btn.primary {
      background: #0284c7 !important;
      border-color: #0284c7 !important;
      color: #ffffff !important;
    }
    [data-theme="light"] .auto-next-label {
      color: #475569 !important;
    }

    [data-theme="light"] .exam-timer-widget {
      background: #f8fafc !important;
      border: 1px solid #cbd5e1 !important;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.05) !important;
    }
    [data-theme="light"] .exam-timer-widget.warning {
      background: #fffbeb !important;
      border-color: #f59e0b !important;
    }
    [data-theme="light"] .exam-timer-widget.danger {
      background: #fef2f2 !important;
      border-color: #ef4444 !important;
    }
    [data-theme="light"] .timer-digits {
      color: #0284c7 !important;
    }
    [data-theme="light"] .timer-action-btn {
      background: #ffffff !important;
      border-color: #cbd5e1 !important;
      color: #334155 !important;
    }
    [data-theme="light"] .timer-action-btn:hover {
      background: #f1f5f9 !important;
      border-color: #0284c7 !important;
      color: #0f172a !important;
    }
    [data-theme="light"] .timer-action-btn.primary {
      background: #0284c7 !important;
      border-color: #0284c7 !important;
      color: #ffffff !important;
    }
    [data-theme="light"] .timer-divider {
      background: #e2e8f0 !important;
    }

    [data-theme="light"] .action-btn {
      background: #ffffff !important;
      border-color: #cbd5e1 !important;
      color: #334155 !important;
    }
    [data-theme="light"] .action-btn:hover {
      background: #f1f5f9 !important;
      border-color: #0284c7 !important;
      color: #0f172a !important;
    }
    [data-theme="light"] .action-btn.retry-btn {
      background: #fee2e2 !important;
      border-color: #fca5a5 !important;
      color: #dc2626 !important;
    }
    [data-theme="light"] .action-btn.retry-btn:hover {
      background: #fecaca !important;
      color: #b91c1c !important;
    }
    [data-theme="light"] .action-btn.shuffle-active {
      background: #fef3c7 !important;
      border-color: #f59e0b !important;
      color: #b45309 !important;
    }
    [data-theme="light"] .quiz-controls-bar {
      background: #ffffff !important;
      border-color: #e2e8f0 !important;
    }
    [data-theme="light"] .quiz-set-selector {
      background: #f8fafc !important;
      border-bottom-color: #e2e8f0 !important;
    }
    [data-theme="light"] .quiz-set-select {
      background: #ffffff !important;
      color: #0f172a !important;
      border-color: #cbd5e1 !important;
    }
    [data-theme="light"] .quiz-set-select:hover,
    [data-theme="light"] .quiz-set-select:focus {
      border-color: #0284c7 !important;
      box-shadow: 0 0 0 3px rgba(2, 132, 199, 0.15) !important;
    }
    [data-theme="light"] .quiz-set-select option {
      background: #ffffff;
      color: #0f172a;
    }
    [data-theme="light"] .quiz-set-chevron {
      color: #0284c7;
    }

    [data-theme="light"] .theory-audio-toolbar {
      background: #f8fafc !important;
      border-color: #e2e8f0 !important;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04) !important;
    }
    [data-theme="light"] .theory-audio-toolbar.is-playing {
      background: #f0f9ff !important;
      border-color: #0284c7 !important;
      box-shadow: 0 0 16px rgba(2, 132, 199, 0.15) !important;
    }
    [data-theme="light"] .theory-play-btn {
      background: #0284c7 !important;
      border-color: #0284c7 !important;
      color: #ffffff !important;
    }
    [data-theme="light"] .theory-play-btn:hover {
      background: #0369a1 !important;
    }
    [data-theme="light"] .theory-ctrl-btn {
      background: #ffffff !important;
      border: 1px solid #cbd5e1 !important;
      color: #334155 !important;
    }
    [data-theme="light"] .theory-ctrl-btn:hover {
      background: #f1f5f9 !important;
      border-color: #0284c7 !important;
      color: #0284c7 !important;
    }
    [data-theme="light"] .theory-speed-chips {
      background: #f1f5f9 !important;
      border: 1px solid #cbd5e1 !important;
    }
    [data-theme="light"] .theory-speed-btn {
      background: transparent !important;
      border: none !important;
      color: #475569 !important;
    }
    [data-theme="light"] .theory-speed-btn:hover {
      color: #0f172a !important;
      background: #e2e8f0 !important;
    }
    [data-theme="light"] .theory-speed-btn.active {
      background: #0284c7 !important;
      border-color: #0284c7 !important;
      color: #ffffff !important;
    }
    [data-theme="light"] .q-mini-player {
      background: #f8fafc !important;
      border-color: #e2e8f0 !important;
    }
    [data-theme="light"] .q-ctrl-btn {
      background: #ffffff !important;
      border: 1px solid #cbd5e1 !important;
      color: #334155 !important;
    }
    [data-theme="light"] .q-ctrl-btn:hover {
      background: #f1f5f9 !important;
      border-color: #0284c7 !important;
      color: #0284c7 !important;
    }
    [data-theme="light"] .q-ctrl-btn.play-pause {
      background: #0284c7 !important;
      border-color: #0284c7 !important;
      color: #ffffff !important;
    }
    [data-theme="light"] .q-ctrl-btn.play-pause:hover {
      background: #0369a1 !important;
    }
    [data-theme="light"] .q-speed-btn {
      background: #f1f5f9 !important;
      border-color: #cbd5e1 !important;
      color: #475569 !important;
    }
    [data-theme="light"] .q-speed-btn:hover {
      background: #e2e8f0 !important;
      color: #0f172a !important;
      border-color: #94a3b8 !important;
    }
    [data-theme="light"] .q-speed-btn.active {
      background: #0284c7 !important;
      border-color: #0284c7 !important;
      color: #ffffff !important;
    }
    [data-theme="light"] .q-player-time {
      color: #64748b !important;
    }
    [data-theme="light"] .q-player-slider {
      background: #e2e8f0 !important;
    }
    [data-theme="light"] .q-audio-btn {
      background: #f1f5f9;
      border-color: #cbd5e1;
      color: #0284c7;
    }
    [data-theme="light"] .q-toggle-btn {
      background: #f1f5f9;
      border-color: #cbd5e1;
      color: #475569;
    }
    [data-theme="light"] .q-bookmark-btn {
      background: #f1f5f9;
      border-color: #cbd5e1;
      color: #64748b;
    }

    [data-theme="light"] .versus-card {
      background: #ffffff;
      border-color: #e2e8f0;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
    }
    [data-theme="light"] .versus-title { color: #0f172a; }
    [data-theme="light"] .versus-col.service-a {
      background: #f0f9ff;
      border-color: #bae6fd;
    }
    [data-theme="light"] .versus-col.service-b {
      background: #fffbeb;
      border-color: #fde68a;
    }
    [data-theme="light"] .versus-col.service-a .versus-svc-name { color: #0369a1; }
    [data-theme="light"] .versus-col.service-b .versus-svc-name { color: #b45309; }
    [data-theme="light"] .versus-difference-box {
      background: #f8fafc;
      border-color: #e2e8f0;
      color: #334155;
    }
    [data-theme="light"] .versus-trap-box {
      background: #fffbeb;
      border-color: #fef3c7;
      color: #92400e;
    }

    [data-theme="light"] .view-subtabs-group {
      background: #f1f5f9 !important;
      border-color: #e2e8f0 !important;
    }
    [data-theme="light"] .view-subtab-btn {
      color: #475569 !important;
    }
    [data-theme="light"] .view-subtab-btn:hover {
      color: #0f172a !important;
      background: rgba(0, 0, 0, 0.04) !important;
    }
    [data-theme="light"] .view-subtab-btn.active {
      color: #0284c7 !important;
      background: #ffffff !important;
      border-color: #cbd5e1 !important;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08) !important;
    }

    [data-theme="light"] .fc-toolbar {
      background: #ffffff !important;
      border-color: #e2e8f0 !important;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04) !important;
    }
    [data-theme="light"] .fc-counter {
      color: #0284c7 !important;
    }
    [data-theme="light"] .fc-mastery-badge {
      color: #047857 !important;
      background: #ecfdf5 !important;
      border-color: #a7f3d0 !important;
    }
    [data-theme="light"] .fc-progress-track {
      background: #e2e8f0 !important;
    }
    [data-theme="light"] .fc-face {
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.08), 0 2px 6px rgba(0, 0, 0, 0.04) !important;
    }
    [data-theme="light"] .fc-front {
      background: #ffffff !important;
      border: 2px solid #e2e8f0 !important;
    }
    [data-theme="light"] .fc-front:hover {
      border-color: #0284c7 !important;
    }
    [data-theme="light"] .fc-front-term { color: #0f172a !important; }
    [data-theme="light"] .fc-front-hint { color: #64748b !important; }
    [data-theme="light"] .fc-flip-indicator {
      color: #0284c7 !important;
      background: #f0f9ff !important;
      border: 1px solid #bae6fd !important;
    }
    [data-theme="light"] .fc-back {
      background: #ffffff !important;
      border: 2px solid #0284c7 !important;
    }
    [data-theme="light"] .fc-back-title {
      color: #0f172a !important;
      border-bottom: 1px solid #e2e8f0 !important;
    }
    [data-theme="light"] .fc-back-definition {
      color: #0369a1 !important;
      background: #f0f9ff !important;
      border-left: 3px solid #0284c7 !important;
    }
    [data-theme="light"] .fc-back-section-label {
      color: #64748b !important;
    }
    [data-theme="light"] .fc-back-keywords {
      color: #b45309 !important;
    }
    [data-theme="light"] .fc-back-note {
      color: #334155 !important;
    }
    [data-theme="light"] .fc-nav-btn {
      background: #ffffff !important;
      border: 1px solid #cbd5e1 !important;
      color: #334155 !important;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05) !important;
    }
    [data-theme="light"] .fc-nav-btn:hover {
      background: #f1f5f9 !important;
      border-color: #0284c7 !important;
      color: #0284c7 !important;
    }
    [data-theme="light"] .fc-master-btn {
      background: #ecfdf5 !important;
      border: 1px solid #10b981 !important;
      color: #047857 !important;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05) !important;
    }
    [data-theme="light"] .fc-master-btn:hover {
      background: #d1fae5 !important;
      border-color: #059669 !important;
      color: #065f46 !important;
    }
    [data-theme="light"] .fc-master-btn.mastered {
      background: #10b981 !important;
      border-color: #10b981 !important;
      color: #ffffff !important;
    }

    [data-theme="light"] .palette-container {
      background: #ffffff !important;
      border-color: #e2e8f0 !important;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.05) !important;
    }
    [data-theme="light"] .palette-title {
      color: #0f172a !important;
    }
    [data-theme="light"] .palette-filters {
      background: transparent !important;
    }
    [data-theme="light"] .palette-filter-btn {
      background: #f1f5f9 !important;
      border-color: #e2e8f0 !important;
      color: #475569 !important;
    }
    [data-theme="light"] .palette-filter-btn:hover {
      background: #e2e8f0 !important;
      color: #0f172a !important;
    }
    [data-theme="light"] .palette-filter-btn.active {
      background: #0284c7 !important;
      border-color: #0284c7 !important;
      color: #ffffff !important;
    }
    [data-theme="light"] .palette-pill {
      background: #f8fafc !important;
      border-color: #e2e8f0 !important;
      color: #334155 !important;
    }
    [data-theme="light"] .palette-pill:hover {
      background: #f1f5f9 !important;
      border-color: #0284c7 !important;
      color: #0284c7 !important;
    }
    [data-theme="light"] .palette-pill.answered {
      background: #e0f2fe !important;
      border-color: #7dd3fc !important;
      color: #0369a1 !important;
    }
    [data-theme="light"] .palette-pill.correct-q {
      background: #dcfce7 !important;
      border-color: #86efac !important;
      color: #15803d !important;
    }
    [data-theme="light"] .palette-pill.wrong-q {
      background: #fee2e2 !important;
      border-color: #fca5a5 !important;
      color: #b91c1c !important;
    }
    [data-theme="light"] .palette-pill.active-q {
      box-shadow: 0 0 10px rgba(2, 132, 199, 0.4) !important;
      border-color: #0284c7 !important;
      font-weight: 700 !important;
    }
    [data-theme="light"] .palette-quick-btn {
      background: #ffffff !important;
      border-color: #cbd5e1 !important;
      color: #0284c7 !important;
    }
    [data-theme="light"] .palette-quick-btn:hover {
      background: #f1f5f9 !important;
      border-color: #0284c7 !important;
    }

    [data-theme="light"] .graph-container {
      background: #ffffff !important;
      border-color: #e2e8f0 !important;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04) !important;
    }
    [data-theme="light"] .graph-header p {
      color: #64748b !important;
    }
    [data-theme="light"] .graph-svg-wrapper {
      background: radial-gradient(circle at center, #f8fafc 0%, #e2e8f0 100%) !important;
      border-color: #cbd5e1 !important;
    }
    [data-theme="light"] .graph-edge {
      stroke: #cbd5e1 !important;
    }
    [data-theme="light"] .node-rect {
      fill: #ffffff !important;
      stroke-width: 1.5;
    }
    [data-theme="light"] .node-group:hover .node-rect {
      fill: #f0f9ff !important;
      stroke: #0284c7 !important;
    }
    [data-theme="light"] .node-group.selected .node-rect {
      fill: #e0f2fe !important;
      stroke: #0284c7 !important;
    }
    [data-theme="light"] .node-text {
      fill: #0f172a !important;
      font-weight: 600;
    }
    [data-theme="light"] .node-group:hover .node-text,
    [data-theme="light"] .node-group.selected .node-text {
      fill: #0284c7 !important;
    }
    [data-theme="light"] .legend-item {
      color: #334155 !important;
    }
    [data-theme="light"] .graph-inspector {
      background: #ffffff;
      border-color: #e2e8f0;
      box-shadow: -4px 0 20px rgba(0, 0, 0, 0.08);
    }
    [data-theme="light"] .inspector-title { color: #0f172a; }
    [data-theme="light"] .inspector-desc { color: #334155; }

    [data-theme="light"] .scoreboard-card {
      background: #ffffff;
      border-color: #0284c7;
      color: #0f172a;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.15);
    }
    [data-theme="light"] .scoreboard-header {
      border-bottom-color: #e2e8f0;
      color: #0f172a;
    }
    [data-theme="light"] .scoreboard-title { color: #0f172a; }
    [data-theme="light"] .modal-close-btn {
      background: #f1f5f9;
      border-color: #cbd5e1;
      color: #475569;
    }
    [data-theme="light"] .modal-close-btn:hover {
      background: #fee2e2;
      border-color: #dc2626;
      color: #b91c1c;
    }
    [data-theme="light"] .score-hero {
      background: #f8fafc;
      border-color: #e2e8f0;
    }
    [data-theme="light"] .score-badge.pass {
      background: #dcfce7;
      color: #065f46;
      border-color: #16a34a;
    }
    [data-theme="light"] .score-badge.fail {
      background: #fee2e2;
      color: #991b1b;
      border-color: #dc2626;
    }
    [data-theme="light"] .score-val { color: #0f172a; }
    [data-theme="light"] .score-val span { color: #64748b; }
    [data-theme="light"] .score-desc { color: #475569; }
    [data-theme="light"] .score-stat-box {
      background: #f8fafc;
      border-color: #e2e8f0;
    }
    [data-theme="light"] .score-stat-box .label { color: #475569; }
    [data-theme="light"] .score-stat-box .num.correct { color: #059669; }
    [data-theme="light"] .score-stat-box .num.wrong { color: #dc2626; }
    [data-theme="light"] .score-stat-box .num.unattempted { color: #475569; }
    [data-theme="light"] .score-stat-box .num.elapsed { color: #0284c7; }
    [data-theme="light"] .score-big-num { color: #0284c7; }
    [data-theme="light"] .domain-bar-row {
      background: #f8fafc;
      border-color: #e2e8f0;
    }
    [data-theme="light"] .domain-bar-meta { color: #334155; }
    [data-theme="light"] .domain-progress-track { background: #e2e8f0; }
    [data-theme="light"] .domain-bars-header { color: #0f172a; }
    [data-theme="light"] .modal-btn.secondary {
      background: #f1f5f9;
      border-color: #cbd5e1;
      color: #0f172a;
    }
    [data-theme="light"] .modal-btn.secondary:hover {
      background: #e2e8f0;
      border-color: #94a3b8;
      color: #0f172a;
    }

    [data-theme="light"] .cram-header {
      background: #ffffff !important;
      border-color: #e2e8f0 !important;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04) !important;
    }
    [data-theme="light"] .cram-title {
      color: #0f172a !important;
    }
    [data-theme="light"] .cram-subtitle {
      color: #64748b !important;
    }
    [data-theme="light"] .cram-badge {
      background: #fef3c7 !important;
      border-color: #fde68a !important;
      color: #b45309 !important;
    }
    [data-theme="light"] .cram-card {
      background: #ffffff;
      border-color: #e2e8f0;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
    }
    [data-theme="light"] .cram-card-title { color: #0f172a; }
    [data-theme="light"] .cram-card-header { border-bottom-color: #e2e8f0; }
    [data-theme="light"] .cram-rule-item {
      background: #f8fafc;
      border-color: #e2e8f0;
    }
    [data-theme="light"] .cram-rule-item:hover {
      background: #f1f5f9;
      border-color: #cbd5e1;
    }
    [data-theme="light"] .cram-trigger { color: #334155; }
    [data-theme="light"] .cram-trigger strong { color: #0f172a; }
    [data-theme="light"] .cram-service {
      background: rgba(2, 132, 199, 0.08);
      color: #0284c7;
      border-color: rgba(2, 132, 199, 0.25);
    }
    [data-theme="light"] .cram-trap-warn {
      background: rgba(220, 38, 38, 0.08);
      color: #dc2626;
      border-color: rgba(220, 38, 38, 0.2);
    }

    [data-theme="light"] .section-title-heading {
      color: #0f172a !important;
    }
    [data-theme="light"] .ste-term-name {
      color: #0f172a !important;
    }
    [data-theme="light"] .ste-def-cell {
      color: #0284c7 !important;
    }
    [data-theme="light"] .ste-kw-cell {
      color: #b45309 !important;
    }
    [data-theme="light"] .ste-note-cell {
      color: #334155 !important;
    }

    [data-theme="light"] .bottom-nav-bar {
      background: rgba(255, 255, 255, 0.96);
      border-top: 1px solid #e2e8f0;
      box-shadow: 0 -4px 16px rgba(0, 0, 0, 0.05);
    }
    [data-theme="light"] .bottom-nav-item { color: #64748b; }
    [data-theme="light"] .bottom-nav-item.active { color: #0284c7; }
    [data-theme="light"] .back-to-top-btn {
      background: #ffffff;
      border-color: #0284c7;
      color: #0284c7;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.1);
    }

    /* Desktop Responsive Header & Layout */
    @media (min-width: 769px) and (max-width: 1200px) {
      .header-inner {
        padding: 0.75rem 1.25rem;
        gap: 0.75rem 1rem;
      }
      .brand-title {
        font-size: 1.15rem;
      }
      .brand-badge {
        font-size: 0.76rem;
        padding: 0.3rem 0.55rem;
      }
      .tab-btn {
        padding: 0.45rem 0.75rem;
        font-size: 0.825rem;
        gap: 0.35rem;
      }
    }

    /* Comprehensive Mobile Responsive Styles */
    @media (max-width: 768px) {
      .header-inner {
        padding: 0.55rem 0.85rem;
        gap: 0.45rem;
        flex-direction: row;
        align-items: center;
        justify-content: space-between;
      }
      .brand {
        justify-content: flex-start;
      }
      .brand-heading {
        gap: 0.45rem;
      }
      .brand-title {
        font-size: 0.92rem;
        line-height: 1.2;
      }
      .brand-badge {
        font-size: 0.7rem;
        padding: 0.2rem 0.45rem;
      }
      .brand-subtitle {
        display: none; /* Ẩn phụ đề trên mobile để header siêu gọn gàng */
      }
      .nav-tabs {
        display: none !important; /* Ẩn hoàn toàn nav bar desktop trên mobile vì đã có Bottom Nav Bar */
      }
      .stats-pill {
        display: none !important;
      }
      .theme-toggle-label {
        display: none !important;
      }
      .theme-toggle-btn {
        padding: 0.35rem 0.55rem;
        font-size: 0.95rem;
      }
      .stats-pill.is-active {
        width: 100% !important;
        display: flex !important;
        justify-content: space-between !important;
        align-items: center !important;
        padding: 0.35rem 0.65rem !important;
        font-size: 0.75rem !important;
        gap: 0.35rem !important;
        box-sizing: border-box !important;
        background: #111a2e !important;
        border: 1px solid #1e293b !important;
        border-radius: 8px !important;
      }
      [data-theme="light"] .stats-pill.is-active {
        background: #ffffff !important;
        border: 1px solid #e2e8f0 !important;
        color: #0f172a !important;
      }
      .stat-item {
        display: flex;
        align-items: center;
        gap: 0.2rem;
      }
      .stat-label-full {
        display: none !important;
      }
      .stat-label-short {
        display: inline !important;
        font-size: 0.825rem;
      }
      .stat-value {
        font-size: 0.775rem !important;
      }
      .main-content {
        padding: 1rem 0.85rem 5.5rem; /* Tăng padding dưới để không bị thanh đáy che nội dung */
      }
      .topic-domain-nav {
        grid-template-columns: 1fr;
        gap: 0.65rem;
      }
      .topic-domain-btn {
        padding: 0.85rem 1rem;
      }
      .topic-domain-header {
        padding: 1.15rem 1rem;
        margin-bottom: 1.5rem;
      }
      .topic-domain-title {
        font-size: 1.2rem;
      }
      .subtab-text-full {
        display: none;
      }
      .subtab-text-short {
        display: inline;
      }
      .topic-subtab-bar {
        display: grid !important;
        grid-template-columns: repeat(2, 1fr) !important;
        gap: 0.45rem !important;
        overflow-x: visible !important;
        white-space: normal !important;
        position: sticky;
        top: var(--header-height, 42px) !important;
        margin-top: 0.35rem;
        margin-bottom: 1.25rem;
        padding: 0.45rem;
        border: 1px solid #2a3a54 !important;
        border-radius: 12px !important;
        background: rgba(13, 21, 34, 0.98);
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
      }
      .topic-subtab-btn {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 0.35rem;
        padding: 0.6rem 0.4rem;
        font-size: 0.775rem;
        font-weight: 600;
        white-space: nowrap;
        text-align: center;
        border-radius: 8px;
        background: #111a2e;
        border: 1px solid #1e293b;
        color: var(--text-muted);
        transition: all 0.2s ease;
      }
      .topic-subtab-btn.active {
        background: #1e293b;
        border-color: #38bdf8 !important;
        color: #fff !important;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
      }
      [data-theme="light"] .topic-subtab-bar {
        background: rgba(255, 255, 255, 0.98) !important;
        border: 1px solid #e2e8f0 !important;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.06) !important;
      }
      [data-theme="light"] .topic-subtab-btn {
        background: #f8fafc !important;
        border: 1px solid #e2e8f0 !important;
        color: #475569 !important;
      }
      [data-theme="light"] .topic-subtab-btn:hover {
        background: #f1f5f9 !important;
        color: #0f172a !important;
      }
      [data-theme="light"] .topic-subtab-btn.active {
        background: #ffffff !important;
        border: 1px solid #0284c7 !important;
        border-color: #0284c7 !important;
        color: #0284c7 !important;
        box-shadow: 0 2px 8px rgba(2, 132, 199, 0.16) !important;
      }
      .table-header-bar {
        flex-direction: column;
        align-items: stretch;
        gap: 0.85rem;
        margin-bottom: 1.25rem;
      }
      .search-header-group {
        width: 100%;
        display: flex;
        align-items: center;
        gap: 0.5rem;
      }
      .search-header-group .search-box {
        width: 100% !important;
        flex: 1 1 auto;
        min-width: 0;
      }
      .search-count-badge {
        font-size: 0.75rem;
        padding: 0.35rem 0.6rem;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .topic-section-card {
        padding: 1.25rem 0.85rem;
        margin-bottom: 1.5rem;
      }
      .theory-content .table-container {
        margin: 1.1rem 0;
        border-radius: 10px;
      }
      .theory-content th,
      .theory-content td {
        padding: 0.75rem 0.9rem;
        font-size: 0.825rem;
      }
      .theory-audio-toolbar {
        padding: 0.65rem 0.75rem;
        gap: 0.5rem;
      }
      .theory-audio-main-row {
        gap: 0.55rem;
      }
      .theory-audio-left {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .theory-audio-controls {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .theory-seek-btns {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
      }
      .theory-play-btn {
        padding: 0.38rem 0.65rem;
        font-size: 0.75rem;
      }
      .theory-ctrl-btn {
        padding: 0.32rem 0.55rem;
        font-size: 0.72rem;
      }
      .theory-time-display {
        font-size: 0.75rem;
      }
      .topic-sec-title {
        font-size: 1.1rem;
        flex-wrap: wrap;
      }
      .quiz-controls-bar {
        flex-direction: column;
        align-items: stretch;
        padding: 0.75rem;
        gap: 0.65rem;
        margin-bottom: 0.85rem;
      }
      .quiz-action-group {
        width: 100%;
        display: flex;
        flex-wrap: wrap;
        gap: 0.45rem;
      }
      .quiz-action-group .action-btn {
        flex: 1 1 calc(50% - 0.25rem);
        min-width: 0;
        padding: 0.48rem 0.35rem;
        font-size: 0.75rem;
        justify-content: center;
        text-align: center;
        white-space: nowrap;
      }
      .exam-timer-widget {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0.45rem 0.65rem;
        gap: 0.5rem;
        box-sizing: border-box;
      }
      .exam-timer-widget .reading-time-pill {
        display: none !important;
      }
      .exam-timer-widget .timer-divider {
        display: none !important;
      }
      .timer-badge {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        flex: 1 1 auto;
        min-width: 0;
      }
      .timer-icon-wrap {
        width: 28px;
        height: 28px;
        font-size: 0.9rem;
      }
      .timer-meta-box {
        display: flex;
        flex-direction: column;
        min-width: 0;
      }
      .timer-label {
        font-size: 0.62rem;
        white-space: nowrap;
        line-height: 1.1;
      }
      .timer-digits {
        font-size: 1.05rem;
        white-space: nowrap;
        line-height: 1.1;
      }
      .timer-actions-group {
        display: flex;
        align-items: center;
        gap: 0.35rem;
        flex-shrink: 0;
      }
      .timer-action-btn {
        padding: 0 0.55rem;
        font-size: 0.74rem;
        height: 30px;
      }
      .scoreboard-card {
        padding: 1.25rem 1rem;
      }
      .score-stats-grid {
        grid-template-columns: repeat(3, 1fr);
        gap: 0.4rem;
      }
      .score-stat-box.time-box {
        grid-column: 1 / -1;
        display: flex;
        flex-direction: row-reverse;
        align-items: center;
        justify-content: space-between;
        padding: 0.65rem 0.9rem;
      }
      .score-stat-box.time-box .label {
        margin-top: 0;
        font-size: 0.82rem;
      }
      .score-stat-box.time-box .num {
        font-size: 1.15rem;
      }
      .cram-header {
        padding: 1.1rem 0.95rem;
        border-radius: 12px;
        margin-bottom: 1.25rem;
      }
      .cram-header-top {
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
        margin-bottom: 0.45rem;
      }
      .cram-badge-group {
        display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
        gap: 0.45rem;
      }
      .cram-title {
        font-size: 1.15rem;
        line-height: 1.35;
        display: block;
        width: 100%;
      }
      .cram-subtitle {
        font-size: 0.8rem;
        line-height: 1.45;
        margin-bottom: 0.75rem;
      }
      .cram-filters {
        gap: 0.35rem;
        margin-top: 0.75rem;
      }
      .cram-filter-chip {
        padding: 0.32rem 0.65rem;
        font-size: 0.75rem;
      }
      .cram-grid {
        grid-template-columns: 1fr;
      }
      .versus-grid {
        grid-template-columns: 1fr;
      }
      .versus-cols {
        grid-template-columns: 1fr;
      }
      .fc-scene, .fc-card {
        min-height: 340px;
      }
      .fc-face {
        padding: 1.5rem 1.15rem;
      }
      .fc-front-term {
        font-size: 1.4rem;
      }
      .fc-nav-btn {
        padding: 0.5rem 0.75rem;
        font-size: 0.775rem;
      }
      .fc-master-btn {
        font-size: 0.775rem;
        padding: 0.5rem 0.65rem;
      }
      .smart-sticky-bar {
        top: var(--header-height, 42px) !important;
        z-index: 35 !important;
        padding: 0.45rem 0.6rem !important;
        margin-bottom: 1rem;
        border-radius: 10px;
        box-sizing: border-box;
        max-width: 100%;
        overflow: hidden;
      }
      .quiz-sticky-inner {
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
        align-items: stretch;
        justify-content: flex-start;
      }
      .quiz-sticky-right {
        order: 1;
        flex: 0 0 auto;
        max-width: none;
        width: 100%;
        display: flex;
        align-items: center;
        gap: 0.45rem;
      }
      .quiz-sticky-right .search-input-box {
        flex: 1 1 0%;
        min-width: 0;
        width: auto !important;
      }
      .palette-quick-btn {
        width: 38px;
        height: 38px;
        padding: 0;
        flex: 0 0 38px;
        justify-content: center;
        border-radius: 8px;
      }
      .palette-btn-text {
        display: none !important;
      }
      .palette-btn-icon {
        font-size: 1.05rem;
      }
      .quiz-filters {
        order: 2;
        flex: 0 0 auto;
        width: 100%;
        overflow-x: auto;
        white-space: nowrap;
        flex-wrap: nowrap;
        padding-bottom: 0.25rem;
        -webkit-overflow-scrolling: touch;
        scrollbar-width: none;
      }
      .ste-filters {
        width: 100%;
        overflow-x: auto;
        white-space: nowrap;
        flex-wrap: nowrap;
        padding-bottom: 0.25rem;
        -webkit-overflow-scrolling: touch;
        scrollbar-width: none;
      }
      .quiz-filters::-webkit-scrollbar, .ste-filters::-webkit-scrollbar { display: none; }
      .search-box.sticky-search {
        height: 38px;
        font-size: 0.825rem;
        width: 100% !important;
        min-width: 0;
      }
      .quiz-toolbar {
        flex-direction: column;
        align-items: stretch;
        padding: 0.85rem 1rem;
        gap: 0.85rem;
      }
      .filter-group {
        width: 100%;
        overflow-x: auto;
        white-space: nowrap;
        flex-wrap: nowrap;
        padding-bottom: 0.35rem;
        -webkit-overflow-scrolling: touch;
        scrollbar-width: none;
      }
      .filter-group::-webkit-scrollbar { display: none; }
      .filter-chip {
        flex-shrink: 0;
        font-size: 0.775rem;
        padding: 0.35rem 0.65rem;
      }
      .search-box {
        width: 100% !important;
      }
      .mode-switch-group {
        width: 100%;
      }
      .mode-btn {
        flex: 1;
        justify-content: center;
        padding: 0.5rem 0.35rem;
        font-size: 0.75rem;
        text-align: center;
      }
      .quiz-set-selector {
        padding: 0.65rem 0.75rem;
        gap: 0.5rem;
      }
      .quiz-set-label {
        font-size: 0.8rem;
      }
      .quiz-set-select-wrap {
        max-width: none;
        min-width: 0;
      }
      .quiz-set-select {
        font-size: 0.82rem;
        padding: 0.52rem 2rem 0.52rem 0.75rem;
      }
      .playlist-toolbar {
        padding: 0.75rem 0.85rem;
        gap: 0.75rem;
        margin-bottom: 1.25rem;
      }
      .playlist-info {
        width: 100%;
        justify-content: flex-start;
        gap: 0.45rem;
      }
      .playlist-title {
        font-size: 0.85rem;
      }
      .playlist-actions {
        width: 100%;
        justify-content: space-between;
        gap: 0.4rem;
      }
      .playlist-btn {
        flex: 1 1 auto;
        padding: 0.38rem 0.5rem;
        font-size: 0.75rem;
        text-align: center;
        justify-content: center;
      }
      .auto-next-label {
        width: 100%;
        justify-content: center;
        margin-top: 0.25rem;
        font-size: 0.75rem;
      }
      .view-subtabs-group {
        display: grid !important;
        grid-template-columns: 1fr 1fr !important;
        gap: 0.35rem !important;
        padding: 0.25rem !important;
        background: #090f1d !important;
        border: 1px solid #1e293b !important;
        border-radius: 10px !important;
        margin-bottom: 1rem !important;
      }
      .view-subtab-btn {
        flex: none !important;
        width: 100% !important;
        height: 38px !important;
        padding: 0 0.45rem !important;
        font-size: 0.775rem !important;
        font-weight: 600 !important;
        border-radius: 7px !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        white-space: nowrap !important;
        text-align: center !important;
        gap: 0.35rem !important;
        border: 1px solid transparent !important;
      }
      .view-subtab-btn .reading-time-pill {
        display: none !important;
      }
      .view-subtab-btn.active {
        background: #1e293b !important;
        color: #38bdf8 !important;
        border-color: rgba(56, 189, 248, 0.45) !important;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35) !important;
      }
      [data-theme="light"] .view-subtabs-group {
        background: #f1f5f9 !important;
        border: 1px solid #e2e8f0 !important;
      }
      [data-theme="light"] .view-subtab-btn {
        color: #475569 !important;
      }
      [data-theme="light"] .view-subtab-btn.active {
        background: #ffffff !important;
        color: #0284c7 !important;
        border-color: #cbd5e1 !important;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06) !important;
      }
      .q-card {
        padding: 1.15rem 0.85rem;
      }
      .q-meta {
        display: flex !important;
        flex-direction: column !important;
        align-items: stretch !important;
        gap: 0.6rem !important;
        margin-bottom: 0.85rem !important;
      }
      .q-meta-tags {
        display: flex !important;
        align-items: center !important;
        gap: 0.38rem !important;
        flex-wrap: wrap !important;
        width: 100% !important;
      }
      .q-meta-tags .q-badge,
      .q-meta-tags .q-domain-tag,
      .q-meta-tags .q-type-tag {
        font-size: 0.72rem !important;
        padding: 0.2rem 0.5rem !important;
        border-radius: 5px !important;
        line-height: 1.2 !important;
      }
      .q-meta-actions {
        display: grid !important;
        grid-template-columns: 1fr 1fr 34px !important;
        gap: 0.45rem !important;
        width: 100% !important;
        margin-left: 0 !important;
      }
      .q-meta-actions .q-toggle-btn {
        width: 100% !important;
        height: 34px !important;
        padding: 0 0.4rem !important;
        font-size: 0.74rem !important;
        font-weight: 600 !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        text-align: center !important;
        white-space: nowrap !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        border-radius: 7px !important;
        box-sizing: border-box !important;
      }
      .q-meta-actions .q-audio-btn {
        width: 100% !important;
        height: 34px !important;
        padding: 0 0.4rem !important;
        font-size: 0.74rem !important;
        font-weight: 600 !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        text-align: center !important;
        white-space: nowrap !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        border-radius: 7px !important;
        box-sizing: border-box !important;
      }
      .q-meta-actions .q-bookmark-btn {
        width: 34px !important;
        height: 34px !important;
        padding: 0 !important;
        font-size: 1rem !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        border-radius: 7px !important;
        box-sizing: border-box !important;
      }
      .q-mini-player {
        padding: 0.55rem 0.65rem;
      }
      .q-player-controls {
        gap: 0.45rem;
      }
      .q-player-btns {
        display: flex;
        gap: 0.35rem;
        width: 100%;
      }
      .q-player-btns .q-ctrl-btn {
        flex: 1;
        justify-content: center;
        text-align: center;
        padding: 0.28rem 0.4rem;
        font-size: 0.72rem;
      }
      .q-player-btns .q-ctrl-btn.play-pause {
        flex: 1.4;
      }
      .q-player-meta {
        display: flex;
        justify-content: space-between;
        align-items: center;
        width: 100%;
      }
      .q-player-time {
        font-size: 0.72rem;
      }
      .q-speed-btn {
        padding: 0.15rem 0.38rem;
        font-size: 0.68rem;
      }
      .q-stem {
        font-size: 0.95rem;
        line-height: 1.55;
      }
      .option-item {
        padding: 0.75rem 0.85rem;
        gap: 0.65rem;
      }
      .opt-key {
        width: 24px;
        height: 24px;
        font-size: 0.8rem;
      }
      .opt-text {
        font-size: 0.875rem;
      }
      .explanation-drawer {
        padding: 0.9rem 0.75rem !important;
        border-radius: 8px !important;
      }
      .exp-title {
        font-size: 0.775rem !important;
        gap: 0.35rem !important;
        margin-bottom: 0.35rem !important;
        line-height: 1.4 !important;
      }
      .exp-body {
        font-size: 0.825rem !important;
        line-height: 1.55 !important;
      }
      .exp-bullet {
        padding-left: 1.15rem !important;
        margin-bottom: 0.45rem !important;
        line-height: 1.55 !important;
      }
      .exp-bullet::before {
        left: 0.1rem !important;
        font-size: 1.05rem !important;
      }
      .graph-svg-wrapper {
        height: 520px;
      }
      .graph-inspector {
        position: fixed !important;
        left: 0.75rem !important;
        right: 0.75rem !important;
        bottom: 68px !important; /* Above the 60px bottom nav bar */
        top: auto !important; /* Resets desktop top: 110px */
        width: auto !important;
        max-width: none !important;
        max-height: 40vh !important; /* Only takes 40% of screen so the graph remains visible above */
        overflow-y: auto !important;
        background: rgba(13, 21, 37, 0.98) !important;
        border: 1.5px solid #00a4e4 !important;
        border-radius: 16px !important;
        padding: 0.85rem 1rem !important;
        box-shadow: 0 -10px 40px rgba(0, 0, 0, 0.75), 0 0 20px rgba(0, 164, 228, 0.25) !important;
        z-index: 1000 !important;
      }
      [data-theme="light"] .graph-inspector {
        background: rgba(255, 255, 255, 0.98) !important;
        border: 1.5px solid #0284c7 !important;
        box-shadow: 0 -10px 40px rgba(0, 0, 0, 0.12), 0 0 20px rgba(2, 132, 199, 0.15) !important;
      }
      [data-theme="light"] .graph-inspector .inspector-title {
        color: #0f172a !important;
      }
      [data-theme="light"] .graph-inspector .inspector-desc {
        color: #334155 !important;
      }
      .inspector-title-row {
        gap: 0.4rem !important;
        margin-bottom: 0.35rem !important;
      }
      .inspector-title {
        font-size: 1.05rem !important;
        margin-bottom: 0 !important;
      }
      .inspect-doc-btn {
        padding: 0.22rem 0.5rem !important;
        font-size: 0.72rem !important;
      }
      .inspect-doc-callout {
        padding: 0.35rem 0.6rem !important;
        margin-bottom: 0.55rem !important;
      }
      .inspector-desc {
        font-size: 0.8rem !important;
        line-height: 1.45 !important;
        margin-bottom: 0.5rem !important;
      }
      .inspector-links-title {
        font-size: 0.72rem !important;
        margin-bottom: 0.35rem !important;
      }
      .inspector-links {
        font-size: 0.775rem !important;
      }
      .inspector-links li {
        margin-bottom: 0.25rem !important;
      }
      .quiz-toast {
        max-width: 90vw;
        font-size: 0.775rem;
        padding: 0.5rem 1rem;
        white-space: normal;
        text-align: center;
      }
      .bottom-nav-bar {
        display: flex;
        padding: 0 0.1rem;
      }
      .bottom-nav-item {
        padding: 0.35rem 0.15rem;
        gap: 0.15rem;
      }
      .bottom-nav-item .b-icon {
        font-size: 1.05rem;
      }
      .bottom-nav-item span:not(.b-icon) {
        font-size: 0.65rem;
        letter-spacing: -0.01em;
      }
      .back-to-top-btn {
        bottom: 4.8rem;
        right: 1rem;
        width: 40px;
        height: 40px;
        font-size: 1rem;
      }
      .palette-grid {
        grid-template-columns: repeat(auto-fill, minmax(32px, 1fr));
        gap: 0.35rem;
      }
      .palette-pill {
        height: 32px;
        font-size: 0.75rem;
      }
    }
  </style>
</head>
<body>

  <!-- App Header -->
  <header class="app-header">
    <div class="header-inner">
      <div class="brand" onclick="goToHome()" role="button" tabindex="0" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();goToHome();}" title="Về trang chủ đề (AIF-C01 Mastery Studio)" aria-label="Về trang chủ đề">
        <div class="brand-heading">
          <span class="brand-badge">AIF-C01</span>
          <span class="brand-title">AWS AI Practitioner Mastery Studio</span>
        </div>
        <div class="brand-subtitle">Hệ thống hóa ${totalAllQuestions} Câu hỏi & Đề thi • ${totalSTETerms} Thuật ngữ cốt lõi • Bản đồ liên kết động</div>
      </div>

      <div class="header-actions">
        <button class="theme-toggle-btn" id="theme-toggle-btn" onclick="toggleTheme()" title="Chuyển chế độ sáng/tối (Dark / Light mode)" aria-label="Chuyển chế độ sáng/tối">
          <span class="theme-toggle-icon" id="theme-toggle-icon">☀️</span>
          <span class="theme-toggle-label" id="theme-toggle-label">Giao diện sáng</span>
        </button>

        <!-- Exam Live Progress Pill (Only shown when practicing Quiz) -->
        <div class="stats-pill" id="header-stats-pill">
          <div class="stat-item">
            <span class="stat-label stat-label-full">Đã làm:</span>
            <span class="stat-label stat-label-short" title="Số câu đã làm">📝</span>
            <span class="stat-value" id="stats-attempted">0/${totalStudyQuestions}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label stat-label-full">Đúng:</span>
            <span class="stat-label stat-label-short" title="Số câu đúng">✅</span>
            <span class="stat-value" id="stats-correct" style="color: #34d399;">0</span>
          </div>
          <div class="stat-item">
            <span class="stat-label stat-label-full">Độ chính xác:</span>
            <span class="stat-label stat-label-short" title="Độ chính xác">🎯</span>
            <span class="stat-value" id="stats-accuracy">0%</span>
          </div>
          <div class="stat-item" id="header-timer-stat">
            <span class="stat-label stat-label-full">Thời gian:</span>
            <span class="stat-label stat-label-short" title="Thời gian còn lại">⏱️</span>
            <span class="stat-value" id="header-timer-display" style="color: #38bdf8;">01:25:00</span>
          </div>
        </div>
      </div>

      <nav class="nav-tabs">
        <button class="tab-btn active" onclick="switchTab('topics')">📚 Ôn tập theo chủ đề</button>
        <button class="tab-btn" onclick="switchTab('quiz')">📝 Luyện đề thi thử</button>
        <button class="tab-btn" onclick="switchTab('graph')">🧭 Bản đồ Khái niệm</button>
        <button class="tab-btn" onclick="switchTab('matrix')">⚡ Bảng Quyết định & Bẫy</button>
        <button class="tab-btn" onclick="switchTab('ste')">📖 Từ điển thuật ngữ</button>
        <button class="tab-btn" onclick="switchTab('cram')">⚡ Cram Sheet (10 Phút)</button>
      </nav>
    </div>
  </header>

  <main class="main-content">

    <!-- TAB: TOPIC-BASED STUDY (ÔN TẬP THEO CHỦ ĐỀ) -->
    <section id="tab-topics" class="tab-panel active">
      <!-- Domain Navigation Cards -->
      <div class="topic-domain-nav">
        <button class="topic-domain-btn active" onclick="switchTopicDomain(1)">
          <div class="topic-domain-top">
            <span class="topic-domain-badge">Domain 1</span>
            <span class="topic-domain-weight">20%</span>
          </div>
          <div class="topic-domain-name">AI & Machine Learning Fundamentals</div>
        </button>
        <button class="topic-domain-btn" onclick="switchTopicDomain(2)">
          <div class="topic-domain-top">
            <span class="topic-domain-badge">Domain 2</span>
            <span class="topic-domain-weight">24%</span>
          </div>
          <div class="topic-domain-name">Fundamentals of Generative AI</div>
        </button>
        <button class="topic-domain-btn" onclick="switchTopicDomain(3)">
          <div class="topic-domain-top">
            <span class="topic-domain-badge">Domain 3</span>
            <span class="topic-domain-weight">28%</span>
          </div>
          <div class="topic-domain-name">Applications of Foundation Models</div>
        </button>
        <button class="topic-domain-btn" onclick="switchTopicDomain(4)">
          <div class="topic-domain-top">
            <span class="topic-domain-badge">Domain 4</span>
            <span class="topic-domain-weight">14%</span>
          </div>
          <div class="topic-domain-name">Guidelines for Responsible AI</div>
        </button>
        <button class="topic-domain-btn" onclick="switchTopicDomain(5)">
          <div class="topic-domain-top">
            <span class="topic-domain-badge">Domain 5</span>
            <span class="topic-domain-weight">14%</span>
          </div>
          <div class="topic-domain-name">Security, Compliance & Governance</div>
        </button>
      </div>

      <!-- Sub-Tabs for Active Domain -->
      <div class="topic-subtab-bar" id="topic-subtabs">
        <button id="subtab-p1" class="topic-subtab-btn active" onclick="switchTopicSubtab('p1')">
          <span>📖</span>
          <span class="subtab-text-full">Phần 1: Lý thuyết & Decision Trees</span>
          <span class="subtab-text-short">Phần 1: Lý thuyết</span>
        </button>
        <button id="subtab-p2" class="topic-subtab-btn" onclick="switchTopicSubtab('p2')">
          <span>📘</span>
          <span class="subtab-text-full">Phần 2: Bảng thuật ngữ</span>
          <span class="subtab-text-short">Phần 2: Thuật ngữ</span>
        </button>
        <button id="subtab-p3" class="topic-subtab-btn" onclick="switchTopicSubtab('p3')">
          <span>🎯</span>
          <span class="subtab-text-full">Phần 3: Câu hỏi tình huống</span>
          <span class="subtab-text-short">Phần 3: Câu hỏi</span>
        </button>
        <button id="subtab-all" class="topic-subtab-btn" onclick="switchTopicSubtab('all')">
          <span>📑</span>
          <span class="subtab-text-full">Xem toàn bộ</span>
          <span class="subtab-text-short">Xem toàn bộ</span>
        </button>
      </div>

      <!-- Container where active domain content is rendered -->
      <div id="topic-content-container">
        <!-- Rendered via JS -->
      </div>
    </section>

    <!-- TAB 1: CONCEPT GRAPH -->
    <section id="tab-graph" class="tab-panel">
      <div class="graph-container">
        <div class="graph-header">
          <div>
            <h2 class="section-title-heading">Bản đồ Liên kết Khái niệm (Concept Knowledge Graph)</h2>
            <p style="font-size: 0.85rem; color: var(--text-muted);">Di chuột hoặc nhấp vào từng node để làm sáng các đường kết nối liên quan giữa các dịch vụ trong đề thi.</p>
          </div>
          <div class="graph-legend">
            <div class="legend-item"><div class="legend-dot" style="background: #00a4e4;"></div><span>Platform (Bedrock)</span></div>
            <div class="legend-item"><div class="legend-dot" style="background: #10b981;"></div><span>RAG & Vector Search</span></div>
            <div class="legend-item"><div class="legend-dot" style="background: #06b6d4;"></div><span>Core AI (Vision, OCR, NLP)</span></div>
            <div class="legend-item"><div class="legend-dot" style="background: #f97316;"></div><span>Specialized AI (Lex, Recs, Forecast)</span></div>
            <div class="legend-item"><div class="legend-dot" style="background: #3b82f6;"></div><span>SageMaker MLOps</span></div>
            <div class="legend-item"><div class="legend-dot" style="background: #f59e0b;"></div><span>Safety & Guardrails</span></div>
            <div class="legend-item"><div class="legend-dot" style="background: #6366f1;"></div><span>Responsible AI & A2I</span></div>
            <div class="legend-item"><div class="legend-dot" style="background: #ef4444;"></div><span>Security (KMS, VPC, Macie)</span></div>
            <div class="legend-item"><div class="legend-dot" style="background: #ec4899;"></div><span>Governance & Compliance</span></div>
          </div>
        </div>

        <div class="graph-svg-wrapper">
          <svg id="concept-svg" viewBox="0 0 1200 1080">
            <defs>
              <linearGradient id="edge-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#00a4e4" />
                <stop offset="100%" stop-color="#6366f1" />
              </linearGradient>
            </defs>
            <g id="svg-edges"></g>
            <g id="svg-nodes"></g>
          </svg>

        </div>

        <!-- Node Inspector Floating Panel -->
        <div id="graph-inspector" class="graph-inspector">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.75rem;">
            <span id="inspect-domain" class="q-domain-tag">Domain 3</span>
            <button onclick="closeInspector()" style="background:rgba(255,255,255,0.08); border:none; color:#cbd5e1; cursor:pointer; width:28px; height:28px; border-radius:6px; display:flex; align-items:center; justify-content:center; font-size:1.1rem; transition:background 0.2s ease;">✕</button>
          </div>
          <div class="inspector-title-row">
            <h3 id="inspect-title" class="inspector-title">Amazon Bedrock</h3>
            <button id="inspect-doc-btn" class="inspect-doc-btn" onclick="goToTopicFromInspector()" title="Mở mục này trong Ôn tập theo chủ đề">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                <polyline points="15 3 21 3 21 9"></polyline>
                <line x1="10" y1="14" x2="21" y2="3"></line>
              </svg>
              <span>Xem tài liệu</span>
            </button>
          </div>
          <div id="inspect-desc" class="inspector-desc">Mô tả</div>
          <div id="inspect-doc-callout" class="inspect-doc-callout" onclick="goToTopicFromInspector()" title="Bấm để chuyển tới màn Ôn tập theo chủ đề">
            <div style="display:flex; align-items:center; gap:0.5rem; overflow:hidden;">
              <span style="font-size:0.95rem; flex-shrink:0;">📖</span>
              <span id="inspect-doc-text" style="font-size:0.78rem; font-weight:600; color:#38bdf8; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Xem trong Ôn tập: Domain 3 • Lý thuyết</span>
            </div>
            <span style="font-size:0.85rem; color:#38bdf8; font-weight:700; flex-shrink:0; margin-left:0.5rem;">&rarr;</span>
          </div>
          <div class="inspector-links-title">Các liên kết thi cốt lõi:</div>
          <ul id="inspect-links" class="inspector-links"></ul>
        </div>
      </div>
    </section>

    <!-- TAB 2: EXAM PRACTICE SIMULATOR -->
    <section id="tab-quiz" class="tab-panel">
      <!-- Question Set Selector -->
      <div class="quiz-set-selector">
        <label class="quiz-set-label" for="quiz-set-select">📂 Bộ đề:</label>
        <div class="quiz-set-select-wrap">
          <select id="quiz-set-select" class="quiz-set-select" onchange="switchQuestionSet(this.value)" aria-label="Chọn bộ đề luyện tập">
            <option value="study-guide">📚 Study Guide (${totalStudyQuestions} câu)</option>${mockExams.map(me => `
            <option value="${me.id}">🎯 ${me.name} (${me.totalQuestions} câu)</option>`).join('')}
          </select>
          <span class="quiz-set-chevron" aria-hidden="true">▾</span>
        </div>
      </div>

      <!-- Quiz Setup Controls (Top of Quiz, scrolls naturally) -->
      <div class="quiz-controls-bar">
        <div class="mode-switch-group">
          <button id="mode-exam-btn" class="mode-btn active exam-mode" onclick="setQuizMode('exam')" title="Ẩn đáp án để bạn tự luyện tập">
            <span class="mode-dot"></span>
            <span>📝 Chế độ Thi (Ẩn đáp án)</span>
          </button>
          <button id="mode-study-btn" class="mode-btn study-mode" onclick="setQuizMode('study')" title="Chọn đáp án để xem ngay đúng/sai và giải thích">
            <span class="mode-dot"></span>
            <span>👁️ Chế độ Ôn tập (Chấm ngay)</span>
          </button>
        </div>
        <!-- Timed Exam Simulator Widget -->
        <div id="exam-timer-widget" class="exam-timer-widget" title="Thời gian thi mô phỏng AWS AIF-C01 (85 phút)">
          <div class="timer-badge">
            <div class="timer-icon-wrap">
              <span class="timer-icon">⏱️</span>
            </div>
            <div class="timer-meta-box">
              <span class="timer-label">Thời gian thi</span>
              <div style="display:flex; align-items:center; gap:0.45rem;">
                <span id="exam-timer-display" class="timer-digits">01:25:00</span>
                <span class="reading-time-pill" style="font-size:0.68rem; padding:0.12rem 0.45rem;">~85 phút</span>
              </div>
            </div>
          </div>
          <div class="timer-divider"></div>
          <div class="timer-actions-group">
            <button id="timer-toggle-btn" class="timer-action-btn primary" onclick="toggleTimerPause()" title="Bắt đầu tính giờ thi (85 phút)">
              <span id="timer-toggle-icon">▶️</span>
              <span id="timer-toggle-text" class="timer-btn-text">Bắt đầu</span>
            </button>
            <button class="timer-action-btn reset-btn" onclick="resetExamTimer()" title="Đặt lại 85 phút">
              <span>🔄</span>
              <span class="timer-btn-text">Đặt lại</span>
            </button>
          </div>
        </div>
        <div class="quiz-action-group">
          <button id="submit-exam-btn" class="action-btn submit-btn" onclick="submitExam()" title="Nộp bài thi và nhận bảng điểm chuẩn hóa AWS 100-1000">
            <span>🚀 Nộp bài thi</span>
          </button>
          <button id="retry-wrong-btn" class="action-btn retry-btn" onclick="retryWrongQuestions()" style="display:none;" title="Chỉ làm lại các câu bị sai">
            <span>🔄 Luyện lại câu sai</span>
          </button>
          <button id="shuffle-btn" class="action-btn" onclick="shuffleQuestions()" title="Trộn ngẫu nhiên thứ tự các câu hỏi để thi thử">
            <span>🔀 Trộn đề</span>
          </button>
          <button id="unshuffle-btn" class="action-btn" onclick="unshuffleQuestions()" style="display:none;" title="Khôi phục thứ tự chuẩn theo từng Domain">
            <span>↩️ Thứ tự gốc</span>
          </button>
          <button class="action-btn" onclick="resetQuiz()" title="Xóa các đáp án đã chọn để làm lại">
            <span>🗑️ Xóa hết bài làm</span>
          </button>
        </div>
      </div>

      <!-- Smart Sticky Search & Domain Filters Bar -->
      <div id="quiz-sticky-bar" class="smart-sticky-bar">
        <div class="quiz-sticky-inner">
          <div class="filter-group quiz-filters">
            <button class="filter-chip active" data-filter="all" onclick="filterDomain('all')">Tất cả (${totalStudyQuestions})</button>
            <button class="filter-chip filter-wrong-chip" data-filter="wrong" id="chip-filter-wrong" onclick="filterDomain('wrong')">🔴 Câu sai (<span id="wrong-count-badge">0</span>)</button>
            <button class="filter-chip filter-star-chip" data-filter="bookmarks" id="chip-filter-bookmarks" onclick="filterDomain('bookmarks')">⭐ Đã lưu (<span id="star-count-badge">0</span>)</button>
            <button class="filter-chip" data-filter="1" onclick="filterDomain(1)">D1: ML Basics (${domains[0].questions.length})</button>
            <button class="filter-chip" data-filter="2" onclick="filterDomain(2)">D2: GenAI FMs (${domains[1].questions.length})</button>
            <button class="filter-chip" data-filter="3" onclick="filterDomain(3)">D3: Applications (${domains[2].questions.length})</button>
            <button class="filter-chip" data-filter="4" onclick="filterDomain(4)">D4: Responsible AI (${domains[3].questions.length})</button>
            <button class="filter-chip" data-filter="5" onclick="filterDomain(5)">D5: Security (${domains[4].questions.length})</button>
          </div>
          <div class="quiz-sticky-right">
            <div class="search-input-box">
              <span class="search-icon">🔍</span>
              <input type="text" id="quiz-search" class="search-box sticky-search" placeholder="Tìm câu hỏi, từ khóa, dịch vụ..." oninput="handleSearch(this.value)">
              <button id="quiz-search-clear" class="search-clear-btn" onclick="clearQuizSearch()" style="display:none;" title="Xóa tìm kiếm">✕</button>
            </div>
            <button id="toggle-palette-btn" class="palette-quick-btn" onclick="togglePalette()" title="Mở bản đồ câu hỏi để nhảy nhanh">
              <span class="palette-btn-icon">🔢</span>
              <span class="palette-btn-text">Bảng câu hỏi</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Question Palette Component -->
      <div id="palette-drawer" class="palette-container" style="display: none;">
        <!-- Rendered via JS -->
      </div>

      <!-- Continuous Playlist Toolbar (Podcast / Hands-free Audio Mode) -->
      <div class="playlist-toolbar">
        <div class="playlist-info">
          <span class="playlist-icon">🎧</span>
          <span class="playlist-title">Chế độ Nghe Rảnh Tay (Podcast / Chạy xe)</span>
        </div>
        <div class="playlist-actions">
          <button class="playlist-btn" onclick="playPrevQuestion()" title="Câu trước">⏮️ Trước</button>
          <button id="playlist-global-toggle" class="playlist-btn primary playlist-toggle-btn" onclick="toggleCurrentOrFirstQuestion()">▶️ Nghe toàn bộ</button>
          <button class="playlist-btn" onclick="playNextQuestion()" title="Câu tiếp theo">Tiếp ⏭️</button>
          <label class="auto-next-label">
            <input type="checkbox" id="auto-next-checkbox" onchange="toggleAutoPlayNext(this.checked)">
            <span>Tự động chuyển câu</span>
          </label>
        </div>
      </div>

      <!-- Questions List -->
      <div class="questions-grid" id="questions-container">
        <!-- Rendered via JS -->
      </div>
    </section>

    <!-- TAB 3: DECISION MATRIX & TRAPS -->
    <section id="tab-matrix" class="tab-panel">
      <div style="margin-bottom: 2rem;">
        <div class="matrix-title-header" style="margin-bottom: 1rem;">
          <h2 class="section-title-heading">Bảng Quyết Định Dịch Vụ & Cặp Dễ Nhầm Lẫn</h2>
          <p style="font-size: 0.85rem; color: var(--text-muted);">Gặp từ khóa tình huống trong đề thi &rarr; Nhận diện ngay dịch vụ AWS chính xác và né các phương án gây nhiễu.</p>
        </div>

        <!-- Subtab Switcher: Matrix vs Confusing Pairs -->
        <div class="view-subtabs-group">
          <button id="subtab-matrix-btn" class="view-subtab-btn active" onclick="switchMatrixSubtab('matrix')">
            <span>📋 </span>
            <span class="subtab-text-full">Ma trận Quyết định (25 Quy tắc)</span>
            <span class="subtab-text-short">25 Quy tắc</span>
            <span class="reading-time-pill" style="font-size:0.7rem; padding:0.12rem 0.45rem;">⏱️ ~10p</span>
          </button>
          <button id="subtab-pairs-btn" class="view-subtab-btn" onclick="switchMatrixSubtab('pairs')">
            <span>⚡ </span>
            <span class="subtab-text-full">Cặp Dễ Nhầm Lẫn (Versus Hub)</span>
            <span class="subtab-text-short">Cặp Dễ Nhầm</span>
            <span class="reading-time-pill" style="font-size:0.7rem; padding:0.12rem 0.45rem;">⏱️ ~12p</span>
          </button>
        </div>

        <!-- Subtab 1: Decision Matrix Table -->
        <div id="matrix-subtab-table-view">
          <div id="matrix-sticky-bar" class="smart-sticky-bar">
            <div class="search-header-group">
              <div class="search-input-box" style="flex:1;">
                <span class="search-icon">🔍</span>
                <input type="text" id="matrix-search" class="search-box sticky-search" placeholder="Tìm tình huống, dịch vụ AWS, bẫy..." oninput="handleMatrixSearch(this.value)">
                <button id="matrix-search-clear" class="search-clear-btn" onclick="clearMatrixSearch()" style="display:none;" title="Xóa tìm kiếm">✕</button>
              </div>
              <span id="matrix-count" class="search-count-badge">25/25 kết quả</span>
            </div>
          </div>
          
          <div class="table-container">
            <table class="matrix-table">
              <thead>
                <tr>
                  <th style="width: 48%; min-width: 260px;">Yêu cầu tình huống trong đề thi</th>
                  <th style="width: 26%; min-width: 170px;">Dịch vụ AWS Chính xác</th>
                  <th style="width: 26%; min-width: 190px;">Dịch vụ Bẫy (Không chọn)</th>
                </tr>
              </thead>
              <tbody id="matrix-tbody">
                <!-- Rendered via JS -->
              </tbody>
            </table>
          </div>
        </div>

        <!-- Subtab 2: Confusing Pairs Hub -->
        <div id="matrix-subtab-pairs-view" style="display: none;">
          <div class="versus-grid" id="confusing-pairs-grid">
            <!-- Rendered via JS -->
          </div>
        </div>
      </div>
    </section>

    <!-- TAB 4: DICTIONARY -->
    <section id="tab-ste" class="tab-panel">
      <div style="margin-bottom: 2rem;">
        <div class="ste-title-header" style="margin-bottom: 1rem;">
          <h2 class="section-title-heading">Bộ Từ Điển Thuật Ngữ Cốt Lõi (${totalSTETerms} Thuật Ngữ)</h2>
          <p style="font-size: 0.85rem; color: var(--text-muted);">${totalSTETerms} thuật ngữ đối chiếu nhanh Anh – Việt. Chuyển sang tab 3D Flashcards để xem định nghĩa tiếng Anh và từ khóa đề thi.</p>
        </div>

        <!-- Subtab View Switcher: Table vs 3D Flashcards -->
        <div class="view-subtabs-group">
          <button id="subtab-ste-table-btn" class="view-subtab-btn active" onclick="setDictView('table')">
            <span>📋 </span>
            <span class="subtab-text-full">Tra cứu Từ điển (Dạng Bảng)</span>
            <span class="subtab-text-short">Dạng Bảng</span>
            <span class="reading-time-pill" style="font-size:0.7rem; padding:0.12rem 0.45rem;">⏱️ ~18p</span>
          </button>
          <button id="subtab-ste-cards-btn" class="view-subtab-btn" onclick="setDictView('cards')">
            <span>🗂️ </span>
            <span class="subtab-text-full">Luyện thẻ 3D Flashcards (<span id="fc-mastered-count-subtab">0</span>/${totalSTETerms} đã thuộc)</span>
            <span class="subtab-text-short">Flashcards (<span id="fc-mastered-count-subtab-short">0</span>/${totalSTETerms})</span>
            <span class="reading-time-pill" style="font-size:0.7rem; padding:0.12rem 0.45rem;">⏱️ ~20p</span>
          </button>
        </div>

        <!-- Subtab 1: Table View -->
        <div id="ste-subtab-table-view">
          <div id="ste-sticky-bar" class="smart-sticky-bar">
            <div class="search-header-group">
              <div class="search-input-box" style="flex:1;">
                <span class="search-icon">🔍</span>
                <input type="text" id="ste-search" class="search-box sticky-search" placeholder="Tìm thuật ngữ, định nghĩa, từ khóa..." oninput="handleSTESearch(this.value)">
                <button id="ste-search-clear" class="search-clear-btn" onclick="clearSTESearch()" style="display:none;" title="Xóa tìm kiếm">✕</button>
              </div>
              <span id="ste-count" class="search-count-badge">${totalSTETerms}/${totalSTETerms} thuật ngữ</span>
            </div>
            <div class="filter-group ste-filters" style="margin-top: 0.5rem;">
              <button class="filter-chip active ste-filter-chip" onclick="filterSTEDomain('all')">Tất cả (${totalSTETerms})</button>
              <button class="filter-chip ste-filter-chip" onclick="filterSTEDomain(1)">D1: ML Basics (${domains[0].steTerms.length})</button>
              <button class="filter-chip ste-filter-chip" onclick="filterSTEDomain(2)">D2: GenAI FMs (${domains[1].steTerms.length})</button>
              <button class="filter-chip ste-filter-chip" onclick="filterSTEDomain(3)">D3: Applications (${domains[2].steTerms.length})</button>
              <button class="filter-chip ste-filter-chip" onclick="filterSTEDomain(4)">D4: Responsible AI (${domains[3].steTerms.length})</button>
              <button class="filter-chip ste-filter-chip" onclick="filterSTEDomain(5)">D5: Security (${domains[4].steTerms.length})</button>
            </div>
          </div>
          
          <div class="table-container">
            <table class="matrix-table ste-glossary-table">
              <thead>
                <tr>
                  <th style="width: 32%; min-width: 150px;">Thuật ngữ (English)</th>
                  <th style="width: 68%; min-width: 220px;">Tiếng Việt</th>
                </tr>
              </thead>
              <tbody id="ste-tbody">
                <!-- Rendered via JS -->
              </tbody>
            </table>
          </div>
        </div>

        <!-- Subtab 2: 3D Flashcard Deck View -->
        <div id="ste-subtab-cards-view" style="display: none;">
          <div class="flashcard-wrapper">
            <div class="fc-toolbar">
              <div class="fc-meta-row">
                <div class="fc-counter">Thẻ <span id="fc-current-idx">1</span> / <span id="fc-total-count">${totalSTETerms}</span></div>
                <div class="fc-mastery-badge">⭐ Đã thuộc: <span id="fc-mastered-stat">0</span>/<span id="fc-total-stat">${totalSTETerms}</span> (<span id="fc-pct-stat">0%</span>)</div>
              </div>
              <div class="fc-progress-track">
                <div id="fc-progress-fill" class="fc-progress-fill" style="width: 0%;"></div>
              </div>
              <div class="filter-group fc-filters" style="margin-top: 0.35rem;">
                <button class="filter-chip active fc-filter-chip" data-fc-filter="all" onclick="filterFlashcardDomain('all')">Tất cả (${totalSTETerms})</button>
                <button class="filter-chip fc-filter-chip" data-fc-filter="unmastered" onclick="filterFlashcardDomain('unmastered')">🔴 Cần ôn lại</button>
                <button class="filter-chip fc-filter-chip" data-fc-filter="mastered" onclick="filterFlashcardDomain('mastered')">⭐ Đã thuộc</button>
                <button class="filter-chip fc-filter-chip" data-fc-filter="1" onclick="filterFlashcardDomain(1)">D1 (${domains[0].steTerms.length})</button>
                <button class="filter-chip fc-filter-chip" data-fc-filter="2" onclick="filterFlashcardDomain(2)">D2 (${domains[1].steTerms.length})</button>
                <button class="filter-chip fc-filter-chip" data-fc-filter="3" onclick="filterFlashcardDomain(3)">D3 (${domains[2].steTerms.length})</button>
                <button class="filter-chip fc-filter-chip" data-fc-filter="4" onclick="filterFlashcardDomain(4)">D4 (${domains[3].steTerms.length})</button>
                <button class="filter-chip fc-filter-chip" data-fc-filter="5" onclick="filterFlashcardDomain(5)">D5 (${domains[4].steTerms.length})</button>
              </div>
            </div>

            <!-- 3D Card Scene -->
            <div class="fc-scene" onclick="flipFlashcard()">
              <div id="fc-card-element" class="fc-card">
                <!-- Front Side -->
                <div class="fc-face fc-front">
                  <div style="display:flex; justify-content:space-between; width:100%; align-items:center;">
                    <span id="fc-front-domain" class="q-domain-tag">Domain 1</span>
                    <span id="fc-front-mastered-tag" class="versus-badge" style="display:none; background:rgba(16,185,129,0.2); color:#34d399; border-color:#10b981;">ĐÃ THUỘC ✅</span>
                  </div>
                  <div>
                    <h3 id="fc-front-term" class="fc-front-term">Transfer Learning</h3>
                    <p id="fc-front-hint" class="fc-front-hint">Bấm thẻ hoặc phím Space để xem định nghĩa & từ khóa bẫy đề thi</p>
                  </div>
                  <div class="fc-flip-indicator">
                    <span>👆 Chạm để lật đáp án</span>
                  </div>
                </div>

                <!-- Back Side -->
                <div class="fc-face fc-back">
                  <div>
                    <div style="display:flex; justify-content:space-between; width:100%; align-items:center; margin-bottom:0.4rem;">
                      <span id="fc-back-domain" class="q-domain-tag">Domain 1</span>
                      <span class="fc-flip-indicator" style="font-size:0.72rem; padding:0.2rem 0.55rem;">👆 Lật lại</span>
                    </div>
                    <h3 id="fc-back-term" class="fc-back-title">Transfer Learning</h3>
                    <div class="fc-back-section-label">Định nghĩa chuẩn (STE Definition):</div>
                    <div id="fc-back-definition" class="fc-back-definition">Using knowledge from a pre-trained model to solve a new, related task.</div>
                    
                    <div class="fc-back-section">
                      <div class="fc-back-section-label">🎯 Exam Trigger Keywords:</div>
                      <div id="fc-back-keywords" class="fc-back-keywords">pre-trained model, related task, fine-tuning, save compute</div>
                    </div>

                    <div class="fc-back-section">
                      <div class="fc-back-section-label">💡 Chú giải thực tế (Tiếng Việt):</div>
                      <div id="fc-back-note" class="fc-back-note">Tận dụng mô hình đã học sẵn trên tập dữ liệu lớn để áp dụng vào bài toán mới.</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Card Bottom Controls -->
            <div class="fc-controls-bar">
              <button class="fc-nav-btn" onclick="prevFlashcard()" title="Thẻ trước (Phím mũi tên Trái)">
                <span>⬅️</span>
                <span>Trước</span>
              </button>
              <button id="fc-mastery-toggle-btn" class="fc-master-btn" onclick="toggleMasterCurrentCard(event)" title="Đánh dấu đã thuộc / cần ôn lại (Phím M)">
                <span id="fc-mastery-btn-icon">☆</span>
                <span id="fc-mastery-btn-text">Đánh dấu đã thuộc</span>
              </button>
              <button class="fc-nav-btn" onclick="nextFlashcard()" title="Thẻ kế tiếp (Phím mũi tên Phải)">
                <span>Sau</span>
                <span>➡️</span>
              </button>
              <button class="fc-nav-btn" onclick="shuffleFlashcardsDeck()" title="Xáo trộn ngẫu nhiên thứ tự thẻ">
                <span>🔀</span>
                <span>Trộn thẻ</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- TAB 6: CRAM SHEET (CHEAT SHEET 10 PHÚT TRƯỚC GIỜ THI) -->
    <section id="tab-cram" class="tab-panel">
      <div class="cram-header">
        <div class="cram-header-top">
          <div class="cram-badge-group">
            <span class="cram-badge">⚡ CRAM SHEET</span>
            <span class="reading-time-pill accent" style="font-size:0.7rem; padding:0.18rem 0.5rem;">⏱️ ~10 phút đọc quét</span>
          </div>
          <h2 class="cram-title">Bảng Tra Cứu "Thần Chú" 10 Phút Trước Giờ Thi</h2>
        </div>
        <p class="cram-subtitle">
          Tổng hợp ngắn gọn các cặp từ khóa then chốt trong đề thi tiếng Anh &rarr; Nhận diện ngay dịch vụ AWS chính xác và né các phương án bẫy gây nhầm lẫn.
        </p>
        <div class="cram-filters">
          <button class="cram-filter-chip active" data-cram="all" onclick="filterCramCategory('all')">Tất cả (4 Nhóm)</button>
          <button class="cram-filter-chip" data-cram="bedrock" onclick="filterCramCategory('bedrock')">Amazon Bedrock (GenAI)</button>
          <button class="cram-filter-chip" data-cram="sagemaker" onclick="filterCramCategory('sagemaker')">Amazon SageMaker (ML)</button>
          <button class="cram-filter-chip" data-cram="core" onclick="filterCramCategory('core')">Dịch vụ AI Chuyên biệt</button>
          <button class="cram-filter-chip" data-cram="governance" onclick="filterCramCategory('governance')">Bảo mật & Trách nhiệm</button>
        </div>
      </div>

      <div class="cram-grid" id="cram-grid-container">
        <!-- Rendered via JS -->
      </div>
    </section>

    <!-- Floating Back-to-Top Button -->
    <button id="back-to-top" class="back-to-top-btn" onclick="scrollToTop()" title="Cuộn lên đầu trang">⬆️</button>

    <!-- Mobile Bottom Navigation Bar -->
    <nav class="bottom-nav-bar">
      <button class="bottom-nav-item active" id="bnav-topics" onclick="switchTab('topics')">
        <span class="b-icon">📚</span>
        <span>Chủ đề</span>
      </button>
      <button class="bottom-nav-item" id="bnav-quiz" onclick="switchTab('quiz')">
        <span class="b-icon">📝</span>
        <span>Luyện đề</span>
      </button>
      <button class="bottom-nav-item" id="bnav-graph" onclick="switchTab('graph')">
        <span class="b-icon">🧭</span>
        <span>Bản đồ</span>
      </button>
      <button class="bottom-nav-item" id="bnav-matrix" onclick="switchTab('matrix')">
        <span class="b-icon">⚡</span>
        <span>Bảng bẫy</span>
      </button>
      <button class="bottom-nav-item" id="bnav-ste" onclick="switchTab('ste')">
        <span class="b-icon">📖</span>
        <span>Từ điển</span>
      </button>
      <button class="bottom-nav-item" id="bnav-cram" onclick="switchTab('cram')">
        <span class="b-icon">⚡</span>
        <span>Cram</span>
      </button>
    </nav>

  </main>

  <script>
    // Embedded Data
    const APP_DATA = ${JSON.stringify(data)};
    const GRAPH_DATA = ${JSON.stringify(graphData)};

    // Theme Management Logic
    function getTheme() {
      if (typeof document !== 'undefined' && document.documentElement && typeof document.documentElement.getAttribute === 'function') {
        return document.documentElement.getAttribute('data-theme') || 'dark';
      }
      return 'dark';
    }

    function setTheme(theme) {
      if (typeof document !== 'undefined' && document.documentElement && typeof document.documentElement.setAttribute === 'function') {
        document.documentElement.setAttribute('data-theme', theme);
      }
    }

    function initTheme() {
      const currentTheme = getTheme();
      updateThemeButtonUI(currentTheme);
    }

    function toggleTheme() {
      const currentTheme = getTheme();
      const newTheme = currentTheme === 'light' ? 'dark' : 'light';
      setTheme(newTheme);
      try {
        localStorage.setItem('aif_theme', newTheme);
      } catch (e) {}
      updateThemeButtonUI(newTheme);
      showToast(newTheme === 'light' ? '☀️ Đã chuyển sang Giao diện sáng!' : '🌙 Đã chuyển sang Giao diện tối!');
    }

    function updateThemeButtonUI(theme) {
      const icon = document.getElementById('theme-toggle-icon');
      const label = document.getElementById('theme-toggle-label');
      const btn = document.getElementById('theme-toggle-btn');
      if (theme === 'light') {
        if (icon) icon.textContent = '🌙';
        if (label) label.textContent = 'Giao diện tối';
        if (btn) btn.setAttribute('title', 'Chuyển sang Giao diện tối (Dark mode)');
      } else {
        if (icon) icon.textContent = '☀️';
        if (label) label.textContent = 'Giao diện sáng';
        if (btn) btn.setAttribute('title', 'Chuyển sang Giao diện sáng (Light mode)');
      }
    }

    // State
    let currentTopicDomain = 1;
    let currentTopicSubtab = 'p1'; // 'p1' | 'p2' | 'p3' | 'all'
    let currentDomainFilter = 'all';
    let searchQuery = '';
    let quizMode = 'exam'; // 'exam' | 'study'
    let isShuffled = false;
    let currentQuestionSet = 'study-guide'; // 'study-guide' | 'mock1' | ...
    let isPaletteOpen = false;
    let paletteFilter = 'all'; // 'all' | 'unanswered' | 'wrong' | 'correct'
    let customQuestionOrder = null;
    let matrixSearchQuery = '';
    let steSearchQuery = '';
    let steDomainFilter = 'all';
    const revealedCards = new Set();
    const expandedDetailCards = new Set();
    const userAnswers = {}; // { qId: ['A', 'B'] }
    let bookmarkedQuestions = new Set();
    const retryingQuestionIds = new Set();
    let submittedExamSets = new Set();
    let examTimeRemaining = 85 * 60; // 85 mins in seconds = 5100
    let timerInterval = null;
    let isTimerPaused = true;
    let isTimerStarted = false;
    let currentCramFilter = 'all';
    let activeMatrixSubtab = 'matrix'; // 'matrix' | 'pairs'
    let dictView = 'table'; // 'table' | 'cards'
    let flashcardCurrentIndex = 0;
    let flashcardDomainFilter = 'all'; // 'all' | 'mastered' | 'unmastered' | 1 | 2 | 3 | 4 | 5
    let isFlashcardFlipped = false;
    let masteredFlashcardIds = new Set();
    let allFlashcardsList = [];
    let isFlashcardsInitialized = false;
    let activeFlashcardDeck = [];
    let isScrollspyManual = false;
    let currentInspectedNodeId = null;

    // Confusing Pairs Hub Data (Top 10 High-Yield Head-to-Head Comparisons)
    const CONFUSING_PAIRS_DATA = [
      {
        id: 'cp-1',
        title: 'Amazon Textract ⚔️ Amazon Rekognition',
        category: 'Vision & Documents',
        serviceA: {
          name: 'Amazon Textract',
          desc: 'Trích xuất văn bản in, chữ viết tay, bảng biểu, biểu mẫu (key-value) từ tài liệu scan, hợp đồng PDF, hóa đơn.',
          triggers: 'scanned documents, tables, forms, key-value pairs, invoices, receipts, PDFs'
        },
        serviceB: {
          name: 'Amazon Rekognition',
          desc: 'Phân tích thị giác máy tính trên hình ảnh và video: nhận diện khuôn mặt, nhãn vật thể, PPE bảo hộ, kiểm duyệt nội dung.',
          triggers: 'face detection, celebrity recognition, unsafe content moderation, PPE, object labels in images/videos'
        },
        difference: '<strong>Textract</strong> xử lý cấu trúc tài liệu văn bản giấy/scan (OCR chuyên sâu); <strong>Rekognition</strong> phân tích thị giác nhận diện đối tượng/khuôn mặt/nội dung trong ảnh và video.',
        trap: 'Đề bài nhắc đến \"chụp ảnh hóa đơn/hợp đồng bằng điện thoại\" rất dễ bị lừa chọn Rekognition vì có từ \"ảnh\". Nhớ quy tắc: mục tiêu là đọc nội dung văn bản/bảng biểu -> bắt buộc chọn Textract.'
      },
      {
        id: 'cp-2',
        title: 'Amazon Transcribe ⚔️ Amazon Polly',
        category: 'Audio & Speech',
        serviceA: {
          name: 'Amazon Transcribe',
          desc: 'Chuyển đổi âm thanh ghi âm cuộc gọi thành văn bản (Speech-to-Text), phân tách người nói (Speaker Diarization), tạo phụ đề.',
          triggers: 'speech-to-text, audio to text, call center recordings, speaker diarization, subtitles'
        },
        serviceB: {
          name: 'Amazon Polly',
          desc: 'Chuyển văn bản thành giọng nói nhân tạo tự nhiên (Text-to-Speech), hỗ trợ thẻ SSML tùy biến ngữ điệu, thì thầm.',
          triggers: 'text-to-speech, convert articles to audio, natural sounding voice, SSML tags, synthesize speech'
        },
        difference: '<strong>Transcribe:</strong> Audio &rarr; Text (Đầu vào là tiếng nói, đầu ra là chữ). <strong>Polly:</strong> Text &rarr; Audio (Đầu vào là chữ, đầu ra là giọng đọc).',
        trap: 'Cần chú ý kỹ chiều chuyển đổi của bài toán trong đề thi tiếng Anh (Speech-to-text vs Text-to-speech) để không bị đảo ngược hai dịch vụ.'
      },
      {
        id: 'cp-3',
        title: 'SageMaker Clarify ⚔️ Bedrock Guardrails',
        category: 'Responsible AI & Safety',
        serviceA: {
          name: 'SageMaker Clarify',
          desc: 'Phát hiện thiên vị/định kiến (Bias detection) trong dữ liệu và mô hình ML trước/sau huấn luyện; giải thích dự đoán bằng SHAP values.',
          triggers: 'bias detection, feature attribution, SHAP values, model explainability, fairness metrics'
        },
        serviceB: {
          name: 'Bedrock Guardrails',
          desc: 'Thiết lập hàng rào an toàn thời gian thực: chặn prompt injection, lọc nội dung độc hại (Toxicity), che giấu PII, kiểm tra factual grounding chống ảo giác.',
          triggers: 'denied topics, filter harmful content, mask PII in real-time, prompt injection, factual grounding check'
        },
        difference: '<strong>Clarify</strong> dùng cho mô hình Machine Learning truyền thống & phân tích tính công bằng dữ liệu khi phát triển; <strong>Guardrails</strong> là lớp bảo vệ an toàn thời gian thực cho ứng dụng GenAI khi người dùng gửi prompt.',
        trap: 'Cả hai đều thuộc Domain 4 (Responsible AI). Nếu đề yêu cầu \"chặn người dùng nhập prompt độc hại hoặc che PII khi chat\" -> Bedrock Guardrails. Nếu đề yêu cầu \"đo lường độ thiên vị giới tính trong tập dữ liệu tuyển dụng\" -> SageMaker Clarify.'
      },
      {
        id: 'cp-4',
        title: 'SageMaker Autopilot ⚔️ SageMaker Canvas',
        category: 'AutoML & No-Code ML',
        serviceA: {
          name: 'SageMaker Autopilot',
          desc: 'Tự động hóa toàn bộ quy trình xây dựng mô hình ML dạng bảng (AutoML), tự sinh mã nguồn Python notebooks với tính minh bạch cao.',
          triggers: 'AutoML with full code visibility, inspect generated Python code, automated algorithm selection, data scientists'
        },
        serviceB: {
          name: 'SageMaker Canvas',
          desc: 'Giao diện đồ họa kéo thả hoàn toàn không cần lập trình (No-Code ML), tích hợp sẵn công cụ dự báo kinh doanh cho nhà phân tích.',
          triggers: 'no-code visual interface, drag-and-drop ML, business analysts, no programming experience required'
        },
        difference: '<strong>Autopilot:</strong> Hướng tới Data Scientist/Developer cần tự động hóa nhưng vẫn muốn kiểm tra và tùy biến mã nguồn Python sinh ra. <strong>Canvas:</strong> Hướng tới Business Analyst không biết code.',
        trap: 'Nếu đề bài nhấn mạnh \"no-code\" hoặc \"business analysts without coding skills\" -> chọn SageMaker Canvas. Nếu đề nhấn mạnh \"tự động sinh code Python minh bạch\" -> chọn SageMaker Autopilot.'
      },
      {
        id: 'cp-5',
        title: 'Bedrock Fine-Tuning ⚔️ Continual Pre-training ⚔️ RAG',
        category: 'Model Customization',
        serviceA: {
          name: 'Bedrock Fine-Tuning',
          desc: 'Huấn luyện tùy biến FM bằng tập dữ liệu có nhãn dạng cặp Prompt-Response (nhỏ đến vừa) để dạy model cách phản hồi hoặc phong cách cụ thể.',
          triggers: 'labeled prompt-response pairs, specialized tone/style, supervised fine-tuning, domain adaptation'
        },
        serviceB: {
          name: 'Bedrock Continual Pre-training',
          desc: 'Nạp khối lượng lớn văn bản thô phi cấu trúc không có nhãn vào mô hình FM để bổ sung từ vựng và tri thức chuyên ngành sâu rộng.',
          triggers: 'unlabeled domain-specific text, raw text corpora, industry jargon, continual pre-training'
        },
        difference: '<strong>Fine-Tuning:</strong> Cần dữ liệu có nhãn (Prompt-Response). <strong>Continual Pre-training:</strong> Dùng văn bản thô không nhãn. <strong>RAG (Knowledge Bases):</strong> Truy xuất tài liệu động bên ngoài mà KHÔNG cần huấn luyện lại model.',
        trap: 'Khi tài liệu nội bộ thay đổi liên tục hàng ngày, phương án đúng luôn là RAG (Bedrock Knowledge Bases). Fine-Tuning hay Pre-training chỉ dùng khi muốn thay đổi vĩnh viễn trọng số (weights) của mô hình.'
      },
      {
        id: 'cp-6',
        title: 'Amazon Comprehend ⚔️ Amazon Translate',
        category: 'NLP & Language',
        serviceA: {
          name: 'Amazon Comprehend',
          desc: 'Hiểu sâu nội dung văn bản: trích xuất thực thể (NER), phân tích sắc thái cảm xúc (Sentiment Analysis), phát hiện PII, phân loại tài liệu.',
          triggers: 'sentiment analysis, extract key phrases, PII detection in text, entity recognition, topic modeling'
        },
        serviceB: {
          name: 'Amazon Translate',
          desc: 'Dịch thuật văn bản tự động chất lượng cao giữa hàng chục ngôn ngữ khác nhau theo thời gian thực hoặc theo lô.',
          triggers: 'multi-language translation, convert text from Spanish to English, cross-language localization'
        },
        difference: '<strong>Comprehend:</strong> Khám phá ý nghĩa, cảm xúc, thực thể bên trong văn bản. <strong>Translate:</strong> Chuyển ngữ từ ngôn ngữ này sang ngôn ngữ khác mà không làm thay đổi ngữ nghĩa.',
        trap: 'Khi đề bài muốn bóc tách thông tin nhạy cảm PII trong email khách hàng -> Comprehend. Khi chỉ muốn khách nước ngoài đọc được email -> Translate.'
      },
      {
        id: 'cp-7',
        title: 'AWS Artifact ⚔️ AWS Audit Manager',
        category: 'Compliance & Auditing',
        serviceA: {
          name: 'AWS Artifact',
          desc: 'Cổng thông tin tự phục vụ để tải về các báo cáo tuân thủ bảo mật có sẵn của AWS (SOC 1/2/3, PCI-DSS, ISO) và ký kết thỏa thuận BAA.',
          triggers: 'download AWS compliance reports, SOC 2 report for AWS infrastructure, accept agreements (BAA for HIPAA)'
        },
        serviceB: {
          name: 'AWS Audit Manager',
          desc: 'Tự động hóa liên tục thu thập bằng chứng từ các tài nguyên trong tài khoản AWS của khách hàng để phục vụ kiểm toán nội bộ.',
          triggers: 'continuously audit customer AWS usage, automate evidence collection, internal control assessment'
        },
        difference: '<strong>Artifact:</strong> Xem và tải báo cáo bảo mật của chính hạ tầng AWS. <strong>Audit Manager:</strong> Thu thập bằng chứng kiểm toán cho cấu hình tài nguyên của chính công ty bạn.',
        trap: 'Khách hàng yêu cầu cung cấp chứng chỉ SOC 2 của trung tâm dữ liệu AWS -> dùng AWS Artifact (không mất phí, tải ngay lập tức).'
      },
      {
        id: 'cp-8',
        title: 'AWS AI Service Cards ⚔️ AWS Whitepapers',
        category: 'Governance & Documentation',
        serviceA: {
          name: 'AWS AI Service Cards',
          desc: 'Tài liệu chuẩn mực của AWS cung cấp minh bạch về trường hợp sử dụng phù hợp (Intended Use), giới hạn kỹ thuật (Limitations), và đánh giá Responsible AI cho từng dịch vụ AI.',
          triggers: 'AI transparency, intended use cases, limitations of AI models, responsible AI deployment documentation'
        },
        serviceB: {
          name: 'AWS Whitepapers',
          desc: 'Tài liệu kiến trúc chuyên sâu cung cấp best practices, Well-Architected Framework và hướng dẫn kỹ thuật đám mây tổng quan.',
          triggers: 'cloud architecture best practices, well-architected framework, technical whitepapers'
        },
        difference: '<strong>AI Service Cards:</strong> Tài liệu chuyên biệt cho từng dịch vụ AI theo khuôn khổ Responsible AI của AWS (minh bạch giới hạn và cách ứng dụng an toàn). <strong>Whitepapers:</strong> Hướng dẫn kiến trúc đám mây chung.',
        trap: 'Khi câu hỏi hỏi về nguồn tài liệu AWS nào giúp hiểu rõ ranh giới và giới hạn sử dụng có trách nhiệm của một dịch vụ AI cụ thể -> chọn AWS AI Service Cards.'
      },
      {
        id: 'cp-9',
        title: 'Amazon Macie ⚔️ Amazon GuardDuty',
        category: 'Security & Detection',
        serviceA: {
          name: 'Amazon Macie',
          desc: 'Dịch vụ bảo mật dữ liệu sử dụng ML để tự động phát hiện, phân loại và bảo vệ dữ liệu nhạy cảm PII, thẻ tín dụng trong Amazon S3.',
          triggers: 'discover sensitive data in S3, identify PII in object storage, credit card numbers in S3 buckets'
        },
        serviceB: {
          name: 'Amazon GuardDuty',
          desc: 'Dịch vụ phát hiện mối đe dọa thông minh phân tích VPC Flow Logs, DNS Logs, CloudTrail để phát hiện hành vi xâm nhập, đào tiền ảo, truy cập bất thường.',
          triggers: 'threat detection, compromised AWS credentials, cryptocurrency mining, anomalous API calls, malware'
        },
        difference: '<strong>Macie:</strong> Chuyên trị dữ liệu nhạy cảm (PII/bảo mật thông tin) lưu trữ trong S3. <strong>GuardDuty:</strong> Chuyên phát hiện hành vi tấn công và mối đe dọa an ninh mạng đối với tài khoản AWS.',
        trap: 'Đề bài hỏi tìm số chứng minh thư/thẻ tín dụng rò rỉ trong file trên S3 -> bắt buộc chọn Macie, không chọn GuardDuty.'
      },
      {
        id: 'cp-10',
        title: 'SageMaker Feature Store ⚔️ Amazon DynamoDB',
        category: 'Data Storage & Machine Learning',
        serviceA: {
          name: 'SageMaker Feature Store',
          desc: 'Kho lưu trữ chuyên dụng cho các đặc trưng ML, hỗ trợ Online Store độ trễ thấp cho suy luận và Offline Store cho huấn luyện với khả năng truy xuất lịch sử (Time-travel) chống rò rỉ dữ liệu.',
          triggers: 'centralized ML features, point-in-time time-travel queries, prevent data leakage, share features across ML teams'
        },
        serviceB: {
          name: 'Amazon DynamoDB',
          desc: 'Cơ sở dữ liệu NoSQL phân tán hiệu năng cực cao ở mọi quy mô, lưu trữ key-value/document cho ứng dụng web và di động.',
          triggers: 'managed NoSQL database, single-digit millisecond latency, key-value document store for web apps'
        },
        difference: '<strong>Feature Store:</strong> Thiết kế riêng cho ML: lưu trữ metadata đặc trưng, hỗ trợ point-in-time join để ngăn data leakage trong lúc train. <strong>DynamoDB:</strong> CSDL NoSQL tổng quát cho ứng dụng phần mềm.',
        trap: 'Dù DynamoDB có thể dùng làm backend cho Online Store, nhưng giải pháp chuẩn hóa cấp doanh nghiệp cho toàn bộ vòng đời đặc trưng ML luôn là SageMaker Feature Store.'
      }
    ];

    // Pre-Exam Cram Sheet Data (Rapid 10-Minute Exam Triggers)
    const CRAM_DATA = [
      // Bedrock
      {
        category: 'bedrock',
        title: 'Bedrock Guardrails',
        trigger: 'Ngăn chặn Hallucination trong RAG bằng Factual Grounding Check, che giấu dữ liệu nhạy cảm PII, lọc từ ngữ thù địch (Toxicity), chặn chủ đề cấm (Denied Topics)',
        service: 'Amazon Bedrock Guardrails',
        trap: 'Khác SageMaker Clarify (Clarify chuyên về bias/fairness dữ liệu huấn luyện, không chặn input/output prompt realtime).'
      },
      {
        category: 'bedrock',
        title: 'Bedrock Knowledge Bases',
        trigger: 'Triển khai kiến trúc RAG hoàn toàn được quản lý (Managed RAG): tự động phân đoạn văn bản (chunking), tạo vector embeddings và lưu trữ truy vấn trong Vector Store',
        service: 'Bedrock Knowledge Bases',
        trap: 'Tự dựng Kendra/OpenSearch + Lambda viết code thủ công khi đề thi yêu cầu Managed RAG.'
      },
      {
        category: 'bedrock',
        title: 'Bedrock Agents',
        trigger: 'Tự động lập luận và thực thi tác vụ nhiều bước (multi-step workflow) kết nối hệ sinh thái doanh nghiệp qua OpenAPI schema và AWS Lambda',
        service: 'Amazon Bedrock Agents',
        trap: 'AWS Step Functions (Step Functions điều phối workflow tĩnh, không có GenAI autonomous reasoning).'
      },
      {
        category: 'bedrock',
        title: 'Bedrock Model Evaluation',
        trigger: 'Đánh giá so sánh chất lượng các mô hình FM bằng bộ chỉ số tự động (BLEU, ROUGE, Accuracy) hoặc thẩm định bởi con người (Human review work team)',
        service: 'Bedrock Model Evaluation',
        trap: 'SageMaker Model Monitor (chỉ dành cho SageMaker endpoints chạy production).'
      },
      {
        category: 'bedrock',
        title: 'Bedrock Fine-Tuning',
        trigger: 'Tùy biến mô hình nền tảng bằng dữ liệu có nhãn dạng cặp câu lệnh - phản hồi (Prompt-Response pairs) cho bài toán cụ thể',
        service: 'Bedrock Fine-Tuning',
        trap: 'Continual Pre-training (Fine-tuning cần dữ liệu có nhãn).'
      },
      {
        category: 'bedrock',
        title: 'Bedrock Continual Pre-training',
        trigger: 'Huấn luyện tiếp mô hình nền tảng bằng khối lượng lớn văn bản thô phi cấu trúc không nhãn (Unlabeled domain-specific text)',
        service: 'Bedrock Continual Pre-training',
        trap: 'Fine-tuning (Continual Pre-training dùng văn bản không nhãn để model hiểu từ vựng chuyên ngành).'
      },
      {
        category: 'bedrock',
        title: 'Titan Digital Watermarking',
        trigger: 'Nhúng chữ ký số vô hình, chống can thiệp vào hình ảnh do AI tạo ra để xác minh nguồn gốc và chống deepfake',
        service: 'Titan Image Generator Watermarking',
        trap: 'Rekognition (Rekognition chỉ nhận diện, không nhúng mã thủy vân số).'
      },
      {
        category: 'bedrock',
        title: 'Bedrock Data Security & Privacy',
        trigger: 'AWS cam kết KHÔNG lưu trữ hoặc sử dụng prompt/completion của khách hàng để huấn luyện lại các mô hình nền tảng của AWS hay bên thứ 3',
        service: 'Bedrock Data Governance',
        trap: 'Hiểu nhầm AWS tự ý dùng dữ liệu doanh nghiệp để cải tiến model công cộng.'
      },

      // SageMaker
      {
        category: 'sagemaker',
        title: 'SageMaker Clarify',
        trigger: 'Phát hiện thiên vị/định kiến (Bias detection) trước và sau huấn luyện, giải thích mô hình (Explainability) bằng giá trị SHAP values, đo lường Fairness',
        service: 'Amazon SageMaker Clarify',
        trap: 'Bedrock Guardrails (Clarify tập trung vào Model Explainability & Bias, không phải prompt guard).'
      },
      {
        category: 'sagemaker',
        title: 'SageMaker Model Monitor',
        trigger: 'Giám sát mô hình đang phục vụ trên production để phát hiện Data Drift, Concept Drift, Bias Drift và suy giảm chất lượng dự đoán',
        service: 'SageMaker Model Monitor',
        trap: 'CloudWatch Logs đơn thuần (Model Monitor phân tích độ trôi lệch phân phối dữ liệu).'
      },
      {
        category: 'sagemaker',
        title: 'SageMaker Ground Truth',
        trigger: 'Dán nhãn dữ liệu có sự tham gia của con người (Human-in-the-loop) kết hợp Active Learning tự động hóa dán nhãn ảnh, văn bản, video',
        service: 'SageMaker Ground Truth',
        trap: 'Mechanical Turk đơn lẻ khi dữ liệu nội bộ đòi hỏi bảo mật và kiểm soát.'
      },
      {
        category: 'sagemaker',
        title: 'SageMaker Feature Store',
        trigger: 'Kho lưu trữ tập trung để quản lý, tái sử dụng và chia sẻ các đặc trưng ML (Features) phục vụ cả huấn luyện batch và suy luận độ trễ thấp (online)',
        service: 'SageMaker Feature Store',
        trap: 'S3 hoặc DynamoDB thuần túy (Feature Store có point-in-time time-travel truy xuất dữ liệu).'
      },
      {
        category: 'sagemaker',
        title: 'SageMaker Model Registry',
        trigger: 'Quản lý phiên bản mô hình (Versioning), quy trình phê duyệt triển khai (Approval/Rejection), theo dõi phả hệ (Lineage) và siêu dữ liệu mô hình',
        service: 'SageMaker Model Registry',
        trap: 'S3 bucket versioning (Model Registry lưu trữ metadata, metric đánh giá và trạng thái duyệt).'
      },
      {
        category: 'sagemaker',
        title: 'SageMaker Autopilot',
        trigger: 'Tự động xây dựng mô hình học máy (AutoML) cho dữ liệu dạng bảng với tính minh bạch cao, tự sinh mã nguồn Python notebooks',
        service: 'SageMaker Autopilot',
        trap: 'SageMaker Canvas (Autopilot sinh code minh bạch; Canvas là no-code UI cho business analyst).'
      },
      {
        category: 'sagemaker',
        title: 'SageMaker Canvas',
        trigger: 'Giao diện trực quan kéo thả không cần viết mã (No-code ML) dành cho Business Analysts tạo dự đoán kinh doanh nhanh chóng',
        service: 'SageMaker Canvas',
        trap: 'SageMaker Studio / Notebooks (Canvas hướng tới người không chuyên lập trình).'
      },
      {
        category: 'sagemaker',
        title: 'SageMaker JumpStart',
        trigger: 'Trung tâm khám phá và triển khai 1-click các mô hình nền tảng nguồn mở và thương mại có sẵn kèm giải pháp mẫu (Solution Templates)',
        service: 'SageMaker JumpStart',
        trap: 'Tự tải weights từ HuggingFace về cấu hình EC2 thủ công.'
      },

      // Core AI Services
      {
        category: 'core',
        title: 'Amazon Textract',
        trigger: 'Trích xuất văn bản in, chữ viết tay, biểu mẫu, bảng biểu, cặp key-value từ tài liệu scan, hóa đơn, PDF hợp đồng (OCR nâng cao)',
        service: 'Amazon Textract',
        trap: 'Amazon Rekognition (Rekognition nhận diện vật thể/khuôn mặt; Textract chuyên xử lý form, bảng biểu tài liệu).'
      },
      {
        category: 'core',
        title: 'Amazon Rekognition',
        trigger: 'Phân tích hình ảnh và video: nhận diện khuôn mặt, nhãn vật thể, kiểm duyệt nội dung phản cảm, phát hiện thiết bị bảo hộ PPE',
        service: 'Amazon Rekognition',
        trap: 'Amazon Textract (Không dùng Rekognition để đọc form hay hóa đơn).'
      },
      {
        category: 'core',
        title: 'Amazon Transcribe',
        trigger: 'Chuyển đổi âm thanh cuộc gọi thành văn bản kèm timestamp, phân tách từng người nói trong hội thoại (Speaker Diarization)',
        service: 'Amazon Transcribe',
        trap: 'Amazon Polly (Transcribe: Audio → Text; Polly: Text → Audio).'
      },
      {
        category: 'core',
        title: 'Amazon Polly',
        trigger: 'Chuyển văn bản thành giọng nói nhân tạo tự nhiên, hỗ trợ tùy chỉnh phát âm, ngữ điệu, thì thầm bằng thẻ SSML',
        service: 'Amazon Polly',
        trap: 'Amazon Transcribe (Polly là Text-to-Speech).'
      },
      {
        category: 'core',
        title: 'Amazon Comprehend',
        trigger: 'Xử lý ngôn ngữ tự nhiên (NLP): phân tích sắc thái cảm xúc (Sentiment), trích xuất thực thể, phát hiện ngôn ngữ, bóc tách PII trong văn bản',
        service: 'Amazon Comprehend',
        trap: 'Amazon Translate (Translate chỉ dịch ngữ; Comprehend phân tích ý nghĩa nội hàm văn bản).'
      },
      {
        category: 'core',
        title: 'Amazon Translate',
        trigger: 'Dịch thuật văn bản tự động đa ngôn ngữ theo thời gian thực hoặc hàng loạt với độ chính xác cao',
        service: 'Amazon Translate',
        trap: 'Amazon Comprehend.'
      },
      {
        category: 'core',
        title: 'Amazon Lex',
        trigger: 'Xây dựng chatbot hội thoại thông minh bằng giọng nói và văn bản (ASR + NLU), tích hợp trực tiếp Amazon Connect',
        service: 'Amazon Lex',
        trap: 'Amazon Polly / Bedrock Agents (Lex chuyên nghiệp cho luồng chatbot tương tác khách hàng).'
      },
      {
        category: 'core',
        title: 'Amazon Personalize',
        trigger: 'Hệ thống gợi ý sản phẩm/nội dung cá nhân hóa theo thời gian thực dựa trên lịch sử hành vi người dùng (clickstream, mua hàng)',
        service: 'Amazon Personalize',
        trap: 'SageMaker Autopilot (Personalize là managed recommendation system dựng sẵn).'
      },
      {
        category: 'core',
        title: 'Amazon Forecast',
        trigger: 'Dự báo chuỗi thời gian (Time-series forecasting) về nhu cầu hàng tồn kho, doanh thu tài chính dựa trên dữ liệu lịch sử',
        service: 'Amazon Forecast',
        trap: 'SageMaker Canvas / Autopilot khi bài toán cần chuyên biệt time-series forecasting.'
      },
      {
        category: 'core',
        title: 'Amazon Fraud Detector',
        trigger: 'Tự động phát hiện các hành vi gian lận trực tuyến (tạo tài khoản giả mạo, thanh toán gian lận, lạm dụng khuyến mãi)',
        service: 'Amazon Fraud Detector',
        trap: 'AWS WAF / AWS Shield (WAF chống tấn công web/DDoS, Fraud Detector chống gian lận kinh doanh).'
      },
      {
        category: 'core',
        title: 'AWS Augmented AI (A2I)',
        trigger: 'Thiết lập quy trình cho con người duyệt lại (Human Review) các kết quả dự đoán ML có độ tự tin thấp từ Textract, Rekognition, SageMaker',
        service: 'AWS Augmented AI (A2I)',
        trap: 'Ground Truth (Ground Truth dán nhãn dữ liệu huấn luyện ban đầu; A2I duyệt lại kết quả inference).'
      },
      {
        category: 'core',
        title: 'Amazon Q Business / Developer',
        trigger: 'Trợ lý AI doanh nghiệp tra cứu dữ liệu nội bộ bảo mật (Q Business) / Trợ lý lập trình tự động sinh và tối ưu hóa code (Q Developer)',
        service: 'Amazon Q Suite',
        trap: 'Amazon Bedrock (Q là trợ lý AI đóng gói sẵn dành cho người dùng cuối).'
      },

      // Security & Governance
      {
        category: 'governance',
        title: 'AWS AI Service Cards',
        trigger: 'Nguồn tài liệu chuẩn của AWS giải thích mục đích sử dụng (Intended use cases), giới hạn kỹ thuật (Limitations), và thiết kế AI có trách nhiệm',
        service: 'AWS AI Service Cards',
        trap: 'AWS Whitepapers chung chung (AI Service Cards là tài liệu chính thức theo chuẩn Responsible AI).'
      },
      {
        category: 'governance',
        title: 'Amazon Macie',
        trigger: 'Tự động quét, phát hiện, phân loại và bảo vệ dữ liệu nhạy cảm PII, khóa truy cập, thông tin thẻ tín dụng nằm trong các Amazon S3 buckets',
        service: 'Amazon Macie',
        trap: 'Amazon GuardDuty (GuardDuty phát hiện mối đe dọa an ninh; Macie chuyên phát hiện dữ liệu nhạy cảm trong S3).'
      },
      {
        category: 'governance',
        title: 'AWS Artifact',
        trigger: 'Cổng thông tin tự phục vụ để tải về các báo cáo tuân thủ bảo mật của AWS (SOC, PCI-DSS, ISO) và ký kết thỏa thuận pháp lý (BAA cho HIPAA)',
        service: 'AWS Artifact',
        trap: 'AWS Audit Manager (Artifact là nơi tải báo cáo có sẵn; Audit Manager tự động thu thập bằng chứng từ tài nguyên).'
      },
      {
        category: 'governance',
        title: 'AWS Audit Manager',
        trigger: 'Tự động hóa việc thu thập bằng chứng (Evidence Collection) liên tục từ tài nguyên AWS để phục vụ kiểm toán tuân thủ quy chuẩn',
        service: 'AWS Audit Manager',
        trap: 'AWS Artifact.'
      },
      {
        category: 'governance',
        title: 'AWS KMS (Key Management Service)',
        trigger: 'Quản lý khóa mã hóa Customer Managed Keys (CMK), mã hóa phong bì (Envelope encryption), tự động xoay vòng khóa cho dữ liệu lưu trữ (at rest)',
        service: 'AWS KMS',
        trap: 'AWS CloudHSM (CloudHSM chỉ dùng khi có yêu cầu phần cứng chuyên dụng FIPS 140-2 Level 3).'
      },
      {
        category: 'governance',
        title: 'AWS CloudTrail',
        trigger: 'Ghi nhật ký và giám sát toàn bộ hoạt động gọi API của người dùng và dịch vụ trong tài khoản AWS, phục vụ điều tra truy vết bảo mật',
        service: 'AWS CloudTrail',
        trap: 'Amazon CloudWatch (CloudWatch theo dõi metrics/logs ứng dụng; CloudTrail ghi lại ai đã gọi API nào).'
      },
      {
        category: 'governance',
        title: 'VPC Endpoints (AWS PrivateLink)',
        trigger: 'Kết nối mạng riêng an toàn giữa Amazon VPC của khách hàng với Bedrock hoặc SageMaker mà dữ liệu không bao giờ đi qua Internet công cộng',
        service: 'VPC Endpoints / PrivateLink',
        trap: 'Internet Gateway / NAT Gateway (Đi qua internet công cộng, vi phạm chuẩn bảo mật khắt khe).'
      }
    ];

    // Persistence with localStorage
    function loadStoredState() {
      try {
        const savedAns = localStorage.getItem('aif_user_answers');
        if (savedAns) {
          const parsed = JSON.parse(savedAns);
          Object.assign(userAnswers, parsed);
        }
        const savedBks = localStorage.getItem('aif_bookmarked_ids');
        if (savedBks) {
          const parsed = JSON.parse(savedBks);
          bookmarkedQuestions = new Set(parsed);
        }
        const savedRev = localStorage.getItem('aif_revealed_cards');
        if (savedRev) {
          const parsed = JSON.parse(savedRev);
          parsed.forEach(id => revealedCards.add(id));
        }
        const savedStarted = localStorage.getItem('aif_exam_timer_started') === 'true';
        const savedTime = localStorage.getItem('aif_exam_time');
        if (savedStarted && savedTime) {
          const val = parseInt(savedTime, 10);
          if (!isNaN(val) && val > 0) {
            examTimeRemaining = val;
            isTimerStarted = true;
          } else {
            examTimeRemaining = 85 * 60;
            isTimerStarted = false;
          }
        } else {
          examTimeRemaining = 85 * 60;
          isTimerStarted = false;
        }
        isTimerPaused = true;
        const savedFcMastered = localStorage.getItem('aif_flashcard_mastered');
        if (savedFcMastered) {
          const parsed = JSON.parse(savedFcMastered);
          masteredFlashcardIds = new Set(parsed);
        }
        const savedSubmitted = localStorage.getItem('aif_submitted_sets');
        if (savedSubmitted) {
          const parsed = JSON.parse(savedSubmitted);
          submittedExamSets = new Set(parsed);
        }
        const savedQuizMode = localStorage.getItem('aif_quiz_mode');
        if (savedQuizMode === 'exam' || savedQuizMode === 'study') {
          quizMode = savedQuizMode;
        }
      } catch (e) {
        console.warn('localStorage read error:', e);
      }
    }

    function saveStateToStorage() {
      try {
        localStorage.setItem('aif_user_answers', JSON.stringify(userAnswers));
        localStorage.setItem('aif_bookmarked_ids', JSON.stringify(Array.from(bookmarkedQuestions)));
        localStorage.setItem('aif_revealed_cards', JSON.stringify(Array.from(revealedCards)));
        localStorage.setItem('aif_exam_time', String(examTimeRemaining));
        if (isTimerStarted) {
          localStorage.setItem('aif_exam_timer_started', 'true');
        } else {
          localStorage.removeItem('aif_exam_timer_started');
        }
        localStorage.setItem('aif_flashcard_mastered', JSON.stringify(Array.from(masteredFlashcardIds)));
        localStorage.setItem('aif_submitted_sets', JSON.stringify(Array.from(submittedExamSets)));
        localStorage.setItem('aif_quiz_mode', quizMode);
      } catch (e) {
        console.warn('localStorage save error:', e);
      }
    }

    function getQuestionCorrectLetters(q) {
      if (!q || !q.correctAnswer) return [];
      const results = [];
      const re = /(?:^|\\*\\*|\\s|\\b)([A-E])\\./g;
      let m;
      while ((m = re.exec(q.correctAnswer)) !== null) {
        if (!results.includes(m[1])) results.push(m[1]);
      }
      if (results.length > 0) return results;
      const fallback = q.correctAnswer.match(/^[A-E]/);
      return fallback ? [fallback[0]] : [];
    }

    function isQuestionCorrect(q) {
      const sel = userAnswers[q.id] || [];
      if (sel.length === 0) return false;
      const correct = getQuestionCorrectLetters(q);
      if (q.isMultiple) {
        return sel.length === correct.length && sel.every(k => correct.includes(k));
      } else {
        return sel.length === 1 && sel[0] === correct[0];
      }
    }

    function isQuestionWrong(q) {
      const sel = userAnswers[q.id] || [];
      if (sel.length === 0) return false;
      return !isQuestionCorrect(q);
    }

    function toggleBookmark(qId, event) {
      if (event) event.stopPropagation();
      if (bookmarkedQuestions.has(qId)) {
        bookmarkedQuestions.delete(qId);
        showToast('☆ Đã bỏ đánh dấu câu hỏi');
      } else {
        bookmarkedQuestions.add(qId);
        showToast('⭐ Đã đánh dấu câu hỏi vào sổ tay!');
      }
      saveStateToStorage();
      updateStats();
      renderQuiz();
      renderPalette();
    }

    // Timed Exam Simulator Functions
    function updateTimerControlsUI() {
      const icon = document.getElementById('timer-toggle-icon');
      const text = document.getElementById('timer-toggle-text');
      const btn = document.getElementById('timer-toggle-btn');
      const widget = document.getElementById('exam-timer-widget');
      if (!icon || !text) return;
      if (!isTimerStarted) {
        icon.textContent = '▶️';
        text.textContent = 'Bắt đầu';
        if (btn) btn.title = 'Bắt đầu tính giờ thi (85 phút)';
        if (widget) widget.classList.remove('is-running');
      } else if (isTimerPaused) {
        icon.textContent = '▶️';
        text.textContent = 'Tiếp tục';
        if (btn) btn.title = 'Tiếp tục đếm giờ';
        if (widget) widget.classList.remove('is-running');
      } else {
        icon.textContent = '⏸️';
        text.textContent = 'Tạm dừng';
        if (btn) btn.title = 'Tạm dừng đếm giờ';
        if (widget) widget.classList.add('is-running');
      }
    }

    function startExamTimer() {
      if (timerInterval) clearInterval(timerInterval);
      updateTimerDisplay();
      updateTimerControlsUI();
      timerInterval = setInterval(() => {
        if (isTimerStarted && !isTimerPaused && examTimeRemaining > 0) {
          examTimeRemaining--;
          updateTimerDisplay();
          if (examTimeRemaining % 15 === 0) {
            saveStateToStorage();
          }
          if (examTimeRemaining === 0) {
            clearInterval(timerInterval);
            isTimerStarted = false;
            isTimerPaused = true;
            updateTimerControlsUI();
            showToast('⏰ Đã hết thời gian 85 phút làm bài!');
            submitExam();
          }
        }
      }, 1000);
    }

    function updateTimerDisplay() {
      const display = document.getElementById('exam-timer-display');
      const widget = document.getElementById('exam-timer-widget');
      const headerDisplay = document.getElementById('header-timer-display');
      if (!display && !headerDisplay) return;

      const h = Math.floor(examTimeRemaining / 3600);
      const m = Math.floor((examTimeRemaining % 3600) / 60);
      const s = examTimeRemaining % 60;
      const pad = n => String(n).padStart(2, '0');
      const timeStr = pad(h) + ':' + pad(m) + ':' + pad(s);

      if (display) display.textContent = timeStr;
      if (headerDisplay) headerDisplay.textContent = timeStr;

      if (widget) {
        widget.classList.remove('warning', 'danger');
        if (examTimeRemaining <= 300) {
          widget.classList.add('danger');
        } else if (examTimeRemaining <= 900) {
          widget.classList.add('warning');
        }
      }
    }

    function toggleTimerPause() {
      if (!isTimerStarted) {
        isTimerStarted = true;
        isTimerPaused = false;
        saveStateToStorage();
        updateTimerControlsUI();
        showToast('⏱️ Bắt đầu tính giờ thi thử (85 phút)!');
        return;
      }
      isTimerPaused = !isTimerPaused;
      updateTimerControlsUI();
      saveStateToStorage();
      showToast(isTimerPaused ? '⏸️ Đã tạm dừng đồng hồ đếm giờ' : '▶️ Tiếp tục đếm giờ');
    }

    function resetExamTimer() {
      if (!confirm('Bạn có muốn đặt lại đồng hồ thi thử về 85 phút?')) return;
      examTimeRemaining = 85 * 60;
      isTimerPaused = true;
      isTimerStarted = false;
      updateTimerDisplay();
      updateTimerControlsUI();
      saveStateToStorage();
      showToast('🔄 Đã đặt lại thời gian thi về 85 phút!');
    }

    function retryWrongQuestions() {
      const allQs = getAllQuestions();
      const wrongQs = allQs.filter(q => isQuestionWrong(q));
      if (wrongQs.length === 0) {
        showToast('ℹ️ Bạn không có câu hỏi nào làm sai trong danh sách!');
        return;
      }
      retryingQuestionIds.clear();
      submittedExamSets.delete(currentQuestionSet);
      wrongQs.forEach(q => {
        retryingQuestionIds.add(q.id);
        delete userAnswers[q.id];
        revealedCards.delete(q.id);
        expandedDetailCards.delete(q.id);
      });
      saveStateToStorage();
      updateSubmitBtnUI();
      updateStats();
      filterDomain('wrong');
      renderPalette();
      showToast('🔄 Đã mở lại ' + wrongQs.length + ' câu hỏi sai để bạn luyện lại!');
    }

    function isExamInProgress() {
      return quizMode === 'exam' && !submittedExamSets.has(currentQuestionSet);
    }

    function isExamLocked() {
      return quizMode === 'exam' && submittedExamSets.has(currentQuestionSet);
    }

    function updateSubmitBtnUI() {
      const submitBtn = document.getElementById('submit-exam-btn');
      if (!submitBtn) return;
      if (isExamLocked()) {
        submitBtn.innerHTML = '<span>📊 Xem bảng điểm</span>';
        submitBtn.title = 'Xem lại bảng điểm đã nộp của bộ đề này';
      } else {
        submitBtn.innerHTML = '<span>🚀 Nộp bài thi</span>';
        submitBtn.title = 'Nộp bài thi và nhận bảng điểm chuẩn hóa AWS 100-1000';
      }
    }

    function formatElapsedTime(sec) {
      const safe = Math.max(0, Math.floor(sec));
      const h = Math.floor(safe / 3600);
      const m = Math.floor((safe % 3600) / 60);
      const s = safe % 60;
      const pad = n => String(n).padStart(2, '0');
      if (h > 0) return pad(h) + ':' + pad(m) + ':' + pad(s);
      return pad(m) + ':' + pad(s);
    }

    function submitExam() {
      const allQs = getAllQuestions();
      let correctCount = 0;
      let wrongCount = 0;
      let unattemptedCount = 0;

      const isMock = currentQuestionSet !== 'study-guide';
      const domainScores = {
        1: { name: 'Domain 1: ML Fundamentals', weight: 20, total: 0, correct: 0 },
        2: { name: 'Domain 2: Generative AI & FMs', weight: 24, total: 0, correct: 0 },
        3: { name: 'Domain 3: Applications & Bedrock', weight: 28, total: 0, correct: 0 },
        4: { name: 'Domain 4: Responsible AI', weight: 14, total: 0, correct: 0 },
        5: { name: 'Domain 5: Security & Compliance', weight: 14, total: 0, correct: 0 },
      };

      allQs.forEach(q => {
        if (domainScores[q.domainId]) {
          domainScores[q.domainId].total++;
        }
        const sel = userAnswers[q.id] || [];
        if (sel.length === 0) {
          unattemptedCount++;
        } else if (isQuestionCorrect(q)) {
          correctCount++;
          if (domainScores[q.domainId]) {
            domainScores[q.domainId].correct++;
          }
        } else {
          wrongCount++;
        }
      });

      const scaledScore = allQs.length > 0 ? (100 + Math.round((correctCount / allQs.length) * 900)) : 100;
      const isPassed = scaledScore >= 700;
      const EXAM_TOTAL_SECONDS = 85 * 60;
      const elapsedSeconds = Math.max(0, EXAM_TOTAL_SECONDS - examTimeRemaining);
      const elapsedLabel = formatElapsedTime(elapsedSeconds);
      const timeBoxLabel = (elapsedSeconds > 0 || isTimerStarted) ? 'Thời gian làm' : 'Chưa bật giờ';

      const modalBody = document.getElementById('scoreboard-body');
      if (!modalBody) return;

      let breakdownHtml = '';
      if (!isMock) {
        let domainBarsHtml = Object.keys(domainScores).map(dId => {
          const d = domainScores[dId];
          const pct = d.total > 0 ? Math.round((d.correct / d.total) * 100) : 0;
          const isPassDomain = pct >= 70;
          const fillColor = isPassDomain ? '#10b981' : '#f87171';
          return \`
            <div class="domain-bar-row">
              <div class="domain-bar-meta">
                <span>\${d.name} (\${d.weight}% trọng số)</span>
                <span style="font-weight:700; color:\${fillColor};">\${d.correct}/\${d.total} (\${pct}%)</span>
              </div>
              <div class="domain-progress-track">
                <div class="domain-progress-fill" style="width:\${pct}%; background:\${fillColor};"></div>
              </div>
            </div>
          \`;
        }).join('');
        breakdownHtml = \`
          <div class="domain-bars-header">📈 Phân tích kết quả theo 5 Domain:</div>
          <div class="domain-bars-container">
            \${domainBarsHtml}
          </div>
        \`;
      } else {
        const curMock = (APP_DATA.mockExams || []).find(m => m.id === currentQuestionSet);
        const examName = curMock ? curMock.name : 'Đề thi thử';
        const pct = allQs.length > 0 ? Math.round((correctCount / allQs.length) * 100) : 0;
        const fillColor = isPassed ? '#10b981' : '#f87171';
        breakdownHtml = \`
          <div class="domain-bars-header">📈 Phân tích kết quả \${examName}:</div>
          <div class="domain-bars-container">
            <div class="domain-bar-row">
              <div class="domain-bar-meta">
                <span>Tỷ lệ câu trả lời đúng</span>
                <span style="font-weight:700; color:\${fillColor};">\${correctCount}/\${allQs.length} (\${pct}%)</span>
              </div>
              <div class="domain-progress-track">
                <div class="domain-progress-fill" style="width:\${pct}%; background:\${fillColor};"></div>
              </div>
            </div>
          </div>
        \`;
      }

      modalBody.innerHTML = \`
        <div class="score-hero">
          <div class="score-badge \${isPassed ? 'pass' : 'fail'}">
            \${isPassed ? '🎉 CHÚC MỪNG: BẠN ĐÃ ĐẠT (PASS)' : '⚠️ KẾT QUẢ: CHƯA ĐẠT (FAIL)'}
          </div>
          <div class="score-val">\${scaledScore} <span>/ 1000 điểm</span></div>
          <p class="score-desc">
            \${isPassed
              ? 'Điểm số của bạn vượt ngưỡng 700 điểm chuẩn của kỳ thi AWS Certified AI Practitioner. Bạn đã sẵn sàng đi thi thật!'
              : 'Điểm số của bạn chưa đạt ngưỡng tối thiểu 700/1000 điểm. Hãy kiểm tra lại và ôn lại các câu sai!'}
          </p>
        </div>

        <div class="score-stats-grid">
          <div class="score-stat-box">
            <div class="num correct">\${correctCount}</div>
            <div class="label">Câu đúng</div>
          </div>
          <div class="score-stat-box">
            <div class="num wrong">\${wrongCount}</div>
            <div class="label">Câu sai</div>
          </div>
          <div class="score-stat-box">
            <div class="num unattempted">\${unattemptedCount}</div>
            <div class="label">Chưa làm</div>
          </div>
          <div class="score-stat-box time-box">
            <div class="num elapsed">\${elapsedLabel}</div>
            <div class="label">⏱️ \${timeBoxLabel}</div>
          </div>
        </div>

        \${breakdownHtml}

        <div class="modal-actions">
          \${wrongCount > 0 ? '<button class="modal-btn primary" onclick="reviewWrongFromModal()">🔴 Xem các câu làm sai</button>' : ''}
          <button class="modal-btn secondary" onclick="restartExamFromModal()">🔄 Thi lại bài mới</button>
          <button class="modal-btn secondary" onclick="closeScoreboardModal()">✕ Đóng bảng điểm</button>
        </div>
      \`;

      const modal = document.getElementById('scoreboard-modal');
      if (modal) modal.style.display = 'flex';

      submittedExamSets.add(currentQuestionSet);
      isTimerStarted = false;
      isTimerPaused = true;
      updateTimerControlsUI();
      updateSubmitBtnUI();
      saveStateToStorage();
      updateStats();
      renderQuiz();
      renderPalette();
    }

    function closeScoreboardModal() {
      const modal = document.getElementById('scoreboard-modal');
      if (modal) modal.style.display = 'none';
    }

    function reviewWrongFromModal() {
      closeScoreboardModal();
      filterDomain('wrong');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function restartExamFromModal() {
      closeScoreboardModal();
      resetQuiz();
      resetExamTimer();
    }

    // Cram Sheet Renderer
    function renderCramSheet() {
      const container = document.getElementById('cram-grid-container');
      if (!container) return;

      const filtered = CRAM_DATA.filter(item => {
        if (currentCramFilter === 'all') return true;
        return item.category === currentCramFilter;
      });

      const categoryTitles = {
        bedrock: '⚡ Amazon Bedrock & Generative AI',
        sagemaker: '🛠️ Amazon SageMaker ML Platform',
        core: '🎯 Dịch vụ AI Chuyên biệt (Core AI)',
        governance: '🛡️ Bảo mật, Quản trị & Trách nhiệm'
      };

      const groups = {};
      filtered.forEach(item => {
        if (!groups[item.category]) groups[item.category] = [];
        groups[item.category].push(item);
      });

      container.innerHTML = Object.keys(groups).map(cat => {
        const items = groups[cat];
        const rowsHtml = items.map(item => \`
          <div class="cram-rule-item">
            <div class="cram-trigger">
              <strong>\${item.title}:</strong> \${item.trigger}
            </div>
            <div class="cram-result">
              <span class="cram-service">\${item.service}</span>
              \${item.trap ? \`<span class="cram-trap-warn">⚠️ Bẫy: \${item.trap}</span>\` : ''}
            </div>
          </div>
        \`).join('');

        return \`
          <div class="cram-card" data-category="\${cat}">
            <div class="cram-card-header">
              <span class="cram-card-title">\${categoryTitles[cat] || cat} (\${items.length})</span>
            </div>
            <div class="cram-card-body">
              \${rowsHtml}
            </div>
          </div>
        \`;
      }).join('');
    }

    function filterCramCategory(cat) {
      currentCramFilter = cat;
      document.querySelectorAll('.cram-filter-chip').forEach(c => {
        if (c.getAttribute('data-cram') === cat) c.classList.add('active');
        else c.classList.remove('active');
      });
      renderCramSheet();
    }

    // Global Theory Audio Manager Singleton
    class TheoryAudioManager {
      constructor() {
        this.audio = typeof Audio !== 'undefined' ? new Audio() : {
          addEventListener: function() {},
          play: function() { return Promise.resolve(); },
          pause: function() {},
          playbackRate: 1.0,
          currentTime: 0,
          duration: 480
        };
        this.currentDomainId = null;
        this.speed = typeof localStorage !== 'undefined' ? parseFloat(localStorage.getItem('aif_audio_speed') || '1.0') : 1.0;
        this.audio.playbackRate = this.speed;

        this.audio.addEventListener('timeupdate', () => this.onTimeUpdate());
        this.audio.addEventListener('loadedmetadata', () => this.onTimeUpdate());
        this.audio.addEventListener('ended', () => this.onEnded());
        this.audio.addEventListener('error', (e) => this.onError(e));
        this.audio.addEventListener('play', () => this.updateUI(true));
        this.audio.addEventListener('pause', () => this.updateUI(false));

        if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
          try {
            navigator.mediaSession.setActionHandler('seekforward', () => this.seek(10));
            navigator.mediaSession.setActionHandler('seekbackward', () => this.seek(-10));
          } catch (e) {}
        }
      }

      formatTime(sec) {
        if (!sec || isNaN(sec)) return '00:00';
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
      }

      onTimeUpdate() {
        if (!this.currentDomainId) return;
        const cur = this.audio.currentTime || 0;
        let dur = this.audio.duration;
        if (!dur || isNaN(dur) || !isFinite(dur)) {
          const dObj = (typeof APP_DATA !== 'undefined' && APP_DATA.domains) ? APP_DATA.domains.find(x => x.domainId === this.currentDomainId) : null;
          dur = (dObj && dObj.theoryDuration) ? dObj.theoryDuration : 0;
        }
        const pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;

        const timeEl = document.getElementById('theory-time-' + this.currentDomainId);
        if (timeEl) {
          timeEl.textContent = this.formatTime(cur) + ' / ' + (dur > 0 ? this.formatTime(dur) : '--:--');
        }

        const slider = document.getElementById('theory-seek-' + this.currentDomainId);
        if (slider) {
          slider.value = pct;
        }
      }

      onEnded() {
        this.updateUI(false);
      }

      onError(e) {
        console.warn('Theory audio error:', e);
        this.updateUI(false);
      }

      pause() {
        if (this.audio && !this.audio.paused) {
          this.audio.pause();
          this.updateUI(false);
        }
      }

      stop() {
        this.pause();
        this.currentDomainId = null;
      }

      toggle(domainId) {
        if (typeof questionAudioManager !== 'undefined') {
          questionAudioManager.stop();
        }

        if (this.currentDomainId === domainId) {
          if (this.audio.paused) {
            this.audio.playbackRate = this.speed;
            this.audio.play().catch(() => {});
          } else {
            this.audio.pause();
          }
          return;
        }

        this.currentDomainId = domainId;
        this.audio.src = 'audio/theory/domain-' + domainId + '.mp3';
        this.audio.playbackRate = this.speed;
        this.audio.currentTime = 0;
        this.audio.play().catch(e => console.warn(e));

        if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
          try {
            navigator.mediaSession.metadata = new MediaMetadata({
              title: 'Lý thuyết trọng tâm Domain ' + domainId,
              artist: 'AWS Certified AI Practitioner (AIF-C01)',
              album: 'VieNeu-TTS 48kHz - Studio Mastery',
              artwork: [{ src: 'favicon.svg', sizes: '96x96', type: 'image/svg+xml' }]
            });
          } catch (e) {}
        }
      }

      seek(sec) {
        if (!this.currentDomainId) return;
        if (!this.audio.src) {
          this.audio.src = 'audio/theory/domain-' + this.currentDomainId + '.mp3';
        }
        const cur = this.audio.currentTime || 0;
        let dur = this.audio.duration;
        if (!dur || isNaN(dur) || !isFinite(dur)) {
          const dObj = (typeof APP_DATA !== 'undefined' && APP_DATA.domains) ? APP_DATA.domains.find(x => x.domainId === this.currentDomainId) : null;
          dur = (dObj && dObj.theoryDuration) ? dObj.theoryDuration : 600;
        }
        this.audio.currentTime = Math.max(0, Math.min(dur, cur + sec));
        this.onTimeUpdate();
      }

      seekPercent(pct) {
        if (!this.currentDomainId) return;
        if (!this.audio.src) {
          this.audio.src = 'audio/theory/domain-' + this.currentDomainId + '.mp3';
        }
        let dur = this.audio.duration;
        if (!dur || isNaN(dur) || !isFinite(dur)) {
          const dObj = (typeof APP_DATA !== 'undefined' && APP_DATA.domains) ? APP_DATA.domains.find(x => x.domainId === this.currentDomainId) : null;
          dur = (dObj && dObj.theoryDuration) ? dObj.theoryDuration : 0;
        }
        if (dur > 0) {
          this.audio.currentTime = (pct / 100) * dur;
          this.onTimeUpdate();
        }
      }

      setSpeed(rate) {
        this.speed = rate;
        this.audio.playbackRate = rate;
        try {
          localStorage.setItem('aif_audio_speed', String(rate));
        } catch (e) {}
        this.updateSpeedUI();
      }

      updateSpeedUI() {
        document.querySelectorAll('.theory-speed-btn').forEach(btn => {
          const r = parseFloat(btn.getAttribute('data-speed'));
          if (r === this.speed) btn.classList.add('active');
          else btn.classList.remove('active');
        });
      }

      updateUI(isPlaying) {
        if (!this.currentDomainId) return;
        const bar = document.getElementById('theory-audio-bar-' + this.currentDomainId);
        const icon = document.getElementById('theory-play-icon-' + this.currentDomainId);
        const txt = document.getElementById('theory-play-text-' + this.currentDomainId);

        if (isPlaying) {
          if (bar) bar.classList.add('is-playing');
          if (icon) icon.textContent = '⏸️';
          if (txt) txt.textContent = 'Tạm dừng bài đọc';
        } else {
          if (bar) bar.classList.remove('is-playing');
          if (icon) icon.textContent = '▶️';
          if (txt) txt.textContent = 'Nghe tóm tắt lý thuyết';
        }
        this.updateSpeedUI();
      }
    }

    const theoryAudioManager = new TheoryAudioManager();

    function toggleTheoryAudio(domainId) {
      theoryAudioManager.toggle(domainId);
    }
    function seekTheoryAudio(domainId, sec) {
      if (theoryAudioManager.currentDomainId !== domainId) {
        theoryAudioManager.currentDomainId = domainId;
        theoryAudioManager.audio.src = 'audio/theory/domain-' + domainId + '.mp3';
      }
      theoryAudioManager.seek(sec);
    }
    function onTheorySeekChange(domainId, val) {
      if (theoryAudioManager.currentDomainId !== domainId) {
        theoryAudioManager.currentDomainId = domainId;
        theoryAudioManager.audio.src = 'audio/theory/domain-' + domainId + '.mp3';
      }
      theoryAudioManager.seekPercent(parseFloat(val));
    }
    function setTheorySpeed(rate) {
      theoryAudioManager.setSpeed(rate);
    }

    // Global Question Audio Manager Singleton
    class QuestionAudioManager {
      constructor() {
        this.audio = typeof Audio !== 'undefined' ? new Audio() : {
          addEventListener: function() {},
          play: function() { return Promise.resolve(); },
          pause: function() {},
          playbackRate: 1.0,
          currentTime: 0,
          duration: 45
        };
        this.currentQId = null;
        this.isAutoPlayNext = false;
        this.autoNextTimer = null;
        this.speed = typeof localStorage !== 'undefined' ? parseFloat(localStorage.getItem('aif_audio_speed') || '1.0') : 1.0;
        this.audio.playbackRate = this.speed;

        this.audio.addEventListener('timeupdate', () => this.onTimeUpdate());
        this.audio.addEventListener('loadedmetadata', () => this.onTimeUpdate());
        this.audio.addEventListener('ended', () => this.onEnded());
        this.audio.addEventListener('error', (e) => this.onError(e));

        // MediaSession Action Handlers for Background & Earphone Controls
        if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
          try {
            navigator.mediaSession.setActionHandler('play', () => {
              if (this.currentQId) this.toggle(this.currentQId);
              else if (typeof toggleCurrentOrFirstQuestion === 'function') toggleCurrentOrFirstQuestion();
            });
            navigator.mediaSession.setActionHandler('pause', () => {
              if (this.currentQId) this.toggle(this.currentQId);
            });
            navigator.mediaSession.setActionHandler('nexttrack', () => {
              if (typeof playNextQuestion === 'function') playNextQuestion();
            });
            navigator.mediaSession.setActionHandler('previoustrack', () => {
              if (typeof playPrevQuestion === 'function') playPrevQuestion();
            });
            navigator.mediaSession.setActionHandler('seekforward', () => this.seek(5));
            navigator.mediaSession.setActionHandler('seekbackward', () => this.seek(-5));
          } catch (e) {}
        }
      }

      formatTime(sec) {
        if (!sec || isNaN(sec)) return '00:00';
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
      }

      onTimeUpdate() {
        if (!this.currentQId) return;
        const cur = this.audio.currentTime || 0;
        let dur = this.audio.duration;
        if (!dur || isNaN(dur) || !isFinite(dur)) {
          const qObj = (typeof APP_DATA !== 'undefined' && APP_DATA.domains) ?
            APP_DATA.domains.flatMap(d => d.questions).find(x => x.id === this.currentQId) : null;
          dur = (qObj && qObj.audioDuration) ? qObj.audioDuration : 50;
        }
        const pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;

        const timeLabels = document.querySelectorAll('#q-time-' + this.currentQId);
        timeLabels.forEach(lbl => {
          lbl.textContent = this.formatTime(cur) + ' / ' + this.formatTime(dur);
        });

        const sliders = document.querySelectorAll('#q-seek-' + this.currentQId);
        sliders.forEach(slider => {
          slider.value = pct;
        });
      }

      onEnded() {
        this.stopCurrentUI();
        if (this.isAutoPlayNext) {
          if (this.autoNextTimer) clearTimeout(this.autoNextTimer);
          this.autoNextTimer = setTimeout(() => {
            if (this.isAutoPlayNext && typeof playNextQuestion === 'function') {
              playNextQuestion();
            }
          }, 1500);
        }
      }

      onError(e) {
        console.warn('Audio playback error:', e);
        this.stopCurrentUI();
      }

      stopCurrentUI() {
        if (this.autoNextTimer) {
          clearTimeout(this.autoNextTimer);
          this.autoNextTimer = null;
        }
        if (this.currentQId) {
          const qObj = (typeof APP_DATA !== 'undefined' && APP_DATA.domains) ?
            APP_DATA.domains.flatMap(d => d.questions).find(x => x.id === this.currentQId) : null;
          const durStr = (qObj && qObj.audioDuration) ? ('~' + qObj.audioDuration + 's') : '~50s';

          document.querySelectorAll('#btn-audio-' + this.currentQId).forEach(btn => {
            btn.classList.remove('playing');
            const txt = btn.querySelector('.q-audio-text');
            if (txt) txt.textContent = 'Nghe (' + durStr + ')';
          });
          document.querySelectorAll('#q-player-box-' + this.currentQId).forEach(box => {
            box.style.display = 'none';
          });
          document.querySelectorAll('.q-card').forEach(c => c.classList.remove('audio-active-card'));
        }
      }

      stop() {
        if (this.audio && !this.audio.paused) {
          this.audio.pause();
        }
        this.stopCurrentUI();
        this.currentQId = null;
      }

      toggle(qId) {
        if (typeof theoryAudioManager !== 'undefined') {
          theoryAudioManager.pause();
        }

        if (this.autoNextTimer) {
          clearTimeout(this.autoNextTimer);
          this.autoNextTimer = null;
        }

        if (this.currentQId === qId) {
          if (this.audio.paused) {
            this.audio.play().catch(() => {});
            this.updateButtonPlaying(qId, true);
          } else {
            this.audio.pause();
            this.updateButtonPlaying(qId, false);
          }
          return;
        }

        // Switching to a new question
        this.stopCurrentUI();
        this.currentQId = qId;

        this.audio.src = 'audio/questions/' + qId + '.mp3';
        this.audio.playbackRate = this.speed;

        this.updateButtonPlaying(qId, true);
        document.querySelectorAll('#q-player-box-' + qId).forEach(box => {
          box.style.display = 'block';
        });

        // Highlight card & auto-scroll scoped to currently active tab
        const activePanel = document.querySelector('.tab-panel.active') || document;
        const card = activePanel.querySelector('#card-' + qId) ||
                     activePanel.querySelector('#card-quiz-' + qId) ||
                     activePanel.querySelector('#card-topic-' + qId) ||
                     document.getElementById('card-' + qId);
        if (card) {
          card.classList.add('audio-active-card');
          if (card.offsetParent !== null) {
            card.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }

        this.audio.play().catch(err => {
          console.warn('Play interrupted:', err);
        });

        // MediaSession metadata
        if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
          try {
            navigator.mediaSession.metadata = new MediaMetadata({
              title: 'Giải thích câu hỏi #' + qId.toUpperCase(),
              artist: 'AWS AIF-C01 Prep (VieNeu-TTS)',
              album: 'AIF-C01 Audio Explanations'
            });
          } catch (e) {}
        }
      }

      updateButtonPlaying(qId, isPlaying) {
        document.querySelectorAll('#btn-audio-' + qId).forEach(btn => {
          if (isPlaying) {
            btn.classList.add('playing');
            const txt = btn.querySelector('.q-audio-text');
            if (txt) txt.textContent = 'Đang phát...';
          } else {
            btn.classList.remove('playing');
            const txt = btn.querySelector('.q-audio-text');
            if (txt) txt.textContent = 'Tiếp tục';
          }
        });
        document.querySelectorAll('#q-play-pause-btn-' + qId).forEach(btn => {
          btn.textContent = isPlaying ? '⏸️ Tạm dừng' : '▶️ Phát';
        });
        updatePlaylistGlobalButton(isPlaying);
      }

      seek(offsetSec) {
        if (!this.audio) return;
        let dur = this.audio.duration;
        if (!dur || isNaN(dur) || !isFinite(dur)) {
          const qObj = (typeof APP_DATA !== 'undefined' && APP_DATA.domains) ?
            APP_DATA.domains.flatMap(d => d.questions).find(x => x.id === this.currentQId) : null;
          dur = (qObj && qObj.audioDuration) ? qObj.audioDuration : 60;
        }
        this.audio.currentTime = Math.max(0, Math.min(dur, (this.audio.currentTime || 0) + offsetSec));
        this.onTimeUpdate();
      }

      seekToPct(pct) {
        if (!this.audio) return;
        let dur = this.audio.duration;
        if (!dur || isNaN(dur) || !isFinite(dur)) {
          const qObj = (typeof APP_DATA !== 'undefined' && APP_DATA.domains) ?
            APP_DATA.domains.flatMap(d => d.questions).find(x => x.id === this.currentQId) : null;
          dur = (qObj && qObj.audioDuration) ? qObj.audioDuration : 60;
        }
        if (dur > 0) {
          this.audio.currentTime = (pct / 100) * dur;
          this.onTimeUpdate();
        }
      }

      setSpeed(rate) {
        this.speed = rate;
        this.audio.playbackRate = rate;
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('aif_audio_speed', rate);
        }
        const label = rate.toFixed(1) + 'x';
        document.querySelectorAll('.q-speed-btn').forEach(btn => {
          if (btn.textContent.trim() === label || btn.textContent.indexOf(label) !== -1) btn.classList.add('active');
          else btn.classList.remove('active');
        });
      }
    }

    const questionAudioManager = new QuestionAudioManager();
    window['audio-questions-manager'] = questionAudioManager;

    function toggleQuestionAudio(qId, event) {
      if (event) event.stopPropagation();
      questionAudioManager.toggle(qId);
    }

    function seekQuestionAudio(offsetSec, event) {
      if (event) event.stopPropagation();
      questionAudioManager.seek(offsetSec);
    }

    function onSeekSliderChange(qId, val, event) {
      if (event) event.stopPropagation();
      questionAudioManager.seekToPct(parseFloat(val));
    }

    function setQuestionAudioSpeed(rate, event) {
      if (event) event.stopPropagation();
      questionAudioManager.setSpeed(rate);
    }

    // Playlist Controller Logic
    function toggleAutoPlayNext(isChecked) {
      questionAudioManager.isAutoPlayNext = isChecked;
      document.querySelectorAll('#auto-next-checkbox').forEach(cb => {
        cb.checked = isChecked;
      });
    }

    function getVisibleQuestionIds() {
      const activePanel = document.querySelector('.tab-panel.active');
      if (!activePanel) return [];
      const cards = activePanel.querySelectorAll('.q-card');
      const ids = [];
      cards.forEach(c => {
        const idMatch = c.id.match(/d\d+-q\d+/);
        if (idMatch && !ids.includes(idMatch[0])) ids.push(idMatch[0]);
      });
      if (ids.length > 0) return ids;

      // Fallback: all questions across APP_DATA
      const all = [];
      APP_DATA.domains.forEach(d => {
        d.questions.forEach(q => all.push(q.id));
      });
      return all;
    }

    function playNextQuestion() {
      const ids = getVisibleQuestionIds();
      if (!ids || ids.length === 0) return;

      const curId = questionAudioManager.currentQId;
      if (!curId) {
        questionAudioManager.toggle(ids[0]);
        return;
      }

      const idx = ids.indexOf(curId);
      if (idx !== -1 && idx < ids.length - 1) {
        questionAudioManager.toggle(ids[idx + 1]);
      } else {
        // Reached end of playlist
        questionAudioManager.stopCurrentUI();
        questionAudioManager.currentQId = null;
        updatePlaylistGlobalButton(false);
      }
    }

    function playPrevQuestion() {
      const ids = getVisibleQuestionIds();
      if (!ids || ids.length === 0) return;

      const curId = questionAudioManager.currentQId;
      if (!curId) {
        questionAudioManager.toggle(ids[0]);
        return;
      }

      const idx = ids.indexOf(curId);
      if (idx > 0) {
        questionAudioManager.toggle(ids[idx - 1]);
      } else {
        questionAudioManager.toggle(ids[0]);
      }
    }

    function toggleCurrentOrFirstQuestion() {
      if (questionAudioManager.currentQId && !questionAudioManager.audio.paused) {
        questionAudioManager.audio.pause();
        questionAudioManager.updateButtonPlaying(questionAudioManager.currentQId, false);
        updatePlaylistGlobalButton(false);
        return;
      }

      if (questionAudioManager.currentQId && questionAudioManager.audio.paused) {
        questionAudioManager.audio.play().catch(function() {});
        questionAudioManager.updateButtonPlaying(questionAudioManager.currentQId, true);
        updatePlaylistGlobalButton(true);
        return;
      }

      const ids = getVisibleQuestionIds();
      if (ids.length > 0) {
        questionAudioManager.toggle(ids[0]);
        updatePlaylistGlobalButton(true);
      }
    }

    function updatePlaylistGlobalButton(isPlaying) {
      document.querySelectorAll('#playlist-global-toggle, .playlist-toggle-btn').forEach(btn => {
        btn.textContent = isPlaying ? '⏸️ Tạm dừng' : '▶️ Nghe toàn bộ';
        if (isPlaying) btn.classList.add('playing');
        else btn.classList.remove('playing');
      });
    }

    // Sync dynamic header height for sticky elements
    function syncHeaderHeight() {
      const header = document.querySelector('.app-header');
      if (header) {
        document.documentElement.style.setProperty('--header-height', header.offsetHeight + 'px');
      }
    }
    window.addEventListener('resize', syncHeaderHeight);
    window.addEventListener('orientationchange', syncHeaderHeight);

    // Setup History and Route Handling
    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }

    function parseHash(hashStr) {
      let clean = (hashStr || window.location.hash || '').trim();
      while (clean.startsWith('#') || clean.startsWith('/')) {
        clean = clean.substring(1);
      }
      if (!clean) {
        return { tab: 'topics', domain: 1, subtab: 'all', node: null, palette: false };
      }
      const parts = clean.split('/');
      const tabCandidate = parts[0].toLowerCase();
      const validTabs = ['topics', 'quiz', 'graph', 'matrix', 'ste', 'cram'];
      const tab = validTabs.includes(tabCandidate) ? tabCandidate : 'topics';

      let domain = currentTopicDomain || 1;
      let subtab = 'all';
      let node = null;
      let palette = false;

      if (tab === 'topics') {
        if (parts[1]) {
          const dMatch = parts[1].match(/^d?([1-5])$/i);
          if (dMatch) domain = parseInt(dMatch[1], 10);
        }
        if (parts[2]) {
          const s = parts[2].toLowerCase();
          if (['all', 'p1', 'p2', 'p3'].includes(s)) subtab = s;
        }
      } else if (tab === 'graph') {
        if (parts[1]) {
          node = parts[1];
        }
      } else if (tab === 'quiz') {
        if (parts[1] === 'palette') {
          palette = true;
        }
      } else if (tab === 'matrix') {
        if (parts[1] && parts[1].toLowerCase() === 'pairs') {
          subtab = 'pairs';
        } else {
          subtab = 'matrix';
        }
      } else if (tab === 'ste') {
        if (parts[1] && parts[1].toLowerCase() === 'cards') {
          subtab = 'cards';
        } else {
          subtab = 'table';
        }
      }

      return { tab, domain, subtab, node, palette };
    }

    function updatePageTitle(tab, domain) {
      const baseTitle = 'AWS Certified AI Practitioner (AIF-C01) Mastery Studio';
      const domainTitles = {
        1: 'D1: ML Basics',
        2: 'D2: GenAI & FMs',
        3: 'D3: Applications & Bedrock',
        4: 'D4: Responsible AI',
        5: 'D5: Security & Governance'
      };

      switch (tab) {
        case 'topics':
          const dTitle = domainTitles[domain || currentTopicDomain] || ('Domain ' + (domain || currentTopicDomain));
          document.title = '📚 ' + dTitle + ' | ' + baseTitle;
          break;
        case 'quiz':
          document.title = '📝 Luyện đề thi thử | ' + baseTitle;
          break;
        case 'graph':
          document.title = '🧭 Bản đồ Khái niệm | ' + baseTitle;
          break;
        case 'matrix':
          document.title = '⚡ Ma trận Quyết định & Bẫy | ' + baseTitle;
          break;
        case 'ste':
          document.title = '📖 Từ điển Thuật ngữ | ' + baseTitle;
          break;
        case 'cram':
          document.title = '⚡ Cram Sheet (10 Phút) | ' + baseTitle;
          break;
        default:
          document.title = baseTitle;
      }
    }

    function handleRoute(hashStr, isPopState = false) {
      const route = parseHash(hashStr);

      switchTab(route.tab, false);

      if (route.tab === 'topics') {
        if (route.domain !== currentTopicDomain) {
          switchTopicDomain(route.domain, false);
        }
        if (route.subtab && route.subtab !== 'all') {
          setTimeout(() => {
            switchTopicSubtab(route.subtab);
          }, 80);
        }
      } else if (route.tab === 'graph') {
        if (route.node) {
          setTimeout(() => {
            selectGraphNode(route.node, false);
          }, 80);
        } else {
          closeInspector(false);
        }
      } else if (route.tab === 'quiz') {
        const drawer = document.getElementById('palette-drawer');
        const isCurrentlyOpen = drawer && drawer.style.display !== 'none';
        if (route.palette && !isCurrentlyOpen) {
          togglePalette(false);
        } else if (!route.palette && isCurrentlyOpen) {
          togglePalette(false);
        }
      } else if (route.tab === 'matrix') {
        if (route.subtab === 'pairs') {
          switchMatrixSubtab('pairs');
        } else {
          switchMatrixSubtab('matrix');
        }
      } else if (route.tab === 'ste') {
        if (route.subtab === 'cards') {
          setDictView('cards');
        } else {
          setDictView('table');
        }
      } else if (route.tab === 'cram') {
        renderCramSheet();
      }

      if (route.tab !== 'graph') {
        closeInspector(false);
      }
    }

    // Init App
    window.addEventListener('DOMContentLoaded', () => {
      initTheme();
      loadStoredState();
      syncQuizModeUI();
      syncHeaderHeight();
      renderTopicDomain(currentTopicDomain);
      renderQuiz();
      renderDecisionMatrix();
      renderConfusingPairs();
      renderSTEDictionary();
      initFlashcardData();
      updateFlashcardMasteryStats();
      renderConceptGraph();
      renderCramSheet();
      initScrollListener();
      updateTimerDisplay();
      updateTimerControlsUI();
      startExamTimer();
      updateStats();

      const initialHash = window.location.hash;
      if (initialHash && initialHash !== '#' && initialHash !== '#/') {
        handleRoute(initialHash, false);
      } else {
        switchTab('topics', false);
        history.replaceState({ tab: 'topics', domain: 1, subtab: 'all' }, '', '#topics/d1');
        updatePageTitle('topics', 1);
      }
    });

    window.addEventListener('popstate', () => {
      handleRoute(window.location.hash, true);
    });

    function goToHome() {
      switchTab('topics');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function switchTab(tabId, pushHistory = true) {
      if (typeof theoryAudioManager !== 'undefined' && tabId !== 'topics') {
        theoryAudioManager.pause();
      }
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      document.querySelectorAll('.bottom-nav-item').forEach(b => b.classList.remove('active'));
      
      const targetBtn = Array.from(document.querySelectorAll('.tab-btn')).find(b => {
        const oc = b.getAttribute('onclick') || '';
        return oc.includes("switchTab('" + tabId + "')");
      });
      if (targetBtn) targetBtn.classList.add('active');
      const bottomBtn = document.getElementById('bnav-' + tabId);
      if (bottomBtn) bottomBtn.classList.add('active');
      const panel = document.getElementById('tab-' + tabId);
      if (panel) panel.classList.add('active');

      // Only show exam live progress pill when practicing Quiz
      const statsPill = document.getElementById('header-stats-pill');
      if (statsPill) {
        if (statsPill.classList && statsPill.classList.toggle) {
          statsPill.classList.toggle('is-active', tabId === 'quiz');
        } else if (statsPill.classList) {
          if (tabId === 'quiz') statsPill.classList.add('is-active');
          else statsPill.classList.remove('is-active');
        }
        statsPill.style.display = tabId === 'quiz' ? 'flex' : 'none';
      }

      syncHeaderHeight();

      if (tabId === 'topics') {
        setTimeout(updateTopicScrollspy, 60);
      } else if (tabId === 'cram') {
        renderCramSheet();
      } else if (tabId === 'matrix') {
        if (activeMatrixSubtab === 'pairs') renderConfusingPairs();
        else renderDecisionMatrix();
      } else if (tabId === 'ste') {
        if (dictView === 'cards') renderCurrentFlashcard();
        else renderSTEDictionary();
      }

      updatePageTitle(tabId, currentTopicDomain);

      if (pushHistory) {
        let targetHash = '#' + tabId;
        if (tabId === 'topics') {
          targetHash = '#topics/d' + (currentTopicDomain || 1);
        } else if (tabId === 'matrix' && activeMatrixSubtab === 'pairs') {
          targetHash = '#matrix/pairs';
        } else if (tabId === 'ste' && dictView === 'cards') {
          targetHash = '#ste/cards';
        }
        if (window.location.hash !== targetHash) {
          history.pushState({ tab: tabId, domain: currentTopicDomain, subtab: tabId === 'matrix' ? activeMatrixSubtab : (tabId === 'ste' ? dictView : undefined) }, '', targetHash);
        }
      }

      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    // Topic-Based Study Functions
    function switchTopicDomain(domainId, pushHistory = true) {
      if (typeof theoryAudioManager !== 'undefined') {
        theoryAudioManager.pause();
      }
      currentTopicDomain = domainId;
      document.querySelectorAll('.topic-domain-btn').forEach((btn, idx) => {
        if (idx + 1 === domainId) {
          btn.classList.add('active');
        } else {
          btn.classList.remove('active');
          btn.blur();
        }
      });
      if (document.activeElement && document.activeElement.classList.contains('topic-domain-btn')) {
        document.activeElement.blur();
      }
      renderTopicDomain(domainId);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      setTimeout(updateTopicScrollspy, 60);
      updatePageTitle('topics', domainId);

      if (pushHistory) {
        const targetHash = '#topics/d' + domainId;
        if (window.location.hash !== targetHash) {
          history.pushState({ tab: 'topics', domain: domainId }, '', targetHash);
        }
      }
    }

    function switchTopicSubtab(subId) {
      currentTopicSubtab = subId;
      isScrollspyManual = true;

      // Update active state immediately
      document.querySelectorAll('.topic-subtab-btn').forEach(btn => {
        if (btn.id === 'subtab-' + subId) btn.classList.add('active');
        else btn.classList.remove('active');
      });

      scrollToTopicSubtab(subId);

      setTimeout(() => {
        isScrollspyManual = false;
        updateTopicScrollspy();
      }, 700);

      const targetHash = '#topics/d' + currentTopicDomain + (subId !== 'all' ? '/' + subId : '');
      if (window.location.hash !== targetHash) {
        history.replaceState({ tab: 'topics', domain: currentTopicDomain, subtab: subId }, '', targetHash);
      }
    }

    function scrollToTopicSubtab(subId) {
      const headerEl = document.querySelector('.app-header');
      const subtabsEl = document.getElementById('topic-subtabs');
      const isMobile = window.innerWidth <= 768;
      const headerH = headerEl ? headerEl.offsetHeight : (isMobile ? 40 : 96);
      const subtabsH = subtabsEl ? subtabsEl.offsetHeight : (isMobile ? 68 : 45);
      const totalStickyH = headerH + subtabsH + 12;

      if (subId === 'all') {
        const domainHeader = document.querySelector('.topic-domain-header');
        if (domainHeader) {
          const targetY = domainHeader.getBoundingClientRect().top + window.pageYOffset - (headerH + 15);
          window.scrollTo({ top: Math.max(0, targetY), behavior: 'smooth' });
        } else {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      } else {
        const el = document.getElementById('topic-sec-' + subId);
        if (el) {
          const targetY = el.getBoundingClientRect().top + window.pageYOffset - totalStickyH;
          window.scrollTo({ top: Math.max(0, targetY), behavior: 'smooth' });
        }
      }
    }

    function updateTopicScrollspy() {
      const topicsTab = document.getElementById('tab-topics');
      if (!topicsTab || !topicsTab.classList.contains('active')) return;
      if (isScrollspyManual) return;

      const headerEl = document.querySelector('.app-header');
      const subtabsEl = document.getElementById('topic-subtabs');
      const isMobile = window.innerWidth <= 768;
      const headerH = headerEl ? headerEl.offsetHeight : (isMobile ? 40 : 96);
      const subtabsH = subtabsEl ? subtabsEl.offsetHeight : (isMobile ? 68 : 45);
      const threshold = headerH + subtabsH + 35;

      const p1 = document.getElementById('topic-sec-p1');
      const p2 = document.getElementById('topic-sec-p2');
      const p3 = document.getElementById('topic-sec-p3');

      if (!p1 || !p2 || !p3) return;

      const rect1 = p1.getBoundingClientRect();
      const rect2 = p2.getBoundingClientRect();
      const rect3 = p3.getBoundingClientRect();

      const isBottom = (window.innerHeight + window.scrollY) >= (document.documentElement.scrollHeight - 60);

      let activeId = 'all';

      if (isBottom || rect3.top <= threshold) {
        activeId = 'p3';
      } else if (rect2.top <= threshold) {
        activeId = 'p2';
      } else if (rect1.top <= threshold) {
        activeId = 'p1';
      } else {
        activeId = 'all';
      }

      document.querySelectorAll('.topic-subtab-btn').forEach(btn => {
        if (btn.id === 'subtab-' + activeId) {
          btn.classList.add('active');
        } else {
          btn.classList.remove('active');
        }
      });
    }

    // Floating Back-to-Top
    function scrollToTop() {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function initScrollListener() {
      window.addEventListener('scroll', () => {
        const currentY = window.scrollY;
        const btn = document.getElementById('back-to-top');
        if (btn) {
          if (currentY > 280) {
            btn.classList.add('visible');
          } else {
            btn.classList.remove('visible');
          }
        }
        updateTopicScrollspy();
      }, { passive: true });
    }

    // Question Palette Functions
    function togglePalette(pushHistory = true) {
      isPaletteOpen = !isPaletteOpen;
      const drawer = document.getElementById('palette-drawer');
      const btn = document.getElementById('toggle-palette-btn');
      if (!drawer) return;
      if (isPaletteOpen) {
        drawer.style.display = 'block';
        if (btn) btn.classList.add('shuffle-active');
        renderPalette();
        if (pushHistory && window.location.hash.startsWith('#quiz')) {
          history.pushState({ tab: 'quiz', palette: true }, '', '#quiz/palette');
        }
      } else {
        drawer.style.display = 'none';
        if (btn) btn.classList.remove('shuffle-active');
        if (pushHistory && window.location.hash === '#quiz/palette') {
          history.replaceState({ tab: 'quiz' }, '', '#quiz');
        }
      }
    }

    function setPaletteFilter(filter) {
      paletteFilter = filter;
      renderPalette();
    }

    function scrollToQuestion(qId) {
      const el = document.getElementById('card-quiz-' + qId) || document.getElementById('card-' + qId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.style.borderColor = '#00a4e4';
        el.style.boxShadow = '0 0 20px rgba(0, 164, 228, 0.45)';
        setTimeout(() => {
          el.style.borderColor = '';
          el.style.boxShadow = '';
        }, 1500);
      }
    }

    function renderPalette() {
      const drawer = document.getElementById('palette-drawer');
      if (!drawer || !isPaletteOpen) return;

      const allQs = getAllQuestions();
      const hideExamAnswers = isExamInProgress();
      let answeredCount = 0;
      let correctCount = 0;
      let wrongCount = 0;

      if (hideExamAnswers && (paletteFilter === 'wrong' || paletteFilter === 'correct')) {
        paletteFilter = 'all';
      }

      const items = allQs.map((q, idx) => {
        const userSel = userAnswers[q.id] || [];
        const isAttempted = userSel.length > 0;

        let status = 'unanswered';
        if (isAttempted) {
          answeredCount++;
          if (hideExamAnswers) {
            status = 'answered';
          } else if (isQuestionCorrect(q)) {
            status = 'correct';
            correctCount++;
          } else {
            status = 'wrong';
            wrongCount++;
          }
        }

        return {
          id: q.id,
          num: idx + 1,
          domainId: q.domainId,
          status
        };
      });

      const unansweredCount = allQs.length - answeredCount;

      const filteredItems = items.filter(item => {
        if (paletteFilter === 'all') return true;
        return item.status === paletteFilter;
      });

      const pillsHtml = filteredItems.map(item => \`
        <button class="palette-pill \${item.status}" onclick="scrollToQuestion('\${item.id}')" title="Câu \${item.num}\${item.domainId > 0 ? ' (Domain ' + item.domainId + ')' : ''}">
          \${item.num}
        </button>
      \`).join('');

      const filterBtnsHtml = hideExamAnswers
        ? \`
            <button class="palette-filter-btn \${paletteFilter === 'all' ? 'active' : ''}" onclick="setPaletteFilter('all')">
              Tất cả (\${allQs.length})
            </button>
            <button class="palette-filter-btn \${paletteFilter === 'unanswered' ? 'active' : ''}" onclick="setPaletteFilter('unanswered')">
              Chưa làm (\${unansweredCount})
            </button>
            <button class="palette-filter-btn \${paletteFilter === 'answered' ? 'active' : ''}" style="color:#38bdf8;" onclick="setPaletteFilter('answered')">
              Đã làm (\${answeredCount})
            </button>
          \`
        : \`
            <button class="palette-filter-btn \${paletteFilter === 'all' ? 'active' : ''}" onclick="setPaletteFilter('all')">
              Tất cả (\${allQs.length})
            </button>
            <button class="palette-filter-btn \${paletteFilter === 'unanswered' ? 'active' : ''}" onclick="setPaletteFilter('unanswered')">
              Chưa làm (\${unansweredCount})
            </button>
            <button class="palette-filter-btn \${paletteFilter === 'wrong' ? 'active' : ''}" style="color:#f87171;" onclick="setPaletteFilter('wrong')">
              ❌ Sai (\${wrongCount})
            </button>
            <button class="palette-filter-btn \${paletteFilter === 'correct' ? 'active' : ''}" style="color:#34d399;" onclick="setPaletteFilter('correct')">
              ✅ Đúng (\${correctCount})
            </button>
          \`;

      drawer.innerHTML = \`
        <div class="palette-header">
          <div class="palette-title">
            <span>🔢 Bản đồ câu hỏi (\${answeredCount}/\${allQs.length} đã làm)</span>
          </div>
          <div class="palette-filters">
            \${filterBtnsHtml}
          </div>
        </div>
        <div class="palette-grid">
          \${pillsHtml}
        </div>
      \`;
    }

    function renderTopicDomain(domainId) {
      const d = APP_DATA.domains.find(item => item.domainId === domainId);
      if (!d) return;

      const container = document.getElementById('topic-content-container');
      if (!container) return;

      const weightMatch = d.title.match(/\\((\\d+%)\\)/);
      const weightText = weightMatch ? weightMatch[1] : '';

      // Reading time estimations
      const rawText = (d.theoryHtml || '').replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim();
      const wordCount = rawText ? rawText.split(' ').length : 0;
      const p1Minutes = Math.max(4, Math.round(wordCount / 190));
      const p2Minutes = Math.max(3, Math.round(d.steTerms.length * 0.45));
      const p3Minutes = Math.round(d.questions.length * 1.5);
      const totalMinutes = p1Minutes + p2Minutes + p3Minutes;

      const theorySec = d.theoryDuration || 0;
      const theoryDurationFormatted = theorySec > 0
        ? (String(Math.floor(theorySec / 60)).padStart(2, '0') + ':' + String(Math.floor(theorySec % 60)).padStart(2, '0'))
        : '--:--';

      // Update subtab buttons with dynamic estimated minutes
      const subP1 = document.getElementById('subtab-p1');
      if (subP1) {
        subP1.innerHTML = '<span>📖</span><span class="subtab-text-full">Phần 1: Lý thuyết (~' + p1Minutes + 'p)</span><span class="subtab-text-short">P1: Lý thuyết (~' + p1Minutes + 'p)</span>';
      }
      const subP2 = document.getElementById('subtab-p2');
      if (subP2) {
        subP2.innerHTML = '<span>📘</span><span class="subtab-text-full">Phần 2: Thuật ngữ (~' + p2Minutes + 'p)</span><span class="subtab-text-short">P2: Thuật ngữ (~' + p2Minutes + 'p)</span>';
      }
      const subP3 = document.getElementById('subtab-p3');
      if (subP3) {
        subP3.innerHTML = '<span>🎯</span><span class="subtab-text-full">Phần 3: Tình huống (~' + p3Minutes + 'p)</span><span class="subtab-text-short">P3: Tình huống (~' + p3Minutes + 'p)</span>';
      }

      // STE terms table rows
      const steRows = d.steTerms.map(t => \`
        <tr>
          <td><strong class="ste-term-name">\${t.term}</strong></td>
          <td class="ste-note-cell">\${t.note}</td>
        </tr>
      \`).join('');

      // Questions HTML
      const questionsHtml = renderQuestionsListHtml(d.questions, 'topic');

      container.innerHTML = \`
        <div class="topic-domain-header">
          <div style="display:flex; align-items:center; gap:0.75rem; margin-bottom:0.65rem; flex-wrap:wrap;">
            <span class="brand-badge" style="background:#0284c7;">Domain \${d.domainId}</span>
            <span class="q-type-tag">\${weightText} Trọng số bài thi</span>
            <span class="q-domain-tag">\${d.questions.length} câu hỏi tình huống</span>
            <span class="q-domain-tag" style="background:rgba(16,185,129,0.15); color:#34d399; border-color:rgba(16,185,129,0.3);">\${d.steTerms.length} thuật ngữ</span>
            <span class="reading-time-pill accent">⏱️ Ước tính: ~\${totalMinutes} phút học</span>
          </div>
          <h1 class="topic-domain-title">\${d.title}</h1>
        </div>

        <!-- PHẦN 1: TRỌNG TÂM LÝ THUYẾT -->
        <div class="topic-section-card" id="topic-sec-p1">
          <div class="topic-sec-header">
            <div class="topic-sec-title">
              <span class="topic-sec-num">Phần 1</span>
              <span>Trọng tâm lý thuyết & Decision Trees</span>
              <span class="reading-time-pill" style="margin-left:auto;">⏱️ ~\${p1Minutes} phút đọc</span>
            </div>
            <p style="font-size:0.85rem; color:var(--text-muted); margin-top:0.35rem;">
              Kiến thức cốt lõi, sơ đồ phân cấp, ma trận quyết định và bảng đối chiếu các dịch vụ AWS.
            </p>
          </div>

          <!-- Theory Audio Player Bar -->
          <div class="theory-audio-toolbar" id="theory-audio-bar-\${d.domainId}">
            <div class="theory-audio-main-row">
              <div class="theory-audio-left">
                <button class="theory-play-btn" id="theory-play-btn-\${d.domainId}" onclick="toggleTheoryAudio(\${d.domainId})" title="Nghe tóm tắt lý thuyết">
                  <span class="theory-play-icon" id="theory-play-icon-\${d.domainId}">▶️</span>
                  <span class="theory-play-text" id="theory-play-text-\${d.domainId}">Nghe tóm tắt lý thuyết</span>
                </button>
                <div class="theory-audio-meta">
                  <span class="theory-time-display" id="theory-time-\${d.domainId}">00:00 / \${theoryDurationFormatted}</span>
                </div>
              </div>
              <div class="theory-audio-controls">
                <div class="theory-seek-btns">
                  <button class="theory-ctrl-btn" onclick="seekTheoryAudio(\${d.domainId}, -10)" title="Lùi 10 giây">⏪ 10s</button>
                  <button class="theory-ctrl-btn" onclick="seekTheoryAudio(\${d.domainId}, 10)" title="Tua 10 giây">⏩ 10s</button>
                </div>
                <div class="theory-speed-chips">
                  <button class="theory-speed-btn active" data-speed="1.0" onclick="setTheorySpeed(1.0)">1.0x</button>
                  <button class="theory-speed-btn" data-speed="1.2" onclick="setTheorySpeed(1.2)">1.2x</button>
                  <button class="theory-speed-btn" data-speed="1.5" onclick="setTheorySpeed(1.5)">1.5x</button>
                </div>
              </div>
            </div>
            <div class="theory-seek-row">
              <input type="range" class="theory-seek-slider" id="theory-seek-\${d.domainId}" min="0" max="100" value="0" oninput="onTheorySeekChange(\${d.domainId}, this.value)" aria-label="Thanh thời gian đọc lý thuyết">
            </div>
          </div>

          <div class="theory-content">
            \${d.theoryHtml}
          </div>
        </div>

        <!-- PHẦN 2: BẢNG KHÁI NIỆM THUẬT NGỮ -->
        <div class="topic-section-card" id="topic-sec-p2">
          <div class="topic-sec-header">
            <div class="topic-sec-title">
              <span class="topic-sec-num" style="background:#059669;">Phần 2</span>
              <span>Bảng khái niệm thuật ngữ (\${d.steTerms.length} thuật ngữ)</span>
              <span class="reading-time-pill" style="margin-left:auto;">⏱️ ~\${p2Minutes} phút đọc</span>
            </div>
            <p style="font-size:0.85rem; color:var(--text-muted); margin-top:0.35rem;">
              Đối chiếu nhanh thuật ngữ tiếng Anh và giải thích tiếng Việt.
            </p>
          </div>
          <div class="table-container">
            <table class="matrix-table ste-glossary-table">
              <thead>
                <tr>
                  <th style="width: 32%; min-width: 150px;">Thuật ngữ (English)</th>
                  <th style="width: 68%; min-width: 220px;">Tiếng Việt</th>
                </tr>
              </thead>
              <tbody>
                \${steRows}
              </tbody>
            </table>
          </div>
        </div>

        <!-- PHẦN 3: BỘ CÂU HỎI TÌNH HUỐNG -->
        <div class="topic-section-card" id="topic-sec-p3">
          <div class="topic-sec-header" style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:1rem;">
            <div>
              <div class="topic-sec-title">
                <span class="topic-sec-num" style="background:#7c3aed;">Phần 3</span>
                <span>Bộ câu hỏi tình huống & Phân tích đáp án (\${d.questions.length} câu)</span>
                <span class="reading-time-pill" style="margin-left:0.5rem;">⏱️ ~\${p3Minutes} phút luyện</span>
              </div>
              <p style="font-size:0.85rem; color:var(--text-muted); margin-top:0.35rem;">
                Tình huống thực tế sát đề thi AIF-C01. Bấm vào từng phương án để kiểm tra đúng/sai và xem phân tích bẫy 4 bước.
              </p>
            </div>
            <div style="display:flex; gap:0.5rem; align-items:center;">
              <button class="action-btn" onclick="revealAllTopicQuestions(\${d.domainId})">
                <span>👁️ Mở đáp án phần này</span>
              </button>
              <button class="action-btn" onclick="hideAllTopicQuestions(\${d.domainId})">
                <span>🙈 Ẩn đáp án</span>
              </button>
            </div>
          </div>

          <!-- Continuous Playlist Toolbar (Domain Part 3) -->
          <div class="playlist-toolbar">
            <div class="playlist-info">
              <span class="playlist-icon">🎧</span>
              <span class="playlist-title">Nghe Rảnh Tay Domain \${d.domainId}</span>
              <span class="playlist-badge">\${d.questions.length} câu</span>
            </div>
            <div class="playlist-actions">
              <button class="playlist-btn" onclick="playPrevQuestion()" title="Câu trước">⏮️ Trước</button>
              <button class="playlist-btn primary playlist-toggle-btn" onclick="toggleCurrentOrFirstQuestion()">▶️ Nghe phần này</button>
              <button class="playlist-btn" onclick="playNextQuestion()" title="Câu tiếp theo">Tiếp ⏭️</button>
              <label class="auto-next-label">
                <input type="checkbox" id="auto-next-checkbox" onchange="toggleAutoPlayNext(this.checked)">
                <span>Tự động chuyển câu</span>
              </label>
            </div>
          </div>

          <div class="questions-grid">
            \${questionsHtml}
          </div>
        </div>
      \`;
      updateTopicScrollspy();
      if (typeof theoryAudioManager !== 'undefined') {
        const isCurrent = theoryAudioManager.currentDomainId === domainId;
        theoryAudioManager.updateUI(isCurrent && !theoryAudioManager.audio.paused);
        if (isCurrent) {
          theoryAudioManager.onTimeUpdate();
        }
      }
    }

    function revealAllTopicQuestions(domainId) {
      const d = APP_DATA.domains.find(item => item.domainId === domainId);
      if (!d) return;
      d.questions.forEach(q => revealedCards.add(q.id));
      renderTopicDomain(domainId);
      renderQuiz();
      showToast(\`👁️ Đã mở đáp án cho tất cả câu hỏi Domain \${domainId}!\`);
    }

    function hideAllTopicQuestions(domainId) {
      const d = APP_DATA.domains.find(item => item.domainId === domainId);
      if (!d) return;
      d.questions.forEach(q => {
        revealedCards.delete(q.id);
        expandedDetailCards.delete(q.id);
      });
      renderTopicDomain(domainId);
      renderQuiz();
      showToast(\`🙈 Đã ẩn đáp án cho Domain \${domainId}!\`);
    }

    // Render Decision Matrix with search
    function renderDecisionMatrix() {
      const tbody = document.getElementById('matrix-tbody');
      const countEl = document.getElementById('matrix-count');
      const q = matrixSearchQuery.toLowerCase().trim();

      const filtered = APP_DATA.decisionMatrix.filter(row => {
        if (!q) return true;
        const text = (row.scenario + ' ' + row.service + ' ' + row.trap).toLowerCase();
        return text.includes(q);
      });

      if (countEl) countEl.textContent = \`\${filtered.length}/\${APP_DATA.decisionMatrix.length} kết quả\`;

      if (filtered.length === 0) {
        tbody.innerHTML = \`
          <tr>
            <td colspan="3" style="text-align:center; padding:2.5rem; color:var(--text-dim);">
              Không tìm thấy tình huống nào phù hợp với từ khóa "\${matrixSearchQuery}".
            </td>
          </tr>
        \`;
        return;
      }

      tbody.innerHTML = filtered.map(row => {
        const scenarioFormatted = row.scenario
          .replace(/\\$\\s*\\\\rightarrow\\s*\\$/g, ' &rarr; ')
          .replace(/\\$\\s*\\\\to\\s*\\$/g, ' &rarr; ')
          .replace(/\\\\rightarrow/g, ' &rarr; ')
          .replace(/\\\\to\\b/g, ' &rarr; ');
        return \`
          <tr>
            <td>\${scenarioFormatted}</td>
            <td><span class="service-tag">\${row.service}</span></td>
            <td><span class="trap-tag">\${row.trap}</span></td>
          </tr>
        \`;
      }).join('');
    }

    function handleMatrixSearch(val) {
      matrixSearchQuery = val;
      const clearBtn = document.getElementById('matrix-search-clear');
      if (clearBtn) clearBtn.style.display = val.trim() ? 'flex' : 'none';
      renderDecisionMatrix();
    }

    function clearMatrixSearch() {
      const input = document.getElementById('matrix-search');
      if (input) {
        input.value = '';
        handleMatrixSearch('');
        input.focus();
      }
    }

    // Render STE Dictionary with search and domain filter
    function renderSTEDictionary() {
      const tbody = document.getElementById('ste-tbody');
      const countEl = document.getElementById('ste-count');
      const q = steSearchQuery.toLowerCase().trim();

      const allTerms = [];
      APP_DATA.domains.forEach(d => {
        d.steTerms.forEach(t => allTerms.push({ ...t, domainId: d.domainId }));
      });

      const filtered = allTerms.filter(t => {
        if (steDomainFilter !== 'all' && t.domainId !== steDomainFilter) return false;
        if (q) {
          const text = (t.term + ' ' + t.definition + ' ' + t.keywords + ' ' + t.note).toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      });

      if (countEl) countEl.textContent = \`\${filtered.length}/\${allTerms.length} thuật ngữ\`;

      if (filtered.length === 0) {
        tbody.innerHTML = \`
          <tr>
            <td colspan="2" style="text-align:center; padding:2.5rem; color:var(--text-dim);">
              Không tìm thấy thuật ngữ nào phù hợp với từ khóa "\${steSearchQuery}".
            </td>
          </tr>
        \`;
        return;
      }

      tbody.innerHTML = filtered.map(t => \`
        <tr>
          <td>
            <div style="display:flex; flex-direction:column; gap:0.35rem;">
              <strong class="ste-term-name">\${t.term}</strong>
              <span class="q-domain-tag" style="align-self:flex-start; font-size:0.7rem; padding:0.15rem 0.45rem;">Domain \${t.domainId}</span>
            </div>
          </td>
          <td class="ste-note-cell">\${t.note}</td>
        </tr>
      \`).join('');
    }

    function handleSTESearch(val) {
      steSearchQuery = val;
      const clearBtn = document.getElementById('ste-search-clear');
      if (clearBtn) clearBtn.style.display = val.trim() ? 'flex' : 'none';
      renderSTEDictionary();
    }

    function clearSTESearch() {
      const input = document.getElementById('ste-search');
      if (input) {
        input.value = '';
        handleSTESearch('');
        input.focus();
      }
    }

    function filterSTEDomain(domainId) {
      steDomainFilter = domainId;
      document.querySelectorAll('.ste-filter-chip').forEach(c => {
        if (domainId === 'all' && c.textContent.includes('Tất cả')) c.classList.add('active');
        else if (c.textContent.startsWith('D' + domainId)) c.classList.add('active');
        else c.classList.remove('active');
      });
      renderSTEDictionary();
    }

    // Confusing Pairs Hub & 3D Flashcards Logic
    function switchMatrixSubtab(subId) {
      activeMatrixSubtab = subId;
      const tblBtn = document.getElementById('subtab-matrix-btn');
      const pairsBtn = document.getElementById('subtab-pairs-btn');
      const tblView = document.getElementById('matrix-subtab-table-view');
      const pairsView = document.getElementById('matrix-subtab-pairs-view');

      if (subId === 'matrix') {
        if (tblBtn) tblBtn.classList.add('active');
        if (pairsBtn) pairsBtn.classList.remove('active');
        if (tblView) tblView.style.display = 'block';
        if (pairsView) pairsView.style.display = 'none';
        renderDecisionMatrix();
        history.replaceState({ tab: 'matrix', subtab: 'matrix' }, '', '#matrix');
      } else {
        if (pairsBtn) pairsBtn.classList.add('active');
        if (tblBtn) tblBtn.classList.remove('active');
        if (tblView) tblView.style.display = 'none';
        if (pairsView) pairsView.style.display = 'block';
        renderConfusingPairs();
        history.replaceState({ tab: 'matrix', subtab: 'pairs' }, '', '#matrix/pairs');
      }
    }

    function renderConfusingPairs() {
      const container = document.getElementById('confusing-pairs-grid');
      if (!container) return;

      container.innerHTML = CONFUSING_PAIRS_DATA.map(function(pair, idx) {
        return '<div class="versus-card" id="' + pair.id + '">' +
          '<div class="versus-card-header">' +
            '<div class="versus-title"><span>#' + (idx + 1) + '. ' + pair.title + '</span></div>' +
            '<span class="versus-badge">' + pair.category + '</span>' +
          '</div>' +
          '<div class="versus-cols">' +
            '<div class="versus-col service-a">' +
              '<span class="versus-svc-name">🔹 ' + pair.serviceA.name + '</span>' +
              '<p class="versus-svc-desc">' + pair.serviceA.desc + '</p>' +
              '<div class="versus-triggers">🎯 Triggers: ' + pair.serviceA.triggers + '</div>' +
            '</div>' +
            '<div class="versus-col service-b">' +
              '<span class="versus-svc-name">🔸 ' + pair.serviceB.name + '</span>' +
              '<p class="versus-svc-desc">' + pair.serviceB.desc + '</p>' +
              '<div class="versus-triggers">🎯 Triggers: ' + pair.serviceB.triggers + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="versus-difference-box">⚖️ <strong>Quy tắc quyết định then chốt:</strong> ' + pair.difference + '</div>' +
          '<div class="versus-trap-box">⚠️ <strong>Cảnh báo bẫy phòng thi:</strong> ' + pair.trap + '</div>' +
        '</div>';
      }).join('');
    }

    function initFlashcardData() {
      if (isFlashcardsInitialized || allFlashcardsList.length > 0) return;
      isFlashcardsInitialized = true;
      const validIds = new Set();
      APP_DATA.domains.forEach(function(d) {
        d.steTerms.forEach(function(t) {
          const slug = t.term.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          const cardId = 'fc-' + d.domainId + '-' + slug;
          validIds.add(cardId);
          allFlashcardsList.push({
            id: cardId,
            term: t.term,
            definition: t.definition,
            keywords: t.keywords,
            note: t.note,
            domainId: d.domainId
          });
        });
      });
      // Drop stale sequential IDs from older versions so mastery stats stay accurate
      let pruned = false;
      Array.from(masteredFlashcardIds).forEach(function(id) {
        if (!validIds.has(id)) {
          masteredFlashcardIds.delete(id);
          pruned = true;
        }
      });
      if (pruned) saveStateToStorage();
      applyFlashcardFilter();
    }

    function applyFlashcardFilter() {
      initFlashcardData();
      if (flashcardDomainFilter === 'all') {
        activeFlashcardDeck = [...allFlashcardsList];
      } else if (flashcardDomainFilter === 'mastered') {
        activeFlashcardDeck = allFlashcardsList.filter(function(t) { return masteredFlashcardIds.has(t.id); });
      } else if (flashcardDomainFilter === 'unmastered') {
        activeFlashcardDeck = allFlashcardsList.filter(function(t) { return !masteredFlashcardIds.has(t.id); });
      } else {
        const dId = parseInt(flashcardDomainFilter, 10);
        activeFlashcardDeck = allFlashcardsList.filter(function(t) { return t.domainId === dId; });
      }
      flashcardCurrentIndex = 0;
      updateFlashcardMasteryStats();
      renderCurrentFlashcard();
    }

    function setDictView(viewMode) {
      dictView = viewMode;
      const tblBtn = document.getElementById('subtab-ste-table-btn');
      const cardsBtn = document.getElementById('subtab-ste-cards-btn');
      const tblView = document.getElementById('ste-subtab-table-view');
      const cardsView = document.getElementById('ste-subtab-cards-view');

      if (viewMode === 'table') {
        if (tblBtn) tblBtn.classList.add('active');
        if (cardsBtn) cardsBtn.classList.remove('active');
        if (tblView) tblView.style.display = 'block';
        if (cardsView) cardsView.style.display = 'none';
        renderSTEDictionary();
        history.replaceState({ tab: 'ste', subtab: 'table' }, '', '#ste');
      } else {
        if (cardsBtn) cardsBtn.classList.add('active');
        if (tblBtn) tblBtn.classList.remove('active');
        if (tblView) tblView.style.display = 'none';
        if (cardsView) cardsView.style.display = 'block';
        initFlashcardData();
        applyFlashcardFilter();
        history.replaceState({ tab: 'ste', subtab: 'cards' }, '', '#ste/cards');
      }
    }

    function updateFlashcardMasteryStats() {
      initFlashcardData();
      const masteredCount = masteredFlashcardIds.size;
      const totalCount = allFlashcardsList.length;
      const pct = totalCount > 0 ? Math.round((masteredCount / totalCount) * 100) : 0;

      const subtabCount = document.getElementById('fc-mastered-count-subtab');
      if (subtabCount) subtabCount.textContent = masteredCount;
      const subtabCountShort = document.getElementById('fc-mastered-count-subtab-short');
      if (subtabCountShort) subtabCountShort.textContent = masteredCount;

      const statMastered = document.getElementById('fc-mastered-stat');
      if (statMastered) statMastered.textContent = masteredCount;

      const statTotal = document.getElementById('fc-total-stat');
      if (statTotal) statTotal.textContent = totalCount;

      const statPct = document.getElementById('fc-pct-stat');
      if (statPct) statPct.textContent = pct + '%';

      const progressFill = document.getElementById('fc-progress-fill');
      if (progressFill) progressFill.style.width = pct + '%';
    }

    function renderCurrentFlashcard() {
      const cardEl = document.getElementById('fc-card-element');
      if (cardEl) cardEl.classList.remove('is-flipped');
      isFlashcardFlipped = false;

      const idxEl = document.getElementById('fc-current-idx');
      const totalEl = document.getElementById('fc-total-count');

      if (activeFlashcardDeck.length === 0) {
        if (idxEl) idxEl.textContent = '0';
        if (totalEl) totalEl.textContent = '0';
        const frontTerm = document.getElementById('fc-front-term');
        if (frontTerm) frontTerm.textContent = 'Không có thẻ nào';
        const frontHint = document.getElementById('fc-front-hint');
        if (frontHint) frontHint.textContent = 'Không có thuật ngữ nào phù hợp với bộ lọc này.';
        const frontDomain = document.getElementById('fc-front-domain');
        if (frontDomain) frontDomain.textContent = '--';
        const backTerm = document.getElementById('fc-back-term');
        if (backTerm) backTerm.textContent = '--';
        const backDef = document.getElementById('fc-back-definition');
        if (backDef) backDef.textContent = '--';
        const backKw = document.getElementById('fc-back-keywords');
        if (backKw) backKw.textContent = '--';
        const backNote = document.getElementById('fc-back-note');
        if (backNote) backNote.textContent = '--';
        return;
      }

      if (flashcardCurrentIndex >= activeFlashcardDeck.length) {
        flashcardCurrentIndex = 0;
      } else if (flashcardCurrentIndex < 0) {
        flashcardCurrentIndex = activeFlashcardDeck.length - 1;
      }

      const card = activeFlashcardDeck[flashcardCurrentIndex];
      const isMastered = masteredFlashcardIds.has(card.id);

      if (idxEl) idxEl.textContent = flashcardCurrentIndex + 1;
      if (totalEl) totalEl.textContent = activeFlashcardDeck.length;

      // Front
      const frontDomain = document.getElementById('fc-front-domain');
      if (frontDomain) frontDomain.textContent = 'Domain ' + card.domainId;
      const frontMasteredTag = document.getElementById('fc-front-mastered-tag');
      if (frontMasteredTag) frontMasteredTag.style.display = isMastered ? 'inline-block' : 'none';
      const frontTerm = document.getElementById('fc-front-term');
      if (frontTerm) frontTerm.textContent = card.term;
      const frontHint = document.getElementById('fc-front-hint');
      if (frontHint) frontHint.textContent = 'Bấm thẻ hoặc phím Space để xem định nghĩa & từ khóa bẫy đề thi';

      // Back
      const backDomain = document.getElementById('fc-back-domain');
      if (backDomain) backDomain.textContent = 'Domain ' + card.domainId;
      const backTerm = document.getElementById('fc-back-term');
      if (backTerm) backTerm.textContent = card.term;
      const backDef = document.getElementById('fc-back-definition');
      if (backDef) backDef.textContent = card.definition;
      const backKw = document.getElementById('fc-back-keywords');
      if (backKw) backKw.textContent = card.keywords;
      const backNote = document.getElementById('fc-back-note');
      if (backNote) backNote.textContent = card.note;

      // Mastery button
      const toggleBtn = document.getElementById('fc-mastery-toggle-btn');
      const btnIcon = document.getElementById('fc-mastery-btn-icon');
      const btnText = document.getElementById('fc-mastery-btn-text');

      if (toggleBtn) {
        if (isMastered) {
          toggleBtn.classList.add('mastered');
          if (btnIcon) btnIcon.textContent = '✅';
          if (btnText) btnText.textContent = 'Đã thuộc (Bấm để hủy)';
        } else {
          toggleBtn.classList.remove('mastered');
          if (btnIcon) btnIcon.textContent = '☆';
          if (btnText) btnText.textContent = 'Đánh dấu đã thuộc';
        }
      }
    }

    function flipFlashcard() {
      const cardEl = document.getElementById('fc-card-element');
      if (!cardEl) return;
      isFlashcardFlipped = !isFlashcardFlipped;
      if (isFlashcardFlipped) {
        cardEl.classList.add('is-flipped');
      } else {
        cardEl.classList.remove('is-flipped');
      }
    }

    function nextFlashcard() {
      if (activeFlashcardDeck.length <= 1) return;
      flashcardCurrentIndex = (flashcardCurrentIndex + 1) % activeFlashcardDeck.length;
      renderCurrentFlashcard();
    }

    function prevFlashcard() {
      if (activeFlashcardDeck.length <= 1) return;
      flashcardCurrentIndex = (flashcardCurrentIndex - 1 + activeFlashcardDeck.length) % activeFlashcardDeck.length;
      renderCurrentFlashcard();
    }

    function toggleMasterCurrentCard(e) {
      if (e) e.stopPropagation();
      if (activeFlashcardDeck.length === 0) return;
      const card = activeFlashcardDeck[flashcardCurrentIndex];
      if (masteredFlashcardIds.has(card.id)) {
        masteredFlashcardIds.delete(card.id);
        showToast('☆ Đã chuyển thẻ về mục Cần ôn lại');
      } else {
        masteredFlashcardIds.add(card.id);
        showToast('⭐ Tuyệt vời! Đã ghi nhận bạn thuộc thẻ này!');
      }
      saveStateToStorage();
      updateFlashcardMasteryStats();
      renderCurrentFlashcard();
    }

    function shuffleFlashcardsDeck() {
      if (activeFlashcardDeck.length <= 1) return;
      for (let i = activeFlashcardDeck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const temp = activeFlashcardDeck[i];
        activeFlashcardDeck[i] = activeFlashcardDeck[j];
        activeFlashcardDeck[j] = temp;
      }
      flashcardCurrentIndex = 0;
      renderCurrentFlashcard();
      showToast('🔀 Đã xáo trộn ngẫu nhiên thứ tự các thẻ!');
    }

    function filterFlashcardDomain(filterVal) {
      flashcardDomainFilter = filterVal;
      document.querySelectorAll('.fc-filter-chip').forEach(function(c) {
        const f = c.getAttribute('data-fc-filter');
        if (f === String(filterVal)) c.classList.add('active');
        else c.classList.remove('active');
      });
      applyFlashcardFilter();
    }

    // Flashcard Keyboard Navigation
    window.addEventListener('keydown', function(e) {
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement && document.activeElement.tagName)) return;
      const steTab = document.getElementById('tab-ste');
      const isSteActive = steTab && steTab.classList.contains('active');
      if (isSteActive && dictView === 'cards') {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          flipFlashcard();
        } else if (e.code === 'ArrowRight') {
          e.preventDefault();
          nextFlashcard();
        } else if (e.code === 'ArrowLeft') {
          e.preventDefault();
          prevFlashcard();
        } else if (e.code === 'KeyM') {
          e.preventDefault();
          toggleMasterCurrentCard();
        }
      }
    });

    // Flatten all questions with optional shuffle ordering
    function getAllQuestions() {
      let originalList = [];
      
      if (currentQuestionSet === 'study-guide') {
        APP_DATA.domains.forEach(d => {
          d.questions.forEach(q => originalList.push(q));
        });
      } else {
        // Mock exam
        const mockExam = (APP_DATA.mockExams || []).find(me => me.id === currentQuestionSet);
        if (mockExam) {
          originalList = mockExam.questions;
        }
      }

      if (!isShuffled || !customQuestionOrder) {
        return originalList;
      }

      const map = new Map(originalList.map(q => [q.id, q]));
      const orderedList = [];
      customQuestionOrder.forEach(id => {
        if (map.has(id)) orderedList.push(map.get(id));
      });
      return orderedList;
    }

    function switchQuestionSet(setId) {
      currentQuestionSet = setId;
      isShuffled = false;
      customQuestionOrder = null;
      currentDomainFilter = 'all';
      searchQuery = '';
      const searchBox = document.getElementById('quiz-search');
      if (searchBox) searchBox.value = '';
      
      // Update selector dropdown
      const selectEl = document.getElementById('quiz-set-select');
      if (selectEl && selectEl.value !== setId) selectEl.value = setId;
      
      // Update filter chips visibility
      const domainChips = document.querySelectorAll('.filter-chip[data-filter]');
      const allQs = getAllQuestions();
      const isMock = setId !== 'study-guide';
      domainChips.forEach(chip => {
        const filter = chip.getAttribute('data-filter');
        if (filter === 'all') {
          chip.textContent = 'Tất cả (' + allQs.length + ')';
          chip.classList.add('active');
        } else if (['1','2','3','4','5'].includes(filter)) {
          chip.style.display = isMock ? 'none' : '';
          chip.classList.remove('active');
        } else {
          chip.classList.remove('active');
        }
      });
      
      // Update quiz header
      const shuffleBtn = document.getElementById('shuffle-btn');
      const unshuffleBtn = document.getElementById('unshuffle-btn');
      if (shuffleBtn) shuffleBtn.style.display = '';
      if (unshuffleBtn) unshuffleBtn.style.display = 'none';
      
      retryingQuestionIds.clear();
      updateStats();
      renderQuiz();
      renderPalette();
    }

    // Shuffle Exam Logic
    function shuffleQuestions() {
      let baseList = [];
      if (currentQuestionSet === 'study-guide') {
        APP_DATA.domains.forEach(d => {
          d.questions.forEach(q => baseList.push(q));
        });
      } else {
        const mockExam = (APP_DATA.mockExams || []).find(me => me.id === currentQuestionSet);
        if (mockExam) {
          baseList = mockExam.questions;
        }
      }

      // Fisher-Yates shuffle
      const shuffled = [...baseList];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }

      customQuestionOrder = shuffled.map(q => q.id);
      isShuffled = true;
      updateShuffleButtons();
      renderQuiz();
      renderPalette();
      showToast('🔀 Đã xáo trộn ngẫu nhiên thứ tự ' + baseList.length + ' câu hỏi!');
    }

    function unshuffleQuestions() {
      isShuffled = false;
      customQuestionOrder = null;
      updateShuffleButtons();
      renderQuiz();
      renderPalette();
      showToast(currentQuestionSet === 'study-guide' ? '↩️ Đã khôi phục thứ tự chuẩn theo Domain!' : '↩️ Đã khôi phục thứ tự gốc của đề thi!');
    }

    function updateShuffleButtons() {
      const shuffleBtn = document.getElementById('shuffle-btn');
      const unshuffleBtn = document.getElementById('unshuffle-btn');
      if (!shuffleBtn || !unshuffleBtn) return;

      if (isShuffled) {
        shuffleBtn.classList.add('shuffle-active');
        shuffleBtn.innerHTML = '<span>🎲 Trộn lại</span>';
        unshuffleBtn.style.display = 'flex';
      } else {
        shuffleBtn.classList.remove('shuffle-active');
        shuffleBtn.innerHTML = '<span>🔀 Trộn đề</span>';
        unshuffleBtn.style.display = 'none';
      }
    }

    function showToast(msg) {
      let toast = document.getElementById('quiz-toast');
      if (!toast) {
        toast = document.createElement('div');
        toast.id = 'quiz-toast';
        toast.className = 'quiz-toast';
        document.body.appendChild(toast);
      }
      toast.textContent = msg;
      toast.classList.add('show');
      if (window.toastTimeout) clearTimeout(window.toastTimeout);
      window.toastTimeout = setTimeout(() => {
        toast.classList.remove('show');
      }, 2200);
    }

    // Filter Logic
    function filterDomain(domainId) {
      if (domainId === 'wrong' && isExamInProgress()) {
        showToast('🔒 Đang ở Chế độ Thi — hãy nộp bài trước khi lọc câu sai!');
        return;
      }
      currentDomainFilter = domainId;
      document.querySelectorAll('.filter-chip').forEach(c => {
        const dFilter = c.getAttribute('data-filter');
        if (dFilter) {
          if (String(domainId) === dFilter) c.classList.add('active');
          else c.classList.remove('active');
        } else {
          if (domainId === 'all' && c.textContent.includes('Tất cả')) c.classList.add('active');
          else if (typeof domainId === 'number' && c.textContent.startsWith('D' + domainId)) c.classList.add('active');
          else c.classList.remove('active');
        }
      });
      renderQuiz();
    }

    function handleSearch(val) {
      searchQuery = val.toLowerCase().trim();
      const clearBtn = document.getElementById('quiz-search-clear');
      if (clearBtn) clearBtn.style.display = searchQuery ? 'flex' : 'none';
      renderQuiz();
    }

    function clearQuizSearch() {
      const input = document.getElementById('quiz-search');
      if (input) {
        input.value = '';
        handleSearch('');
        input.focus();
      }
    }

    function syncQuizModeUI() {
      const examBtn = document.getElementById('mode-exam-btn');
      const studyBtn = document.getElementById('mode-study-btn');
      const timerWidget = document.getElementById('exam-timer-widget');
      const submitBtn = document.getElementById('submit-exam-btn');
      if (examBtn && studyBtn) {
        if (quizMode === 'exam') {
          examBtn.classList.add('active');
          studyBtn.classList.remove('active');
          if (timerWidget) timerWidget.style.display = 'inline-flex';
          if (submitBtn) submitBtn.style.display = 'inline-flex';
        } else {
          studyBtn.classList.add('active');
          examBtn.classList.remove('active');
          if (timerWidget) timerWidget.style.display = 'none';
          if (submitBtn) submitBtn.style.display = 'none';
        }
      }
    }

    // Quiz Mode Switcher
    function setQuizMode(mode) {
      quizMode = mode === 'study' ? 'study' : 'exam';
      syncQuizModeUI();
      saveStateToStorage();
      updateSubmitBtnUI();
      updateStats();
      renderQuiz();
      renderPalette();
    }

    function toggleCardExplanation(qId, event, prefix = 'quiz') {
      if (event) event.stopPropagation();
      if (prefix === 'quiz' && isExamInProgress()) {
        showToast('🔒 Đang ở Chế độ Thi — hãy nộp bài để xem đáp án & giải thích!');
        return;
      }
      if (revealedCards.has(qId)) {
        revealedCards.delete(qId);
        expandedDetailCards.delete(qId);
      } else {
        revealedCards.add(qId);
      }
      saveStateToStorage();
      renderQuiz();
      renderTopicDomain(currentTopicDomain);
    }

    function toggleDetailedExplanation(qId, event) {
      if (event) event.stopPropagation();
      const isExpanding = !expandedDetailCards.has(qId);
      if (isExpanding) {
        expandedDetailCards.add(qId);
      } else {
        expandedDetailCards.delete(qId);
      }
      document.querySelectorAll('.exp-detail-wrap').forEach(wrap => {
        if (wrap.dataset.detailWrap !== qId) return;
        wrap.classList.toggle('expanded', isExpanding);
        const btn = wrap.querySelector('.exp-detail-toggle');
        if (btn) {
          btn.setAttribute('aria-expanded', String(isExpanding));
          btn.textContent = isExpanding ? 'Ẩn giải thích chi tiết' : 'Xem giải thích chi tiết';
        }
      });
    }

    function resetQuiz() {
      for (const k in userAnswers) delete userAnswers[k];
      revealedCards.clear();
      expandedDetailCards.clear();
      retryingQuestionIds.clear();
      submittedExamSets.clear();
      isTimerStarted = false;
      isTimerPaused = true;
      examTimeRemaining = 85 * 60;
      updateTimerDisplay();
      updateTimerControlsUI();
      saveStateToStorage();
      setQuizMode('exam');
      updateStats();
      renderQuiz();
      renderTopicDomain(currentTopicDomain);
      renderPalette();
      showToast('🔄 Đã làm mới kết quả bài thi!');
    }

    function formatQuickTakeaway(text) {
      if (!text) return '';
      const escaped = String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const arrowParts = escaped.split(' =&gt; ');
      if (arrowParts.length < 2) return escaped;
      const req = arrowParts[0].trim();
      const rest = arrowParts.slice(1).join(' =&gt; ');
      const neqIdx = rest.indexOf(' ≠ ');
      if (neqIdx === -1) return escaped;
      const beforeNeq = rest.slice(0, neqIdx).trim();
      const distractor = rest.slice(neqIdx + 3).trim();
      const dClean = distractor.replace(/\.$/, '');
      let distractorHtml = '<span class="qt-distractor">' + distractor + '</span>';
      if (dClean.endsWith(')')) {
        let depth = 0;
        let openIdx = -1;
        for (let i = dClean.length - 1; i >= 0; i--) {
          if (dClean[i] === ')') depth++;
          else if (dClean[i] === '(') {
            depth--;
            if (depth === 0) {
              openIdx = i;
              break;
            }
          }
        }
        if (openIdx > 0 && dClean[openIdx - 1] === ' ') {
          const dName = dClean.slice(0, openIdx).trim();
          const dNote = dClean.slice(openIdx).trim();
          const trailingDot = distractor.endsWith('.') ? '.' : '';
          distractorHtml = '<span class="qt-distractor">' + dName + '</span> <span class="qt-distractor-note">' + dNote + '</span>' + trailingDot;
        }
      }
      const colonIdx = beforeNeq.indexOf(': ');
      if (colonIdx === -1) {
        return req + ' <span class="qt-sep">=&gt;</span> <span class="qt-service">' + beforeNeq + '</span> <span class="qt-sep">≠</span> ' + distractorHtml;
      }
      const service = beforeNeq.slice(0, colonIdx).trim();
      const diff = beforeNeq.slice(colonIdx + 2).trim();
      return req + ' <span class="qt-sep">=&gt;</span> <span class="qt-service">' + service + '</span>: ' + diff + ' <span class="qt-sep">≠</span> ' + distractorHtml;
    }

    function formatMarkdown(text) {
      if (!text) return '';
      return text
        .replace(/\\$\\s*\\\\rightarrow\\s*\\$/g, ' &rarr; ')
        .replace(/\\$\\s*\\\\to\\s*\\$/g, ' &rarr; ')
        .replace(/\\$\\s*\\\\approx\\s*\\$/g, ' ≈ ')
        .replace(/\\\\rightarrow/g, ' &rarr; ')
        .replace(/\\\\to\\b/g, ' &rarr; ')
        .replace(/\\\\approx/g, '≈')
        .replace(/\\*\\*(.*?)\\*\\*/g, '<strong>$1</strong>')
        .replace(/\\*(.*?)\\*/g, '<em>$1</em>')
        .replace(/\`([^\`]+)\`/g, '<code class="math-tag">$1</code>')
        .split('\\n')
        .map(line => {
          const trimmed = line.trim();
          if (!trimmed) return '';
          if (trimmed.startsWith('- ') || trimmed.startsWith('* ') || trimmed.startsWith('• ')) {
            return \`<div class="exp-bullet"><span class="exp-bullet-text">\${trimmed.substring(2)}</span></div>\`;
          }
          return \`<p style="margin-bottom:0.4rem;">\${trimmed}</p>\`;
        })
        .join('');
    }

    // Option Click Handler
    function handleOptionClick(qId, key, isMultiple, prefix = 'quiz') {
      if (prefix === 'quiz' && isExamLocked()) {
        showToast('🔒 Bài đã nộp — không thể thay đổi đáp án!');
        return;
      }
      if (!userAnswers[qId]) userAnswers[qId] = [];
      
      if (isMultiple) {
        const idx = userAnswers[qId].indexOf(key);
        if (idx > -1) {
          userAnswers[qId].splice(idx, 1);
        } else {
          if (userAnswers[qId].length < 2) {
            userAnswers[qId].push(key);
          } else {
            userAnswers[qId] = [userAnswers[qId][1], key];
          }
        }
      } else {
        userAnswers[qId] = [key];
      }

      if (quizMode === 'exam' && !isTimerStarted) {
        isTimerStarted = true;
        isTimerPaused = false;
        updateTimerControlsUI();
        showToast('⏱️ Bắt đầu tính giờ thi thử (85 phút)!');
      }
      
      saveStateToStorage();
      updateStats();
      renderQuiz();
      renderTopicDomain(currentTopicDomain);
      renderPalette();
    }

    function updateStats() {
      const allQs = getAllQuestions();
      const attemptedCount = allQs.filter(q => (userAnswers[q.id] || []).length > 0).length;
      let correctCount = 0;
      let wrongCount = 0;

      allQs.forEach(q => {
        const sel = userAnswers[q.id] || [];
        if (sel.length > 0) {
          if (isQuestionCorrect(q)) {
            correctCount++;
          } else {
            wrongCount++;
          }
        }
      });

      const hideExamAnswers = isExamInProgress();
      const attEl = document.getElementById('stats-attempted');
      if (attEl) attEl.textContent = \`\${attemptedCount}/\${allQs.length}\`;
      const corEl = document.getElementById('stats-correct');
      if (corEl) corEl.textContent = hideExamAnswers ? '—' : correctCount;
      const pct = attemptedCount > 0 ? Math.round((correctCount / attemptedCount) * 100) : 0;
      const accEl = document.getElementById('stats-accuracy');
      if (accEl) accEl.textContent = hideExamAnswers ? '—' : (pct + '%');

      // Badges on filter chips
      const wrongBadge = document.getElementById('wrong-count-badge');
      if (wrongBadge) wrongBadge.textContent = hideExamAnswers ? '—' : wrongCount;
      const starBadge = document.getElementById('star-count-badge');
      if (starBadge) starBadge.textContent = bookmarkedQuestions.size;

      // Show retry wrong questions button if there are wrong answers (after submit or in study mode)
      const retryBtn = document.getElementById('retry-wrong-btn');
      if (retryBtn) {
        retryBtn.style.display = (!hideExamAnswers && wrongCount > 0) ? 'inline-flex' : 'none';
      }
      updateSubmitBtnUI();
    }

    // Reusable Question Cards Renderer
    function renderQuestionsListHtml(questions, prefix = '') {
      const isQuizPrefix = prefix === 'quiz';
      const hideAnswersInExam = isQuizPrefix && isExamInProgress();
      const lockOptionsInExam = isQuizPrefix && isExamLocked();

      return questions.map((q, idx) => {
        const userSel = userAnswers[q.id] || [];
        const isAttempted = userSel.length > 0;
        const correctLetters = getQuestionCorrectLetters(q);
        const isRevealedByCard = revealedCards.has(q.id);
        const shouldShowExplanation = hideAnswersInExam
          ? false
          : (lockOptionsInExam || isRevealedByCard || (q.isMultiple ? userSel.length === 2 : userSel.length === 1));
        const isDetailExpanded = expandedDetailCards.has(q.id);
        const isBookmarked = bookmarkedQuestions.has(q.id);
        const curSpeed = (typeof questionAudioManager !== 'undefined' && questionAudioManager.speed) ? questionAudioManager.speed : 1.0;

        const orderBadgeHtml = (prefix === 'quiz' && isShuffled)
          ? \`<span class="q-badge" style="background: rgba(245, 158, 11, 0.2); color: #fbbf24; border-color: rgba(245, 158, 11, 0.45);">Câu \${idx + 1}</span>
             <span class="q-badge" style="opacity: 0.75; font-size: 0.7rem;" title="Mã câu hỏi gốc">\${q.domainId > 0 ? 'Gốc: #D' + q.domainId + '-Q' + q.number : 'Gốc: #Q' + q.number}</span>\`
          : q.domainId > 0
            ? \`<span class="q-badge">#D\${q.domainId}-Q\${q.number}</span>\`
            : \`<span class="q-badge" style="background:rgba(99,102,241,0.18);color:#a5b4fc;border-color:rgba(99,102,241,0.4);">#Q\${q.number}</span>\`;

        const optionsHtml = q.options.map(opt => {
          const isSelected = userSel.includes(opt.key);
          const isCorrect = correctLetters.includes(opt.key);
          
          let stateClass = '';
          if (shouldShowExplanation) {
            if (isCorrect) stateClass = 'selected-correct';
            else if (isSelected && !isCorrect) stateClass = 'selected-wrong';
          } else if (isSelected) {
            stateClass = 'selected-neutral';
          }
          if (lockOptionsInExam) stateClass += ' locked';

          return \`
            <div class="option-item \${stateClass}" onclick="handleOptionClick('\${q.id}', '\${opt.key}', \${q.isMultiple}, '\${prefix}')">
              <span class="opt-key">\${opt.key}</span>
              <span class="opt-text">\${opt.text.replace(/\\n/g, '<br>')}</span>
            </div>
          \`;
        }).join('');

        const hasAudio = q.audioDuration && q.audioDuration > 0;
        const qDurSec = q.audioDuration || 50;
        const qDurLabel = q.audioDuration ? ('~' + q.audioDuration + 's') : '~50s';
        const qDurFormatted = String(Math.floor(qDurSec / 60)).padStart(2, '0') + ':' + String(Math.floor(qDurSec % 60)).padStart(2, '0');

        return \`
          <div class="q-card" id="card-\${prefix ? prefix + '-' : ''}\${q.id}">
            <div class="q-meta">
              <div class="q-meta-tags">
                \${orderBadgeHtml}
                \${q.domainId > 0 ? '<span class="q-domain-tag">Domain ' + q.domainId + '</span>' : '<span class="q-domain-tag" style="background:rgba(99,102,241,0.12);color:#a5b4fc;border-color:rgba(99,102,241,0.35);">Mock Exam</span>'}
                <span class="q-type-tag">\${q.isMultiple ? '⚠️ Choose TWO' : 'Single Choice'}</span>
              </div>
              <div class="q-meta-actions">
                \${hideAnswersInExam ? '' : \`<button class="q-toggle-btn" onclick="toggleCardExplanation('\${q.id}', event, '\${prefix}')" title="Bật/Tắt giải thích riêng cho câu này">
                  \${shouldShowExplanation ? '🙈 Ẩn giải thích' : '👁️ Xem giải thích'}
                </button>\`}
                \${hasAudio ? \`<button class="q-audio-btn" id="btn-audio-\${q.id}" onclick="toggleQuestionAudio('\${q.id}', event)" title="Nghe audio giải thích tình huống (\${qDurLabel})"><span class="q-audio-icon">🔊</span><span class="q-audio-text">Nghe (\${qDurLabel})</span></button>\` : ''}
                <button class="q-bookmark-btn \${isBookmarked ? 'active' : ''}" onclick="toggleBookmark('\${q.id}', event)" title="\${isBookmarked ? 'Bỏ đánh dấu sao câu hỏi này' : 'Đánh dấu sao câu hỏi này để ôn lại'}">
                  <span>\${isBookmarked ? '⭐' : '☆'}</span>
                </button>
              </div>
            </div>

            <!-- Question Mini Audio Player Drawer -->
            <div id="q-player-box-\${q.id}" class="q-mini-player" style="display:none;">
              <div class="q-player-controls">
                <div class="q-player-btns">
                  <button class="q-ctrl-btn" onclick="seekQuestionAudio(-5, event)" title="Lùi 5 giây">⏪ 5s</button>
                  <button id="q-play-pause-btn-\${q.id}" class="q-ctrl-btn play-pause" onclick="toggleQuestionAudio('\${q.id}', event)">⏸️ Tạm dừng</button>
                  <button class="q-ctrl-btn" onclick="seekQuestionAudio(5, event)" title="Tua 5 giây">⏩ 5s</button>
                </div>
                <div class="q-player-meta">
                  <span id="q-time-\${q.id}" class="q-player-time">00:00 / \${qDurFormatted}</span>
                  <div class="q-speed-group">
                    <button class="q-speed-btn \${curSpeed === 1.0 ? 'active' : ''}" onclick="setQuestionAudioSpeed(1.0, event)">1.0x</button>
                    <button class="q-speed-btn \${curSpeed === 1.2 ? 'active' : ''}" onclick="setQuestionAudioSpeed(1.2, event)">1.2x</button>
                    <button class="q-speed-btn \${curSpeed === 1.5 ? 'active' : ''}" onclick="setQuestionAudioSpeed(1.5, event)">1.5x</button>
                  </div>
                </div>
              </div>
              <input type="range" id="q-seek-\${q.id}" class="q-player-slider" min="0" max="100" value="0" oninput="onSeekSliderChange('\${q.id}', this.value, event)">
            </div>

            <div class="q-stem">\${q.stem}</div>

            <div class="options-list">
              \${optionsHtml}
            </div>

            <!-- Explanation Drawer -->
            <div class="explanation-drawer \${shouldShowExplanation ? 'revealed' : ''}">
              \${q.quickTakeaway ? \`<div class="exp-quick-takeaway">
                <div class="exp-quick-text">⚡ \${formatQuickTakeaway(q.quickTakeaway)}</div>
              </div>\` : ''}
              <div class="exp-detail-wrap \${isDetailExpanded ? 'expanded' : ''}" data-detail-wrap="\${q.id}">
                <button type="button" class="exp-detail-toggle" aria-expanded="\${isDetailExpanded}" onclick="toggleDetailedExplanation('\${q.id}', event)">\${isDetailExpanded ? 'Ẩn giải thích chi tiết' : 'Xem giải thích chi tiết'}</button>
                <div class="exp-detail-body">
                  <div class="exp-section">
                    <div class="exp-title correct">✅ Đáp án đúng: \${q.correctAnswer.replace(/\\n/g, '<br>')}</div>
                  </div>
                  <div class="exp-section">
                    <div class="exp-title reason">🎯 Lý do chọn (Keyword Triggers):</div>
                    <div class="exp-body">\${formatMarkdown(q.reason)}</div>
                  </div>
                  <div class="exp-section">
                    <div class="exp-title distractor">🔍 Phân tích bẫy (Distractor Analysis):</div>
                    <div class="exp-body">\${formatMarkdown(q.distractor)}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        \`;
      }).join('');
    }

    // Render Quiz Cards
    function renderQuiz() {
      const container = document.getElementById('questions-container');
      const allQs = getAllQuestions();

      const filtered = allQs.filter(q => {
        if (currentDomainFilter === 'wrong') {
          return isQuestionWrong(q) || retryingQuestionIds.has(q.id);
        }
        if (currentDomainFilter === 'bookmarks') {
          return bookmarkedQuestions.has(q.id);
        }
        if (currentDomainFilter !== 'all' && q.domainId !== currentDomainFilter) return false;
        if (searchQuery) {
          const content = (q.stem + ' ' + q.reason + ' ' + q.options.map(o=>o.text).join(' ')).toLowerCase();
          if (!content.includes(searchQuery)) return false;
        }
        return true;
      });

      if (filtered.length === 0) {
        let emptyMsg = \`Không tìm thấy câu hỏi nào phù hợp với từ khóa "\${searchQuery}".\`;
        if (currentDomainFilter === 'wrong') {
          emptyMsg = '🎉 Tuyệt vời! Bạn không có câu hỏi nào làm sai trong danh sách.';
        } else if (currentDomainFilter === 'bookmarks') {
          emptyMsg = '⭐ Bạn chưa đánh dấu sao câu hỏi nào. Hãy bấm biểu tượng ☆ trên thẻ câu hỏi để lưu vào sổ tay!';
        }
        container.innerHTML = \`<div style="text-align:center; padding:3rem; color:var(--text-dim); font-size:0.95rem; line-height:1.6;">\${emptyMsg}</div>\`;
        return;
      }

      container.innerHTML = renderQuestionsListHtml(filtered, 'quiz');
    }

    // Render Concept Graph
    function renderConceptGraph() {
      const edgesGroup = document.getElementById('svg-edges');
      const nodesGroup = document.getElementById('svg-nodes');

      const colorMap = {
        platform: '#00a4e4',
        rag: '#10b981',
        safety: '#f59e0b',
        responsible: '#6366f1',
        compliance: '#ec4899',
        ml: '#3b82f6',
        storage: '#14b8a6',
        automation: '#8b5cf6',
        security: '#ef4444',
        core_ai: '#06b6d4',
        specialized_ai: '#f97316',
        enterprise: '#8b5cf6',
        search: '#10b981',
        evaluation: '#eab308',
        customization: '#a855f7',
        genai_foundations: '#d946ef',
        governance: '#a855f7'
      };

      // Draw Edges
      edgesGroup.innerHTML = GRAPH_DATA.edges.map(e => {
        const src = GRAPH_DATA.nodes.find(n => n.id === e.from);
        const tgt = GRAPH_DATA.nodes.find(n => n.id === e.to);
        if (!src || !tgt) return '';

        // Cubic Bezier curve
        const dx = tgt.x - src.x;
        const dy = tgt.y - src.y;
        const cx1 = src.x + dx * 0.4;
        const cy1 = src.y;
        const cx2 = src.x + dx * 0.6;
        const cy2 = tgt.y;
        const d = \`M \${src.x} \${src.y} C \${cx1} \${cy1}, \${cx2} \${cy2}, \${tgt.x} \${tgt.y}\`;

        return \`<path id="edge-\${e.from}-\${e.to}" class="graph-edge" data-from="\${e.from}" data-to="\${e.to}" d="\${d}" />\`;
      }).join('');

      // Draw Nodes
      nodesGroup.innerHTML = GRAPH_DATA.nodes.map(n => {
        const color = colorMap[n.group] || '#00a4e4';
        const width = Math.max(120, n.label.length * 7.5 + 20);
        const height = 30;

        return \`
          <g class="node-group" id="node-\${n.id}" data-id="\${n.id}" transform="translate(\${n.x}, \${n.y})" onclick="selectGraphNode('\${n.id}')">
            <rect class="node-rect" x="\${-width/2}" y="\${-height/2}" width="\${width}" height="\${height}" fill="#162032" stroke="\${color}" />
            <text class="node-text" dy="4">\${n.label}</text>
          </g>
        \`;
      }).join('');

      // Direct SVG Click Delegation
      const svg = document.getElementById('concept-svg');
      if (svg && !svg.hasAttribute('data-bound')) {
        svg.setAttribute('data-bound', 'true');
        svg.addEventListener('click', (e) => {
          const nodeGroup = e.target.closest('.node-group');
          if (nodeGroup) {
            const nodeId = nodeGroup.getAttribute('data-id');
            if (nodeId) selectGraphNode(nodeId);
          }
        });
      }
    }

    function selectGraphNode(nodeId) {
      const node = GRAPH_DATA.nodes.find(n => n.id === nodeId);
      if (!node) return;
      currentInspectedNodeId = nodeId;

      // Highlight active edges
      document.querySelectorAll('.graph-edge').forEach(edge => {
        const from = edge.getAttribute('data-from');
        const to = edge.getAttribute('data-to');
        if (from === nodeId || to === nodeId) {
          edge.classList.add('active');
        } else {
          edge.classList.remove('active');
        }
      });

      // Highlight active node visually
      document.querySelectorAll('.node-group').forEach(ng => {
        if (ng.getAttribute('data-id') === nodeId || ng.id === 'node-' + nodeId) {
          ng.classList.add('selected');
        } else {
          ng.classList.remove('selected');
        }
      });

      // Show Inspector
      const inspector = document.getElementById('graph-inspector');
      if (inspector) {
        document.getElementById('inspect-domain').textContent = 'Domain ' + node.domain;
        document.getElementById('inspect-title').textContent = node.label;
        document.getElementById('inspect-desc').textContent = node.desc;

        const docBtn = document.getElementById('inspect-doc-btn');
        if (docBtn) {
          docBtn.setAttribute('title', 'Xem chi tiết trong: Domain ' + node.domain + ' • ' + (node.docTitle || 'Tài liệu'));
        }
        const docText = document.getElementById('inspect-doc-text');
        if (docText) {
          docText.textContent = 'Xem trong Ôn tập: Domain ' + node.domain + ' • ' + (node.docTitle || 'Phần 1: Lý thuyết');
        }

        // Find related links
        const relatedEdges = GRAPH_DATA.edges.filter(e => e.from === nodeId || e.to === nodeId);
        const linksUl = document.getElementById('inspect-links');
        if (linksUl) {
          linksUl.innerHTML = relatedEdges.map(e => {
            const otherId = e.from === nodeId ? e.to : e.from;
            const otherNode = GRAPH_DATA.nodes.find(n => n.id === otherId);
            const otherLabel = otherNode ? otherNode.label : otherId;
            return \`<li style="cursor: pointer; padding: 0.25rem 0;" onclick="selectGraphNode('\${otherId}')" title="Nhấp để chuyển tới node này">
              <span style="color:#38bdf8;">🔗 <strong>\${e.label}:</strong></span> <span style="color:#e2e8f0; text-decoration: underline;">\${otherLabel}</span>
            </li>\`;
          }).join('') || '<li style="color:#64748b; font-style:italic;">Không có liên kết trực tiếp</li>';
        }

        const wasAlreadyOpen = inspector.classList.contains('open');
        inspector.classList.add('open');
        showToast('🧭 ' + node.label);

        if (pushHistory) {
          const targetHash = '#graph/' + nodeId;
          if (wasAlreadyOpen && window.location.hash.startsWith('#graph/')) {
            history.replaceState({ tab: 'graph', node: nodeId }, '', targetHash);
          } else {
            history.pushState({ tab: 'graph', node: nodeId }, '', targetHash);
          }
        }
      }
    }

    function goToTopicFromInspector(nodeId) {
      const id = nodeId || currentInspectedNodeId;
      if (!id) return;
      const node = GRAPH_DATA.nodes.find(n => n.id === id);
      if (!node) return;

      // 1. Switch to Topics tab without separate history push
      switchTab('topics', false);

      // 2. Switch to Domain without separate history push
      switchTopicDomain(node.domain, false);

      // 3. Switch subtab
      const targetSubtab = node.docSubtab || 'p1';
      switchTopicSubtab(targetSubtab);

      // 4. Close inspector drawer
      closeInspector(false);

      // 5. Push history for this transition so user can click Back to return to Graph
      const targetHash = '#topics/d' + node.domain + (targetSubtab !== 'all' ? '/' + targetSubtab : '');
      history.pushState({ tab: 'topics', domain: node.domain, subtab: targetSubtab, fromGraph: true }, '', targetHash);

      // 6. Scroll and highlight target element
      setTimeout(() => {
        const keyword = (node.docKeyword || node.label.replace(/\\(.*?\\)/g, '')).trim();
        const found = findDocTargetElement(keyword, targetSubtab);
        if (found) {
          scrollToElementWithStickyOffset(found);
          found.classList.remove('doc-target-highlight');
          void found.offsetWidth; // Force reflow
          found.classList.add('doc-target-highlight');
          setTimeout(() => {
            found.classList.remove('doc-target-highlight');
          }, 3200);
        } else {
          scrollToTopicSubtab(targetSubtab);
        }
        showToast('📖 Đã mở: ' + (node.docTitle || ('Domain ' + node.domain + ' • ' + node.label)));
      }, 180);
    }

    function findDocTargetElement(keyword, subtab) {
      const container = document.getElementById('topic-content-container');
      if (!container) return null;
      const lower = keyword.toLowerCase();

      // If subtab is 'p2', search table rows
      if (subtab === 'p2') {
        const rows = container.querySelectorAll('#topic-sec-p2 tbody tr');
        for (const r of rows) {
          if (r.textContent.toLowerCase().includes(lower)) return r;
        }
      }

      // If subtab is 'p3', search question cards
      if (subtab === 'p3') {
        const cards = container.querySelectorAll('#topic-sec-p3 .q-card');
        for (const c of cards) {
          if (c.textContent.toLowerCase().includes(lower)) return c;
        }
      }

      // If subtab is 'p1', search headings, table rows, strongs, p, li in p1
      const secP1 = document.getElementById('topic-sec-p1');
      if (secP1) {
        // Priority 1: Headings (h2, h3, h4, h5)
        const headings = secP1.querySelectorAll('h2, h3, h4, h5');
        for (const h of headings) {
          if (h.textContent.toLowerCase().includes(lower)) return h;
        }
        // Priority 2: Table rows
        const tableRows = secP1.querySelectorAll('tbody tr');
        for (const tr of tableRows) {
          if (tr.textContent.toLowerCase().includes(lower)) return tr;
        }
        // Priority 3: strong / b
        const strongs = secP1.querySelectorAll('strong, b');
        for (const s of strongs) {
          if (s.textContent.toLowerCase().includes(lower)) {
            return s.closest('li') || s.closest('p') || s;
          }
        }
        // Priority 4: paragraph or list item
        const blocks = secP1.querySelectorAll('p, li');
        for (const b of blocks) {
          if (b.textContent.toLowerCase().includes(lower)) return b;
        }
      }

      // Fallback: search anywhere in container
      const allEls = container.querySelectorAll('h3, h4, tbody tr, strong, p, li');
      for (const el of allEls) {
        if (el.textContent.toLowerCase().includes(lower)) {
          return el.closest('tr') || el.closest('li') || el.closest('p') || el;
        }
      }

      return document.getElementById('topic-sec-' + subtab);
    }

    function scrollToElementWithStickyOffset(targetEl) {
      const headerEl = document.querySelector('.app-header');
      const subtabsEl = document.getElementById('topic-subtabs');
      const isMobile = window.innerWidth <= 768;
      const headerH = headerEl ? headerEl.offsetHeight : (isMobile ? 40 : 96);
      const subtabsH = subtabsEl ? subtabsEl.offsetHeight : (isMobile ? 68 : 45);
      const totalStickyH = headerH + subtabsH + 18;

      const rect = targetEl.getBoundingClientRect();
      const targetY = rect.top + window.pageYOffset - totalStickyH;
      window.scrollTo({ top: Math.max(0, targetY), behavior: 'smooth' });
    }

    function closeInspector(pushHistory = true) {
      const inspector = document.getElementById('graph-inspector');
      if (inspector) inspector.classList.remove('open');
      document.querySelectorAll('.graph-edge').forEach(e => e.classList.remove('active'));
      document.querySelectorAll('.node-group').forEach(ng => ng.classList.remove('selected'));
      currentInspectedNodeId = null;

      if (pushHistory && window.location.hash.startsWith('#graph/')) {
        history.replaceState({ tab: 'graph' }, '', '#graph');
      }
    }
  </script>

  <!-- Exam Scoreboard Modal Dialog -->
  <div id="scoreboard-modal" class="scoreboard-modal-backdrop" style="display: none;" onclick="if(event.target===this)closeScoreboardModal()">
    <div class="scoreboard-card">
      <div class="scoreboard-header">
        <div class="scoreboard-title">📊 Bảng Điểm Thi Thử Chuẩn Hóa AWS (AIF-C01)</div>
        <button class="modal-close-btn" onclick="closeScoreboardModal()" title="Đóng bảng điểm">✕</button>
      </div>
      <div id="scoreboard-body">
        <!-- Injected via submitExam() -->
      </div>
    </div>
  </div>
</body>
</html>
`;

fs.writeFileSync(path.join(BASE_DIR, "index.html"), htmlContent);
fs.writeFileSync(path.resolve("index.html"), htmlContent);
console.log("Interactive web application successfully built at:", path.join(BASE_DIR, "index.html"), "and ./index.html");
