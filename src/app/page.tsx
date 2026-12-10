import { HeroIllustration } from "@/components/layout/HeroIllustration";
import { SavedArchivesList } from "@/components/layout/SavedArchivesList";
import { UsernameSearch } from "@/components/layout/UsernameSearch";

const STEPS = [
  { title: "Enter a username", text: "Any public Last.fm account works. You don't sign in, and neither do we." },
  { title: "We fetch every scrobble", text: "Your complete history is downloaded play by play, with progress you can follow and cancel." },
  { title: "Everything is counted from them", text: "Rankings, weekly charts and statistics are calculated in your browser from those plays. Save the archive and it loads instantly next time." },
];

const FEATURES = [
  { title: "Rankings for any window", text: "Top tracks, artists and albums for all time, or the last 7 days, 1, 3, 6 or 12 months." },
  { title: "Weekly charts with movement", text: "Pick any Monday-to-Sunday week from your past and see what rose, fell, entered or returned." },
  { title: "Every scrobble, searchable", text: "Filter your full history by artist, track, album or date. Hundreds of thousands of rows stay fast." },
  { title: "Patterns you didn't know", text: "Streaks, replay binges, fallen favourites, your top artists month by month, milestones and more." },
];

export default function HomePage() {
  return (
    <>
      <section className="mx-auto grid max-w-6xl gap-10 px-4 pb-4 pt-14 sm:px-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-center lg:pt-20">
        <div>
          <h1 className="text-5xl font-extrabold leading-[1.02] sm:text-6xl">Your whole Last.fm history, counted properly.</h1>
          <p className="mt-5 max-w-xl text-lg text-muted">
            Liner downloads every scrobble from a Last.fm account and works out all the rankings and statistics itself. No sign-up, no database, and your data stays in your browser.
          </p>
          <div className="mt-8 max-w-xl">
            <UsernameSearch large autoFocus />
          </div>
        </div>
        <HeroIllustration />
      </section>

      <SavedArchivesList />

      <section className="mx-auto mt-20 max-w-6xl px-4 sm:px-6" aria-labelledby="how-heading">
        <h2 id="how-heading" className="section-title mb-6">
          How it works
        </h2>
        <ol className="grid gap-4 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="panel p-5">
              <span className="font-display text-3xl font-bold text-cobalt">{i + 1}</span>
              <h3 className="mt-2 font-display text-lg font-bold">{step.title}</h3>
              <p className="mt-1 text-sm text-muted">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto mt-16 max-w-6xl px-4 sm:px-6" aria-labelledby="features-heading">
        <h2 id="features-heading" className="section-title mb-6">
          What you can explore
        </h2>
        <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
          {FEATURES.map((feature) => (
            <div key={feature.title} className="border-t border-ink pt-3">
              <h3 className="font-display text-lg font-bold">{feature.title}</h3>
              <p className="mt-1 text-muted">{feature.text}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
