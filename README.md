# Shaadi Seating Solver 🪔

Seat 400 guests at a winter wedding: grandparents away from the draught, space for wheelchairs, and those two uncles at separate tables. When a family RSVPs at the last minute, it fits them in **by moving as few people as possible** instead of reshuffling the whole hall.

Built for **WinterHacks 2026** (WeMakeDevs × AWS Builder Center).

## What it does

- **Floor plan** of the hall with the stage, heaters 🔥, and draughty doors/windows ❄. Every table gets a warmth score from its distance to the heaters and the doors.
- **Seat everyone** in under a second while respecting the hard rules:
  - no elder at a draughty table
  - wheelchair users only where chairs have been removed for them
  - "keep apart" rules (the uncles, Bua and Mami)
  - no table over capacity
- **Preferences** it optimises for: elders get the warmest tables first (everyone wants them, so elders get priority), families sit together, bride's and groom's sides stay grouped, and "should sit with" rules are honoured.
- **Late RSVP**: add a family, and the plan adjusts with the fewest moves. Moved guests are highlighted, so the event manager knows exactly which place cards to change.
- **Explains itself**: click any table to see why it's warm or draughty, who sits there, and who was moved.

## The hard part (and how it's solved)

1. **Everyone wants the warm tables.** Seating is a constraint-satisfaction problem. Hard rules cost 1000 points each. Preferences cost a little (an elder at a lukewarm table costs more than an adult at the same table). The solver first places the hardest families greedily: wheelchairs, then families named in feud rules, then elders, then the largest families. It then improves the plan with **simulated annealing**, trying single-guest moves and two-guest swaps. Each move is scored incrementally, touching only the tables, families and rules it changes, so it runs 150,000 steps in about 80 ms.
2. **Late RSVPs.** In reseat mode, everyone already seated has an anchor. Moving them costs points, so the search only disturbs someone when that fixes a real problem. For example, a dadi in a wheelchair arriving late has to fit at a warm table with wheelchair space. The search runs "cool" so it repairs the plan locally and doesn't drift. A third of the steps focus on guests who are currently breaking a rule.

## Where AWS fits

```
Browser (Amplify Hosting)
   │  POST /plan
   ▼
Lambda function URL  ── plan-api ──►  Step Functions (Express, synchronous)
                                        ├─ Validate & measure warmth   (Lambda)
                                        ├─ Choice: late RSVP?
                                        │    ├─ yes → Reseat with fewest moves (Lambda)
                                        │    └─ no  → Solve seating plan      (Lambda)
                                        └─ Explain plan                 (Lambda)
```

- **AWS Amplify (Gen 2)** hosts the React app and deploys the whole backend from `amplify/backend.ts` on every git push.
- **AWS Step Functions** runs the workflow as an Express state machine. A Choice state routes late RSVPs to the minimal-move reseat path.
- **AWS Lambda** runs each step. The solver code in `src/solver/` is shared, so the browser and Lambda produce exactly the same plan.
- The UI shows the workflow trace (each step, where it ran, how long it took) and the Step Functions execution id.

If the AWS backend isn't deployed (no `amplify_outputs.json`), the app runs the same pipeline in the browser and says so in the header badge.

## Run locally

```bash
npm install
npm run dev        # http://localhost:5173 (solves in the browser)
npm test           # solver tests: hard rules, late RSVP, pipeline
```

To run against a real AWS backend from your laptop (needs AWS credentials):

```bash
npx ampx sandbox   # deploys a personal backend and writes amplify_outputs.json
npm run dev
```

## Deploy (live link)

1. Push this repo to GitHub (public).
2. AWS Console → **AWS Amplify** → *Create new app* → GitHub → pick the repo and branch.
3. Amplify detects `amplify.yml`. It deploys the backend (Lambdas + Step Functions), builds the frontend, and gives you a `https://<branch>.<id>.amplifyapp.com` URL.

## Project layout

```
src/solver/        solver engine, workflow steps, warmth model (shared with Lambda)
src/data/          sample 400-guest wedding, late RSVP family
src/components/    SVG floor plan
amplify/           Amplify Gen 2 backend: Lambdas, Step Functions, function URL
```

## AI tools used

Built with Claude Code (Anthropic) as a coding assistant.
