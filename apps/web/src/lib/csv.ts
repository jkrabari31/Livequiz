import type { QuizQuestion } from "@panquiz/shared";

const DEFAULT_TIME_LIMIT_SEC = 15;
const DEFAULT_POINTS = 1000;

/**
 * Parses RFC-4180 CSV text (supports quoted values, commas inside quotes,
 * escaped double quotes, CRLF/LF line endings, and Excel UTF-8 BOM).
 */
function parseCsvRows(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\r") {
      // ignore; handled with \n
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function findCol(headers: string[], aliases: string[]): number {
  const set = new Set(aliases.map(normalizeHeader));
  return headers.findIndex((h) => set.has(normalizeHeader(h)));
}

function parseCorrectIndex(raw: string, options: string[]): number {
  const val = raw.trim();
  if (!val) return -1;

  const upper = val.toUpperCase();
  const letterIdx = ["A", "B", "C", "D"].indexOf(upper);
  if (letterIdx >= 0 && letterIdx < options.length) return letterIdx;

  if (/^[1-4]$/.test(val)) {
    const numIdx = Number(val) - 1;
    if (numIdx < options.length) return numIdx;
  }

  // Fallback: match exact option text (case-insensitive)
  const lower = val.toLowerCase();
  return options.findIndex((opt) => opt.toLowerCase() === lower);
}

export interface CsvImportResult {
  questions: QuizQuestion[];
  errors: string[];
}

export function parseQuestionsCsv(text: string): CsvImportResult {
  const rows = parseCsvRows(text);
  if (rows.length < 2) {
    return {
      questions: [],
      errors: ["CSV file needs a header row and at least one question row."],
    };
  }

  const headers = rows[0];
  const promptCol = findCol(headers, ["question", "prompt", "q"]);
  const optACol = findCol(headers, ["option a", "optiona", "option_a", "a", "choice a"]);
  const optBCol = findCol(headers, ["option b", "optionb", "option_b", "b", "choice b"]);
  const optCCol = findCol(headers, ["option c", "optionc", "option_c", "c", "choice c"]);
  const optDCol = findCol(headers, ["option d", "optiond", "option_d", "d", "choice d"]);
  const correctCol = findCol(headers, ["correct", "correct answer", "correctanswer", "answer"]);
  const timerCol = findCol(headers, ["timer", "time", "seconds", "timelimit", "timer sec"]);
  const pointsCol = findCol(headers, ["points", "pts", "score"]);

  if (promptCol === -1 || optACol === -1 || optBCol === -1 || correctCol === -1) {
    return {
      questions: [],
      errors: [
        "Missing required columns. Please include: Question, Option A, Option B, Correct (use Download Sample CSV for the exact format).",
      ],
    };
  }

  const questions: QuizQuestion[] = [];
  const errors: string[] = [];
  const now = Date.now();

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const lineNo = r + 1;

    const prompt = (row[promptCol] ?? "").trim();
    const rawOpts = [
      row[optACol] ?? "",
      row[optBCol] ?? "",
      optCCol >= 0 ? row[optCCol] ?? "" : "",
      optDCol >= 0 ? row[optDCol] ?? "" : "",
    ];
    const options = rawOpts.map((o) => o.trim()).filter((o) => o.length > 0);
    const correctRaw = (row[correctCol] ?? "").trim();

    if (!prompt) {
      errors.push(`Row ${lineNo}: Question text is empty.`);
      continue;
    }
    if (options.length < 2) {
      errors.push(`Row ${lineNo}: At least 2 options (Option A & Option B) are required.`);
      continue;
    }

    const correctAnswer = parseCorrectIndex(correctRaw, options);
    if (correctAnswer < 0) {
      errors.push(
        `Row ${lineNo}: Invalid correct answer "${correctRaw}". Use A, B, C, or D.`
      );
      continue;
    }

    let timeLimitSec = DEFAULT_TIME_LIMIT_SEC;
    if (timerCol >= 0 && row[timerCol]?.trim()) {
      const parsedTimer = Number(row[timerCol].trim());
      if (Number.isFinite(parsedTimer) && parsedTimer >= 5 && parsedTimer <= 180) {
        timeLimitSec = Math.round(parsedTimer);
      } else {
        errors.push(`Row ${lineNo}: Timer "${row[timerCol]}" must be 5–180s (using ${DEFAULT_TIME_LIMIT_SEC}s).`);
      }
    }

    let points = DEFAULT_POINTS;
    if (pointsCol >= 0 && row[pointsCol]?.trim()) {
      const parsedPoints = Number(row[pointsCol].trim());
      if (Number.isFinite(parsedPoints) && parsedPoints >= 100 && parsedPoints <= 5000) {
        points = Math.round(parsedPoints);
      } else {
        errors.push(`Row ${lineNo}: Points "${row[pointsCol]}" must be 100–5000 (using ${DEFAULT_POINTS}).`);
      }
    }

    questions.push({
      id: `q-${now}-${r}-${Math.random().toString(36).slice(2, 6)}`,
      type: "mcq",
      prompt,
      options,
      correctAnswer,
      timeLimitSec,
      points,
    });
  }

  return { questions, errors };
}

export function downloadSampleQuizCsv(): void {
  const rows = [
    ["Question", "Option A", "Option B", "Option C", "Option D", "Correct", "Timer", "Points"],
    ["Which planet is known as the Red Planet?", "Earth", "Mars", "Jupiter", "Venus", "B", "", ""],
    ["What is the capital of Japan?", "Seoul", "Beijing", "Tokyo", "Bangkok", "C", "20", "1000"],
    ['"Which gas do plants absorb during photosynthesis?"', "Oxygen", "Carbon Dioxide", "Nitrogen", "Hydrogen", "B", "15", ""],
  ];

  const csvContent = rows.map((r) => r.join(",")).join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "panquiz-sample-template.csv";
  a.click();
  URL.revokeObjectURL(url);
}
