import type moment from "moment";
import { Notice, Plugin } from "obsidian";
import {
  createDailyNote,
  getAllDailyNotes,
  getDailyNote,
} from "obsidian-daily-notes-interface";

import { updateLogbookSection } from "./logbookSection";
import { ConfirmationModal } from "./modal";
import { LogbookRenderer } from "./renderer";
import {
  DEFAULT_SETTINGS,
  ISettings,
  ThingsLogbookSettingsTab,
  isSyncIntervalValid,
} from "./settings";
import { groupBy, isMacOS } from "./textUtils";
import { readThingsLogbook } from "./things";

declare global {
  interface Window {
    moment: typeof moment;
  }
}

export default class ThingsLogbookPlugin extends Plugin {
  public options: ISettings;
  private timer?: number;
  private activeSync?: Promise<void>;
  private settingsWrite = Promise.resolve();
  private confirmation?: Promise<boolean>;
  private unloaded = false;

  async onload(): Promise<void> {
    if (!isMacOS()) {
      console.info("Things Logbook supports macOS only");
      return;
    }

    const settings = await this.loadData();
    this.options = { ...DEFAULT_SETTINGS, ...settings };
    if (!this.options.hasAcceptedDisclaimer) this.options.isSyncEnabled = false;
    if (!isSyncIntervalValid(this.options.syncInterval)) {
      this.options.syncInterval = DEFAULT_SETTINGS.syncInterval;
    }

    this.addCommand({
      id: "sync-things-logbook",
      name: "Sync",
      callback: () => { void this.tryToSyncLogbook(); },
    });
    this.addSettingTab(new ThingsLogbookSettingsTab(this.app, this));

    if (this.app.workspace.layoutReady) {
      this.scheduleNextSync(this.options.latestSyncTime * 1000);
    } else {
      this.registerEvent(this.app.workspace.on("layout-ready", () => {
        this.scheduleNextSync(this.options.latestSyncTime * 1000);
      }));
    }
  }

  onunload(): void {
    this.unloaded = true;
    this.cancelScheduledSync();
  }

  async tryToSyncLogbook(): Promise<void> {
    try {
      if (await this.confirmSync()) await this.syncLogbook();
    } catch (error) {
      this.reportFailure("save settings", error);
    }
  }

  async setPeriodicSync(enabled: boolean): Promise<void> {
    try {
      if (!enabled || await this.confirmSync()) {
        await this.writeOptions({ isSyncEnabled: enabled });
      }
    } catch (error) {
      this.reportFailure("save settings", error);
    }
  }

  private async confirmSync(): Promise<boolean> {
    if (this.unloaded) return false;
    if (this.options.hasAcceptedDisclaimer) return true;
    if (!this.confirmation) {
      this.confirmation = new Promise<boolean>((resolve, reject) => {
        new ConfirmationModal(this.app, {
          cta: "Continue",
          title: "Allow Things Logbook to update daily notes?",
          text: "The first sync can create or update a daily note for every date in your Things Logbook.",
          onAccept: async () => {
            if (this.unloaded) {
              resolve(false);
              return;
            }
            try {
              await this.writeOptions({ hasAcceptedDisclaimer: true });
              resolve(true);
            } catch (error) {
              reject(error);
            }
          },
          onCancel: () => resolve(false),
        }).open();
      }).finally(() => { this.confirmation = undefined; });
    }
    return this.confirmation;
  }

  private syncLogbook(): Promise<void> {
    if (this.unloaded || !this.options.hasAcceptedDisclaimer) return Promise.resolve();
    if (this.activeSync) return this.activeSync;

    this.cancelScheduledSync();
    this.activeSync = this.performSync().finally(() => {
      this.activeSync = undefined;
      // Give SQLite and the vault time to recover before retrying a failed run.
      this.scheduleNextSync(Date.now());
    });
    return this.activeSync;
  }

  private async performSync(): Promise<void> {
    await this.settingsWrite;
    if (this.unloaded) return;
    const startedAt = window.moment().unix();
    const settings = this.options;
    const completedAfter = settings.latestSyncTime
      ? window.moment.unix(settings.latestSyncTime).startOf("day").unix()
      : 0;
    let step = "read the Things database";
    try {
      const tasks = await readThingsLogbook(completedAfter);
      if (this.unloaded) return;

      step = "find daily notes";
      const dailyNotes = tasks.length ? getAllDailyNotes() : {};
      const renderer = new LogbookRenderer(this.app, settings);
      const byDay = groupBy(tasks, (task) =>
        window.moment.unix(task.stopDate).format("YYYY-MM-DD")
      );

      for (const [day, dayTasks] of Object.entries(byDay)) {
        if (this.unloaded) return;
        step = `write the daily note for ${day}`;
        const date = window.moment(day, "YYYY-MM-DD");
        const note = getDailyNote(date, dailyNotes) ?? await createDailyNote(date);
        if (this.unloaded) return;
        if (!note) throw new Error("The daily note could not be created");

        await updateLogbookSection(
          this.app, note, settings.sectionHeading,
          renderer.render(dayTasks),
          (section) => renderer.matchesLegacyExport(section, dayTasks)
        );
      }

      if (this.unloaded) return;
      step = "save the sync cursor";
      // Use the start time so changes during a run can be picked up on the next one.
      await this.writeOptions({ latestSyncTime: startedAt });
      if (!this.unloaded) {
        new Notice(tasks.length
          ? `Things Logbook synced ${tasks.length} tasks`
          : "Things Logbook found no tasks to sync");
      }
    } catch (error) {
      if (!this.unloaded) this.reportFailure(step, error);
    }
  }

  private reportFailure(step: string, error: unknown): void {
    console.error(`[Things Logbook] Could not ${step}`, error);
    new Notice(`Things Logbook could not ${step}. See the developer console for details.`);
  }

  private cancelScheduledSync(): void {
    if (this.timer !== undefined) {
      window.clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private scheduleNextSync(fromMs: number): void {
    this.cancelScheduledSync();
    if (this.unloaded || this.activeSync ||
        !this.options.hasAcceptedDisclaimer || !this.options.isSyncEnabled) return;
    const delay = Math.max(0, fromMs + this.options.syncInterval * 1000 - Date.now());
    this.timer = window.setTimeout(() => { void this.syncLogbook(); }, delay);
  }

  async resetSyncHistory(): Promise<void> {
    if (this.activeSync) {
      new Notice("Wait for the current Things Logbook sync to finish before resetting history");
      return;
    }
    try {
      await this.writeOptions({ latestSyncTime: 0 });
    } catch (error) {
      this.reportFailure("reset sync history", error);
    }
  }

  async writeOptions(diff: Partial<ISettings>): Promise<void> {
    const saved = this.settingsWrite.then(async () => {
      if (this.unloaded) return;
      const settings = { ...this.options, ...diff };
      await this.saveData(settings);
      this.options = settings;
      if (diff.isSyncEnabled !== undefined || diff.syncInterval !== undefined) {
        this.scheduleNextSync(this.options.latestSyncTime * 1000);
      }
    });
    this.settingsWrite = saved.catch(() => undefined);
    return saved;
  }
}
