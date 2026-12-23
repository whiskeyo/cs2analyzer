import { parseProject, saveProject } from "@/lib/notes/projectStore";
import { isTutorialProject } from "@/lib/tutorial/identity";
import type { ReviewProject } from "@/lib/notes/projectStore";
import { duplicatePlaybook } from "@/lib/playbook/pages";
import { writePlaybookBundleImages } from "@/lib/playbook/transfer";
import { savePlaybook } from "@/lib/playbook/playbookStore";
import { emitPlaybooksChanged } from "@/lib/playbook/events";
import type { Playbook, PlaybookPage } from "@/lib/playbook/types";
import { readNotePayload } from "./notesSync";
import { readPlaybookPayload } from "./playbookSync";

function pageImageIds(page: PlaybookPage): string[] {
  return [...page.images.map((image) => image.id), ...page.lowerImages.map((image) => image.id)];
}

function playbookImageIdList(book: Playbook): string[] {
  return book.pages.flatMap(pageImageIds);
}

export async function importSharedNote(payload: unknown): Promise<ReviewProject | null> {
  const project = readNotePayload(payload) ?? parseProject(payload);
  if (!project || isTutorialProject(project)) return null;
  await saveProject({ ...project, savedAt: Date.now() });
  return project;
}

/** Save a new local playbook so the shared book does not overwrite an existing key. */
export async function importSharedPlaybook(payload: unknown): Promise<Playbook | null> {
  const parsed = readPlaybookPayload(payload);
  if (!parsed) return null;
  const before = playbookImageIdList(parsed.playbook);
  const copy = duplicatePlaybook(parsed.playbook);
  const after = playbookImageIdList(copy);
  const images: Record<string, string> = {};
  before.forEach((id, index) => {
    const next = after[index];
    const data = parsed.images[id];
    if (next && data) images[next] = data;
  });
  await writePlaybookBundleImages(images);
  await savePlaybook(copy);
  emitPlaybooksChanged();
  return copy;
}
