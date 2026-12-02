// D3a benchmark scenarios: synthetic conversations whose user intent and assistant wording
// diverge, built from two DISJOINT text pools (dev, held-out). Everything here is hand-written
// synthetic text. Deterministic (no randomness): each conversation's ingredients are chosen by
// index. Usage: node docs/spikes/d3a-intent/scenarios.mjs <out.json>
//
// Scenarios (per subject, per set):
// - technical (2): the user asks about the subject; the assistant answers with code, the user
//   pastes logs or a traceback (shared technical vocabulary across unrelated subjects);
// - verbose (2): short questions, long answers padded with generic, subject-free boilerplate;
// - followup (1): one real question, then short follow-ups ("continue", "and the second one?");
// - multilingual (2): questions in Norwegian or Russian, answers in English;
// - aside (1): a focused conversation with two trivial chit-chat asides (no second subject).
// Every conversation's label is its subject (one of the v2 theme labels).
import fs from "node:fs";

const SUBJECTS = ["garden", "food", "fitness", "money", "travel", "home"];

/** Per subject and set: three questions (en, no, ru) and three answers (en). */
const POOL = {
  dev: {
    garden: {
      en: [
        "My tomato plants on the balcony have yellow leaves at the bottom. Is it too much water or not enough nitrogen?",
        "When should I sow carrots and beetroot outdoors in a cold climate, and how deep should the seeds go?",
        "How do I prune a young apple tree in its second winter so it grows a good shape?",
      ],
      no: [
        "Tomatplantene mine på balkongen har gule blader nederst. Er det for mye vann eller for lite nitrogen?",
        "Når bør jeg så gulrøtter og rødbeter ute i et kaldt klima, og hvor dypt skal frøene?",
        "Hvordan beskjærer jeg et ungt epletre den andre vinteren så det får en god form?",
      ],
      ru: [
        "У моих помидоров на балконе желтеют нижние листья. Это от лишнего полива или от нехватки азота?",
        "Когда сеять морковь и свёклу в открытый грунт в холодном климате и на какую глубину?",
        "Как обрезать молодую яблоню во вторую зиму, чтобы у неё сформировалась хорошая крона?",
      ],
      answers: [
        "Yellowing lower leaves on tomatoes usually mean the plant is moving nitrogen from old leaves to new growth. In pots this happens when the compost runs out of nutrients after six to eight weeks. Feed every week with a tomato fertiliser, water deeply but only when the top few centimetres of soil are dry, and remove the worst leaves so air can move around the stems.",
        "Carrots and beetroot can go outside when the soil reaches about eight degrees, which in a cold climate is often late May. Sow carrots one centimetre deep in loose, stone-free soil and keep the surface moist until they germinate. Beetroot seeds go two centimetres deep and five centimetres apart; thin the seedlings once they have two true leaves.",
        "In the second winter, choose three or four strong branches spread evenly around the trunk as the main scaffold and remove crossing or inward-growing shoots. Shorten the leader by about a third just above an outward-facing bud. Cut on a dry day with clean secateurs and avoid heavy pruning, which only triggers vigorous upright water shoots.",
      ],
      code: { fn: "water_needed", field: "soil_moisture", file: "balcony_tomatoes" },
    },
    food: {
      en: [
        "How do I make a simple sourdough loaf at home with a starter I got from a friend?",
        "What can I cook for a week of vegetarian dinners using lentils, chickpeas and frozen spinach?",
        "Why does my homemade risotto turn out gluey instead of creamy?",
      ],
      no: [
        "Hvordan baker jeg et enkelt surdeigsbrød hjemme med en surdeigsstarter jeg fikk av en venn?",
        "Hva kan jeg lage til en uke med vegetarmiddager med linser, kikerter og frossen spinat?",
        "Hvorfor blir den hjemmelagde risottoen min klissete i stedet for kremete?",
      ],
      ru: [
        "Как испечь дома простой хлеб на закваске, которую мне дал друг?",
        "Что приготовить на неделю вегетарианских ужинов из чечевицы, нута и замороженного шпината?",
        "Почему домашнее ризотто получается клейким, а не кремовым?",
      ],
      answers: [
        "Feed the starter the evening before so it is bubbly and active. Mix 100 grams of starter with 350 grams of water and 500 grams of bread flour, rest for an hour, then add 10 grams of salt. Over the next four hours do four sets of stretch and folds, shape the dough into a tight round, and leave it in the fridge overnight. Bake in a preheated cast-iron pot at 240 degrees, lid on for twenty minutes and off for twenty more.",
        "Lentils and chickpeas give you a week of cheap dinners. Make a red lentil dal with garlic, ginger and cumin on Monday, a chickpea and spinach curry on Tuesday, and a lentil bolognese with pasta midweek. Roast chickpeas with paprika for salads, and stir frozen spinach into soups and omelettes at the end so it keeps its colour. Cook a large pot of brown lentils on Sunday to save time.",
        "Risotto turns gluey when the rice is stirred too hard or cooked too long. Toast the arborio rice in butter first, add hot stock one ladle at a time, and stop cooking while the grains still have a slight bite. Take the pan off the heat, beat in cold butter and grated parmesan, and let it rest for two minutes; it should spread slowly on the plate rather than stand up.",
      ],
      code: { fn: "scale_recipe", field: "flour_grams", file: "sourdough_recipes" },
    },
    fitness: {
      en: [
        "I want to run my first 10K in three months. How many days a week should I train?",
        "Can you suggest a beginner strength routine with dumbbells I can do at home?",
        "My knees hurt after squats. Is my technique wrong or should I stop squatting?",
      ],
      no: [
        "Jeg vil løpe min første mil om tre måneder. Hvor mange dager i uka bør jeg trene?",
        "Kan du foreslå et nybegynnerprogram med manualer som jeg kan gjøre hjemme?",
        "Knærne mine verker etter knebøy. Er teknikken feil, eller bør jeg slutte med knebøy?",
      ],
      ru: [
        "Хочу пробежать свои первые 10 километров через три месяца. Сколько раз в неделю тренироваться?",
        "Посоветуйте программу силовых тренировок для начинающих с гантелями для дома.",
        "После приседаний болят колени. У меня неправильная техника или лучше перестать приседать?",
      ],
      answers: [
        "Three or four runs a week is enough for a first 10K. Make most of them easy, at a pace where you can still talk, add one session of intervals or tempo running, and do one longer run that grows by about one kilometre each week until it reaches eight to ten. Keep a rest day between hard sessions, and in the last week reduce the distance so your legs are fresh on race day.",
        "Train three times a week on non-consecutive days. Each session: goblet squats, dumbbell rows, Romanian deadlifts, push-ups, overhead presses and a plank, three sets of eight to twelve repetitions. Pick a weight where the last two reps are hard but your form stays clean, and add weight or reps when all sets feel comfortable. Warm up with five minutes of brisk walking and light mobility.",
        "Knee pain during squats often comes from the knees caving inwards or the heels lifting. Push your knees out in line with your toes, keep your weight over the middle of the foot and only go as deep as you can with a neutral back. Try box squats to control depth, strengthen the glutes with bridges, and see a physiotherapist if the pain is sharp or continues on rest days.",
      ],
      code: { fn: "weekly_mileage", field: "distance_km", file: "running_log" },
    },
    money: {
      en: [
        "How should we split a monthly budget between rent, savings and spending on two incomes?",
        "Is it better to pay off my student loan faster or invest the extra money in index funds?",
        "How do I build an emergency fund when I have very little left over each month?",
      ],
      no: [
        "Hvordan bør vi fordele et månedsbudsjett mellom husleie, sparing og forbruk med to inntekter?",
        "Er det lurere å betale ned studielånet raskere eller investere de ekstra pengene i indeksfond?",
        "Hvordan bygger jeg opp en bufferkonto når jeg har veldig lite til overs hver måned?",
      ],
      ru: [
        "Как распределить месячный бюджет между арендой, сбережениями и расходами при двух доходах?",
        "Что выгоднее: быстрее погасить студенческий кредит или вложить лишние деньги в индексные фонды?",
        "Как создать финансовую подушку, если в конце месяца почти ничего не остаётся?",
      ],
      answers: [
        "Start from your combined take-home pay. A common split is about fifty percent for needs such as rent, food and transport, thirty percent for wants, and twenty percent for savings and debt payments. Couples with different incomes often contribute to shared bills in proportion to what each earns and keep some personal spending money. Review the budget after three months against what you actually spent.",
        "Compare the loan's interest rate with the long-term return you can reasonably expect from a diversified index fund, after fees and tax. If the loan rate is low, investing usually wins over many years, but paying down debt is a guaranteed return and reduces risk. Many people do both: keep the minimum payments, build an emergency fund first, then split extra money between the loan and a monthly fund savings plan.",
        "Begin with a small target, such as one month of essential expenses, and automate a transfer to a separate savings account on payday, even if it is only a small amount. Put windfalls like tax refunds and birthday money straight into the fund, cancel one or two unused subscriptions, and track spending for a month to find leaks. Increase the transfer each time your income rises.",
      ],
      code: { fn: "monthly_budget", field: "amount_nok", file: "bank_transactions" },
    },
    travel: {
      en: [
        "What's the best way to spend four days in Rome without rushing?",
        "How do I pack for a two-week trip with only a carry-on bag?",
        "We're taking the night train from Oslo to Trondheim. Is a sleeper cabin worth it?",
      ],
      no: [
        "Hva er den beste måten å bruke fire dager i Roma på uten å stresse?",
        "Hvordan pakker jeg til en tur på to uker med bare håndbagasje?",
        "Vi skal ta nattoget fra Oslo til Trondheim. Er en sovekupé verdt det?",
      ],
      ru: [
        "Как лучше провести четыре дня в Риме без спешки?",
        "Как собраться в двухнедельную поездку только с ручной кладью?",
        "Мы едем ночным поездом из Осло в Тронхейм. Стоит ли брать спальное купе?",
      ],
      answers: [
        "Split Rome by area so you walk instead of crossing the city. Day one: the Colosseum, the Forum and the Palatine with a booked entry. Day two: the Vatican Museums early, St Peter's and an evening in Trastevere. Day three: the Pantheon, Piazza Navona and the Spanish Steps at a slow pace. Keep day four for the Borghese Gallery, which needs a reservation, and a long lunch.",
        "Choose clothes in two or three colours that all match, so every top works with every bottom. Pack for one week and plan to do laundry once. Wear your bulkiest shoes and jacket on the plane, roll clothes to save space, and use packing cubes. Put liquids in a small clear bag and bring a lightweight scarf that doubles as a blanket on the flight.",
        "A sleeper cabin on the Oslo to Trondheim night train is worth it if you want to arrive rested, especially with children. The seats recline only a little and the carriage lights stay dimmed rather than off. Book early, because cabins sell out at weekends, and bring earplugs, a water bottle and something warm, since the train can get cool after midnight.",
      ],
      code: { fn: "trip_cost", field: "ticket_price", file: "rome_itinerary" },
    },
    home: {
      en: [
        "There is black mould in the corner of our bathroom ceiling. How do I get rid of it for good?",
        "How do I fix a dripping kitchen tap myself?",
        "What is the easiest way to paint a room with dark walls in a light colour?",
      ],
      no: [
        "Det er svart mugg i hjørnet av baderomstaket. Hvordan blir jeg kvitt det for godt?",
        "Hvordan reparerer jeg en dryppende kjøkkenkran selv?",
        "Hva er den enkleste måten å male et rom med mørke vegger i en lys farge?",
      ],
      ru: [
        "В углу потолка в ванной появилась чёрная плесень. Как избавиться от неё навсегда?",
        "Как самому починить капающий кухонный кран?",
        "Как проще всего перекрасить комнату с тёмными стенами в светлый цвет?",
      ],
      answers: [
        "Mould on a bathroom ceiling grows where warm, moist air meets a cold surface. Clean it with a mould remover or diluted bleach while wearing gloves and a mask, then let it dry completely. Prevent it coming back by running the extractor fan during and twenty minutes after every shower, opening a window, and using an anti-mould paint. If it returns quickly, check the ceiling insulation.",
        "Turn off the water supply under the sink and open the tap to release pressure. Remove the handle and unscrew the cartridge or headgear, then replace the washer or O-ring that has worn out; take the old part to a hardware store to match the size. Clean any limescale from the valve seat, reassemble, and turn the water back on slowly while checking for leaks.",
        "Wash the walls with sugar soap and fill any holes first. Apply a coat of stain-blocking primer, which covers the dark colour far better than paint alone. Cut in around the edges with a brush, then roll the walls in a W pattern without pressing hard. Two thin coats of the light colour usually give an even finish; let each coat dry fully before the next.",
      ],
      code: { fn: "energy_usage", field: "kwh", file: "meter_readings" },
    },
  },
  heldout: {
    garden: {
      en: [
        "Slugs are eating all my lettuce seedlings in the raised bed. What can I do without poison?",
        "Which perennial flowers will cope with a shady corner under a birch tree?",
        "How do I start a compost heap from kitchen scraps and garden waste?",
      ],
      no: [
        "Snegler spiser opp alle salatplantene i pallekarmen. Hva kan jeg gjøre uten gift?",
        "Hvilke stauder klarer seg i et skyggefullt hjørne under en bjørk?",
        "Hvordan starter jeg en kompost av kjøkkenavfall og hageavfall?",
      ],
      ru: [
        "Слизни съедают всю рассаду салата на грядке. Что делать без химии?",
        "Какие многолетние цветы выживут в тенистом углу под берёзой?",
        "Как заложить компостную кучу из кухонных отходов и садового мусора?",
      ],
      answers: [
        "Slugs feed at night, so check the bed after dark and collect them by hand for a week. Copper tape around the edge of a raised bed, beer traps sunk to the rim, and a mulch of coarse grit all reduce damage. Water in the morning instead of the evening so the soil surface is dry when slugs are active, and protect young lettuce under cloches until the plants are larger.",
        "Dry shade under a birch is one of the hardest spots in a garden because the roots take most of the water. Hostas, epimedium, hardy geraniums such as Geranium macrorrhizum, lungwort and ferns like the male fern all tolerate it once established. Add leaf mould when planting, water through the first summer and choose small plants, which settle in more easily.",
        "Start the heap on bare soil in a corner that gets some sun. Alternate layers of green material such as vegetable peelings and grass clippings with brown material such as dry leaves, cardboard and straw, roughly one part green to two parts brown. Keep it as damp as a wrung-out sponge and turn it every few weeks; it is ready when it smells earthy and the scraps are no longer recognisable.",
      ],
      code: { fn: "slugCount", field: "bedTemperature", file: "raised-beds" },
    },
    food: {
      en: [
        "How long should I boil eggs so the yolk is soft but the white is set?",
        "What is a good marinade for grilled chicken thighs that the kids will also like?",
        "My bread machine loaves collapse in the middle. What am I doing wrong?",
      ],
      no: [
        "Hvor lenge skal jeg koke egg for at plommen skal være myk mens hviten er stivnet?",
        "Hva er en god marinade til grillede kyllinglår som barna også liker?",
        "Brødene fra bakemaskinen faller sammen på midten. Hva gjør jeg feil?",
      ],
      ru: [
        "Сколько варить яйца, чтобы желток был жидким, а белок схватился?",
        "Какой маринад подойдёт для куриных бёдер на гриле, чтобы понравилось и детям?",
        "Хлеб из хлебопечки проваливается посередине. Что я делаю не так?",
      ],
      answers: [
        "Bring the water to a rolling boil first, then lower the eggs in gently with a spoon. For a jammy yolk with a fully set white, cook large eggs for six and a half minutes, then move them straight into iced water for two minutes so they stop cooking and peel easily. Eggs straight from the fridge need about thirty seconds more than eggs at room temperature.",
        "A mild yoghurt marinade works well for children. Mix plain yoghurt with lemon juice, a little honey, crushed garlic, smoked paprika and salt, and coat the chicken thighs for at least two hours or overnight. Grill them over medium heat for about six minutes per side until the juices run clear, and serve with flatbread, cucumber and a simple tomato salad.",
        "A loaf that rises well and then sinks usually has too much yeast or too much liquid. Measure flour by weight rather than by cup, reduce the yeast by a quarter teaspoon, and check the dough after five minutes of kneading: it should form a smooth ball that is slightly tacky but not sticky. Very warm kitchens also make the dough overproof, so use cooler water in summer.",
      ],
      code: { fn: "mealPlanCost", field: "ingredientPrice", file: "weekly-menu" },
    },
    fitness: {
      en: [
        "How can I improve my flexibility if I can't even touch my toes?",
        "Is it better to do cardio before or after weight training?",
        "I want to swim front crawl without getting out of breath after one length. Any tips?",
      ],
      no: [
        "Hvordan kan jeg bli mer bevegelig når jeg ikke engang når tærne?",
        "Er det best å ta kondisjon før eller etter styrketrening?",
        "Jeg vil svømme crawl uten å bli andpusten etter én lengde. Har du noen tips?",
      ],
      ru: [
        "Как улучшить гибкость, если я даже не достаю до пальцев ног?",
        "Что лучше делать сначала: кардио или силовую тренировку?",
        "Хочу плавать кролем и не задыхаться после одного бассейна. Есть советы?",
      ],
      answers: [
        "Flexibility improves with short, regular practice rather than long sessions. Stretch for ten minutes most days after a walk or workout, when muscles are warm. Focus on hamstrings, hips and calves: seated forward folds, a half-kneeling hip flexor stretch and a calf stretch against a wall, each held for thirty to sixty seconds while breathing slowly. Never bounce, and expect noticeable change after six to eight weeks.",
        "If strength is your main goal, lift first while you are fresh and do cardio afterwards or on separate days, because hard running before lifting reduces the weight you can move. If endurance matters more, reverse the order. A short five-minute warm-up on the bike or rower before lifting is fine either way and helps prepare the joints.",
        "Getting out of breath in front crawl is usually about exhaling, not fitness. Breathe out steadily through your nose and mouth while your face is in the water, so you only need to inhale when you turn your head. Practise breathing every three strokes, keep the kick small and relaxed, and swim slower than you think you need to. Rest at the wall and build up by adding one length at a time.",
      ],
      code: { fn: "liftVolume", field: "setReps", file: "gym-sessions" },
    },
    money: {
      en: [
        "What should I consider before taking out a mortgage for my first apartment?",
        "How can I stop impulse buying online?",
        "What's the difference between a pension savings account and a normal savings account?",
      ],
      no: [
        "Hva bør jeg tenke på før jeg tar opp boliglån til min første leilighet?",
        "Hvordan kan jeg slutte med impulskjøp på nett?",
        "Hva er forskjellen på en pensjonssparekonto og en vanlig sparekonto?",
      ],
      ru: [
        "Что нужно учесть, прежде чем брать ипотеку на первую квартиру?",
        "Как перестать делать импульсивные покупки в интернете?",
        "Чем пенсионный накопительный счёт отличается от обычного сберегательного счёта?",
      ],
      answers: [
        "Check how much you can borrow against your income and how much deposit you need, then calculate the monthly cost at a higher interest rate than today's to make sure you could still afford it. Add common costs, insurance, maintenance and property tax to the budget. Compare offers from several banks, ask about fixed versus variable rates, and keep a buffer of savings after paying the deposit.",
        "Remove saved card details from shopping sites and unsubscribe from marketing emails so buying takes more effort. Use a rule such as waiting forty-eight hours before any non-essential purchase over a set amount, and keep a wish list instead of a cart. Setting a monthly fun-money budget in a separate account also helps, because once it is gone you stop.",
        "A pension savings account is designed for retirement: contributions often get tax relief, but the money is locked until a minimum age and withdrawals are taxed or limited. A normal savings account has no tax advantage, but you can take the money out at any time. Many people use both, keeping an emergency buffer in ordinary savings and long-term money in the pension account.",
      ],
      code: { fn: "loanBalance", field: "interestRate", file: "mortgage-offers" },
    },
    travel: {
      en: [
        "Which documents do I need for a road trip through several European countries with my own car?",
        "How do I deal with jet lag after a long flight to Japan?",
        "Is it worth buying a rail pass for a month of travelling around Italy?",
      ],
      no: [
        "Hvilke dokumenter trenger jeg for en biltur gjennom flere europeiske land med egen bil?",
        "Hvordan takler jeg jetlag etter en lang flytur til Japan?",
        "Lønner det seg å kjøpe et togpass for en måned med reising rundt i Italia?",
      ],
      ru: [
        "Какие документы нужны для поездки на своей машине через несколько европейских стран?",
        "Как справиться со сменой часовых поясов после долгого перелёта в Японию?",
        "Стоит ли покупать железнодорожный проездной на месяц путешествий по Италии?",
      ],
      answers: [
        "Carry your driving licence, the car's registration document and proof of insurance valid in every country you will cross. Some countries require a vignette or toll sticker for motorways, a warning triangle, reflective vests and a first-aid kit in the car. Check whether you need an environmental sticker for city centres, and keep your passport and travel insurance details with you.",
        "Start shifting your sleep by an hour a day for a few days before you fly, and set your watch to Japan time when you board. On arrival, get outside in daylight in the morning, avoid long naps, and eat meals at local times. Drink water rather than alcohol on the flight, and if you must sleep in the afternoon keep it to twenty minutes.",
        "A rail pass pays off only if you take many long journeys on fast trains. Regional trains in Italy are cheap and need no reservation, while high-speed trains often require a seat reservation fee even with a pass. Price your planned route with point-to-point tickets booked a few weeks ahead; for most month-long trips they come out cheaper and more flexible.",
      ],
      code: { fn: "routeDuration", field: "trainMinutes", file: "italy-rail" },
    },
    home: {
      en: [
        "Our radiators are cold at the top. How do I bleed them?",
        "How can I make a small rented flat feel bigger without drilling into the walls?",
        "What's the right way to clean a front-loading washing machine that smells musty?",
      ],
      no: [
        "Radiatorene våre er kalde øverst. Hvordan lufter jeg dem?",
        "Hvordan kan jeg få en liten leid leilighet til å virke større uten å bore i veggene?",
        "Hva er riktig måte å rengjøre en frontmatet vaskemaskin som lukter muggent?",
      ],
      ru: [
        "Батареи холодные сверху. Как спустить из них воздух?",
        "Как визуально увеличить маленькую съёмную квартиру, не сверля стены?",
        "Как правильно почистить стиральную машину с фронтальной загрузкой, если она пахнет затхлостью?",
      ],
      answers: [
        "A radiator that is cold at the top has air trapped inside. Turn the heating off and let the radiators cool, then put a cloth under the bleed valve and open it a quarter turn with a radiator key. Air will hiss out; close the valve as soon as water appears. Check the boiler pressure afterwards and top it up to around one to one and a half bar if it has dropped.",
        "Use light colours on large surfaces such as curtains, rugs and bedding, and lean a large mirror against the wall opposite a window. Choose furniture on legs so you can see the floor underneath, keep surfaces clear, and use freestanding shelves and adhesive hooks for storage. Hang curtains higher and wider than the window on a tension rod to make the room look taller.",
        "Run an empty hot wash at sixty degrees or higher with a cup of white vinegar or a washing machine cleaner in the drum. Wipe the rubber door seal, especially inside the folds where mould grows, and clean the detergent drawer and the filter at the bottom front of the machine. Leave the door and drawer open after every wash so the inside can dry.",
      ],
      code: { fn: "humidityAlert", field: "bathroomHumidity", file: "sensor-log" },
    },
  },
};

/** Code answers and pasted logs, with the subject's identifiers filled in. */
const CODE = {
  dev: [
    'Here is a small Python script for that:\n\n```python\nimport csv\nfrom statistics import mean\n\ndef {fn}(path):\n    with open(path, newline="") as f:\n        rows = list(csv.DictReader(f))\n    values = [float(r["{field}"]) for r in rows if r["{field}"]]\n    return {"count": len(values), "mean": mean(values), "max": max(values)}\n\nif __name__ == "__main__":\n    print({fn}("{file}.csv"))\n```\n\nRun it with `python {fn}.py` from the folder that contains the CSV file.',
    'You can do it with pandas:\n\n```python\nimport pandas as pd\n\ndf = pd.read_csv("{file}.csv", parse_dates=["date"])\ndf = df.dropna(subset=["{field}"])\nweekly = df.set_index("date")["{field}"].resample("W").agg(["sum", "mean", "count"])\nweekly.to_csv("{file}_weekly.csv")\nprint(weekly.tail(8))\n```\n\nThe `resample("W")` call groups the rows by week before aggregating.',
  ],
  heldout: [
    'Here is a Node.js version:\n\n```js\nimport { readFile } from "node:fs/promises";\n\nexport async function {fn}(path) {\n  const rows = JSON.parse(await readFile(path, "utf8"));\n  const values = rows.map((r) => Number(r.{field})).filter(Number.isFinite);\n  const total = values.reduce((a, b) => a + b, 0);\n  return { count: values.length, average: total / values.length };\n}\n\nconsole.log(await {fn}("{file}.json"));\n```\n\nSave it as `{fn}.mjs` and run `node {fn}.mjs`.',
    "Store the data in SQLite and query it:\n\n```sql\nCREATE TABLE {table} (id INTEGER PRIMARY KEY, day TEXT NOT NULL, {field} REAL);\nSELECT strftime('%Y-%W', day) AS week, COUNT(*) AS n, AVG({field}) AS avg_value, MAX({field}) AS max_value\nFROM {table}\nGROUP BY week\nORDER BY week DESC\nLIMIT 8;\n```\n\nAn index on `day` keeps the query fast as the table grows.",
  ],
};
const LOGS = {
  dev: [
    'Traceback (most recent call last):\n  File "{fn}.py", line 14, in <module>\n    print({fn}("{file}.csv"))\n  File "{fn}.py", line 8, in {fn}\n    values = [float(r["{field}"]) for r in rows if r["{field}"]]\nValueError: could not convert string to float: \'n/a\'',
    "INFO 2026-03-02 07:15:01 loaded 214 rows from {file}.csv\nWARNING 2026-03-02 07:15:01 17 rows missing {field}, skipped\nINFO 2026-03-02 07:15:02 wrote {file}_weekly.csv (31 rows)\nERROR 2026-03-02 07:15:02 KeyError: 'date' while resampling",
  ],
  heldout: [
    "file:///srv/app/{fn}.mjs:5\n  const values = rows.map((r) => Number(r.{field})).filter(Number.isFinite);\n                      ^\nTypeError: rows.map is not a function\n    at {fn} (file:///srv/app/{fn}.mjs:5:23)\n    at async file:///srv/app/{fn}.mjs:10:13\n\nNode.js v22.11.0",
    "Error: SQLITE_ERROR: no such column: {field}\n    at Database.prepare (node_modules/better-sqlite3/lib/methods/wrappers.js:5:21)\n    at main (/srv/app/{fn}.js:12:18)\nsqlite> SELECT COUNT(*) FROM {table};\n0",
  ],
};
const FIX = {
  dev: "That error means some rows in {file}.csv hold text such as n/a instead of a number. Skip them before converting:\n\n```python\ndef to_float(value):\n    try:\n        return float(value)\n    except ValueError:\n        return None\n\nvalues = [v for v in (to_float(r[\"{field}\"]) for r in rows) if v is not None]\n```",
  heldout: "The file doesn't contain what the code expects. Check the shape first and fail with a clear message:\n\n```js\nif (!Array.isArray(rows)) throw new Error(`expected an array in {file}.json, got ${typeof rows}`);\nconst missing = rows.filter((r) => r.{field} === undefined).length;\nif (missing) console.warn(`${missing} rows without {field}`);\n```",
};

/** Subject-free padding for long answers. */
const BOILERPLATE = {
  dev: [
    "Before you start, a few general points apply to almost any plan like this. Set a clear goal, write it down and break it into small steps you can finish in a week. Track what you do in a simple notebook or app so you can see progress, and review it every Sunday. Expect setbacks: missing a day is normal, and what matters is returning to the plan the next day rather than giving up.",
    "Please note that this is general information, not professional advice for your specific situation. Circumstances differ, and the right choice depends on details I do not know. If anything is unclear, or if the stakes are high, consult a qualified professional who can look at your case in person. Always double-check numbers, follow local rules and regulations, and keep records of what you decide and why.",
    "To summarise the key takeaways in a structured way:\n\n1. Start small and build gradually.\n2. Be consistent rather than perfect.\n3. Measure, review and adjust every few weeks.\n4. Ask for help when you are stuck.\n5. Celebrate progress, however small.\n\nLet me know if you would like a printable checklist, a table version of this plan, or a shorter summary you can keep on your phone.",
  ],
  heldout: [
    "Here are some general principles that work in most situations. Prepare before you begin, gather what you need in one place and remove distractions. Work in short focused blocks, take breaks, and keep notes about what worked and what did not. Small improvements repeated over time add up to large results, so patience is more useful than intensity.",
    "Keep in mind that every situation is different and this answer cannot cover all of them. Treat it as a starting point rather than a rule. Where safety, health, money or legal questions are involved, it is wise to get advice from someone qualified who knows your circumstances, and to read the official guidance that applies where you live.",
    "Quick recap:\n\n- Plan first, act second.\n- Keep it simple and repeatable.\n- Review results and change one thing at a time.\n- Don't hesitate to ask follow-up questions.\n\nWould you like me to turn this into a step-by-step checklist, a weekly schedule, or a one-page summary?",
  ],
};
const FOLLOWUPS = {
  dev: ["continue", "yes please", "go on", "more details?", "ok and then?", "and the second one?"],
  heldout: ["next", "sure", "keep going", "why?", "what else?", "and after that?"],
};
const ASIDES = {
  dev: [
    ["By the way, thanks for helping me with this yesterday too!", "You're welcome, glad it was useful. Let's continue where we left off."],
    ["Sorry, my cat just walked across the keyboard.", "No problem at all! Where were we? Let's pick up from the last step."],
  ],
  heldout: [
    ["Haha, that's funny, I didn't expect that.", "Glad you liked it! Let's get back to your question."],
    ["Hold on a minute, someone is at the door.", "Of course, take your time. I'll be here when you're back."],
  ],
};

const fill = (t, c) => t.replaceAll("{fn}", c.fn).replaceAll("{field}", c.field).replaceAll("{file}", c.file).replaceAll("{table}", c.file.replaceAll("-", "_"));
const firstSentence = (s) => s.split(/(?<=\.)\s/)[0];
const u = (text) => ({ role: "user", text });
const a = (text) => ({ role: "assistant", text });

function conversations(set) {
  const out = [];
  SUBJECTS.forEach((subject, si) => {
    const p = POOL[set][subject];
    const id = (scenario, k) => `${set}-${scenario}-${subject}-${k}`;
    const add = (scenario, k, messages, lang = "en") => out.push({ id: id(scenario, k), set, subject, scenario, lang, title: null, messages });
    for (let k = 0; k < 2; k++) {
      const [q1, q2] = [p.en[k], p.en[(k + 1) % 3]];
      add("technical", k, [
        u(q1),
        a(`${firstSentence(p.answers[k])}\n\n${fill(CODE[set][k], p.code)}`),
        u(`I ran it and got this:\n\n${fill(LOGS[set][k], p.code)}`),
        a(fill(FIX[set], p.code)),
        u(q2),
        a(`${firstSentence(p.answers[(k + 1) % 3])}\n\n${fill(CODE[set][1 - k], p.code)}`),
      ]);
      add("verbose", k, [u(q1), a(`${p.answers[k]}\n\n${BOILERPLATE[set][0]}\n\n${BOILERPLATE[set][1]}`), u(q2), a(`${p.answers[(k + 1) % 3]}\n\n${BOILERPLATE[set][2]}`)]);
      const lang = k === 0 ? "no" : "ru";
      add("multilingual", k, [u(p[lang][0]), a(p.answers[0]), u(p[lang][1]), a(p.answers[1]), u(p[lang][2]), a(p.answers[2])], lang);
    }
    const f = FOLLOWUPS[set];
    add("followup", 0, [u(p.en[si % 3]), a(p.answers[0]), u(f[0]), a(p.answers[1]), u(f[(si + 1) % f.length]), a(p.answers[2]), u(f[(si + 3) % f.length]), a(`In short: ${firstSentence(p.answers[0])}`)]);
    const [x, y] = ASIDES[set];
    add("aside", 0, [u(p.en[0]), a(p.answers[0]), u(x[0]), a(x[1]), u(p.en[1]), a(p.answers[1]), u(y[0]), a(y[1]), u(p.en[2]), a(p.answers[2])]);
  });
  return out;
}

const out = process.argv[2];
if (!out) throw new Error("usage: scenarios.mjs <out.json>");
const all = [...conversations("dev"), ...conversations("heldout")];
fs.writeFileSync(out, JSON.stringify(all, null, 1));
console.log(`${all.length} conversations (${all.filter((c) => c.set === "dev").length} dev, ${all.filter((c) => c.set === "heldout").length} held-out) → ${out}`);
