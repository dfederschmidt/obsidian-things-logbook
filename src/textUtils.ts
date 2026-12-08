export function getHeadingLevel(line = ""): number | null {
  const heading = line.match(/^(#{1,6})\s+\S/);
  return heading ? heading[1].length : null;
}

export function toHeading(title: string, level: number, addEmptyLine: boolean): string {
  const emptyLine = addEmptyLine ? "\n" : "";
  const hash = "".padStart(level, "#");
  return `${emptyLine}${hash} ${title}`;
}

export function getTab(useTab: boolean, tabSize: number): string {
  if (useTab) {
    return "\t";
  }
  return "".padStart(tabSize, " ");
}

export function groupBy<T>(
  arr: T[],
  predicate: (item: T) => string | number
): Record<string | number, T[]> {
  return arr.reduce((acc, elem) => {
    const val = predicate(elem);
    acc[val] = acc[val] || [];
    acc[val].push(elem);
    return acc;
  }, Object.create(null) as Record<string | number, T[]>);
}

export function isMacOS(): boolean {
  return navigator.appVersion.indexOf("Mac") !== -1;
}
