import { App } from "obsidian";
import { ISettings } from "./settings";
import { ISubTask, ITask } from "./things";
import { getHeadingLevel, getTab, groupBy, toHeading } from "./textUtils";

export class LogbookRenderer {
  private app: App;
  private settings: ISettings;

  constructor(app: App, settings: ISettings) {
    this.app = app;
    this.settings = settings;
    this.renderTask = this.renderTask.bind(this);
  }

  renderTask(task: ITask, includeChecklist: boolean): string {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const vault = this.app.vault as any;
    const tab = getTab(vault.getConfig("useTab"), Math.max(2, vault.getConfig("tabSize") || 4));
    const prefix = this.settings.tagPrefix;

    const tags = task.tags
      .filter((tag) => !!tag)
      .map((tag) => tag.replace(/\s+/g, "-").toLowerCase())
      .map((tag) => `#${prefix}${tag}`)
      .join(" ");

    const title = task.title.replace(/[\r\n]+/g, " ").replace(/[\\[\]]/g, "\\$&");
    const taskTitle = `[${title}](things:///show?id=${encodeURIComponent(task.uuid)}) ${tags}`.trimEnd();

    const notes = this.settings.doesSyncNoteBody
      ? String(task.notes || "")
        .trimEnd()
        .split(/\r\n?|\n/)
        .filter((line) => !!line)
        .map((noteLine) => `${tab}${noteLine}`)
      : [];

    return [
      `- [${task.cancelled ? this.settings.canceledMark : 'x'}] ${taskTitle}`,
      ...notes,
      ...(includeChecklist ? task.subtasks : []).map(
        (subtask: ISubTask) =>
          `${tab}- [${subtask.completed ? "x" : " "}] ${subtask.title.replace(/[\r\n]+/g, " ")}`
      ),
    ]
      .filter((line) => !!line)
      .join("\n");
  }

  public render(tasks: ITask[], includeChecklist = true): string {
    const { sectionHeading, doesSyncProject, doesAddNewlineBeforeHeadings } = this.settings;
    const headings = groupBy<ITask>(tasks, (task) => task.area || (doesSyncProject ? task.project : "") || "");
    const headingLevel = getHeadingLevel(sectionHeading);

    const output: string[] = [];
    for (const [heading, group] of Object.entries<ITask[]>(headings)) {
      if (heading !== "") {
        const label = heading.replace(/[\r\n]+/g, " ");
        output.push(toHeading(label, headingLevel + 1, doesAddNewlineBeforeHeadings));
      }
      output.push(...group.map((task) => this.renderTask(task, includeChecklist)));
    }

    return output.join("\n");
  }

  matchesLegacyExport(section: string, tasks: ITask[]): boolean {
    const ids = new Set(
      [...section.matchAll(/^- \[[^\r\n]\] .*?\(things:\/\/\/show\?id=([^\s)]+)\)/gm)]
        .map((match) => match[1])
    );
    const matching = tasks.filter((task) => ids.has(encodeURIComponent(task.uuid)));
    return matching.length > 0 && (
      section === this.render(matching).trim() ||
      section === this.render(matching, false).trim()
    );
  }
}
