// D3c benchmark scenarios: short synthetic conversations labelled with every subject that should
// be associated, from two DISJOINT text pools:
// - dev: method development, the choice of each method's parameter and the acceptance criteria;
// - heldout: fresh cases, written before any run and evaluated once, after everything was frozen.
// Everything here is hand-written synthetic text. Deterministic (no randomness).
//
// Each set has a bank of four turns (question and answer) for each of six subjects that exist in
// the v2 hierarchy (garden, food, fitness, money, travel, home). With S_i the i-th subject:
// - focused: S_i turns 0, 1, 2. Subjects {S_i}.
// - minor: S_i turns 0, 1, then S_(i+1) turn 3, then S_i turn 2. A meaningful minor subject.
// - sequential: S_i turns 0, 1, then S_(i+2) turns 2, 3. Two subjects one after the other, in a
//   conversation too short for D2 to split (one section).
// - incidental: as focused, with one sentence in a user message that mentions another subject in
//   passing. That subject must NOT be associated.
// - simultaneous: hand-written, both subjects throughout: a technical method applied to a
//   non-technical domain (code or tech) or two everyday subjects at once.
// - absent: subjects missing from the hierarchy (dev: astronomy, beekeeping; held-out: chess,
//   sailing), alone or with code. Missing subjects are coverage failures, scored apart.
// Within one scenario no turn is used twice, so its conversations share no text.
//
// Output: [{ id, set, scenario, subject, subjects, primary, minor, incidental, lang, title,
// messages: [{ role, text }] }]. `primary`: the subjects acceptable as the main one.
// Usage: node docs/spikes/d3c-associations/scenarios.mjs [out.json]   (default: fixtures/scenarios.json)
import fs from "node:fs";
import path from "node:path";

const SUBJECTS = ["garden", "food", "fitness", "money", "travel", "home"];
const SETS = ["dev", "heldout"];
const py = (body) => "```python\n" + body + "\n```";

const BANK = {
  dev: {
    garden: [
      ["Our raised bed gets slugs every night and they've eaten half the lettuce. What actually works against them without poisoning the hedgehogs?", "Go out after dark with a torch for a few evenings and collect them; it removes the bulk of the population quickly. Beer traps sunk level with the soil catch many more, and copper tape around the frame of a raised bed stops most from climbing in. Water in the morning instead of the evening so the surface is dry at night, and avoid pellets, which hedgehogs and birds can eat."],
      ["Which herbs can I grow on a north-facing windowsill, and how often should I water them?", "Parsley, chives, mint and lemon balm cope with the weaker light of a north-facing window, while basil, rosemary and thyme will stretch and struggle without a grow light. Use pots with drainage holes and a light, gritty compost. Water when the top two centimetres feel dry, which indoors usually means once or twice a week, and pinch the tips regularly so the plants stay bushy."],
      ["When is the right time to plant garlic, and do I need to buy special seed garlic?", "Plant garlic in autumn, a few weeks before the ground freezes, so the cloves can root before winter; they need the cold to split into a proper bulb. Buy certified seed garlic rather than supermarket bulbs, which may carry disease or be a variety suited to a warmer climate. Push single cloves pointed end up five centimetres deep and fifteen apart, and mulch with straw."],
      ["My compost heap smells bad and stays wet. What am I doing wrong?", "A wet, smelly heap has too much green material, such as grass clippings and kitchen scraps, and not enough air. Mix in brown material like shredded cardboard, dry leaves or straw, roughly two parts brown to one part green by volume. Turn the heap with a fork every week or two to let oxygen in, and cover it with a lid or tarpaulin so rain does not soak it."],
    ],
    food: [
      ["How do I make a good vegetable stock from scraps instead of buying cubes?", "Keep onion ends, carrot peel, celery leaves, leek tops and mushroom stalks in a bag in the freezer until it is full. Brown them lightly in a large pot with a little oil, cover with cold water, add a bay leaf and some peppercorns, and simmer gently for forty-five minutes. Strain, cool quickly and freeze in portions. Leave out cabbage and broccoli, which make the stock bitter."],
      ["My pancakes are always flat and chewy. How do I get them fluffy?", "Flat, chewy pancakes usually come from overmixing, which develops the gluten, or from old baking powder. Whisk the dry and wet ingredients separately, then fold them together until just combined; a few lumps are fine. Let the batter rest for ten minutes, cook on a medium heat rather than high, and flip only when bubbles have formed and popped across the surface."],
      ["What's a quick weeknight dinner I can make with salmon fillets and whatever vegetables I have?", "Roast everything on one tray. Toss chopped broccoli, peppers and red onion with oil and salt and give them fifteen minutes at 220 degrees. Push them aside, lay the salmon skin side down, brush it with soy sauce, honey and grated ginger, and roast for another ten to twelve minutes until it flakes. Serve with rice or noodles and a squeeze of lime."],
      ["How long can I keep cooked rice in the fridge, and is reheating it safe?", "Cool cooked rice quickly, ideally within an hour, by spreading it on a tray, then refrigerate it in a closed container and eat it within a day. Rice can carry spores that survive cooking and produce toxins if it sits warm for too long. When reheating, make sure it is steaming hot all the way through, and reheat it only once."],
    ],
    fitness: [
      ["I keep getting shin splints when I increase my running. How do I avoid them?", "Shin splints usually mean the load rose faster than your bones and muscles could adapt. Increase weekly distance by no more than about ten percent, run some sessions on softer surfaces, and check that your shoes are not worn out. Strengthen the calves with slow heel raises and the hips with side planks, and take a few easy days off running when the pain appears instead of pushing through."],
      ["How many sets and reps should I do to get stronger rather than just bigger?", "For strength, lift heavier loads for fewer repetitions: three to five sets of three to six reps on the main lifts such as squats, deadlifts, bench press and overhead press. Rest two to three minutes between sets so you can lift with good form. Add a little weight each week while technique stays clean, and keep lighter accessory work with more repetitions at the end of the session."],
      ["Is it OK to do yoga on the same day as a hard cycling workout?", "Yes. Gentle yoga after a hard ride can help you relax and keep your hips and back mobile, which cycling tends to tighten. Keep it to restorative and stretching poses rather than a demanding power class, and wait until you have eaten and rehydrated. If you prefer a vigorous yoga session, put it on an easy day instead so the two hard efforts do not compete."],
      ["I sit at a desk all day. What short exercises can I do to stop my back from aching?", "Stand up every thirty to forty minutes and walk for a couple of minutes. A few times a day do ten cat-cow stretches, ten glute bridges and a thirty-second hip flexor stretch on each side. Twice a week add planks, bird dogs and rows with a resistance band to strengthen the muscles that hold you upright, and set the screen at eye level so you are not hunched over."],
    ],
    money: [
      ["How do I start investing if I only have about 500 kroner a month to spare?", "Small monthly amounts are a fine start. Open a low-cost account that allows regular purchases, pick a broad global index fund with low annual fees, and set up an automatic monthly transfer so you never have to decide again. Ignore short-term ups and downs, keep investing through falls in the market, and raise the amount whenever your income grows. Have a small emergency buffer first."],
      ["We keep overspending on groceries. How can we get the food budget under control?", "Track what you spend for a month to see the real number, then set a weekly limit a little below it. Plan the week's meals before shopping, write a list and stick to it, and shop once rather than several times. Cook larger batches for leftovers, buy store brands, and check what is in the freezer first. Use a separate card or account for groceries so the remaining amount is always visible."],
      ["Should I pay off my credit card debt or keep saving into my pension?", "Credit card interest is usually far higher than anything a pension can be expected to earn, so clearing the card first normally comes out ahead. Keep contributing at least enough to get any employer match, because that is free money, but put every other spare krone toward the card. Once it is paid off, redirect the same monthly amount into savings so the habit continues."],
      ["What is a reasonable amount to keep in a savings buffer, and where should I keep it?", "Aim for three to six months of essential expenses, such as rent, food, transport and insurance; less if your job is very secure, more if your income varies. Keep it in a separate high-interest savings account that you can reach within a day or two but do not see every time you open your banking app. Do not invest the buffer in shares, since you may need it exactly when markets fall."],
    ],
    travel: [
      ["What should I see on a three-day trip to Edinburgh in late autumn?", "Spend the first day on the Royal Mile, the castle and the Old Town closes, and climb Calton Hill for the sunset. On the second day walk up Arthur's Seat early, then visit the National Museum of Scotland, which is free. Use the third day for Dean Village, the Water of Leith walkway and Stockbridge market. Pack a waterproof jacket, since autumn weather changes quickly."],
      ["Is it worth buying an Interrail pass for a month in Europe, or are single tickets cheaper?", "A pass pays off if you take many long or spontaneous journeys, especially in countries where tickets bought on the day are expensive. If you plan only a few trips and can book ahead, advance single tickets are often cheaper. Check reservation fees for high-speed and night trains, which come on top of the pass, and compare a sample route both ways before deciding."],
      ["How do I deal with jet lag after flying from Oslo to New York?", "Flying west is easier than flying east. On the plane, set your watch to New York time and sleep or stay awake accordingly. After landing, spend time outside in daylight, eat meals at local times and stay up until at least nine in the evening. Avoid long naps, keep caffeine to the morning, and expect to feel fully adjusted after two or three days."],
      ["What do I need to think about when renting a car abroad for the first time?", "Check whether you need an international driving permit, and bring the credit card in the driver's name, since many companies refuse debit cards for the deposit. Read what the insurance excess is and decide whether to reduce it. Photograph the car before driving away, note the fuel policy, and learn the local rules on tolls, speed cameras and parking before you set off."],
    ],
    home: [
      ["The bathroom silicone around our shower has gone black. Can I replace it myself?", "Yes. Cut out the old silicone with a sharp blade and scrape off the residue, then clean the joint with a mould remover and let it dry completely, ideally overnight. Put masking tape on both sides of the joint, apply a bathroom silicone with fungicide in one steady bead, smooth it with a wet finger and remove the tape straight away. Avoid using the shower for a day."],
      ["How do I hang heavy shelves on a plasterboard wall?", "Find the studs behind the plasterboard with a stud finder and screw the brackets straight into them whenever possible. Where a bracket must go between studs, use heavy-duty cavity fixings such as metal spring toggles, which spread the load behind the board. Check the weight rating of the fixings and the brackets, use a spirit level, and avoid ordinary plastic plugs, which pull out under load."],
      ["Our house is cold and draughty in winter. What are the cheapest fixes?", "Start with draught-proofing, which is cheap and effective. Fit self-adhesive foam strips around doors and windows, add a brush strip to the bottom of external doors, and seal gaps around skirting boards and pipes with sealant. Close unused chimney flues with a balloon or cap, hang thick curtains, and bleed the radiators so they heat properly. Loft insulation is the next step up."],
      ["What is the best way to organise a small hallway with lots of shoes and coats?", "Use the height of the wall. Fit a row of hooks at two heights, one for adults and one for children, and a shelf above them for hats and gloves in baskets. A narrow shoe cabinet with tilting drawers holds many pairs in little depth. Keep only the current season's coats and shoes in the hallway and store the rest elsewhere, and add a small tray for keys by the door."],
    ],
  },
  heldout: {
    garden: [
      ["My monstera has brown crispy edges on its leaves. What's wrong with it?", "Brown, crispy edges usually mean the air is too dry or the watering is irregular, with the soil drying out completely between drinks. Water thoroughly when the top third of the pot is dry, let the excess drain away, and group it with other plants or use a pebble tray to raise humidity. Keep it out of direct afternoon sun and away from radiators. Trim the damaged edges with clean scissors."],
      ["How do I start a vegetable garden on a lawn without digging it all up?", "Use the no-dig method. Mow the grass short, cover it with overlapping plain cardboard to block the light, and soak the cardboard. Spread ten to fifteen centimetres of compost on top and plant straight into it. The grass underneath dies and rots, worms mix the compost into the soil, and you avoid bringing weed seeds to the surface. Top up with compost each autumn."],
      ["When and how should I divide my overgrown hostas?", "Divide hostas in early spring, just as the shoots appear, or in late summer after flowering. Dig up the whole clump, then cut it into sections with a sharp spade or knife, making sure each piece has several shoots and a good share of roots. Replant at the same depth in soil improved with compost, water well and protect the new growth from slugs."],
      ["Which flowers can I plant to help bees and butterflies in a small garden?", "Choose plants with open, simple flowers and a long season: crocus and willow for early spring, then lavender, catmint, borage, thyme and marjoram in summer, and asters and sedum for late summer and autumn. Plant in clumps rather than single plants so insects find them easily, avoid double-flowered varieties, and leave a corner a little untidy with long grass and dead stems for shelter."],
    ],
    food: [
      ["How do I get crispy skin on roast chicken?", "Dry the skin well with kitchen paper and, if you have time, leave the chicken uncovered in the fridge overnight so the surface dries further. Rub it with a little oil and plenty of salt, start in a hot oven at 220 degrees for twenty minutes, then lower the heat to 180 until the juices run clear. Rest it for fifteen minutes before carving, uncovered so the skin stays crisp."],
      ["What can I make for packed lunches that doesn't need a microwave?", "Grain salads keep well and taste good cold: bulgur or couscous with chickpeas, cucumber, feta and lemon, or pasta with pesto, cherry tomatoes and mozzarella. Wraps with hummus, grated carrot and chicken, cold noodle salads with peanut dressing, and a frittata cut into slices also work. Pack dressing separately so nothing goes soggy, and keep it in an insulated bag with an ice pack."],
      ["Why does my homemade bread come out dense and heavy?", "Dense bread usually means the dough did not rise enough. The yeast may be old, the water too hot, or the kitchen too cold. Knead until the dough is smooth and stretchy, let it rise until it has doubled rather than for a fixed time, and shape it firmly. Too much flour also makes bread heavy, so keep the dough slightly sticky rather than adding flour while kneading."],
      ["How should I store fresh herbs so they don't wilt in two days?", "Treat soft herbs such as parsley, coriander and dill like flowers: trim the stems, stand them in a glass of water in the fridge and cover them loosely with a bag. Basil prefers the same but at room temperature. Wrap hardy herbs like rosemary and thyme in a slightly damp paper towel in a container. Chopped leftovers can be frozen in oil in an ice-cube tray."],
    ],
    fitness: [
      ["I want to be able to do my first pull-up. Where do I start?", "Build up with exercises that train the same pattern. Do dead hangs from the bar to strengthen your grip, scapular pulls to learn to engage your back, and inverted rows under a sturdy table or bar. Add negatives: jump to the top position and lower yourself as slowly as you can. Train three times a week, and use a resistance band for assisted pull-ups as you get closer."],
      ["How should I warm up before a football match?", "Spend ten to fifteen minutes warming up. Start with light jogging, then dynamic movements such as leg swings, high knees, heel kicks, lunges with a twist and side shuffles. Finish with a few short accelerations and changes of direction, and some passes with the ball. Avoid long static stretches right before the match; save them for the cool-down."],
      ["Is swimming a good way to get fit if I have bad knees?", "Swimming is one of the gentlest ways to train, because the water carries your weight and takes the load off your joints. Front crawl and backstroke are usually comfortable for sore knees, while breaststroke kicks can aggravate them, so try a pull buoy or a flutter kick instead. Start with short intervals and rest at the wall, and build up to thirty minutes of continuous swimming."],
      ["How much rest do I need between hard training days?", "Most people need forty-eight hours before training the same muscles hard again. Alternate hard and easy days, take at least one full rest day a week, and plan an easier week every four to six weeks. Signs that you need more rest include a raised resting heart rate, poor sleep, heavy legs and workouts that suddenly feel harder than they should."],
    ],
    money: [
      ["How do we set up a shared account as a couple without arguing about money?", "Agree on which costs are shared, such as rent, food, insurance and holidays, and pay those from a joint account. Each of you transfers a fixed amount every month, either equal or in proportion to income. Keep personal accounts for your own spending, which the other does not need to justify. Sit down for a short money talk once a month to check the balance and adjust."],
      ["What happens to my taxes if I start freelancing on the side?", "Income from freelance work is taxable alongside your salary, and you may need to register as a sole trader and pay tax in advance during the year rather than all at once afterwards. You can deduct costs that are necessary for the work, such as equipment and software. Keep every receipt, separate business and private payments in their own account, and set aside about a third of what you earn."],
      ["Is it smarter to rent or to buy a flat in the city right now?", "Compare the full monthly cost of owning, including interest, fees, maintenance and insurance, with the rent for a similar flat, and remember that part of a mortgage payment builds equity. Buying makes more sense the longer you plan to stay, typically five years or more, because buying and selling have costs. Check how much your payments would rise if interest rates went up by a few percentage points."],
      ["How can I teach my teenager to handle money?", "Give a regular allowance that covers some real costs, such as clothes or a phone bill, and let them manage it, including making mistakes with small sums. Open a bank account with a card in their name, show them how to check transactions, and encourage them to save a fixed part of every payment toward a goal. Talk openly about your own household budget and choices."],
    ],
    travel: [
      ["What's the best way to see the Lofoten islands in a week without a car?", "Base yourself in two places, for example Svolvær and Reine, and use the local buses, which run along the main road but less often at weekends. Ferries connect Bodø with Moskenes, and there are boat trips to the fjords. Plan hikes such as Reinebringen or Ryten near your base, carry the bus timetable offline, and book accommodation early in summer."],
      ["How do I find cheap flights without spending hours searching?", "Use a flight search engine with a flexible-date view or a price calendar and set price alerts for your route. Be flexible on days of the week and nearby airports, and compare the total price with baggage, because budget airlines charge for almost everything. Book roughly one to three months ahead for short-haul flights, and check the airline's own site before paying."],
      ["What do I need to pack for a week of hiking between mountain huts?", "Pack light: a rucksack of thirty to forty litres, broken-in boots, layers of wool or synthetic clothing, a waterproof jacket and trousers, a warm hat and gloves even in summer, and a sleeping-bag liner, which most huts require. Bring a map and compass as well as a phone, a small first-aid kit, sun protection, snacks and a water bottle. Book the huts ahead in high season."],
      ["How early should I arrive at the airport for an international flight?", "Aim for two to three hours before an international departure, more at large airports in busy seasons or if you are checking a bag. Check in online the day before, and look up the airport's security waiting times. Allow extra time if you need a visa or document check at the desk, and remember that boarding usually closes about twenty minutes before departure."],
    ],
    home: [
      ["There's a crack in the plaster above our door frame. Should I worry, and how do I fix it?", "Fine cracks above doors are common and usually come from the house settling or from the door being slammed. If the crack is wider than a few millimetres, keeps growing or the door starts to stick, ask a builder to check for movement. Otherwise widen it slightly with a scraper, brush out the dust, fill it with flexible filler, sand it smooth and repaint."],
      ["How do I unblock a slow bathroom sink without chemicals?", "Remove the plug or stopper and pull out the hair and gunk with a plastic drain snake or a bent wire. Then pour in hot, not boiling, water. If it is still slow, put a bucket under the sink, unscrew the trap below it and clean it out. Mixing baking soda and vinegar can loosen grease, but it will not clear a hair clog on its own."],
      ["What should we check before buying an older house?", "Get a building survey and read it carefully. Look at the roof, gutters and chimney, signs of damp in the basement and around windows, the age of the wiring, plumbing and heating system, and the state of the drains. Ask how old the windows are and whether there has been any water damage. Budget for repairs that the survey flags before agreeing on a price."],
      ["How can I make a rented flat feel more like home without losing the deposit?", "Focus on things you can take with you: rugs, lamps, plants, curtains, cushions and throws. Lean large mirrors and pictures against the wall or use removable adhesive hooks instead of nails. Swap ugly lampshades or cupboard handles and keep the originals to put back. Ask the landlord before painting; many agree if you choose a neutral colour."],
    ],
  },
};

/** Per set, in SUBJECTS order: the subject mentioned in passing, and the sentence added to turn 1's question. */
const INCIDENTAL = {
  dev: [
    ["travel", "I'm asking from the airport, actually, on my way to a conference in Berlin."],
    ["fitness", "My running club is coming over for brunch after our Sunday long run."],
    ["money", "I've just paid off my car loan, so I can finally afford a gym membership."],
    ["home", "We've just repainted the kitchen, which is why I'm finally sitting down with the numbers."],
    ["garden", "My balcony tomatoes will have to survive without me for that month."],
    ["food", "They're for my cookbooks, which have taken over the kitchen table."],
  ],
  heldout: [
    ["family", "Our dog will probably try to dig it up anyway, but I'd like to try."],
    ["career", "I've just started a new job at an office without a kitchen."],
    ["learning", "We play on the pitch behind the school where I take my evening Spanish course."],
    ["creative", "Mostly it would be wedding photography at weekends."],
    ["food", "I'd rather spend the money on good restaurants once I'm there."],
    ["fitness", "My legs are still sore from Sunday's half marathon, so I'd rather not crawl under the sink for long."],
  ],
};

/** Hand-written conversations with two subjects at once, and with subjects missing from the hierarchy. */
const SIMULTANEOUS = {
  dev: [
    {
      subjects: ["fitness", "code"],
      turns: [
        ["I export my runs from my watch as a CSV with date, distance_km and duration_min. Can you write a Python script that gives me weekly mileage and average pace?", `Here is a short pandas script. It reads the export, groups runs by week and computes total distance and pace in minutes per kilometre:\n\n${py('import pandas as pd\n\nruns = pd.read_csv("runs.csv", parse_dates=["date"])\nweekly = runs.resample("W", on="date").sum(numeric_only=True)\nweekly["pace"] = weekly["duration_min"] / weekly["distance_km"]\nprint(weekly[["distance_km", "pace"]].round(2))')}\n\nWeeks without runs show zero distance, so the pace for them is empty.`],
        ["Nice. My training plan says I shouldn't increase weekly distance by more than ten percent. Can the script flag weeks where I did?", `Add a column that compares each week with the one before and marks the jumps:\n\n${py('weekly["change"] = weekly["distance_km"].pct_change()\nweekly["too_fast"] = weekly["change"] > 0.10\nprint(weekly[weekly["too_fast"]])')}\n\nA flagged week is a reason to keep the next one easy, especially before a race, since sudden jumps in mileage are a common cause of running injuries such as shin splints.`],
        ["Could it also tell me how many of my runs were easy versus hard, if easy means slower than 6:00 per km?", `Yes, classify each run by its pace and count them per week:\n\n${py('runs["pace"] = runs["duration_min"] / runs["distance_km"]\nruns["easy"] = runs["pace"] > 6.0\nprint(runs.resample("W", on="date")["easy"].agg(["sum", "count"]))')}\n\nMost runners do about eighty percent of their running at an easy pace, so if most of your runs come out as hard, slow the easy days down and keep the intensity for one or two sessions a week.`],
      ],
    },
    {
      subjects: ["money", "code"],
      turns: [
        ["My bank lets me download transactions as CSV (date, description, amount). How can I sort them into budget categories with Python?", `Map keywords in the description to categories and sum the amounts per category:\n\n${py('import csv\nfrom collections import defaultdict\n\nRULES = {"rema": "groceries", "kiwi": "groceries", "ruter": "transport", "netflix": "subscriptions"}\ntotals = defaultdict(float)\nwith open("transactions.csv") as f:\n    rows = list(csv.DictReader(f))\nfor row in rows:\n    desc = row["description"].lower()\n    cat = next((c for k, c in RULES.items() if k in desc), "other")\n    totals[cat] += float(row["amount"])\nprint(dict(totals))')}`],
        ["Can it compare each category with my monthly budget and show how much is left?", `Keep the budget in a dictionary and print the difference:\n\n${py('BUDGET = {"groceries": 6000, "transport": 900, "subscriptions": 300, "other": 3000}\nfor cat, limit in BUDGET.items():\n    spent = -totals.get(cat, 0.0)\n    print(f"{cat:15} spent {spent:8.0f}  left {limit - spent:8.0f}")')}\n\nSpending is negative in most bank exports, so the script flips the sign. Review the categories after a month; if groceries keep running over, the limit is probably unrealistic rather than the spending careless.`],
        ["Last question: how do I see which subscriptions I'm paying for every month without noticing?", `Look for descriptions that appear in several months with the same amount:\n\n${py('from collections import Counter\n\nseen = Counter((row["description"], row["amount"]) for row in rows)\nfor (desc, amount), n in seen.items():\n    if n >= 3:\n        print(desc, amount, n)')}\n\nEvery recurring charge you cancel is money you can move into savings or the emergency buffer each month, so it is worth checking this list every few months.`],
      ],
    },
    {
      subjects: ["garden", "tech"],
      turns: [
        ["I want my greenhouse tomatoes watered automatically. I have a Zigbee soil moisture sensor and a smart plug for the pump. How do I connect them?", "Pair both devices with your smart home hub, then create an automation: when soil moisture drops below about thirty percent, switch the plug on for two minutes and then off. Put the sensor in the middle of a typical pot, at root depth, away from the drip line itself. Tomatoes prefer deep, infrequent watering, so a short run once or twice a day is usually enough."],
        ["The sensor sometimes drops off the network because the greenhouse is far from the house. What can I do?", "Zigbee is a mesh network, so add a mains-powered Zigbee device, such as another smart plug, halfway between the house and the greenhouse to act as a repeater. Keep the hub away from the router and metal objects, and use a Zigbee channel that does not overlap your Wi-Fi. Check the battery too; cold nights in a greenhouse drain sensor batteries faster."],
        ["Can I make it skip watering when it has rained or when the greenhouse is cold?", "Yes. Add conditions to the automation: only water if the greenhouse temperature sensor reads above ten degrees and if the weather integration reports no rain in the last six hours. Tomatoes take up little water when it is cold, and wet compost in cool weather encourages root rot and blight. Log each watering in the hub so you can compare it with how the plants look."],
      ],
    },
    {
      subjects: ["food", "fitness"],
      turns: [
        ["I'm training for my first marathon and running about 50 km a week. What should my everyday meals look like?", "Build each meal around a carbohydrate source such as oats, rice, potatoes or pasta, add a palm-sized portion of protein, and fill the rest of the plate with vegetables. On long-run days, eat more carbohydrate the evening before and a light breakfast two to three hours before you start. Within an hour of a hard session, have something with both carbohydrate and protein, like yoghurt with fruit and granola."],
        ["What should I eat during the long runs themselves, the ones over two hours?", "Aim for thirty to sixty grams of carbohydrate per hour after the first forty-five minutes: energy gels, a banana, dates or a sports drink. Practise this on every long run so your stomach gets used to eating while running, and never try new foods on race day. Drink to thirst, and add salt tablets or an electrolyte drink in warm weather."],
        ["Can you give me an example of the meals for the three days before the race?", "Keep training light and raise carbohydrate to most of each meal. For example: porridge with honey and banana for breakfast, a large pasta salad or rice bowl for lunch, bread and jam as snacks, and pasta with a simple tomato sauce and chicken for dinner. Cut back on fibre and fat the day before so your stomach stays settled, and drink a little more water than usual."],
      ],
    },
    {
      subjects: ["money", "travel"],
      turns: [
        ["We want to spend three weeks in Japan next spring. How much should we budget for two people?", "Outside the flights, a comfortable mid-range trip costs roughly 2,500 to 3,500 kroner per day for two: business hotels or guesthouses, local restaurants, entry fees and local transport. Long-distance trains add a good deal on top. Cherry blossom season raises hotel prices, so book early. Set aside a buffer of about ten percent for things you will not plan for, such as souvenirs and taxis."],
        ["Is the Japan Rail Pass still worth it after the price increase, or should we pay per trip?", "After the price rise, the pass only pays off if you make several long journeys within its validity, such as Tokyo to Kyoto, then on to Hiroshima and back. Add up the single fares for your planned route and compare. Regional passes and IC cards are often cheaper for trips that stay in one area. Booking flights into one city and out of another can also save a long train ride."],
        ["How should we save up for it? We have about ten months.", "Divide the total cost by ten and set up an automatic transfer of that amount to a separate travel savings account the day after payday. Pay for flights and the first hotels as soon as you have enough, since prices tend to rise. Use a card without foreign transaction fees in Japan, and carry some cash, because smaller restaurants and temples often accept only yen."],
      ],
    },
    {
      subjects: ["home", "money"],
      turns: [
        ["We want to renovate our kitchen and have been quoted 250,000 kroner. How do we decide what to spend on?", "Split the quote into its parts: cabinets, worktops, appliances, plumbing and electrical work, and labour. Spend on what you use every day and what is costly to change later, such as good drawers, a durable worktop and well-placed sockets. Save on things that are easy to upgrade later, like handles, lighting fittings and some appliances. Keep the existing layout if you can, since moving water and drains is expensive."],
        ["Should we pay with our savings or take out a renovation loan?", "Using savings avoids interest, but do not empty your emergency buffer, because renovations often run over budget. If your bank lets you add the cost to the mortgage, the interest rate is usually much lower than a consumer loan. Compare the effective rate, any fees and how long you would take to repay. A well-done kitchen can also raise the value of the home, though rarely by the full cost."],
        ["How much extra should we set aside for surprises once the old kitchen is torn out?", "Plan for ten to fifteen percent on top of the quote, and more in an older house. Removing old units often reveals water damage, uneven walls, outdated wiring or pipes that need replacing, and these must be fixed before the new kitchen goes in. Agree with the contractor in writing how extra work is priced, and get each change confirmed before it is done."],
      ],
    },
  ],
  heldout: [
    {
      subjects: ["food", "code"],
      turns: [
        ["I keep my recipes in a JSON file with ingredients in grams for four servings. Can you write a Python function that scales a recipe to any number of servings?", `Divide by the original servings and multiply by the new number:\n\n${py('import json\n\ndef scale(recipe: dict, servings: int) -> dict:\n    factor = servings / recipe["servings"]\n    return {name: round(grams * factor) for name, grams in recipe["ingredients"].items()}\n\nrecipes = json.load(open("recipes.json"))\nprint(scale(recipes["lentil soup"], 6))')}\n\nSpices and salt do not always scale in a straight line, so add them gradually and taste when you cook a much larger batch.`],
        ["Now I want a shopping list for the whole week from the five dinners I've planned.", `Add up each ingredient across the planned recipes:\n\n${py('from collections import Counter\n\nplan = {"lentil soup": 4, "chickpea curry": 4, "pasta bake": 6, "fish tacos": 2, "risotto": 4}\nshopping = Counter()\nfor name, servings in plan.items():\n    shopping.update(scale(recipes[name], servings))\nfor item, grams in sorted(shopping.items()):\n    print(f"{item:20} {grams:6} g")')}\n\nCheck the cupboard before you go, since staples like rice, onions and tinned tomatoes often turn up in most of the week's dinners.`],
        ["Can it skip things I already have, listed in a pantry file?", `Subtract what the pantry holds and keep only what is still missing:\n\n${py('pantry = json.load(open("pantry.json"))\nmissing = {item: grams - pantry.get(item, 0) for item, grams in shopping.items() if grams > pantry.get(item, 0)}\nprint(missing)')}\n\nKeep the pantry file up to date after each shop and use the oldest packets first, so dried beans, flour and spices do not go stale at the back of the cupboard.`],
      ],
    },
    {
      subjects: ["travel", "code"],
      turns: [
        ["I'm planning a train trip from Oslo to Rome and have the options in a CSV (leg, departure, arrival, price_eur). How can I find the cheapest combination with Python?", `Group the options by leg and keep the cheapest for each:\n\n${py('import pandas as pd\n\noptions = pd.read_csv("routes.csv", parse_dates=["departure", "arrival"])\ncheapest = options.loc[options.groupby("leg")["price_eur"].idxmin()]\nprint(cheapest[["leg", "departure", "arrival", "price_eur"]])\nprint("total", cheapest["price_eur"].sum())')}\n\nThe cheapest train for one leg may arrive after the next one leaves, so the connections need checking too.`],
        ["Right, how do I make sure each connection leaves at least an hour after I arrive?", `Walk through the legs in order and only pick departures that leave enough time to change:\n\n${py('from datetime import timedelta\n\nplan, ready = [], None\nfor leg, group in options.sort_values("departure").groupby("leg", sort=False):\n    ok = group if ready is None else group[group["departure"] >= ready]\n    pick = ok.loc[ok["price_eur"].idxmin()]\n    plan.append(pick)\n    ready = pick["arrival"] + timedelta(hours=1)')}\n\nAt big stations such as Munich or Milan, allow more than an hour, since platforms can be far apart and delays on long international trains are common.`],
        ["Could it also add the hotel nights in the cities where I stop overnight?", `Count a night wherever the next leg leaves on a later date, and add a nightly rate per city:\n\n${py('HOTEL = {"Hamburg": 95, "Munich": 120, "Milan": 110}\nnights = sum(HOTEL.get(a["to"], 100) for a, b in zip(plan, plan[1:]) if b["departure"].date() > a["arrival"].date())\nprint("trip total", sum(p["price_eur"] for p in plan) + nights)')}\n\nBooking the night trains and hotels early usually matters more for the total than finding the perfect connection, because prices rise as the travel date gets closer.`],
      ],
    },
    {
      subjects: ["home", "tech"],
      turns: [
        ["Our old house is expensive to heat. Would a smart thermostat actually save money, and which features matter?", "A smart thermostat saves money mainly by heating only when someone is home and by lowering the temperature at night. Look for a weekly schedule, geofencing that notices when everyone has left, and support for your type of boiler or heat pump. Room-by-room control with smart radiator valves helps most in older houses where some rooms are rarely used. The savings are largest if the house is draughty."],
        ["I installed it, but the app says the house takes three hours to warm up in the morning. Is that normal?", "In a poorly insulated house, a slow warm-up is common. Most smart thermostats learn this and start heating earlier so the temperature is right at the time you set. Check that the thermostat is not mounted on a cold outside wall or near a draughty door, which makes it read low. Sealing gaps around windows and doors will shorten the warm-up more than any setting."],
        ["Can I see which rooms use the most energy?", "Add smart radiator valves with temperature sensors to each room, or plug-in energy monitors for electric heaters, and use the app's history to compare rooms. A room that heats slowly and cools quickly is losing heat through walls, windows or the floor. Start insulating or draught-proofing there, then compare the data from the same week next winter to see the difference."],
      ],
    },
    {
      subjects: ["garden", "food"],
      turns: [
        ["My vegetable patch has given me far more courgettes and tomatoes than we can eat. What can I cook with them?", "Courgettes are good grated into fritters with feta and herbs, sliced thinly into a raw salad with lemon, or slow-cooked into a soft pasta sauce with garlic. Roast tomatoes with olive oil and thyme until they collapse and use them for soup or bruschetta. Pick courgettes small, at about twenty centimetres, because large ones become watery and the plant stops producing new fruit."],
        ["How can I preserve the tomatoes for winter?", "Make a plain passata: cook the tomatoes until soft, pass them through a food mill, simmer until slightly thickened and freeze in portions. For jars, add lemon juice or citric acid to each one, since tomatoes are not acidic enough on their own, and process them in a water bath. Oven-dried tomatoes in oil keep for a few weeks in the fridge. Pick the last green tomatoes before the first frost."],
        ["And what do I do with the green ones that won't ripen?", "Green tomatoes make a good chutney with onions, apples, vinegar, sugar and spices, cooked slowly for about two hours. They can also be sliced, dipped in egg and cornmeal and fried. To ripen some indoors, wrap them in newspaper and keep them in a box with a ripe banana. Next year, pinch out the growing tips in late summer so the plants put their energy into the fruit."],
      ],
    },
    {
      subjects: ["fitness", "travel"],
      turns: [
        ["We're planning a week-long cycling tour along the Danube next summer, about 70 km a day. How should I train for it?", "Ride three times a week from now on: one long ride that grows each week until it reaches sixty to eighty kilometres, one shorter ride with some hills or faster efforts, and an easy commute or spin. In the last two months, do a few back-to-back weekends with long rides on both days, carrying the luggage you will take, so your body gets used to riding every day."],
        ["How do we get our bikes to the start in Passau, and back home at the end?", "Many long-distance trains in Germany and Austria take bikes, but you need a bike reservation, and they sell out in summer, so book as early as possible. Another option is a bike-hire company on the route that delivers bikes to the start and collects them at the end. Some tour operators also move your luggage between hotels each day, which makes the daily stages much easier."],
        ["What should a typical day look like so we don't get exhausted by the third day?", "Start early, ride in two or three blocks with breaks for coffee and lunch, and keep a pace where you can still talk. Eat and drink something every hour, even when you are not hungry. Book accommodation that is within reach even on a tired day, plan one shorter stage in the middle of the week for sightseeing, and stretch your back and legs every evening."],
      ],
    },
    {
      subjects: ["career", "money"],
      turns: [
        ["I've been offered a new job and they asked for my salary expectations. How do I pick a number?", "Research what similar roles pay in your city and industry, using salary surveys, union statistics and job ads that list pay. Name a specific number slightly above what you hope to get, so there is room to negotiate down. Base it on the value you bring and the responsibilities of the role rather than your current salary. Consider the whole package, including pension, holidays and flexible working."],
        ["They offered 8 percent above my current salary. Should I try to negotiate, and how?", "It is usually worth asking once, politely and with reasons. Thank them, say that you are keen on the role, and explain why a somewhat higher figure fits the responsibilities and the market. If the salary cannot move, ask about other things: a signing bonus, extra holiday days, a training budget or an earlier salary review. Get the final offer in writing before you resign from your current job."],
        ["If I accept, how should I use the raise in our household budget?", "Decide before the first payment, so the extra money does not disappear into everyday spending. A simple rule is to put at least half of the raise into savings and investments, for example by increasing an automatic transfer to an index fund or paying down debt with a high interest rate, and use the rest to improve daily life. Update the budget with the new take-home pay after tax."],
      ],
    },
  ],
};

const ABSENT = {
  dev: [
    {
      subjects: ["astronomy"],
      turns: [
        ["I want to buy my first telescope to look at planets and the Moon. What should I look for?", "For the Moon and planets, aperture and a steady mount matter more than magnification. A 130 to 150 millimetre reflector or a 90 to 102 millimetre refractor on a solid alt-azimuth mount is a good first instrument. Avoid cheap telescopes advertised by their maximum magnification. Add a 2x Barlow lens and a moon filter, and let the telescope cool outdoors for half an hour before observing."],
        ["When is the best time this year to see Saturn's rings?", "Saturn is best around opposition, when it is opposite the Sun in the sky, rises at sunset and is visible all night at its brightest. Look on nights with steady air, when the stars twinkle little, and wait until the planet is high above the horizon. At about 50 to 100 times magnification the rings and the largest moon, Titan, are visible even in a small telescope."],
        ["How do I find faint galaxies if I live near a city?", "Light pollution washes out galaxies far more than stars or planets. Drive to a darker site if you can, ideally on a moonless night, and give your eyes twenty minutes to adapt, using only a red torch. Learn to star-hop from bright stars using a chart or an app, and use averted vision, looking slightly to the side of the target, to see faint detail."],
      ],
    },
    {
      subjects: ["beekeeping"],
      turns: [
        ["I'm thinking about starting beekeeping with one hive in the garden. What do I need in the first year?", "Start with a hive, frames with foundation, a smoker, a hive tool, a bee suit with veil and gloves, and a feeder. Buy a nucleus colony from a local beekeeper in late spring rather than a package, since it comes with a laying queen and brood. Join a local beekeeping association; most offer courses and mentors, and inspecting a hive with an experienced keeper teaches more than any book."],
        ["How often should I open the hive and what am I looking for?", "During spring and summer, inspect every seven to ten days on a warm, calm day. Look for eggs, which show the queen is laying, a healthy pattern of capped brood, stores of honey and pollen, and queen cells, which warn of swarming. Work slowly, use a little smoke at the entrance, and close the hive within fifteen minutes so the brood does not chill."],
        ["How do I treat for varroa mites without harming the honey?", "Monitor mite levels with a sugar roll or a sticky board under the mesh floor. Treat after the honey harvest in late summer, and again in winter when the colony has no brood, using an approved treatment such as oxalic acid. Never treat while supers for harvest are on the hive. Rotating treatments and breaking the brood cycle help keep mites from building resistance."],
      ],
    },
    {
      subjects: ["astronomy", "code"],
      turns: [
        ["I log my observing sessions. Can you write a Python function that tells me the Moon's phase for a given date, so I can plan dark nights?", `A simple approximation counts days since a known new moon and divides by the synodic month of about 29.53 days:\n\n${py("import math\nfrom datetime import date\n\nKNOWN_NEW_MOON = date(2000, 1, 6)\nSYNODIC = 29.530588\n\ndef moon_age(d: date) -> float:\n    return (d - KNOWN_NEW_MOON).days % SYNODIC\n\ndef illumination(d: date) -> float:\n    return (1 - math.cos(2 * math.pi * moon_age(d) / SYNODIC)) / 2")}\n\nNights with illumination below about 0.2 are best for faint galaxies and nebulae.`],
        ["Could it list the darkest weekends in the next three months?", `Loop over the days and keep Saturdays where the Moon is nearly new:\n\n${py("from datetime import timedelta\n\nstart = date.today()\nfor i in range(90):\n    d = start + timedelta(days=i)\n    if d.weekday() == 5 and illumination(d) < 0.15:\n        print(d, round(illumination(d), 2))")}\n\nThe approximation can be a day off, so check a precise ephemeris before planning a trip to a dark-sky site, and remember that the Moon matters only while it is above the horizon.`],
        ["How do I store each session with the target, the telescope and the seeing conditions?", `A small SQLite table is enough:\n\n${py('import sqlite3\n\ndb = sqlite3.connect("observing.db")\ndb.execute("CREATE TABLE IF NOT EXISTS session (night TEXT, target TEXT, scope TEXT, seeing INTEGER, notes TEXT)")\ndb.execute("INSERT INTO session VALUES (?, ?, ?, ?, ?)", ("2026-03-14", "M81", "150mm reflector", 3, "faint core, arms not visible"))\ndb.commit()')}\n\nRate seeing on a one-to-five scale every time, so you can later find out which nights and targets worked best with your telescope.`],
      ],
    },
    {
      subjects: ["beekeeping", "code"],
      turns: [
        ["I've put a scale under my beehive that writes the weight every hour to a CSV (time, weight_kg). How do I plot the daily change in Python?", `Resample to one reading per day and take the difference:\n\n${py('import pandas as pd\nimport matplotlib.pyplot as plt\n\nhive = pd.read_csv("hive_scale.csv", parse_dates=["time"]).set_index("time")\ndaily = hive["weight_kg"].resample("D").last().diff()\ndaily.plot(kind="bar")\nplt.ylabel("kg per day")\nplt.show()')}\n\nUse the reading at night, when the foragers are home, so flying bees do not distort the weight.`],
        ["Can it warn me when the hive loses a lot of weight in one day? That might be a swarm.", `A swarm takes thousands of bees and their honey with it, so a sudden drop of one to two kilograms in the middle of the day is a typical sign:\n\n${py('hourly = hive["weight_kg"].diff()\nswarms = hourly[hourly < -1.0]\nfor t, drop in swarms.items():\n    print(f"possible swarm at {t}: {drop:.1f} kg")')}\n\nIf it fires in late spring, check the hive for queen cells and look for the swarm clustered on a nearby branch.`],
        ["And in autumn, how do I know from the data if they have enough stores for winter?", `Compare the autumn weight with the weight of the empty hive, frames and bees:\n\n${py('EMPTY_HIVE_KG = 22.0\nstores = hive["weight_kg"].resample("D").last() - EMPTY_HIVE_KG\nprint(stores.tail(7))')}\n\nA colony in a cold climate usually needs fifteen to twenty kilograms of stores to get through winter. If the estimate is lower, feed thick sugar syrup in early autumn while the bees can still process and cap it.`],
      ],
    },
  ],
  heldout: [
    {
      subjects: ["chess"],
      turns: [
        ["I've been playing chess online for a few months and keep losing in the opening. Which openings should a beginner learn?", "Rather than memorising long lines, learn the principles: control the centre with pawns, develop knights and bishops quickly, castle early and do not move the same piece twice without a reason. With white, the Italian Game or the London System are simple and solid. With black, answer 1.e4 with 1...e5 and 1.d4 with 1...d5, and learn the main ideas rather than every variation."],
        ["How do I stop blundering pieces in the middlegame?", "Before every move, check what your opponent's last move threatens and which of your pieces are undefended. Look at all checks, captures and threats for both sides. Slow down in critical positions, even in online blitz, and do tactics puzzles every day to train pattern recognition. Afterwards, review your games with an engine and note which kind of blunder keeps recurring."],
        ["What endgames should I study first?", "Start with the basic checkmates: king and queen against king, then king and rook against king. Next, learn king and pawn endgames, especially opposition and the rule of the square, because many games come down to them. Then study simple rook endgames such as the Lucena and Philidor positions. A strong endgame lets you trade pieces with confidence when you are ahead."],
      ],
    },
    {
      subjects: ["sailing"],
      turns: [
        ["When should I reef the mainsail on a small cruising yacht?", "Reef early: the old rule is that the time to reef is when you first think about it. On most small cruising boats, put in the first reef at about fifteen knots of true wind, or earlier if the boat heels so much that the helm becomes heavy. Reef before leaving harbour if the forecast is rising, because it is much easier in sheltered water than out at sea."],
        ["How do I plan a passage around tides when I'm sailing along the coast?", "Look up the times of high and low water and the tidal stream atlas for your area. Plan to sail with the stream behind you, especially around headlands, where it runs fastest, and avoid wind against tide, which makes short, steep waves. Note the times of slack water at narrow passages, and work out your expected speed over ground hour by hour."],
        ["What safety equipment do I really need for day sailing?", "Everyone on board needs a lifejacket that fits, worn on deck, with a crotch strap. Carry a VHF radio, a means of getting someone back on board, a throwing line, flares or an electronic distress signal, a first-aid kit, a bilge pump and a bucket, and a fire extinguisher. Tell someone ashore your route and expected return time, and check the forecast before leaving."],
      ],
    },
    {
      subjects: ["chess", "code"],
      turns: [
        ["I downloaded all my online chess games as a PGN file. Can you write Python that counts which openings I play most often?", `The python-chess library reads PGN files game by game:\n\n${py('import chess.pgn\nfrom collections import Counter\n\nopenings = Counter()\nwith open("my_games.pgn") as f:\n    while (game := chess.pgn.read_game(f)) is not None:\n        openings[game.headers.get("Opening", "?")] += 1\nfor name, n in openings.most_common(10):\n    print(f"{n:4}  {name}")')}\n\nMost sites fill in the Opening header themselves, so you do not need to classify the moves yourself.`],
        ["Can it also show my score with each opening, separately for white and black?", `Read the result and your colour from the headers:\n\n${py('ME = "my_username"\nscore = Counter()\ngames = Counter()\n# inside the loop:\ncolour = "white" if game.headers["White"] == ME else "black"\nresult = game.headers["Result"]\npoints = {"1-0": 1, "0-1": 0, "1/2-1/2": 0.5}[result]\nif colour == "black":\n    points = 1 - points\nkey = (colour, game.headers.get("Opening", "?"))\nscore[key] += points\ngames[key] += 1')}\n\nOpenings where you score below about forty percent after twenty or more games are the ones worth studying first, rather than the ones you simply dislike.`],
        ["How would I find the move where my games usually go wrong?", `Use a chess engine through python-chess and look for big drops in evaluation:\n\n${py('import chess.engine\n\nengine = chess.engine.SimpleEngine.popen_uci("stockfish")\nboard = game.board()\nprev = None\nfor move in game.mainline_moves():\n    board.push(move)\n    info = engine.analyse(board, chess.engine.Limit(depth=12))\n    cp = info["score"].white().score(mate_score=10000)\n    if prev is not None and abs(cp - prev) > 200:\n        print(board.fullmove_number, move, prev, cp)\n    prev = cp\nengine.quit()')}\n\nA swing of more than two pawns usually marks a blunder; if they cluster between moves fifteen and twenty-five, your middlegame tactics need more work than your openings.`],
      ],
    },
    {
      subjects: ["sailing", "code"],
      turns: [
        ["I want to estimate the tide height at a given time between high and low water. Can you write the rule of twelfths in Python?", `The rule of twelfths says the tide rises or falls by 1, 2, 3, 3, 2 and 1 twelfths of its range in each of the six hours:\n\n${py('TWELFTHS = [0, 1, 3, 6, 9, 11, 12]\n\ndef height(low: float, high: float, hours_after_low: float) -> float:\n    rng = high - low\n    h = int(hours_after_low)\n    frac = hours_after_low - h\n    done = TWELFTHS[h] + frac * (TWELFTHS[min(h + 1, 6)] - TWELFTHS[h])\n    return low + rng * done / 12')}\n\nIt assumes a regular six-hour tide, so it is only a rough guide in places with unusual tidal curves.`],
        ["Can it tell me the first time I have enough water to cross a bar that dries at chart datum, if my boat draws 1.4 metres?", `Step through the rising tide in small increments and stop when the height covers the draught plus a safety margin:\n\n${py('def first_safe_time(low, high, draught=1.4, margin=0.5, step=0.1):\n    t = 0.0\n    while t <= 6:\n        if height(low, high, t) >= draught + margin:\n            return t\n        t += step\n    return None\n\nprint(first_safe_time(0.3, 3.8))')}\n\nKeep the margin larger in swell, because waves reduce the depth in the troughs, and check the latest chart, since sandbars shift.`],
        ["How do I log each passage with the time, distance and the tide I used?", `A CSV file per season is enough to start with:\n\n${py('import csv\nfrom datetime import datetime\n\nwith open("logbook_2026.csv", "a", newline="") as f:\n    csv.writer(f).writerow([datetime.now().isoformat(timespec="minutes"), "Arendal", "Grimstad", 11.5, "HW 14:20, stream fair until 16:00"])')}\n\nNote the wind and sea state as well, so you can later see which conditions made a passage pleasant and which made it hard work.`],
      ],
    },
  ],
};

const turnMessages = (turns) => turns.flatMap(([q, a]) => [{ role: "user", text: q }, { role: "assistant", text: a }]);

function conversations(set) {
  const out = [];
  const bank = BANK[set];
  const add = (scenario, k, subjects, primary, turns, extra = {}) =>
    out.push({ id: `d3c-${set}-${scenario}-${k}`, set, scenario, subject: primary[0], subjects, primary, minor: extra.minor ?? [], incidental: extra.incidental ?? [], lang: "en", title: null, messages: turnMessages(turns) });
  SUBJECTS.forEach((s, i) => {
    const next = SUBJECTS[(i + 1) % SUBJECTS.length];
    const later = SUBJECTS[(i + 2) % SUBJECTS.length];
    const t = bank[s];
    add("focused", i, [s], [s], [t[0], t[1], t[2]]);
    add("minor", i, [s, next], [s], [t[0], t[1], bank[next][3], t[2]], { minor: [next] });
    add("sequential", i, [s, later], [s, later], [t[0], t[1], bank[later][2], bank[later][3]]);
    const [mentioned, sentence] = INCIDENTAL[set][i];
    add("incidental", i, [s], [s], [t[0], [`${t[1][0]} ${sentence}`, t[1][1]], t[2]], { incidental: [mentioned] });
  });
  SIMULTANEOUS[set].forEach((c, k) => add("simultaneous", k, c.subjects, c.subjects, c.turns));
  ABSENT[set].forEach((c, k) => add("absent", k, c.subjects, c.subjects, c.turns));
  return out;
}

const out = process.argv[2] ?? path.join(path.dirname(new URL(import.meta.url).pathname), "fixtures", "scenarios.json");
const all = SETS.flatMap(conversations);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(all, null, 1) + "\n");
console.log(`${all.length} conversations (${SETS.map((s) => `${s} ${all.filter((c) => c.set === s).length}`).join(", ")}) → ${out}`);
