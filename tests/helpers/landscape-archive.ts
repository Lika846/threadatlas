/**
 * Synthetic archives for the landscape's browser benchmark and screenshots (G1f). Deterministic,
 * hand-authored vocabularies, no real conversation: 32 everyday subjects with their own words and
 * title stems; sizes follow a skewed distribution (some subjects much larger than others), and a
 * quarter of the conversations mix in a second subject. Indexed with the fake embedder's
 * bag-of-words vectors (`vectors: "words"`), so conversations sharing words are similar and the
 * landscape has structure; titles are readable, so labels and screenshots look like an archive.
 * Each subject's three title stems lean on their own third of its words (sub-topics), and
 * everyday words shared by all subjects keep conversations from collapsing onto one point.
 */
import { BASE_TIME } from "./synthetic-export";

const SUBJECTS: { stems: string[]; words: string[] }[] = [
  { stems: ["Sourdough", "Bread baking", "Starter feeding"], words: "sourdough starter levain hydration crumb crust proofing dough flour rye banneton scoring oven steam".split(" ") },
  { stems: ["Espresso", "Coffee brewing", "Grinder settings"], words: "espresso grinder crema extraction portafilter tamping roast beans pourover kettle bloom ratio filter".split(" ") },
  { stems: ["Tomato garden", "Raised beds", "Seedlings"], words: "tomato seedlings compost mulch raised beds watering pruning blight trellis soil harvest germination".split(" ") },
  { stems: ["Houseplants", "Monstera care", "Repotting"], words: "monstera pothos repotting drainage humidity fertilizer roots leaves yellowing cuttings propagation light".split(" ") },
  { stems: ["Rust lifetimes", "Borrow checker", "Rust async"], words: "rust borrow checker lifetimes ownership trait generics tokio async cargo clippy struct enum".split(" ") },
  { stems: ["TypeScript types", "React hooks", "Next.js routing"], words: "typescript react hooks component props state render nextjs routing server client bundle".split(" ") },
  { stems: ["SQL query", "Postgres index", "Database schema"], words: "postgres index query join schema migration transaction vacuum explain table foreign constraint".split(" ") },
  { stems: ["Python pandas", "Dataframe cleanup", "Plotting data"], words: "python pandas dataframe groupby merge numpy matplotlib csv column pivot notebook plot".split(" ") },
  { stems: ["Marathon training", "Running plan", "Long run pacing"], words: "marathon running pace tempo intervals mileage taper shoes cadence hamstring recovery race".split(" ") },
  { stems: ["Strength routine", "Squat form", "Gym program"], words: "squat deadlift bench press sets reps barbell mobility hypertrophy protein warmup progression".split(" ") },
  { stems: ["Trip to Lisbon", "Portugal itinerary", "Porto weekend"], words: "lisbon porto tram alfama pastel nata itinerary hostel train sintra viewpoint fado".split(" ") },
  { stems: ["Japan travel", "Kyoto temples", "Rail pass"], words: "kyoto tokyo shinkansen rail pass temple ryokan onsen sushi shrine osaka itinerary".split(" ") },
  { stems: ["Budget spreadsheet", "Saving plan", "Monthly expenses"], words: "budget savings expenses spreadsheet rent groceries emergency fund income categories subscriptions debt".split(" ") },
  { stems: ["Index funds", "Retirement account", "Portfolio"], words: "index funds portfolio retirement pension allocation bonds equities fees compounding rebalance dividends".split(" ") },
  { stems: ["Job interview", "Cover letter", "Salary negotiation"], words: "interview resume cover letter salary negotiation offer recruiter role experience references manager".split(" ") },
  { stems: ["Team meeting notes", "Project planning", "Roadmap"], words: "roadmap milestones stakeholders meeting agenda priorities backlog sprint deadline retrospective planning scope".split(" ") },
  { stems: ["Guitar chords", "Fingerpicking", "Song practice"], words: "guitar chords fingerpicking capo strumming fretboard scales tuning barre chorus melody practice".split(" ") },
  { stems: ["Piano practice", "Sight reading", "Chopin nocturne"], words: "piano sight reading pedal scales arpeggios nocturne metronome fingering sonata keys dynamics".split(" ") },
  { stems: ["Novel draft", "Character arc", "Short story"], words: "novel chapter character arc plot dialogue draft villain narrator scene outline revision".split(" ") },
  { stems: ["Poetry", "Haiku", "Sonnet rhyme"], words: "poem haiku sonnet rhyme meter stanza imagery metaphor verse line syllables couplet".split(" ") },
  { stems: ["Cat behaviour", "Kitten care", "Litter box"], words: "cat kitten litter scratching vet vaccines purring feeding toys catnip grooming hairball".split(" ") },
  { stems: ["Dog training", "Puppy walks", "Leash pulling"], words: "puppy leash recall treats crate training walks barking fetch obedience harness socialising".split(" ") },
  { stems: ["Home renovation", "Bathroom tiles", "Paint colours"], words: "renovation tiles grout plaster paint primer drywall contractor bathroom kitchen cabinets flooring".split(" ") },
  { stems: ["Bike repair", "Gear shifting", "Puncture"], words: "bicycle derailleur chain puncture tyre brakes cassette spokes saddle gears lube commute".split(" ") },
  { stems: ["Learning Spanish", "Spanish verbs", "Subjunctive"], words: "spanish verbs subjunctive conjugation vocabulary pronunciation grammar tenses flashcards listening hola practice".split(" ") },
  { stems: ["German grammar", "Cases and articles", "German vocabulary"], words: "german cases articles dative accusative genitive umlaut vocabulary declension separable verbs grammar".split(" ") },
  { stems: ["Sleep schedule", "Insomnia", "Morning routine"], words: "sleep insomnia melatonin bedtime routine caffeine circadian naps alarm rested dreams morning".split(" ") },
  { stems: ["Meal prep", "Weeknight dinners", "Lentil recipes"], words: "meal prep lentils chickpeas curry rice batch freezer spices dinner vegetables recipe leftovers".split(" ") },
  { stems: ["Astronomy", "Telescope", "Night sky"], words: "telescope nebula galaxy saturn jupiter eyepiece constellation moon stargazing aperture planets eclipse".split(" ") },
  { stems: ["Climate data", "Weather patterns", "Rainfall"], words: "climate rainfall temperature drought forecast humidity anomalies season weather patterns warming records".split(" ") },
  { stems: ["Board games", "Chess openings", "Strategy game"], words: "chess opening gambit endgame board game strategy tactics knight bishop tournament dice".split(" ") },
  { stems: ["Photography", "Camera settings", "Portrait lighting"], words: "camera aperture shutter iso lens portrait lighting exposure composition raw editing tripod".split(" ") },
];
const FUNCTION_WORDS = "the and is to of in it you that with my what how can on this be are your do if or from should when not have will about".split(" ");
/** Everyday words any conversation may use: they spread each subject out and link a few across subjects. */
const EVERYDAY = "week time idea problem help start change example morning evening friend weekend list better quick simple normal usually maybe minutes hours step order cost price small large first last again different same reason result question answer option choice advice mistake goal habit routine test check compare explain".split(" ");
const ASIDES = ["question", "help", "ideas", "notes", "follow-up", "plan", "tips", "problem", "again", "checklist"];

/** mulberry32 */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A linear export conversation, user and assistant alternating. */
function conversation(id: string, title: string, texts: readonly string[], updateTime: number): Record<string, unknown> {
  const mapping: Record<string, unknown> = { root: { id: "root", parent: null, children: texts.length > 0 ? ["n1"] : [], message: null } };
  texts.forEach((text, i) => {
    const k = i + 1;
    mapping[`n${k}`] = {
      id: `n${k}`,
      parent: k === 1 ? "root" : `n${k - 1}`,
      children: k < texts.length ? [`n${k + 1}`] : [],
      message: { id: `m${k}`, author: { role: k % 2 ? "user" : "assistant" }, create_time: BASE_TIME + k, content: { content_type: "text", parts: [text] }, status: "finished_successfully" },
    };
  });
  return { conversation_id: id, title, create_time: BASE_TIME, update_time: updateTime, current_node: texts.length ? `n${texts.length}` : "root", mapping, _synthetic: true };
}

/** `n` synthetic conversations (export objects). Deterministic for a given `n`. */
export function landscapeArchive(n: number, seed = 20261201): Record<string, unknown>[] {
  const r = rng(seed);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
  const out: Record<string, unknown>[] = [];
  for (let i = 0; i < n; i++) {
    const primary = Math.floor(SUBJECTS.length * r() ** 1.5);
    const secondary = r() < 0.25 ? Math.floor(SUBJECTS.length * r()) : null;
    const s = SUBJECTS[primary]!;
    const stem = Math.floor(r() * s.stems.length);
    const own = s.words.filter((_, k) => k % s.stems.length === stem);
    const title = `${s.stems[stem]}: ${pick(own)} ${pick(ASIDES)}`;
    const messages = Array.from({ length: 4 + Math.floor(r() * 5) }, () =>
      Array.from({ length: 24 + Math.floor(r() * 24) }, () => {
        const p = r();
        if (p < 0.4) return pick(FUNCTION_WORDS);
        if (p < 0.62) return pick(own);
        if (p < 0.74) return pick(s.words);
        if (p < 0.92 || secondary === null) return pick(EVERYDAY);
        return pick(SUBJECTS[secondary]!.words);
      }).join(" "),
    );
    out.push(conversation(`landscape-${i}`, title, messages, BASE_TIME + i));
  }
  return out;
}
