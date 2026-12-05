import { randomUUID } from "node:crypto";
import { query } from "./db";

export async function saveNote(text: string, id: string = randomUUID()) {
  try {
    await query(
      "INSERT INTO notes (id, body) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING",
      [id, text],
    );
  } catch {
    throw new Error(
      "The note could not be saved. Check the database connection and try again.",
    );
  }
  return { id };
}
