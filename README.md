# Shaadi Seating Solver 🪔

Seat 400 guests at a winter wedding: grandparents away from the draught, space for wheelchairs, and those two uncles at separate tables. When a family RSVPs at the last minute, it fits them in **by moving as few people as possible** instead of reshuffling the whole hall. On the day, guests scan a QR code and find their own table.

Built for **WinterHacks 2026** (WeMakeDevs × AWS Builder Center), theme: *Shaadi Seating Solver*.

**Live demo:** https://shaadi-seating-solver-zsicuu.amplify.app/ · **Demo video (2:59):** https://youtu.be/E29or280v4E

## Demo video

[![Shaadi Seating Solver demo video](https://img.youtube.com/vi/E29or280v4E/maxresdefault.jpg)](https://youtu.be/E29or280v4E)

A 3-minute walkthrough: the problem, every feature in the app, how AWS Amplify, Lambda, Step Functions and DynamoDB fit together, and the architecture and tech stack. English subtitles are included.

## What it does

| | |
|---|---|
| **Seat everyone in one click** | 400 guests, 42 tables, under 0.1 s. Hard rules always hold: no elder at a draughty table, wheelchairs only where chairs were removed, feuding relatives at separate tables, no table over capacity. |
| **Late RSVP with the fewest moves** | A family of 6 calls on the morning of the wedding. The plan adapts by moving only a handful of guests, shown with arrows so you know which place cards to change. |
| **3D hall** | A three.js view of the hall with the mandap, glowing heaters and draughty doors. Guests walk from the entrance to their chairs. You can orbit, zoom, click a table or hover a guest. |
| **Drag-and-drop with live rule checks** | Drag a guest onto another table. Before you drop, the table turns green, amber or red with the reason, e.g. *"Dadaji is an elder; Table 39 is draughty"*. |
| **Layout builder** | Add round tables, rectangular tables, chair rows and heaters, then drag them into place. Moving a heater changes which tables are warm, and the plan is re-checked straight away. |
| **Mehendi · Sangeet · Wedding** | One guest list, three events, each with its own hall and plan: long tables for Mehendi (bride's side), chair rows for Sangeet, round tables for the wedding. |
| **Find my table (QR)** | Publish the plan and print the QR poster. Guests scan it, type their name, and see their table, a map from the door and their tablemates. Only matching names are returned, never the whole list. |
| **Seat changes from guests** | A guest who sat somewhere else taps *"I'm sitting somewhere else"* on the QR page. The host sees the request under **On the day** with the same rule checks as drag-and-drop and accepts it in one click; if the table is full, it suggests a swap with someone sitting alone. |
| **Wedding-day mode** | Check families in as they arrive, release no-show seats, and seat the waitlist with the fewest moves. |
| **Import, print, export** | Paste a guest list from Excel or Google Sheets, or upload a CSV. Print an A–Z entrance board and table-by-table lists, or download a CSV for the caterer. |
| **Explains itself** | Every table says why it is warm or draughty and who sits there, and the dashboard shows how many rule breaks a naive plan would have (56) against the solver (0). |
| **Undo / redo** | Every action, including layout edits, can be undone (⌘Z / ⇧⌘Z). |

## The hard part (and how it's solved)

1. **Everyone wants the warm tables.** Seating is a constraint-satisfaction problem. Hard rules cost 1000 points each. Preferences cost a little, and an elder at a lukewarm table costs more than an adult at the same table. The solver first places the hardest families greedily: wheelchairs, then families in feud rules, then elders, then the largest families. It then improves the plan with **simulated annealing**, trying single-guest moves and two-guest swaps. Each move is scored incrementally, touching only the tables, families and rules it changes, so it runs 150,000 steps in under 100 ms.
2. **Late RSVPs.** In reseat mode, everyone already seated has an anchor, and moving them costs points. The search therefore only disturbs someone when that fixes a real problem, such as a dadi in a wheelchair who needs a warm table with wheelchair space. It runs "cool" so it repairs the plan locally and doesn't drift, and a third of the steps focus on guests who are currently breaking a rule.
3. **Warmth.** Each table gets a warmth score from its distance to the heaters and to the doors and windows. The same model runs after every layout change, so dragging a heater immediately shows which tables went cold.

## Where AWS fits

```
Browser (AWS Amplify Hosting)
   │  POST  { mode: solve | reseat }            POST { action: publish | find }
   ▼                                              ▼
Lambda function URL (plan-api) ───────────────────┴──► Amazon DynamoDB (GuestDirectory)
   │                                                       published seating + guests'
   │                                                       seat-change requests, 90-day TTL
   ▼
AWS Step Functions (Express, synchronous)
   ├─ Validate & measure warmth   (Lambda)
   ├─ Choice: late RSVP?
   │    ├─ yes → Reseat with fewest moves (Lambda)
   │    └─ no  → Solve seating plan      (Lambda)
   └─ Explain plan                 (Lambda)
```

- **AWS Amplify (Gen 2)** hosts the React app. The backend is defined in code in `amplify/backend.ts`.
- **AWS Step Functions** runs the seating workflow as an Express state machine. A Choice state routes late RSVPs to the minimal-move reseat path. The AWS panel in the app shows each step, how long it took and the execution id.
- **AWS Lambda** runs each step. The solver in `src/solver/` is shared, so the browser and Lambda produce exactly the same plan.
- **Amazon DynamoDB** stores the published "Find my table" directory, one item per event, and the seat-change requests guests send from the QR page. Guests search through the Lambda, which returns only matching names. An edit key, stored hashed, stops anyone else overwriting a plan, and items expire automatically after 90 days.

Without a backend (or with `?offline` in the URL) the app runs the same pipeline in the browser and says so in the header badge.

## Run locally

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # solver tests: hard rules, late RSVP, pipeline
```

## Deploy

1. **Backend** (Lambda, Step Functions, DynamoDB), from a machine with AWS credentials:
   ```bash
   bash scripts/deploy-backend.sh
   ```
   It prints the API URL at the end.
2. **Frontend:** AWS Console → **AWS Amplify** → *Create new app* → GitHub → this repo. Build command `npm run build`, output directory `dist`. Add the environment variable `VITE_PLAN_API_URL` with the URL from step 1.

## Project layout

```
src/solver/            solver engine, workflow steps, warmth model (shared with Lambda)
src/data/              sample 400-guest wedding, events, late RSVP, waitlist, guest-list import
src/components/        2D floor plan, 3D hall, layout builder, On the day, Share/QR, panels
src/FindTable.tsx      guest-facing "Find my table" page (?find=<id>)
src/directory.ts       published directory + name search (shared with Lambda)
amplify/               Amplify Gen 2 backend: Lambdas, Step Functions, DynamoDB, function URL
scripts/               backend deploy script
```

## AI tools used

Built with **Claude Code** (Anthropic) as a coding assistant, for the solver, UI, 3D view and AWS backend. The seating itself is decided by a deterministic optimiser, not an LLM, so the same guest list always gives the same plan, and every decision can be explained.
