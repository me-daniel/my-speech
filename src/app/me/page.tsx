import Link from "next/link";
import { connection } from "next/server";
import { aboutMeFacts, aboutMeItems } from "@/lib/aboutMe";
import { AboutMeForm } from "./AboutMeForm";

export default async function AboutMePage() {
  await connection();
  return (
    <div className="flex flex-1 flex-col gap-5">
      <header className="flex items-center gap-3">
        <Link href="/" className="icon-link" aria-label="Home">←</Link>
        <h1 className="page-title">About me</h1>
      </header>
      <p className="text-[0.9375rem] leading-relaxed text-muted">
        Write a few lines about yourself in English: what you study or do, what you like, why you&rsquo;re in Guadalajara.
        You get short Spanish sentences for small talk, and they come up as new words in your next lessons.
      </p>
      <AboutMeForm initialFacts={aboutMeFacts()} initialItems={aboutMeItems()} />
    </div>
  );
}
