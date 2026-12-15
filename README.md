# release-gate

One command that checks a web page before it ships.

It opens the page as an iPhone, a tablet and a desktop, in light and dark mode, and checks it against WCAG 2.2 AA plus the basics of Apple's Human Interface Guidelines and the GOV.UK Design System. It also opens the page's dialogs, sheets and result states, checks those too, and saves a screenshot of every one for a person to look at.

I run it on every release of [culvi](https://culvi.com) tools. Numbers catch the obvious breaks. The screenshots are there because numbers don't judge a layout.

```
http://localhost:8080/sample.html
  axe WCAG 2.2 AA: 0 violations, all states, both themes
  errors: 0  targets<44: 0  text<12px: 0
  reflow overflow: {"320px":{"page":0}, "zoom200":{"page":0}, "zoom400":{"page":0}}  clipped: 0  systemDark: follows dark
  focus without ring: 0  placeholders: 0  vague links: 0
  desktop axe: 0 violations, both themes
  layout desktop-1440: ok  content edges: 1  lopsided: 0  overflow: 0
  layout tablet-1024: ok  content edges: 1  lopsided: 0  overflow: 0
  layout phone-390: ok  content edges: 1  lopsided: 0  overflow: 0
  screenshots (look at every one): 12 in qa-shots/
```

## Run it

```bash
npm install
npx playwright install chromium
node audit.js https://your-preview-url.example [more urls] \
  --steps examples/steps.example.js --out qa-report.json --shots qa-shots
```

Try it on the sample page first:

```bash
npx http-server examples -p 8080
node audit.js http://localhost:8080/sample.html --steps examples/steps.example.js
```

Run it against a preview, not production. It needs Node 18 or newer.

## What it checks

| Check | Standard | Pass |
|---|---|---|
| axe on every state, light and dark, phone and desktop | WCAG 2.2 AA | 0 violations |
| Console and page errors | | 0 |
| Reflow at 320px, 200% and 400% zoom | WCAG 1.4.10 | no sideways scroll |
| Text spacing override | WCAG 1.4.12 | nothing clipped |
| Visible focus on the first 12 tab stops, inside web components too | WCAG 2.4.7, 2.4.11 | every stop has a ring |
| Animation under reduced motion | WCAG 2.3.3, HIG | nothing still moving |
| Tap targets under 44×44, inside web components too | HIG 44pt, Material 48dp | primary controls 44 or more |
| Text under 12px | HIG, Material type scales | body and labels 12 or more |
| Follows the phone's dark mode on first visit | HIG, Material | should |
| Language, title length, one h1, heading order, landmarks | WCAG 3.1.1, 2.4.2, 1.3.1 | yes |
| Placeholder text, number inputs, vague link text | GOV.UK | flagged |
| One content edge at 1440, 1024 and 390 wide | layout | 1 edge |
| Side-by-side panels where one is under half the other's height | layout | none |
| Screenshots of every width and every state | a person looks | yes |

## States

A steps file opens each state so it gets checked, not only the empty page. Each state has a name, an optional CSS scope, and a function that uses the [Playwright page API](https://playwright.dev/docs/api/class-page). States run in order on the same page.

```js
module.exports = [
  { name: 'result', scope: 'main', run: async (p) => {
    await p.fill('#amount', '420000');
    await p.click('button[type=submit]');
  } },
  { name: 'share dialog', scope: 'dialog[open]', run: (p) => p.click('#share') },
];
```

See [examples/steps.example.js](examples/steps.example.js).

## What it can't check

Some things still need a person. [CHECKLIST.md](CHECKLIST.md) lists them: contrast on gradients and images, contrast of borders and icons, keyboard order through the whole page, a screen reader pass, and a real phone in your hand.

## Options

| Flag or variable | Default | What it does |
|---|---|---|
| `--steps file.js` | none | States to open and check |
| `--out file.json` | `qa-report.json` | Full report |
| `--shots dir` | `qa-shots` | Screenshots |
| `AXE=/path/axe.min.js` | from `axe-core` | Use another axe build |
| `CHROME=/path/to/chrome` | Playwright's Chromium | Use another browser binary |

## License

MIT. Made by Will Neville at [culvi](https://culvi.com).
