const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const moment = require("moment");

function startPlugin(readThingsLogbook, enabled = true) {
  const cursor = moment().subtract(1, "day").unix();
  let timer;
  let confirmation;
  const errors = [];
  const saves = [];
  const sandbox = {
    Date,
    window: {
      moment,
      setTimeout: (callback, delay) => { timer = { callback, delay }; return 1; },
      clearTimeout: () => { timer = undefined; },
    },
    console: { error: (...args) => errors.push(args) },
    exports: {},
    require: (path) => {
      switch (path) {
        case "obsidian": return {
          Notice: class {},
          Plugin: class {
            app = { workspace: { layoutReady: true } };
            loadData = async () => ({
              hasAcceptedDisclaimer: enabled, latestSyncTime: cursor, isSyncEnabled: enabled,
            });
            saveData = async (settings) => saves.push(settings);
            addCommand() {}
            addSettingTab() {}
          },
        };
        case "./modal": return {
          ConfirmationModal: class {
            constructor(_app, options) { confirmation = options; }
            open() {}
          },
        };
        case "./settings": return {
          DEFAULT_SETTINGS: { syncInterval: 1800 },
          isSyncIntervalValid: () => true,
          ThingsLogbookSettingsTab: class {},
        };
        case "./things": return { readThingsLogbook };
        case "./renderer": return { LogbookRenderer: class {} };
        case "./textUtils": return { groupBy: () => ({}), isMacOS: () => true };
        case "obsidian-daily-notes-interface":
        case "./logbookSection": return {};
        default: return require(path);
      }
    },
  };
  runInNewContext(readFileSync(join(__dirname, "../dist/test/index.js"), "utf8"), sandbox);
  return {
    plugin: new sandbox.exports.default(),
    get timer() { return timer; },
    get confirmation() { return confirmation; },
    cursor, errors, saves,
  };
}

test("periodic sync retries after an error without advancing the cursor", async () => {
  let reads = 0;
  const state = startPlugin(async () => {
    if (++reads === 1) throw new Error("database temporarily unavailable");
    return [];
  });
  await state.plugin.onload();
  assert.equal(state.timer.delay, 0);
  state.timer.callback();
  await state.plugin.activeSync;
  assert.equal(state.errors.length, 1);
  assert.equal(state.saves.length, 0);
  assert.equal(state.plugin.options.latestSyncTime, state.cursor);
  assert.ok(state.timer.delay > 1_790_000 && state.timer.delay <= 1_800_000);
  state.timer.callback();
  await state.plugin.activeSync;
  assert.equal(reads, 2);
  assert.equal(state.saves.length, 1);
  assert.ok(state.saves[0].latestSyncTime > state.cursor);
  state.plugin.onunload();
  assert.equal(state.timer, undefined);
});

test("first sync waits for confirmation, and overlapping syncs share one run", async () => {
  let reads = 0;
  let unblock;
  const state = startPlugin(() => {
    reads++;
    return new Promise((resolve) => { unblock = resolve; });
  }, false);
  await state.plugin.onload();
  const declined = state.plugin.tryToSyncLogbook();
  state.confirmation.onCancel();
  await declined;
  assert.equal(reads, 0);

  const first = state.plugin.tryToSyncLogbook();
  const second = state.plugin.tryToSyncLogbook();
  await state.confirmation.onAccept();
  await new Promise(setImmediate);
  assert.equal(reads, 1);
  state.plugin.onunload();
  unblock([]);
  await Promise.all([first, second]);
  assert.equal(state.saves.length, 1);
  assert.equal(state.saves[0].hasAcceptedDisclaimer, true);
  assert.equal(state.plugin.options.latestSyncTime, state.cursor);
  assert.equal(state.timer, undefined);
});
