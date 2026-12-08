const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const { readThingsLogbook } = require("../dist/test/things");

test("includes all checklist items and all tasks and tags sharing a completion time", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "things-logbook-test-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const db = join(dir, "fixture.sqlite");
  execFileSync("/usr/bin/sqlite3", ["-init", "/dev/null", db], {
    input: `
      CREATE TABLE TMTask (uuid TEXT, title TEXT, notes TEXT, startDate REAL, stopDate REAL,
                           status INTEGER, area TEXT, project TEXT, trashed INTEGER);
      CREATE TABLE TMTaskTag (tasks TEXT, tags TEXT);
      CREATE TABLE TMTag (uuid TEXT, title TEXT);
      CREATE TABLE TMArea (uuid TEXT, title TEXT);
      CREATE TABLE TMChecklistItem (task TEXT, title TEXT, stopDate REAL);
      WITH RECURSIVE ids(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM ids WHERE n < 1001)
        INSERT INTO TMTask SELECT printf('task-%04d', n), 'Task ' || n, 'A note,' || char(10) || 'next line',
                                  5, 100, 3, NULL, NULL, 0 FROM ids;
      INSERT INTO TMTask VALUES ('trashed','Trashed','',5,100,3,NULL,NULL,1);
      INSERT INTO TMTag VALUES ('a','One'), ('b','Two');
      INSERT INTO TMTaskTag VALUES ('task-1000','a'), ('task-1000','b');
      INSERT INTO TMChecklistItem VALUES ('task-1000','Checked before the cutoff',20),
                                         ('task-1000','Still unchecked',NULL),
                                         ('trashed','Skip this',100);
    `,
  });

  const tasks = await readThingsLogbook(90, db);
  assert.equal(tasks.length, 1001);
  const task = tasks.find(({ uuid }) => uuid === "task-1000");
  assert.deepEqual(task.tags, ["One", "Two"]);
  assert.equal(task.notes, "A note,\nnext line");
  assert.deepEqual(task.subtasks, [
    { title: "Checked before the cutoff", completed: true },
    { title: "Still unchecked", completed: false },
  ]);
  assert.deepEqual(await readThingsLogbook(100, db), []);
});
