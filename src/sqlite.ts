import { spawn } from "child_process";
import Papa from "papaparse";

interface ISpawnResults {
  stdOut: Buffer[];
  stdErr: Buffer[];
  code: number | null;
}

function parseCSV<T>(csv: Buffer[]): T[] {
  const lines = Buffer.concat(csv).toString("utf-8");
  if (!lines.trim()) return [];

  const parsed = Papa.parse<T>(lines, {
    delimiter: ",",
    dynamicTyping: false,
    header: true,
    skipEmptyLines: true,
  });
  if (parsed.errors.length) {
    throw new Error(`Invalid SQLite CSV output: ${parsed.errors[0].message}`);
  }
  return parsed.data;
}

async function handleSqliteQuery(
  dbPath: string,
  query: string
): Promise<ISpawnResults> {
  return new Promise((done) => {
    const stdOut: Buffer[] = [];
    const stdErr: Buffer[] = [];

    const spawned = spawn(
      "/usr/bin/sqlite3",
      [
        "-init", "/dev/null",
        "-batch",
        "-readonly",
        "-csv",
        // Some SQLite versions omit CSV headers despite the -header flag.
        "-cmd", ".headers on",
        dbPath,
        query,
      ],
      { detached: true }
    );

    spawned.stdout.on("data", (buffer: Buffer) => {
      stdOut.push(buffer);
    });
    spawned.stderr.on("data", (buffer: Buffer) => {
      stdErr.push(buffer);
    });

    spawned.on("error", (err: Error) => {
      stdErr.push(Buffer.from(String(err.stack), "ascii"));
    });
    // Wait for close so stdout and stderr have both finished before parsing.
    spawned.on("close", (code: number | null) =>
      done({ stdErr, stdOut, code })
    );
  });
}

export async function querySqliteDB<T>(
  dbPath: string,
  query: string
): Promise<T[]> {
  const { stdOut, stdErr, code } = await handleSqliteQuery(dbPath, query);
  if (stdErr.length || code !== 0) {
    const stderr = Buffer.concat(stdErr).toString("utf-8");
    const error = stderr || `sqlite3 exited with code ${code}`;
    throw new Error(error);
  }
  return parseCSV<T>(stdOut);
}
