// D3d benchmark scenarios: small subjects missing from the v2 taxonomy, from two DISJOINT text pools:
// - dev: choosing each hierarchy's parameters and the acceptance criteria;
// - heldout: fresh cases, written before any run and evaluated once, after everything was frozen.
// Everything here is hand-written synthetic text. Deterministic (no randomness).
//
// Per set, three rare subjects with 3, 4 and 5 conversations of two turns each. Every conversation
// has its own text (unlike D3c's banks, where conversations of one subject shared turns), so a
// rare subject can only group by its subject:
// - dev: pottery (3), birdwatching (4), aquarium (5);
// - held-out: genealogy (3), woodworking (4), photography (5).
// Each rare subject has a plausible neighbour in the v2 taxonomy (creative, travel or garden,
// family; family or learning, home, tech or creative).
//
// One "simultaneous" conversation per rare subject has a rare subject and an existing one
// throughout (dev: pottery + money, birdwatching + travel, aquarium + code; held-out: genealogy +
// travel, woodworking + money, photography + code).
//
// Output: [{ id, set, scenario: "rare" | "simultaneous", subject, subjects, primary, lang, title,
// messages: [{ role, text }] }]. `primary`: the subjects acceptable as the main one.
// Usage: node docs/spikes/d3d-hierarchy/scenarios.mjs [out.json]   (default: fixtures/scenarios.json)
import fs from "node:fs";
import path from "node:path";

const SETS = ["dev", "heldout"];
const py = (body) => "```python\n" + body + "\n```";

const RARE = {
  dev: {
    pottery: [
      [
        ["I've started a pottery course and my clay keeps wobbling on the wheel. How do I centre it properly?", "Wet your hands and the clay, brace your elbows against your thighs and press down and inwards with the heel of your hand while the wheel turns fast. Cone the clay up into a tower and push it back down two or three times; this aligns the particles and evens out the wobble. Keep your hands still and let the wheel do the work. When the clay runs smoothly under a lightly resting hand, it is centred."],
        ["My walls collapse when I try to throw a tall cylinder. What am I doing wrong?", "Tall walls collapse when they get too wet or too thin at the bottom. Open the clay to an even floor, then pull the walls up in three or four slow passes, starting each pull from the very base, and sponge out the water that collects inside. Slow the wheel down as the pot gets taller. If the rim starts to flare, collar it back in with both hands before the next pull."],
      ],
      [
        ["My glaze crawled and left bare patches on the pot after the firing. Why does that happen?", "Crawling usually means the glaze did not stick well to the bisque. Dust, oil from your fingers or a glaze layer that went on too thick and cracked as it dried are the common causes. Wipe bisqueware with a damp sponge before glazing, handle it as little as possible, and apply the glaze in one even coat about as thick as a credit card."],
        ["What is the difference between the bisque firing and the glaze firing?", "The bisque firing, usually around 950 to 1000 degrees, turns the dried clay into hard but still porous ceramic that absorbs glaze well. The glaze firing goes hotter, to the temperature the clay body and glaze are made for, often 1220 to 1280 degrees for stoneware, and melts the glaze into a glassy coat. Never glaze the foot of a pot, or it will fuse to the kiln shelf."],
      ],
      [
        ["I don't have a wheel at home. How can I make plates by hand-building with slabs?", "Roll the clay out between two wooden guide strips so the slab has an even thickness of about six millimetres. Compress both sides with a rib to strengthen it, then drape it over or into a plate-shaped mould and trim the edge. Smooth the rim with a damp sponge and sign the base before it gets firm."],
        ["My slab plates warp and crack while they dry. How do I stop that?", "Slabs warp when one side dries faster than the other. Dry them slowly under a sheet of plastic, turn them over once they are firm enough, and set them on a board with a layer of newspaper so they can shrink without sticking. Compressing the slab well and keeping its thickness even also prevents cracks at the rim."],
      ],
    ],
    birdwatching: [
      [
        ["I want to get into birdwatching. Should I buy 8x42 or 10x42 binoculars?", "For most birding, 8x42 is the better first choice: the wider field of view makes it easier to find small birds moving in trees, and the image is steadier in your hands. Ten times magnification helps for birds on open water or far across fields, but it shakes more. Try both in a shop if you can, and check that the close focus is under three metres."],
        ["I can see a bird with my eyes but lose it as soon as I lift the binoculars. Any tips?", "Keep your eyes on the bird and bring the binoculars up to your eyes without looking away; do not search for it through the lenses. Note a landmark next to the bird, such as a broken branch, so you can find the spot again. Practise on a feeder or a perched crow until the movement becomes automatic."],
      ],
      [
        ["How do I learn to identify birds by their song? Warblers all look the same to me.", "Start with five or six common birds near your home and learn them really well before adding more. Listen to recordings, then go out early in the morning when birds sing most, and try to see each singer to connect the song with the bird. Describe what you hear in words, such as a falling trill or two notes repeated, because that helps your memory."],
        ["Are the sound identification apps reliable?", "They are good at suggesting candidates for clear songs of common species, but they make mistakes with distant birds, mimics and calls rather than songs. Treat the app's answer as a hint and confirm it by seeing the bird or comparing several recordings. Many birders use the app to discover what is around and then learn the songs themselves."],
      ],
      [
        ["I'd like to attract more birds to my balcony feeder. What food should I put out?", "Sunflower hearts are the most popular food with tits, finches and sparrows and leave little mess. Add a fat ball in winter, and a small dish of water all year. Use a feeder with a tray if ground-feeding birds such as robins visit, and place it near cover where birds can escape from cats and hawks."],
        ["Do I need to clean the feeder? I've heard birds can get sick.", "Yes. Diseases such as trichomonosis spread at dirty feeders, especially among finches. Clean the feeder every week or two with hot water and a mild disinfectant, rinse it well and let it dry before refilling. If you see a sick bird that looks fluffed up and lethargic, take the feeder down for two weeks."],
      ],
      [
        ["What is the best time of day to go birdwatching?", "The first two or three hours after sunrise are best, when birds are most active and sing to defend territories. In the middle of the day many birds rest and hide, although raptors soar more once the air warms. In the evening there is a second, smaller peak of activity, and wetlands at dusk can be excellent for ducks and waders."],
        ["Should I keep a list of the birds I see, and how do I count big flocks?", "A list helps you notice patterns and makes your sightings useful to science if you submit them to a recording scheme. For large flocks, count a block of ten or fifty birds and estimate how many such blocks the flock contains. Note the date, place and time spent, because counts without effort information are harder to compare."],
      ],
    ],
    aquarium: [
      [
        ["I've just set up a new 60-litre aquarium. How long do I wait before adding fish?", "The tank first needs bacteria that turn the ammonia from fish waste into nitrite and then into the much less harmful nitrate. This cycling usually takes four to six weeks. Add a pinch of fish food or pure ammonia to feed the bacteria and test the water every few days; the tank is ready when ammonia and nitrite both read zero and nitrate is rising."],
        ["Can I speed up the cycling somehow?", "Filter media or gravel from an established, healthy aquarium carries the bacteria and can shorten cycling to a week or two. Bottled bacteria products help in some cases. Keep the water warm, around 25 degrees, and do not clean the filter during cycling. Add only a few hardy fish at first, even after the tests look good."],
      ],
      [
        ["Which fish can live together in a 60-litre community tank?", "Choose small, peaceful species that like similar water. A school of eight to ten neon or ember tetras, a few corydoras catfish for the bottom, and perhaps one pair of honey gouramis make a balanced community. Avoid fin-nippers such as tiger barbs with slow, long-finned fish, and research the adult size of every species before you buy it."],
        ["How many fish is too many for that tank?", "The old rule of one centimetre of fish per litre is only a rough guide, because a large-bodied fish produces much more waste than a slim one. Stock slowly, a few fish every couple of weeks, and watch the nitrate level: if it climbs above 40 milligrams per litre between weekly water changes, the tank is too full for its filter."],
      ],
      [
        ["The glass of my aquarium gets covered in green algae every week. What causes it?", "Too much light and too many nutrients are the usual causes. Limit the lighting to about seven or eight hours a day with a timer, keep the tank out of direct sunlight, and avoid overfeeding. Change a quarter of the water every week to remove nitrate and phosphate. Fast-growing plants compete with the algae for the same nutrients."],
        ["Are there fish or snails that eat algae?", "Nerite snails clean the glass and decorations well and cannot breed in fresh water, so they will not overrun the tank. Otocinclus catfish graze soft algae but need a mature tank and should live in small groups. Algae eaters help, but they do not fix the cause, so correct the light and feeding first."],
      ],
      [
        ["I want live plants in my aquarium, but I don't want to deal with CO2 injection. What grows easily?", "Many plants thrive in low-light tanks without extra CO2: java fern, anubias, cryptocorynes, java moss and vallisneria are reliable choices. Tie java fern and anubias to wood or rock rather than burying their rhizomes. Floating plants such as water lettuce also grow fast and absorb excess nutrients."],
        ["What kind of substrate do they need?", "Java fern, anubias and moss take nutrients from the water, so ordinary gravel is fine for them. Rooted plants such as cryptocorynes and swords prefer a nutrient-rich substrate or root tablets pushed into the gravel near their roots every few months. Add a liquid fertiliser once a week if the leaves turn pale."],
      ],
      [
        ["Some of my fish have small white spots on their fins. What is it?", "That is very likely white spot disease, caused by a parasite that is common after new fish are added or after a temperature drop. Raise the temperature slowly to about 28 degrees if your fish tolerate it, and treat the whole tank with a white spot medication, following the dose carefully. Remove activated carbon from the filter during treatment."],
        ["How do I stop diseases from coming in with new fish?", "Keep new fish in a separate quarantine tank for three to four weeks before adding them to the main aquarium. A simple bare tank with a heater and a sponge filter is enough. Watch for spots, clamped fins or rapid breathing, and buy from shops whose tanks look clean and whose fish are active."],
      ],
    ],
  },
  heldout: {
    genealogy: [
      [
        ["I want to start building my family tree. Where do I find the old records?", "Begin with what your family already knows: write down names, dates and places from relatives and from documents at home. Then move back one generation at a time using census returns, church books with baptisms, marriages and burials, and emigration lists. Many national archives have put these online for free, so search their digital collections before paying for a commercial site."],
        ["How do I keep track of my sources so I don't get confused later?", "Record the source of every fact as you find it: the archive, the book or film number, the page and the date you looked at it. Use a genealogy program or a simple spreadsheet with one row per event. Mark which facts are proven by a record and which are only family tradition, because later research often depends on that difference."],
      ],
      [
        ["I took a DNA test for genealogy. How useful are the ethnicity estimates?", "The ethnicity percentages are rough estimates based on reference populations, and they change as the company updates its data, so do not read too much into them. The valuable part for genealogy is the list of DNA matches: people who share segments of DNA with you, and with whom you share one or more ancestors."],
        ["How do I work out how a DNA match is related to me?", "Look at how much DNA you share, measured in centimorgans, and compare it with a shared centimorgan chart to see the likely relationships. Check the match's family tree for surnames and places that also appear in yours. Matches who also match a known cousin probably come through the same branch, which narrows down the common ancestor."],
      ],
      [
        ["The parish records from the 1700s are in old gothic handwriting I can't read. How do I learn it?", "Start with an alphabet chart for the script and practise on records whose content you already know, such as a baptism of a known ancestor. Names, dates and standard phrases repeat on every page, so you will recognise them quickly. Transcribe letter by letter at first, and compare difficult letters with the same word elsewhere on the page."],
        ["The dates in the church book are given as Sundays after Trinity. How do I convert them?", "Older church books often date events by the church calendar. Find the date of Easter for that year, from which the movable feasts are calculated, then count forward: Trinity Sunday is eight weeks after Easter, and each Sunday after Trinity follows weekly. Online calendar converters for historical dates do the counting for you and also handle the change from the Julian calendar."],
      ],
    ],
    woodworking: [
      [
        ["I want to start woodworking with hand tools. What should I buy first?", "A few good tools are better than many cheap ones. Start with a crosscut saw, a set of three or four bevel-edged chisels, a block plane, a marking gauge, a combination square and a mallet. Add clamps as you need them. You also need a sturdy bench to work on, even a simple one built from construction timber."],
        ["My chisels are dull and tear the wood. How do I sharpen them?", "Flatten the back of the chisel on a coarse stone first; this only has to be done once. Then hone the bevel at about 25 to 30 degrees, moving from a coarse to a fine stone until a small burr forms, and remove the burr by rubbing the back flat on the finest stone. A honing guide keeps the angle constant while you learn. Strop the edge on leather between sharpenings."],
      ],
      [
        ["I'm trying to cut dovetails by hand, but the joints come out gappy. Any advice?", "Gaps usually come from sawing on the wrong side of the line. Mark with a knife, saw on the waste side and leave the line visible, then pare to it with a chisel. Cut the tails first and use them to mark the pins directly, so any small error is copied rather than added. Practise on cheap softwood before using your good timber."],
        ["The wood splinters at the back when I chop out the waste between the pins. How do I prevent that?", "Chop halfway from one face, then turn the board over and chop from the other side, so the chisel never breaks out through the back. Clamp the board to a scrap piece and keep the chisel's bevel facing the waste. Take small bites near the baseline, and make the last cut exactly in the knife line."],
      ],
      [
        ["Which finish should I use on a wooden cutting board?", "Use a food-safe oil such as pure mineral oil or a mix of oil and beeswax. Rub it in generously, let it soak for a few hours and wipe off the excess. Re-oil the board whenever it looks dry. Avoid film finishes such as varnish on a cutting board, because knives cut through them and the pieces end up in food."],
        ["And for a dining table that gets heavy use, is oil enough?", "A table needs more protection against water rings, heat and spills than oil alone gives. A hardwax oil is easy to apply and repair locally, while a polyurethane varnish forms a tougher film but is harder to touch up. Whatever you choose, apply thin coats, sand lightly between them, and let the finish cure fully before the table goes into use."],
      ],
      [
        ["My friend's solid wood tabletop cracked after a winter. Why?", "Wood expands and shrinks across the grain as the humidity changes, often by several millimetres on a wide top. If the top is screwed or glued rigidly to the frame, it cannot move and splits when the air dries out in winter. Fix tabletops with buttons or figure-eight fasteners that allow the wood to move."],
        ["How do breadboard ends handle that movement?", "A breadboard end is a strip across the end of the top that keeps it flat. It is fixed with glue only at the centre, and the outer pegs go through elongated holes in the tongue, so the top can expand and shrink while the breadboard stays put. In summer the top will stick out slightly at the edges, and in winter it will sit slightly short; that is normal."],
      ],
    ],
    photography: [
      [
        ["My indoor photos are always blurry. How do aperture, shutter speed and ISO fit together?", "The three settings share the job of exposing the picture. A wide aperture lets in more light but makes the zone of sharpness thinner; a fast shutter speed freezes movement but lets in less light; a higher ISO brightens the image but adds noise. Indoors, blur usually comes from a slow shutter, so open the aperture and raise the ISO until the shutter speed is at least 1/125 of a second for people."],
        ["Is it better to use aperture priority or full manual mode?", "Aperture priority is a good everyday choice: you choose the aperture for the depth of field, and the camera picks the shutter speed. Combine it with auto ISO and a minimum shutter speed so you do not get blur. Full manual mode is useful when the light is constant, such as in a studio, or when you want every picture in a series to match."],
      ],
      [
        ["My landscape photos look flat and boring. How can I improve the composition?", "Give the picture a foreground, a middle ground and a background, for example rocks in front, a lake in the middle and mountains behind, which adds depth. Place the horizon on a third rather than in the middle, and use lines such as paths, rivers or fences to lead the eye into the frame. Shoot in the hour after sunrise or before sunset, when the low light creates shadows and texture."],
        ["Should I always follow the rule of thirds?", "No; it is a useful starting point, not a law. Symmetrical scenes such as reflections in still water often look stronger with the horizon in the centre. Try several compositions of the same scene and compare them later on the computer. Over time you will see which arrangement gives the picture balance and which leaves it empty."],
      ],
      [
        ["I have a camera with the kit zoom. Should my next lens be a 50mm prime?", "A 50mm f/1.8 is cheap, sharp and lets in far more light than a kit zoom, so it is excellent for portraits and low light. On a camera with a smaller sensor it behaves like a short telephoto, so for indoor group photos a 35mm may suit you better. If you mostly photograph wildlife or sports, a longer zoom would help more than a prime."],
        ["What does it mean that a lens is sharp wide open?", "It means the lens gives a crisp image even at its widest aperture, such as f/1.8. Many lenses are a little soft at the widest setting and become sharpest two stops smaller, around f/4 to f/5.6. Test your own lens by photographing a detailed flat subject at each aperture and comparing the corners and the centre."],
      ],
      [
        ["How do I get that silky water effect when photographing a waterfall?", "You need a long exposure, from about half a second to several seconds, so the moving water blurs while the rocks stay sharp. Put the camera on a tripod, use the lowest ISO, close the aperture to around f/11 and use the self-timer or a remote so you do not shake the camera when pressing the shutter."],
        ["It's too bright to use a slow shutter speed during the day. What can I do?", "Use a neutral density filter, which darkens the whole scene evenly, like sunglasses for the lens. A filter that cuts three to six stops of light allows exposures of a second or more in daylight. Shoot on overcast days or in the shade, which also avoids harsh highlights on the wet rocks."],
      ],
      [
        ["Should I shoot in RAW or JPEG, and what should I edit first?", "RAW keeps much more information, so you can recover highlights and shadows and fix the white balance without losing quality, while JPEG is processed and compressed in the camera. If you are willing to edit, shoot RAW. Start editing with the white balance and the exposure, then lower the highlights and lift the shadows, and only after that adjust contrast and colour."],
        ["My edited photos look oversaturated and unnatural. How do I avoid that?", "Use the vibrance slider rather than saturation, because it boosts muted colours more than ones that are already strong. Make small changes, step away from the screen for a few minutes, and compare with the original. Check skin tones in particular, since they look wrong quickly. Calibrating your monitor also helps, because many screens show colours too strong."],
      ],
    ],
  },
};

const SIMULTANEOUS = {
  dev: [
    {
      subjects: ["pottery", "money"],
      turns: [
        ["I'm going to sell my mugs and bowls at a craft market. How do I work out prices that actually cover my costs?", "Add up the cost of each piece: clay and glaze, a share of the kiln electricity for each firing, and the market stall fee divided by the pieces you expect to sell. Then add your time at an hourly rate you would accept, including throwing, trimming, glazing and two firings. Potters often find that a mug needs to sell for at least three times its material cost to be worth making."],
        ["How should I keep track of the money from the market, and do I need to pay tax on it?", "Keep a simple record of every sale and every expense, such as clay, glazes, kiln repairs and stall fees, in a spreadsheet or notebook, and keep the receipts. Selling regularly to make a profit usually counts as a business, so the profit after expenses is taxable income; check the threshold in your country for registering for VAT. Put aside part of each market's takings for tax so it does not come as a surprise."],
      ],
    },
    {
      subjects: ["birdwatching", "travel"],
      turns: [
        ["I'd like to plan a birdwatching trip to Extremadura in Spain in spring. How many days do I need and how do I get around?", "A week is ideal: fly into Madrid, rent a car, and drive about three hours west. Base yourself in Trujillo for the plains, where great bustards and little bustards display in April, and spend a few days near Monfragüe National Park for vultures, Spanish imperial eagles and black storks. Book accommodation early, because spring is the busy season for birders."],
        ["Which spots should I visit, and what else should I pack for the trip?", "Visit the Llanos de Cáceres plains at dawn for bustards and sandgrouse, the Peña Falcón viewpoint in Monfragüe for griffon vultures at eye level, and the rice fields near Vegas Altas for waders and herons. Pack a telescope as well as binoculars, a field guide to European birds, sun protection and layers, since mornings are cold and afternoons hot. Fill up the car's tank in the towns, because petrol stations are far apart on the plains."],
      ],
    },
    {
      subjects: ["aquarium", "code"],
      turns: [
        ["I test my aquarium water every week and write down ammonia, nitrite and nitrate. Can you write a Python script that stores the readings in a CSV and plots nitrate?", `Append each week's readings to a CSV and plot them with pandas:\n\n${py('import csv\nfrom datetime import date\nimport pandas as pd\nimport matplotlib.pyplot as plt\n\ndef log(ammonia, nitrite, nitrate, path="water_tests.csv"):\n    with open(path, "a", newline="") as f:\n        csv.writer(f).writerow([date.today().isoformat(), ammonia, nitrite, nitrate])\n\ndf = pd.read_csv("water_tests.csv", names=["date", "ammonia", "nitrite", "nitrate"], parse_dates=["date"])\ndf.plot(x="date", y="nitrate", marker="o")\nplt.ylabel("nitrate (mg/l)")\nplt.show()')}\n\nA steady rise in nitrate between water changes tells you the tank is stocked heavily or the changes are too small.`],
        ["Can the script warn me when the ammonia or nitrite reading is above zero, since that's dangerous for the fish?", `Check the latest row and print a warning:\n\n${py('last = df.iloc[-1]\nfor name in ["ammonia", "nitrite"]:\n    if last[name] > 0:\n        print(f"Warning: {name} is {last[name]} mg/l on {last[\'date\'].date()} - do a water change and check the filter")')}\n\nAny measurable ammonia or nitrite in a cycled tank means the filter bacteria are struggling, often after overfeeding, a dead fish or cleaning the filter media in tap water.`],
      ],
    },
  ],
  heldout: [
    {
      subjects: ["genealogy", "travel"],
      turns: [
        ["My great-grandparents emigrated from a small village in Sicily. I want to travel there and see the church records myself. How do I plan the trip?", "Find out the exact village and diocese from emigration or naturalisation papers first, because records are kept locally. Fly into Palermo or Catania and rent a car, since inland villages have few buses. Write to the parish priest and the town hall, the comune, a few weeks before you go and ask when you may visit, because offices often open only in the mornings."],
        ["What should I do once I'm there, and is it worth hiring a local guide?", "Bring copies of what you already know, with names and dates, and ask at the comune for birth, marriage and death registers, which start in 1820 in Sicily; the parish has the older baptisms. A local guide or genealogist who speaks the dialect can open doors, read the handwriting and introduce you to people who may be distant relatives. Leave time to walk around the village and visit the cemetery, where family names are often still on the graves."],
      ],
    },
    {
      subjects: ["woodworking", "money"],
      turns: [
        ["I build small tables and stools in my workshop, and people have asked to buy them. How do I set a price that's worth my time?", "Add up the timber, glue, finish and hardware for each piece, plus a share of tool wear, sandpaper and electricity. Then count your hours honestly, including milling the wood and finishing, and multiply by a fair hourly rate. Compare the total with what similar handmade furniture sells for locally; if the market price is lower, look for designs that take fewer hours rather than lowering your rate."],
        ["How do I keep track of whether the woodworking actually makes money, and what about taxes?", "Keep a separate account or at least a separate spreadsheet for the workshop, recording every sale and every purchase of timber, tools and supplies, with receipts. Large tools may have to be depreciated over several years instead of deducted at once. If you sell regularly with the aim of making a profit, the profit is taxable and you may need to register as a sole trader, so set aside about a third of the profit for tax until you know the real figure."],
      ],
    },
    {
      subjects: ["photography", "code"],
      turns: [
        ["I have thousands of photos with names like IMG_4821.JPG. Can you write a Python script that renames them by the date they were taken, from the EXIF data?", `Pillow can read the EXIF date:\n\n${py('from pathlib import Path\nfrom datetime import datetime\nfrom PIL import Image\n\nfor p in Path("photos").glob("*.JPG"):\n    exif = Image.open(p).getexif()\n    taken = exif.get_ifd(0x8769).get(36867)  # DateTimeOriginal\n    if taken:\n        stamp = datetime.strptime(taken, "%Y:%m:%d %H:%M:%S")\n        p.rename(p.with_name(stamp.strftime("%Y-%m-%d_%H%M%S") + p.suffix.lower()))')}\n\nTwo photos taken in the same second would get the same name, so add a counter if you shoot in bursts.`],
        ["Could it also sort the photos into folders by year and month, and skip the ones without a date?", `Create the folder from the date and move the file there:\n\n${py('for p in Path("photos").glob("*.JPG"):\n    taken = Image.open(p).getexif().get_ifd(0x8769).get(36867)\n    if not taken:\n        print("no date:", p.name)\n        continue\n    stamp = datetime.strptime(taken, "%Y:%m:%d %H:%M:%S")\n    folder = Path("sorted") / f"{stamp:%Y}" / f"{stamp:%m}"\n    folder.mkdir(parents=True, exist_ok=True)\n    p.rename(folder / (stamp.strftime("%Y-%m-%d_%H%M%S") + p.suffix.lower()))')}\n\nRun it on a copy of the folder first; RAW files and photos from phones may store the date differently.`],
      ],
    },
  ],
};

const turnMessages = (turns) => turns.flatMap(([q, a]) => [{ role: "user", text: q }, { role: "assistant", text: a }]);

function conversations(set) {
  const out = [];
  const add = (scenario, k, subjects, turns) => out.push({ id: `d3d-${set}-${scenario}-${k}`, set, scenario, subject: subjects[0], subjects, primary: subjects, lang: "en", title: null, messages: turnMessages(turns) });
  for (const [subject, convs] of Object.entries(RARE[set])) convs.forEach((turns, k) => add("rare", `${subject}-${k}`, [subject], turns));
  SIMULTANEOUS[set].forEach((c, k) => add("simultaneous", k, c.subjects, c.turns));
  return out;
}

const out = process.argv[2] ?? path.join(path.dirname(new URL(import.meta.url).pathname), "fixtures", "scenarios.json");
const all = SETS.flatMap(conversations);
// The pools must not share text.
const texts = (set) => new Set(all.filter((c) => c.set === set).flatMap((c) => c.messages.map((m) => m.text)));
const dev = texts("dev");
if ([...texts("heldout")].some((t) => dev.has(t))) throw new Error("dev and held-out share text");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(all, null, 1) + "\n");
console.log(`${all.length} conversations (${SETS.map((s) => `${s} ${all.filter((c) => c.set === s).length}`).join(", ")}) → ${out}`);
