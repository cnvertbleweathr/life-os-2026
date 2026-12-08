// The public site for visitors (middleware.ts rewrites `/` here when there's no owner cookie).
// A product page in the README's voice: sarcastic, but every joke lands on a real benefit.
// Static on purpose: no API calls, so it renders even when the Mac mini's API is down.
// Numbers are true of the repo as of 2026-12-02 (19 DLT pipelines + Spotify/SugarWOD/weather/calendar,
// 80 dbt models, 56 steps in the nightly sync). Styled per site style in welcome.css.

import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { StyleSwitch } from "@/components/nav/StyleSwitch";
import { HeroCastle } from "@/components/ui/HeroCastle";
import { GlobeMark } from "@/components/ui/icons";
import { OWNER_COOKIE } from "@/lib/style";
import { INSTANCE } from "@/lib/instance.generated";
import "./welcome.css";

export const metadata: Metadata = {
  title: "Welcome to the Narcisystem — ONS",
  description: "Your entire life, piped through a data warehouse. A personal operating system for habits, goals, fitness, reading and college football.",
};

const GITHUB = INSTANCE.githubUrl;

const SPECS = [
  { n: "20+", l: "data sources" },
  { n: "80", l: "dbt models" },
  { n: "56", l: "steps every night at 4am" },
  { n: "1", l: "user (it's me)" },
];

const FEATURES = [
  { k: "plan", t: "The morning paper", b: "An AI writes you a newspaper about yourself, then a second AI grades it, then it prints at 5am. Yes, on paper. Read it with coffee and feel briefly informed about your own life." },
  { k: "habit", t: "Habits & check-ins", b: "One tap to log a habit, one form to log how you feel. Streaks you'll be embarrassed to break, which is the whole trick." },
  { k: "check", t: "Goals, on pace", b: "Every goal for the year gets a pace line. It doesn't ask how you feel about being behind. It just shows you the gap, every day, forever." },
  { k: "run", t: "Fitness", b: "Strava runs and CrossFit sessions on one year-long calendar, so 'I've been pretty consistent' can finally be fact-checked." },
  { k: "read", t: "Books, music, film & shows", b: "Hardcover, Spotify, Letterboxd and Plex, plus every King Gizzard show you've been to. Your taste, quantified, so you can stop describing it at parties." },
  { k: "edge", t: "Degenerates Corner", b: "A walk-forward-validated college football model that hunts for gaps between efficiency and the spread, and grades its own picks honestly. Unlike your group chat." },
];

const FAQ = [
  { q: "Is this healthy?", a: "Define healthy. It tracks your runs, workouts and habits, so technically yes. Spiritually, unclear." },
  { q: "Can I use it?", a: "You can fork it. It's open source. It's also built around one person's goals file, one Mac mini and one betting model, so 'use' is doing a lot of work in that sentence." },
  { q: "Does it work?", a: "Last night 46 of 56 steps passed. That's the most honest status page you'll see today." },
  { q: "Why is it called that?", a: "You build a dashboard whose only subject is yourself and try naming it anything else." },
];

const CHANGELOG = [
  { v: "v2026.12", t: "Five skins: Arcade, Brutal, Logbook, Jelly and Gnar, each with its own castle. Pick one up top. The data stays exactly as judgmental." },
  { v: "v2026.11", t: "The morning paper now prints even when its own editor hates it." },
  { v: "v2026.10", t: "Agents replace single-shot prompts. They call tools now, and they have evals." },
  { v: "v2026.06", t: "Streamlit retired for Next.js + FastAPI. Nobody asked; it was worth it." },
];

export default function Welcome() {
  const owner = cookies().get(OWNER_COOKIE)?.value === "1";
  return (
    <div className="wl">
      <header className="wl-nav">
        <span className="wl-mark">ONS</span>
        <span className="wl-badge">NOW SHIPPING · v2026.12</span>
        <div className="wl-nav-end">
          <StyleSwitch />
          {owner ? <Link className="wl-btn s" href="/week">Owner? Go to This Week →</Link> : <Link className="wl-btn s" href="/week">Enter the system <span className="wl-g" aria-hidden="true">▸</span></Link>}
        </div>
      </header>

      <main>
        <section className="wl-hero" aria-labelledby="wl-title">
          <div className="wl-hero-main">
            <h1 id="wl-title" className="wl-title">Welcome to the <span>Narcisystem</span></h1>
            <p className="wl-lede">
              Your entire life, piped through a data warehouse. Finally, hard evidence you&apos;re not as productive as you think,
              and a plan for tomorrow anyway.
            </p>
            <div className="wl-ctas">
              <Link className="wl-btn p" href="/week">Take the tour <span className="wl-g" aria-hidden="true">▸</span></Link>
              <a className="wl-btn s" href={GITHUB} target="_blank" rel="noreferrer"><span className="wl-g" aria-hidden="true">★</span> GitHub</a>
            </div>
            <HeroCastle className="wl-castle" />
            <pre className="wl-term" aria-label="Example status output">{`$ ons status
✓ 46 steps ok   ⏭ 8 skipped   ✗ 2 failed
✓ morning paper printed (needs review, as usual)
⚠ you skipped legs day. again.`}</pre>
          </div>
          <dl className="wl-specs">
            {SPECS.map((s) => (
              <div key={s.l}><dt>{s.l}</dt><dd>{s.n}</dd></div>
            ))}
          </dl>
        </section>

        <section className="wl-sec" aria-labelledby="wl-feat">
          <h2 id="wl-feat" className="wl-h2">What you get</h2>
          <p className="wl-sub">Everything you already do, measured. The benefit is that you stop guessing.</p>
          <ul className="wl-features">
            {FEATURES.map((f) => (
              <li key={f.t} className={`wl-feature t-${f.k}`}>
                <h3>{f.t}</h3>
                <p>{f.b}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="wl-sec" aria-labelledby="wl-how">
          <h2 id="wl-how" className="wl-h2">How it works</h2>
          <p className="wl-sub">A real data stack, pointed at the least scalable dataset on earth.</p>
          <ol className="wl-pipe">
            {["Your life", "DLT pipelines", "DuckDB", "dbt", "FastAPI", "Next.js", "You, disappointed but informed"].map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <p className="wl-sub">
            Runs nightly on a Mac mini under a desk. What you log in the app lands in append-only logs and loads overnight;
            the UI never writes to the warehouse. AI agents write the paper and the recaps, and get graded before anything ships.
          </p>
        </section>

        <section className="wl-sec wl-two" aria-label="FAQ and changelog">
          <div>
            <h2 className="wl-h2">FAQ</h2>
            <dl className="wl-faq">
              {FAQ.map((f) => (
                <div key={f.q}><dt>{f.q}</dt><dd>{f.a}</dd></div>
              ))}
            </dl>
          </div>
          <div>
            <h2 className="wl-h2">Changelog</h2>
            <ul className="wl-log">
              {CHANGELOG.map((c) => (
                <li key={c.v}><span className="wl-v">{c.v}</span>{c.t}</li>
              ))}
            </ul>
          </div>
        </section>

        <section className="wl-cta-end">
          <h2 className="wl-h2 wl-endmark"><GlobeMark size={64} stroke="currentColor" sw={1.5} /><span>ONS</span></h2>
          <div className="wl-ctas">
            <Link className="wl-btn p" href="/week">Enter <span className="wl-g" aria-hidden="true">▸</span></Link>
            <a className="wl-btn s" href={GITHUB} target="_blank" rel="noreferrer"><span className="wl-g" aria-hidden="true">★</span> GitHub</a>
          </div>
        </section>
      </main>

      <footer className="wl-foot">
        <span>ONS — Operating Narcisystem</span>
        <span>Built by one person, for one person, in public.</span>
      </footer>
    </div>
  );
}
