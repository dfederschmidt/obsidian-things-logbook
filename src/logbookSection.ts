import type { App, TFile } from "obsidian";
import { getHeadingLevel } from "./textUtils";

type VaultWithProcess = App["vault"] & {
  process(file: TFile, transform: (contents: string) => string): Promise<string>;
};

const START = "<!-- things-logbook:start -->";
const END = "<!-- things-logbook:end -->";

function scanMarkdown(lines: string[]) {
  const headings: { index: number; text: string; level: number }[] = [];
  const markers: number[] = [];
  let frontmatter = lines[0] === "---";
  let fence = "";
  let managed = false;

  for (let i = frontmatter ? 1 : 0; i < lines.length; i++) {
    const line = lines[i];
    if (managed) {
      if (line === START || line === END) markers.push(i);
      if (line === END) managed = false;
      continue;
    }
    if (frontmatter) {
      frontmatter = line !== "---" && line !== "...";
      continue;
    }
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (fenceMatch?.[1].startsWith(fence) && !fenceMatch[2].trim()) {
        fence = "";
      }
      continue;
    }
    if (fenceMatch) {
      fence = fenceMatch[1];
      continue;
    }
    if (line === START || line === END) {
      markers.push(i);
      managed = line === START;
      continue;
    }
    const text = line.replace(/^ {0,3}/, "").trimEnd();
    const level = getHeadingLevel(text);
    if (level) headings.push({ index: i, text, level });
  }

  return { headings, markers, canAppend: !frontmatter && !fence };
}

export function replaceLogbook(
  note: string,
  heading: string,
  body: string,
  isLegacyExport: (section: string) => boolean
): string {
  if (!getHeadingLevel(heading)) {
    throw new Error("Set the Things Logbook section heading to a Markdown heading");
  }
  const eol = note.includes("\r\n") ? "\r\n" : "\n";
  const lines = note.split(/\r?\n/);
  const { headings, markers, canAppend } = scanMarkdown(lines);
  const block = [START, ...body.split("\n"), END];
  const [start, end] = markers;
  if (markers.length && (markers.length !== 2 || lines[start] !== START || lines[end] !== END)) {
    throw new Error("Incomplete or duplicate Things Logbook markers");
  }

  const section = headings.find(({ text }) => text === heading);
  if (section) {
    const next = headings.find(({ index, level }) =>
      index > section.index && level <= section.level
    )?.index ?? lines.length;
    if (start !== undefined && start > section.index && end < next) {
      lines.splice(start, end - start + 1, ...block);
      return lines.join(eol);
    }
    if (start !== undefined) {
      lines.splice(start, end - start + 1);
    } else {
      // Legacy sections have no ownership markers. Migrate only known output.
      const existing = lines.slice(section.index + 1, next).join("\n").trim();
      if (existing && (existing === body.trim() || isLegacyExport(existing))) {
        const suffix = next < lines.length ? [""] : [];
        lines.splice(section.index + 1, next - section.index - 1, "", ...block, ...suffix);
        return lines.join(eol);
      }
    }
    const movedLines = start !== undefined && start < section.index ? end - start + 1 : 0;
    const index = section.index + 1 - movedLines;
    const separator = lines[index]?.trim() ? [""] : [];
    lines.splice(index, 0, "", ...block, ...separator);
    return lines.join(eol);
  }

  if (!canAppend) throw new Error("Close the Markdown code block or frontmatter before syncing");
  if (start !== undefined) lines.splice(start, end - start + 1);
  const prefix = lines.join(eol);
  const separator = prefix.endsWith(eol) ? eol : eol + eol;
  return (prefix ? prefix + separator : "") + [heading, "", ...block, ""].join(eol);
}

export async function updateLogbookSection(
  app: App,
  file: TFile,
  heading: string,
  body: string,
  isLegacyExport: (section: string) => boolean
): Promise<void> {
  await (app.vault as VaultWithProcess).process(file, (note) =>
    replaceLogbook(note, heading, body, isLegacyExport)
  );
}
