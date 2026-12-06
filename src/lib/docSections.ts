import rawDoc from "../../docs/agriculture_mixte_dossier_complet.md?raw";

export interface DocSection {
  id: string;
  shortLabel: string;
  title: string;
  markdown: string;
}

const SHORT_LABELS: Record<string, string> = {
  "1": "1. Enjeu global",
  "2": "2. Cadre & typologie",
  "3": "3. Les 6 grands enjeux",
  "4": "4. Tableau de synthèse",
  "5": "5. Glossaire",
  "6": "6. Bibliographie",
};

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
    const shortLabel = SHORT_LABELS[num] ?? currentTitle;
    const md = buffer.join("\n").replace(/^\s*---\s*$/gm, "").trim();
    sections.push({
      id: `sec-${num}`,
      shortLabel,
      title: currentTitle,
      markdown: md,
    });
  };

  for (const line of lines) {
    const m = line.match(/^##\s+(.+)$/);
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
