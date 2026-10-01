import { generateAboutMe, removeAboutMeItem } from "@/lib/aboutMe";

// POST { facts } → personal phrases   |   DELETE { id } → removes a not-yet-learned phrase
export async function POST(req: Request) {
  const { facts } = (await req.json()) as { facts?: string };
  if (!facts?.trim()) return Response.json({ error: "facts required" }, { status: 400 });
  try {
    return Response.json({ items: await generateAboutMe(facts.trim().slice(0, 2000)) });
  } catch (e) {
    console.error("[about-me]", e);
    return Response.json({ error: "Couldn't create your phrases – try again" }, { status: 502 });
  }
}

export async function DELETE(req: Request) {
  const { id } = (await req.json()) as { id?: string };
  if (id) removeAboutMeItem(id);
  return Response.json({ ok: true });
}
