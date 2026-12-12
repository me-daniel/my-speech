import { setNoteRemoved } from "@/lib/review";

// POST { id, removed } — the learner undoes (or restores) a prompt note.
export async function POST(req: Request) {
  const { id, removed } = (await req.json()) as { id: number; removed: boolean };
  if (!Number.isInteger(id)) return Response.json({ error: "id required" }, { status: 400 });
  setNoteRemoved(id, !!removed);
  return Response.json({ ok: true });
}
