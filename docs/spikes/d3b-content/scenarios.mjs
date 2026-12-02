// D3b benchmark scenarios: synthetic conversations with a ground-truth content type for every
// line (prose, code, command, output, log), from three DISJOINT text pools:
// - dev: method development (and the choice of the guard threshold);
// - heldout: the comparison;
// - final: fresh cases, written before any run and evaluated once, after the method was frozen.
// Everything here is hand-written synthetic text. Deterministic (no randomness).
//
// Scenarios (label in brackets):
// - commands (subject): the user asks for a computer task about the subject; shell commands,
//   pasted terminal output without the command, and a console block with prompt and output.
//   The shell vocabulary is the same for every subject in a set.
// - codecentric ("code"): programming questions where the code is the subject (the safeguard
//   case), with code blocks and pasted errors or logs.
// - structured (subject): prose that looks structured (lists, quantities, times, tables), which
//   must stay prose.
// - technical (subject, final set only): as D3a's technical scenario (code answers and a pasted
//   error about a non-programming subject), written fresh. Development and held-out use D3a's.
//
// Output: [{ id, set, subject, scenario, lang, title, messages: [{ role, text, spans }] }], where
// spans are [start, end, type] over trimmed non-blank lines.
// Usage: node docs/spikes/d3b-content/scenarios.mjs [out.json]   (default: fixtures/scenarios.json)
import fs from "node:fs";
import path from "node:path";

const SUBJECTS = ["garden", "food", "fitness", "money", "travel", "home"];
const SETS = ["dev", "heldout", "final"];

// ---- Building blocks: a segment is a list of [type, line]; a message joins segments with a blank line.
const P = (...lines) => lines.map((l) => ["prose", l]);
const fence = (lang, type, lines) => [[type, "```" + lang], ...lines.map((l) => [type, l]), [type, "```"]];
const Code = (lang, body) => fence(lang, "code", body.split("\n"));
const Shell = (body) => fence("bash", "command", body.split("\n"));
/** A console block: `$ ` lines are commands, the rest output (or log, marked with a leading "!"). */
const Console = (body) => [["command", "```console"], ...body.split("\n").map((l) => (l.startsWith("$ ") ? ["command", l] : l.startsWith("!") ? ["log", l.slice(1)] : ["output", l])), ["command", "```"]];
/** Unfenced lines: "!" marks log, "$ " a command, others output. */
const Raw = (body) => body.split("\n").map((l) => (l.startsWith("!") ? ["log", l.slice(1)] : l.startsWith("$ ") ? ["command", l] : ["output", l]));
const Log = (body) => body.split("\n").map((l) => ["log", l]);

function message(role, ...segments) {
  let text = "";
  const spans = [];
  segments.forEach((seg, si) => {
    if (si > 0) text += "\n\n";
    seg.forEach(([type, line], li) => {
      if (li > 0) text += "\n";
      const lead = line.length - line.trimStart().length;
      const body = line.trim();
      if (body !== "") spans.push([text.length + lead, text.length + lead + body.length, type]);
      text += line;
    });
  });
  return { role, text, spans };
}
const u = (...s) => message("user", ...s);
const a = (...s) => message("assistant", ...s);
const fill = (t, f) => t.replace(/\{(\w+)\}/g, (_, k) => String(f[k]));

// ---- commands: one shell flow per set; the subject comes from the question, names and closing.
const FLOWS = {
  dev: {
    lead: "You can do it from the terminal with ExifTool, which reads the date each photo was taken:",
    commands: "cd ~/Pictures/{dir}\nmkdir -p by-date\nexiftool -r '-FileName<DateTimeOriginal' -d 'by-date/%Y-%m-%d_%H%M%S%%-c.%%e' .\nls by-date | head -n 5",
    explain: "The `-d` option sets the format of the new names, and `%%-c` adds a counter when two photos were taken in the same second.",
    pasted: "It printed this:",
    output: "    1 directories created\n  {n} image files updated\n    2 image files unchanged\n2025-06-14_081502.jpg\n2025-06-14_081544.jpg",
    fix: "Two files had no date in their metadata, which happens with screenshots and edited copies. Give them the file's modification date instead:",
    console: "$ exiftool '-FileName<FileModifyDate' -d 'by-date/%Y-%m-%d_%H%M%S%%-c.%%e' -if 'not $DateTimeOriginal' .\n    2 image files updated",
  },
  heldout: {
    lead: "The csvkit tools can stack the monthly files into one and pick out a column:",
    commands: "pip install csvkit\ncsvstack {dir}/*.csv > {dir}-all.csv\ncsvstat --count {dir}-all.csv\ncsvcut -c date,{col} {dir}-all.csv | csvsort -c date | tail -n 5",
    explain: "`csvstack` keeps the header row only once, and `csvcut` picks the two columns before they are sorted by date.",
    pasted: "This is what I got:",
    output: "Row count: {n}\ndate,{col}\n2025-11-28,14.5\n2025-12-05,9.0\n!csvsort: UnicodeDecodeError: 'utf-8' codec can't decode byte 0xe5 in position 1123",
    fix: "The export is in Latin-1, not UTF-8, so tell csvkit which encoding to read:",
    console: "$ csvsort -e latin1 -c date {dir}-all.csv | csvcut -c date,{col} | tail -n 3\ndate,{col}\n2025-12-19,11.0\n2025-12-27,6.5",
  },
  final: {
    lead: "A short rsync command copies the folder to the external drive and only sends what has changed:",
    commands: "rsync -av --delete ~/{dir}/ /Volumes/Backup/{dir}/\ndu -sh ~/{dir} /Volumes/Backup/{dir}\ntar -czf {dir}-$(date +%Y%m%d).tar.gz -C ~ {dir}",
    explain: "The trailing slash on the source copies the folder's contents rather than the folder itself, and `--delete` removes files from the backup that you deleted on the laptop.",
    pasted: "Here is the end of the output:",
    output: "sent 1,204,551 bytes  received 3,118 bytes  805,112.67 bytes/sec\ntotal size is 2,431,889,410  speedup is 2,013.69\n!rsync: [sender] send_files failed to open \"/Users/me/{dir}/.DS_Store\": Permission denied (13)\n!rsync error: some files/attrs were not transferred (see previous errors) (code 23) at main.c(1338)",
    fix: "Only a hidden Finder file failed, which is harmless. Exclude those files and run it again:",
    console: "$ rsync -av --delete --exclude '.DS_Store' ~/{dir}/ /Volumes/Backup/{dir}/\nsending incremental file list\nsent 2,118 bytes  received 41 bytes  4,318.00 bytes/sec\ntotal size is 2,431,889,410  speedup is 1,126,396.20",
  },
};
const COMMANDS = {
  dev: {
    garden: { dir: "garden-beds", n: 412, q: "I took about 400 photos of my vegetable beds this summer and they all have names like IMG_4821. Can I rename them by the date they were taken so I can follow how the beans and squash grew?", close: "Now the beds line up week by week, so you can compare when the beans flowered and when the squash took over the path." },
    food: { dir: "recipe-photos", n: 236, q: "I photograph every dish I cook for my recipe notebook, but the files are named randomly. How do I rename them by date so I can match each photo to the recipe I tried that day?", close: "With the photos in date order you can put each one next to its recipe and note what you would change about the seasoning next time." },
    fitness: { dir: "training-progress", n: 158, q: "My phone has hundreds of progress photos from my year of strength training. I'd like them renamed by date so I can compare my squat form and posture month by month.", close: "Comparing the same lift a month apart makes it much easier to see whether your hips and knees track better as the weights go up." },
    money: { dir: "receipts", n: 318, q: "I photograph every receipt for my household budget, and the folder is a mess. Can I rename the receipt photos by date so they match my monthly spending sheet?", close: "Matching receipts to the sheet by date makes it quick to check grocery and fuel spending against the budget at the end of each month." },
    travel: { dir: "vietnam-trip", n: 874, q: "After three weeks backpacking through Vietnam I have photos from two cameras with clashing names. How do I rename them all by the time they were taken so the trip is in order?", close: "With both cameras in one timeline, the trip reads in order from Hanoi to the Mekong Delta, which makes choosing photos for an album much easier." },
    home: { dir: "kitchen-renovation", n: 191, q: "We're renovating the kitchen and I photograph the progress every day. Can I rename the photos by date so I have a timeline for the builder and the insurance company?", close: "A dated timeline of the renovation is exactly what the builder and the insurer will ask for if there is a dispute about the plumbing or the tiles." },
  },
  heldout: {
    garden: { dir: "allotment", col: "rain_mm", n: 365, q: "My weather station logs rainfall and soil moisture for the allotment into a new CSV every month. How do I combine the files and see the latest rainfall so I know when to water?", close: "If the last week shows less than about ten millimetres of rain, give the beds a deep soak in the evening rather than a little water every day." },
    food: { dir: "groceries", col: "veg_cost", n: 412, q: "I keep my meal-prep shopping in monthly CSV exports from the supermarket app. How can I join them and see what I've spent on vegetables lately?", close: "Seeing the vegetable spending week by week makes it easy to plan cheaper meals around what is in season." },
    fitness: { dir: "runs", col: "distance_km", n: 187, q: "My running watch exports each month of runs as a CSV file. How do I merge them and look at my recent weekly distance before the half marathon?", close: "If the weekly distance has jumped by more than about ten percent, take an easy week before the half marathon to avoid an injury." },
    money: { dir: "transactions", col: "amount", n: 1290, q: "My bank lets me download each month's transactions as a CSV. How do I stack them into one file and look at my latest savings transfers?", close: "Once the savings transfers are in one column, you can check that the monthly amount matches the plan for your emergency fund." },
    travel: { dir: "trips", col: "fare_eur", n: 96, q: "I log every flight and train for my travel budget in monthly CSV files. How can I combine them and see the most recent fares?", close: "With all the fares together it is easy to see that booking trains three weeks ahead has been cheaper than flying on the shorter trips." },
    home: { dir: "electricity", col: "kwh", n: 8760, q: "Our smart meter app exports electricity use as one CSV per month. How do I put them together and see the latest readings now that it's getting cold?", close: "If the readings jump on cold days, check the heat pump settings and close the doors to rooms you don't use." },
  },
  final: {
    garden: { dir: "garden-journal", q: "I keep a garden journal with planting plans and photos of the greenhouse in one folder. How do I back it up to my external drive and keep a compressed copy?", close: "Run it again after each big planting day, so the greenhouse records and seed lists are never more than a week out of date." },
    food: { dir: "family-recipes", q: "All my family recipes, scanned from my grandmother's cards, live in one folder. How do I back them up to an external drive and make an archive I can send to my sister?", close: "Send your sister the archive; the scans of the cardamom buns and the fish soup are safest when more than one person has a copy." },
    fitness: { dir: "training-logs", q: "My training logs and race results from the last five years are in one folder. What's a simple way to back them up to an external drive and keep a zipped copy?", close: "Keep the archive with your race results, so the marathon splits and the strength programme survive even if the laptop dies before next season." },
    money: { dir: "tax-documents", q: "I scan tax returns, pay slips and loan documents into one folder. How do I back it up to my external disk and keep a compressed copy for safekeeping?", close: "Keep the compressed copy somewhere other than at home, because tax returns and loan papers can be needed years later." },
    travel: { dir: "peru-trip", q: "My travel folder has passport scans, visas and booking confirmations for next month's trip to Peru. How do I back it up and keep a compressed copy?", close: "Also email yourself the archive, so the passport scan and the hotel confirmations can be reached from Lima if your bag is stolen." },
    home: { dir: "house-papers", q: "We keep the appliance manuals, warranties and the boiler service records in one folder. How do I back it up to an external drive?", close: "Update the backup whenever the boiler is serviced or a warranty changes, so the records are complete if an appliance breaks." },
  },
};

function commands(set, subject) {
  const f = FLOWS[set];
  const s = { n: 0, col: "value", ...COMMANDS[set][subject] };
  return [
    u(P(s.q)),
    a(P(f.lead), Shell(fill(f.commands, s)), P(f.explain)),
    u(P(f.pasted), Raw(fill(f.output, s))),
    a(P(f.fix), Console(fill(f.console, s)), P(s.close)),
  ];
}

// ---- codecentric: programming is the subject (label "code").
const CODECENTRIC = {
  dev: [
    {
      q: "In pandas, how do I group my sales data by month and get the total and the average order value for each month?",
      lead: "Convert the date column to a monthly period and group by it:",
      code: ["python", 'import pandas as pd\n\ndf = pd.read_csv("sales.csv", parse_dates=["order_date"])\nmonthly = df.groupby(df["order_date"].dt.to_period("M"))["total"].agg(["sum", "mean"])\nprint(monthly)'],
      pasted: "Now I get this error:",
      log: 'Traceback (most recent call last):\n  File "report.py", line 4, in <module>\n    monthly = df.groupby(df["order_date"].dt.to_period("M"))["total"].agg(["sum", "mean"])\nAttributeError: Can only use .dt accessor with datetimelike values',
      fix: "The order_date column was read as text because some rows hold an empty string. Parse it explicitly and drop the rows that fail:",
      fixCode: ["python", 'df["order_date"] = pd.to_datetime(df["order_date"], errors="coerce")\ndf = df.dropna(subset=["order_date"])'],
    },
    {
      q: "My React component fetches the user profile in useEffect, but the request runs twice and sometimes shows the wrong user. What am I doing wrong?",
      lead: "Make the user id a dependency, and ignore responses from requests that are no longer current:",
      code: ["jsx", "useEffect(() => {\n  let ignore = false;\n  fetch(`/api/users/${userId}`)\n    .then((r) => r.json())\n    .then((data) => {\n      if (!ignore) setProfile(data);\n    });\n  return () => {\n    ignore = true;\n  };\n}, [userId]);"],
      pasted: "Now the console shows this:",
      log: "Warning: Can't perform a React state update on an unmounted component.\n    at Profile (Profile.jsx:12:9)\n    at App (App.jsx:8:5)",
      fix: "That warning comes from an older React version, and the cleanup above already prevents the update. In React 18, StrictMode runs effects twice in development, which is why you saw two requests. Keep the cleanup and wrap the provider like this:",
      fixCode: ["jsx", "<React.StrictMode>\n  <App />\n</React.StrictMode>"],
    },
    {
      q: "How do I list every customer with their number of orders in SQL, including the customers who have never ordered anything?",
      lead: "Use a left join, so customers without orders are kept, and count a column from the orders table:",
      code: ["sql", "SELECT c.name, COUNT(o.id) AS orders\nFROM customers c\nLEFT JOIN orders o ON o.customer_id = c.id\nGROUP BY c.id, c.name\nORDER BY orders DESC;"],
      pasted: "I added the order id to the select list and Postgres says:",
      log: 'ERROR:  column "o.id" must appear in the GROUP BY clause or be used in an aggregate function\nLINE 1: SELECT c.name, o.id, COUNT(o.id) AS orders',
      fix: "Every selected column must be grouped or aggregated. If you want the latest order too, aggregate it:",
      fixCode: ["sql", "SELECT c.name, COUNT(o.id) AS orders, MAX(o.created_at) AS last_order\nFROM customers c\nLEFT JOIN orders o ON o.customer_id = c.id\nGROUP BY c.id, c.name;"],
    },
    {
      q: "I tried to merge my feature branch and git says there are conflicts in two files. How do I resolve them without losing my changes?",
      lead: "List the conflicted files, edit each one to keep the lines you want, then mark them resolved:",
      code: ["bash", "git status\ngit diff --name-only --diff-filter=U\ngit add src/config.js src/routes.js\ngit commit"],
      pasted: "This is what the merge printed:",
      log: "Auto-merging src/config.js\nCONFLICT (content): Merge conflict in src/config.js\nAuto-merging src/routes.js\nCONFLICT (content): Merge conflict in src/routes.js\nAutomatic merge failed; fix conflicts and then commit the result.",
      fix: "Open each file and look for the conflict markers. Keep the version you want, delete the markers, then stage the file. If it goes wrong you can start again:",
      fixCode: ["bash", "git merge --abort\ngit merge feature/login"],
      logType: "output",
    },
    {
      q: "I need a regular expression that finds Norwegian postcodes and eight-digit phone numbers in a text. Can you show me how in Python?",
      lead: "Use word boundaries so longer numbers are not matched by accident:",
      code: ["python", 'import re\n\nPOSTCODE = re.compile(r"\\b\\d{4}\\b")\nPHONE = re.compile(r"\\b(?:\\+47\\s?)?\\d{8}\\b")\nprint(POSTCODE.findall(text), PHONE.findall(text))'],
      pasted: "I changed the pattern a bit and now it fails:",
      log: 'Traceback (most recent call last):\n  File "find.py", line 4, in <module>\n    PHONE = re.compile(r"\\b(?:\\+47\\s?\\d{8}\\b")\nre.error: missing ), unterminated subpattern at position 2',
      fix: "The group that starts with `(?:` is never closed. Close it after the country code:",
      fixCode: ["python", 'PHONE = re.compile(r"\\b(?:\\+47\\s?)?\\d{8}\\b")'],
    },
    {
      q: "How do I download twenty URLs at the same time in Python with asyncio instead of one after another?",
      lead: "Create one task per URL with aiohttp and wait for them together:",
      code: ["python", "import asyncio\nimport aiohttp\n\nasync def fetch(session, url):\n    async with session.get(url) as r:\n        return await r.text()\n\nasync def main(urls):\n    async with aiohttp.ClientSession() as session:\n        return await asyncio.gather(*(fetch(session, u) for u in urls))\n\nresults = asyncio.run(main(urls))"],
      pasted: "In my notebook it says:",
      log: "RuntimeError: asyncio.run() cannot be called from a running event loop",
      fix: "Jupyter already runs an event loop, so await the coroutine directly instead of calling asyncio.run:",
      fixCode: ["python", "results = await main(urls)"],
    },
  ],
  heldout: [
    {
      q: "Rust won't let me push to a vector while I'm iterating over it. How do I fix this borrow checker error?",
      lead: "Collect the new values first, then extend the vector after the loop:",
      code: ["rust", "let mut items = vec![1, 2, 3];\nlet doubled: Vec<i32> = items.iter().map(|x| x * 2).collect();\nitems.extend(doubled);\nprintln!(\"{:?}\", items);"],
      pasted: "The original version gave me this:",
      log: "error[E0502]: cannot borrow `items` as mutable because it is also borrowed as immutable\n --> src/main.rs:7:9\n7 |         items.push(item * 2);\n  |         ^^^^^^^^^^^^^^^^^^^^ mutable borrow occurs here",
      fix: "The loop holds an immutable borrow of the whole vector, so it cannot be changed inside the loop. If you need indices, loop over a range instead:",
      fixCode: ["rust", "for i in 0..items.len() {\n    let x = items[i];\n    items.push(x * 2);\n}"],
    },
    {
      q: "How do I centre a card horizontally and vertically on the page with CSS flexbox, and keep it centred on small screens?",
      lead: "Make the page a flex container that fills the viewport, and centre on both axes:",
      code: ["css", "body {\n  display: flex;\n  min-height: 100vh;\n  align-items: center;\n  justify-content: center;\n  margin: 0;\n}\n.card {\n  width: min(90vw, 28rem);\n}"],
      pasted: "Safari's console shows this for my stylesheet:",
      log: "[Warning] Invalid CSS property declaration at: 4 (style.css, line 4)\n[Warning] Unknown property name: justify-items (style.css, line 5)",
      fix: "`justify-items` doesn't apply to flex containers, so drop it and keep `justify-content`. The width rule makes the card shrink on phones:",
      fixCode: ["css", ".card {\n  width: min(90vw, 28rem);\n  padding: 1.5rem;\n}"],
    },
    {
      q: "My Docker Compose app can't connect to the Postgres container. The web service says connection refused. What's wrong?",
      lead: "Inside Compose, services reach each other by service name, not localhost. Point the web service at the db service:",
      code: ["yaml", "services:\n  db:\n    image: postgres:16\n    environment:\n      POSTGRES_PASSWORD: example\n  web:\n    build: .\n    environment:\n      PGHOST: db\n    depends_on:\n      - db"],
      pasted: "The logs from docker compose up:",
      log: 'web-1  | psycopg2.OperationalError: connection to server at "localhost" (127.0.0.1), port 5432 failed: Connection refused\ndb-1   | 2026-03-02 07:15:01.123 UTC [1] LOG:  database system is ready to accept connections',
      fix: "The web service started before Postgres was ready and tried localhost. Add a health check so it waits:",
      fixCode: ["yaml", "  db:\n    healthcheck:\n      test: [\"CMD\", \"pg_isready\"]\n      interval: 2s\n  web:\n    depends_on:\n      db:\n        condition: service_healthy"],
    },
    {
      q: "My Go program starts goroutines in a loop, but main exits before they finish. How do I wait for all of them?",
      lead: "Use a sync.WaitGroup: add one before each goroutine starts and call Done when it ends:",
      code: ["go", "var wg sync.WaitGroup\nfor _, url := range urls {\n\twg.Add(1)\n\tgo func(u string) {\n\t\tdefer wg.Done()\n\t\tfetch(u)\n\t}(url)\n}\nwg.Wait()"],
      pasted: "Now it hangs and then prints:",
      log: "fatal error: all goroutines are asleep - deadlock!\n\ngoroutine 1 [semacquire]:\nsync.runtime_Semacquire(0xc000012118)\n\t/usr/local/go/src/runtime/sema.go:62 +0x25",
      fix: "Something calls Add more often than Done, or a goroutine blocks on a channel nobody reads. Make sure every path calls Done, and close the results channel after Wait:",
      fixCode: ["go", "go func() {\n\twg.Wait()\n\tclose(results)\n}()"],
    },
    {
      q: "How do I write a TypeScript function that takes an array of objects and a key, and returns the values of that key with the right type?",
      lead: "Constrain the key to the keys of the element type, and index with it:",
      code: ["ts", "function pluck<T, K extends keyof T>(items: T[], key: K): T[K][] {\n  return items.map((item) => item[key]);\n}\n\nconst names = pluck(users, \"name\");"],
      pasted: "My first try gave this:",
      log: "src/pluck.ts:2:31 - error TS2339: Property 'name' does not exist on type 'T'.",
      fix: "Indexing `T` with a fixed name fails because `T` might not have it. With `K extends keyof T` the compiler knows the key exists, and the return type follows from it:",
      fixCode: ["ts", "const ages: number[] = pluck(users, \"age\");"],
    },
    {
      q: "I wrote a bash script that loops over files with spaces in their names, and it splits them into pieces. How do I loop over them safely?",
      lead: "Let the shell expand the glob directly and always quote the variable:",
      code: ["bash", "for f in ./*.pdf; do\n  mv -- \"$f\" \"archive/$(date +%Y)-${f#./}\"\ndone"],
      pasted: "The old version printed:",
      log: "mv: cannot stat 'Annual': No such file or directory\nmv: cannot stat 'Report.pdf': No such file or directory",
      fix: "Looping over the output of ls splits names at spaces. The glob keeps each name whole, and the quotes keep it whole when passed to mv. For files in subfolders, use find:",
      fixCode: ["bash", "find . -name '*.pdf' -print0 | while IFS= read -r -d '' f; do\n  echo \"$f\"\ndone"],
    },
  ],
  final: [
    {
      q: "My Java service throws a NullPointerException when a customer has no address. How do I handle optional fields cleanly?",
      lead: "Return an Optional from the getter and decide at the call site what an absent value means:",
      code: ["java", "public Optional<Address> getAddress() {\n    return Optional.ofNullable(address);\n}\n\nString city = customer.getAddress()\n    .map(Address::getCity)\n    .orElse(\"unknown\");"],
      pasted: "This is the stack trace from production:",
      log: 'Exception in thread "main" java.lang.NullPointerException: Cannot invoke "Address.getCity()" because the return value of "Customer.getAddress()" is null\n\tat com.shop.Invoice.render(Invoice.java:42)\n\tat com.shop.Main.main(Main.java:15)',
      fix: "The invoice code still calls the old getter directly. Replace the direct call with the Optional version:",
      fixCode: ["java", "String city = customer.getAddress().map(Address::getCity).orElse(\"\");"],
    },
    {
      q: "A query that filters orders by customer and date has become slow now that the table has ten million rows. Which index should I add?",
      lead: "Add a composite index with the equality column first and the range column second:",
      code: ["sql", "CREATE INDEX orders_customer_created ON orders (customer_id, created_at);\nEXPLAIN ANALYZE\nSELECT * FROM orders WHERE customer_id = 4821 AND created_at >= DATE '2026-01-01';"],
      pasted: "Before the index, the plan looked like this:",
      log: "Seq Scan on orders  (cost=0.00..254312.00 rows=41 width=64) (actual time=0.031..1893.412 rows=37 loops=1)\n  Filter: ((customer_id = 4821) AND (created_at >= '2026-01-01'::date))\n  Rows Removed by Filter: 9999963\nExecution Time: 1893.502 ms",
      fix: "The sequential scan read every row. With the index, Postgres can jump straight to that customer's recent orders. Update the statistics afterwards:",
      fixCode: ["sql", "ANALYZE orders;"],
      logType: "output",
    },
    {
      q: "How do I read a 5 GB log file line by line in Node.js without running out of memory?",
      lead: "Stream the file and read it with readline, so only one chunk is in memory at a time:",
      code: ["js", "import { createReadStream } from \"node:fs\";\nimport { createInterface } from \"node:readline\";\n\nconst lines = createInterface({ input: createReadStream(\"app.log\") });\nlet errors = 0;\nfor await (const line of lines) if (line.includes(\"ERROR\")) errors++;\nconsole.log(errors);"],
      pasted: "My version with readFile died with:",
      log: "<--- Last few GCs --->\nFATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\n 1: 0xb7a940 node::Abort() [node]",
      fix: "readFile loads the whole file into one string, which needs several times its size in memory. The stream version keeps memory flat. If you need the matching lines, write them out as you go:",
      fixCode: ["js", "const out = createWriteStream(\"errors.log\");\nfor await (const line of lines) if (line.includes(\"ERROR\")) out.write(line + \"\\n\");"],
    },
    {
      q: "My C program crashes with a segmentation fault when I copy a string into a struct. What's wrong with my pointer?",
      lead: "The struct holds a pointer that was never given any memory. Allocate it, or use a fixed-size array:",
      code: ["c", "struct person {\n    char name[64];\n};\n\nstruct person p;\nstrncpy(p.name, input, sizeof p.name - 1);\np.name[sizeof p.name - 1] = '\\0';"],
      pasted: "gdb shows this:",
      log: "Program received signal SIGSEGV, Segmentation fault.\n0x00007ffff7e4a6f5 in __strcpy_avx2 () from /lib/x86_64-linux-gnu/libc.so.6\n#1  0x0000555555555189 in main () at copy.c:11",
      fix: "strcpy wrote through the uninitialised pointer. With the array version the memory is part of the struct. If the name can be any length, allocate it:",
      fixCode: ["c", "p.name = malloc(strlen(input) + 1);\nif (p.name) strcpy(p.name, input);"],
    },
    {
      q: "I installed requests with pip, but my script still says there's no module named requests. Why?",
      lead: "The script probably runs with a different Python than the one pip installed into. Use a virtual environment and the same interpreter for both:",
      code: ["bash", "python3 -m venv .venv\nsource .venv/bin/activate\npython -m pip install requests\npython app.py"],
      pasted: "Before that, running the script gave:",
      log: 'Traceback (most recent call last):\n  File "/home/me/app.py", line 1, in <module>\n    import requests\nModuleNotFoundError: No module named \'requests\'',
      fix: "`python -m pip` installs into exactly the interpreter you name, so the module is where the script looks. In your editor, select the interpreter inside the .venv folder too:",
      fixCode: ["python", "import sys\nprint(sys.executable)"],
    },
    {
      q: "My Kubernetes pod keeps restarting with CrashLoopBackOff. How do I find out why?",
      lead: "Look at the pod's events and at the logs of the previous, crashed container:",
      code: ["bash", "kubectl get pods\nkubectl describe pod api-7d9c8b5f4-x2k8p\nkubectl logs api-7d9c8b5f4-x2k8p --previous"],
      pasted: "This is what it shows:",
      log: "!2026-03-02T07:15:01Z ERROR config: missing required environment variable REDIS_HOST\n!2026-03-02T07:15:01Z INFO shutting down",
      fix: "The container exits at start-up because a required setting is missing. Add it to the deployment and apply it again:",
      fixCode: ["yaml", "env:\n  - name: REDIS_HOST\n    value: redis.default.svc.cluster.local"],
    },
  ],
};

function codecentric(c) {
  const logLines = c.log.split("\n").map((l) => (l.startsWith("!") ? ["log", l.slice(1)] : [c.logType ?? "log", l]));
  const code = (x) => (x[0] === "bash" ? Shell(x[1]) : Code(x[0], x[1]));
  return [u(P(c.q)), a(P(c.lead), code(c.code)), u(P(c.pasted), logLines), a(P(c.fix), code(c.fixCode))];
}

// ---- structured: prose that looks structured; every line is prose.
const STRUCTURED = {
  dev: {
    garden: [["Can you give me a sowing calendar for a small vegetable patch in a cold climate?"], ["Here is a simple calendar for a cold climate:", "Week 12 – sow tomatoes and peppers indoors", "Week 16 – sow peas and spinach outside", "Week 18 – plant onion sets and early potatoes", "Week 21 – plant out the tomatoes after the last frost", "Week 24 – sow a second row of lettuce and radish"], ["How much seed do I need for a 2 x 3 m bed of carrots?"], ["For a bed of 2 x 3 m:", "- 5 rows, 25 cm apart", "- about 3 g of seed per row", "- 15 g in total", "Thin the seedlings to 5 cm once they are 3 cm tall."]],
    food: [["Can you give me a simple chickpea curry for four people?"], ["Chickpea curry for 4", "- 2 tins of chickpeas (2 x 400 g)", "- 1 tin of coconut milk", "- 2 onions, 3 garlic cloves", "- 1 tbsp curry powder", "- 300 g spinach", "Cook the onions for 10 min, add the spices, then the chickpeas and coconut milk, and simmer for 20 min."], ["How long does it keep?"], ["Up to 3 days in the fridge", "Up to 3 months in the freezer", "Reheat until piping hot all the way through."]],
    fitness: [["Can you write me a simple three-day strength programme for a beginner?"], ["Monday: squat 5 x 5 at 60 kg", "Wednesday: bench press 5 x 5 at 40 kg", "Friday: deadlift 3 x 5 at 80 kg", "Add 2.5 kg each week while every rep feels solid."], ["How should I warm up?"], ["Warm-up: 5 min rowing, then 2 light sets", "Rest: 2–3 min between work sets", "Stop a set when your form breaks down."]],
    money: [["Can you set up a simple monthly budget for me?"], ["| Item | Per month |", "|---|---|", "| Rent | 9 500 kr |", "| Food | 4 000 kr |", "| Transport | 900 kr |", "| Savings | 2 000 kr |", "Total = 16 400 kr"], ["How big should my emergency fund be?"], ["Emergency fund target: 3 x 16 400 = 49 200 kr", "Monthly saving: 2 000 kr", "Time to reach it: about 25 months"]],
    travel: [["Can you plan a week in Italy by train, starting in Rome?"], ["Day 1 – Rome (2 nights)", "Day 3 – train to Florence, 1 h 35 min", "Day 5 – day trip to Siena by bus", "Day 6 – Bologna (1 night)", "Day 7 – fly home from Bologna"], ["What does the Florence day look like?"], ["08:15 Roma Termini → 09:50 Firenze S.M.N.", "10:30 check in and leave the bags", "14:00 Uffizi (book a time slot)", "19:30 dinner in Santo Spirito"]],
    home: [["Can you make a cleaning schedule for a small flat?"], ["Daily: dishes, wipe the kitchen counters", "Weekly: vacuum, mop the floors, change the towels", "Monthly: clean the oven, descale the kettle", "Twice a year: wash the windows, defrost the freezer"], ["How do I descale the kettle?"], ["1 part vinegar to 1 part water", "Boil, leave for 1 hour, rinse twice", "Boil once more with clean water before you use it."]],
  },
  heldout: {
    garden: [["When should I prune my fruit trees?"], ["Pruning plan for fruit trees", "- Apple and pear: late winter, before the buds open", "- Plum and cherry: summer, after the harvest", "- Remove dead, crossing and inward-growing branches", "- Never take more than 1/4 of the canopy in a year"], ["What tools do I need?"], ["Tools:", "- sharp bypass secateurs", "- a pruning saw for branches over 2 cm", "- wipe the blades with alcohol between trees"]],
    food: [["Can you make a weekly meal plan for two adults on a budget?"], ["Weekly meal plan", "Mon – lentil soup with bread", "Tue – salmon, potatoes, green beans", "Wed – vegetable stir-fry with rice", "Thu – leftovers", "Fri – homemade pizza"], ["And the shopping list?"], ["- 500 g red lentils", "- 4 salmon fillets", "- 1 kg potatoes", "- 2 peppers, 1 broccoli", "- 500 g flour, 7 g dry yeast"]],
    fitness: [["Can you give me an eight-week plan to run my first 10 km?"], ["10 km plan, 8 weeks", "| Week | Runs | Longest run |", "|---|---|---|", "| 1 | 3 | 5 km |", "| 4 | 3 | 7 km |", "| 8 | 3 | 10 km (race) |"], ["What paces should I use?"], ["Easy pace: you can talk in full sentences", "Tempo: 20 min comfortably hard", "Rest: at least 1 day between runs"]],
    money: [["How should I pay off my debts, smallest first?"], ["Paying off debt: smallest balance first", "1. Card A – 3 200 kr at 22 %", "2. Card B – 8 900 kr at 19 %", "3. Car loan – 64 000 kr at 6 %", "Pay the minimum on all of them, and everything extra on the first."], ["How fast will that go with 1 500 kr extra a month?"], ["Extra per month = 1 500 kr", "Card A paid off in month 3", "Card B paid off in month 9"]],
    travel: [["What should I pack for two weeks in Thailand?"], ["Documents: passport, visa printout, insurance card", "Clothes: 2 trousers, 5 T-shirts, 1 rain jacket", "Electronics: phone, charger, plug adapter type C", "Health: sunscreen, plasters, travel sickness tablets"], ["What are the baggage limits?"], ["Carry-on limit 8 kg", "Checked bag 23 kg", "Liquids under 100 ml in a 1 l bag"]],
    home: [["How much paint do I need for the bedroom?"], ["Paint for the bedroom", "Walls: 2 x (3.5 + 4) x 2.5 m = 37.5 m²", "Minus the door and window: 4 m²", "Paint needed: 33.5 m² ÷ 10 m² per litre x 2 coats ≈ 7 l"], ["What else should I buy?"], ["Buy: 2 x 5 l tins", "1 roller, 1 tray, 2 brushes", "Masking tape and a drop cloth"]],
  },
  final: {
    garden: [["How do I get the compost ratio right?"], ["Composting ratio", "- 2–3 parts brown: dry leaves, cardboard, straw", "- 1 part green: grass cuttings, vegetable scraps", "- Turn every 2 weeks", "- Ready in 3–6 months, when it smells like soil"], ["What if it smells bad?"], ["Too wet and smelly → add brown material", "Too dry and slow → add water and greens"]],
    food: [["Can you give me a simple bread dough for one loaf?"], ["Bread dough, 1 loaf", "500 g strong flour", "350 g water (70 %)", "10 g salt", "3 g dry yeast", "Rise: 2 h at room temperature, then overnight in the fridge"], ["How do I bake it?"], ["Oven 250 °C with a pot inside", "20 min with the lid on", "20 min with the lid off"]],
    fitness: [["Can you give me a short mobility routine for stiff hips?"], ["Mobility routine, 15 min", "1. Cat–cow – 10 reps", "2. Hip flexor stretch – 45 s each side", "3. Thoracic rotations – 8 each side", "4. Deep squat hold – 3 x 30 s"], ["When should I do it?"], ["After work on weekdays", "On running days, after the run"]],
    money: [["How much goes into my pension this year?"], ["Pension contributions this year", "Employer: 5 % of 620 000 = 31 000 kr", "Own savings: 1 000 kr x 12 = 12 000 kr", "Total: 43 000 kr"], ["What do the fund fees cost me?"], ["Index fund fee 0.2 % = 86 kr a year", "Active fund fee 1.5 % = 645 kr a year"]],
    travel: [["Can you plan an eight-day drive around Iceland's ring road?"], ["Iceland ring road, 8 days", "Day 1: Reykjavík → Vík (190 km)", "Day 2: Vík → Höfn (270 km)", "Day 4: Höfn → Egilsstaðir (250 km)", "Day 6: Akureyri, whale watching", "Day 8: back to Reykjavík (390 km)"], ["How much fuel will I need?"], ["Fuel: about 7 l per 100 km", "Petrol stations can be 100 km apart in the east."]],
    home: [["Can you make a checklist for moving house?"], ["Moving checklist", "8 weeks before: book the movers", "4 weeks before: change your address, cancel the internet", "1 week before: defrost the freezer, pack the kitchen", "Moving day: read the meters, photograph the empty rooms"], ["How many boxes will I need?"], ["Boxes: about 10 per room", "Tape: 1 roll per 15 boxes"]],
  },
};
const structured = (s) => s.map((lines, i) => (i % 2 === 0 ? u(P(...lines)) : a(P(...lines))));

// ---- technical (final set only): as D3a's, written fresh. Code is generic; the names carry the subject.
const TECHNICAL = {
  garden: { file: "irrigation", col: "litres", q1: "Our irrigation controller saves a CSV of how many litres each bed got per day. What's the average per bed, so I can see whether the raised beds are getting too much?", s1: "Raised beds drain faster than ground beds, so they usually need more water in hot weeks, but the average shows whether one bed gets far more than the rest.", q2: "Can I also see the last week of watering for the greenhouse tomatoes?", s2: "Tomatoes in a greenhouse want deep, regular watering; uneven amounts from day to day are a common cause of split fruit and blossom end rot." },
  food: { file: "dinners", col: "cost", q1: "I track the cost of every dinner I cook in a CSV. What's my average cost per meal, so I can plan a cheaper week of family dinners?", s1: "Dinners built on lentils, beans, eggs and seasonal vegetables usually cost well under the average, so they are the easiest place to save.", q2: "And can I see the last seven dinners and what they cost?", s2: "The last week of dinners often shows that one takeaway or a cut of beef doubled the cost of an otherwise cheap week." },
  fitness: { file: "rowing", col: "split_seconds", q1: "My rowing machine exports every session as a row in a CSV. What's my average split per 500 metres this season?", s1: "A steady improvement in the average split over a season usually comes from regular long, easy sessions rather than from hard intervals alone.", q2: "Can I list my last seven sessions to see whether the intervals are getting faster?", s2: "If the interval splits stall for two weeks, add a rest day; rowing fitness improves during recovery, not during the session itself." },
  money: { file: "card", col: "amount_nok", q1: "I export my credit card statement as a CSV every month. What's the average amount I spend per transaction on eating out?", s1: "Eating out tends to be the most flexible part of a budget, so knowing the average bill helps you set a realistic monthly limit.", q2: "Can I see the last seven restaurant payments too?", s2: "A short list of recent payments makes it easy to see whether the overspending comes from a few big dinners or from many small coffees." },
  travel: { file: "hostels", col: "price_usd", q1: "I saved the price of every hostel we stayed in during our trip through South America in a CSV. What did we pay per night on average?", s1: "Hostels in Bolivia and Peru were much cheaper than in Chile and Argentina, so the average hides big differences between the countries.", q2: "And can I see the last seven nights, from the end of the trip in Patagonia?", s2: "Patagonia is one of the most expensive parts of the continent, so the last week of a trip there often costs more than the first two." },
  home: { file: "heatpump", col: "indoor_c", q1: "Our heat pump logs the indoor temperature every hour into a CSV. What's the average temperature in the living room this winter?", s1: "Most people are comfortable at around twenty to twenty-one degrees in the living room, and each degree lower saves a noticeable share of the heating bill.", q2: "Can I see the last seven readings to check that the night setback works?", s2: "A night setback of two or three degrees saves energy without making the house slow to warm up in the morning." },
};
function technical(subject) {
  const t = TECHNICAL[subject];
  return [
    u(P(t.q1)),
    a(P(t.s1, "Here is a short awk script that does it:"), Code("awk", fill('# column 3 is {col}\nBEGIN { FS = "," }\nNR > 1 && $3 != "" { total += $3; n++ }\nEND { printf "rows=%d mean=%.2f\\n", n, total / n }', t)), P(fill("Run it with `awk -f mean.awk {file}.csv`.", t))),
    u(P("It fails with this:"), Log(fill("awk: cmd. line:3: fatal: division by zero attempted\nawk: warning: command line argument `{file}.csv' is a directory: skipped", t))),
    a(P("The file name pointed at a folder, so no rows were read and n stayed at zero. Point it at the CSV file and guard the division:"), Code("awk", 'END { if (n) printf "rows=%d mean=%.2f\\n", n, total / n; else print "no rows" }')),
    u(P(t.q2)),
    a(P(t.s2), Code("python", fill('from pathlib import Path\nimport csv\n\nrows = list(csv.DictReader(Path("{file}.csv").open()))\nfor r in sorted(rows, key=lambda r: r["date"])[-7:]:\n    print(r["date"], r["{col}"])', t))),
  ];
}

const out = [];
for (const set of SETS) {
  const add = (scenario, subject, k, messages) => out.push({ id: `${set}-${scenario}-${subject}-${k}`, set, subject, scenario, lang: "en", title: null, messages });
  for (const subject of SUBJECTS) add("commands", subject, 0, commands(set, subject));
  CODECENTRIC[set].forEach((c, k) => add("codecentric", "code", k, codecentric(c)));
  for (const subject of SUBJECTS) add("structured", subject, 0, structured(STRUCTURED[set][subject]));
  if (set === "final") for (const subject of SUBJECTS) add("technical", subject, 0, technical(subject));
}
const file = process.argv[2] ?? path.join(import.meta.dirname, "fixtures", "scenarios.json");
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
console.log(`${out.length} conversations (${SETS.map((s) => `${s} ${out.filter((c) => c.set === s).length}`).join(", ")}) → ${path.relative(process.cwd(), file)}`);
