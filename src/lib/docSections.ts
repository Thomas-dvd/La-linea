/**
 * Dossier scientifique (docs/) découpé en sections pour la page Documentation.
 */
import rawDoc from "../../docs/agriculture_mixte_dossier_complet.md?raw";

export interface DocSection {
  id: string;
  shortLabel: string;
  title: string;
  markdown: string;
}

const SHORT_LABELS: Record<string, string> = {
  "1": "Introduction",
  "2": "Cadre & typologie",
};

const ENJEU_SHORT_LABELS: Record<string, string> = {
  "1": "Enjeu agronomique",
  "2": "Enjeu zootechnique",
  "3": "Enjeu économique",
  "4": "Enjeu environnemental",
  "5": "Enjeu organisationnel",
  "6": "Enjeu territorial",
};

const EXCLUDED_SECTIONS = new Set(["4", "5", "6"]);

function splitEnjeux(md: string): DocSection[] {
  const lines = md.split("\n");
  const out: DocSection[] = [];
  let currentNum: string | null = null;
  let currentTitle: string | null = null;
  let buffer: string[] = [];

  const flushEnjeu = () => {
    if (!currentNum || !currentTitle) return;
    out.push({
      id: `enjeu-${currentNum}`,
      shortLabel: ENJEU_SHORT_LABELS[currentNum] ?? currentTitle,
      title: currentTitle,
      markdown: buffer.join("\n").replace(/^[ \t]*---[ \t]*$/gm, "").trim(),
    });
  };

  for (const line of lines) {
    const m = line.match(/^###\s+Enjeu\s+(\d+)[ \t]*:[ \t]*(\S.*)$/);
    if (m) {
      flushEnjeu();
      currentNum = m[1];
      currentTitle = m[2].trim();
      buffer = [];
    } else if (currentNum) {
      buffer.push(line);
    }
  }
  flushEnjeu();
  return out;
}

function parseSections(raw: string): DocSection[] {
  const normalized = raw.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const sections: DocSection[] = [];

  let currentTitle: string | null = null;
  let buffer: string[] = [];

  const flush = () => {
    if (!currentTitle) return;
    const numMatch = currentTitle.match(/^(\d+)\./);
    const num = numMatch?.[1] ?? String(sections.length + 1);
    if (EXCLUDED_SECTIONS.has(num)) return;

    const cleanTitle = currentTitle.replace(/^\d+\.\s*/, "");
    const md = buffer.join("\n").replace(/^[ \t]*---[ \t]*$/gm, "").trim();

    if (num === "3") {
      sections.push(...splitEnjeux(md));
      return;
    }

    const shortLabel = SHORT_LABELS[num] ?? cleanTitle;
    sections.push({
      id: `sec-${num}`,
      shortLabel,
      title: cleanTitle,
      markdown: md,
    });
  };

  for (const line of lines) {
    const m = line.match(/^##\s+(\S.*)$/);
    if (m) {
      flush();
      currentTitle = m[1].trim();
      buffer = [];
    } else if (currentTitle) {
      buffer.push(line);
    }
  }
  flush();

  return sections;
}

export const DOC_SECTIONS: DocSection[] = parseSections(rawDoc);
