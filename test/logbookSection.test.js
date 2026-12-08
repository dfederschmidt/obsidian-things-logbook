const assert = require("node:assert/strict");
const { test } = require("node:test");
const { replaceLogbook } = require("../dist/test/logbookSection");
const { LogbookRenderer } = require("../dist/test/renderer");

const heading = "## Logbook";
const start = "<!-- things-logbook:start -->";
const end = "<!-- things-logbook:end -->";
const legacy = "- [x] [A task](things:///show?id=abcd)";
const isLegacyExport = (section) => section === legacy;
const body = legacy + "\n    - [ ] Checklist item";

test("adopts a recognizable old export and replaces only the marked block thereafter", () => {
  const note = `## Notes\nMy notes\n\n${heading}\n${legacy}\n\n## Meetings\nMy meeting\n`;
  const migrated = replaceLogbook(note, heading, body, isLegacyExport);
  assert.equal(
    migrated,
    `## Notes\nMy notes\n\n${heading}\n\n${start}\n${body}\n${end}\n\n## Meetings\nMy meeting\n`
  );
  assert.equal(replaceLogbook(migrated, heading, body, isLegacyExport), migrated);

  const withEdit = migrated.replace("## Meetings", "A manual comment\n\n## Meetings");
  assert.equal(
    replaceLogbook(withEdit, heading, "A new export", isLegacyExport),
    withEdit.replace(body, "A new export")
  );
});

test("preserves legacy content when it cannot distinguish edits from generated text", () => {
  const note = `${heading}\r\n${legacy}\r\nMy own comment  \r\n## Other\r\n`;
  const result = replaceLogbook(note, heading, body, isLegacyExport);
  assert.ok(result.includes(`${legacy}\r\nMy own comment  \r\n## Other\r\n`));
  assert.ok(result.includes(`${start}\r\n`));
  assert.ok(!result.replaceAll("\r\n", "").includes("\n"));
});

test("adopts an exact export of a subset of tasks when new tasks arrive", () => {
  const renderer = new LogbookRenderer(
    { vault: { getConfig: () => undefined } },
    { sectionHeading: heading, tagPrefix: "logbook/" }
  );
  const task = { uuid: "abcd", title: "A task", tags: [], subtasks: [] };
  const added = { ...task, uuid: "efgh", title: "A new task" };
  const tasks = [task, added];
  const body = renderer.render(tasks);
  const matchesLegacy = (section) => renderer.matchesLegacyExport(section, tasks);
  const migrated = replaceLogbook(`${heading}\n${renderer.render([task])}\n`, heading, body, matchesLegacy);
  assert.equal(migrated.split("things:///show?id=").length - 1, 2);
  assert.ok(migrated.includes(body));
  assert.equal(matchesLegacy(renderer.render([task]) + "\nMy note"), false);
});

test("ignores headings and markers in Markdown examples, and can move an existing block", () => {
  const example = ["```md", heading, start, end, "```"].join("\n");
  const note = `${example}\n\n${heading}\n\n## Other\nKeep this line\n`;
  const migrated = replaceLogbook(note, heading, body, isLegacyExport);
  const moved = replaceLogbook(migrated, "## Things", body, isLegacyExport);
  assert.ok(moved.startsWith(example));
  assert.ok(moved.includes("## Other\nKeep this line\n"));
  assert.ok(moved.includes(`## Things\n\n${start}\n${body}\n${end}`));
  assert.equal(moved.split(start).length, 3);
});

test("refuses to write around a damaged pair of markers", () => {
  assert.throws(
    () => replaceLogbook(`${heading}\n${start}\nKeep this text\n`, heading, body, isLegacyExport),
    /Incomplete or duplicate/
  );
});

test("replaces old imported content even if it includes an unclosed fence", () => {
  const note = `${heading}\n${start}\n~~~\n${end}\n## Other\nKeep me\n`;
  assert.equal(
    replaceLogbook(note, heading, body, isLegacyExport),
    `${heading}\n${start}\n${body}\n${end}\n## Other\nKeep me\n`
  );
});
