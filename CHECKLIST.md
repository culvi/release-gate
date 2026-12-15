# Release checklist

The script covers what a machine can measure. This list covers the rest. Run the script on the preview, then work through these by hand before anything goes to production.

Standards: WCAG 2.2 AA (the legal floor in most places), the GOV.UK Design System (plain, proven forms), Apple HIG and Material 3 (how a phone should feel). Where they differ, the stricter one wins for phone-first pages.

## 1. Run the script

`node audit.js <preview-url> --steps <steps.js>`. Then open the desktop and phone screenshots and look at them. An empty state is a real state: a results panel with nothing in it yet must still look intended at every width.

## 2. Contrast (5 min)

- axe covers text on solid colors. It **skips** text on gradients, images and pseudo-elements, and it never checks non-text contrast. Check those by hand with the DevTools picker:
  - Text 4.5:1 (large text 18.66px bold / 24px: 3:1). Both themes.
  - Non-text 3:1 (WCAG 1.4.11): input borders, focus rings, icons that carry meaning, switch/toggle states, chart lines.
  - Status never by color alone (add a word or icon).

## 3. Keyboard and screen reader (10 min, by hand)

- Tab through the whole page and every state. Order follows the screen; nothing is skipped or trapped. Esc closes dialogs and sheets, and focus returns to the control that opened them.
- Every button and input has a name that makes sense out of context. Don't use "Click here", "See all" or "Copy" alone; say what it does ("See all free tools", "Copy schedule link").
- Live changes (scores, results, saved) are announced in an `aria-live` region.
- iPhone VoiceOver pass on the main task (swipe through, double-tap to act). Do it once per release, on a real iPhone or the iOS simulator.

## 4. GOV.UK patterns (forms and content)

- One thing per page or step where the task is long. Short tools may keep one screen.
- Labels above fields, always visible. **No placeholder text** as a label or example; put examples in hint text under the label.
- Avoid `type=number` (GOV.UK: it rounds, scrolls on wheel, breaks screen readers). Use `inputmode="numeric"` text or tap choices (steppers or a grid).
- Error messages: an error summary at the top that links to each field, plus a message on the field itself. Say how to fix it, not just that it's wrong. Never clear what the person typed.
- Buttons are verbs that say what happens ("Make schedule", "Save score").
- Plain English: short sentences, no jargon, no ALL-CAPS for running text (labels in caps must stay short).
- Avoid modals for content people need to read; use them only for focused tasks with a clear way out.
- Check answers before anything irreversible (send, pay, delete).

## 5. Apple HIG and Material 3 (phone feel)

- **Decide the primary device first.** On phone-first tools, the tool is the first screen; explanations go below it.
- Tap targets 44pt (HIG) / 48dp (Material), with at least 8px between neighbors.
- Thumb zone: primary actions in the bottom half on phone. Bottom sheets for focused input.
- Sheets: show a grab handle and close on swipe-down as well as on a button. Back (browser or Android) closes the top sheet first.
- Follow the system appearance (dark/light) on first visit; a saved choice wins after.
- Respect Dynamic Type / text zoom: 200% text must not break the layout.
- Safe areas: nothing under the notch or home bar (`env(safe-area-inset-*)`). Test landscape.
- No hover-only features. Every gesture has a visible button too.
- Feedback within 100ms for every tap (press state). Motion is short (150–300ms) and stops under reduced motion.
- Native keyboards match the field (`inputmode`, `autocomplete`, `enterkeyhint`).
- Home-screen web apps: manifest has no errors; iOS launch, status bar and offline all work.

## 6. Real devices

- iPhone Safari: the main task end to end, one-handed, in bright light.
- Home-screen web app (if there is one): add it, open it, use it offline.
- One Android Chrome check for anything phone-first.

## Report format

```
QA <preview url> <date>
axe WCAG 2.2 AA: 0 / N violations (states × both themes, phone + desktop)
Layout 1440 / 1024 / 390: ok/CHECK (edges, lopsided, overflow) · screenshots attached
Errors 0 · Reflow OK · Spacing OK/N clipped · Focus OK · Motion OK
Phone gaps: N targets < 44, N text < 12px, dark mode follows/stays light
GOV.UK: <flags>
HIG/Material: <flags>
Manual: keyboard ✓ screen reader ✓/not run · contrast hand-check ✓
Blocks release: <list or none>
```
