import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

/** Load the same checked-in schema that the web backend uses. */
export async function loadMigrations(directory) {
  const names = (await readdir(directory))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  return Promise.all(names.map((name) => readFile(join(directory, name), "utf8")));
}
