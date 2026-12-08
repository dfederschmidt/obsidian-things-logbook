import * as os from "os";
import * as fs from "fs";
import * as path from "path";

import { THINGS_DB_PATH_START, THINGS_DB_PATH_END } from "./constants";
import { querySqliteDB } from "./sqlite";

export interface ISubTask {
  completed: boolean;
  title: string;
}

export interface ITask {
  uuid: string;
  title: string;
  notes: string;
  area?: string;
  project?: string;
  tags: string[];
  startDate: number;
  stopDate: number;
  cancelled: boolean;
  subtasks: ISubTask[];
}

interface TaskRow {
  uuid: string;
  title?: string;
  notes: string;
  area?: string;
  project?: string;
  startDate: string;
  stopDate: string;
  status: string;
  tag?: string;
}

interface ChecklistRow {
  taskId: string;
  title: string;
  stopDate: string;
}

// Info on how to find the Things db file here:
// https://culturedcode.com/things/support/articles/2982272/
const baseDir = THINGS_DB_PATH_START.replace("~", os.homedir());

function getThingsSqlitePath(): string {
  const dataPath = fs
    .readdirSync(baseDir)
    .find((file) => file.startsWith("ThingsData"));

  if (!dataPath) {
    throw new Error("Things database folder was not found");
  }

  return path.join(baseDir, dataPath, THINGS_DB_PATH_END);
}

const STATUS_CANCELLED = 2;

function buildTasks(
  taskRows: TaskRow[],
  checklistRows: ChecklistRow[]
): ITask[] {
  const tasks = new Map<string, ITask>();
  for (const { tag, status, title, startDate, stopDate, ...row } of taskRows) {
    let task = tasks.get(row.uuid);
    if (!task) {
      const completedAt = Number(stopDate);
      if (!row.uuid || !Number.isFinite(completedAt) || completedAt <= 0) {
        throw new Error("Unexpected task data in the Things database");
      }
      task = {
        ...row,
        cancelled: STATUS_CANCELLED === Number.parseInt(status),
        title: (title || "").trimEnd(),
        startDate: Number(startDate),
        stopDate: completedAt,
        subtasks: [],
        tags: [],
      };
      tasks.set(row.uuid, task);
    }
    if (tag) task.tags.push(tag);
  }

  for (const { taskId, title, stopDate } of checklistRows) {
    tasks.get(taskId)?.subtasks.push({
      completed: Boolean(Number(stopDate)),
      title: title.trimEnd(),
    });
  }

  return [...tasks.values()];
}

export async function readThingsLogbook(
  completedAfter: number,
  dbPath = getThingsSqlitePath()
): Promise<ITask[]> {
  if (!Number.isFinite(completedAfter)) {
    throw new Error("Invalid Things Logbook sync timestamp");
  }
  const completedTasks = `TMTask.trashed = 0 AND TMTask.stopDate > ${completedAfter}`;
  const taskRows = await querySqliteDB<TaskRow>(
    dbPath,
    `SELECT
        TMTask.uuid as uuid,
        TMTask.title as title,
        TMTask.notes as notes,
        TMTask.startDate as startDate,
        TMTask.stopDate as stopDate,
        TMTask.status as status,
        TMArea.title as area,
        TMTag.title as tag,
        TMProject.title as project
    FROM
        TMTask
    LEFT JOIN TMTaskTag
        ON TMTaskTag.tasks = TMTask.uuid
    LEFT JOIN TMTag
        ON TMTag.uuid = TMTaskTag.tags
    LEFT JOIN TMArea
        ON TMTask.area = TMArea.uuid
    LEFT JOIN TMTask TMProject
        ON TMProject.uuid = TMTask.project
    WHERE ${completedTasks}
    ORDER BY TMTask.stopDate, TMTask.uuid, TMTag.title`
  );
  const checklistRows = await querySqliteDB<ChecklistRow>(
    dbPath,
    `SELECT
        item.task as taskId,
        item.title as title,
        item.stopDate as stopDate
    FROM TMChecklistItem item
    JOIN TMTask ON TMTask.uuid = item.task
    WHERE ${completedTasks} AND item.title <> ''
    ORDER BY item.task, item.rowid`
  );

  return buildTasks(taskRows, checklistRows);
}
